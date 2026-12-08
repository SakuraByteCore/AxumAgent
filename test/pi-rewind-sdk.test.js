import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";
import { compileExtensionPackage } from "../src/compile-bundled-extensions.js";
import { registerRewind } from "./fixtures/legacy-rewind.ts";
import { planRestore, RewindStore } from "../plugin/pi-companion/rewind-store.ts";

const FILES = "Restore tracked files only";
const CHAT = "Rewind conversation only";
const BOTH = "Restore tracked files and rewind conversation";

test("compiled companion rewinds real Pi turns and tracks core and Hashline edits", { skip: process.platform === "win32" }, async t => {
  const modules = getBundledPiNodeModules();
  const load = spec => import(pathToFileURL(path.join(modules, spec, "dist/index.js")));
  const [sdk, ai] = await Promise.all([load("@earendil-works/pi-coding-agent"), load("@earendil-works/pi-ai")]);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "axum-rewind-sdk-"));
  const cwd = path.join(base, "work"), agentDir = path.join(base, "agent"), packageRoot = path.join(base, "companion");
  fs.mkdirSync(cwd); fs.mkdirSync(agentDir);
  fs.cpSync("plugin/pi-companion", packageRoot, { recursive: true });
  fs.symlinkSync(modules, path.join(base, "node_modules"), "junction");
  assert.ok(compileExtensionPackage({ packageRoot }).compiled.includes("rewind-store.ts"));
  const env = { HOME: base, USERPROFILE: base, XDG_CONFIG_HOME: path.join(base, "config"), PI_CODING_AGENT_DIR: agentDir, PI_COMPANION_ZEN_SYNC_DISABLE: "1", PI_COMPANION_KILO_SYNC_DISABLE: "1" };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    fs.rmSync(base, { recursive: true, force: true });
  });
  const runtime = await sdk.ModelRuntime.create({ modelsPath: null, authPath: path.join(agentDir, "auth.json"), refreshOnCreate: false });
  runtime.registerProvider("fixture", { api: "openai-completions", apiKey: "offline-fixture", baseUrl: "http://invalid.local",
    models: [{ id: "fixed", name: "fixed", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128000, maxTokens: 4096 }] });
  const settings = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
  const sessionDir = path.join(agentDir, "sessions");
  const notices = [], errors = [], panels = [];
  let select = () => undefined;
  let script = [];
  const stream = async (model, context) => {
    const last = context.messages.findLastIndex(message => message.role === "user");
    const results = context.messages.slice(last + 1).filter(message => message.role === "toolResult");
    const action = script[results.length];
    const call = typeof action === "function" ? action(results.at(-1)) : action;
    const content = call ? [{ type: "toolCall", id: `call-${results.length}`, name: call[0], arguments: call[1] }] : [{ type: "text", text: "done" }];
    const msg = { role: "assistant", content, api: model.api, provider: model.provider, model: model.id, stopReason: call ? "toolUse" : "stop", timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const output = new ai.AssistantMessageEventStream(); output.push({ type: "done", reason: msg.stopReason, message: msg }); output.end(msg); return output;
  };
  async function open(manager, { hashline = false, legacy = true } = {}) {
    let planStatus;
    const loader = new sdk.DefaultResourceLoader({ cwd, agentDir, settingsManager: settings, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true,
      additionalExtensionPaths: [path.join(packageRoot, "index.js"), ...(hashline ? [path.join(modules, "pi-hashline-edit-pro", "index.js")] : [])],
      extensionFactories: legacy ? [pi => registerRewind(pi, () => planStatus !== undefined)] : [] });
    await loader.reload();
    const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, modelRuntime: runtime, model: runtime.getModel("fixture", "fixed"), settingsManager: settings, sessionManager: manager });
    t.after(() => session.dispose());
    await session.bindExtensions({ mode: "tui", uiContext: { notify: text => notices.push(text), select: (title, options) => { panels.push({ title, options }); return Promise.resolve(select(title, options)); },
      setStatus: (key, value) => { if (key === "axum-plan") planStatus = value; } },
      commandContextActions: { navigateTree: (id, options) => session.navigateTree(id, options) }, onError: error => errors.push(error) });
    session.agent.streamFunction = stream;
    return session;
  }
  const users = session => session.sessionManager.getBranch().filter(entry => entry.type === "message" && entry.message.role === "user").map(entry => entry.message.content[0].text);
  const read = file => fs.readFileSync(path.join(cwd, file), "utf8");
  const write = (file, content) => fs.writeFileSync(path.join(cwd, file), content);
  const tool = (name, args) => [name, args];
  async function run(session, prompt, actions, expectedErrors = []) {
    script = actions; await session.prompt(prompt); await session.waitForIdle();
    const last = session.agent.state.messages.findLastIndex(message => message.role === "user");
    assert.deepEqual(session.agent.state.messages.slice(last + 1).filter(message => message.role === "toolResult").map(message => [message.toolName, message.isError]),
      actions.map((action, i) => [typeof action === "function" ? action.toolName : action[0], expectedErrors.includes(i)]));
    script = [];
  }
  async function rewind(session, turn, mode, beforeConfirm) {
    panels.length = 0;
    select = (_title, options) => {
      if (panels.length === 1) return options.find(option => option.endsWith(turn));
      beforeConfirm?.(options);
      assert.ok(options.includes(mode), JSON.stringify({ panels, notices, errors }));
      return mode;
    };
    await session.prompt("/rewind");
    assert.equal(panels.length, 2, JSON.stringify({ notices, errors }));
    return panels[1];
  }

  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  write("a.txt", "staged baseline\n");
  git("add", "--", "a.txt");
  const initialIndex = git("ls-files", "--stage");
  write("a.txt", "user baseline\n");
  write("unrelated.txt", "leave me intact\n");
  const primary = await open(sdk.SessionManager.create(cwd, sessionDir));
  await run(primary, "turn one", [tool("write", { path: "a.txt", content: "one\n" }), tool("write", { path: "b.txt", content: "created\n" })]);
  await run(primary, "turn two", [tool("edit", { path: "a.txt", edits: [{ oldText: "one", newText: "two" }] })]);
  assert.equal(read("a.txt"), "two\n");
  const saved = primary.sessionManager.getSessionFile();
  primary.dispose();
  const resumed = await open(sdk.SessionManager.open(saved, sessionDir));
  const preview = await rewind(resumed, "turn two", FILES);
  assert.match(preview.title, /Restore a\.txt/);
  assert.equal(read("a.txt"), "one\n"); assert.equal(read("b.txt"), "created\n");
  assert.deepEqual(users(resumed), ["turn one", "turn two"]);
  await run(resumed, "turn three", [tool("write", { path: "a.txt", content: "three\n" })]);
  const cancelled = await rewind(resumed, "turn one", "Cancel");
  assert.match(cancelled.title, /Remove b\.txt/); assert.equal(read("a.txt"), "three\n");
  await rewind(resumed, "turn one", BOTH);
  assert.equal(read("a.txt"), "user baseline\n"); assert.equal(fs.existsSync(path.join(cwd, "b.txt")), false);
  assert.deepEqual(users(resumed), []);
  assert.equal(git("ls-files", "--stage"), initialIndex);
  assert.equal(read("unrelated.txt"), "leave me intact\n");
  assert.ok(resumed.sessionManager.getEntries().some(entry => entry.type === "message" && entry.message.role === "user"));
  resumed.dispose();
  const reopened = await open(sdk.SessionManager.open(saved, sessionDir));
  assert.deepEqual(users(reopened), []);
  await run(reopened, "chat only", [tool("write", { path: "a.txt", content: "keep\n" })]);
  await rewind(reopened, "chat only", CHAT);
  assert.equal(read("a.txt"), "keep\n"); assert.deepEqual(users(reopened), []);
  await run(reopened, "new branch", []);
  const isolated = await rewind(reopened, "new branch", "Cancel");
  await reopened.prompt("/rewind unexpected-argument");
  assert.match(notices.at(-1), /Use \/rewind with no arguments/);
  assert.equal(read("a.txt"), "keep\n");
  assert.deepEqual(users(reopened), ["new branch"]);
  const empty = await open(sdk.SessionManager.inMemory(cwd));
  panels.length = 0;
  await empty.prompt("/rewind");
  assert.equal(panels.length, 0);
  assert.match(notices.at(-1), /No user turns/);
  await run(empty, "ephemeral turn", [tool("write", { path: "ephemeral.txt", content: "keep" })]);
  const ephemeral = await rewind(empty, "ephemeral turn", CHAT);
  assert.deepEqual(ephemeral.options, [CHAT, "Cancel"]);
  assert.match(ephemeral.title, /File rewind needs a persistent session/);
  assert.equal(read("ephemeral.txt"), "keep");
  assert.deepEqual(users(empty), []);
  assert.deepEqual(isolated.options, [CHAT, "Cancel"]);

  const hashlineSession = await open(sdk.SessionManager.create(cwd, sessionDir), { hashline: true });
  write("hash.txt", "seed\n");
  const anchor = result => result.content.map(part => part.text ?? "").join("\n").match(/([a-z0-9]{3})│(?:seed|altered)/i)?.[1];
  const replace = result => ["replace", { path: "hash.txt", remove_from: anchor(result), remove_to: anchor(result), replacement_lines: ["altered"] }]; replace.toolName = "replace";
  const insert = result => ["insert", { path: "hash.txt", anchor: anchor(result), direction: "after", lines: ["inserted"] }]; insert.toolName = "insert";
  await run(hashlineSession, "hashline writes", [tool("read", { path: "hash.txt" }), replace, tool("read", { path: "hash.txt" }), insert]);
  assert.equal(read("hash.txt"), "altered\ninserted\n");
  await rewind(hashlineSession, "hashline writes", FILES);
  assert.equal(read("hash.txt"), "seed\n");
  await run(hashlineSession, "hashline prepares undo", [tool("read", { path: "hash.txt" }), replace]);
  assert.equal(read("hash.txt"), "altered\n");
  await run(hashlineSession, "hashline undo", [tool("undo_last_change", { path: "hash.txt" })]);
  assert.equal(read("hash.txt"), "seed\n");
  await rewind(hashlineSession, "hashline undo", BOTH);
  assert.equal(read("hash.txt"), "altered\n");
  assert.deepEqual(users(hashlineSession), ["hashline writes", "hashline prepares undo"]);
  const failedSession = await open(sdk.SessionManager.create(cwd, sessionDir));
  await run(failedSession, "failed edit", [tool("edit", { path: "a.txt", edits: [{ oldText: "not present", newText: "wrong" }] })], [0]);
  const failed = await rewind(failedSession, "failed edit", "Cancel");
  assert.match(failed.title, /No tracked file changes/);
  assert.deepEqual(failed.options, [CHAT, "Cancel"]);
  await run(failedSession, "tracked edit before plan", [tool("write", { path: "plan.txt", content: "changed" })]);
  await failedSession.prompt("/plan");
  const plan = await rewind(failedSession, "tracked edit before plan", "Cancel");
  assert.match(plan.title, /File rewind is unavailable in plan mode/);
  assert.deepEqual(plan.options, [CHAT, "Cancel"]);
  assert.equal(read("plan.txt"), "changed");

  const conflictSession = await open(sdk.SessionManager.create(cwd, sessionDir));
  write("conflict.txt", "before");
  await run(conflictSession, "conflict and exclusions", [tool("write", { path: "conflict.txt", content: "tracked" }),
    tool("write", { path: "new.txt", content: "tracked" }), tool("write", { path: ".env.fixture", content: "placeholder-only" }),
    tool("bash", { command: "printf shell-only > shell.txt" })]);
  const conflict = await rewind(conflictSession, "conflict and exclusions", FILES, () => write("conflict.txt", "user after preview"));
  assert.match(conflict.title, /Not restored: \.env\.fixture/);
  assert.match(conflict.title, /Not restored: bash/);
  assert.match(notices.at(-1), /Rewind conflicts: .*conflict\.txt/);
  assert.equal(read("conflict.txt"), "user after preview");
  assert.equal(read("new.txt"), "tracked");
  assert.equal(read("shell.txt"), "shell-only");
  assert.deepEqual(users(conflictSession), ["conflict and exclusions"]);
  const snapshots = fs.readdirSync(path.join(agentDir, "rewind-v1")).filter(file => file.endsWith(".json"));
  for (const file of snapshots) assert.ok(!fs.readFileSync(path.join(agentDir, "rewind-v1", file), "utf8").includes(Buffer.from("placeholder-only").toString("base64")));
  await t.test("upgraded sessions recover interrupted restores without re-registering rewind", async () => {
    for (const committed of [false, true]) {
      const oldSession = await open(sdk.SessionManager.create(cwd, sessionDir));
      const file = `upgrade-${committed}.txt`;
      write(file, "original\n");
      await run(oldSession, "legacy tracked edit", [tool("write", { path: file, content: "changed\n" })]);
      const sessionFile = oldSession.sessionManager.getSessionFile();
      const store = new RewindStore(cwd, sessionFile, agentDir);
      const journal = store.load();
      const plan = planRestore(store, journal, journal.turns.map(turn => turn.id));
      assert.equal(plan.files.length, 1);
      const id = `interrupted-${committed}`;
      store.save({ ...journal, transaction: { id, files: plan.files, turns: plan.turns, next: 1 } });
      for (const file of plan.files) store.replace(file.path, file.from, file.to);
      if (committed) oldSession.sessionManager.appendCustomEntry("axum-rewind-commit-v1", id);
      assert.equal(read(file), "original\n");
      oldSession.dispose();

      const recovered = await open(sdk.SessionManager.open(sessionFile, sessionDir), { legacy: false, hashline: true });
      assert.equal(recovered.extensionRunner.getCommand("rewind"), undefined);
      assert.ok(!recovered.extensionRunner.getRegisteredCommands().some(command => command.invocationName === "rewind"));
      assert.equal(read(file), committed ? "original\n" : "changed\n");
      assert.ok(notices.at(-1)?.includes("Recovered an interrupted rewind transaction."));
      assert.equal(store.load().transaction, undefined);
      assert.deepEqual(users(recovered), ["legacy tracked edit"]);
      const finishedJournal = fs.readFileSync(store.journalFile);
      await run(recovered, "normal write after upgrade", [tool("write", { path: file, content: "new\n" })]);
      assert.equal(read(file), "new\n");
      assert.deepEqual(fs.readFileSync(store.journalFile), finishedJournal);
    }
  });
  assert.deepEqual(errors, []);
});
