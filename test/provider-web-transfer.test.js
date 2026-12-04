import "./helpers/isolated-home.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { startProviderWeb } from "../src/provider-web.js";

test("single provider transfers preserve unrelated data and overwrite matching names", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-web-transfer-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const provider = { api: "openai-responses", baseUrl: "https://example.com/v1", apiKey: "test-key", headers: { "X-Test": "retained" }, maxTokens: 64000, models: [{ id: "m-1", default: true, contextWindow: 128000, maxTokens: 64000, reasoning: true }] };
  const modelsFile = path.join(dir, "models.json");
  const settingsFile = path.join(dir, "settings.json");
  const original = { userAgent: "retained-agent", providers: { alpha: provider, beta: { ...provider, api: "anthropic-messages", apiKey: "test-beta" } } };
  const settings = { defaultProvider: "alpha", defaultModel: "m-1", defaultThinkingLevel: "high", language: "zh" };
  fs.writeFileSync(modelsFile, JSON.stringify(original));
  fs.writeFileSync(settingsFile, JSON.stringify(settings));
  fs.writeFileSync(path.join(dir, "prompt-history-global"), JSON.stringify("global: omitted from single-provider export") + "\n");
  fs.mkdirSync(path.join(dir, "sessions", "project"), { recursive: true });
  fs.writeFileSync(path.join(dir, "sessions", "project", "prompt-history"), JSON.stringify("project: omitted from single-provider export") + "\n");
  const { server, url } = await startProviderWeb({ openBrowser: false });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const html = await (await fetch(url)).text();
  const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  new vm.Script(script);
  assert.match(script, /data-export=/);
  assert.match(script, /exportProviderAction\(b\.getAttribute\('data-export'\)\)/);
  const dictionaries = JSON.parse(script.match(/const I18N=(\{.*?\});/s)[1]);
  for (const dictionary of Object.values(dictionaries)) {
    for (const key of ["provExport", "exportProviders", "providerTransferHint"]) assert.ok(dictionary[key]);
  }
  const token = JSON.parse(script.match(/const token=("(?:[^"\\]|\\.)*")/)[1]);
  const request = (route, body) => fetch(new URL(route, url), {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-axum-token": token, "content-type": "application/json", connection: "close" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const exportedRes = await request("/api/providers/export", { name: "beta", files: ["../invalid.jsonl"] });
  assert.equal(exportedRes.status, 200);
  assert.match(exportedRes.headers.get("content-disposition"), /axum-provider-.*\.json/);
  assert.equal(exportedRes.headers.get("cache-control"), "no-store");
  const exported = await exportedRes.json();
  assert.deepEqual(exported, { providers: { beta: original.providers.beta } });
  const defaultRes = await request("/api/providers/export?name=alpha");
  assert.equal(defaultRes.status, 200);
  assert.deepEqual(await defaultRes.json(), { providers: { alpha: provider }, defaultProvider: "alpha", defaultModel: "m-1", defaultThinkingLevel: "high" });
  const getRes = await request("/api/providers/export?name=beta");
  assert.deepEqual(await getRes.json(), exported);
  for (const name of ["missing", "", [], "__proto__"]) {
    assert.equal((await request("/api/providers/export", { name })).status, 400);
  }
  assert.equal((await request("/api/providers/export?name=missing")).status, 400);
  const changed = { ...provider, apiKey: "replacement-test-key", models: [{ id: "m-2", maxTokens: 32000 }] };
  const config = { providers: { beta: changed } };
  const skipped = await request("/api/providers/import", { config, overwrite: false });
  assert.equal((await skipped.json()).skipped, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(modelsFile, "utf8")), original);
  const imported = await request("/api/providers/import", { config });
  assert.equal(imported.status, 200);
  assert.deepEqual(await imported.json(), { added: 0, skipped: 0, replaced: 1, rejected: 0, total: 2, defaultRestored: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(modelsFile, "utf8")), { ...original, providers: { alpha: provider, beta: changed } });
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, "utf8")), settings);
  const restored = await request("/api/providers/import", { config: exported });
  assert.equal((await restored.json()).replaced, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(modelsFile, "utf8")), original);
  const added = await request("/api/providers/import", { config: { providers: { gamma: provider } } });
  assert.equal((await added.json()).added, 1);
});

test("Web export actions send only the chosen provider or the existing bulk session selection", async () => {
  const source = fs.readFileSync(new URL("../src/provider-web.js", import.meta.url), "utf8");
  const requests = [];
  const statuses = [];
  let downloads = 0;
  const link = { click() { downloads++; }, remove() {} };
  const controls = new Map();
  const context = vm.createContext({
    $: id => { if (!controls.has(id)) controls.set(id, {}); return controls.get(id); },
    selectedSessions: new Set(["project/session.jsonl"]),
    apiFetch: async (url, options) => { requests.push({ url, body: JSON.parse(options.body) }); return { ok: true, blob: async () => new Blob(["{}"]), headers: new Headers() }; },
    document: { createElement: () => link, body: { appendChild() {} } },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    T: key => key,
    setStatus: (type, message) => statuses.push({ type, message }),
  });
  vm.runInContext(source.slice(source.indexOf("function setTransferStatus("), source.indexOf("$('importProviders').onclick=")), context);
  await context.exportProviderAction("beta");
  await controls.get("exportProviders").onclick();
  assert.deepEqual(requests, [
    { url: "/api/providers/export", body: { name: "beta" } },
    { url: "/api/providers/export", body: { files: ["project/session.jsonl"] } },
  ]);
  assert.equal(downloads, 2);
  assert.deepEqual(statuses, [{ type: "ok", message: "exported" }]);
  assert.equal(controls.get("transferStatus").textContent, "backupExported");
});

function postBackup(url, token, body) {
  return fetch(new URL("/api/providers/import", url), {
    method: "POST", headers: { "x-axum-token": token, "content-type": "application/json" }, body,
  });
}

async function transferFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-backup-roundtrip-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = root;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { server, url } = await startProviderWeb({ openBrowser: false });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const html = await (await fetch(url)).text();
  return { root, url, token: JSON.parse(html.match(/const token=("[^"]+")/)[1]) };
}

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

test("combined downloads above 4 MiB restore intact through the current import caller", async t => {
  const { root, url, token } = await transferFixture(t);
  const session = "project/demo.jsonl";
  const sessionContent = JSON.stringify({ type: "session", id: "demo", note: "会".repeat(750_000) }) + "\n";
  const historyContent = JSON.stringify("史".repeat(750_000)) + "\n";
  const history = path.join("project", "prompt-history");
  fs.mkdirSync(path.join(root, "sessions", "project"), { recursive: true });
  fs.writeFileSync(path.join(root, "sessions", session), sessionContent);
  fs.writeFileSync(path.join(root, "sessions", history), historyContent);
  const globalEntries = ["共享提示词 😀", "Global prompt\nsecond line"];
  const globalContent = globalEntries.map(entry => JSON.stringify(entry) + "\n").join("");
  fs.writeFileSync(path.join(root, "prompt-history-global"), globalContent);
  const providers = { demo: { api: "openai-completions", baseUrl: "https://example.invalid/v1", models: [{ id: "模型😀", contextWindow: 1000000 }] } };
  fs.writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers }));
  fs.writeFileSync(path.join(root, "settings.json"), JSON.stringify({ defaultProvider: "demo", defaultModel: "模型😀" }));
  const response = await fetch(new URL("/api/providers/export", url), {
    method: "POST", headers: { "x-axum-token": token, "content-type": "application/json" }, body: JSON.stringify({ files: [session] }),
  });
  assert.equal(response.status, 200);
  const download = await response.text();
  const backup = JSON.parse(download);
  assert.deepEqual(backup.promptHistory.map(({ project, scope }) => ({ project, scope })), [
    { project: "__global__", scope: "global" }, { project: "project", scope: "project" },
  ]);
  assert.deepEqual(backup.promptHistory[0].entries, globalEntries);
  const browserPayload = JSON.stringify({ config: backup, overwrite: true });
  assert.ok(Buffer.byteLength(browserPayload) > 4 * 1024 * 1024);

  const target = path.join(root, "restore");
  process.env.PI_CODING_AGENT_DIR = target;
  const restored = await postBackup(url, token, browserPayload);
  assert.equal(restored.status, 200);
  const imported = await restored.json();
  assert.equal(imported.sessions.added, 1);
  assert.equal(imported.promptHistory.added, 3);
  assert.equal(imported.defaultRestored, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, "models.json"), "utf8")).providers, providers);
  assert.equal(digest(fs.readFileSync(path.join(target, "sessions", session))), digest(sessionContent));
  assert.equal(digest(fs.readFileSync(path.join(target, "sessions", history))), digest(historyContent));
  assert.equal(fs.readFileSync(path.join(target, "prompt-history-global"), "utf8"), globalContent);
  const historyResponse = await fetch(new URL("/api/prompt-history", url), { headers: { "x-axum-token": token } });
  assert.equal(historyResponse.status, 200);
  const { projects } = await historyResponse.json();
  assert.deepEqual(projects.map(({ dir, scope, total }) => ({ dir, scope, total })), [
    { dir: "__global__", scope: "global", total: 2 }, { dir: "project", scope: "project", total: 1 },
  ]);
  assert.deepEqual(projects[0].entries.map(({ text }) => text), globalEntries.toReversed());

  // API clients can also wrap the formatted download directly, without compacting it.
  const skipped = await postBackup(url, token, `{"config":${download},"overwrite":false}`);
  assert.equal(skipped.status, 200);
  const result = await skipped.json();
  assert.equal(result.skipped, 1);
  assert.equal(result.sessions.skipped, 1);
  assert.equal(result.promptHistory.skipped, 3);
});

test("chunked UTF-8 restores multilingual names and models without changing their bytes", async t => {
  const { root, url, token } = await transferFixture(t);
  const providers = { "提供商": { baseUrl: "https://example.invalid/v1", api: "openai-completions", models: [{ id: "模型😀" }] } };
  const body = Buffer.from(JSON.stringify({ config: { providers } }));
  const nameSplit = body.indexOf(Buffer.from("提")) + 1;
  const emojiSplit = body.indexOf(Buffer.from("😀")) + 2;
  const req = http.request(new URL("/api/providers/import", url), {
    method: "POST", headers: { "x-axum-token": token, "content-type": "application/json", "transfer-encoding": "chunked" },
  });
  const status = new Promise((resolve, reject) => {
    req.once("error", reject);
    req.once("response", res => { res.resume(); res.once("end", () => resolve(res.statusCode)); });
  });
  req.write(body.subarray(0, nameSplit));
  await delay(40);
  req.write(body.subarray(nameSplit, emojiSplit));
  await delay(40);
  req.end(body.subarray(emojiSplit));
  assert.equal(await status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "models.json"), "utf8")).providers, providers);
});

test("oversized backup exports fail before download, and oversized imports do not write config", async t => {
  const { root, url, token } = await transferFixture(t);
  const modelsFile = path.join(root, "models.json");
  const original = JSON.stringify({ providers: { demo: { baseUrl: "https://example.invalid/v1", models: [], label: "大".repeat(2_850_000) } } });
  fs.writeFileSync(modelsFile, original);
  const headers = { "x-axum-token": token, "content-type": "application/json" };
  for (const [route, options] of [
    ["/api/providers/export", {}],
    ["/api/providers/export?name=demo", {}],
    ["/api/providers/export", { method: "POST", body: JSON.stringify({ name: "demo" }) }],
  ]) {
    const response = await fetch(new URL(route, url), { headers, ...options });
    assert.equal(response.status, 400);
    assert.equal(response.headers.has("content-disposition"), false);
    assert.match((await response.json()).error, /Backup exceeds the 8 MiB import limit/);
  }
  const oversized = await postBackup(url, token, `{"config":${original},"overwrite":true}`);
  assert.equal(oversized.status, 400);
  assert.match((await oversized.json()).error, /Request body too large/);
  assert.equal(digest(fs.readFileSync(modelsFile)), digest(original));
});
