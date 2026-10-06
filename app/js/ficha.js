/** ficha.js — panel con la información del pozo seleccionado + producción histórica. */

import { serieDe } from './data.js';
import { colorPorTipo } from './colors.js';

const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const $ = (id) => document.getElementById(id);

export function crearFicha() {
  const panel = $('ficha');
  const cont = $('ficha-contenido');
  $('ficha-cerrar').addEventListener('click', () => ocultar());

  function ocultar() {
    panel.hidden = true;
    cont.innerHTML = '';
  }

  /**
   * Muestra la ficha de un pozo.
   * @param {object} p          propiedades del pozo
   * @param {string[]} anios    años con producción disponible (meta.productionYears)
   */
  async function mostrar(p, aniosDisponibles) {
    const anios = [...(aniosDisponibles || [])].sort((a, b) => a - b);
    panel.hidden = false;
    cont.innerHTML = plantilla(p, anios);

    const caja = cont.querySelector('#produccion');
    const sel = cont.querySelector('#prod-anio');

    caja.innerHTML = '<div class="cargando-mini">Cargando producción…</div>';

    // año por defecto: el más reciente en el que el pozo tenga datos
    let serie = null;
    let fallo = false;
    let anioSel = anios.length ? anios[anios.length - 1] : null;
    for (let i = anios.length - 1; i >= 0 && !serie; i--) {
      try {
        serie = await serieDe(p.id, anios[i]);
      } catch {
        fallo = true;
        break;
      }
      if (serie) anioSel = anios[i];
    }

    if (sel && anioSel != null) sel.value = String(anioSel);
    caja.innerHTML = fallo
      ? '<div class="vacio">No se pudo cargar la producción.</div>'
      : serie
        ? grafico(serie)
        : vacio(anios);

    if (sel) {
      sel.addEventListener('change', async () => {
        const anio = sel.value;
        caja.innerHTML = '<div class="cargando-mini">Cargando producción…</div>';
        try {
          const s = await serieDe(p.id, anio);
          caja.innerHTML = s ? grafico(s) : `<div class="vacio">Sin producción registrada en ${anio}.</div>`;
        } catch {
          caja.innerHTML = '<div class="vacio">No se pudo cargar la producción.</div>';
        }
      });
    }
  }

  return { mostrar, ocultar, visible: () => !panel.hidden };
}

/* ---------------------------------------------------------------- */
function plantilla(p, anios) {
  const fila = (k, v, cls = '') =>
    v === null || v === undefined || v === ''
      ? ''
      : `<dt>${k}</dt><dd${cls ? ` class="${cls}"` : ''}>${esc(v)}</dd>`;

  const campos = [
    ['Yacimiento', p.yac],
    ['Área', p.area],
    ['Provincia', p.prov],
    ['Cuenca', p.cua],
    ['Formación', p.form],
  ].map(([k, v]) => fila(k, v));

  const datos = [
    ['Profundidad', p.prof, 'numerico'],
    ['Sistema de extracción', p.ext],
    ['Clasificación', p.cls],
    ['Inicio de actividades', p.ini],
    ['ID de pozo', p.id, 'numerico'],
  ].map(([k, v, c]) => fila(k, v, c));

  const selAnio =
    anios.length > 1
      ? `<select id="prod-anio" class="sel-anio" aria-label="Año de producción">
          ${anios.map((a) => `<option value="${a}">${a}</option>`).join('')}
        </select>`
      : '';

  return `
    <h2 class="ficha__sigla">${esc(p.sigla || 'Pozo sin sigla')}</h2>
    <div class="ficha__empresa">${esc(p.emp || '')}</div>
    <div class="ficha__badges">
      <span class="badge badge--tipo" style="--tipo:${colorPorTipo(p.tipo)}">${esc(p.tipo || 'Sin tipo')}</span>
      <span class="badge">${esc(p.est || 'Sin estado')}</span>
    </div>

    <div class="ficha__seccion">Ubicación</div>
    <dl class="datos">${campos.join('')}</dl>

    <div class="ficha__seccion">Datos del pozo</div>
    <dl class="datos">${datos.join('')}</dl>

    <div class="ficha__seccion">
      <span>Producción mensual</span>${selAnio}
    </div>
    <div id="produccion"></div>
  `;
}

function vacio(anios) {
  if (!anios.length) return '<div class="vacio">Sin producción registrada.</div>';
  const rango =
    anios.length <= 3 ? anios.join(', ') : `${anios[0]}–${anios[anios.length - 1]}`;
  return `<div class="vacio">Sin producción registrada (${rango}).</div>`;
}

/* ---------------------------------------------------------------- */
/** Gráfico de barras (petróleo + gas) en SVG, sin dependencias. */
function grafico(serie) {
  const pet = serie.pet;
  const gas = serie.gas;
  const max = Math.max(1, ...pet, ...gas);
  const tope = redondearArriba(max);

  const W = 340;
  const H = 168;
  const ml = 46;
  const mr = 6;
  const mt = 8;
  const mb = 22;
  const ancho = W - ml - mr;
  const alto = H - mt - mb;
  const banda = ancho / 12;
  const bw = Math.max(3, banda / 2 - 2);

  const y = (v) => mt + alto - (v / tope) * alto;

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Producción mensual">`;

  // grilla + eje Y
  for (let i = 0; i <= 3; i++) {
    const v = (tope / 3) * i;
    const yy = y(v);
    svg += `<line x1="${ml}" y1="${yy}" x2="${W - mr}" y2="${yy}" stroke="#e9edf2" stroke-width="1"/>`;
    svg += `<text x="${ml - 6}" y="${yy + 3}" text-anchor="end" font-size="9" fill="#93a0b4">${compacto(v)}</text>`;
  }

  // barras
  for (let m = 0; m < 12; m++) {
    const x0 = ml + banda * m + banda / 2;
    const p = pet[m] || 0;
    const g = gas[m] || 0;
    svg += barra(x0 - bw - 1, y(p), bw, mt + alto - y(p), '#e8a13a', `${MES[m]} · petróleo: ${fmt(p)} m³`);
    svg += barra(x0 + 1, y(g), bw, mt + alto - y(g), '#3b82f6', `${MES[m]} · gas: ${fmt(g)} m³`);
    svg += `<text x="${x0}" y="${H - 8}" text-anchor="middle" font-size="9" fill="#93a0b4">${MES[m][0]}</text>`;
  }

  svg += `<line x1="${ml}" y1="${mt + alto}" x2="${W - mr}" y2="${mt + alto}" stroke="#d7dce2"/>`;
  svg += '</svg>';

  const sumaPet = pet.reduce((a, b) => a + b, 0);
  const sumaGas = gas.reduce((a, b) => a + b, 0);

  return `
    <div class="chart__leyenda">
      <span><i class="chart__swatch" style="background:#e8a13a"></i>Petróleo</span>
      <span><i class="chart__swatch" style="background:#3b82f6"></i>Gas</span>
      <span class="chart__anio">${serie.anio} · m³/mes</span>
    </div>
    <div class="chart">${svg}</div>
    <div class="chart__resumen">
      <div class="res-pet">Petróleo acumulado<b>${fmt(sumaPet)} m³</b></div>
      <div>Gas acumulado<b>${fmt(sumaGas)} m³</b></div>
    </div>
  `;
}

function barra(x, y, w, h, color, titulo) {
  if (h <= 0) return '';
  return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(
    1
  )}" fill="${color}" rx="1"><title>${titulo}</title></rect>`;
}

const fmt = (n) => Math.round(n).toLocaleString('es-AR');

function compacto(v) {
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}k`;
  return String(Math.round(v));
}

function redondearArriba(v) {
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
