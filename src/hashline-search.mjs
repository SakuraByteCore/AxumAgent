import { isUtf8 } from "node:buffer";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, readdir } from "node:fs/promises";
import { delimiter, isAbsolute, join, relative, sep } from "node:path";
import { availableParallelism } from "node:os";
import { parentPort, Worker, workerData } from "node:worker_threads";

const SKIP_DIRS = ["node_modules", ".git", ".tmp", "coverage"];
const ROW_LIMIT = 2000;
const PREVIEW_CHARS = 2048;
const MAX_PATH_BYTES = 32 * 1024;
const BYTE_LIMIT = 50 * 1024;
const TIME_LIMIT_MS = 30_000;

async function findRipgrep(binDir) {
  const executable = process.platform === "win32" ? "rg.exe" : "rg";
  for (const dir of [binDir, ...(process.env.PATH ?? "").split(delimiter)]) {
    if (!dir || !isAbsolute(dir)) continue;
    const path = join(dir, executable);
    try {
      await access(path, constants.X_OK);
      return path;
    } catch { /* Another PATH entry may provide rg. */ }
  }
}

// Stay below both native command-line and JS RegExp compilation limits.
const MAX_NATIVE_LITERAL_CHARS = 8192;

// A printable ASCII literal survives BOM stripping and newline normalization.
// Unicode simple folding in rg also covers JS /iu matches for ASCII letters
// (including Kelvin sign and long s). JS still verifies candidate contents.
function nativeLiteral({ pattern, literal }) {
  if (/[^\x20-\x7e]/.test(pattern)) return undefined;
  if (literal || !/[.*+?^${}()|[\]\\]/.test(pattern)) return pattern;
}

const MIN_REGEX_NEEDLE_CHARS = 3;
const MAX_NATIVE_NEEDLES = 64;

// Only recognize literal sequences joined by .* / .+ and top-level OR.
// A literal from every branch is necessary, never sufficient: JS verifies hits.
function nativeNeedles(request, literal) {
  if (literal !== undefined) return literal.length <= MAX_NATIVE_LITERAL_CHARS ? [literal] : undefined;
  const branches = request.pattern.split("|");
  if (branches.length > MAX_NATIVE_NEEDLES) return undefined;
  const needles = [];
  for (const branch of branches) {
    const chunks = branch.replace(/^\^/, "").replace(/\$$/, "").split(/\.\*|\.\+/);
    if (chunks.some(chunk => !chunk || /[^\x20-\x7e]|[.*+?^${}()|[\]\\]/.test(chunk))) return undefined;
    const needle = chunks.reduce((longest, chunk) => chunk.length > longest.length ? chunk : longest, "");
    if (needle.length < MIN_REGEX_NEEDLE_CHARS) return undefined;
    needles.push(needle);
  }
  const unique = [...new Set(needles)];
  return unique.join("").length <= MAX_NATIVE_LITERAL_CHARS ? unique : undefined;
}

function matchLines(lines, matcher, maxMatches) {
  const matches = [];
  for (let i = 0; i < lines.length; i++) {
    if (!matcher.test(lines[i])) continue;
    matches.push(i);
    if (matches.length > maxMatches) break;
  }
  return matches;
}

const REGEX_WORKER = "axum-hashline-regex";
const MAX_IDLE_REGEX_WORKERS = 2;
const REGEX_WORKER_IDLE_MS = 5_000;
const idleRegexWorkers = new Set();

function parkRegexWorker(worker) {
  const entry = { worker };
  entry.retire = () => {
    clearTimeout(entry.expiry);
    idleRegexWorkers.delete(entry);
    worker.off("error", entry.retire).off("exit", entry.retire);
    void worker.terminate();
  };
  worker.unref();
  worker.once("error", entry.retire).once("exit", entry.retire);
  entry.expiry = setTimeout(entry.retire, REGEX_WORKER_IDLE_MS);
  entry.expiry.unref();
  idleRegexWorkers.add(entry);
}

if (workerData?.kind === REGEX_WORKER) {
  let regex;
  let globRegex;
  parentPort.on("message", task => {
    if (task.configuration) {
      const { pattern, glob } = task.configuration;
      regex = pattern && new RegExp(pattern.source, pattern.flags);
      globRegex = glob && new RegExp(glob.source, glob.flags);
    }
    parentPort.postMessage(task.path === undefined
      ? matchLines(task.lines, regex, task.maxMatches) : globRegex.test(task.path));
  });
}

function createMatcher(options, signal) {
  const { request, regex, glob } = options;
  const literal = options.literal;
  // Long ASCII literals need no RegExp. Fold only characters equivalent to
  // ASCII under /iu; toLowerCase() on arbitrary Unicode also folds differently.
  const foldAscii = text => text.replace(/[A-ZſK]+/g, run => run.replaceAll("ſ", "s").toLowerCase());
  const longLiteral = literal?.length > MAX_NATIVE_LITERAL_CHARS;
  const needle = longLiteral && request.ignoreCase ? literal.toLowerCase() : literal;
  const lineMatcher = longLiteral ? {
    test: line => line.length >= needle.length && (request.ignoreCase ? foldAscii(line) : line).includes(needle),
  } : regex;
  // Keep linear searches inline, but allow the deadline to interrupt backtracking.
  const workerPattern = !longLiteral && regex && !request.literal && /[\\*+?{]/.test(regex.source);
  const workerGlob = glob && (glob.source.match(/\.\*/g)?.length ?? 0) > 2;
  const serialize = re => ({ source: re.source, flags: re.flags });
  let worker;
  let isConfigured = false;
  let workerFailed = false;
  function evaluate(task) {
    signal.throwIfAborted();
    if (!worker) {
      const idle = idleRegexWorkers.values().next().value;
      if (idle) {
        clearTimeout(idle.expiry);
        idleRegexWorkers.delete(idle);
        worker = idle.worker;
        worker.off("error", idle.retire).off("exit", idle.retire);
        worker.ref();
      } else worker = new Worker(new URL(import.meta.url), { execArgv: [], workerData: { kind: REGEX_WORKER } });
    }
    return new Promise((resolve, reject) => {
      const finish = (callback, value) => {
        signal.removeEventListener("abort", onAbort);
        worker.off("message", onMatch).off("error", onError).off("exit", onExit);
        callback(value);
      };
      const onMatch = matches => finish(resolve, matches);
      const onError = error => { workerFailed = true; finish(reject, error); };
      const onExit = code => onError(new Error(`Search matcher stopped (exit ${code})`));
      const onAbort = () => onError(signal.reason);
      worker.once("message", onMatch).once("error", onError).once("exit", onExit);
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        const configuration = { pattern: workerPattern && serialize(regex), glob: workerGlob && serialize(glob) };
        worker.postMessage(isConfigured ? task : { ...task, configuration });
        isConfigured = true;
      } catch (error) { onError(error); }
    });
  }
  return {
    match: (lines, maxMatches) => workerPattern ? evaluate({ lines, maxMatches }) : matchLines(lines, lineMatcher, maxMatches),
    includesPath: workerGlob ? path => evaluate({ path }) : path => glob.test(path),
    async close() {
      if (!worker) return;
      if (workerFailed || signal.aborted || idleRegexWorkers.size >= MAX_IDLE_REGEX_WORKERS) await worker.terminate();
      else parkRegexWorker(worker);
    },
  };
}

class NativeSearchError extends Error {}

async function* nativeCandidates(executable, { root, needles, ignoreCase, suffix, signal, maxFileBytes, state }) {
  const threads = Math.min(availableParallelism(), process.platform === "android" ? 2 : 4);
  const args = ["--no-config", "--hidden", "--no-ignore", "--encoding", "none", "--fixed-strings",
    "--files-with-matches", "--line-buffered", "--null", "--max-filesize", String(maxFileBytes), "--threads", String(threads)];
  if (ignoreCase) args.push("--ignore-case");
  if (suffix) args.push("--glob", `**/*${suffix}`);
  for (const dir of SKIP_DIRS) args.push("--glob", `!**/${dir}/**`);
  for (const needle of needles) args.push("-e", needle);
  args.push("--", ".");
  let child;
  try {
    child = spawn(executable, args, { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  } catch (error) {
    throw new NativeSearchError("ripgrep could not start", { cause: error });
  }
  let spawnError;
  child.on("error", error => { spawnError = error; });
  const closed = new Promise(resolve => child.once("close", resolve));
  const stop = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  };
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  try {
    let pending = Buffer.alloc(0);
    for await (const chunk of child.stdout) {
      const records = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let start = 0;
      for (let end; (end = records.indexOf(0, start)) !== -1; start = end + 1) {
        signal.throwIfAborted();
        const name = records.subarray(start, end);
        if (!isUtf8(name)) {
          // Node's string paths cannot round-trip these POSIX filenames.
          state.unreadable = true;
          continue;
        }
        const path = join(root, name.toString());
        const rel = relative(root, path);
        if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) {
          throw new NativeSearchError("ripgrep emitted a path outside the scan root");
        }
        yield path;
      }
      pending = records.subarray(start);
      if (pending.length > MAX_PATH_BYTES) throw new NativeSearchError("ripgrep emitted an oversized path record");
    }
    if (pending.length) throw new NativeSearchError("ripgrep emitted an incomplete path record");
    const code = await closed;
    signal.throwIfAborted();
    if (spawnError || (code !== 0 && code !== 1)) throw new NativeSearchError("ripgrep could not complete the candidate scan", { cause: spawnError });
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
    // On early exit, close the pipe so a paused consumer cannot hold open `close`.
    child.stdout.destroy();
    await closed;
  }
}

async function* walkCandidates(root, { signal, state, suffix }) {
  const dirs = [root];
  while (dirs.length) {
    signal.throwIfAborted();
    const dir = dirs.pop();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true, encoding: "buffer" });
    } catch {
      state.unreadable = true;
      continue;
    }
    for (const entry of entries) {
      signal.throwIfAborted();
      if (!isUtf8(entry.name)) {
        state.unreadable = true;
        continue;
      }
      const name = entry.name.toString();
      if (entry.isFile() && (!suffix || name.endsWith(suffix))) yield join(dir, name);
      else if (entry.isDirectory() && !SKIP_DIRS.includes(name)) dirs.push(join(dir, name));
    }
  }
}

function keepRows(hit, state) {
  const headerBytes = Buffer.byteLength(`=== ${hit.displayPath} ===\n`);
  let bytes = headerBytes;
  const rows = [];
  for (const row of hit.rows) {
    const rowBytes = Buffer.byteLength(row) + 1;
    if (state.rows + rows.length >= ROW_LIMIT) break;
    if (state.bytes + bytes + rowBytes <= BYTE_LIMIT) {
      rows.push(row);
      bytes += rowBytes;
      continue;
    }
    if (rowBytes <= BYTE_LIMIT || state.bytes + bytes + PREVIEW_CHARS * 3 + 4 > BYTE_LIMIT) break;
    // Keep the original anchor; only its display text is shortened.
    const preview = `${row.slice(0, PREVIEW_CHARS).toWellFormed()}…`;
    rows.push(preview);
    bytes += Buffer.byteLength(preview) + 1;
    state.previewed = true;
  }
  if (rows.length < hit.rows.length) state.truncation = "output budget reached";
  if (!rows.length) return;
  state.rows += rows.length;
  state.bytes += bytes;
  state.hits.push({ ...hit, rows, hashes: hit.hashes.slice(0, rows.length) });
}

async function collect(candidates, options, state) {
  for await (const path of candidates) {
    options.signal.throwIfAborted();
    if (state.matchedPaths.has(path)) continue;
    if (options.glob && !await options.includesPath(relative(options.globRoot, path).replace(/\\/g, "/"))) continue;
    const remaining = options.limit - state.matches;
    const hit = await options.search(path, Math.max(1, remaining), options.signal, state, ROW_LIMIT - state.rows, options.match);
    if (!hit) continue;
    state.matchedPaths.add(path);
    if (remaining > 0) {
      keepRows(hit, state);
      state.matches += Math.min(remaining, hit.matchCount);
    }
    if (remaining === 0 || hit.totalMatchCount > hit.matchCount) state.truncation ??= "match limit reached";
    if (state.truncation) break;
  }
}

const emptyScan = () => ({ hits: [], matchedPaths: new Set(), matches: 0, rows: 0, bytes: 0, truncation: undefined, unreadable: false, previewed: false });

export async function searchHashline(options) {
  const { root, isFile, request, binDir, maxFileBytes, record, signal } = options;
  const started = performance.now();
  const timeout = AbortSignal.timeout(options.timeoutMs ?? TIME_LIMIT_MS);
  const scanSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const literal = nativeLiteral(request);
  const matcher = createMatcher({ ...options, literal }, scanSignal);
  const scanOptions = { ...options, signal: scanSignal, match: matcher.match, includesPath: matcher.includesPath };
  const state = emptyScan();
  let backend = isFile ? "direct" : "walk";
  try {
    scanSignal.throwIfAborted();
    if (isFile) await collect([root], scanOptions, state);
    else {
      const suffix = /^(?:\*\*\/)?\*(\.[a-zA-Z0-9_-]+)$/.exec(request.glob ?? "")?.[1];
      const needles = nativeNeedles(request, literal);
      const executable = needles && await findRipgrep(binDir);
      if (executable) {
        backend = "rg";
        let nativeFailed = false;
        const candidates = nativeCandidates(executable, { root, needles, ignoreCase: request.ignoreCase, suffix, signal: scanSignal, maxFileBytes, state });
        // Only a candidate source failure should trigger the fallback, never a Hashline error.
        async function* guardedCandidates() {
          try { yield* candidates; }
          catch (error) {
            scanSignal.throwIfAborted();
            if (!(error instanceof NativeSearchError)) throw error;
            nativeFailed = true;
          }
        }
        await collect(guardedCandidates(), scanOptions, state);
        if (nativeFailed) backend = "walk";
      }
      if (backend === "walk") await collect(walkCandidates(root, { signal: scanSignal, state, suffix }), scanOptions, state);
    }
    scanSignal.throwIfAborted();
  } catch (error) {
    if (!timeout.aborted || signal?.aborted || error !== timeout.reason) throw error;
    state.truncation ??= "time budget reached";
  } finally {
    await matcher.close();
  }
  for (const hit of state.hits) {
    signal?.throwIfAborted();
    await record(hit);
  }
  const notes = [state.truncation, state.unreadable && "one or more paths could not be read", state.previewed && "long line shown as a preview"].filter(Boolean);
  const blocks = state.hits.map(hit => `=== ${hit.displayPath} ===\n${hit.rows.join("\n")}`);
  if (notes.length) blocks.push(`[grep: incomplete results (${notes.join("; ")}). Refine path, glob, or pattern.]`);
  return {
    content: [{ type: "text", text: blocks.join("\n") || "No matches found." }],
    details: { metrics: { matches: state.matches, files: state.hits.length, truncated: notes.length > 0, backend, durationMs: Math.round(performance.now() - started) } },
  };
}
