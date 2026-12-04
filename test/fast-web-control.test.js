import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { startProviderWeb } from "../src/provider-web.js";

test("rendered Fast tier control saves and restores off/fast/ultrafast/off through the Web API", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-fast-control-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  t.after(() => { if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous; fs.rmSync(dir, { recursive: true, force: true }); });
  const { server, url } = await startProviderWeb({ openBrowser: false });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const target = new URL(url);
  const html = await (await fetch(url)).text();
  assert.match(html, /<label for="fastMode"/);
  assert.match(html, /<select id="fastMode"/);
  assert.match(html, /<option value="off"[^>]* selected>/);
  assert.ok(html.includes('<option value="fast">Fast</option>'));
  assert.ok(html.includes('<option value="ultrafast">Ultrafast</option>'));
  for (const key of ["fastMode", "fastModeOff", "fastModeHint"]) assert.equal(html.split('"' + key + '":').length - 1, 3);
  const token = JSON.parse(html.match(/const token=("[^"]+")/)[1]);
  const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  assert.ok(script);
  const start = script.indexOf("$('save').onclick=");
  const end = script.indexOf(";async function loadCommandSettings", start);
  assert.ok(start > 0 && end > start);
  const controls = new Map();
  const $ = id => { if (!controls.has(id)) controls.set(id, { value: "", checked: false, disabled: false }); return controls.get(id); };
  $("providerName").value = "local";
  $("baseUrl").value = "http://127.0.0.1:1/v1";
  $("apiKey").value = "***";
  $("apiShape").value = "openai-completions";
  const failures = [];
  const context = vm.createContext({ $, currentModelEfforts: new Map(), contextWindowEdits: new Map(), currentModels: ["mock"], currentDefaultId: "mock", loadedProvider: null,
    token, Headers, encodeURIComponent, JSON, Number,
    providerLastValid: { maxTokens: 16, reasoningEffort: "off" }, providerDefaults: { maxTokens: 16, reasoningEffort: "off" },
    currentApiForm: () => $("apiShape").value,
    tokenValue: id => Number($(id).value), tokenNumber: id => Number($(id).value),
    readTokenField: id => Number($(id).value),
    setStatus: (kind, message) => { if (kind === "err") failures.push(message); }, step: () => {}, T: key => key, loadExisting: () => {},
    fetch: (url, options) => fetch(new URL(url, target), options),
  });
  vm.runInContext(script.slice(script.indexOf("function apiFetch("), script.indexOf("const PRESETS=")), context);
  vm.runInContext(script.slice(script.indexOf("function modelListingContext("), script.indexOf("function renderModelList(")), context);
  vm.runInContext(script.slice(start, end), context);
  vm.runInContext(script.slice(script.indexOf("function updateKeyVisibilityIcon("), script.indexOf("$('saveRetry').onclick=")), context);
  const fill = script.slice(script.indexOf("function currentModelConfig("), script.indexOf("function newProviderForm("));
  Object.assign(context, { allDefaultProvider: "local", allDefaultModel: "mock", setComboModels: () => {}, setApiForm: api => { $("apiShape").value = api; }, renderModelList: () => {} });
  vm.runInContext(fill, context);
  for (const tier of ["off", "fast", "ultrafast", "off"]) {
    $("fastMode").value = tier;
    await $("save").onclick();
    assert.deepEqual(failures, []);
    const config = await (await fetch(new URL('/api/config', target), { headers: { 'x-axum-token': token } })).json();
    assert.equal(config.providers[0].fastTier, tier);
    assert.equal(config.providers[0].fastMode, tier === "fast");
    $("fastMode").value = "";
    context.fillProvider(config.providers[0], "off");
    assert.equal($("fastMode").value, tier);
    const metadata = JSON.parse(fs.readFileSync(path.join(dir, "axum.json"), "utf8"));
    assert.deepEqual(metadata.fastModels, tier === "fast" ? { local: ["mock"] } : {});
    assert.deepEqual(metadata.ultrafastModels, tier === "ultrafast" ? { local: ["mock"] } : {});
    assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, "models.json")))).includes("service_tier"), false);
  }
  const saveLegacy = (fields) => fetch(new URL('/api/save', target), {
    method: 'POST', headers: { 'x-axum-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ originalName: "local", name: "local", baseUrl: $("baseUrl").value, apiKey: "mock-key", api: "openai-completions", model: "mock", ...fields }),
  });
  const getProvider = async () => (await (await fetch(new URL('/api/config', target), { headers: { 'x-axum-token': token } })).json()).providers[0];
  assert.equal((await saveLegacy({ fastMode: true })).status, 200);
  assert.equal((await getProvider()).fastTier, "fast");
  assert.equal((await saveLegacy({ fastTier: "bogus" })).ok, false);
  assert.equal((await getProvider()).fastTier, "fast");
  assert.equal((await saveLegacy({ api: "anthropic-messages", fastTier: "ultrafast" })).status, 200);
  assert.equal((await getProvider()).fastTier, "off");
});
