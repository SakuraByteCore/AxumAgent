/**
 * pi-bar
 *
 * High-performance powerline-style status bar for pi-coding-agent, merged
 * with the sakura cyberdeck startup header (formerly pi-header). Single-file,
 * zero native deps, inline settings (no external settings pkg). Segment
 * producers are bundled; no external usage provider is required.
 *
 * The extension registers two independent UI surfaces from one entry point:
 *  - ctx.ui.setHeader(): the sakura cyberdeck ASCII header with cwd /
 *    command cards, shown once per session start and cached by width.
 *  - ctx.ui.setWidget("pi-bar"): the live coralline status bar driven by
 *    the pi-bar:update / pi-bar:register-segment event contract.
 *  - ctx.ui.setEditorComponent(): the dashed-rule editor; classic mode
 *    embeds t/s into the input box's top-left border and the UA label into its
 *    bottom-right border, while Codex mode renders a borderless editor.
 *
 * In Codex mode, wide terminals align metric values below their headings.
 * The compact layout moves UA and Fast to a second row only when needed.
 * Status bar stylistic notes:
 *  - "coralline" barStyle renders each segment as a rounded pill: a dark
 *    role-color background block sealed by rounded caps (U+E0B6 /
 *    U+E0B4), with the segment's own bright semantic color as the text.
 *   Pills are separated by a clean single space (no powerline triangle),
 *   so each chip reads as its own self-contained block against the
 *   terminal base, and the dark ground + bright ink pairs stay readable.
 * - Context usage renders as a threshold gauge: green below 50%, yellow
 *   50-75%, red above 75%, using the U+25B0 / U+25B1 glyphs.
 *
 * Hot-path design:
 *  - Segment updates only mark a dirty flag; the TUI pulls via render().
 *  - Segment equality is a single struct-compare short-circuit; identical
 *    updates are dropped without touching the widget.
 *  - Rendering builds left/right segment arrays by id (no Map iteration),
 *    uses precomputed glyph tables, and joins in one pass.
 *  - No per-render allocations on the steady state: the dirty flag is the
 *    only write, and render reads live state directly.
 */

import type { ContextUsage } from "@earendil-works/pi-coding-agent";
import type { Usage } from "@earendil-works/pi-ai";

type ExtensionAPI = any;
type ExtensionContext = any;
type KeybindingsManager = any;
type Theme = any;
type ThemeColor = any;
type Component = any;
type EditorTheme = any;
type TUI = any;

type CustomEditorCtor = new (tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, options?: unknown) => any;

const { CustomEditor: RuntimeCustomEditor = class {}, VERSION: PI_VERSION = "0.0.0" } = await import("@earendil-works/pi-coding-agent").catch(() => ({})) as { CustomEditor?: CustomEditorCtor; VERSION?: string };
const piTui = await import("@earendil-works/pi-tui").catch(() => ({})) as {
  truncateToWidth?: (text: string, width: number, ellipsis?: string) => string;
  visibleWidth?: (text: string) => number;
  matchesKey?: (data: string, keyId: string) => boolean;
};
const visibleWidth = piTui.visibleWidth ?? displayWidth;
const truncateToWidth = piTui.truncateToWidth ?? truncateDisplayToWidth;
const matchesKey = piTui.matchesKey ?? ((_data: string, _keyId: string) => false);
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { watch } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { globalPromptHistoryPath, loadPromptHistory, MAX_PROMPT_HISTORY_ENTRIES, promptHistoryPath, rewritePromptHistory } from "./prompt-history.ts";
import { displayWidth, takeDisplayTail, truncateDisplayToWidth } from "./display-width.ts";
import { BalanceCache, probeSub2ApiBalance } from "./sub2api-balance.ts";
import { createStaleSafeEmit, isStaleRuntimeError } from "./runtime-safety.ts";
// User-Agent: read the shared axum config file directly instead of importing
// do not import axum-internal modules here (this file is synced into the Pi
// cache where ../../src/provider-config.js does not exist). When the env var
// is unset, fall back to the pi formula so the border tag always has a value.
// The config file (~/.pi/agent/axum.json, written by /ua and axum web) is the
// live source of truth; AXUM_USER_AGENT is only its spawn-time snapshot. The
// file is re-checked per call via an mtime-keyed cache, so render() stays
// allocation-free in the steady state while /ua switches sync immediately.
const agentDir = process.env.PI_CODING_AGENT_DIR
	? process.env.PI_CODING_AGENT_DIR.replace(/^~/, homedir())
	: join(homedir(), ".pi", "agent");
const userAgentConfigPath = join(agentDir, "axum.json");
let cachedUserAgent: string | undefined;
let cachedUserAgentMtime = -1;

function readConfiguredUserAgent(): string | undefined {
	try {
		const config = JSON.parse(readFileSync(userAgentConfigPath, "utf8")) as { userAgent?: unknown };
		return typeof config.userAgent === "string" && config.userAgent.trim() ? config.userAgent : undefined;
	} catch {
		// Missing or unreadable config falls through to the env snapshot below;
		// /ua and provider-config create the file on first write.
		return undefined;
	}
}

function getUserAgent(): string {
	let mtime = -1;
	try {
		mtime = statSync(userAgentConfigPath).mtimeMs;
	} catch {
		// No config file yet: the cache key stays at -1 until /ua creates one.
	}
	if (cachedUserAgent === undefined || mtime !== cachedUserAgentMtime) {
		cachedUserAgentMtime = mtime;
		const custom = readConfiguredUserAgent() ?? process.env.AXUM_USER_AGENT;
		const runtime = process.versions.bun ? `bun/${process.versions.bun}` : `node/${process.version}`;
		cachedUserAgent = custom || `pi/${PI_VERSION} (${process.platform}; ${runtime}; ${process.arch})`;
	}
	return cachedUserAgent;
}

// Display only the prefix before the first slash; otherwise keep all text.
// The actual request header continues to use the full configured UA.
function uaShortLabel(ua: string): string {
	const slash = ua.indexOf("/");
	return slash >= 0 ? ua.slice(0, slash) : ua;
}

// ---------------------------------------------------------------------------
// Header (merged from pi-header): sakura cyberdeck startup header + dashed
// border editor. Renders an ASCII header with cwd / command cards once
// module-local to the extension entry; the header factory is built per
// session_start and reused across render() calls.
// ---------------------------------------------------------------------------

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";

type RGB = readonly [number, number, number];

function rgb([r, g, b]: RGB, text: string, bold = false): string {
  return `${bold ? BOLD : ""}\x1b[38;2;${r};${g};${b}m${text}${RESET}`;
}

function gradient(text: string, from: RGB, to: RGB, bold = false): string {
  const chars = [...text];
  const span = Math.max(1, chars.length - 1);
  return chars.map((char, index) => {
    if (char === " ") return char;
    const t = index / span;
    const color: RGB = [
      Math.round(from[0] + (to[0] - from[0]) * t),
      Math.round(from[1] + (to[1] - from[1]) * t),
      Math.round(from[2] + (to[2] - from[2]) * t),
    ];
    return rgb(color, char, bold);
  }).join("");
}

/** Truecolor macaron stops shared with the SAKURA CYBERDECK palette. */
const SAKURA_STOPS: readonly RGB[] = [
  [242, 167, 198], // sakura pink  #F2A7C6
  [252, 201, 185], // sakura-iro   #FCC9B9
  [239, 195, 230], // petal        #EFC3E6
  [199, 184, 245], // lavender     #C7B8F5
  [159, 211, 242], // sky macaron  #9FD3F2
];

function mix(a: RGB, b: RGB, t: number): RGB {
  const u = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

function sampleStops(position: number): RGB {
  const p = Math.max(0, Math.min(1, position));
  const scaled = p * (SAKURA_STOPS.length - 1);
  const i = Math.min(SAKURA_STOPS.length - 2, Math.floor(scaled));
  const from = SAKURA_STOPS[i] ?? SAKURA_STOPS[0];
  const to = SAKURA_STOPS[i + 1] ?? from;
  return mix(from, to, scaled - i);
}

function headerRgbFg(color: RGB, text: string, bold = false): string {
  const open = bold ? BOLD : "";
  const close = bold ? "\x1b[22m\x1b[39m" : "\x1b[39m";
  return `${open}\x1b[38;2;${color[0]};${color[1]};${color[2]}m${text}${close}`;
}

/**
 * Symmetric sakura gradient like the cyberdeck tool frames:
 * mirrored so both corners share sakura, the macaron spectrum through the middle.
 */
function frameGradient(text: string): string {
  const chars = [...text];
  if (chars.length === 0) return text;
  const span = Math.max(1, chars.length - 1);
  return `${chars
    .map((char, index) => {
      if (char === " " || char === RESET) return char;
      const pos = index / span;
      const mirrored = pos <= 0.5 ? pos * 2 : (1 - pos) * 2;
      const color = sampleStops(mirrored);
      return `\x1b[38;2;${color[0]};${color[1]};${color[2]}m${char}\x1b[39m`;
    })
    .join("")}${RESET}`;
}

/** Strip CSI/SCS escape sequences so measurable width tracks only visible glyphs. */
function headerVisibleWidth(text: string): number {
  // Only single-width glyphs are emitted by cyberdeck content; one text-codepoint == one cell.
  return displayWidth(text);
}

function truncateLine(text: string, width: number): string {
  return truncateDisplayToWidth(text, width);
}

/** Top border with an inset `[Label]` chip — `╭─ Label ───╮` style. */
function fitBorderLabel(label: string, width: number): string {
  if (width <= 0) return "";
  if (width === 1) return "╭";
  const inner = Math.max(0, width - 2);
  const lead = `─ ${label} `;
  const leadChars = [...lead];
  let head = "";
  let used = 0;
  for (const ch of leadChars) {
    const cw = headerVisibleWidth(ch);
    if (used + cw > inner) break;
    head += ch;
    used += cw;
  }
  return `╭${head}${"─".repeat(Math.max(0, inner - used))}╮`;
}

function bottomBorder(width: number): string {
  if (width <= 0) return "";
  if (width === 1) return "╰";
  return `╰${"─".repeat(Math.max(0, width - 2))}╯`;
}

const ANIME_ART = [
  "                                ██████████████████░                          ",
  "                            ██████████████████░░░░░░███                      ",
  "                         ████████████████████░░░░░░░░░▒██                    ",
  "                      ▓██████████████████████░░░░░░░░░░░████                 ",
  "                     █▓░░░░░░░░░░░░░▒████████░░░░░░░░░░░░░████               ",
  "                   ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░████              ",
  "        █████████████████████████████▒░░░░░░░░░░░░░░░░░░░░░░████▒            ",
  "  ░█████████████████████████████████████████▒░░░░░░░░░░░░░░░░█████    ░░░░   ",
  " ███████████████▒▒▒▒▒▒▒▒▒▒▒▒▒▒███████████████████▒░░░░░░░░░░░░░█░░░░░░░░░░░░ ",
  "██████████▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒████████████████░░░░░░░░░░░░░░░░░░░░░░ ",
  "█████████████▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒█████████████▒░░░░░░░░░░░░░░░░░░ ",
  " ████████▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▓███████████░░░░░░░░░░░░░   ",
  "   ████▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒█████████▒░░░░░░░░░    ",
  "     ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒████████░░░░░░░    ",
  "    ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░▒▒▒▒▒▒▒▒▒▒▒▒▒░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒██████░░░░     ",
  "   ▒▒▒░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░▒▒░▒▒▒▒▒▒▒▒▒▒░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒█████▓      ",
  "  ▒▒▒ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░▒▒░▒▒▒▒▒▒▒▒▒▒░░░░▒▒░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒████     ",
  "  ▒▒  ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░░░▒░▒▒▒▒▒▒▒▒▒░░░░░░▒▒░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒█████   ",
  "  ▒   ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░░░░▒░▒▒▒▒▒▒▒▒▒░░░░░░░▒░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒█████  ",
  "      ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░██░░░░░▒▒▒▒▒▒▒▒░░▓███░░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒██████ ",
  "      ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░████░░░░░░░░░▒░░░░████░░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒████████",
  "  ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░▒░░░████░░░░░░░░░░░░░░████░░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒███████",
  "      ▒▒▒▒▒▒▒▒▒▒▒▒▒░░░░░▓███░░░░░░░░░░░░░░████░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒█████ ",
  "    ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░░░░███░░░░░░░░░░░░░░░██▒░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒    ",
  "   ▒▒▒░▒▒▒▒▒▒▒▒▒▒▒▒░░░░░░░░░░░░░░░░░░░░░░░░░░░░▒░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒ ▒▒▒░  ",
  "  ▒▒▒ ▒▒▒▒▒▒▒▒▒▒▒▒▒░░░░░░░░░░░░░░░░░░░░░░░░░░░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒       ",
  "   ▒▒  ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒░░░░░░░░░░░░░░░░░░░░░░░░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒       ",
  "    ▒░ ░▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▓░░░░░▓▓▓▓▓▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒        ",
  "          ▒▒▒▒   ▒▒▒▒  ▒▒▒▒▒▒▒▒▒█▓▓░░▓▓▓▓▓▓▓▓▒▓▓▓▓▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒           ",
  "           ▒      ▒▒▒   ▒▒▒▒░▒█▓▓▓▒▓▓▓▓▓▓▓▓▓▓████▒▒▒▒░░█▒▒▒▒▒  ▒▒            ",
  "                         ▒░░█▓▓░░░░▓▓▓▓▓▓▓▓███▒░░░▒░█░░░▒▒████               ",
  "                           █░░░░░░░░████████░░░░░░░░░░░░░░░███               ",
  "                          ░░░░░░░░██████████░░░░░░░░░░░░████                 ",
  "                         ░░░░░░░░░███████████░░▓█████████                    ",
  "                                  ███████████████                            ",
  "                                    ███████                                  ",
] as const;


/**
 * Detect skills available to the agent from the Pi skill discovery roots
 * (home `~/.agents/skills/<name>/SKILL.md` and project `<cwd>/.agents/skills/...`),
 * matching Pi's own `collectAutoSkillEntries` naming (basename(skillDir)).
 */
function detectSkills(cwd: string | undefined): string[] {
  const dirs: string[] = [];
  try {
    dirs.push(join(homedir(), ".agents", "skills"));
  } catch {
    /* homedir() may throw in some sandboxes — skip home root */
  }
  if (cwd) dirs.push(join(cwd, ".agents", "skills"));
  const names = new Set<string>();
  for (const dir of dirs) {
    let entries: string[];
    try {
      if (!existsSync(dir)) continue;
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const skillDir = join(dir, entry);
      try {
        if (!statSync(skillDir).isDirectory()) continue;
      } catch {
        continue;
      }
      try {
        if (!existsSync(join(skillDir, "SKILL.md"))) continue;
      } catch {
        continue;
      }
      names.add(entry);
    }
  }
  return [...names].sort();
}

/**
 * Collect slash commands provided by bundled extensions at runtime.
 * Bundled extensions are injected via -e flags at launch, which the pi
 * resource loader marks with scope "temporary"; user/project-scoped
 * extension commands, prompt templates, skills, and namespaced helper
 * commands (e.g. "pi-companion:setup") are excluded from the header.
 */
const HIDDEN_COMMANDS = new Set<string>(["todo", "todos-configure"]);

function getBundledCommands(pi: ExtensionAPI): string[] {
  const seen = new Set<string>();
  for (const cmd of pi.getCommands()) {
    if (cmd.source !== "extension") continue;
    if (cmd.sourceInfo.scope !== "temporary") continue;
    if (cmd.name.includes(":")) continue;
    if (HIDDEN_COMMANDS.has(cmd.name)) continue;
    if (!seen.has(cmd.name)) seen.add(cmd.name);
  }
  const folded = [...seen].filter((name) => {
    const dash = name.indexOf("-");
    return dash === -1 || !seen.has(name.slice(0, dash));
  });
  return folded.map((name) => `/${name}`).sort();
}

const WELCOME_GLYPHS: readonly string[] = ["\u273b", "\u273d", "\u2736", "\u2733"];
const DEFAULT_WELCOME_GLYPH = "\u273b";
let welcomeGlyph: string | undefined;
let cachedAxumVersion: string | undefined;
let axumVersionProbed = false;

function axumVersion(): string | undefined {
  if (axumVersionProbed) return cachedAxumVersion;
  axumVersionProbed = true;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        name?: string;
        version?: string;
      };
      if (pkg.name === "axum" && typeof pkg.version === "string") {
        cachedAxumVersion = pkg.version;
        break;
      }
    } catch {
      void 0;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return cachedAxumVersion;
}

function scaleArt(target: number): string[] {
  if (target <= 0) return [];
  const artWidth = ANIME_ART.length > 0 ? [...ANIME_ART[0]].length : 0;
  const visible = Math.min(artWidth, target);
  return ANIME_ART.map((line) => {
    const src = [...line];
    if (src.length <= visible) return line;
    let scaled = "";
    for (let x = 0; x < visible; x++) {
      const glyph = src[Math.min(Math.round((x * src.length) / visible), src.length - 1)];
      scaled += glyph ?? " ";
    }
    return scaled;
  });
}

function framedLine(content: string, inner: number): string {
  if (inner < 2) return "";
  const edgeColor = sampleStops(0);
  const railBg = `\x1b[38;2;${edgeColor[0]};${edgeColor[1]};${edgeColor[2]}m\u2502\x1b[39m`;
  const body = truncateLine(content, inner - 1);
  const padR = Math.max(0, inner - 1 - headerVisibleWidth(body));
  return `${railBg} ${body}${" ".repeat(padR)}${railBg}`;
}

function centerInBox(colored: string, plainWidth: number, inner: number): string {
  const w = Math.min(plainWidth, inner);
  const padL = Math.max(0, Math.floor((inner - w) / 2));
  const padR = Math.max(0, inner - padL - w);
  return `${" ".repeat(padL)}${truncateLine(colored, w)}${" ".repeat(padR)}`;
}

function wrapLabeledList(label: string, items: string[], width: number): string[] {
  const head = `${label}: `;
  if (items.length === 0 || width <= head.length) return [];
  const indent = " ".repeat(head.length);
  const lines: string[] = [];
  let current: string | null = null;
  for (const item of items) {
    const candidate = current === null ? `${head}${item}` : `${current}, ${item}`;
    if (current !== null && headerVisibleWidth(candidate) > width) {
      lines.push(current);
      current = `${indent}${item}`;
    } else {
      current = candidate;
    }
  }
  if (current !== null) lines.push(current);
  return lines;
}

// Loaded-resources snapshot written by the bundled pi patch inside the kernel's
// showLoadedResources(): the [Context]/[Skills]/[Extensions] banner sections are
// moved into this header and their data lands here after the first render —
// the patch invalidates the custom header once the snapshot is written.
type AxumLoadedResources = { context?: string[]; skills?: string[]; extensions?: string[] };
const globalScope = globalThis as typeof globalThis & { __axumLoadedResources?: AxumLoadedResources };

function axumLoadedResources(): AxumLoadedResources {
	return globalScope.__axumLoadedResources ?? {};
}

// Abbreviate an absolute path under the user's home directory as `~/...`.
function abbreviateHome(p: string): string {
	const home = homedir();
	return home && p.startsWith(home) ? `~${p.slice(home.length)}` : p;
}

function renderHeader(width: number, commands: string[] = [], cwd?: string): string[] {
  if (width <= 0) return [];

  const sakura: RGB = [242, 167, 198];
  const sky: RGB = [159, 211, 242];
  const dim: RGB = [199, 184, 245];

  const boxWidth = Math.max(10, width);
  const inner = Math.max(0, boxWidth - 2);
  const artTarget = Math.max(0, inner - 2);

  const artRows = scaleArt(artTarget);
  const artWidth = artRows.length > 0 ? [...artRows[0]].length : 0;

  let displayCwd: string | undefined;
  if (cwd) displayCwd = abbreviateHome(cwd);

  const version = axumVersion();
  const welcome = `${welcomeGlyph ?? DEFAULT_WELCOME_GLYPH} Welcome to AxumAgent${version ? ` · v${version}` : ""}`;

  const infoLines: string[] = [
    rgb(sakura, welcome, true),
    "",
  ];
  const infoLabelWidth = Math.max("cwd".length, "context".length, "skills".length, "extensions".length, "commands".length);
  if (displayCwd) infoLines.push(rgb(dim, `${"cwd".padEnd(infoLabelWidth)}: ${displayCwd}`));
  const listWidth = Math.max(1, inner - 1);
  const loaded = axumLoadedResources();
  for (const line of wrapLabeledList("context".padEnd(infoLabelWidth), (loaded.context ?? []).map(abbreviateHome), listWidth)) infoLines.push(rgb(dim, line));
  for (const line of wrapLabeledList("skills".padEnd(infoLabelWidth), loaded.skills ?? [], listWidth)) infoLines.push(rgb(dim, line));
  for (const line of wrapLabeledList("extensions".padEnd(infoLabelWidth), loaded.extensions ?? [], listWidth)) infoLines.push(rgb(dim, line));
  for (const line of wrapLabeledList("commands".padEnd(infoLabelWidth), commands, listWidth)) infoLines.push(rgb(dim, line));

  return [
    "",
    frameGradient(fitBorderLabel("Axum", boxWidth)),
    ...artRows.map((row) => framedLine(centerInBox(gradient(row, sakura, sky), artWidth, inner - 2), inner)),
    framedLine("", inner),
    ...infoLines.map((line) => framedLine(line, inner)),
    frameGradient(bottomBorder(boxWidth)),
  ];
}

/*
 * Dashed border editor: delegates every field to the default CustomEditor
 * but intercepts `borderColor` writes so the solid box-drawing glyph `─`
 * (U+2500) used for the input box top/bottom rules is rewritten to the
 * dashed glyph `╌` (U+254C) before the theme colour callback is applied.
 * The override rides on every `updateEditorBorderColor()` reassignment that
 * Pi performs per thinking/bash level, so it stays in effect for the lifetime
 * of the editor without extension-side re-hooks.
 *
 * Additionally, render() embeds the user-agent string into the bottom border,
 * right-aligned against the bottom-right corner (see fitUserAgentBorder
 * below): the UA text replaces the trailing rule segment instead of taking
 * its own status row or bar segment. The live t/s readout is embedded the
 * same way into the TOP border, left-aligned against the top-left corner
 * (see fitTpsBorder): the label goes through the same border colour
 * callback, so it reads as part of the dashed rule with no background.
 */
type ColorFn = (text: string) => string;

// Strip SGR (colour) escape sequences so border lines can be compared by
// their visible glyphs regardless of how the kernel interleaved the runs.
function stripSgr(text: string): string {
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

// Keep at least this many rule glyphs between the left corner and the UA
// label; below that the label is shrunk right-to-left, and an empty label
// degrades to a plain full-width rule.
const UA_BORDER_MIN_GAP = 1;

/*
 * Renders the editor bottom border with the UA label embedded at the right
 * end: the corner glyphs and the fill run go through `border` (which rewrites
 * ─ to ⌄), while the label keeps the colouring passed in by the caller.
 * Follows the host's border-status-editor example fitBorder pattern.
 */
function fitUserAgentBorder(label: string, width: number, border: ColorFn): string {
  if (width <= 0) return "";
  if (width === 1) return border("─");
  let text = label;
  while (2 + visibleWidth(text) + UA_BORDER_MIN_GAP > width && visibleWidth(text) > 0) {
    text = truncateToWidth(text, Math.max(0, visibleWidth(text) - 1), "");
  }
  const gap = Math.max(0, width - 2 - visibleWidth(text));
  return `${border("─")}${border("─".repeat(gap))}${text}${border("─")}`;
}

const TPS_BORDER_MIN_GAP = 1;

// Live t/s readout for the editor top border. Module-level because the
// DashedBorderEditor instance is built by the host factory outside the
// extension closure; emitTps keeps it current (and still emits the same
// pi-bar:update event so the dirty->refresh cycle re-renders the host).
let tpsBorderLabel = "";

// t/s 实时采样：1 秒节流落点，10 秒滑动窗口求平均。
// 只采信提供商上报的 usage.output；输出没有增长就没有读数，不做字符估算。
const TPS_SAMPLE_WINDOW_MS = 10_000;
const TPS_SAMPLE_INTERVAL_MS = 1_000;
const CONTEXT_SAMPLE_INTERVAL_MS = 250;
// Match the SDK context estimator without rescanning accumulated content.
const CONTEXT_CHARS_PER_TOKEN = 4;

interface TpsSample {
	at: number;
	output: number;
}

interface TpsReading {
	/** 本次是否落了新采样点；false 表示被节流，调用方不应刷新读数。 */
	sampled: boolean;
	/** 窗口内输出没有增长时为 undefined，调用方显示未知态。 */
	tps?: number;
}

let tpsSamples: TpsSample[] = [];
let tpsLastSampleAt = 0;

function resetTpsSamples(): void {
	tpsSamples = [];
	tpsLastSampleAt = 0;
}

/**
 * 采样输出 token 速率。节流命中时返回 sampled=false；窗口内输出没有增长
 * 时返回 tps=undefined，禁止用字符数或陈旧值伪造速度。
 */
function sampleTps(output: number, now: number): TpsReading {
	if (now - tpsLastSampleAt < TPS_SAMPLE_INTERVAL_MS) return { sampled: false };
	tpsLastSampleAt = now;
	tpsSamples.push({ at: now, output });
	while (tpsSamples.length > 1 && now - (tpsSamples[0]?.at ?? now) > TPS_SAMPLE_WINDOW_MS) {
		tpsSamples.shift();
	}
	const first = tpsSamples[0];
	const last = tpsSamples[tpsSamples.length - 1];
	if (!first || !last || last.output <= first.output) return { sampled: true };
	return { sampled: true, tps: ((last.output - first.output) * 1000) / (last.at - first.at) };
}

/*
 * Renders the editor top border with the t/s label embedded at the left
 * end: corner glyph, label, and fill run all go through `border` (which
 * rewrites ─ to ⌄); the label keeps the caller's border colouring so it
 * sits flush in the rule with no background. Left-aligned mirror of
 * fitUserAgentBorder, same fitBorder shrink/degrade rules.
 */
function fitTpsBorder(label: string, width: number, border: ColorFn): string {
  if (width <= 0) return "";
  if (width === 1) return border("─");
  let text = label;
  while (2 + visibleWidth(text) + TPS_BORDER_MIN_GAP > width && visibleWidth(text) > 0) {
    text = truncateToWidth(text, Math.max(0, visibleWidth(text) - 1), "");
  }
  const gap = Math.max(0, width - 2 - visibleWidth(text));
  return `${border("─")}${text}${border("─".repeat(gap))}${border("─")}`;
}

export class DashedBorderEditor extends RuntimeCustomEditor {
  appearance: "codex" | "classic" = "classic";
  private dashedBorderFn: ColorFn | undefined;
  private handlingEditorInput = false;

  constructor(
    tui: TUI,
    theme: EditorTheme,
    keybindings: KeybindingsManager,
    options?: unknown,
  ) {
    super(tui, theme, keybindings, options);
    ensurePromptHistoryLoaded();
    (this as unknown as { history: string[] }).history = sharedPromptHistory;
    // The parent Editor declares `borderColor;` as a class field, which at
    // construction time installs an own { value: undefined, writable: true }
    // property on the instance, shadowing any prototype-level accessor we
    // could declare. To reliably intercept writes from Pi's
    // updateEditorBorderColor(), we re-declare the property as an accessor
    // directly on the instance (configurable so it is replaceable).
    const self = this as unknown as {
      dashedBorderFn: ColorFn | undefined;
      borderColor: ColorFn | undefined;
    };
    Object.defineProperty(self, "borderColor", {
      configurable: true,
      enumerable: true,
      get() { return self.dashedBorderFn; },
      set(fn: ColorFn | undefined) {
        if (!fn) { self.dashedBorderFn = fn; return; }
        self.dashedBorderFn = (text: string) =>
          fn(text.replaceAll("\u2500", "\u254c"));
      },
    });
    self.dashedBorderFn = (text: string) =>
      theme.borderColor(text.replaceAll("\u2500", "\u254c"));
  }

  /*
   * Embed the t/s readout into the TOP border and the UA string into the
   * bottom border. A rule line is identified by its visible form: pi-tui
   * renders it either per-glyph (border("─").repeat(width), <= 0.84.x) or
   * as one coloured run (border("─".repeat(width)), >= 0.99.x), so the
   * line is found by stripping SGR sequences and comparing the plain
   * glyphs. The top rule must be lines[0] itself, so the t/s label always
   * lands at the input box's top-left corner; the bottom rule is found by
   * a reverse scan (the ↑/↓ scroll-indicator borders and the autocomplete
   * rows pass through untouched, and when the host swaps the bottom rule
   * for a ↓ indicator the only remaining match is the top border at index
   * 0, which the guard rejects). Both labels go through the same border
   * colour callback so they read as part of the rule.
   */
  private renderCodex(width: number): string[] {
    const prefixWidth = Math.min(2, Math.max(0, width - 1));
    const border = this.dashedBorderFn;
    // Host Editor emits border rows separately and embeds its hardware cursor
    // marker in content. Keep rows and marker intact; reserve prefix width
    // before layout so wrapping, vertical movement and completion all agree.
    this.dashedBorderFn = (text: string) => /^─+$/.test(text) ? "" : text.replaceAll("─", " ");
    try {
      return super.render(Math.max(1, width - prefixWidth)).map((line: string, index: number) =>
        (index === 1 ? "› ".slice(0, prefixWidth) : " ".repeat(prefixWidth)) + line);
    } finally {
      this.dashedBorderFn = border;
    }
  }

  override render(width: number): string[] {
    if (this.appearance === "codex") return this.renderCodex(width);
    const lines = super.render(width);
    if (width <= 2 || lines.length < 2) return lines;
    const border = this.borderColor as ColorFn;
    const rule = stripSgr(border("─".repeat(width)));
    if (tpsBorderLabel && stripSgr(lines[0]) === rule) {
      lines[0] = fitTpsBorder(border(` ${tpsBorderLabel} `), width, border);
    }
    const ua = uaShortLabel(getUserAgent());
    if (!ua) return lines;
    let index = -1;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (stripSgr(lines[i]) === rule) {
        index = i;
        break;
      }
    }
    if (index <= 0) return lines;
    lines[index] = fitUserAgentBorder(border(` ${ua} `), width, border);
    return lines;
  }

  override handleInput(data: string): void {
    const previous = this.keybindings.matches(data, "tui.editor.historyPrevious");
    const next = this.keybindings.matches(data, "tui.editor.historyNext");
    const up = this.keybindings.matches(data, "tui.editor.cursorUp") || matchesKey(data, "up");
    const down = this.keybindings.matches(data, "tui.editor.cursorDown") || matchesKey(data, "down");
    const navigating = previous || next
      || (up && this.isOnFirstVisualLine() && (this.isEditorEmpty() || this.historyIndex >= 0 || this.getCursor().col === 0))
      || (down && this.historyIndex >= 0 && this.isOnLastVisualLine());
    if (navigating && (previous || next || !this.isShowingAutocomplete()) && !this.isInPaste && this.jumpMode === null) {
      if (this.refreshHistoryPosition(previous ? -1 : next ? 1 : up ? -1 : 1)) return;
    }
    this.handlingEditorInput = true;
    try {
      super.handleInput(data);
    } finally {
      this.handlingEditorInput = false;
    }
  }

  private refreshHistoryPosition(direction: -1 | 1): boolean {
    const oldHistory = sharedPromptHistory.slice();
    const oldIndex: number = this.historyIndex;
    refreshPromptHistory();
    if (oldIndex < 0) return false;
    const currentIndex = sharedPromptHistory.indexOf(oldHistory[oldIndex]!);
    if (currentIndex >= 0) {
      this.historyIndex = currentIndex;
      return false;
    }
    // The displayed entry was deleted. Select its surviving neighbour rather
    // than applying the old numeric index to a different list.
    const neighbours = direction === -1 ? oldHistory.slice(oldIndex + 1) : oldHistory.slice(0, oldIndex).reverse();
    const target = neighbours.find((text) => sharedPromptHistory.includes(text));
    const targetIndex = target === undefined ? (direction === -1 ? sharedPromptHistory.length - 1 : -1) : sharedPromptHistory.indexOf(target);
    this.historyIndex = targetIndex;
    this.lastAction = null;
    if (targetIndex >= 0) {
      this.setTextInternal(sharedPromptHistory[targetIndex], direction === -1 ? "start" : "end");
    } else {
      const draft = this.historyDraft;
      this.historyDraft = null;
      if (draft) {
        this.state = draft;
        this.preferredVisualCol = null;
        this.snappedFromCursorCol = null;
        this.scrollOffset = 0;
        this.onChange?.(this.getText());
      } else {
        this.setText("");
      }
    }
    return true;
  }

  override submitValue(): void {
    // Desktop submits through the native editor method rather than a keypress.
    const wasHandlingInput = this.handlingEditorInput;
    this.handlingEditorInput = true;
    try {
      super.submitValue();
    } finally {
      this.handlingEditorInput = wasHandlingInput;
    }
  }

  override addToHistory(text: string): void {
    // Pi also calls addToHistory while rendering an old session. Only the
    // synchronous call from a keypress or native submission represents a new use.
    if (!this.handlingEditorInput) return;
    const entry = text.trim();
    if (!entry) return;
    refreshPromptHistory();
    persistPromptEntry(entry);
  }
}

// Shared prompt history. Pi tears the editor down and builds a fresh one on
// every session_start (e.g. after /new) via setEditorComponent, which would
// silently discard the in-memory input history the Editor keeps per instance.
// It swaps the instance's `history` field (initialised by the base Editor
// constructor) for this module-level array before the instance is ever used,
// so ↑/↓ navigation keeps working across session switches within the process.
const sharedPromptHistory: string[] = [];
const projectPromptHistory: string[] = [];
const globalPromptHistory: string[] = [];

// Project-scoped persistence layered on the shared history above. The shared
// array alone only survives in-process /new session switches; here the
// disk order is oldest-first and the editor array is newest-first. Re-read
// before navigation and writes so external edits are visible without /reload.
let promptHistoryFile: string | undefined;
let promptHistoryLoaded = false;
let promptHistoryError: string | undefined;

function rebuildSharedPromptHistory(): void {
	const merged: string[] = [];
	for (const text of [...projectPromptHistory, ...globalPromptHistory]) {
		if (!merged.includes(text)) merged.push(text);
	}
	sharedPromptHistory.splice(0, sharedPromptHistory.length, ...merged);
}

function ensurePromptHistoryLoaded(): void {
	if (!promptHistoryLoaded) refreshPromptHistory(false);
}

function refreshPromptHistory(readOnly = true): void {
	const projectFile = promptHistoryPath(process.cwd(), AGENT_DIR);
	const globalFile = globalPromptHistoryPath(AGENT_DIR);
	const entries = loadPromptHistory(projectFile, { readOnly });
	const globalEntries = loadPromptHistory(globalFile, { readOnly });
	promptHistoryFile = projectFile;
	projectPromptHistory.splice(0, projectPromptHistory.length, ...entries.reverse());
	globalPromptHistory.splice(0, globalPromptHistory.length, ...globalEntries.reverse());
	rebuildSharedPromptHistory();
	promptHistoryLoaded = true;
}

function persistPromptEntry(entry: string): void {
	if (!promptHistoryFile) return;
	try {
		const recent = [...new Set([entry, ...projectPromptHistory])].slice(0, MAX_PROMPT_HISTORY_ENTRIES);
		if (recent.length === projectPromptHistory.length && recent.every((text, index) => text === projectPromptHistory[index])) return;
		rewritePromptHistory(promptHistoryFile, recent.slice().reverse());
		projectPromptHistory.splice(0, projectPromptHistory.length, ...recent);
		rebuildSharedPromptHistory();
	} catch (error) {
		// Persist failure must stay visible, not silently degrade: the editor
		// keeps working in-memory, and the error is surfaced as a notification
		// on the next session_start (ctx is unreachable from the editor).
		promptHistoryError = error instanceof Error ? error.message : String(error);
	}
}

/*
 * Prompt history deletion + picker overlay (the /history command).
 *
 * The picker manages project-scoped entries only. Global entries remain
 * available to the editor across projects, but the web UI removes them one by one.
 */
function deletePromptEntries(texts: string[]): number {
	refreshPromptHistory();
	const targets = new Set(texts);
	if (targets.size === 0) return 0;
	for (let index = projectPromptHistory.length - 1; index >= 0; index--) {
		if (targets.has(projectPromptHistory[index]!)) projectPromptHistory.splice(index, 1);
	}
	rebuildSharedPromptHistory();
	if (!promptHistoryFile) return targets.size;
	try {
		rewritePromptHistory(promptHistoryFile, projectPromptHistory.slice().reverse());
	} catch (error) {
		// Same exposure policy as persistPromptEntry: the in-memory deletion
		// stands, and the write failure is surfaced on the next session_start.
		promptHistoryError = error instanceof Error ? error.message : String(error);
	}
	return targets.size;
}

type PickerKey = "up" | "down" | "toggle" | "toggleAll" | "confirm" | "cancel";

function pickPickerKey(data: string): PickerKey | undefined {
	if (matchesKey(data, "up")) return "up";
	if (matchesKey(data, "down")) return "down";
	if (matchesKey(data, "space")) return "toggle";
	if (matchesKey(data, "ctrl+a")) return "toggleAll";
	if (matchesKey(data, "enter")) return "confirm";
	if (matchesKey(data, "escape")) return "cancel";
	// Fallback raw-sequence matching for environments where the pi-tui
	// matchesKey helper is unavailable (never in the bundled runtime).
	if (data === "\x1b[A") return "up";
	if (data === "\x1b[B") return "down";
	if (data === " ") return "toggle";
	if (data === "\x01") return "toggleAll";
	if (data === "\r" || data === "\n") return "confirm";
	if (data === "\x1b") return "cancel";
	return undefined;
}

const HISTORY_PICKER_MAX_VISIBLE = 12;
const PICKER_ACCENT: RGB = SAKURA_STOPS[0];

/** Interactive overlay: move with up/down, space toggles a row, ctrl+a
 * selects everything (pressing it again clears the selection), enter deletes
 * the selection - or the cursor row when nothing is ticked - and escape
 * closes. Deletions apply immediately and stay applied on cancel. */
class PromptHistoryPicker {
	private rows: string[] = [];
	private cursor = 0;
	private scrollAnchor = 0;
	private readonly selected = new Set<number>();
	private deletedTotal = 0;
	private readonly done: (result: { deleted: number } | undefined) => void;

	constructor(done: (result: { deleted: number } | undefined) => void) {
		this.done = done;
		this.rows = projectPromptHistory.slice();
	}

	invalidate(): void {}
	dispose(): void {}

	handleInput(data: string): void {
		const key = pickPickerKey(data);
		if (key === "up") {
			if (this.cursor > 0) this.cursor -= 1;
			return;
		}
		if (key === "down") {
			if (this.cursor < this.rows.length - 1) this.cursor += 1;
			return;
		}
		if (key === "toggle") {
			if (this.selected.has(this.cursor)) this.selected.delete(this.cursor);
			else this.selected.add(this.cursor);
			return;
		}
		if (key === "toggleAll") {
			if (this.selected.size === this.rows.length) this.selected.clear();
			else for (let i = 0; i < this.rows.length; i++) this.selected.add(i);
			return;
		}
		if (key === "confirm") {
			this.confirmDelete();
			return;
		}
		if (key === "cancel") {
			this.done(this.deletedTotal > 0 ? { deleted: this.deletedTotal } : undefined);
		}
	}

	private confirmDelete(): void {
		const targets = this.selected.size > 0 ? [...this.selected] : [this.cursor];
		if (!targets.length) return;
		this.deletedTotal += deletePromptEntries(targets.map((index) => this.rows[index]!).filter(Boolean));
		this.rows = projectPromptHistory.slice();
		this.selected.clear();
		if (this.rows.length === 0) {
			this.done({ deleted: this.deletedTotal });
			return;
		}
		this.cursor = Math.min(this.cursor, this.rows.length - 1);
		this.scrollAnchor = Math.min(this.scrollAnchor, Math.max(0, this.rows.length - HISTORY_PICKER_MAX_VISIBLE));
	}

	render(width: number): string[] {
		return this.rows.length === 0 ? this.renderEmpty(width) : this.renderRows(width);
	}

	private renderEmpty(width: number): string[] {
		const inner = Math.max(24, width - 2);
		const line = "\u2502" + "History cleared. Esc to close.".padEnd(inner) + "\u2502";
		return [
			"\u256d" + gradient("\u2500".repeat(inner), PICKER_ACCENT, SAKURA_STOPS[SAKURA_STOPS.length - 1]) + "\u256e",
			line,
			"\u2570" + "\u2500".repeat(inner) + "\u256f",
		];
	}

	private renderRows(width: number): string[] {
		const inner = Math.max(24, width - 2);
		const visible = Math.min(HISTORY_PICKER_MAX_VISIBLE, this.rows.length);
		if (this.cursor < this.scrollAnchor) this.scrollAnchor = this.cursor;
		if (this.cursor >= this.scrollAnchor + visible) this.scrollAnchor = this.cursor - visible + 1;
		this.scrollAnchor = Math.max(0, Math.min(this.scrollAnchor, this.rows.length - visible));
		const lines: string[] = [];
		lines.push(this.framed(`Prompt history  ${this.selected.size}/${this.rows.length} selected`, inner, PICKER_ACCENT));
		for (let i = this.scrollAnchor; i < this.scrollAnchor + visible; i++) {
			const cursorMark = i === this.cursor ? rgb(PICKER_ACCENT, "\u276f") : " ";
			const tick = this.selected.has(i) ? rgb(PICKER_ACCENT, "[x]") : "[ ]";
			const prefix = `${cursorMark} ${tick}  `;
			const text = truncateToWidth(this.rows[i]!.replace(/\n/g, "\u21b5 "), inner - visibleWidth(prefix), "\u2026");
			lines.push(this.framed(prefix + text, inner));
		}
		const above = this.scrollAnchor;
		const below = this.rows.length - (this.scrollAnchor + visible);
		let nav = `${this.rows.length} entries`;
		if (above > 0) nav += `  \u2191 ${above} more`;
		if (below > 0) nav += `  \u2193 ${below} more`;
		lines.push(this.framed(nav, inner));
		lines.push(this.framed("\u2191\u2193 move  space toggle  ^A all  Enter delete  Esc close", inner));
		return [
			"\u256d" + gradient("\u2500".repeat(inner), PICKER_ACCENT, SAKURA_STOPS[SAKURA_STOPS.length - 1]) + "\u256e",
			...lines,
			"\u2570" + "\u2500".repeat(inner) + "\u256f",
		];
	}

	private framed(content: string, inner: number, color?: RGB): string {
		const padded = content + " ".repeat(Math.max(0, inner - visibleWidth(content)));
		return "\u2502" + (color ? rgb(color, padded) : padded) + "\u2502";
	}
}

const dashedEditorFactory =
  (tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) =>
    new DashedBorderEditor(tui, theme, keybindings);


// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Segment {
	id: string;
	text?: string;
	suffix?: string;
	icon?: string;
	color?: string;
	bg?: string;
	bar?: number;
	barSegments?: number;
	visible: boolean;
}

interface SegEvent {
	id?: string;
	text?: string;
	suffix?: string;
	icon?: string;
	color?: string;
	bg?: string;
	bar?: number;
	barSegments?: number;
}

interface RegEvent {
	id: string;
	label: string;
}

interface Settings {
	appearance?: "codex" | "classic";
	left: string[];
	right: string[];
	placement: "aboveEditor" | "belowEditor";
	barWidth: number;
	barStyle: "continuous" | "blocks" | "coralline";
	balanceProviders: string[];
}

// ---------------------------------------------------------------------------
// Settings (inline, no pi-extension-settings dependency)
// ---------------------------------------------------------------------------

const AGENT_DIR = process.env["PI_CODING_AGENT_DIR"] || join(homedir(), ".pi", "agent");
const SETTINGS_FILE = join(AGENT_DIR, "settings-extensions.json");
const EXT_NAME = "pi-bar";

const DEFAULTS: Settings = {
	appearance: "codex",
	left: ["git-branch", "thinking", "context-tokens", "context-usage"],
	right: ["messages", "model"],
	placement: "belowEditor",
	barWidth: 10,
	barStyle: "coralline",
	balanceProviders: [],
};

function loadSettings(): Settings {
	let raw: Record<string, Record<string, string>> = {};
	if (existsSync(SETTINGS_FILE)) {
		try {
			raw = JSON.parse(readFileSync(SETTINGS_FILE, "utf-8")) as Record<string, Record<string, string>>;
		} catch {
			raw = {};
		}
	}
	const s = raw[EXT_NAME] ?? {};
	const split = (v: string | undefined, d: string): string[] =>
		(v ?? d)
			.split(",")
			.map((x) => x.trim())
			.filter(Boolean);
	const num = (v: string | undefined, d: number): number => {
		const n = Number.parseInt(v ?? "", 10);
		return Number.isFinite(n) ? Math.max(4, Math.min(24, n)) : d;
	};
	const bstyle = (v: string | undefined): Settings["barStyle"] =>
		v === "continuous" ? "continuous" : v === "blocks" ? "blocks" : "coralline";
	const place = (v: string | undefined): "aboveEditor" | "belowEditor" =>
		v === "aboveEditor" ? "aboveEditor" : "belowEditor";
	return {
		// Codex inserts t/s and balance itself; the lists must not duplicate them.
		left: split(s["left"], DEFAULTS.left.join(",")).filter((x) => x !== "tps" && x !== "balance"),
		right: split(s["right"], DEFAULTS.right.join(",")).filter((x) => x !== "tps" && x !== "balance"),
		placement: place(s["placement"]),
		barWidth: num(s["bar-width"], DEFAULTS.barWidth),
		barStyle: bstyle(s["bar-style"]),
		appearance: s["appearance"] === "classic" ? "classic" : "codex",
		balanceProviders: split(s["balance-providers"], DEFAULTS.balanceProviders.join(",")).map((x) => x.toLowerCase()),
	};
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

const BLOCKS = [" ", "\u2581", "\u2582", "\u2583", "\u2584", "\u2585", "\u2586", "\u2587", "\u2588"];
const PARTIAL = ["\u258f", "\u258e", "\u258d", "\u258c", "\u258b", "\u258a", "\u2589"];

// coralline pill caps (powerline glyphs, Nerd Font).
// CAP_L seals the left edge of a pill, CAP_R the right; both are solid
// glyph shapes drawn with the pill's own role color so each cap reads as
// a seamless rounded end of the bg block, not a stray arc.
const CAP_L = "\uE0B6";
const CAP_R = "\uE0B4";
// Powerline separator triangle: drawn between adjacent pills in a train so
// two bg blocks flow into one shape. Its foreground is the previous pill's
// ground (dints the triangle into the last block) and its background is the
// next pill's ground (the transition).
const SEP = "\uE0B0";

// Context gauge glyph: U+25B0 (▰) filled. Only filled cells render; no
// hollow-trailing glyph is emitted so the % sits right after the fill.
const GAUGE_FILL = "\u25B0";
const GAUGE_WARN_PCT = 50;
const GAUGE_HOT_PCT = 75;

// Pill ground palette: each visible segment gets its own RGB ground that
// walks an analogous hue arc across the HSL wheel while ALSO climbing a
// perceptual luminance ladder, so adjacent pills stay distinct via BOTH a
// hue step (14-24°) AND a luminance step (Δlum >= 0.03) rather than
// blending into one near-equal-luminance mass.
//
//   left train (warm arc, luminance RISING left -> right):
//     git-branch(8°,L30) -> thinking(32°,L34) -> tokens-down(46°,L38) ->
//     context-tokens(60°,L42) -> context-usage(68°,L48)
//   right train (cool arc):
//     messages(180°,L28) -> model(210°,L44)
//
// The left train rises monotonically in both hue (red -> ochre -> olive ->
// green) and luminance (.060 -> .348), so each chip reads as a distinct
// brightness band. The context-usage hue (68°) is pulled near the olive
// (60°) family instead of the original 90° moss green: at equal L the 90°
// green perceptually under-shoots the 60° yellow, which inverted the
// luminance order and let context-tokens/usage blur together — keeping the
// hue on the warm side of green preserves the ladder.
//   Saturation is held near 32-38% and lightness 28-48%, giving every pill a
// ground whose luminance is spaced far enough from its neighbor that the
// host's own "text" foreground (light on dark terminals, dark on light)
// stays high contrast against any ground, in both built-in themes, without
// depending on a per-theme color name.
// These are emitted as raw 24-bit ANSI escapes (\x1b[48;2;r;g;bm), so no
// theme color-name slot is consumed and the grounds render identically
// regardless of whether the host picked the dark or light theme.
type Rgb = readonly [number, number, number];
const PALETTE: Record<string, Rgb> = {
	"git-branch":     [104, 56, 49],  // deep brick red (8°, L30)
	thinking:         [120, 89, 54],  // burnt umber (32°, L34)
	"tps":            [134, 117, 60], // antique bronze (46°, L38)
	"context-tokens": [146, 146, 69], // olive (60°, L42)
	"context-usage":  [155, 166, 78], // chartreuse (68°, L48)
	messages:         [49, 94, 94],   // dark teal (180°, L28)
	model:           [72, 112, 153], // steel blue (210°, L44)
};

// Resolve a segment's warm ground RGB from the PALETTE. Returns undefined for
// ids that are not in the palette (none of the current visible segments fall
// outside it after splitting tokens/context).
function segGround(s: Segment | undefined): Rgb | undefined {
	if (!s) return undefined;
	return PALETTE[s.id];
}

// Build a 24-bit background escape from an RGB triple.
function rgbBg(rgb: Rgb): string {
	return `\x1b[48;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
}

// Build a 24-bit foreground escape from an RGB triple (used for caps/sep
// glyphs so they blend into the adjacent ground).
function rgbFg(rgb: Rgb): string {
	return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
}

const RESET_FG = "\x1b[39m";
const RESET_BG = "\x1b[49m";
const RESET_BOTH = "\x1b[39m\x1b[49m";

function thresholdColor(pct: number): ThemeColor {
	return pct >= GAUGE_HOT_PCT ? "error" : pct >= GAUGE_WARN_PCT ? "warning" : "success";
}

function renderContinuous(percent: number, width: number, theme: Theme, color: ThemeColor): string {
	const p = percent < 0 ? 0 : percent > 100 ? 100 : percent;
	const filledFloat = (p / 100) * width;
	const full = Math.floor(filledFloat);
	const rem = filledFloat - full;
	const filledStr = "\u2588".repeat(full);
	let partial = "";
	let empty = width - full;
	if (rem >= 0.0625 && full < width) {
		const idx = Math.max(0, Math.min(PARTIAL.length - 1, Math.round(rem * 8) - 1));
		partial = PARTIAL[idx]!;
		empty = empty > 0 ? empty - 1 : 0;
	}
	return theme.fg(color, filledStr + partial) + " ".repeat(empty);
}

function renderBlocks(percent: number, n: number, theme: Theme, color: ThemeColor): string {
	const p = percent < 0 ? 0 : percent > 100 ? 100 : percent;
	const filledFloat = (p / 100) * n;
	const dimFgAnsi = theme.getFgAnsi("dim");
	const dimBg = dimFgAnsi.startsWith("\x1b[38;") ? dimFgAnsi.replace("\x1b[38;", "\x1b[48;") : dimFgAnsi;
	const fg = theme.getFgAnsi(color);
	const reset = RESET_BOTH;
	let out = "";
	for (let i = 0; i < n; i++) {
		if (i > 0) out += " ";
		const level = Math.round(Math.max(0, Math.min(1, filledFloat - i)) * 8);
		const g = BLOCKS[level];
		out += level > 0 ? `${dimBg}${fg}${g}${reset}` : `${dimBg}${g}${reset}`;
	}
	return out;
}

// coralline gauge: filled U+25B0 glyph recolored by threshold. Width is the
// number of gauge cells. pct drives both the fill count and the threshold
// color (green -> yellow -> red), mirroring coralline's limit bars. No empty
// trailing glyph is rendered, so the bar reads as a compact filled run.
function renderGauge(percent: number, n: number, theme: Theme): string {
	// Only filled cells (U+25B0) are emitted; the trailing hollow cells are
	// omitted so the % reads right after the filled run instead of being
	// pushed aside by a row of empty placeholders.
	const p = percent < 0 ? 0 : percent > 100 ? 100 : percent;
	const filled = Math.round((p / 100) * n);
	const fillColor = thresholdColor(p);
	return theme.fg(fillColor, GAUGE_FILL.repeat(filled));
}

function renderSegment(s: Segment, settings: Settings, theme: Theme): string {
	const c = segColor(s);
	const parts: string[] = [];
	if (s.bar !== undefined) {
		// bar-only segments emit bar first, then text/suffix (statusline convention)
		const bw = s.barSegments ?? settings.barWidth;
		parts.push(settings.barStyle === "blocks" ? renderBlocks(s.bar, bw, theme, c) : settings.barStyle === "coralline" ? renderGauge(s.bar, bw, theme) : renderContinuous(s.bar, bw, theme, c));
	}
	if (s.text) parts.push(theme.fg(c, s.text));
	if (s.suffix) parts.push(theme.fg(c, s.suffix));
	return parts.join(" ");
}

// coralline pill: a warm, segment-specific RGB ground block (see PALETTE)
// carrying the host's own "text" foreground as the ink, so contrast is
// governed by the host theme (light on dark terminals, dark on light) and
// stays readable on every warm ground. The gauge (context-usage) keeps its
// threshold color since that encodes state. Caps/separator are applied by
// joinPills at the train level.
function renderPill(s: Segment, settings: Settings, theme: Theme): string {
	const ground = segGround(s);
	if (!ground) return renderSegment(s, settings, theme);
	const textFg = theme.getFgAnsi("text");
	const parts: string[] = [];
	if (s.bar !== undefined) {
		const bw = s.barSegments ?? settings.barWidth;
		// gauge keeps threshold color; blocks/continuous use the bar color.
		if (settings.barStyle === "coralline") {
			parts.push(renderGauge(s.bar, bw, theme));
		} else {
			parts.push(settings.barStyle === "blocks" ? renderBlocks(s.bar, bw, theme, s.color as ThemeColor) : renderContinuous(s.bar, bw, theme, s.color as ThemeColor));
		}
	}
	if (s.text) parts.push(`${textFg}${s.text}`);
	if (s.suffix) parts.push(`${textFg}${s.suffix}`);
	const inner = parts.length ? parts.join(" ") : "";
	const reset = parts.length ? RESET_FG : "";
	return `${rgbBg(ground)}${inner}${reset}${RESET_BG}`;
}

interface RSeg {
	text: string;
	width: number;
	seg?: Segment;
}

// Final-fit helper: the rendered bar line must never exceed the terminal width,
// and the model pill sits at the right end, so when the stitched line overflows
// after all in-train shrinking and messages pruning, this keeps the RIGHT-most
// `width` columns (the model) and drops leading overflow with an elision mark.
// When the line already fits it is returned unchanged.
const ELLIPSIS = "\u2026";
function clipKeepRight(line: string, width: number): string {
	const w = visibleWidth(line);
	if (w <= width) return line;
	if (width <= 0) return "";
	if (width === 1) return ELLIPSIS;
	return `${ELLIPSIS}${trailingText(line, width - 1)}`;
}

// Take up to `budget` visible columns from the right (tail) end of an ANSI
// colored string, dropping leading overflow. ANSI escapes cost zero visible
// width so they flow through; printable cells each consume one column. Walks
// the string once from its end until the budget is spent.
function trailingText(s: string, budget: number): string {
	if (budget <= 0) return "";
	// Decompose the ANSI string into visible cells (each cell keeps its
	// preceding ANSI escape runs, which cost 0 columns), then take the tail.
	// The lift avoids the reverse-scan ambiguity when two SGR escapes abut: a
	// trailing 'm' that begins a new escape would otherwise be misread as a cell.
	return takeDisplayTail(s, budget);
}

function renderSide(ids: string[], segs: Map<string, Segment>, settings: Settings, theme: Theme): RSeg[] {
	const out: RSeg[] = [];
	for (const id of ids) {
		const s = segs.get(id);
		if (!s || !s.visible) continue;
		const t = settings.barStyle === "coralline" ? renderPill(s, settings, theme) : renderSegment(s, settings, theme);
		out.push({ text: t, width: visibleWidth(t), seg: s });
	}
	return out;
}

function shrinkWidest(arr: RSeg[], overflow: number): void {
	// model pill is never shrunk: its full name must stay visible.
	let wi = arr.findIndex((r) => r.seg?.id !== "model");
	if (wi < 0) return;
	for (let i = wi + 1; i < arr.length; i++) {
		if (arr[i]!.seg?.id === "model") continue;
		if (arr[i]!.width > arr[wi]!.width) wi = i;
	}
	const s = arr[wi]!;
	const tgt = Math.max(1, s.width - overflow);
	// Mutate the slot's own fields: arr shares element objects with the left/right
	// arrays (built via left.concat(right)), so replacing only arr[wi] leaves the
	// underlying train array untouched and the shrink never takes effect. Updating
	// the object's fields keeps both views in sync so the next joinPills reuses the
	// shrunk text and width.
	s.text = truncateToWidth(s.text, tgt, "\u2026");
	s.width = tgt;
}

type FastTier = "off" | "fast" | "ultrafast";
const FAST_TIER_STYLES = {
	off: { label: "Off", color: "muted" },
	fast: { label: "Fast", color: "success" },
	ultrafast: { label: "Ultrafast", color: "accent" },
} as const satisfies Record<FastTier, { label: string; color: string }>;
const FAST_TIER_READER = Symbol.for("axum.fast-service-tier.read");
const PROVIDER_TRANSPORT_READER = Symbol.for("axum.provider-transport.read");
const modelsConfigPath = join(agentDir, "models.json");
const TRANSPORT_LABELS = { sse: "Stream", websocket: "WebSocket" } as const;
const CONFIG_REDRAW_DELAY_MS = 30;
const CONFIG_POLL_FALLBACK_MS = 250;

function getFastTier(model: ExtensionContext["model"]): FastTier | undefined {
	if (!model) return undefined;
	type FastTierReader = (model: NonNullable<ExtensionContext["model"]>) => FastTier | undefined;
	const readTier = (globalThis as typeof globalThis & Record<symbol, FastTierReader | undefined>)[FAST_TIER_READER];
	try {
		return readTier?.(model);
	} catch {
		// A broken config must not stop the status bar or display a false Off.
		return undefined;
	}
}

function getTransportLabel(model: ExtensionContext["model"]): string | undefined {
	if (!model) return undefined;
	type TransportReader = (model: NonNullable<ExtensionContext["model"]>) => keyof typeof TRANSPORT_LABELS | undefined;
	const readTransport = (globalThis as typeof globalThis & Record<symbol, TransportReader | undefined>)[PROVIDER_TRANSPORT_READER];
	try {
		const transport = readTransport?.(model);
		return transport && TRANSPORT_LABELS[transport];
	} catch {
		// Do not advertise a saved transport when its config cannot be read.
		return undefined;
	}
}

interface CodexStatusLabels {
	fast?: string;
	transport?: string;
}

interface StatusField {
	label: string;
	value: string;
	color?: Rgb;
}

// Keep the compact two-row contract on standard terminal widths.
const CODEX_PANEL_MIN_COLUMNS = 161;

function renderCodexPanel(segs: Map<string, Segment>, settings: Settings, width: number, status: CodexStatusLabels): string[] | undefined {
	const { fast: fastLabel, transport: transportLabel } = status;
	if (width < CODEX_PANEL_MIN_COLUMNS) return;
	const configured = new Set([...settings.left, ...settings.right]);
	const part = (id: string) => {
		const segment = segs.get(id);
		return segment?.visible ? [segment.text, segment.suffix].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() : "";
	};
	const fields: (StatusField & { id?: string })[] = [
		{ label: "PROJECT", value: uaShortLabel(getUserAgent()).replace(/\s+/g, " ").trim() || "—", color: [124, 174, 121] },
		{ id: "git-branch", label: "BRANCH", value: part("git-branch") || "—", color: [93, 161, 224] },
		{ id: "messages", label: "TURN", value: part("messages") || "#0", color: [93, 161, 224] },
		{ id: "model", label: "MODEL", value: part("model") || "—", color: [220, 180, 66] },
		{ id: "thinking", label: "PRIORITY", value: part("thinking") || "—", color: [185, 125, 216] },
		{ label: "SPEED", value: fastLabel ?? "—", color: [53, 214, 217] },
	];
	const usage = segs.get("context-usage")?.bar;
	const metrics: StatusField[] = [
		{ label: "TOKEN RATE", value: part("tps") || "— t/s" },
		{ label: "TOTAL COST", value: part("session-cost") || "—" },
	];
	if (configured.delete("context-usage")) metrics.push({ label: "CONTEXT LEFT", value: usage === undefined ? "—" : `${Math.max(0, 100 - usage)}%` });
	configured.delete("context-tokens");
	for (const id of ["tps", "balance", "session-cost", "user-agent"]) configured.delete(id);
	const configuredFields = fields.filter(field => !field.id || configured.delete(field.id));
	const balance = part("balance");
	const details = [balance && `BALANCE: ${balance}`, ...Array.from(configured, part)].filter(Boolean);
	const gutter = 1;
	const budget = width - 2 * gutter;
	const gap = "  ";
	const fieldText = ({ label, value, color }: StatusField) => `${color ? `${rgbFg(color)}${label}:${RESET_FG}` : `${label}:`} ${value}`;
	const labels = configuredFields.map(fieldText);
	const center = (value: string, columns: number) => {
		const pad = columns - visibleWidth(value);
		const before = Math.floor(pad / 2);
		return " ".repeat(before) + value + " ".repeat(pad - before);
	};
	const metricWidths = metrics.map(({ label, value }) => Math.max(label.length + 1, visibleWidth(value)));
	const metricText = (labels: boolean) => metrics.map(({ label, value }, index) => center(labels ? `${label}:` : value, metricWidths[index]!)).join(gap);
	const metricTitle = "METRICS:";
	const metricHeader = metricText(true);
	const row = (line: string) => " ".repeat(gutter) + line.trimEnd();
	const valueStart = budget - visibleWidth(metricHeader);
	const maxStatusWidth = valueStart - metricTitle.length - 2 * gap.length;
	const baseStatus = labels.join(gap);
	const statusWithTransport = transportLabel ? `${baseStatus}${gap}${transportLabel}` : baseStatus;
	const transportFits = visibleWidth(statusWithTransport) <= maxStatusWidth;
	const left = transportFits ? statusWithTransport : baseStatus;
	const baseDetail = details.join(gap);
	const detailWithTransport = details.concat(transportLabel ?? []).join(gap);
	const detail = !transportFits && visibleWidth(detailWithTransport) + gap.length <= valueStart ? detailWithTransport : baseDetail;
	if (visibleWidth(left) > maxStatusWidth || visibleWidth(detail) + gap.length > valueStart) return;
	const spacing = " ".repeat(valueStart - visibleWidth(left) - metricTitle.length - gap.length);
	const padding = " ".repeat(valueStart - visibleWidth(detail));
	return [row(`${left}${spacing}${metricTitle}${gap}${metricHeader}`), row(`${detail}${padding}${metricText(false)}`)];
}

function renderCodexBar(segs: Map<string, Segment>, settings: Settings, width: number, statusLabels: CodexStatusLabels): string[] {
	const { fast: fastLabel, transport: transportLabel } = statusLabels;
	if (width < 2) return []; // A terminal needs two columns to display a wide grapheme.
	const configured = new Set([...settings.left, ...settings.right]);
	const order = new Set(["tps", "balance", "model", "context-usage", ...configured]);
	const labels: string[] = [];
	for (const id of order) {
		if (id === "context-tokens" || id === "user-agent" || id === "session-cost") continue;
		const segment = segs.get(id);
		let text: string | undefined;
		if (id === "tps") text = segment?.text || "— t/s";
		else if (segment?.visible && (id === "balance" || configured.has(id))) {
			if (id === "context-usage") {
				text = segment.bar === undefined ? "context unknown" : `${Math.max(0, 100 - segment.bar)}%`;
			} else text = [segment.text, segment.suffix].filter(Boolean).join(" ");
		}
		const label = text?.replace(/\s+/g, " ").trim();
		if (!label) continue;
		labels.push(label);
	}

	const separator = " · ";
	const line = labels.join(separator);
	const lineWidth = visibleWidth(line);
	const ua = uaShortLabel(getUserAgent()).replace(/\s+/g, " ").trim();
	const uaWidth = visibleWidth(ua);
	const badges = [fastLabel, transportLabel].filter(Boolean).join(separator);
	const combined = [line, ua, badges].filter(Boolean).join(separator);
	const combinedWidth = visibleWidth(combined);
	if (combinedWidth <= width) {
		return [combinedWidth + 2 <= width ? ` ${combined} ` : combined];
	}

	const status = lineWidth + 2 <= width ? ` ${line} ` : truncateToWidth(line, width, "…");
	for (const suffix of [badges, fastLabel]) {
		if (!suffix) continue;
		const gap = width - uaWidth - visibleWidth(suffix);
		if (gap >= (ua ? 1 : 0)) return [status, ua + " ".repeat(gap) + suffix];
	}
	return ua ? [status, truncateToWidth(ua, width, "…")] : [status];
}

export function renderBar(segs: Map<string, Segment>, settings: Settings, theme: Theme, width: number, model?: ExtensionContext["model"]): string[] {
	const transport = getTransportLabel(model);
	if (settings.appearance === "codex") {
		const tier = getFastTier(model);
		const style = tier ? FAST_TIER_STYLES[tier] : undefined;
		const labels = { fast: style && theme.fg(style.color, style.label), transport };
		return renderCodexPanel(segs, settings, width, labels) ?? renderCodexBar(segs, settings, width, labels);
	}
	const lineLeft = settings.left;
	const lineRight = settings.right;
	const singleLine = renderLine(lineLeft, lineRight, segs, settings, theme, width, transport);
	return [singleLine];
}


// Render the single bar line. The context-usage segment is elastic: it sits
// between the left train and the right train and expands to fill all leftover
// columns so the bar spans the full width. The messages count (`#N`) and the
// per-message token counts (`↑/↓`) live in their own separate pills in the
// right and left trains; the left/right trains keep their rounded outer caps
// (U+E0B6 / U+E0B4) and meet the elastic segment via the powerline separator
// (U+E0B0) so all bg blocks flow into one continuous shape. Non-pill style
// falls back to plain space-separated segments with the elastic gap as spaces.
function renderLine(lineLeft: string[], lineRight: string[], segs: Map<string, Segment>, settings: Settings, theme: Theme, width: number, transport?: string): string {
	const pill = settings.barStyle === "coralline";
	// Split the elastic context-usage segment out of the left train; it is rendered
	// separately as the expanding middle block. The token count and messages
	// count are separate pills and are not part of this elastic block.
	const elasticId = "context-usage";
	const fixedLeft = lineLeft.filter((id) => id !== elasticId);
	const hasElastic = lineLeft.includes(elasticId);
	let left = renderSide(fixedLeft, segs, settings, theme);
	let right = renderSide(lineRight, segs, settings, theme);
	const elastic = hasElastic ? segs.get(elasticId) : undefined;
	// Pre-compute the elastic block's minimum so the right-train pruning
	// decision below can budget against it.
	const ellMin = hasElastic ? elasticMinWidth(elastic, segs, theme, settings) : 0;
	const minGap = hasElastic ? 0 : 1;
	// Goal-driven pruning: hide low-priority segments in order until fit.
	// Priority (low first): thinking < context-tokens < messages.
	// model is never hidden; pruning runs before shrink pass. tps is not
	// listed: it lives on its own aboveEditor row, not in the bar trains.
	const SACRIFICE_IDS = ["thinking", "context-tokens", "messages"] as const;

	function trainNeed(l: RSeg[], r: RSeg[]): number {
		const tw = l.reduce((a, s) => a + s.width, 0) + r.reduce((a, s) => a + s.width, 0);
		const c = pill ? (l.length > 0 ? 1 : 0) + (r.length > 0 ? 1 : 0) : 0;
		const j = pill
			? Math.max(0, l.length - 1) + Math.max(0, r.length - 1)
			: (Math.max(0, l.length - 1) + Math.max(0, r.length - 1)) * 1;
		const s = hasElastic ? (l.length > 0 ? 1 : 0) + (r.length > 0 ? 1 : 0) : 0;
		return tw + c + j + s + ellMin + minGap;
	}

	if (transport) {
		const segment: Segment = { id: "provider-transport", text: transport, visible: true };
		const text = theme.fg("text", transport);
		const withTransport = [...right, { text, width: visibleWidth(text), seg: segment }];
		if (trainNeed(left, withTransport) <= width) right = withTransport;
	}

	let pruneNeed = trainNeed(left, right);
	if (pruneNeed > width) {
		for (const id of SACRIFICE_IDS) {
			const li = left.findIndex((x) => x.seg?.id === id);
			if (li >= 0) {
				left.splice(li, 1);
				pruneNeed = trainNeed(left, right);
				if (pruneNeed <= width) break;
				continue;
			}
			const ri = right.findIndex((x) => x.seg?.id === id);
			if (ri >= 0) {
				right.splice(ri, 1);
				pruneNeed = trainNeed(left, right);
				if (pruneNeed <= width) break;
			}
		}
	}
	const all = left.concat(right);
	// Fixed-width cost of the two trains: caps at the outer ends (U+E0B6/E0B4)
	// and a separator (U+E0B0) at every shared boundary, plus one column joining
	// each train to the elastic block. Non-pill style joins on plain spaces
	// (1 column each) and has no caps.
	const trainCaps = pill ? (left.length > 0 ? 1 : 0) + (right.length > 0 ? 1 : 0) : 0;
	const innerJoints = pill ? Math.max(0, left.length - 1) + Math.max(0, right.length - 1) : (Math.max(0, left.length - 1) + Math.max(0, right.length - 1)) * 1;
	const elasticSeams = hasElastic ? (left.length > 0 ? 1 : 0) + (right.length > 0 ? 1 : 0) : 0;
	const trainW = all.reduce((a, s) => a + s.width, 0);
	const need = trainW + trainCaps + innerJoints + elasticSeams + ellMin + minGap;
	if (need > width) {
		let overflow = need - width;
		for (let i = 0; i < all.length && overflow > 0; i++) {
			shrinkWidest(all, overflow);
			overflow = all.reduce((a, s) => a + s.width, 0) + trainCaps + innerJoints + elasticSeams + ellMin + minGap - width;
		}
	}
	const l = left.length ? joinPills(left, pill, theme, /*leftCap*/ true, /*rightCap*/ !hasElastic && right.length === 0) : { text: "", width: 0 };
	const r = right.length ? joinPills(right, pill, theme, /*leftCap*/ !hasElastic && left.length === 0, /*rightCap*/ true) : { text: "", width: 0 };
	if (!hasElastic) {
		const pad = Math.max(minGap, width - l.width - r.width);
		return clipKeepRight(`${l.text}${" ".repeat(pad)}${r.text}`, width);
	}
	// Elastic block: fill everything between the trains. Its width is whatever
	// remains after the trains and their seams, floored to its minimum.
	const elasticW = Math.max(ellMin, width - l.width - r.width - (left.length > 0 ? 1 : 0) - (right.length > 0 ? 1 : 0));
	const e = renderElastic(elastic, segs, theme, settings, pill, elasticW, /*leftSeam*/ left.length > 0, /*rightSeam*/ right.length > 0);
	// Stitch: left train | seam | elastic | seam | right train.
	let parts: string[] = [];
	if (left.length > 0) {
		parts.push(l.text);
		if (pill) parts.push(seamInto(elastic, left[left.length - 1]!.seg, theme));
		else parts.push(" ");
	}
	parts.push(e.text);
	if (right.length > 0) {
		if (pill) parts.push(seamInto(right[0]!.seg, elastic, theme));
		else parts.push(" ");
		parts.push(r.text);
	}
	return clipKeepRight(parts.join(""), width);
}

// Stitch rendered pill segments into one train. leftCap/rightCap choose
// which outer ends get a rounded cap (U+E0B6 / U+E0B4): only the train's
// true left end and true right end round off, while shared boundaries
// between adjacent pills use the powerline separator (U+E0B0) carrying the
// previous ground as foreground (forms the notch) and the next ground as
// background (the transition), so two bg blocks merge into one shape. In
// non-pill style segments are joined by plain spaces.
interface Train { text: string; width: number }
function joinPills(arr: RSeg[], pill: boolean, theme: Theme, leftCap: boolean, rightCap: boolean): Train {
	if (arr.length === 0) return { text: "", width: 0 };
	if (!pill) {
		const text = arr.map((s) => s.text).join(" ");
		return { text, width: visibleWidth(text) };
	}
	// Each train has a rounded left cap (U+E0B6) at its first pill and a
	// rounded right cap (U+E0B4) at its last; adjacent pills inside the train
	// meet at a separator triangle (U+E0B0). Each cap/sep is 1 visible column,
	// so the final width = caps + sum(segWidth) + joints.
	let parts: string[] = [];
	let widthSum = 0;
	if (leftCap && arr.length > 0) {
		const firstGround = segGround(arr[0]!.seg);
		const firstFg = firstGround ? rgbFg(firstGround) : "";
		parts.push(`${firstFg}${CAP_L}${RESET_FG}`);
		widthSum += 1;
	}
	for (let i = 0; i < arr.length; i++) {
		if (i > 0) {
			// Separator between the previous pill and this one: foreground is
			// the previous pill's ground (dints the triangle into the last
			// block) and background is this pill's ground (starts the new
			// block), so the two colored grounds flow through the glyph.
			const prevGround = segGround(arr[i - 1]!.seg);
			const prevFg = prevGround ? rgbFg(prevGround) : "";
			const curGround = segGround(arr[i]!.seg);
			const curBg = curGround ? rgbBg(curGround) : "";
			parts.push(`${prevFg}${curBg}${SEP}${RESET_BOTH}`);
			widthSum += 1;
		}
		parts.push(arr[i]!.text);
		widthSum += arr[i]!.width;
	}
	if (rightCap && arr.length > 0) {
		const lastGround = segGround(arr[arr.length - 1]!.seg);
		const lastFg = lastGround ? rgbFg(lastGround) : "";
		parts.push(`${lastFg}${CAP_R}${RESET_BOTH}`);
		widthSum += 1;
	}
	return { text: parts.join(""), width: widthSum };
}

// Minimum width of the elastic context-usage block: just its percent text
// plus, in pill style, the two outer cap/seam columns. The messages count is
// no longer part of this block (it is a separate right-side pill).
function elasticMinWidth(elastic: Segment | undefined, _segs: Map<string, Segment>, _theme: Theme, _settings: Settings): number {
	const pctTxt = elastic?.suffix ?? "0%";
	const hasGround = elastic ? Boolean(segGround(elastic)) : false;
	return visibleWidth(pctTxt) + (hasGround ? 2 : 0);
}

// Render the elastic context-usage block at a target visible width. Its body
// is the percent text horizontally centered, with space padding split evenly
// on both sides so the block spans the whole gap between the left and right
// trains while the percentage reads dead-center. In pill style the block is
// a warm RGB ground carrying the host text; if leftSeam/rightSeam are false
// the corresponding outer end gets a rounded cap (U+E0B6 / U+E0B4) instead
// of being joined by a separator to a neighboring train. The messages count
// is rendered as its own separate pill in the right train, separated from
// this block by a powerline seam.
function renderElastic(elastic: Segment | undefined, _segs: Map<string, Segment>, theme: Theme, _settings: Settings, pill: boolean, targetW: number, leftSeam: boolean, rightSeam: boolean): Train {
	const pctTxt = elastic?.suffix ?? "";
	const textFg = theme.getFgAnsi("text");
	const ground = elastic ? segGround(elastic) : undefined;
	if (!pill || !ground) {
		const padW = Math.max(0, targetW - visibleWidth(pctTxt));
		const lPad = Math.floor(padW / 2);
		const rPad = Math.max(0, padW - lPad);
		const text = `${textFg}${" ".repeat(lPad)}${pctTxt}${" ".repeat(rPad)}${RESET_FG}`;
		return { text, width: visibleWidth(text) };
	}
	const bg = rgbBg(ground);
	const caps = (leftSeam ? 0 : 1) + (rightSeam ? 0 : 1);
	const innerW = Math.max(0, targetW - caps);
	const leftCapTxt = leftSeam ? "" : `${rgbFg(ground)}${CAP_L}${RESET_FG}`;
	const rightCapTxt = rightSeam ? "" : `${rgbFg(ground)}${CAP_R}${RESET_BOTH}`;
	const padW = Math.max(0, innerW - visibleWidth(pctTxt));
	const lPad = Math.floor(padW / 2);
	const rPad = Math.max(0, padW - lPad);
	const body = `${bg}${textFg}${" ".repeat(lPad)}${pctTxt}${" ".repeat(rPad)}${RESET_FG}${RESET_BG}`;
	return { text: `${leftCapTxt}${body}${rightCapTxt}`, width: targetW };
}

// Powerline separator (U+E0B0) joining two colored blocks: foreground is the
// source block's ground (dints the triangle into the last block) and
// background is the destination block's ground (starts the new block), so the
// two grounds flow into each other through the glyph.
function seamInto(toSeg: Segment | undefined, fromSeg: Segment | undefined, theme: Theme): string {
	const toGround = segGround(toSeg);
	const fromGround = segGround(fromSeg);
	const fromFg = fromGround ? rgbFg(fromGround) : "";
	const toBg = toGround ? rgbBg(toGround) : "";
	return `${fromFg}${toBg}${SEP}${RESET_BOTH}`;
}

// ---------------------------------------------------------------------------
// Producers
// ---------------------------------------------------------------------------

function segEqual(a: Segment | undefined, b: Segment): boolean {
	// Fast struct compare via field concatenation; avoids per-field checks.
	return (
		a !== undefined &&
		a.text === b.text &&
		a.suffix === b.suffix &&
		a.icon === b.icon &&
		a.color === b.color &&
		a.bg === b.bg &&
		a.bar === b.bar &&
		a.barSegments === b.barSegments
	);
}

function fmtTokens(n: number): string {
	// All counts carry a k/M magnitude suffix so every token field reads with
	// its unit, including the zero placeholder (0 -> "0.0k"). The <10k band
	// keeps one decimal so sub-thousand counts still show a magnitude (523 ->
	// "0.5k") instead of a unit-less bare integer.
	if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
	if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
	if (n < 10_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
	return `${Math.round(n / 1_000_000)}M`;
}

export function gitBranch(cwd: string): string | undefined {
	let dir = cwd;
	try {
		while (true) {
			const dotGit = join(dir, ".git");
			if (existsSync(dotGit)) {
				const stats = statSync(dotGit);
				let headPath: string | undefined;
				if (stats.isDirectory()) {
					headPath = join(dotGit, "HEAD");
				} else if (stats.isFile()) {
					const match = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf-8"));
					if (!match) return undefined;
					const gitDir = match[1];
					headPath = join(isAbsolute(gitDir) ? gitDir : resolve(dir, gitDir), "HEAD");
				}
				if (!headPath) return undefined;
				const head = readFileSync(headPath, "utf-8").trim();
				return head.startsWith("ref: refs/heads/") ? head.slice(16) : head.slice(0, 8);
			}
			const parent = dirname(dir);
			if (parent === dir) return undefined;
			dir = parent;
		}
	} catch {
		return undefined;
	}
}

// SVN detection: walk up from cwd looking for a ".svn" metadata dir.
// SVN >=1.7 keeps a single ".svn" at the working copy root, so ascent is
// required. Pure directory-stat probe, no subprocess spawn (matches the
// lightweight file-only style of gitBranch). svn outranks git wherever both
// apply; see emitGit for the precedence order.
function isSvn(cwd: string): boolean {
	let dir = cwd;
	try {
		while (true) {
			const svnDir = join(dir, ".svn");
			if (existsSync(svnDir) && statSync(svnDir).isDirectory()) return true;
			const parent = dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
	} catch {
		// stat failures are rare; treat as "not svn" and fall through to git.
	}
	return false;
}

// git working-tree dirty probe (zero-subprocess heuristic).
// Mini Reimu (博丽灵梦) working indicator: 3-line half-body ASCII in warm palette B.
// Frames carry inline ANSI colors + newlines; host Loader renders them verbatim.
const RIBBON = "\x1b[38;2;240;198;116m";
const FACE   = "\x1b[38;2;206;145;120m";
const HAIR   = "\x1b[38;2;178;148;187m";
const RST    = "\x1b[39m";
const REIMU_FRAMES: string[] = [
	`${RIBBON}＊${RST}${HAIR}～${RST}\n${FACE}(・ω・)${RST}`,
	`${RIBBON} ✦${RST}${HAIR}～${RST}\n${FACE}(・ω・)${RST}`,
	`${RIBBON}＋${RST}${HAIR}～～${RST}\n${FACE}(・ー・)${RST}`,
	`${RIBBON}＊${RST}${HAIR}～${RST}\n${FACE}(・ω・)${RST}`,
];
const REIMU_INTERVAL_MS = 280;
const CODEX_WORKING_FRAMES = ["·", "•", "·"];

// Working timer: the working row is a single left-anchored Loader whose
// message text is the only host-exposed writable face. The elapsed duration
// is appended to that message and right-aligned by padding with spaces to
// the viewport width. Seconds are not left-padded so brackets hug the digit.
// A 1-second setInterval drives real-time ticking so the count advances even
// during pure-thinking stretches with no streaming events.
const WORKING_TIMER_INTERVAL_MS = 1000;
function fmtElapsed(ms: number): string {
	const s = Math.floor(ms / 1000);
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	const rs = s % 60;
	if (m < 60) return `${m}m${String(rs).padStart(2, "0")}s`;
	const h = Math.floor(m / 60);
	return `${h}h${String(m % 60).padStart(2, "0")}m`;
}


// ---------------------------------------------------------------------------
// Extension
// ---------------------------------------------------------------------------

export default function (pi: ExtensionAPI): void {
	const segs = new Map<string, Segment>();
	let settings: Settings = DEFAULTS;
	let currentCtx: ExtensionContext | undefined;
	let dirty = false;
	let lastContextSampleAt = Number.NEGATIVE_INFINITY;
	let cachedContextUsage: ContextUsage | undefined;
	let streamingContextChars = 0;

	// --- /history: overlay picker for deleting up-arrow prompt history ---
	pi.registerCommand("history", {
		description: "Open the prompt-history picker (move: arrows, toggle: Space, select all: Ctrl+A, delete: Enter, close: Esc)",
		handler: async (_args: string, ctx: ExtensionContext) => {
			if (!ctx.hasUI || typeof ctx.ui.custom !== "function") return;
			refreshPromptHistory();
			if (projectPromptHistory.length === 0) {
				ctx.ui.notify("prompt history is empty", "info");
				return;
			}
			const result = await ctx.ui.custom(
				(_tui: TUI, _theme: EditorTheme, _keybindings: KeybindingsManager, done: (r: { deleted: number } | undefined) => void) =>
					new PromptHistoryPicker(done),
				{ overlay: true, overlayOptions: { width: "80%", minWidth: 40, maxHeight: "60%" } },
			);
			if (result && result.deleted > 0) {
				ctx.ui.notify(`deleted ${result.deleted} prompt history ${result.deleted === 1 ? "entry" : "entries"}`, "info");
			}
		},
	});


	// --- Header (merged from pi-header) state + installation ---
	// Skills / extensions probed once per session start and cached for the
	// render factory. The host caches the rendered header lines by width until
	// invalidate() fires, so probing here (not in render) keeps it cheap.
	let skillsCache: string[] = [];
	let commandsCache: string[] = [];
	function installHeader(ctx: ExtensionContext): void {
		if (!ctx.hasUI) return;
		// Drop the previous session's loaded-resources snapshot so a /new or reload
		// session never flashes stale context/skills/extensions data; the kernel
		// patch rewrites it after this session's loaded-resources run.
		globalScope.__axumLoadedResources = undefined;
		// Skills/commands probes still run on every start; the header's
		// context/skills/extensions lists come from the kernel snapshot.
		skillsCache = detectSkills(ctx.cwd);
		commandsCache = getBundledCommands(pi);
		const headerCwd = ctx.cwd;
		welcomeGlyph = WELCOME_GLYPHS[Math.floor(Math.random() * WELCOME_GLYPHS.length)] ?? DEFAULT_WELCOME_GLYPH;
		ctx.ui.setHeader(() => {
			let cachedWidth: number | undefined;
			let cachedLines: string[] = [];
			return {
				render: (width: number): string[] => {
					if (width !== cachedWidth) {
						cachedWidth = width;
						cachedLines = renderHeader(width, commandsCache, headerCwd);
					}
					return cachedLines;
				},
				invalidate(): void {
					cachedWidth = undefined;
					cachedLines = [];
				},
			};
		});
		// Replace the solid-rule input box with a dashed-rule editor. The
		// factory preserves all default editor wiring (keybindings,
		// autocomplete, onSubmit) since interactive-mode copies them onto our
		// instance after creation.
		ctx.ui.setEditorComponent((tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) => {
			const editor = dashedEditorFactory(tui, theme, keybindings);
			editor.appearance = settings.appearance ?? "classic";
			return editor;
		});
	}

	// Working-row elapsed timer lifecycle. A 1-second interval drives the
	// real-time tick; it runs only between agent_start and agent_settled and
	// reuses the captured context. The host working message is the only
	// writable face, so the duration is appended and right-aligned to the
	// terminal width for a stable right anchor.
	// Working-row elapsed timer lifecycle. A 1-second interval drives the
	// real-time tick; it runs only between agent_start and agent_settled and
	// reuses the captured context. The host working message is the only
	// writable face. The default message ("Working...") is preserved and the
	// elapsed duration is appended right after it, separated by a single
	// space so the time reads immediately next to "Working" on the same line.
	let workingTimerId: ReturnType<typeof setInterval> | undefined;
	function startWorkingTimer(): void {
		stopWorkingTimer();
		const start = Date.now();
		const tick = (): void => {
			if (!currentCtx?.hasUI) return;
			const elapsed = fmtElapsed(Date.now() - start);
			// Preserve the default "Working..." label and tack the duration on
			// behind it, tight (one space) so the time hugs "Working" as asked.
			currentCtx.ui.setWorkingMessage(`Working... (${elapsed})`);
		};
		tick();
		workingTimerId = setInterval(tick, WORKING_TIMER_INTERVAL_MS);
	}
	function stopWorkingTimer(): void {
		if (workingTimerId !== undefined) clearInterval(workingTimerId);
		workingTimerId = undefined;
		if (currentCtx?.hasUI) currentCtx.ui.setWorkingMessage();
	}

	// Register API surface for other extensions (kept compatible with the
	// upstream event contract so segment emitters keep working transparently).
	pi.events.on("pi-bar:register-segment", (data: unknown) => {
		const ev = data as RegEvent;
		if (!ev?.id) return;
		// Segment catalog is implicit here: any id emitted via update appears.
		// We keep a hidden entry so renderSide can find it once data arrives.
		if (!segs.has(ev.id)) segs.set(ev.id, { id: ev.id, visible: false });
	});

	pi.events.on("pi-bar:update", (data: unknown) => {
		const ev = data as SegEvent;
		if (!ev?.id) return;
		const id = ev.id;
		if (!ev.text && !ev.suffix && ev.bar === undefined) {
			if (segs.delete(id)) dirty = true;
			return;
		}
		const next: Segment = {
			id,
			text: ev.text ?? "",
			suffix: ev.suffix,
			icon: ev.icon,
			color: ev.color,
			bg: ev.bg,
			bar: ev.bar,
			barSegments: ev.barSegments,
			visible: !!(ev.text || ev.suffix || ev.bar !== undefined),
		};
		if (segEqual(segs.get(id), next)) return;
		segs.set(id, next);
		dirty = true;
	});

	// --- Built-in producers ---

	// Cache the last cwd probed by emitGit: branch/path probing touches the
	// filesystem (isSvn ascent + readFileSync(.git/HEAD)), and a bash tool
	// result only changes cwd if the shell actually `cd`'d, which is rare.
	// Re-probing when cwd is unchanged is pure waste, so skip it.
	let lastGitCwd: string | undefined;
	function runEmitGit(ctx: ExtensionContext): void {
		if (lastGitCwd === ctx.cwd) return;
		lastGitCwd = ctx.cwd;
		emitGit(ctx);
	}

	function emitGit(ctx: ExtensionContext): void {
		// Precedence: svn > git > empty.
		// svn outranks git: a working copy checked out under a git repo shows "svn".
		if (isSvn(ctx.cwd)) {
			emitBarUpdate({ id: "git-branch", text: "svn", color: "mdHeading" });
			return;
		}
		const b = gitBranch(ctx.cwd);
		if (!b) {
			emitBarUpdate({ id: "git-branch", text: undefined });
			return;
		}
		emitBarUpdate({ id: "git-branch", text: b, color: "mdHeading" });
	}


	// Session totals cache: getEntries() returns a shallow copy of an
	// append-only array (entries cannot be modified or deleted — see
	// SessionManager contract), so the running totals survive across calls.
	// Each emitTokens call resumes from the cached index instead of rescanning
	// the whole history, turning the per-turn cost from O(history) → O(new).
	let tokenCache: { idx: number; cost: number; msgCount: number } | undefined;

	// Reasoning strength: emit the model's current thinking level as a small
	// pill that always shows the current setting ("high" / "off" / "xhigh" /
	// ...). The segment stays visible at all times so the bar always reflects
	// what the runtime is configured to do; the prior tokens-up display that
	// lived in this slot is fully replaced. The host fires
	// ThinkingLevelSelectEvent on every cycle, so the displayed level stays
	// in sync without polling.
	function sessionThinkingLevel(ctx: ExtensionContext): string | undefined {
		const entries = ctx.sessionManager.getBranch();
		for (let i = entries.length - 1; i >= 0; i--) {
			const entry = entries[i] as { type?: string; thinkingLevel?: string };
			if (entry.type === "thinking_level_change" && typeof entry.thinkingLevel === "string") {
				return entry.thinkingLevel;
			}
		}
		return undefined;
	}

	function emitThinking(ctx: ExtensionContext, announcedLevel?: string): void {
		const level = pi.getThinkingLevel?.() ?? announcedLevel ?? ctx.thinkingLevel ?? sessionThinkingLevel(ctx) ?? "off";
		emitBarUpdate({ id: "thinking", text: level, color: "text" });
	}

	function emitTokens(ctx: ExtensionContext): void {
		let cost = 0;
		let msgCount = 0;
		const entries = ctx.sessionManager.getEntries();
		const start = tokenCache?.idx ?? 0;
		// getEntries() is the append-only source of truth, but structural
		// operations (createBranchedSession) can shorten the array below the
		// cached index — when that happens the cache is stale, so reset and
		// rescan from zero.
		if (start > 0 && start > entries.length) {
			tokenCache = undefined;
		}
		const from = tokenCache?.idx ?? 0;
		if (tokenCache) {
			cost = tokenCache.cost;
			msgCount = tokenCache.msgCount;
		}
		for (let i = from; i < entries.length; i++) {
			const e = entries[i]!;
			if (e.type === "usage" || e.type === "compaction" || e.type === "branch_summary") {
				const entryCost = e.usage?.cost?.total;
				if (entryCost !== undefined && Number.isFinite(entryCost)) cost += entryCost;
			}
			if (e.type !== "message") continue;
			const m = e.message;
			if (m.role === "user") msgCount += 1;
			if (m.role !== "assistant" && m.role !== "toolResult") continue;
			const messageCost = m.usage?.cost?.total;
			if (messageCost !== undefined && Number.isFinite(messageCost)) cost += messageCost;
		}
		tokenCache = { idx: entries.length, cost, msgCount };
		emitBarUpdate({ id: "messages", text: `#${msgCount}`, color: "thinkingMedium" });
		if (settings.appearance === "codex") emitBarUpdate({ id: "session-cost", text: `$${cost.toFixed(2)}` });
	}

	// Only provider output tokens are labelled t/s; streaming characters are not tokens.

	function emitTps(ctx: ExtensionContext, label: string): void {
		tpsBorderLabel = label;
		emitBarUpdate({ id: "tps", text: tpsBorderLabel, color: "text" });
	}

	function emitTpsIdle(ctx: ExtensionContext): void {
		emitTps(ctx, "— t/s");
	}

	pi.on("message_start", async (event, ctx) => {
		if (event.message.role !== "assistant") return;
		// 新一轮请求：清空上一轮的采样点，读数回到未知态，
		// 避免把上一请求的速度当成当前速度。
		resetTpsSamples();
		lastContextSampleAt = Number.NEGATIVE_INFINITY;
		streamingContextChars = 0;
		emitTpsIdle(ctx);
	});

	pi.on("message_end", async (event, ctx) => {
		const message = event.message;
		if (message.role !== "assistant") return;
		streamingContextChars = 0;
		emitContext(ctx);
		// 请求已结束：实时采样窗口随之作废，读数改由权威平均速度给出。
		resetTpsSamples();
		// The provider timestamp precedes the HTTP request, unlike message_start
		// which can arrive only after response headers. Tools execute afterwards.
		const elapsed = Date.now() - message.timestamp;
		const output = message.usage?.output;
		if (message.stopReason === "error" || message.stopReason === "aborted"
			|| !(output > 0) || !(elapsed > 0)) {
			emitTps(ctx, "— t/s");
			return;
		}
		emitTps(ctx, `${(output / (elapsed / 1000)).toFixed(1)} t/s`);
	});


	function emitContext(ctx: ExtensionContext, stream?: { chars: number; usage?: Partial<Usage>; sample: boolean }): void {
		if (!stream || stream.sample) cachedContextUsage = ctx.getContextUsage();
		const u = cachedContextUsage;
		if (!u) {
			emitBarUpdate({ id: "context-usage", text: "", suffix: "0%", color: "syntaxString" });
			emitBarUpdate({ id: "context-tokens", text: undefined });
			return;
		}
		// The window half is always visible ("used/window"). Before the first
		// request tokens are unknown, so the pill shows the Context length
		// alone instead of the old "0.0k" placeholder.
		const windowText = fmtTokens(u.contextWindow);
		let tokens = u.tokens;
		if (stream) {
			const usage = stream.usage;
			const output = usage?.output || Math.ceil(stream.chars / CONTEXT_CHARS_PER_TOKEN);
			const input = (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0);
			// The SDK history excludes streamingMessage. Count this output once,
			// preferring provider usage; a missing input keeps the cached baseline.
			if (input > 0 || (usage?.totalTokens ?? 0) > 0) {
				tokens = Math.max(usage?.totalTokens ?? 0, input + output);
			} else if (tokens != null) {
				tokens += output;
			}
		}
		if (tokens == null) {
			emitBarUpdate({ id: "context-usage", text: "", suffix: "0%", color: "syntaxString" });
			emitBarUpdate({ id: "context-tokens", text: windowText });
			return;
		}
		const pct = Math.round((tokens / u.contextWindow) * 100);
		emitBarUpdate({
			id: "context-usage",
			text: "",
			suffix: `${pct}%`,
			bar: pct,
			color: thresholdColor(pct),
		});
		emitBarUpdate({ id: "context-tokens", text: `${fmtTokens(tokens)}/${windowText}` });
	}

	function emitModel(ctx: ExtensionContext): void {
	const m = ctx.model;
	if (!m) return;
	const raw = m.id.lastIndexOf("/") >= 0 ? m.id.slice(m.id.lastIndexOf("/") + 1) : m.id;
	emitBarUpdate({ id: "model", text: raw, color: "thinkingHigh" });
}

	// --- Stale-runtime safety -------------------------------------------------
	// pi invalidates every captured pi/ctx once the session is replaced or
	// reloaded; a later emit then throws "This extension ctx is stale after
	// session replacement or reload." The balance probe is asynchronous and can
	// outlive its session, so every bar update goes through a guard that stops
	// the bar instead of letting the error escape as an uncaught exception.
	const emitBarUpdate = createStaleSafeEmit(
		(update) => {
			pi.events.emit("pi-bar:update", update);
		},
		() => {
			stopBalancePolling();
			stopConfigWatch?.();
			currentCtx = undefined;
		},
	);

	// --- Provider balance (Codex status bar) ---
	// Probe Sub2API, New API token usage, then legacy One API billing.
	// Trust only recognized schemas; provider IDs need no special configuration.
	const balanceCache = new BalanceCache();
	const BALANCE_DEBUG = process.env.AXUM_BALANCE_DEBUG === "1";
	function debugBalance(message: string): void {
		if (BALANCE_DEBUG) console.error(`[pi-bar:balance] ${message}`);
	}
	function balanceProviderAllowed(providerId: string): boolean {
		// An empty list means "auto": probe every provider and let the response
		// schema decide. A non-empty list pins the probe to those providers.
		if (settings.balanceProviders.length === 0) return true;
		return settings.balanceProviders.includes(providerId.toLowerCase());
	}
	/**
	 * Outcome of one balance probe. The reason doubles as the diagnosis the
	 * /balance command reports when the segment stays empty.
	 */
	interface BalanceOutcome {
		shown: boolean;
		label?: string;
		scope?: string;
		provider?: string;
		reason?: string;
	}
	async function emitBalance(
		ctx: ExtensionContext,
		options: { force?: boolean; retryFailed?: boolean } = {},
	): Promise<BalanceOutcome> {
		try {
			const model = ctx.model;
			const providerId = typeof model?.provider === "string" ? model.provider : "";
			const providerBaseUrl = ctx.modelRegistry?.getProvider?.(providerId)?.baseUrl;
			const baseUrl = typeof model?.baseUrl === "string" && model.baseUrl
				? model.baseUrl
				: typeof providerBaseUrl === "string" ? providerBaseUrl : "";
			if (settings.appearance !== "codex") {
				emitBarUpdate({ id: "balance", text: undefined });
				return { shown: false, provider: providerId, reason: "appearance-not-codex" };
			}
			if (providerId === "") {
				emitBarUpdate({ id: "balance", text: undefined });
				return { shown: false, reason: "no-provider" };
			}
			if (baseUrl === "") {
				emitBarUpdate({ id: "balance", text: undefined });
				return { shown: false, provider: providerId, reason: "no-base-url" };
			}
			if (!balanceProviderAllowed(providerId)) {
				debugBalance(`provider=${providerId} skipped by balance-providers list`);
				emitBarUpdate({ id: "balance", text: undefined });
				return { shown: false, provider: providerId, reason: "provider-not-allowed" };
			}
			// The API key is resolved by pi itself (models.json entry, $ENV ref or
			// stored credential) and is only used as a request header.
			const apiKey = await ctx.modelRegistry?.getApiKeyForProvider?.(providerId);
			if (!apiKey) {
				debugBalance(`provider=${providerId} no api key`);
				emitBarUpdate({ id: "balance", text: undefined });
				return { shown: false, provider: providerId, reason: "no-api-key" };
			}
			const probe = await balanceCache.get(
				`${providerId}|${baseUrl}`,
				() => probeSub2ApiBalance({ baseUrl, apiKey }),
				{ force: options.force, retryFailed: options.retryFailed },
			);
			debugBalance(`provider=${providerId} status=${probe.status} reason=${probe.reason} label=${probe.snapshot?.label ?? "-"}`);
			const label = probe.snapshot ? `${probe.stale ? "~" : ""}${probe.snapshot.label}` : undefined;
			emitBarUpdate({ id: "balance", text: label, color: "text" });
			return probe.snapshot
				? { shown: true, label, scope: probe.snapshot.mode, provider: providerId, reason: probe.reason }
				: { shown: false, provider: providerId, reason: probe.reason };
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			debugBalance(`error=${reason}`);
			emitBarUpdate({ id: "balance", text: undefined });
			return { shown: false, reason: `error: ${reason}` };
		}
	}

	// --- Balance live polling ---
	// While the agent works the usage endpoint is polled so the balance drains
	// as tokens are consumed instead of waiting for the turn to end. Every tick
	// is a forced refresh: the success TTL would otherwise mask each poll, while
	// the negative cache still shields a broken endpoint.
	const BALANCE_POLL_INTERVAL_MS = 5000;
	let balancePollTimer: ReturnType<typeof setInterval> | undefined;
	let balanceRetryTimer: ReturnType<typeof setTimeout> | undefined;
	function stopBalancePolling(): void {
		if (balancePollTimer !== undefined) clearInterval(balancePollTimer);
		balancePollTimer = undefined;
		if (balanceRetryTimer !== undefined) clearTimeout(balanceRetryTimer);
		balanceRetryTimer = undefined;
	}
	function startBalancePolling(ctx: ExtensionContext): void {
		stopBalancePolling();
		if (settings.appearance !== "codex" || !ctx.hasUI) return;
		balancePollTimer = setInterval(() => {
			void emitBalance(ctx, { force: true });
		}, BALANCE_POLL_INTERVAL_MS);
	}

	// /balance re-probes the current provider on demand and reports why the
	// segment is empty, so a missing balance is diagnosable without a restart.
	pi.registerCommand("balance", {
		description: "手动刷新 Sub2API / New API / 旧版计费额度并报告不可用原因",
		async handler(_args: string, ctx: ExtensionContext) {
			const outcome = await emitBalance(ctx, { force: true, retryFailed: true });
			if (outcome.shown) {
				const stale = outcome.reason !== "ok";
				ctx.ui.notify(`${outcome.scope === "legacy-token" ? "令牌额度" : "余额"} ${outcome.label}（${outcome.provider}）${stale ? "，未刷新：" + outcome.reason : ""}`, stale ? "warning" : "info");
			} else {
				ctx.ui.notify(`余额不可用：${outcome.reason ?? "unknown"}（provider=${outcome.provider ?? "-"}）`, "warning");
			}
		},
	});

	// --- Render refresh (coalesced) ---

	function refresh(): void {
		if (!currentCtx?.hasUI) return;
		currentCtx.ui.setWidget(
			"pi-bar",
			(_tui: TUI, theme: Theme): Component & { dispose?(): void } => ({
				render(width: number): string[] {
					// Render reads live state; dirty only controls whether the
					// widget is re-attached. No per-refresh caching needed.
					return renderBar(segs, settings, theme, width, currentCtx?.model);
				},
				invalidate(): void {
					// Stateless renderer; nothing to clear.
				},
			}),
			{ placement: settings.placement },
		);
		dirty = false;
	}

	function flushIfDirty(): void {
		if (dirty) refresh();
	}

	let stopConfigWatch: (() => void) | undefined;
	function startConfigWatch(): void {
		stopConfigWatch?.();
		if (!currentCtx?.hasUI) return;
		const paths = [];
		if (settings.appearance === "codex" && Reflect.has(globalThis, FAST_TIER_READER)) paths.push(userAgentConfigPath);
		if (Reflect.has(globalThis, PROVIDER_TRANSPORT_READER)) paths.push(modelsConfigPath);
		if (!paths.length) return;
		const filenames = new Set(paths.map(file => basename(file)));
		let redraw: ReturnType<typeof setTimeout> | undefined;
		const queueRedraw = () => {
			clearTimeout(redraw);
			redraw = setTimeout(() => {
				dirty = true;
				flush();
			}, CONFIG_REDRAW_DELAY_MS);
			redraw.unref();
		};
		let watcher: ReturnType<typeof watch> | undefined;
		let pollTimer: ReturnType<typeof setInterval> | undefined;
		const usePolling = () => {
			watcher?.close();
			// Sample missing files before the first interval, so their creation also redraws the bar.
			const revision = () => paths.map(file => {
				try {
					const stat = statSync(file, { throwIfNoEntry: false });
					return stat && `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
				} catch { return undefined; }
			}).join("|");
			let previous = revision();
			queueRedraw();
			pollTimer = setInterval(() => {
				const current = revision();
				if (current === previous) return;
				previous = current;
				queueRedraw();
			}, CONFIG_POLL_FALLBACK_MS);
			pollTimer.unref();
		};
		try {
			// Directory watching survives atomic replacement of either config file.
			watcher = watch(agentDir, { persistent: false }, (_event, filename) => {
				if (!filename || filenames.has(filename)) queueRedraw();
			});
			watcher.once("error", usePolling);
		} catch {
			usePolling();
		}
		stopConfigWatch = () => {
			watcher?.off("error", usePolling);
			watcher?.close();
			clearInterval(pollTimer);
			clearTimeout(redraw);
			stopConfigWatch = undefined;
		};
	}

	// --- Lifecycle ---

	pi.on("session_start", async (_event, ctx) => {
		settings = loadSettings();
		currentCtx = ctx;
		startConfigWatch();
		lastContextSampleAt = Number.NEGATIVE_INFINITY;
		streamingContextChars = 0;
		if (promptHistoryError) {
			ctx.ui.notify(`pi-bar: prompt history persistence failed: ${promptHistoryError}`, "warning");
			promptHistoryError = undefined;
		}
		installHeader(ctx);
		// The status bar already carries cwd/branch/context/model/thinking; the
		// built-in footer line duplicates all of it, so replace it with an empty
		// component (same pattern as the host's border-status-editor example).
		if (ctx.hasUI) ctx.ui.setFooter(() => ({ render: () => [], invalidate: () => {} }));
		runEmitGit(ctx);
		emitTokens(ctx);
		emitContext(ctx);
		emitModel(ctx);
		emitThinking(ctx);
		emitTpsIdle(ctx);
		void emitBalance(ctx);
		// The model may not be resolved yet when the session starts; retry once
		// so the balance appears without waiting for the first turn.
		if (!ctx.model) {
			balanceRetryTimer = setTimeout(() => { void emitBalance(ctx); }, 1500);
		}
		refresh();
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		stopConfigWatch?.();
		stopWorkingTimer();
		stopBalancePolling();
		if (ctx.hasUI) {
			ctx.ui.setWidget("pi-bar", undefined);
			ctx.ui.setHeader(undefined);
			ctx.ui.setEditorComponent(undefined);
		}
		currentCtx = undefined;
		cachedContextUsage = undefined;
		streamingContextChars = 0;
		segs.clear();
		lastGitCwd = undefined;
		tokenCache = undefined;
		balanceCache.invalidate();
	});

	pi.on("model_select", async (_event, ctx) => {
		currentCtx = ctx;
		// Two providers can share a model ID but have different transport settings.
		dirty = true;
		flush();
		streamingContextChars = 0;
		lastContextSampleAt = Number.NEGATIVE_INFINITY;
		emitModel(ctx);
		emitThinking(ctx);
		emitContext(ctx);
		balanceCache.invalidate();
		void emitBalance(ctx);
	});

	pi.on("thinking_level_select", async (event, ctx) => {
		emitThinking(ctx, event.level);
		flushIfDirty();
	});

	pi.on("agent_start", async (_event, ctx) => {
		emitContext(ctx);
		if (ctx.hasUI) {
			if (settings.appearance === "codex") {
				ctx.ui.setWorkingIndicator({ frames: CODEX_WORKING_FRAMES, intervalMs: REIMU_INTERVAL_MS });
			} else {
				ctx.ui.setWorkingIndicator({ frames: REIMU_FRAMES, intervalMs: REIMU_INTERVAL_MS });
			}
			startWorkingTimer();
		}
		startBalancePolling(ctx);
		flushIfDirty();
	});

	pi.on("agent_settled", async (_event, ctx) => {
		streamingContextChars = 0;
		emitContext(ctx);
		stopWorkingTimer();
		stopBalancePolling();
		if (ctx.hasUI) {
			ctx.ui.setWorkingIndicator();
		}
	});

	pi.on("message_update", async (event, ctx) => {
		const now = Date.now();
		const delta = event.assistantMessageEvent?.delta;
		if (typeof delta === "string") streamingContextChars += delta.length;
		const sample = now - lastContextSampleAt >= CONTEXT_SAMPLE_INTERVAL_MS;
		if (sample) lastContextSampleAt = now;
		emitContext(ctx, { chars: streamingContextChars, usage: event.message?.usage, sample });
		const message = event.message;
		if (!message || message.role !== "assistant") return;
		const output = message.usage?.output;
		if (typeof output !== "number") return;
		const reading = sampleTps(output, Date.now());
		if (!reading.sampled) return;
		emitTps(ctx, reading.tps === undefined ? "— t/s" : `${reading.tps.toFixed(1)} t/s`);
	});

	pi.on("turn_start", async (_event, ctx) => {
		if (!tpsBorderLabel) emitTpsIdle(ctx);
		emitContext(ctx);
		emitModel(ctx);
	});

	for (const event of ["session_compact", "session_tree"] as const) {
		pi.on(event, async (_event, ctx) => {
			if (settings.appearance === "codex") emitTokens(ctx);
		});
	}

	pi.on("turn_end", async (_event, ctx) => {
		emitTokens(ctx);
		emitContext(ctx);
		// Consumption just landed on the provider's meter — probe fresh
		// instead of replaying the 60s success TTL.
		void emitBalance(ctx, { force: true });
	});

	pi.on("tool_result", async (event, ctx) => {
		if (event.toolName === "bash") runEmitGit(ctx);
		emitTokens(ctx);
		emitContext(ctx);
	});

	// Coalesce frequent producer bursts into a single widget re-attach per tick.
	let flushQueued = false;
	const flush = (): void => {
		if (flushQueued) return;
		flushQueued = true;
		queueMicrotask(() => {
			flushQueued = false;
			try {
				flushIfDirty();
			} catch (error) {
				if (!isStaleRuntimeError(error)) throw error;
				stopBalancePolling();
				stopConfigWatch?.();
				currentCtx = undefined;
			}
		});
	};
	pi.events.on("pi-bar:update", flush);
	pi.events.on("pi-bar:register-segment", flush);
	pi.events.on("pi-companion:thinking-changed", (event: { provider: string; model: string; level: string }) => {
		if (!currentCtx?.model || event.provider !== currentCtx.model.provider || event.model !== currentCtx.model.id) return;
		emitThinking(currentCtx, event.level);
		flushIfDirty();
	});
}
