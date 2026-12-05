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
    const request = { pattern: "needle", ignoreCase: mode === "walk", glob: "*.ts" };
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
  for (const ignoreCase of [false, true]) {
    const query = scan(root, { request: { pattern: "needle", ignoreCase } });
    const result = await query.result;
    assert.deepEqual(query.visited, ["bad-\uFFFD.ts"]);
    assert.equal(metrics(result).matches, 1);
    assert.match(text(result), /paths could not be read/);
  }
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
