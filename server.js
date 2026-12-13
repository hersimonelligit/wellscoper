/**
 * server.js — servidor estático mínimo para WellScope (sin dependencias).
 * Sirve app/ y data/ con gzip para los archivos de texto pesados.
 *
 * Uso: npm run serve  →  http://localhost:8080
 *
 * Modo "sitio armado" (simula GitHub Pages en una subcarpeta):
 *   SITIO=deploy/pages-<fecha> BASE=/wellscoper/ PORT=8081 node server.js
 *   →  http://localhost:8081/wellscoper/
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createGzip, createBrotliCompress } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.ROOT ? path.resolve(process.env.ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const SITIO = process.env.SITIO ? path.resolve(process.env.SITIO) : null;
const BASE = (process.env.BASE || '/').replace(/\/?$/, '/');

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
  let raiz = ROOT;
  if (SITIO) {
    // sitio estático armado: solo se sirve lo que cuelga de BASE
    raiz = SITIO;
    if (url === BASE.slice(0, -1)) {
      res.writeHead(301, { location: BASE });
      return res.end();
    }
    file = url.startsWith(BASE) ? '/' + url.slice(BASE.length) : null;
    if (file === '/') file = '/index.html';
  } else if (url === '/') file = '/app/index.html';
  else if (url.startsWith('/app/') || url.startsWith('/data/')) file = url;
  else file = `/app${url}`;

  const full = file && path.join(raiz, file);
  if (!full || !full.startsWith(raiz) || !existsSync(full) || !statSync(full).isFile()) {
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
  console.log(`WellScope corriendo en http://localhost:${PORT}${SITIO ? BASE : '/'}`);
});
