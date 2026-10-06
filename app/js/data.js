/** data.js — acceso a los archivos generados por scripts/process_data.mjs */

const PROC = '/data/processed';

export async function cargarMeta() {
  const r = await fetch(`${PROC}/meta.json`);
  if (!r.ok) throw new Error('No se pudo leer meta.json');
  return r.json();
}

export async function cargarPozos() {
  const r = await fetch(`${PROC}/wells.geojson`);
  if (!r.ok) throw new Error('No se pudo leer wells.geojson');
  const fc = await r.json();
  return fc.features;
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
