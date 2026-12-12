import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, cp, link, mkdir, mkdtemp, readFile, readlink, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import * as patches from "../src/bundled-pi-patches.js";
import { compileExtensionPackage } from "../src/compile-bundled-extensions.js";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";

const modules = process.env.AXUM_INTEGRATION_NODE_MODULES || getBundledPiNodeModules();
const pluginSource = join(modules, "pi-hashline-edit-pro");
const sdkPath = join(modules, "@earendil-works/pi-coding-agent/dist/index.js");
const hasRuntime = existsSync(join(pluginSource, "src/fs-write.ts")) && existsSync(sdkPath);
const initialEnvironment = new Map(["HOME", "XDG_CONFIG_HOME", "PI_CODING_AGENT_DIR", "PI_OFFLINE"].map(key => [key, process.env[key]]));
const original = "\uFEFFhead\r\nneedle\r\ntail\r\n";
const text = result => result.content.filter(part => part.type === "text").map(part => part.text).join("\n");
const anchor = (result, line) => text(result).split("\n").find(row => row.slice(4) === line)?.slice(0, 3);
const expectedSnapshot = (path, stats) => `v2|${path}|${stats.ino}|${stats.mtimeMs}|${stats.ctimeMs}|${stats.size}`;

async function fixture(t, mode) {
  const root = await mkdtemp(join(process.env.AXUM_FILE_TOOLS_TMPDIR || tmpdir(), "axum-file-tools-"));
  const envKeys = ["HOME", "XDG_CONFIG_HOME", "PI_CODING_AGENT_DIR", "PI_OFFLINE"];
  const previous = envKeys.map(key => initialEnvironment.get(key));
  let session;
  t.after(async () => {
    session?.dispose();
    envKeys.forEach((key, i) => { if (previous[i] === undefined) delete process.env[key]; else process.env[key] = previous[i]; });
    await rm(root, { recursive: true, force: true });
  });
  const agentDir = join(root, "state");
  const plugin = join(root, "plugin");
  await mkdir(agentDir);
  await symlink(modules, join(root, "node_modules"), "junction");
  await cp(pluginSource, plugin, { recursive: true });
  const fsWritePath = join(plugin, "src/fs-write.ts");
  let baselineSource = await readFile(fsWritePath, "utf8");
  baselineSource = baselineSource.replace('import { realpath } from "fs/promises";\n', "")
    .replace(/\n  \/\/ AXUM_HASHLINE_NATIVE_REALPATH_V1[^\n]*\n[\s\S]*?\n  }/, "");
  assert.ok(!baselineSource.includes("AXUM_HASHLINE_NATIVE_REALPATH_V1"));
  assert.equal(baselineSource.split("await lstat(candidatePath)").length, 2);
  baselineSource = baselineSource.replace("await lstat(candidatePath)", "(resolutionLstatCalls++, await lstat(candidatePath))");
  await writeFile(fsWritePath, baselineSource + "\nexport let resolutionLstatCalls = 0;\nexport function resetResolutionLstatCalls() { resolutionLstatCalls = 0; }\n");
  patches.installHashlineSearch(join(plugin, "src"));
  if (mode === "optimized") {
    assert.equal(typeof patches.installHashlineFileOperations, "function", "file-operation patch is implemented");
    assert.equal(patches.installHashlineFileOperations(join(plugin, "src")).patched, true);
    assert.equal(patches.installHashlineFileOperations(join(plugin, "src")).patched, false);
  }
  assert.deepEqual(compileExtensionPackage({ packageRoot: plugin }).collisions, []);
  process.env.HOME = join(root, "home");
  process.env.XDG_CONFIG_HOME = join(root, "config");
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_OFFLINE = "1";
  const sdk = await import(pathToFileURL(sdkPath));
  const core = await import(pathToFileURL(join(modules, "@earendil-works/pi-agent-core/dist/index.js")));
  const settingsManager = sdk.SettingsManager.inMemory();
  const loader = new sdk.DefaultResourceLoader({ cwd: root, agentDir, settingsManager, noExtensions: true,
    noSkills: true, noPromptTemplates: true, noThemes: true, additionalExtensionPaths: [join(plugin, "index.js")] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const created = await sdk.createAgentSession({ cwd: root, agentDir, settingsManager,
    sessionManager: sdk.SessionManager.inMemory(root), resourceLoader: loader });
  session = created.session;
  await session.bindExtensions({ mode: "print" });
  let sequence = 0;
  const call = async (name, arguments_, signal) => {
    const toolCall = { type: "toolCall", id: `file-test-${++sequence}`, name, arguments: arguments_ };
    const assistantMessage = { role: "assistant", content: [toolCall], api: "fixture", provider: "fixture", model: "fixture", stopReason: "toolUse", timestamp: Date.now() };
    const result = await core.runToolCall(toolCall, { tools: session.agent.state.tools, assistantMessage,
      context: { messages: [assistantMessage], tools: session.agent.state.tools },
      beforeToolCall: session.agent.beforeToolCall, afterToolCall: session.agent.afterToolCall, signal });
    return { ...result.result, isError: result.isError };
  };
  const relativePath = "work/one/two/three/four/five/six/seven/eight/sample.txt";
  const target = join(root, relativePath);
  await mkdir(join(target, ".."), { recursive: true });
  await writeFile(target, original);
  return { root, plugin, session, call, target, path: relativePath };
}

async function verifyEditing(f) {
  const read = await f.call("read", { path: f.path, offset: 1, limit: 3 });
  assert.equal(read.isError, false, text(read));
  const needle = anchor(read, "needle");
  assert.ok(needle);
  const grep = await f.call("grep", { path: f.path, pattern: "needle", context: 1 });
  assert.equal(grep.isError, false, text(grep));
  assert.equal(anchor(grep, "needle"), needle, "read and grep serve the same editable anchor");
  assert.ok(read.details.snapshotId);
  assert.equal(read.details.snapshotId, expectedSnapshot(f.target, await stat(f.target)));
  const edit = { path: f.path, remove_from: needle, remove_to: needle, replacement_lines: ["edited"] };
  const replaced = await f.call("replace", edit);
  assert.equal(replaced.isError, false, text(replaced));
  assert.equal(await readFile(f.target, "utf8"), original.replace("needle", "edited"));
  const afterEdit = await f.call("read", { path: f.path, offset: 1, limit: 3 });
  assert.equal(afterEdit.details.snapshotId, expectedSnapshot(f.target, await stat(f.target)));
  assert.notEqual(afterEdit.details.snapshotId, read.details.snapshotId);
  const stale = await f.call("replace", edit);
  assert.equal(stale.isError, true, "old removed anchor must not apply twice");
  assert.equal(await readFile(f.target, "utf8"), original.replace("needle", "edited"));
  assert.equal((await f.call("undo_last_change", { path: f.path })).isError, false);
  assert.equal(await readFile(f.target, "utf8"), original);
  const restored = await f.call("read", { path: f.path, offset: 1, limit: 3 });
  assert.equal(text(restored), text(read));
  assert.equal(restored.details.snapshotId, expectedSnapshot(f.target, await stat(f.target)));
  const head = anchor(restored, "head");
  const inserted = await f.call("insert", { path: f.path, anchor: head, direction: "after", lines: ["added"] });
  assert.equal(inserted.isError, false, text(inserted));
  assert.equal(await readFile(f.target, "utf8"), original.replace("head\r\n", "head\r\nadded\r\n"));
  assert.equal((await f.call("undo_last_change", { path: f.path })).isError, false);
  assert.equal(await readFile(f.target, "utf8"), original);
  const written = await f.call("write", { path: f.path, content: original });
  assert.equal(written.isError, false, text(written));
  assert.match(text(written), /Auto-read \(hashline anchors\)/, "native write must include its real tool_result hook");
  assert.ok(anchor(written, "needle"));
  assert.equal((await f.call("undo_last_change", { path: f.path })).isError, true, "write clears edit undo history");
  const beforeCancel = await readFile(f.target);
  const cancelled = await f.call("write", { path: f.path, content: "must not write" }, AbortSignal.abort(new Error("cancelled")));
  assert.equal(cancelled.isError, true);
  assert.deepEqual(await readFile(f.target), beforeCancel);
}

async function benchmark(f, t, mode) {
  if (!process.env.AXUM_FILE_TOOLS_BENCH) return;
  const large = join(f.root, "large.txt");
  await writeFile(large, Array.from({ length: 12_000 }, (_, i) => `line-${i} content`).join("\n"));
  const samples = Object.fromEntries(["read-small", "read-page", "write-auto-read", "replace", "insert", "undo"].map(label => [label, []]));
  const timed = async (label, action, measured) => {
    const started = performance.now();
    const result = await action();
    assert.equal(result.isError, false, text(result));
    if (measured) samples[label].push(performance.now() - started);
    return result;
  };
  for (let i = 0; i < 13; i++) {
    const measured = i > 0;
    const read = await timed("read-small", () => f.call("read", { path: f.path, offset: 1, limit: 3 }), measured);
    const page = await timed("read-page", () => f.call("read", { path: "large.txt", offset: 5000, limit: 40 }), measured);
    assert.match(text(page), /│line-4999 content/);
    assert.equal(page.details.nextOffset, 5040);
    const written = await timed("write-auto-read", () => f.call("write", { path: f.path, content: original }), measured);
    assert.ok(anchor(written, "needle"));
    const needle = anchor(written, "needle");
    await timed("replace", () => f.call("replace", { path: f.path, remove_from: needle, remove_to: needle, replacement_lines: ["edited"] }), measured);
    assert.equal(await readFile(f.target, "utf8"), original.replace("needle", "edited"));
    await timed("undo", () => f.call("undo_last_change", { path: f.path }), measured);
    assert.equal(await readFile(f.target, "utf8"), original);
    const head = anchor(read, "head");
    await timed("insert", () => f.call("insert", { path: f.path, anchor: head, direction: "after", lines: ["added"] }), measured);
    assert.equal(await readFile(f.target, "utf8"), original.replace("head\r\n", "head\r\nadded\r\n"));
    assert.equal((await f.call("undo_last_change", { path: f.path })).isError, false);
    assert.equal(await readFile(f.target, "utf8"), original);
  }
  for (const [label, times] of Object.entries(samples)) {
    times.sort((a, b) => a - b);
    t.diagnostic(`${mode} real ${label}: p50=${times[5].toFixed(2)}ms p95=${times[11].toFixed(2)}ms (12 samples)`);
  }
}

test("paired real file tool benchmark", { skip: !hasRuntime || !process.env.AXUM_FILE_TOOLS_PAIRED_BENCH, timeout: 60000 }, async t => {
  const fixtures = { baseline: await fixture(t, "baseline"), optimized: await fixture(t, "optimized") };
  const labels = ["read-small", "read-page", "write-auto-read", "replace", "insert", "undo"];
  const samples = Object.fromEntries(Object.keys(fixtures).map(mode => [mode, Object.fromEntries(labels.map(label => [label, []]))]));
  const largeContent = Array.from({ length: 12_000 }, (_, i) => `line-${i} content`).join("\n");
  for (const f of Object.values(fixtures)) await writeFile(join(f.root, "large.txt"), largeContent);
  for (let i = 0; i < 13; i++) {
    for (const mode of i % 2 ? ["optimized", "baseline"] : ["baseline", "optimized"]) {
      const f = fixtures[mode];
      const timed = async (label, action) => {
        const started = performance.now();
        const result = await action();
        assert.equal(result.isError, false, text(result));
        if (i) samples[mode][label].push(performance.now() - started);
        return result;
      };
      const read = await timed("read-small", () => f.call("read", { path: f.path, offset: 1, limit: 3 }));
      const page = await timed("read-page", () => f.call("read", { path: "large.txt", offset: 5000, limit: 40 }));
      assert.match(text(page), /│line-4999 content/);
      assert.equal(page.details.nextOffset, 5040);
      const written = await timed("write-auto-read", () => f.call("write", { path: f.path, content: original }));
      assert.ok(anchor(written, "needle"));
      const needle = anchor(written, "needle");
      await timed("replace", () => f.call("replace", { path: f.path, remove_from: needle, remove_to: needle, replacement_lines: ["edited"] }));
      assert.equal(await readFile(f.target, "utf8"), original.replace("needle", "edited"));
      await timed("undo", () => f.call("undo_last_change", { path: f.path }));
      assert.equal(await readFile(f.target, "utf8"), original);
      const head = anchor(read, "head");
      await timed("insert", () => f.call("insert", { path: f.path, anchor: head, direction: "after", lines: ["added"] }));
      assert.equal(await readFile(f.target, "utf8"), original.replace("head\r\n", "head\r\nadded\r\n"));
      assert.equal((await f.call("undo_last_change", { path: f.path })).isError, false);
      assert.equal(await readFile(f.target, "utf8"), original);
    }
  }
  for (const [mode, groups] of Object.entries(samples)) {
    for (const [label, times] of Object.entries(groups)) {
      times.sort((a, b) => a - b);
      t.diagnostic(`${mode} paired ${label}: p50=${times[5].toFixed(2)}ms p95=${times[11].toFixed(2)}ms (12 alternating samples)`);
    }
  }
});

for (const mode of ["baseline", "optimized"]) {
  test(`file read boundaries ${mode}: empty files, pagination, invalid paths and permissions`, { skip: !hasRuntime, timeout: 60000 }, async t => {
    const f = await fixture(t, mode);
    const written = await f.call("write", { path: "empty.txt", content: "" });
    assert.equal(written.isError, false, text(written));
    const empty = await f.call("read", { path: "empty.txt" });
    assert.equal(empty.isError, false, text(empty));
    const emptyAnchor = anchor(empty, "");
    assert.ok(emptyAnchor);
    const replaced = await f.call("replace", { path: "empty.txt", remove_from: emptyAnchor, remove_to: emptyAnchor, replacement_lines: ["content"] });
    assert.equal(replaced.isError, false, text(replaced));
    assert.equal(await readFile(join(f.root, "empty.txt"), "utf8"), "content");
    assert.equal((await f.call("undo_last_change", { path: "empty.txt" })).isError, false);
    assert.equal(await readFile(join(f.root, "empty.txt"), "utf8"), "");
    assert.equal(text(await f.call("read", { path: "empty.txt" })), text(empty));
    const page = await f.call("read", { path: f.path, offset: 2, limit: 1 });
    assert.ok(anchor(page, "needle"));
    assert.equal(page.details.nextOffset, 3);
    const beyond = await f.call("read", { path: f.path, offset: 20, limit: 1 });
    assert.match(text(beyond), /beyond end of file/);
    const bytes = await readFile(f.target);
    for (const path of ["not-created.txt", "work", "invalid\0path"]) {
      assert.equal((await f.call("read", { path })).isError, true, path);
    }
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      const mode = (await stat(f.target)).mode;
      await chmod(f.target, 0);
      try { assert.equal((await f.call("read", { path: f.path })).isError, true, "native lookup does not bypass read permission"); }
      finally { await chmod(f.target, mode & 0o7777); }
      t.diagnostic("read permission denial and mode restoration verified");
    }
    assert.deepEqual(await readFile(f.target), bytes);
    const beforeExternalWrite = await stat(f.target);
    await writeFile(f.target, original.replace("needle", "NEEDLE"));
    await utimes(f.target, beforeExternalWrite.atime, beforeExternalWrite.mtime);
    assert.equal((await stat(f.target)).size, beforeExternalWrite.size);
    const changed = await f.call("read", { path: f.path });
    assert.ok(anchor(changed, "NEEDLE"), "same-size external edits with restored mtime remain visible");
    assert.equal(anchor(changed, "needle"), undefined);
    assert.equal((await f.call("write", { path: f.path, content: original })).isError, false);
    assert.deepEqual(await readFile(f.target), bytes);
    const unicodePath = "空间 dir/汉字 文件.txt";
    const unicodeWrite = await f.call("write", { path: unicodePath, content: original });
    assert.equal(unicodeWrite.isError, false, text(unicodeWrite));
    const unicodeRead = await f.call("read", { path: unicodePath });
    assert.ok(anchor(unicodeRead, "needle"));
    assert.equal(await readFile(join(f.root, unicodePath), "utf8"), original);
  });
}

for (const mode of ["baseline", "optimized"]) {
  test(`real file tools ${mode}: read, write hooks, replace, insert and undo`, { skip: !hasRuntime, timeout: 60000 }, async t => {
    const f = await fixture(t, mode);
    await verifyEditing(f);
    await benchmark(f, t, mode);
  });
}

for (const mode of ["baseline", "optimized"]) {
  test(`file path contract ${mode}: symlinks, missing paths, hardlinks and stale undo`, { skip: !hasRuntime, timeout: 60000 }, async t => {
    const f = await fixture(t, mode);
    const fsWrite = await import(pathToFileURL(join(f.plugin, "src/fs-write.js")));
    const { resolveTarget } = fsWrite;
    fsWrite.resetResolutionLstatCalls();
    assert.equal(await resolveTarget(f.target), f.target);
    t.diagnostic(`${mode} resolveTarget JS lstat calls: ${fsWrite.resolutionLstatCalls}`);
    if (mode === "optimized" && ["android", "linux"].includes(process.platform)) assert.equal(fsWrite.resolutionLstatCalls, 0);
    else assert.ok(fsWrite.resolutionLstatCalls > 1);
    const alias = join(f.root, "alias.txt");
    await symlink(f.target, alias);
    assert.equal(await resolveTarget(alias), f.target);
    const missing = join(f.root, "work/new/missing.txt");
    assert.equal(await resolveTarget(missing), missing);
    const aliasDir = join(f.root, "alias-dir");
    await symlink(join(f.root, "work"), aliasDir, "dir");
    assert.equal(await resolveTarget(join(aliasDir, "new/missing.txt")), missing);
    assert.equal((await f.call("write", { path: "alias-dir/new/missing.txt", content: "created" })).isError, false);
    assert.equal(await readFile(missing, "utf8"), "created");
    const hard = join(f.root, "hard.txt");
    let hasHardlink = true;
    try { await link(f.target, hard); }
    catch (error) {
      if (!["EACCES", "EPERM", "ENOTSUP"].includes(error.code)) throw error;
      hasHardlink = false;
      t.diagnostic(`hardlink branch unverified: fixture link creation rejected (${error.code})`);
    }
    const before = await stat(f.target);
    const read = await f.call("read", { path: "alias.txt" });
    const needle = anchor(read, "needle");
    assert.equal((await f.call("replace", { path: "alias.txt", remove_from: needle, remove_to: needle, replacement_lines: ["edited"] })).isError, false);
    assert.equal(await readlink(alias), f.target);
    if (hasHardlink) {
      assert.equal((await stat(f.target)).ino, before.ino, "hardlink target is not replaced by a new inode");
      assert.equal(await readFile(hard, "utf8"), original.replace("needle", "edited"));
    }
    assert.equal((await f.call("undo_last_change", { path: f.path })).isError, false);
    const writtenAlias = await f.call("write", { path: "alias.txt", content: original });
    assert.equal(writtenAlias.isError, false, text(writtenAlias));
    assert.equal(await readlink(alias), f.target);
    assert.equal(await readFile(f.target, "utf8"), original);
    assert.ok(anchor(writtenAlias, "needle"));
    if (hasHardlink) assert.equal(await readFile(hard, "utf8"), original);
    const fresh = await f.call("read", { path: f.path });
    const head = anchor(fresh, "head");
    const results = await Promise.all([
      f.call("insert", { path: "alias.txt", anchor: head, direction: "before", lines: ["first"] }),
      f.call("insert", { path: f.path, anchor: head, direction: "before", lines: ["second"] }),
    ]);
    assert.ok(results.every(result => !result.isError), results.map(text).join("\n"));
    const inserted = await readFile(f.target, "utf8");
    assert.equal(inserted.match(/first/g)?.length, 1);
    assert.equal(inserted.match(/second/g)?.length, 1);
    await writeFile(f.target, "external change");
    const stale = await f.call("undo_last_change", { path: "alias.txt" });
    assert.equal(stale.isError, true);
    assert.match(text(stale), /E_UNDO_STALE/);
    assert.equal(await readFile(f.target, "utf8"), "external change");
    const other = join(f.root, "other.txt");
    await writeFile(other, "new target");
    await rm(alias);
    await symlink(other, alias);
    assert.equal(await resolveTarget(alias), other);
    assert.match(text(await f.call("read", { path: "alias.txt" })), /│new target/);
    assert.equal(await readFile(f.target, "utf8"), "external change");
    const loop = join(f.root, "loop");
    await symlink(loop, loop);
    await assert.rejects(resolveTarget(loop), { code: "ELOOP" });
  });
}
