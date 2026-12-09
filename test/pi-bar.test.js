import vm from "node:vm";
import { EventEmitter } from "node:events";
import { stripTypeScriptTypes } from "node:module";
import { stripVTControlCharacters } from "node:util";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createStaleSafeEmit, isStaleRuntimeError } from "../plugin/pi-bar/runtime-safety.ts";

const statuslineSource = fs.readFileSync(path.join(process.cwd(), "plugin", "pi-bar", "index.ts"), "utf8");

test("coralline pill style uses rounded caps with powerline separators", () => {
  assert.match(statuslineSource, /const CAP_L = "\\uE0B6";/);
  assert.match(statuslineSource, /const CAP_R = "\\uE0B4";/);
  assert.match(statuslineSource, /const SEP = "\\uE0B0";/);
  assert.match(statuslineSource, /barStyle: "coralline",/);
  assert.match(statuslineSource, /barStyle: "continuous" \| "blocks" \| "coralline";/);
  // joinPills seals a train's ends with caps and meets adjacent pills at SEP.
  assert.match(statuslineSource, /function joinPills\(arr: RSeg\[\], pill: boolean, theme: Theme, leftCap: boolean, rightCap: boolean\): Train \{/);
  assert.match(statuslineSource, /parts\.push\(`\$\{firstFg\}\$\{CAP_L\}\$\{RESET_FG\}`\);/);
  assert.match(statuslineSource, /parts\.push\(`\$\{prevFg\}\$\{curBg\}\$\{SEP\}\$\{RESET_BOTH\}`\);/);
  assert.match(statuslineSource, /parts\.push\(`\$\{lastFg\}\$\{CAP_R\}\$\{RESET_BOTH\}`\);/);
  assert.doesNotMatch(statuslineSource, /" - "/);
});

test("context usage renders a coralline threshold gauge and a separate token-count pill", () => {
  const contextBlock = statuslineSource.match(/function emitContext[\s\S]*?\n\t}/)?.[0] ?? "";
  // context-usage pill carries only the percent + gauge; the token count is a
  // separate context-tokens pill so the two read side by side, not merged.
  assert.match(contextBlock, /suffix:\s*`\$\{pct\}%`/);
  assert.match(contextBlock, /bar:\s*pct,/);
  assert.match(contextBlock, /color:\s*thresholdColor\(pct\)/);
  assert.match(contextBlock, /id: "context-tokens", text: `\$\{fmtTokens\(tokens\)\}\/\$\{windowText\}`/);
  assert.match(statuslineSource, /left: \["git-branch", "thinking", "context-tokens", "context-usage"\]/);
  assert.match(statuslineSource, /"context-tokens":\s*\[146, 146, 69\]/);
  // gauge fill glyph and thresholds are defined; no empty-trailing glyph.
  assert.match(statuslineSource, /const GAUGE_FILL = "\\u25B0";/);
  assert.doesNotMatch(statuslineSource, /const GAUGE_EMPTY/);
  assert.match(statuslineSource, /const GAUGE_WARN_PCT = 50;/);
  assert.match(statuslineSource, /const GAUGE_HOT_PCT = 75;/);
});

test("context-tokens shows used/window with no 0k placeholder", () => {
  const contextBlock = statuslineSource.match(/function emitContext[\s\S]*?\n\t}/)?.[0] ?? "";
  // Dual value: used tokens over the live contextWindow (e.g. "12k/200k").
  assert.match(contextBlock, /const windowText = fmtTokens\(u\.contextWindow\);/);
  assert.match(contextBlock, /text: `\$\{fmtTokens\(tokens\)\}\/\$\{windowText\}`/);
  // Before the first request the pill carries the Context length alone.
  assert.match(contextBlock, /if \(tokens == null\) \{[\s\S]*?text: windowText/);
  assert.doesNotMatch(contextBlock, /fmtTokens\(0\)/);
  // No model -> no window either: the pill is cleared, not a fake 0.0k.
  assert.match(contextBlock, /if \(!u\) \{[\s\S]*?id: "context-tokens", text: undefined/);
});

test("context pills refresh on model switches without waiting a turn", () => {
  assert.match(statuslineSource, /pi\.on\("model_select", async \(_event, ctx\) => \{[\s\S]*?emitContext\(ctx\);/);
});

test("suffix-only statusline segments stay visible", () => {
  assert.match(statuslineSource, /if \(!ev\.text && !ev\.suffix && ev\.bar === undefined\)/);
  assert.match(statuslineSource, /visible:\s*!!\(ev\.text \|\| ev\.suffix \|\| ev\.bar !== undefined\)/);
});

test("context usage has no working light animation", () => {
  assert.doesNotMatch(statuslineSource, /BREATH_FRAMES/);
  assert.doesNotMatch(statuslineSource, /WORKING_CURSOR_FRAMES/);
  assert.doesNotMatch(statuslineSource, /WORKING_LIGHT_FRAMES/);
  assert.doesNotMatch(statuslineSource, /breathTimer/);
  assert.match(statuslineSource, /pi\.on\("agent_start"/);
  assert.match(statuslineSource, /emitContext\(ctx\);[\s\S]*?flushIfDirty\(\);/);
  assert.match(statuslineSource, /pi\.on\("agent_settled"/);
});

test("working indicator shows Reimu frames via host API, with a 1s elapsed timer", () => {
  assert.match(statuslineSource, /setWorkingIndicator\(\{ frames: REIMU_FRAMES, intervalMs: REIMU_INTERVAL_MS \}\)/);
  assert.match(statuslineSource, /setWorkingIndicator\(\);/);
  assert.match(statuslineSource, /REIMU_FRAMES/);
  // A 1-second setInterval drives the real-time working-duration display and
  // is scoped to the working row (the balance poll owns the second interval).
  assert.match(statuslineSource, /WORKING_TIMER_INTERVAL_MS = 1000/);
  assert.match(statuslineSource, /setInterval\(tick, WORKING_TIMER_INTERVAL_MS\)/);
  assert.match(statuslineSource, /startWorkingTimer\(\)/);
  assert.match(statuslineSource, /stopWorkingTimer\(\)/);
  assert.doesNotMatch(statuslineSource, /BREATH_FRAMES|WORKING_LIGHT_FRAMES|WORKING_CURSOR_FRAMES|breathTimer/);
  // The elapsed duration is appended to the default "Working..." label,
  // tight (one space) so the time hugs "Working" on the same line.
  assert.match(statuslineSource, /fmtElapsed\(Date\.now\(\) - start\)/);
  assert.match(statuslineSource, /currentCtx\.ui\.setWorkingMessage\(`Working\.\.\. \(\$\{elapsed\}\)`\)/);
  // No stray plugin timer beyond the working-duration and balance intervals.
  assert.match(statuslineSource, /let workingTimerId: ReturnType<typeof setInterval> \| undefined/);
});

test("git-branch shows the branch name via emitGit", () => {
  assert.doesNotMatch(statuslineSource, /displayPath/);
  // git-branch holds the branch name; svn working copies show the "svn" label.
  assert.match(statuslineSource, /emitBarUpdate\(\{ id: "git-branch", text: b, color: "mdHeading" \}\)/);
  assert.match(statuslineSource, /\{ id: "git-branch", text: "svn", color: "mdHeading" \}/);
});

test("isSvn walks up from cwd looking for a .svn directory", () => {
  assert.match(statuslineSource, /function isSvn\(cwd: string\): boolean \{/);
  // Ascent loop with parent assignment and root termination via parent === dir.
  assert.match(statuslineSource, /const parent = dirname\(dir\);[\s\S]*?if \(parent === dir\) break;/);
  assert.match(statuslineSource, /if \(existsSync\(svnDir\) && statSync\(svnDir\)\.isDirectory\(\)\) return true;/);
  // fs/path imports extended for the probe.
  assert.match(statuslineSource, /import \{ existsSync, readdirSync, readFileSync, statSync \} from "node:fs";/);
  assert.match(statuslineSource, /import \{ basename, dirname, isAbsolute, join, resolve \} from "node:path";/);
});

test("emitGit precedence is svn > git > empty", () => {
  const body = statuslineSource.match(/function emitGit[\s\S]*?\n\t}/)?.[0] ?? "";
  // svn checked first and short-circuits before gitBranch.
  assert.match(body, /if \(isSvn\(ctx\.cwd\)\) \{[\s\S]*?return;/);
  // svn shows the "svn" label, git shows the branch name.
  assert.match(body, /emitBarUpdate\(\{ id: "git-branch", text: "svn", color: "mdHeading" \}\)/);
  assert.match(body, /emitBarUpdate\(\{ id: "git-branch", text: b, color: "mdHeading" \}\)/);
  // empty placeholder: both segments cleared (text: undefined) when neither vcs applies; git-dirty was removed entirely.
  assert.match(body, /emitBarUpdate\(\{ id: "git-branch", text: undefined \}\)/);
  assert.doesNotMatch(body, /emitGitDirty/);
});

test("renderBar returns a single-line array spreading all segments", () => {
  // The bar switched to a single-line layout: every active segment shares
  // one row, left-side segments cluster left and right-side segments right.
  assert.match(statuslineSource, /function renderBar\(segs: Map<string, Segment>, settings: Settings, theme: Theme, width: number, model\?: ExtensionContext\["model"\]\): string\[\]/);
  const body = statuslineSource.match(/function renderBar\([\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(body, /const lineLeft = settings\.left;/);
  assert.match(body, /const lineRight = settings\.right;/);
  assert.match(body, /return \[singleLine\];/);
});

test("messages count is a separate right-side pill, separated from context-usage", () => {
  // Counter accumulates message entries inside the token pass to avoid a second traversal.
  assert.match(statuslineSource, /let msgCount = 0;/);
  assert.match(statuslineSource, /if \(e\.type !== "message"\) continue;[\s\S]*?msgCount \+= 1;/);
  assert.match(statuslineSource, /emitBarUpdate\(\{ id: "messages", text: `#\$\{msgCount\}`, color: "thinkingMedium" \}\)/);
  // messages is its own separate pill at the head of the right train, not
  // embedded in the elastic context-usage block.
  assert.match(statuslineSource, /right: \["messages", "model"\]/);
  // messages now has its own warm ground in the palette.
  assert.match(statuslineSource, /messages:\s+\[49, 94, 94\]/);
  // elastic context-usage block no longer reads the messages segment.
  assert.doesNotMatch(statuslineSource, /segs\.get\("messages"\)\?\.text/);
});

test("model segment strips provider prefix from model id", () => {
 assert.match(statuslineSource, /m\.id\.slice\(m\.id\.lastIndexOf\("\/"\) \+ 1\)/);
 assert.match(statuslineSource, /m\.id\.lastIndexOf\("\/"\)/);
 assert.match(statuslineSource, /emitBarUpdate\(\{ id: "model", text: raw, color: "thinkingHigh" \}\)/);
 assert.doesNotMatch(statuslineSource, /\\u00b7/);
});
test("model segment shows the full unprefixed model id without truncation", () => {
 assert.match(statuslineSource, /emitBarUpdate\(\{ id: "model", text: raw, color: "thinkingHigh" \}\)/);
 assert.doesNotMatch(statuslineSource, /MAX_MODEL_WIDTH/);
});
test("tps segment replaces tokens-down with a tokens-per-second label", () => {
  // tokens-down is fully retired: no update emissions and no palette entry.
  assert.doesNotMatch(statuslineSource, /id: "tokens-down"/);
  // Unknown throughput is not presented as a measured zero.
  assert.match(statuslineSource, /function emitTpsIdle\(ctx: ExtensionContext\): void \{[\s\S]*?emitTps\(ctx, "— t\/s"\);/);
  assert.match(statuslineSource, /pi\.on\("turn_start"[\s\S]*?if \(!tpsBorderLabel\) emitTpsIdle\(ctx\);/);
  assert.match(statuslineSource, /emitThinking\(ctx\);[\s\S]*?emitTpsIdle\(ctx\);/);
  // Only real provider usage may be labelled as token throughput: the live
  // sampler never counts characters and never averages the whole request.
  assert.doesNotMatch(statuslineSource, /emitTpsDelta|字符\/s|均值 /);
  // Live sampling: ~1/s throttle over a 10s window, fed by usage.output only.
  assert.match(statuslineSource, /const TPS_SAMPLE_INTERVAL_MS = 1_000;/);
  assert.match(statuslineSource, /const TPS_SAMPLE_WINDOW_MS = 10_000;/);
  assert.match(statuslineSource, /pi\.on\("message_update"[\s\S]*?const output = message\.usage\?\.output;[\s\S]*?sampleTps\(output, Date\.now\(\)\)/);
  // A new request starts from the unknown state and drops the previous samples.
  assert.match(statuslineSource, /pi\.on\("message_start"[\s\S]*?resetTpsSamples\(\);[\s\S]*?emitTpsIdle\(ctx\);/);
  assert.match(statuslineSource, /\{ id: "tps", text: tpsBorderLabel, color: "text" \}/);
  // The t/s readout is embedded into the input box's TOP border at the left
  // end — no background, label goes through the border colour callback —
  // instead of taking a bar segment or its own widget row.
  assert.match(statuslineSource, /function fitTpsBorder\(label: string, width: number, border: ColorFn\): string \{/);
  assert.match(statuslineSource, /const TPS_BORDER_MIN_GAP = 1;/);
  assert.match(statuslineSource, /let tpsBorderLabel = "";/);
  assert.match(statuslineSource, /tpsBorderLabel = label;/);
  assert.match(statuslineSource, /if \(tpsBorderLabel && stripSgr\(lines\[0\]\) === rule\) \{/);
  assert.match(statuslineSource, /lines\[0\] = fitTpsBorder\(border\(` \$\{tpsBorderLabel\} `\), width, border\);/);
  assert.match(statuslineSource, /split\(s\["left"\], DEFAULTS\.left\.join\(","\)\)\.filter\(\(x\) => x !== "tps" && x !== "balance"\)/);
  // No leftover aboveEditor row: the dedicated widget is fully retired.
  assert.doesNotMatch(statuslineSource, /pi-bar-tps/);
  assert.doesNotMatch(statuslineSource, /renderTpsLine/);
});
test("usage-core, last-tool and git-dirty dead segments purged", () => {
  for (const dead of [
    "usage-core",
    "sub-hourly",
    "sub-weekly",
    "RateWindow",
    "UsageState",
    "emitUsage",
    "emitWindow",
    "usageColor",
    "last-tool",
    "lastTool",
    "emitLastTool",
    "git-dirty",
    "gitDirty",
    "emitGitDirty",
  ]) {
    assert.doesNotMatch(statuslineSource, new RegExp(dead), `source must not reference ${dead}`);
  }
});

test("emitThinking shows the current reasoning strength at all times", () => {
  // The pill in the tokens-up slot now reflects pi's current thinking level
  // and is always visible (including "off") so the bar always shows what
  // the runtime is configured to do.
  const sessionBody = statuslineSource.match(/function sessionThinkingLevel[\s\S]*?\n\t}/)?.[0] ?? "";
  const body = statuslineSource.match(/function emitThinking[\s\S]*?\n\t}/)?.[0] ?? "";
  assert.match(sessionBody, /ctx\.sessionManager\.getBranch\(\)/);
  assert.match(sessionBody, /thinking_level_change/);
  assert.match(body, /pi\.getThinkingLevel\?\.\(\) \?\? announcedLevel \?\? ctx\.thinkingLevel \?\? sessionThinkingLevel\(ctx\) \?\? "off"/);
  assert.match(body, /emitBarUpdate\(\{ id: "thinking", text: level/);
  assert.doesNotMatch(body, /text: undefined/);
  // The thinking_level_select event refreshes the pill; model_select and
  // session_start also probe ctx.thinkingLevel so a stale pill never lingers
  // when the model switch resets thinking to "off".
  assert.match(statuslineSource, /pi\.on\("thinking_level_select"[\s\S]*?emitThinking\(ctx, event\.level\)[\s\S]*?flushIfDirty\(\)/);
  assert.match(statuslineSource, /emitThinking\(ctx\)/);
});

test("right-train drops low-priority segments in order when model risks clipping", () => {
 // Goal-driven pruning hides segments from lowest to highest priority until fit.
 // Order: thinking < context-tokens < messages. model is spared. tps is
 // exempt: it lives on its own aboveEditor row, never in the trains.
 assert.match(statuslineSource, /const SACRIFICE_IDS = \["thinking", "context-tokens", "messages"\] as const;/);
 assert.match(statuslineSource, /function trainNeed\(l: RSeg\[\], r: RSeg\[\]\): number/);
 assert.match(statuslineSource, /for \(const id of SACRIFICE_IDS\)/);
 assert.match(statuslineSource, /left\.splice\(li, 1\)/);
 assert.match(statuslineSource, /right\.splice\(ri, 1\)/);
 assert.match(statuslineSource, /pruneNeed = trainNeed\(left, right\)/);
});
test("shrinkWidest mutates slot fields in place so left/right trains sync", () => {
  // shrinkWidest runs over left.concat(right), which shares element objects;
  // replacing arr[wi] leaves the train arrays untouched, so the shrink must
  // update the object's own fields instead.
  assert.match(statuslineSource, /s\.text = truncateToWidth\(s\.text, tgt, "\\u2026"\);/);
  assert.match(statuslineSource, /s\.width = tgt;/);
  assert.doesNotMatch(statuslineSource, /arr\[wi\] = \{ text: t, width: tgt \};/);
});

test("final line keeps the right (model) end and clips leading overflow", () => {
  // The rendered line's hard width must never clip the model name from the
  // right; overflow is dropped from the left end with an elision mark.
  assert.match(statuslineSource, /function clipKeepRight\(line: string, width: number\): string \{/);
  assert.match(statuslineSource, /return `\$\{ELLIPSIS\}\$\{trailingText\(line, width - 1\)\}`;/);
  // Both renderLine return paths route through clipKeepRight instead of a
  // plain right-truncating truncateToWidth.
  assert.match(statuslineSource, /return clipKeepRight\(`\$\{l\.text\}\$\{" ".repeat\(pad\)\}\$\{r\.text\}`, width\);/);
  assert.match(statuslineSource, /return clipKeepRight\(parts\.join\(""\), width\);/);
  // trailingText now delegates to the grapheme/cell-width tail slicer so wide
  // glyphs and surrogate pairs are never split mid-cluster.
  assert.match(statuslineSource, /function trailingText\(s: string, budget: number\): string \{/);
  assert.match(statuslineSource, /return takeDisplayTail\(s, budget\);/);
});

test("gitBranch resolves from repo subdirectories and git worktrees", async () => {
  const os = await import("node:os");
  const { gitBranch } = await import("../plugin/pi-bar/index.ts");

  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "pi-bar-git-"));
  try {
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
    const subdir = path.join(repo, "packages", "app");
    fs.mkdirSync(subdir, { recursive: true });
    assert.equal(gitBranch(repo), "main");
    assert.equal(gitBranch(subdir), "main");

    // Worktree: .git is a file pointing at the real gitdir.
    const worktree = fs.mkdtempSync(path.join(os.tmpdir(), "pi-bar-wt-"));
    const gitDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-bar-gitdir-"));
    fs.writeFileSync(path.join(gitDir, "HEAD"), "ref: refs/heads/feature-x\n");
    fs.writeFileSync(path.join(worktree, ".git"), `gitdir: ${gitDir}\n`);
    const wtSub = path.join(worktree, "src");
    fs.mkdirSync(wtSub, { recursive: true });
    assert.equal(gitBranch(worktree), "feature-x");
    assert.equal(gitBranch(wtSub), "feature-x");

    // Detached HEAD shows the short hash; no .git anywhere returns undefined.
    fs.writeFileSync(path.join(repo, ".git", "HEAD"), "0123456789abcdef0123456789abcdef01234567\n");
    assert.equal(gitBranch(repo), "01234567");
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), "pi-bar-plain-"));
    assert.equal(gitBranch(plain), undefined);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test("display-width helpers measure terminal cells, not UTF-16 units", async () => {
  const { displayWidth, truncateDisplayToWidth, takeDisplayTail } = await import("../plugin/pi-bar/display-width.ts");

  assert.equal(displayWidth("abc"), 3);
  assert.equal(displayWidth("模型-x"), 6);
  assert.equal(displayWidth("🚀"), 2);
  assert.equal(displayWidth("\x1b[31mab\x1b[0m"), 2);
  assert.equal(displayWidth("é"), 1);
});

test("truncateDisplayToWidth never splits ANSI runs or wide glyphs", async () => {
  const { displayWidth, truncateDisplayToWidth } = await import("../plugin/pi-bar/display-width.ts");

  const colored = "\x1b[38;5;240m模型abc\x1b[0m";
  const cut = truncateDisplayToWidth(colored, 6, "…");
  assert.ok(displayWidth(cut) <= 6);
  assert.ok(cut.startsWith("\x1b[38;5;240m"));
  assert.ok(cut.endsWith("…"));

  const plain = truncateDisplayToWidth("模型abc", 5);
  assert.equal(displayWidth(plain), 5);
});

test("takeDisplayTail never emits lone surrogates for emoji tails", async () => {
  const { takeDisplayTail } = await import("../plugin/pi-bar/display-width.ts");
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

  const s = "\x1b[32mabc🚀de\x1b[0m";
  for (let budget = 1; budget <= 7; budget++) {
    const tail = takeDisplayTail(s, budget);
    assert.ok(!lone.test(tail), "lone surrogate at budget " + budget);
  }
  assert.equal(takeDisplayTail(s, 100), s);
});

test("user agent embeds into the editor bottom-right border", () => {
  // UA value: ~/.pi/agent/axum.json is the live source of truth (/ua writes
  // it); AXUM_USER_AGENT env is only its spawn-time snapshot, so the config
  // is re-checked via an mtime-keyed cache that keeps render() allocation-
  // free in the steady state.
  assert.match(statuslineSource, /VERSION: PI_VERSION = "0\.0\.0"/);
  assert.doesNotMatch(statuslineSource, /UA_TRUNCATE_WIDTH|CODEX_UA_MAX_WIDTH/);
  assert.match(statuslineSource, /const userAgentConfigPath = join\(agentDir, "axum\.json"\);/);
  assert.match(statuslineSource, /mtime = statSync\(userAgentConfigPath\)\.mtimeMs;/);
  assert.match(statuslineSource, /if \(cachedUserAgent === undefined \|\| mtime !== cachedUserAgentMtime\) \{/);
  assert.match(statuslineSource, /const custom = readConfiguredUserAgent\(\) \?\? process\.env\.AXUM_USER_AGENT;/);
  assert.match(statuslineSource, /cachedUserAgent = custom \|\| `pi\/\$\{PI_VERSION\} \(\$\{process\.platform\}; \$\{runtime\}; \$\{process\.arch\}\)`;/);
  assert.match(statuslineSource, /let cachedUserAgent: string \| undefined;/);

  // Border embedding follows the host's border-status-editor fitBorder
  // pattern: corners + fill run go through the border colour callback, the
  // label shrinks right-to-left on narrow terminals, and an empty label
  // degrades to a plain full-width rule.
  assert.match(statuslineSource, /const UA_BORDER_MIN_GAP = 1;/);
  assert.match(statuslineSource, /function fitUserAgentBorder\(label: string, width: number, border: ColorFn\): string \{/);
  assert.match(statuslineSource, /while \(2 \+ visibleWidth\(text\) \+ UA_BORDER_MIN_GAP > width && visibleWidth\(text\) > 0\)/);
  assert.match(statuslineSource, /text = truncateToWidth\(text, Math\.max\(0, visibleWidth\(text\) - 1\), ""\);/);
  assert.match(statuslineSource, /const gap = Math\.max\(0, width - 2 - visibleWidth\(text\)\);/);

  // Only the idle plain rule lines are rewritten: the t/s label lands on the
  // TOP border (lines[0] exactly), the UA label on the bottom rule found by
  // reverse scan; the ↑/↓ scroll-indicator borders are left untouched, and
  // autocomplete rows still pass through after the border line.
  assert.match(statuslineSource, /override render\(width: number\): string\[\] \{/);
  assert.match(statuslineSource, /const lines = super\.render\(width\);/);
  assert.match(statuslineSource, /function uaShortLabel\(ua: string\): string \{/);
  assert.match(statuslineSource, /const slash = ua\.indexOf\("\/"\);/);
  assert.match(statuslineSource, /return slash >= 0 \? ua\.slice\(0, slash\) : ua;/);
  assert.match(statuslineSource, /const ua = uaShortLabel\(getUserAgent\(\)\);/);
  assert.match(statuslineSource, /if \(width <= 2 \|\| lines\.length < 2\) return lines;/);
  assert.match(statuslineSource, /if \(!ua\) return lines;/);
  assert.match(statuslineSource, /function stripSgr\(text: string\): string \{/);
  assert.match(statuslineSource, /const rule = stripSgr\(border\("─"\.repeat\(width\)\)\);/);
  assert.match(statuslineSource, /if \(stripSgr\(lines\[i\]\) === rule\) \{/);
  assert.match(statuslineSource, /if \(index <= 0\) return lines;/);
  assert.match(statuslineSource, /lines\[index\] = fitUserAgentBorder\(border\(` \$\{ua\} `\), width, border\);/);

  // The built-in footer row is replaced by an empty component (same pattern
  // as the host's border-status-editor example): the status bar already
  // carries everything the footer would show, and the footer UA renderer is
  // gone for good.
  assert.doesNotMatch(statuslineSource, /renderUserAgentFooter/);
  assert.match(statuslineSource, /if \(ctx\.hasUI\) ctx\.ui\.setFooter\(\(\) => \(\{ render: \(\) => \[\], invalidate: \(\) => \{\} \}\)\);/);
  assert.doesNotMatch(statuslineSource, /PALETTE\.ua/);
  assert.doesNotMatch(statuslineSource, /"ua"/);
});

test("header renders context/skills/extensions from the kernel loaded-resources snapshot", () => {
  // Snapshot contract shared with the bundled pi patch (bundled-pi-patches.js):
  // the kernel's showLoadedResources writes globalThis.__axumLoadedResources
  // and invalidates the custom header; renderHeader reads it on every render.
  assert.match(statuslineSource, /type AxumLoadedResources = \{ context\?: string\[\]; skills\?: string\[\]; extensions\?: string\[\] \};/);
  assert.match(statuslineSource, /const globalScope = globalThis as typeof globalThis & \{ __axumLoadedResources\?: AxumLoadedResources \};/);
  assert.match(statuslineSource, /function axumLoadedResources\(\): AxumLoadedResources \{/);
  assert.match(statuslineSource, /return globalScope\.__axumLoadedResources \?\? \{\};/);
  // Context paths abbreviate under ~ like the cwd line does.
  assert.match(statuslineSource, /function abbreviateHome\(p: string\): string \{/);
  assert.match(statuslineSource, /return home && p\.startsWith\(home\) \? `~\$\{p\.slice\(home\.length\)\}` : p;/);
  // Three labeled lists render in load order between cwd and commands; the
  // label column widens to "extensions".
  assert.match(statuslineSource, /const infoLabelWidth = Math\.max\("cwd"\.length, "context"\.length, "skills"\.length, "extensions"\.length, "commands"\.length\);/);
  assert.match(statuslineSource, /const loaded = axumLoadedResources\(\);/);
  assert.match(statuslineSource, /wrapLabeledList\("context"\.padEnd\(infoLabelWidth\), \(loaded\.context \?\? \[\]\)\.map\(abbreviateHome\), listWidth\)/);
  assert.match(statuslineSource, /wrapLabeledList\("skills"\.padEnd\(infoLabelWidth\), loaded\.skills \?\? \[\], listWidth\)/);
  assert.match(statuslineSource, /wrapLabeledList\("extensions"\.padEnd\(infoLabelWidth\), loaded\.extensions \?\? \[\], listWidth\)/);
  // installHeader clears the previous session's snapshot before the kernel
  // patch rewrites it, so /new and reload never flash stale data.
  assert.match(statuslineSource, /globalScope\.__axumLoadedResources = undefined;/);
  // renderHeader no longer takes a skills param: the list comes from the
  // kernel snapshot now, not from the extension-side probe.
  assert.match(statuslineSource, /function renderHeader\(width: number, commands: string\[\] = \[\], cwd\?: string\): string\[\] \{/);
  assert.match(statuslineSource, /cachedLines = renderHeader\(width, commandsCache, headerCwd\);/);
  assert.doesNotMatch(statuslineSource, /renderHeader\(width, skillsCache/);
});

test("Codex status fits the complete UA without changing live t/s or model status", async () => {
  const { renderBar } = await import("../plugin/pi-bar/index.ts");
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const segs = new Map([
    ["model", { id: "model", visible: true, text: "模型-long-name" }],
    ["context-usage", { id: "context-usage", visible: true, bar: 28 }],
    ["thinking", { id: "thinking", visible: true, text: "high" }],
    ["tps", { id: "tps", visible: true, text: "12 t/s" }],
  ]);
  const settings = { appearance: "codex", left: ["thinking", "context-usage"], right: ["model"] };
  const [row, ...extra] = renderBar(segs, settings, {}, 160);
  assert.deepEqual(extra, []);
  assert.equal(row.indexOf("12 t/s"), 1);
  assert.ok(row.endsWith(" "));
  const prefix = "12 t/s · 模型-long-name · 72% · high";
  assert.ok(row.startsWith(` ${prefix} · `));
  const ua = row.slice(prefix.length + 4).trim();
  assert.ok(ua);
  assert.doesNotMatch(row, /pi\/|[\uE0B0\uE0B4\uE0B6]|\x1b\[48/);
  assert.deepEqual(renderBar(segs, settings, {}, 0), []);
  assert.deepEqual(renderBar(segs, settings, {}, 1), []);
  segs.get("model").text = "模型👩‍💻e\u0301-very-long";
  const full = "12 t/s · 模型👩‍💻e\u0301-very-long · 72% · high";
  const combined = `${full} · ${ua}`;
  for (let width = 2; width <= 160; width++) {
    const rows = renderBar(segs, settings, {}, width);
    assert.equal(rows.length, width >= visibleWidth(combined) ? 1 : 2, `width ${width}`);
    const status = stripVTControlCharacters(rows[0]).trim();
    if (visibleWidth(combined) <= width) assert.equal(status, combined);
    else if (visibleWidth(full) <= width) assert.equal(status, full);
    else {
      assert.ok(status.endsWith("…"));
      assert.ok(full.startsWith(status.slice(0, -1)));
    }
    for (const row of rows) {
      assert.ok(visibleWidth(row) <= width, `width ${width}: ${row}`);
      assert.doesNotMatch(row, /[\r\n\t\uFFFD]|[\uD800-\uDFFF]/u);
    }
  }
  segs.get("context-usage").bar = undefined;
  assert.match(renderBar(segs, settings, {}, 160)[0], /context unknown/);
  assert.match(renderBar(segs, settings, {}, 45)[0], /context unknown/);
});

test("Codex editor preserves cursor marker, wrapping and completion rows", async () => {
  const { DashedBorderEditor } = await import("../plugin/pi-bar/index.ts");
  const { visibleWidth, CURSOR_MARKER } = await import("@earendil-works/pi-tui");
  const editor = new DashedBorderEditor({ terminal: { rows: 24 }, requestRender() {} }, { borderColor: s => s }, { matches: () => false });
  editor.appearance = "codex"; editor.focused = true;
  editor.setText("中文🚀\nsecond");
  editor.autocompleteState = "prefix";
  editor.autocompleteList = { render: () => ["candidate"] };
  const rows = editor.render(18);
  assert.ok(rows[1].startsWith("› ")); assert.ok(rows.join("").includes(CURSOR_MARKER));
  assert.ok(rows.at(-1).startsWith("  candidate"));
  assert.ok(rows.every(row => visibleWidth(row) <= 18));
  assert.doesNotMatch(rows.join(""), /[─╌]/);
  assert.equal(editor.getText(), "中文🚀\nsecond");
  editor.appearance = "classic";
  assert.match(editor.render(18)[0], /╌/);
});

test("Codex status drops the token count and preserves separator spacing when clipped", async (t) => {
	const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-pi-bar-width-"));
	t.after(() => fs.rmSync(agentDir, { recursive: true, force: true }));
	const originalDir = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	fs.writeFileSync(path.join(agentDir, "axum.json"), JSON.stringify({ userAgent: "codex_cli_rs/0.125.0" }));
	let renderBar;
	try { ({ renderBar } = await import(`../plugin/pi-bar/index.ts?width=${encodeURIComponent(agentDir)}`)); }
	finally {
		if (originalDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = originalDir;
	}
	const originalReader = globalThis[Symbol.for("axum.fast-service-tier.read")];
	globalThis[Symbol.for("axum.fast-service-tier.read")] = () => "off";
	t.after(() => {
		if (originalReader === undefined) delete globalThis[Symbol.for("axum.fast-service-tier.read")];
		else globalThis[Symbol.for("axum.fast-service-tier.read")] = originalReader;
	});
	const segs = new Map(Object.entries({
		balance: { text: "$104.53" }, model: { text: "gpt-6.2-sol" },
		"context-usage": { bar: 0 }, "context-tokens": { text: "0.0k/300k" },
		"git-branch": { text: "main" }, thinking: { text: "high" }, messages: { text: "#0" },
	}).map(([id, props]) => [id, { id, visible: true, ...props }]));
	const settings = { appearance: "codex", left: ["git-branch", "thinking", "context-tokens", "context-usage"], right: ["messages", "model", "user-agent"] };
	segs.set("user-agent", { id: "user-agent", visible: true, text: "duplicate UA" });
	const render = (width) => renderBar(segs, settings, { fg: (_color, text) => text }, width, {}).map(stripVTControlCharacters);
	const full = "— t/s · $104.53 · gpt-6.2-sol · 100% · main · high · #0";
	const secondRow = (width) => "codex_cli_rs".padEnd(width - "Off".length) + "Off";
	assert.deepEqual(render(full.length + 2), [` ${full} `, secondRow(full.length + 2)]);
	assert.deepEqual(render(full.length + 1), [full, secondRow(full.length + 1)]);
	assert.deepEqual(render(full.length), [full, secondRow(full.length)]);
	for (const width of [full.length - 1, 54, 30]) {
		assert.deepEqual(render(width), [full.slice(0, width - 1) + "…", secondRow(width)]);
	}
	const combined = `${full} · codex_cli_rs · Off`;
	assert.deepEqual(render(combined.length - 1), [` ${full} `, secondRow(combined.length - 1)]);
	assert.deepEqual(render(combined.length), [combined]);
	assert.deepEqual(render(combined.length + 1), [combined]);
	assert.deepEqual(render(combined.length + 2), [` ${combined} `]);
	segs.get("context-tokens").text = "12k/300k";
	assert.deepEqual(render(54), [full.slice(0, 53) + "…", secondRow(54)], "changing token usage cannot affect either row");
	assert.deepEqual(render(combined.length), [combined]);
	segs.get("balance").visible = false;
	assert.deepEqual(render(full.length + 2), [` ${full.replace("$104.53 · ", "")} `, secondRow(full.length + 2)]);
	const classic = renderBar(segs, { appearance: "classic", left: ["context-tokens"], right: [], barStyle: "coralline" }, { getFgAnsi: () => "" }, 64);
	assert.match(classic[0], /12k\/300k/);
});

test("Codex widget wraps and rejoins the UA through live status updates", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-pi-bar-widget-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "axum.json"), JSON.stringify({ userAgent: "codex_cli_rs/fixture" }));
  const previousDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = root;
  let install;
  try { ({ default: install } = await import(`../plugin/pi-bar/index.ts?widget=${encodeURIComponent(root)}`)); }
  finally {
    if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousDir;
  }
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const handlers = new Map(), events = new EventEmitter();
  install({ on: (name, fn) => handlers.set(name, fn), events, registerCommand() {}, getCommands: () => [] });
  let widget;
  const ctx = {
    hasUI: true, cwd: root, model: { id: "gpt-6.2-sol", provider: "fixture" }, thinkingLevel: "high",
    sessionManager: { getEntries: () => [], getBranch: () => [] },
    getContextUsage: () => ({ tokens: 0, contextWindow: 300000 }),
    ui: { setHeader() {}, setEditorComponent() {}, setFooter() {}, setWorkingMessage() {}, setWorkingIndicator() {},
      setWidget(_id, factory) { widget = factory?.({}, { fg: (_color, text) => text, getFgAnsi: () => "" }); },
    },
  };
  const render = (width) => widget.render(width).map(stripVTControlCharacters);
  try {
    await handlers.get("session_start")({}, ctx);
    for (const [id, text] of Object.entries({ tps: "12 t/s", balance: "$104.53", "git-branch": "main", messages: "#0" })) {
      events.emit("pi-bar:update", { id, text });
    }
    const status = "12 t/s · $104.53 · gpt-6.2-sol · 100% · main · high · #0";
    const ua = "codex_cli_rs";
    assert.deepEqual(render(80), [` ${status} · ${ua} `]);
    const width = 54;
    const idle = render(width);
    assert.deepEqual(idle, [status.slice(0, width - 1) + "…", ua]);
    events.emit("pi-bar:update", { id: "tps", text: "1234567.89 t/s" });
    const longer = status.replace("12 t/s", "1234567.89 t/s");
    const rows = render(width);
    assert.deepEqual(rows, [longer.slice(0, width - 1) + "…", ua]);
    assert.ok(rows.every(row => visibleWidth(row) <= width));
    const boundary = visibleWidth(`${status} · ${ua}`);
    assert.deepEqual(render(boundary), [` ${longer} `, ua]);
    events.emit("pi-bar:update", { id: "tps", text: "12 t/s" });
    assert.deepEqual(render(width), idle);
    assert.deepEqual(render(boundary), [`${status} · ${ua}`]);
    assert.deepEqual(render(80), [` ${status} · ${ua} `]);
  } finally {
    await handlers.get("session_shutdown")({}, ctx);
  }
  assert.equal(widget, undefined);
});

test("Codex Fast tier tracks the current model at the right edge of the UA row", async (t) => {
	const { visibleWidth, truncateToWidth } = await import("@earendil-works/pi-tui");
	const { readModelFastTier, saveProviderFastTier } = await import("../src/fast-service-tier.js");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-pi-bar-fast-"));
	const file = path.join(dir, "axum.json");
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	fs.writeFileSync(file, JSON.stringify({ userAgent: "codex_cli_rs/fixture" }));
	const previousDir = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = dir;
	let renderBar;
	try { ({ renderBar } = await import(`../plugin/pi-bar/index.ts?fast=${encodeURIComponent(dir)}`)); }
	finally {
		if (previousDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousDir;
	}
	const reader = Symbol.for("axum.fast-service-tier.read");
	const original = globalThis[reader];
	globalThis[reader] = (model) => readModelFastTier(model, file);
	t.after(() => {
		if (original === undefined) delete globalThis[reader]; else globalThis[reader] = original;
	});
	const settings = { appearance: "codex", left: ["thinking", "git-branch", "context-usage"], right: ["model"] };
	const model = { api: "openai-responses", provider: "local", id: "mock" };
	const segs = new Map([
		["model", { id: "model", visible: true, text: "模型-mock" }],
		["context-usage", { id: "context-usage", visible: true, bar: 28 }],
		["thinking", { id: "thinking", visible: true, text: "high" }],
		["git-branch", { id: "git-branch", visible: true, text: "main" }],
		["tps", { id: "tps", visible: true, text: "12 t/s" }],
		["balance", { id: "balance", visible: true, text: "$12.34" }],
	]);
	const colors = { muted: "90", success: "32", accent: "36" };
	const theme = { fg: (color, text) => `\x1b[${colors[color]}m${text}\x1b[39m` };
	const renderColored = (model, width = 160) => renderBar(segs, settings, theme, width, model);
	const render = (model, width) => renderColored(model, width).map(stripVTControlCharacters);
	const ua = "codex_cli_rs";
	const full = "12 t/s · $12.34 · 模型-mock · 72% · high · main";
	const baseline = render(undefined);
	assert.deepEqual(baseline, [` ${full} · ${ua} `]);
	for (const [tier, label, code] of [["off", "Off", "90"], ["fast", "Fast", "32"], ["ultrafast", "Ultrafast", "36"], ["off", "Off", "90"]]) {
		saveProviderFastTier(model.provider, [model.id], tier, { file });
		const styled = `\x1b[${code}m${label}\x1b[39m`;
		const combined = `${full} · ${ua} · ${styled}`;
		const boundary = visibleWidth(combined);
		assert.deepEqual(renderColored(model), [` ${combined} `]);
		assert.deepEqual(renderColored(model, boundary), [combined]);
		const fallback = ua.padEnd(boundary - 1 - label.length) + styled;
		assert.deepEqual(renderColored(model, boundary - 1), [` ${full} `, fallback]);
		assert.equal(visibleWidth(fallback), boundary - 1);
	}
	saveProviderFastTier(model.provider, [model.id], "ultrafast", { file });
	assert.deepEqual(render({ ...model, id: "other" }), [` ${full} · ${ua} · Off `]);
	assert.deepEqual(render(model), [` ${full} · ${ua} · Ultrafast `]);
	assert.deepEqual(render({ ...model, api: "anthropic-messages" }), baseline);
	const exactWidth = visibleWidth(full);
	assert.equal(visibleWidth(render(model, exactWidth)[0]), exactWidth);
	const belowExact = render(model, exactWidth - 1);
	assert.equal(belowExact[0], stripVTControlCharacters(truncateToWidth(full, exactWidth - 1, "…")));
	assert.equal(belowExact[0], render(undefined, exactWidth - 1)[0]);
	const narrow = render(model, 22);
	assert.equal(narrow.length, 2);
	assert.ok(narrow.every((row) => visibleWidth(row) <= 22));
	assert.equal(narrow[0], stripVTControlCharacters(truncateToWidth(full, 22, "…")));
	assert.equal(narrow[1], "codex_cli_rs Ultrafast");
	assert.deepEqual(render(model, 21), render(undefined, 21));
	segs.get("tps").text = "1234567890123456789 t/s";
	assert.match(render(model, 64)[0], /1234567890123456789 t\/s · \$12\.34/);
	segs.get("tps").text = "12 t/s";
	segs.delete("balance");
	assert.doesNotMatch(render(model)[0], /\$12\.34/);
	assert.match(render(model)[0], / · codex_cli_rs · Ultrafast $/);
	segs.get("thinking").visible = false;
	assert.deepEqual(render(model), [`${render(undefined)[0].trimEnd()} · Ultrafast `]);
	segs.get("thinking").visible = true;
	fs.writeFileSync(file, "{");
	assert.deepEqual(render(model), render(undefined));
});

test("idle Codex bar redraws after config writes and stops watching on shutdown", async (t) => {
	const { readModelFastTier, saveProviderFastTier } = await import("../src/fast-service-tier.js");
	const { tmpdir } = await import("node:os");
	const { setTimeout: delay } = await import("node:timers/promises");
	const root = fs.mkdtempSync(path.join(tmpdir(), "axum-fast-watch-"));
	const reader = Symbol.for("axum.fast-service-tier.read");
	const originalReader = globalThis[reader];
	const originalDir = process.env.PI_CODING_AGENT_DIR;
	t.after(() => {
		if (originalReader === undefined) delete globalThis[reader]; else globalThis[reader] = originalReader;
		if (originalDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = originalDir;
		fs.rmSync(root, { recursive: true, force: true });
	});
	for (const mode of ["directory present", "directory missing at startup"]) {
		await t.test(mode, async () => {
			const dir = path.join(root, mode);
			const file = path.join(dir, "axum.json");
			if (mode === "directory present") fs.mkdirSync(dir);
			process.env.PI_CODING_AGENT_DIR = dir;
			globalThis[reader] = (model) => readModelFastTier(model, file);
			const { default: install } = await import(`../plugin/pi-bar/index.ts?watch=${encodeURIComponent(dir)}`);
			const handlers = new Map();
			let row;
			let redraws = 0;
			install({ on: (name, fn) => handlers.set(name, fn), events: new EventEmitter(), registerCommand() {}, getCommands: () => [] });
			const model = { api: "openai-responses", provider: "fixture", id: "mock" };
			const ctx = {
				hasUI: true, cwd: root, model, thinkingLevel: "high",
				sessionManager: { getEntries: () => [], getBranch: () => [] },
				getContextUsage: () => ({ tokens: 10, contextWindow: 100 }),
				ui: { setHeader() {}, setEditorComponent() {}, setFooter() {}, setWorkingMessage() {},
					setWidget(_id, factory) {
						if (!factory) return;
						redraws += 1;
						row = factory({}, { fg: (_color, text) => text }).render(100)[0];
					},
				},
			};
			const write = (tier) => saveProviderFastTier(model.provider, [model.id], tier, { file });
			const hasLabel = (label) => row?.startsWith(" — t/s · ") && row.endsWith(` · ${label} `);
			const waitForLabel = async (label) => {
				const deadline = Date.now() + 3000;
				while (!hasLabel(label) && Date.now() < deadline) await delay(20);
				assert.ok(hasLabel(label), `expected ${label} in ${row}`);
			};
			await handlers.get("session_start")({}, ctx);
			try {
				assert.ok(hasLabel("Off"));
				write("fast");
				await waitForLabel("Fast");
				const replacement = path.join(dir, "next.json");
				saveProviderFastTier(model.provider, [model.id], "ultrafast", { file: replacement });
				fs.renameSync(replacement, file);
				await waitForLabel("Ultrafast");
				write("off");
				await waitForLabel("Off");
				const transportReader = Symbol.for("axum.provider-transport.read");
				const previousTransportReader = globalThis[transportReader];
				const modelsFile = path.join(dir, "models.json");
				const { readProviderTransport } = await import("../src/provider-config.js");
				globalThis[transportReader] = active => readProviderTransport(active, modelsFile);
				try {
					await handlers.get("session_start")({}, ctx);
					const models = { providers: { fixture: { api: model.api } } };
					fs.writeFileSync(modelsFile, JSON.stringify(models));
					await waitForLabel("Stream");
					models.providers.fixture.transport = "websocket";
					fs.writeFileSync(replacement, JSON.stringify(models));
					fs.renameSync(replacement, modelsFile);
					await waitForLabel("WebSocket");
				} finally {
					if (previousTransportReader === undefined) delete globalThis[transportReader];
					else globalThis[transportReader] = previousTransportReader;
				}
			} finally {
				await handlers.get("session_shutdown")({}, ctx);
			}
			const before = redraws;
			write("fast");
			await delay(350);
			assert.equal(redraws, before);
		});
	}
});

test("transport labels are complete, unprefixed and leave unsupported providers unchanged", async t => {
  const reader = Symbol.for("axum.provider-transport.read");
  const previous = globalThis[reader];
  t.after(() => { if (previous === undefined) delete globalThis[reader]; else globalThis[reader] = previous; });
  globalThis[reader] = model => model.api === "openai-responses" ? model.transport : undefined;
  const { renderBar } = await import("../plugin/pi-bar/index.ts");
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const model = { api: "openai-responses", transport: "websocket" };
  const theme = { fg: (_color, text) => text, getFgAnsi: () => "" };
  const settings = { appearance: "codex", left: ["context-usage"], right: ["model"], barStyle: "coralline" };
  const segments = new Map([["model", { id: "model", visible: true, text: "fixture-model" }]]);
  for (const appearance of ["codex", "classic"]) {
    const draw = (width, active = model) => renderBar(segments, { ...settings, appearance }, theme, width, active).map(stripVTControlCharacters);
    for (const width of [52, 118, 172]) {
      const rows = draw(width);
      assert.ok(rows.every(row => visibleWidth(row) <= width));
      assert.equal(rows.join("\n").match(/\bWebSocket\b/g)?.length, 1);
      assert.doesNotMatch(rows.join("\n"), /(?:transport|protocol|mode):/i);
      assert.match(rows.join("\n"), /fixture-model/);
      assert.match(draw(width, { ...model, transport: "sse" }).join("\n"), /\bStream\b/);
      assert.doesNotMatch(draw(width, { ...model, api: "anthropic-messages" }).join("\n"), /WebSocket|Stream/);
      if (appearance === "classic") assert.equal(rows.length, 1);
      if (appearance === "codex" && width === 172) assert.match(rows[0], /METRICS:/);
    }
    assert.doesNotMatch(draw(4).join("\n"), /WebS|cket/);
  }
});

test("pi-bar probes any provider but only trusts the Sub2API schema", () => {
	const balanceBlock = statuslineSource.match(/function emitBalance[\s\S]*?\n\t}/)?.[0] ?? "";
	assert.match(balanceBlock, /settings\.appearance !== "codex"/);
	assert.match(balanceBlock, /balanceProviderAllowed\(providerId\)/);
	// Auto mode: an empty provider list probes everything, so a new user needs no setup.
	assert.match(statuslineSource, /if \(settings\.balanceProviders\.length === 0\) return true;/);
	assert.match(balanceBlock, /getApiKeyForProvider/);
	assert.match(balanceBlock, /probeSub2ApiBalance\(\{ baseUrl, apiKey \}\)/);
	assert.doesNotMatch(balanceBlock, /console\./);
	assert.match(statuslineSource, /balanceProviders: \[\]/);
	assert.match(statuslineSource, /filter\(\(x\) => x !== "tps" && x !== "balance"\)/);
});

test("balance drains live: turn_end forces a fresh probe and working turns poll", () => {
  // turn_end must bypass the 60s success TTL, or the pill replays the stale
  // balance after a consuming turn.
  assert.match(statuslineSource, /pi\.on\("turn_end", async \(_event, ctx\) => \{[\s\S]*?emitBalance\(ctx, \{ force: true \}\)/);
  // While the agent works the usage endpoint is polled so consumption shows
  // mid-turn; the timer lives exactly between agent_start and agent_settled.
  assert.match(statuslineSource, /const BALANCE_POLL_INTERVAL_MS = 5000;/);
  assert.match(statuslineSource, /let balancePollTimer: ReturnType<typeof setInterval> \| undefined/);
  assert.match(statuslineSource, /pi\.on\("agent_start", async \(_event, ctx\) => \{[\s\S]*?startBalancePolling\(ctx\)/);
  assert.match(statuslineSource, /pi\.on\("agent_settled", async \(_event, ctx\) => \{[\s\S]*?stopBalancePolling\(\)/);
  assert.match(statuslineSource, /pi\.on\("session_shutdown", async \(_event, ctx\) => \{[\s\S]*?stopBalancePolling\(\)/);
  // The forced path rides on the cache's force option, keeping inflight dedupe.
  assert.match(statuslineSource, /\{ force: options\.force, retryFailed: options\.retryFailed \}/);
});

test("stale runtime failures degrade the bar instead of crashing the process", () => {
	const stale = new Error("This extension ctx is stale after session replacement or reload. Do not use a captured pi or command ctx.");
	assert.equal(isStaleRuntimeError(stale), true);
	assert.equal(isStaleRuntimeError(new Error("network down")), false);

	let staleHits = 0;
	const guarded = createStaleSafeEmit(() => { throw stale; }, () => { staleHits += 1; });
	assert.equal(guarded({ id: "balance", text: undefined }), false);
	assert.equal(staleHits, 1);

	const unexpected = createStaleSafeEmit(() => { throw new Error("boom"); }, () => {});
	assert.throws(() => unexpected({ id: "balance" }), /boom/);
});

test("bar segment updates all pass through the stale-runtime guard", () => {
	const balanceBlock = statuslineSource.match(/async function emitBalance[\s\S]*?\n\t}/)?.[0] ?? "";
	assert.match(balanceBlock, /emitBarUpdate\(/);
	assert.doesNotMatch(balanceBlock, /pi\.events\.emit/);
	// The pending no-model retry is cancelled with the poll so it cannot fire
	// into a replaced session.
	assert.match(statuslineSource, /let balanceRetryTimer: ReturnType<typeof setTimeout> \| undefined/);
	assert.match(statuslineSource, /clearTimeout\(balanceRetryTimer\)/);
});

test("/balance reports unavailable probes and marks a retained balance", async (t) => {
	const mod = await import("../plugin/pi-bar/index.ts");
	const commands = new Map();
	const fakePi = {
		on: () => {},
		events: { emit: () => {}, on: () => () => {} },
		tools: { register: () => {} },
		registerCommand: (name, spec) => commands.set(name, spec),
	};
	mod.default(fakePi);
	const notifications = [];
	const ctx = {
		hasUI: true,
		model: { provider: "demo", baseUrl: "https://127.0.0.1:1/v1" },
		modelRegistry: {
			getProvider: () => ({ baseUrl: "https://127.0.0.1:1/v1" }),
			getApiKeyForProvider: async () => "sk-demo",
		},
		sessionManager: { getBranch: () => [] },
		getContextUsage: () => ({ tokens: 0, contextWindow: 100 }),
		ui: { notify: (message, level) => notifications.push({ message, level }) },
	};
	t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ mode: "unrestricted", balance: 3.5 }), { status: 200 }));
	await commands.get("balance").handler("", ctx);
	assert.match(notifications.pop().message, /余额 \$3.50/);
	t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
	await commands.get("balance").handler("", ctx);
	assert.match(notifications.pop().message, /~\$3.50.*未刷新/);
	t.mock.method(globalThis, "fetch", async () => new Response("", { status: 401 }));
	await commands.get("balance").handler("", ctx);
	assert.equal(notifications.length, 1);
	assert.match(notifications[0].message, /余额不可用/);
	assert.match(notifications[0].message, /provider=demo/);
	ctx.model = { provider: "newapi", baseUrl: "https://example.com/v1" };
	t.mock.method(globalThis, "fetch", async (url) => url.endsWith("/v1/usage")
		? new Response("", { status: 404 })
		: new Response(JSON.stringify({ code: true, data: { object: "token_usage", total_available: 1750000 } })));
	await commands.get("balance").handler("", ctx);
	assert.match(notifications.pop().message, /余额 \$3\.50（newapi）/);
	t.mock.method(globalThis, "fetch", async (url) => new Response(JSON.stringify(url.endsWith("/subscription")
		? { object: "billing_subscription", hard_limit_usd: 100000000, soft_limit_usd: 100000000, system_hard_limit_usd: 100000000 } : {})));
	await commands.get("balance").handler("", ctx);
	assert.match(notifications.pop().message, /令牌额度 ∞（newapi）/);

});


test("throughput shows only t/s from request usage and isolates tools", async (t) => {
  const { default: install } = await import("../plugin/pi-bar/index.ts");
  const handlers = new Map(), labels = [];
  install({ on: (name, fn) => handlers.set(name, fn), registerCommand() {},
    events: { on() {}, emit: (_name, value) => { if (value.id === "tps") labels.push(value.text); } } });
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const ctx = { hasUI: false, getContextUsage: () => undefined };
  const call = (name, message = {}) => handlers.get(name)({ message }, ctx);
  const delta = (type, text) => handlers.get("message_update")({ assistantMessageEvent: { type, delta: text } }, ctx);
  await call("turn_start");
  assert.equal(labels.at(-1), "— t/s");
  await call("message_start", { role: "assistant" });
  await delta("text_delta", "中😀"); now += 250;
  await delta("toolcall_delta", "ab");
  assert.equal(labels.at(-1), "— t/s");
  now = 11000;
  await call("message_end", { role: "assistant", timestamp: 1000, usage: { output: 100, reasoning: 80 }, stopReason: "toolUse" });
  assert.equal(labels.at(-1), "10.0 t/s");
  now += 30000;
  await call("message_end", { role: "toolResult" });
  await call("agent_settled");
  assert.equal(labels.at(-1), "10.0 t/s");
	await call("turn_start");
	await call("message_start", { role: "assistant" });
	await delta("thinking_delta", "abcd"); now += 250;
	await delta("text_delta", "abcd");
	// A new request starts from the unknown state: the previous request's rate
	// must not be shown as the current one.
	assert.equal(labels.at(-1), "— t/s");
  now = 51000;
  await call("message_end", { role: "assistant", timestamp: 41000, usage: { output: 200 }, stopReason: "stop" });
  assert.equal(labels.at(-1), `${(200 / ((now - 41000) / 1000)).toFixed(1)} t/s`);
  for (const message of [{ usage: { output: 0 } }, { usage: { output: 100 }, stopReason: "error" }, { usage: { output: 100 }, stopReason: "aborted" }]) {
    await call("message_end", { role: "assistant", timestamp: 1000, ...message });
    assert.equal(labels.at(-1), "— t/s");
  }
});

test("t/s refreshes during generation from provider usage samples", async (t) => {
	const { default: install } = await import("../plugin/pi-bar/index.ts");
	const handlers = new Map(), labels = [];
	install({ on: (name, fn) => handlers.set(name, fn), registerCommand() {},
		events: { on() {}, emit: (_name, value) => { if (value.id === "tps") labels.push(value.text); } } });
	let now = 1000;
	t.mock.method(Date, "now", () => now);
	const ctx = { hasUI: false, getContextUsage: () => undefined };
	const call = (name, message = {}) => handlers.get(name)({ message }, ctx);
	const update = (output) => handlers.get("message_update")({ message: { role: "assistant", usage: { output } } }, ctx);

	await call("turn_start");
	await call("message_start", { role: "assistant" });
	assert.equal(labels.at(-1), "— t/s");

	// First sample only: a single point cannot describe a rate yet.
	await update(0);
	assert.equal(labels.at(-1), "— t/s");

	// Inside the 1s throttle: the readout must not refresh.
	now += 500;
	await update(40);
	assert.equal(labels.at(-1), "— t/s");

	// Second sample: 40 output tokens in one second.
	now += 500;
	await update(40);
	assert.equal(labels.at(-1), "40.0 t/s");

	// Window average over the samples collected so far.
	now += 1000;
	await update(80);
	assert.equal(labels.at(-1), "40.0 t/s");

	// No growth for longer than the window: the readout falls back to unknown
	// instead of decaying into a fake rate.
	now += 10000;
	await update(80);
	assert.equal(labels.at(-1), "— t/s");

	// The finished request reports the authoritative average speed.
	now += 1000;
	await call("message_end", { role: "assistant", timestamp: 1000, usage: { output: 200 }, stopReason: "stop" });
	assert.equal(labels.at(-1), `${(200 / ((now - 1000) / 1000)).toFixed(1)} t/s`);

	// The next request starts from unknown again: no rate carries over.
	await call("message_start", { role: "assistant" });
	assert.equal(labels.at(-1), "— t/s");
});

test("t/s stays unknown when the provider reports no streaming usage", async (t) => {
	const { default: install } = await import("../plugin/pi-bar/index.ts");
	const handlers = new Map(), labels = [];
	install({ on: (name, fn) => handlers.set(name, fn), registerCommand() {},
		events: { on() {}, emit: (_name, value) => { if (value.id === "tps") labels.push(value.text); } } });
	let now = 1000;
	t.mock.method(Date, "now", () => now);
	const ctx = { hasUI: false, getContextUsage: () => undefined };
	const call = (name, message = {}) => handlers.get(name)({ message }, ctx);
	const update = (output) => handlers.get("message_update")({ message: { role: "assistant", usage: { output } } }, ctx);

	await call("message_start", { role: "assistant" });
	for (let i = 0; i < 5; i++) {
		now += 1000;
		await update(0);
	}
	assert.equal(labels.at(-1), "— t/s", "no output growth must not invent a rate");

	// The provider reports the real output only at the end of the request.
	await call("message_end", { role: "assistant", timestamp: 1000, usage: { output: 120 }, stopReason: "stop" });
	assert.equal(labels.at(-1), `${(120 / ((now - 1000) / 1000)).toFixed(1)} t/s`);
});


function thinkingBarFixture() {
  const parts = ["sessionThinkingLevel", "emitThinking", "flushIfDirty"].map(name => {
    const match = statuslineSource.match(new RegExp(`function ${name}[^]*?\\n\\t}`));
    assert.ok(match, `missing runtime function ${name}`);
    return match[0];
  });
  const listener = statuslineSource.match(/pi\.events\.on\("pi-companion:thinking-changed"[^]*?\n\t}\);/);
  assert.ok(listener, "missing live thinking listener");
  const updates = [];
  const bus = new EventEmitter();
  let level = "high";
  let renders = 0;
  const ctx = { model: { provider: "alpha", id: "test-model" }, thinkingLevel: "medium",
    sessionManager: { getBranch: () => [{ type: "thinking_level_change", thinkingLevel: "low" }] } };
  const sandbox = { pi: { events: bus, getThinkingLevel: () => level }, currentCtx: ctx, dirty: false,
    emitBarUpdate: (value) => { updates.push(value); sandbox.dirty = true; },
    refresh: () => { renders++; sandbox.dirty = false; },
  };
  vm.runInNewContext(stripTypeScriptTypes(parts.join("\n") + "\n" + listener[0]), sandbox);
  return { sandbox, updates, ctx, bus, setLevel: value => { level = value; }, renders: () => renders };
}

test("thinking pill prioritizes live SDK state and retains old context/history fallbacks", () => {
  const f = thinkingBarFixture();
  f.sandbox.emitThinking(f.ctx);
  assert.equal(f.updates.at(-1).text, "high", "current runtime beats stale context and history");
  f.setLevel("off");
  f.sandbox.emitThinking(f.ctx, "max");
  assert.equal(f.updates.at(-1).text, "off", "SDK effective value beats announced request value");
  delete f.sandbox.pi.getThinkingLevel;
  f.sandbox.emitThinking(f.ctx, "xhigh");
  assert.equal(f.updates.at(-1).text, "xhigh");
  f.sandbox.emitThinking(f.ctx);
  assert.equal(f.updates.at(-1).text, "medium");
  delete f.ctx.thinkingLevel;
  f.sandbox.emitThinking(f.ctx);
  assert.equal(f.updates.at(-1).text, "low");
  f.ctx.sessionManager.getBranch = () => [];
  f.sandbox.emitThinking(f.ctx);
  assert.equal(f.updates.at(-1).text, "off");
});

test("live thinking signal synchronously refreshes only the current model and provider", () => {
  const f = thinkingBarFixture();
  const event = { provider: "alpha", model: "test-model", level: "max" };
  f.setLevel("xhigh");
  f.bus.emit("pi-companion:thinking-changed", event);
  assert.equal(f.updates.at(-1).text, "xhigh");
  assert.equal(f.renders(), 1, "redraw completes inside emit, without a new turn");
  f.bus.emit("pi-companion:thinking-changed", { ...event, provider: "beta" });
  f.bus.emit("pi-companion:thinking-changed", { ...event, model: "other-model" });
  assert.equal(f.updates.length, 1);
  assert.equal(f.renders(), 1);
  f.sandbox.currentCtx = undefined;
  f.bus.emit("pi-companion:thinking-changed", event);
  assert.equal(f.renders(), 1, "shutdown cannot redraw stale state");
});

test("stream bursts bound context work, coalesce widgets and keep boundary updates", async (t) => {
  const { default: install } = await import("../plugin/pi-bar/index.ts");
  const handlers = new Map(), events = new EventEmitter();
  install({ on: (name, fn) => handlers.set(name, fn), registerCommand() {}, events });
  let now = 1000, reads = 0, tokens = 0, widgets = 0;
  t.mock.method(Date, "now", () => now);
  const ctx = { hasUI: false, cwd: process.cwd(), model: { provider: "fixture", id: "fixture" },
    sessionManager: { getEntries: () => [], getBranch: () => [] },
    getContextUsage: () => { reads++; return { tokens: ++tokens, contextWindow: 100 }; },
    ui: { setWidget: () => widgets++ } };
  await handlers.get("session_start")({}, ctx);
  ctx.hasUI = true; reads = widgets = 0;
  const update = () => handlers.get("message_update")({ message: { role: "assistant", usage: { output: 100 } } }, ctx);
  await Promise.all(Array.from({ length: 100 }, update));
  assert.equal(reads, 1, "100 deltas in one burst compute context once");
  assert.equal(widgets, 1, "two changed context segments share one widget refresh");
  now = 1249; await update(); assert.equal(reads, 1);
  now = 1250; await update(); assert.equal(reads, 2);
  now = 1251;
  await handlers.get("message_end")({ message: { role: "assistant", timestamp: 1000, usage: { output: 100 } } }, ctx);
  assert.equal(reads, 3, "final context bypasses stream throttling");
  assert.equal(widgets, 3, "final context and throughput share one refresh");
  await handlers.get("message_start")({ message: { role: "assistant" } }, ctx);
  await update(); assert.equal(reads, 4, "a new request samples immediately");
  const beforeSwitch = widgets;
  await handlers.get("model_select")({}, ctx);
  assert.equal(reads, 5);
  assert.equal(widgets, beforeSwitch + 1, "model switch redraws without a new turn");
  const beforeStale = widgets;
  ctx.ui.setWidget = () => { throw new Error("This extension ctx is stale after session replacement or reload."); };
  events.emit("pi-bar:update", { id: "stale-test", text: "changed" });
  await Promise.resolve();
  ctx.ui.setWidget = () => widgets++;
  events.emit("pi-bar:update", { id: "stale-test", text: "retired" });
  await Promise.resolve();
  assert.equal(widgets, beforeStale, "a stale queued refresh retires the captured runtime");
  ctx.hasUI = false;
  await handlers.get("session_shutdown")({}, ctx);
  assert.equal(widgets, beforeStale, "pending flush cannot redraw a closed session");
});


test("context percentage follows every streaming delta without rescanning history", async (t) => {
  const { default: install } = await import("../plugin/pi-bar/index.ts");
  const handlers = new Map(), updates = [];
  install({ on: (name, fn) => handlers.set(name, fn), registerCommand() {},
    events: { on() {}, emit: (_name, value) => updates.push(value) } });
  let now = 1000, reads = 0, tokens = 20;
  t.mock.method(Date, "now", () => now);
  const ctx = { hasUI: false, getContextUsage: () => { reads++; return { tokens, contextWindow: 100 }; } };
  const call = (name, message = {}) => handlers.get(name)({ message }, ctx);
  const pct = () => updates.filter((value) => value.id === "context-usage").at(-1).suffix;
  const update = (type, usage = {}) => handlers.get("message_update")({ message: { role: "assistant", usage }, assistantMessageEvent: { type, delta: "abcd" } }, ctx);
  await call("message_start", { role: "assistant" });
  for (const [type, expected] of [["text_delta", "21%"], ["thinking_delta", "22%"], ["toolcall_delta", "23%"]]) {
    await update(type); assert.equal(pct(), expected); now++;
  }
  assert.equal(reads, 1, "each delta updates the percentage while history reads stay throttled");
  await update("text_delta", { input: 30, cacheRead: 10, cacheWrite: 5, output: 5, totalTokens: 50 });
  assert.equal(pct(), "50%", "provider totals replace the estimate without counting history twice");
  await update("text_delta", { output: 10 });
  assert.equal(pct(), "30%", "output-only usage keeps the history baseline");
  tokens = 50;
  await call("message_end", { role: "assistant", timestamp: now, usage: { output: 10 } });
  assert.equal(pct(), "50%", "final SDK usage replaces streaming estimates");
  await call("message_start", { role: "assistant" });
  await update("text_delta"); assert.equal(pct(), "51%", "new requests cannot reuse old streamed text");
});


test("UA labels stop at the first slash and keep complete graphemes at both layout boundaries", async () => {
  const { visibleWidth, truncateToWidth } = await import("@earendil-works/pi-tui");
  const shortSource = statuslineSource.match(/function uaShortLabel[\s\S]*?\n}/)?.[0];
  const renderSource = statuslineSource.match(/function renderCodexBar[\s\S]*?\n}/)?.[0];
  assert.ok(shortSource && renderSource);
  let ua = "";
  const sandbox = { getUserAgent: () => ua, visibleWidth, truncateToWidth };
  const render = vm.runInNewContext(stripTypeScriptTypes(`${shortSource}\n${renderSource}\n(segs, settings, width, fast) => renderCodexBar(segs, settings, width, { fast });`), sandbox);
  for (const [value, label] of [["codex_cli_rs/0.125.0 (Linux)", "codex_cli_rs"], ["agent/v1/extra", "agent"], ["custom-client-with-long-name (Linux x64)", "custom-client-with-long-name (Linux x64)"], ["模型🚀", "模型🚀"], ["", ""]]) {
    ua = value;
    const combined = label ? `— t/s · ${label}` : "— t/s";
    const rows = render(new Map(), { left: [], right: [] }, 100);
    assert.deepEqual(Array.from(rows), [` ${combined} `]);
    assert.ok(!rows.join("\n").includes("/0.125.0"));
    const narrow = render(new Map(), { left: [], right: [] }, 20);
    assert.deepEqual(Array.from(narrow, stripVTControlCharacters), visibleWidth(combined) + 2 <= 20 ? [` ${combined} `] : visibleWidth(combined) <= 20 ? [combined] : [" — t/s ", stripVTControlCharacters(truncateToWidth(label, 20, "…"))]);
    assert.ok(narrow.every((row) => visibleWidth(row) <= 20));
  }

  const settings = { left: [], right: [] };
  const tier = "\x1b[36mUltrafast\x1b[39m";
  ua = "codex_cli_rs/fixture";
  assert.equal(render(new Map(), settings, 22, tier)[1], "codex_cli_rs " + tier);
  assert.deepEqual(Array.from(render(new Map(), settings, 21, tier)), [" — t/s ", "codex_cli_rs"]);
  assert.deepEqual(render(new Map(), settings, 8, tier), render(new Map(), settings, 8));
  ua = "模型🚀";
  assert.equal(render(new Map(), settings, 16, tier)[1], "模型🚀 " + tier);
  ua = "";
  assert.deepEqual(Array.from(render(new Map(), settings, 10, tier)), [" — t/s ", " " + tier]);
  assert.deepEqual(Array.from(render(new Map(), settings, 17, tier)), ["— t/s · " + tier]);
});

test("wide Codex status aligns metric columns and keeps balance distinct from cost", async () => {
  const { renderBar } = await import("../plugin/pi-bar/index.ts");
  const { visibleWidth } = await import("@earendil-works/pi-tui");
  const segs = new Map(Object.entries({
    model: { text: "模型-long-name" }, thinking: { text: "high" }, messages: { text: "#1" },
    "git-branch": { text: "main" }, "context-usage": { bar: 28 },
    "context-tokens": { text: "56k/200k" }, tps: { text: "12 t/s" },
    balance: { text: "$71.71" }, "session-cost": { text: "$0.05" },
  }).map(([id, segment]) => [id, { id, visible: true, ...segment }]));
  const settings = { appearance: "codex", left: ["git-branch", "thinking", "context-usage", "context-tokens"], right: ["messages", "model"] };
  const draw = width => renderBar(segs, settings, {}, width);
  const rows = draw(200);
  assert.equal(rows.length, 2);
  const [header, values] = rows.map(stripVTControlCharacters);
  assert.match(header, /^ PROJECT: .*  BRANCH: main  TURN: #1  MODEL: 模型-long-name  PRIORITY: high  SPEED: — +METRICS:/);
  assert.match(rows[0], /\x1b\[38;2;[0-9;]+mMODEL:\x1b\[39m/);
  assert.match(values, /^ BALANCE: \$71\.71 /);
  assert.doesNotMatch(rows.join("\n"), /56k\/200k/);
  for (const [label, value] of [["TOKEN RATE:", "12 t/s"], ["TOTAL COST:", "$0.05"], ["CONTEXT LEFT:", "72%"]]) {
    const start = visibleWidth(header.slice(0, header.indexOf(label)));
    assert.equal(values.indexOf(value), start + Math.floor((label.length - value.length) / 2));
  }
  const expectedPanelAt = 161;
  assert.match(draw(expectedPanelAt)[0], /METRICS:/);
  assert.doesNotMatch(draw(expectedPanelAt - 1)[0], /METRICS:/);
  segs.get("model").text = "模型".repeat(90);
  const fallback = draw(200);
  assert.equal(fallback.length, 2);
  assert.doesNotMatch(fallback[0], /METRICS:/);
  assert.ok(fallback.every(row => visibleWidth(row) <= 200));
});
