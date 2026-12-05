import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const MAX_FILE = 512 * 1024;
const MAX_JOURNAL = 24 * 1024 * 1024;
const MAX_TURNS = 40;
export const MAX_TURN_FILES = 64;
const CAPTURE_BUDGET = 7 * 1024 * 1024;
const MAX_PATHS = 64;
const MAX_SESSIONS = 64;
const PRIVATE_FILE = 0o600;
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export type Snapshot = { digest: string; mode: number; bytes: string } | null;
export type Fingerprint = Omit<NonNullable<Snapshot>, "bytes"> | null;
export type Capture = { before: Snapshot; after?: Fingerprint };
export type Turn = { id: string; files: Record<string, Capture>; excluded: string[] };
export type RestoreFile = { path: string; from: Snapshot; to: Snapshot };
export type RestorePlan = { files: RestoreFile[]; excluded: string[]; turns: string[] };
export type Transaction = { id: string; files: RestoreFile[]; turns: string[]; next: number; committed?: boolean };
export type Journal = { version: 1; root: string; session: string; turns: Turn[]; discarded: boolean; transaction?: Transaction };

const absent = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
export function pathExists(path: string) {
  try { return lstatSync(path); } catch (error) { if (!absent(error)) throw error; }
}
function inside(root: string, path: string): boolean {
  const sub = relative(root, path);
  return sub !== "" && sub !== ".." && !sub.startsWith(`..${sep}`) && !isAbsolute(sub);
}

function privatePath(path: string, directory: boolean) {
  const stat = lstatSync(path);
  if (!(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1)
    || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))) {
    throw new Error("Rewind storage is not private.");
  }
}

function readBounded(path: string, max: number): { bytes: Buffer; mode: number } {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > max) throw new Error("Unsupported file type or size");
    if ((stat.mode & 0o7000) !== 0) throw new Error("Unsupported special file mode");
    const bytes = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(fd, bytes, length, bytes.length - length, null);
      if (!read) break;
      length += read;
    }
    const end = fstatSync(fd);
    const current = lstatSync(path);
    if (length !== stat.size || end.mtimeMs !== stat.mtimeMs || end.ctimeMs !== stat.ctimeMs
      || current.ino !== stat.ino || current.dev !== stat.dev || current.nlink !== 1) throw new Error("File changed during read");
    return { bytes: bytes.subarray(0, length), mode: stat.mode & 0o777 };
  } finally { closeSync(fd); }
}

function syncDirectory(dir: string) {
  if (process.platform === "win32") return; // Node cannot open directory handles there.
  const fd = openSync(dir, constants.O_RDONLY);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function atomicWrite(path: string, value: string | Buffer, mode: number, beforeRename?: () => void) {
  const temp = join(dirname(path), `.axum-rewind-${randomUUID()}.tmp`);
  const fd = openSync(temp, "wx", mode);
  let renamed = false;
  try {
    try {
      writeFileSync(fd, value);
      // New temp files respect umask; restore the original mode explicitly.
      fchmodSync(fd, mode);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    beforeRename?.();
    renameSync(temp, path);
    renamed = true;
    syncDirectory(dirname(path));
  } finally { if (!renamed) unlinkSync(temp); }
}

export function fingerprint(s: Snapshot): Fingerprint {
  return s && { digest: s.digest, mode: s.mode };
}
export function matches(a: Fingerprint, b: Fingerprint): boolean {
  return a === null ? b === null : b !== null && a.digest === b.digest && a.mode === b.mode;
}

const privateName = /^(?:\.git|\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.pi|\.claude|\.axum|\.env(?:\..*)?|\.netrc|\.npmrc|\.pypirc|\.production\..*|cloud_creds|auth\.json|secrets?(?:[._-].*)?|credentials?(?:[._-].*)?|id_(?:rsa|ed25519|ecdsa|dsa).*|.*\.(?:pem|key|p12|pfx|jks|keystore))$/i;
// Path rules are not secret scanning; reject common credential formats in otherwise eligible files too.
const privateContent = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})\b/;

export class RewindStore {
  readonly root: string;
  readonly session: string;
  readonly folder: string;
  readonly journalFile: string;

  constructor(root: string, sessionFile: string, agentDir: string) {
    this.root = realpathSync(root);
    this.session = hash(JSON.stringify([resolve(sessionFile), this.root]));
    this.folder = join(resolve(agentDir), "rewind-v1");
    this.journalFile = join(this.folder, `${this.session}.json`);
    if (process.platform === "win32") throw new Error("Private rewind file storage is not supported on Windows; conversation rewind is available.");
  }

  target(input: string): string {
    const path = resolve(this.root, input);
    if (!inside(this.root, path)) throw new Error("Outside the workspace");
    const sub = relative(this.root, path);
    if (sub.split(sep).some(part => privateName.test(part))) throw new Error("Protected path");
    let cursor = this.root;
    for (const part of sub.split(sep)) {
      cursor = join(cursor, part);
      const stat = pathExists(cursor);
      if (!stat) break;
      if (cursor === path ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory()) throw new Error("Unsupported file or link");
    }
    return path;
  }

  snapshot(path: string): Snapshot {
    const target = this.target(path);
    if (!pathExists(target)) return null;
    const { bytes, mode } = readBounded(target, MAX_FILE);
    if (privateContent.test(bytes.toString("utf8"))) throw new Error("Protected file content");
    return { digest: hash(bytes), mode, bytes: bytes.toString("base64") };
  }

  load(): Journal {
    if (!pathExists(this.folder)) return { version: 1, root: this.root, session: this.session, turns: [], discarded: false };
    this.checkFolder();
    if (!pathExists(this.journalFile)) return { version: 1, root: this.root, session: this.session, turns: [], discarded: false };
    privatePath(this.journalFile, false);
    const journal: Journal = JSON.parse(readBounded(this.journalFile, MAX_JOURNAL).bytes.toString("utf8"));
    if (journal.version !== 1 || journal.root !== this.root || journal.session !== this.session || !Array.isArray(journal.turns)) throw new Error("Invalid rewind journal");
    return journal;
  }

  private checkFolder() {
    privatePath(this.folder, true);
    const actual = realpathSync(this.folder);
    if (inside(this.root, actual) || this.root === actual) throw new Error("Rewind storage must be outside the workspace");
  }

  private ensureFolder() {
    if (!pathExists(this.folder)) {
      const parent = realpathSync(dirname(this.folder));
      if (inside(this.root, parent) || this.root === parent) throw new Error("Rewind storage must be outside the workspace");
      try { mkdirSync(this.folder, { mode: 0o700 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    this.checkFolder();
  }

  withLock<T>(action: () => T): T {
    this.ensureFolder();
    const lock = `${this.journalFile}.lock`;
    const acquire = () => {
      const fd = openSync(lock, "wx", 0o600);
      try { writeFileSync(fd, String(process.pid)); } finally { closeSync(fd); }
    };
    try { acquire(); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      privatePath(lock, false);
      const owner = Number(readBounded(lock, 32).bytes.toString("utf8"));
      if (!Number.isSafeInteger(owner) || owner < 1) throw new Error("Rewind journal is locked");
      try { process.kill(owner, 0); }
      catch (probe) {
        if ((probe as NodeJS.ErrnoException).code !== "ESRCH") throw probe;
        // Recheck the dead owner before clearing its lock.
        if (Number(readBounded(lock, 32).bytes.toString("utf8")) !== owner) throw new Error("Rewind journal is locked");
        unlinkSync(lock);
        acquire();
        return this.releaseAfter(lock, action);
      }
      throw new Error("Rewind journal is locked");
    }
    return this.releaseAfter(lock, action);
  }

  private releaseAfter<T>(lock: string, action: () => T): T {
    let result: T;
    try { result = action(); } catch (error) { unlinkSync(lock); throw error; }
    if (result instanceof Promise) return result.finally(() => unlinkSync(lock)) as T;
    unlinkSync(lock);
    return result;
  }

  save(journal: Journal) {
    if (!journal.transaction && Buffer.byteLength(JSON.stringify(journal)) > CAPTURE_BUDGET) throw new Error("Rewind capture limit reached");
    this.ensureFolder();
    if (pathExists(this.journalFile)) privatePath(this.journalFile, false);
    else if (readdirSync(this.folder).filter(name => /^[a-f0-9]{64}\.json$/.test(name)).length >= MAX_SESSIONS) throw new Error("Rewind session storage limit reached");
    const encoded = JSON.stringify(journal);
    if (Buffer.byteLength(encoded) > MAX_JOURNAL) throw new Error("Rewind journal storage limit reached");
    atomicWrite(this.journalFile, encoded, PRIVATE_FILE);
  }

  assertCurrent(path: string, expected: Fingerprint) {
    if (!matches(this.snapshot(path), expected)) throw new Error("File changed");
  }

  replace(path: string, from: Snapshot, to: Snapshot) {
    const target = this.target(path);
    const verify = () => this.assertCurrent(target, from);
    verify();
    if (to) {
      const bytes = Buffer.from(to.bytes, "base64");
      if (hash(bytes) !== to.digest || privateContent.test(bytes.toString("utf8"))) throw new Error("Invalid rewind snapshot");
      atomicWrite(target, bytes, to.mode, verify);
    } else if (from) {
      unlinkSync(target);
      syncDirectory(dirname(target));
    }
  }
}

export function getTurn(journal: Journal, id: string): Turn {
  const existing = journal.turns.find(turn => turn.id === id);
  if (existing) return existing;
  if (journal.turns.length >= MAX_TURNS) { journal.turns.shift(); journal.discarded = true; }
  const turn: Turn = { id, files: Object.create(null), excluded: [] };
  journal.turns.push(turn);
  return turn;
}

export function exclude(turn: Turn, label: string) {
  if (turn.excluded.length < MAX_PATHS && !turn.excluded.includes(label)) turn.excluded.push(label);
}

export function planRestore(store: RewindStore, journal: Journal, ids: string[]): RestorePlan {
  const groups = new Map<string, { before: Snapshot; after: Fingerprint }>();
  const excluded = new Set<string>();
  const conflicts = new Set<string>();
  if (journal.discarded && !journal.turns.some(turn => turn.id === ids[0])) conflicts.add("retained history starts after the selected turn");
  for (const id of ids) {
    const turn = journal.turns.find(entry => entry.id === id);
    if (!turn) continue;
    for (const path of turn.excluded) excluded.add(path);
    for (const [path, edit] of Object.entries(turn.files)) {
      const previous = groups.get(path);
      if (edit.after === undefined || (previous && !matches(previous.after, edit.before))) { conflicts.add(path); continue; }
      groups.set(path, { before: previous ? previous.before : edit.before, after: edit.after });
    }
  }
  const files: RestoreFile[] = [];
  // Budget the journal and the largest transaction header before reading restore payloads.
  const envelope = { ...journal, transaction: { id: "0".repeat(36), files, turns: ids, next: groups.size, committed: true } };
  let journalBytes = Buffer.byteLength(JSON.stringify(envelope));
  for (const [path, edit] of groups) {
    let from: Snapshot;
    try { from = store.snapshot(path); } catch { conflicts.add(path); continue; }
    if (!matches(from, edit.after)) { conflicts.add(path); continue; }
    if (matches(from, edit.before)) continue;
    const file = { path, from, to: edit.before };
    journalBytes += Buffer.byteLength(JSON.stringify(file)) + (files.length ? 1 : 0);
    if (journalBytes > MAX_JOURNAL) throw new Error("Rewind restore size limit reached; select a more recent turn.");
    files.push(file);
  }
  if (conflicts.size) throw new Error(`Rewind conflicts: ${[...conflicts].join(", ")}`);
  return { files, excluded: [...excluded], turns: ids };
}

export function finishRestore(store: RewindStore, journal: Journal) {
  const transaction = journal.transaction!;
  const consumed = new Set(transaction.turns);
  const remaining = { ...journal, turns: journal.turns.filter(turn => !consumed.has(turn.id)), transaction: undefined };
  store.save(remaining);
}

export function recoverRestore(store: RewindStore, journal: Journal, committed: boolean) {
  const transaction = journal.transaction;
  if (!transaction) return;
  const conflicts: string[] = [];
  for (const [index, file] of transaction.files.entries()) {
    try {
      const current = store.snapshot(file.path);
      const valid = committed || index < transaction.next - 1 ? matches(current, file.to)
        : index === transaction.next - 1 ? matches(current, file.to) || matches(current, file.from) : matches(current, file.from);
      if (!valid) conflicts.push(file.path);
    } catch { conflicts.push(file.path); }
  }
  if (conflicts.length) throw new Error(`Interrupted rewind conflicts: ${conflicts.join(", ")}`);
  if (committed) { finishRestore(store, journal); return; }
  while (transaction.next > 0) {
    const file = transaction.files[transaction.next - 1];
    if (!matches(store.snapshot(file.path), file.from)) store.replace(file.path, file.to, file.from);
    transaction.next--;
    store.save(journal);
  }
  store.save({ ...journal, transaction: undefined });
}

export async function restoreFiles(store: RewindStore, journal: Journal, plan: RestorePlan, options: { commit?: (id: string) => Promise<void>; isCommitted: (id: string) => boolean }) {
  const conflicts = plan.files.filter(file => {
    try { store.assertCurrent(file.path, file.from); return false; } catch { return true; }
  });
  if (conflicts.length) throw new Error(`Rewind conflicts: ${conflicts.map(file => file.path).join(", ")}`);
  const transaction: Transaction = { id: randomUUID(), files: plan.files, turns: plan.turns, next: 0 };
  journal.transaction = transaction;
  store.save(journal);
  try {
    for (const file of transaction.files) {
      transaction.next++;
      store.save(journal);
      store.replace(file.path, file.from, file.to);
    }
    if (options.commit) await options.commit(transaction.id);
    else {
      const committed = { ...transaction, committed: true };
      store.save({ ...journal, transaction: committed });
      transaction.committed = true;
    }
    finishRestore(store, journal);
  } catch (error) {
    if (!transaction.committed && !options.isCommitted(transaction.id)) {
      try { recoverRestore(store, journal, false); }
      catch (rollback) { throw new AggregateError([error, rollback], `Rewind failed; recovery pending: ${String(rollback)}`); }
    }
    throw error;
  }
}
