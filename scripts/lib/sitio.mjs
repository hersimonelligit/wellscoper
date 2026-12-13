/**
 * sitio.mjs — arma el sitio estático publicable de WellScope.
 *
 * Estructura (igual para GitHub Pages y Netlify):
 *   index.html        copia de app/index.html (rutas relativas: funciona en la
 *                     raíz de un dominio o en una subcarpeta como /wellscoper/)
 *   app/              la app completa (js, styles, vendor, fuentes)
 *   data/processed/   SOLO los archivos que lista meta.json (los restos de
 *                     versiones anteriores que queden en data/processed no se publican)
 *   .nojekyll         GitHub Pages: servir los archivos tal cual, sin Jekyll
 *
 * Nunca borra: `destino` no debe existir (lo crea).
 */
import { cpSync, mkdirSync, copyFileSync, existsSync, statSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { carpetaNueva } from './seguro.mjs';

export const MAX_MB = 25;

export function armarSitio(root, destino) {
  carpetaNueva(destino);
  cpSync(path.join(root, 'app'), path.join(destino, 'app'), { recursive: true, errorOnExist: true });

  const proc = path.join(root, 'data', 'processed');
  const meta = JSON.parse(readFileSync(path.join(proc, 'meta.json'), 'utf8'));
  if (!Array.isArray(meta.archivos)) throw new Error('meta.json sin lista de archivos: correr npm run process');
  for (const a of meta.archivos) {
    const origen = path.join(proc, a);
    if (!existsSync(origen)) throw new Error(`meta.json lista ${a} pero no existe en data/processed`);
    const d = path.join(destino, 'data', 'processed', a);
    mkdirSync(path.dirname(d), { recursive: true });
    copyFileSync(origen, d);
  }
  copyFileSync(path.join(root, 'app', 'index.html'), path.join(destino, 'index.html'));
  writeFileSync(path.join(destino, '.nojekyll'), '');
  return verificarSitio(destino);
}

/** Comprueba archivos mínimos, rutas relativas y tamaños. Devuelve un resumen. */
export function verificarSitio(dir) {
  for (const requerido of [
    'index.html',
    'app/styles.css',
    'app/js/main.js',
    'app/js/data.js',
    'app/vendor/maplibre-gl.css',
    'data/processed/meta.json',
    'data/processed/pozos-mapa.json',
    'data/processed/yacimientos.geojson',
  ]) {
    if (!existsSync(path.join(dir, requerido))) throw new Error(`Falta ${requerido}`);
  }
  const html = readFileSync(path.join(dir, 'index.html'), 'utf8');
  const absolutas = html.match(/(?:href|src)="\/(?!\/)[^"]*"/g);
  if (absolutas) throw new Error(`index.html tiene rutas absolutas (rompen /wellscoper/): ${absolutas.join(', ')}`);

  const archivos = [];
  const recorrer = (d) => {
    for (const e of readdirSync(d)) {
      const f = path.join(d, e);
      const st = statSync(f);
      if (st.isDirectory()) recorrer(f);
      else archivos.push({ ruta: path.relative(dir, f).split(path.sep).join('/'), bytes: st.size });
    }
  };
  recorrer(dir);
  const grandes = archivos.filter((a) => a.bytes > MAX_MB * 1024 * 1024);
  if (grandes.length) throw new Error(`Archivos de más de ${MAX_MB} MB: ${grandes.map((a) => a.ruta).join(', ')}`);
  const total = archivos.reduce((s, a) => s + a.bytes, 0);
  const mayor = archivos.reduce((m, a) => (a.bytes > m.bytes ? a : m), { bytes: 0 });
  return { archivos: archivos.length, totalMB: +(total / 1048576).toFixed(1), mayor: `${mayor.ruta} (${(mayor.bytes / 1048576).toFixed(1)} MB)` };
}
