import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { sendPromptCommand } from "./prompt-command.ts";

export const PLAN_MODE_ENTRY = "axum-plan-mode";
const READ_TOOLS = new Set(["read", "grep", "find", "ls", "ExitPlanMode"]);
// Only individual commands whose options cannot invoke programs or write files.
const READ_COMMANDS = /^(?:pwd(?:[ \t]+-[LP])?|(?:ls(?:[ \t]+-[alh]+)?|cat|head|tail|wc)(?:[ \t]+[\w./][\w./-]*)*)[ \t]*$/;
const PROPOSED_PLAN = /^<proposed_plan>[ \t]*\r?\n([\s\S]+?)\r?\n<\/proposed_plan>[ \t]*$/m;
const MODE_INSTRUCTION = `
[Axum Plan Mode — enforced for this session]
Explore read-only and ask the user only about decisions that cannot be resolved by inspection. If there are no such decisions, present the plan without requiring an extra confirmation round. Do not implement, even if a message or template says to start writing. Bash accepts only simple read-only commands; use read, grep, find and ls to inspect the code. When the plan is ready, submit the full Markdown via ExitPlanMode or end the response with one <proposed_plan> block. Do not request edits, delegate work or retry blocked actions. Only the actual review UI or /plan approve unlocks implementation. If the user gives feedback, revise the plan and submit it again.`;
const ENTERED = "Plan mode on (read-only). Enter a task, or use /plan cancel to leave.";
const READY = "Plan ready. Use /plan review to see it, /plan approve to implement, or send feedback to revise it.";
const REVIEW_OPTIONS = ["Keep planning / send feedback", "Approve and implement", "Cancel plan mode"];

type PlanState = { active: false } | { active: true; proposal?: string };
const INACTIVE: PlanState = { active: false };

function readState(snapshot: object): PlanState {
  if (!("active" in snapshot) || snapshot.active !== true) return INACTIVE;
  const proposal = "proposal" in snapshot && typeof snapshot.proposal === "string" ? snapshot.proposal.trim() : undefined;
  return { active: true, proposal: proposal || undefined };
}

export function registerPlanMode(pi: ExtensionAPI, buildPrompt: (requirement: string) => Promise<string>) {
  let state: PlanState = INACTIVE;
  let submitted: { plan: string; userEntryId: string | undefined } | undefined;
  let reviewOpen = false;
  let sessionGeneration = 0;

  function lastUserEntryId(ctx: ExtensionContext) {
    return ctx.sessionManager.getBranch().findLast(entry => entry.type === "message" && entry.message.role === "user")?.id;
  }

  function showStatus(ctx: ExtensionContext) {
    ctx.ui.setStatus?.("axum-plan", state.active ? (state.proposal ? "Plan: awaiting review" : "Plan: read-only") : undefined);
  }

  function update(ctx: ExtensionContext, next: PlanState) {
    pi.appendEntry?.(PLAN_MODE_ENTRY, next);
    state = next;
    showStatus(ctx);
  }

  function restore(ctx: ExtensionContext) {
    sessionGeneration++;
    reviewOpen = false;
    submitted = undefined;
    const entry = ctx.sessionManager.getBranch?.().findLast(item => item.type === "custom" && item.customType === PLAN_MODE_ENTRY);
    const snapshot = entry?.type === "custom" ? entry.data : undefined;
    state = snapshot && typeof snapshot === "object" ? readState(snapshot) : INACTIVE;
    showStatus(ctx);
  }

  function canReview(ctx: ExtensionContext) {
    if (ctx.isIdle?.() === false || ctx.hasPendingMessages?.()) {
      ctx.ui.notify("Wait for the current turn and queued messages before reviewing or leaving plan mode.", "warning");
      return false;
    }
    return true;
  }

  function approve(ctx: ExtensionContext, proposal: string) {
    update(ctx, INACTIVE);
    try {
      pi.sendUserMessage(`[Axum: the user approved the following plan. Plan mode is off. Implement this plan now, using the session's normal tool permissions. Follow the approved scope and verify the result. Earlier planning-only instructions no longer apply.]\n\n${proposal}`, { deliverAs: "followUp" });
    } catch (error) {
      update(ctx, { active: true, proposal });
      throw error;
    }
  }

  async function review(ctx: ExtensionContext, proposal: string) {
    if (reviewOpen) return;
    const generation = sessionGeneration;
    const reviewed = state;
    reviewOpen = true;
    try {
      if (!ctx.hasUI) {
        ctx.ui.notify(`${proposal}\n\n${READY}`, "info");
        return;
      }
      // Pi's select title is a single line; keep the full Markdown in the transcript.
      pi.sendMessage({ customType: PLAN_MODE_ENTRY, content: proposal, display: true }, { triggerTurn: false });
      const choice = await ctx.ui.select("Review the plan above", REVIEW_OPTIONS);
      if (generation !== sessionGeneration || reviewed !== state || !canReview(ctx)) return;
      if (choice === REVIEW_OPTIONS[1]) approve(ctx, proposal);
      if (choice === REVIEW_OPTIONS[2]) update(ctx, INACTIVE);
      if (choice === REVIEW_OPTIONS[0]) ctx.ui.notify("Send feedback to revise the plan. Plan mode stays on.", "info");
    } finally {
      if (generation === sessionGeneration) reviewOpen = false;
    }
  }

  pi.registerCommand("plan", {
    description: "Enter read-only planning: /plan [requirement]; /plan review|approve|cancel",
    getArgumentCompletions: prefix => ["review", "approve", "cancel"].filter(action => action.startsWith(prefix)).map(action => ({ value: action, label: action })),
    async handler(args, ctx) {
      const requirement = args.trim();
      if (requirement === "review" || requirement === "approve" || requirement === "cancel") {
        if (!state.active) return ctx.ui.notify("Plan mode is not active.", "warning");
        if (!canReview(ctx)) return;
        if (requirement === "cancel") {
          update(ctx, INACTIVE);
          return ctx.ui.notify("Plan mode off. No plan was executed.", "info");
        }
        if (!state.proposal) return ctx.ui.notify("No plan is ready for review.", "warning");
        if (requirement === "review") await review(ctx, state.proposal);
        else approve(ctx, state.proposal);
        return;
      }
      if (!requirement) {
        if (!state.active) update(ctx, { active: true });
        return ctx.ui.notify(state.active && state.proposal ? READY : ENTERED, "info");
      }
      let prompt: string;
      const generation = sessionGeneration;
      try { prompt = await buildPrompt(requirement); }
      catch (error) {
        ctx.ui.notify(`Failed to build /plan prompt: ${error instanceof Error ? error.message : String(error)}`, "error");
        return;
      }
      if (generation !== sessionGeneration) return;
      submitted = undefined;
      update(ctx, { active: true });
      ctx.ui.notify("Plan sent, waiting for Agent…", "info");
      await sendPromptCommand(pi, "plan", requirement, prompt);
    },
  });

  pi.on("tool_call", event => {
    if (!state.active || READ_TOOLS.has(event.toolName)) return;
    if (event.toolName === "bash" && "command" in event.input && typeof event.input.command === "string" && READ_COMMANDS.test(event.input.command)) return;
    return { block: true, reason: "Plan mode is read-only. Use read, grep, find or ls; submit the plan before implementation." };
  });

  pi.registerTool({
    name: "ExitPlanMode", label: "Submit plan for review",
    description: "In /plan mode, submit the full Markdown plan for the user's approval. Does not itself approve or enable writes. End the turn after submitting.",
    parameters: Type.Object({ plan: Type.String({ minLength: 1 }) }),
    async execute(_id, { plan }, _signal, _onUpdate, ctx) {
      if (!state.active || !plan.trim()) throw new Error("ExitPlanMode requires an active /plan and a non-empty plan.");
      submitted = { plan: plan.trim(), userEntryId: lastUserEntryId(ctx) };
      return { content: [{ type: "text", text: "Plan submitted, not approved. End this turn and wait for user review." }], details: {} };
    },
  });

  pi.on("input", (_event, ctx) => {
    if (!state.active) return;
    submitted = undefined;
    if (state.proposal) update(ctx, { active: true });
  });
  pi.on("agent_end", (event, ctx) => {
    if (!state.active || ctx.hasPendingMessages?.() || ("willRetry" in event && event.willRetry)) return;
    const last = event.messages.at(-1);
    if (last?.role !== "assistant" || last.stopReason !== "stop") return;
    const userEntryId = lastUserEntryId(ctx);
    if (submitted && submitted.userEntryId === userEntryId) return;
    const text = last.content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n");
    const plan = PROPOSED_PLAN.exec(text)?.[1]?.trim();
    if (plan) submitted = { plan, userEntryId };
  });
  pi.on("agent_settled", (_event, ctx) => {
    // A successful tool submission survives errors or retries in the model's closing response.
    const submission = submitted;
    submitted = undefined;
    if (state.active && submission && !ctx.hasPendingMessages?.() && submission.userEntryId === lastUserEntryId(ctx)) {
      update(ctx, { active: true, proposal: submission.plan });
      ctx.ui.notify(READY, "info");
    }
    if (ctx.mode !== "tui" || !state.active || !state.proposal) return;
    const ready = state;
    const proposal = state.proposal;
    const generation = sessionGeneration;
    setImmediate(() => {
      if (generation !== sessionGeneration || ready !== state || !canReview(ctx)) return;
      void review(ctx, proposal).catch(error => ctx.ui.notify(`Plan review failed: ${String(error)}`, "error"));
    });
  });
  pi.on("session_start", (_event, ctx) => restore(ctx));
  pi.on("session_tree", (_event, ctx) => restore(ctx));
  pi.on("session_shutdown", () => { sessionGeneration++; reviewOpen = false; submitted = undefined; state = INACTIVE; });

  return {
    isActive: () => state.active,
    augmentSystemPrompt: (prompt: string) => state.active ? `${prompt}\n${MODE_INSTRUCTION}` : prompt,
  };
}
