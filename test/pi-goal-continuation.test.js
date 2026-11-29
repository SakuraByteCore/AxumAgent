import test from "node:test";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { patchPiGoalAutoResume } from "../src/bundled-pi-patches.js";

// The fixture preserves upstream's captured-intent ordering around safety checks.
const upstream = `
const hasPendingMessages = ctx => ctx.hasPendingMessages();
const transitionGoal = (goal, status) => ({ ...goal, status });
export class GoalRuntime {
	pauseGoalForSafety(ctx, cause, abortTurn) {
		const goal = this.activeGoal;
		if (goal?.status !== "active") return false;
		this.cancelContinuationWork();
		this.clearGoalRecoveryForGoal(goal.id);
		this.clearBudgetWrapUp();
		this.blockStaleGoalToolCalls();
		this.activeGoal = transitionGoal({ ...goal, safetyPauseCause: cause }, "paused");
		return true;
	}
	requestContinuation(goal) {
		if (this.continuationIntent || this.continuationDelivery) return false;
		this.continuationIntent = { goalId: goal.id, marker: ++this.sequence };
		return true;
	}
	dispatchContinuationIfSettled(ctx) {
		const intent = this.continuationIntent;
		if (!intent) return false;
		if (!this.activeGoal || this.activeGoal.id !== intent.goalId || this.activeGoal.status !== "active") {
			this.continuationIntent = undefined;
			return false;
		}
		if (this.enforceAutomaticTurnLimit(ctx, false) || this.enforceNoProgressLimit(ctx)) return false;
		if (ctx.isIdle?.() !== true || hasPendingMessages(ctx)) return false;
		this.continuationIntent = undefined;
		this.continuationDelivery = intent;
		this.pi.sendUserMessage(intent);
		return true;
	}
}
`;

function createRuntime(GoalRuntime, options = {}) {
  const sent = [];
  const runtime = new GoalRuntime();
  Object.assign(runtime, {
    activeGoal: { id: "current", status: "active", automaticModelTurns: 25, toolFreeRepeatCount: 5 },
    settings: options.settings ?? {}, sequence: 0,
    pi: { sendUserMessage: intent => sent.push(intent) },
    clearGoalRecoveryForGoal() {}, clearBudgetWrapUp() {}, blockStaleGoalToolCalls() {},
    persistGoal() {}, updateStatus() {}, setTerminalReason() {},
    cancelContinuationWork() { this.continuationIntent = this.continuationDelivery = undefined; },
    enforceAutomaticTurnLimit(ctx) {
      return this.activeGoal.automaticModelTurns >= 25 && this.pauseGoalForSafety(ctx, "continuation_limit", false);
    },
    enforceNoProgressLimit(ctx) {
      return this.activeGoal.toolFreeRepeatCount >= 5 && this.pauseGoalForSafety(ctx, "no_progress", false);
    },
  });
  runtime.requestContinuation(runtime.activeGoal);
  const ctx = { isIdle: () => !options.busy, hasPendingMessages: () => !!options.pending, ui: { notify() {} } };
  return { runtime, sent, ctx };
}

async function loadRuntime(source) {
  return (await import(`data:text/javascript,${encodeURIComponent(source)}`)).GoalRuntime;
}

test("auto-resume dispatches only the surviving intent in TS and warm JS", async () => {
  const oldPatch = patchPiGoalAutoResume(upstream).replace(
    /\t\t\/\/ AXUM_PI_GOAL_CONTINUATION_OWNERSHIP[^\n]*\n\t\tif \(this.continuationIntent !== intent\) \{\n\t\t\treturn this.continuationDelivery\?\.goalId === intent.goalId;\n\t\t\}\n/, "");
  const broken = createRuntime(await loadRuntime(stripTypeScriptTypes(oldPatch, { mode: "transform" })));
  broken.runtime.dispatchContinuationIfSettled(broken.ctx);
  assert.equal(broken.sent.length, 3, "two checkpoints reproduce nested duplicate delivery");
  for (const source of [upstream, oldPatch, stripTypeScriptTypes(oldPatch, { mode: "transform" })]) {
    const patched = patchPiGoalAutoResume(source);
    assert.equal(patchPiGoalAutoResume(patched), patched);
    const GoalRuntime = await loadRuntime(stripTypeScriptTypes(patched, { mode: "transform" }));
    for (const options of [{}, { busy: true }, { pending: true },
      { settings: { autoResumeOnContinuationLimit: false } },
      { settings: { autoResumeOnNoProgress: false } }]) {
      const { runtime, sent, ctx } = createRuntime(GoalRuntime, options);
      runtime.dispatchContinuationIfSettled(ctx);
      assert.equal(sent.length, Object.keys(options).length ? 0 : 1, JSON.stringify(options));
      if (sent.length) assert.equal(sent[0], runtime.continuationDelivery);
      if (options.busy || options.pending) {
        ctx.isIdle = () => true; ctx.hasPendingMessages = () => false;
        assert.equal(runtime.dispatchContinuationIfSettled(ctx), true);
        assert.equal(sent.length, 1, "settlement sends once after busy/pending clears");
      }
      if (options.settings) assert.equal(runtime.activeGoal.status, "paused");
    }
    const stopped = createRuntime(GoalRuntime);
    stopped.runtime.activeGoal.status = "budget_limited";
    assert.equal(stopped.runtime.dispatchContinuationIfSettled(stopped.ctx), false);
    assert.equal(stopped.sent.length, 0);
    const replaced = createRuntime(GoalRuntime);
    replaced.runtime.activeGoal.id = "replacement";
    assert.equal(replaced.runtime.dispatchContinuationIfSettled(replaced.ctx), false);
    assert.equal(replaced.sent.length, 0);
  }
});
