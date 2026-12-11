import fs from "node:fs";
import path from "node:path";
import { getAgentDir } from "./provider-config.js";

export function getSessionsDir(env = process.env) {
  return path.join(getAgentDir(env), "sessions");
}

const MAX_SESSION_EXPORT_BYTES = 3 * 1024 * 1024;

// Resolve a "project/file.jsonl" relative path under sessionsDir, rejecting traversal.
function resolveSessionFile(file, sessionsDir) {
  if (!file || typeof file !== "string") throw new Error("Invalid session file path");
  const resolved = path.resolve(path.join(sessionsDir, file));
  const resolvedBase = path.resolve(sessionsDir);
  if (!resolved.startsWith(resolvedBase + path.sep) && resolved !== resolvedBase) {
    throw new Error("Invalid session file path");
  }
  return resolved;
}

function parseSessionMeta(text) {
  const chunk = text.slice(0, 4096);
  const nl = chunk.indexOf("\n");
  const firstLine = nl === -1 ? chunk : chunk.slice(0, nl);
  if (!firstLine) return null;
  try {
    const obj = JSON.parse(firstLine);
    if (obj.type !== "session") return null;
    return {
      id: obj.id || "",
      timestamp: obj.timestamp || "",
      cwd: obj.cwd || "",
      version: obj.version || null,
    };
  } catch {
    return null;
  }
}

const SESSION_SCAN_CHUNK = 64 * 1024;
const SESSION_SCAN_CONCURRENCY = 16;

async function* sessionChunks(filePath, size, signal) {
  if (size <= SESSION_SCAN_CHUNK) {
    const contents = await fs.promises.readFile(filePath, { encoding: "utf8", signal });
    for (let offset = 0; offset < contents.length; offset += SESSION_SCAN_CHUNK) {
      yield contents.slice(offset, offset + SESSION_SCAN_CHUNK);
    }
    return;
  }
  yield* fs.createReadStream(filePath, { encoding: "utf8", highWaterMark: SESSION_SCAN_CHUNK, signal });
}

async function scanSession(filePath, size, maxSummaryChars, signal) {
  let meta;
  let summary;
  let messageCount = 0;
  let tail = "";
  const scanLine = (line) => {
    if (meta === undefined) {
      meta = parseSessionMeta(line);
      return;
    }
    if (!line.trim()) return;
    let entry;
    try { entry = JSON.parse(line); } catch { return; }
    if (entry?.type !== "message") return;
    messageCount++;
    if (summary !== undefined || entry.message?.role !== "user") return;
    const { content } = entry.message;
    const text = entry.message.commandInput ?? entry.message.commandLabel ?? (typeof content === "string" ? content : Array.isArray(content)
      ? content.find(part => part?.type === "text" && part.text)?.text : undefined);
    if (typeof text === "string") summary = text.slice(0, maxSummaryChars);
  };
  for await (const chunk of sessionChunks(filePath, size, signal)) {
    const lines = (tail + chunk).split("\n");
    tail = lines.pop();
    for (const line of lines) {
      scanLine(line);
      if (meta === null) return null;
    }
  }
  if (tail) scanLine(tail);
  return meta ? { ...meta, summary: summary ?? "", messageCount } : null;
}

function restoreCwdFromDirName(dirName) {
  // Best-effort reverse of cwd → dir-name encoding done by Pi.
  // Only meaningful for display; the original cwd is stored in the session line.
  return dirName ? dirName.replace(/^-+/, "") : "";
}

// Store only list summaries, never transcripts. A fresh directory scan still sees disk changes.
export function createSessionLister({ env = process.env, maxSummaryChars = 200, limitPerProject = 500 } = {}) {
  const sessionsDir = getSessionsDir(env);
  let previous = new Map();
  return async ({ signal } = {}) => {
    let projectEntries;
    try {
      projectEntries = await fs.promises.readdir(sessionsDir, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") {
        previous.clear();
        return { projects: [] };
      }
      throw error;
    }
    const next = new Map();
    const projects = [];
    for (const dir of projectEntries) {
      signal?.throwIfAborted();
      if (!dir.isDirectory()) continue;
      const projectDir = path.join(sessionsDir, dir.name);
      let names;
      try { names = await fs.promises.readdir(projectDir); } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
      const files = names.filter(name => name.endsWith(".jsonl")).sort().reverse().slice(0, limitPerProject);
      const rows = new Array(files.length);
      let cursor = 0;
      await Promise.all(Array.from({ length: Math.min(SESSION_SCAN_CONCURRENCY, files.length) }, async () => {
        while (cursor < files.length) {
          signal?.throwIfAborted();
          const index = cursor++;
          rows[index] = await loadSessionSummary({ dir: dir.name, fileName: files[index], projectDir, maxSummaryChars, signal, previous, next });
        }
      }));
      const sessions = rows.filter(Boolean);
      if (sessions.length) projects.push({ dir: dir.name, cwdHint: sessions[0].cwd || restoreCwdFromDirName(dir.name), count: sessions.length, sessions });
    }
    signal?.throwIfAborted();
    previous = next;
    return { projects };
  };
}

async function loadSessionSummary({ dir, fileName, projectDir, maxSummaryChars, signal, previous, next }) {
  const file = `${dir}/${fileName}`;
  const filePath = path.join(projectDir, fileName);
  let stat;
  try { stat = await fs.promises.stat(filePath); } catch { return; }
  const cached = previous.get(file);
  const revision = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  if (cached?.revision === revision) {
    next.set(file, cached);
    return cached.row;
  }
  let details;
  let cacheable = true;
  try {
    details = stat.isFile() ? await scanSession(filePath, stat.size, maxSummaryChars, signal) : null;
  } catch {
    signal?.throwIfAborted();
    cacheable = false;
  }
  const common = { file, exists: true, size: stat.size, mtime: stat.mtime.toISOString() };
  const row = details ? { ...common, fileName, projectDir: dir, ...details }
    : { ...common, id: "", timestamp: "", cwd: "", summary: "", messageCount: 0 };
  if (cacheable) next.set(file, { revision, row });
  return row;
}

export function listSessions(options) {
  return createSessionLister(options)();
}

function toolResultText(part) {
  const content = part.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && p.type === "text" ? p.text || "" : ""))
      .join("\n");
  }
  return "";
}

export function readSession({ file, env = process.env, skip = 0, maxMessages = 500, maxContentChars = 2000 } = {}) {
  if (!file) throw new Error("file is required");
  const sessionsDir = getSessionsDir(env);
  const filePath = resolveSessionFile(file, sessionsDir);
  if (!fs.existsSync(filePath)) throw new Error("Session file not found");

  const messages = [];
  let totalMessages = 0;
  let sessionMeta = null;
  try {
    const fd = fs.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(65536);
      let leftover = "";
      let pos = 0;
      for (;;) {
        const n = fs.readSync(fd, buf, 0, buf.length, pos);
        if (n === 0) break;
        pos += n;
        leftover += buf.subarray(0, n).toString("utf8");
        const lines = leftover.split("\n");
        leftover = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let obj;
          try { obj = JSON.parse(line); } catch { continue; }
          if (obj.type === "session" && !sessionMeta) {
            sessionMeta = { id: obj.id, timestamp: obj.timestamp, cwd: obj.cwd, version: obj.version };
          }
          if (obj.type !== "message") continue;
          totalMessages += 1;
          if (totalMessages <= skip) continue;
          if (messages.length >= maxMessages) continue;
          const msg = obj.message || {};
          const role = msg.role || "unknown";
          let text = "";
          let thinking = "";
          let toolUse = null;
          let toolInput = "";
          let toolResult = false;
          if (role === "user" && typeof msg.commandLabel === "string") {
            text = msg.commandInput ?? msg.commandLabel;
          } else if (typeof msg.content === "string") {
            text = msg.content;
          } else if (Array.isArray(msg.content)) {
            for (const part of msg.content) {
              if (!part) continue;
              if (part.type === "text") {
                text += (text ? "\n" : "") + (part.text || "");
              } else if (part.type === "thinking") {
                thinking += (thinking ? "\n" : "") + (part.thinking || part.text || "");
              } else if (part.type === "tool_use") {
                toolUse = part.name || "tool";
                toolInput = JSON.stringify(part.input ?? {});
              } else if (part.type === "tool_result") {
                toolResult = true;
                text += (text ? "\n" : "") + toolResultText(part);
              }
            }
          }
          const message = {
            id: obj.id || "",
            role,
            timestamp: obj.timestamp || "",
            parentId: obj.parentId || null,
            text: text.slice(0, maxContentChars),
            truncated: text.length > maxContentChars,
          };
          if (thinking) {
            message.thinking = thinking.slice(0, maxContentChars);
            message.thinkingTruncated = thinking.length > maxContentChars;
          }
          if (toolUse) {
            message.toolUse = toolUse;
            message.toolInput = toolInput.slice(0, maxContentChars);
            message.toolInputTruncated = toolInput.length > maxContentChars;
          }
          if (toolResult) message.toolResult = true;
          messages.push(message);
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    throw new Error(`Failed to read session: ${error.message}`);
  }
  return { file, session: sessionMeta, messages, count: messages.length, total: totalMessages, skip };
}

export function deleteSession({ file, env = process.env } = {}) {
  if (!file) throw new Error("file is required");
  const sessionsDir = getSessionsDir(env);
  const filePath = resolveSessionFile(file, sessionsDir);
  if (!fs.existsSync(filePath)) {
    return { deleted: false, file, reason: "not found" };
  }
  fs.unlinkSync(filePath);

  // Clean up empty parent project directory.
  const parentDir = path.dirname(filePath);
  try {
    const remaining = fs.readdirSync(parentDir);
    if (remaining.length === 0) fs.rmdirSync(parentDir);
  } catch {
    // Best-effort cleanup; ignore errors.
  }

  return { deleted: true, file };
}

export function deleteAllSessions({ env = process.env } = {}) {
  const sessionsDir = getSessionsDir(env);
  const resolvedBase = path.resolve(sessionsDir);
  if (!fs.existsSync(sessionsDir)) return { deleted: 0, total: 0, failed: [] };

  let total = 0;
  let deleted = 0;
  const failed = [];

  for (const entry of fs.readdirSync(sessionsDir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const projectDir = path.join(sessionsDir, entry.name);
    const files = fs.readdirSync(projectDir).filter((f) => f.endsWith(".jsonl"));
    if (files.length === 0) continue;
    total += files.length;
    for (const fileName of files) {
      const filePath = path.join(projectDir, fileName);
      const file = entry.name + "/" + fileName;
      try {
        const resolved = path.resolve(filePath);
        if (!resolved.startsWith(resolvedBase + path.sep) && resolved !== resolvedBase) {
          failed.push({ file, reason: "invalid path" });
          continue;
        }
        fs.unlinkSync(filePath);
        deleted += 1;
      } catch (err) {
        failed.push({ file, reason: err.message });
      }
    }
    try {
      const remaining = fs.readdirSync(projectDir);
      if (remaining.length === 0) fs.rmdirSync(projectDir);
    } catch {
      // Best-effort cleanup; ignore errors.
    }
  }

  return { deleted, total, failed };
}

function pruneEmptyProjectDirs(dirs) {
  for (const dir of dirs) {
    try {
      if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    } catch {
      // Best-effort cleanup; ignore errors.
    }
  }
}

export function deleteSessions({ files, env = process.env } = {}) {
  if (!Array.isArray(files)) throw new Error("files must be an array");
  const sessionsDir = getSessionsDir(env);
  const failed = [];
  const touchedDirs = new Set();
  let deleted = 0;

  for (const raw of files) {
    const file = String(raw ?? "");
    if (!file) {
      failed.push({ file: "", reason: "empty path" });
      continue;
    }
    try {
      const filePath = resolveSessionFile(file, sessionsDir);
      if (!fs.existsSync(filePath)) {
        failed.push({ file, reason: "not found" });
        continue;
      }
      fs.unlinkSync(filePath);
      deleted += 1;
      touchedDirs.add(path.dirname(filePath));
    } catch (err) {
      failed.push({ file, reason: err.message });
    }
  }

  pruneEmptyProjectDirs(touchedDirs);
  return { deleted, total: files.length, failed };
}

export function exportSessions({ files, env = process.env, maxBytes = MAX_SESSION_EXPORT_BYTES } = {}) {
  if (!Array.isArray(files)) throw new Error("files must be an array");
  const sessionsDir = getSessionsDir(env);
  const sessions = [];
  let totalBytes = 0;

  for (const raw of files) {
    const file = String(raw ?? "").trim();
    if (!file) continue;
    const filePath = resolveSessionFile(file, sessionsDir);
    if (!fs.existsSync(filePath)) throw new Error(`Session not found: ${file}`);
    const content = fs.readFileSync(filePath, "utf8");
    const bytes = Buffer.byteLength(content, "utf8");
    totalBytes += bytes;
    sessions.push({ file, bytes, content });
  }

  // Budget the encoded JSON rather than raw session text, which can expand when escaped.
  const encodedBytes = Buffer.byteLength(JSON.stringify(sessions), "utf8");
  if (encodedBytes > maxBytes) {
    throw new Error(
      `Selected sessions are too large to embed in an export (${(encodedBytes / 1048576).toFixed(1)} MB encoded, limit ${(maxBytes / 1048576).toFixed(1)} MB); select fewer records`,
    );
  }

  return { sessions, totalBytes };
}

export function importSessions({ sessions, env = process.env, overwrite = false } = {}) {
  if (!Array.isArray(sessions)) throw new Error("sessions must be an array");
  const sessionsDir = getSessionsDir(env);
  let added = 0;
  let replaced = 0;
  let skipped = 0;
  const failed = [];

  for (const entry of sessions) {
    const file = String(entry?.file ?? "").trim();
    const content = String(entry?.content ?? "");
    if (!file) {
      failed.push({ file: "", reason: "empty path" });
      continue;
    }
    try {
      const filePath = resolveSessionFile(file, sessionsDir);
      const exists = fs.existsSync(filePath);
      if (exists && !overwrite) {
        skipped += 1;
        continue;
      }
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, { mode: 0o600 });
      if (exists) replaced += 1;
      else added += 1;
    } catch (err) {
      failed.push({ file, reason: err.message });
    }
  }

  return { added, replaced, skipped, failed, total: sessions.length };
}
