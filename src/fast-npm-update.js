import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";

const INSTALL_FIELDS = ["name", "type", "bin", "man", "engines", "devEngines", "os", "cpu", "libc",
  "dependencies", "optionalDependencies", "peerDependencies", "peerDependenciesMeta", "overrides",
  "bundleDependencies", "bundledDependencies", "workspaces", "config", "gypfile"];
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare"];
const ARCHIVE_ROOT = "AxumAgent-main";

function readManifest(root) {
  return JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
}

function compatiblePackage(installed, incoming) {
  const old = readManifest(installed);
  const next = readManifest(incoming);
  if (old.name !== "axum" || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(next.version)) return false;
  if (!INSTALL_FIELDS.every(key => isDeepStrictEqual(old[key], next[key]))) return false;
  if (!INSTALL_SCRIPTS.every(key => old.scripts?.[key] === next.scripts?.[key])) return false;
  if (next.bundleDependencies || next.bundledDependencies || next.workspaces || next.gypfile) return false;
  const lock = "package-lock.json";
  const shrinkwrap = "npm-shrinkwrap.json";
  const binding = "binding.gyp";
  if ([shrinkwrap, binding].some(file => [installed, incoming].some(root => fs.existsSync(path.join(root, file))))) return false;
  const previousLock = JSON.parse(fs.readFileSync(path.join(installed, lock), "utf8"));
  const incomingLock = JSON.parse(fs.readFileSync(path.join(incoming, lock), "utf8"));
  // A version bump alone is not a change to the dependency graph.
  delete previousLock.version;
  delete incomingLock.version;
  delete previousLock.packages[""].version;
  delete incomingLock.packages[""].version;
  if (!isDeepStrictEqual(previousLock, incomingLock)) return false;
  return Object.entries(next.dependencies ?? {}).every(([name, version]) =>
    readManifest(path.join(installed, "node_modules", name)).version === version);
}

function extractMainArchive(archive, destination) {
  const env = { ...process.env, LC_ALL: "C", QUOTING_STYLE: "escape" };
  delete env.TAR_OPTIONS;
  const tar = args => spawnSync("tar", args, { env, encoding: "utf8", timeout: 10000 });
  const listing = tar(["-tvzf", archive]);
  if (listing.status !== 0 || !isSafeMainArchiveListing(listing.stdout)) return false;
  return tar(["-xzf", archive, "--strip-components=1", "--no-same-owner", "--no-same-permissions", "-C", destination]).status === 0;
}

export function isSafeMainArchiveListing(listing) {
  const seen = new Set();
  for (const line of listing.replace(/\r?\n$/, "").split(/\r?\n/)) {
    // GNU tar and BSD tar (including Windows tar.exe) use different owner
    // and date columns. Windows can localize the month even with LC_ALL=C.
    const match = /^[d-]\S*\s+(?:\S+\/\S+\s+\d+\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}|\d+\s+\S+\s+\S+\s+\d+\s+[\p{L}\p{M}\d.\uFFFD]+\s+\d{1,2}\s+(?:\d{2}:\d{2}|\d{4})) (\S.*)$/u.exec(line);
    if (!match) return false;
    const name = match[1];
    if (name === `${ARCHIVE_ROOT}/` && line[0] === "d") continue;
    if (!name.startsWith(`${ARCHIVE_ROOT}/`) || name.includes(" link to ") || /[^a-zA-Z0-9._/ @+()\[\]-]/.test(name)) return false;
    const relative = name.slice(ARCHIVE_ROOT.length + 1).replace(/\/$/, "").toLowerCase();
    if (seen.has(relative) || relative.split("/").some(part => !part || /[. ]$/.test(part) || part === "node_modules"
      || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(part))) return false;
    seen.add(relative);
  }
  return true;
}

function activateUpdate({ installed, incoming, rollback, npm }) {
  const modules = "node_modules";
  fs.renameSync(installed, rollback);
  let movedModules = false;
  let movedPackage = false;
  try {
    fs.renameSync(path.join(rollback, modules), path.join(incoming, modules));
    movedModules = true;
    fs.renameSync(incoming, installed);
    movedPackage = true;
    // Honor npm's lifecycle settings and refresh the global executable links.
    const rebuild = npm(["rebuild", "-g", "axum", "--no-update-notifier"], { stdio: "inherit" });
    if (rebuild.status !== 0) throw new Error("npm rebuild failed");
  } catch (error) {
    if (movedPackage) fs.renameSync(installed, incoming);
    if (movedModules) fs.renameSync(path.join(incoming, modules), path.join(rollback, modules));
    fs.renameSync(rollback, installed);
    throw error;
  }
}

export function tryFastNpmUpdate({ npm, url, entry }) {
  const packageRoot = path.resolve(path.dirname(entry), "..");
  if (path.basename(packageRoot) !== "axum" || path.basename(path.dirname(packageRoot)) !== "node_modules") return false;
  const npmConfig = npm(["config", "get", "dry-run", "package-lock-only", "force", "--global"], { encoding: "utf8" });
  if (npmConfig.status !== 0 || npmConfig.stdout.trim().split(/\r?\n/).map(line => line.trim()).sort().join("\n") !== "dry-run=false\nforce=false\npackage-lock-only=false") return false;
  const globalRoot = npm(["root", "-g"], { encoding: "utf8" });
  if (globalRoot.status !== 0) return false;
  try {
    if (!fs.lstatSync(packageRoot).isDirectory() ||
        fs.realpathSync(path.dirname(packageRoot)) !== fs.realpathSync(globalRoot.stdout.trim())) return false;
  } catch { return false; }

  const staging = path.join(path.dirname(packageRoot), ".axum-update");
  let ownsStaging = false;
  let preserveBackup = false;
  try {
    try {
      fs.mkdirSync(staging, { mode: 0o700 });
      ownsStaging = true;
    } catch (error) {
      if (error.code === "EEXIST") {
        preserveBackup = true;
        throw new Error(`another Axum update is in progress or interrupted: ${staging}`);
      }
      return false;
    }
    if (!fs.lstatSync(path.join(packageRoot, "node_modules")).isDirectory()) return false;
    const packed = npm(["pack", url, "--json", "--prefer-online", "--pack-destination", staging], { encoding: "utf8", timeout: 15000 });
    if (packed.status !== 0) return false;
    const [{ name, filename }] = JSON.parse(packed.stdout);
    if (name !== "axum" || !/^axum-[\w.+-]+\.tgz$/.test(filename)) return false;
    const incoming = path.join(staging, "incoming");
    fs.mkdirSync(incoming);
    if (!extractMainArchive(path.join(staging, filename), incoming) || !compatiblePackage(packageRoot, incoming)) return false;
    for (const file of ["bin/axum.js", "bin/code.js"]) fs.accessSync(path.join(incoming, file), fs.constants.X_OK);
    if (npm(["ls", "-g", "axum", "--all", "--json"], { encoding: "utf8" }).status !== 0) return false;
    activateUpdate({ installed: packageRoot, incoming, rollback: path.join(staging, "previous"), npm });
    return true;
  } catch (error) {
    if (preserveBackup) throw error;
    if (ownsStaging && fs.existsSync(path.join(staging, "previous"))) {
      preserveBackup = true;
      throw new Error(`Axum update rollback could not complete; previous files are in ${staging}: ${error.message}`);
    }
    return false;
  } finally {
    if (ownsStaging && !preserveBackup) {
      try { fs.rmSync(staging, { recursive: true, force: true }); }
      catch (error) { console.error(`Unable to clean Axum update staging ${staging}: ${error.message}`); }
    }
  }
}
