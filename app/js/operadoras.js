/** operadoras.js — modo "Operadoras": distintivos propios por empresa.
 *
 *  No se usan logos ni colores de marca (son marcas registradas): cada
 *  operadora se identifica con sus siglas en una insignia y un color de una
 *  paleta propia, asignado por cantidad de yacimientos operados.
 */

/** Siglas de uso común para las operadoras más frecuentes. */
const SIGLAS = {
  'YPF S.A.': 'YPF',
  'PAN AMERICAN ENERGY SL': 'PAE',
  'PETROLEOS SUDAMERICANOS S.A.': 'PSUD',
  'COMPAÑÍA GENERAL DE COMBUSTIBLES S.A.': 'CGC',
  'PETROQUIMICA COMODORO RIVADAVIA S.A.': 'PCR',
  'TOTAL AUSTRAL S.A.': 'TOTAL',
  'VISTA ENERGY ARGENTINA SAU': 'VISTA',
  'QUINTANA E&P ARGENTINA S.R.L.': 'QUINTANA',
  'COMPAÑÍAS ASOCIADAS PETROLERAS S.A.': 'CAPSA',
  'PLUSPETROL CUENCA NEUQUINA S.R.L.': 'PLUS CN',
  'PHOENIX GLOBAL RESOURCES S.A.': 'PHOENIX',
  'PRESIDENT PETROLEUM S.A.': 'PRESIDENT',
  'RECURSOS Y ENERGIA FORMOSA S.A.': 'REFSA',
  'PECOM SERVICIOS ENERGIA SAU': 'PECOM',
  'CROWN POINT ENERGIA S.A.': 'CROWN P.',
  'PATAGONIA RESOURCES S.A.': 'PAT. RES.',
  'PETROMINERA CHUBUT S.E.': 'PETROMINERA',
  'ENERGIA COMPAÑIA PETROLERA S.A.': 'ECP',
  'VACA MUERTA INVERSIONES S.A.': 'VMI',
  'E.M.E.S.A': 'EMESA',
  'CONTINENTAL RESOURCES ARGENTINA SAU.': 'CONTINENTAL',
  'HIGH LUCK GROUP LTD. - SUCURSAL ARGENTINA': 'HIGH LUCK',
  'PETROLERA SANTA MARIA SAU': 'P. STA. MARÍA',
  'INGENIERIA ALPA S.A.': 'ALPA',
  'JUJUY HIDROCARBUROS SAU': 'JUJUY H.',
  'PATAGONIA ENERGY S.A.': 'PAT. ENERGY',
};

const SOCIETARIO = /\b(S\.?\s?A\.?\s?U?\.?|S\.?R\.?L\.?|SAU|SL|S\s?A|S\.E\.|SAS|SAPEM|S\.A\.P\.E\.M|LTD\.?|SUCURSAL|ARGENTINA|DE|DEL|LA|Y)\b\.?/gi;

const GENERICAS = new Set(['PETROLERA', 'PETROLEOS', 'PETROLEO', 'ENERGIA', 'COMPAÑIA', 'COMPAÑÍA', 'RECURSOS', 'EMPRESA', 'INVERSIONES']);

/** "TECPETROL S.A." → "TECPETROL"; nombres largos → primeras palabras. */
export function siglaDe(nombre) {
  if (!nombre) return '—';
  if (SIGLAS[nombre]) return SIGLAS[nombre];
  const limpio = nombre.replace(SOCIETARIO, ' ').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  const palabras = limpio.split(' ').filter(Boolean);
  if (!palabras.length) return nombre.slice(0, 8).toUpperCase();
  // primera palabra genérica ("PETROLERA DEL COMAHUE"): inicial + palabra distintiva
  if (GENERICAS.has(palabras[0]) && palabras.length > 1) return `${palabras[0][0]}. ${palabras[1]}`.slice(0, 11);
  return palabras[0].length >= 4 || palabras.length === 1 ? palabras[0].slice(0, 10) : palabras.slice(0, 2).join(' ').slice(0, 10);
}

/** Paleta propia (no de marca), contrastada sobre papel kraft. */
const PALETA = ['#2f6fb0', '#c8372d', '#1e7f4f', '#8e5bb5', '#b8860b', '#0f7c86', '#a0522d', '#c2477f', '#556b2f', '#d2691e', '#4b5d9a', '#6d4c41'];
export const COLOR_OTRAS = '#8a8070';

/**
 * Prepara los datos del modo a partir de los polígonos de yacimientos:
 * ranking de operadoras, color de cada una y un punto de etiqueta por yacimiento.
 */
export function prepararOperadoras(yacimientos) {
  const conteo = new Map();
  for (const f of yacimientos.features) {
    const o = f.properties.operadora;
    if (o) conteo.set(o, (conteo.get(o) || 0) + 1);
  }
  const ranking = [...conteo.entries()].sort((a, b) => b[1] - a[1]).map(([nombre, n]) => ({ nombre, n, sigla: siglaDe(nombre) }));
  ranking.forEach((r, i) => (r.color = PALETA[i] || COLOR_OTRAS));
  const porNombre = new Map(ranking.map((r) => [r.nombre, r]));

  const puntos = [];
  for (const f of yacimientos.features) {
    const op = porNombre.get(f.properties.operadora);
    const p = puntoEtiqueta(f.geometry);
    if (!op || !p) continue;
    puntos.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: p },
      properties: {
        icono: `op-${op.sigla}|${op.color}`,
        operadora: op.nombre,
        sigla: op.sigla,
        yacimiento: f.properties.nombre,
        orden: -(f.properties.area_km2 || 0), // los más grandes, primero
      },
    });
  }

  /** Expresión MapLibre: color de relleno según la operadora del polígono. */
  const expresionColor = ['match', ['get', 'operadora']];
  for (const r of ranking) if (r.color !== COLOR_OTRAS) expresionColor.push(r.nombre, r.color);
  expresionColor.push(COLOR_OTRAS);

  return { ranking, puntos: { type: 'FeatureCollection', features: puntos }, expresionColor };
}

/* ---------- punto de etiqueta: centroide del polígono más grande ---------- */
function areaAnillo(a) {
  let s = 0;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j][0] + a[i][0]) * (a[j][1] - a[i][1]);
  return Math.abs(s / 2);
}
function centroide(a) {
  let x = 0, y = 0, s = 0;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    const f = a[j][0] * a[i][1] - a[i][0] * a[j][1];
    x += (a[j][0] + a[i][0]) * f;
    y += (a[j][1] + a[i][1]) * f;
    s += f;
  }
  return s ? [x / (3 * s), y / (3 * s)] : a[0];
}
function adentro([x, y], a) {
  let c = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    if (a[i][1] > y !== a[j][1] > y && x < ((a[j][0] - a[i][0]) * (y - a[i][1])) / (a[j][1] - a[i][1]) + a[i][0]) c = !c;
  }
  return c;
}
function puntoEtiqueta(g) {
  if (!g) return null;
  const pols = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let mejor = null, area = -1;
  for (const p of pols) {
    const a = areaAnillo(p[0]);
    if (a > area) (area = a), (mejor = p[0]);
  }
  if (!mejor) return null;
  const c = centroide(mejor);
  if (adentro(c, mejor)) return c;
  // polígono cóncavo: el vértice medio del anillo queda sobre el borde
  return mejor[Math.floor(mejor.length / 2)];
}

/* ---------- insignia dibujada en canvas ---------- */
/**
 * Genera la imagen de una insignia ("op-SIGLA|#color") para map.addImage.
 * Rectángulo con el color de la operadora y las siglas en blanco.
 */
export function imagenInsignia(id, pixelRatio = 2) {
  const [sigla, color] = id.slice(3).split('|');
  const fuente = `600 ${11 * pixelRatio}px "Encode Sans Condensed", "Encode Sans", sans-serif`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = fuente;
  const padX = 6 * pixelRatio;
  const w = Math.ceil(ctx.measureText(sigla).width + padX * 2);
  const h = 18 * pixelRatio;
  c.width = w + 2 * pixelRatio;
  c.height = h + 2 * pixelRatio;
  const r = 3 * pixelRatio;
  const x = pixelRatio, y = pixelRatio;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = color || COLOR_OTRAS;
  ctx.fill();
  ctx.lineWidth = pixelRatio;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.stroke();
  ctx.font = fuente;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(sigla, x + padX, y + h / 2 + 0.5 * pixelRatio);
  return { imagen: ctx.getImageData(0, 0, c.width, c.height), pixelRatio };
}
