import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** @typedef {'SessionStart'|'UserPromptSubmit'|'PreToolUse'|'PostToolUse'|'PostToolUseFailure'|'Stop'|'SessionEnd'|'PreCompact'|'PostCompact'|'TaskCompleted'} HookEvent */
/** @typedef {{type:'command', command:string, timeout:number, enabled?:boolean, name?:string}} CommandHook */
/** @typedef {{type:'prompt', name:string, prompt?:string, promptFile?:string, enabled?:boolean}} PromptHook */
/** @typedef {{matcher?:string, hooks:(CommandHook|PromptHook)[]}} HookGroup */
/** @typedef {{disabled:boolean, root:string, hooks:Partial<Record<HookEvent,HookGroup[]>>}} HookConfig */

/** @type {readonly HookEvent[]} */
export const HOOK_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "Stop", "SessionEnd", "PreCompact", "PostCompact", "TaskCompleted"];
export const HOOK_FILE_EXTENSIONS = [".md", ".js", ".sh", ".ps1"];
export const MAX_HOOK_BYTES = 256 * 1024;
const DEFAULT_TIMEOUT_SECONDS = 10;
const MAX_TIMEOUT_SECONDS = 60;
const RESERVED_FILES = new Set(["system.md", "agents.md", "claude.md", "license.md"]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function object(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

/** @param {unknown} value @param {HookEvent} event @returns {CommandHook|PromptHook} */
function parseHandler(value, event) {
  if (!object(value)) throw new Error("Hook handler must be an object");
  if (value.enabled !== undefined && typeof value.enabled !== "boolean") throw new Error("enabled must be boolean");
  if (value.name !== undefined && (typeof value.name !== "string" || !value.name.trim())) throw new Error("Hook name must not be empty");
  if (event === "TaskCompleted") {
    if (value.type !== "prompt") throw new Error("TaskCompleted requires type=prompt");
    if (typeof value.name !== "string" || !value.name.trim()) throw new Error("Prompt hook requires a name");
    const hasPrompt = typeof value.prompt === "string" && Boolean(value.prompt.trim());
    const hasFile = typeof value.promptFile === "string" && Boolean(value.promptFile.trim());
    if (hasPrompt === hasFile || (value.prompt !== undefined && value.promptFile !== undefined)) throw new Error("Choose exactly one non-empty prompt or promptFile");
    if (value.promptFile !== undefined) {
      if (typeof value.promptFile !== "string" || !value.promptFile.startsWith("hooks/")) throw new Error("promptFile must be relative to the configuration root under hooks/");
      validateHookFilename(value.promptFile);
    }
    if (value.timeout !== undefined || value.async || value.asyncRewake) throw new Error("Prompt hooks use the session runtime, not command timeouts or async hooks");
    return { type: "prompt", name: value.name, ...(hasPrompt ? { prompt: String(value.prompt) } : { promptFile: String(value.promptFile) }), enabled: value.enabled };
  }
  if (value.type !== "command" || typeof value.command !== "string" || !value.command.trim()) throw new Error("hooks require type=command and a non-empty command");
  if (value.async || value.asyncRewake) throw new Error("async hooks are not supported");
  const timeout = value.timeout ?? DEFAULT_TIMEOUT_SECONDS;
  if (typeof timeout !== "number" || !Number.isFinite(timeout) || timeout <= 0 || timeout > MAX_TIMEOUT_SECONDS) throw new Error("timeout must be >0 and <=60 seconds");
  return { type: "command", command: value.command, timeout, enabled: value.enabled, ...(typeof value.name === "string" ? { name: value.name } : {}) };
}

/** Validate without discarding the original document stored by the Web editor.
 * @param {unknown} value @param {string} root @returns {HookConfig}
 */
export function parseHookConfig(value, root = "") {
  if (!object(value)) throw new Error("configuration must be an object");
  if (value.disableAllHooks !== undefined && typeof value.disableAllHooks !== "boolean") throw new Error("disableAllHooks must be boolean");
  /** @type {HookConfig} */
  const config = { disabled: value.disableAllHooks === true, root, hooks: {} };
  if (value.hooks === undefined) return config;
  if (!object(value.hooks)) throw new Error("hooks must be an object");
  for (const [name, groups] of Object.entries(value.hooks)) {
    const event = HOOK_EVENTS.find(item => item === name);
    if (!event || !Array.isArray(groups)) throw new Error(`unsupported event or invalid groups: ${name}`);
    config.hooks[event] = groups.map(group => {
      if (!object(group) || !Array.isArray(group.hooks)) throw new Error(`${name} requires hooks arrays`);
      if (group.matcher !== undefined && typeof group.matcher !== "string") throw new Error("matcher must be a regular expression string");
      if (group.matcher && group.matcher !== "*") new RegExp(String(group.matcher));
      return { ...(typeof group.matcher === "string" ? { matcher: group.matcher } : {}), hooks: group.hooks.map(hook => parseHandler(hook, event)) };
    });
  }
  return config;
}

/** @param {NodeJS.ProcessEnv} env */
export function globalHookRoots(env = process.env) {
  const explicit = env.PI_CODING_AGENT_DIR;
  if (explicit) {
    const root = explicit === "~" ? os.homedir() : explicit.startsWith("~/") ? path.join(os.homedir(), explicit.slice(2)) : path.resolve(explicit);
    return { root, legacyRoot: root };
  }
  return { root: path.join(os.homedir(), ".axumAgent", "agent"), legacyRoot: path.join(os.homedir(), ".pi", "agent") };
}

/** Detect dangling symlinks too: an invalid new config must not select a legacy file. */
export const hookPathExists = file => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;

/** @param {string} root */
export function assertHookRoot(root) {
  for (let directory = root; directory !== path.dirname(directory); directory = path.dirname(directory)) {
    if (hookPathExists(directory) && fs.lstatSync(directory).isSymbolicLink()) throw new Error("Hook root must not traverse a symlink");
  }
  if (hookPathExists(root) && !fs.lstatSync(root).isDirectory()) throw new Error("Hook root must be a real directory");
}

/** @param {string} file */
export function readHookText(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error("Hook file must be a regular, non-linked file");
  if (stat.size > MAX_HOOK_BYTES) throw new Error("Hook file exceeds 256 KiB");
  return fs.readFileSync(file, "utf8");
}

/** @param {string} root @param {string} legacyRoot @param {string} filename */
export function selectHookConfigFile(root, legacyRoot, filename = "hooks.json") {
  assertHookRoot(root);
  const target = path.join(root, filename);
  if (hookPathExists(target) || root === legacyRoot) return target;
  assertHookRoot(legacyRoot);
  return path.join(legacyRoot, filename);
}

/** @param {{cwd:string, trusted:boolean, env?:NodeJS.ProcessEnv}} request @returns {HookConfig[]} */
export function readHookConfigs(request) {
  const { root, legacyRoot } = globalHookRoots(request.env);
  const files = [selectHookConfigFile(root, legacyRoot)];
  if (request.trusted) {
    const project = path.join(request.cwd, ".axumAgent"), legacy = path.join(request.cwd, ".pi");
    files.push(selectHookConfigFile(project, legacy), selectHookConfigFile(project, legacy, "hooks.local.json"));
  }
  const configs = [];
  for (const file of files) {
    if (!hookPathExists(file)) continue;
    try {
      const text = readHookText(file), raw = JSON.parse(text);
      // An existing disable switch must still suppress broken lower-priority configs.
      if (object(raw) && raw.disableAllHooks === true) return [{ disabled: true, root: path.dirname(file), hooks: {} }];
      configs.push(parseHookConfig(raw, path.dirname(file)));
    } catch (error) { throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return configs;
}

/** @param {unknown} reference @returns {string} */
export function validateHookFilename(reference) {
  if (typeof reference !== "string") throw new Error("Hook filename is required");
  const name = reference.startsWith("hooks/") ? reference.slice(6) : reference;
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u.test(name) || name.includes("..") || /^(secrets\.|id_rsa)/i.test(name) || RESERVED_FILES.has(name.toLowerCase()) || !HOOK_FILE_EXTENSIONS.includes(path.extname(name).toLowerCase())) throw new Error("Invalid managed Hook filename");
  return name;
}

/** @param {string} root @param {string} reference */
export function resolveManagedHookFile(root, reference) {
  assertHookRoot(root);
  const name = validateHookFilename(reference), directory = path.join(root, "hooks");
  if (hookPathExists(directory) && (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink())) throw new Error("Hooks directory must not be a symlink");
  const file = path.join(directory, name);
  if (hookPathExists(file)) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error("Hook file must be a regular, non-linked file");
  }
  return file;
}

/** @param {PromptHook} hook @param {string} root */
export function loadHookPrompt(hook, root) {
  const prompt = hook.promptFile ? readHookText(resolveManagedHookFile(root, hook.promptFile)) : hook.prompt;
  if (!prompt?.trim()) throw new Error(`Empty prompt for Hook: ${hook.name}`);
  if (Buffer.byteLength(prompt) > MAX_HOOK_BYTES) throw new Error("Hook prompt exceeds 256 KiB");
  return prompt;
}
