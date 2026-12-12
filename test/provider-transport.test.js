import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { zstdDecompressSync } from "node:zlib";
import { WebSocketServer } from "ws";
import { getBundledPiNodeModules } from "../src/bundled-pi-cache.js";
import { startProviderWeb } from "../src/provider-web.js";
import "../src/pi-web-fast-loader.js";

const modelId = "fixture";
const answer = "transport verified";
function responseEvents(id) {
  const part = { type: "output_text", text: answer, annotations: [] };
  const item = { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [part] };
  return [
    { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
    { type: "response.content_part.added", output_index: 0, content_index: 0, part: { ...part, text: "" } },
    { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: answer },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id: `resp_${id}`, status: "completed", output: [item] } },
  ];
}

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "axum-transport-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  const requests = [];
  const service = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const body = req.headers["content-encoding"] === "zstd" ? zstdDecompressSync(raw) : raw;
    requests.push({ transport: "sse", path: req.url, headers: req.headers, body: JSON.parse(body.toString("utf8")) });
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(responseEvents(requests.length).map(event => `data: ${JSON.stringify(event)}\n\n`).join(""));
  });
  const sockets = new WebSocketServer({ server: service });
  let onFrame;
  sockets.on("connection", (socket, req) => socket.on("message", raw => {
    requests.push({ transport: "websocket", path: req.url, headers: req.headers, body: JSON.parse(String(raw)) });
    const send = () => { for (const event of responseEvents(requests.length)) socket.send(JSON.stringify(event)); };
    if (onFrame) onFrame(socket, send); else send();
  }));
  service.listen(0, "127.0.0.1"); await once(service, "listening");
  const web = await startProviderWeb({ openBrowser: false });
  t.after(async () => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous;
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    await Promise.all([service, web.server].map(server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); })));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const token = (await (await fetch(web.url)).text()).match(/const token="([^"]+)"/)[1];
  const api = (pathname, body) => fetch(new URL(pathname, web.url), {
    headers: { "x-axum-token": token, "content-type": "application/json" },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
  const baseUrl = `http://127.0.0.1:${service.address().port}/v1`;
  const save = (name, fields = {}) => api("/api/save", { name, baseUrl, apiKey: "sk-local-fixture", api: "openai-responses", model: modelId, reasoningEffort: "off", ...fields });
  return { dir, baseUrl, api, save, requests, sockets, setFrameHandler: handler => { onFrame = handler; } };
}

test("Responses provider transport changes on the next real request without restarting", async t => {
  const f = await fixture(t);
  for (const name of ["first", "other"]) assert.equal((await f.save(name)).status, 200);
  const roots = [path.resolve("node_modules"), getBundledPiNodeModules()];
  for (const root of new Set(roots)) {
    const entry = path.join(root, "@earendil-works/pi-ai/dist/api/openai-responses.js");
    if (!fs.existsSync(entry) && root !== roots[0]) continue;
    const { stream } = await import(pathToFileURL(entry));
    function prompt(provider, options = {}) {
      const model = { api: "openai-responses", id: modelId, provider, baseUrl: f.baseUrl, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
      return stream(model, { messages: [{ role: "user", content: "fixture", timestamp: Date.now() }] }, {
        apiKey: "sk-local-fixture", sessionId: "same-session", maxRetries: 0, signal: AbortSignal.timeout(5000),
        onPayload: payload => ({ ...payload, service_tier: "fast" }),
        ...options,
      }).result();
    }
    async function check(provider, transport) {
      const before = f.requests.length;
      const result = await prompt(provider);
      assert.equal(result.stopReason, "stop", result.errorMessage);
      assert.equal(result.content.find(part => part.type === "text")?.text, answer);
      assert.equal(f.requests.length, before + 1);
      const request = f.requests.at(-1);
      assert.equal(request.transport, transport);
      assert.equal(request.path, "/v1/responses");
      assert.equal(request.headers.authorization, "Bearer sk-local-fixture");
      assert.equal(request.headers["session-id"], "same-session");
      assert.equal(request.body.prompt_cache_key, "same-session");
      assert.equal(request.body.service_tier, "fast");
      assert.ok(Array.isArray(request.body.input));
      assert.equal(request.body.type, transport === "websocket" ? "response.create" : undefined);
      assert.equal(request.body.stream, transport === "sse" ? true : undefined);
    }
    await check("first", "sse");
    assert.equal((await f.save("first", { originalName: "first", transport: "websocket" })).status, 200);
    await check("first", "websocket");
    await check("other", "sse");
    let received, finish;
    const frameReceived = new Promise(resolve => { received = resolve; });
    f.setFrameHandler((_socket, send) => { finish = send; received(); });
    const inFlight = prompt("first");
    await Promise.race([frameReceived, inFlight.then(() => assert.fail("expected a WebSocket request"))]);
    try {
      assert.equal((await f.save("first", { originalName: "first", transport: "sse" })).status, 200);
      await check("first", "sse");
    } finally { finish(); }
    assert.equal((await inFlight).content.find(part => part.type === "text")?.text, answer);
    assert.equal((await f.save("first", { originalName: "first", transport: "websocket" })).status, 200);
    const before = f.requests.length;
    f.setFrameHandler(socket => socket.close(1011));
    const failed = await prompt("first");
    assert.equal(failed.stopReason, "error");
    assert.match(failed.errorMessage, /WebSocket/);
    assert.equal(f.requests.length, before + 1, "failed socket is not replayed over HTTP");
    f.setFrameHandler(undefined);
    assert.equal((await f.save("first", { originalName: "first", transport: "sse" })).status, 200);
    await check("first", "sse");
    assert.equal((await f.save("first", { originalName: "first", transport: "websocket" })).status, 200);
    await check("first", "websocket");
    const closed = Promise.all([...f.sockets.clients].map(socket => once(socket, "close")));
    const { cleanupSessionResources } = await import(pathToFileURL(path.join(root, "@earendil-works/pi-ai/dist/session-resources.js")));
    cleanupSessionResources("same-session");
    await closed;
    assert.equal(f.sockets.clients.size, 0, "SDK session cleanup retires the standard Responses socket");
    if (process.env.AXUM_RESPONSES_WS_BENCH) {
      const samples = { reused: [], fresh: [] };
      for (let i = 0; i < 13; i++) {
        for (const label of i % 2 ? ["fresh", "reused"] : ["reused", "fresh"]) {
          const started = performance.now();
          const result = await prompt("first", label === "fresh" ? { cacheRetention: "none" } : {});
          assert.equal(result.content.find(part => part.type === "text")?.text, answer);
          if (i) samples[label].push(performance.now() - started);
        }
      }
      for (const [label, times] of Object.entries(samples)) {
        times.sort((a, b) => a - b);
        t.diagnostic(`${root === roots[0] ? "installed" : "bundled"} SDK ${label}: p50=${times[5].toFixed(2)}ms p95=${times[11].toFixed(2)}ms (12 samples, no injected delay)`);
      }
      cleanupSessionResources("same-session");
    }
    assert.equal((await f.save("first", { originalName: "first", transport: "sse" })).status, 200);
  }
});

test("configured Codex Responses switches the SDK's native transport live", async t => {
  const f = await fixture(t);
  const api = "openai-codex-responses";
  const apiKey = `e30.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "local-fixture" } })).toString("base64")}.fixture`;
  const sessionId = "codex-transport-fixture";
  const entry = pathToFileURL(path.resolve("node_modules/@earendil-works/pi-ai/dist/api/openai-codex-responses.js"));
  const { stream, closeOpenAICodexWebSocketSessions } = await import(entry);
  t.after(() => closeOpenAICodexWebSocketSessions(sessionId));
  const model = { api, id: modelId, provider: "codex", baseUrl: f.baseUrl, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  for (const [i, transport] of ["sse", "websocket", "sse"].entries()) {
    assert.equal((await f.save("codex", { api, apiKey, ...(i ? { originalName: "codex", transport } : {}) })).status, 200);
    const response = await stream(model, { messages: [{ role: "user", content: "fixture", timestamp: Date.now() }] }, {
      apiKey, sessionId: "codex-transport-fixture", maxRetries: 0, signal: AbortSignal.timeout(5000),
    }).result();
    assert.equal(response.stopReason, "stop", response.errorMessage);
    assert.equal(response.content.find(part => part.type === "text")?.text, answer);
    assert.equal(f.requests.length, i + 1);
    assert.equal(f.requests.at(-1).path, "/v1/codex/responses");
    assert.equal(f.requests.at(-1).transport, transport);
  }
});

test("provider transport is validated and retained across clone, rename and backup", async t => {
  const f = await fixture(t);
  assert.equal((await f.save("first", { transport: "websocket" })).status, 200);
  assert.equal((await f.save("other")).status, 200);
  assert.equal((await f.save("first", { originalName: "first", transport: "auto" })).status, 400);
  assert.equal((await f.save("chat", { api: "openai-completions", transport: "websocket" })).status, 400);
  const list = async () => (await (await f.api("/api/config")).json()).providers;
  assert.deepEqual((await list()).map(p => [p.id, p.transport]), [["first", "websocket"], ["other", "sse"]]);
  assert.equal((await f.api("/api/providers/clone", { name: "first" })).status, 200);
  assert.equal((await f.save("renamed", { originalName: "first-copy" })).status, 200);
  const backup = await (await f.api("/api/providers/export")).json();
  assert.equal(backup.providers.renamed.transport, "websocket");
  assert.equal((await f.api("/api/providers/delete", { name: "renamed" })).status, 200);
  assert.equal((await f.api("/api/providers/import", { config: backup, overwrite: true })).status, 200);
  assert.equal((await list()).find(provider => provider.id === "renamed").transport, "websocket");
  assert.equal((await list()).find(provider => provider.id === "other").transport, "sse");
});
