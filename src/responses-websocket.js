import { createHash } from "node:crypto";

const TERMINAL_EVENTS = new Set(["response.completed", "response.incomplete", "response.failed", "error"]);
const IDLE_TIMEOUT_MS = 30_000;
const MAX_IDLE_CONNECTIONS = 32;
const idleConnections = new Map();
const connections = new Set();

function closeConnection(entry) {
  clearTimeout(entry.expiry);
  if (idleConnections.get(entry.key) === entry) idleConnections.delete(entry.key);
  connections.delete(entry);
  entry.disposed = true;
  if (entry.socket.readyState < WebSocket.CLOSING) entry.socket.close();
}

export function closeResponsesWebSocketSessions(sessionId) {
  for (const entry of connections) {
    if (sessionId === undefined || entry.sessionId === sessionId) closeConnection(entry);
  }
}

function acquireConnection({ model, options, url, headers }) {
  // Hash identity instead of retaining credentials in cache keys. Never reuse
  // across anonymous requests or sessions that explicitly disable caching.
  const key = options.sessionId && options.cacheRetention !== "none" ? createHash("sha256").update(JSON.stringify([
    options.sessionId, model.provider, model.id, url.href, [...headers].sort(([a], [b]) => a.localeCompare(b)),
  ])).digest("hex") : undefined;
  const cached = key && idleConnections.get(key);
  if (cached) {
    idleConnections.delete(key);
    clearTimeout(cached.expiry);
    if (cached.socket.readyState === WebSocket.OPEN && !cached.disposed) return cached;
    closeConnection(cached);
  }
  const entry = { socket: new WebSocket(url, { headers }), key, sessionId: options.sessionId, disposed: false };
  connections.add(entry);
  entry.socket.addEventListener("close", () => closeConnection(entry), { once: true });
  entry.socket.addEventListener("error", () => closeConnection(entry), { once: true });
  return entry;
}

function releaseConnection(entry, reusable) {
  if (!reusable || !entry.key || entry.disposed || entry.socket.readyState !== WebSocket.OPEN) {
    closeConnection(entry);
    return;
  }
  // Only idle sockets are indexed: concurrent calls never queue behind or
  // share an in-flight request, and eviction cannot interrupt active work.
  const previous = idleConnections.get(entry.key);
  if (previous) closeConnection(previous);
  while (idleConnections.size >= MAX_IDLE_CONNECTIONS) closeConnection(idleConnections.values().next().value);
  idleConnections.set(entry.key, entry);
  entry.expiry = setTimeout(() => closeConnection(entry), IDLE_TIMEOUT_MS);
  entry.expiry.unref?.();
}

export function streamResponsesWebSocket({ model, apiKey, options, params }) {
  const url = new URL(model.baseUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Responses WebSocket requires an HTTP(S) base URL");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/responses`;
  const headers = new Headers(apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined);
  for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);
  const { stream: _stream, ...request } = params;
  const frame = JSON.stringify({ ...request, type: "response.create" });
  const { signal, timeoutMs = 120000, websocketConnectTimeoutMs = 30000 } = options;
  signal?.throwIfAborted();
  const entry = acquireConnection({ model, options, url, headers });
  const socket = entry.socket;
  let timer;
  let settled = false;
  let cleanup;
  return new ReadableStream({
    start(controller) {
      cleanup = reusable => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        socket.removeEventListener("open", send);
        socket.removeEventListener("message", onMessage);
        socket.removeEventListener("error", onError);
        socket.removeEventListener("close", onClose);
        releaseConnection(entry, reusable);
      };
      const fail = error => {
        if (settled) return;
        cleanup(false);
        controller.error(error);
      };
      const deadline = (ms, message) => {
        clearTimeout(timer);
        if (ms > 0) timer = setTimeout(() => fail(new Error(message)), ms);
      };
      const abort = () => fail(signal.reason);
      const send = () => {
        deadline(timeoutMs, "Responses WebSocket response timed out");
        try { socket.send(frame); } catch (error) { fail(error); }
      };
      const onMessage = event => {
        if (settled) return;
        try {
          const message = JSON.parse(event.data);
          controller.enqueue(message);
          if (TERMINAL_EVENTS.has(message.type)) {
            cleanup(message.type === "response.completed" || message.type === "response.incomplete");
            controller.close();
          } else deadline(timeoutMs, "Responses WebSocket response timed out");
        } catch (error) { fail(error); }
      };
      const onError = event => fail(new Error("Responses WebSocket connection failed", { cause: event.error }));
      const onClose = event => fail(new Error(`Responses WebSocket closed before completion (${event.code})`));
      signal?.addEventListener("abort", abort, { once: true });
      socket.addEventListener("message", onMessage);
      socket.addEventListener("error", onError);
      socket.addEventListener("close", onClose);
      if (socket.readyState === WebSocket.OPEN) send();
      else {
        deadline(websocketConnectTimeoutMs, "Responses WebSocket connection timed out");
        socket.addEventListener("open", send, { once: true });
      }
    },
    cancel() { cleanup(false); },
  });
}
