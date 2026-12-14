/** data.js — acceso a los archivos generados por scripts/process_data.mjs */

// Ruta relativa a este módulo (app/js/ → ../../data/processed): funciona igual
// en la raíz de un dominio (localhost:8080/) que en una subcarpeta
// (hersimonelligit.github.io/wellscoper/), sin configurar nada.
const PROC = new URL('../../data/processed', import.meta.url).href;

export async function cargarMeta() {
  const r = await fetch(`${PROC}/meta.json`);
  if (!r.ok) throw new Error('No se pudo leer meta.json');
  return r.json();
}

/**
 * Pozos para el mapa y los filtros (`pozos-mapa.json`, formato columnar con
 * diccionarios). Se reconstruyen como features GeoJSON con las mismas
 * propiedades que usa el resto de la app (id, sigla, emp, area, yac, form,
 * cua, prov, prof, tipo, ext, est, cls, ini).
 */
export async function cargarPozos() {
  const r = await fetch(`${PROC}/pozos-mapa.json`);
  if (!r.ok) throw new Error('No se pudo leer pozos-mapa.json');
  const { n, columnas: c, diccionarios: d } = await r.json();
  const claves = Object.keys(d);
  const features = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = { id: c.id[i], sigla: c.sigla[i] };
    for (const k of claves) {
      const j = c[k][i];
      p[k] = j < 0 ? null : d[k][j];
    }
    features[i] = { type: 'Feature', geometry: { type: 'Point', coordinates: [c.x[i], c.y[i]] }, properties: p };
  }
  return features;
}

/**
 * Detalle de un pozo (atributos Cap. IV, fractura, historia mensual completa).
 * Vive en `pozos/b<NNN>.json`, partido por rango de idpozo; se baja solo al
 * abrir un pozo y queda cacheado por archivo.
 * @returns {Promise<object|null>} null si el pozo no tiene detalle publicado
 */
const cacheDetalle = new Map();
export async function cargarDetalle(idpozo, pozosPorArchivo = 1000) {
  const b = `b${String(Math.floor(Number(idpozo) / pozosPorArchivo)).padStart(3, '0')}`;
  if (!cacheDetalle.has(b)) {
    cacheDetalle.set(
      b,
      fetch(`${PROC}/pozos/${b}.json`).then((r) => {
        if (r.status === 404) return {};
        if (!r.ok) throw new Error(`No se pudo leer pozos/${b}.json`);
        return r.json();
      })
    );
  }
  const grupo = await cacheDetalle.get(b);
  return grupo[String(idpozo)] || null;
}

/** Precios de referencia (gas y, si está disponible, petróleo). */
let cachePrecios = null;
export function cargarPrecios() {
  cachePrecios ||= fetch(`${PROC}/precios.json`).then((r) => {
    if (!r.ok) throw new Error('No se pudo leer precios.json');
    return r.json();
  });
  return cachePrecios;
}

export async function cargarYacimientos() {
  const r = await fetch(`${PROC}/yacimientos.geojson`);
  if (!r.ok) throw new Error('No se pudo leer yacimientos.geojson');
  return r.json();
}

/** Producción por año, cacheada: solo se descarga el año que se consulta. */
const cacheAnios = new Map();

/** Claves (variables) vistas en los archivos ya descargados: pet, gas, agua, iny_*. */
const varsVistas = new Set();

export function variablesDetectadas() {
  return varsVistas;
}

/**
 * Producción mensual de un año (`data/processed/production-<anio>.json`).
 * Se carga perezosamente y solo una vez por año.
 * @returns {Promise<Object>} { idpozo: { pet:[12], gas:[12], agua:[12], iny_*?: [12] } }
 */
export async function cargarProduccion(anio) {
  const clave = String(anio);
  if (!cacheAnios.has(clave)) {
    cacheAnios.set(
      clave,
      fetch(`${PROC}/production-${clave}.json`).then((r) => {
        if (!r.ok) throw new Error(`No se pudo leer production-${clave}.json`);
        return r.json();
      }).then((obj) => {
        // registra qué variables existen realmente en este año (iny_* solo si hay datos)
        for (const id in obj) {
          const serie = obj[id];
          for (const k in serie) varsVistas.add(k);
        }
        return obj;
      })
    );
  }
  return cacheAnios.get(clave);
}

/**
 * Serie mensual de un pozo para un año.
 * @returns {{anio: string, pet: number[], gas: number[], agua: number[]} | null}
 */
export async function serieDe(idpozo, anio) {
  const prod = await cargarProduccion(anio);
  const serie = prod[String(idpozo)];
  if (!serie) return null;
  return { anio: String(anio), ...serie };
}

/**
 * Promedio por pozo productivo de cada yacimiento o formación
 * (`promedios-yacimiento.json` / `promedios-formacion.json`), cacheado.
 * @param {'yacimiento'|'formacion'} tipo
 */
const cachePromedios = new Map();
export function cargarPromedios(tipo) {
  if (!cachePromedios.has(tipo)) {
    cachePromedios.set(
      tipo,
      fetch(`${PROC}/promedios-${tipo}.json`).then((r) => {
        if (!r.ok) throw new Error(`No se pudo leer promedios-${tipo}.json`);
        return r.json();
      })
    );
  }
  return cachePromedios.get(tipo);
}

/** Polígonos de concesiones de explotación (se cargan una vez). */
let cacheConcesiones = null;
export function cargarConcesiones() {
  cacheConcesiones ||= fetch(`${PROC}/concesiones.geojson`).then((r) => {
    if (!r.ok) throw new Error('No se pudo leer concesiones.geojson');
    return r.json();
  });
  return cacheConcesiones;
}

/** Curvas de nivel de densidad de petróleo (modo Densidad), cacheadas. */
let cacheDensidad = null;
export function cargarDensidad() {
  cacheDensidad ||= fetch(`${PROC}/densidad-petroleo.geojson`).then((r) => {
    if (!r.ok) throw new Error('No se pudo leer densidad-petroleo.geojson');
    return r.json();
  });
  return cacheDensidad;
}
