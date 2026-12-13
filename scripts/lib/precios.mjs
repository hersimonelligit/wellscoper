/**
 * precios.mjs — series de precios de referencia para el ingreso bruto estimado.
 *
 * Gas natural: dataset "Precios de Gas Natural" (Secretaría de Energía,
 * datos.energia.gob.ar). Mensual por cuenca y tipo de contrato, en USD/MMBTU.
 * Se usa el contrato TOTAL y la columna `precio_ppp` (precio promedio
 * ponderado de todos los segmentos). Si el valor publicado es 0 se toma como
 * "sin precio" (null), no como precio cero.
 *
 * Petróleo: el candidato oficial es el precio de liquidación de regalías
 * (Regalias_CRUDO.zip en www.energia.gob.ar). Si no se pudo descargar o
 * procesar, la serie queda `disponible: false` con el motivo, y la app no
 * calcula ingreso por petróleo (nunca inventa un precio).
 */
import { readFileSync } from 'node:fs';
import { splitCsvLine } from './csv.mjs';

/** Cuenca del CSV de producción/pozos → serie de precio de gas que le corresponde. */
export function cuencaPrecioGas(cuenca, provincia) {
  const c = String(cuenca || '').toUpperCase();
  if (c === 'NEUQUINA') return 'Neuquina';
  if (c === 'GOLFO SAN JORGE') return 'Golfo de San Jorge';
  if (c === 'NOROESTE') return 'Noroeste';
  if (c === 'AUSTRAL') return /fuego/i.test(provincia || '') ? 'Austral Tierra del Fuego' : 'Austral Santa Cruz';
  return 'Total Cuenca'; // cuencas sin serie propia: promedio país (se informa en la UI)
}

export function leerPrecioGas(ruta, fuente) {
  const lineas = readFileSync(ruta, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const h = splitCsvLine(lineas[0]);
  const c = Object.fromEntries(h.map((k, i) => [k.trim(), i]));
  for (const k of ['anio', 'mes', 'cuenca', 'contrato', 'precio_ppp']) {
    if (c[k] === undefined) throw new Error(`precios de gas: falta la columna ${k}`);
  }
  const serie = {};
  let desde = null;
  let hasta = null;
  for (let i = 1; i < lineas.length; i++) {
    const f = splitCsvLine(lineas[i]);
    if (f[c.contrato] !== 'TOTAL') continue;
    const mes = `${f[c.anio]}-${String(f[c.mes]).padStart(2, '0')}`;
    const v = Number(f[c.precio_ppp]);
    const cuenca = f[c.cuenca];
    (serie[cuenca] ||= {})[mes] = Number.isFinite(v) && v > 0 ? v : null;
    if (!desde || mes < desde) desde = mes;
    if (!hasta || mes > hasta) hasta = mes;
  }
  return {
    disponible: true,
    unidad: 'USD/MMBTU',
    columna: 'precio_ppp (precio promedio ponderado), contrato TOTAL',
    // 1 MMBTU ≈ 27,1 m³ de gas de 9.300 kcal/m³ ⇒ 1.000 m³ ≈ 36,9 MMBTU (aprox.)
    mmbtuPorMilM3: 36.9,
    desde,
    hasta,
    fuente,
    serie,
  };
}
