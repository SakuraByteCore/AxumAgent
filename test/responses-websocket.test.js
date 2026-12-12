import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";
import { WebSocketServer } from "ws";
import { closeResponsesWebSocketSessions, streamResponsesWebSocket } from "../src/responses-websocket.js";

const model = { api: "openai-responses", provider: "fixture", id: "fixture" };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fixture(t, handshakeMs = 0) {
  const service = http.createServer();
  const sockets = new WebSocketServer({ noServer: true });
  const requests = [];
  let connections = 0;
  let handler;
  service.on("upgrade", async (req, socket, head) => {
    if (handshakeMs) await delay(handshakeMs);
    sockets.handleUpgrade(req, socket, head, client => sockets.emit("connection", client, req));
  });
  sockets.on("connection", (socket, req) => {
    connections++;
    socket.on("message", raw => {
      const body = JSON.parse(String(raw));
      requests.push({ body, headers: req.headers });
      const send = () => socket.send(JSON.stringify({ type: "response.completed", response: { id: `response-${requests.length}` } }));
      if (handler) handler(socket, send, body); else send();
    });
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  t.after(async () => {
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    await new Promise(resolve => service.close(resolve));
  });
  const baseUrl = `http://127.0.0.1:${service.address().port}/v1`;
  const call = async (options = {}, params = { input: [], store: false }) => {
    const events = [];
    const stream = streamResponsesWebSocket({ model: { ...model, baseUrl }, apiKey: "fixture-only", options: { headers: {}, ...options }, params });
    for await (const event of stream) events.push(event);
    return events;
  };
  return { call, requests, sockets, baseUrl, connections: () => connections, setHandler: value => { handler = value; } };
}

test("same-session Responses requests reuse the completed connection", async t => {
  const f = await fixture(t);
  for (let i = 0; i < 3; i++) {
    const events = await f.call({ sessionId: "same-session" }, { input: [{ role: "user", content: `turn-${i}` }], store: false });
    assert.equal(events.at(-1).type, "response.completed");
  }
  t.diagnostic(`connections for 3 sequential requests: ${f.connections()}`);
  assert.equal(f.connections(), 1);
  assert.equal(f.requests.length, 3);
  assert.deepEqual(f.requests.map(({ body }) => body.input[0].content), ["turn-0", "turn-1", "turn-2"]);
});

for (const options of [{}, { sessionId: "no-cache", cacheRetention: "none" }]) {
  test(`anonymous or cache-none requests do not reuse (${JSON.stringify(options)})`, async t => {
    const f = await fixture(t);
    await f.call(options);
    await f.call(options);
    assert.equal(f.connections(), 2);
  });
}

test("connection identity includes headers and session; switching back reuses only its own idle socket", async t => {
  const f = await fixture(t);
  for (const headers of [{ "x-scope": "A" }, { "x-scope": "B" }, { "X-SCOPE": "A" }]) await f.call({ sessionId: "identity", headers });
  assert.equal(f.connections(), 2);
  assert.deepEqual(f.requests.map(request => request.headers["x-scope"]), ["A", "B", "A"]);
  await f.call({ sessionId: "other-session", headers: { "x-scope": "A" } });
  assert.equal(f.connections(), 3);
});

test("same-session concurrent calls use separate connections and keep their own events", async t => {
  const f = await fixture(t);
  const sends = [];
  let notify;
  const bothReceived = new Promise(resolve => { notify = resolve; });
  f.setHandler((socket, _send, body) => {
    sends.push(() => socket.send(JSON.stringify({ type: "response.completed", response: { id: body.input[0].content } })));
    if (sends.length === 2) notify();
  });
  const first = f.call({ sessionId: "concurrent" }, { input: [{ content: "first" }] });
  const second = f.call({ sessionId: "concurrent" }, { input: [{ content: "second" }] });
  await bothReceived;
  assert.equal(f.connections(), 2);
  sends[1]();
  sends[0]();
  assert.equal((await first).at(-1).response.id, "first");
  assert.equal((await second).at(-1).response.id, "second");
  f.setHandler(undefined);
  await f.call({ sessionId: "concurrent" });
  assert.equal(f.connections(), 2);
});

for (const failure of ["close", "invalid-json", "failed", "timeout", "abort"]) {
  test(`failed ${failure} request is not replayed and its socket is retired`, async t => {
    const f = await fixture(t);
    await f.call({ sessionId: failure });
    const controller = new AbortController();
    f.setHandler(socket => {
      if (failure === "close") socket.close(1011);
      if (failure === "invalid-json") socket.send("not-json");
      if (failure === "failed") socket.send(JSON.stringify({ type: "response.failed" }));
      if (failure === "abort") controller.abort(new Error("fixture aborted"));
    });
    const pending = f.call({ sessionId: failure, signal: controller.signal, timeoutMs: 30 });
    if (failure === "failed") assert.equal((await pending).at(-1).type, "response.failed");
    else await assert.rejects(pending);
    assert.equal(f.requests.length, 2, "no replay after a frame was sent");
    assert.equal(f.connections(), 1);
    f.setHandler(undefined);
    await f.call({ sessionId: failure });
    assert.equal(f.connections(), 2);
  });
}

test("abort before connect creates no connection", async t => {
  const f = await fixture(t);
  await assert.rejects(f.call({ sessionId: "pre-abort", signal: AbortSignal.abort(new Error("pre-abort")) }), /pre-abort/);
  assert.equal(f.connections(), 0);
});

test("idle expiry retires a completed connection", async t => {
  const f = await fixture(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await f.call({ sessionId: "expiry", timeoutMs: 0 });
  const socket = [...f.sockets.clients][0];
  const closed = once(socket, "close");
  t.mock.timers.tick(30_001);
  await closed;
  t.mock.timers.reset();
  await f.call({ sessionId: "expiry" });
  assert.equal(f.connections(), 2);
});

test("session cleanup closes only its own connections", async t => {
  const f = await fixture(t);
  await f.call({ sessionId: "cleanup-A" });
  await f.call({ sessionId: "cleanup-B" });
  const firstClosed = once([...f.sockets.clients][0], "close");
  closeResponsesWebSocketSessions("cleanup-A");
  await firstClosed;
  await f.call({ sessionId: "cleanup-B" });
  assert.equal(f.connections(), 2);
  await f.call({ sessionId: "cleanup-A" });
  assert.equal(f.connections(), 3);
});

test("bounded idle cache evicts oldest sockets without interrupting an active request", async t => {
  const f = await fixture(t);
  let received, finish;
  const activeReceived = new Promise(resolve => { received = resolve; });
  f.setHandler((_socket, send, body) => {
    if (body.input[0]?.content === "hold") { finish = send; received(); } else send();
  });
  const active = f.call({ sessionId: "active" }, { input: [{ content: "hold" }] });
  await activeReceived;
  for (let i = 0; i < 34; i++) await f.call({ sessionId: `cap-${i}` });
  finish();
  assert.equal((await active).at(-1).type, "response.completed");
  assert.equal(f.connections(), 35);
  await f.call({ sessionId: "cap-33" });
  assert.equal(f.connections(), 35);
  await f.call({ sessionId: "cap-0" });
  assert.equal(f.connections(), 36);
});

test("connection timeout during handshake does not replay a request", async t => {
  const f = await fixture(t, 80);
  await assert.rejects(f.call({ sessionId: "connect-timeout", websocketConnectTimeoutMs: 20 }), /connection timed out/);
  await delay(90);
  assert.equal(f.requests.length, 0);
});

test("reader cancellation retires its in-flight connection", async t => {
  const f = await fixture(t);
  await f.call({ sessionId: "reader-cancel" });
  let received;
  const requested = new Promise(resolve => { received = resolve; });
  f.setHandler(() => received());
  const stream = streamResponsesWebSocket({ model: { ...model, baseUrl: f.baseUrl }, apiKey: "fixture-only", options: { sessionId: "reader-cancel", headers: {} }, params: { input: [], store: false } });
  const reader = stream.getReader();
  await requested;
  await reader.cancel();
  f.setHandler(undefined);
  await f.call({ sessionId: "reader-cancel" });
  assert.equal(f.connections(), 2);
});

test("reused connections send full caller payloads without synthesizing continuation", async t => {
  const f = await fixture(t);
  for (const params of [
    { input: [{ role: "user", content: "first" }], instructions: "keep", store: false },
    { input: [{ role: "user", content: "first" }, { role: "user", content: "second" }], instructions: "keep", store: false, previous_response_id: "caller-supplied", tools: [] },
  ]) {
    await f.call({ sessionId: "payload" }, params);
    assert.deepEqual(f.requests.at(-1).body, { ...params, type: "response.create" });
  }
  assert.equal(f.connections(), 1);
});

test("API key, model, provider and endpoint changes cannot reuse another identity", async t => {
  const first = await fixture(t);
  const second = await fixture(t);
  const call = async (apiKey, overrides = {}) => {
    const stream = streamResponsesWebSocket({ model: { ...model, baseUrl: first.baseUrl, ...overrides }, apiKey, options: { sessionId: "scoped-identity", headers: {} }, params: { input: [] } });
    for await (const event of stream) assert.equal(event.type, "response.completed");
  };
  await call("fixture-A");
  await call("fixture-B");
  await call("fixture-A", { id: "different-model" });
  await call("fixture-A", { provider: "different-provider" });
  await call("fixture-A", { baseUrl: second.baseUrl });
  await call("fixture-A");
  assert.equal(first.connections(), 4);
  assert.equal(second.connections(), 1);
  assert.equal(first.requests[0].headers.authorization, first.requests.at(-1).headers.authorization);
  assert.notEqual(first.requests[0].headers.authorization, first.requests[1].headers.authorization);
});

test("Responses loopback benchmark reports connection setup overhead", async t => {
  if (!process.env.AXUM_RESPONSES_WS_BENCH) return;
  const f = await fixture(t, 30);
  const samples = { reusable: [], independent: [] };
  for (let i = 0; i < 13; i++) {
    for (const label of i % 2 ? ["independent", "reusable"] : ["reusable", "independent"]) {
      const sessionId = label === "reusable" ? "benchmark-session" : `independent-${i}`;
      const started = performance.now();
      const events = await f.call({ sessionId });
      assert.equal(events.at(-1).type, "response.completed");
      if (i) samples[label].push(performance.now() - started);
    }
  }
  for (const [label, times] of Object.entries(samples)) {
    times.sort((a, b) => a - b);
    t.diagnostic(`${label}: p50=${times[5].toFixed(2)}ms p95=${times[11].toFixed(2)}ms (12 samples)`);
  }
  t.diagnostic(`connections=${f.connections()}, requests=${f.requests.length}, controlled handshake=30ms`);
});
