import fs from "node:fs";
import path from "node:path";
import { currentBundledPiPlatform } from "./bundled-pi-platform.js";

// npm defaults to 15 connections per origin. These installs fetch many small
// packages; a bounded increase keeps the registry queue moving.
export const NPM_INSTALL_MAX_SOCKETS = "--maxsockets=32";

function resolveNodeBundledNpmCli(nodePath = process.execPath) {
  const candidate = path.join(path.dirname(nodePath), "node_modules", "npm", "bin", "npm-cli.js");
  return fs.existsSync(candidate) ? candidate : "";
}

function needsWindowsShell(command) {
  return /\.(?:cmd|bat)$/i.test(command);
}

function isNodeScript(command) {
  return /\.(?:cjs|js|mjs)$/i.test(command);
}

export function resolveNpmInstallCommand(options = {}) {
  const platform = currentBundledPiPlatform(options);
  const nodePath = options.nodePath || process.execPath;
  const explicitNpm = options.npmCommand || process.env.AXUM_BUNDLED_PI_NPM;
  if (explicitNpm) {
    if (platform === "win32" && isNodeScript(explicitNpm)) {
      return { command: nodePath, argsPrefix: [explicitNpm], shell: false };
    }
    return { command: explicitNpm, argsPrefix: [], shell: platform === "win32" && needsWindowsShell(explicitNpm) };
  }

  if (platform === "win32") {
    const npmCli = resolveNodeBundledNpmCli(nodePath);
    if (npmCli) return { command: nodePath, argsPrefix: [npmCli], shell: false };
    return { command: "npm.cmd", argsPrefix: [], shell: true };
  }

  return { command: "npm", argsPrefix: [], shell: false };
}
