import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathExists, recoverRestore, RewindStore } from "./rewind-store.ts";

const LEGACY_COMMIT = "axum-rewind-commit-v1";

// Only finish interrupted restores; no new snapshots or commands are created.
export function registerLegacyRewindRecovery(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    const sessionFile = ctx.sessionManager?.getSessionFile?.();
    if (!sessionFile || process.platform === "win32") return;
    try {
      const home = homedir();
      const configured = process.env.PI_CODING_AGENT_DIR;
      const agentDir = configured?.startsWith("~/") ? resolve(home, configured.slice(2)) : configured || resolve(home, ".pi/agent");
      const store = new RewindStore(ctx.cwd, sessionFile, agentDir);
      if (!pathExists(store.journalFile) || !store.load().transaction) return;
      const recovered = store.withLock(() => {
        const journal = store.load();
        const transaction = journal.transaction;
        if (!transaction) return false;
        const committed = transaction.committed === true || ctx.sessionManager.getEntries().some(entry =>
          entry.type === "custom" && entry.customType === LEGACY_COMMIT && entry.data === transaction.id);
        recoverRestore(store, journal, committed);
        return true;
      });
      if (recovered) ctx.ui.notify("Recovered an interrupted rewind transaction.", "info");
    } catch (error) {
      ctx.ui.notify(`Rewind recovery: ${error instanceof Error ? error.message : String(error)}`, "warning");
    }
  });
}
