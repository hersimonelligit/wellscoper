/**
 * update_data.mjs — descarga la versión más reciente de las fuentes oficiales
 * (datos.energia.gob.ar, API CKAN) y corre el pipeline.
 *
 *   npm run update                    año en curso + shapefiles + fractura + precios
 *   npm run update -- --anios=2025,2026
 *   npm run update -- --solo-descargar (no corre process_data)
 *
 * Nunca borra ni pisa nada:
 *   - cada corrida escribe en una carpeta NUEVA `data/descargas/<sello>/`
 *     con un `manifest.json` (URL, fecha del recurso, bytes, sha256);
 *   - si un recurso no cambió desde una descarga anterior (misma URL y misma
 *     fecha de modificación), no se vuelve a bajar: el manifiesto apunta al
 *     archivo existente;
 *   - los CSV y zips crudos de la raíz no se tocan.
 */
import { createWriteStream, existsSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sello, carpetaNueva } from './lib/seguro.mjs';
import { CKAN, CATALOGO, manifiestos } from './lib/fuentes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = (...a) => console.log('•', ...a);

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  })
);
const anios = args.anios ? String(args.anios).split(',').map((s) => s.trim()) : [String(new Date().getFullYear())];

async function ckan(dataset) {
  const r = await fetch(`${CKAN}/package_show?id=${encodeURIComponent(dataset)}`, { redirect: 'follow' });
  if (!r.ok) throw new Error(`CKAN ${dataset}: HTTP ${r.status}`);
  const j = await r.json();
  if (!j.success) throw new Error(`CKAN ${dataset}: respuesta sin éxito`);
  return j.result;
}

/** Busca una descarga previa idéntica (misma URL + misma fecha de recurso). */
function previa(url, modificado) {
  const ms = manifiestos(ROOT).reverse();
  for (const m of ms) {
    for (const e of m.entradas || []) {
      if (e.url === url && e.recurso_modificado === modificado && e.archivo && existsSync(path.join(ROOT, e.archivo))) {
        return e;
      }
    }
  }
  return null;
}

async function descargar(url, destino) {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30 * 60 * 1000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const hash = createHash('sha256');
  let bytes = 0;
  let ultimoLog = Date.now();
  const contar = new Transform({
    transform(chunk, _enc, cb) {
      hash.update(chunk);
      bytes += chunk.length;
      if (Date.now() - ultimoLog > 10000) {
        ultimoLog = Date.now();
        log(`  … ${(bytes / 1024 / 1024).toFixed(0)} MB`);
      }
      cb(null, chunk);
    },
  });
  const parcial = `${destino}.part`;
  await pipeline(Readable.fromWeb(r.body), contar, createWriteStream(parcial));
  renameSync(parcial, destino); // el .part pasa a ser el archivo final (no se borra nada)
  return { bytes, sha256: hash.digest('hex') };
}

async function main() {
  const t0 = Date.now();
  const SELLO = sello();
  const dirRel = path.join('data', 'descargas', SELLO);
  const dir = carpetaNueva(path.join(ROOT, dirRel));
  log(`descargas en ${dirRel}  (años de producción: ${anios.join(', ')})`);

  const entradas = [];
  const faltantes = [];
  const cache = new Map();

  for (const item of CATALOGO) {
    let pkg;
    try {
      if (!cache.has(item.dataset)) cache.set(item.dataset, await ckan(item.dataset));
      pkg = cache.get(item.dataset);
    } catch (err) {
      faltantes.push({ fuente: item.descripcion, motivo: err.message });
      log(`✗ ${item.descripcion}: ${err.message}`);
      continue;
    }
    const elegidos = item.elegir(pkg.resources, { anios });
    if (!elegidos.length) {
      faltantes.push({ fuente: item.descripcion, motivo: 'no se encontró el recurso en el dataset' });
      log(`✗ ${item.descripcion}: recurso no encontrado`);
      continue;
    }
    for (const { clave, recurso, ext } of elegidos) {
      const modificado = recurso.last_modified || recurso.created || null;
      const base = {
        clave,
        titulo: recurso.name.trim(),
        dataset: item.dataset,
        recurso_id: recurso.id,
        url: recurso.url,
        recurso_modificado: modificado,
      };
      const prev = previa(recurso.url, modificado);
      if (prev) {
        entradas.push({ ...base, archivo: prev.archivo, bytes: prev.bytes, sha256: prev.sha256, reutilizado: true });
        log(`= ${clave}: sin cambios desde ${prev.archivo}`);
        continue;
      }
      const nombre = `${clave}${ext}`;
      log(`↓ ${clave}: ${recurso.url}`);
      try {
        const { bytes, sha256 } = await descargar(recurso.url, path.join(dir, nombre));
        entradas.push({ ...base, archivo: path.join(dirRel, nombre).replaceAll('\\', '/'), bytes, sha256, descargado: new Date().toISOString() });
        log(`✓ ${clave}: ${(bytes / 1024 / 1024).toFixed(1)} MB`);
      } catch (err) {
        faltantes.push({ fuente: `${item.descripcion} (${clave})`, motivo: err.cause?.code || err.message });
        log(`✗ ${clave}: ${err.cause?.code || err.message}${item.opcional ? ' (opcional, se sigue)' : ''}`);
      }
    }
  }

  const manifest = { creado: new Date().toISOString(), anios, entradas, faltantes };
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  log(`manifest: ${path.join(dirRel, 'manifest.json')}  (${entradas.length} fuentes, ${faltantes.length} faltantes)`);
  for (const f of faltantes) log(`  falta: ${f.fuente} — ${f.motivo}`);
  log(`descarga lista en ${((Date.now() - t0) / 1000).toFixed(0)} s`);

  if (args['solo-descargar']) return;
  const r = spawnSync(process.execPath, ['--max-old-space-size=8192', path.join(ROOT, 'scripts', 'process_data.mjs')], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
