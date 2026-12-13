/** graficos.js — gráficos SVG reutilizables y ayudas de formato/escapado. */

export const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(n, dec = 0) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('es-AR', { maximumFractionDigits: dec });
}

/** Formato compacto para ejes (1,2 M / 345 k / 8,4). */
export function fmtCompacto(n) {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MM`;
  if (a >= 1e6) return `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${(n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 0 })} k`;
  return fmt(n, a > 0 && a < 10 ? 1 : 0);
}

function topeDe(max) {
  if (max <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(max)));
  const norm = max / mag;
  const elegido = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return elegido * mag;
}

/** Rejilla horizontal común a los gráficos (4 líneas + etiquetas del eje Y). */
function rejilla(ml, mt, iw, ih, tope, unidad) {
  let s = '';
  for (let i = 0; i <= 3; i++) {
    const v = (tope / 3) * i;
    const y = mt + ih - (v / tope) * ih;
    s += `<line class="chart__grid" x1="${ml}" y1="${y.toFixed(1)}" x2="${ml + iw}" y2="${y.toFixed(1)}"/>`;
    s += `<text class="chart__ejey" x="${ml - 5}" y="${(y + 3).toFixed(1)}">${fmtCompacto(v)}</text>`;
  }
  if (unidad) s += `<text class="chart__unidad" x="${ml - 5}" y="${mt - 1}" text-anchor="start">${esc(unidad)}</text>`;
  return s;
}

/** Etiquetas del eje X: respeta las etiquetas provistas (p. ej. solo años),
 *  y si no las hay marca una fracción uniforme para que no se pisen. */
function ejex(categorias, x, mt, ih, ml, iw) {
  const n = categorias.length;
  const conTexto = categorias.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  let mostrar;
  if (conTexto.length >= 1 && conTexto.length <= 14) mostrar = new Set(conTexto);
  else {
    const paso = Math.max(1, Math.ceil(n / 9));
    mostrar = new Set();
    for (let i = 0; i < n; i += paso) mostrar.add(i);
    mostrar.add(n - 1);
  }
  let s = `<line class="chart__eje" x1="${ml}" y1="${mt + ih}" x2="${ml + iw}" y2="${mt + ih}"/>`;
  let ultimoX = -Infinity;
  for (let i = 0; i < n; i++) {
    if (!mostrar.has(i) || !categorias[i]) continue;
    const xx = x(i);
    if (xx - ultimoX < 26 && i !== n - 1) continue; // demasiado pegadas
    ultimoX = xx;
    s += `<text class="chart__ejex" x="${xx.toFixed(1)}" y="${mt + ih + 13}">${esc(categorias[i])}</text>`;
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* líneas (con banda opcional para proyecciones)                       */
/* ------------------------------------------------------------------ */
/**
 * @param {{categorias:string[], series:{nombre:string,color:string,valores:(number|null)[],punteado?:boolean}[],
 *          alto?:number, unidad?:string, banda?:{desde:number,lo:number[],hi:number[]}}} cfg
 */
export function chartLineas({ categorias, series, alto = 170, unidad = '', banda = null, ancho = 360 }) {
  const ml = 44;
  const mr = 8;
  const mt = 14;
  const mb = 22;
  const iw = ancho - ml - mr;
  const ih = alto - mt - mb;

  let max = 0;
  for (const s of series) for (const v of s.valores) if (Number.isFinite(v) && v > max) max = v;
  if (banda) for (const v of banda.hi) if (Number.isFinite(v) && v > max) max = v;
  const tope = topeDe(max);

  const n = categorias.length;
  const x = (i) => ml + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));
  const y = (v) => mt + ih - (Math.max(0, v) / tope) * ih;

  let svg = `<svg class="chart" viewBox="0 0 ${ancho} ${alto}" role="img">`;
  svg += rejilla(ml, mt, iw, ih, tope, unidad);

  if (banda) {
    let arriba = '';
    let abajo = '';
    let abierto = false;
    for (let i = banda.desde; i < n; i++) {
      const hi = banda.hi[i];
      const lo = banda.lo[i];
      if (!Number.isFinite(hi) || !Number.isFinite(lo)) continue;
      arriba += `${abierto ? 'L' : 'M'}${x(i).toFixed(1)},${y(hi).toFixed(1)} `;
      abajo = `L${x(i).toFixed(1)},${y(lo).toFixed(1)} ` + abajo;
      abierto = true;
    }
    if (arriba) svg += `<path class="chart__banda" d="${arriba}${abajo}Z"/>`;
  }

  for (const s of series) {
    const dash = s.punteado ? ' stroke-dasharray="6 4"' : '';
    let d = '';
    let abierto = false;
    s.valores.forEach((v, i) => {
      if (!Number.isFinite(v)) {
        abierto = false;
        return;
      }
      d += `${abierto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
      abierto = true;
    });
    if (d) svg += `<path class="${dash ? 'chart__serie--punteada' : 'chart__serie'}"${dash ? '' : ' pathLength="1"'} d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${dash}/>`;
    if (n <= 40) {
      s.valores.forEach((v, i) => {
        if (!Number.isFinite(v)) return;
        svg += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" fill="${s.color}"><title>${esc(
          s.nombre
        )} · ${esc(categorias[i])}: ${fmt(v)} ${esc(unidad)}</title></circle>`;
      });
    }
  }

  svg += ejex(categorias, x, mt, ih, ml, iw);
  svg += '</svg>';
  return `<div class="chart">${svg}</div>`;
}

/* ------------------------------------------------------------------ */
/* barras agrupadas                                                    */
/* ------------------------------------------------------------------ */
export function chartBarras({ categorias, series, alto = 170, unidad = '', ancho = 360 }) {
  const ml = 44;
  const mr = 8;
  const mt = 14;
  const mb = 22;
  const iw = ancho - ml - mr;
  const ih = alto - mt - mb;

  let max = 0;
  for (const s of series) for (const v of s.valores) if (Number.isFinite(v) && v > max) max = v;
  const tope = topeDe(max);

  const n = categorias.length;
  const anchoCat = iw / Math.max(1, n);
  const gap = 3;
  const anchoBarra = Math.max(2, Math.min((anchoCat - gap * 2) / series.length, 18));
  const y = (v) => mt + ih - (Math.max(0, v) / tope) * ih;
  const xCat = (i) => ml + anchoCat * i;

  let svg = `<svg class="chart" viewBox="0 0 ${ancho} ${alto}" role="img">`;
  svg += rejilla(ml, mt, iw, ih, tope, unidad);

  categorias.forEach((cat, i) => {
    const base = xCat(i) + (anchoCat - anchoBarra * series.length) / 2;
    series.forEach((s, j) => {
      const v = s.valores[i];
      if (!Number.isFinite(v)) return;
      const h = Math.max(v > 0 ? 1 : 0, mt + ih - y(v));
      svg += `<rect class="chart__barra" x="${(base + j * anchoBarra).toFixed(1)}" y="${y(v).toFixed(1)}" width="${(anchoBarra - 1).toFixed(
        1
      )}" height="${h.toFixed(1)}" fill="${s.color}"><title>${esc(s.nombre)} · ${esc(cat)}: ${fmt(v)} ${esc(
        unidad
      )}</title></rect>`;
    });
  });

  const x = (i) => xCat(i) + anchoCat / 2;
  svg += ejex(categorias, x, mt, ih, ml, iw);
  svg += '</svg>';
  return `<div class="chart">${svg}</div>`;
}

/** Barras mensuales de un solo año/serie (reutiliza chartBarras). */
export function chartMensual({ valores, color, etiqueta, unidad = 'm³' }) {
  return chartBarras({ categorias: MES, series: [{ nombre: etiqueta, color, valores }], alto: 150, unidad });
}

/* ------------------------------------------------------------------ */
/* proyección: histórico mensual + futuro con banda e incertidumbre    */
/* ------------------------------------------------------------------ */
/**
 * @param {{hist:{t:number,y:number}[], fut:{t:number,y:number,lo:number|null,hi:number|null}[],
 *          inicio:{anio:number,mes:number}, unidad?:string, colorHist?:string, colorFut?:string}} cfg
 */
export function chartProyeccion({
  hist,
  fut,
  inicio,
  unidad = 'm³/mes',
  colorHist = '#1f2a30',
  colorFut = '#2f6fb0',
  ancho = 360,
  alto = 190,
}) {
  const ml = 46;
  const mr = 8;
  const mt = 14;
  const mb = 22;
  const iw = ancho - ml - mr;
  const ih = alto - mt - mb;

  const tMax = fut.length ? fut[fut.length - 1].t : hist.length ? hist[hist.length - 1].t : 0;
  const tMin = 0;
  const span = Math.max(1, tMax - tMin);

  let max = 0;
  for (const p of hist) if (p.y > max) max = p.y;
  for (const p of fut) {
    if (p.y > max) max = p.y;
    if (Number.isFinite(p.hi) && p.hi > max) max = p.hi;
  }
  const tope = topeDe(max);

  const x = (t) => ml + ((t - tMin) / span) * iw;
  const y = (v) => mt + ih - (Math.max(0, v) / tope) * ih;

  let svg = `<svg class="chart" viewBox="0 0 ${ancho} ${alto}" role="img">`;
  svg += rejilla(ml, mt, iw, ih, tope, unidad);

  // región proyectada
  const tHist = hist.length ? hist[hist.length - 1].t : 0;
  if (fut.length) {
    svg += `<rect class="chart__sombra" x="${x(tHist).toFixed(1)}" y="${mt}" width="${(x(tMax) - x(tHist)).toFixed(
      1
    )}" height="${ih}"/>`;
    svg += `<line class="chart__division" x1="${x(tHist).toFixed(1)}" y1="${mt}" x2="${x(tHist).toFixed(
      1
    )}" y2="${mt + ih}"/>`;
    svg += `<text class="chart__etq-fut" x="${(x(tHist) + 5).toFixed(1)}" y="${mt + 10}">estimación →</text>`;
  }

  // intervalo de incertidumbre
  if (fut.some((p) => Number.isFinite(p.hi))) {
    let arriba = '';
    let abajo = '';
    for (const p of fut) {
      if (!Number.isFinite(p.hi) || !Number.isFinite(p.lo)) continue;
      arriba += `${arriba ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.hi).toFixed(1)} `;
      abajo = `L${x(p.t).toFixed(1)},${y(p.lo).toFixed(1)} ` + abajo;
    }
    if (arriba) svg += `<path class="chart__banda" d="${arriba}${abajo}Z"/>`;
  }

  // histórico
  let d = '';
  hist.forEach((p, i) => {
    d += `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.y).toFixed(1)} `;
  });
  if (d) svg += `<path class="chart__serie" pathLength="1" d="${d}" fill="none" stroke="${colorHist}" stroke-width="2" stroke-linejoin="round"/>`;

  // proyección (discontinua)
  if (fut.length) {
    let df = '';
    fut.forEach((p, i) => {
      df += `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.y).toFixed(1)} `;
    });
    svg += `<path d="${df}" fill="none" stroke="${colorFut}" stroke-width="2" stroke-dasharray="6 4" stroke-linejoin="round"/>`;
  }

  // eje X con ticks anuales
  svg += `<line class="chart__eje" x1="${ml}" y1="${mt + ih}" x2="${ml + iw}" y2="${mt + ih}"/>`;
  const anioDeT = (t) => inicio.anio + Math.floor((inicio.mes + t) / 12);
  const visto = new Set();
  const pasoAnio = Math.max(1, Math.ceil((anioDeT(tMax) - anioDeT(tMin) + 1) / 9));
  for (let t = 0; t <= tMax; t++) {
    if ((inicio.mes + t) % 12 !== 0) continue;
    const a = anioDeT(t);
    if (a % pasoAnio !== 0 || visto.has(a)) continue;
    visto.add(a);
    svg += `<text class="chart__ejex" x="${x(t).toFixed(1)}" y="${mt + ih + 13}">${a}</text>`;
  }
  svg += '</svg>';
  return `<div class="chart">${svg}</div>`;
}

/* ------------------------------------------------------------------ */
/* listas y tablas                                                     */
/* ------------------------------------------------------------------ */
/** Lista de barras horizontales (distribuciones), con "Otras" si sobran filas. */
export function listaBarras(items, { unidad = '', maximo = 6, color = 'var(--acento-dato)' } = {}) {
  const conDatos = items.filter((i) => Number.isFinite(i.valor) && i.valor > 0);
  if (!conDatos.length) return '<p class="nota">Sin datos para mostrar.</p>';
  let top = conDatos.slice(0, maximo);
  const resto = conDatos.slice(maximo);
  if (resto.length) {
    const sumaResto = resto.reduce((s, i) => s + i.valor, 0);
    top = [...top, { etiqueta: `Otras (${resto.length})`, valor: sumaResto, color: '#93a0b4' }];
  }
  const max = Math.max(...top.map((i) => i.valor), 1);
  return `<div class="barras-lista">${top
    .map(
      (i) => `<div class="bl-fila" title="${esc(i.etiqueta)}: ${fmt(i.valor)}${esc(unidad)}">
      <span class="bl-etq">${esc(i.etiqueta)}</span>
      <span class="bl-barra"><i style="width:${Math.max(2, (i.valor / max) * 100).toFixed(
        1
      )}%;background:${i.color || color}"></i></span>
      <span class="bl-val">${fmt(i.valor)}</span>
    </div>`
    )
    .join('')}</div>`;
}

/** Tabla simple con encabezado. `filas` = arrays de celdas (ya formateadas). */
export function tablaHtml({ cabeceras, filas }) {
  if (!filas.length) return '<p class="nota">Sin datos para la tabla.</p>';
  return `<div class="ap-tabla-wrap"><table class="ap-tabla">
    <thead><tr>${cabeceras.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${filas
      .map((f) => `<tr>${f.map((c) => `<td>${c}</td>`).join('')}</tr>`)
      .join('')}</tbody>
  </table></div>`;
}

/** Leyenda: estática, o interactiva (con `ocultas`: Set de índices) para
 *  ocultar/mostrar series con un clic. */
export function leyendaHtml(series, ocultas = null) {
  if (series.length < 2) return '';
  const items = series
    .map((s, i) => {
      const chip = `<i class="chart__swatch" style="background:${s.color}"></i>${esc(s.nombre)}`;
      return ocultas
        ? `<button type="button" class="lg-btn${ocultas.has(i) ? ' apagada' : ''}" data-serie="${i}" title="Mostrar u ocultar ${esc(s.nombre)}">${chip}</button>`
        : `<span class="lg-btn">${chip}</span>`;
    })
    .join('');
  return `<div class="chart__leyenda">${items}</div>`;
}
