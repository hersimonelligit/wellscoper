/**
 * process_data.mjs
 * Convierte los datos crudos (shapefiles + CSV de producción) en los
 * archivos que consume la app (GeoJSON + JSON de producción).
 *
 * Entrada  (raíz del proyecto, no se modifica):
 *   shapefile-de-pozos.zip
 *   produccin-hidrocarburos-yacimientos.zip
 *   produccin-de-pozos-de-gas-y-petrleo-AAAA.csv   (todos los años disponibles)
 *
 * Salida   data/processed/
 *   wells.geojson          85.797 puntos de pozos
 *   yacimientos.geojson    879 polígonos simplificados
 *   production-<anio>.json producción mensual de un año, indexada por idpozo
 *   meta.json              conteos y años disponibles
 *
 * Uso: npm run process
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, statSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseShp, parseDbf } from 'shpjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const OUT = path.join(ROOT, 'data', 'processed');
mkdirSync(RAW, { recursive: true });
mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log('•', ...a);
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
const dateOnly = (v) => (typeof v === 'string' && v.length >= 10 ? v.slice(0, 10) : v ?? null);

/** Series de inyección del CSV: se guardan solo cuando tienen datos. */
const INY_COLS = ['iny_agua', 'iny_gas', 'iny_co2', 'iny_otro'];

/* ------------------------------------------------------------------ */
/* 1. Descomprimir los shapefiles                                      */
/* ------------------------------------------------------------------ */
function extractZip(zipFile, destDir) {
  const zip = path.join(ROOT, zipFile);
  if (!existsSync(zip)) throw new Error(`No se encontró ${zipFile}`);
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
  const hit = readdirSync(dir).find((f) => f.toLowerCase().endsWith(ext));
  if (!hit) throw new Error(`No se encontró *${ext} en ${dir}`);
  return path.join(dir, hit);
}

function readShapefile(dir) {
  const shp = parseShp(readFileSync(findFile(dir, '.shp')), readFileSync(findFile(dir, '.prj'), 'utf8'));
  const dbf = parseDbf(readFileSync(findFile(dir, '.dbf')), 'utf8');
  if (shp.length !== dbf.length) throw new Error(`shp/dbf desalineados: ${shp.length} vs ${dbf.length}`);
  return shp.map((geometry, i) => ({ geometry, properties: dbf[i] }));
}

/* ------------------------------------------------------------------ */
/* 2. Pozos -> wells.geojson                                           */
/* ------------------------------------------------------------------ */
const WELL_FIELDS = [
  ['SIGLA', 'sigla'],
  ['EMPRESA', 'emp'],
  ['AREA', 'area'],
  ['YACIMIENTO', 'yac'],
  ['FORMACION', 'form'],
  ['CUENCA', 'cua'],
  ['PROVINCIA', 'prov'],
  ['PROFUNDIDA', 'prof'],
  ['TIPO_POZO', 'tipo'],
  ['TIPO_EXTRA', 'ext'],
  ['TIPO_ESTAD', 'est'],
  ['CLASIFICAC', 'cls'],
];

function buildWells() {
  const dir = extractZip('shapefile-de-pozos.zip', path.join(RAW, 'pozos'));
  const records = readShapefile(dir);
  log(`pozos leídos: ${records.length}`);

  const features = [];
  for (const { geometry, properties } of records) {
    if (!geometry || geometry.type !== 'Point') continue;
    const p = {};
    p.id = properties.IDENTIFICA; // = idpozo en el CSV de producción
    for (const [src, dst] of WELL_FIELDS) p[dst] = properties[src] ?? null;
    p.ini = dateOnly(properties.FECHA_INIC);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [round(geometry.coordinates[0], 5), round(geometry.coordinates[1], 5)] },
      properties: p,
    });
  }
  const fc = { type: 'FeatureCollection', features };
  writeFileSync(path.join(OUT, 'wells.geojson'), JSON.stringify(fc));
  log(`wells.geojson: ${features.length} puntos, ${mb(path.join(OUT, 'wells.geojson'))} MB`);
  return features;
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
  const dir = extractZip('produccin-hidrocarburos-yacimientos.zip', path.join(RAW, 'yacimientos'));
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
        id: properties.IDYA,
        nombre: properties.AREAYACIMI,
        informante: properties.EMPRESA_IN,
        operadora: properties.EMPRESA_OP,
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
/** CSV de producción por año, p. ej. `produccin-de-pozos-de-gas-y-petrleo-2024.csv`. */
function productionFiles() {
  return readdirSync(ROOT)
    .filter((f) => /^produccin-de-pozos-de-gas-y-petrleo-\d{4}\.csv$/i.test(f))
    .sort((a, b) => a.localeCompare(b));
}

async function buildProduction() {
  const files = productionFiles();
  if (!files.length) throw new Error('No se encontraron CSV de producción (produccin-de-pozos-de-gas-y-petrleo-AAAA.csv)');

  const prod = {}; // anio -> { idpozo: { pet:[12], gas:[12], agua:[12], iny_*?: [12] } }
  const idsPorAnio = {}; // anio -> Set de pozos (para el conteo de meta)
  const filasPorMes = new Map(); // "YYYY-MM" -> filas reportadas (para el corte de datos)
  const years = new Set();
  let rows = 0;

  for (const name of files) {
    const file = path.join(ROOT, name);
    const t0 = Date.now();
    const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    let header = null;
    const col = {};
    let filas = 0;

    for await (const line of rl) {
      if (!header) {
        header = line.split(',');
        header.forEach((h, i) => (col[h] = i));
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
      const pet = num(f[col.prod_pet]);
      const gas = num(f[col.prod_gas]);
      const agua = num(f[col.prod_agua]);
      const iny = INY_COLS.map((k) => (col[k] !== undefined ? num(f[col[k]]) : 0));
      if (pet === 0 && gas === 0 && agua === 0 && iny.every((v) => v === 0)) continue; // sin movimientos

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

  return { rows, wells: todosLosIds.size, years: anios, anios, corteMensual };
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQ = false;
      } else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const num = (v) => {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const mb = (f) => (statSync(f).size / 1024 / 1024).toFixed(1);

/* ------------------------------------------------------------------ */
async function main() {
  const t0 = Date.now();
  const wellsFeatures = buildWells();
  const yacimientos = buildYacimientos(wellsFeatures);
  const production = await buildProduction();
  // el archivo único de versiones anteriores queda obsoleto
  const viejo = path.join(OUT, 'production.json');
  if (existsSync(viejo)) {
    unlinkSync(viejo);
    log('se eliminó production.json (ahora es un archivo por año)');
  }
  const meta = {
    generatedAt: new Date().toISOString(),
    wells: wellsFeatures.length,
    yacimientos,
    productionYears: production.years,
    productionWells: production.wells,
    productionRows: production.rows,
    corteMensual: production.corteMensual,
  };
  writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));
  log(`listo en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
