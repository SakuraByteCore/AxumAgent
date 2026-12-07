import { registerAstTools } from "./ast.ts";
import { registerDebuggerTools } from "./debugger.ts";
import { registerAutonomousPolicy } from "./autonomous.js";
import { registerDeliveryAudit } from "./delivery-audit.js";
import { registerAgentManagement } from "./manage.js";
import { registerDesktopPet } from "./desktop-pet.js";
import { registerClear } from "./clear.js";
import { registerLanguageTools } from "./lsp.ts";
import { registerDispatch } from "./dispatch.js";
import { registerOrchestrate, registerQuick } from "./orchestrate.js";
import { registerPresets } from "./presets.js";
import { registerSessionLifecycle } from "./session-lifecycle.js";
import type {
    MessageEndEvent,
    MessageEndEventResult,
} from "@earendil-works/pi-coding-agent";
import { createRebaseDelivery, handleAgentCommand, startUserAgent, registryFor } from "./runner.js";
import type {
	AgentCommandDetails,
	DetachedEntryData,
	ExtensionAPI,
	ExtensionCommandContext,
	RunningAgent,
} from "./shared.js";
import { DETACHED_ENTRY_TYPE, MESSAGE_TYPE } from "./shared.js";
import { registerUserAgentRenderer } from "./transcript.js";
import { UserAgentWidget } from "./widget.js";

export default function userAgent(pi: ExtensionAPI): void {
	registerAstTools(pi);
 registerDebuggerTools(pi);
 registerLanguageTools(pi);
	registerDesktopPet(pi);
	// Pi can restore a recorded tool loadout, so inactive-by-default alone is insufficient.
	const dispatchOptIn = process.env.AXUM_SUBAGENT_DISPATCH === "1";
	const isDispatchEnabled = () => dispatchOptIn && pi.getActiveTools().includes("dispatch_agent");
	const canDispatch = (ctx: ExtensionCommandContext) => {
		if (isDispatchEnabled()) return true;
		ctx.ui.notify("Subagent dispatch is disabled. No task was started.", "warning");
		return false;
	};
	registerAutonomousPolicy(pi);
	registerDeliveryAudit(pi);
	const runningAgents = new Set<RunningAgent>();
	registerAgentManagement(pi,registryFor(runningAgents),runningAgents);
	const disabledCommands = new Set<string>();
	// The session every agent was dispatched from; rebase fast-forwards onto it.
	let mainSessionContext: ExtensionCommandContext | undefined;
	const widget = new UserAgentWidget(
		runningAgents,
		(message) => pi.sendMessage(message, { triggerTurn: true }),
		(sessionId, sequence) => pi.appendEntry<DetachedEntryData>(DETACHED_ENTRY_TYPE, { sessionId, sequence }),
		createRebaseDelivery(pi, () => mainSessionContext),
	);
	let shuttingDown = false;
	let nextAgentNumber = 0;

	registerUserAgentRenderer(pi);

	pi.on("message_end", (event) => confirmMainContextSquash(event, widget));

	pi.registerCommand("agent", {
		description: "Disabled: does not dispatch a background agent",
		handler: async (_args, ctx) => {
			ctx.ui.notify("/agent 已禁用，未派发任务。", "warning");
		},
	});

	registerPresets(pi, {
		disabledCommands,
		run: async (args, invocation, ctx) => {
			if (!canDispatch(ctx)) return;
			mainSessionContext = ctx;
			await handleAgentCommand(pi, runningAgents, widget, disabledCommands, () => shuttingDown,
				() => ++nextAgentNumber, "agent", args, invocation, ctx);
		},
	});

	registerDispatch(pi, {
		canDispatch,
		registerTool: dispatchOptIn,
		isShuttingDown: () => shuttingDown,
		startAgent: (args, invocation, ctx, deadline, batchId, permissions) =>
			startUserAgent(pi, runningAgents, widget, disabledCommands, () => shuttingDown,
				() => ++nextAgentNumber, "agent", args, invocation, ctx, deadline, batchId, permissions),
	});
	registerOrchestrate(pi, canDispatch);
	registerQuick(pi, isDispatchEnabled);
	registerClear(pi, { clearAll: () => widget.clearAll() });

	registerSessionLifecycle(pi, {
		runningAgents,
		waitPending: () => Promise.allSettled([...registryFor(runningAgents).pendingStarts]),
		setShuttingDown: (value) => { shuttingDown = value; if(value)registryFor(runningAgents).shutdown(); },
		setMainSessionContext: (ctx) => { mainSessionContext = ctx; },
		disposeWidget: () => widget.dispose(),
	});
}

export function confirmMainContextSquash(
	event: MessageEndEvent,
	widget: UserAgentWidget,
): MessageEndEventResult | undefined {
	if (event.message.role !== "custom" || event.message.customType !== MESSAGE_TYPE) return;
	const details = event.message.details as AgentCommandDetails | undefined;
	if (!details?.agentId || details.mainContextState !== "will-squash") return;
	widget.confirmMainContextSquash(details.agentId);
	details.mainContextState = "squashed";
	return {
		message: {
			...event.message,
			details: { ...details, mainContextState: "squashed" },
		},
	};
}
