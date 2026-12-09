const TERMINAL_EVENTS = new Set(["response.completed", "response.incomplete", "response.failed", "error"]);

export function streamResponsesWebSocket({ model, apiKey, options, params }) {
  const url = new URL(model.baseUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Responses WebSocket requires an HTTP(S) base URL");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/responses`;
  const headers = new Headers(apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined);
  for (const [name, value] of Object.entries(options.headers)) headers.set(name, value);
  const { stream: _stream, ...request } = params;
  const frame = JSON.stringify({ ...request, type: "response.create" });
  const { signal, timeoutMs = 120000, websocketConnectTimeoutMs = 30000 } = options;
  signal?.throwIfAborted();
  const socket = new WebSocket(url, { headers });
  let timer;
  let closed = false;
  function cleanup() {
    closed = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    if (socket.readyState < WebSocket.CLOSING) socket.close();
  }
  let abort;
  return new ReadableStream({
    start(controller) {
      const fail = error => {
        if (closed) return;
        cleanup();
        controller.error(error);
      };
      const deadline = (ms, message) => {
        clearTimeout(timer);
        if (ms > 0) timer = setTimeout(() => fail(new Error(message)), ms);
      };
      abort = () => fail(signal.reason);
      signal?.addEventListener("abort", abort, { once: true });
      deadline(websocketConnectTimeoutMs, "Responses WebSocket connection timed out");
      socket.addEventListener("open", () => {
        deadline(timeoutMs, "Responses WebSocket response timed out");
        try { socket.send(frame); } catch (error) { fail(error); }
      }, { once: true });
      socket.addEventListener("message", event => {
        if (closed) return;
        try {
          const message = JSON.parse(event.data);
          controller.enqueue(message);
          if (TERMINAL_EVENTS.has(message.type)) {
            cleanup();
            controller.close();
          } else deadline(timeoutMs, "Responses WebSocket response timed out");
        } catch (error) { fail(error); }
      });
      socket.addEventListener("error", event => fail(new Error("Responses WebSocket connection failed", { cause: event.error })), { once: true });
      socket.addEventListener("close", event => fail(new Error(`Responses WebSocket closed before completion (${event.code})`)), { once: true });
    },
    cancel: cleanup,
  });
}
