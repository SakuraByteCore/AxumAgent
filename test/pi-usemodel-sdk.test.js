import "./helpers/isolated-home.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";
import { compileExtensionPackage } from "../src/compile-bundled-extensions.js";
import { patchPiTemporaryModelLoader, patchPiTemporaryModelRestore, patchPiTemporaryModelSession } from "../src/bundled-pi-patches.js";

// Run the real command, persistence and request dispatch, without a remote provider.
test("/usemodel keeps model and thinking temporary across Pi session lifecycles", async t => {
  const modules = getBundledPiNodeModules();
  const dist = fs.realpathSync(path.join(modules, "@earendil-works/pi-coding-agent", "dist"));
  const patchers = new Map([
    [path.join(dist, "core", "agent-session.js"), patchPiTemporaryModelSession],
    [path.join(dist, "core", "extensions", "loader.js"), patchPiTemporaryModelLoader],
    [path.join(dist, "core", "sdk.js"), patchPiTemporaryModelRestore],
  ]);
  // Patch only this test process, never the user's shared cache.
  const loaded = new Set();
  const hooks = registerHooks({ load(url, context, next) {
    const result = next(url, context);
    const patch = url.startsWith("file:") && patchers.get(fileURLToPath(url));
    if (!patch) return result;
    loaded.add(patch);
    const source = patch(result.source.toString());
    assert.equal(patch(source), source, "warm-cache patch must be idempotent");
    return { ...result, source };
  } });
  t.after(() => hooks.deregister());
  const sdk = await import(pathToFileURL(path.join(dist, "index.js")).href);
  assert.deepEqual(loaded, new Set(patchers.values()));
  const { AssistantMessageEventStream } = await import(pathToFileURL(path.join(modules, "@earendil-works/pi-ai/dist/index.js")).href);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-usemodel-sdk-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agentDir = path.join(root, ".pi", "agent");
  fs.mkdirSync(agentDir, { recursive: true });
  for (const [key, value] of Object.entries({ HOME: root, USERPROFILE: root, PI_CODING_AGENT_DIR: agentDir, PI_COMPANION_KILO_SYNC_DISABLE: "1", AXUM_EXPLICIT_THINKING: "0" })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const companion = path.join(root, "companion");
  fs.cpSync(new URL("../plugin/pi-companion", import.meta.url), companion, { recursive: true, filter: file => path.basename(file) !== "node_modules" });
  fs.symlinkSync(modules, path.join(root, "node_modules"), "junction");
  compileExtensionPackage({ packageRoot: companion });
  const { default: extension } = await import(pathToFileURL(path.join(companion, "index.js")).href);
  const model = (id, reasoningEffort) => ({ id, name: id, reasoning: true, reasoningEffort, input: ["text"], contextWindow: 128000, maxTokens: 4096 });
  const provider = models => ({ api: "openai-completions", baseUrl: "http://127.0.0.1:1", apiKey: "offline-fixture", models });
  fs.writeFileSync(path.join(agentDir, "models.json"), JSON.stringify({ providers: {
    fixture: provider([model("default", "low"), model("durable", "medium")]), other: provider([model("temporary", "high")]),
  } }));
  const settingsFile = path.join(agentDir, "settings.json");
  const originalSettings = JSON.stringify({ defaultProvider: "fixture", defaultModel: "default", defaultThinkingLevel: "low", retry: { enabled: false } });
  fs.writeFileSync(settingsFile, originalSettings);
  const sessionDir = path.join(root, "sessions");
  const requests = [];
  const errors = [];
  let selection;
  const notifications = [];
  async function open({ sessionManager }) {
    const services = await sdk.createAgentSessionServices({ cwd: root, agentDir, resourceLoaderOptions: {
      noExtensions: true, noSkills: true, noThemes: true, noPromptTemplates: true, extensionFactories: [extension],
    } });
    assert.deepEqual(services.diagnostics, []);
    return { ...await sdk.createAgentSessionFromServices({ services, sessionManager }), services };
  }
  const host = await sdk.createAgentSessionRuntime(open, { cwd: root, sessionManager: sdk.SessionManager.create(root, sessionDir) });
  t.after(() => host.dispose());
  const bind = async session => {
    await session.bindExtensions({ onError: error => errors.push(error), uiContext: {
      select(_title, options) { assert.ok(options.includes(selection)); return Promise.resolve(selection); },
      notify(message, level) { notifications.push({ message, level }); },
    } });
    session.agent.streamFunction = async (active, _context, options) => {
      requests.push([active.provider, active.id, options.reasoning]);
      const message = { role: "assistant", content: [{ type: "text", text: "ok" }], api: active.api, provider: active.provider, model: active.id,
        stopReason: "stop", timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const stream = new AssistantMessageEventStream();
      stream.push({ type: "done", reason: "stop", message });
      stream.end(message);
      return stream;
    };
  };
  host.setRebindSession(bind);
  await bind(host.session);
  const select = async target => { selection = target; await host.session.prompt("/usemodel"); assert.deepEqual(errors, []); };
  const active = () => [host.session.model.provider, host.session.model.id, host.session.thinkingLevel];
  assert.deepEqual(active(), ["fixture", "default", "low"]);
  await host.session.setModel(host.session.modelRuntime.getModel("fixture", "durable")); // native /model selection
  await host.session.prompt("Before temporary switch");
  await select("other/temporary");
  assert.deepEqual(active(), ["other", "temporary", "high"]);
  assert.ok(notifications.some(({ message }) => message.includes("other/temporary")));
  await host.session.prompt("After temporary switch");
  assert.deepEqual(requests.at(-1), ["other", "temporary", "high"]);
  const journal = host.session.sessionManager;
  const previous = host.session.sessionFile;
  const originalReply = journal.getEntries().find(entry => entry.type === "message" && entry.message.role === "assistant");
  assert.equal((await host.session.navigateTree(originalReply.id)).cancelled, false);
  await host.session.prompt("Temporary on another branch");
  assert.deepEqual(requests.at(-1), ["other", "temporary", "high"]);
  const temporaryReply = journal.getEntries().findLast(entry => entry.type === "message" && entry.message.role === "assistant");
  assert.ok(fs.existsSync(previous));
  assert.equal(fs.readFileSync(settingsFile, "utf8"), originalSettings);
  assert.equal((await host.newSession()).cancelled, false);
  assert.deepEqual(active(), ["fixture", "default", "low"]);
  assert.equal((await host.switchSession(previous)).cancelled, false);
  assert.deepEqual(active(), ["fixture", "durable", "medium"]);
  assert.ok(host.session.messages.some(message => message.role === "assistant" && message.model === "temporary"));
  assert.equal((await host.fork(temporaryReply.id, { position: "at" })).cancelled, false);
  assert.deepEqual(active(), ["fixture", "durable", "medium"]);
  assert.ok(host.session.messages.some(message => message.role === "assistant" && message.model === "temporary"));
  const forked = host.session.sessionFile;
  await host.session.prompt("Durable turn after fork");
  assert.deepEqual(requests.at(-1), ["fixture", "durable", "medium"]);
  await host.switchSession(forked);
  assert.deepEqual(active(), ["fixture", "durable", "medium"]);
  await select("other/temporary");
  await select("fixture/durable");
  assert.deepEqual(active(), ["fixture", "durable", "medium"]);
  await select("other/temporary");
  await host.session.setModel(host.session.modelRuntime.getModel("other", "temporary"), { persist: true });
  await host.services.settingsManager.flush();
  const { defaultProvider, defaultModel, defaultThinkingLevel } = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  assert.deepEqual([defaultProvider, defaultModel, defaultThinkingLevel], ["other", "temporary", "low"]);
  await host.newSession();
  assert.deepEqual(active(), ["other", "temporary", "high"]);
  assert.deepEqual(errors, []);
});
