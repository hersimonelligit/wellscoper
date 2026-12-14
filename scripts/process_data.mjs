/**
 * process_data.mjs
 * Convierte los datos crudos (shapefiles + CSV de producción) en los
 * archivos que consume la app (GeoJSON + JSON de producción).
 *
 * Entrada (nada de esto se modifica):
 *   - lo más reciente de `data/descargas/<sello>/` (npm run update, ver manifest.json)
 *   - y, para lo que no se haya descargado, los archivos históricos de la raíz:
 *       shapefile-de-pozos.zip
 *       produccin-hidrocarburos-yacimientos.zip
 *       produccin-de-pozos-de-gas-y-petrleo-AAAA.csv   (todos los años disponibles)
 *
 * Salida   data/processed/   (antes de escribir, la versión anterior se copia
 *                             a data/archivo/processed-<sello>/)
 *   pozos-mapa.json        todos los pozos, columnar con diccionarios (mapa + filtros)
 *   pozos/b<NNN>.json      detalle por pozo, partido por rango de idpozo (1.000 ids
 *                          por archivo): atributos Cap. IV, fractura (Adjunto IV) e
 *                          historia mensual completa. Se baja solo al abrir un pozo.
 *   yacimientos.geojson    polígonos de yacimientos simplificados
 *   concesiones.geojson    polígonos de concesiones de explotación simplificados
 *   production-<anio>.json producción mensual de un año, indexada por idpozo
 *   precios.json           precios de referencia (gas; petróleo si está disponible)
 *   meta.json              conteos, años, corte de datos, fuentes y lista de archivos
 *
 * Ningún archivo publicado puede superar MAX_MB (el pipeline falla si pasa).
 *
 * Uso: npm run process
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseShp, parseDbf } from 'shpjs';
import { construirDensidad } from './lib/densidad.mjs';
import { sello, respaldar } from './lib/seguro.mjs';
import { ultimasDescargas } from './lib/fuentes.mjs';
import { splitCsvLine } from './lib/csv.mjs';
import { leerFractura } from './lib/fractura.mjs';
import { leerPrecioGas, cuencaPrecioGas } from './lib/precios.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const OUT = path.join(ROOT, 'data', 'processed');
mkdirSync(RAW, { recursive: true });
mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log('•', ...a);
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
/** Fecha → 'AAAA-MM-DD'. Los Date del dbf viejo son medianoche de Argentina (03:00Z). */
const dateOnly = (v) => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  return typeof v === 'string' && v.length >= 10 ? v.slice(0, 10) : v ?? null;
};

const MAX_MB = 25;
const POZOS_POR_ARCHIVO = 1000;
const bucketDe = (id) => `b${String(Math.floor(Number(id) / POZOS_POR_ARCHIVO)).padStart(3, '0')}`;

/* ------------------------------------------------------------------ */
/* 0. Fuentes: descarga más reciente o archivo histórico de la raíz    */
/* ------------------------------------------------------------------ */
const DESCARGAS = ultimasDescargas(ROOT);
const FUENTES_USADAS = [];

/** Devuelve la ruta a usar para `clave` (descarga) o `raiz` (archivo histórico). */
function fuente(clave, raiz, descripcion, { opcional = false } = {}) {
  const d = DESCARGAS[clave];
  if (d) {
    FUENTES_USADAS.push({ clave, descripcion, origen: 'descarga', archivo: d.archivo, url: d.url, recurso_modificado: d.recurso_modificado, sha256: d.sha256, dataset: d.dataset });
    return d.ruta;
  }
  if (raiz && existsSync(path.join(ROOT, raiz))) {
    FUENTES_USADAS.push({ clave, descripcion, origen: 'raíz del proyecto', archivo: raiz });
    return path.join(ROOT, raiz);
  }
  if (opcional) return null;
  throw new Error(`No hay fuente para ${descripcion} (${clave})`);
}

/** Carpeta de extracción: una por zip (por hash si viene de una descarga). */
function dirExtraccion(clave, legado) {
  const d = DESCARGAS[clave];
  return d ? path.join(RAW, `${clave}-${String(d.sha256).slice(0, 10)}`) : path.join(RAW, legado);
}

/** Series de inyección del CSV: se guardan solo cuando tienen datos. */
const INY_COLS = ['iny_agua', 'iny_gas', 'iny_co2', 'iny_otro'];

/* ------------------------------------------------------------------ */
/* 1. Descomprimir los shapefiles                                      */
/* ------------------------------------------------------------------ */
function extractZip(zip, destDir) {
  if (!existsSync(zip)) throw new Error(`No se encontró ${zip}`);
  mkdirSync(destDir, { recursive: true });
  if (readdirSync(destDir).length > 0) return destDir; // ya extraído
  // Expand-Archive de PowerShell maneja los nombres con acentos del zip
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${destDir}' -Force`],
    { stdio: 'inherit' }
  );
  return destDir;
}

function findFile(dir, ext) {
  // busca también en subcarpetas (algunos zips traen los archivos dentro de una)
  const todos = readdirSync(dir, { recursive: true }).map(String);
  const hit = todos.find((f) => f.toLowerCase().endsWith(ext));
  if (!hit) throw new Error(`No se encontró *${ext} en ${dir}`);
  return path.join(dir, hit);
}

function readShapefile(dir) {
  const shp = parseShp(readFileSync(findFile(dir, '.shp')), readFileSync(findFile(dir, '.prj'), 'utf8'));
  // codificación de texto según el .cpg (los zips viejos son UTF-8; los nuevos, ISO-8859-1)
  let cpg = 'utf8';
  try {
    cpg = readFileSync(findFile(dir, '.cpg'), 'utf8').trim() || 'utf8';
  } catch {
    /* sin .cpg: UTF-8 */
  }
  const dbf = parseDbf(readFileSync(findFile(dir, '.dbf')), cpg);
  if (shp.length !== dbf.length) throw new Error(`shp/dbf desalineados: ${shp.length} vs ${dbf.length}`);
  // los shapefiles viejos traen campos en MAYÚSCULA y los nuevos en minúscula:
  // se normalizan a minúscula. El campo `geojson` (geometría duplicada como
  // texto, en los zips nuevos) se descarta.
  return shp.map((geometry, i) => {
    const properties = {};
    for (const [k, v] of Object.entries(dbf[i])) if (k.toLowerCase() !== 'geojson') properties[k.toLowerCase()] = v;
    return { geometry, properties };
  });
}

/* ------------------------------------------------------------------ */
/* 2. Pozos -> pozos-mapa.json (columnar) + atributos para el detalle  */
/* ------------------------------------------------------------------ */
/** Campos del shapefile que necesita el mapa, los filtros y el panel de Análisis. */
const WELL_FIELDS = [
  ['sigla', 'sigla'],
  ['empresa', 'emp'],
  ['area', 'area'],
  ['yacimiento', 'yac'],
  ['formacion', 'form'],
  ['cuenca', 'cua'],
  ['provincia', 'prov'],
  ['profundida', 'prof'],
  ['tipo_pozo', 'tipo'],
  ['tipo_extra', 'ext'],
  ['tipo_estad', 'est'],
  ['clasificac', 'cls'],
];
/** Campos extra del shapefile que solo se muestran en la ficha (van al detalle). */
const WELL_DETAIL_FIELDS = [
  ['cota', 'cota'],
  ['subclasifi', 'subcls'],
  ['tipo_recur', 'tipo_recurso'],
  ['sub_tipo_r', 'sub_tipo_recurso'],
  ['gasplus', 'gasplus'],
];

/** Campos de texto que se guardan como índice a un diccionario (se repiten mucho). */
const DICCIONARIO = ['emp', 'area', 'yac', 'form', 'cua', 'prov', 'prof', 'tipo', 'ext', 'est', 'cls', 'ini'];

function buildWells() {
  const zip = fuente('pozos-shp', 'shapefile-de-pozos.zip', 'Shapefile de pozos');
  const dir = extractZip(zip, dirExtraccion('pozos-shp', 'pozos'));
  const records = readShapefile(dir);
  log(`pozos leídos: ${records.length}`);

  const features = [];
  const detalleShp = new Map(); // id -> campos extra del shapefile
  for (const { geometry, properties } of records) {
    if (!geometry || geometry.type !== 'Point') continue;
    const p = {};
    p.id = properties.identifica; // = idpozo en el CSV de producción
    for (const [src, dst] of WELL_FIELDS) p[dst] = properties[src] ?? null;
    p.ini = dateOnly(properties.fecha_inic);
    const extra = {};
    for (const [src, dst] of WELL_DETAIL_FIELDS) if (properties[src] != null && properties[src] !== '') extra[dst] = properties[src];
    detalleShp.set(String(p.id), extra);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [round(geometry.coordinates[0], 5), round(geometry.coordinates[1], 5)] },
      properties: p,
    });
  }

  // formato columnar: un arreglo por campo; los textos repetidos van a un
  // diccionario y se guardan como índice (-1 = sin dato). La app lo
  // reconstruye en features idénticos a los del viejo wells.geojson.
  const col = { id: [], x: [], y: [], sigla: [] };
  const dic = {};
  const idx = {};
  for (const k of DICCIONARIO) {
    col[k] = [];
    dic[k] = [];
    idx[k] = new Map();
  }
  for (const f of features) {
    const p = f.properties;
    col.id.push(p.id);
    col.x.push(f.geometry.coordinates[0]);
    col.y.push(f.geometry.coordinates[1]);
    col.sigla.push(p.sigla);
    for (const k of DICCIONARIO) {
      const v = p[k];
      if (v === null || v === undefined || v === '') {
        col[k].push(-1);
        continue;
      }
      let i = idx[k].get(v);
      if (i === undefined) {
        i = dic[k].length;
        dic[k].push(v);
        idx[k].set(v, i);
      }
      col[k].push(i);
    }
  }
  const dest = path.join(OUT, 'pozos-mapa.json');
  writeFileSync(dest, JSON.stringify({ version: 1, n: features.length, columnas: col, diccionarios: dic }));
  log(`pozos-mapa.json: ${features.length} pozos, ${mb(dest)} MB`);
  return { features, detalleShp };
}

/* ------------------------------------------------------------------ */
/* 2b. Concesiones de explotación -> concesiones.geojson               */
/* ------------------------------------------------------------------ */
function buildConcesiones() {
  const zip = fuente('concesiones-shp', null, 'Polígonos de concesiones de explotación', { opcional: true });
  if (!zip) {
    log('concesiones: sin fuente (se omite)');
    return null;
  }
  const records = readShapefile(extractZip(zip, dirExtraccion('concesiones-shp', 'concesiones')));
  const features = [];
  for (const { geometry, properties } of records) {
    if (!geometry) continue;
    let geom = geometry;
    if (geom.type === 'Polygon') geom = { type: 'MultiPolygon', coordinates: [geom.coordinates] };
    if (geom.type !== 'MultiPolygon') continue;
    const areaKm2 = areaGeodesicaKM2(geom.coordinates);
    geom = {
      type: 'MultiPolygon',
      coordinates: geom.coordinates.map((poly) => simplifyPolygon(poly, 0.0004)).map((poly) =>
        poly.map((ring) => ring.map(([x, y]) => [round(x, 5), round(y, 5)]))
      ),
    };
    features.push({
      type: 'Feature',
      geometry: geom,
      properties: {
        id: properties.codigo_de_ ?? null, // = idareapermisoconcesion del CSV de producción
        nombre: properties.nombre_de_ ?? null,
        operadora: properties.empresa_op ?? null,
        informante: properties.empresa_in ?? null,
        area_km2: round(areaKm2, 2),
        provisoria: /provisoria/i.test(properties.comentario || '') || undefined,
      },
    });
  }
  const dest = path.join(OUT, 'concesiones.geojson');
  writeFileSync(dest, JSON.stringify({ type: 'FeatureCollection', features }));
  log(`concesiones.geojson: ${features.length} polígonos, ${mb(dest)} MB`);
  return features.length;
}

/* ------------------------------------------------------------------ */
/* 3. Yacimientos -> yacimientos.geojson (simplificado)                */
/* ------------------------------------------------------------------ */
function simplifyRing(ring, tol) {
  // Douglas-Peucker adaptado a anillos cerrados (primer punto == último):
  // el segmento base p0→pN sería degenerado, así que usamos como segunda
  // ancla el punto más alejado de p0 y dividimos el anillo en dos tramos.
  if (ring.length <= 4) return ring;
  const n = ring.length;
  let far = 1;
  let farD = -1;
  for (let i = 1; i < n - 1; i++) {
    const d = dist2(ring[0], ring[i]);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  if (far === 1) return ring;

  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  keep[far] = 1;
  const stack = [
    [0, far],
    [far, n - 1],
  ];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const dx = bx - ax;
    const dy = by - ay;
    const den = Math.hypot(dx, dy) || 1;
    let max = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i][0] - ax) * dy - (ring[i][1] - ay) * dx) / den;
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[i]);
  return out;
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

function simplifyPolygon(coords, tol) {
  return coords.map((ring) => {
    const simplified = simplifyRing(ring, tol);
    if (simplified[0] !== simplified[simplified.length - 1]) simplified.push(simplified[0]);
    return simplified;
  });
}

/* ---- geodesia esférica: áreas y punto-en-polígono (sin dependencias) ---- */
const RAD = (d) => (d * Math.PI) / 180;
const R_TERRA = 6371.0088; // km, radio medio

/** Área de un anillo cerrado (lon/lat en grados) por exceso esférico. */
function anilloAreaKM2(ring) {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const l1 = RAD(ring[i][0]);
    const p1 = RAD(ring[i][1]);
    const l2 = RAD(ring[i + 1][0]);
    const p2 = RAD(ring[i + 1][1]);
    s += (l2 - l1) * (2 + Math.sin(p1) + Math.sin(p2));
  }
  return Math.abs((s * R_TERRA * R_TERRA) / 2);
}

/** Área de un MultiPolygon (resta los huecos). */
function areaGeodesicaKM2(coordinates) {
  let total = 0;
  for (const poly of coordinates) {
    if (!poly.length) continue;
    total += anilloAreaKM2(poly[0]);
    for (let h = 1; h < poly.length; h++) total -= anilloAreaKM2(poly[h]);
  }
  return Math.max(0, total);
}

function dentroDeRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function enAlgunPoligono(coordinates, x, y) {
  for (const poly of coordinates) {
    if (!poly.length || !dentroDeRing(poly[0], x, y)) continue;
    let enHoyo = false;
    for (let h = 1; h < poly.length; h++) if (dentroDeRing(poly[h], x, y)) { enHoyo = true; break; }
    if (!enHoyo) return true;
  }
  return false;
}

/**
 * Provincia del polígono = mayoría de provincias de los pozos caídos dentro
 * (join geográfico real; si no hay pozos, queda sin dato).
 */
function provinciaDelPoligono(coordinates, px, py, pp) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of coordinates) for (const ring of poly) for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const conteo = new Map();
  for (let i = 0; i < px.length; i++) {
    const x = px[i];
    const y = py[i];
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    const prov = pp[i];
    if (!prov) continue;
    if (enAlgunPoligono(coordinates, x, y)) conteo.set(prov, (conteo.get(prov) || 0) + 1);
  }
  let mejor = null;
  let n = 0;
  for (const [prov, c] of conteo) if (c > n) { n = c; mejor = prov; }
  return mejor;
}

function buildYacimientos(wells) {
  const zip = fuente('yacimientos-shp', 'produccin-hidrocarburos-yacimientos.zip', 'Polígonos de yacimientos');
  const dir = extractZip(zip, dirExtraccion('yacimientos-shp', 'yacimientos'));
  const records = readShapefile(dir);
  const TOL = 0.0004; // ~40 m
  const features = [];
  let vertices = 0;
  let conProv = 0;
  let areaTotal = 0;

  // pozos en arreglos planos para el join provincia↔polígono
  const px = [], py = [], pp = [];
  for (const f of wells) {
    px.push(f.geometry.coordinates[0]);
    py.push(f.geometry.coordinates[1]);
    pp.push(f.properties.prov || null);
  }

  for (const { geometry, properties } of records) {
    if (!geometry) continue;
    let geom = geometry;
    if (geom.type === 'Polygon') geom = { type: 'MultiPolygon', coordinates: [geom.coordinates] };
    if (geom.type !== 'MultiPolygon') continue;

    // métricas sobre la geometría ORIGINAL (antes de simplificar)
    const areaKm2 = areaGeodesicaKM2(geom.coordinates);
    const prov = provinciaDelPoligono(geom.coordinates, px, py, pp);
    if (prov) conProv++;
    areaTotal += areaKm2;

    geom = {
      type: 'MultiPolygon',
      coordinates: geom.coordinates.map((poly) => simplifyPolygon(poly, TOL)).map((poly) =>
        poly.map((ring) => ring.map(([x, y]) => [round(x, 5), round(y, 5)]))
      ),
    };
    geom.coordinates.forEach((poly) => poly.forEach((ring) => (vertices += ring.length)));
    features.push({
      type: 'Feature',
      geometry: geom,
      properties: {
        id: properties.idya, // = idareayacimiento del CSV de producción
        nombre: properties.areayacimi,
        informante: properties.empresa_in,
        operadora: properties.empresa_op,
        area_km2: round(areaKm2, 2),
        prov,
      },
    });
  }
  writeFileSync(path.join(OUT, 'yacimientos.geojson'), JSON.stringify({ type: 'FeatureCollection', features }));
  log(
    `yacimientos.geojson: ${features.length} polígonos, ${vertices} vértices, ` +
      `${mb(path.join(OUT, 'yacimientos.geojson'))} MB`
  );
  log(
    `áreas: ${areaTotal.toFixed(0)} km² en total, ${conProv}/${features.length} polígonos con provincia asignada`
  );
  return features.length;
}

/* ------------------------------------------------------------------ */
/* 4. Producción -> production-<anio>.json (un archivo por año)        */
/* ------------------------------------------------------------------ */
/**
 * CSV de producción, uno por año: el descargado más reciente (`produccion-AAAA`
 * en los manifiestos) o, si no hay, el histórico de la raíz
 * (`produccin-de-pozos-de-gas-y-petrleo-AAAA.csv`).
 * @returns {{anio: string, ruta: string}[]}
 */
function productionFiles() {
  const porAnio = new Map();
  for (const f of readdirSync(ROOT)) {
    const m = /^produccin-de-pozos-de-gas-y-petrleo-(\d{4})\.csv$/i.exec(f);
    if (m) porAnio.set(m[1], f);
  }
  for (const clave of Object.keys(DESCARGAS)) {
    const m = /^produccion-(\d{4})$/.exec(clave);
    if (m) porAnio.set(m[1], null);
  }
  return [...porAnio.keys()].sort().map((anio) => ({
    anio,
    ruta: fuente(`produccion-${anio}`, porAnio.get(anio), `Producción por pozo (Capítulo IV) ${anio}`),
  }));
}

/** Columnas del CSV que describen al pozo (se guarda la del último mes informado). */
const CAP_IV_ATRIBUTOS = [
  'empresa', 'sigla', 'formprod', 'formacion', 'profundidad', 'tipo_de_recurso', 'sub_tipo_recurso',
  'idareapermisoconcesion', 'areapermisoconcesion', 'idareayacimiento', 'areayacimiento',
  'cuenca', 'provincia', 'tipopozo', 'tipoestado', 'tipoextraccion', 'proyecto',
  'clasificacion', 'subclasificacion',
];

async function buildProduction() {
  const files = productionFiles();
  if (!files.length) throw new Error('No se encontraron CSV de producción (produccin-de-pozos-de-gas-y-petrleo-AAAA.csv)');

  const prod = {}; // anio -> { idpozo: { pet:[12], gas:[12], agua:[12], iny_*?: [12] } }
  const idsPorAnio = {}; // anio -> Set de pozos (para el conteo de meta)
  const filasPorMes = new Map(); // "YYYY-MM" -> filas reportadas (para el corte de datos)
  const years = new Set();
  let rows = 0;
  const atributos = new Map(); // idpozo -> { t: AAAAMM, ...CAP_IV_ATRIBUTOS } del último mes informado
  const grupos = { yacimiento: new Map(), formacion: new Map() }; // clave -> Map(mes -> acumulados)

  for (const { anio: anioArchivo, ruta: file } of files) {
    const name = `${anioArchivo}: ${path.relative(ROOT, file)}`;
    const t0 = Date.now();
    const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    let header = null;
    const col = {};
    let filas = 0;

    for await (const line of rl) {
      if (!header) {
        header = line.replace(/^\uFEFF/, '').split(',');
        header.forEach((h, i) => (col[h.trim()] = i));
        for (const k of ['idpozo', 'anio', 'mes', 'prod_pet', 'prod_gas', 'prod_agua']) {
          if (col[k] === undefined) throw new Error(`Falta la columna ${k} en ${name}`);
        }
        continue;
      }
      const f = splitCsvLine(line);
      rows++;
      filas++;
      const id = f[col.idpozo];
      const anio = f[col.anio];
      const mes = Number(f[col.mes]) - 1;
      // conteo de reportes por mes (antes de descartar filas sin movimiento)
      if (mes >= 0 && mes < 12 && anio) {
        const k = `${anio}-${String(mes + 1).padStart(2, '0')}`;
        filasPorMes.set(k, (filasPorMes.get(k) || 0) + 1);
      }
      // atributos declarados del pozo: se conserva la fila más reciente
      const t = Number(anio) * 100 + mes + 1;
      const previo = atributos.get(id);
      if (!previo || t >= previo.t) {
        const a = { t };
        for (const k of CAP_IV_ATRIBUTOS) {
          const v = col[k] !== undefined ? f[col[k]]?.trim() : '';
          if (v) a[k] = v;
        }
        atributos.set(id, a);
      }
      const pet = num(f[col.prod_pet]);
      const gas = num(f[col.prod_gas]);
      const agua = num(f[col.prod_agua]);
      const iny = INY_COLS.map((k) => (col[k] !== undefined ? num(f[col[k]]) : 0));
      if (pet === 0 && gas === 0 && agua === 0 && iny.every((v) => v === 0)) continue; // sin movimientos

      // acumulados por yacimiento y por formación (para el "promedio por pozo")
      if (mes >= 0 && mes < 12 && (pet > 0 || gas > 0)) {
        const k = `${anio}-${String(mes + 1).padStart(2, '0')}`;
        const claves = {
          yacimiento: col.idareayacimiento !== undefined ? f[col.idareayacimiento]?.trim() : '',
          formacion: col.formacion !== undefined ? f[col.formacion]?.trim().toLowerCase() : '',
        };
        for (const [tipo, clave] of Object.entries(claves)) {
          if (!clave) continue;
          let g = grupos[tipo].get(clave);
          if (!g) grupos[tipo].set(clave, (g = { nombre: tipo === 'yacimiento' ? f[col.areayacimiento]?.trim() : clave, meses: new Map() }));
          let a = g.meses.get(k);
          if (!a) g.meses.set(k, (a = [0, 0, 0, 0]));
          a[0] += pet;
          a[1] += gas;
          if (pet > 0) a[2]++;
          if (gas > 0) a[3]++;
        }
      }

      years.add(anio);
      let porId = prod[anio];
      if (!porId) porId = prod[anio] = {};
      let serie = porId[id];
      if (!serie) {
        serie = porId[id] = { pet: [], gas: [], agua: [] };
        serie.pet.length = serie.gas.length = serie.agua.length = 12;
        serie.pet.fill(0);
        serie.gas.fill(0);
        serie.agua.fill(0);
        let ids = idsPorAnio[anio];
        if (!ids) ids = idsPorAnio[anio] = new Set();
        ids.add(id);
      }
      if (mes >= 0 && mes < 12) {
        serie.pet[mes] = round(serie.pet[mes] + pet, 2);
        serie.gas[mes] = round(serie.gas[mes] + gas, 2);
        serie.agua[mes] = round(serie.agua[mes] + agua, 2);
        for (let j = 0; j < INY_COLS.length; j++) {
          const v = iny[j];
          if (v === 0) continue;
          const clave = INY_COLS[j];
          let arr = serie[clave];
          if (!arr) arr = serie[clave] = Array(12).fill(0);
          arr[mes] = round(arr[mes] + v, 2);
        }
      }
    }
    rl.close();
    log(`${name}: ${filas.toLocaleString('es-AR')} filas en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }

  // --- un archivo por año: la app solo baja el que necesita ---
  const anios = [...years].sort();
  const todosLosIds = new Set();
  let wellsTotal = 0;
  for (const anio of anios) {
    const data = prod[anio] || {};
    const dest = path.join(OUT, `production-${anio}.json`);
    writeFileSync(dest, JSON.stringify(data));
    for (const id of Object.keys(data)) todosLosIds.add(id);
    wellsTotal += Object.keys(data).length;
    log(`production-${anio}.json: ${Object.keys(data).length.toLocaleString('es-AR')} pozos, ${mb(dest)} MB`);
  }
  log(`production total: ${rows.toLocaleString('es-AR')} filas, ${anios.length} años, ${wellsTotal.toLocaleString('es-AR')} series pozo-año`);

  // Último mes completo: el último (cronológicamente) con ≥90 % de las filas del
  // máximo de los últimos 24 meses. Detecta la cola de reportes parciales del
  // extracto (p. ej. sep-2026 con solo 16 reportes) que no debe usarse ni en
  // gráficos ni en el ajuste de proyecciones.
  let corteMensual = null;
  if (filasPorMes.size) {
    const claves = [...filasPorMes.keys()].sort();
    const ref = Math.max(...claves.slice(-24).map((k) => filasPorMes.get(k)));
    for (let i = claves.length - 1; i >= 0; i--) {
      if (filasPorMes.get(claves[i]) >= ref * 0.9) {
        corteMensual = claves[i];
        break;
      }
    }
  }
  log(`corte de datos (último mes completo): ${corteMensual || 'no determinado'}`);

  return { rows, wells: todosLosIds.size, years: anios, anios, corteMensual, prod, atributos, grupos };
}

const num = (v) => {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const mb = (f) => (statSync(f).size / 1024 / 1024).toFixed(1);

/* ------------------------------------------------------------------ */
/* 5. Historia mensual continua por pozo (todos los años)              */
/* ------------------------------------------------------------------ */
/**
 * Une los años en una sola serie por pozo, desde el primer hasta el último mes
 * con movimiento: { desde: 'AAAA-MM', pet:[], gas:[], agua:[], iny_*?: [] }.
 * Los meses intermedios sin reporte quedan en 0 (el CSV los omite o los
 * declara "sin movimientos").
 */
function historias(prod, anios) {
  const anio0 = Number(anios[0]);
  const porPozo = new Map(); // id -> { [variable]: Map(indiceMes -> valor) , min, max }
  for (const anio of anios) {
    const base = (Number(anio) - anio0) * 12;
    for (const [id, serie] of Object.entries(prod[anio] || {})) {
      let h = porPozo.get(id);
      if (!h) porPozo.set(id, (h = { vars: {}, min: Infinity, max: -Infinity }));
      for (const [k, arr] of Object.entries(serie)) {
        for (let m = 0; m < 12; m++) {
          const v = arr[m];
          if (!v) continue;
          const i = base + m;
          (h.vars[k] ||= new Map()).set(i, v);
          if (i < h.min) h.min = i;
          if (i > h.max) h.max = i;
        }
      }
    }
  }
  const out = new Map();
  for (const [id, h] of porPozo) {
    if (!Number.isFinite(h.min)) continue;
    const largo = h.max - h.min + 1;
    const a = anio0 + Math.floor(h.min / 12);
    const m = (h.min % 12) + 1;
    const r = { desde: `${a}-${String(m).padStart(2, '0')}` };
    for (const k of ['pet', 'gas', 'agua', ...INY_COLS]) {
      const vals = h.vars[k];
      if (!vals && !['pet', 'gas', 'agua'].includes(k)) continue;
      const arr = new Array(largo).fill(0);
      if (vals) for (const [i, v] of vals) arr[i - h.min] = v;
      r[k] = arr;
    }
    out.set(id, r);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 6. Detalle por pozo -> pozos/b<NNN>.json                            */
/* ------------------------------------------------------------------ */
function buildDetalle({ features, detalleShp }, production, fractura) {
  const dirPozos = path.join(OUT, 'pozos');
  mkdirSync(dirPozos, { recursive: true });
  const hist = historias(production.prod, production.years);
  const propsPorId = new Map(features.map((f) => [String(f.properties.id), f.properties]));

  const ids = new Set([...propsPorId.keys(), ...production.atributos.keys(), ...hist.keys(), ...(fractura?.porPozo.keys() || [])]);
  const grupos = new Map();
  let conFractura = 0;
  for (const id of ids) {
    if (!/^\d+$/.test(id)) continue;
    const p = propsPorId.get(id);
    const capIV = production.atributos.get(id);
    let capIVlimpio = null;
    if (capIV) {
      const { t, ...resto } = capIV;
      capIVlimpio = { ...resto, ultimoMes: `${String(t).slice(0, 4)}-${String(t).slice(4)}` };
    }
    const frac = fractura ? fractura.porPozo.get(id) || null : undefined;
    if (frac) conFractura++;
    const cuenca = p?.cua ?? capIV?.cuenca;
    const prov = p?.prov ?? capIV?.provincia;
    const e = {
      enMapa: !!p,
      shp: detalleShp.get(id) || null,
      capIV: capIVlimpio,
      // null = el dataset de fractura se procesó y el pozo NO figura (sin datos publicados);
      // ausente = no se pudo procesar el dataset
      ...(frac !== undefined ? { fractura: frac } : {}),
      prod: hist.get(id) || null,
      precioGas: cuencaPrecioGas(cuenca, prov),
    };
    const b = bucketDe(id);
    if (!grupos.has(b)) grupos.set(b, {});
    grupos.get(b)[id] = e;
  }
  const archivos = [];
  let maxBytes = 0;
  for (const [b, datos] of [...grupos].sort()) {
    const dest = path.join(dirPozos, `${b}.json`);
    writeFileSync(dest, JSON.stringify(datos));
    maxBytes = Math.max(maxBytes, statSync(dest).size);
    archivos.push(`pozos/${b}.json`);
  }
  log(
    `detalle: ${ids.size.toLocaleString('es-AR')} pozos en ${archivos.length} archivos ` +
      `(máx. ${(maxBytes / 1024 / 1024).toFixed(1)} MB), ${conFractura.toLocaleString('es-AR')} con fractura`
  );
  return { archivos, pozos: ids.size, conFractura, historias: hist.size };
}

/* ------------------------------------------------------------------ */
/* 6b. Promedios por pozo de cada yacimiento y formación               */
/* ------------------------------------------------------------------ */
/**
 * promedios-yacimiento.json / promedios-formacion.json:
 *   { meses: ['AAAA-MM', …], grupos: { clave: { nombre, pet:[], gas:[], nPet:[], nGas:[] } } }
 * pet[i] = petróleo total del grupo en el mes i ÷ pozos con petróleo > 0 ese mes
 * (m³/mes por pozo productivo); ídem gas. null si ningún pozo produjo.
 * Clave del yacimiento: idareayacimiento (= id de yacimientos.geojson);
 * de la formación: el nombre declarado en el CSV, en minúscula.
 */
function buildPromedios(production) {
  const anio0 = Number(production.years[0]);
  const ultimo = production.corteMensual || `${production.years.at(-1)}-12`;
  const [ua, um] = ultimo.split('-').map(Number);
  const meses = [];
  for (let a = anio0, m = 1; a < ua || (a === ua && m <= um); m === 12 ? (a++, (m = 1)) : m++) {
    meses.push(`${a}-${String(m).padStart(2, '0')}`);
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  const archivos = [];
  for (const [tipo, mapa] of Object.entries(production.grupos)) {
    const grupos = {};
    for (const [clave, g] of mapa) {
      const pet = [], gas = [], nPet = [], nGas = [];
      for (const k of meses) {
        const a = g.meses.get(k);
        pet.push(a && a[2] ? r1(a[0] / a[2]) : null);
        gas.push(a && a[3] ? r1(a[1] / a[3]) : null);
        nPet.push(a ? a[2] : 0);
        nGas.push(a ? a[3] : 0);
      }
      grupos[clave] = { nombre: g.nombre || clave, pet, gas, nPet, nGas };
    }
    const nombre = `promedios-${tipo}.json`;
    writeFileSync(path.join(OUT, nombre), JSON.stringify({ meses, grupos }));
    log(`${nombre}: ${mapa.size} grupos, ${mb(path.join(OUT, nombre))} MB`);
    archivos.push(nombre);
  }
  return archivos;
}

/* ------------------------------------------------------------------ */
/* 7. Precios de referencia -> precios.json                            */
/* ------------------------------------------------------------------ */
function buildPrecios() {
  const precios = { generado: new Date().toISOString() };
  const rutaGas = fuente('precio-gas', null, 'Precios de gas natural', { opcional: true });
  if (rutaGas) {
    const d = DESCARGAS['precio-gas'];
    precios.gas = leerPrecioGas(rutaGas, {
      nombre: 'Secretaría de Energía — Precios de Gas Natural',
      dataset: 'https://datos.energia.gob.ar/dataset/precios-de-gas-natural',
      recurso_modificado: d?.recurso_modificado ?? null,
    });
    log(`precios de gas: ${Object.keys(precios.gas.serie).length} cuencas, ${precios.gas.desde} → ${precios.gas.hasta}`);
  } else {
    precios.gas = { disponible: false, motivo: 'No se descargó el dataset de precios de gas natural (npm run update).' };
    log('precios de gas: sin fuente');
  }
  // Petróleo: Regalias_CRUDO.zip. Mientras no se haya podido descargar y validar
  // su formato, no se publica ningún precio de petróleo.
  const regalias = DESCARGAS['regalias-crudo'];
  precios.petroleo = {
    disponible: false,
    motivo: regalias
      ? 'Regalias_CRUDO.zip descargado pero su formato todavía no se procesa en el pipeline.'
      : 'No se pudo descargar el precio de liquidación de regalías de petróleo crudo (www.energia.gob.ar no respondió).',
    fuentePrevista: {
      nombre: 'Secretaría de Energía — Regalías de Petróleo Crudo',
      dataset: 'https://datos.energia.gob.ar/dataset/regalias-de-petroleo-crudo-gas-natural-glp-gasolina-y-de-condensado',
    },
  };
  log(`precios de petróleo: ${precios.petroleo.motivo}`);
  writeFileSync(path.join(OUT, 'precios.json'), JSON.stringify(precios));
  return precios;
}

/* ------------------------------------------------------------------ */
async function main() {
  const t0 = Date.now();
  // nunca se borra nada: antes de regenerar, la versión actual queda respaldada
  const resp = respaldar(OUT, path.join(ROOT, 'data', 'archivo', `processed-${sello()}`));
  if (resp) log(`respaldo de la versión anterior: ${path.relative(ROOT, resp)}`);

  const pozos = buildWells();
  const yacimientos = buildYacimientos(pozos.features);
  const concesiones = buildConcesiones();
  const production = await buildProduction();

  let fractura = null;
  const rutaFrac = fuente('fractura', null, 'Datos de fractura (Adjunto IV)', { opcional: true });
  if (rutaFrac) {
    fractura = leerFractura(rutaFrac);
    log(`fractura: ${fractura.filas.toLocaleString('es-AR')} operaciones, ${fractura.porPozo.size.toLocaleString('es-AR')} pozos`);
  } else log('fractura: sin fuente (npm run update)');

  const detalle = buildDetalle(pozos, production, fractura);
  const precios = buildPrecios();
  const promedios = buildPromedios(production);
  const densidad = construirDensidad(OUT, production.corteMensual);
  log(`densidad de petróleo: ${densidad.niveles.length} curvas de nivel (${densidad.pozos.toLocaleString('es-AR')} pozos)`);

  // archivos que forman el sitio publicado (export y GitHub Pages copian SOLO estos)
  const archivos = [
    'meta.json',
    'pozos-mapa.json',
    'yacimientos.geojson',
    ...(concesiones ? ['concesiones.geojson'] : []),
    'precios.json',
    densidad.archivo,
    ...promedios,
    ...production.years.map((a) => `production-${a}.json`),
    ...detalle.archivos,
  ];

  const meta = {
    generatedAt: new Date().toISOString(),
    datosActualizadosA: production.corteMensual,
    wells: pozos.features.length,
    yacimientos,
    concesiones,
    productionYears: production.years,
    productionWells: production.wells,
    productionRows: production.rows,
    corteMensual: production.corteMensual,
    detalle: { pozosPorArchivo: POZOS_POR_ARCHIVO, pozos: detalle.pozos, conFractura: detalle.conFractura, conHistoria: detalle.historias },
    fracturaDisponible: !!fractura,
    precios: { gas: precios.gas.disponible, petroleo: precios.petroleo.disponible },
    densidad,
    fuentes: FUENTES_USADAS,
    maxMB: MAX_MB,
    archivos,
  };
  writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));

  // control de peso: ningún archivo publicado puede superar MAX_MB
  const pesados = archivos
    .map((a) => ({ a, bytes: statSync(path.join(OUT, a)).size }))
    .filter(({ bytes }) => bytes > MAX_MB * 1024 * 1024);
  const total = archivos.reduce((s, a) => s + statSync(path.join(OUT, a)).size, 0);
  log(`publicables: ${archivos.length} archivos, ${(total / 1024 / 1024).toFixed(1)} MB en total`);
  if (pesados.length) {
    throw new Error(`Archivos por encima de ${MAX_MB} MB: ${pesados.map(({ a, bytes }) => `${a} (${(bytes / 1024 / 1024).toFixed(1)} MB)`).join(', ')}`);
  }
  log(`listo en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
