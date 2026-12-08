// Frozen pre-removal implementation for exercising legacy session upgrades.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import { exclude, fingerprint, getTurn, matches, MAX_TURN_FILES, planRestore, recoverRestore, restoreFiles, RewindStore, type Fingerprint } from "../../plugin/pi-companion/rewind-store.ts";

const COMMIT = "axum-rewind-commit-v1";
const FILE_TOOLS = new Set(["write", "edit", "replace", "insert", "undo_last_change"]);
const UNSUPPORTED = new Set(["bash", "powershell", "ast", "debugger", "dispatch_agent"]);
const CONVERSATION = "Rewind conversation only";
const FILES = "Restore tracked files only";
const BOTH = "Restore tracked files and rewind conversation";
const CANCEL = "Cancel";
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function userTurns(ctx: ExtensionContext) {
  return ctx.sessionManager.getBranch().flatMap(entry => {
    if (entry.type !== "message" || entry.message.role !== "user") return [];
    const text = typeof entry.message.content === "string" ? entry.message.content : entry.message.content.flatMap(part => part.type === "text" ? [part.text] : []).join(" ");
    return [{ id: entry.id, parentId: entry.parentId, preview: text.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 110) || "[image or empty prompt]" }];
  });
}

function hasCommit(ctx: ExtensionContext, id: string) {
  return ctx.sessionManager.getEntries().some(entry => entry.type === "custom" && entry.customType === COMMIT && entry.data === id);
}

function openStore(ctx: ExtensionContext) {
  const file = ctx.sessionManager?.getSessionFile?.();
  if (!file) throw new Error("File rewind needs a persistent session.");
  const home = homedir();
  const configured = process.env.PI_CODING_AGENT_DIR;
  const agentDir = configured?.startsWith("~/") ? resolve(home, configured.slice(2)) : configured || resolve(home, ".pi/agent");
  return new RewindStore(ctx.cwd, file, agentDir);
}

function toolPath(tool: string, input: Record<string, unknown>, cwd: string, root: string) {
  const value = input.path ?? input.file_path;
  if (typeof value !== "string" || !value || /[\u0000-\u001f\u007f]/u.test(value)) throw new Error("Missing or unsupported explicit path");
  let path = value;
  if (tool === "write" || tool === "edit") {
    // Pi accepts @-prefixed paths and normalizes Unicode spaces. Do not infer a different target.
    if (path.startsWith("@")) path = path.slice(1);
    path = path.replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/gu, " ");
  }
  if ((tool === "write" || tool === "edit") && path.startsWith("file://")) path = fileURLToPath(path);
  if (/[\u0000-\u001f\u007f]/u.test(path)) throw new Error("Unsupported path");
  const absolute = path === "~" || path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(cwd, path);
  const sub = relative(cwd, absolute);
  return isAbsolute(sub) ? absolute : resolve(root, sub);
}

type Pending = { store: RewindStore; turn: string; path?: string; saw?: Fingerprint; excluded?: string; invalidated?: boolean };

export function registerRewind(pi: ExtensionAPI, isPlanActive = () => false) {
  const pending = new Map<string, Pending>();
  let running = false;
  let captureFailure: string | undefined;
  const warn = (ctx: ExtensionContext, error: unknown) => ctx.ui.notify(`/rewind: ${message(error)}`, "warning");

  pi.on("session_start", (_event, ctx) => {
    pending.clear(); captureFailure = undefined; running = false;
    if (!ctx.sessionManager?.getSessionFile?.()) return;
    try {
      const store = openStore(ctx);
      const journal = store.load();
      if (journal.transaction) {
        store.withLock(() => {
          const current = store.load();
          if (current.transaction) recoverRestore(store, current, current.transaction.committed === true || hasCommit(ctx, current.transaction.id));
        });
        ctx.ui.notify("Recovered an interrupted /rewind transaction.", "info");
      }
    } catch (error) { warn(ctx, error); }
  });

  pi.on("tool_call", (event, ctx) => {
    if (!FILE_TOOLS.has(event.toolName) && !UNSUPPORTED.has(event.toolName)) return;
    if (running) return { block: true, reason: "Wait for /rewind to finish." };
    if (!ctx.sessionManager?.getSessionFile?.()) return;
    const turn = ctx.sessionManager.getBranch().findLast(entry => entry.type === "message" && entry.message.role === "user")?.id;
    if (!turn || captureFailure) return;
    try {
      const store = openStore(ctx);
      const capture: Pending = { store, turn };
      if (!FILE_TOOLS.has(event.toolName) || event.parentToolCallId) {
        capture.excluded = `${event.toolName} (untracked tool)`;
      } else {
        let label = `${event.toolName} (unresolved path)`;
        try {
          const path = toolPath(event.toolName, event.input, ctx.cwd, store.root);
          label = relative(store.root, path);
          store.withLock(() => {
            const journal = store.load();
            if (journal.transaction) throw new Error("Interrupted rewind needs recovery");
            const record = getTurn(journal, turn);
            const previous = Object.hasOwn(record.files, path) ? record.files[path] : undefined;
            if (!previous && Object.keys(record.files).length >= MAX_TURN_FILES) throw new Error("File limit reached");
            const before = store.snapshot(path);
            capture.path = path;
            capture.saw = fingerprint(before);
            if (previous && (previous.after === undefined || !matches(previous.after, before))) {
              delete previous.after; // A gap invalidates this turn for the file, even if bytes match later.
              for (const other of pending.values()) if (other.path === path) other.invalidated = true;
              capture.excluded = `${label} (overlapping or intervening edit)`;
            } else {
              record.files[path] = { before: previous ? previous.before : before };
            }
            store.save(journal);
          });
        } catch (error) {
          capture.path = undefined;
          capture.excluded = `${label} (${message(error)})`;
        }
      }
      pending.set(event.toolCallId, capture);
    } catch (error) { captureFailure = message(error); warn(ctx, error); }
  });

  pi.on("tool_result", (event, ctx) => {
    const capture = pending.get(event.toolCallId);
    if (!capture) return;
    pending.delete(event.toolCallId);
    const { store, path } = capture;
    try {
      store.withLock(() => {
        const journal = store.load();
        if (journal.transaction) throw new Error("Interrupted rewind needs recovery");
        const turn = getTurn(journal, capture.turn);
        if (capture.excluded) {
          if (!event.isError || path || UNSUPPORTED.has(event.toolName)) exclude(turn, capture.excluded);
        } else if (path) {
          const edit = turn.files[path];
          try {
            if (capture.invalidated || [...pending.values()].some(other => other.path === path && other.turn === turn.id)) {
              exclude(turn, `${relative(store.root, path)} (overlapping edits)`);
            } else {
              const after = fingerprint(store.snapshot(path));
              if (event.isError && !matches(after, capture.saw!)) exclude(turn, `${relative(store.root, path)} (failed call changed file)`);
              else if (matches(after, edit.before)) delete turn.files[path];
              else edit.after = after;
            }
          } catch (error) { exclude(turn, `${relative(store.root, path)} (${message(error)})`); delete edit.after; }
        }
        if (!turn.excluded.length && !Object.keys(turn.files).length) journal.turns = journal.turns.filter(item => item !== turn);
        store.save(journal);
      });
    } catch (error) { captureFailure = message(error); warn(ctx, error); }
  });

  pi.on("agent_settled", () => pending.clear());

  pi.registerCommand("rewind", {
    description: "Preview and rewind a conversation turn or restore its tracked files",
    async handler(args, ctx) {
      if (args.trim()) { warn(ctx, "Use /rewind with no arguments."); return; }
      if (!ctx.hasUI) { warn(ctx, "Use /rewind in the interactive terminal."); return; }
      if (running || !ctx.isIdle() || ctx.hasPendingMessages()) { warn(ctx, "Wait for the current run to finish."); return; }
      running = true;
      try {
        const leaf = ctx.sessionManager.getLeafId();
        const turns = userTurns(ctx);
        if (!turns.length) { ctx.ui.notify("No user turns in the current branch.", "info"); return; }
        const choices = turns.map((turn, i) => `${i + 1}. ${turn.preview}`);
        const answer = await ctx.ui.select("Rewind to before which user turn?", choices.slice().reverse());
        if (!answer) return;
        const selected = choices.indexOf(answer);
        if (selected < 0) return;
        const turn = turns[selected];
        const ids = turns.slice(selected).map(item => item.id);
        let store: RewindStore | undefined;
        let plan;
        let unavailable: string | undefined;
        try {
          if (captureFailure) throw new Error(captureFailure);
          store = openStore(ctx);
          const journal = store.load();
          if (journal.transaction) throw new Error("Interrupted transaction: resume the session to recover before restoring files.");
          plan = planRestore(store, journal, ids);
        } catch (error) { unavailable = message(error); }
        const changes = plan?.files.map(file => `${file.to ? "Restore" : "Remove"} ${relative(store!.root, file.path)}`) ?? [];
        const options = [CONVERSATION];
        const planActive = isPlanActive();
        if (changes.length && !planActive) options.push(FILES, BOTH);
        const notes = plan?.excluded.map(item => `Not restored: ${item}`) ?? [];
        if (unavailable) notes.push(`Files unavailable: ${unavailable}`);
        else if (planActive && changes.length) notes.push("File rewind is unavailable in plan mode.");
        else if (!changes.length) notes.push("No tracked file changes to restore.");
        const preview = [`Before: ${turn.preview}`, ...changes, ...notes].join("\n");
        const action = await ctx.ui.select(preview, [...options, CANCEL]);
        if (!action || !options.includes(action)) return;
        if (!ctx.isIdle() || ctx.hasPendingMessages() || ctx.sessionManager.getLeafId() !== leaf) throw new Error("Session changed after preview.");
        const navigate = async (id?: string) => {
          const result = await ctx.navigateTree(turn.id);
          if (result.cancelled || ctx.sessionManager.getLeafId() !== turn.parentId) throw new Error("Conversation rewind was cancelled or did not reach the selected turn.");
          // Appending at the selected leaf makes Pi resume the rewound branch, including a root rewind.
          try { pi.appendEntry(COMMIT, id ?? null); }
          catch (error) {
            if (leaf) await ctx.navigateTree(leaf);
            throw error;
          }
        };
        if (action === CONVERSATION) await navigate();
        else if (store && plan) await store.withLock(() => {
          if (isPlanActive()) throw new Error("File rewind is unavailable in plan mode.");
          const journal = store.load();
          if (journal.transaction) throw new Error("Interrupted transaction needs recovery.");
          const current = planRestore(store!, journal, ids);
          if (JSON.stringify(current) !== JSON.stringify(plan)) throw new Error("Tracked files changed after preview. Reopen /rewind.");
          return restoreFiles(store!, journal, current, { commit: action === BOTH ? navigate : undefined, isCommitted: id => hasCommit(ctx, id) });
        });
        ctx.ui.notify(action === CONVERSATION ? "Conversation rewound; files unchanged."
          : `${changes.length} tracked file(s) restored${action === BOTH ? " and conversation rewound" : ""}.${plan?.excluded.length ? " Untracked changes were not restored." : ""}`, "info");
      } catch (error) { warn(ctx, error); }
      finally { running = false; }
    },
  });
}
