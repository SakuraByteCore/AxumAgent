import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { RewindStore, fingerprint, getTurn, planRestore, recoverRestore, restoreFiles } from "../plugin/pi-companion/rewind-store.ts";

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-rewind-store-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, "work"), session = path.join(dir, "session.jsonl");
  fs.mkdirSync(root);
  const store = new RewindStore(root, session, dir);
  const journal = store.load();
  const turn = getTurn(journal, "turn");
  const names = ["a.txt", "b.txt"].map(name => path.join(root, name));
  for (const file of names) {
    fs.writeFileSync(file, "original");
    const before = store.snapshot(file);
    fs.writeFileSync(file, "changed");
    turn.files[file] = { before, after: store.snapshot(file) };
  }
  store.save(journal);
  return { root, session, dir, store, journal, names };
}
const contents = names => names.map(file => fs.readFileSync(file, "utf8"));
const options = { isCommitted: () => false };
const native = { skip: process.platform === "win32" };

test("rewind preserves ordinary binary bytes and mode, but refuses special mode bits", native, async t => {
  const { store, root, journal } = fixture(t);
  const executable = path.join(root, "执行.bin");
  const payload = Buffer.from([0, 255, 2, 13, 10]);
  fs.writeFileSync(executable, payload, { mode: 0o751 });
  fs.chmodSync(executable, 0o751);
  const before = store.snapshot(executable);
  fs.writeFileSync(executable, Buffer.from([1]));
  fs.chmodSync(executable, 0o644);
  getTurn(journal, "binary").files[executable] = { before, after: store.snapshot(executable) };
  await store.withLock(() => restoreFiles(store, journal, planRestore(store, journal, ["binary"]), options));
  assert.deepEqual(fs.readFileSync(executable), payload);
  assert.equal(fs.statSync(executable).mode & 0o7777, 0o751);
  fs.chmodSync(executable, 0o4751);
  assert.equal(fs.statSync(executable).mode & 0o7777, 0o4751);
  assert.throws(() => store.snapshot(executable), /Unsupported special file mode/);
});

test("rewind bounds the preview payload before accumulating large new files", native, t => {
  const { root, store, journal } = fixture(t);
  const turn = getTurn(journal, "large");
  const count = 40;
  for (let index = 0; index < count; index++) {
    const file = path.join(root, `large-${index}.bin`);
    fs.writeFileSync(file, Buffer.alloc(512 * 1024, index));
    turn.files[file] = { before: null, after: fingerprint(store.snapshot(file)) };
  }
  const snapshot = t.mock.method(store, "snapshot", store.snapshot.bind(store));
  assert.throws(() => planRestore(store, journal, ["large"]), /Rewind restore size limit reached/);
  assert.ok(snapshot.mock.callCount() < count, "stop reading once the restore is over budget");
  assert.equal(fs.statSync(path.join(root, `large-${count - 1}.bin`)).size, 512 * 1024);
  assert.equal(store.load().transaction, undefined);
});

test("rewind rejects corrupt storage and does not overwrite the journal", native, t => {
  const { store, names } = fixture(t);
  const broken = '{"version":1,';
  fs.writeFileSync(store.journalFile, broken);
  assert.throws(() => store.withLock(() => store.load()), SyntaxError);
  assert.equal(fs.readFileSync(store.journalFile, "utf8"), broken);
  assert.deepEqual(contents(names), ["changed", "changed"]);
});

test("rewind rejects conflicting plans before touching any file", native, async t => {
  const { store, journal, names } = fixture(t);
  const plan = planRestore(store, journal, ["turn"]);
  fs.writeFileSync(names[1], "user edit");
  await assert.rejects(restoreFiles(store, journal, plan, options), /Rewind conflicts: .*b\.txt/);
  assert.deepEqual(contents(names), ["changed", "user edit"]);
  assert.equal(store.load().transaction, undefined);
});

test("rewind rolls back the first file when the second restore fails", native, async t => {
  const { store, journal, names } = fixture(t);
  const replace = store.replace.bind(store);
  t.mock.method(store, "replace", (file, from, to) => {
    if (file === names[1]) throw new Error("fixture failure before second write");
    return replace(file, from, to);
  });
  await assert.rejects(restoreFiles(store, journal, planRestore(store, journal, ["turn"]), options), /fixture failure/);
  assert.deepEqual(contents(names), ["changed", "changed"]);
  assert.equal(store.load().transaction, undefined);
  assert.equal(store.load().turns.length, 1);
});

test("rewind detects a killed transaction and refuses to recover over new user edits", native, t => {
  const { store, names, root, session, dir } = fixture(t);
  const url = new URL("../plugin/pi-companion/rewind-store.ts", import.meta.url).href;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { RewindStore, planRestore, restoreFiles } from ${JSON.stringify(url)};
    const store = new RewindStore(...process.argv.slice(1));
    const journal = store.load();
    const write = store.replace.bind(store);
    store.replace = (...args) => { write(...args); process.kill(process.pid, "SIGKILL"); };
    await store.withLock(() => restoreFiles(store, journal, planRestore(store, journal, ["turn"]), { isCommitted: () => false }));
  `, root, session, dir], { timeout: 5000, encoding: "utf8" });
  assert.equal(result.signal, "SIGKILL", result.stderr);
  assert.deepEqual(contents(names), ["original", "changed"]);
  assert.equal(store.load().transaction.next, 1);
  fs.writeFileSync(names[1], "new user edit");
  assert.throws(() => store.withLock(() => recoverRestore(store, store.load(), false)), /Interrupted rewind conflicts: .*b\.txt/);
  assert.deepEqual(contents(names), ["original", "new user edit"]);
  fs.writeFileSync(names[1], "changed");
  store.withLock(() => recoverRestore(store, store.load(), false));
  assert.deepEqual(contents(names), ["changed", "changed"]);
  assert.equal(store.load().transaction, undefined);
});

test("rewind rolls back when conversation commit fails before persisting", native, async t => {
  const { store, journal, names } = fixture(t);
  const plan = planRestore(store, journal, ["turn"]);
  await assert.rejects(store.withLock(() => restoreFiles(store, journal, plan, {
    ...options, commit: async () => { throw new Error("fixture commit failure"); },
  })), /fixture commit failure/);
  assert.deepEqual(contents(names), ["changed", "changed"]);
  assert.equal(store.load().transaction, undefined);
  assert.deepEqual(planRestore(store, store.load(), ["turn"]), plan);
});

test("rewind resumes a committed transaction without rolling back restored files", native, async t => {
  const { store, journal, names } = fixture(t);
  const plan = planRestore(store, journal, ["turn"]);
  const save = store.save.bind(store);
  let committedId;
  const failCleanup = t.mock.method(store, "save", next => {
    if (!next.transaction) throw new Error("fixture cleanup failure");
    save(next);
  });
  await assert.rejects(store.withLock(() => restoreFiles(store, journal, plan, {
    commit: async id => { committedId = id; }, isCommitted: id => id === committedId,
  })), /fixture cleanup failure/);
  assert.deepEqual(contents(names), ["original", "original"]);
  assert.equal(store.load().transaction.id, committedId);
  failCleanup.mock.restore();
  store.withLock(() => recoverRestore(store, store.load(), true));
  assert.deepEqual(contents(names), ["original", "original"]);
  assert.equal(store.load().transaction, undefined);
  assert.deepEqual(store.load().turns, []);
});

test("rewind keeps its journal private and excludes protected files and links", native, t => {
  const { dir, root, store, names } = fixture(t);
  fs.writeFileSync(path.join(root, ".env.test"), "fixture-placeholder");
  fs.writeFileSync(path.join(dir, "outside.txt"), "outside");
  fs.symlinkSync(dir, path.join(root, "linked-dir"));
  const excluded = [".env.test", "../outside.txt", "linked-dir/outside.txt", ".git/config"];
  try { fs.linkSync(names[0], path.join(root, "hard.txt")); excluded.push("hard.txt", "a.txt"); }
  catch (error) {
    if (process.platform !== "android" || error.code !== "EACCES") throw error;
    t.diagnostic("Android denied creating the hard-link fixture; filesystem coverage is limited to symlinks here.");
  }
  for (const file of excluded) {
    assert.throws(() => store.snapshot(file), /Outside the workspace|Protected path|Unsupported file or link/, file);
  }
  assert.equal(fs.statSync(store.folder).mode & 0o777, 0o700);
  assert.equal(fs.statSync(store.journalFile).mode & 0o777, 0o600);
  assert.equal(new RewindStore(root, path.join(dir, "other.jsonl"), dir).load().turns.length, 0);
});
