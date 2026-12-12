import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";
import { getInstalledVersion } from "../src/version-config.js";

function run(args) {
  return spawnSync(process.execPath, ["bin/axum.js", ...args], {
    encoding: "utf8",
    env: { ...process.env, AXUM_USER_PACKAGES_FILE: NO_USER_PACKAGES_FILE },
  });
}

// Hermeticity: pin the user packages manifest to a path that never exists so
// a real ~/.axum/packages.json on the dev machine cannot leak into child processes.
const NO_USER_PACKAGES_FILE = path.join(os.tmpdir(), "axum-cli-test-no-user-packages.json");

function writePackage(root, name, files = {}) {
  const dir = path.join(root, "node_modules", ...name.split("/"));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "0.0.0", type: "module" }));
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

const PI_USER_AGENT_VERSIONED_UPSTREAM = [
  "export function getPiUserAgent(version) {",
  "    const runtime = process.versions.bun ? `bun/${process.versions.bun}` : `node/${process.version}`;",
  "    return `pi/${version} (${process.platform}; ${runtime}; ${process.arch})`;",
  "}",
  "",
].join("\n");

const PI_USER_AGENT_BROWSER_SAFE_UPSTREAM = [
  "function loadNodeOs() {",
  "    if (typeof process === \"undefined\" || !(process.versions?.node || process.versions?.bun)) {",
  "        return null;",
  "    }",
  "    return process.getBuiltinModule?.(\"node:os\") ?? null;",
  "}",
  "const nodeOs = loadNodeOs();",
  "export function getPiUserAgent() {",
  "    return nodeOs ? `pi (${nodeOs.platform()} ${nodeOs.release()}; ${nodeOs.arch()})` : \"pi (browser)\";",
  "}",
  "",
].join("\n");

function writeRuntimePackages(cache) {
  writePackage(cache, "@earendil-works/pi-ai", { "dist/index.js": "", "dist/utils/pi-user-agent.js": PI_USER_AGENT_BROWSER_SAFE_UPSTREAM });
  writePackage(cache, "@earendil-works/pi-agent-core", { "dist/index.js": "" });
  writePackage(cache, "typescript", { "index.js": "" });
}

function writePiTuiCache(cache) {
  writePackage(cache, "@earendil-works/pi-tui", {
    "dist/index.js": "",
    "dist/stdin-buffer.js": `const ESC = "\\x1b";
const BRACKETED_PASTE_START = "\\x1b[200~";
const BRACKETED_PASTE_END = "\\x1b[201~";
class StdinBuffer {
  process(data) {
    let str;
    if (Buffer.isBuffer(data)) {
      str = data.toString();
    } else {
      str = data;
    }
        if (str.length === 0 && this.buffer.length === 0) {
            this.emitDataSequence("");
            return;
        }
  }
}
`,
  });
}

function writeBundledExtensionFixtures(cache, { includeWindowsBroken = false } = {}) {
  writePackage(cache, "pi-bar", { "index.ts": "" });
  writePackage(cache, "@narumitw/pi-goal", { "src/index.ts": "" });
  writePackage(cache, "pi-companion", { "index.ts": "" });
  writePackage(cache, "pi-hashline-edit-pro", { "index.ts": "" });
  writePackage(cache, "@gamaraan/todos-tool", { "src/index.ts": "" });
  writePackage(cache, "pi-agent", { "index.ts": "" });
  writePackage(cache, "pi-subagents", { "index.js": "" });
  writePackage(cache, "pi-memory", { "index.ts": "" });
  writePackage(cache, "pi-remote-control", { "index.js": "" });
  if (includeWindowsBroken) {
    writePackage(cache, "pi-web-access", { "index.ts": "" });
    writePackage(cache, "@ff-labs/pi-fff", { "src/index.ts": "" });
  }
}

function writeWin32TestEnv(baseEnv, extra = {}) {
  const { TERMUX_VERSION, PREFIX, NODE_COMPILE_CACHE, ...cleanBase } = baseEnv;
  return { ...cleanBase, AXUM_BUNDLED_PI_TEST_PLATFORM: "win32", AXUM_USER_PACKAGES_FILE: NO_USER_PACKAGES_FILE, ...extra };
}

function writeModelsConfig(agentDir, providers = {
  localmock: {
    api: "openai-completions",
    baseUrl: "http://127.0.0.1:1/v1",
    apiKey: "test-key",
    models: [{ id: "mock-a", name: "mock-a", reasoning: true, thinkingLevelMap: { off: null, minimal: "minimal", low: "low", medium: "medium", high: "high" } }],
  },
}) {
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "models.json"), JSON.stringify({ providers }));
}

test("axum without args shows Axum command help", () => {
  const result = run([]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:\n  axum\n  axum code \[--safe\] \[pi args\.\.\.\]/);
  assert.match(result.stdout, /axum web/);
  assert.match(result.stdout, /axum update/);
  assert.doesNotMatch(result.stdout, /provider web/);
});

test("axum help lists every supported bundled extension", async () => {
  const { supportedBundledPiExtensions } = await import("../src/bundled-pi-platform.js");
  const result = run([]);
  assert.equal(result.status, 0);
  for (const ext of supportedBundledPiExtensions()) {
    assert.ok(result.stdout.includes(`  - ${ext.packageName}`), `help output is missing ${ext.packageName}`);
  }
});

test("axum web rejects non-numeric --port with a clear error", () => {
  const result = run(["web", "--port", "abc"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid port: abc/);
});

test("package scripts delegate to axum entrypoints", () => {
  const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(packageJson.scripts.code, "node bin/axum.js code");
  assert.equal(packageJson.scripts.chat, "node bin/axum.js chat");
  assert.equal(packageJson.scripts.update, "node bin/axum.js update");
  assert.equal(packageJson.scripts.install, "node bin/axum.js install");
  assert.equal(packageJson.engines.node, ">=22.19.0");
});

test("provider command is no longer a public web entry", () => {
  const result = run(["provider", "web"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /axum web/);
  assert.doesNotMatch(result.stdout, /Axum provider setup:/);
});

test("axum code disables ambient extensions before loading bundled extensions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-bundled-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const argvFile = path.join(dir, "argv.json");
  writePackage(cache, "@earendil-works/pi-coding-agent", {
    "dist/cli.js": `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));`,
    "dist/utils/pi-user-agent.js": PI_USER_AGENT_VERSIONED_UPSTREAM,
    "dist/utils/tools-manager.js": "const chalk = { yellow: (s) => s };\nconst platform = () => process.platform;\nconst TERMUX_PACKAGES = {};\nconst config = { name: 'test' };\nfunction getToolPath() { return undefined; }\nasync function ensureTool(tool, { silent = false } = {}) {\n    if (platform() === \"android\") {\n        const pkgName = TERMUX_PACKAGES[tool] ?? tool;\n        if (!silent) {\n            console.log(chalk.yellow(\`${config.name} not found. Install with: pkg install ${pkgName}\`));\n        }\n        return undefined;\n    }\n}\nexport { ensureTool };\n",
  });
  writeRuntimePackages(cache);
  writePiTuiCache(cache);
  writeBundledExtensionFixtures(cache);
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "localmock", defaultModel: "mock-a", defaultThinkingLevel: "high" }));
  writeModelsConfig(agentDir);

  const result = spawnSync(process.execPath, ["bin/axum.js", "code", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir }),
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.equal(argv[0], "-ne");
  const expectedExtensionCount = 8;
  assert.equal(argv.filter((arg) => arg === "-e").length, expectedExtensionCount);
  assert.deepEqual(argv.slice(-7), ["--provider", "localmock", "--model", "mock-a", "--thinking", "high", "--help"]);
});

test("axum code --safe disables ambient extensions without loading bundled extensions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-safe-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const argvFile = path.join(dir, "argv.json");
  writePackage(cache, "@earendil-works/pi-coding-agent", {
    "dist/cli.js": `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));`,
    "dist/utils/pi-user-agent.js": PI_USER_AGENT_VERSIONED_UPSTREAM,
    "dist/utils/tools-manager.js": "export async function ensureTool() { return undefined; }\n",
  });
  writeRuntimePackages(cache);
  writePiTuiCache(cache);
  writeBundledExtensionFixtures(cache);
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "localmock", defaultModel: "mock-a", defaultThinkingLevel: "high" }));
  writeModelsConfig(agentDir);

  const result = spawnSync(process.execPath, ["bin/axum.js", "code", "--safe", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir }),
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.equal(argv[0], "-ne");
  assert.equal(argv.includes("--safe"), false);
  assert.equal(argv.filter((arg) => arg === "-e").length, 0);
  assert.deepEqual(argv.slice(-7), ["--provider", "localmock", "--model", "mock-a", "--thinking", "high", "--help"]);
});

test("axum help lists the resume command", () => {
  const result = run([]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /axum resume \[--safe\]/);
  assert.match(result.stdout, /equivalent to `axum code --resume`/);
});

test("axum resume forwards --resume to bundled Pi", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-resume-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const argvFile = path.join(dir, "argv.json");
  writePackage(cache, "@earendil-works/pi-coding-agent", {
    "dist/cli.js": `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));`,
    "dist/utils/pi-user-agent.js": PI_USER_AGENT_VERSIONED_UPSTREAM,
    "dist/utils/tools-manager.js": "export async function ensureTool() { return undefined; }\n",
  });
  writeRuntimePackages(cache);
  writePiTuiCache(cache);
  writeBundledExtensionFixtures(cache);
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "localmock", defaultModel: "mock-a", defaultThinkingLevel: "high" }));
  writeModelsConfig(agentDir);

  const result = spawnSync(process.execPath, ["bin/axum.js", "resume", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir }),
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  // resume maps to `code --resume`, appended after the provider defaults.
  assert.deepEqual(argv.slice(-8), ["--provider", "localmock", "--model", "mock-a", "--thinking", "high", "--resume", "--help"]);
});


test("axum help lists the chat command", () => {
  const result = run([]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /axum chat \[pi-web args\.\.\.\]/);
  assert.match(result.stdout, /@agegr\/pi-web/);
});

test("axum chat passes through args to bundled pi-web and forwards the exit code", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-chat-"));
  const argvFile = path.join(dir, "argv.json");
  const piWebDir = writePackage(dir, "@agegr/pi-web", {
    "bin/pi-web.js": `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2))); process.exit(3);\n`,
    ".next/static/css/theme.css": ":root{--user-bg:#fff}html.dark{--user-bg:#111}",
  });
  const result = spawnSync(process.execPath, ["bin/axum.js", "chat", "--port", "31241", "--no-open"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_PI_WEB_DIR: piWebDir },
    timeout: 30000,
  });
  assert.equal(result.status, 3, result.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.deepEqual(argv, ["--port", "31241", "--no-open"]);
});

test("axum chat exits 1 with a clear error when the pi-web bin is missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-chat-missing-"));
  const result = spawnSync(process.execPath, ["bin/axum.js", "chat"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_PI_WEB_DIR: dir },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /@agegr\/pi-web bin not found at AXUM_PI_WEB_DIR/);
});
function writePiEnvProbeCache(cache, envFile) {
  writePackage(cache, "@earendil-works/pi-coding-agent", {
    "dist/cli.js": `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(envFile)}, JSON.stringify({ compileCache: process.env.NODE_COMPILE_CACHE ?? null, explicitThinking: process.env.AXUM_EXPLICIT_THINKING ?? null, args: process.argv.slice(2) }));`,
    "dist/utils/pi-user-agent.js": PI_USER_AGENT_VERSIONED_UPSTREAM,
    "dist/utils/tools-manager.js": "export async function ensureTool() { return undefined; }\n",
  });
  writeRuntimePackages(cache);
  writePiTuiCache(cache);
  writeBundledExtensionFixtures(cache);
}

function writeAgentSettings(agentDir) {
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "localmock", defaultModel: "mock-a", defaultThinkingLevel: "high" }));
  writeModelsConfig(agentDir);
}

test("npm registers pi as the Axum coding entry without replacing existing commands", () => {
  const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.deepEqual(packageJson.bin, { axum: "bin/axum.js", code: "bin/code.js", pi: "bin/code.js" });
  const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
  assert.deepEqual(lock.packages[""].bin, packageJson.bin);
});

test("the pi entry preserves Axum defaults, extensions and Pi CLI arguments", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-pi-entry-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cache = path.join(dir, "cache");
  const agentDir = path.join(dir, "agent");
  const envFile = path.join(dir, "env.json");
  writePiEnvProbeCache(cache, envFile);
  writeAgentSettings(agentDir);
  const env = writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir });
  const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const cases = [[], ["--help"], ["--version"], ["--mode", "rpc", "--session", "session with spaces.jsonl"], ["--safe", "--provider=custom", "--model", "custom-model", "--thinking", "low"]];
  for (const args of cases) {
    const expected = spawnSync(process.execPath, ["bin/axum.js", "code", ...args], { env, encoding: "utf8", timeout: 30000 });
    assert.equal(expected.status, 0, expected.stderr);
    const expectedProbe = JSON.parse(fs.readFileSync(envFile, "utf8"));
    const actual = spawnSync(process.execPath, [packageJson.bin.pi, ...args], { env, encoding: "utf8", timeout: 30000 });
    assert.equal(actual.status, 0, actual.stderr);
    const actualProbe = JSON.parse(fs.readFileSync(envFile, "utf8"));
    assert.deepEqual(actualProbe, expectedProbe, `pi must match axum code for ${JSON.stringify(args)}`);
    assert.equal(actualProbe.args[0], "-ne");
    assert.equal(actualProbe.args.includes("--safe"), false);
    assert.equal(actualProbe.args.includes("-e"), !args.includes("--safe"));
  }
});

test("axum code injects versioned NODE_COMPILE_CACHE under the bundled cache root", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-v8cache-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const envFile = path.join(dir, "env.json");
  writePiEnvProbeCache(cache, envFile);
  writeAgentSettings(agentDir);

  const result = spawnSync(process.execPath, ["bin/axum.js", "code", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir }),
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  const probe = JSON.parse(fs.readFileSync(envFile, "utf8"));
  assert.equal(probe.compileCache, path.join(cache, `v8-compile-cache-${process.version}`));
});

test("axum code preserves a pre-existing NODE_COMPILE_CACHE", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-v8cache-keep-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const envFile = path.join(dir, "env.json");
  writePiEnvProbeCache(cache, envFile);
  writeAgentSettings(agentDir);

  const result = spawnSync(process.execPath, ["bin/axum.js", "code", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir, NODE_COMPILE_CACHE: "/custom/compile-cache" }),
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  const probe = JSON.parse(fs.readFileSync(envFile, "utf8"));
  assert.equal(probe.compileCache, "/custom/compile-cache");
});

test("terminal Code reuses its process while inherited loaders stay isolated", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-process-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cache = path.join(dir, "cache");
  const agentDir = path.join(dir, "agent");
  const probeFile = path.join(dir, "probe.json");
  writePiEnvProbeCache(cache, probeFile);
  writeAgentSettings(agentDir);
  fs.writeFileSync(path.join(cache, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js"),
    `import fs from "node:fs"; import { getCompileCacheDir } from "node:module"; fs.writeFileSync(${JSON.stringify(probeFile)}, JSON.stringify({ pid: process.pid, inherited: globalThis.oldLoader ?? false, compileCache: getCompileCacheDir() }));`);
  const loader = path.join(dir, "pi-web-fast-loader.js");
  fs.writeFileSync(loader, "globalThis.oldLoader = true;");
  for (const inherited of [false, true]) {
    const env = writeWin32TestEnv(process.env, { HOME: path.join(dir, "home"), AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir, NODE_OPTIONS: inherited ? `--import=${JSON.stringify(pathToFileURL(loader).href)}` : "" });
    const result = spawnSync(process.execPath, ["bin/axum.js", "code", "--help"], { env, encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    const probe = JSON.parse(fs.readFileSync(probeFile, "utf8"));
    assert.equal(probe.pid === result.pid, !inherited);
    assert.equal(probe.inherited, false);
    assert.ok(probe.compileCache?.startsWith(path.join(cache, `v8-compile-cache-${process.version}`)));
  }
});

test("axum code prefers compiled extension JS over TS sources", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-compiled-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const argvFile = path.join(dir, "argv.json");
  writePackage(cache, "@earendil-works/pi-coding-agent", {
    "dist/cli.js": `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));`,
    "dist/utils/pi-user-agent.js": PI_USER_AGENT_VERSIONED_UPSTREAM,
    "dist/utils/tools-manager.js": "export async function ensureTool() { return undefined; }\n",
  });
  writeRuntimePackages(cache);
  writePiTuiCache(cache);
  writePackage(cache, "pi-bar", {
    "index.ts": "",
    "index.js": "export default () => {};\n",
  });
  const sourceHash = createHash("sha256").update("").digest("hex");
  fs.writeFileSync(path.join(cache, "node_modules", "pi-bar", ".axum-compile.json"), JSON.stringify({ version: 2, files: { "index.ts": sourceHash } }));
  writePackage(cache, "@narumitw/pi-goal", { "src/index.ts": "" });
  writePackage(cache, "pi-companion", { "index.ts": "" });
  writePackage(cache, "pi-hashline-edit-pro", { "index.ts": "" });
  writePackage(cache, "@gamaraan/todos-tool", { "src/index.ts": "" });
  writePackage(cache, "pi-agent", { "index.ts": "" });
  writePackage(cache, "pi-subagents", { "index.js": "" });
  writePackage(cache, "pi-memory", { "index.ts": "" });
  writePackage(cache, "pi-remote-control", { "index.js": "" });
  writeAgentSettings(agentDir);

  const result = spawnSync(process.execPath, ["bin/axum.js", "code", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir }),
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  const compiledIndex = argv.indexOf(path.join(cache, "node_modules", "pi-bar", "index.js"));
  assert.notEqual(compiledIndex, -1);
  assert.equal(argv[compiledIndex - 1], "-e");
  assert.equal(argv.filter((arg) => arg === "-e").length, 8);
});

test("axum web does not fall through to bundled Pi install", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-cli-"));
  const child = spawn(process.execPath, ["bin/axum.js", "web", "--port", "18180"], {
    env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, AXUM_PROVIDER_WEB_NO_OPEN: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`axum web did not start; output: ${output}`)), 5000);
      child.stdout.on("data", () => {
        if (output.includes("Axum provider setup:")) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`axum web exited early with ${code}; output: ${output}`));
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.doesNotMatch(output, /Axum first-run setup/);
    assert.doesNotMatch(output, /installing bundled Pi/);
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
  }
});

test("axum update reinstalls from main branch tarball", () => {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-stub-"));
  const isWin = process.platform === "win32";
  const npmPath = path.join(stubDir, isWin ? "npm.cmd" : "npm");
  const npmScript = path.join(stubDir, "npm-cli.js");
  const argvFile = path.join(stubDir, "argv.json");
  const script = `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\n`;
  fs.writeFileSync(path.join(stubDir, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(npmScript, script);
  if (isWin) {
    fs.writeFileSync(npmPath, `@node "%~dp0npm-cli.js" %*\r\n`);
  } else {
    fs.writeFileSync(npmPath, `#!/usr/bin/env node\n${script}`);
    fs.chmodSync(npmPath, 0o755);
  }
  const result = spawnSync(process.execPath, ["bin/axum.js", "update"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_BUNDLED_PI_NPM: npmPath },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Updating Axum from main branch/);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.deepEqual(argv, ["install", "-g", "https://codeload.github.com/SakuraByteCore/AxumAgent/tar.gz/refs/heads/main", "--no-fund", "--no-update-notifier", "--maxsockets=32"]);
});

test("axum update runs explicit npm JavaScript commands on Windows", () => {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-explicit-npm-"));
  const fakeNpm = path.join(stubDir, "fake-npm.js");
  const argvFile = path.join(stubDir, "argv-explicit.json");
  fs.writeFileSync(path.join(stubDir, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(fakeNpm, `#!/usr/bin/env node\nimport fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\n`);
  fs.chmodSync(fakeNpm, 0o755);

  const result = spawnSync(process.execPath, ["bin/axum.js", "update"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_BUNDLED_PI_NPM: fakeNpm },
  });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Updating Axum from main branch/);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.deepEqual(argv, ["install", "-g", "https://codeload.github.com/SakuraByteCore/AxumAgent/tar.gz/refs/heads/main", "--no-fund", "--no-update-notifier", "--maxsockets=32"]);
});

test("axum update <version> pulls the matching git tag tarball", () => {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-ver-"));
  const isWin = process.platform === "win32";
  const npmPath = path.join(stubDir, isWin ? "npm.cmd" : "npm");
  const npmScript = path.join(stubDir, "npm-cli.js");
  const argvFile = path.join(stubDir, "argv.json");
  const script = `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\n`;
  fs.writeFileSync(path.join(stubDir, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(npmScript, script);
  if (isWin) {
    fs.writeFileSync(npmPath, `@node "%~dp0npm-cli.js" %*\r\n`);
  } else {
    fs.writeFileSync(npmPath, `#!/usr/bin/env node\nimport fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\n`);
    fs.chmodSync(npmPath, 0o755);
  }
  const result = spawnSync(process.execPath, ["bin/axum.js", "update", "v0.5.3"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_BUNDLED_PI_NPM: npmPath },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Updating Axum from version v0\.5\.3/);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.deepEqual(argv, ["install", "-g", "https://codeload.github.com/SakuraByteCore/AxumAgent/tar.gz/refs/tags/v0.5.3", "--no-fund", "--no-update-notifier", "--maxsockets=32"]);
});

test("axum update accepts a version without v prefix", () => {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-nov-"));
  const isWin = process.platform === "win32";
  const npmPath = path.join(stubDir, isWin ? "npm.cmd" : "npm");
  const npmScript = path.join(stubDir, "npm-cli.js");
  const argvFile = path.join(stubDir, "argv.json");
  const script = `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\n`;
  fs.writeFileSync(path.join(stubDir, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(npmScript, script);
  if (isWin) {
    fs.writeFileSync(npmPath, `@node "%~dp0npm-cli.js" %*\r\n`);
  } else {
    fs.writeFileSync(npmPath, `#!/usr/bin/env node\n${script}`);
    fs.chmodSync(npmPath, 0o755);
  }

  const result = spawnSync(process.execPath, ["bin/axum.js", "update", "1.0.0"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_BUNDLED_PI_NPM: npmPath },
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.deepEqual(argv, ["install", "-g", "https://codeload.github.com/SakuraByteCore/AxumAgent/tar.gz/refs/tags/v1.0.0", "--no-fund", "--no-update-notifier", "--maxsockets=32"]);
});

for (const args of [["update"], ["update", "1.2.4"]]) {
  test(`axum ${args.join(" ")} does not pass the old Code preload to npm`, t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-preload-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const npm = path.join(dir, "npm.cjs");
    const loader = new URL("../src/pi-web-fast-loader.js", import.meta.url).href;
    const userPreload = path.join(dir, "user preload.cjs");
    fs.writeFileSync(userPreload, "module.exports = {};\n");
    const userOption = `--require ${JSON.stringify(userPreload.replaceAll("\\", "/"))}`;
    fs.writeFileSync(npm, '#!/usr/bin/env node\nconsole.log(process.env.NODE_OPTIONS);\n', { mode: 0o755 });
    const result = spawnSync(process.execPath, ["bin/axum.js", ...args], {
      encoding: "utf8",
      timeout: 10000,
      env: writeWin32TestEnv(process.env, {
        AXUM_BUNDLED_PI_NPM: npm,
        NODE_OPTIONS: `--no-warnings --import=${JSON.stringify(loader)} ${userOption}`,
      }),
    });
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
    assert.equal(result.stdout.trim().split(/\r?\n/).at(-1), `--no-warnings ${userOption}`);
  });
}

test("axum update propagates npm failure", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-failure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const npm = path.join(dir, "npm.cjs");
  fs.writeFileSync(npm, '#!/usr/bin/env node\nconsole.error("fixture: npm install failed"); process.exit(37);\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, ["bin/axum.js", "update"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_NPM: npm }),
  });
  assert.equal(result.status, 37, result.error?.message ?? result.stderr);
  assert.match(result.stderr, /fixture: npm install failed/);
});

test("axum update rejects an invalid version string", () => {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-update-bad-"));
  const isWin = process.platform === "win32";
  const npmPath = path.join(stubDir, isWin ? "npm.cmd" : "npm");
  const npmScript = path.join(stubDir, "npm-cli.js");
  const argvFile = path.join(stubDir, "argv.json");
  const script = `import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));\n`;
  fs.writeFileSync(path.join(stubDir, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(npmScript, script);
  if (isWin) {
    fs.writeFileSync(npmPath, `@node "%~dp0npm-cli.js" %*\r\n`);
  }

  const result = spawnSync(process.execPath, ["bin/axum.js", "update", "not-a-version"], {
    encoding: "utf8",
    env: { ...process.env, AXUM_BUNDLED_PI_NPM: npmPath },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /invalid version/);
});

test("axum versions prints the installed version", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-versions-cli-"));
  const child = spawn(process.execPath, ["bin/axum.js", "versions"], {
    env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, AXUM_NO_FETCH_TAGS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  await new Promise((resolve) => child.once("exit", resolve));
  assert.match(output, new RegExp(`axum ${getInstalledVersion().replace(/\./g, "\\.")} \\(installed\\)`));
});

test("axum install <pkg> installs a user extension end to end", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-install-"));
  const agentDir = path.join(dir, "agent");
  const cache = path.join(dir, "cache");
  const manifest = path.join(dir, "packages.json");
  const argvFile = path.join(dir, "argv.json");
  const fakeNpm = path.join(dir, "fake-npm.js");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }));
  const cliScript = `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));`;
  const stdinBuffer = `const ESC = "\\x1b";
const BRACKETED_PASTE_START = "\\x1b[200~";
const BRACKETED_PASTE_END = "\\x1b[201~";
class StdinBuffer {
  process(data) {
    let str;
    if (Buffer.isBuffer(data)) {
      str = data.toString();
    } else {
      str = data;
    }
        if (str.length === 0 && this.buffer.length === 0) {
            this.emitDataSequence("");
            return;
        }
  }
}`;
  fs.writeFileSync(fakeNpm, `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const prefix = process.argv[process.argv.indexOf('--prefix') + 1];
function pkg(name, files, manifest) { const root = path.join(prefix, 'node_modules', ...name.split('/')); fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name, version: '0.0.0', ...manifest })); for (const [file, content] of Object.entries(files)) { const target = path.join(root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); } }
pkg('@earendil-works/pi-coding-agent', { 'dist/cli.js': ${JSON.stringify(cliScript)}, 'dist/utils/pi-user-agent.js': ${JSON.stringify(PI_USER_AGENT_VERSIONED_UPSTREAM)}, 'dist/utils/tools-manager.js': 'export async function ensureTool() { return undefined; }\\n', 'node_modules/undici/lib/web/webidl/index.js': 'webidl.util.markAsUncloneable = markAsUncloneable\\n' });
pkg('@earendil-works/pi-ai', { 'dist/index.js': '', 'dist/utils/pi-user-agent.js': ${JSON.stringify(PI_USER_AGENT_BROWSER_SAFE_UPSTREAM)} });
pkg('@earendil-works/pi-agent-core', { 'dist/index.js': '' });
pkg('typescript', { 'index.js': '' });
pkg('@earendil-works/pi-tui', { 'dist/index.js': '', 'dist/stdin-buffer.js': ${JSON.stringify(stdinBuffer)} });
pkg('pi-bar', { 'index.ts': 'export default {};' });
pkg('@narumitw/pi-goal', { 'src/index.ts': 'export default {};' });
pkg('pi-companion', { 'index.ts': 'export default {};' });
pkg('pi-hashline-edit-pro', { 'index.ts': 'export default {};' });
pkg('@gamaraan/todos-tool', { 'src/index.ts': 'export default {};' });
pkg('pi-agent', { 'index.ts': 'export default {};' });
pkg('pi-subagents', { 'index.js': 'export default {};' });
pkg('pi-memory', { 'index.ts': 'export default {};' });
pkg('pi-remote-control', { 'index.js': 'export default {};' });
pkg('pi-foo', { 'index.ts': 'export default {};' }, { pi: { extensions: ['./index.ts'] } });`);
  fs.chmodSync(fakeNpm, 0o755);
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "localmock", defaultModel: "mock-a", defaultThinkingLevel: "high" }));
  writeModelsConfig(agentDir);

  // Pass a duplicate package name with an older version first: the last spec
  // for a given package name must win and the manifest must stay single-entry.
  const result = spawnSync(process.execPath, ["bin/axum.js", "install", "npm:pi-foo@0.9.0", "npm:pi-foo@1.0.0"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, AXUM_BUNDLED_PI_NPM: fakeNpm, AXUM_USER_PACKAGES_FILE: manifest }),
    timeout: 60000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /installed pi-foo@1\.0\.0 -> pi-foo\/index\.ts/);
  assert.doesNotMatch(result.stdout, /pi-foo@0\.9\.0/);
  const saved = JSON.parse(fs.readFileSync(manifest, "utf8"));
  assert.deepEqual(saved.packages, [{ name: "pi-foo@1.0.0", packageName: "pi-foo", extensionPath: "index.ts" }]);
  assert.equal(fs.existsSync(path.join(cache, "node_modules", "pi-foo", "index.js")), true);

  const codeResult = spawnSync(process.execPath, ["bin/axum.js", "code", "--help"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir, AXUM_USER_PACKAGES_FILE: manifest }),
    timeout: 60000,
  });
  assert.equal(codeResult.status, 0, codeResult.stderr);
  const argv = JSON.parse(fs.readFileSync(argvFile, "utf8"));
  assert.equal(argv[0], "-ne");
  assert.equal(argv.filter((arg) => arg === "-e").length, 9);
  const userEntry = argv.filter((arg) => arg.includes("pi-foo"));
  assert.equal(userEntry.length, 1, `pi-foo missing from argv: ${argv.join(" ")}`);
  assert.equal(path.basename(userEntry[0]), "index.js");
});

test("axum install rejects packages managed by the bundled set", () => {
  const result = spawnSync(process.execPath, ["bin/axum.js", "install", "npm:pi-memory@9.9.9"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env),
    timeout: 30000,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /already part of Axum's bundled extension set/);
});

test("axum install rolls back the manifest when the package is not a Pi extension", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-install-rollback-"));
  const cache = path.join(dir, "cache");
  const manifest = path.join(dir, "packages.json");
  const fakeNpm = path.join(dir, "fake-npm.js");
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }));
  const cliScript = "";
  const stdinBuffer = `const ESC = "\\x1b";
const BRACKETED_PASTE_START = "\\x1b[200~";
const BRACKETED_PASTE_END = "\\x1b[201~";
class StdinBuffer {
  process(data) {
    let str;
    if (Buffer.isBuffer(data)) {
      str = data.toString();
    } else {
      str = data;
    }
        if (str.length === 0 && this.buffer.length === 0) {
            this.emitDataSequence("");
            return;
        }
  }
}`;
  const fixtures = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const prefix = process.argv[process.argv.indexOf('--prefix') + 1];
function pkg(name, files, manifest) { const root = path.join(prefix, 'node_modules', ...name.split('/')); fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name, version: '0.0.0', ...manifest })); for (const [file, content] of Object.entries(files)) { const target = path.join(root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); } }
pkg('@earendil-works/pi-coding-agent', { 'dist/cli.js': ${JSON.stringify(cliScript)}, 'dist/utils/pi-user-agent.js': ${JSON.stringify(PI_USER_AGENT_VERSIONED_UPSTREAM)}, 'dist/utils/tools-manager.js': 'export async function ensureTool() { return undefined; }\\n', 'node_modules/undici/lib/web/webidl/index.js': 'webidl.util.markAsUncloneable = markAsUncloneable\\n' });
pkg('@earendil-works/pi-ai', { 'dist/index.js': '', 'dist/utils/pi-user-agent.js': ${JSON.stringify(PI_USER_AGENT_BROWSER_SAFE_UPSTREAM)} });
pkg('@earendil-works/pi-agent-core', { 'dist/index.js': '' });
pkg('typescript', { 'index.js': '' });
pkg('@earendil-works/pi-tui', { 'dist/index.js': '', 'dist/stdin-buffer.js': ${JSON.stringify(stdinBuffer)} });
pkg('pi-bar', { 'index.ts': 'export default {};' });
pkg('@narumitw/pi-goal', { 'src/index.ts': 'export default {};' });
pkg('pi-companion', { 'index.ts': 'export default {};' });
pkg('pi-hashline-edit-pro', { 'index.ts': 'export default {};' });
pkg('@gamaraan/todos-tool', { 'src/index.ts': 'export default {};' });
pkg('pi-agent', { 'index.ts': 'export default {};' });
pkg('pi-subagents', { 'index.js': 'export default {};' });
pkg('pi-memory', { 'index.ts': 'export default {};' });
pkg('pi-remote-control', { 'index.js': 'export default {};' });
pkg('pi-foo', { 'index.ts': 'export default {};' });`;
  fs.writeFileSync(fakeNpm, fixtures);
  fs.chmodSync(fakeNpm, 0o755);

  const result = spawnSync(process.execPath, ["bin/axum.js", "install", "npm:pi-foo@1.0.0"], {
    encoding: "utf8",
    env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, AXUM_BUNDLED_PI_NPM: fakeNpm, AXUM_USER_PACKAGES_FILE: manifest }),
    timeout: 60000,
  });
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /declares no "pi"\.extensions entry point/);
  assert.deepEqual(JSON.parse(fs.readFileSync(manifest, "utf8")).packages, []);
});

test("install rejects retired pi-subagents before touching configuration", () => {
  const result = run(["install", "pi-subagents@0.74.0"]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /pi-subagents is disabled; use dispatch_agent/);
});


test("axum distinguishes explicit thinking from injected defaults for live settings", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-cli-thinking-origin-"));
  try {
    const agentDir = path.join(dir, "agent");
    const cache = path.join(dir, "cache");
    const envFile = path.join(dir, "env.json");
    writePiEnvProbeCache(cache, envFile);
    writeAgentSettings(agentDir);
    for (const args of [["--help"], ["--thinking", "low", "--help"], ["--thinking=off", "--help"]]) {
      const result = spawnSync(process.execPath, ["bin/axum.js", "code", ...args], {
        encoding: "utf8", timeout: 30000,
        env: writeWin32TestEnv(process.env, { AXUM_BUNDLED_PI_DIR: cache, PI_CODING_AGENT_DIR: agentDir, AXUM_EXPLICIT_THINKING: "inherited" }),
      });
      assert.equal(result.status, 0, result.stderr);
      const probe = JSON.parse(fs.readFileSync(envFile, "utf8"));
      const isExplicit = args.length > 1;
      assert.equal(probe.explicitThinking, isExplicit ? "1" : "0");
      assert.equal(probe.args.filter(arg => arg === "--thinking" || arg.startsWith("--thinking=")).length, 1);
      assert.deepEqual(probe.args.slice(-args.length), args);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

for (const flag of ["--version", "-v"]) {
  test(`axum ${flag} prints the installed version without starting Pi`, () => {
    const result = run([flag]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), `axum ${getInstalledVersion()}`);
  });
}

test("axum uninstall removes only selected user extensions without installing packages", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-uninstall-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "packages.json"), cache = path.join(dir, "cache");
  const removed = { name: "pi-mcp-adapter@2.37.0", packageName: "pi-mcp-adapter", extensionPath: "index.ts" };
  const keep = { name: "@scope/keep@1.0.0", packageName: "@scope/keep", extensionPath: "index.js", custom: true };
  const retired = { name: "pi-subagents@0.74.0", packageName: "pi-subagents" };
  const env = { ...process.env, AXUM_USER_PACKAGES_FILE: file, AXUM_BUNDLED_PI_DIR: cache, AXUM_BUNDLED_PI_NPM: path.join(dir, "must-not-run-npm") };
  const exec = args => spawnSync(process.execPath, ["bin/axum.js", "uninstall", ...args], { encoding: "utf8", env });
  for (const original of [{ packages: [removed, keep, retired], extra: "preserve" }, [removed, keep, retired]]) {
    fs.writeFileSync(file, JSON.stringify(original));
    const result = exec(["npm:pi-mcp-adapter@2.37.0"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /removed pi-mcp-adapter@2\.37\.0/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), Array.isArray(original) ? [keep, retired] : { ...original, packages: [keep, retired] });
    const unchanged = fs.readFileSync(file, "utf8");
    for (const [args, status] of [[["pi-mcp-adapter"], 0], [[], 1], [["npm:"], 1], [["keep", "--help"], 0]]) {
      assert.equal(exec(args).status, status);
      assert.equal(fs.readFileSync(file, "utf8"), unchanged);
    }
    assert.equal(fs.existsSync(cache), false);
  }
  const result = exec(["@scope/keep", "pi-subagents"]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), []);
});
