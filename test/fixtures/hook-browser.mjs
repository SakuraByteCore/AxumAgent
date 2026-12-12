import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, description, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await check()) return; await pause(50); }
  throw new Error(`Browser did not reach ${description}`);
}

export async function runHookBrowser(t, { root, url }) {
  const probe = http.createServer(); await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  // Termux's multi-process network service cannot load its exec preload; an owned single-process test browser avoids that loader failure.
  const termuxFlags = process.platform === "android" || process.env.TERMUX_VERSION ? ["--single-process", "--no-zygote", "--disable-gpu"] : [];
  const driver = spawn("chromedriver", [`--port=${port}`], { stdio: ["ignore", "pipe", "pipe"] });
  let diagnostics = "", session;
  for (const stream of [driver.stdout, driver.stderr]) stream.on("data", bytes => { diagnostics = (diagnostics + bytes).slice(-4000); });
  const base = `http://127.0.0.1:${port}`;
  async function command(endpoint, body, method = body === undefined ? "GET" : "POST") {
    const response = await fetch(base + endpoint, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json();
    if (!response.ok || result.value?.error) throw new Error(result.value?.message || JSON.stringify(result));
    return result.value;
  }
  t.after(async () => {
    if (session) await command(`/session/${session}`, undefined, "DELETE").catch(() => {});
    driver.kill("SIGTERM");
  });
  await until(async () => { try { return (await command("/status")).ready; } catch { if (driver.exitCode !== null) throw new Error(diagnostics); return false; } }, "ChromeDriver readiness");
  const created = await command("/session", { capabilities: { alwaysMatch: { browserName: "chrome", "goog:chromeOptions": { binary: process.env.AXUM_HOOK_CHROMIUM || "/data/data/com.termux/files/usr/bin/chromium-browser", args: ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--no-first-run", ...termuxFlags, `--user-data-dir=${path.join(root, "browser-profile")}`] } } } });
  session = created.sessionId;
  const execute = (script, args = []) => command(`/session/${session}/execute/sync`, { script, args });
  async function element(css) { const result = await command(`/session/${session}/element`, { using: "css selector", value: css }); return result["element-6066-11e4-a52e-4f735466cecf"]; }
  async function click(css) { await command(`/session/${session}/element/${await element(css)}/click`, {}); }
  async function fill(css, text) { const id = await element(css); await command(`/session/${session}/element/${id}/clear`, {}); await command(`/session/${session}/element/${id}/value`, { text }); }
  async function saved() { await until(() => execute("return document.getElementById('hooksStatus').textContent === 'Saved' && !document.querySelector('#hooksPanel [aria-busy=true]');"), "saved Hook state"); }
  assert.equal(typeof url, "string", "Browser fixture must receive the actual Web URL");
  await command(`/session/${session}/url`, { url });
  await until(() => execute("return location.protocol==='http:';"), "navigation to the local Web page");
  const pageState = await execute("return {url:location.href,title:document.title,hasHooks:!!document.getElementById('hooksTab'),text:document.body?.innerText.slice(0,800)};");
  assert.equal(pageState.hasHooks, true, JSON.stringify(pageState));
  await click("#hooksTab");
  await until(() => execute("return !!document.getElementById('hooksPath').textContent;"), "global Hook loading");
  assert.equal(await execute("return document.querySelectorAll('#hooksPanel [id*=Scope]').length;"), 0);
  await click("#newHookFile"); await fill("#hookFilename", "summary.md"); await fill("#hookFileContent", "Browser prompt v1"); await click("#saveHookFile"); await saved();
  assert.equal(fs.readFileSync(path.join(root, "hooks/summary.md"), "utf8"), "Browser prompt v1");
  await execute("window.__originalHookFetch=window.fetch.bind(window);window.fetch=async(...args)=>{const response=await window.__originalHookFetch(...args);if(String(args[0]).includes('/api/hooks/file?')){await new Promise(resolve=>window.__releaseHookRead=resolve);const read=response.json.bind(response);response.json=async()=>{const result=await read();window.__hookReadFinished=true;return result;};}return response;};");
  await click("#hookFileList button");
  await until(() => execute("return typeof window.__releaseHookRead==='function';"), "file read waits");
  await click("#newHook");
  await execute("window.__releaseHookRead();window.fetch=window.__originalHookFetch;");
  await until(() => execute("return window.__hookReadFinished===true;"), "old file response finishes");
  assert.equal(await execute("return !document.getElementById('hookEditor').hidden && document.getElementById('hookFileEditor').hidden;"), true);
  await click("#newHook"); await fill("#hookName", "Browser summary");
  assert.equal(await execute("return document.getElementById('hookEnabled').checked;"), false);
  await click("#hookEnabled");
  await execute("const select=document.getElementById('hookPromptFile');select.value='hooks/summary.md';select.dispatchEvent(new Event('input',{bubbles:true}));");
  await click("#saveHook"); await saved();
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "hooks.json"))).hooks.TaskCompleted[0].hooks[0].name, "Browser summary");
  await click("#hookFileList button"); await click("#deleteHookFile");
  await until(() => execute("return !document.getElementById('confirmModal').hidden;"), "delete confirmation");
  const confirmId = "modalConfirm";
  await click(`#${confirmId}`);
  await until(() => execute("return document.getElementById('hooksStatus').textContent.includes('referenced');"), "referenced file refusal");
  assert.equal(fs.existsSync(path.join(root, "hooks/summary.md")), true);
  await click("#hookList button"); await click("#deleteHook"); await click(`#${confirmId}`); await saved();
  assert.equal(fs.existsSync(path.join(root, "hooks/summary.md")), true);
  await click("#hookFileList button"); await click("#hooksDisableAll");
  await fill("#hookFileContent", "Browser prompt v2"); await click("#saveHookFile"); await saved();
  assert.equal(await execute("return document.getElementById('hooksDisableAll').checked;"), true);
  await click("#hooksDisableAll"); await click("#saveHookSettings"); await saved();
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "hooks.json"), "utf8")).disableAllHooks, false);
  assert.equal(fs.readFileSync(path.join(root, "hooks/summary.md"), "utf8"), "Browser prompt v2");
  await command(`/session/${session}/refresh`, {});
  await until(() => execute("return document.getElementById('hooksTab').getAttribute('aria-selected')==='true' && !!document.getElementById('hooksPath').textContent;"), "restored Hooks navigation");
  await click("#hookFileList button");
  await command(`/session/${session}/window/rect`, { width: 390, height: 844 });
  const geometry = await execute("const panel=document.getElementById('hooksPanel'), save=document.getElementById('saveHookFile'), area=document.getElementById('hookFileContent');const rect=save.getBoundingClientRect();return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,saveWidth:rect.width,saveHeight:rect.height,areaWidth:area.getBoundingClientRect().width,panelWidth:panel.getBoundingClientRect().width};");
  assert.equal(geometry.overflow, false); assert.ok(geometry.saveHeight >= 44); assert.ok(geometry.areaWidth <= geometry.panelWidth);
  await execute("document.getElementById('hookFileContent').focus();");
  assert.equal(await execute("return document.activeElement.id;"), "hookFileContent");
  const artifacts = process.env.AXUM_HOOK_ARTIFACT_DIR;
  if (artifacts) {
    fs.mkdirSync(artifacts, { recursive: true });
    fs.writeFileSync(path.join(artifacts, "hooks-mobile.png"), Buffer.from(await command(`/session/${session}/screenshot`), "base64"));
    await command(`/session/${session}/window/rect`, { width: 1280, height: 900 });
    fs.writeFileSync(path.join(artifacts, "hooks-desktop.png"), Buffer.from(await command(`/session/${session}/screenshot`), "base64"));
    fs.writeFileSync(path.join(artifacts, "geometry.json"), JSON.stringify(geometry, null, 2));
  }
  await click("#deleteHookFile"); await click(`#${confirmId}`);
  await until(() => execute("return document.getElementById('hooksStatus').textContent==='Deleted';"), "file deletion");
  assert.equal(fs.existsSync(path.join(root, "hooks/summary.md")), false);
  await command(`/session/${session}`, undefined, "DELETE"); session = undefined;
  driver.kill("SIGTERM");
  await new Promise(resolve => { if (driver.exitCode !== null || driver.signalCode !== null) resolve(); else driver.once("exit", resolve); });
}
