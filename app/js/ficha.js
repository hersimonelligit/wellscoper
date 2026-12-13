/**
 * ficha.js — ficha del pozo seleccionado, organizada en pestañas:
 *   General · Producción · Geología · Agua y fractura · Economía
 *
 * Los datos detallados (atributos Cap. IV, fractura, historia mensual) se
 * bajan al abrir el pozo (`cargarDetalle`); promedios y precios, al abrir la
 * pestaña que los usa. Regla de presentación: si un dato no está publicado se
 * muestra "Sin datos publicados", nunca un cero.
 */

import { cargarDetalle, cargarPromedios, cargarPrecios } from './data.js';
import { colorPorTipo, SERIE } from './colors.js';
import { chartLineas, chartBarras, esc, fmt, MES, tablaHtml } from './graficos.js';
import { proyectar } from './forecast.js';
import { formacion as refFormacion } from './formaciones.js';

const $ = (id) => document.getElementById(id);

export const PESTANAS = [
  { id: 'general', nombre: 'General' },
  { id: 'produccion', nombre: 'Producción' },
  { id: 'geologia', nombre: 'Geología' },
  { id: 'agua', nombre: 'Agua y fractura' },
  { id: 'economia', nombre: 'Economía' },
];

/** Variables de producción: unidad según el Capítulo IV (gas en miles de m³). */
const VARS = {
  pet: { nombre: 'Petróleo', unidad: 'm³', color: SERIE.pet },
  gas: { nombre: 'Gas', unidad: 'mil m³', color: SERIE.gas },
  agua: { nombre: 'Agua producida', unidad: 'm³', color: SERIE.agua },
  iny_agua: { nombre: 'Agua inyectada', unidad: 'm³', color: SERIE.iny_agua },
};

const SIN_DATOS = '<span class="sin-datos">Sin datos publicados</span>';

/**
 * @param {{meta: object, onDetalle?: (props, detalle|null) => void, onCerrar?: () => void}} opts
 */
export function crearFicha({ meta, onDetalle = () => {}, onCerrar = () => {} } = {}) {
  const panel = $('ficha');
  const cont = $('ficha-contenido');
  const corte = meta?.datosActualizadosA || meta?.corteMensual || null;
  const porArchivo = meta?.detalle?.pozosPorArchivo || 1000;

  const estado = { p: null, det: null, tab: 'general', variable: 'pet', token: 0 };

  function ocultar() {
    estado.token++;
    estado.p = null;
    estado.det = null;
    panel.hidden = true;
    cont.innerHTML = '';
    onCerrar();
  }

  async function mostrar(p) {
    const token = ++estado.token;
    estado.p = p;
    estado.det = null;
    estado.variable = 'pet';
    panel.hidden = false;
    cont.innerHTML = cabecera(p) + barraPestanas(estado.tab) + '<div id="ficha-pestana" class="ficha-pestana" role="tabpanel"></div>';
    enlazarPestanas();
    pintarCargando();

    let det = null;
    try {
      det = await cargarDetalle(p.id, porArchivo);
    } catch (err) {
      console.warn('[ficha]', err);
    }
    if (token !== estado.token) return;
    estado.det = det;
    onDetalle(p, det);
    // variable por defecto: el fluido principal del pozo
    const s = det?.prod;
    if (s) estado.variable = /gas/i.test(p.tipo || '') || (suma(s.pet) === 0 && suma(s.gas) > 0) ? 'gas' : 'pet';
    await pintarPestana();
  }

  function enlazarPestanas() {
    const barra = cont.querySelector('.ficha-tabs');
    barra.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) elegir(b.dataset.tab);
    });
    barra.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const i = PESTANAS.findIndex((t) => t.id === estado.tab);
      const j = (i + (e.key === 'ArrowRight' ? 1 : PESTANAS.length - 1)) % PESTANAS.length;
      elegir(PESTANAS[j].id);
      barra.querySelector(`[data-tab="${PESTANAS[j].id}"]`)?.focus();
      e.preventDefault();
    });
  }

  async function elegir(tab) {
    if (!PESTANAS.some((t) => t.id === tab)) return;
    estado.tab = tab;
    for (const b of cont.querySelectorAll('.ficha-tabs [data-tab]')) {
      const activa = b.dataset.tab === tab;
      b.classList.toggle('activa', activa);
      b.setAttribute('aria-selected', String(activa));
      b.tabIndex = activa ? 0 : -1;
    }
    if (estado.p) await pintarPestana();
  }

  function pintarCargando() {
    const caja = $('ficha-pestana');
    if (caja) caja.innerHTML = '<div class="cargando-mini">Cargando datos del pozo…</div>';
  }

  async function pintarPestana() {
    const caja = $('ficha-pestana');
    if (!caja || !estado.p) return;
    const token = estado.token;
    const tab = estado.tab;
    let html;
    try {
      html = await RENDER[tab]({ p: estado.p, det: estado.det, corte, variable: estado.variable });
    } catch (err) {
      console.error('[ficha]', err);
      html = '<div class="vacio">No se pudo mostrar esta sección.</div>';
    }
    if (token !== estado.token || tab !== estado.tab) return; // llegó tarde
    caja.innerHTML = html;
    caja.dataset.tab = tab;
    // selector de variable (pestaña Producción)
    caja.querySelectorAll('[data-var]').forEach((b) =>
      b.addEventListener('click', () => {
        estado.variable = b.dataset.var;
        pintarPestana();
      })
    );
  }

  $('ficha-cerrar').addEventListener('click', () => ocultar());

  return {
    mostrar,
    ocultar,
    elegir,
    visible: () => !panel.hidden,
    pestana: () => estado.tab,
  };
}

/* ================================================================== */
/* cabecera y barra de pestañas                                        */
/* ================================================================== */
function cabecera(p) {
  return `
    <h2 class="ficha__sigla">${esc(p.sigla || 'Pozo sin sigla')}</h2>
    <div class="ficha__empresa">${esc(p.emp || '')}</div>
    <div class="ficha__badges">
      <span class="badge badge--tipo" style="--tipo:${colorPorTipo(p.tipo)}">${esc(p.tipo || 'Sin tipo')}</span>
      <span class="badge">${esc(p.est || 'Sin estado')}</span>
    </div>`;
}

function barraPestanas(activa) {
  return `<div class="ficha-tabs" role="tablist" aria-label="Secciones de la ficha">${PESTANAS.map(
    (t) =>
      `<button type="button" role="tab" data-tab="${t.id}" class="${t.id === activa ? 'activa' : ''}" aria-selected="${
        t.id === activa
      }" tabindex="${t.id === activa ? 0 : -1}">${t.nombre}</button>`
  ).join('')}</div>`;
}

/* ================================================================== */
/* utilidades                                                          */
/* ================================================================== */
const vacio = (v) => v === null || v === undefined || v === '';

/** Filas de una lista de definición; un valor vacío se muestra como "Sin datos publicados". */
function dl(filas) {
  return `<dl class="datos">${filas
    .filter(Boolean)
    .map(([k, v, cls]) => `<dt>${esc(k)}</dt><dd${cls ? ` class="${cls}"` : ''}>${vacio(v) ? SIN_DATOS : esc(v)}</dd>`)
    .join('')}</dl>`;
}

const seccion = (t, extra = '') => `<div class="ficha__seccion"><span>${esc(t)}</span>${extra}</div>`;

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'. */
const fecha = (s) => (typeof s === 'string' && s.length >= 10 ? s.slice(0, 10).split('-').reverse().join('/') : s ?? null);

/** 'AAAA-MM' → 'Ene 2024'. */
const mesLargo = (k) => (k ? `${MES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}` : '—');

function sumarMes(k, n) {
  const a = Number(k.slice(0, 4));
  const m = Number(k.slice(5, 7)) - 1 + n;
  const aa = a + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${aa}-${String(mm + 1).padStart(2, '0')}`;
}

/**
 * Serie mensual del pozo recortada al último mes completo (`corte`).
 * @returns {{meses: string[], valores: Object<string, number[]>} | null}
 */
function serieRecortada(prod, corte) {
  if (!prod || !prod.desde) return null;
  const n = prod.pet?.length || 0;
  const meses = [];
  for (let i = 0; i < n; i++) {
    const k = sumarMes(prod.desde, i);
    if (corte && k > corte) break;
    meses.push(k);
  }
  if (!meses.length) return null;
  const valores = {};
  for (const v of Object.keys(VARS)) if (prod[v]) valores[v] = prod[v].slice(0, meses.length);
  return { meses, valores };
}

/** Etiquetas del eje X: el año en cada enero (o en el primer mes). */
const etiquetasAnio = (meses) => meses.map((k, i) => (k.endsWith('-01') || i === 0 ? k.slice(0, 4) : ''));

const suma = (a) => (a || []).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);

/* ================================================================== */
/* 1. General                                                          */
/* ================================================================== */
async function tabGeneral({ p, det }) {
  const c = det?.capIV || {};
  const filas = [
    ['Sigla', p.sigla],
    ['Empresa operadora', p.emp || c.empresa],
    c.empresa && p.emp && c.empresa !== p.emp ? ['Empresa (Cap. IV)', c.empresa] : null,
    ['Área / concesión', c.areapermisoconcesion ? `${c.areapermisoconcesion} (${c.idareapermisoconcesion})` : p.area],
    ['Yacimiento', c.areayacimiento ? `${c.areayacimiento} (${c.idareayacimiento})` : p.yac],
    ['Cuenca', p.cua || c.cuenca],
    ['Provincia', p.prov || c.provincia],
    ['Tipo de pozo', p.tipo || c.tipopozo],
    ['Estado', p.est || c.tipoestado],
    ['Fecha de inicio', fecha(p.ini)],
    ['Sistema de extracción', p.ext || c.tipoextraccion],
    ['Clasificación', [...new Set([p.cls || c.clasificacion, det?.shp?.subcls || c.subclasificacion].filter(Boolean))].join(' · ')],
    ['ID de pozo', String(p.id), 'numerico'],
  ];
  const fuente = c.ultimoMes
    ? `Padrón de pozos (shapefile) y declaración Cap. IV de ${mesLargo(c.ultimoMes)}.`
    : 'Padrón de pozos (shapefile). El pozo no tiene declaraciones de producción 2020 en adelante.';
  return `${seccion('Datos generales')}${dl(filas)}<p class="nota">${esc(fuente)}</p>`;
}

/* ================================================================== */
/* 2. Producción y rendimiento                                          */
/* ================================================================== */
async function tabProduccion({ p, det, corte, variable }) {
  const s = serieRecortada(det?.prod, corte);
  if (!s) {
    return `${seccion('Producción')}<div class="vacio">Sin producción publicada desde 2020${corte ? ` (hasta ${mesLargo(corte)})` : ''}.</div>`;
  }
  const disponibles = ['pet', 'gas', 'agua'].filter((v) => s.valores[v]);
  const v = disponibles.includes(variable) ? variable : disponibles[0];
  const def = VARS[v];
  const vals = s.valores[v];

  // promedios de su yacimiento y de su formación (por pozo productivo)
  const c = det?.capIV || {};
  const comp = [];
  if (v === 'pet' || v === 'gas') {
    const [py, pf] = await Promise.all([
      cargarPromedios('yacimiento').catch(() => null),
      cargarPromedios('formacion').catch(() => null),
    ]);
    const alinear = (prom, clave, nombre, color) => {
      const g = prom?.grupos?.[clave];
      if (!g) return null;
      const idx = new Map(prom.meses.map((m, i) => [m, i]));
      return { nombre, color, punteado: true, valores: s.meses.map((m) => (idx.has(m) ? g[v][idx.get(m)] : null)) };
    };
    const yac = alinear(py, c.idareayacimiento, `Promedio yacimiento ${c.areayacimiento || ''}`.trim(), SERIE.yacimiento);
    const form = alinear(pf, (c.formacion || '').toLowerCase(), `Promedio formación ${c.formacion || ''}`.trim(), SERIE.formacion);
    if (yac) comp.push(yac);
    if (form) comp.push(form);
  }

  const series = [{ nombre: def.nombre, color: def.color, valores: vals }, ...comp];
  const grafico = chartLineas({ categorias: etiquetasAnio(s.meses), series, unidad: `${def.unidad}/mes`, alto: 180 });
  const leyenda = `<div class="chart__leyenda chart__leyenda--wrap">${series
    .map((x) => `<span><i class="chart__swatch${x.punteado ? ' chart__swatch--punteado' : ''}" style="background:${x.color};color:${x.color}"></i>${esc(x.nombre)}</span>`)
    .join('')}</div>`;

  // métricas
  const acum = suma(vals);
  let iPico = -1;
  vals.forEach((x, i) => {
    if (x > 0 && (iPico < 0 || x > vals[iPico])) iPico = i;
  });
  const ultimo = vals[vals.length - 1];
  const ult12 = vals.slice(-12);
  const prom12 = ult12.length ? suma(ult12) / ult12.length : null;
  const filasComp = comp.map((x) => {
    const pv = x.valores.slice(-12).filter(Number.isFinite);
    const media = pv.length ? suma(pv) / pv.length : null;
    const ratio = media && prom12 !== null ? prom12 / media : null;
    return [
      x.nombre.replace('Promedio ', 'Vs. promedio '),
      ratio === null ? null : `${fmt(ratio, 2)}× (${fmt(prom12, 1)} vs ${fmt(media, 1)} ${def.unidad}/mes, últimos 12 meses)`,
    ];
  });

  // declinación (Arps exponencial, desde el pico)
  let decl = '<p class="nota">No hay meses suficientes después del pico para estimar la declinación (mínimo 12).</p>';
  if (iPico >= 0) {
    const puntos = [];
    for (let i = iPico; i < vals.length; i++) if (vals[i] > 0) puntos.push({ t: i - iPico, y: vals[i] });
    const r = proyectar(puntos, { modelo: 'exponencial', horizonteMeses: 12 });
    if (r.ok) {
      decl = `${dl([
        [r.resumen.clave, r.resumen.valor],
        ['Ajuste (R²)', fmt(r.r2, 2)],
        ['Meses usados', `${r.nDatos} (desde el pico, ${mesLargo(s.meses[iPico])})`],
      ])}<p class="nota nota--est"><b>Estimación</b>: declinación exponencial de Arps (q = q₀·e^(−D·t)) ajustada por mínimos cuadrados sobre ln q; no es un dato oficial.</p>`;
    }
  }

  const chips = disponibles
    .map((x) => `<button type="button" class="var-chip${x === v ? ' activa' : ''}" data-var="${x}">${VARS[x].nombre}</button>`)
    .join('');

  return `
    ${seccion('Producción mensual', `<span class="var-chips">${chips}</span>`)}
    ${leyenda}
    ${grafico}
    <p class="nota">${mesLargo(s.meses[0])} – ${mesLargo(s.meses.at(-1))} (meses con datos del pozo; extracto publicado hasta ${mesLargo(corte)})${
      comp.length ? ' · promedios por pozo productivo del grupo en cada mes' : ''
    }.</p>
    ${seccion('Rendimiento')}
    ${dl([
      [`Acumulada ${s.meses[0].slice(0, 4)}–${s.meses.at(-1).slice(0, 4)}`, `${fmt(acum)} ${def.unidad}`, 'numerico'],
      ['Pico mensual', iPico >= 0 ? `${fmt(vals[iPico], 1)} ${def.unidad} (${mesLargo(s.meses[iPico])})` : null, 'numerico'],
      ['Último mes con datos', `${fmt(ultimo, 1)} ${def.unidad} (${mesLargo(s.meses.at(-1))})`, 'numerico'],
      ...filasComp,
    ])}
    <p class="nota">La acumulada cubre solo el período publicado en el extracto (desde 2020), no la vida completa del pozo.</p>
    ${seccion('Declinación')}
    ${decl}`;
}

/* ================================================================== */
/* 3. Geología                                                         */
/* ================================================================== */
async function tabGeologia({ p, det }) {
  const c = det?.capIV || {};
  const shp = det?.shp || {};
  const nombreForm = c.formacion || p.form;
  const tipoRec = c.tipo_de_recurso || shp.tipo_recurso;
  const subTipo = c.sub_tipo_recurso || (shp.sub_tipo_recurso && shp.sub_tipo_recurso !== 'No informado' ? shp.sub_tipo_recurso : null);
  const profCap = c.profundidad && Number(c.profundidad) > 0 ? `${fmt(Number(c.profundidad))} m` : null;

  const datos = dl([
    ['Formación productiva', nombreForm ? `${nombreForm}${c.formprod ? ` (${c.formprod})` : ''}` : null],
    p.form && c.formacion && p.form.toLowerCase() !== c.formacion.toLowerCase() ? ['Formación (padrón)', p.form] : null,
    ['Profundidad (padrón)', p.prof, 'numerico'],
    ['Profundidad declarada (Cap. IV)', profCap, 'numerico'],
    ['Tipo de recurso', tipoRec ? `${tipoRec[0]}${tipoRec.slice(1).toLowerCase()}` : null],
    ['Subtipo', subTipo],
    ['Cuenca', p.cua || c.cuenca],
  ]);

  const ref = refFormacion(nombreForm);
  const bloque = ref
    ? `<div class="referencial">
        <div class="referencial__cab"><b>${esc(nombreForm)}</b><span class="tag-ref">Referencial por formación</span></div>
        ${dl([
          ['Cuenca', ref.cuenca],
          ['Edad', ref.edad],
          ['Litología', ref.litologia],
          ['Ambiente', ref.ambiente],
          ['Rol', ref.rol],
        ])}
        <p class="nota">Descripción general de la formación en su cuenca, <b>no un dato medido en este pozo</b>. Fuentes: ${ref.fuentesTexto
          .map(esc)
          .join('; ')}.</p>
      </div>`
    : `<div class="vacio">Sin descripción de referencia para la formación ${nombreForm ? `“${esc(nombreForm)}”` : 'declarada'}.</div>`;

  return `${seccion('Datos del pozo')}${datos}${seccion('Descripción litológica')}${bloque}`;
}

/* ================================================================== */
/* 4. Agua y fractura                                                   */
/* ================================================================== */
async function tabAgua({ det, corte }) {
  // --- fractura (Adjunto IV) ---
  let frac;
  if (!det || det.fractura === undefined) {
    frac = '<div class="vacio">El dataset de fractura no está disponible en esta versión de los datos.</div>';
  } else if (det.fractura === null) {
    frac = `<div class="vacio">Sin datos publicados de fractura para este pozo (Adjunto IV).</div>`;
  } else {
    const f = det.fractura;
    const rama = f.rama_m === null ? null : f.rama_m === 0 ? '0 m (vertical o no informada)' : `${fmt(f.rama_m)} m`;
    const arena =
      f.arena_t === null ? null : `${fmt(f.arena_t, 1)} t${f.arena_t > 0 ? ` (nacional ${fmt(f.arena_nac_t ?? 0, 1)} · importada ${fmt(f.arena_imp_t ?? 0, 1)})` : ''}`;
    frac = dl([
      ['Etapas de fractura', f.etapas === null ? null : fmt(f.etapas), 'numerico'],
      ['Rama horizontal', rama, 'numerico'],
      ['Tipo de terminación', f.terminacion],
      ['Arena', arena, 'numerico'],
      ['Agua de fractura', f.agua_m3 === null ? null : `${fmt(f.agua_m3, 1)} m³`, 'numerico'],
      ['Período', f.primera ? (f.primera === f.ultima ? fecha(f.primera) : `${fecha(f.primera)} – ${fecha(f.ultima)}`) : null],
      ['Presión máxima', f.presion_max_psi ? `${fmt(f.presion_max_psi)} psi` : null, 'numerico'],
      ['Formación fracturada', f.formacion],
    ]);
    if (f.eventos?.length > 1) {
      frac += tablaHtml({
        cabeceras: ['Inicio', 'Etapas', 'Arena (t)', 'Agua (m³)'],
        filas: f.eventos.map((e) => [fecha(e.ini) || '—', fmt(e.etapas), e.arena_t === null ? '—' : fmt(e.arena_t, 1), e.agua_m3 === null ? '—' : fmt(e.agua_m3, 1)]),
      });
    }
    frac += '<p class="nota">Fuente: Datos de fractura de pozos de hidrocarburos (Adjunto IV), Secretaría de Energía. Valores sumados sobre todas las operaciones informadas.</p>';
  }

  // --- agua producida e inyectada mes a mes ---
  const s = serieRecortada(det?.prod, corte);
  let agua;
  const tieneAgua = s && suma(s.valores.agua) > 0;
  const tieneIny = s && suma(s.valores.iny_agua) > 0;
  if (!tieneAgua && !tieneIny) {
    agua = '<div class="vacio">Sin datos publicados de agua producida ni inyectada desde 2020.</div>';
  } else {
    const series = [];
    if (tieneAgua) series.push({ nombre: VARS.agua.nombre, color: VARS.agua.color, valores: s.valores.agua });
    if (tieneIny) series.push({ nombre: VARS.iny_agua.nombre, color: VARS.iny_agua.color, valores: s.valores.iny_agua });
    agua = `<div class="chart__leyenda">${series
      .map((x) => `<span><i class="chart__swatch" style="background:${x.color}"></i>${x.nombre}</span>`)
      .join('')}</div>${chartLineas({ categorias: etiquetasAnio(s.meses), series, unidad: 'm³/mes', alto: 170 })}${dl([
      ['Agua producida acumulada', tieneAgua ? `${fmt(suma(s.valores.agua))} m³` : null, 'numerico'],
      ['Agua inyectada acumulada', tieneIny ? `${fmt(suma(s.valores.iny_agua))} m³` : null, 'numerico'],
    ])}`;
  }

  return `${seccion('Fractura')}${frac}${seccion('Agua producida e inyectada')}${agua}`;
}

/* ================================================================== */
/* 5. Economía (estimada)                                              */
/* ================================================================== */
async function tabEconomia({ det, corte }) {
  const aviso = '<p class="aviso-est"><b>Estimación:</b> no incluye costos, regalías ni impuestos. Es producción × precio de referencia de cada mes.</p>';
  const s = serieRecortada(det?.prod, corte);
  if (!s) return `${seccion('Ingreso bruto estimado')}${aviso}<div class="vacio">Sin producción publicada: no hay ingreso para estimar.</div>`;

  let precios = null;
  try {
    precios = await cargarPrecios();
  } catch {
    /* se informa abajo */
  }

  const partes = [];
  const mensual = s.meses.map(() => null);
  let mesesSinPrecio = 0;

  // gas: mil m³ × MMBTU por mil m³ × USD/MMBTU
  const gas = s.valores.gas || [];
  const tieneGas = suma(gas) > 0;
  const pg = precios?.gas;
  const serieGas = pg?.disponible ? pg.serie?.[det.precioGas] : null;
  if (tieneGas && serieGas) {
    s.meses.forEach((m, i) => {
      const q = gas[i] || 0;
      if (q <= 0) {
        mensual[i] = mensual[i] ?? 0;
        return;
      }
      const precio = serieGas[m];
      if (precio === null || precio === undefined) {
        mesesSinPrecio++;
        return;
      }
      mensual[i] = (mensual[i] || 0) + q * pg.mmbtuPorMilM3 * precio;
    });
  }

  // petróleo: solo si hay una serie oficial publicada
  const pp = precios?.petroleo;
  const tienePet = suma(s.valores.pet) > 0;

  const acumulado = suma(mensual);
  const hayIngreso = mensual.some((v) => v > 0);

  if (hayIngreso) {
    partes.push(
      chartBarras({
        categorias: etiquetasAnio(s.meses),
        series: [{ nombre: 'Ingreso bruto estimado (gas)', color: SERIE.gas, valores: mensual }],
        unidad: 'USD/mes',
        alto: 170,
      })
    );
    partes.push(
      dl([
        ['Acumulado estimado (gas)', `USD ${fmt(acumulado)}`, 'numerico'],
        ['Período', `${mesLargo(s.meses[0])} – ${mesLargo(s.meses.at(-1))}`],
        mesesSinPrecio ? ['Meses sin precio publicado', `${mesesSinPrecio} (excluidos del cálculo)`] : null,
      ])
    );
  } else if (tieneGas) {
    partes.push('<div class="vacio">Gas: sin precio de referencia publicado para los meses con producción.</div>');
  }
  if (!tieneGas) partes.push('<div class="vacio">Gas: sin producción publicada en el período.</div>');

  if (tienePet) {
    partes.push(
      pp?.disponible
        ? '<div class="vacio">Precio de petróleo disponible pero todavía no integrado en el cálculo.</div>'
        : `<div class="vacio">Petróleo: sin precio de referencia publicado disponible. ${esc(pp?.motivo || '')}</div>`
    );
  }

  const fuente = serieGas
    ? `<p class="nota">Fuente del precio: ${esc(pg.fuente?.nombre || 'Secretaría de Energía')} — serie “${esc(det.precioGas)}”${
        det.precioGas === 'Total Cuenca' ? ' (promedio nacional: la cuenca del pozo no tiene serie propia)' : ''
      }, ${esc(pg.columna)}, en ${esc(pg.unidad)}. Conversión: 1.000 m³ ≈ ${fmt(pg.mmbtuPorMilM3, 1)} MMBTU (gas de 9.300 kcal/m³, aproximado).</p>`
    : '';

  return `${seccion('Ingreso bruto estimado')}${aviso}${partes.join('')}${fuente}`;
}

const RENDER = {
  general: tabGeneral,
  produccion: tabProduccion,
  geologia: tabGeologia,
  agua: tabAgua,
  economia: tabEconomia,
};
