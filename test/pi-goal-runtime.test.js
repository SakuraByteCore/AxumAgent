import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";
import { patchPiGoalAutoResume, patchPiGoalAutoResumeSettings } from "../src/bundled-pi-patches.js";

const modules = getBundledPiNodeModules();
const goalRoot = path.join(modules, "@narumitw/pi-goal/src");
async function loadPatched(file, patch) {
  const sourcePath = path.join(goalRoot, file);
  const sdkUrl = pathToFileURL(path.join(modules, "@earendil-works/pi-coding-agent/dist/index.js")).href;
  const source = stripTypeScriptTypes(patch(fs.readFileSync(sourcePath, "utf8")), { mode: "transform" })
    .replace(/from "\.\/([^"]+)"/g, (_, sibling) => `from "${pathToFileURL(path.join(goalRoot, sibling)).href}"`)
    .replaceAll('from "@earendil-works/pi-coding-agent"', `from "${sdkUrl}"`);
  return import(`data:text/javascript,${encodeURIComponent(source)}`);
}

test("installed goal runtime preserves configuration, saved state and dispatch ownership", {
  skip: !fs.existsSync(path.join(goalRoot, "runtime.ts")), timeout: 20000,
}, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-goal-runtime-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const settingsPath = path.join(root, "pi-goal.json");
  const settings = await loadPatched("settings.ts", patchPiGoalAutoResumeSettings);
  const { GoalRuntime } = await loadPatched("runtime.ts", patchPiGoalAutoResume);
  for (const extension of ["ts", "js"]) {
    const source = fs.readFileSync(path.join(goalRoot, `settings.${extension}`), "utf8");
    const patched = patchPiGoalAutoResumeSettings(source);
    assert.equal(patchPiGoalAutoResumeSettings(patched), patched);
    assert.ok(patched.includes("const autoResumeOnContinuationLimit ="));
  }
  assert.deepEqual(settings.normalizeGoalSettings({}), settings.DEFAULT_GOAL_SETTINGS);
  assert.equal(settings.normalizeGoalSettings({ autoResumeOnNoProgress: "false" }), undefined);
  const persistence = await import(pathToFileURL(path.join(goalRoot, "persistence.js")).href);
  for (const [automaticTurns, noProgressTurns, overrides] of [
    [25, 0, {}], [0, 3, {}], [25, 3, {}],
    [25, 0, { autoResumeOnContinuationLimit: false }],
    [0, 3, { autoResumeOnNoProgress: false }],
    [25, 3, { autoResumeOnNoProgress: false }],
  ]) {
    const goal = { id: "runtime-probe", text: "Verify one continuation", status: "active", iteration: 1,
      startedAt: Date.now(), updatedAt: Date.now(), tokensUsed: 0, timeUsedSeconds: 0, baselineTokens: 0,
      automaticModelTurns: automaticTurns, toolFreeRepeatCount: noProgressTurns };
    const configuration = settings.normalizeGoalSettings(overrides);
    settings.saveGoalSettings(configuration, settingsPath);
    const loadedSettings = settings.readGoalSettings(settingsPath);
    assert.equal(loadedSettings.kind, "loaded");
    assert.deepEqual(loadedSettings.settings, configuration, "configuration survives save/read");
    for (const restored of [false, true]) {
      const sent = [];
      const runtime = new GoalRuntime({ sendUserMessage: prompt => sent.push(prompt),
        getActiveTools: () => ["goal_complete", "goal_blocked"] });
      runtime.activeGoal = structuredClone(goal);
      if (restored) {
        const serialized = persistence.serializeGoalState(runtime.activeGoal, [], undefined);
        runtime.activeGoal = persistence.loadGoalStateFromSession({ sessionManager: {
          getBranch: () => [{ type: "custom", customType: "goal-state", data: serialized }],
        } }).goal;
        assert.ok(runtime.activeGoal, "persisted goal restores");
      }
      runtime.settings = loadedSettings.settings;
      runtime.persistGoal = () => {}; runtime.updateStatus = () => {};
      const ctx = { isIdle: () => true, hasPendingMessages: () => false, ui: { notify() {} } };
      runtime.requestContinuation(runtime.activeGoal);
      runtime.dispatchContinuationIfSettled(ctx);
      const isPaused = Object.keys(overrides).length > 0;
      assert.equal(sent.length, isPaused ? 0 : 1, JSON.stringify({ automaticTurns, noProgressTurns, overrides, restored }));
      assert.equal(runtime.activeGoal.status, isPaused ? "paused" : "active");
      if (!isPaused) assert.equal(runtime.markContinuationStarted(sent[0]), goal.id, "surviving prompt is claimable");
    }
  }
});
