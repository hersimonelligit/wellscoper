/**
 * densidad.mjs — curvas de nivel de densidad de petróleo extraído.
 *
 * Método (simple y explicable):
 *  1. Petróleo acumulado de cada pozo desde el inicio del extracto (2020-01)
 *     hasta el último mes completo (corte), sumado de pozos/bNNN.json.
 *  2. Proyección local equirectangular (km) y grilla de CELDA_KM.
 *  3. Cada pozo reparte su volumen con un kernel gaussiano (σ = SIGMA_KM,
 *     truncado a 3σ): el resultado es densidad en m³/km², y la suma de la
 *     grilla conserva el volumen total.
 *  4. Curvas de nivel (d3-contour, marching squares) en niveles 1-3-10…
 *     (escala logarítmica: la producción está muy concentrada).
 *
 * Salida: GeoJSON de polígonos anidados (cada nivel contiene a los mayores),
 * con { nivel, valor, etiqueta } por feature.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contours } from 'd3-contour';

export const CELDA_KM = 2;
export const SIGMA_KM = 5;
const KM_LAT = 110.57;
const KM_LON_ECUADOR = 111.32;
const LAT0 = -38; // latitud de referencia (centro de las cuencas)
const COS0 = Math.cos((LAT0 * Math.PI) / 180);

const NIVELES_BASE = [10, 30, 100, 300, 1e3, 3e3, 1e4, 3e4, 1e5, 3e5, 1e6, 3e6];

const etiquetaDe = (v) =>
  v >= 1e6 ? `${v / 1e6} M m³/km²` : v >= 1e3 ? `${v / 1e3} mil m³/km²` : `${v} m³/km²`;

/** Índice del último mes ≤ corte en una serie que empieza en `desde` (AAAA-MM). */
function mesesHasta(desde, corte) {
  const [a0, m0] = desde.split('-').map(Number);
  const [a1, m1] = corte.split('-').map(Number);
  return (a1 - a0) * 12 + (m1 - m0) + 1;
}

/** Petróleo acumulado (m³) por pozo con coordenadas. */
function acumulados(dirProc, corte) {
  const mapa = JSON.parse(readFileSync(path.join(dirProc, 'pozos-mapa.json'), 'utf8'));
  const coord = new Map();
  const { id, x, y } = mapa.columnas;
  for (let i = 0; i < id.length; i++) coord.set(String(id[i]), [x[i], y[i]]);

  const pozos = [];
  let desdeMin = null;
  const dirDet = path.join(dirProc, 'pozos');
  for (const f of readdirSync(dirDet).filter((n) => n.endsWith('.json'))) {
    const bucket = JSON.parse(readFileSync(path.join(dirDet, f), 'utf8'));
    for (const [idp, d] of Object.entries(bucket)) {
      const p = d.prod;
      const c = coord.get(idp);
      if (!p || !p.pet || !c) continue;
      const n = Math.min(p.pet.length, mesesHasta(p.desde, corte));
      let v = 0;
      for (let i = 0; i < n; i++) v += p.pet[i] > 0 ? p.pet[i] : 0;
      if (v > 0) {
        pozos.push({ lon: c[0], lat: c[1], v });
        if (!desdeMin || p.desde < desdeMin) desdeMin = p.desde;
      }
    }
  }
  return { pozos, desde: desdeMin };
}

export function construirDensidad(dirProc, corte, archivo = 'densidad-petroleo.geojson') {
  const { pozos, desde } = acumulados(dirProc, corte);
  if (!pozos.length) throw new Error('densidad: no hay pozos con petróleo acumulado');

  // proyección local en km
  const px = (lon) => lon * COS0 * KM_LON_ECUADOR;
  const py = (lat) => lat * KM_LAT;
  const margen = 4 * SIGMA_KM;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pozos) {
    const X = px(p.lon), Y = py(p.lat);
    if (X < x0) x0 = X;
    if (X > x1) x1 = X;
    if (Y < y0) y0 = Y;
    if (Y > y1) y1 = Y;
  }
  x0 -= margen; y0 -= margen; x1 += margen; y1 += margen;
  const nx = Math.ceil((x1 - x0) / CELDA_KM);
  const ny = Math.ceil((y1 - y0) / CELDA_KM);
  const grilla = new Float64Array(nx * ny);

  // kernel gaussiano discreto, normalizado para conservar el volumen
  const r = Math.ceil((3 * SIGMA_KM) / CELDA_KM);
  const kernel = [];
  let suma = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const d2 = (dx * CELDA_KM) ** 2 + (dy * CELDA_KM) ** 2;
      if (d2 > (3 * SIGMA_KM) ** 2) continue;
      const w = Math.exp(-d2 / (2 * SIGMA_KM ** 2));
      kernel.push([dx, dy, w]);
      suma += w;
    }
  const areaCelda = CELDA_KM * CELDA_KM;
  for (const k of kernel) k[2] /= suma * areaCelda; // → m³/km²

  let total = 0;
  for (const p of pozos) {
    total += p.v;
    const cx = Math.floor((px(p.lon) - x0) / CELDA_KM);
    const cy = Math.floor((py(p.lat) - y0) / CELDA_KM);
    for (const [dx, dy, w] of kernel) {
      const gx = cx + dx, gy = cy + dy;
      if (gx < 0 || gy < 0 || gx >= nx || gy >= ny) continue;
      grilla[gy * nx + gx] += p.v * w;
    }
  }
  let max = 0;
  for (const v of grilla) if (v > max) max = v;
  const niveles = NIVELES_BASE.filter((n) => n < max);

  // marching squares sobre la grilla; coordenadas de celda → lon/lat
  const aLonLat = ([gx, gy]) => [
    +((x0 + gx * CELDA_KM) / (COS0 * KM_LON_ECUADOR)).toFixed(4),
    +((y0 + gy * CELDA_KM) / KM_LAT).toFixed(4),
  ];
  const capas = contours().size([nx, ny]).thresholds(niveles)(grilla);
  const features = capas
    .filter((c) => c.coordinates.length)
    .map((c, i) => ({
      type: 'Feature',
      properties: { nivel: i, valor: c.value, etiqueta: etiquetaDe(c.value) },
      geometry: {
        type: 'MultiPolygon',
        coordinates: c.coordinates.map((pol) => pol.map((anillo) => anillo.map(aLonLat))),
      },
    }));

  writeFileSync(path.join(dirProc, archivo), JSON.stringify({ type: 'FeatureCollection', features }));
  return {
    archivo,
    variable: 'petróleo',
    unidad: 'm³/km²',
    desde,
    hasta: corte,
    pozos: pozos.length,
    totalM3: Math.round(total),
    maximo: Math.round(max),
    niveles: features.map((f) => f.properties.valor),
    celdaKm: CELDA_KM,
    sigmaKm: SIGMA_KM,
    metodo: 'Acumulado por pozo repartido con kernel gaussiano y curvas de nivel en escala logarítmica',
  };
}
