import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isLoopSnapshot, LOOP_ENTRY, LoopScheduler, type LoopTask, type SchedulerOptions } from "./loop-scheduler.ts";

const TICK_MS = 1000;
const DEFAULT_PROMPT_BYTES = 25_000;

export const MAINTENANCE_PROMPT = `继续本会话尚未完成的工作；完成后维护当前分支的 PR：处理审查评论、失败 CI 和合并冲突；没有待办时检查缺陷或简化代码。沿用本会话权限与用户授权，推送、删除或发布仍须具备对应授权。`;
export async function readLoopPrompt(cwd: string, home: string = homedir()): Promise<string> {
  const paths = [join(cwd, ".pi", "loop.md"), join(cwd, ".claude", "loop.md"), join(home, ".pi", "agent", "loop.md"), join(home, ".claude", "loop.md")];
  for (const path of paths) {
    let file;
    try { file = await open(path, "r"); }
    catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    try {
      const buffer = Buffer.alloc(DEFAULT_PROMPT_BYTES);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      // Avoid a replacement character when truncation splits a UTF-8 codepoint.
      return new TextDecoder("utf-8", { fatal: false }).decode(buffer.subarray(0, bytesRead), { stream: true });
    } finally { await file.close(); }
  }
  return MAINTENANCE_PROMPT;
}

function disabled(): boolean {
  return process.env.AXUM_DISABLE_CRON === "1" || process.env.CLAUDE_CODE_DISABLE_CRON === "1";
}
function describe(task: LoopTask): string {
  const schedule = `${task.schedule}${task.recurring ? "（循环）" : "（单次）"}`;
  const next = `下次 ${new Date(task.nextRun).toLocaleString()}`;
  return `${task.id} · ${schedule} · ${next} · ${task.useDefault ? "loop.md / 维护任务" : task.prompt}`;
}
function result(text: string) { return { content: [{ type: "text" as const, text }], details: {} }; }
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

export function registerLoop(pi: ExtensionAPI, options: SchedulerOptions = {}, isPlanActive: () => boolean = () => false): void {
  const scheduler = new LoopScheduler(options);
  let context: ExtensionContext | undefined;
  let sessionId: string | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let generation = 0;
  let dispatching = false;
  const identity = (ctx: ExtensionContext) => ctx.sessionManager.getSessionId?.() ?? ctx.sessionManager.getSessionFile?.() ?? "memory";
  const save = () => {
    if (context && identity(context) === sessionId) pi.appendEntry?.(LOOP_ENTRY, scheduler.snapshot(context.cwd));
    context?.ui.setStatus?.("loop", scheduler.list().length ? `↻ ${scheduler.list().length} 个调度任务` : undefined);
  };
  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };
  const dispatch = () => {
    void tick().catch(error => {
      stopTimer(); scheduler.clear(); context = undefined;
      console.error(`定时任务调度已停止：${errorText(error)}`);
    });
  };
  const arm = () => {
    if (disabled() || !scheduler.list().length) { stopTimer(); return; }
    if (!timer) {
      timer = setInterval(dispatch, TICK_MS);
      timer.unref?.();
    }
  };
  const changed = () => { save(); arm(); };
  const adopt = (ctx: ExtensionContext) => {
    if (sessionId !== undefined && identity(ctx) !== sessionId) throw new Error("会话已切换，请在当前会话重新调度。");
    context = ctx;
    sessionId = identity(ctx);
  };

  async function tick(): Promise<void> {
    const ctx = context;
    if (!ctx || dispatching || scheduler.busy || disabled() || isPlanActive() || identity(ctx) !== sessionId || !ctx.isIdle() || ctx.hasPendingMessages()) return;
    const task = scheduler.due();
    if (!task) return;
    const currentGeneration = generation;
    dispatching = true;
    try {
      const prompt = task.useDefault ? await readLoopPrompt(ctx.cwd) : task.prompt;
      // File reads yield to user input/session switches; recheck before dispatch.
      if (generation !== currentGeneration || identity(ctx) !== sessionId || disabled() || isPlanActive() || !ctx.isIdle() || ctx.hasPendingMessages()) return;
      if (!scheduler.begin(task.id)) return;
      // Plain text preserves skill visibility/permission checks and cannot execute /clear etc.
      await pi.sendUserMessage(prompt, { deliverAs: "followUp", expandPromptTemplates: false });
      if (generation === currentGeneration) changed();
    } catch (error) {
      if (generation === currentGeneration) {
        scheduler.failed(task.id);
        ctx.ui.notify(`定时任务投递失败：${errorText(error)}`, "error");
        changed();
      }
    } finally { dispatching = false; }
  }

  pi.registerTool({
    name: "CronCreate", label: "CronCreate", description: "在当前会话创建五字段本地时间 cron 提示词任务，默认循环；recurring=false 为单次提醒。每会话最多 50 个，循环七天过期。沿用当前工具权限；不会启动外部守护进程。",
    parameters: Type.Object({ cron: Type.String(), prompt: Type.String({ minLength: 1 }), recurring: Type.Optional(Type.Boolean()) }),
    async execute(_id, params, _signal, _update, ctx) {
      adopt(ctx);
      if (disabled()) throw new Error("会话调度已关闭。");
      const task = scheduler.create({ schedule: params.cron, prompt: params.prompt, recurring: params.recurring });
      changed(); return result(describe(task));
    },
  });
  pi.registerTool({
    name: "CronList", label: "CronList", description: "列出当前会话调度任务的 8 字符 ID、计划、下次执行时间与提示词。", parameters: Type.Object({}),
    async execute(_id, _params, _signal, _update, ctx) { adopt(ctx); return result(scheduler.list().map(describe).join("\n") || "当前会话没有调度任务。"); },
  });
  pi.registerTool({
    name: "CronDelete", label: "CronDelete", description: "按 ID 取消当前会话任务的后续调度。不会中断正在执行的轮次。", parameters: Type.Object({ id: Type.String() }),
    async execute(_id, params, _signal, _update, ctx) {
      adopt(ctx); if (!scheduler.delete(params.id)) throw new Error(`找不到任务：${params.id}`);
      changed(); return result(`已取消任务 ${params.id}。`);
    },
  });
  pi.on("session_start", (event, ctx) => {
    stopTimer();
    context?.ui.setStatus?.("loop", undefined);
    generation++; scheduler.clear(); context = ctx; sessionId = identity(ctx);
    // Forks start fresh. Only fixed tasks in the selected session's own journal restore.
    if (event.reason !== "fork" && event.reason !== "new") {
      const entries = ctx.sessionManager.getEntries?.() ?? [];
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i];
        if (entry.type !== "custom" || entry.customType !== LOOP_ENTRY) continue;
        try {
          if (!isLoopSnapshot(entry.data)) throw new Error("调度快照格式无效。");
          scheduler.restore(entry.data, ctx.cwd);
        } catch (error) { ctx.ui.notify(`定时任务恢复失败：${errorText(error)}`, "error"); scheduler.clear(); }
        break;
      }
    }
    save(); arm();
  });
  pi.on("agent_settled", () => {
    if (scheduler.busy) { scheduler.settle(); changed(); }
  });
  pi.on("session_shutdown", () => {
    stopTimer();
    context?.ui.setStatus?.("loop", undefined);
    generation++; scheduler.clear(); context = undefined; sessionId = undefined;
  });
}
