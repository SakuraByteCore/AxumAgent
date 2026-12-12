import { spawn } from "node:child_process";
import { HOOK_EVENTS, readHookConfigs } from "./hook-config.js";
import type { HookEvent, CommandHook, HookGroup } from "./hook-config.js";

export { HOOK_EVENTS };
export type { HookEvent };
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
export type HookRequest = {
  event: HookEvent; cwd: string; sessionId: string; transcriptPath?: string;
  trusted: boolean; fields?: JsonObject; matchNames?: string[]; signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
};
export type HookResult = {
  blocked: boolean; reason: string; context: string[]; warnings: string[];
  updatedInput?: JsonObject;
};
const OUTPUT_LIMIT_BYTES = 256 * 1024;
const BLOCKING_EVENTS = new Set<HookEvent>(["PreToolUse", "UserPromptSubmit"]);
const CONTROLLABLE_EVENTS = new Set<HookEvent>([...BLOCKING_EVENTS, "Stop", "PreCompact"]);
const CONTEXT_EVENTS = new Set<HookEvent>(["SessionStart", "UserPromptSubmit"]);
const TOOL_ALIASES: Record<string, string> = { bash: "Bash", powershell: "PowerShell", read: "Read", edit: "Edit", write: "Write", grep: "Grep", find: "Glob", ls: "LS" };

function object(value: Json): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function matches(group: HookGroup, request: HookRequest): boolean {
  if (!group.matcher || group.matcher === "*" || request.event === "Stop" || request.event === "UserPromptSubmit") return true;
  const names = [...(request.matchNames ?? [])];
  const toolName = request.fields?.tool_name;
  if (typeof toolName === "string") names.push(toolName, TOOL_ALIASES[toolName] ?? toolName);
  return names.some((name) => new RegExp(group.matcher!).test(name));
}

async function execute(command: CommandHook, request: HookRequest, input: string): Promise<{ code: number; stdout: string; stderr: string }> {
  if (request.signal?.aborted) throw new Error("Hook aborted");
  return new Promise((resolveResult, reject) => {
    const child = spawn(command.command, {
      cwd: request.cwd, shell: true, detached: process.platform !== "win32", windowsHide: true,
      env: { ...(request.env ?? process.env), AXUM_PROJECT_DIR: request.cwd, CLAUDE_PROJECT_DIR: request.cwd, AXUM_SESSION_ID: request.sessionId },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    let killing: Promise<void> = Promise.resolve();
    let closed = false;
    let bytes = 0, failure: Error | undefined, killTimer: ReturnType<typeof setTimeout> | undefined;
    const kill = (message: string) => {
      if (failure) return;
      failure = new Error(message);
      if (child.pid && process.platform === "win32") {
        killing = new Promise<void>((done) => {
          const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", timeout: 10000 });
          killer.on("error", () => { child.kill("SIGKILL"); done(); });
          killer.on("close", (code) => { if (code !== 0) child.kill("SIGKILL"); done(); });
        });
      } else if (child.pid) {
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
      void killing.then(() => {
        if (closed) return;
        killTimer = setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); child.kill("SIGKILL"); }, 2000);
      });
    };
    const abort = () => kill("Hook aborted");
    const timer = setTimeout(() => kill(`Hook timed out after ${command.timeout}s`), command.timeout * 1000);
    request.signal?.addEventListener("abort", abort, { once: true });
    const collect = (chunks: Buffer[], data: Buffer) => {
      bytes += data.length;
      if (bytes > OUTPUT_LIMIT_BYTES) kill("Hook output exceeded 256 KiB");
      else chunks.push(data);
    };
    child.stdout.on("data", (data: Buffer) => collect(stdout, data));
    child.stderr.on("data", (data: Buffer) => collect(stderr, data));
    child.on("error", (error) => { failure = error; });
    child.stdin.on("error", (error: NodeJS.ErrnoException) => { if (error.code !== "EPIPE") kill(error.message); });
    child.on("close", async (code) => {
      closed = true;
      await killing;
      clearTimeout(timer); clearTimeout(killTimer);
      request.signal?.removeEventListener("abort", abort);
      if (failure) reject(failure);
      else resolveResult({ code: code ?? 1, stdout: Buffer.concat(stdout).toString("utf8").trim(), stderr: Buffer.concat(stderr).toString("utf8").trim() });
    });
    child.stdin.end(input);
    if (request.signal?.aborted) abort();
  });
}
function block(result: HookResult, reason: string): void {
  result.blocked = true;
  result.reason ||= reason;
}
function applyOutput(text: string, request: HookRequest, result: HookResult): void {
  if (!text) return;
  if (!text.startsWith("{")) { if (CONTEXT_EVENTS.has(request.event)) result.context.push(text); return; }
  const output: Json = JSON.parse(text);
  if (!object(output)) throw new Error("Hook output must be an object");
  const specific = output.hookSpecificOutput;
  if (specific !== undefined && (!object(specific) || specific.hookEventName !== request.event)) throw new Error("hookEventName does not match the event");
  const reason = typeof output.reason === "string" ? output.reason : "Blocked by hook";
  if ((output.decision === "block" || output.continue === false) && CONTROLLABLE_EVENTS.has(request.event)) block(result, reason);
  if (!specific || !object(specific)) return;
  if (specific.additionalContext !== undefined) {
    if (typeof specific.additionalContext !== "string") throw new Error("additionalContext must be a string");
    result.context.push(specific.additionalContext);
  }
  if (request.event !== "PreToolUse") return;
  const decision = specific.permissionDecision;
  if (decision !== undefined && decision !== "allow" && decision !== "deny" && decision !== "ask") throw new Error("Invalid permissionDecision");
  if (decision === "deny" || decision === "ask") block(result, typeof specific.permissionDecisionReason === "string" ? specific.permissionDecisionReason : "Tool denied by hook");
  if (specific.updatedInput !== undefined) {
    if (!object(specific.updatedInput)) throw new Error("updatedInput must be an object");
    result.updatedInput = specific.updatedInput;
  }
}
export async function runCommandHooks(request: HookRequest): Promise<HookResult> {
  const result: HookResult = { blocked: false, reason: "", context: [], warnings: [] };
  try {
    const configs = readHookConfigs(request);
    if (configs.some((config) => config.disabled)) return result;
    const input = JSON.stringify({ ...request.fields, session_id: request.sessionId, transcript_path: request.transcriptPath ?? "", cwd: request.cwd, hook_event_name: request.event }) + "\n";
    for (const group of configs.flatMap((config) => config.hooks[request.event] ?? [])) {
      if (!matches(group, request)) continue;
      for (const command of group.hooks) {
        if (command.type !== "command" || command.enabled === false) continue;
        try {
          const output = await execute(command, request, input);
          if (output.code === 2) {
            if (CONTROLLABLE_EVENTS.has(request.event)) block(result, output.stderr || "Blocked by hook (exit 2)");
            else result.warnings.push(output.stderr || `${request.event} hook exited 2`);
          } else if (output.code !== 0) throw new Error(output.stderr || `Hook exited ${output.code}`);
          else applyOutput(output.stdout, request, result);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          result.warnings.push(message);
          if (BLOCKING_EVENTS.has(request.event)) block(result, message);
        }
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result.warnings.push(message);
    if (BLOCKING_EVENTS.has(request.event)) block(result, message);
  }
  return result;
}
