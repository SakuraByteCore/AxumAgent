import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { startProviderWeb } from "../src/provider-web.js";

function control(id) {
  const attributes = new Map();
  const listeners = new Map();
  return {
    id, value: "", hidden: id === "modelDropdown", disabled: false, innerHTML: "",
    setAttribute(name, value) { attributes.set(name, value); },
    getAttribute(name) { return attributes.get(name); },
    querySelectorAll() { return []; },
    addEventListener(name, listener) { listeners.set(name, listener); },
    fire(name, event = {}) { listeners.get(name)?.(event); },
  };
}

function provider(id) {
  return { id, baseUrl: `http://localhost/${id}`, apiKey: "fixture-key",
    models: [`${id}-saved`, `${id}-other`], defaultModel: `${id}-saved`,
    modelConfigs: [{ id: `${id}-saved`, contextWindow: 64000, reasoningEffort: "low" }],
  };
}

function form(script) {
  const controls = new Map();
  const $ = id => {
    if (!controls.has(id)) controls.set(id, control(id));
    return controls.get(id);
  };
  $("model").setAttribute("aria-expanded", "false");
  const rows = new Map();
  $("providersList").querySelectorAll = selector => {
    if (selector !== ".provider-item") return [];
    rows.clear();
    for (const [, id] of $("providersList").innerHTML.matchAll(/data-pid="([^"]+)"/g)) {
      const row = control(id);
      row.setAttribute("data-pid", id);
      rows.set(id, row);
    }
    return [...rows.values()];
  };
  const document = control("document");
  const requests = [];
  const statuses = [];
  const context = vm.createContext({ $, document, Headers, token: "fixture-token",
    currentModels: [], currentDefaultId: "", currentModelEfforts: new Map(), contextWindowEdits: new Map(),
    comboModels: [], comboActiveIndex: -1, loadedProvider: null, providerLoaded: false,
    allProviders: [provider("a"), provider("b")], allDefaultProvider: "a", allDefaultModel: "a-saved",
    allDefaultThinkingLevel: "low", providerDefaults: { maxTokens: 32000, reasoningEffort: "high" },
    providerLastValid: { maxTokens: 32000, reasoningEffort: "high" },
    DEFAULT_API_FORM: "openai-completions", T: String, esc: String,
    currentApiForm: () => $("apiShape").value, setApiForm(api) { $("apiShape").value = api; },
    setStatus(kind, message) { statuses.push({ kind, message }); },
    setTimeout, clearTimeout,
    fetch(route, options) {
      return new Promise(resolve => requests.push({ route, options, resolve }));
    },
  });
  const names = ["apiFetch", "setComboModels", "savedModelContext", "renderComboDropdown", "renderModelList",
    "moreActionsButton", "addModel", "removeModel", "openComboDropdown", "closeComboDropdown",
    "fetchModelsAction", "comboNavigate", "comboSelectCurrent", "initCombo", "currentModelConfig",
    "fillProvider", "newProviderForm", "providerDefaultThinkingLevel", "renderProviderList", "loadExisting", "applyPreset"];
  for (const name of names) {
    const match = new RegExp("(?:async )?function " + name + "\\(").exec(script);
    assert.ok(match, name);
    const next = script.slice(match.index + match[0].length).search(/(?:async )?function \w+\(/);
    let end = match.index + match[0].length + next;
    if (name === "apiFetch") end = script.indexOf("const PRESETS=", match.index);
    if (name === "newProviderForm") end = script.indexOf("let allProviders=", match.index);
    if (name === "applyPreset") end = script.indexOf("PRESETS.forEach", match.index);
    vm.runInContext(script.slice(match.index, end), context);
  }
  context.refreshProvidersList = async () => context.renderProviderList();
  context.initCombo();
  const settle = (ok = true, models = ["fresh", "another"]) => {
    const request = requests.shift();
    assert.ok(request, "expected a model-list request");
    assert.equal(request.route, "/api/models");
    request.resolve({ ok, json: async () => ok ? { models, modelConfigs: [] } : { error: "fixture unavailable" } });
  };
  const state = () => ({ hidden: $("modelDropdown").hidden, expanded: $("model").getAttribute("aria-expanded") });
  const closed = () => assert.deepEqual(state(), { hidden: true, expanded: "false" });
  const opened = () => assert.deepEqual(state(), { hidden: false, expanded: "true" });
  const key = key => $("model").fire("keydown", { key, preventDefault() {} });
  const outside = () => document.fire("click", { target: { closest: () => null } });
  return { context, $, rows, statuses, settle, closed, opened, key, outside };
}

test("provider model suggestions follow user intent, not background requests", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-dropdown-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { server, url } = await startProviderWeb({ openBrowser: false });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const html = await (await fetch(url)).text();
  const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  new vm.Script(script);
  assert.match(html, /id="modelDropdown"[^>]*hidden/);
  assert.match(html, /id="modelList"/);

  await t.test("initial load and save reload stay collapsed with saved models visible", async () => {
    const f = form(script);
    for (const preferred of [undefined, "a"]) {
      await f.context.loadExisting(preferred);
      f.settle();
      await new Promise(resolve => setImmediate(resolve));
      f.closed();
      assert.match(f.$("modelList").innerHTML, /a-saved/);
      assert.match(f.$("modelList").innerHTML, /64000/);
      assert.match(f.$("modelList").innerHTML, /value="low" selected/);
      assert.equal(f.context.currentDefaultId, "a-saved");
    }
  });

  await t.test("provider row A to B to A closes old popup and replaces model fields", async () => {
    const f = form(script);
    await f.context.loadExisting();
    f.settle();
    await new Promise(resolve => setImmediate(resolve));
    for (const id of ["b", "a"]) {
      f.$("model").fire("focus");
      f.opened();
      f.rows.get(id).onclick({ target: { closest: () => null } });
      f.closed();
      f.settle(true, [`${id}-fresh`]);
      await new Promise(resolve => setImmediate(resolve));
      f.closed();
      assert.match(f.$("modelList").innerHTML, new RegExp(`${id}-saved`));
      assert.equal(f.$("providerName").value, id);
      assert.equal(f.context.currentDefaultId, `${id}-saved`);
    }
  });

  await t.test("focus, keyboard, candidate click, manual add and exits retain their behavior", () => {
    const f = form(script);
    f.context.fillProvider(provider("a"), "low");
    f.$("model").fire("focus");
    f.opened();
    f.key("ArrowDown");
    f.key("Enter");
    f.closed();
    f.key("ArrowDown");
    f.opened();
    f.key("Escape");
    f.closed();
    f.$("model").fire("focus");
    f.outside();
    f.closed();
    f.$("model").value = "manual-id";
    f.context.addModel(f.$("model").value);
    assert.match(f.$("modelList").innerHTML, /manual-id/);
    f.$("model").fire("focus");
    f.$("modelDropdown").fire("click", { target: { closest: () => ({ getAttribute: () => "clicked-id" }) } });
    f.closed();
    assert.match(f.$("modelList").innerHTML, /clicked-id/);
  });

  await t.test("delayed success respects Escape and external close but refreshes an open popup", async () => {
    for (const exit of ["escape", "outside", "stay-open"]) {
      const f = form(script);
      f.context.fillProvider(provider("a"), "low");
      const fetching = f.context.fetchModelsAction();
      f.$("model").fire("focus");
      if (exit === "escape") f.key("Escape");
      if (exit === "outside") f.outside();
      f.settle();
      await fetching;
      if (exit === "stay-open") {
        f.opened();
        assert.match(f.$("modelDropdown").innerHTML, /fresh/);
        f.key("ArrowDown");
        f.key("Enter");
        assert.match(f.$("modelList").innerHTML, /fresh/);
      } else {
        f.closed();
        f.$("model").fire("focus");
        assert.match(f.$("modelDropdown").innerHTML, /fresh/);
      }
    }
  });

  await t.test("failed requests report errors without opening or changing popup visibility", async () => {
    for (const isOpen of [false, true]) {
      const f = form(script);
      f.context.fillProvider(provider("a"), "low");
      const fetching = f.context.fetchModelsAction();
      if (isOpen) f.$("model").fire("focus");
      f.settle(false);
      await fetching;
      isOpen ? f.opened() : f.closed();
      assert.match(f.statuses.at(-1).message, /fixture unavailable/);
      assert.equal(f.statuses.at(-1).kind, "err");
      assert.match(f.$("modelList").innerHTML, /a-saved/);
    }
  });

  await t.test("new and preset forms reset popup state without erasing their candidate sources", () => {
    const f = form(script);
    f.context.fillProvider(provider("a"), "low");
    f.$("model").fire("focus");
    f.context.newProviderForm();
    f.closed();
    assert.equal(f.$("modelList").innerHTML, "");
    f.context.fillProvider(provider("a"), "low");
    f.$("model").fire("focus");
    f.context.applyPreset({ id: "fixture", name: "fixture", suggestedModels: ["preset-id"] });
    f.closed();
    f.$("model").fire("focus");
    f.opened();
    assert.match(f.$("modelDropdown").innerHTML, /preset-id/);
  });
});
