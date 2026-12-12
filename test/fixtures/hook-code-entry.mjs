import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { getBundledPiNodeModules } from "../../src/bundled-pi-cache.js";
import { supportedBundledPiPackageEntries, localPluginNames, expectedBundledExtensionCount } from "../../src/bundled-pi-platform.js";
import { existingBundledExtensions } from "../../src/resolve-bundled-pi.js";
import { startProviderWeb } from "../../src/provider-web.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-hook-code-entry-"));
const defaultRoot = process.env.AXUM_HOOK_TEST_DEFAULT_ROOT === "1";
const home = path.join(root, "home"), workspace = path.join(root, "workspace");
const agent = defaultRoot ? path.join(home, ".pi/agent") : path.join(root, "agent");
const cache = path.join(root, "cache"), modules = path.join(cache, "node_modules");
for (const directory of [modules, agent, home, workspace]) fs.mkdirSync(directory, { recursive: true });
const env = { ...process.env, HOME: home, PI_CODING_AGENT_DIR: agent, AXUM_BUNDLED_PI_DIR: cache, PI_COMPANION_ZEN_SYNC_DISABLE: "1", PI_COMPANION_KILO_SYNC_DISABLE: "1", AXUM_PROVIDER_WEB_NO_OPEN: "1" };
if (defaultRoot) delete env.PI_CODING_AGENT_DIR;
const source = getBundledPiNodeModules();
const sharedFiles = ["dist/cli.js", "dist/core/agent-session.js", "dist/core/sdk.js"].map(file => path.join(source, "@earendil-works/pi-coding-agent", file));
const fileHash = file => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const sharedHashes = sharedFiles.map(fileHash);
const copied = new Set([...supportedBundledPiPackageEntries({ env }).map(entry => entry.packageName), "@earendil-works/pi-coding-agent", "@earendil-works/pi-ai", "@earendil-works/pi-agent-core", "@earendil-works/pi-tui"]);
const locals = new Set(localPluginNames({ env }));
for (const name of locals) fs.cpSync(path.resolve("plugin", name), path.join(cache, "plugin", name), { recursive: true, dereference: true, filter: file => path.basename(file) !== "node_modules" });
for (const directory of fs.readdirSync(source, { withFileTypes: true })) {
  if (!directory.isDirectory() && !directory.isSymbolicLink()) continue;
  if (locals.has(directory.name)) { fs.symlinkSync(path.join(cache, "plugin", directory.name), path.join(modules, directory.name), "dir"); continue; }
  const names = directory.name.startsWith("@") ? fs.readdirSync(path.join(source, directory.name)).map(name => `${directory.name}/${name}`) : [directory.name];
  for (const name of names) {
    const from = path.join(source, name), to = path.join(modules, name); fs.mkdirSync(path.dirname(to), { recursive: true });
    if (copied.has(name)) fs.cpSync(from, to, { recursive: true, dereference: true }); else fs.symlinkSync(from, to, "dir");
  }
}
assert.equal(existingBundledExtensions({ env }).length, expectedBundledExtensionCount({ env }), "Isolated runtime must be ready; never invoke dependency installation");
assert.ok(fs.existsSync(path.join(modules, "typescript/package.json")), "Required existing AST parser is present");
const inputs = [];
const server = http.createServer(async (req, res) => {
  if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString());
  const last = body.messages.filter(message => message.role === "user").at(-1);
  inputs.push(typeof last.content === "string" ? last.content : last.content.filter(part => part.type === "text").map(part => part.text).join("\n"));
  res.writeHead(200, { "content-type": "text/event-stream" });
  const base = { id: "local-fixture", object: "chat.completion.chunk", created: 1, model: "fixture" };
  res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "Fixture task completed." }, finish_reason: null }] })}\n\n`);
  res.end(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
});
let child, output = "", errorOutput = "";
let webServer;
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousHome = process.env.HOME;
try {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  fs.writeFileSync(path.join(agent, "models.json"), JSON.stringify({ providers: { fixture: { api: "openai-completions", baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: "local-fixture-not-a-credential", models: [{ id: "fixture", name: "fixture", reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 2048 }] } } }));
  fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ retry: { enabled: false }, compaction: { enabled: false } }));
  process.env.HOME = home;
  if (defaultRoot) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = agent;
  const web = await startProviderWeb({ openBrowser: false }); webServer = web.server;
  const html = await (await fetch(web.url)).text();
  const token = JSON.parse(html.match(/const token=("(?:[^"\\]|\\.)*")/)[1]);
  const webRequest = async (endpoint, body) => {
    const response = await fetch(new URL(endpoint, web.url), { method: body ? "POST" : "GET", headers: { "x-axum-token": token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json(); assert.equal(response.status, 200, result.error); return result;
  };
  let savedFile = await webRequest("/api/hooks/file/create", { name: "summary.md", content: "code-summary-prompt" });
  const config = await webRequest("/api/hooks");
  assert.equal(config.path, path.join(defaultRoot ? path.join(home, ".axumAgent/agent") : agent, "hooks.json"));
  await webRequest("/api/hooks/save", { baseHash: config.hash, config: { hooks: { TaskCompleted: [{ hooks: [{ type: "prompt", name: "Code summary", promptFile: "hooks/summary.md" }] }] } } });
  child = spawn(process.execPath, [path.resolve("bin/axum.js"), "code", "--mode", "rpc", "--provider", "fixture", "--model", "fixture", "--no-session"], { cwd: workspace, env, stdio: ["pipe", "pipe", "pipe"] });
  child.stdout.on("data", bytes => { output = (output + bytes).slice(-50000); }); child.stderr.on("data", bytes => { errorOutput = (errorOutput + bytes).slice(-12000); });
  const send = (id, type, extra = {}) => child.stdin.write(JSON.stringify({ id, type, ...extra }) + "\n");
  const wait = async (check, description) => {
    const start = Date.now();
    while (Date.now() - start < 20000) { if (check()) return; if (child.exitCode !== null) throw new Error(`Code exited ${child.exitCode}: ${errorOutput}`); await new Promise(resolve => setTimeout(resolve, 50)); }
    throw new Error(`${description}: ${errorOutput}\n${output.slice(-8000)}`);
  };
  send("first", "prompt", { message: "main task" });
  await wait(() => inputs.length >= 2, "first main task and Hook");
  send("messages-first", "get_messages"); await wait(() => output.includes('"id":"messages-first"'), "first message query");
  let messages = output.split("\n").filter(line => line.startsWith("{")).map(line => { try { return JSON.parse(line); } catch { return {}; } }).find(message => message.id === "messages-first").data.messages;
  assert.deepEqual(inputs, ["main task", "code-summary-prompt"]);
  assert.equal(messages.filter(message => message.role === "user" && message.commandLabel === "Code summary").length, 1);
  savedFile = await webRequest("/api/hooks/file/save", { name: "summary.md", content: "updated-code-summary-prompt", baseHash: savedFile.hash });
  send("second", "prompt", { message: "next main task" });
  await wait(() => inputs.length >= 4, "second main task and updated Hook");
  send("state", "get_state"); await wait(() => output.includes('"id":"state"'), "final state");
  const state = output.split("\n").filter(line => line.startsWith("{")).map(line => { try { return JSON.parse(line); } catch { return {}; } }).find(message => message.id === "state").data;
  assert.deepEqual(inputs, ["main task", "code-summary-prompt", "next main task", "updated-code-summary-prompt"]);
  assert.equal(state.isStreaming, false);
  const compiled = path.join(cache, "plugin/pi-companion/hooks.js"); assert.ok(fs.readFileSync(compiled, "utf8").includes("TaskCompleted"));
  assert.deepEqual(sharedFiles.map(fileHash), sharedHashes, "Shared SDK entry files must remain unchanged");
  console.log(JSON.stringify({ entry: "bin/axum.js code --mode rpc", inputs, labels: ["Code summary"], idle: !state.isStreaming, compiledLoaded: true, isolatedCache: true, sharedEntryHashesUnchanged: true, configuredThroughWeb: true }));
} finally {
  if (child) {
    child.kill("SIGTERM");
    await new Promise(resolve => { if (child.exitCode !== null || child.signalCode !== null) resolve(); else child.once("exit", resolve); });
  }
  if (webServer) await new Promise(resolve => webServer.close(resolve));
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousHome === undefined) delete process.env.HOME; else process.env.HOME = previousHome;
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}
