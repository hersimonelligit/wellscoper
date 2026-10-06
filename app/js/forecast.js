/**
 * forecast.js — modelos de proyección simples y explicables.
 *
 * Registro abierto (`MODELOS`): cada modelo declara cómo ajustar y predecir,
 * de modo que más adelante pueda sumarse un modelo más avanzado sin tocar
 * la UI. Por defecto: declinación exponencial (ajuste lineal sobre ln q),
 * el modelo clásico y transparente de la industria.
 *
 * Los resultados SIEMPRE son estimaciones: la UI debe etiquetarlos como tales.
 */

/* ---------------------------------------------------------------- */
/* utilidades de regresión (mínimos cuadrados ordinarios)            */
/* ---------------------------------------------------------------- */
function ols(xs, ys) {
  const n = xs.length;
  let xb = 0;
  let yb = 0;
  for (let i = 0; i < n; i++) { xb += xs[i]; yb += ys[i]; }
  xb /= n;
  yb /= n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - xb;
    const dy = ys[i] - yb;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) return null;
  const b = sxy / sxx;
  const a = yb - b * xb;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const e = ys[i] - (a + b * xs[i]);
    ssRes += e * e;
  }
  const ssTot = syy;
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  const s = n > 2 ? Math.sqrt(ssRes / (n - 2)) : 0; // error estándar de la regresión
  return { a, b, r2, s, xbar: xb, sxx, n };
}

/** Intervalo de predicción ~95 % (incluye la dispersión de los datos). */
function intervalo95(aj, t) {
  if (!aj || !(aj.s > 0)) return null;
  const se = aj.s * Math.sqrt(1 + 1 / aj.n + ((t - aj.xbar) ** 2) / aj.sxx);
  return se;
}

/* ---------------------------------------------------------------- */
/* modelos                                                           */
/* ---------------------------------------------------------------- */
export const MODELOS = {
  exponencial: {
    id: 'exponencial',
    nombre: 'Declinación exponencial',
    descripcion:
      'Ajusta q(t) = q0·e^(b·t) por mínimos cuadrados sobre el logaritmo de la producción. Es el modelo clásico de declinación (Arps) y su parámetro b se interpreta directamente como tasa de declinación.',
    minDatos: 12,
    ajustar(puntos) {
      const xs = puntos.map((p) => p.t);
      const ys = puntos.map((p) => Math.log(p.y));
      return ols(xs, ys);
    },
    predecir(aj, t) {
      return Math.max(0, Math.exp(aj.a + aj.b * t));
    },
    intervalo(aj, t) {
      const se = intervalo95(aj, t);
      if (se === null) return null;
      const y = aj.a + aj.b * t;
      return { lo: Math.max(0, Math.exp(y - 1.96 * se)), hi: Math.exp(y + 1.96 * se) };
    },
    resumen(aj) {
      if (aj.b < 0) {
        const d = 1 - Math.exp(12 * aj.b);
        return { clave: 'Declinación estimada', valor: `${(d * 100).toFixed(1)} %/año` };
      }
      const g = Math.exp(12 * aj.b) - 1;
      return { clave: 'Tendencia estimada', valor: `+${(g * 100).toFixed(1)} %/año` };
    },
  },

  lineal: {
    id: 'lineal',
    nombre: 'Tendencia lineal',
    descripcion:
      'Ajusta y(t) = a + b·t por mínimos cuadrados sobre los valores directos. Resulta útil cuando la serie crece o declina de forma más o menos constante en el corto plazo.',
    minDatos: 12,
    ajustar(puntos) {
      return ols(puntos.map((p) => p.t), puntos.map((p) => p.y));
    },
    predecir(aj, t) {
      return Math.max(0, aj.a + aj.b * t);
    },
    intervalo(aj, t) {
      const se = intervalo95(aj, t);
      if (se === null) return null;
      const y = aj.a + aj.b * t;
      return { lo: Math.max(0, y - 1.96 * se), hi: y + 1.96 * se };
    },
    resumen(aj) {
      if (aj.b < 0) return { clave: 'Pendiente estimada', valor: `${aj.b.toFixed(3)} /mes` };
      return { clave: 'Pendiente estimada', valor: `+${aj.b.toFixed(3)} /mes` };
    },
  },
};

export const MODELO_POR_DEFECTO = 'exponencial';

/* ---------------------------------------------------------------- */
/* proyección                                                        */
/* ---------------------------------------------------------------- */
const MIN_PUNTOS = 12; // un año de datos mensuales como mínimo

/**
 * Proyecta una serie mensual hacia el futuro.
 * @param {{t:number, y:number}[]} puntos  t = índice de mes desde el inicio de la serie; y > 0
 * @param {{modelo?: string, horizonteMeses?: number}} cfg
 * @returns {object} resultado con `ok:false` y un motivo si no hay datos suficientes
 */
export function proyectar(puntos, cfg = {}) {
  const modeloId = MODELOS[cfg.modelo] ? cfg.modelo : MODELO_POR_DEFECTO;
  const M = MODELOS[modeloId];
  const horizonteMeses = Number(cfg.horizonteMeses) > 0 ? Number(cfg.horizonteMeses) : 36;

  const validos = puntos.filter((p) => Number.isFinite(p.y) && p.y > 0);
  if (validos.length < MIN_PUNTOS) {
    return { ok: false, motivo: `Se requieren al menos ${MIN_PUNTOS} meses con producción (hay ${validos.length}).`, modeloId, modelo: M };
  }

  const aj = M.ajustar(validos);
  if (!aj) return { ok: false, motivo: 'No se pudo ajustar el modelo con estos datos.', modeloId, modelo: M };

  const ultimoT = validos[validos.length - 1].t;
  const futuro = [];
  for (let i = 1; i <= horizonteMeses; i++) {
    const t = ultimoT + i;
    const y = M.predecir(aj, t);
    const iv = M.intervalo ? M.intervalo(aj, t) : null;
    futuro.push({ t, y, lo: iv ? iv.lo : null, hi: iv ? iv.hi : null });
  }

  return {
    ok: true,
    modeloId,
    modelo: M,
    ajuste: aj,
    ultimoT,
    futuro,
    r2: aj.r2,
    nDatos: validos.length,
    resumen: M.resumen(aj),
    tieneBanda: futuro.some((p) => p.hi !== null),
  };
}
