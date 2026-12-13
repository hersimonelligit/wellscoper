/**
 * build_pages.mjs — arma el sitio estático para GitHub Pages.
 *
 *   node scripts/build_pages.mjs            → deploy/pages-<fecha>/ (carpeta nueva)
 *   node scripts/build_pages.mjs _site      → _site/ (lo usa el workflow de Actions)
 *
 * No descarga ni procesa datos: publica lo que ya está en data/processed
 * (según meta.json). Nunca borra ni sobrescribe: la carpeta destino no debe existir.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sello } from './lib/seguro.mjs';
import { armarSitio } from './lib/sitio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destino = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'deploy', `pages-${sello()}`);

const r = armarSitio(ROOT, destino);
console.log(`sitio: ${destino}`);
console.log(`${r.archivos} archivos · ${r.totalMB} MB · mayor: ${r.mayor}`);
