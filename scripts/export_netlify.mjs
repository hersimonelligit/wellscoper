/**
 * export_netlify.mjs — arma la carpeta lista para publicar en Netlify (estático).
 *
 * Genera `deploy/wellscope-<fecha>/` (carpeta NUEVA en cada corrida) con:
 *   index.html        copia de app/index.html (Netlify sirve `/` desde la raíz)
 *   app/              la app completa (js, styles, vendor)
 *   data/processed/   datos procesados (wells, yacimientos, production-*, meta)
 *
 * Y comprime todo en `Desktop/wellscope-netlify-<fecha>.zip` (respaldo para subir).
 * Nunca borra ni sobrescribe exports anteriores: quedan para que el usuario decida.
 * La app usa rutas relativas: funciona en la raíz del dominio o en una subcarpeta.
 *
 * Uso: npm run export
 */
import { existsSync, statSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { sello } from './lib/seguro.mjs';
import { armarSitio } from './lib/sitio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELLO = sello();
const OUT = path.join(ROOT, 'deploy', `wellscope-${SELLO}`);
const ZIP = path.join(os.homedir(), 'Desktop', `wellscope-netlify-${SELLO}.zip`);

const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1);
const totalMb = (dir) => {
  let s = 0;
  const walk = (d) => {
    for (const e of readdirSync(d)) {
      const f = path.join(d, e);
      const st = statSync(f);
      if (st.isDirectory()) walk(f);
      else s += st.size;
    }
  };
  walk(dir);
  return mb(s);
};

// arma una carpeta nueva (falla si ya existe: nunca pisa un export anterior)
// con la misma estructura que GitHub Pages (ver scripts/lib/sitio.mjs)
armarSitio(ROOT, OUT);

// zip con separadores estándar. OJO: Compress-Archive de Windows PowerShell 5.1
// escribe "app\styles.css" (barra invertida) y Netlify lo recibe como un único
// archivo con nombre raro → todo 404. tar.exe (bsdtar, incluido en Windows 10+)
// escribe "app/styles.css" como corresponde.
if (existsSync(ZIP)) throw new Error(`Ya existe ${ZIP}: no se sobrescribe`);
try {
  execFileSync('tar', ['-a', '-c', '-f', ZIP, '-C', OUT, 'index.html', 'app', 'data'], { stdio: 'pipe' });
} catch (err) {
  throw new Error(`No se pudo crear el zip con tar: ${err.message}`);
}

// verificación: ninguna entrada del zip puede llevar barra invertida ni quedar
// fuera de la raíz (index.html debe estar en el nivel superior)
const salida = execFileSync(
  'powershell',
  [
    '-NoProfile',
    '-Command',
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ` +
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; ` +
      `$z=[System.IO.Compression.ZipFile]::OpenRead('${ZIP}'); ` +
      `$n=$z.Entries | ForEach-Object { $_.FullName }; $z.Dispose(); $n -join [char]10`,
  ],
  { encoding: 'utf8' }
);
const entradas = salida.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const malas = entradas.filter((e) => e.includes('\\'));
if (malas.length) throw new Error(`zip con separadores rotos: ${malas.slice(0, 3).join(', ')}`);
if (!entradas.includes('index.html')) throw new Error('el zip no tiene index.html en la raíz');
if (!entradas.some((e) => e.startsWith('app/') || e === 'app/')) throw new Error('el zip no incluye app/');
if (!entradas.some((e) => e.startsWith('data/'))) throw new Error('el zip no incluye data/');

console.log(`carpeta: ${OUT}  (${totalMb(OUT)} MB)`);
if (existsSync(ZIP)) console.log(`zip:     ${ZIP}  (${mb(statSync(ZIP).size)} MB)`);
console.log('Publicar: arrastrar la CARPETA (o el zip) a https://app.netlify.com/drop');
