/**
 * fractura.mjs — "Datos de fractura de pozos de hidrocarburos (Adjunto IV)".
 *
 * Cada fila es una operación de fractura informada por la operadora. Un pozo
 * puede tener varias (re-fracturas o cargas por etapas), así que se agregan
 * por `idpozo`:
 *   etapas    suma de `cantidad_fracturas`
 *   arena_t   suma de arena nacional + importada (toneladas)
 *   agua_m3   suma de agua inyectada en la fractura (m³)
 *   rama_m    máxima longitud de rama horizontal informada (m)
 *   terminacion  tipo de terminación de la operación más reciente
 * Los valores se guardan TAL CUAL se publican: un campo vacío es `null`
 * (sin dato) y un 0 publicado queda como 0; la interpretación ("0 m de rama"
 * suele ser pozo vertical o dato no informado) se resuelve en la interfaz.
 */
import { readFileSync } from 'node:fs';
import { splitCsvLine } from './csv.mjs';

const numONull = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const suma = (a, b) => (a === null ? b : b === null ? a : a + b);
const r1 = (n) => (n === null ? null : Math.round(n * 10) / 10);

export function leerFractura(ruta) {
  const lineas = readFileSync(ruta, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const h = splitCsvLine(lineas[0]);
  const c = Object.fromEntries(h.map((k, i) => [k.trim(), i]));
  for (const k of ['idpozo', 'cantidad_fracturas', 'agua_inyectada_m3', 'longitud_rama_horizontal_m']) {
    if (c[k] === undefined) throw new Error(`fractura: falta la columna ${k}`);
  }
  const porPozo = new Map();
  for (let i = 1; i < lineas.length; i++) {
    const f = splitCsvLine(lineas[i]);
    const id = String(Number(f[c.idpozo]));
    if (id === 'NaN') continue;
    const arenaNac = numONull(f[c.arena_bombeada_nacional_tn]);
    const arenaImp = numONull(f[c.arena_bombeada_importada_tn]);
    const ev = {
      ini: f[c.fecha_inicio_fractura] || null,
      fin: f[c.fecha_fin_fractura] || null,
      etapas: numONull(f[c.cantidad_fracturas]),
      rama_m: numONull(f[c.longitud_rama_horizontal_m]),
      arena_t: suma(arenaNac, arenaImp),
      agua_m3: numONull(f[c.agua_inyectada_m3]),
      term: f[c.tipo_terminacion] || null,
    };
    let p = porPozo.get(id);
    if (!p) {
      p = {
        formacion: f[c.formacion_productiva] || null,
        reservorio: f[c.tipo_reservorio] || null,
        subtipo: f[c.subtipo_reservorio] || null,
        etapas: null,
        arena_t: null,
        arena_nac_t: null,
        arena_imp_t: null,
        agua_m3: null,
        co2_m3: null,
        rama_m: null,
        presion_max_psi: null,
        potencia_max_hp: null,
        terminacion: null,
        primera: null,
        ultima: null,
        eventos: [],
      };
      porPozo.set(id, p);
    }
    p.etapas = suma(p.etapas, ev.etapas);
    p.arena_t = suma(p.arena_t, ev.arena_t);
    p.arena_nac_t = suma(p.arena_nac_t, arenaNac);
    p.arena_imp_t = suma(p.arena_imp_t, arenaImp);
    p.agua_m3 = suma(p.agua_m3, ev.agua_m3);
    p.co2_m3 = suma(p.co2_m3, numONull(f[c.co2_inyectado_m3]));
    if (ev.rama_m !== null) p.rama_m = Math.max(p.rama_m ?? 0, ev.rama_m);
    const pres = numONull(f[c.presion_maxima_psi]);
    if (pres !== null) p.presion_max_psi = Math.max(p.presion_max_psi ?? 0, pres);
    const pot = numONull(f[c.potencia_equipos_fractura_hp]);
    if (pot !== null) p.potencia_max_hp = Math.max(p.potencia_max_hp ?? 0, pot);
    if (ev.ini && (!p.primera || ev.ini < p.primera)) p.primera = ev.ini;
    if (ev.ini && (!p.ultima || ev.ini >= p.ultima)) {
      p.ultima = ev.ini;
      p.terminacion = ev.term;
    } else if (!p.terminacion) p.terminacion = ev.term;
    p.eventos.push(ev);
  }
  for (const p of porPozo.values()) {
    for (const k of ['arena_t', 'arena_nac_t', 'arena_imp_t', 'agua_m3', 'co2_m3', 'rama_m']) p[k] = r1(p[k]);
    p.eventos.sort((a, b) => String(a.ini).localeCompare(String(b.ini)));
  }
  return { porPozo, filas: lineas.length - 1 };
}
