import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { stripVTControlCharacters } from 'node:util';
import { fileURLToPath } from 'node:url';

const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'], ['/app.js', 'app.js', 'text/javascript'], ['/app.css', 'app.css', 'text/css'],
].map(async ([route, name, type]) => [route, { type, body: await readFile(new URL(`./ui/${name}`, import.meta.url)) }])));
const entry = fileURLToPath(new URL('../bin/axum.js', import.meta.url));
const args = process.argv.slice(2);
const preview = args[0] === '--browser';
if (preview) args.shift();
const token = randomBytes(32).toString('hex');
const clients = new Set();
const MAX_BODY = 256 * 1024;
const MAX_TEXT = 64000;
let messages = [];
let state = { type: 'state', ready: false, mode: 'panel', cwd: process.cwd() };
let screen = { type: 'screen', lines: [] };
let startupOutput = '';
let exitEvent;
let child;
let stopping = false;
let forcedExit;
let origin;

function push(response, event) {
  if (response.writableLength > 8 * 1024 * 1024) return response.destroy();
  response.write(`data: ${JSON.stringify(event)}\n\n`);
}

function broadcast(event) {
  for (const client of clients) push(client, event);
}

function receive(event) {
  if (event.type === 'messages') messages.splice(event.from, messages.length, ...event.items);
  if (event.type === 'state') state = event;
  if (event.type === 'screen') screen = event;
  broadcast(event);
}

function valid(event) {
  if (!event || typeof event !== 'object') return false;
  const { type, text, cursor, id, cols, rows } = event;
  if (type === 'resize') return Number.isInteger(cols) && cols >= 44 && cols <= 180 && Number.isInteger(rows) && rows >= 12 && rows <= 42;
  if (!['submit', 'input', 'complete'].includes(type) || typeof text !== 'string' || text.length > MAX_TEXT) return false;
  if (type === 'complete') return typeof id === 'string' && id.length < 100 && Number.isInteger(cursor) && cursor >= 0 && cursor <= text.length;
  return text.length > 0;
}

async function requestAction(request, response) {
  if (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json') {
    response.writeHead(403).end();
    return;
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY) { response.writeHead(413).end(); return; }
    chunks.push(chunk);
  }
  let event;
  try { event = JSON.parse(Buffer.concat(chunks)); }
  catch { response.writeHead(400).end(); return; }
  if (!valid(event)) { response.writeHead(400).end(); return; }
  if (!child?.connected || exitEvent || stopping) { response.writeHead(409).end(); return; }
  child.send(event, error => {
    if (!response.destroyed) response.writeHead(error ? 503 : 204).end();
  });
}

const server = createServer((request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  const prefix = `/${token}`;
  if (!origin || request.headers.host !== new URL(origin).host || !request.url.startsWith(`${prefix}/`)) {
    response.writeHead(404).end(); return;
  }
  const route = request.url.slice(prefix.length);
  if (request.method === 'POST' && route === '/action') {
    void requestAction(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(400).end();
      else response.destroy();
    });
    return;
  }
  if (request.method === 'GET' && route === '/events') {
    response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
    clients.add(response);
    response.on('close', () => clients.delete(response));
    push(response, state);
    push(response, { type: 'messages', reset: true, from: 0, items: messages });
    push(response, screen);
    if (exitEvent) push(response, exitEvent);
    return;
  }
  const asset = request.method === 'GET' && assets.get(route);
  if (asset) response.writeHead(200, { 'Content-Type': `${asset.type}; charset=utf-8` }).end(asset.body);
  else response.writeHead(404).end();
});

function closeServer() {
  for (const client of clients) client.end();
  server.close();
  server.closeAllConnections();
}

function stop() {
  if (stopping) return;
  stopping = true;
  closeServer();
  if (!child?.connected) return;
  child.send({ type: 'stop' }, () => {});
  forcedExit = setTimeout(() => {
    if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    else {
      try { process.kill(-child.pid, 'SIGKILL'); }
      catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  }, 4000);
}

server.listen(0, '127.0.0.1');
await once(server, 'listening');
origin = `http://127.0.0.1:${server.address().port}`;
child = spawn(process.execPath, [entry, 'code', ...args], {
  stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, AXUM_DESKTOP_CHILD: '1' },
  windowsHide: true, detached: process.platform !== 'win32',
});
child.on('message', receive);
function startupLog(chunk) {
  if (state.ready) return;
  startupOutput = (startupOutput + stripVTControlCharacters(chunk.toString())).slice(-12000);
  if (screen.lines.length === 0) broadcast({ type: 'screen', lines: startupOutput.split('\n').slice(-24) });
}
child.stdout.setEncoding('utf8').on('data', startupLog);
child.stderr.setEncoding('utf8').on('data', startupLog);
child.on('error', error => { startupOutput += error.message; });
child.on('close', (code, signal) => {
  clearTimeout(forcedExit);
  exitEvent = { type: 'exit', code: code ?? 1, text: signal ?? (code ? startupOutput.slice(-3000) : '') };
  broadcast(exitEvent);
});
if (!preview) {
  process.stdin.resume();
  process.stdin.on('end', stop);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.stdout.write(JSON.stringify({ type: 'ready', url: `${origin}/${token}/` }) + '\n');
