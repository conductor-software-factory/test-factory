import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';

const port = Number(process.env.SITE_PORT ?? 18400);
const host = process.env.HOST || '127.0.0.1';
const dir = resolve(process.env.SITE_DIR || 'dist');

if (!existsSync(join(dir, 'index.html'))) {
  console.error(`ERROR site dir ${process.env.SITE_DIR || 'dist'} has no index.html; run node scripts/build.mjs`);
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
};

async function notFound(res) {
  let body = '<!doctype html><h1>Page not found</h1><a href="/">All posts</a>';
  try { body = await readFile(join(dir, '404.html'), 'utf8'); } catch {}
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    const raw = (req.url || '/').split('?')[0].split('#')[0];
    let path;
    try { path = decodeURIComponent(raw); } catch { return notFound(res); }
    if (path.includes('\0')) return notFound(res);
    let file = resolve(dir, '.' + (path.startsWith('/') ? path : '/' + path));
    if (file !== dir && !file.startsWith(dir + sep)) return notFound(res);
    let st = await stat(file).catch(() => null);
    if (st && st.isDirectory()) {
      if (!path.endsWith('/')) {
        res.writeHead(301, { Location: raw + '/' });
        return res.end();
      }
      file = join(file, 'index.html');
      st = await stat(file).catch(() => null);
    }
    if (!st || !st.isFile()) return notFound(res);
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': data.length,
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal error');
  }
});

server.listen(port, host, () => {
  console.log(`READY site http://127.0.0.1:${server.address().port}/`);
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
