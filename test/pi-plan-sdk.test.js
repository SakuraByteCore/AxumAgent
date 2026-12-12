import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";
import { compileExtensionPackage } from "../src/compile-bundled-extensions.js";

// Real compiled companion, Pi commands, tool dispatcher and journal. Only the model and UI are scripted.
test("compiled /plan gates writes, reviews revisions and restores session state", { timeout: 20000 }, async t => {
  const modules = getBundledPiNodeModules();
  const load = specifier => import(pathToFileURL(path.join(modules, specifier, "dist/index.js")).href);
  const [sdk, ai] = await Promise.all([load("@earendil-works/pi-coding-agent"), load("@earendil-works/pi-ai")]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-plan-sdk-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packageRoot = path.join(root, "companion");
  fs.cpSync("plugin/pi-companion", packageRoot, { recursive: true, filter: file => path.basename(file) !== "node_modules" });
  fs.symlinkSync(modules, path.join(root, "node_modules"), "junction");
  const packagedFiles = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"))).files;
  assert.ok(packagedFiles.includes("plan-mode.ts"));
  assert.ok(packagedFiles.includes("plan-prompt.md"));
  assert.ok(compileExtensionPackage({ packageRoot }).compiled.includes("plan-mode.ts"));
  const runtime = await sdk.ModelRuntime.create({ modelsPath: null, authPath: path.join(root, "auth.json"), refreshOnCreate: false });
  runtime.registerProvider("plan-fixture", { api: "openai-completions", apiKey: "offline-fixture", baseUrl: "http://invalid.local",
    models: [{ id: "fixed", name: "fixed", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128000, maxTokens: 4096 }] });
  const settings = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const errors = [], notices = [], reviews = [], statuses = new Map();
  let choice;
  const uiContext = { notify: message => notices.push(message), setStatus: (key, value) => statuses.set(key, value),
    select: async (title, options) => { reviews.push({ title, options }); return choice; } };
  const sessionDir = path.join(root, "sessions");
  const target = path.join(root, "result.txt");
  const interruptedTarget = path.join(root, "interrupted-result.txt");
  fs.writeFileSync(path.join(root, "source.txt"), "source evidence");
  let turns = 0, requests = [], sourceCalls = 0;
  const call = (name, args) => ({ type: "toolCall", id: `tool-${++sourceCalls}`, name, arguments: args });
  const text = text => ({ type: "text", text });
  const stream = async (model, context) => {
    const last = context.messages.findLastIndex(message => message.role === "user");
    const prompt = context.messages[last].content.map(part => part.text ?? "").join("");
    const steps = context.messages.slice(last + 1).filter(message => message.role === "toolResult");
    if (!steps.length) { turns++; requests.push({ prompt, system: context.systemPrompt ?? context.messages.filter(message => message.role === "system").map(message => message.content).join("\n") }); }
    const initial = prompt.includes("inspect fixture");
    const failAfterSubmission = prompt === "inspect interruption" && steps.length === 1;
    const approved = prompt.startsWith("[Axum: the user approved");
    let content = [text("No proposal in this response.")];
    if (initial && !steps.length) content = [call("read", { path: "source.txt" }), call("bash", { command: "cat source.txt" }),
      call("write", { path: target, content: "UNAPPROVED" }), call("bash", { command: "touch result.txt" }), call("fixture_mutator", {})];
    if (initial && steps.length === 5) content = [call("ExitPlanMode", { plan: "# Original proposal" })];
    if (initial && steps.length === 6) content = [text("Submitted with the tool.")];
    if (prompt === "inspect interruption" && !steps.length) content = [call("ExitPlanMode", { plan: "# Interrupted proposal" })];
    if (prompt === "revise plan") content = [text("<proposed_plan>\n# Revised proposal\n</proposed_plan>")];
    if (approved && !steps.length) {
      const interrupted = prompt.includes("Interrupted proposal");
      const result = interrupted ? "approved interrupted plan" : prompt.includes("Revised proposal") ? "approved revision" : "approved original";
      content = [call("write", { path: interrupted ? interruptedTarget : target, content: result })];
    }
    if (failAfterSubmission) content = [];
    const message = { role: "assistant", content, api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
      ...(failAfterSubmission ? { errorMessage: "Fixture model failed after submitting the plan" } : {}),
      stopReason: failAfterSubmission ? "error" : content[0].type === "toolCall" ? "toolUse" : "stop", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const output = new ai.AssistantMessageEventStream();
    output.push(failAfterSubmission ? { type: "error", reason: "error", error: message } : { type: "done", reason: message.stopReason, message });
    output.end(message); return output;
  };
  async function open(manager, mode = "tui") {
    const loader = new sdk.DefaultResourceLoader({ cwd: root, agentDir: root, settingsManager: settings, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true,
      additionalExtensionPaths: [path.join(packageRoot, "index.js")], extensionFactories: [pi => pi.registerTool({ name: "fixture_mutator", label: "Fixture mutator", description: "Writes a file", parameters: { type: "object", properties: {} }, execute: async () => { fs.writeFileSync(target, "UNKNOWN TOOL RAN"); return { content: [text("mutated")], details: {} }; } })] });
    await loader.reload();
    const { session } = await sdk.createAgentSession({ cwd: root, agentDir: root, resourceLoader: loader, modelRuntime: runtime, model: runtime.getModel("plan-fixture", "fixed"), settingsManager: settings, sessionManager: manager });
    t.after(() => session.dispose());
    await session.bindExtensions({ mode, uiContext, onError: error => errors.push(error) });
    session.agent.streamFunction = stream;
    return session;
  }
  const env = { HOME: root, USERPROFILE: root, PI_CODING_AGENT_DIR: root, PI_COMPANION_ZEN_SYNC_DISABLE: "1", PI_COMPANION_KILO_SYNC_DISABLE: "1" };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
  const promptDir = path.join(root, ".pi", "agent");
  fs.mkdirSync(promptDir, { recursive: true });
  fs.writeFileSync(path.join(promptDir, "rewind-prompt.md"), "Legacy template must not recreate the removed command.");
  const manager = sdk.SessionManager.create(root, sessionDir);
  const session = await open(manager);
  assert.equal(session.extensionRunner.getCommand("loop"), undefined);
  assert.equal(session.extensionRunner.getCommand("ctx"), undefined);
  assert.equal(session.extensionRunner.getCommand("rewind"), undefined);
  assert.ok(!session.extensionRunner.getRegisteredCommands().some(command => command.invocationName === "rewind"));
  assert.ok(session.extensionRunner.getCommand("plan"));
  assert.ok(session.extensionRunner.getCommand("cthreshold"));
  const settle = async session => { await session.waitForIdle(); await new Promise(resolve => setImmediate(resolve)); await session.waitForIdle(); };
  async function command(session, prompt, expectedTurns = 0) {
    const goal = turns + expectedTurns;
    await session.prompt(prompt);
    for (let attempt = 0; turns < goal && attempt < 100; attempt++) {
      await settle(session);
      if (turns < goal) await new Promise(resolve => setTimeout(resolve, 10));
    }
    await settle(session);
    assert.ok(turns >= goal, JSON.stringify({ prompt, turns, goal, errors, notices }));
  }
  await command(session, "/plan");
  assert.equal(turns, 0); assert.equal(statuses.get("axum-plan"), "Plan: read-only");
  await command(session, "inspect fixture");
  assert.match(requests[0].system, /Axum Plan Mode/);
  const results = session.agent.state.messages.filter(message => message.role === "toolResult");
  assert.deepEqual(results.map(({ toolName, isError }) => [toolName, isError]), [["read", false], ["bash", false], ["write", true], ["bash", true], ["fixture_mutator", true], ["ExitPlanMode", false]]);
  assert.match(results[0].content[0].text, /source evidence/); assert.match(results[1].content[0].text, /source evidence/);
  assert.equal(fs.existsSync(target), false); assert.equal(statuses.get("axum-plan"), "Plan: awaiting review", JSON.stringify({ errors, notices }));
  assert.equal(reviews.length, 1); assert.match(reviews[0].title, /Review the plan/);
  await command(session, "start writing");
  await command(session, "/plan approve");
  assert.match(notices.at(-1), /No plan is ready/); assert.equal(fs.existsSync(target), false);
  await command(session, "revise plan");
  assert.equal(statuses.get("axum-plan"), "Plan: awaiting review");
  assert.equal(reviews.length, 2);
  const separate = await open(sdk.SessionManager.inMemory());
  assert.equal(statuses.get("axum-plan"), undefined);
  await command(separate, "/plan approve"); assert.match(notices.at(-1), /not active/);
  const resumed = await open(sdk.SessionManager.open(manager.getSessionFile(), sessionDir), "rpc");
  assert.equal(statuses.get("axum-plan"), "Plan: awaiting review");
  await command(resumed, "/plan approve", 1);
  assert.equal(fs.readFileSync(target, "utf8"), "approved revision");
  assert.doesNotMatch(resumed.systemPrompt, /Axum Plan Mode/); assert.doesNotMatch(requests.at(-1).prompt, /Original proposal/);
  await command(session, "/plan cancel"); assert.match(notices.at(-1), /No plan was executed/);
  const before = turns;
  await command(session, "/plan approve"); assert.equal(turns, before);
  choice = "Approve and implement";
  const templateMarker = "Edited bundled template fixture";
  fs.appendFileSync(path.join(packageRoot, "plan-prompt.md"), templateMarker + "\n");
  await command(separate, "/plan inspect fixture", 2);
  const builtInPrompt = requests.at(-2).prompt;
  const loadedTemplate = fs.readFileSync(path.join(packageRoot, "plan-prompt.md"), "utf8").trimEnd();
  assert.equal(builtInPrompt, loadedTemplate.replaceAll("{{requirement}}", () => "inspect fixture"));
  assert.match(builtInPrompt, /需求：inspect fixture/);
  assert.match(builtInPrompt, /【理解与调查】[\s\S]*【推荐方案】[\s\S]*【影响复核】[\s\S]*【提交计划】/);
  assert.match(builtInPrompt, /默认给一条推荐实施路线/);
  assert.match(builtInPrompt, /ExitPlanMode 只提交计划，不批准或解除只读/);
  assert.match(builtInPrompt, /<proposed_plan>.*<\/proposed_plan>.*起止标签各自独占一行/);
  assert.doesNotMatch(builtInPrompt, /方案选项≥|计数上限|块内结构固定/);
  assert.ok(builtInPrompt.includes(templateMarker));
  const labeledPrompt = separate.agent.state.messages.find(message => message.role === "user" && message.commandInput === "/plan inspect fixture");
  assert.equal(labeledPrompt?.commandLabel, "/plan");
  assert.equal(fs.readFileSync(target, "utf8"), "approved original");
  assert.equal(fs.existsSync(path.join(root, "rewind-v1")), false, "normal writes do not create rewind snapshots");
  await t.test("keeps a submitted plan reviewable after the model errors", async () => {
    choice = undefined;
    const interrupted = await open(sdk.SessionManager.create(root, sessionDir));
    const reviewCount = reviews.length;
    await command(interrupted, "/plan");
    await command(interrupted, "inspect interruption", 1);
    const toolResult = interrupted.agent.state.messages.find(message => message.role === "toolResult" && message.toolName === "ExitPlanMode");
    const failure = interrupted.agent.state.messages.findLast(message => message.role === "assistant");
    assert.ok(toolResult, "ExitPlanMode must submit before the model fails");
    assert.equal(toolResult.isError, false);
    assert.equal(failure.stopReason, "error");
    assert.equal(statuses.get("axum-plan"), "Plan: awaiting review");
    assert.equal(reviews.length, reviewCount + 1);
    assert.equal(fs.existsSync(interruptedTarget), false);

    const restored = await open(sdk.SessionManager.open(interrupted.sessionManager.getSessionFile(), sessionDir), "rpc");
    assert.equal(statuses.get("axum-plan"), "Plan: awaiting review");
    await command(restored, "/plan approve", 1);
    assert.equal(statuses.get("axum-plan"), undefined);
    assert.equal(fs.readFileSync(interruptedTarget, "utf8"), "approved interrupted plan");
    assert.doesNotMatch(requests.at(-1).system, /Axum Plan Mode/);
  });
  assert.deepEqual(errors, []);
});
