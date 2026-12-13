/**
 * analisis.js — lógica de análisis: alcances (scopes), agregaciones,
 * estadísticas, series comparadas y áreas geodésicas.
 *
 * Todo deriva de los datos reales de `data/processed`; no asume un rango
 * temporal fijo (usa `meta.productionYears`).
 */
import { cargarProduccion } from './data.js';
import { colorPorTipo, SERIE } from './colors.js';

/* ---------------------------------------------------------------- */
/* variables disponibles                                             */
/* ---------------------------------------------------------------- */
export const VARIABLES = [
  { id: 'pet', nombre: 'Petróleo', color: SERIE.pet },
  { id: 'gas', nombre: 'Gas', color: SERIE.gas },
  { id: 'agua', nombre: 'Agua', color: SERIE.agua },
  { id: 'iny_agua', nombre: 'Inyección de agua', color: SERIE.iny_agua },
  { id: 'iny_gas', nombre: 'Inyección de gas', color: SERIE.iny_gas },
  { id: 'iny_co2', nombre: 'Inyección de CO₂', color: SERIE.iny_co2 },
  { id: 'iny_otro', nombre: 'Inyección (otro)', color: SERIE.iny_otro },
];

export function variable(id) {
  return VARIABLES.find((v) => v.id === id) || { id, nombre: id, color: SERIE.iny_otro };
}

/** Colores para series de comparación. */
export const PALETA_CMP = ['#1f2a30', '#c8372d', '#1e7f4f', '#2f6fb0', '#c59b2e', '#8e5bb5'];

/** Unidades de las variables (todas volumétricas, en el dato fuente). */
export const UNIDAD = 'm³';

/* ---------------------------------------------------------------- */
/* nombres normalizados (polígono "ESTANCIA LA ESCONDIDA" ↔ pozo     */
/* "ESTANCIA LA ESCONDIDA (ELA)")                                    */
/* ---------------------------------------------------------------- */
export function normNombre(s) {
  return String(s || '')
    .trim()
    .toUpperCase()
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------------------------------------------------------------- */
/* alcances                                                          */
/* ---------------------------------------------------------------- */
/**
 * Resuelve un alcance a la lista de pozos que lo componen.
 * @param {{tipo:string, valor:string, pozos:object[], seleccion:object[]}} cfg
 * @returns {{tipo:string, valor:string, etiqueta:string, sub:string, pozos:object[]}}
 */
export function resolverAlcance({ tipo, valor, pozos, seleccion }) {
  if (tipo === 'pozo') {
    const p = pozos.find((f) => String(f.properties.id) === String(valor));
    if (p) {
      return {
        tipo: 'pozo',
        valor: String(valor),
        etiqueta: p.properties.sigla || `Pozo ${valor}`,
        sub: p.properties.emp || '',
        pozos: [p],
      };
    }
    return null;
  }
  const campo = { empresa: 'emp', provincia: 'prov', cuenca: 'cua', yacimiento: 'yac' }[tipo];
  if (!campo) {
    return { tipo: 'seleccion', valor: '', etiqueta: 'Selección actual', sub: `${seleccion.length} pozos`, pozos: seleccion };
  }
  let list;
  if (tipo === 'yacimiento') {
    const k = normNombre(valor);
    list = pozos.filter((f) => normNombre(f.properties.yac) === k);
  } else {
    list = pozos.filter((f) => f.properties[campo] === valor);
  }
  return { tipo, valor, etiqueta: valor, sub: `${list.length} pozos`, pozos: list };
}

/* ---------------------------------------------------------------- */
/* series agregadas                                                  */
/* ---------------------------------------------------------------- */
const suma12 = (a) => {
  let s = 0;
  for (let i = 0; i < 12; i++) s += a[i];
  return s;
};

/**
 * Suma la producción de un conjunto de pozos, por año.
 * @param {Set<string>} ids ids de pozos (como string)
 * @param {string[]} anios años disponibles (meta.productionYears)
 * @returns {Promise<{porAnio: Object, porId: Map<string, object>}>}
 *   porAnio[anio] = { pet:[12], gas:[12], ... }; porId = acumulado por pozo
 */
export async function seriePorAnio(ids, anios) {
  const datos = await Promise.all(anios.map((a) => cargarProduccion(a)));
  const porAnio = {};
  const porId = new Map();

  anios.forEach((anio, i) => {
    const data = datos[i];
    const agg = {};
    for (const id in data) {
      if (!ids.has(String(id))) continue;
      const serie = data[id];
      let conDato = false;
      for (const k in serie) {
        const arr = serie[k];
        const total = suma12(arr);
        if (total === 0) continue;
        conDato = true;
        let dst = agg[k];
        if (!dst) dst = agg[k] = Array(12).fill(0);
        for (let m = 0; m < 12; m++) if (arr[m]) dst[m] += arr[m];
      }
      if (conDato) {
        let e = porId.get(id);
        if (!e) {
          e = { pet: 0, gas: 0 };
          porId.set(id, e);
        }
        if (serie.pet) e.pet += suma12(serie.pet);
        if (serie.gas) e.gas += suma12(serie.gas);
      }
    }
    porAnio[anio] = agg;
  });

  return { porAnio, porId };
}

/** Serie mensual continua concatenando años: [{t, anio, mes, y}]. */
export function seriePlana(porAnio, anios, varId) {
  const out = [];
  let t = 0;
  for (const anio of anios) {
    const arr = (porAnio[anio] || {})[varId];
    for (let m = 0; m < 12; m++) {
      out.push({ t, anio: Number(anio), mes: m, y: arr ? arr[m] : 0 });
      t++;
    }
  }
  return out;
}

/** Totales anuales de una variable: [{anio, valor}]. */
export function anualizar(porAnio, anios, varId) {
  return anios.map((anio) => {
    const arr = (porAnio[anio] || {})[varId];
    return { anio, valor: arr ? suma12(arr) : 0 };
  });
}

/** Variables con algún dato no nulo en las series cargadas. */
export function variablesConDatos(porAnio, anios) {
  const vistos = new Set();
  for (const anio of anios) {
    const agg = porAnio[anio] || {};
    for (const k in agg) {
      if (suma12(agg[k]) > 0) vistos.add(k);
    }
  }
  return VARIABLES.filter((v) => vistos.has(v.id));
}

/* ---------------------------------------------------------------- */
/* estadísticas del alcance                                          */
/* ---------------------------------------------------------------- */
/**
 * @param {object[]} pozos        features del alcance
 * @param {{porAnio:object, porId:Map}} datos
 * @param {string[]} anios
 */
export function estadisticas(pozos, datos, anios) {
  const { porAnio, porId } = datos;

  const totales = {};
  const porAnioSeries = [];
  for (const anio of anios) {
    const agg = porAnio[anio] || {};
    const fila = { anio, pet: 0, gas: 0, agua: 0, productores: 0 };
    for (const k in agg) {
      const total = suma12(agg[k]);
      totales[k] = (totales[k] || 0) + total;
    }
    fila.pet = agg.pet ? suma12(agg.pet) : 0;
    fila.gas = agg.gas ? suma12(agg.gas) : 0;
    fila.agua = agg.agua ? suma12(agg.agua) : 0;
    porAnioSeries.push(fila);
  }

  // perfil mensual (suma de todos los años) por variable principal
  const perfilMes = { pet: Array(12).fill(0), gas: Array(12).fill(0) };
  for (const anio of anios) {
    const agg = porAnio[anio] || {};
    if (agg.pet) for (let m = 0; m < 12; m++) perfilMes.pet[m] += agg.pet[m];
    if (agg.gas) for (let m = 0; m < 12; m++) perfilMes.gas[m] += agg.gas[m];
  }

  // distribuciones desde los pozos del alcance
  const porProv = contar(pozos, 'prov');
  const porTipo = contar(pozos, 'tipo').map((d) => ({ ...d, color: colorPorTipo(d.etiqueta) }));

  // principales productores
  const ids = new Map(pozos.map((f) => [String(f.properties.id), f.properties]));
  const top = [...porId.entries()]
    .sort((a, b) => b[1].pet - a[1].pet)
    .slice(0, 5)
    .map(([id, v]) => ({ p: ids.get(id) || { sigla: id }, ...v }));

  const productores = porId.size;
  return {
    n: pozos.length,
    productores,
    totales,
    promedio: {
      pet: productores ? (totales.pet || 0) / productores : 0,
      gas: productores ? (totales.gas || 0) / productores : 0,
    },
    porAnio: porAnioSeries,
    perfilMes,
    porProv,
    porTipo,
    top,
    variables: variablesConDatos(porAnio, anios),
  };
}

function contar(pozos, campo) {
  const m = new Map();
  for (const f of pozos) {
    const v = f.properties[campo] || 'Sin dato';
    m.set(v, (m.get(v) || 0) + 1);
  }
  return [...m.entries()]
    .map(([etiqueta, valor]) => ({ etiqueta, valor }))
    .sort((a, b) => b.valor - a.valor);
}

/* ---------------------------------------------------------------- */
/* pozos iniciados (evolución del número de pozos)                   */
/* ---------------------------------------------------------------- */
/** Acumulado de pozos con fecha de inicio ≤ cada año del rango. */
export function iniciadosAcumulados(pozos, anios) {
  if (!anios.length) return [];
  const porAnio = {};
  for (const f of pozos) {
    const s = f.properties.ini;
    if (typeof s === 'string' && s.length >= 4) {
      const y = Number(s.slice(0, 4));
      if (Number.isFinite(y)) porAnio[y] = (porAnio[y] || 0) + 1;
    }
  }
  const primero = Number(anios[0]);
  let acc = 0;
  for (const y in porAnio) if (Number(y) < primero) acc += porAnio[y];
  return anios.map((anio) => {
    acc += porAnio[anio] || 0;
    return { anio, valor: acc };
  });
}

/* ---------------------------------------------------------------- */
/* comparaciones                                                     */
/* ---------------------------------------------------------------- */
const MODO_METRICA = { media: 'media', productores: 'productores', iniciados: 'iniciados' };

/**
 * Serie anual por entidad para la métrica pedida.
 * @param {{nombre:string, color:string, pozos:object[]}[]} entidades
 * @param {string[]} anios
 * @param {string} metrica id de variable | 'media' | 'productores' | 'iniciados'
 * @param {{anio:string, mes0:number}|null} corte último mes completo de datos
 *   (los reportes parciales posteriores no se suman).
 */
export async function serieComparacion(entidades, anios, metrica, corte = null) {
  if (metrica === 'iniciados') {
    return {
      categorias: anios,
      series: entidades.map((e) => ({
        nombre: e.nombre,
        color: e.color,
        valores: iniciadosAcumulados(e.pozos, anios).map((x) => x.valor),
      })),
    };
  }

  // id de pozo -> índices de entidades (un pozo puede estar en varias si se repiten filtros)
  const idAEntidad = new Map();
  entidades.forEach((e, i) => {
    for (const f of e.pozos) {
      const id = String(f.properties.id);
      const arr = idAEntidad.get(id);
      if (arr) { if (!arr.includes(i)) arr.push(i); }
      else idAEntidad.set(id, [i]);
    }
  });

  const datos = await Promise.all(anios.map((a) => cargarProduccion(a)));
  const series = entidades.map((e) => ({ nombre: e.nombre, color: e.color, valores: [] }));

  anios.forEach((anio, ai) => {
    const data = datos[ai];
    const acc = entidades.map(() => ({ total: 0, conDato: 0 }));
    // en el año del corte solo suman los meses completos (reportes parciales fuera)
    const hasta = corte && corte.anio === anio ? corte.mes0 : 11;
    const sumaHasta = (arr) => {
      let s = 0;
      for (let m = 0; m <= hasta; m++) s += arr[m];
      return s;
    };
    // 'productores' solo necesita el conteo; las variables y 'media' acumulan el total
    const acumulaTotal = metrica === 'media' || !MODO_METRICA[metrica];
    for (const id in data) {
      const idxs = idAEntidad.get(String(id));
      if (!idxs) continue;
      const serie = data[id];
      let conDato = false;
      let v = 0;
      if (metrica === 'productores') {
        for (const k in serie) if (sumaHasta(serie[k]) > 0) { conDato = true; break; }
      } else {
        // 'media' es el promedio de petróleo por pozo productor (base explícita)
        const k = metrica === 'media' ? 'pet' : metrica;
        v = serie[k] ? sumaHasta(serie[k]) : 0;
        conDato = v > 0;
      }
      for (const i of idxs) {
        if (conDato) acc[i].conDato++;
        if (acumulaTotal) acc[i].total += v;
      }
    }
    entidades.forEach((e, i) => {
      const a = acc[i];
      if (metrica === 'productores') series[i].valores.push(a.conDato);
      else if (metrica === 'media') series[i].valores.push(a.conDato ? a.total / a.conDato : null);
      else if (acumulaTotal) series[i].valores.push(a.total);
      else series[i].valores.push(0);
    });
  });

  return { categorias: anios, series };
}

/* ---------------------------------------------------------------- */
/* áreas (geometría de yacimientos/áreas)                            */
/* ---------------------------------------------------------------- */
/**
 * Área asociada al alcance, calculada SIEMPRE sobre los polígonos
 * (nunca a partir de la cantidad de pozos). Si no hay geometría, devuelve null.
 *
 * @param {{empresa?: string, pozos: object[], yacimientos: object}} cfg
 *   `empresa` → polígonos donde es operadora o informante (informe de operaciones).
 *   si no → polígonos cuyo nombre coincide con los yacimientos de los pozos.
 */
export function areaAlcance({ empresa, pozos, yacimientos }) {
  const feats = (yacimientos && yacimientos.features) || [];
  if (!feats.length) return null;
  const elegidos = new Set();

  if (empresa) {
    const k = normNombre(empresa);
    feats.forEach((f, i) => {
      if (normNombre(f.properties.operadora) === k || normNombre(f.properties.informante) === k) elegidos.add(i);
    });
  } else {
    const nombres = new Set();
    for (const f of pozos) {
      const n = normNombre(f.properties.yac);
      if (n) nombres.add(n);
    }
    if (!nombres.size) return null;
    feats.forEach((f, i) => {
      if (nombres.has(normNombre(f.properties.nombre))) elegidos.add(i);
    });
  }

  if (!elegidos.size) return null;

  let km2 = 0;
  const porProv = new Map();
  for (const i of elegidos) {
    const f = feats[i];
    const a = f.properties.area_km2 || 0;
    km2 += a;
    const p = f.properties.prov || 'Sin dato';
    porProv.set(p, (porProv.get(p) || 0) + a);
  }
  return {
    km2,
    nPoligonos: elegidos.size,
    porProv: [...porProv.entries()]
      .map(([etiqueta, valor]) => ({ etiqueta, valor }))
      .sort((a, b) => b.valor - a.valor),
    regla: empresa ? 'operadora/informante' : 'yacimientos con pozos del alcance',
  };
}
