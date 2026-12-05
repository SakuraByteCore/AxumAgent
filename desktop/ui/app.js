const $ = id => document.getElementById(id);
const prompt = $('prompt');
const screen = $('screen');
const conversation = $('conversation');
const transcript = $('messages');
const suggestions = $('suggestions');
let state = {};
let isConnected = false;
let hasExited = false;
let wantsPanel = false;
let isSubmitting = false;
let choices = [];
let selected = 0;
let completionId = 0;
let completionTimer;

async function action(request) {
  const response = await fetch('action', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`Pi 未收到操作（HTTP ${response.status}）`);
}

function notice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}

function refresh() {
  const wasPanel = !$('panel').hidden;
  const isPanel = wantsPanel || state.mode === 'panel';
  $('panel').hidden = !isPanel;
  conversation.hidden = isPanel;
  $('toggle-panel').disabled = state.mode === 'panel';
  $('toggle-panel').setAttribute('aria-pressed', String(isPanel));
  $('toggle-panel').textContent = isPanel ? '返回对话' : 'Pi 面板';
  const canSubmit = isConnected && state.ready && !hasExited && !isPanel;
  prompt.disabled = !canSubmit;
  $('send').disabled = !canSubmit || isSubmitting || !prompt.value.trim();
  $('slash').disabled = !canSubmit;
  $('stop').hidden = !state.busy || hasExited || !isConnected;
  for (const button of document.querySelectorAll('[data-command]')) button.disabled = !canSubmit || isSubmitting;
  $('workspace').textContent = state.cwd ?? '';
  $('title').textContent = state.title || '当前会话';
  $('model').textContent = state.model || '未选择模型';
  $('status').textContent = hasExited ? 'Pi 已退出' : !isConnected ? '连接 Pi…' : !state.ready ? '启动 Pi…' : state.busy ? '运行中' : state.mode === 'panel' ? '等待操作' : '就绪';
  $('hint').textContent = isPanel ? '用键盘或面板按键操作 Pi' : 'Enter 发送 · Shift + Enter 换行';
  if (!wasPanel && isPanel) { clearChoices(); screen.focus(); }
  if (wasPanel && !isPanel && canSubmit) { prompt.focus(); conversation.scrollTop = conversation.scrollHeight; }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function prose(text) {
  const node = element('div', '', 'prose');
  // Render code fences without interpreting any model output as HTML.
  let code;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) {
      if (code) code = undefined;
      else { code = element('pre'); node.append(code); }
    } else if (code) code.append(`${line}\n`);
    else node.append(`${line}\n`);
  }
  return node;
}

function details(label, text) {
  const node = element('details');
  node.append(element('summary', label), element('pre', text));
  return node;
}

function messageNode(item) {
  const node = element('article', '', `message ${item.role}`);
  if (item.role === 'user') node.textContent = item.text;
  else if (item.role === 'assistant') {
    node.append(element('div', 'Pi', 'speaker'));
    if (item.thinking) node.append(details('思考过程', item.thinking));
    if (item.text) node.append(prose(item.text));
    for (const tool of item.tools ?? []) node.append(details(`工具 · ${tool.name}`, tool.args));
    if (item.error) node.append(element('p', item.error, 'error'));
  } else node.append(details(`${item.error ? '失败 · ' : ''}${item.label || '会话记录'}`, item.text || String(item.error || '')));
  return node;
}

function showMessages(event) {
  const stickToBottom = event.reset || conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 64;
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < event.items.length; i++) {
    const node = messageNode(event.items[i]);
    const opened = [...(transcript.children[event.from + i]?.querySelectorAll('details') ?? [])].map(detail => detail.open);
    if (!event.reset) node.querySelectorAll('details').forEach((detail, index) => { detail.open = Boolean(opened[index]); });
    fragment.append(node);
  }
  while (transcript.children.length > event.from) transcript.lastChild.remove();
  transcript.append(fragment);
  $('welcome').hidden = transcript.children.length > 0;
  if (stickToBottom) conversation.scrollTop = conversation.scrollHeight;
}

function showScreen(lines) {
  const fragment = document.createDocumentFragment();
  for (const line of lines) {
    if (typeof line === 'string') fragment.append(line);
    else for (const [text, highlighted] of line) fragment.append(highlighted ? element('span', text, 'selected') : text);
    fragment.append('\n');
  }
  screen.replaceChildren(fragment);
}

function clearChoices() {
  clearTimeout(completionTimer);
  completionId++;
  choices = [];
  suggestions.hidden = true;
  prompt.removeAttribute('aria-activedescendant');
}

function queueCompletion() {
  clearChoices();
  if (!prompt.value.trim() || prompt.disabled) return;
  const id = String(completionId);
  completionTimer = setTimeout(() => {
    action({ type: 'complete', id, text: prompt.value, cursor: prompt.selectionStart }).catch(error => notice(error.message));
  }, 90);
}

function showChoices(event) {
  if (event.id !== String(completionId) || prompt.disabled) return;
  choices = event.items;
  selected = 0;
  suggestions.replaceChildren(...choices.map((item, index) => {
    const button = element('button', item.label);
    button.type = 'button';
    button.id = `choice-${index}`;
    button.setAttribute('role', 'option');
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => applyChoice(index);
    if (item.description) button.append(element('small', item.description));
    return button;
  }));
  suggestions.hidden = !choices.length;
  paintSelection();
}

function paintSelection() {
  if (!choices.length) return;
  [...suggestions.children].forEach((button, index) => button.setAttribute('aria-selected', String(index === selected)));
  prompt.setAttribute('aria-activedescendant', `choice-${selected}`);
  suggestions.children[selected].scrollIntoView({ block: 'nearest' });
}

function applyChoice(index) {
  const { text, cursor } = choices[index];
  prompt.value = text;
  prompt.setSelectionRange(cursor, cursor);
  clearChoices();
  refresh();
  prompt.focus();
}

async function submit(text, fromComposer) {
  if (prompt.disabled || isSubmitting || !text.trim()) return;
  clearChoices();
  notice('');
  isSubmitting = true;
  refresh();
  try {
    await action({ type: 'submit', text });
    if (fromComposer && prompt.value === text) prompt.value = '';
  } catch (error) { notice(error.message); }
  finally { isSubmitting = false; refresh(); }
}

const terminalKeys = { Escape: '\x1b', Enter: '\r', Tab: '\t', Backspace: '\x7f', Delete: '\x1b[3~', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D', Home: '\x1b[H', End: '\x1b[F', PageUp: '\x1b[5~', PageDown: '\x1b[6~' };
let pendingInput = Promise.resolve();
function input(text) {
  if (!isConnected || hasExited) return;
  pendingInput = pendingInput.then(() => action({ type: 'input', text })).catch(error => notice(error.message));
}
screen.addEventListener('keydown', event => {
  if (event.isComposing || event.metaKey || (event.ctrlKey && ['v', 'c'].includes(event.key) && (event.key === 'v' || String(getSelection())))) return;
  let key = terminalKeys[event.key] ?? (event.key.length === 1 ? event.key : '');
  if (event.shiftKey && event.key === 'Tab') key = '\x1b[Z';
  if (event.ctrlKey && /^[a-z]$/i.test(event.key)) key = String.fromCharCode(event.key.toUpperCase().charCodeAt(0) - 64);
  if (event.altKey && key) key = `\x1b${key}`;
  if (key) { event.preventDefault(); input(key); }
});
screen.addEventListener('paste', event => {
  event.preventDefault();
  const text = event.clipboardData.getData('text').replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/g, '');
  input(`\x1b[200~${text}\x1b[201~`);
});
for (const button of document.querySelectorAll('[data-key]')) button.onclick = () => { input(terminalKeys[button.dataset.key] ?? button.dataset.key); screen.focus(); };
for (const button of document.querySelectorAll('[data-command]')) button.onclick = () => submit(button.dataset.command, false);
$('toggle-panel').onclick = () => { wantsPanel = !wantsPanel; refresh(); };
$('stop').onclick = () => input('\x1b');
$('panel-text').onsubmit = event => {
  event.preventDefault();
  const field = $('panel-value');
  if (!field.value) return;
  input(`\x1b[200~${field.value.replace(/[\x00-\x1f\x7f]/g, '')}\x1b[201~`);
  field.value = '';
  screen.focus();
};
$('slash').onclick = () => { prompt.value = '/'; prompt.focus(); queueCompletion(); refresh(); };
$('composer').onsubmit = event => { event.preventDefault(); void submit(prompt.value, true); };
prompt.oninput = () => { queueCompletion(); refresh(); };
prompt.onkeydown = event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (!suggestions.hidden) {
    if (event.key === 'Escape') { event.preventDefault(); clearChoices(); return; }
    if (event.key === 'Tab') { event.preventDefault(); applyChoice(selected); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); selected = (selected + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length; paintSelection(); return;
    }
  }
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(prompt.value, true); }
};

const stream = new EventSource('events');
stream.onopen = () => { isConnected = true; refresh(); };
stream.onerror = () => { isConnected = false; refresh(); };
stream.onmessage = ({ data }) => {
  const event = JSON.parse(data);
  if (event.type === 'state') { state = event; if (state.mode === 'panel') wantsPanel = false; refresh(); }
  if (event.type === 'messages') showMessages(event);
  if (event.type === 'screen') showScreen(event.lines);
  if (event.type === 'suggestions') showChoices(event);
  if (event.type === 'notice' && (!event.id || event.id === String(completionId))) notice(event.text);
  if (event.type === 'exit') { hasExited = true; stream.close(); refresh(); notice(event.text); }
};
const measure = element('span', '0');
measure.className = 'terminal-measure';
screen.after(measure);
let terminalSize;
new ResizeObserver(([{ contentRect }]) => {
  if (!contentRect.width || hasExited) return;
  const glyph = measure.getBoundingClientRect();
  const cols = Math.min(180, Math.max(44, Math.floor(contentRect.width / glyph.width)));
  const rows = Math.min(42, Math.max(12, Math.floor(contentRect.height / glyph.height)));
  const size = `${cols}×${rows}`;
  if (terminalSize !== size) { terminalSize = size; action({ type: 'resize', cols, rows }).catch(error => notice(error.message)); }
}).observe(screen);
refresh();
