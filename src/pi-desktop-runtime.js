import { stripVTControlCharacters } from 'node:util';

const MAX_MESSAGES = 120;
let interactive;
let ready = false;
let shuttingDown = false;
let focusedIsEditor = false;
let frame = [];
let lastScreen;
let lastSession;
let lastMessages = [];
let lastMeta;
let flushTimer;
let completionController;

function send(event) {
  if (process.connected) process.send(event, () => {});
}

function preview(value, limit = 24000) {
  const text = String(value ?? '');
  return text.length > limit ? `${text.slice(0, limit)}\n[在 Pi 面板中查看更多]` : text;
}

function textBlocks(content) {
  if (typeof content === 'string') return content;
  return (content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
}

function viewMessage(message) {
  const { role, content, toolName, command, output, exitCode, errorMessage } = message;
  if (role === 'bashExecution') return { role: 'toolResult', label: command, text: preview(output), error: Boolean(exitCode) };
  if (!['user', 'assistant', 'toolResult', 'custom', 'branchSummary', 'compactionSummary'].includes(role)) return null;
  return {
    role, label: toolName ?? message.customType, text: preview((role === 'user' && (message.commandInput ?? message.commandLabel)) || textBlocks(content) || message.summary),
    ...(role === 'assistant' && Array.isArray(content) ? {
      thinking: preview(content.filter(block => block.type === 'thinking').map(block => block.thinking).join('\n'), 8000),
      tools: content.filter(block => block.type === 'toolCall').map(block => ({ name: block.name, args: preview(JSON.stringify(block.arguments), 2000) })),
    } : {}),
    ...(errorMessage || message.isError ? { error: preview(errorMessage || '执行失败', 4000) } : {}),
  };
}

function flush() {
  flushTimer = undefined;
  const session = interactive?.session;
  const sessionId = session?.sessionManager.getSessionId();
  const reset = sessionId !== lastSession;
  if (reset) {
    lastSession = sessionId;
    lastMessages = [];
  }
  const state = session?.agent.state;
  // The active streaming message is not always in AgentSession.messages yet.
  const messages = state?.streamingMessage && !session.messages.includes(state.streamingMessage)
    ? [...session.messages, state.streamingMessage] : session?.messages ?? [];
  const projected = messages.slice(-MAX_MESSAGES).map(viewMessage).filter(Boolean).map(message => JSON.stringify(message));
  let from = 0;
  while (from < projected.length && projected[from] === lastMessages[from]) from++;
  if (reset || from !== lastMessages.length || from !== projected.length) {
    lastMessages = projected;
    send({ type: 'messages', from, reset, items: projected.slice(from).map(message => JSON.parse(message)) });
  }
  const meta = {
    type: 'state', ready, mode: focusedIsEditor ? 'chat' : 'panel', busy: Boolean(session?.isStreaming || session?.isCompacting || session?.isBashRunning),
    cwd: session?.sessionManager.getCwd() ?? process.cwd(), title: session?.sessionManager.getSessionName() ?? '',
    model: session?.model?.name ?? session?.model?.id ?? '', sessionId,
  };
  const serialized = JSON.stringify(meta);
  if (serialized !== lastMeta) { lastMeta = serialized; send(meta); }
  const screen = JSON.stringify(frame);
  if (screen !== lastScreen) { lastScreen = screen; send({ type: 'screen', lines: frame }); }
}

function scheduleFlush() {
  flushTimer ??= setTimeout(flush, 32);
}

function panelLine(line) {
  // Selection comes from Pi's background and inverse-video SGR commands.
  const spans = [];
  let start = 0, inverse = false, background = false;
  for (const match of line.matchAll(/\x1b\[([0-9;]*)m/g)) {
    const text = stripVTControlCharacters(line.slice(start, match.index));
    if (text) spans.push([text, inverse || background]);
    start = match.index + match[0].length;
    const codes = match[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 38 || code === 48 || code === 58) {
        if (code === 48) background = true;
        i += codes[i + 1] === 2 ? 4 : 2;
      } else if (code === 0) inverse = background = false;
      else if (code === 7 || code === 27) inverse = code === 7;
      else if ((code >= 40 && code <= 49) || (code >= 100 && code <= 107)) background = code !== 49;
    }
  }
  const rest = stripVTControlCharacters(line.slice(start));
  if (rest) spans.push([rest, inverse || background]);
  return spans;
}

export function frameRendered(renderer, lines) {
  if (interactive && renderer !== interactive.renderer) return;
  focusedIsEditor = Boolean(ready && interactive.editor === renderer.getFocusedComponent() && !renderer.hasOverlay());
  frame = lines.slice(-process.stdout.rows).map(panelLine);
  scheduleFlush();
}

export function mount(mode) {
  interactive = mode;
  for (const method of ['showStatus', 'showWarning', 'showError']) {
    const original = mode[method].bind(mode);
    mode[method] = text => {
      original(text);
      send({ type: 'notice', text: preview(stripVTControlCharacters(String(text)), 3000) });
    };
  }
  const init = mode.init.bind(mode);
  const handleEvent = mode.handleEvent.bind(mode);
  mode.handleEvent = event => {
    scheduleFlush();
    return handleEvent(event);
  };
  mode.init = async () => {
    await init();
    ready = true;
    mode.ui.requestRender();
  };
}

async function complete(request) {
  completionController?.abort();
  const controller = new AbortController();
  completionController = controller;
  const options = { signal: controller.signal, force: false };
  const lines = request.text.slice(0, request.cursor).split('\n');
  const result = await interactive?.autocompleteProvider?.getSuggestions(lines, lines.length - 1, lines.at(-1).length, options);
  if (!controller.signal.aborted) {
    const full = request.text.split('\n');
    const row = lines.length - 1;
    const col = lines.at(-1).length;
    const offset = request.cursor - col;
    const items = (result?.items ?? []).slice(0, 12).map(item => {
      const applied = interactive.autocompleteProvider.applyCompletion(full, row, col, item, result.prefix);
      return { label: item.label, description: item.description, text: applied.lines.join('\n'), cursor: offset + applied.cursorCol };
    });
    send({ type: 'suggestions', id: request.id, items });
  }
}

async function submit(text) {
  if (!ready || interactive.editor !== interactive.renderer.getFocusedComponent() || interactive.renderer.hasOverlay()) throw new Error('请先完成 Pi 面板中的操作。');
  const editor = interactive.editor;
  // setText + native submission preserves custom editors and the TUI command dispatcher.
  editor.setText(text);
  if (typeof editor.submitValue === 'function') editor.submitValue();
  else editor.handleInput('\r');
  interactive.ui.requestRender();
}

async function stop() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (interactive?.isInitialized) await interactive.shutdown({ fromSignal: true });
  else process.exit(0);
}

process.on('disconnect', () => { void stop(); });
process.on('message', request => {
  const run = async () => {
    if (request.type === 'submit') await submit(request.text);
    if (request.type === 'input') process.stdin.emit('data', request.text);
    if (request.type === 'complete') await complete(request);
    if (request.type === 'resize') {
      process.stdout.columns = request.cols;
      process.stdout.rows = request.rows;
      process.stdout.emit('resize');
    }
    if (request.type === 'stop') await stop();
  };
  run().catch(error => {
    if (error.name === 'AbortError') return;
    send({ type: 'notice', text: error.message, id: request.id });
    if (request.type === 'stop') process.exit(1);
  });
});
