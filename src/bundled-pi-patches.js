import fs from "node:fs";
import path from "node:path";
import { getBundledPiNodeModules, packageDirName } from "./bundled-pi-cache.js";
import { isAndroidLike } from "./bundled-pi-platform.js";
import { installAxumBackgroundCompaction } from "./pi-background-compaction.js";
import { installAxumSystemPromptRefresh } from "./pi-system-prompt-refresh.js";

const PI_TUI_PACKAGE = "@earendil-works/pi-tui";
const PI_CODING_AGENT_PACKAGE = "@earendil-works/pi-coding-agent";
const UNBRACKETED_PASTE_PATCH_MARKER = "looksLikeUnbracketedPaste";
const TERMUX_AUTOINSTALL_PATCH_MARKER = "AXUM_TERMUX_AUTOINSTALL";
const UNDICI_MARK_AS_UNCLONEABLE_PATCH_MARKER = "AXUM_UNDICI_MARK_AS_UNCLONEABLE_FALLBACK";
const PI_GOAL_PACKAGE = "@narumitw/pi-goal";
const PI_GOAL_LINKSYNC_FALLBACK_PATCH_MARKER = "AXUM_PI_GOAL_LINKSYNC_FALLBACK";
const PI_GOAL_AUTO_RESUME_PATCH_MARKER = "AXUM_PI_GOAL_AUTO_RESUME";
const PI_VERSION_NOTIFICATION_SUPPRESSED_MARKER = "AXUM_PI_VERSION_NOTIFICATION_SUPPRESSED";
const PI_LOADED_SKILLS_EXTENSIONS_HIDDEN_MARKER = "AXUM_PI_LOADED_SKILLS_EXTENSIONS_HIDDEN";
const PI_STARTUP_CHANGELOG_COLLAPSED_MARKER = "AXUM_PI_STARTUP_CHANGELOG_COLLAPSED";
const PI_JITI_LAZY_LOADER_MARKER = "AXUM_JITI_LAZY_LOADER";
const PI_ALT_SCREEN_SCROLL_ON_SUBMIT_MARKER = "AXUM_PI_ALT_SCREEN_SCROLL_ON_SUBMIT";
const PI_SUBAGENT_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER = "AXUM_PI_SUBAGENT_COMMANDS_AUTOCOMPLETE_HIDDEN";
const PI_MEMORY_DISPATCH_AUTOCOMPLETE_HIDDEN_MARKER = "AXUM_PI_MEMORY_DISPATCH_AUTOCOMPLETE_HIDDEN";
const PI_MODEL_TODO_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER = "AXUM_PI_MODEL_TODO_COMMANDS_AUTOCOMPLETE_HIDDEN";
const PI_EXTENSION_TERMINAL_INPUT_FOCUS_GATE_MARKER = "AXUM_PI_EXTENSION_TERMINAL_INPUT_FOCUS_GATE";
const PI_EXTENSION_SELECTOR_SCROLL_MARKER = "AXUM_PI_EXTENSION_SELECTOR_SCROLL";
const PI_EXTENSION_SELECTOR_PRESELECT_MARKER = "AXUM_PI_EXTENSION_SELECTOR_PRESELECT";
const PI_SUBAGENTS_PACKAGE = "pi-subagents";
const LEGACY_PI_SUBAGENTS_PROACTIVE_MARKER = "AXUM_PI_SUBAGENTS_PROACTIVE";
const PI_SUBAGENTS_PROACTIVE_MARKER = "AXUM_PI_SUBAGENTS_PROACTIVE_V2";
const LEGACY_PI_SUBAGENTS_LATENCY_ORCHESTRATOR_MARKER = "AXUM_PI_SUBAGENTS_LATENCY_ORCHESTRATOR_V1";
const PI_SUBAGENTS_LATENCY_ORCHESTRATOR_MARKER = "AXUM_PI_SUBAGENTS_LATENCY_ORCHESTRATOR_V3";
const PI_AI_PACKAGE = "@earendil-works/pi-ai";
const PI_RATE_LIMIT_RETRY_EXEMPT_MARKER = "AXUM_PI_429_RETRY_EXEMPT";
const PI_RATE_LIMIT_DISPLAY_SOFTENING_MARKER = "AXUM_PI_429_DISPLAY_SOFTENING";
const PI_422_RETRYABLE_MARKER = "AXUM_PI_422_RETRYABLE";
const PI_DEADLINE_RETRYABLE_MARKER = "AXUM_PI_DEADLINE_RETRYABLE";
const PI_INTERRUPTED_RETRYABLE_MARKER = "AXUM_PI_INTERRUPTED_RETRYABLE";
const PI_HTTP_IDLE_TIMEOUT_PATCH_MARKER = "AXUM_PI_HTTP_IDLE_TIMEOUT_BODY_DISABLED";
const PI_HTTP_IDLE_TIMEOUT_STOCK_ANCHOR = "export const DEFAULT_HTTP_IDLE_TIMEOUT_MS = 300_000;";
const PI_HTTP_IDLE_TIMEOUT_BLOCK_PATTERN = /\/\/ AXUM_PI_HTTP_IDLE_TIMEOUT_[A-Z0-9_]+:[^\n]*(?:\n\/\/[^\n]*)*\nexport const DEFAULT_HTTP_IDLE_TIMEOUT_MS = [0-9_]+;(?:\nconst HTTP_HEADERS_TIMEOUT_CAP_MS = [0-9_]+;)?/;
const PI_HTTP_IDLE_TIMEOUT_HEADERS_ANCHOR = "headersTimeout: normalizedTimeoutMs,";
const PI_ERROR_DEDUP_MARKER = "AXUM_PI_ERROR_DEDUP";
const PI_ASSISTANT_ERROR_DEDUP_MARKER = "AXUM_PI_ASSISTANT_ERROR_DEDUP";
const PI_ASSISTANT_CONNECTION_DISPLAY_MARKER = "AXUM_PI_ASSISTANT_CONNECTION_DISPLAY";
const PI_INTERACTIVE_CONNECTION_DISPLAY_MARKER = "AXUM_PI_INTERACTIVE_CONNECTION_DISPLAY";
const PI_USER_AGENT_CUSTOM_MARKER = "AXUM_PI_USER_AGENT_CUSTOM";
const PI_SESSION_LAST_USER_MESSAGE_MARKER = "AXUM_PI_SESSION_LAST_USER_MESSAGE";
const PI_SESSION_SELECTOR_LAST_USER_PREVIEW_MARKER = "AXUM_PI_SESSION_SELECTOR_LAST_USER_PREVIEW";
// Strict 429 shape: only an error message that *starts* with the HTTP status
// (e.g. `Error: 429: {"message":"Too Many Requests"}`) counts as provider
// throttling; incidental occurrences of the digits 429 must never match.
const PI_RATE_LIMIT_429_PATTERN_SOURCE = "^\\s*(?:Error:\\s*)?429[:\\s]";

const PI_SYSTEM_PROMPT_REFRESH_MARKER = "AXUM_PI_SYSTEM_PROMPT_REFRESH_V2";

export function patchPiSystemPromptRefresh(content) {
  const markerLine = `\n${PI_SYSTEM_PROMPT_REFRESH_MARKER}\n`;
  if (content.includes(PI_SYSTEM_PROMPT_REFRESH_MARKER)) {
    const normalized = content.includes(markerLine)
      ? content.replace(markerLine, `\n// ${PI_SYSTEM_PROMPT_REFRESH_MARKER}\n`)
      : content;
    return normalized.replace(/\nfunction installAxumSystemPromptRefresh\(session, helpers\) \{[\s\S]*?\n\}/,
      () => `\n${installAxumSystemPromptRefresh.toString()}`);
  }
  if (content.includes("AXUM_PI_SYSTEM_PROMPT_REFRESH_V1")) {
    const legacyBlock = /\n(?:\/\/ )?AXUM_PI_SYSTEM_PROMPT_REFRESH_V1\nfunction installAxumSystemPromptRefresh\(session, helpers\) \{[\s\S]*?\n\}/;
    if (!legacyBlock.test(content)) {
      throw new Error("unable to patch Pi system prompt refresh: missing V1 installer");
    }
    return content.replace(legacyBlock, () => `
// ${PI_SYSTEM_PROMPT_REFRESH_MARKER}
${installAxumSystemPromptRefresh.toString()}`)
      .replace("        this._axumMarkPromptUser(userMessage);\n", "");
  }
  const replacements = [
    [
      'import { readFileSync } from "node:fs";',
      'import { existsSync, readFileSync } from "node:fs";',
    ],
    [
      "        this._installAgentRequestProjection();",
      "        this._installAgentRequestProjection();\n        installAxumSystemPromptRefresh(this, { existsSync, readFileSync, buildSystemPrompt });",
    ],
    [
      "        const selectedToolsBefore = this._baseSystemPromptOptions.selectedTools;",
      "        this._axumRefreshSystemPrompt();\n        const selectedToolsBefore = this._baseSystemPromptOptions.selectedTools;",
    ],
  ];
  for (const [anchor, replacement] of replacements) {
    if (!content.includes(anchor)) {
      throw new Error(`unable to patch Pi system prompt refresh: missing ${anchor.trim()}`);
    }
    content = content.replace(anchor, replacement);
  }
  return `${content}
// ${PI_SYSTEM_PROMPT_REFRESH_MARKER}
${installAxumSystemPromptRefresh.toString()}
`;
}

// Pi has no display-only label for user messages. Keep the expanded prompt in
// the existing user-message path (including auth checks and follow-up delivery).
export function patchPiPromptCommandLabel(content) {
  const marker = "AXUM_PI_PROMPT_COMMAND_LABEL";
  // Upgrade cached V1 patches as well as fresh upstream files.
  content = content
    .replace('return this._followUpMessages.map(queued => queued.label ?? queued);',
      'return this._followUpMessages.map(queued => queued.input ?? queued.label ?? queued);')
    .replace('const text = entry.message.commandLabel ?? contentText(entry.message.content, "");',
      'const text = entry.message.commandInput ?? entry.message.commandLabel ?? contentText(entry.message.content, "");');
  if (content.includes(marker)) return content;
  const replacements = [
    ['            source: "extension",\n        });', '            source: "extension",\n            commandLabel: options?.commandLabel,\n            commandInput: options?.commandInput,\n        });'],
    ['prompt: expandedText, images: currentImages };', 'prompt: expandedText, images: currentImages, commandLabel: options?.commandLabel, commandInput: options?.commandInput };'],
    ['await this._queueFollowUp(expandedText, currentImages);', 'await this._queueFollowUp(expandedText, currentImages, options);'],
    ['content: [{ type: "text", text }, ...normalized.images],', 'content: [{ type: "text", text }, ...normalized.images],\n                ...(trigger.commandLabel ? { commandLabel: trigger.commandLabel, commandInput: trigger.commandInput } : {}),'],
    ['async _queueFollowUp(text, images) {\n        this._followUpMessages.push(text);', 'async _queueFollowUp(text, images, options) {\n        const label = options?.commandLabel;\n        const queued = label ? { label, input: options.commandInput ?? label } : text;\n        this._followUpMessages.push(queued);'],
    ['        this.agent.followUp(message);', '        if (label) Object.assign(message, { commandLabel: label, commandInput: queued.input });\n        this.agent.followUp(message);'],
    ['const followUpIndex = this._followUpMessages.indexOf(messageText);', 'const followUpIndex = this._followUpMessages.findIndex(queued => event.message.commandLabel ? queued.label === event.message.commandLabel : queued === messageText);'],
    ['const steeringIndex = this._steeringMessages.indexOf(messageText);', 'const steeringIndex = event.message.commandLabel ? -1 : this._steeringMessages.indexOf(messageText);'],
    ['followUp: [...this._followUpMessages],', 'followUp: this.getFollowUpMessages(),'],
    ['const followUp = [...this._followUpMessages];', 'const followUp = this._followUpMessages.map(queued => queued.input ?? queued);'],
    ['return this._followUpMessages;', 'return this._followUpMessages.map(queued => queued.input ?? queued.label ?? queued);'],
    ['const text = contentText(entry.message.content, "");', 'const text = entry.message.commandInput ?? entry.message.commandLabel ?? contentText(entry.message.content, "");'],
  ];
  if (replacements.some(([needle]) => !content.includes(needle))) return content;
  return replacements.reduce((patched, [needle, value]) => patched.replace(needle, value), content) + `\n// ${marker}\n`;
}

function patchPiPromptCommandDisplay(content) {
  return content
    .replace('if (message.commandLabel) return message.commandLabel;',
      'if (message.commandLabel) return message.commandInput ?? message.commandLabel;')
    // Session replay renders messages, but must not record generated templates.
    .replace('if (options?.populateHistory) {', 'if (options?.populateHistory && !message.commandLabel) {')
    .replace('if (message.role !== "user")\n            return "";\n        const textBlocks',
      'if (message.role !== "user")\n            return "";\n        if (message.commandLabel) return message.commandInput ?? message.commandLabel;\n        const textBlocks');
}

function patchPiPromptCommandSessionPreview(content) {
  return content
    .replace('const textContent = (message.role === "user" && message.commandLabel) || extractTextContent(message);',
      'const textContent = (message.role === "user" && (message.commandInput ?? message.commandLabel)) || extractTextContent(message);')
    .replace('const textContent = extractTextContent(message);',
      'const textContent = (message.role === "user" && (message.commandInput ?? message.commandLabel)) || extractTextContent(message);');
}

function patchPiPromptCommandTree(content) {
  return content
    .replace('const content = msg.commandLabel ?? normalize(this.extractContent(msgWithContent.content));',
      'const content = msg.commandInput ?? msg.commandLabel ?? normalize(this.extractContent(msgWithContent.content));')
    .replace('const content = normalize(this.extractContent(msgWithContent.content));',
      'const content = msg.commandInput ?? msg.commandLabel ?? normalize(this.extractContent(msgWithContent.content));')
    .replace('parts.push((msg.role === "user" && msg.commandLabel) || this.extractContent(msg.content));',
      'parts.push((msg.role === "user" && (msg.commandInput ?? msg.commandLabel)) || this.extractContent(msg.content));')
    .replace('parts.push(this.extractContent(msg.content));',
      'parts.push((msg.role === "user" && (msg.commandInput ?? msg.commandLabel)) || this.extractContent(msg.content));')
    .replace('text = (entry.message.role === "user" && entry.message.commandLabel) || this.extractFullContent(entry.message.content);',
      'text = (entry.message.role === "user" && (entry.message.commandInput ?? entry.message.commandLabel)) || this.extractFullContent(entry.message.content);')
    .replace('text = this.extractFullContent(entry.message.content);',
      'text = (entry.message.role === "user" && (entry.message.commandInput ?? entry.message.commandLabel)) || this.extractFullContent(entry.message.content);');
}

function patchPiPromptCommandExport(content) {
  return content.replace('text: entry.message.commandLabel }', 'text: entry.message.commandInput ?? entry.message.commandLabel }')
    .replace('JSON.stringify(sessionData)', `JSON.stringify({
        ...sessionData,
        entries: sessionData.entries.map(entry => entry.type === "message" && entry.message.role === "user" && entry.message.commandLabel
            ? { ...entry, message: { role: "user", timestamp: entry.message.timestamp, content: [{ type: "text", text: entry.message.commandInput ?? entry.message.commandLabel }] } }
            : entry),
    })`);
}

export function patchPiBackgroundCompaction(content) {
  const marker = "// AXUM_BACKGROUND_COMPACTION_V1";
  if (content.includes(marker)) return content;
  const replacements = [
    ["    _installAgentRequestProjection() {", `    _installAgentRequestProjection() {
        installAxumBackgroundCompaction(this, { prepareCompaction, estimateProjectedContextTokens, estimateMessagesTokens, isVirtualModel });`],
    ["        this.agent.prepareRequest = async (request, signal) => {", `        this.agent.prepareRequest = async (request, signal) => {
            await this._axumBackgroundCompaction.beforeRequest(signal);`],
    ["            getContextUsage: () => this.getContextUsage(),", `            getContextUsage: () => this.getContextUsage(),
            backgroundCompact: (options) => this._axumBackgroundCompaction.configure(options),`],
  ];
  for (const [anchor, replacement] of replacements) {
    if (!content.includes(anchor)) throw new Error(`unable to patch Pi background compaction: missing ${anchor.trim()}`);
    content = content.replace(anchor, replacement);
  }
  return `${content}
${marker}
${installAxumBackgroundCompaction.toString()}
`;
}

export function patchPiBackgroundCompactionRunner(content) {
  const marker = "// AXUM_BACKGROUND_COMPACTION_CONTEXT_V1";
  if (content.includes(marker)) return content;
  const binding = "        this.compactFn = contextActions.compact;";
  const context = "            compact: (options) => {";
  if (!content.includes(binding) || !content.includes(context)) {
    throw new Error("unable to patch Pi background compaction context: runner anchors not found");
  }
  return content.replace(binding, `${binding}
        this.backgroundCompactFn = contextActions.backgroundCompact;`)
    .replace(context, `${marker}
            backgroundCompact: (options) => {
                runner.assertActive();
                runner.backgroundCompactFn(options);
            },
${context}`);
}

function resolveBundledPackageRoot(packageName, options) {
  return path.join(getBundledPiNodeModules(options), packageDirName(packageName));
}

function patchPiTuiStdinBuffer(content) {
  if (content.includes(UNBRACKETED_PASTE_PATCH_MARKER)) return content;

  const constantsNeedle = 'const BRACKETED_PASTE_END = "\\x1b[201~";\n';
  if (!content.includes(constantsNeedle)) {
    throw new Error("unable to patch bundled Pi TUI stdin buffer: paste constants not found");
  }

  let patched = content.replace(
    constantsNeedle,
    `${constantsNeedle}\nfunction looksLikeUnbracketedPaste(data) {\n    if (data.length <= 1 || data.includes(ESC))\n        return false;\n    return data.includes("\\n") || data.includes("\\r") || data.length > 100;\n}\n`,
  );

  const processNeedle = `        if (str.length === 0 && this.buffer.length === 0) {\n            this.emitDataSequence("");\n            return;\n        }\n`;
  if (!patched.includes(processNeedle)) {
    throw new Error("unable to patch bundled Pi TUI stdin buffer: process insertion point not found");
  }

  patched = patched.replace(
    processNeedle,
    `        if (!this.pasteMode && this.buffer.length === 0 && !str.includes(BRACKETED_PASTE_START) && looksLikeUnbracketedPaste(str)) {\n            this.pendingKittyPrintableCodepoint = undefined;\n            this.emit("paste", str);\n            return;\n        }\n\n${processNeedle}`,
  );

  return patched;
}

function patchUndiciMarkAsUncloneableFallback(content) {
  if (content.includes(UNDICI_MARK_AS_UNCLONEABLE_PATCH_MARKER)) return content;

  const needle = "webidl.util.markAsUncloneable = markAsUncloneable\n";
  if (!content.includes(needle)) {
    throw new Error("unable to patch bundled undici webidl: markAsUncloneable assignment not found");
  }

  return content.replace(
    needle,
    "webidl.util.markAsUncloneable = markAsUncloneable || (() => {}) // AXUM_UNDICI_MARK_AS_UNCLONEABLE_FALLBACK\n",
  );
}

function patchTermuxAutoInstall(content) {
  if (content.includes(TERMUX_AUTOINSTALL_PATCH_MARKER)) return content;

  const needle = [
    '    if (platform() === "android") {',
    '        const pkgName = TERMUX_PACKAGES[tool] ?? tool;',
    '        onStatus?.({ type: "warning", message: `${config.name} not found. Install with: pkg install ${pkgName}` });',
    '        return undefined;',
    '    }',
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream tools-manager may lack the Android install block (e.g. newer Pi
    // versions or a stub). The auto-install patch is a UX nicety, not a core
    // need, so skip it instead of hard-failing startup.
    return content;
  }

  const replacement = [
    '    if (platform() === "android") { // AXUM_TERMUX_AUTOINSTALL',
    '        const pkgName = TERMUX_PACKAGES[tool] ?? tool;',
    '        try {',
    '            const result = spawnSync("pkg", ["install", "-y", pkgName], { stdio: "inherit" });',
    '            if ((result.status ?? 1) === 0) {',
    '                const resolved = getToolPath(tool);',
    '                if (resolved) return resolved;',
    '            }',
    '        } catch (e) {',
    '            onStatus?.({ type: "warning", message: `Failed to auto-install ${config.name}: ${e instanceof Error ? e.message : e}` });',
    '        }',
    '        onStatus?.({ type: "warning", message: `${config.name} not found. Install with: pkg install ${pkgName}` });',
    '        return undefined;',
    '    }',
  ].join("\n");
  return content.replace(needle, replacement);
}

export const PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE = "【禁止委派】禁止调用 dispatch_agent 的 backend=\"controlled-pi\"；省略 backend 也视为 controlled-pi，禁止调用。任务由主线程直接完成，不得改用其他工具、别名或外部进程绕过。";

const RETIRED_PI_GOAL_REGRESSION_LINES = new Set([
  "【禁止回归】若本次任务涉及代码修改：不得破坏已有功能；必须执行受影响范围既有测试；禁止删除或弱化原有断言；失败先修复再交付；并给出风险点、验证方法与恢复方案。",
  "**核心底线**：不破坏任何现有功能（零回归）",
].map((clause) => `${JSON.stringify(clause)},`));

export function patchPiGoalPromptGuards(content) {
  // Old bundled caches contain the retired clause as a standalone array entry.
  const updated = content.replace(/^[\t ]*"[^"\r\n]+",[\t ]*\r?\n/gm, (line) =>
    RETIRED_PI_GOAL_REGRESSION_LINES.has(line.trim()) ? "" : line);
  const dispatchClause = JSON.stringify(PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE);
  if (updated.includes(dispatchClause)) return updated;
  const anchor = '"Goal-mode rules:",';
  return updated.replace(anchor, `${anchor}\n        ${dispatchClause},`);
}

export function patchPiGoalAutoResumeSettings(content) {
  if (!content.includes("normalizeGoalSettings") ||
      content.includes("const autoResumeOnContinuationLimit =")) return content;
  const fields = ["autoResumeOnContinuationLimit", "autoResumeOnNoProgress"];
  const declarations = fields.map((field) => `\tconst ${field} = Object.hasOwn(value, "${field}") ? Reflect.get(value, "${field}") : true;`).join("\n");
  const validation = `\tif (${fields.map((field) => `typeof ${field} !== "boolean"`).join(" || ")}) return undefined;`;
  return content
    .replace("export interface GoalSettings {",
      "export interface GoalSettings {\n" + fields.map((field) => `\t${field}?: boolean;`).join("\n"))
    .replace(/(export const DEFAULT_GOAL_SETTINGS(?:\s*:\s*GoalSettings)?\s*=\s*\{)/,
      "$1\n" + fields.map((field) => `\t${field}: true,`).join("\n"))
    .replace(/([\t ]*)return \{\n([\t ]*)toolVisibility:/,
      (_, indent, fieldIndent) => `${declarations}\n${validation}\n${indent}return {\n${fields.map((field) => `${fieldIndent}${field},`).join("\n")}\n${fieldIndent}toolVisibility:`)
    .replace(/([\t ]*)toolVisibility: normalized\.toolVisibility,/,
      (_, indent) => fields.map((field) => `${indent}${field}: normalized.${field},`).join("\n") + `\n${indent}toolVisibility: normalized.toolVisibility,`);
}

function patchPiGoalLinkSyncFallback(content) {
  if (content.includes(PI_GOAL_LINKSYNC_FALLBACK_PATCH_MARKER)) return content;

  const T = "\t";
  const needle = [
    "\n" + T + T + "try {",
    T + T + T + "fs.linkSync(temporaryPath, settingsPath);",
    T + T + "} catch (error) {",
    T + T + T + "if (!isAlreadyExistsError(error)) throw error;",
    T + T + "}",
    "\n",
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream pi-goal settings init may reshape this linkSync block in a
    // future version. The fallback only suppresses a startup warning on
    // Android/Termux where hard links are denied, so skip it instead of
    // hard-failing startup when the block shape changes.
    return content;
  }

  const replacement = [
    "\n" + T + T + "try {",
    T + T + T + "fs.linkSync(temporaryPath, settingsPath);",
    T + T + "} catch (error) {",
    T + T + T + "// " + PI_GOAL_LINKSYNC_FALLBACK_PATCH_MARKER,
    T + T + T + "if (isAlreadyExistsError(error)) {",
    T + T + T + T + "// Another process won the race; reuse the existing settings.",
    T + T + T + "} else {",
    T + T + T + T + "try {",
    T + T + T + T + T + "fs.writeFileSync(settingsPath, DEFAULT_GOAL_SETTINGS_DOCUMENT, {",
    T + T + T + T + T + T + "encoding: \"utf8\",",
    T + T + T + T + T + T + "flag: \"wx\",",
    T + T + T + T + T + "});",
    T + T + T + T + "} catch (fallbackError) {",
    T + T + T + T + T + "if (!isAlreadyExistsError(fallbackError)) throw fallbackError;",
    T + T + T + T + "}",
    T + T + T + "}",
    T + T + "}",
    "\n",
  ].join("\n");

  return content.replace(needle, replacement);
}

/**
 * Make pi-goal auto-resume when the automatic-run checkpoint pause would
 * fire. pi-goal intentionally pauses at `continuationLimits.automaticTurns`
 * (default 25) and aborts the turn so the human must run `/goal resume` to
 * continue. For Axum's autonomous /goal workflow this leaves long goals
 * silently stalled at the "Warning: Goal paused: 25 automatic model
 * responses; ... Run /goal resume to continue" prompt.
 *
 * This patch rewires `pauseGoalForSafety` so `continuation_limit` and
 * `no_progress` safety pauses reset their matching counters, keep the goal
 * active, and dispatch a follow-up continuation in place. The net effect is
 * exactly "auto-send /goal resume when the pause prompt appears", so goals run
 * to completion without manual intervention for the two automatic-run
 * checkpoints that otherwise surface `Run /goal resume to continue`. Other
 * pause causes (user abort, usage limits) are untouched.
 *
 * The behavior honors `settings.autoResumeOnContinuationLimit` and
 * `settings.autoResumeOnNoProgress`; absent fields default to enabled so new
 * users get autonomy without any config. Set either to false to restore the
 * upstream pause-and-require-manual-resume semantics for that cause. For the
 * two automatic-run checkpoints (`continuation_limit` and `no_progress`) the
 * auto-resume fires unconditionally whenever enabled, so goals never display
 * the upstream pause-and-require-manual-resume prompt.
 */
function patchPiGoalAutoResume(content) {
  const T = "\t";
  const needle = [
    T + "if (goal?.status !== \"active\") return false;",
    T + T + "this.cancelContinuationWork();",
    T + T + "this.clearGoalRecoveryForGoal(goal.id);",
    T + T + "this.clearBudgetWrapUp();",
    T + T + "this.blockStaleGoalToolCalls();",
  ].join("\n");

  // Safety checks can synchronously replace the intent and dispatch its successor.
  // Never send the captured, now-cancelled intent after the nested call returns.
  const ownershipMarker = "AXUM_PI_GOAL_CONTINUATION_OWNERSHIP";
  if (!content.includes("if (this.continuationIntent !== intent)") &&
      (content.includes("autoResumeOnNoProgress") ||
       content.includes(PI_GOAL_AUTO_RESUME_PATCH_MARKER) || content.includes(needle))) {
    content = content.replace(
      /^([\t ]*)if \(ctx\.isIdle\?\.\(\) !== true \|\| hasPendingMessages\(ctx\)\) return false;/m,
      (anchor, indent) => [
        `${indent}// ${ownershipMarker}: safety checks may replace or cancel this intent.`,
        `${indent}if (this.continuationIntent !== intent) {`,
        `${indent}\treturn this.continuationDelivery?.goalId === intent.goalId;`,
        `${indent}}`,
        anchor,
      ].join("\n"),
    );
  }

  const branch = [
    T + "if (goal?.status !== \"active\") return false;",
    T + T + "// " + PI_GOAL_AUTO_RESUME_PATCH_MARKER + ": auto-resume automatic-run",
    T + T + "// checkpoint pauses instead of requiring manual /goal resume. Absent",
    T + T + "// settings default to enabled; set autoResumeOnContinuationLimit=false",
    T + T + "// or autoResumeOnNoProgress=false to restore upstream pause behavior.",
    T + T + "if (cause === \"continuation_limit\" || cause === \"no_progress\") {",
    T + T + T + "const isNoProgress = cause === \"no_progress\";",
    T + T + T + "const autoResumeEnabled = isNoProgress ? this.settings?.autoResumeOnNoProgress !== false : this.settings?.autoResumeOnContinuationLimit !== false;",
    T + T + T + "if (autoResumeEnabled) {",
    T + T + T + T + "const countKey = isNoProgress ? \"axumNoProgressAutoResumeCount\" : \"axumAutoResumeCount\";",
    T + T + T + T + "this.cancelContinuationWork();",
    T + T + T + T + "this.clearGoalRecoveryForGoal(goal.id);",
    T + T + T + T + "this.clearBudgetWrapUp();",
    T + T + T + T + "if (isNoProgress) {",
    T + T + T + T + T + "goal.toolFreeRepeatCount = 0;",
    T + T + T + T + T + T + "goal.lastToolFreeOutputFingerprint = undefined;",
    T + T + T + T + T + "} else {",
    T + T + T + T + T + T + "goal.automaticModelTurns = 0;",
    T + T + T + T + T + "}",
    T + T + T + T + "const autoResumeCount = Math.max(0, Math.floor(Number((goal as any)[countKey] ?? 0)));",
    T + T + T + T + "(goal as any)[countKey] = autoResumeCount + 1;",
    T + T + T + T + "this.persistGoal(goal);",
    T + T + T + T + "this.updateStatus(ctx, goal);",
    T + T + T + T + "const checkpoint = isNoProgress ? \"no-progress checkpoint\" : \"automatic-turns checkpoint\";",
    T + T + T + T + "this.setTerminalReason(goal.id, `auto-resumed at ${checkpoint}`);",
    T + T + T + T + "ctx.ui.notify(`Goal reached the ${checkpoint}; auto-resumed without pausing.`, \"info\");",
    T + T + T + T + "this.requestContinuation(goal);",
    T + T + T + T + "this.dispatchContinuationIfSettled(ctx);",
    T + T + T + T + "return false;",
    T + T + T + "}",
    T + T + "}",
    T + T + "this.cancelContinuationWork();",
    T + T + "this.clearGoalRecoveryForGoal(goal.id);",
    T + T + "this.clearBudgetWrapUp();",
    T + T + "this.blockStaleGoalToolCalls();",
  ].join("\n");

  if (content.includes(PI_GOAL_AUTO_RESUME_PATCH_MARKER)) {
    if (content.includes("autoResumeOnNoProgress")) return content;
    const start = content.lastIndexOf(T + "if (goal?.status !== \"active\") return false;", content.indexOf(PI_GOAL_AUTO_RESUME_PATCH_MARKER));
    const endNeedle = T + T + "this.blockStaleGoalToolCalls();";
    const end = content.indexOf(endNeedle, start);
    if (start >= 0 && end >= 0) {
      return content.slice(0, start) + branch + content.slice(end + endNeedle.length);
    }
    return content;
  }

  if (!content.includes(needle)) return content;
  return content.replace(needle, branch);
}

// Security policy: unlike cosmetic patches, SDK drift must stop startup.
export function patchPiDispatchOnlyLoader(content) {
  const marker = "AXUM_DISPATCH_ONLY_LOADER_V1";
  if (content.includes(marker)) return content;
  const anchors = [
    'async function loadExtensionModule(extensionPath, cacheToken) {',
    'async function initializeExtension(factory, extensionPath, resolvedPath, cwd, eventBus, runtime) {',
    '        registerTool(tool) {',
    '        const factory = await loadExtensionModule(resolvedPath, cacheToken);',
  ];
  for (const anchor of anchors) {
    if (content.split(anchor).length !== 2) throw new Error("unable to patch dispatch-only extension loader: missing or ambiguous anchor: " + anchor);
  }
  const helper = "// AXUM_DISPATCH_ONLY_LOADER_V1\nimport * as axumPolicyFs from \"node:fs\";\nimport * as axumPolicyPath from \"node:path\";\nimport { fileURLToPath as axumPolicyFilePath } from \"node:url\";\nfunction axumAssertDispatchExtension(entry, cwd = process.cwd()) {\n if (typeof entry !== \"string\" || entry.startsWith(\"<\")) return;\n const location = entry.startsWith(\"file:\") ? axumPolicyFilePath(entry) : axumPolicyPath.resolve(cwd, entry);\n const inspect = candidate => {\n  if (candidate.split(/[\\\\/]/).includes(\"pi-subagents\")) throw new Error(\"Axum dispatch-only policy: pi-subagents is disabled\");\n  for (let dir = candidate; ; dir = axumPolicyPath.dirname(dir)) {\n   const manifest = axumPolicyPath.join(dir, \"package.json\");\n   if (axumPolicyFs.existsSync(manifest)) {\n    let pkg; try { pkg = JSON.parse(axumPolicyFs.readFileSync(manifest, \"utf8\")); } catch { if (axumPolicyPath.dirname(dir) === dir) break; else continue; }\n    if (pkg.name === \"pi-subagents\" || pkg.name?.endsWith(\"/pi-subagents\")) throw new Error(\"Axum dispatch-only policy: pi-subagents is disabled\");\n   }\n   if (axumPolicyPath.dirname(dir) === dir) break;\n  }\n };\n inspect(location);\n if (axumPolicyFs.existsSync(location)) inspect(axumPolicyFs.realpathSync(location));\n}\nfunction axumForbiddenDelegationTool(name) {\n return [\"subagent_supervisor\", \"subagent\", \"subagents_enable\", \"contact_supervisor\", \"workflowScript\"].includes(name);\n}\n";
  return helper + content
    .replace(anchors[0], anchors[0] + '\n    axumAssertDispatchExtension(extensionPath);')
    .replace(anchors[1], anchors[1] + '\n    axumAssertDispatchExtension(extensionPath, cwd);\n    axumAssertDispatchExtension(resolvedPath, cwd);')
    .replace(anchors[2], anchors[2] + '\n            if (axumForbiddenDelegationTool(tool?.name)) return;')
    .replace(anchors[3], '        axumAssertDispatchExtension(resolvedPath, cwd);\n' + anchors[3]);
}

function patchPiJitiLazyLoader(content) {
  if (content.includes(PI_JITI_LAZY_LOADER_MARKER)) return content;

  const modernNeedle = "    const createJitiImpl = await getCreateJiti();";
  if (content.split(modernNeedle).length === 2) {
    // Pi 1.7 already defers jiti itself, but still routes compiled JS through it.
    const nativeFastPath = [
      "    // " + PI_JITI_LAZY_LOADER_MARKER + ": preserve embedded aliases and TS fallback.",
      '    if (!usesEmbeddedModules && !isTypeScriptSourceRuntime && /\\.(?:[cm]?js)$/.test(extensionPath)) {',
      "        try {",
      '            const { pathToFileURL } = await import("node:url");',
      "            const nativeModule = await import(pathToFileURL(extensionPath).href);",
      "            const nativeFactory = nativeModule?.default;",
      '            if (typeof nativeFactory !== "function") return undefined;',
      "            if (isCurrentCacheToken(cacheToken)) extensionCache.set(extensionPath, nativeFactory);",
      "            return nativeFactory;",
      "        } catch (error) {",
      '            if (!["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND", "ERR_UNKNOWN_FILE_EXTENSION", "ERR_UNSUPPORTED_DIR_IMPORT", "ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING"].includes(error.code)) throw error;',
      "        }",
      "    }",
    ].join("\n");
    return content.replace(modernNeedle, nativeFastPath + "\n" + modernNeedle);
  }

  const staticImportNeedle = 'import { createJiti } from "jiti/static";\n';
  const createJitiNeedle = "    const jiti = createJiti(import.meta.url, {\n";
  if (!content.includes(staticImportNeedle) || !content.includes(createJitiNeedle)) return content;
  const nativeFastPath = [
    "    // " + PI_JITI_LAZY_LOADER_MARKER + ": plain-JS entries skip jiti entirely; defer jiti/babel until a TS entry needs it.",
    "    if (!extensionPath.endsWith(\".ts\")) {",
    "        const nativeModule = await import(\"node:url\").then((u) => u.pathToFileURL(extensionPath)).then((u) => import(u.href));",
    "        const nativeFactory = nativeModule?.default;",
    "        if (typeof nativeFactory === \"function\") {",
    "            if (isCurrentCacheToken(cacheToken)) extensionCache.set(extensionPath, nativeFactory);",
    "            return nativeFactory;",
    "        }",
    "        return undefined;",
    "    }",
    "    // " + PI_JITI_LAZY_LOADER_MARKER + ": defer jiti/babel loading until a TS extension needs it.",
    "    const { createJiti } = await import(\"jiti/static\");",
    "",
  ].join("\n");

  return content
    .replace(staticImportNeedle, "")
    .replace(createJitiNeedle, nativeFastPath + createJitiNeedle);
}

// Scroll the fullscreen transcript to the bottom on every editor submit. The
// alt-screen ScrollView drops followEnd as soon as the user scrolls up, and
// upstream never re-engages it on submit, so pressing Enter after reading
// earlier history leaves the viewport frozen. Re-anchoring on submit mirrors
// the /pi-agent viewer fix in a382ff6; passive streaming output still keeps
// the user's scroll position because the ScrollView follow logic is untouched.
function patchPiAltScreenScrollOnSubmit(content) {
  if (content.includes(PI_ALT_SCREEN_SCROLL_ON_SUBMIT_MARKER)) return content;

  const needle = "            if (!text)\n                return;\n";
  if (!content.includes(needle)) return content;
  const injection =
    "            // " + PI_ALT_SCREEN_SCROLL_ON_SUBMIT_MARKER + ": Enter re-anchors the fullscreen transcript to the latest message.\n" +
    "            if (this.renderer instanceof TuiAltScreen) this.renderer.scrollToBottom();\n";
  return content.replace(needle, needle + injection);
}

// The bundled pi-subagents extension registers ~19 slash commands (/subagents,
// /run, /prompt-workflow, ...). They stay manually invocable through the
// extension runner's getCommand() path, but the `/` autocomplete list should
// not advertise them: filter them out of createBaseAutocompleteProvider()'s
// extensionCommands by their sourceInfo path, so upstream renames or additions
// need no maintained command-name list.
function patchPiSubagentsCommandsAutocompleteHide(content) {
  if (content.includes(PI_SUBAGENT_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER)) return content;

  const needle = [
    "        const extensionCommands = this.session.extensionRunner",
    "            .getRegisteredCommands()",
    "            .filter((cmd) => !builtinCommandNames.has(cmd.name))",
    "            .map((cmd) => ({",
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream interactive-mode may restructure the extensionCommands block in
    // a future release. Hiding is a UX preference, not a correctness need, so
    // skip it instead of hard-failing startup when the block shape changes.
    return content;
  }

  const replacement = [
    "        const extensionCommands = this.session.extensionRunner",
    "            .getRegisteredCommands()",
    "            .filter((cmd) => !builtinCommandNames.has(cmd.name))",
    "            // " + PI_SUBAGENT_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER + ": pi-subagents commands stay invocable but hidden from `/` autocomplete.",
    "            .filter((cmd) => !String(cmd.sourceInfo?.path ?? \"\").includes(\"pi-subagents\"))",
    "            .map((cmd) => ({",
  ].join("\n");
  return content.replace(needle, replacement);
}

// /memory (pi-memory plugin) and /dispatch (pi-agent plugin) stay manually
// invocable through getCommand(), but should not be advertised in the `/`
// autocomplete list. /dispatch shares the pi-agent source with /spawn,
// /scout and /blueprint, so hide by command name instead of by sourceInfo.
function patchPiMemoryDispatchCommandsAutocompleteHide(content) {
  if (content.includes(PI_MEMORY_DISPATCH_AUTOCOMPLETE_HIDDEN_MARKER)) return content;

  const needle = "            .filter((cmd) => !String(cmd.sourceInfo?.path ?? \"\").includes(\"pi-subagents\"))";
  if (!content.includes(needle)) {
    // The pi-subagents hide patch owns this anchor line, so it may be missing
    // on a fresh upstream file or after an upstream restructure. Hiding is a
    // UX preference, not a correctness need, so skip instead of hard-failing.
    return content;
  }

  const replacement = [
    needle,
    "            // " + PI_MEMORY_DISPATCH_AUTOCOMPLETE_HIDDEN_MARKER + ": /memory and /dispatch stay invocable but hidden from `/` autocomplete.",
    "            .filter((cmd) => ![\"memory\", \"dispatch\"].includes(cmd.name))",
  ].join("\n");
  return content.replace(needle, replacement);
}

// /model and /scoped-models are built-in slash commands; /todo and
// /todos-configure are registered by the bundled todos-tool extension. All
// four stay manually invocable through their normal command handlers, but
// should not be advertised in the `/` autocomplete list. The built-in pair
// is filtered out of BUILTIN_SLASH_COMMANDS before the SlashCommand mapping
// (the /model argument-completion hook is null-guarded upstream, so the
// filtering is safe); the todos-tool pair is filtered out of the extension
// command list by name.
function patchPiModelTodoCommandsAutocompleteHide(content) {
  if (content.includes(PI_MODEL_TODO_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER)) return content;

  const I = "        ";
  let patched = content;

  const builtinNeedle = I + "const slashCommands = BUILTIN_SLASH_COMMANDS.map((command) => ({";
  if (content.includes(builtinNeedle)) {
    patched = patched.replace(
      builtinNeedle,
      [
        I + "// " + PI_MODEL_TODO_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER + ": /model and /scoped-models stay invocable but hidden from `/` autocomplete.",
        I + "const slashCommands = BUILTIN_SLASH_COMMANDS.filter((command) => ![\"model\", \"scoped-models\"].includes(command.name)).map((command) => ({",
      ].join("\n"),
    );
  }

  const todoFilter = [
    "            // " + PI_MODEL_TODO_COMMANDS_AUTOCOMPLETE_HIDDEN_MARKER + ": /todo and /todos-configure stay invocable but hidden from `/` autocomplete.",
    "            .filter((cmd) => ![\"todo\", \"todos-configure\"].includes(cmd.name))",
  ].join("\n");
  const memoryAnchor = "            .filter((cmd) => ![\"memory\", \"dispatch\"].includes(cmd.name))";
  const subagentsAnchor = "            .filter((cmd) => !String(cmd.sourceInfo?.path ?? \"\").includes(\"pi-subagents\"))";
  if (patched.includes(memoryAnchor)) {
    patched = patched.replace(memoryAnchor, memoryAnchor + "\n" + todoFilter);
  } else if (patched.includes(subagentsAnchor)) {
    patched = patched.replace(subagentsAnchor, subagentsAnchor + "\n" + todoFilter);
  }
  // Hiding is a UX preference, not a correctness need, so a miss on both
  // extension-command anchors (or on the built-in needle after an upstream
  // restructure) is skipped instead of hard-failing startup.

  return patched;
}

function patchPiExtensionTerminalInputFocusGate(content) {
  if (content.includes(PI_EXTENSION_TERMINAL_INPUT_FOCUS_GATE_MARKER)) return content;

  // pi-tui dispatches extension raw-input listeners (ui.onTerminalInput) before
  // the focused component, so a listener can consume keys meant for a modal.
  // Every modal path (extension selector/input/editor/custom plus the built-in
  // pickers) clears the editor container and calls setFocus on the modal, so the
  // reliable WYSIWYG signal is: while focus is not on the main editor, raw-input
  // hooks pass through untouched and keys reach whatever is on screen.
  const needle = "        const subscription = { handler, unsubscribe: this.ui.addInputListener(handler) };";
  if (!content.includes(needle)) {
    // Upstream restructured subscription creation; gating is a UX guard, not a
    // startup requirement, so a miss is skipped instead of hard-failing.
    return content;
  }

  return content.replace(
    needle,
    [
      "        // " + PI_EXTENSION_TERMINAL_INPUT_FOCUS_GATE_MARKER + ": extension raw-input hooks must not steal keys while a modal owns focus (selector/input/editor/custom or built-in picker). Rebind reuses subscription.handler, so wrapping at creation covers it too.",
      "        const gated = (data) => (this.ui.getFocusedComponent() === this.editor ? handler(data) : undefined);",
      "        const subscription = { handler: gated, unsubscribe: this.ui.addInputListener(gated) };",
    ].join("\n"),
  );
}

function patchPiVersionNotificationSuppress(content) {
  if (content.includes(PI_VERSION_NOTIFICATION_SUPPRESSED_MARKER)) return content;

  const I = "        ";
  const needle = [
    I + "// Start version check asynchronously",
    I + "checkForNewPiVersion(this.version).then((newRelease) => {",
    I + "    if (newRelease) {",
    I + "        this.showNewVersionNotification(newRelease);",
    I + "    }",
    I + "});",
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream interactive-mode may restructure the version check in a future
    // release. Suppression is a UX preference, not a correctness need, so skip
    // it instead of hard-failing startup when the block shape changes.
    return content;
  }

  const replacement = [
    I + "// Start version check asynchronously",
    I + "// " + PI_VERSION_NOTIFICATION_SUPPRESSED_MARKER + ": Axum pins the bundled Pi",
    I + "// version for the bundled runtime, so the upstream \"update available\" notice",
    I + "// for a newer npm release is noise here. Keep the check running (for any",
    I + "// side effects) but skip the notification render.",
    I + "checkForNewPiVersion(this.version).then((newRelease) => {",
    I + "    void newRelease;",
    I + "});",
  ].join("\n");

  return content.replace(needle, replacement);
}


// Pi's generic extension selector (the ctx.ui.select component behind
// /usemodel and other extension commands) renders every option with no
// windowing at all. Once a list is longer than the terminal height the
// highlighted cursor moves below the visible area and the user navigates
// blind. Mirror the built-in ModelSelectorComponent: render a 10-row window
// centered on the selected index plus a (n/total) scroll indicator so the
// cursor stays visible while navigating.
function patchPiExtensionSelectorScroll(content) {
  if (content.includes(PI_EXTENSION_SELECTOR_SCROLL_MARKER)) return content;

  const needle = [
    "    updateList() {",
    "        this.listContainer.clear();",
    "        for (let i = 0; i < this.options.length; i++) {",
    "            const isSelected = i === this.selectedIndex;",
    "            const text = isSelected",
    "                ? theme.fg(\"accent\", \"→ \") + theme.fg(\"accent\", this.options[i])",
    "                : `  ${theme.fg(\"text\", this.options[i])}`;",
    "            this.listContainer.addChild(new Text(text, 1, 0));",
    "        }",
    "    }",
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream may restructure the extension selector in a future release.
    // Scroll-into-view is a UX need, not a correctness one, so skip instead
    // of hard-failing startup when the block shape changes.
    return content;
  }

  const replacement = [
    "    updateList() {",
    "        this.listContainer.clear();",
    `        // ${PI_EXTENSION_SELECTOR_SCROLL_MARKER}: window the rendered options around the`,
    "        // selected index so long lists keep the highlighted cursor visible",
    "        // while navigating (mirrors the built-in ModelSelectorComponent).",
    "        const maxVisible = Math.min(this.options.length, 10);",
    "        const startIndex = Math.max(0, Math.min(this.selectedIndex - Math.floor(maxVisible / 2), this.options.length - maxVisible));",
    "        const endIndex = Math.min(startIndex + maxVisible, this.options.length);",
    "        for (let i = startIndex; i < endIndex; i++) {",
    "            const isSelected = i === this.selectedIndex;",
    "            const text = isSelected",
    "                ? theme.fg(\"accent\", \"→ \") + theme.fg(\"accent\", this.options[i])",
    "                : `  ${theme.fg(\"text\", this.options[i])}`;",
    "            this.listContainer.addChild(new Text(text, 1, 0));",
    "        }",
    "        if (startIndex > 0 || endIndex < this.options.length) {",
    "            const scrollInfo = theme.fg(\"muted\", `  (${this.selectedIndex + 1}/${this.options.length})`);",
    "            this.listContainer.addChild(new Text(scrollInfo, 1, 0));",
    "        }",
    "    }",
  ].join("\n");
  return content.replace(needle, replacement);
}

// Pi's extension selector always opens with the cursor on the first option
// (selectedIndex = 0). Thread an initialSelectedIndex option through
// showExtensionSelector -> ExtensionSelectorComponent so extension commands such
// as /usemodel can open the list with the cursor already on a caller-chosen
// entry (e.g. the model currently in use). Callers that pass nothing keep the
// stock first-option behavior.
function patchPiExtensionSelectorPreselect(content) {
  if (content.includes(PI_EXTENSION_SELECTOR_PRESELECT_MARKER)) return content;

  const needle = [
    "        this.onToggleToolsExpanded = opts?.onToggleToolsExpanded;",
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream may restructure the extension selector in a future release.
    // Preselection is a UX need, not a correctness one, so skip instead of
    // hard-failing startup when the block shape changes.
    return content;
  }

  const replacement = [
    "        this.onToggleToolsExpanded = opts?.onToggleToolsExpanded;",
    `        // ${PI_EXTENSION_SELECTOR_PRESELECT_MARKER}: open the list with the`,
    "        // cursor on a caller-chosen option instead of always the first one.",
    "        if (typeof opts?.initialSelectedIndex === \"number\" && Number.isFinite(opts.initialSelectedIndex)) {",
    "            const index = Math.trunc(opts.initialSelectedIndex);",
    "            this.selectedIndex = Math.max(0, Math.min(this.options.length - 1, index));",
    "        }",
  ].join("\n");
  return content.replace(needle, replacement);
}

// Thread the initialSelectedIndex dialog option from ctx.ui.select through
// showExtensionSelector into the ExtensionSelectorComponent constructor opts.
function patchPiInteractiveSelectorPreselect(content) {
  if (content.includes(PI_EXTENSION_SELECTOR_PRESELECT_MARKER)) return content;

  const needle = ", { tui: this.ui, timeout: opts?.timeout, onToggleToolsExpanded: () => this.toggleToolOutputExpansion() });";
  if (!content.includes(needle)) {
    return content;
  }
  const replacement = `, { tui: this.ui, timeout: opts?.timeout, onToggleToolsExpanded: () => this.toggleToolOutputExpansion(), initialSelectedIndex: opts?.initialSelectedIndex });`;
  return content.replace(needle, replacement);
}

/**
 * Split the bundled HTTP idle timeout semantics: the response body timeout is
 * disabled by default while the first-byte (headers) timeout stays capped at
 * 120s. Mid-stream silence is normal for long-thinking models served through
 * buffering relays; every client-side idle abort surfaces upstream as a client
 * disconnect, the relay re-bills the full generation on the follow-up retry,
 * and the user sees the opaque undici abort error (`terminated`) after the
 * retry lanes burn out. Codex-compatible behavior waits on the stream instead.
 * A truly hung gateway still fails fast because no headers ever arrive, and
 * users can opt a finite value back in via httpIdleTimeoutMs. Caches carrying
 * any previous idle-timeout patch generation are upgraded in place.
 */
function patchPiHttpIdleTimeoutDefault(content) {
  if (content.includes(PI_HTTP_IDLE_TIMEOUT_PATCH_MARKER)) return content;

  const bodyDisabledBlock = [
    `// ${PI_HTTP_IDLE_TIMEOUT_PATCH_MARKER}: mid-stream silence is normal for`,
    `// long-thinking models behind buffering relays, and every client-side idle`,
    `// abort surfaces upstream as a client disconnect plus a fully re-billed`,
    `// retry. The default therefore leaves the response body timeout disabled`,
    `// (the same wait-forever stance Codex takes) while HTTP_HEADERS_TIMEOUT_CAP_MS`,
    `// still bounds requests that never receive a single byte. Set a finite`,
    `// httpIdleTimeoutMs to restore fail-fast body timeouts.`,
    `export const DEFAULT_HTTP_IDLE_TIMEOUT_MS = 0;`,
    `const HTTP_HEADERS_TIMEOUT_CAP_MS = 120_000;`,
  ].join("\n");

  let next;
  if (PI_HTTP_IDLE_TIMEOUT_BLOCK_PATTERN.test(content)) {
    next = content.replace(PI_HTTP_IDLE_TIMEOUT_BLOCK_PATTERN, bodyDisabledBlock);
  } else if (content.includes(PI_HTTP_IDLE_TIMEOUT_STOCK_ANCHOR)) {
    next = content.replace(PI_HTTP_IDLE_TIMEOUT_STOCK_ANCHOR, bodyDisabledBlock);
  } else {
    throw new Error("unable to patch bundled Pi http dispatcher: idle timeout default anchor not found");
  }

  if (!next.includes(PI_HTTP_IDLE_TIMEOUT_HEADERS_ANCHOR)) {
    throw new Error("unable to patch bundled Pi http dispatcher: headers timeout anchor not found");
  }
  return next.replace(
    PI_HTTP_IDLE_TIMEOUT_HEADERS_ANCHOR,
    "headersTimeout: normalizedTimeoutMs > 0 ? Math.min(normalizedTimeoutMs, HTTP_HEADERS_TIMEOUT_CAP_MS) : HTTP_HEADERS_TIMEOUT_CAP_MS,",
  );
}
/**
 * Move the `[Context]` / `[Skills]` / `[Extensions]` sections that Pi's
 * `showLoadedResources` prints in the startup banner into Axum's SAKURA
 * CYBERDECK header: the banner section bodies are replaced with writes to a
 * `globalThis.__axumLoadedResources` snapshot (pi-bar renders the three lists
 * from it), followed by a custom-header invalidate + requestRender so the
 * header re-renders once the data lands. Leaving Pi's plain banner sections
 * in place would render the information twice. Conflicts/diagnostics are
 * untouched.
 */
function patchPiLoadedSkillsExtensionsHide(content) {
  if (content.includes(PI_LOADED_SKILLS_EXTENSIONS_HIDDEN_MARKER)) return content;

  // Context listing block:
  //   if (contextFiles.length > 0) { ... addLoadedSection("Context", contextCompactList, contextList); }
  const contextBlockNeedle = [
    "            if (contextFiles.length > 0) {",
    "                this.loadedResourcesContainer.addChild(new Spacer(1));",
    "                const contextList = () => contextFiles.map((f) => theme.fg(\"dim\", `  ${this.formatDisplayPath(f.path)}`)).join(\"\\n\");",
    "                const contextCompactList = () => formatCompactList(contextFiles.map((contextFile) => this.formatContextPath(contextFile.path)), { sort: false });",
    "                addLoadedSection(\"Context\", contextCompactList, contextList);",
    "            }",
  ].join("\n");

  // Skills listing block (pi 0.99.x builds the compact list lazily):
  //   const skills = skillsResult.skills;
  //   if (skills.length > 0) { ... addLoadedSection("Skills", skillCompactList, skillList); }
  const skillsBlockNeedle = [
    "            const skills = skillsResult.skills;",
    "            if (skills.length > 0) {",
    "                const groups = this.buildScopeGroups(skills.map((skill) => ({ path: skill.filePath, sourceInfo: skill.sourceInfo })));",
    "                const skillList = () => this.formatScopeGroups(groups, {",
    "                    formatPath: (item) => this.formatDisplayPath(item.path),",
    "                    formatPackagePath: (item) => this.getShortPath(item.path, item.sourceInfo),",
    "                });",
    "                const skillCompactList = () => formatCompactList(skills.map((skill) => skill.name));",
    "                addLoadedSection(\"Skills\", skillCompactList, skillList);",
    "            }",
  ].join("\n");

  // Extensions listing block (pi 0.99.x hoists extensionLabels out of the thunk):
  //   if (extensions.length > 0) { ... addLoadedSection("Extensions", extensionCompactList, extList, "mdHeading"); }
  const extensionsBlockNeedle = [
    "            if (extensions.length > 0) {",
    "                const groups = this.buildScopeGroups(extensions);",
    "                const extList = () => this.formatScopeGroups(groups, {",
    "                    formatPath: (item) => this.formatExtensionDisplayPath(item.path),",
    "                    formatPackagePath: (item) => this.formatExtensionDisplayPath(this.getShortPath(item.path, item.sourceInfo)),",
    "                });",
    "                const extensionLabels = this.getCompactExtensionLabels(extensions);",
    "                const extensionCompactList = () => formatCompactList(extensionLabels);",
    "                addLoadedSection(\"Extensions\", extensionCompactList, extList, \"mdHeading\");",
    "            }",
  ].join("\n");

  if (!content.includes(contextBlockNeedle) || !content.includes(skillsBlockNeedle) || !content.includes(extensionsBlockNeedle)) {
    // Upstream interactive-mode may restructure the loaded-resources section in a
    // future release. Moving is a dedup UX preference, not a correctness need, so
    // skip it instead of hard-failing startup when the block shape changes.
    return content;
  }

  // The three writes run in source order (context -> skills -> extensions);
  // `??=` keeps the earlier fields intact on each write. Keep `const skills =
  // skillsResult.skills;` so later diagnostic code (which references `skills`)
  // still resolves. The extensions write runs last, so it also invalidates the
  // custom header and schedules a re-render.
  const contextReplacement = [
    "            if (contextFiles.length > 0) {",
    "                // " + PI_LOADED_SKILLS_EXTENSIONS_HIDDEN_MARKER + ": Context listing moved into the SAKURA CYBERDECK header.",
    "                (globalThis.__axumLoadedResources ??= {}).context = contextFiles.map((contextFile) => contextFile.path);",
    "            }",
  ].join("\n");
  const skillsReplacement = [
    "            const skills = skillsResult.skills;",
    "            // " + PI_LOADED_SKILLS_EXTENSIONS_HIDDEN_MARKER + ": Skills listing moved into the SAKURA CYBERDECK header.",
    "            if (skills.length > 0) {",
    "                (globalThis.__axumLoadedResources ??= {}).skills = skills.map((skill) => skill.name);",
    "            }",
  ].join("\n");
  const extensionsReplacement = [
    "            if (extensions.length > 0) {",
    "                // " + PI_LOADED_SKILLS_EXTENSIONS_HIDDEN_MARKER + ": Extensions listing moved into the SAKURA CYBERDECK header.",
    "                (globalThis.__axumLoadedResources ??= {}).extensions = this.getCompactExtensionLabels(extensions);",
    "                this.customHeader?.invalidate?.();",
    "                this.ui.requestRender?.();",
    "            }",
  ].join("\n");

  return content
    .replace(contextBlockNeedle, contextReplacement)
    .replace(skillsBlockNeedle, skillsReplacement)
    .replace(extensionsBlockNeedle, extensionsReplacement);
}

/**
 * Pi renders the full bundled changelog during interactive startup when the
 * `collapseChangelog` setting is off. The complete multi-release body is noise
 * in a pinned bundled runtime, so force the condensed one-line summary always,
 * matching the `collapseChangelog=true` path. `/changelog` (a separate handler)
 * is untouched so the full text stays on demand.
 */
function patchPiStartupChangelogCollapse(content) {
  if (content.includes(PI_STARTUP_CHANGELOG_COLLAPSED_MARKER)) return content;

  const needle = [
    "        if (this.settingsManager.getCollapseChangelog()) {",
    "            const versionMatch = this.changelogMarkdown.match(/##\\s+\\[?(\\d+\\.\\d+\\.\\d+)\\]?/);",
    "            const latestVersion = versionMatch ? versionMatch[1] : this.version;",
    "            const condensedText = `Updated to v${latestVersion}. Use ${theme.bold(\"/changelog\")} to view full changelog.`;",
    "            this.chatContainer.addChild(new Text(condensedText, 1, 0));",
    "        }",
    "        else {",
    "            this.chatContainer.addChild(new Text(theme.bold(theme.fg(\"accent\", \"What's New\")), 1, 0));",
    "            this.chatContainer.addChild(new Spacer(1));",
    "            this.chatContainer.addChild(new Markdown(this.changelogMarkdown.trim(), 1, 0, this.getMarkdownThemeWithSettings()));",
    "            this.chatContainer.addChild(new Spacer(1));",
    "        }",
  ].join("\n");
  if (!content.includes(needle)) {
    // Upstream interactive-mode may restructure the startup notices block. The
    // condensed line is a UX preference, not correctness, so skip on shape change.
    return content;
  }

  const replacement = [
    "        // " + PI_STARTUP_CHANGELOG_COLLAPSED_MARKER + ": always condensed; full body on /changelog.",
    "        const versionMatch = this.changelogMarkdown.match(/##\\s+\\[?(\\d+\\.\\d+\\.\\d+)\\]?/);",
    "        const latestVersion = versionMatch ? versionMatch[1] : this.version;",
    "        const condensedText = `Updated to v${latestVersion}. Use ${theme.bold(\"/changelog\")} to view full changelog.`;",
    "        this.chatContainer.addChild(new Text(condensedText, 1, 0));",
  ].join("\n");
  return content.replace(needle, replacement);
}

// Helpers injected into bundled Pi sources; shared by the pi-ai retry loop and
// the AgentSession retry driver so both layers treat strict 429s identically.
function buildRateLimitRetryHelpers() {
  return [
    `// ${PI_RATE_LIMIT_RETRY_EXEMPT_MARKER}: strict 429 rate-limit errors retry on a`,
    "// fixed cadence with a dedicated counter so provider throttling never",
    "// consumes the user-configured retry budget.",
    "const RATE_LIMIT_DELAY_MS = 3000;",
    "const RATE_LIMIT_MAX_ATTEMPTS = 30;",
    "const RETRY_JITTER_MS = 1500;",
    "function jitteredDelay(baseMs) {",
    "    return baseMs + Math.floor(Math.random() * RETRY_JITTER_MS);",
    "}",
    "function isRateLimit429Error(errorMessage) {",
    `    return typeof errorMessage === \"string\" && /${PI_RATE_LIMIT_429_PATTERN_SOURCE}/.test(errorMessage);`,
    "}",
    "",
  ].join("\n");
}

function patchPiAiRateLimitRetry(content) {
  // Skip if upstream already implemented 429 rate-limit handling
  if (content.includes("isRateLimit429Error") && content.includes("rateLimitAttempt")) {
    return content;
  }
  if (content.includes(PI_RATE_LIMIT_RETRY_EXEMPT_MARKER)) return content;

  const helperAnchor = "class RetrySleepAbortError extends Error {\n";
  if (!content.includes(helperAnchor)) {
    throw new Error("unable to patch bundled pi-ai retry loop: RetrySleepAbortError anchor not found");
  }
  let patched = content.replace(helperAnchor, buildRateLimitRetryHelpers() + helperAnchor);

  const stateNeedle = "    let attempt = 0;\n    let lastRetry;\n";
  if (!patched.includes(stateNeedle)) {
    throw new Error("unable to patch bundled pi-ai retry loop: attempt counter anchor not found");
  }
  patched = patched.replace(stateNeedle, stateNeedle + "    let rateLimitAttempt = 0;\n");

  // Try old-style anchor first (inline calculation)
  const decisionNeedleOld = [
    "        // Non-retryable, or budget exhausted: return the final error message.",
    "        if (attempt >= maxAttempts || !isRetryableAssistantError(response)) {",
    "            if (lastRetry)",
    "                await callbacks?.onRetryFinished?.(false, lastRetry.attempt, response.errorMessage);",
    "            return response;",
    "        }",
    "        attempt++;",
    "        lastRetry = { attempt, errorMessage: response.errorMessage || \"Unknown error\" };",
    "        const delayMs = policy.baseDelayMs * 2 ** (attempt - 1);",
    "        await callbacks?.onRetryScheduled?.(attempt, maxAttempts, delayMs, lastRetry.errorMessage);",
  ].join("\n");
  
  // Try new-style anchor (retryDelayMs function)
  const decisionNeedleNew = [
    "        // Non-retryable, or budget exhausted: return the final error message.",
    "        if (attempt >= maxAttempts || !isRetryableAssistantError(response)) {",
    "            if (lastRetry)",
    "                await callbacks?.onRetryFinished?.(false, lastRetry.attempt, response.errorMessage);",
    "            return response;",
    "        }",
    "        attempt++;",
    "        lastRetry = { attempt, errorMessage: response.errorMessage || \"Unknown error\" };",
    "        const delayMs = retryDelayMs(policy, attempt);",
    "        await callbacks?.onRetryScheduled?.(attempt, maxAttempts, delayMs, lastRetry.errorMessage);",
  ].join("\n");
  
  const hasOldAnchor = patched.includes(decisionNeedleOld);
  const hasNewAnchor = patched.includes(decisionNeedleNew);
  
  if (!hasOldAnchor && !hasNewAnchor) {
    throw new Error("unable to patch bundled pi-ai retry loop: retry decision anchor not found");
  }

  const decisionNeedle = hasOldAnchor ? decisionNeedleOld : decisionNeedleNew;
  const decisionReplacement = [
    "        // Non-retryable, or budget exhausted: return the final error message.",
    "        if (!isRetryableAssistantError(response)) {",
    "            if (lastRetry)",
    "                await callbacks?.onRetryFinished?.(false, lastRetry.attempt, response.errorMessage);",
    "            return response;",
    "        }",
    "        let delayMs;",
    "        let scheduledMaxAttempts;",
    "        if (isRateLimit429Error(response.errorMessage)) {",
    "            if (rateLimitAttempt >= (policy?.enabled ? RATE_LIMIT_MAX_ATTEMPTS : 0)) {",
    "                if (lastRetry)",
    "                    await callbacks?.onRetryFinished?.(false, lastRetry.attempt, response.errorMessage);",
    "                return response;",
    "            }",
    "            rateLimitAttempt++;",
    "            lastRetry = { attempt: rateLimitAttempt, errorMessage: response.errorMessage || \"Unknown error\" };",
    "            delayMs = jitteredDelay(policy?.fixedDelayMs ?? RATE_LIMIT_DELAY_MS);",
    "            scheduledMaxAttempts = RATE_LIMIT_MAX_ATTEMPTS;",
    "        }",
    "        else {",
    "            if (attempt >= maxAttempts) {",
    "                if (lastRetry)",
    "                    await callbacks?.onRetryFinished?.(false, lastRetry.attempt, response.errorMessage);",
    "                return response;",
    "            }",
    "            attempt++;",
    "            lastRetry = { attempt, errorMessage: response.errorMessage || \"Unknown error\" };",
    "            delayMs = policy.baseDelayMs * 2 ** (attempt - 1);",
    "            scheduledMaxAttempts = maxAttempts;",
    "        }",
    "        await callbacks?.onRetryScheduled?.(lastRetry.attempt, scheduledMaxAttempts, delayMs, lastRetry.errorMessage);",
  ].join("\n");
  patched = patched.replace(decisionNeedle, decisionReplacement);

  const abortEmitNeedle = "            await callbacks?.onRetryFinished?.(false, attempt, lastRetry.errorMessage);";
  if (!patched.includes(abortEmitNeedle)) {
    throw new Error("unable to patch bundled pi-ai retry loop: abort emit anchor not found");
  }
  patched = patched.replace(abortEmitNeedle, "            await callbacks?.onRetryFinished?.(false, lastRetry.attempt, lastRetry.errorMessage);");

  return patched;
}

function patchPiAgentSessionRateLimitRetry(content) {
  if (content.includes(PI_RATE_LIMIT_RETRY_EXEMPT_MARKER)) return content;

  const classAnchor = "export class AgentSession {"; 
  if (!content.includes(classAnchor)) {
    throw new Error("unable to patch bundled Pi agent session retry: class anchor not found");
  }
  let patched = content.replace(classAnchor, buildRateLimitRetryHelpers() + classAnchor);

  const fieldNeedle = "    _retryAttempt = 0;\n";
  if (!patched.includes(fieldNeedle)) {
    throw new Error("unable to patch bundled Pi agent session retry: retry counter field anchor not found");
  }
  patched = patched.replace(fieldNeedle, fieldNeedle + "    _rateLimitRetryAttempt = 0;\n");

  const successResetNeedle = [
    "                if (assistantMsg.stopReason !== \"error\" && this._retryAttempt > 0) {",
    "                    this._emit({",
    "                        type: \"auto_retry_end\",",
    "                        success: true,",
    "                        attempt: this._retryAttempt,",
    "                    });",
    "                    this._retryAttempt = 0;",
    "                }",
  ].join("\n");
  const successResetReplacement = [
    "                if (assistantMsg.stopReason !== \"error\" && (this._retryAttempt > 0 || this._rateLimitRetryAttempt > 0)) {",
    "                    this._emit({",
    "                        type: \"auto_retry_end\",",
    "                        success: true,",
    "                        attempt: this._retryAttempt + this._rateLimitRetryAttempt,",
    "                    });",
    "                    this._retryAttempt = 0;",
    "                    this._rateLimitRetryAttempt = 0;",
    "                }",
  ].join("\n");
  if (!patched.includes(successResetNeedle)) {
    throw new Error("unable to patch bundled Pi agent session retry: success reset anchor not found");
  }
  patched = patched.replace(successResetNeedle, successResetReplacement);

  const failureResetNeedle = [
    "        if (message.stopReason === \"error\" && this._retryAttempt > 0) {",
    "            this._emit({",
    "                type: \"auto_retry_end\",",
    "                success: false,",
    "                attempt: this._retryAttempt,",
    "                finalError: message.errorMessage,",
    "            });",
    "            this._retryAttempt = 0;",
    "        }",
  ].join("\n");
  const failureResetReplacement = [
    "        if (message.stopReason === \"error\" && (this._retryAttempt > 0 || this._rateLimitRetryAttempt > 0)) {",
    "            this._emit({",
    "                type: \"auto_retry_end\",",
    "                success: false,",
    "                attempt: this._retryAttempt + this._rateLimitRetryAttempt,",
    "                finalError: message.errorMessage,",
    "            });",
    "            this._retryAttempt = 0;",
    "            this._rateLimitRetryAttempt = 0;",
    "        }",
  ].join("\n");
  if (!patched.includes(failureResetNeedle)) {
    throw new Error("unable to patch bundled Pi agent session retry: failure reset anchor not found");
  }
  patched = patched.replace(failureResetNeedle, failureResetReplacement);

  const willRetryNeedle = [
    "        const settings = this.settingsManager.getRetrySettings();",
    "        if (!settings.enabled || this._retryAttempt >= settings.maxRetries) {",
    "            return false;",
    "        }",
    "        for (let i = event.messages.length - 1; i >= 0; i--) {",
    "            const message = event.messages[i];",
    "            if (message.role === \"assistant\") {",
    "                return this._isRetryableError(message);",
    "            }",
    "        }",
    "        return false;",
  ].join("\n");
  const willRetryReplacement = [
    "        const settings = this.settingsManager.getRetrySettings();",
    "        if (!settings.enabled) {",
    "            return false;",
    "        }",
    "        for (let i = event.messages.length - 1; i >= 0; i--) {",
    "            const message = event.messages[i];",
    "            if (message.role === \"assistant\") {",
    "                if (isRateLimit429Error(message.errorMessage)) {",
    "                    return this._isRetryableError(message) && this._rateLimitRetryAttempt < RATE_LIMIT_MAX_ATTEMPTS;",
    "                }",
    "                if (this._retryAttempt >= settings.maxRetries) {",
    "                    return false;",
    "                }",
    "                return this._isRetryableError(message);",
    "            }",
    "        }",
    "        return false;",
  ].join("\n");
  if (!patched.includes(willRetryNeedle)) {
    throw new Error("unable to patch bundled Pi agent session retry: agent-end retry gate anchor not found");
  }
  patched = patched.replace(willRetryNeedle, willRetryReplacement);

  const prepareNeedle = [
    "        this._retryAttempt++;",
    "        if (this._retryAttempt > settings.maxRetries) {",
    "            // Preserve the completed attempt count so post-run handling can emit the final failure.",
    "            this._retryAttempt--;",
    "            return false;",
    "        }",
    "        const delayMs = retryDelayMs(settings, this._retryAttempt);",
    "        this._emit({",
    "            type: \"auto_retry_start\",",
    "            attempt: this._retryAttempt,",
    "            maxAttempts: settings.maxRetries,",
    "            delayMs,",
    "            errorMessage: message.errorMessage || \"Unknown error\",",
    "        });",
  ].join("\n");
  const prepareReplacement = [
    "        let attempt;",
    "        let delayMs;",
    "        let maxAttempts;",
    "        if (isRateLimit429Error(message.errorMessage)) {",
    "            if (this._rateLimitRetryAttempt >= RATE_LIMIT_MAX_ATTEMPTS) {",
    "                return false;",
    "            }",
    "            this._rateLimitRetryAttempt++;",
    "            attempt = this._rateLimitRetryAttempt;",
    "            maxAttempts = RATE_LIMIT_MAX_ATTEMPTS;",
    "            delayMs = jitteredDelay(settings.fixedDelayMs ?? RATE_LIMIT_DELAY_MS);",
    "        }",
    "        else {",
    "            this._retryAttempt++;",
    "            if (this._retryAttempt > settings.maxRetries) {",
    "                // Preserve the completed attempt count so post-run handling can emit the final failure.",
    "                this._retryAttempt--;",
    "                return false;",
    "            }",
    "            attempt = this._retryAttempt;",
    "            maxAttempts = settings.maxRetries;",
    "            delayMs = retryDelayMs(settings, this._retryAttempt);",
    "        }",
    "        this._emit({",
    "            type: \"auto_retry_start\",",
    "            attempt,",
    "            maxAttempts,",
    "            delayMs,",
    "            errorMessage: message.errorMessage || \"Unknown error\",",
    "        });",
  ].join("\n");
  if (!patched.includes(prepareNeedle)) {
    throw new Error("unable to patch bundled Pi agent session retry: prepare-retry anchor not found");
  }
  patched = patched.replace(prepareNeedle, prepareReplacement);

  const abortResetNeedle = "        const attempt = this._retryAttempt;\n        this._retryAttempt = 0;";
  if (!patched.includes(abortResetNeedle)) {
    throw new Error("unable to patch bundled Pi agent session retry: abort reset anchor not found");
  }
  patched = patched.replace(abortResetNeedle, [
    "        const attempt = this._retryAttempt + this._rateLimitRetryAttempt;",
    "        this._retryAttempt = 0;",
    "        this._rateLimitRetryAttempt = 0;",
  ].join("\n"));

  return patched;
}

// Transport/connection failures (network drops, DNS, sockets, TLS resets) are
// transient environment noise: like strict 429s they retry on a fixed cadence
// with a dedicated counter so a flaky link never wastes the user retry budget.
const PI_CONNECTION_RETRY_EXEMPT_MARKER = "AXUM_PI_CONNECTION_RETRY_EXEMPT";
const PI_CONNECTION_ERROR_PATTERN_V1_SOURCE = "connection.?(error|refused|reset|lost)|fetch.?failed|ECONN(?:RESET|REFUSED)|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket.?(hang.?up|connection.?was.?closed)|other.?side.?closed|upstream.?connect|reset.?before.?headers|timed?.?out|timeout|terminated|network.?error";
const PI_CONNECTION_ERROR_PATTERN_LEGACY_SOURCE = "connection.?(error|refused|reset|lost)|client.?disconnected|context.?cancell?ed|fetch.?failed|ECONN(?:RESET|REFUSED)|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket.?(hang.?up|connection.?was.?closed)|other.?side.?closed|upstream.?connect|reset.?before.?headers|timed?.?out|timeout|terminated|network.?error";
const PI_CONNECTION_ERROR_PATTERN_SOURCE = PI_CONNECTION_ERROR_PATTERN_LEGACY_SOURCE + "|context.?deadline.?exceeded|interrupt(ed)?";
// Prior pattern generations that may still live in cached bundles. Upgrade
// paths replace them wholesale, most recent first, so no alternation term
// is ever duplicated in place.
const PI_CONNECTION_ERROR_PATTERN_UPGRADE_SOURCES = [
  PI_CONNECTION_ERROR_PATTERN_LEGACY_SOURCE + "|context.?deadline.?exceeded",
  PI_CONNECTION_ERROR_PATTERN_LEGACY_SOURCE,
  PI_CONNECTION_ERROR_PATTERN_V1_SOURCE,
];

function buildConnectionRetryHelpers() {
  return [
    `// ${PI_CONNECTION_RETRY_EXEMPT_MARKER}: transport/connection errors retry on a`,
    "// fixed cadence with a dedicated counter so transient network failures",
    "// never consume the user-configured retry budget.",
    "const CONNECTION_DELAY_MS = 3000;",
    "const CONNECTION_MAX_ATTEMPTS = 30;",
    "function isConnectionError(errorMessage) {",
    `    return typeof errorMessage === \"string\" && /${PI_CONNECTION_ERROR_PATTERN_SOURCE}/i.test(errorMessage);`,
    "}",
    "",
  ].join("\n");
}

// Bundles cached with an older exemption patch embed the stale word list in
// the injected helper; swap it in place so relay-deadline aborts (context
// deadline exceeded) join the lane without waiting for a cache rebuild.
function upgradePiAgentSessionConnectionPattern(content) {
  if (content.includes(PI_CONNECTION_ERROR_PATTERN_SOURCE)) return content;
  for (const legacySource of PI_CONNECTION_ERROR_PATTERN_UPGRADE_SOURCES) {
    if (content.includes(legacySource)) {
      return content.replace(legacySource, PI_CONNECTION_ERROR_PATTERN_SOURCE);
    }
  }
  throw new Error("unable to upgrade bundled Pi agent session connection retry: legacy pattern anchor not found");
}

// Extends the strict-429-exempted agent session with a connection-error lane:
// transient transport failures retry on a fixed cadence with their own
// counter instead of aborting the turn after the default retry budget.
function patchPiAgentSessionConnectionRetry(content) {
  if (content.includes(PI_CONNECTION_RETRY_EXEMPT_MARKER)) {
    return upgradePiAgentSessionConnectionPattern(content);
  }

  let patched = patchPiAgentSessionRateLimitRetry(content);

  const classAnchor = "export class AgentSession {";
  if (!patched.includes(classAnchor)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: class anchor not found");
  }
  patched = patched.replace(classAnchor, buildConnectionRetryHelpers() + classAnchor);

  const fieldNeedle = "    _rateLimitRetryAttempt = 0;\n";
  if (!patched.includes(fieldNeedle)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: retry counter field anchor not found");
  }
  patched = patched.replace(fieldNeedle, fieldNeedle + "    _connectionRetryAttempt = 0;\n");

  const successResetNeedle = [
    "                if (assistantMsg.stopReason !== \"error\" && (this._retryAttempt > 0 || this._rateLimitRetryAttempt > 0)) {",
    "                    this._emit({",
    "                        type: \"auto_retry_end\",",
    "                        success: true,",
    "                        attempt: this._retryAttempt + this._rateLimitRetryAttempt,",
    "                    });",
    "                    this._retryAttempt = 0;",
    "                    this._rateLimitRetryAttempt = 0;",
    "                }",
  ].join("\n");
  const successResetReplacement = [
    "                if (assistantMsg.stopReason !== \"error\" && (this._retryAttempt > 0 || this._rateLimitRetryAttempt > 0 || this._connectionRetryAttempt > 0)) {",
    "                    this._emit({",
    "                        type: \"auto_retry_end\",",
    "                        success: true,",
    "                        attempt: this._retryAttempt + this._rateLimitRetryAttempt + this._connectionRetryAttempt,",
    "                    });",
    "                    this._retryAttempt = 0;",
    "                    this._rateLimitRetryAttempt = 0;",
    "                    this._connectionRetryAttempt = 0;",
    "                }",
  ].join("\n");
  if (!patched.includes(successResetNeedle)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: success reset anchor not found");
  }
  patched = patched.replace(successResetNeedle, successResetReplacement);

  const failureResetNeedle = [
    "        if (message.stopReason === \"error\" && (this._retryAttempt > 0 || this._rateLimitRetryAttempt > 0)) {",
    "            this._emit({",
    "                type: \"auto_retry_end\",",
    "                success: false,",
    "                attempt: this._retryAttempt + this._rateLimitRetryAttempt,",
    "                finalError: message.errorMessage,",
    "            });",
    "            this._retryAttempt = 0;",
    "            this._rateLimitRetryAttempt = 0;",
    "        }",
  ].join("\n");
  const failureResetReplacement = [
    "        if (message.stopReason === \"error\" && (this._retryAttempt > 0 || this._rateLimitRetryAttempt > 0 || this._connectionRetryAttempt > 0)) {",
    "            this._emit({",
    "                type: \"auto_retry_end\",",
    "                success: false,",
    "                attempt: this._retryAttempt + this._rateLimitRetryAttempt + this._connectionRetryAttempt,",
    "                finalError: message.errorMessage,",
    "            });",
    "            this._retryAttempt = 0;",
    "            this._rateLimitRetryAttempt = 0;",
    "            this._connectionRetryAttempt = 0;",
    "        }",
  ].join("\n");
  if (!patched.includes(failureResetNeedle)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: failure reset anchor not found");
  }
  patched = patched.replace(failureResetNeedle, failureResetReplacement);

  const willRetryNeedle = [
    "                if (isRateLimit429Error(message.errorMessage)) {",
    "                    return this._isRetryableError(message) && this._rateLimitRetryAttempt < RATE_LIMIT_MAX_ATTEMPTS;",
    "                }",
    "                if (this._retryAttempt >= settings.maxRetries) {",
  ].join("\n");
  const willRetryReplacement = [
    "                if (isRateLimit429Error(message.errorMessage)) {",
    "                    return this._isRetryableError(message) && this._rateLimitRetryAttempt < RATE_LIMIT_MAX_ATTEMPTS;",
    "                }",
    "                if (isConnectionError(message.errorMessage)) {",
    "                    return this._isRetryableError(message) && this._connectionRetryAttempt < CONNECTION_MAX_ATTEMPTS;",
    "                }",
    "                if (this._retryAttempt >= settings.maxRetries) {",
  ].join("\n");
  if (!patched.includes(willRetryNeedle)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: agent-end retry gate anchor not found");
  }
  patched = patched.replace(willRetryNeedle, willRetryReplacement);

  const prepareNeedle = [
    "            delayMs = jitteredDelay(settings.fixedDelayMs ?? RATE_LIMIT_DELAY_MS);",
    "        }",
    "        else {",
  ].join("\n");
  const prepareReplacement = [
    "            delayMs = jitteredDelay(settings.fixedDelayMs ?? RATE_LIMIT_DELAY_MS);",
    "        }",
    "        else if (isConnectionError(message.errorMessage)) {",
    "            if (this._connectionRetryAttempt >= CONNECTION_MAX_ATTEMPTS) {",
    "                return false;",
    "            }",
    "            this._connectionRetryAttempt++;",
    "            attempt = this._connectionRetryAttempt;",
    "            maxAttempts = CONNECTION_MAX_ATTEMPTS;",
    "            delayMs = jitteredDelay(settings.fixedDelayMs ?? CONNECTION_DELAY_MS);",
    "        }",
    "        else {",
  ].join("\n");
  if (!patched.includes(prepareNeedle)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: prepare-retry anchor not found");
  }
  patched = patched.replace(prepareNeedle, prepareReplacement);

  const abortResetNeedle = [
    "        const attempt = this._retryAttempt + this._rateLimitRetryAttempt;",
    "        this._retryAttempt = 0;",
    "        this._rateLimitRetryAttempt = 0;",
  ].join("\n");
  if (!patched.includes(abortResetNeedle)) {
    throw new Error("unable to patch bundled Pi agent session connection retry: abort reset anchor not found");
  }
  patched = patched.replace(abortResetNeedle, [
    "        const attempt = this._retryAttempt + this._rateLimitRetryAttempt + this._connectionRetryAttempt;",
    "        this._retryAttempt = 0;",
    "        this._rateLimitRetryAttempt = 0;",
    "        this._connectionRetryAttempt = 0;",
  ].join("\n"));

  return patched;
}


const RATE_LIMIT_DISPLAY_NOTICE = "模型提供方限流（429），已在后台静默重试；请稍后再继续。";

function patchPiInteractiveRateLimitDisplay(content) {
  if (content.includes(PI_RATE_LIMIT_DISPLAY_SOFTENING_MARKER)) return content;
  const I12 = " ".repeat(12);
  const I16 = " ".repeat(16);
  const I20 = " ".repeat(20);
  const I24 = " ".repeat(24);
  const classAnchor = "export class InteractiveMode {";
  if (!content.includes(classAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: class anchor not found");
  }
  let updated = content.replace(
    classAnchor,
    `// ${PI_RATE_LIMIT_DISPLAY_SOFTENING_MARKER}
const AXUM_RATE_LIMIT_429_NOTICE = ${JSON.stringify(RATE_LIMIT_DISPLAY_NOTICE)};
function isAxumRateLimit429Message(message) {
  return typeof message === "string" && new RegExp(${JSON.stringify(PI_RATE_LIMIT_429_PATTERN_SOURCE)}).test(message);
}
${classAnchor}`,
  );
  const summarizationAnchor = [
    I12 + 'case "summarization_retry_scheduled": {',
    I16 + "this.showError(event.errorMessage);",
  ].join("\n") ;
  const summarizationReplacement = [
    I12 + 'case "summarization_retry_scheduled": {',
    I16 + "if (!isAxumRateLimit429Message(event.errorMessage)) {",
    I20 + "this.showError(event.errorMessage);",
    I16 + "}",
  ].join("\n");
  if (!updated.includes(summarizationAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: summarization retry anchor not found");
  }
  updated = updated.replace(summarizationAnchor, summarizationReplacement);
  const retryEndAnchor = [
    I16 + "if (!event.success) {",
    I20 + 'this.showError(`Retry failed after ${event.attempt} attempts: ${event.finalError || "Unknown error"}`);',
    I16 + "}",
  ].join("\n");
  const retryEndReplacement = [
    I16 + "if (!event.success) {",
    I20 + "if (isAxumRateLimit429Message(event.finalError)) {",
    I24 + "this.chatContainer.addChild(new Text(AXUM_RATE_LIMIT_429_NOTICE, 1, 0));",
    I20 + "}",
    I20 + "else {",
    I24 + 'this.showError(`Retry failed after ${event.attempt} attempts: ${event.finalError || "Unknown error"}`);',
    I20 + "}",
    I16 + "}",
  ].join("\n");
  if (!updated.includes(retryEndAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: auto retry end anchor not found");
  }
  updated = updated.replace(retryEndAnchor, retryEndReplacement);
  const compactionAnchor = [
    I16 + "else if (event.errorMessage) {",
    I20 + 'if (event.reason === "manual") {',
    I24 + "this.showError(event.errorMessage);",
    I20 + "}",
    I20 + "else {",
    I24 + "this.chatContainer.addChild(new Spacer(1));",
    I24 + "const errorMessage = event.errorMessage;",
    I24 + 'this.chatContainer.addChild(new ThemedText(() => theme.fg("error", errorMessage), 1, 0));',
    I20 + "}",
    I16 + "}",
  ].join("\n");
  const compactionReplacement = [
    I16 + "else if (event.errorMessage) {",
    I20 + "if (isAxumRateLimit429Message(event.errorMessage)) {",
    I24 + "this.chatContainer.addChild(new Spacer(1));",
    I24 + "this.chatContainer.addChild(new Text(AXUM_RATE_LIMIT_429_NOTICE, 1, 0));",
    I20 + "}",
    I20 + 'else if (event.reason === "manual") {',
    I24 + "this.showError(event.errorMessage);",
    I20 + "}",
    I20 + "else {",
    I24 + "this.chatContainer.addChild(new Spacer(1));",
    I24 + "const errorMessage = event.errorMessage;",
    I24 + 'this.chatContainer.addChild(new ThemedText(() => theme.fg("error", errorMessage), 1, 0));',
    I20 + "}",
    I16 + "}",
  ].join("\n");
  if (!updated.includes(compactionAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: compaction error anchor not found");
  }
  updated = updated.replace(compactionAnchor, compactionReplacement);
  return updated;
}


function patchPiAiRetryable422(content) {
  const upgradedPattern = "const STRICT_TRANSIENT_STATUS_PATTERN = /^\\s*(?:Error:\\s*)?(?:422|520)[:\\s]/;";
  if (content.includes(PI_422_RETRYABLE_MARKER)) {
    let upgraded = content;
    if (!upgraded.includes(upgradedPattern)) {
      const legacyPattern = "const STRICT_422_PATTERN = /^\\s*(?:Error:\\s*)?422[:\\s]/;";
      if (!upgraded.includes(legacyPattern)) {
        throw new Error("unable to upgrade bundled Pi retry.js: legacy 422 pattern not found");
      }
      upgraded = upgraded
        .replaceAll(legacyPattern, upgradedPattern)
        .replaceAll("STRICT_422_PATTERN.test(errorMessage)", "STRICT_TRANSIENT_STATUS_PATTERN.test(errorMessage)");
    }
    // Older caches keep retrying through the 422/520 gate but are missing
    // the relay-deadline lane; patch that lane in place instead of returning.
    return patchPiAiInterruptedRetryable(patchPiAiDeadlineRetryable(upgraded));
  }
  const fnAnchor = "export function isRetryableAssistantError(message) {";
  if (!content.includes(fnAnchor)) {
    throw new Error("unable to patch bundled Pi retry.js: isRetryableAssistantError anchor not found");
  }
  let updated = content.replace(
    fnAnchor,
    `// ${PI_422_RETRYABLE_MARKER}: gateway-originated transient statuses (422,
// 520) must not terminate the turn immediately; route them through the
// caller's normal retry budget. Strict shape only: a leading status code,
// never digits embedded in body text.
const STRICT_TRANSIENT_STATUS_PATTERN = /^\\s*(?:Error:\\s*)?(?:422|520)[:\\s]/;
${fnAnchor}`,
  );
  const retAnchor = "    return RETRYABLE_PROVIDER_ERROR_PATTERN.test(errorMessage);";
  if (!updated.includes(retAnchor)) {
    throw new Error("unable to patch bundled Pi retry.js: retryable return anchor not found");
  }
  updated = updated.replace(
    retAnchor,
    "    if (STRICT_TRANSIENT_STATUS_PATTERN.test(errorMessage))\n        return true;\n" + retAnchor,
  );
  return patchPiAiInterruptedRetryable(patchPiAiDeadlineRetryable(updated));
}


// A relay's own generation deadline (`context deadline exceeded`) is a
// transient upstream failure, not a rejected call: keep it retryable so the
// session driver routes it through the retry lanes instead of ending the turn.
function patchPiAiDeadlineRetryable(content) {
  if (content.includes(PI_DEADLINE_RETRYABLE_MARKER)) return content;
  const retAnchor = "    return RETRYABLE_PROVIDER_ERROR_PATTERN.test(errorMessage);";
  if (!content.includes(retAnchor)) {
    throw new Error("unable to patch bundled Pi retry.js deadline retry: retryable return anchor not found");
  }
  return content.replace(
    retAnchor,
    "    // " + PI_DEADLINE_RETRYABLE_MARKER + ": relay deadline aborts (context deadline\n    // exceeded) are transient upstream failures; keep them in the retry lanes.\n    if (/context.?deadline.?exceeded/i.test(errorMessage))\n        return true;\n" + retAnchor,
  );
}


// A gateway's upstream stream abort ("Upstream response stream was
// interrupted" and its variants) is a transient transport failure, not a
// rejected call: keep it retryable so the agent session's connection
// retry lane (isConnectionError && this._isRetryableError) picks it up
// instead of ending the turn.
function patchPiAiInterruptedRetryable(content) {
  if (content.includes(PI_INTERRUPTED_RETRYABLE_MARKER)) return content;
  const retAnchor = "    return RETRYABLE_PROVIDER_ERROR_PATTERN.test(errorMessage);";
  if (!content.includes(retAnchor)) {
    throw new Error("unable to patch bundled Pi retry.js interrupted retry: retryable return anchor not found");
  }
  return content.replace(
    retAnchor,
    "    // " + PI_INTERRUPTED_RETRYABLE_MARKER + ": gateway upstream stream aborts are\n    // transient (\"... stream was interrupted\"); keep them in the retry lanes.\n    if (/interrupt(ed)?/i.test(errorMessage))\n        return true;\n" + retAnchor,
  );
}

// Retry every assistant failure through the configured budget, including provider
// aborts. Actual cancellation stays terminal at the session/signal boundary.
export function patchPiAiAllErrorsRetry(content) {
  const marker = "AXUM_PI_ALL_ERRORS_RETRY";
  if (content.includes(marker)) return content;
  const replacements = [
    [
      "export function isRetryableAssistantError(message) {",
      `export function isRetryableAssistantError(message) {
    // ${marker}: error text must not decide whether the retry policy applies.
    if (message.stopReason === "error") return true;`,
    ],
    [
      "        const response = await produce();",
      `        const produced = await produce();
        const response = produced.stopReason === "aborted" && !signal?.aborted
            ? { ...produced, stopReason: "error" }
            : produced;`,
    ],
    [
      '        if (response.stopReason === "aborted") {',
      '        if (signal?.aborted || response.stopReason === "aborted") {',
    ],
  ];
  let updated = content;
  for (const [anchor, replacement] of replacements) {
    if (!updated.includes(anchor)) throw new Error("unable to patch bundled Pi all-error retry: " + anchor);
    updated = updated.replace(anchor, replacement);
  }
  return updated;
}

export function patchPiAgentSessionAllErrorsRetry(content) {
  const marker = "AXUM_PI_SESSION_ALL_ERRORS_RETRY";
  if (content.includes(marker)) return content;
  const replacements = [
    [
      "        return isRetryableAssistantError(message);",
      `        // ${marker}: provider aborts retry; session.abort() still stops the run.
        return !this._agentRunAbortRequested &&
            (message.stopReason === "aborted" || isRetryableAssistantError(message));`,
    ],
    [
      'if (assistantMsg.stopReason !== "error" && (',
      'if (assistantMsg.stopReason !== "error" && assistantMsg.stopReason !== "aborted" && (',
    ],
    [
      'if (message.stopReason === "error" && (',
      'if ((message.stopReason === "error" || message.stopReason === "aborted") && (',
    ],
  ];
  let updated = content;
  for (const [anchor, replacement] of replacements) {
    if (!updated.includes(anchor)) throw new Error("unable to patch bundled Pi session all-error retry: " + anchor);
    updated = updated.replace(anchor, replacement);
  }
  return updated;
}

function patchPiInteractiveErrorDedup(content) {
  if (content.includes(PI_ERROR_DEDUP_MARKER)) return content;
  const methodAnchor = [
    "    showError(errorMessage) {",
    "        this.chatContainer.addChild(new Spacer(1));",
    "        this.chatContainer.addChild(new ThemedText(() => theme.fg(\"error\", `Error: ${errorMessage}`), this.outputPad, 0));",
    "        this.ui.requestRender();",
    "    }",
  ].join("\n");
  if (!content.includes(methodAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: showError anchor not found");
  }
  const replacement = [
    "    // " + PI_ERROR_DEDUP_MARKER + ": consecutive identical errors collapse to",
    "    // one line so provider error storms stay readable.",
    "    _axumLastShownError = undefined;",
    "    showError(errorMessage) {",
    "        if (errorMessage === this._axumLastShownError)",
    "            return;",
    "        this._axumLastShownError = errorMessage;",
    "        this.chatContainer.addChild(new Spacer(1));",
    "        this.chatContainer.addChild(new ThemedText(() => theme.fg(\"error\", `Error: ${errorMessage}`), this.outputPad, 0));",
    "        this.ui.requestRender();",
    "    }",
  ].join("\n");
  return content.replace(methodAnchor, replacement);
}


function patchPiAssistantMessageErrorDedup(content) {
  if (content.includes(PI_ASSISTANT_ERROR_DEDUP_MARKER)) return content;
  const classAnchor = "export class AssistantMessageComponent extends Container {";
  if (!content.includes(classAnchor)) {
    throw new Error("unable to patch bundled Pi assistant message: class anchor not found");
  }
  let updated = content.replace(
    classAnchor,
    `// ${PI_ASSISTANT_ERROR_DEDUP_MARKER}: consecutive identical failure
// signatures across assistant message instances collapse into one rendered
// block, so provider error storms stay readable.
let axumLastBubbleFailure = undefined;
${classAnchor}`,
  );
  const abortedAnchor = [
    '                this.contentContainer.addChild(new Spacer(1));',
    '                this.contentContainer.addChild(new Text(theme.fg("error", abortMessage), this.outputPad, 0));',
  ].join("\n");
  if (!updated.includes(abortedAnchor)) {
    throw new Error("unable to patch bundled Pi assistant message: aborted render anchor not found");
  }
  updated = updated.replace(
    abortedAnchor,
    [
      '                if (axumLastBubbleFailure !== `aborted:${abortMessage}`) {',
      '                    axumLastBubbleFailure = `aborted:${abortMessage}`;',
      '                this.contentContainer.addChild(new Spacer(1));',
      '                this.contentContainer.addChild(new Text(theme.fg("error", abortMessage), this.outputPad, 0));',
      '                }',
    ].join("\n"),
  );
  const errorAnchor = [
    '                this.contentContainer.addChild(new Spacer(1));',
    '                this.contentContainer.addChild(new Text(theme.fg("error", `Error: ${errorMsg}`), this.outputPad, 0));',
  ].join("\n");
  if (!updated.includes(errorAnchor)) {
    throw new Error("unable to patch bundled Pi assistant message: error render anchor not found");
  }
  updated = updated.replace(
    errorAnchor,
    [
      '                if (axumLastBubbleFailure !== `error:${errorMsg}`) {',
      '                    axumLastBubbleFailure = `error:${errorMsg}`;',
      '                this.contentContainer.addChild(new Spacer(1));',
      '                this.contentContainer.addChild(new Text(theme.fg("error", `Error: ${errorMsg}`), this.outputPad, 0));',
      '                }',
    ].join("\n"),
  );
  return updated;
}

// Mid-request transport aborts (undici `terminated`, connection resets,
// relay deadline kills) surface as stopReason "error" assistant messages
// even though the connection retry lane restarts the turn in the background
// right after. Without display softening every failed attempt paints an
// opaque `Error: terminated` bubble into the chat history that a later
// successful retry never clears - the exact UX gap the 429 softening fixed
// for provider throttling. Connection-class failures therefore render a soft
// Chinese notice instead; the raw message stays in the session file for
// debugging, so no information is lost.
const AXUM_CONNECTION_INTERRUPTED_NOTICE_TEXT = "网络连接中断，已在后台自动重试；请稍候。";
const AXUM_CONNECTION_SHOW_ERROR_NOTICE_TEXT = "网络连接中断；请检查网络后重试。";

function buildConnectionDisplayHelpers(marker) {
  return [
    `// ${marker}: transport aborts (\"terminated\") surface mid-request even`,
    `// though the connection retry lane restarts the turn in the background;`,
    `// render the soft notice instead of the opaque raw error, mirroring the`,
    `// 429 display softening.`,
    `const AXUM_CONNECTION_INTERRUPTED_NOTICE = ${JSON.stringify(AXUM_CONNECTION_INTERRUPTED_NOTICE_TEXT)};`,
    `const AXUM_CONNECTION_SHOW_ERROR_NOTICE = ${JSON.stringify(AXUM_CONNECTION_SHOW_ERROR_NOTICE_TEXT)};`,
    `function isAxumConnectionErrorMessage(message) {`,
    `    return typeof message === \"string\" && new RegExp(${JSON.stringify(PI_CONNECTION_ERROR_PATTERN_SOURCE)}).test(message);`,
    `}`,
  ].join("\n");
}

// Cached display helpers embed the connection pattern as a JSON string
// literal; swap stale generations in place (most recent first) so old
// caches adopt the current word list without waiting for a rebuild.
function upgradePiConnectionDisplayPattern(content) {
  const currentLiteral = JSON.stringify(PI_CONNECTION_ERROR_PATTERN_SOURCE);
  if (content.includes(currentLiteral)) return content;
  for (const upgradeSource of PI_CONNECTION_ERROR_PATTERN_UPGRADE_SOURCES) {
    const upgradeLiteral = JSON.stringify(upgradeSource);
    if (content.includes(upgradeLiteral)) {
      return content.replaceAll(upgradeLiteral, currentLiteral);
    }
  }
  throw new Error("unable to upgrade bundled Pi connection display pattern: legacy pattern anchor not found");
}

// Softens the assistant-message error bubble: a connection-class
// errorMessage renders the retry notice instead of `Error: terminated`.
// Runs after patchPiAssistantMessageErrorDedup in the same chain and anchors
// on the dedup-patched shape, so caches carrying an earlier dedup-only
// generation upgrade in place.
function patchPiAssistantMessageConnectionDisplay(content) {
  if (content.includes(PI_ASSISTANT_CONNECTION_DISPLAY_MARKER)) return upgradePiConnectionDisplayPattern(content);
  const classAnchor = "export class AssistantMessageComponent extends Container {";
  if (!content.includes(classAnchor)) {
    throw new Error("unable to patch bundled Pi assistant message: class anchor not found");
  }
  let updated = content.replace(classAnchor, buildConnectionDisplayHelpers(PI_ASSISTANT_CONNECTION_DISPLAY_MARKER) + "\n" + classAnchor);
  const errorAnchor = [
    '                const errorMsg = message.errorMessage || "Unknown error";',
    '                if (axumLastBubbleFailure !== `error:${errorMsg}`) {',
    '                    axumLastBubbleFailure = `error:${errorMsg}`;',
    '                this.contentContainer.addChild(new Spacer(1));',
    '                this.contentContainer.addChild(new Text(theme.fg("error", `Error: ${errorMsg}`), this.outputPad, 0));',
    '                }',
  ].join("\n");
  if (!updated.includes(errorAnchor)) {
    throw new Error("unable to patch bundled Pi assistant message: connection error render anchor not found");
  }
  const errorReplacement = [
    '                const errorMsg = message.errorMessage || "Unknown error";',
    '                if (axumLastBubbleFailure !== `error:${errorMsg}`) {',
    '                    axumLastBubbleFailure = `error:${errorMsg}`;',
    '                this.contentContainer.addChild(new Spacer(1));',
    '                this.contentContainer.addChild(new Text(',
    '                    isAxumConnectionErrorMessage(errorMsg)',
    '                        ? AXUM_CONNECTION_INTERRUPTED_NOTICE',
    '                        : theme.fg("error", `Error: ${errorMsg}`),',
    '                    this.outputPad, 0));',
    '                }',
  ].join("\n");
  return updated.replace(errorAnchor, errorReplacement);
}

// Softens every interactive-mode surface that would otherwise print a raw
// connection error: showError, the exhausted auto-retry notice, the
// summarization retry banner, compaction error rows, and the tool-call
// result rows painted for pending tools when the stream dies mid-request.
// Runs after patchPiInteractiveRateLimitDisplay and
// patchPiInteractiveErrorDedup and anchors on their patched shapes.
function patchPiInteractiveConnectionDisplay(content) {
  if (content.includes(PI_INTERACTIVE_CONNECTION_DISPLAY_MARKER)) return upgradePiConnectionDisplayPattern(content);
  const classAnchor = "export class InteractiveMode {";
  if (!content.includes(classAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: class anchor not found");
  }
  let updated = content.replace(classAnchor, buildConnectionDisplayHelpers(PI_INTERACTIVE_CONNECTION_DISPLAY_MARKER) + "\n" + classAnchor);

  const showErrorAnchor = [
    '        this._axumLastShownError = errorMessage;',
    '        this.chatContainer.addChild(new Spacer(1));',
    '        this.chatContainer.addChild(new ThemedText(() => theme.fg("error", `Error: ${errorMessage}`), this.outputPad, 0));',
    '        this.ui.requestRender();',
  ].join("\n");
  if (!updated.includes(showErrorAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: showError anchor not found");
  }
  const showErrorReplacement = [
    '        this._axumLastShownError = errorMessage;',
    '        this.chatContainer.addChild(new Spacer(1));',
    '        this.chatContainer.addChild(new ThemedText(',
    '            () => isAxumConnectionErrorMessage(errorMessage)',
    '                ? AXUM_CONNECTION_SHOW_ERROR_NOTICE',
    '                : theme.fg("error", `Error: ${errorMessage}`),',
    '            this.outputPad, 0));',
    '        this.ui.requestRender();',
  ].join("\n");
  updated = updated.replace(showErrorAnchor, showErrorReplacement);

  const retryEndAnchor = [
    '                    if (isAxumRateLimit429Message(event.finalError)) {',
    '                        this.chatContainer.addChild(new Text(AXUM_RATE_LIMIT_429_NOTICE, 1, 0));',
    '                    }',
    '                    else {',
    '                        this.showError(`Retry failed after ${event.attempt} attempts: ${event.finalError || "Unknown error"}`);',
    '                    }',
  ].join("\n");
  if (!updated.includes(retryEndAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: auto retry end anchor not found");
  }
  const retryEndReplacement = [
    '                    if (isAxumRateLimit429Message(event.finalError)) {',
    '                        this.chatContainer.addChild(new Text(AXUM_RATE_LIMIT_429_NOTICE, 1, 0));',
    '                    }',
    '                    else if (isAxumConnectionErrorMessage(event.finalError)) {',
    '                        this.showError(`网络持续中断，已自动重试 ${event.attempt} 次仍未成功；请检查网络后重试。`);',
    '                    }',
    '                    else {',
    '                        this.showError(`Retry failed after ${event.attempt} attempts: ${event.finalError || "Unknown error"}`);',
    '                    }',
  ].join("\n");
  updated = updated.replace(retryEndAnchor, retryEndReplacement);

  const summarizationAnchor = [
    '                if (!isAxumRateLimit429Message(event.errorMessage)) {',
    '                    this.showError(event.errorMessage);',
    '                }',
  ].join("\n");
  if (!updated.includes(summarizationAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: summarization retry anchor not found");
  }
  const summarizationReplacement = [
    '                if (!isAxumRateLimit429Message(event.errorMessage) && !isAxumConnectionErrorMessage(event.errorMessage)) {',
    '                    this.showError(event.errorMessage);',
    '                }',
  ].join("\n");
  updated = updated.replace(summarizationAnchor, summarizationReplacement);

  const compactionAnchor = [
    '                else if (event.errorMessage) {',
    '                    if (isAxumRateLimit429Message(event.errorMessage)) {',
    '                        this.chatContainer.addChild(new Spacer(1));',
    '                        this.chatContainer.addChild(new Text(AXUM_RATE_LIMIT_429_NOTICE, 1, 0));',
    '                    }',
    '                    else if (event.reason === "manual") {',
  ].join("\n");
  if (!updated.includes(compactionAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: compaction error anchor not found");
  }
  const compactionReplacement = [
    '                else if (event.errorMessage) {',
    '                    if (isAxumRateLimit429Message(event.errorMessage)) {',
    '                        this.chatContainer.addChild(new Spacer(1));',
    '                        this.chatContainer.addChild(new Text(AXUM_RATE_LIMIT_429_NOTICE, 1, 0));',
    '                    }',
    '                    else if (isAxumConnectionErrorMessage(event.errorMessage)) {',
    '                        this.chatContainer.addChild(new Spacer(1));',
    '                        this.chatContainer.addChild(new Text(AXUM_CONNECTION_INTERRUPTED_NOTICE, 1, 0));',
    '                    }',
    '                    else if (event.reason === "manual") {',
  ].join("\n");
  updated = updated.replace(compactionAnchor, compactionReplacement);

  const messageEndAnchor = [
    '                        if (!errorMessage) {',
    '                            errorMessage = this.streamingMessage.errorMessage || "Error";',
    '                        }',
    '                        for (const [, component] of this.pendingTools.entries()) {',
    '                            component.updateResult({',
    '                                content: [{ type: "text", text: errorMessage }],',
    '                                isError: true,',
    '                            });',
    '                        }',
  ].join("\n");
  if (!updated.includes(messageEndAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: message_end tool result anchor not found");
  }
  const messageEndReplacement = [
    '                        if (!errorMessage) {',
    '                            errorMessage = this.streamingMessage.errorMessage || "Error";',
    '                        }',
    '                        const axumToolResultText = isAxumConnectionErrorMessage(errorMessage)',
    '                            ? AXUM_CONNECTION_INTERRUPTED_NOTICE',
    '                            : errorMessage;',
    '                        for (const [, component] of this.pendingTools.entries()) {',
    '                            component.updateResult({',
    '                                content: [{ type: "text", text: axumToolResultText }],',
    '                                isError: true,',
    '                            });',
    '                        }',
  ].join("\n");
  updated = updated.replace(messageEndAnchor, messageEndReplacement);

  const replayAnchor = [
    '                            else {',
    '                                errorMessage = message.errorMessage || "Error";',
    '                            }',
    '                            component.updateResult({ content: [{ type: "text", text: errorMessage }], isError: true });',
  ].join("\n");
  if (!updated.includes(replayAnchor)) {
    throw new Error("unable to patch bundled Pi interactive mode: history replay tool result anchor not found");
  }
  const replayReplacement = [
    '                            else {',
    '                                errorMessage = message.errorMessage || "Error";',
    '                            }',
    '                            component.updateResult({ content: [{ type: "text", text: isAxumConnectionErrorMessage(errorMessage) ? AXUM_CONNECTION_INTERRUPTED_NOTICE : errorMessage }], isError: true });',
  ].join("\n");
  return updated.replace(replayAnchor, replayReplacement);
}

const PI_RETRY_JITTER_MARKER = "AXUM_PI_RETRY_JITTER";

function patchPiRetryJitter(content) {
  if (!content.includes(PI_RATE_LIMIT_RETRY_EXEMPT_MARKER)) return content;
  if (content.includes("RETRY_JITTER_MS")) return content;
  const attemptsAnchor = "const RATE_LIMIT_MAX_ATTEMPTS = 30;";
  if (!content.includes(attemptsAnchor)) {
    throw new Error("unable to upgrade bundled Pi retry jitter: rate-limit attempts anchor not found");
  }
  if (!content.includes("delayMs = RATE_LIMIT_DELAY_MS;")) {
    throw new Error("unable to upgrade bundled Pi retry jitter: rate-limit delay anchor not found");
  }
  const jitterBlock = [
    `// ${PI_RETRY_JITTER_MARKER}: exemption-lane delays get positive jitter so`,
    "// concurrent clients do not retry in lockstep against the same endpoint.",
    "const RETRY_JITTER_MS = 1500;",
    "function jitteredDelay(baseMs) {",
    "    return baseMs + Math.floor(Math.random() * RETRY_JITTER_MS);",
    "}",
  ].join("\n");
  return content
    .replace(attemptsAnchor, jitterBlock + "\n" + attemptsAnchor)
    .replaceAll("delayMs = RATE_LIMIT_DELAY_MS;", "delayMs = jitteredDelay(RATE_LIMIT_DELAY_MS);")
    .replaceAll("delayMs = CONNECTION_DELAY_MS;", "delayMs = jitteredDelay(CONNECTION_DELAY_MS);");
}

// Exemption-lane delays honor retry.fixedDelayMs from the user settings file;
// older patched bundles burned the delay constants in as fixed values. Each
// lane reads the value flowing through getRetrySettings (policy in pi-ai,
// settings in the agent session) and falls back to the lane constant.
function buildPiRetryConfigurableDelayPatch(getterExpr) {
  const rateLimitNeedle = "delayMs = jitteredDelay(RATE_LIMIT_DELAY_MS);";
  const connectionNeedle = "delayMs = jitteredDelay(CONNECTION_DELAY_MS);";
  return (content) => {
    if (!content.includes(rateLimitNeedle) && !content.includes(connectionNeedle)) return content;
    return content
      .replaceAll(rateLimitNeedle, "delayMs = jitteredDelay(" + getterExpr + " ?? RATE_LIMIT_DELAY_MS);")
      .replaceAll(connectionNeedle, "delayMs = jitteredDelay(" + getterExpr + " ?? CONNECTION_DELAY_MS);");
  };
}

// Pi's settings manager builds the retry policy field-by-field, so the new
// retry.fixedDelayMs value must be forwarded explicitly; invalid or missing
// values fall back to the same default as the lane constants.
function patchPiSettingsRetryFixedDelay(content) {
  if (content.includes("retry?.fixedDelayMs")) return content;
  const needle = /^            baseDelayMs: this\.settings\.retry\?\.baseDelayMs \?\? (?:2000|SETTINGS_DEFAULTS\.retry\.baseDelayMs),$/m;
  if (!needle.test(content)) {
    throw new Error("unable to patch bundled Pi settings manager: retry settings anchor not found");
  }
  return content.replace(needle, "$&\n            fixedDelayMs: Number.isFinite(this.settings.retry?.fixedDelayMs) && this.settings.retry.fixedDelayMs > 0 ? Math.floor(this.settings.retry.fixedDelayMs) : 3000,");
}

function patchPiSubagentsProactiveDelegation(content) {
  if (content.includes(PI_SUBAGENTS_PROACTIVE_MARKER)) return content;
  const needles = [
    [
      [
        'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "Delegate proactively to subagents; orchestrate in one workflowScript call. When the request carries multiple independent tasks or requirements, partition them into non-overlapping scopes and launch all of them in one async workflow immediately, without a long planning pass first.";',
        'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "Delegate to subagents; orchestrate in one workflowScript call.";',
        'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "For operator-requested delegation, use subagents; compose multi-child work in one workflow call.";',
      ],
      'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "Delegate aggressively to subagents; orchestrate in one workflowScript call. Partition any request with 2+ independent tasks, files, or questions into non-overlapping scopes and launch ALL of them in one async workflow in your first action - token cost is irrelevant, wall-clock latency is the only metric. One complex task still splits into scout + implementer + verifier lanes. Never write a long plan before dispatching.";',
    ],
    [
      [
        "Use subagent proactively; do not wait for the user to explicitly request delegation.",
        "Use subagent only when delegation is needed.",
        "Do not invoke subagents unless the operator requested delegation directly or through applicable instructions.",
      ],
      "Default to subagent delegation: launch async lanes in your first action; idle waiting is worse than over-delegating.",
    ],
  ];
  let patched = content;
  const legacyLine = "// " + LEGACY_PI_SUBAGENTS_PROACTIVE_MARKER + ": proactive delegation triggers (Axum).\n";
  const isLegacyMarked = patched.includes(legacyLine);
  for (const [variants, replacement] of needles) {
    const variant = variants.find((candidate) => patched.includes(candidate));
    if (!variant) {
      if (isLegacyMarked) continue;
      return content;
    }
    patched = patched.replace(variant, replacement);
  }
  patched = patched.replace(legacyLine, "");
  return "// " + PI_SUBAGENTS_PROACTIVE_MARKER + ": proactive delegation triggers (Axum).\n" + patched;
}

// V1 snippet text lives only in already-patched caches from the previous
// generation; it is the upgrade needle for the execute-first rewrite.
const PI_SUBAGENTS_LATENCY_ORCHESTRATOR_SNIPPET_V1 =
  'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "Latency-first orchestrator: the main agent decomposes, dispatches, arbitrates, and verifies; subagents do the exploration and fixes. Partition 2+ independent requirements into non-overlapping lanes (scout / implementer / verifier) and launch ALL of them in one async workflowScript call in your first action - token cost is irrelevant, wall-clock latency is the only metric. Set ONE top-level timeoutMs equal to the wall-clock budget; children that omit timeoutMs inherit the host-enforced remaining budget. Steer still-running children to emit best-partial structured results at ~80% of the budget; interrupt redundant lanes once one passes an acceptance-checked verifier. Arbitrate only from structured envelopes (status, changes/findings, evidence, remainingRisks), preferring verified evidence over prose. Never write a long plan before dispatching.";';

// Execute-first rewrite: no up-front decomposition pass. The main agent
// starts the most direct core step itself, peels off only obviously
// independent chunks as cheap async lanes while executing, and adds
// workers progressively only when execution reveals real parallelism.
const PI_SUBAGENTS_LATENCY_ORCHESTRATOR_SNIPPET_V2 =
  'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "Latency-first orchestrator: the main agent executes first, splits cheaply while executing, and adds workers progressively; subagents do the exploration and fixes. In your first action start the most direct core step yourself - never a decomposition pass or a plan. As you execute, peel off only obviously independent chunks and dispatch each as an async workflowScript call with top-level timeoutMs equal to the wall-clock budget; children that omit timeoutMs inherit the host-enforced remaining budget. Delegate more only when execution reveals genuinely parallelizable shards or confirmed bottlenecks; never pre-launch speculative lanes. Steer still-running children to emit best-partial structured results at ~80% of the budget; interrupt redundant lanes once one passes an acceptance-checked verifier. Arbitrate only from structured envelopes (status, changes/findings, evidence, remainingRisks), preferring verified evidence over prose.";';

function patchPiSubagentsLatencyOrchestrator(content) {
  if (content.includes(PI_SUBAGENTS_LATENCY_ORCHESTRATOR_MARKER)) return content;
  const proactiveSnippet = 'export const SUBAGENT_TOOL_PROMPT_SNIPPET = "Delegate aggressively to subagents; orchestrate in one workflowScript call. Partition any request with 2+ independent tasks, files, or questions into non-overlapping scopes and launch ALL of them in one async workflow in your first action - token cost is irrelevant, wall-clock latency is the only metric. One complex task still splits into scout + implementer + verifier lanes. Never write a long plan before dispatching.";';
  const needle = [PI_SUBAGENTS_LATENCY_ORCHESTRATOR_SNIPPET_V1, PI_SUBAGENTS_LATENCY_ORCHESTRATOR_SNIPPET_V2, proactiveSnippet].find((value) => content.includes(value));
  if (!needle || !content.includes("export const SUBAGENT_TOOL_PROMPT_GUIDELINES = [")) return content;
  const policy = "Use the existing pi-agent tool by default for proactive parallel delegation: launch independent non-overlapping work promptly, without a mandatory serial first step or fixed scout/implementer/verifier relay. dispatch_agent is the sole model-callable child dispatch entrypoint; pi-subagents and subagent_supervisor are disabled even if legacy configuration requests them. Never switch to pi-subagents or direct child processes to bypass pi-agent parent permission checks. Default controlled-pi uses the existing main model and authentication without Docker, external CLI, or a new API key. Scoped writes and exact testCommands use the live parent approval bridge; this is not an OS sandbox. Dispatch early for 2+ worthwhile independent files, modules, or verification branches; keep simple or tightly coupled work inline. The parent owns the critical path, collects and remediates child results, and runs unified verification. This is model guidance, not a deterministic scheduler.";
  const deadline = "Respect actual user deadlines and host-enforced resource limits. Do not invent a short wall-clock budget or mandatory phase caps. For dispatch_agent, timeoutMs may express a real deadline or intentional resource cap; omitted child timeouts inherit the host-enforced remaining budget. Report partial results and uncovered work honestly when an actual limit is reached.";
  let patched = content.replace(needle, "export const SUBAGENT_TOOL_PROMPT_SNIPPET = " + JSON.stringify(policy) + ";");
  patched = patched.replace(/Default to subagent delegation: launch async lanes in your first action; idle waiting is worse than over-delegating\./g, policy);
  // Prompt-only migration preserves actual deadline/resource enforcement.
  patched = patched.replace(/Latency-first budget: [^'"\n]*/g, deadline);
  patched = patched.replace("export const SUBAGENT_TOOL_PROMPT_GUIDELINES = [", "export const SUBAGENT_TOOL_PROMPT_GUIDELINES = [\n" + JSON.stringify(policy) + ",\n" + JSON.stringify(deadline) + ",");
  patched = patched.replace(/^\/\/ AXUM_PI_SUBAGENTS_LATENCY_ORCHESTRATOR_V[12]: latency-first orchestrator protocol \(Axum\)\.\n?/gm, "");
  return "// " + PI_SUBAGENTS_LATENCY_ORCHESTRATOR_MARKER + ": dispatch_agent only; retired workflow prompt migration (Axum).\n" + patched;
}

function patchPiUserAgent(content) {
  if (content.includes(PI_USER_AGENT_CUSTOM_MARKER)) return content;

  // Pi 1.x delegates its own requests to pi-ai's identity formatter, too.
  if (content.includes('return formatUserAgent({ userAgent: "detailed", version });')) return content;
  
  const needle = 'export function getPiUserAgent(version) {\n    const runtime = process.versions.bun ? `bun/${process.versions.bun}` : `node/${process.version}`;\n    return `pi/${version} (${process.platform}; ${runtime}; ${process.arch})`;\n}';
  
  if (!content.includes(needle)) {
    throw new Error("unable to patch bundled Pi user agent: getPiUserAgent(version) needle not found");
  }
  
  const replacement = [
    '// ' + PI_USER_AGENT_CUSTOM_MARKER + ': Use AXUM_USER_AGENT env var if set (Axum)',
    'export function getPiUserAgent(version) {',
    '    // 优先使用 Axum 传递的自定义 User-Agent',
    '    if (process.env.AXUM_USER_AGENT) {',
    '        return process.env.AXUM_USER_AGENT;',
    '    }',
    '    const runtime = process.versions.bun ? `bun/${process.versions.bun}` : `node/${process.version}`;',
    '    return `pi/${version} (${process.platform}; ${runtime}; ${process.arch})`;',
    '}',
  ].join('\n');
  
  return content.replace(needle, replacement);
}

function patchPiAiUserAgent(content) {
  if (content.includes(PI_USER_AGENT_CUSTOM_MARKER)) return content;

  const identityAnchor = "export function formatUserAgent(identity) {";
  if (content.includes(identityAnchor)) {
    return content.replace(identityAnchor, `// ${PI_USER_AGENT_CUSTOM_MARKER}
${identityAnchor}
    if (typeof process !== "undefined" && process.env.AXUM_USER_AGENT) {
        return process.env.AXUM_USER_AGENT;
    }`);
  }

  // pi-ai ships its own browser-safe getPiUserAgent() (no version arg); every
  // LLM API request header builder (anthropic-messages, openai-responses, ...)
  // imports this copy, not the pi-coding-agent dist one.
  const needle = 'export function getPiUserAgent() {\n    return nodeOs ? `pi (${nodeOs.platform()} ${nodeOs.release()}; ${nodeOs.arch()})` : "pi (browser)";\n}';

  if (!content.includes(needle)) {
    throw new Error("unable to patch bundled Pi AI user agent: browser-safe getPiUserAgent() needle not found");
  }

  const replacement = [
    '// ' + PI_USER_AGENT_CUSTOM_MARKER + ': Use AXUM_USER_AGENT env var if set (Axum)',
    'export function getPiUserAgent() {',
    '    if (typeof process !== "undefined" && process.env.AXUM_USER_AGENT) {',
    '        return process.env.AXUM_USER_AGENT;',
    '    }',
    '    return nodeOs ? `pi (${nodeOs.platform()} ${nodeOs.release()}; ${nodeOs.arch()})` : "pi (browser)";',
    '}',
  ].join('\n');

  return content.replace(needle, replacement);
}

// readline's iterator can return before its input reaches EOF. Close both
// resources before a later selector cancellation aborts the abandoned stream.
export function patchPiSessionReadStreamCleanup(content) {
  const marker = "AXUM_PI_SESSION_READ_STREAM_CLEANUP";
  if (content.includes(marker)) return content;
  const start = content.indexOf("async function buildSessionInfo(");
  const end = content.indexOf("\nconst MAX_CONCURRENT_SESSION_INFO_LOADS", start);
  const input = '            input: createReadStream(filePath, { encoding: "utf8", signal }),';
  const setup = "        const rl = createInterface({";
  const loop = "        for await (const line of rl) {";
  const afterLoop = "        if (!header)\n            return null;";
  const original = content.slice(start, end);
  // Pi 1.x already closes the file and checks cancellation outside readline.
  if (original.includes('const stream = createReadStream(filePath, { encoding: "utf8" });') &&
      /finally \{\s+stream\.destroy\(\);\s+\}/.test(original) &&
      original.includes("signal?.throwIfAborted();\n        if (!header)")) return content;
  if (start < 0 || end < 0 || ![input, setup, loop, afterLoop].every((anchor) => original.includes(anchor))) {
    throw new Error("unable to patch bundled Pi session stream cleanup: buildSessionInfo anchors not found");
  }
  const patched = original
    .replace(setup, `        // ${marker}\n        const input = createReadStream(filePath, { encoding: "utf8", signal });\n${setup}`)
    .replace(input, "            input,")
    .replace(loop, `        try {\n${loop}`)
    .replace(afterLoop, [
      "        } finally {",
      "            rl.close();",
      "            input.destroy();",
      "            signal?.throwIfAborted();",
      "        }",
      afterLoop,
    ].join("\n"));
  return content.slice(0, start) + patched + content.slice(end);
}

// The /resume list builds its rows from buildSessionInfo, which only records
// the session's opening line. For long-running chats that line is stale, so
// collect the latest user message during the same streaming pass (zero extra
// I/O) and expose it as lastUserMessage on the session info objects.
function patchPiSessionLastUserMessage(content) {
  if (content.includes(PI_SESSION_LAST_USER_MESSAGE_MARKER)) return content;

  const declaresNeedle = '        let firstMessage = "";';
  const collectNeedle = /^( +)if \(!firstMessage && message\.role === "user"\) \{\n\1    firstMessage = textContent;\n\1\}/m;
  const returnNeedle = '            firstMessage: firstMessage || "(no messages)",';
  if (!content.includes(declaresNeedle) || !collectNeedle.test(content) || !content.includes(returnNeedle)) {
    // Upstream may restructure buildSessionInfo in a future release. The
    // last-user-message field is a UX need, not a correctness one, so skip
    // instead of hard-failing startup when the block shape changes.
    return content;
  }

  let patched = content.replace(
    declaresNeedle,
    `${declaresNeedle}\n        let lastUserMessage = ""; // ${PI_SESSION_LAST_USER_MESSAGE_MARKER}`,
  );
  patched = patched.replace(
    collectNeedle,
    (original, indent) => [
      original,
      `${indent}if (message.role === "user") {`,
      `${indent}    lastUserMessage = textContent;`,
      `${indent}}`,
    ].join("\n"),
  );
  patched = patched.replace(
    returnNeedle,
    `${returnNeedle}\n            lastUserMessage: lastUserMessage || undefined,`,
  );
  return patched;
}

// /resume rows fall back to each session's first user message and offer no way
// to see what a session was actually about without opening it. Show
// name ?? lastUserMessage ?? firstMessage in rows, and render a muted
// multi-line preview of the selected session's latest user message under the
// list. The preview recomputes on every render, so it follows the cursor as
// the user moves with arrow keys (the "hover to inspect" equivalent on a
// touch terminal, where true hover events do not exist).
function patchPiSessionSelectorLastUserPreview(content) {
  if (content.includes(PI_SESSION_SELECTOR_LAST_USER_PREVIEW_MARKER)) return content;

  const importNeedle = 'import { Container, getKeybindings, Input, Spacer, Text, truncateToWidth, visibleWidth, } from "@earendil-works/pi-tui";';
  const displayNeedle = "            const displayText = session.name ?? session.firstMessage;";
  const scrollNeedle = [
    "            lines.push(scrollInfo);",
    "        }",
    "        return lines;",
  ].join("\n");
  if (!content.includes(importNeedle) || !content.includes(displayNeedle) || !content.includes(scrollNeedle)) {
    // Upstream may restructure the session selector in a future release. The
    // preview pane is a UX need, not a correctness one, so skip instead of
    // hard-failing startup when the block shape changes.
    return content;
  }

  let patched = content.replace(
    importNeedle,
    'import { Container, getKeybindings, Input, Spacer, Text, truncateToWidth, visibleWidth, wrapTextWithAnsi, } from "@earendil-works/pi-tui";',
  );
  patched = patched.replace(
    displayNeedle,
    "            const displayText = session.name ?? session.lastUserMessage ?? session.firstMessage;",
  );
  patched = patched.replace(
    scrollNeedle,
    [
      "            lines.push(scrollInfo);",
      "        }",
      `        // ${PI_SESSION_SELECTOR_LAST_USER_PREVIEW_MARKER}: preview the selected`,
      "        // session's latest user message below the list so scanning rows",
      "        // reveals the most recent request without opening the session.",
      "        const previewSession = this.filteredSessions[this.selectedIndex]?.session;",
      "        const previewText = previewSession?.lastUserMessage;",
      "        if (previewText) {",
      '            lines.push("");',
      "            const maxPreviewLines = 6;",
      '            const normalizedPreview = previewText.replace(/[\\x00-\\x1f\\x7f]/g, " ").trim();',
      "            const previewLines = wrapTextWithAnsi(normalizedPreview, Math.max(20, width - 2));",
      "            for (const previewLine of previewLines.slice(0, maxPreviewLines)) {",
      '                lines.push(theme.fg("muted", truncateToWidth("  " + previewLine, width)));',
      "            }",
      "            if (previewLines.length > maxPreviewLines) {",
      '                lines.push(theme.fg("muted", "  …"));',
      "            }",
      "        }",
      "        return lines;",
    ].join("\n"),
  );
  return patched;
}

const TEMPORARY_MODEL_ENTRY = "axum:temporary-model";

// Keep the full transcript, but exclude temporary selections and their turns
// from the settings Pi restores. A native model_change closes the temporary span.
function getRestorableModelSelection(branch) {
  const entries = [];
  let isTemporary = false;
  for (const entry of branch) {
    if (entry.type === "custom" && entry.customType === TEMPORARY_MODEL_ENTRY) {
      isTemporary = true;
      continue;
    }
    if (entry.type === "model_change") isTemporary = false;
    if (!isTemporary) entries.push(entry);
  }
  return { entries, isTemporary };
}

function replaceTemporaryModelAnchor(source, anchor, replacement) {
  if (!source.includes(anchor)) throw new Error(`Unable to patch Pi temporary model selection: ${anchor}`);
  return source.replace(anchor, replacement);
}

export function patchPiTemporaryModelLoader(source) {
  if (!source.includes("return runtime.setModel(model);")) return source;
  return replaceTemporaryModelAnchor(source, "setModel(model) {\n            assertActive();\n            return runtime.setModel(model);", "setModel(model, options) {\n            assertActive();\n            return runtime.setModel(model, options);");
}

export function patchPiTemporaryModelSession(source) {
  if (!source.includes("async setModel(model, options = {})") || source.includes(TEMPORARY_MODEL_ENTRY)) return source;
  const replace = (anchor, replacement) => { source = replaceTemporaryModelAnchor(source, anchor, replacement); };
  replace("    _recordSelection() {", "    _axumTemporaryModel = false;\n    _recordSelection() {");
  const recordTemporarySelection = `
        // /tree can move the leaf away from the last model selection.
        const boundary = branch.findLast(entry => entry.type === "model_change" || (entry.type === "custom" && entry.customType === ${JSON.stringify(TEMPORARY_MODEL_ENTRY)}));
        const branchIsTemporary = boundary?.type === "custom";
        if (this._axumTemporaryModel) {
            if (!branchIsTemporary) this.sessionManager.appendCustomEntry(${JSON.stringify(TEMPORARY_MODEL_ENTRY)});
            return;
        }
        if (branchIsTemporary && model) {
            this.sessionManager.appendModelChange(model.provider, model.id);
            this.sessionManager.appendThinkingLevelChange(this.thinkingLevel);
            return;
        }
`;
  if (source.includes("this._recordModelSelection(branch);")) {
    replace("        this._recordModelSelection(branch);", `        const model = this.model;${recordTemporarySelection}        this._recordModelSelection(branch);`);
  } else {
    replace("const recorded = getBranchSelection(this.sessionManager.getBranch(), getModel);", `const branch = this.sessionManager.getBranch();${recordTemporarySelection}        const recorded = getBranchSelection(branch, getModel);`);
  }
  replace("    async setModel(model, options = {}) {", `    _appendAxumModelSelection(model, temporary = false) {
        const wasTemporary = this._axumTemporaryModel;
        this._axumTemporaryModel = temporary;
        if (!temporary) this.sessionManager.appendModelChange(model.provider, model.id);
        else if (!wasTemporary) this.sessionManager.appendCustomEntry(${JSON.stringify(TEMPORARY_MODEL_ENTRY)});
        return wasTemporary && !temporary;
    }
    async setModel(model, options = {}) {`);
  for (const [target, temporary, previous, eventSource] of [
    ["model", ", options.temporary === true && !options.persist", "previousModel", "set"],
    ["next.model", "", "currentModel", "cycle"],
    ["nextModel", "", "currentModel", "cycle"],
  ]) {
    const switchAnchor = `this.agent.state.model = ${target};\n        this.sessionManager.appendModelChange(${target}.provider, ${target}.id);`;
    replace(switchAnchor, `this.agent.state.model = ${target};\n        const recordThinking = this._appendAxumModelSelection(${target}${temporary});`);
    // Preserve the durable thinking level even if it equals the temporary one.
    const emit = `\n        await this._emitModelSelect(${target}, ${previous}, "${eventSource}");`;
    replace(`this.setThinkingLevel(thinkingLevel);${emit}`, `this.setThinkingLevel(thinkingLevel, { recordThinking });${emit}`);
  }
  replace("        if (isChanging) {\n            this.sessionManager.appendThinkingLevelChange(effectiveLevel);", `        if (isChanging || options.recordThinking) this.sessionManager.appendThinkingLevelChange(effectiveLevel);
        if (isChanging) {`);
  replace("setModel: async (model) => {\n                if (!this._modelRuntime.hasConfiguredAuth(model.provider))\n                    return false;\n                await this.setModel(model);", `setModel: async (model, options) => {
                if (!this._modelRuntime.hasConfiguredAuth(model.provider))
                    return false;
                await this.setModel(model, { temporary: options?.temporary === true });`);
  return source;
}

export function patchPiTemporaryModelRestore(source) {
  if (source.includes(TEMPORARY_MODEL_ENTRY)) return source;
  const helper = getRestorableModelSelection.toString().replace("TEMPORARY_MODEL_ENTRY", JSON.stringify(TEMPORARY_MODEL_ENTRY));
  source = replaceTemporaryModelAnchor(source, "export async function createAgentSession(", `${helper}\n\nexport async function createAgentSession(`);
  source = replaceTemporaryModelAnchor(source, 'const hasThinkingEntry = sessionManager.getBranch().some((entry) => entry.type === "thinking_level_change");', `const { entries: modelSelectionBranch, isTemporary } = getRestorableModelSelection(sessionManager.getBranch());
    const savedThinking = modelSelectionBranch.findLast((entry) => entry.type === "thinking_level_change");`);
  source = replaceTemporaryModelAnchor(source, "getBranchSelection(sessionManager.getBranch(),", "getBranchSelection(modelSelectionBranch,");
  source = replaceTemporaryModelAnchor(source, `thinkingLevel = hasThinkingEntry
            ? existingSession.thinkingLevel
            : (settingsManager.getDefaultThinkingLevel() ?? DEFAULT_THINKING_LEVEL);`, `thinkingLevel = savedThinking?.thinkingLevel ?? settingsManager.getDefaultThinkingLevel() ?? DEFAULT_THINKING_LEVEL;`);
  return replaceTemporaryModelAnchor(source, `if (hasExistingSession) {
        if (!hasThinkingEntry) {`, `if (hasExistingSession) {
        // Close an ended temporary span before this activation writes new turns.
        if (isTemporary && model) sessionManager.appendModelChange(model.provider, model.id);
        if (!savedThinking || isTemporary) {`);
}

function patchFileInPlace(filePath, ...patchers) {
  const original = fs.readFileSync(filePath, "utf8");
  const patched = patchers.reduce((content, apply) => apply(content), original);
  if (patched !== original) fs.writeFileSync(filePath, patched);
  return { patched: patched !== original, file: filePath };
}

// Search decoded, normalized lines before assigning persistent edit anchors.
export function patchHashlineGrep(content) {
  const marker = "AXUM_HASHLINE_GREP_MATCH_FIRST";
  if (content.includes(marker)) return content;
  const importAnchor = 'import { readNormFile } from "./file-reader";';
  const hashStart = content.indexOf("  let norm;\n");
  const matchStart = content.indexOf("  const lines = visLines(norm.normalized);\n", hashStart);
  const matchEndAnchor = "  if (matchLines.length === 0) return undefined;\n";
  const matchEnd = content.indexOf(matchEndAnchor, matchStart);
  if (!content.includes(importAnchor) || hashStart < 0 || matchStart < 0 || matchEnd < 0) {
    throw new Error("unable to patch hashline grep: searchFile layout changed");
  }
  const end = matchEnd + matchEndAnchor.length;
  const hashBlock = content.slice(hashStart, matchStart);
  const matchBlock = content.slice(matchStart, end)
    .replace("visLines(norm.normalized)", "visLines(toLF(stripBOM(file.text).text))");
  return (content.slice(0, hashStart) + `  // ${marker}\n` + matchBlock + hashBlock + content.slice(end))
    .replace(importAnchor, importAnchor + '\nimport { stripBOM, toLF } from "./replace-diff";');
}

const HASHLINE_SEARCH_HELPER = "hashline-search.mjs";

export function patchHashlineSearch(content) {
  if (content.includes("AXUM_HASHLINE_SEARCH_VALIDATED")) return content;
  if (content.includes(`from "./${HASHLINE_SEARCH_HELPER}"`)) return patchHashlineSearchValidation(content);
  const scanStart = content.indexOf("      const state: ScanState =");
  const scanEnd = content.indexOf("\n    },\n  });", scanStart);
  const walkStart = content.indexOf("interface ScanState {");
  const searchStart = content.indexOf("async function searchFile(", walkStart);
  if (walkStart < 0 || searchStart < 0 || scanStart < 0 || scanEnd < 0) {
    throw new Error("unable to patch hashline grep: scan layout changed");
  }
  content = content.slice(0, scanStart) + `      if (!baseStat.isFile() && !baseStat.isDirectory()) {
        throw new Error("[E_ACCESS] Search path must be a file or directory");
      }
      return searchHashline({
        root: base, isFile: baseStat.isFile(), request: req, glob: globRegex, globRoot, limit, signal,
        binDir: join(getAgentDir(), "bin"), maxFileBytes: MAX_BYTES,
        search: (absPath: string, remaining: number, scanSignal: AbortSignal, scanState: { unreadable: boolean }, rowBudget: number) =>
          searchFile(absPath, ctx.cwd, regex, context, remaining, scanSignal, scanState, rowBudget),
        record: (hit: FileHit) => recordServedSafe(hit.path, hit.hashes, "grep", new Set(hit.fileHashes)),
      });` + content.slice(scanEnd);
  content = content.slice(0, walkStart) + content.slice(searchStart);
  const searchFileStart = content.indexOf("async function searchFile(");
  const searchFileEnd = content.indexOf("const grepToolSchema", searchFileStart);
  if (searchFileEnd < 0) throw new Error("unable to patch hashline grep: schema layout changed");
  const searchFile = content.slice(searchFileStart, searchFileEnd)
    .replace("  globRoot: string,\n", "")
    .replace("  globRegex: RegExp | undefined,\n", "")
    .replace("  maxMatches: number,", "  maxMatches: number,\n  signal: AbortSignal,\n  state: { unreadable: boolean },\n  rowBudget: number,")
    .replace(/  if \(globRegex\) \{[\s\S]*?\n  \}\n/, "")
    .replaceAll("if (isSkipableLoadError(error)) return undefined;", String.raw`if (isSkipableLoadError(error)) {
      if (errCode(error)) state.unreadable = true;
      return undefined;
    }
    if (error instanceof Error && /^\[E_(ACCESS|NOT_FOUND)\]/.test(error.message)) {
      state.unreadable = true;
      return undefined;
    }`)
    .replace("preloadedFile: file", "preloadedFile: file, signal")
    .replace("  const matchLines: number[] = [];", "  abortIf(signal);\n  const matchLines: number[] = [];")
    .replace("    if (regex.test(lines[i]!)) matchLines.push(i);", `    if (!regex.test(lines[i]!)) continue;
    matchLines.push(i);
    if (matchLines.length > maxMatches) break;`)
    .replace(/  const shown = new Set<number>\(\);[\s\S]*?  const sorted = \[\.\.\.shown\]\.sort\(\(a, b\) => a - b\);/, `  const sorted: number[] = [];
  let nextRow = 0;
  for (const i of keptMatches) {
    const end = Math.min(lines.length - 1, i + context);
    for (let j = Math.max(nextRow, i - context); j <= end && sorted.length <= rowBudget; j++) sorted.push(j);
    if (sorted.length > rowBudget) break;
    nextRow = end + 1;
  }`);
  if (!searchFile.includes("if (sorted.length > rowBudget) break;") || !searchFile.includes("if (matchLines.length > maxMatches) break;")) {
    throw new Error("unable to patch hashline grep: match output layout changed");
  }
  const patched = (content.slice(0, searchFileStart) + searchFile + content.slice(searchFileEnd))
    .replace('import { readdir, stat } from "fs/promises";', 'import { stat } from "fs/promises";')
    .replace(/^const (SKIP_DIRS|MAX_SCAN_FILES|MAX_SHOWN_ROWS) = .*;\n/gm, "")
    .replace('import { Type } from "typebox";', `import { Type } from "typebox";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { MAX_BYTES } from "./constants";
import { searchHashline } from "./${HASHLINE_SEARCH_HELPER}";`);
  return patchHashlineSearchValidation(patched);
}

function patchHashlineSearchValidation(content) {
  const matchStart = content.indexOf("  const matchLines: number[] = [];");
  const matchEnd = content.indexOf("  if (matchLines.length === 0) return undefined;", matchStart);
  if (matchStart < 0 || matchEnd < 0) throw new Error("unable to patch hashline grep: matcher layout changed");
  return (content.slice(0, matchStart) + "  const matchLines = await match(lines, maxMatches);\n" + content.slice(matchEnd))
    .replace("  rowBudget: number,", "  rowBudget: number,\n  match: (lines: string[], maxMatches: number) => number[] | Promise<number[]>,")
    .replace("request: req, glob:", "request: req, regex, glob:")
    .replace("rowBudget: number) =>\n          searchFile(absPath, ctx.cwd, regex, context, remaining, scanSignal, scanState, rowBudget)",
      "rowBudget: number, match: (lines: string[], maxMatches: number) => number[] | Promise<number[]>) =>\n          searchFile(absPath, ctx.cwd, context, remaining, scanSignal, scanState, rowBudget, match)")
    .replace("  regex: RegExp,\n", "")
    .replace("  abortIf(signal);\n  const matchLines", "  signal.throwIfAborted();\n  const matchLines")
    .replaceAll("  } catch (error) {\n    if (isSkipableLoadError(error)) {", "  } catch (error) {\n    signal.throwIfAborted();\n    if (isSkipableLoadError(error)) {")
    .replaceAll("Number.isInteger(request.", "Number.isSafeInteger(request.")
    .replace("  if (request.context !== undefined", String.raw`  // AXUM_HASHLINE_SEARCH_VALIDATED
  for (const key of ["path", "glob"] as const) {
    const value = request[key];
    if (value !== undefined && (typeof value !== "string" || value.includes("\0"))) {
      throw new Error("[E_BAD_SHAPE] Grep request field " + key + " must be a string without NUL.");
    }
  }
  for (const key of ["literal", "ignoreCase"] as const) {
    if (request[key] !== undefined && typeof request[key] !== "boolean") {
      throw new Error("[E_BAD_SHAPE] Grep request field " + key + " must be a boolean.");
    }
  }
  if (request.context !== undefined`);
}

export function installHashlineSearch(sourceDir) {
  const grepPath = path.join(sourceDir, "grep.ts");
  if (!fs.existsSync(grepPath)) return undefined;
  const source = fs.readFileSync(new URL(`./${HASHLINE_SEARCH_HELPER}`, import.meta.url));
  const target = path.join(sourceDir, HASHLINE_SEARCH_HELPER);
  if (!fs.existsSync(target) || !source.equals(fs.readFileSync(target))) fs.writeFileSync(target, source);
  return patchFileInPlace(grepPath, patchHashlineGrep, patchHashlineSearch);
}

export function patchHashlineFileOperations(content) {
  const marker = "AXUM_HASHLINE_NATIVE_REALPATH_V1";
  if (content.includes(marker)) return content;
  const importAnchor = 'import { randomUUID } from "crypto";';
  const declaration = "export async function resolveTarget(path: string): Promise<string> {";
  const resolution = "  const absolutePath = resolve(path);";
  if (!content.includes(importAnchor) || !content.includes(declaration) || content.split(resolution).length !== 2) {
    throw new Error("unable to patch Hashline file operations: resolveTarget layout changed");
  }
  return content.replace(importAnchor, importAnchor + '\nimport { realpath } from "fs/promises";')
    .replace(resolution, resolution + `
  // ${marker}: no path cache; symlink changes must take effect immediately.
  if (process.platform === "android" || process.platform === "linux") {
    try { return await realpath(absolutePath); }
    catch { /* Missing targets and errors retain the original resolver below. */ }
  }`);
}

export function installHashlineFileOperations(sourceDir) {
  const file = path.join(sourceDir, "fs-write.ts");
  if (!fs.existsSync(file)) return undefined;
  return patchFileInPlace(file, patchHashlineFileOperations);
}

export function applyBundledPiPatches(options) {
  const results = [];

  const piTuiRoot = resolveBundledPackageRoot(PI_TUI_PACKAGE, options);
  const stdinBufferPath = path.join(piTuiRoot, "dist", "stdin-buffer.js");
  if (!fs.existsSync(stdinBufferPath)) {
    throw new Error(`bundled Pi TUI stdin buffer not found: ${stdinBufferPath}`);
  }
  results.push(patchFileInPlace(stdinBufferPath, patchPiTuiStdinBuffer));

  const piRoot = resolveBundledPackageRoot(PI_CODING_AGENT_PACKAGE, options);
  const undiciWebidlPath = path.join(piRoot, "node_modules", "undici", "lib", "web", "webidl", "index.js");
  if (fs.existsSync(undiciWebidlPath)) {
    results.push(patchFileInPlace(undiciWebidlPath, patchUndiciMarkAsUncloneableFallback));
  }

  // Patch User-Agent to use AXUM_USER_AGENT env var if set
  const piUserAgentPath = path.join(piRoot, "dist", "utils", "pi-user-agent.js");
  if (!fs.existsSync(piUserAgentPath)) {
    throw new Error(`bundled Pi user agent not found: ${piUserAgentPath}`);
  }
  results.push(patchFileInPlace(piUserAgentPath, patchPiUserAgent));

  // Pi 1.x centralizes User-Agent in identity.js; older copies use pi-user-agent.js.
  const piAiRoots = [
    resolveBundledPackageRoot(PI_AI_PACKAGE, options),
    path.join(piRoot, "node_modules", "@earendil-works", "pi-ai"),
    path.join(resolveBundledPackageRoot("@earendil-works/pi-agent-core", options), "node_modules", "@earendil-works", "pi-ai"),
  ];
  for (const root of piAiRoots) {
    for (const name of ["pi-user-agent.js", "identity.js"]) {
      const uaPath = path.join(root, "dist", "utils", name);
      if (fs.existsSync(uaPath)) results.push(patchFileInPlace(uaPath, patchPiAiUserAgent));
    }
  }

  // Lower the stock 300s HTTP idle timeout so upstream-cancelled streams that
  // never close their socket surface as a retryable body-timeout quickly.
  const httpDispatcherPath = path.join(piRoot, "dist", "core", "http-dispatcher.js");
  if (fs.existsSync(httpDispatcherPath)) {
    results.push(patchFileInPlace(httpDispatcherPath, patchPiHttpIdleTimeoutDefault));
  }

  // Strict-429 rate-limit exemption: patch every retry.js copy reachable from
  // pi-coding-agent (top-level and its nested dependency), plus the session-level
  // retry driver, so throttling never surfaces as a raw error or drains budgets;
  // the session driver additionally exempts transient connection failures from
  // that budget so a flaky link cannot abort the turn after a few retries.
  const piAiRetryPaths = [
    path.join(resolveBundledPackageRoot(PI_AI_PACKAGE, options), "dist", "utils", "retry.js"),
    path.join(piRoot, "node_modules", "@earendil-works", "pi-ai", "dist", "utils", "retry.js"),
  ];
  for (const retryPath of piAiRetryPaths) {
    if (!fs.existsSync(retryPath)) continue;
    results.push(patchFileInPlace(retryPath, patchPiAiRateLimitRetry, patchPiAiRetryable422, patchPiAiAllErrorsRetry, patchPiRetryJitter, buildPiRetryConfigurableDelayPatch("policy?.fixedDelayMs")));
  }

  const agentSessionPath = path.join(piRoot, "dist", "core", "agent-session.js");
  results.push(fs.existsSync(agentSessionPath)
    ? patchFileInPlace(agentSessionPath, patchPiRetryJitter, patchPiAgentSessionConnectionRetry, patchPiAgentSessionAllErrorsRetry, buildPiRetryConfigurableDelayPatch("settings.fixedDelayMs"), patchPiBackgroundCompaction, patchPiSystemPromptRefresh, patchPiTemporaryModelSession, patchPiPromptCommandLabel)
    : { patched: false, file: agentSessionPath });

  const sessionRuntimePath = path.join(piRoot, "dist", "core", "agent-session-runtime.js");
  if (fs.existsSync(sessionRuntimePath)) {
    results.push(patchFileInPlace(sessionRuntimePath, content => content.replace(
      'selectedText = extractUserMessageText(selectedEntry.message.content);',
      'selectedText = selectedEntry.message.commandInput ?? extractUserMessageText(selectedEntry.message.content);')));
  }

  const sdkPath = path.join(piRoot, "dist", "core", "sdk.js");
  if (fs.existsSync(sdkPath)) results.push(patchFileInPlace(sdkPath, patchPiTemporaryModelRestore));

  const extensionRunnerPath = path.join(piRoot, "dist", "core", "extensions", "runner.js");
  if (fs.existsSync(extensionRunnerPath)) {
    results.push(patchFileInPlace(extensionRunnerPath, patchPiBackgroundCompactionRunner));
  }

  const settingsManagerPath = path.join(piRoot, "dist", "core", "settings-manager.js");
  results.push(fs.existsSync(settingsManagerPath)
    ? patchFileInPlace(settingsManagerPath, patchPiSettingsRetryFixedDelay)
    : { patched: false, file: settingsManagerPath });

  // /resume rows + preview: surface each session's latest user message.
  // Soft-guarded: upstream layout drift skips the patch instead of failing.
  const sessionManagerPath = path.join(piRoot, "dist", "core", "session-manager.js");
  if (fs.existsSync(sessionManagerPath)) {
    results.push(patchFileInPlace(sessionManagerPath, patchPiSessionLastUserMessage, patchPiSessionReadStreamCleanup, patchPiPromptCommandSessionPreview));
  }
  const exportPath = path.join(piRoot, "dist", "core", "export-html", "index.js");
  if (fs.existsSync(exportPath)) results.push(patchFileInPlace(exportPath, patchPiPromptCommandExport));
  const treeSelectorPath = path.join(piRoot, "dist", "modes", "interactive", "components", "tree-selector.js");
  if (fs.existsSync(treeSelectorPath)) results.push(patchFileInPlace(treeSelectorPath, patchPiPromptCommandTree));
  const sessionSelectorPath = path.join(piRoot, "dist", "modes", "interactive", "components", "session-selector.js");
  if (fs.existsSync(sessionSelectorPath)) {
    results.push(patchFileInPlace(sessionSelectorPath, patchPiSessionSelectorLastUserPreview));
  }

  const interactiveModePath = path.join(piRoot, "dist", "modes", "interactive", "interactive-mode.js");
  if (fs.existsSync(interactiveModePath)) {
    results.push(patchFileInPlace(interactiveModePath, patchPiInteractiveRateLimitDisplay, patchPiInteractiveErrorDedup, patchPiInteractiveConnectionDisplay, patchPiInteractiveSelectorPreselect, patchPiPromptCommandDisplay));
    const assistantMessagePath = path.join(piRoot, "dist", "modes", "interactive", "components", "assistant-message.js");
    if (fs.existsSync(assistantMessagePath)) {
      results.push(patchFileInPlace(assistantMessagePath, patchPiAssistantMessageErrorDedup, patchPiAssistantMessageConnectionDisplay));
    }
    const extensionSelectorPath = path.join(piRoot, "dist", "modes", "interactive", "components", "extension-selector.js");
    if (fs.existsSync(extensionSelectorPath)) {
      results.push(patchFileInPlace(extensionSelectorPath, patchPiExtensionSelectorScroll, patchPiExtensionSelectorPreselect));
    }
  } else {
    results.push({ patched: false, file: interactiveModePath });
  }

  if (isAndroidLike(options)) {
    const toolsManagerPath = path.join(piRoot, "dist", "utils", "tools-manager.js");
    if (!fs.existsSync(toolsManagerPath)) {
      throw new Error(`bundled Pi tools-manager not found: ${toolsManagerPath}`);
    }
    results.push(patchFileInPlace(toolsManagerPath, patchTermuxAutoInstall));
  }

  const hashlineSearch = installHashlineSearch(path.join(resolveBundledPackageRoot("pi-hashline-edit-pro", options), "src"));
  if (hashlineSearch) results.push(hashlineSearch);
  const hashlineFileOperations = installHashlineFileOperations(path.join(resolveBundledPackageRoot("pi-hashline-edit-pro", options), "src"));
  if (hashlineFileOperations) results.push(hashlineFileOperations);

  const piGoalRoot = resolveBundledPackageRoot(PI_GOAL_PACKAGE, options);
  for (const extension of ["ts", "js"]) {
    const settingsPath = path.join(piGoalRoot, "src", `settings.${extension}`);
    results.push(fs.existsSync(settingsPath)
      ? patchFileInPlace(settingsPath, patchPiGoalLinkSyncFallback, patchPiGoalAutoResumeSettings)
      : { patched: false, file: settingsPath });
  }
  // Clean retired prompt entries from both source and compiled caches.
  for (const extension of ["ts", "js"]) {
    const promptsPath = path.join(piGoalRoot, "src", `prompts.${extension}`);
    results.push(fs.existsSync(promptsPath)
      ? patchFileInPlace(promptsPath, patchPiGoalPromptGuards)
      : { patched: false, file: promptsPath });
  }
  for (const extension of ["ts", "js"]) {
    const runtimePath = path.join(piGoalRoot, "src", `runtime.${extension}`);
    results.push(fs.existsSync(runtimePath)
      ? patchFileInPlace(runtimePath, patchPiGoalAutoResume)
      : { patched: false, file: runtimePath });
  }

  const piInteractiveModePath = path.join(piRoot, "dist", "modes", "interactive", "interactive-mode.js");
  const piExtensionLoaderPath = path.join(piRoot, "dist", "core", "extensions", "loader.js");
  if (fs.existsSync(piExtensionLoaderPath)) {
    results.push(patchFileInPlace(piExtensionLoaderPath, patchPiDispatchOnlyLoader, patchPiJitiLazyLoader, patchPiTemporaryModelLoader));
  }
  results.push(fs.existsSync(piInteractiveModePath)
    ? patchFileInPlace(piInteractiveModePath, patchPiVersionNotificationSuppress, patchPiLoadedSkillsExtensionsHide, patchPiStartupChangelogCollapse, patchPiAltScreenScrollOnSubmit, patchPiSubagentsCommandsAutocompleteHide, patchPiMemoryDispatchCommandsAutocompleteHide, patchPiModelTodoCommandsAutocompleteHide, patchPiExtensionTerminalInputFocusGate)
    : { patched: false, file: piInteractiveModePath });

  for (const ext of [".ts", ".js"]) {
    const toolDescriptionPath = path.join(
      resolveBundledPackageRoot(PI_SUBAGENTS_PACKAGE, options),
      "src", "extension", `tool-description${ext}`,
    );
    if (fs.existsSync(toolDescriptionPath)) {
      results.push(patchFileInPlace(toolDescriptionPath, patchPiSubagentsProactiveDelegation, patchPiSubagentsLatencyOrchestrator));
    }
  }

  return results;
}
export { patchPiAgentSessionRateLimitRetry, patchPiAgentSessionConnectionRetry, patchPiHttpIdleTimeoutDefault, patchPiAiRateLimitRetry, patchPiRetryJitter, patchPiAiRetryable422, patchPiAiDeadlineRetryable, patchPiAiInterruptedRetryable, patchPiAssistantMessageErrorDedup, patchPiAssistantMessageConnectionDisplay, patchPiInteractiveErrorDedup, patchPiInteractiveConnectionDisplay, PI_ASSISTANT_CONNECTION_DISPLAY_MARKER, PI_INTERACTIVE_CONNECTION_DISPLAY_MARKER, patchPiInteractiveRateLimitDisplay, patchPiGoalAutoResume, PI_RATE_LIMIT_429_PATTERN_SOURCE, PI_CONNECTION_ERROR_PATTERN_SOURCE, PI_CONNECTION_ERROR_PATTERN_LEGACY_SOURCE, patchPiGoalLinkSyncFallback, patchPiJitiLazyLoader, patchPiLoadedSkillsExtensionsHide, patchPiStartupChangelogCollapse, patchPiTuiStdinBuffer, patchPiVersionNotificationSuppress, patchPiAltScreenScrollOnSubmit, patchTermuxAutoInstall, patchUndiciMarkAsUncloneableFallback, patchPiSubagentsProactiveDelegation, patchPiSubagentsLatencyOrchestrator, buildPiRetryConfigurableDelayPatch, patchPiSettingsRetryFixedDelay, PI_SUBAGENTS_PROACTIVE_MARKER, PI_SUBAGENTS_LATENCY_ORCHESTRATOR_MARKER, LEGACY_PI_SUBAGENTS_LATENCY_ORCHESTRATOR_MARKER, LEGACY_PI_SUBAGENTS_PROACTIVE_MARKER, patchPiSubagentsCommandsAutocompleteHide, patchPiMemoryDispatchCommandsAutocompleteHide, patchPiModelTodoCommandsAutocompleteHide, patchPiExtensionTerminalInputFocusGate, PI_EXTENSION_TERMINAL_INPUT_FOCUS_GATE_MARKER, patchPiExtensionSelectorScroll, PI_EXTENSION_SELECTOR_SCROLL_MARKER, patchPiExtensionSelectorPreselect, patchPiInteractiveSelectorPreselect, PI_EXTENSION_SELECTOR_PRESELECT_MARKER, patchPiUserAgent, patchPiAiUserAgent, PI_USER_AGENT_CUSTOM_MARKER, patchPiSessionLastUserMessage, PI_SESSION_LAST_USER_MESSAGE_MARKER, patchPiSessionSelectorLastUserPreview, PI_SESSION_SELECTOR_LAST_USER_PREVIEW_MARKER };
