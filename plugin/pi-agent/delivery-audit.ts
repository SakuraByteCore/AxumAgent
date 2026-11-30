import { resolve } from "node:path";
import type { ExtensionAPI } from "./shared.js";

const AUDIT_MESSAGE = "axum-delivery-audit";
const FILE_MUTATIONS = new Set(["write", "edit", "replace", "insert"]);

function awaitsUser(text: string): boolean {
	const closingLine = text.trim().split(/\r?\n/).at(-1)?.replace(/[*_`~]/g, "").trim() ?? "";
	return /[?？]$/.test(closingLine) || /\b(?:please (?:confirm|choose|decide|provide|reply)|(?:need|waiting for) your (?:input|decision|approval|confirmation)|(?:need|waiting for) (?:your )?permission)\b|(?:请(?:你|您)?(?:确认|选择|决定|提供|回复)|等(?:待)?(?:你|您)(?:的)?(?:确认|选择|决定|授权)|需要(?:你|您)(?:的)?(?:确认|授权|批准))/.test(closingLine.toLowerCase());
}

export function registerDeliveryAudit(pi: ExtensionAPI): void {
	if (process.env.AXUM_DELIVERY_AUDIT === "0") return;
	const uncheckedPaths = new Set<string>();
	let armed = false;
	let audited = false;
	pi.on("input", (event) => {
		// Extension-owned runs (/loop, /goal, child deliveries, etc.) keep their
		// own stop rules. A new steer/follow-up supersedes the current audit.
		armed = !event.streamingBehavior && event.source !== "extension";
	});
	pi.on("before_agent_start", (_event, ctx) => {
		uncheckedPaths.clear();
		audited = false;
		if (!armed) return;
		const goal = ctx.sessionManager.getBranch().findLast(entry => entry.type === "custom" && entry.customType === "goal-state");
		const state = goal?.data as { goal?: { status?: string }; pendingAction?: object } | undefined;
		if (state?.goal?.status === "active" || state?.goal?.status === "queued" || state?.pendingAction) armed = false;
	});
	pi.on("tool_result", (event, ctx) => {
		if (!armed || audited || event.isError || typeof event.input.path !== "string") return;
		const file = resolve(ctx.cwd, event.input.path);
		if (FILE_MUTATIONS.has(event.toolName) || (event.toolName === "ast" && event.input.action === "apply")) uncheckedPaths.add(file);
		// A read-back is evidence of inspection, not a claim of E2E success.
		else if (event.toolName === "read") uncheckedPaths.delete(file);
	});
	pi.on("agent_before_settle", (event, ctx) => {
		if (!armed || audited || uncheckedPaths.size === 0 || event.outcome !== "completed" || event.continue || event.context.pendingMessages.length || ctx.hasPendingMessages()) return;
		if (!pi.getActiveTools().some(name => name === "read" || name === "bash" || name === "powershell")) return;
		const last = event.context.llmMessages.at(-1);
		if (last?.role !== "assistant" || last.stopReason !== "stop") return;
		const text = last.content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n");
		if (awaitsUser(text)) return;
		audited = true;
		return {
			continue: true,
			entries: [...event.entries, {
				type: "custom_message",
				customType: AUDIT_MESSAGE,
				display: false,
				content: "[Axum delivery audit]\nBefore the final response, check the latest user request against the current deliverables and tool results. This run changed files without reading all of them back. Reuse conclusive evidence already gathered; for a requirement that is still unverified, take the shortest authorized action that can verify it from the real entry point. If a check fails, locate the first failure, fix only the in-scope cause, and recheck. Do not widen scope, override a refusal or approval, or repeat external side effects. If the user asked not to verify, or no authorized check can run, preserve that boundary. Report only what the evidence proves and name anything still blocked or unverified.",
			}],
		};
	});
	pi.on("agent_settled", () => { armed = false; });
	pi.on("context", (event) => {
		// Keep the audit through its own tool calls, never for a later request.
		const consumed = event.messages.findLastIndex(message => message.role === "user" || (message.role === "assistant" && message.stopReason !== "toolUse"));
		if (consumed < 0) return;
		const messages = event.messages.filter((message, index) => index > consumed || !(message.role === "custom" && message.customType === AUDIT_MESSAGE));
		if (messages.length !== event.messages.length) return { messages };
	});
}
