import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { searchHashline } from "../src/hashline-search.mjs";
import { installHashlineSearch } from "../src/bundled-pi-patches.js";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";
import { compileExtensionPackage } from "../src/compile-bundled-extensions.js";

async function sandbox(t) {
  const root = await mkdtemp(join(tmpdir(), "axum-hashline-search-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

const text = result => result.content[0].text;
const metrics = result => result.details.metrics;
const hasRg = spawnSync("rg", ["--version"], { windowsHide: true }).status === 0;

function scan(root, overrides = {}) {
  const records = [];
  const visited = [];
  const result = searchHashline({
    root, globRoot: root, request: { pattern: "needle" }, maxFileBytes: 1024 * 1024, limit: 2,
    record: hit => records.push(hit),
    search: async (file, remaining) => {
      visited.push(basename(file));
      const lines = (await readFile(file, "utf8")).split(/\r?\n/).filter(line => line.includes("needle"));
      if (!lines.length) return;
      const rows = lines.slice(0, remaining).map(line => `h01│${line}`);
      return { displayPath: basename(file), rows, hashes: rows.map(() => "h01"), matchCount: rows.length, totalMatchCount: lines.length };
    },
    ...overrides,
  });
  return { result, records, visited };
}

async function seed(root, count, bytes = 0) {
  const body = "x".repeat(bytes);
  for (let start = 0; start < count; start += 100) {
    const dir = bytes ? join(root, `group-${start}`) : root;
    if (bytes) await mkdir(dir);
    await Promise.all(Array.from({ length: Math.min(100, count - start) }, (_, i) => writeFile(join(dir, `noise-${start + i}.data`), body)));
  }
}

for (const mode of ["native", "walk"]) {
  test(`hashline ${mode}: hidden/ignored text, exact limit and byte cap`, { skip: mode === "native" && !hasRg }, async t => {
    const root = await sandbox(t);
    const request = { pattern: mode === "walk" ? "needl[e]" : "needle", glob: "*.ts" };
    await mkdir(join(root, ".hidden"));
    await mkdir(join(root, "node_modules"));
    await writeFile(join(root, ".gitignore"), ".hidden/\n");
    await writeFile(join(root, "ignore.data"), "needle\n");
    await writeFile(join(root, "node_modules", "skip.ts"), "needle\n");
    await writeFile(join(root, ".hidden", "a.ts"), "needle\nneedle\n");
    await writeFile(join(root, ".hidden", "b.ts"), "irrelevant\n");
    const exact = scan(root, { request, glob: /\.ts$/ });
    const result = await exact.result;
    const { durationMs, ...scanMetrics } = metrics(result);
    assert.ok(Number.isInteger(durationMs) && durationMs >= 0);
    assert.deepEqual(scanMetrics, { matches: 2, files: 1, truncated: false, backend: mode === "native" ? "rg" : "walk" });
    assert.match(text(result), /a\.ts/);
    assert.equal(exact.records.length, 1);
    assert.ok(!exact.visited.includes("skip.ts") && !exact.visited.includes("ignore.data"));
    if (mode === "native") assert.deepEqual(exact.visited, ["a.ts"]);

    const overflow = await scan(root, { request, glob: /\.ts$/, limit: 1 }).result;
    assert.match(text(overflow), /match limit reached/);
    assert.equal(metrics(overflow).matches, 1);

    await writeFile(join(root, ".hidden", "a.ts"), `needle ${"宽".repeat(10000)}\nneedle ${"宽".repeat(10000)}\n`);
    const capped = scan(root, { request, glob: /\.ts$/ });
    assert.match(text(await capped.result), /output budget reached/);
    assert.equal(capped.records[0].hashes.length, 1);
  });
}

test("regex literal alternatives avoid reading unrelated candidates", { skip: !hasRg }, async t => {
  const root = await sandbox(t);
  await seed(root, 1200, 2048);
  await writeFile(join(root, "match.ts"), "needle\n");
  const fast = scan(root, { request: { pattern: "needle|absent_needle" } });
  const result = await fast.result;
  assert.equal(metrics(result).backend, "rg");
  assert.deepEqual(fast.visited, ["match.ts"]);
  const slow = scan(root, { request: { pattern: "(needle|absent_needle)" } });
  const reference = await slow.result;
  assert.equal(metrics(reference).backend, "walk");
  assert.equal(slow.visited.length, 1201);
  assert.deepEqual(result.content, reference.content);
  t.diagnostic(`regex candidate reads: walk=${slow.visited.length}, rg=${fast.visited.length}`);
  if (process.env.AXUM_HASHLINE_REGEX_BENCH) {
    const samples = { rg: [], walk: [] };
    for (let i = 0; i < 9; i++) {
      for (const backend of i % 2 ? ["walk", "rg"] : ["rg", "walk"]) {
        const pattern = backend === "rg" ? "needle|absent_needle" : "(needle|absent_needle)";
        const sample = await scan(root, { request: { pattern } }).result;
        assert.deepEqual(sample.content, reference.content);
        samples[backend].push(metrics(sample).durationMs);
      }
    }
    for (const [backend, times] of Object.entries(samples)) {
      times.sort((a, b) => a - b);
      t.diagnostic(`${backend}: p50=${times[4]}ms p95=${times[8]}ms (9 samples, alternating order)`);
    }
  }
});

test("synchronous native launch failure falls back for ignore-case searches", { skip: !hasRg || !["android", "linux"].includes(process.platform) }, async t => {
  const root = await sandbox(t);
  await writeFile(join(root, "a.txt"), "needle\n");
  // Linux rejects a single environment entry larger than 32 pages at exec.
  const key = "AXUM_HASHLINE_TEST_OVERSIZED_ENV";
  const previous = process.env[key];
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  process.env[key] = "x".repeat(2 * 1024 * 1024);
  const probe = spawnSync("rg", ["--version"]);
  assert.equal(probe.error?.code, "E2BIG");
  const result = await scan(root, { request: { pattern: "needle", ignoreCase: true } }).result;
  assert.equal(metrics(result).backend, "walk");
  assert.equal(metrics(result).matches, 1);
  assert.match(text(result), /h01│needle/);
});

test("missing or unlaunchable rg takes offline walk; timeout is not a zero-hit result", async t => {
  const root = await sandbox(t);
  const bin = join(root, "bin");
  await mkdir(bin);
  const saved = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => { if (saved === undefined) delete process.env.PATH; else process.env.PATH = saved; });
  await writeFile(join(root, "a.ts"), "needle\n");
  assert.equal(metrics(await scan(root).result).backend, "walk");
  await writeFile(join(bin, process.platform === "win32" ? "rg.exe" : "rg"), "not an executable\n", { mode: 0o755 });
  assert.match(text(await scan(root).result), /h01│needle/);
  const timed = await scan(root, {
    timeoutMs: 80, request: { pattern: "needle", ignoreCase: true },
    search: (_file, _remaining, signal) => new Promise((_, reject) => {
      const keepAlive = setTimeout(() => reject(new Error("timeout did not signal")), 1000);
      const onAbort = () => { clearTimeout(keepAlive); reject(signal.reason); };
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    }),
  }).result;
  assert.match(text(timed), /incomplete results \(time budget reached\)/);
  const abort = AbortSignal.abort(new Error("test cancel"));
  await assert.rejects(scan(root, { signal: abort }).result, /test cancel/);
});


test("cancelling an active native search reaps the child before returning", { skip: process.platform === "win32" }, async t => {
  const root = await sandbox(t);
  const bin = join(root, "bin");
  const pidPath = join(root, "scanner.pid");
  await mkdir(bin);
  await writeFile(join(bin, "rg"), `#!${process.execPath}
require("node:fs").writeFileSync(${JSON.stringify(pidPath)}, String(process.pid));
setInterval(() => {}, 1000);
`, { mode: 0o755 });
  const controller = new AbortController();
  const { result } = scan(root, { binDir: bin, signal: controller.signal });
  // Install rejection handling before polling for the live child.
  const aborted = assert.rejects(result, /native search cancelled/);
  let pid;
  try {
    for (let i = 0; i < 200 && !pid; i++) {
      if (existsSync(pidPath)) pid = Number(await readFile(pidPath, "utf8"));
      if (!pid) await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(pid, "native search process started");
    process.kill(pid, 0);
  } finally {
    controller.abort(new Error("native search cancelled"));
    await aborted;
  }
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
});


test("a malformed native path stream falls back without losing or duplicating hits", { skip: process.platform === "win32" }, async t => {
  const root = await sandbox(t);
  const bin = join(root, "bin");
  await mkdir(bin);
  await writeFile(join(root, "a.ts"), "needle\n");
  await writeFile(join(root, "b.ts"), "needle\n");
  await writeFile(join(bin, "rg"), `#!${process.execPath}\nprocess.stdout.write("./a.ts\\0./b.ts");\n`, { mode: 0o755 });
  const query = scan(root, { binDir: bin, limit: 3, glob: /\.ts$/ });
  const result = await query.result;
  assert.equal(metrics(result).backend, "walk");
  assert.equal(metrics(result).truncated, false);
  assert.equal(metrics(result).matches, 2);
  assert.deepEqual(query.visited, ["a.ts", "b.ts"]);
});

test("undecodable POSIX filenames cannot alias valid Unicode paths", { skip: process.platform === "win32" }, async t => {
  const root = await sandbox(t);
  await writeFile(Buffer.concat([Buffer.from(root + "/bad-"), Buffer.from([255]), Buffer.from(".ts")]), "needle\n");
  await writeFile(join(root, "bad-\uFFFD.ts"), "needle\n");
  for (const pattern of ["needle", "needl[e]"]) {
    const query = scan(root, { request: { pattern } });
    const result = await query.result;
    assert.deepEqual(query.visited, ["bad-\uFFFD.ts"]);
    assert.equal(metrics(result).matches, 1);
    assert.match(text(result), /paths could not be read/);
  }
});

test("reused regex workers reset patterns and keep concurrent searches isolated", async t => {
  const root = await sandbox(t);
  const run = (pattern, lines, overrides = {}) => scan(root, {
    isFile: true, request: { pattern }, regex: new RegExp(pattern, "u"),
    search: async (_file, remaining, _signal, _state, _budget, match) => {
      const indices = await match(lines, remaining);
      if (!indices.length) return;
      const rows = indices.map(i => `h01│${lines[i]}`);
      return { displayPath: "fixture", rows, hashes: rows.map(() => "h01"), matchCount: rows.length, totalMatchCount: rows.length };
    },
    ...overrides,
  }).result;
  assert.equal(metrics(await run("^a+$", ["aaa", "bbb"])).matches, 1);
  assert.match(text(await run("^b+$", ["aaa", "bbb"])), /│bbb/);
  const [first, second] = await Promise.all([run("^a+$", ["aaa"]), run("^b+$", ["bbb"])]);
  assert.match(text(first), /│aaa/);
  assert.match(text(second), /│bbb/);
  const [timed, healthy] = await Promise.all([
    run("^(a+)+b$", ["a".repeat(32)], { timeoutMs: 100 }),
    run("^b+$", ["bbb"]),
  ]);
  assert.match(text(timed), /time budget reached/);
  assert.match(text(healthy), /│bbb/);
  await assert.rejects(run("abc+", ["abc"], { regex: { source: "[+", flags: "u" } }), /Invalid regular expression/);
  assert.match(text(await run("^a+$", ["aaa"])), /│aaa/);
});

test("idle regex workers do not keep a completed process alive", () => {
  const helper = new URL("../src/hashline-search.mjs", import.meta.url).href;
  const script = `
    import { searchHashline } from ${JSON.stringify(helper)};
    await searchHashline({ root: '.', isFile: true, request: { pattern: '^a+$' }, regex: /^a+$/u, limit: 1,
      record() {}, async search(_path, remaining, _signal, _state, _budget, match) {
        if ((await match(['aaa'], remaining)).length !== 1) throw new Error('wrong match');
      } });
    console.log('completed with idle worker');
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8", timeout: 3000, env: { ...process.env, NODE_OPTIONS: "" },
  });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
  assert.match(child.stdout, /completed with idle worker/);
});

test("regex worker pool is bounded and expires idle workers", () => {
  const helper = new URL("../src/hashline-search.mjs", import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    import { Worker } from 'node:worker_threads';
    import { searchHashline } from ${JSON.stringify(helper)};
    let retired = 0;
    const terminate = Worker.prototype.terminate;
    Worker.prototype.terminate = function() { retired++; return terminate.call(this); };
    await Promise.all(Array.from({ length: 3 }, () => searchHashline({
      root: '.', isFile: true, request: { pattern: '^a+$' }, regex: /^a+$/u, limit: 1, record() {},
      async search(_path, remaining, _signal, _state, _budget, match) { assert.equal((await match(['aaa'], remaining)).length, 1); }
    })));
    assert.equal(retired, 1, 'only two healthy workers remain idle');
    await new Promise(resolve => setTimeout(resolve, 5200));
    assert.equal(retired, 3, 'idle workers actually expired');
    console.log('pool bound and expiry verified');
  `;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8", timeout: 8000, env: { ...process.env, NODE_OPTIONS: "" },
  });
  assert.equal(child.status, 0, child.stderr || child.error?.message);
  assert.match(child.stdout, /pool bound and expiry verified/);
});

test("regex time budget and cancellation leave the main loop responsive", async t => {
  const root = await sandbox(t);
  const request = { pattern: "^(a+)+b$" };
  const options = {
    request, regex: new RegExp(request.pattern, "u"), isFile: true,
    search: async (_file, maxMatches, _signal, _state, _budget, match) => {
      await match(["a".repeat(32)], maxMatches);
      assert.fail("expensive regex finished before interruption");
    },
  };
  const start = performance.now();
  const timed = await scan(root, { ...options, timeoutMs: 300 }).result;
  assert.match(text(timed), /time budget reached/);
  assert.ok(performance.now() - start < 2500, "timeout returned without blocking the event loop");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("stop regex")), 300);
  try { await assert.rejects(scan(root, { ...options, signal: controller.signal }).result, /stop regex/); }
  finally { clearTimeout(timer); }
});


test("complex glob shares the search deadline and retains wildcard semantics", async t => {
  const root = await sandbox(t);
  await writeFile(join(root, "a".repeat(40)), "needle\n");
  await writeFile(join(root, "a1b2c.ts"), "needle\n");
  const request = { pattern: "needle", ignoreCase: true };
  const start = performance.now();
  const slow = await scan(root, { request, timeoutMs: 300, glob: new RegExp("^" + ".*a".repeat(14) + "Z$") }).result;
  assert.match(text(slow), /time budget reached/);
  assert.ok(performance.now() - start < 2500);
  const normal = await scan(root, { request, glob: /^.*a.*b.*c\.ts$/ }).result;
  assert.equal(metrics(normal).matches, 1);
  assert.match(text(normal), /a1b2c\.ts/);
});

const modules = process.env.AXUM_INTEGRATION_NODE_MODULES || getBundledPiNodeModules();
const hashline = join(modules, "pi-hashline-edit-pro");
const sdkPath = join(modules, "@earendil-works/pi-coding-agent/dist/index.js");
const hasRuntime = existsSync(join(hashline, "src/grep.ts")) && existsSync(sdkPath);

test("bundled Pi binds patched grep, finds matches past 4000 files and edits with served anchors", { skip: !hasRuntime, timeout: 60000 }, async t => {
  const root = await sandbox(t);
  const agentDir = join(root, "state");
  const plugin = join(root, "plugin");
  const fixture = join(root, "fixture");
  await mkdir(agentDir);
  await mkdir(join(fixture, "child"), { recursive: true });
  await symlink(modules, join(root, "node_modules"), "junction");
  await cp(hashline, plugin, { recursive: true });
  installHashlineSearch(join(plugin, "src"));
  assert.equal(installHashlineSearch(join(plugin, "src")).patched, false);
  assert.equal(compileExtensionPackage({ packageRoot: plugin }).collisions.length, 0);
  process.env.PI_CODING_AGENT_DIR = agentDir;
  process.env.PI_OFFLINE = "1";
  const sdk = await import(pathToFileURL(sdkPath).href);
  const settingsManager = sdk.SettingsManager.inMemory();
  const loader = new sdk.DefaultResourceLoader({ cwd: root, agentDir, settingsManager, noExtensions: true, noSkills: true,
    noPromptTemplates: true, noThemes: true, additionalExtensionPaths: [join(plugin, "index.js")] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await sdk.createAgentSession({ cwd: root, agentDir, settingsManager, sessionManager: sdk.SessionManager.inMemory(root), resourceLoader: loader });
  t.after(() => session.dispose());
  await session.bindExtensions({ mode: "print" });
  const grep = session.agent.state.tools.find(tool => tool.name === "grep");
  const replace = session.agent.state.tools.find(tool => tool.name === "replace");
  const path = "fixture/child/match.ts";
  const target = join(root, path);
  await writeFile(target, "\uFEFFneedle\r\nnext\r\n");
  const query = { path: "fixture", pattern: "needle", glob: "*.ts", context: 1 };
  const reference = await grep.execute("direct", { ...query, path });
  assert.equal(metrics(reference).backend, "direct");
  await seed(fixture, 4100);
  const result = await grep.execute("large", query);
  assert.equal(text(result), text(reference));
  assert.equal(metrics(result).truncated, false);
  if (hasRg) assert.equal(metrics(result).backend, "rg");
  const regex = await grep.execute("regex", { ...query, pattern: "^NEED(L)E$", ignoreCase: true });
  assert.equal(text(regex), text(reference));
  assert.equal(metrics(regex).backend, "walk");
  assert.equal(text(await grep.execute("miss", { ...query, pattern: "unique_absent_needle" })), "No matches found.");
  if (process.env.AXUM_HASHLINE_TOOL_BENCH) {
    for (const [label, args] of [
      ["literal-direct", { ...query, path }],
      ["regex-direct", { ...query, path, pattern: "^ne+dle$" }],
      ["regex-directory", { ...query, pattern: "^ne+dle$" }],
    ]) {
      const times = [];
      for (let i = 0; i < 10; i++) {
        const started = performance.now();
        const sample = await grep.execute(`tool-bench-${label}`, args);
        assert.deepEqual(sample.content, reference.content);
        if (i) times.push(performance.now() - started);
      }
      times.sort((a, b) => a - b);
      t.diagnostic(`real Hashline ${label}: p50=${times[4].toFixed(2)}ms p95=${times[8].toFixed(2)}ms (9 samples)`);
    }
  }
  const foldedPath = "fixture/child/fold.txt";
  await writeFile(join(root, foldedPath), "Skip\nſKip\nskıp\n");
  for (const literal of [false, true]) {
    const args = { pattern: "SKIP", ignoreCase: true, literal, glob: "*.txt" };
    const direct = await grep.execute("fold-direct", { ...args, path: foldedPath });
    assert.equal(metrics(direct).matches, 2);
    assert.match(text(direct), /│Skip\n.*│ſKip/);
    assert.doesNotMatch(text(direct), /skıp/);
    const folded = await grep.execute("fold-dir", { ...args, path: "fixture" });
    assert.equal(text(folded), text(direct));
    assert.equal(metrics(folded).truncated, false);
    if (hasRg) assert.equal(metrics(folded).backend, "rg");
  }
  await t.test("regex prefilters retain JS semantics, context, limits and editable anchors", async () => {
    const dir = "regex-fixture";
    const path = `${dir}/sample.txt`;
    const target = join(root, path);
    await mkdir(join(root, dir));
    const original = "\uFEFFneedle\r\nneedlex\r\nprefix needle\r\nfoo bar\r\nbar foo\r\nfoobar\r\nFOO BAR\r\nſKip\r\nskıp\r\nother\r\n";
    await writeFile(target, original);
    const cases = [
      ["needle|other", "rg"], ["^needle$", "rg"], ["foo.*bar", "rg"],
      ["^foo.+bar$|^needle$", "rg"], ["SKIP|absent", "rg"],
      ["foo.*bar|bar.*foo", "rg"], ["^absent$|^missing$", "rg"],
      ["needle|needle", "rg"], ["needle|x", "walk"], ["needle|.*", "walk"],
      ["(needle|other)", "walk"], ["foo.*", "walk"], ["foo?", "walk"],
      ["[a-z]+", "walk"], ["(?<=prefix )needle", "walk"], ["needle|空", "walk"],
      ["foo\\.bar|needle", "walk"], ["needle".repeat(1400) + "|other", "walk"],
      [Array(65).fill("needle").join("|"), "walk"],
    ];
    for (const [pattern, backend] of cases) {
      for (const ignoreCase of [false, true]) {
        for (const limit of [1, 100]) {
          const args = { path: dir, pattern, ignoreCase, limit, context: 1 };
          const actual = await grep.execute("regex-filter", args);
          const reference = await grep.execute("regex-reference", { ...args, path });
          assert.deepEqual(actual.content, reference.content, `${pattern}, ignoreCase=${ignoreCase}, limit=${limit}`);
          assert.equal(metrics(actual).backend, backend === "rg" && hasRg ? "rg" : "walk", pattern);
          assert.equal(metrics(actual).matches, metrics(reference).matches, pattern);
          assert.equal(metrics(actual).truncated, metrics(reference).truncated, pattern);
        }
      }
    }
    const args = { path: dir, pattern: "^needle$|^foo.*bar$", context: 1 };
    const before = await grep.execute("regex-before", args);
    const anchor = text(before).match(/^(.{3})│needle$/m)?.[1];
    assert.ok(anchor);
    await replace.execute("regex-edit", { path, remove_from: anchor, remove_to: anchor, replacement_lines: ["changed"] });
    assert.equal(await readFile(target, "utf8"), original.replace("needle\r\n", "changed\r\n"));
    const after = await grep.execute("regex-after", args);
    assert.equal(metrics(after).matches, metrics(before).matches - 1);
    const undo = session.agent.state.tools.find(tool => tool.name === "undo_last_change");
    await undo.execute("regex-undo", { path });
    assert.equal(await readFile(target, "utf8"), original);
    assert.deepEqual((await grep.execute("regex-restored", args)).content, before.content);
  });
  await t.test("case-folded-only candidates serve editable anchors and preserve undo bytes", async () => {
    const path = "fixture/child/fold-only.txt";
    const target = join(root, path);
    const original = "\uFEFFbefore\r\nſKip\r\nafter\r\n";
    await writeFile(target, original);
    const args = { pattern: "SKIP", ignoreCase: true, glob: "**/fold-only.txt", context: 1 };
    const direct = await grep.execute("fold-only-direct", { ...args, path });
    const directory = await grep.execute("fold-only-directory", { ...args, path: "fixture" });
    assert.equal(metrics(directory).backend, hasRg ? "rg" : "walk");
    assert.equal(metrics(directory).matches, 1);
    assert.equal(text(directory), text(direct));
    assert.match(text(directory), /│before\n.*│ſKip\n.*│after$/);
    const anchor = text(directory).match(/^(.{3})│ſKip$/m)?.[1];
    assert.ok(anchor);
    const edit = { path, remove_from: anchor, remove_to: anchor, replacement_lines: ["edited"] };
    assert.match(text(await replace.execute("fold-only-edit", edit)), /Successfully replaced/);
    assert.equal(await readFile(target, "utf8"), "\uFEFFbefore\r\nedited\r\nafter\r\n");
    assert.equal(text(await grep.execute("fold-only-edited", { ...args, path: "fixture" })), "No matches found.");
    const undo = session.agent.state.tools.find(tool => tool.name === "undo_last_change");
    assert.match(text(await undo.execute("fold-only-undo", { path })), /Undone last change/);
    assert.equal(await readFile(target, "utf8"), original);
    assert.equal(text(await grep.execute("fold-only-restored", { ...args, path: "fixture" })), text(directory));
    assert.equal(text(await grep.execute("fold-only-case-sensitive", { ...args, path: "fixture", ignoreCase: false })), "No matches found.");
  });
  await t.test("oversized native arguments fall back without losing literal matches", async () => {
    const path = "fixture/child/long-query.txt";
    const pattern = "X".repeat(140_000) + "[SKIP]";
    const prefix = "x".repeat(140_000);
    await writeFile(join(root, path), `${prefix}[skıp]\n${prefix}[ſKip]`);
    const args = { pattern, ignoreCase: true, literal: true, glob: "**/long-query.txt" };
    const direct = await grep.execute("long-query-direct", { ...args, path });
    assert.equal(metrics(direct).matches, 1);
    const directory = await grep.execute("long-query-directory", { ...args, path: "fixture" });
    assert.equal(metrics(directory).backend, "walk");
    assert.deepEqual(directory.content, direct.content);
    const sensitive = await grep.execute("long-query-sensitive", { ...args, path: "fixture", ignoreCase: false });
    assert.equal(text(sensitive), "No matches found.");
    await writeFile(join(root, path), pattern);
    const exact = await grep.execute("long-query-exact", { ...args, path: "fixture", ignoreCase: false });
    assert.equal(metrics(exact).matches, 1);
    assert.match(text(exact), /long line shown as a preview/);
  });
  const anchor = text(result).match(/^(.{3})│needle$/m)?.[1];
  assert.ok(anchor);
  const edit = { path, remove_from: anchor, remove_to: anchor, replacement_lines: ["edited"] };
  assert.match(text(await replace.execute("edit", edit)), /Successfully replaced/);
  assert.equal(await readFile(target, "utf8"), "\uFEFFedited\r\nnext\r\n");
  const stale = await replace.execute("stale", edit).catch(error => ({ content: [{ text: String(error) }] }));
  assert.doesNotMatch(text(stale), /Successfully replaced/);
  assert.equal(await readFile(target, "utf8"), "\uFEFFedited\r\nnext\r\n");

  const invalidQueries = [
    [null, /E_BAD_SHAPE/], [{ pattern: "" }, /E_BAD_SHAPE/], [{ pattern: "[" }, /Invalid pattern/],
    [{ pattern: "needle", glob: 1 }, /E_BAD_SHAPE/], [{ pattern: "needle", path: 42 }, /E_BAD_SHAPE/],
    [{ pattern: "needle", path: "a\0b" }, /E_BAD_SHAPE/], [{ pattern: "needle", ignoreCase: "true" }, /E_BAD_SHAPE/],
    [{ pattern: "needle", literal: 1 }, /E_BAD_SHAPE/], [{ pattern: "needle", unexpected: true }, /E_BAD_SHAPE/],
    [{ pattern: "needle", limit: 0 }, /E_BAD_SHAPE/], [{ pattern: "needle", limit: 2 ** 53 }, /E_BAD_SHAPE/],
    [{ pattern: "needle", context: -1 }, /E_BAD_SHAPE/], [{ pattern: "needle", path: "missing.ts" }, /E_NOT_FOUND/],
  ];
  for (const [request, error] of invalidQueries) await assert.rejects(grep.execute("invalid", request), error);

  const clippedPath = "fixture/child/long.ts";
  const clippedFile = join(root, clippedPath);
  await writeFile(clippedFile, `needle ${"📌".repeat(15_000)} tail\n`);
  const clipped = await grep.execute("clip", { pattern: "needle", path: clippedPath });
  assert.match(text(clipped), /long line shown as a preview/);
  assert.ok(metrics(clipped).truncated);
  assert.ok(Buffer.byteLength(text(clipped)) < 50 * 1024);
  const longAnchor = text(clipped).match(/^(.{3})│needle /m)?.[1];
  assert.ok(longAnchor);
  await replace.execute("clip-edit", { ...edit, path: clippedPath, remove_from: longAnchor, remove_to: longAnchor });
  assert.equal(await readFile(clippedFile, "utf8"), "edited\n");
  await writeFile(target, "needle\nneeedle\n");
  const quantified = await grep.execute("quantified", { ...query, pattern: "^ne+dle$", context: 0 });
  assert.equal(metrics(quantified).backend, "walk");
  assert.equal(metrics(quantified).matches, 2);
  assert.match(text(quantified), /│neeedle/);

  const edge = join(fixture, "edge");
  await mkdir(edge);
  await writeFile(join(edge, "空 格.ts"), "[literal]\rUnicode café\n");
  await writeFile(join(edge, "binary.ts"), Buffer.from("[literal]\0binary"));
  if (process.platform !== "win32") await symlink(join(edge, "空 格.ts"), join(edge, "alias.ts"));
  const [literalHit, unicodeHit, absent] = await Promise.all([
    grep.execute("literal", { path: "fixture/edge", pattern: "[literal]", literal: true }),
    grep.execute("unicode", { path: "fixture/edge", pattern: "CAFÉ", ignoreCase: true }),
    grep.execute("absent", { path: "fixture/edge", pattern: "missing" }),
  ]);
  assert.equal(metrics(literalHit).matches, 1);
  assert.match(text(literalHit), /空 格\.ts/);
  assert.doesNotMatch(text(literalHit), /alias\.ts|binary\.ts/);
  assert.equal(metrics(unicodeHit).matches, 1);
  assert.match(text(unicodeHit), /Unicode café/);
  assert.equal(text(absent), "No matches found.");

  await t.test("case-insensitive limits preserve exact counts and context", async () => {
    const path = "fixture/edge/limits.txt";
    await writeFile(join(root, path), "\uFEFFbefore\rSKIP\rſKip\rafter");
    const args = { pattern: "skip", ignoreCase: true, glob: "*.txt", context: 1 };
    for (const limit of [1, 2, 3]) {
      const direct = await grep.execute("limits-direct", { ...args, limit, path });
      const directory = await grep.execute("limits-directory", { ...args, limit, path: "fixture/edge" });
      assert.deepEqual(directory.content, direct.content);
      assert.equal(metrics(directory).matches, Math.min(limit, 2));
      assert.equal(metrics(directory).truncated, limit === 1);
      if (limit === 1) assert.match(text(directory), /match limit reached/);
      else assert.match(text(directory), /│before\n.*│SKIP\n.*│ſKip\n.*│after$/);
    }
  });

  const benchmark = process.env.AXUM_HASHLINE_BENCH;
  if (benchmark) {
    const scenarios = [
      ["frequent", { path: "fixture", pattern: "needle", limit: 10 }, 10],
      ["late", { path: "fixture", pattern: "needle" }, 12],
      ["miss", { path: "fixture", pattern: "unique_absent_needle" }, 0],
    ];
    const selected = scenarios.find(([label]) => label === (benchmark === "1" ? "frequent" : benchmark));
    assert.ok(selected, "unknown AXUM_HASHLINE_BENCH scenario");
    await writeFile(target, "needle\n".repeat(12));
    await seed(fixture, 45_900, 5700);
    {
      const [label, args, matches] = selected;
      const samples = [];
      for (let i = 0; i < 31; i++) {
        const start = performance.now();
        const sample = await grep.execute(`bench-${label}-${i}`, args);
        const elapsed = performance.now() - start;
        assert.equal(metrics(sample).matches, matches);
        assert.equal(metrics(sample).backend, "rg");
        if (i) samples.push(elapsed);
      }
      samples.sort((a, b) => a - b);
      t.diagnostic(`${label}: p50=${samples[14].toFixed(1)}ms p95=${samples[28].toFixed(1)}ms`);
    }
  }
});
