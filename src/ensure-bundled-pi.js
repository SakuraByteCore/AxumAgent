import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { currentBundledPiPlatform, expectedBundledExtensionCount, isAndroidLike, localPluginNames, supportedBundledPiPackageEntries, supportedBundledPiPackages, supportedBundledPiSkills } from "./bundled-pi-platform.js";
import { userPackageExtensionEntries, userPackageNames } from "./user-packages.js";
import { getBundledPiCacheRoot } from "./bundled-pi-cache.js";
import { applyBundledPiPatches } from "./bundled-pi-patches.js";
import { compileBundledExtensions } from "./compile-bundled-extensions.js";
import { resolveNpmInstallCommand, NPM_INSTALL_MAX_SOCKETS } from "./npm-install-command.js";
import { existingBundledExtensions, resolvePiCli } from "./resolve-bundled-pi.js";

export { resolveNpmInstallCommand };

function stubJavaScriptValue(value) {
  if (typeof value === "function") return "(" + value + ")";
  return JSON.stringify(value);
}

function exportStubJavaScriptObject(obj) {
  const lines = Object.entries(obj).map(([k, v]) => {
    return "  " + JSON.stringify(k) + ": " + stubJavaScriptValue(v);
  }).join(",\n");
  return "export default {\n" + lines + "\n};\n";
}

const ANSI_STYLES = {
  reset:         (t) => "\x1b[0m" + t,
  bold:          (t) => "\x1b[1m" + t,
  dim:           (t) => "\x1b[2m" + t,
  italic:        (t) => "\x1b[3m" + t,
  underline:     (t) => "\x1b[4m" + t,
  inverse:       (t) => "\x1b[7m" + t,
  strikethrough: (t) => "\x1b[9m" + t,
  hidden:        (t) => "\x1b[8m" + t,
  visible:       (t) => "\x1b[28m" + t,
  black:         (t) => "\x1b[30m" + t,
  red:           (t) => "\x1b[31m" + t,
  green:         (t) => "\x1b[32m" + t,
  yellow:        (t) => "\x1b[33m" + t,
  blue:          (t) => "\x1b[34m" + t,
  magenta:       (t) => "\x1b[35m" + t,
  cyan:          (t) => "\x1b[36m" + t,
  white:         (t) => "\x1b[37m" + t,
  gray:          (t) => "\x1b[90m" + t,
  bgBlack:       (t) => "\x1b[40m" + t,
  bgRed:         (t) => "\x1b[41m" + t,
  bgGreen:       (t) => "\x1b[42m" + t,
  bgYellow:      (t) => "\x1b[43m" + t,
  bgBlue:        (t) => "\x1b[44m" + t,
  bgMagenta:     (t) => "\x1b[45m" + t,
  bgCyan:        (t) => "\x1b[46m" + t,
  bgWhite:       (t) => "\x1b[47m" + t,
};

function requireStubJavaScriptObject(obj) {
  const lines = Object.entries(obj).map(([k, v]) => {
    return "  " + JSON.stringify(k) + ": " + stubJavaScriptValue(v);
  }).join(",\n");
  return "module.exports = {\n" + lines + "\n};\n";
}

function ensureBundledPiVendoredDep(options, name, versions) {
  const cacheRoot = getBundledPiCacheRoot(options);
  const candidate = path.join(cacheRoot, "node_modules", "@earendil-works", "pi-coding-agent", "node_modules", name);
  const indexJs = path.join(candidate, "index.js");
  const stub = requireStubJavaScriptObject(ANSI_STYLES);
  if (fs.existsSync(candidate) && fs.existsSync(indexJs)) {
    try {
      const pkgJson = path.join(candidate, "package.json");
      const pkg = JSON.parse(fs.readFileSync(pkgJson, "utf8"));
      new Function(stub);
      new Function(fs.readFileSync(indexJs, "utf8"));
      if ((pkg.type || "commonjs") === "commonjs") return;
    } catch { /* rewrite malformed older stubs */ }
  }

  fs.mkdirSync(path.dirname(indexJs), { recursive: true });

  const pkg = { name, version: versions[0], type: "commonjs", main: "index.js", module: "index.js" };
  fs.writeFileSync(path.join(candidate, "package.json"), JSON.stringify(pkg, null, 2));
  fs.writeFileSync(indexJs, stub);
}

function getPluginSourceDir(name) {
  const thisFile = fileURLToPath(import.meta.url);
  const pkgRoot = path.resolve(path.dirname(thisFile), "..");
  return path.join(pkgRoot, "plugin", name);
}

const PLUGIN_SOURCE_EXCLUDES = new Set(["node_modules", ".git", "__pycache__"]);

function readPluginFingerprint(root, layoutRoot = root) {
  const entries = [];
  const stack = [layoutRoot];
  while (stack.length > 0) {
    const dir = stack.pop();
    let children;
    try {
      children = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return "missing";
      throw error;
    }
    for (const entry of children) {
      if (PLUGIN_SOURCE_EXCLUDES.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(layoutRoot, full).replaceAll(path.sep, "/");
      if (entry.isDirectory()) {
        stack.push(full);
        entries.push(`d:${rel}`);
        continue;
      }
      if (entry.isFile()) {
        const target = layoutRoot === root ? full : path.join(root, rel);
        // Dirent already verified the source type; only inspect the copied file.
        if (target !== full && !fs.statSync(target, { throwIfNoEntry: false })?.isFile()) return "missing";
        const content = fs.readFileSync(target);
        entries.push(`f:${rel}:${content.length}:${crypto.createHash("sha256").update(content).digest("hex")}`);
      }
    }
  }
  entries.sort();
  return crypto.createHash("sha256").update(entries.join("\n")).digest("hex");
}

function ensurePluginSource(cacheRoot, options) {
  for (const name of localPluginNames(options)) {
    const pluginDir = path.join(cacheRoot, "plugin", name);
    const source = getPluginSourceDir(name);
    if (!fs.existsSync(source)) continue;
    const signaturePath = `${pluginDir}.fingerprint`;
    const sourceFingerprint = readPluginFingerprint(source);
    const cachedFingerprint = fs.existsSync(pluginDir) ? readPluginFingerprint(pluginDir, source) : "";
    const cachedSourceFingerprint = fs.existsSync(signaturePath) ? fs.readFileSync(signaturePath, "utf8").trim() : "";
    if (sourceFingerprint === cachedFingerprint && sourceFingerprint === cachedSourceFingerprint) continue;

    // Keep the cache in sync when plugin sources change, but skip the copy when
    // the source tree is unchanged so warm `npm run code` starts faster.
    fs.rmSync(pluginDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(pluginDir), { recursive: true });
    // npm resolves file: dependencies through their realpath. Copy the plugin
    // into the cache so its realpath stays beside cache/node_modules and native
    // deps resolve from the cache rather than the global axum install.
    fs.cpSync(source, pluginDir, {
      recursive: true, dereference: true,
      filter: (file) => !PLUGIN_SOURCE_EXCLUDES.has(path.basename(file)),
    });
    fs.writeFileSync(signaturePath, `${sourceFingerprint}\n`);
  }
}

export function npmInstallEnv(options) {
  const base = { ...process.env, ...(options?.env ?? {}) };
  for (const key of Object.keys(base)) {
    if (!key || key.includes("=") || key.startsWith("=")) {
      delete base[key];
      continue;
    }
    if (key === "npm_config_user_agent") continue;
    if (key.startsWith("npm_")) delete base[key];
  }
  return {
    ...base,
    npm_config_global: "false",
    npm_config_prefix: getBundledPiCacheRoot(options),
    npm_config_package_lock: "false",
  };
}

const requiredBundledPiRuntimePackages = [
  ["@earendil-works", "pi-ai"],
  ["@earendil-works", "pi-agent-core"],
  ["@earendil-works", "pi-tui"],
];

function packageImportEntryReady(packageRoot) {
  const packageJson = path.join(packageRoot, "package.json");
  if (!fs.existsSync(packageJson)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(packageJson, "utf8"));
    const entry = typeof pkg.exports === "string"
      ? pkg.exports
      : typeof pkg.exports?.["."]?.import === "string"
        ? pkg.exports["."].import
        : typeof pkg.main === "string"
          ? pkg.main
          : undefined;
    return entry === undefined || fs.existsSync(path.join(packageRoot, entry));
  } catch {
    return false;
  }
}

function bundledRuntimeDepsReady(cacheRoot) {
  const rootNodeModules = path.join(cacheRoot, "node_modules");
  const piCodingAgentNodeModules = path.join(rootNodeModules, "@earendil-works", "pi-coding-agent", "node_modules");
  const astParserReady = packageImportEntryReady(path.join(cacheRoot, "plugin", "pi-agent", "node_modules", "typescript"))
    || packageImportEntryReady(path.join(rootNodeModules, "typescript"));
  return astParserReady && requiredBundledPiRuntimePackages.every((packageParts) => {
    const nestedPackageRoot = path.join(piCodingAgentNodeModules, ...packageParts);
    if (fs.existsSync(nestedPackageRoot)) return packageImportEntryReady(nestedPackageRoot);
    return packageImportEntryReady(path.join(rootNodeModules, ...packageParts));
  });
}

function bundledReady(options) {
  try {
    const cacheRoot = getBundledPiCacheRoot(options);
    const piCli = resolvePiCli(options);
    const extensions = existingBundledExtensions(options);
    return fs.existsSync(piCli)
      && bundledRuntimeDepsReady(cacheRoot)
      && extensions.length === expectedBundledExtensionCount(options) + userPackageExtensionEntries(options).length
      && extensions.every((file) => fs.existsSync(file));
  } catch {
    return false;
  }
}

export function pruneStaleCompileCaches(cacheRoot) {
  const prefix = "v8-compile-cache-";
  const current = `${prefix}${process.version}`;
  let entries;
  try {
    entries = fs.readdirSync(cacheRoot);
  } catch {
    return [];
  }
  const removed = [];
  for (const entry of entries) {
    if (!entry.startsWith(prefix) || entry === current) continue;
    try {
      fs.rmSync(path.join(cacheRoot, entry), { recursive: true, force: true });
      removed.push(entry);
    } catch {}
  }
  return removed;
}

const INSTALL_LOCK_STALE_MS = 10 * 60 * 1000;
const INSTALL_LOCK_TIMEOUT_MS = 10 * 60 * 1000;
const INSTALL_LOCK_RETRY_MS = 250;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquireInstallLock(cacheRoot) {
  fs.mkdirSync(cacheRoot, { recursive: true });
  const lockPath = path.join(cacheRoot, ".install.lock");
  const deadline = Date.now() + INSTALL_LOCK_TIMEOUT_MS;
  for (;;) {
    try {
      fs.writeFileSync(lockPath, String(process.pid), { flag: "wx" });
      return () => {
        try {
          fs.rmSync(lockPath, { force: true });
        } catch {}
      };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      let stats;
      try {
        stats = fs.statSync(lockPath);
      } catch {
        continue;
      }
      if (Date.now() - stats.mtimeMs > INSTALL_LOCK_STALE_MS) {
        fs.rmSync(lockPath, { force: true });
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for bundled Pi install lock: ${lockPath}`);
      }
      sleepSync(INSTALL_LOCK_RETRY_MS);
    }
  }
}

const RUNTIME_LOCKS = {
  android: new URL("./bundled-pi-android-lock.json", import.meta.url),
  desktop: new URL("./bundled-pi-desktop-lock.json", import.meta.url),
  win32: new URL("./bundled-pi-windows-lock.json", import.meta.url),
};
const LOCAL_INSTALL_FIELDS = ["version", "dependencies", "devDependencies", "optionalDependencies",
  "peerDependencies", "peerDependenciesMeta", "engines", "os", "cpu", "libc", "bin", "workspaces", "overrides"];
const LOCAL_INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

export function matchingBundledRuntimeLock(options) {
  const platform = currentBundledPiPlatform(options);
  const profile = isAndroidLike(options) ? "android" : ["darwin", "linux"].includes(platform) ? "desktop" : platform;
  const lockURL = Object.hasOwn(RUNTIME_LOCKS, profile) ? RUNTIME_LOCKS[profile] : undefined;
  if (!lockURL || userPackageNames(options).length > 0) return undefined;
  try {
    const lock = fs.readFileSync(lockURL, "utf8");
    const { packages } = JSON.parse(lock);
    const dependencies = Object.fromEntries(supportedBundledPiPackageEntries(options).map(({ name, packageName }) =>
      [packageName, name.slice(packageName.length + 1)]));
    if (!isDeepStrictEqual(dependencies, packages[""].dependencies)) return undefined;
    for (const name of localPluginNames(options)) {
      const local = JSON.parse(fs.readFileSync(path.join(getPluginSourceDir(name), "package.json"), "utf8"));
      const locked = packages[`plugin/${name}`];
      if (!locked || !LOCAL_INSTALL_FIELDS.every(field => isDeepStrictEqual(local[field], locked[field]))) return undefined;
      if (LOCAL_INSTALL_SCRIPTS.some(script => local.scripts?.[script]) || fs.existsSync(path.join(getPluginSourceDir(name), "binding.gyp"))) return undefined;
    }
    return { manifest: { ...packages[""], private: true }, lock };
  } catch { return undefined; }
}

function tryLockedRuntimeInstall({ options, npm, cacheRoot }) {
  if (options?.npmCommand || process.env.AXUM_BUNDLED_PI_NPM) return false;
  const recipe = matchingBundledRuntimeLock(options);
  if (!recipe) return false;
  const manifestPath = path.join(cacheRoot, "package.json");
  const lockPath = path.join(cacheRoot, "package-lock.json");
  const created = [];
  try {
    fs.writeFileSync(manifestPath, JSON.stringify(recipe.manifest), { flag: "wx" });
    created.push(manifestPath);
    fs.writeFileSync(lockPath, recipe.lock, { flag: "wx" });
    created.push(lockPath);
    const result = spawnSync(npm.command, [...npm.argsPrefix, "ci", "--omit=dev", "--no-audit", "--no-fund",
      "--no-update-notifier", "--prefer-offline", NPM_INSTALL_MAX_SOCKETS], {
      cwd: cacheRoot, stdio: "inherit", env: { ...npmInstallEnv(options), npm_config_package_lock: "true" }, shell: npm.shell,
    });
    if (result.status === 0 && bundledReady(options)) return true;
    console.error("Locked bundled Pi install did not complete; retrying with npm install...");
    fs.rmSync(path.join(cacheRoot, "node_modules"), { recursive: true, force: true });
    return false;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return false;
  } finally {
    for (const file of created) fs.rmSync(file, { force: true });
  }
}

export function ensureBundledPi(options) {
  const cacheRoot = getBundledPiCacheRoot(options);
  const releaseLock = acquireInstallLock(cacheRoot);
  try {
    pruneStaleCompileCaches(cacheRoot);
    ensurePluginSource(cacheRoot, options);
    if (bundledReady(options)) {
      ensureBundledSkills(cacheRoot, options);
      applyBundledPiPatches(options);
      ensureBundledPiVendoredDep(options, "chalk", ["5.5.1"]);
      try {
        compileBundledExtensions(options);
      } catch { /* extensions stay on runtime jiti transpile */ }
      return;
    }

    fs.mkdirSync(cacheRoot, { recursive: true });
    fs.rmSync(path.join(cacheRoot, "node_modules"), { recursive: true, force: true });
    const npm = resolveNpmInstallCommand(options);
    const userPackages = userPackageNames(options);
    const args = ["install", "--prefix", cacheRoot, "--omit=dev", "--no-audit", "--no-fund", "--no-save",
      "--no-update-notifier", "--install-strategy=hoisted", NPM_INSTALL_MAX_SOCKETS,
      ...supportedBundledPiPackages(options), ...userPackages];
    console.error("Axum first-run setup: installing bundled Pi and extensions...");
    const NPM_INSTALL_MAX_ATTEMPTS = 3;
    const runNpm = (attemptsLeft) => {
      // A cached packument may omit newly published transitive versions. Try
      // cache-first once for bundled packages, then let npm refresh metadata.
      const npmCacheArgs = userPackages.length > 0 ? []
        : attemptsLeft === NPM_INSTALL_MAX_ATTEMPTS ? ["--prefer-offline"] : ["--no-prefer-offline", "--prefer-online"];
      const result = spawnSync(npm.command, [...npm.argsPrefix, ...args, ...npmCacheArgs], {
        cwd: cacheRoot,
        stdio: "inherit",
        env: npmInstallEnv(options),
        shell: npm.shell,
      });
      const retryOrThrow = (message) => {
        if (attemptsLeft <= 1) {
          throw new Error(message);
        }
        console.error(`${message}; cleaning up and retrying bundled Pi install (${attemptsLeft - 1} attempt(s) left)...`);
        try { fs.rmSync(path.join(cacheRoot, "node_modules"), { recursive: true, force: true }); } catch {}
        return runNpm(attemptsLeft - 1);
      };
      if (result.error) {
        return retryOrThrow(`failed to install bundled Pi dependencies: ${result.error.message}`);
      }
      if ((result.status ?? 1) !== 0) {
        return retryOrThrow(`failed to install bundled Pi dependencies: npm exited ${result.status}`);
      }
      return result;
    };
    if (!tryLockedRuntimeInstall({ options, npm, cacheRoot })) runNpm(NPM_INSTALL_MAX_ATTEMPTS);
    if (!bundledReady(options)) throw new Error("bundled Pi installation completed but required files are still missing");
    ensureBundledSkills(cacheRoot, options);
    applyBundledPiPatches(options);
    ensureBundledPiVendoredDep(options, "chalk", ["5.5.1"]);
    try {
      compileBundledExtensions(options);
    } catch { /* extensions stay on runtime jiti transpile */ }
  } finally {
    releaseLock();
  }
}

export function ensureBundledSkills(cacheRoot, options) {
  const home = os.homedir();
  const skillsRoot = path.join(home, ".agents", "skills");
  for (const { packageName, skillPath } of supportedBundledPiSkills(options)) {
    const srcDir = path.join(cacheRoot, "node_modules", ...packageName.split("/"), skillPath);
    if (!fs.existsSync(srcDir)) {
      console.error(`Axum bundled skill missing: ${packageName}/${skillPath} not found in node_modules; sync skipped.`);
      continue;
    }
    const skillName = path.basename(skillPath);
    const destDir = path.join(skillsRoot, skillName);
    if (readPluginFingerprint(srcDir) === readPluginFingerprint(destDir)) continue;
    fs.mkdirSync(path.dirname(destDir), { recursive: true });
    if (fs.existsSync(destDir)) {
      fs.rmSync(destDir, { recursive: true, force: true });
    }
    fs.cpSync(srcDir, destDir, { recursive: true, dereference: true });
  }
}
