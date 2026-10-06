/**
 * server.js — servidor estático mínimo para WellScope (sin dependencias).
 * Sirve app/ y data/ con gzip para los archivos de texto pesados.
 *
 * Uso: npm run serve  →  http://localhost:8080
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createGzip, createBrotliCompress } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const COMPRESSIBLE = new Set(['.json', '.geojson', '.js', '.mjs', '.css', '.html', '.svg']);

const server = createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file;
  if (url === '/') file = '/app/index.html';
  else if (url.startsWith('/app/') || url.startsWith('/data/')) file = url;
  else file = `/app${url}`;

  const full = path.join(ROOT, file);
  if (!full.startsWith(ROOT) || !existsSync(full) || !statSync(full).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('404');
  }

  const ext = path.extname(full).toLowerCase();
  const headers = { 'content-type': MIME[ext] || 'application/octet-stream' };
  const accepts = String(req.headers['accept-encoding'] || '');
  const canCompress = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(accepts);

  if (canCompress) headers['content-encoding'] = 'gzip';
  headers['cache-control'] = ext === '.html' ? 'no-cache' : 'public, max-age=60';
  res.writeHead(200, headers);

  const stream = createReadStream(full);
  const out = canCompress ? stream.pipe(createGzip({ level: 6 })) : stream;
  out.pipe(res);
  stream.on('error', () => res.end());
});

server.listen(PORT, () => {
  console.log(`WellScope corriendo en http://localhost:${PORT}`);
});
