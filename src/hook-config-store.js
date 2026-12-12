import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { globalHookRoots, selectHookConfigFile, parseHookConfig, resolveManagedHookFile, validateHookFilename, readHookText, assertHookRoot, hookPathExists, MAX_HOOK_BYTES } from "../plugin/pi-companion/hook-config.js";

const hash = content => crypto.createHash("sha256").update(content).digest("hex");
const conflict = message => Object.assign(new Error(message), { status: 409 });
const readExisting = file => hookPathExists(file) ? readHookText(file) : "";
const checkHash = (actual, expected) => {
  if (typeof expected !== "string" || actual !== expected) throw conflict("Hook changed on disk; reload before saving");
};
function checkContent(content) {
  if (typeof content !== "string" || Buffer.byteLength(content) > MAX_HOOK_BYTES) throw new Error("Hook content must be text, at most 256 KiB");
}

// These synchronous operations contain no await gap between version checks and writes.
function atomicWrite(file, content) {
  const temporary = `${file}.axum-${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(temporary, content, { flag: "wx", mode: 0o600 });
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

/** Global-only store. The root is fixed by the server's environment, never request fields. */
export function createHookConfigStore({ env = process.env } = {}) {
  const { root, legacyRoot } = globalHookRoots(env);
  const target = path.join(root, "hooks.json");
  const directory = path.join(root, "hooks");
  function config() {
    assertHookRoot(root);
    const sourcePath = selectHookConfigFile(root, legacyRoot);
    const content = readExisting(sourcePath), targetContent = readExisting(target);
    const document = hookPathExists(sourcePath) ? JSON.parse(content) : { hooks: {} };
    parseHookConfig(document, path.dirname(sourcePath));
    return { root, path: target, sourcePath, legacy: sourcePath !== target, exists: fs.existsSync(sourcePath), hash: hash(targetContent), sourceHash: hash(content), config: document };
  }
  function saveConfig({ config: document, baseHash }) {
    assertHookRoot(root);
    checkHash(hash(readExisting(target)), baseHash);
    const parsed = parseHookConfig(document, root);
    for (const group of parsed.hooks.TaskCompleted ?? []) {
      for (const hook of group.hooks) {
        if (hook.type === "prompt" && hook.promptFile) {
          const text = readHookText(resolveManagedHookFile(root, hook.promptFile));
          if (!text.trim()) throw new Error(`Empty prompt file: ${hook.promptFile}`);
        }
      }
    }
    const content = JSON.stringify(document, null, 2) + "\n";
    checkContent(content);
    fs.mkdirSync(root, { recursive: true });
    atomicWrite(target, content);
    return config();
  }
  function file(name) {
    const filePath = resolveManagedHookFile(root, name);
    const content = readHookText(filePath);
    return { name: validateHookFilename(name), path: filePath, content, hash: hash(content) };
  }
  function files() {
    resolveManagedHookFile(root, "probe.md");
    if (!fs.existsSync(directory)) return { root, directory, files: [] };
    const names = fs.readdirSync(directory).filter(name => {
      try { validateHookFilename(name); return true; } catch { return false; }
    }).sort();
    return { root, directory, files: names.map(name => ({ name, path: resolveManagedHookFile(root, name) })) };
  }
  function createFile({ name, content }) {
    checkContent(content);
    const filePath = resolveManagedHookFile(root, name);
    fs.mkdirSync(directory, { recursive: true });
    try { fs.writeFileSync(filePath, content, { flag: "wx", mode: 0o600 }); }
    catch (error) { if (error.code === "EEXIST") throw conflict("Hook file already exists"); throw error; }
    return file(name);
  }
  function saveFile({ name, content, baseHash }) {
    checkContent(content);
    const current = file(name);
    checkHash(current.hash, baseHash);
    atomicWrite(current.path, content);
    return file(name);
  }
  function deleteFile({ name, baseHash }) {
    const current = file(name);
    checkHash(current.hash, baseHash);
    const active = config(), parsed = parseHookConfig(active.config, path.dirname(active.sourcePath));
    const references = [];
    const commands = [];
    for (const [event, groups] of Object.entries(parsed.hooks)) {
      for (const group of groups) for (const hook of group.hooks) {
        if (hook.type === "command") commands.push(hook);
        else if (hook.promptFile && resolveManagedHookFile(parsed.root, hook.promptFile) === current.path) references.push(`${event}: ${hook.name}`);
      }
    }
    if (references.length) throw conflict(`Hook file is referenced by ${references.join(", ")}; remove the references first`);
    // Shell commands can source files indirectly. Do not pretend substring matching proves safety.
    if (commands.length) throw conflict("Command Hook file usage cannot be proved while command definitions exist; remove those definitions before deleting the file");
    fs.unlinkSync(current.path);
    if (fs.existsSync(current.path)) throw new Error("Hook file still exists after deletion");
    return { deleted: true, name: current.name, path: current.path, ...files() };
  }
  return { config, saveConfig, files, file, createFile, saveFile, deleteFile };
}
