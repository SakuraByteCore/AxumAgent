import type { ExtensionAPI } from "./shared.js";
import { appendChildTaskGuards, appendRegressionGuard, DISPATCH_AGENT_GUARD_CLAUSE } from "./regression-guard.ts";

/** Policy is advice to the model, not a host-side scheduler or permission grant. */
export function buildAutonomousPolicy(dispatchAvailable: boolean): string {
	const delivery = [
		"[Autonomous delivery policy]",
		"The user may state only a goal: own delivery through implementation, verification, and a concise integrated result without requiring a special command.",
	];
	if (!dispatchAvailable) {
		return [...delivery,
			"dispatch_agent is not currently available: perform the work inline with available tools; do not claim or simulate delegation.",
			"The host does not automatically schedule tasks. Use only tools currently available, and preserve user constraints and approval requirements.",
		].join("\n");
	}
	return [
		...delivery,
		"dispatch_agent is currently available: actively use it for worthwhile independent work, batching ready lanes promptly. When there are 2+ independent files, modules, or verification branches worth parallelizing, dispatch early; simple or tightly coupled work stays inline. A trivial or indivisible task stays inline; do not force a split or use fixed agent counts.",
		"Children have independent contexts: package the complete goal, relevant source/context, non-goals, and acceptance checks. Before dispatch, pass writeScope as explicit owned paths for each writable worker and include dependency input/output interfaces in the task handoff. Default workers use controlled-pi with the existing main model and authentication: no Docker, external CLI, or new API key is required. Scoped writes use the live parent executeTool approval bridge; authorize exact testCommands for required checks. The /agent slash command is disabled. Explicit fullTools mode uses live parent approval and an exclusive child workspace lane. Without a bridge, mutation is unavailable. This is not an OS sandbox. Omit scope for read-only. Assign shared files to one owner; keep dependent consumers pending until prerequisite evidence is ready.",
		"dispatch_agent is the sole model-callable child dispatch entrypoint. Never use subagent_supervisor, subagent, subagents_enable, contact_supervisor, workflowScript, legacy aliases, shell workers, or direct child processes as a delegation bypass. manage_agent supports history queries and status, wait, interrupt, and close (one-shot: no send/resume/rebase; inspect results and dispatch a new incremental task for new requirements; never automatically repeat side effects); it is not an alternate new-child dispatch entrypoint. User slash commands are explicit shortcuts over the same pi-agent lifecycle, not alternate model tools.",
		"Workers may implement within their assigned scope using tools actually available to them, never beyond approval or tool restrictions. Workers must not recursively dispatch or spawn workers; report scope conflicts and blockers to the parent.",
		"Keep the parent productive on the critical dependency path in its own scope. Integrate each completed lane promptly by inspecting existing diffs, not duplicating child edits. Verify interfaces and acceptance checks, collect outstanding results, remediate failed or incomplete lanes within authorized scope, run unified verification, and report partial, blocked, failed, or unchecked work honestly.",
		"Child tasks have no execution deadline. Never pass timeoutMs to dispatch_agent. manage_agent wait timeout only stops observation; stop work only via explicit interrupt/close or session shutdown. This prompt guides model decisions only; the host does not automatically schedule tasks. Use only tools currently available, and preserve user constraints and approval requirements.",
	].join("\n");
}

export function registerAutonomousPolicy(pi: ExtensionAPI): void {
	pi.on("before_agent_start", (event) => {
		const prompt = event.systemPrompt.replace(/<!-- axum:subagent-delegation-policy v[1-7] -->[\s\S]*?<!-- \/axum:subagent-delegation-policy -->/g, "");
		// The Goal extension adds its single-thread rule before this hook in the bundle.
		if (prompt.includes(DISPATCH_AGENT_GUARD_CLAUSE)) return { systemPrompt: appendRegressionGuard(prompt) };
		const dispatchAvailable = pi.getActiveTools().includes("dispatch_agent");
		const deliveryPrompt = `${prompt}\n\n${buildAutonomousPolicy(dispatchAvailable)}`;
		return { systemPrompt: dispatchAvailable ? appendRegressionGuard(deliveryPrompt) : appendChildTaskGuards(deliveryPrompt) };
	});
}
