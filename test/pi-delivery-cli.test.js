import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { getBundledPiNodeModules } from '../src/bundled-pi-cache.js';
import { compileExtensionPackage } from '../src/compile-bundled-extensions.js';
import { resolvePiCli } from '../src/resolve-bundled-pi.js';

const cli = resolvePiCli();
const agentSource = fileURLToPath(new URL('../plugin/pi-agent', import.meta.url));
const audit = '[Axum delivery audit]';
const tool = (name, args) => ({ name, args });
const write = tool('write', { path: 'result.txt', content: 'delivered\n' });
const read = tool('read', { path: 'result.txt' });

// Real bundled Pi CLI and extension loader, real tools and workspaces. Only the
// provider is replaced, so this asserts runtime behavior, not model quality.
test('bundled Pi finalizes changed work with a bounded delivery audit', { timeout: 60000, skip: !fs.existsSync(cli) }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axum-delivery-'));
  const agentDir = path.join(root, 'agent');
  const extension = path.join(root, 'pi-agent');
  fs.mkdirSync(agentDir);
  fs.symlinkSync(getBundledPiNodeModules(), path.join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.mkdirSync(extension);
  for (const file of fs.readdirSync(agentSource, { withFileTypes: true })) {
    if (file.isFile() && /\.(?:ts|json)$/.test(file.name)) fs.copyFileSync(path.join(agentSource, file.name), path.join(extension, file.name));
  }
  fs.cpSync(path.join(agentSource, 'tool-render'), path.join(extension, 'tool-render'), { recursive: true });
  compileExtensionPackage({ packageRoot: extension });
  let active;
  const children = new Map();
  const track = child => {
    const closed = once(child, 'close'); children.set(child, closed);
    return closed;
  };
  const server = http.createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/v1/chat/completions');
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const { messages, model, tools } = JSON.parse(raw);
      assert.equal(model, 'fixture');
      const content = m => typeof m.content === 'string' ? m.content : m.content?.map(p => p.text ?? '').join('') ?? '';
      const auditCount = messages.filter(m => content(m).startsWith(audit)).length;
      const index = active.requests.push({ auditCount, messages, tools }) - 1;
      let reply = active.replies[index] ?? 'unexpected provider request';
      if (typeof reply === 'function') reply = await reply({ auditCount, messages, tools });
      if (reply === null) return; // Hold the request open for the real RPC abort.
      if (reply === false) { res.writeHead(400).end('fixture provider error'); return; }
      const delta = typeof reply === 'string' ? { content: reply } : { tool_calls: [{ index: 0, id: `call_${index}`, type: 'function', function: { name: reply.name, arguments: JSON.stringify(reply.args) } }] };
      const event = (delta, finish_reason) => `data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', model, created: 1, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(event({ role: 'assistant', ...delta }, null) + event({}, typeof reply === 'string' ? 'stop' : 'tool_calls') + 'data: [DONE]\n\n');
    } catch (error) {
      active.error = error;
      res.writeHead(500).end();
    }
  });
  t.after(async () => {
    server.closeAllConnections(); server.close();
    for (const [child, closed] of children) { if (child.exitCode === null && child.signalCode === null) child.kill(); await closed; }
    fs.rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  fs.writeFileSync(path.join(agentDir, 'models.json'), JSON.stringify({ providers: { deliveryfixture: {
    api: 'openai-completions', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'offline-fixture', models: [{ id: 'fixture', name: 'Fixture' }],
  } } }));
  fs.writeFileSync(path.join(agentDir, 'settings.json'), JSON.stringify({ compaction: { enabled: false }, retry: { enabled: false } }));

  async function run(name, replies, { prompt = 'Deliver result.txt and verify its contents.', enabled = true } = {}) {
    const cwd = path.join(root, name);
    fs.mkdirSync(cwd);
    active = { replies, requests: [] };
    const child = spawn(process.execPath, [cli, '-ne', '-e', path.join(extension, 'index.js'), '--provider', 'deliveryfixture', '--model', 'fixture', '--thinking', 'off', '--tools', 'read,write', '--no-session', '-p', prompt], {
      cwd, env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, AXUM_DELIVERY_AUDIT: enabled ? '1' : '0' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', c => stdout += c);
    child.stderr.on('data', c => stderr += c);
    const [code, signal] = await track(child);
    assert.ifError(active.error);
    assert.deepEqual([code, signal], [0, null], stderr);
    assert.doesNotMatch(stderr, /Extension error|failed to load extension/i);
    assert.ok(active.requests[0]?.messages.some(m => JSON.stringify(m).includes('[Autonomous delivery policy]')), 'loaded compiled pi-agent in actual CLI');
    assert.doesNotMatch(JSON.stringify(active.requests[0].messages), /【禁止回归】|零回归/);
    return { stdout: stdout.trim(), counts: active.requests.map(r => r.auditCount), cwd };
  }

  await t.test('default launch refuses a stale dispatch call and keeps management available', async () => {
    const cwd = path.join(root, 'default-dispatch');
    fs.mkdirSync(cwd);
    const dispatchAgentDir = path.join(root, 'dispatch-agent-settings');
    fs.mkdirSync(dispatchAgentDir);
    for (const name of ['models.json', 'settings.json']) fs.copyFileSync(path.join(agentDir, name), path.join(dispatchAgentDir, name));
    fs.writeFileSync(path.join(dispatchAgentDir, 'APPEND_SYSTEM.md'), 'Keep my custom instruction.\n<!-- axum:subagent-delegation-policy v7 -->\nStale proactive instruction.\n<!-- /axum:subagent-delegation-policy -->\n');
    active = { requests: [], replies: [
      ({ messages, tools }) => {
        assert.ok(tools.some(t => t.function.name === 'manage_agent'));
        assert.ok(!tools.some(t => t.function.name === 'dispatch_agent'));
        const prompt = messages.filter(m => m.role === 'system').map(m => JSON.stringify(m.content)).join(' ');
        assert.match(prompt, /Keep my custom instruction/);
        assert.equal(prompt.split('【禁止委派】').length - 1, 1);
        assert.match(prompt, /任务由主线程直接完成/);
        assert.doesNotMatch(prompt, /Stale proactive instruction|currently available: actively use it/);
        return tool('dispatch_agent', { tasks: [{ task: 'Must not start' }] });
      },
      ({ messages }) => {
        assert.match(JSON.stringify(messages.findLast(m => m.role === 'tool')), /not found|unknown|not available/i);
        return tool('manage_agent', { action: 'status' });
      },
      ({ messages }) => {
        assert.equal(messages.findLast(m => m.role === 'tool').content, '[]');
        return 'No subagents started.';
      },
    ] };
    const env = { ...process.env, PI_CODING_AGENT_DIR: dispatchAgentDir };
    delete env.AXUM_SUBAGENT_DISPATCH;
    const child = spawn(process.execPath, [cli, '-ne', '-e', path.join(extension, 'index.js'), '--provider', 'deliveryfixture', '--model', 'fixture', '--thinking', 'off', '--no-session', '-p', 'Fix the current project.'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => stdout += chunk);
    child.stderr.on('data', chunk => stderr += chunk);
    assert.deepEqual(await track(child), [0, null], stderr);
    assert.ifError(active.error);
    assert.equal(stdout.trim(), 'No subagents started.');
    assert.equal(active.requests.length, 3);
  });

  await t.test('unfinished write continues, reads back and returns the verified result', async () => {
    const result = await run('recovery', [write, 'I wrote the file but can only go this far.', read, ({ messages }) => {
      assert.ok(messages.some(m => m.role === 'tool' && JSON.stringify(m.content).includes('delivered')));
      return 'Verified result.txt: delivered';
    }]);
    assert.equal(fs.readFileSync(path.join(result.cwd, 'result.txt'), 'utf8'), 'delivered\n');
    assert.equal(result.stdout, 'Verified result.txt: delivered');
    assert.deepEqual(result.counts, [0, 0, 1, 1], 'audit stays until the first tool action consumes it');
  });
  await t.test('existing read-back, plain answers, decisions and opt-out keep their stop', async () => {
    const checked = await run('checked', [write, read, 'Already verified.']);
    assert.deepEqual([checked.stdout, checked.counts], ['Already verified.', [0, 0, 0]]);
    const answer = await run('answer', ['Four.'], { prompt: 'What is two plus two?' });
    assert.deepEqual([answer.stdout, answer.counts], ['Four.', [0]]);
    const waiting = await run('waiting', [write, '请选择下一步使用哪种格式？']);
    assert.deepEqual([waiting.stdout, waiting.counts], ['请选择下一步使用哪种格式？', [0, 0]]);
    const optedOut = await run('disabled', [write, 'Stopped without an audit.'], { enabled: false });
    assert.deepEqual([optedOut.stdout, optedOut.counts], ['Stopped without an audit.', [0, 0]]);
  });
  await t.test('second premature stop does not cause an infinite retry', async () => {
    const result = await run('limit', [write, 'Still incomplete.', 'No verification was performed.']);
    assert.equal(result.stdout, 'No verification was performed.');
    assert.deepEqual(result.counts, [0, 0, 1]);
  });

  await t.test('RPC settles after auditing, does not replay the audit, and honors abort and errors', async () => {
    const cwd = path.join(root, 'rpc'); fs.mkdirSync(cwd);
    const goal = path.join(getBundledPiNodeModules(), '@narumitw', 'pi-goal', 'src', 'index.js');
    const child = spawn(process.execPath, [cli, '-ne', '-e', goal, '-e', path.join(extension, 'index.js'), '--provider', 'deliveryfixture', '--model', 'fixture', '--thinking', 'off', '--tools', 'read,write,goal_complete,goal_blocked', '--session-dir', path.join(cwd, 'sessions'), '--mode', 'rpc'], {
      cwd, env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, AXUM_DELIVERY_AUDIT: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const closed = track(child);
    let stderr = ''; child.stderr.on('data', c => stderr += c);
    const events = [];
    readline.createInterface({ input: child.stdout }).on('line', line => events.push(JSON.parse(line)));
    const wait = async (condition, label) => {
      const deadline = Date.now() + 10000;
      do {
        assert.ifError(active?.error);
        const result = condition(); if (result) return result;
        await sleep(15);
      } while (child.exitCode === null && Date.now() < deadline);
      assert.fail(`${label}: ${stderr}\n${JSON.stringify(events.slice(-3)).slice(-1500)}`);
    };
    let nextId = 0;
    const rpc = async (type, params = {}) => {
      const id = String(++nextId); child.stdin.write(JSON.stringify({ id, type, ...params }) + '\n');
      const response = await wait(() => events.find(e => e.type === 'response' && e.id === id), type);
      assert.equal(response.success, true, JSON.stringify(response)); return response.data;
    };
    const start = async (message, replies) => {
      active = { replies, requests: [] };
      const from = events.length; await rpc('prompt', { message });
      return () => wait(() => events.slice(from).find(e => e.type === 'agent_settled'), 'settled');
    };
    const counts = () => active.requests.map(r => r.auditCount);
    const lastAssistant = async () => (await rpc('get_messages')).messages.findLast(m => m.role === 'assistant');
    await (await start('Deliver and verify result.txt', [write, 'Incomplete.', read, 'Verified via RPC.']))();
    assert.deepEqual(counts(), [0, 0, 1, 1]);
    assert.equal((await lastAssistant()).content.at(-1).text, 'Verified via RPC.');
    const { sessionFile } = await rpc('get_state');
    assert.ok(fs.readFileSync(sessionFile, 'utf8').includes('axum-delivery-audit'));
    assert.equal((await rpc('new_session')).cancelled, false);
    assert.equal((await rpc('switch_session', { sessionPath: sessionFile })).cancelled, false);
    assert.equal((await lastAssistant()).content.at(-1).text, 'Verified via RPC.');
    await (await start('What is six times seven?', ['42']))();
    assert.deepEqual(counts(), [0]);
    assert.equal((await lastAssistant()).content.at(-1).text, '42');
    const stop = await start('Update result.txt then wait.', [write, () => null]);
    await wait(() => active.requests.length === 2, 'request after file update');
    await rpc('abort'); await stop();
    assert.equal((await lastAssistant()).stopReason, 'aborted');
    assert.deepEqual(counts(), [0, 0]);
    await (await start('Update result.txt again.', [write, false]))();
    assert.equal((await lastAssistant()).stopReason, 'error');
    assert.deepEqual(counts(), [0, 0]);

    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const queued = await start('Update result.txt; I may follow up.', [write, () => hold, 'New request handled.']);
    await wait(() => active.requests.length === 2, 'request before queued follow-up');
    await rpc('follow_up', { message: 'Stop after this answer; do not do more work.' });
    release('Initial work ended.'); await queued();
    assert.equal((await lastAssistant()).content.at(-1).text, 'New request handled.');
    assert.deepEqual(counts(), [0, 0, 0]);

    const goalEvents = events.length;
    await start('/goal Deliver and verify result.txt using goal mode.', [write, 'Goal still in progress.', read, ({ messages }) => {
      const goalId = messages.map(m => JSON.stringify(m.content)).join('\n').match(/<goal_id>\\n([^\\]+)\\n<\/goal_id>/)?.[1];
      assert.ok(goalId, 'goal continuation must carry the current goal ID');
      return tool('goal_complete', { goal_id: goalId, summary: 'Read result.txt and confirmed its contents.' });
    }]);
    // goal_complete is itself the visible successful result; it ends the goal
    // without requiring another assistant completion request.
    await wait(() => active.requests.length >= 4 && events.slice(goalEvents).filter(e => e.type === 'agent_settled').length >= 2, 'goal continuation and settlement');
    assert.deepEqual(counts(), [0, 0, 0, 0]);
    const completion = (await rpc('get_messages')).messages.findLast(m => m.role === 'toolResult' && m.toolName === 'goal_complete');
    assert.equal(completion?.isError, false);
    assert.match(completion.content[0].text, /^Goal complete: Read result\.txt and confirmed its contents\./);
    assert.ok(!events.some(e => e.type === 'extension_error'), JSON.stringify(events.filter(e => e.type === 'extension_error')));
    child.stdin.end(); assert.deepEqual(await closed, [0, null], stderr);
  });
});
