import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { stripTypeScriptTypes } from "node:module";
import { applyBundledPiPatches, patchPiGoalPromptGuards, PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE } from "../src/bundled-pi-patches.js";
import { appendDispatchAgentGuard, DISPATCH_AGENT_GUARD_CLAUSE as agentDispatchGuard } from "../plugin/pi-agent/dispatch-guard.ts";
import { compileExtensionPackage } from "../src/compile-bundled-extensions.js";

const source = `function goalModeRules(goalLabel: string) {
  return [
    "Goal-mode rules:",
    "Preserve the full objective across turns.",
    goalLabel,
  ].join("\\n");
}
export function buildGoalPrompt(goal: string) { return goalModeRules(goal); }
export function buildObjectiveUpdatedPrompt(goal: string) { return goalModeRules(goal); }
export function buildResumePrompt(goal: string) { return goalModeRules(goal); }
export function buildGoalSystemPrompt(goal: string) { return goalModeRules(goal); }
export function buildContinuePrompt(goal: string) { return goalModeRules(goal); }
`;

const shortClause = "**核心底线**：不破坏任何现有功能（零回归）";
const legacyClause = "【禁止回归】若本次任务涉及代码修改：不得破坏已有功能；必须执行受影响范围既有测试；禁止删除或弱化原有断言；失败先修复再交付；并给出风险点、验证方法与恢复方案。";
const anchor = '"Goal-mode rules:",';

function withPromptRules(input, ...rules) {
  return input.replace(anchor, `${anchor}${rules.map((rule) => `\n    ${JSON.stringify(rule)},`).join("")}`);
}

function assertGoalPrompts(module, objective) {
  for (const buildPrompt of Object.values(module)) {
    const prompt = buildPrompt(objective);
    assert.ok(!prompt.includes(shortClause));
    assert.ok(!prompt.includes(legacyClause));
    assert.equal(prompt.split(PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE).length - 1, 1);
    assert.ok(prompt.includes("Preserve the full objective across turns."));
    assert.ok(prompt.includes(objective));
  }
}

test("goal prompt patch preserves existing rules and is idempotent for TS and JS", async () => {
  for (const input of [source, stripTypeScriptTypes(source, { mode: "transform" })]) {
    const patched = patchPiGoalPromptGuards(input);
    assert.notEqual(patched, input);
    assert.equal(patchPiGoalPromptGuards(patched), patched);
    assert.equal(patched.replace(`\n        ${JSON.stringify(PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE)},`, ""), input);
    const withDispatch = withPromptRules(input, PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE);
    for (const retired of [[legacyClause], [shortClause], [legacyClause, shortClause]]) {
      assert.equal(patchPiGoalPromptGuards(withPromptRules(withDispatch, ...retired)), withDispatch);
    }
    const module = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(patched, { mode: "transform" }))}`);
    assertGoalPrompts(module, "original goal");
  }
  assert.equal(patchPiGoalPromptGuards("upstream reshaped"), "upstream reshaped");
});

test("bundled patches clean goal sources and warm JS caches without duplicate injection", async (t) => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "axum-goal-guard-"));
  t.after(() => fs.rmSync(cache, { recursive: true, force: true }));
  const modules = path.join(cache, "node_modules");
  const goalRoot = path.join(modules, "@narumitw", "pi-goal");
  const runtimeSource = `const autoResumeOnNoProgress = true;
function dispatch(ctx) {
  const intent = this.continuationIntent;
  if (ctx.isIdle?.() !== true || hasPendingMessages(ctx)) return false;
}`;
  for (const [file, text] of [
    ["@earendil-works/pi-tui/dist/stdin-buffer.js", "// looksLikeUnbracketedPaste"],
    ["@earendil-works/pi-coding-agent/dist/utils/pi-user-agent.js", "// AXUM_PI_USER_AGENT_CUSTOM"],
    ["@narumitw/pi-goal/package.json", '{"type":"module"}'],
    ["@narumitw/pi-goal/src/prompts.ts", withPromptRules(source, legacyClause)],
    ["@narumitw/pi-goal/src/runtime.ts", runtimeSource],
  ]) {
    const target = path.join(modules, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  compileExtensionPackage({ packageRoot: goalRoot });
  const compiledPrompts = path.join(goalRoot, "src", "prompts.js");
  fs.writeFileSync(compiledPrompts, fs.readFileSync(compiledPrompts, "utf8").replace(legacyClause, shortClause));
  const options = { platform: "linux", env: { AXUM_BUNDLED_PI_DIR: cache } };
  const results = applyBundledPiPatches(options);
  for (const extension of ["ts", "js"]) {
    const file = path.join(goalRoot, "src", `prompts.${extension}`);
    assert.ok(results.some((result) => result.file === file && result.patched));
    const content = fs.readFileSync(file, "utf8");
    assert.ok(!content.includes(legacyClause));
    assert.ok(!content.includes(shortClause));
    assert.ok(content.includes(JSON.stringify(PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE)));
    const runtimePath = path.join(goalRoot, "src", `runtime.${extension}`);
    assert.ok(results.some((result) => result.file === runtimePath && result.patched));
    assert.ok(fs.readFileSync(runtimePath, "utf8").includes("if (this.continuationIntent !== intent)"));
  }
  assert.ok(applyBundledPiPatches(options).every((result) => !result.patched));
  compileExtensionPackage({ packageRoot: goalRoot });
  const module = await import(pathToFileURL(compiledPrompts).href);
  assertGoalPrompts(module, "warm goal");
});

test("child task guard matches the Goal restriction and remains idempotent", () => {
  assert.equal(agentDispatchGuard, PI_GOAL_DISPATCH_AGENT_GUARD_CLAUSE);
  assert.match(agentDispatchGuard, /backend="controlled-pi"/);
  assert.match(agentDispatchGuard, /省略 backend.*禁止调用/);
  for (const existing of ["original", `original\n${agentDispatchGuard}`]) {
    const result = appendDispatchAgentGuard(existing);
    assert.ok(result.startsWith(existing));
    assert.equal(result.split(agentDispatchGuard).length - 1, 1);
    assert.equal(appendDispatchAgentGuard(result), result);
  }
});
