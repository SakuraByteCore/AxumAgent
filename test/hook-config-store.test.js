import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createHookConfigStore } from "../src/hook-config-store.js";
import { globalHookRoots, readHookConfigs, parseHookConfig } from "../plugin/pi-companion/hook-config.js";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-hook-store-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agent = path.join(root, "agent"), cwd = path.join(root, "project");
  fs.mkdirSync(cwd);
  const env = { PI_CODING_AGENT_DIR: agent };
  return { root, agent, cwd, env, store: createHookConfigStore({ env }) };
}
const promptConfig = name => ({ preserved: { value: 4 }, hooks: { TaskCompleted: [{ hooks: [{ type: "prompt", name: "Summary", promptFile: `hooks/${name}` }] }] } });

test("global defaults, explicit overrides, file CRUD and conflict preservation", t => {
  assert.equal(globalHookRoots({}).root, path.join(os.homedir(), ".axumAgent", "agent"));
  const { store, agent } = fixture(t);
  assert.equal(store.config().root, agent);
  assert.deepEqual(store.files().files, []);
  const created = store.createFile({ name: "summary.md", content: "first" });
  assert.equal(created.path, path.join(agent, "hooks", "summary.md"));
  assert.throws(() => store.createFile({ name: "summary.md", content: "overwrite" }), /already exists/);
  assert.equal(store.file("summary.md").content, "first");
  const changed = store.saveFile({ name: "summary.md", content: "second", baseHash: created.hash });
  assert.throws(() => store.saveFile({ name: "summary.md", content: "stale", baseHash: created.hash }), /changed on disk/);
  assert.equal(store.file("summary.md").content, "second");
  const document = promptConfig("summary.md");
  const saved = store.saveConfig({ config: document, baseHash: store.config().hash });
  assert.deepEqual(saved.config, document);
  assert.throws(() => store.deleteFile({ name: "summary.md", baseHash: changed.hash }), /referenced by/);
  assert.equal(store.file("summary.md").content, "second");
  store.saveConfig({ config: { hooks: {} }, baseHash: saved.hash });
  assert.equal(store.file("summary.md").content, "second", "deleting a definition retains its file");
  const deleted = store.deleteFile({ name: "summary.md", baseHash: changed.hash });
  assert.equal(deleted.deleted, true); assert.deepEqual(deleted.files, []);
  assert.equal(fs.existsSync(created.path), false);
});

test("invalid config and stale saves preserve the previous file", t => {
  const { store } = fixture(t), initial = store.config();
  const saved = store.saveConfig({ config: { custom: "retained", hooks: {} }, baseHash: initial.hash });
  assert.throws(() => store.saveConfig({ config: { hooks: {} }, baseHash: initial.hash }), /changed on disk/);
  for (const config of [promptConfig("missing.md"), { hooks: { Stop: [{ hooks: [{ type: "prompt", name: "wrong", prompt: "text" }] }] } }]) {
    assert.throws(() => store.saveConfig({ config, baseHash: saved.hash }));
    assert.deepEqual(store.config().config, saved.config);
  }
  store.createFile({ name: "empty.md", content: "" });
  assert.throws(() => store.saveConfig({ config: promptConfig("empty.md"), baseHash: saved.hash }), /Empty prompt/);
  assert.throws(() => store.createFile({ name: "large.md", content: "a".repeat(256 * 1024 + 1) }), /256 KiB/);
});

test("paths, symlinks and hard links cannot expose or overwrite outside files", t => {
  const { store, root, agent } = fixture(t);
  for (const name of ["../escape.md", "/tmp/escape.md", "hooks/../../escape.md", "SYSTEM.md", "AGENTS.md", "private.pem", "nested/file.md"]) assert.throws(() => store.createFile({ name, content: "no" }));
  const outside = path.join(root, "outside.md"); fs.writeFileSync(outside, "outside");
  fs.mkdirSync(path.join(agent, "hooks"), { recursive: true });
  fs.symlinkSync(outside, path.join(agent, "hooks", "link.md"));
  assert.throws(() => store.file("link.md"), /linked/);
  assert.throws(() => store.saveFile({ name: "link.md", content: "bad", baseHash: "none" }));
  const hard = path.join(agent, "hooks", "hard.md");
  fs.writeFileSync(hard, "linked fixture");
  const originalStat = fs.lstatSync;
  // Android rejects hard-link creation; exercise the same metadata guard without weakening it.
  t.mock.method(fs, "lstatSync", (file, ...options) => {
    const stat = originalStat(file, ...options);
    if (String(file) === hard) Object.defineProperty(stat, "nlink", { value: 2 });
    return stat;
  });
  assert.throws(() => store.file("hard.md"), /linked/);
  assert.equal(fs.readFileSync(outside, "utf8"), "outside");
});

test("new project configs win once, invalid new configs never execute the legacy config", t => {
  const { cwd, env } = fixture(t);
  const legacy = path.join(cwd, ".pi"), modern = path.join(cwd, ".axumAgent");
  fs.mkdirSync(legacy); fs.mkdirSync(modern);
  const old = { hooks: { Stop: [{ hooks: [{ type: "command", command: "legacy" }] }] } };
  fs.writeFileSync(path.join(legacy, "hooks.json"), JSON.stringify(old));
  assert.equal(readHookConfigs({ cwd, env, trusted: true })[0].root, legacy);
  fs.writeFileSync(path.join(modern, "hooks.json"), JSON.stringify({ hooks: {} }));
  assert.equal(readHookConfigs({ cwd, env, trusted: true }).length, 1);
  assert.equal(readHookConfigs({ cwd, env, trusted: true })[0].root, modern);
  fs.writeFileSync(path.join(modern, "hooks.json"), "invalid");
  assert.throws(() => readHookConfigs({ cwd, env, trusted: true }), /hooks.json/);
  assert.deepEqual(readHookConfigs({ cwd, env, trusted: false }), []);
  assert.throws(() => parseHookConfig({ hooks: { TaskCompleted: [{ hooks: [{ type: "prompt", name: "both", prompt: "x", promptFile: "hooks/a.md" }] }] } }), /exactly one/);
});

test("script deletion does not guess indirect shell references", t => {
  const { store } = fixture(t);
  const script = store.createFile({ name: "check.sh", content: "echo check" });
  store.saveConfig({ config: { hooks: { Stop: [{ hooks: [{ type: "command", command: "source \"$HOOK_SCRIPT\"" }] }] } }, baseHash: store.config().hash });
  assert.throws(() => store.deleteFile({ name: script.name, baseHash: script.hash }), /usage cannot be proved/);
  assert.equal(store.file(script.name).content, script.content);
});

test("global legacy source and relative references switch once without moving old files", t => {
  const f = fixture(t), home = path.join(f.root, "home");
  t.mock.method(os, "homedir", () => home);
  const roots = globalHookRoots({}); assert.ok(roots.root.startsWith(f.root));
  fs.mkdirSync(path.join(roots.legacyRoot, "hooks"), { recursive: true });
  fs.writeFileSync(path.join(roots.legacyRoot, "hooks.json"), JSON.stringify(promptConfig("summary.md")));
  const legacyFile = path.join(roots.legacyRoot, "hooks/summary.md"); fs.writeFileSync(legacyFile, "legacy");
  const store = createHookConfigStore({ env: {} }), old = store.config();
  assert.equal(old.legacy, true); assert.equal(old.sourcePath, path.join(roots.legacyRoot, "hooks.json"));
  assert.equal(readHookConfigs({ cwd: f.cwd, env: {}, trusted: false })[0].root, roots.legacyRoot);
  store.createFile({ name: "summary.md", content: "modern" });
  const saved = store.saveConfig({ config: old.config, baseHash: old.hash });
  assert.equal(saved.legacy, false); assert.equal(saved.sourcePath, saved.path);
  const configs = readHookConfigs({ cwd: f.cwd, env: {}, trusted: false });
  assert.equal(configs.length, 1); assert.equal(configs[0].root, roots.root);
  assert.equal(fs.readFileSync(legacyFile, "utf8"), "legacy");
  fs.writeFileSync(saved.path, ""); assert.throws(() => store.config(), /JSON/);
  fs.unlinkSync(saved.path); fs.symlinkSync(path.join(f.root, "missing.json"), saved.path);
  assert.throws(() => readHookConfigs({ cwd: f.cwd, env: {}, trusted: false }), /non-linked/);
});

test("managed files reject linked ancestors, credential names and indirect command use", t => {
  const f = fixture(t);
  for (const name of ["secrets.js", "id_rsa.md"]) assert.throws(() => f.store.createFile({ name, content: "no" }), /Invalid/);
  const outside = path.join(f.root, "outside"); fs.mkdirSync(outside);
  const alias = path.join(f.root, "alias"); fs.symlinkSync(outside, alias);
  const linked = createHookConfigStore({ env: { PI_CODING_AGENT_DIR: path.join(alias, "agent") } });
  assert.throws(() => linked.createFile({ name: "file.md", content: "no" }), /symlink/);
  assert.equal(fs.existsSync(path.join(outside, "agent")), false);
  const file = f.store.createFile({ name: "instructions.md", content: "content" });
  f.store.saveConfig({ config: { hooks: { Stop: [{ hooks: [{ type: "command", command: "bash \"$SCRIPT\"" }] }] } }, baseHash: f.store.config().hash });
  assert.throws(() => f.store.deleteFile({ name: file.name, baseHash: file.hash }), /usage cannot be proved/);
  assert.equal(f.store.file(file.name).content, "content");
});

test("promptFile stays relative to the selected config root under hooks", t => {
  const f = fixture(t), file = f.store.createFile({ name: "summary.md", content: "content" });
  const config = { hooks: { TaskCompleted: [{ hooks: [{ type: "prompt", name: "summary", promptFile: file.name }] }] } };
  assert.throws(() => f.store.saveConfig({ config, baseHash: f.store.config().hash }), /under hooks/);
  assert.equal(fs.existsSync(f.store.config().path), false);
  assert.equal(f.store.file(file.name).content, "content");
});
