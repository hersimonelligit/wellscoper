/**
 * build_densidad.mjs — (re)genera solo las curvas de densidad de petróleo a
 * partir de lo que ya está en data/processed, sin correr todo el pipeline.
 * process_data.mjs hace lo mismo al final de cada corrida.
 *
 * Antes de tocar meta.json lo respalda en data/archivo/meta-<fecha>.json.
 * Uso: node scripts/build_densidad.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sello } from './lib/seguro.mjs';
import { construirDensidad } from './lib/densidad.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROC = path.join(ROOT, 'data', 'processed');
const rutaMeta = path.join(PROC, 'meta.json');
const meta = JSON.parse(readFileSync(rutaMeta, 'utf8'));
const corte = meta.datosActualizadosA || meta.corteMensual;

const destinoArchivo = path.join(PROC, 'densidad-petroleo.geojson');
if (existsSync(destinoArchivo)) {
  // nunca se pierde una versión anterior
  const resp = path.join(ROOT, 'data', 'archivo', `densidad-petroleo-${sello()}.geojson`);
  mkdirSync(path.dirname(resp), { recursive: true });
  copyFileSync(destinoArchivo, resp);
}

const t0 = Date.now();
const info = construirDensidad(PROC, corte);
const mb = statSync(destinoArchivo).size / 1048576;
console.log(`densidad: ${info.pozos.toLocaleString('es-AR')} pozos, ${info.niveles.length} niveles, máx. ${info.maximo.toLocaleString('es-AR')} m³/km², ${mb.toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (mb > (meta.maxMB || 25)) throw new Error('densidad-petroleo.geojson supera el máximo publicable');

const respMeta = path.join(ROOT, 'data', 'archivo', `meta-${sello()}.json`);
mkdirSync(path.dirname(respMeta), { recursive: true });
copyFileSync(rutaMeta, respMeta);
meta.densidad = info;
if (!meta.archivos.includes(info.archivo)) meta.archivos.splice(4, 0, info.archivo);
writeFileSync(rutaMeta, JSON.stringify(meta, null, 2));
console.log(`meta.json actualizado (respaldo: ${path.relative(ROOT, respMeta)})`);
