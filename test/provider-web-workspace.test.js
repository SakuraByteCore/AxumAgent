import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { startProviderWeb } from "../src/provider-web.js";

function element(id) {
  const attributes = new Map();
  const classes = new Set();
  return {
    id, value: "", textContent: "", disabled: false,
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: name => attributes.get(name),
    classList: { contains: name => classes.has(name), toggle(name, value) { value ? classes.add(name) : classes.delete(name); } },
  };
}

test("workspace navigation, theme preferences and save guards keep their contracts", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-workspace-"));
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
  const translations = vm.runInNewContext(script.slice(script.indexOf("const I18N="), script.indexOf("const T=")) + ";I18N");
  const translatedKeys = [...html.matchAll(/data-i18n(?:-ph|-aria)?="([^"]+)"/g)].map(match => match[1]);
  for (const [language, dictionary] of Object.entries(translations)) {
    for (const key of translatedKeys) {
      assert.ok(dictionary[key]?.trim(), `${language}: missing visible translation ${key}`);
    }
  }
  assert.doesNotMatch(html, /id="pageDescription"|class="(?:topbar|brand-caption|side)"/);
  const font = await fetch(new URL("assets/geist-sans.woff2", url));
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/woff2");
  assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0, 4).toString(), "wOF2");
  assert.equal([...html.matchAll(/<svg[^>]*width="18" height="18"[^>]*class="reicon"/g)].length, 11);
  const names = ["provider", "prompt", "retry", "sessions", "history", "transfer", "hooks", "settings"];
  const controls = new Map();
  const $ = id => {
    if (!controls.has(id)) controls.set(id, element(id));
    return controls.get(id);
  };
  const storage = new Map([["axumTheme", "dark"]]);
  const loads = [];
  const document = {
    documentElement: { dataset: {} },
    querySelector: () => names.map(name => $(name + "Tab")).find(tab => tab.classList.contains("active")),
  };
  const context = vm.createContext({ $, document, T: key => `copy:${key}`,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  for (const loader of ["loadSystemPrompt", "loadRetry", "loadSteering", "loadSessions", "loadSettings", "loadPromptHistory", "updateBackupSessionHint", "loadHooks"]) {
    context[loader] = () => loads.push(loader);
  }
  vm.runInContext(script.slice(script.indexOf("const TAB_TITLES="), script.indexOf("async function loadSettings()")), context);
  for (const name of [...names, "invalid-stored-tab"]) {
    const selected = names.includes(name) ? name : "provider";
    context.activateTab(name);
    for (const key of names) {
      assert.equal($(key + "Tab").getAttribute("aria-selected"), String(key === selected));
      assert.equal($(key + "Tab").tabIndex, key === selected ? 0 : -1);
      assert.equal($(key + "Panel").hidden, key !== selected);
      assert.match(html, new RegExp(`id="${key}Panel" role="tabpanel" aria-labelledby="${key}Tab"`));
    }
    assert.equal(storage.get("axumTab"), selected);
    assert.match(document.title, /^copy:tab/);
    assert.equal($("pageTitle").textContent, document.title.replace(" · Axum", ""));
  }
  assert.deepEqual(loads, ["loadSystemPrompt", "loadRetry", "loadSteering", "loadSessions", "loadPromptHistory", "updateBackupSessionHint", "loadHooks", "loadSettings"]);
  const transferMarkup = html.slice(html.indexOf('id="transferPanel"'), html.indexOf('id="settingsPanel"'));
  for (const id of ["exportProviders", "importProviders", "importFile", "transferStatus"]) {
    assert.equal([...html.matchAll(new RegExp(`id="${id}"`, "g"))].length, 1);
    assert.match(transferMarkup, new RegExp(`id="${id}"`));
  }
  context.initTabs();
  $("transferTab").onclick();
  assert.equal(storage.get("axumTab"), "transfer");
  for (const id of controls.keys()) controls.set(id, element(id));
  context.initTabs();
  assert.equal($("transferTab").getAttribute("aria-selected"), "true");
  assert.equal($("transferPanel").hidden, false);
  assert.equal($("providerPanel").hidden, true);
  vm.runInContext(script.slice(script.indexOf("const savedTheme="), script.indexOf("const tablist=")), context);
  assert.equal(document.documentElement.dataset.theme, "dark");
  for (const theme of ["light", "system"]) {
    $("themeSelect").value = theme;
    $("themeSelect").onchange();
    assert.equal(storage.get("axumTheme"), theme);
    assert.equal(document.documentElement.dataset.theme, theme === "system" ? undefined : theme);
  }
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let saves = 0;
  const saveIds = ["save", "savePrompt", "saveRetry", "saveSteering", "saveCommands"];
  for (const id of saveIds) $(id).onclick = async () => { saves++; await gate; };
  context.saveCommandSettings = $("saveCommands").onclick;
  const start = script.indexOf("for(const id of ['save','savePrompt'");
  const assignment = script.indexOf("$('saveCommands').onclick=saveCommandSettings;");
  assert.ok(assignment >= 0 && assignment < start, "bind command saving before installing guards");
  vm.runInContext(script.slice(assignment, script.indexOf("const hookManager=", start)), context);
  const saving = $("saveCommands").onclick();
  await $("saveCommands").onclick();
  assert.equal(saves, 1);
  assert.equal($("saveCommands").disabled, true);
  assert.equal($("saveCommands").getAttribute("aria-busy"), "true");
  release();
  await saving;
  assert.equal($("saveCommands").disabled, false);
  assert.equal($("saveCommands").getAttribute("aria-busy"), "false");
  assert.match(html, /id="commandsStatus" class="status" role="status" aria-live="polite"/);
});
