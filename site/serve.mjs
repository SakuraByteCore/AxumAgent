import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildSite, outputDirectory } from './build.mjs';

// Only explicitly listed site assets are served, never the repository or user files.
const types = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['zh-CN/index.html', 'text/html; charset=utf-8'],
  ['en/index.html', 'text/html; charset=utf-8'],
  ['ja/index.html', 'text/html; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['app.js', 'text/javascript; charset=utf-8'],
  ['theme.js', 'text/javascript; charset=utf-8'],
  ['i18n.js', 'text/javascript; charset=utf-8'],
  ['assets/mark.svg', 'image/svg+xml'],
  ['assets/buddy.svg', 'image/svg+xml'],
  ['assets/social-card.png', 'image/png'],
  ['sitemap.xml', 'application/xml; charset=utf-8'],
  ['robots.txt', 'text/plain; charset=utf-8'],
]);
const siteRoot = outputDirectory;
await buildSite();
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const projectPrefix = '/AxumAgent/';
const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname === '/AxumAgent') {
    response.writeHead(302, { Location: projectPrefix }).end();
    return;
  }
  let filename = pathname.startsWith(projectPrefix)
    ? pathname.slice(projectPrefix.length) || 'index.html'
    : pathname.slice(1) || 'index.html';
  if (['zh-CN', 'en', 'ja'].includes(filename)) {
    response.writeHead(302, { Location: pathname + '/' }).end();
    return;
  }
  if (filename.endsWith('/')) filename += 'index.html';
  if (!types.has(filename)) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  try {
    const content = await readFile(new URL(filename, siteRoot));
    response.writeHead(200, {
      'Content-Type': types.get(filename),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    console.error('Unable to read site asset:', filename, error.message);
    response.writeHead(500).end('Unable to load site asset');
  }
});
server.on('error', error => { console.error(error.message); process.exitCode = 1; });
server.listen(port, host, () => {
  console.log(JSON.stringify({ url: `http://${host}:${server.address().port}`, pid: process.pid, root: fileURLToPath(siteRoot) }));
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
