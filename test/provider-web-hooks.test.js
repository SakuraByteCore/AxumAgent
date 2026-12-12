import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import test from "node:test";
import { startProviderWeb } from "../src/provider-web.js";
import { hookTranslations } from "../src/provider-web-hooks.js";
import { runHookBrowser } from "./fixtures/hook-browser.mjs";

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axum-hooks-web-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = root;
  const { server, url } = await startProviderWeb({ openBrowser: false });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  const html = await (await fetch(url)).text();
  const token = JSON.parse(html.match(/const token=("(?:[^"\\]|\\.)*")/)[1]);
  const request = async (endpoint, body, authenticated = true) => {
    const response = await fetch(new URL(endpoint, url), { method: body === undefined ? "GET" : "POST", headers: { ...(authenticated ? { "x-axum-token": token } : {}), "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  return { root, html, request, url };
}

test("global Hook APIs and file CRUD round-trip without executing saved commands", async t => {
  const { root, request } = await fixture(t);
  assert.equal((await request("/api/hooks", undefined, false)).status, 403);
  for (const endpoint of ["/api/hooks?scope=project", "/api/hooks/files?cwd=/tmp", "/api/hooks/file?name=../escape.md"]) assert.equal((await request(endpoint)).status, 400);
  const initial = (await request("/api/hooks")).body;
  assert.equal(initial.root, root);
  assert.equal((await request("/api/hooks/file/create", { name: "summary.md", content: "first", root: "/tmp" })).status, 400);
  const created = await request("/api/hooks/file/create", { name: "summary.md", content: "first" });
  assert.equal(created.status, 200); assert.equal(created.body.path, path.join(root, "hooks", "summary.md"));
  assert.equal((await request("/api/hooks/file/create", { name: "summary.md", content: "overwrite" })).status, 409);
  const changed = await request("/api/hooks/file/save", { name: "summary.md", content: "second", baseHash: created.body.hash });
  assert.equal(changed.status, 200);
  assert.equal((await request("/api/hooks/file/save", { name: "summary.md", content: "stale", baseHash: created.body.hash })).status, 409);
  const config = { hooks: { TaskCompleted: [{ hooks: [{ type: "prompt", name: "Summary", promptFile: "hooks/summary.md" }] }], Stop: [{ hooks: [{ type: "command", command: `echo executed > "${path.join(root, "must-not-exist")}"` }] }] } };
  const saved = await request("/api/hooks/save", { config, baseHash: initial.hash });
  assert.equal(saved.status, 200); assert.deepEqual(saved.body.config, config);
  assert.equal(fs.existsSync(path.join(root, "must-not-exist")), false);
  assert.equal((await request("/api/hooks/file/delete", { name: "summary.md", baseHash: changed.body.hash })).status, 409);
  assert.equal((await request("/api/hooks/file?name=summary.md")).body.content, "second");
  assert.equal((await request("/api/hooks/save", { config: { hooks: {} }, baseHash: saved.body.hash })).status, 200);
  const deleted = await request("/api/hooks/file/delete", { name: "summary.md", baseHash: changed.body.hash });
  assert.equal(deleted.status, 200); assert.equal(deleted.body.deleted, true);
  assert.deepEqual((await request("/api/hooks/files")).body.files, []);
});

test("Hooks page is global-only, syntactically valid and fully translated", async t => {
  const { html } = await fixture(t);
  assert.match(html, /id="hooksTab".*aria-controls="hooksPanel"/);
  const panel = html.slice(html.indexOf('<section class="tab-panel" id="hooksPanel"'), html.indexOf('<section class="tab-panel" id="settingsPanel"'));
  assert.doesNotMatch(panel, /scope|Scope|projectScope/);
  for (const id of ["newHook", "newHookFile", "saveHook", "saveHookFile", "deleteHook", "deleteHookFile", "hooksPath", "hooksSourcePath"]) assert.match(panel, new RegExp(`id="${id}"`));
  const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  new vm.Script(script);
  const dictionaries = vm.runInNewContext(script.slice(script.indexOf("const I18N="), script.indexOf("const T=")) + ";I18N");
  const keys = [...panel.matchAll(/data-i18n="([^"]+)"/g)].map(match => match[1]);
  for (const language of ["en", "ja", "zh"]) {
    for (const key of keys) assert.ok(dictionaries[language][key], `${language}: ${key}`);
    assert.equal(dictionaries[language].hooksGlobal, hookTranslations[language].hooksGlobal);
  }
  assert.match(script, /beforeunload/);
  assert.match(script, /hooksFileDeleteConfirm/);
  assert.match(script, /name==='hooks'\)loadHooks/);
});

test("real Chromium: global file CRUD, references, refresh and responsive editor", { skip: process.env.AXUM_HOOK_BROWSER !== "1", timeout: 60000 }, async t => {
  const context = await fixture(t);
  await runHookBrowser(t, context);
});
