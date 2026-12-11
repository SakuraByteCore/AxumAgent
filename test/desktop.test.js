import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getBundledPiCacheRoot } from '../src/bundled-pi-cache.js';
import { promptHistoryPath } from '../plugin/pi-bar/prompt-history.ts';

const bridge = new URL('../desktop/bridge.mjs', import.meta.url);

test('desktop composer reaches Pi interactive commands, dialogs and streaming output', async t => {
  const root = await mkdtemp(join(tmpdir(), 'axum-desktop-test-'));
  const agent = join(root, '.pi', 'agent');
  const workspace = join(root, 'workspace');
  await mkdir(agent, { recursive: true });
  await mkdir(workspace);
  await writeFile(join(agent, 'desktopspec-prompt.md'), 'Desktop template body: {{requirement}}');
  const prompts = [];
  const upstream = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (request.url !== '/v1/chat/completions') { response.writeHead(404).end(); return; }
    prompts.push(JSON.parse(Buffer.concat(chunks)).messages.at(-1).content);
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', model: 'mock', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    chunk({ role: 'assistant', content: '第一段' });
    await delay(900);
    chunk({ content: '；第二段' });
    chunk({}, 'stop');
    response.end('data: [DONE]\n\n');
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  await writeFile(join(agent, 'settings.json'), JSON.stringify({ defaultProvider: 'local', defaultModel: 'mock' }));
  await writeFile(join(agent, 'models.json'), JSON.stringify({ providers: {
    local: { api: 'openai-completions', apiKey: 'fixture-only', baseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, models: [{ id: 'mock', name: 'Mock', contextWindow: 16000, maxTokens: 128 }] },
  } }));
  const extension = join(root, 'desktop-fixture.mjs');
  await writeFile(extension, `export default pi => pi.registerCommand('desktopfixture', {
    async handler(_args, ctx) {
      const result = await ctx.ui.custom((_tui, _theme, _keys, done) => ({
        render: () => ['Custom pane fixture'], invalidate() {},
        handleInput(key) { if (key === '\\r') done('fixture accepted'); },
      }));
      ctx.ui.notify(result, 'info');
    },
  });`);
  const child = spawn(process.execPath, [fileURLToPath(bridge), '--approve', '--no-mcp', '-e', extension], {
    cwd: workspace, env: { ...process.env, HOME: root, USERPROFILE: root, PI_CODING_AGENT_DIR: agent, AXUM_BUNDLED_PI_DIR: getBundledPiCacheRoot(), PI_OFFLINE: '1', AXUM_DESKTOP_PET: '0' },
  });
  const closed = once(child, 'close');
  const streamController = new AbortController();
  t.after(async () => {
    streamController.abort();
    child.stdin.end();
    await closed;
    upstream.closeAllConnections();
    await new Promise(resolve => upstream.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  let logs = '';
  child.stderr.on('data', chunk => { logs += chunk; });
  const [line] = await once(createInterface({ input: child.stdout }), 'line', { signal: AbortSignal.timeout(10000) });
  const { url } = JSON.parse(line);
  const { origin } = new URL(url);
  assert.equal((await fetch(origin)).status, 404);
  assert.match(await (await fetch(url)).text(), /Axum Desktop/);
  const post = (event, from = origin) => fetch(`${url}action`, { method: 'POST', headers: { origin: from, 'content-type': 'application/json' }, body: JSON.stringify(event) });
  assert.equal((await post({ type: 'input', text: '\r' }, 'http://localhost')).status, 403);
  assert.equal((await post({ type: 'resize', cols: -1, rows: 20 })).status, 400);
  const result = await fetch(`${url}events`, { signal: streamController.signal });
  const events = [];
  const receive = (async () => {
    let pending = '';
    for await (const text of result.body.pipeThrough(new TextDecoderStream())) {
      pending += text;
      let end;
      while ((end = pending.indexOf('\n\n')) >= 0) {
        events.push(JSON.parse(pending.slice(6, end)));
        pending = pending.slice(end + 2);
      }
    }
  })().catch(error => { if (!streamController.signal.aborted) logs += error; });
  let cursor = 0;
  async function waitFor(predicate, label) {
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const index = events.findIndex((event, index) => index >= cursor && predicate(event));
      if (index >= 0) { cursor = index + 1; return events[index]; }
      if (events.some(event => event.type === 'exit')) break;
      await delay(15);
    }
    assert.fail(`${label}\n${logs}\n${JSON.stringify(events.slice(-6)).slice(0, 4500)}`);
  }
  const send = async event => assert.equal((await post(event)).status, 204);
  const submit = text => send({ type: 'submit', text });
  const chat = event => event.type === 'state' && event.ready && event.mode === 'chat';
  const panel = event => event.type === 'state' && event.ready && event.mode === 'panel';
  const screen = (event, text) => event.type === 'screen' && JSON.stringify(event.lines).includes(text);
  const initial = await waitFor(chat, 'interactive startup');
  assert.equal(initial.cwd, workspace);
  await send({ type: 'complete', id: 'slash', text: '/pla', cursor: 4 });
  const resultPlan = await waitFor(event => event.type === 'suggestions' && event.id === 'slash', 'Pi completion');
  assert.ok(resultPlan.items.some(item => item.text === '/plan '));
  await submit('/plan');
  await waitFor(event => event.type === 'notice' && /plan mode/i.test(event.text), '/plan extension status');
  await submit('/plan cancel');
  await waitFor(event => event.type === 'notice' && /No plan was executed/i.test(event.text), '/plan cancel');
  await submit('/desktopfixture');
  await waitFor(panel, 'extension opens ctx.ui.custom');
  await waitFor(event => screen(event, 'Custom pane fixture'), 'custom extension panel renders');
  await send({ type: 'input', text: '\r' });
  await waitFor(event => event.type === 'notice' && event.text === 'fixture accepted', 'custom extension receives keyboard input');
  await waitFor(chat, 'returns to editor after custom interaction');
  await submit('/settings');
  await waitFor(panel, '/settings opens TUI');
  await waitFor(event => screen(event, 'Automatically compact context'), 'settings render');
  await send({ type: 'input', text: '\x1b' });
  await waitFor(chat, 'Esc closes settings');
  await submit('/name Axum GUI fixture');
  await waitFor(event => event.type === 'state' && event.title === 'Axum GUI fixture', '/name state');
  await submit('测试多行\n第二行');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'assistant' && item.text === '第一段'), 'partial stream');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'assistant' && item.text === '第一段；第二段'), 'final stream');
  assert.equal(prompts.length, 1);
  assert.match(JSON.stringify(prompts[0]), /测试多行.*第二行/);
  await submit('/desktopspec initial');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'user' && item.text === '/desktopspec initial'), 'prompt command and requirement');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'assistant' && item.text === '第一段；第二段'), 'prompt command final response');
  assert.deepEqual(prompts[1], [{ type: 'text', text: 'Desktop template body: initial' }]);
  assert.ok(events.some(event => screen(event, '/desktopspec initial')), 'terminal shows command and requirement');
  assert.ok(!events.some(event => event.type === 'messages' && event.items.some(item => item.role === 'user' && /Desktop template body/.test(item.text))));
  await writeFile(join(agent, 'desktopnew-prompt.md'), 'New desktop template: {{requirement}}');
  await submit('/reload');
  await waitFor(event => event.type === 'notice' && /Reloaded keybindings/.test(event.text), 'desktop reload completion');
  await submit('/desktopnew added');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'user' && item.text === '/desktopnew added'), 'new prompt command and requirement');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'assistant' && item.text === '第一段；第二段'), 'new prompt command final response');
  assert.deepEqual(prompts[2], [{ type: 'text', text: 'New desktop template: added' }]);
  await submit('/build desktop request');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'user' && item.text === '/build desktop request'), 'build command and requirement');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'assistant' && item.text === '第一段；第二段'), 'build command final response');
  assert.match(JSON.stringify(prompts[3]), /需求确认后实施.*desktop request/);
  assert.ok(!events.some(event => event.type === 'messages' && event.items.some(item => item.role === 'user' && /需求确认后实施/.test(item.text))));
  await submit('/plan add login');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'user' && item.text === '/plan add login'), 'plan command and requirement');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'assistant' && item.text === '第一段；第二段'), 'plan command final response');
  assert.ok(events.some(event => screen(event, '/plan add login')), 'terminal shows plan requirement');
  assert.match(JSON.stringify(prompts[4]), /add login/);
  await submit('/plan cancel');
  await waitFor(event => event.type === 'notice' && /No plan was executed/i.test(event.text), 'cancel plan after command response');
  const historyFile = promptHistoryPath(workspace, agent);
  const promptHistory = () => readFile(historyFile, 'utf8').then(text => text.trim().split('\n').map(line => JSON.parse(line)));
  const savedHistory = await promptHistory();
  assert.ok(savedHistory.includes('/desktopspec initial'));
  assert.ok(savedHistory.includes('/desktopnew added'));
  assert.ok(savedHistory.includes('/build desktop request'));
  assert.ok(!savedHistory.some(text => /Desktop template body|New desktop template|需求确认后实施/.test(text)));
  assert.ok(!savedHistory.includes('/desktopspec'), 'rendering must not insert a short label');
  await submit('!!printf desktop-shell-fixture');
  await waitFor(event => screen(event, 'desktop-shell-fixture'), 'native shell command');
  await waitFor(event => event.type === 'messages' && event.items.some(item => item.role === 'toolResult' && item.text === 'desktop-shell-fixture'), 'shell result in conversation');
  const beforeResume = await promptHistory();
  await submit('/new');
  await waitFor(event => event.type === 'messages' && event.reset && event.items.length === 0, '/new clears conversation');
  await waitFor(event => chat(event) && event.sessionId !== initial.sessionId, '/new changes session');
  await submit('/resume');
  await waitFor(panel, '/resume opens history');
  await waitFor(event => screen(event, 'Axum GUI fixture'), 'original session in history');
  await send({ type: 'input', text: '\r' });
  await waitFor(event => event.type === 'messages' && event.reset && event.items.some(item => item.role === 'assistant' && item.text === '第一段；第二段'), 'resumed transcript');
  await waitFor(event => chat(event) && event.sessionId === initial.sessionId, 'original session restored');
  assert.deepEqual(await promptHistory(), beforeResume, 'session replay must not write generated prompts to history');
  assert.ok(events.some(event => event.type === 'messages' && event.reset && event.items.some(item => item.role === 'user' && item.text === '/desktopspec initial')), 'resumed command keeps its requirement');
  await submit('/quit');
  assert.equal((await waitFor(event => event.type === 'exit', '/quit exits Pi')).code, 0);
  child.stdin.end();
  assert.deepEqual(await closed, [0, null]);
  await receive;
});
