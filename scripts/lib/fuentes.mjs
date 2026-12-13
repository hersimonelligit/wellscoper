/**
 * fuentes.mjs — catálogo de fuentes oficiales y resolución de "la versión más
 * nueva disponible localmente" de cada una.
 *
 * Las descargas de `npm run update` viven en `data/descargas/<sello>/` junto a
 * un `manifest.json`. Nada se pisa: cada corrida es una carpeta nueva. El
 * pipeline (`process_data.mjs`) toma, para cada clave, la entrada más reciente
 * de todos los manifiestos; si no hay ninguna, cae en los archivos históricos
 * de la raíz del proyecto (que nunca se modifican).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const CKAN = 'https://datos.energia.gob.ar/api/3/action';

/**
 * Qué se descarga. `elegir(recursos)` recibe los recursos CKAN del dataset y
 * devuelve los que corresponden (con su `clave`).
 */
export const CATALOGO = [
  {
    dataset: 'produccion-de-petroleo-y-gas-por-pozo',
    descripcion: 'Producción de petróleo y gas por pozo (Capítulo IV), año en curso',
    elegir: (recursos, { anios }) =>
      anios
        .map((anio) => {
          // variante "normal" (no la de DDJJ abiertas y cerradas), la más reciente.
          // Entre "Petróleo" y el año a veces hay un guion mal codificado (U+0096).
          const re = new RegExp('Producci[oó]n de Pozos de Gas y Petr[oó]leo[^0-9A-Za-z]*' + anio + '\\s*$', 'i');
          const cands = recursos.filter((r) => re.test(r.name.trim()) && !/DDJJ/i.test(r.name));
          const r = masReciente(cands);
          return r && { clave: `produccion-${anio}`, recurso: r, ext: '.csv' };
        })
        .filter(Boolean),
  },
  {
    dataset: 'produccion-de-petroleo-y-gas-por-pozo',
    descripcion: 'Shapefile de pozos',
    elegir: (recursos) => uno('pozos-shp', recursos.filter((r) => /shapefile de pozos/i.test(r.name)), '.zip'),
  },
  {
    dataset: 'produccion-hidrocarburos-yacimientos',
    descripcion: 'Polígonos de yacimientos',
    elegir: (recursos) => uno('yacimientos-shp', recursos.filter((r) => /shp/i.test(r.format)), '.zip'),
  },
  {
    dataset: 'produccion-hidrocarburos-concesiones-de-explotacion',
    descripcion: 'Polígonos de concesiones de explotación',
    elegir: (recursos) => uno('concesiones-shp', recursos.filter((r) => /shp/i.test(r.format)), '.zip'),
  },
  {
    dataset: 'datos-de-fractura-de-pozos-adjunto-iv',
    descripcion: 'Datos de fractura de pozos (Adjunto IV)',
    elegir: (recursos) => uno('fractura', recursos.filter((r) => /csv/i.test(r.format)), '.csv'),
  },
  {
    dataset: 'precios-de-gas-natural',
    descripcion: 'Precios de gas natural (USD/MMBTU, por cuenca)',
    elegir: (recursos) => uno('precio-gas', recursos.filter((r) => /csv/i.test(r.format)), '.csv'),
  },
  {
    dataset: 'regalias-de-petroleo-crudo-gas-natural-glp-gasolina-y-de-condensado',
    descripcion: 'Regalías de petróleo crudo (precio de liquidación)',
    opcional: true,
    elegir: (recursos) => uno('regalias-crudo', recursos.filter((r) => /crudo/i.test(r.name)), '.zip'),
  },
];

function fechaRecurso(r) {
  return String(r.last_modified || r.metadata_modified || r.created || '');
}

function masReciente(cands) {
  return [...cands].sort((a, b) => fechaRecurso(b).localeCompare(fechaRecurso(a)))[0] || null;
}

function uno(clave, cands, ext) {
  const r = masReciente(cands);
  return r ? [{ clave, recurso: r, ext }] : [];
}

/** Todos los manifiestos de data/descargas, del más viejo al más nuevo. */
export function manifiestos(root) {
  const base = path.join(root, 'data', 'descargas');
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((d) => existsSync(path.join(base, d, 'manifest.json')))
    .sort()
    .map((d) => ({ carpeta: d, ...JSON.parse(readFileSync(path.join(base, d, 'manifest.json'), 'utf8')) }));
}

/**
 * Para cada clave, la entrada más reciente (de cualquier manifiesto) cuyo
 * archivo exista. Devuelve { clave: entrada } con `ruta` absoluta.
 */
export function ultimasDescargas(root) {
  const out = {};
  for (const m of manifiestos(root)) {
    for (const e of m.entradas || []) {
      if (!e.archivo) continue;
      const ruta = path.join(root, e.archivo);
      if (existsSync(ruta)) out[e.clave] = { ...e, ruta };
    }
  }
  return out;
}
