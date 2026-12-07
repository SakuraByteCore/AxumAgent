import path from "node:path";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { getBundledPiNodeModules, packageDirName } from "./bundled-pi-cache.js";
import { readCompileManifest } from "./compile-bundled-extensions.js";
import { supportedBundledPiExtensions, getAllPluginExtensions } from "./bundled-pi-platform.js";
import { userPackageExtensionEntries } from "./user-packages.js";

function packageRoot(packageName, options) {
  const packageDir = packageDirName(packageName);
  const candidate = path.join(getBundledPiNodeModules(options), packageDir);
  if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
  throw new Error(`Unable to resolve package root for ${packageName}`);
}

export function resolvePiCli(options) {
  return path.join(packageRoot("@earendil-works/pi-coding-agent", options), "dist", "cli.js");
}

function compiledExtensionPath(extensionEntryPath, packageRoot) {
  if (!extensionEntryPath.endsWith(".ts")) return undefined;
  const jsPath = extensionEntryPath.slice(0, -3) + ".js";
  if (!fs.existsSync(jsPath)) return undefined;
  const manifest = readCompileManifest(packageRoot);
  if (!manifest) return undefined;
  const rel = path.relative(packageRoot, extensionEntryPath).replaceAll(path.sep, "/");
  const compiledSourceHash = manifest.files[rel];
  if (!compiledSourceHash) return undefined;
  // Startup can continue after a failed compile. Do not load JS from older source.
  const currentSourceHash = createHash("sha256").update(fs.readFileSync(extensionEntryPath)).digest("hex");
  return currentSourceHash === compiledSourceHash ? jsPath : undefined;
}

export function resolveBundledExtensions(options) {
  return getAllPluginExtensions(options).map((extension) => {
    // User plugins have absolute paths already
    if (extension.userPlugin) {
      return extension.extensionPath;
    }
    
    // Bundled plugins need package root resolution
    const pkgRoot = packageRoot(extension.packageName, options);
    const entryPath = path.join(pkgRoot, extension.extensionPath);
    try {
      const compiled = compiledExtensionPath(entryPath, pkgRoot);
      if (compiled) return compiled;
    } catch { /* fall back to the TS source */ }
    return entryPath;
  });
}

export function existingBundledExtensions(options) {
  // Cache-managed extensions: bundled registry + user-installed packages from
  // the manifest. Raw user/project plugins are excluded (they may not exist yet).
  const managed = [...supportedBundledPiExtensions(options), ...userPackageExtensionEntries(options)].map((extension) => {
    const pkgRoot = packageRoot(extension.packageName, options);
    const entryPath = path.join(pkgRoot, extension.extensionPath);
    try {
      const compiled = compiledExtensionPath(entryPath, pkgRoot);
      if (compiled) return compiled;
    } catch { /* fall back to the TS source */ }
    return entryPath;
  });
  return managed.filter((file) => fs.existsSync(file));
}
