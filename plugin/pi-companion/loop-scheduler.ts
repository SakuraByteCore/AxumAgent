import { randomBytes } from "node:crypto";
import { cronFireTime, LOOP_TTL, parseCron } from "./loop-cron.ts";

export const MAX_LOOP_TASKS = 50;
const MINUTE = 60_000;
export const LOOP_ENTRY = "axum-loop-tasks-v1";

export interface LoopTask {
  id: string;
  prompt: string;
  useDefault: boolean;
  schedule: string;
  recurring: boolean;
  dynamic: false;
  createdAt: number;
  nextRun: number;
  jitter: number;
}
export interface LoopSnapshot { version: 1; cwd: string; tasks: (LoopTask & { fallbackUsed: boolean })[] }
export interface SchedulerOptions { now?: () => number; random?: () => number; id?: () => string }

export class LoopScheduler {
  private tasks = new Map<string, LoopTask>();
  private running?: LoopTask;
  private cancelled = false;
  readonly now: () => number;
  private readonly random: () => number;
  private readonly makeId: () => string;

  constructor(options: SchedulerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.makeId = options.id ?? (() => randomBytes(4).toString("hex"));
  }

  list(): LoopTask[] { return [...this.tasks.values()].map(task => ({ ...task })); }
  get active(): LoopTask | undefined { return this.running && { ...this.running }; }
  get busy(): boolean { return this.running !== undefined; }

  create(options: { prompt: string; schedule: string; recurring?: boolean }): LoopTask {
    if (this.tasks.size >= MAX_LOOP_TASKS) throw new Error("每个会话最多创建 50 个调度任务。");
    if (!options.prompt.trim()) throw new Error("任务提示词不能为空。");
    const createdAt = this.now();
    const jitter = this.random();
    const recurring = options.recurring !== false;
    const nextRun = cronFireTime({ schedule: options.schedule, after: createdAt, recurring, jitter });
    let id = this.makeId();
    while (this.tasks.has(id)) id = this.makeId();
    const task: LoopTask = { id, prompt: options.prompt, useDefault: false, schedule: options.schedule,
      recurring, dynamic: false, createdAt, nextRun: recurring ? Math.min(nextRun, createdAt + LOOP_TTL) : nextRun, jitter };
    this.tasks.set(id, task);
    return { ...task };
  }

  delete(id: string): boolean {
    // Removing an active task cancels future wakeups, never the current model turn.
    if (this.running?.id === id) this.cancelled = true;
    return this.tasks.delete(id);
  }

  clear(): void { this.tasks.clear(); this.running = undefined; this.cancelled = false; }

  due(): LoopTask | undefined {
    if (this.running) return undefined;
    return this.list().filter(task => task.nextRun <= this.now()).sort((a, b) => a.nextRun - b.nextRun)[0];
  }

  begin(id: string): LoopTask | undefined {
    const task = this.tasks.get(id);
    if (this.running || !task || task.nextRun > this.now()) return undefined;
    this.running = { ...task };
    this.cancelled = false;
    if (!task.recurring || this.now() >= task.createdAt + LOOP_TTL) this.tasks.delete(id);
    else task.nextRun = Math.min(task.createdAt + LOOP_TTL, cronFireTime({ schedule: task.schedule, after: this.now(), recurring: true, jitter: task.jitter }));
    return { ...this.running };
  }

  failed(id: string): void {
    const task = this.tasks.get(id) ?? this.running;
    if (!this.cancelled && task?.id === id) this.tasks.set(id, { ...task, nextRun: this.now() + MINUTE });
    this.running = undefined;
  }

  settle(): void { this.running = undefined; }

  snapshot(cwd: string): LoopSnapshot {
    // Older releases require this field when reading v1 fixed-task snapshots.
    const tasks = this.list().map(task => ({ ...task, fallbackUsed: false }));
    return { version: 1, cwd, tasks };
  }

  restore(data: LoopSnapshot, cwd: string): void {
    this.clear();
    if (data.version !== 1 || data.cwd !== cwd) return;
    for (const task of data.tasks.slice(0, MAX_LOOP_TASKS)) {
      if ((task.recurring ? task.createdAt + LOOP_TTL <= this.now() : task.nextRun <= this.now())) continue;
      parseCron(task.schedule);
      const nextRun = task.recurring ? cronFireTime({ schedule: task.schedule, after: this.now(), recurring: true, jitter: task.jitter }) : task.nextRun;
      this.tasks.set(task.id, { ...task, nextRun: task.recurring ? Math.min(nextRun, task.createdAt + LOOP_TTL) : nextRun });
    }
  }
}

// Session custom entries are external data; validate before restoring executable prompts.
export function isLoopSnapshot(data: unknown): data is LoopSnapshot {
  if (!data || typeof data !== "object" || !("version" in data) || data.version !== 1 || !("cwd" in data) || typeof data.cwd !== "string" || !("tasks" in data) || !Array.isArray(data.tasks)) return false;
  return data.tasks.every((task: unknown) => {
    if (!task || typeof task !== "object") return false;
    return "id" in task && typeof task.id === "string" && /^[a-f0-9]{8}$/.test(task.id)
      && "prompt" in task && typeof task.prompt === "string"
      && "schedule" in task && typeof task.schedule === "string"
      && "useDefault" in task && typeof task.useDefault === "boolean"
      && "recurring" in task && typeof task.recurring === "boolean"
      && "dynamic" in task && task.dynamic === false
      && "createdAt" in task && typeof task.createdAt === "number" && Number.isSafeInteger(task.createdAt)
      && "nextRun" in task && typeof task.nextRun === "number" && Number.isFinite(task.nextRun)
      && "jitter" in task && typeof task.jitter === "number" && task.jitter >= 0 && task.jitter <= 1
      && "fallbackUsed" in task && typeof task.fallbackUsed === "boolean";
  });
}
