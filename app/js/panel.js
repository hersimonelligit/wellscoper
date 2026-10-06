/**
 * panel.js — panel lateral derecho "Análisis".
 *
 * Pestañas: Análisis (contextual) · Comparar · Glosario.
 * Secciones del análisis: Información · Estadísticas · Producción · Proyección.
 *
 * El contexto lo define main.js: pozo seleccionado en el mapa, yacimiento
 * clickeado, o la selección actual de filtros (alcance agregado). Todo se
 * resuelve a un conjunto de pozos para unificar estadísticas, series y
 * proyecciones. La proyección es SIEMPRE una estimación etiquetada como tal.
 */
import { variablesDetectadas } from './data.js';
import {
  VARIABLES,
  variable,
  PALETA_CMP,
  UNIDAD,
  normNombre,
  resolverAlcance,
  seriePorAnio,
  seriePlana,
  anualizar,
  estadisticas,
  serieComparacion,
  areaAlcance,
} from './analisis.js';
import { proyectar, MODELOS, MODELO_POR_DEFECTO } from './forecast.js';
import {
  chartBarras,
  chartLineas,
  chartMensual,
  chartProyeccion,
  listaBarras,
  tablaHtml,
  leyendaHtml,
  esc,
  fmt,
  MES,
} from './graficos.js';
import { glosarioHtml } from './glosario.js';

const $ = (id) => document.getElementById(id);

const CAMPOS = { empresa: 'emp', provincia: 'prov', cuenca: 'cua', yacimiento: 'yac', pozo: 'sigla' };
const TITULOS = { empresa: 'Empresa', provincia: 'Provincia', cuenca: 'Cuenca', yacimiento: 'Yacimiento', pozo: 'Pozo' };

const METRICAS = [
  ['pet', 'Producción de petróleo'],
  ['gas', 'Producción de gas'],
  ['agua', 'Producción de agua'],
  ['iny_agua', 'Inyección de agua'],
  ['iny_gas', 'Inyección de gas'],
  ['media', 'Promedio de petróleo por pozo productor'],
  ['productores', 'Pozos productores'],
  ['iniciados', 'Pozos iniciados (acumulado)'],
];
const UNID_METRICA = {
  pet: 'm³',
  gas: 'm³',
  agua: 'm³',
  iny_agua: 'm³',
  iny_gas: 'm³',
  media: 'm³',
  productores: 'pozos',
  iniciados: 'pozos',
};

/** Variables siempre ofrecidas + las que aparezcan en los datos cargados. */
function variablesVisibles() {
  const det = variablesDetectadas();
  return VARIABLES.filter((v) => ['pet', 'gas', 'agua', 'iny_agua', 'iny_gas'].includes(v.id) || det.has(v.id));
}

const fechaCorta = (iso) => (typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
const subTit = (t) => `<div class="ap-subtit">${t}</div>`;
const cargando = (t) => `<p class="cargando-mini">${t}</p>`;

/* ------------------------------------------------------------------ */
export function crearPanel({ meta, pozos, yacimientos, onCerrar = () => {} }) {
  const anios = (meta.productionYears || []).map(String);

  // Último mes completo que informa el pipeline (meta.corteMensual = "YYYY-MM").
  // La cola de reportes parciales no entra ni en los gráficos ni en el ajuste.
  const corteT = (() => {
    const m = /^(\d{4})-(\d{2})$/.exec(meta.corteMensual || '');
    if (!m) return Infinity;
    const i = anios.indexOf(m[1]);
    if (i < 0) return Infinity;
    return i * 12 + (Number(m[2]) - 1);
  })();
  const corteAplica = corteT < anios.length * 12 - 1;
  const etiquetaCorte = corteAplica ? `${MES[corteT % 12]} ${anios[Math.floor(corteT / 12)]}` : null;
  const mesCorte = corteAplica ? MES[corteT % 12] : null;
  const panel = $('panel-analisis');
  const btn = $('btn-analisis');
  const chip = $('apanel-contexto');
  const cuerpo = $('apanel-cuerpo');
  const porProps = new Map(pozos.map((f) => [String(f.properties.id), f.properties]));

  /* ---- estado ---- */
  let seleccion = pozos;
  let etiquetaSel = 'Todos los pozos';
  let filtros = null;
  let ctx = { tipo: 'alcance' };
  let tab = 'analisis';
  let token = 0;
  let proyToken = 0;
  let cmpToken = 0;
  let ctxDatos = null; // { alc, d } del análisis actual
  let cmpCache = null;
  const datos = new Map(); // clave de alcance -> { porAnio, porId, st }
  const opciones = new Map(); // tipo -> valores distintos

  const ui = {
    periodo: 'anual',
    variable: 'pet',
    proj: { alcance: 'actual', valor: '', texto: '', variable: 'pet', horizonte: 36, modelo: MODELO_POR_DEFECTO },
    cmp: { modo: 'entidades', tipo: 'empresa', texto: '', valores: [], metrica: 'pet', variables: ['pet', 'gas'] },
  };

  /* ---- alcance actual (contexto del panel) ---- */
  function alcanceActual() {
    if (ctx.tipo === 'pozo') {
      const p = ctx.props;
      return {
        tipo: 'pozo',
        valor: String(p.id),
        etiqueta: p.sigla || `Pozo ${p.id}`,
        sub: [p.emp, p.yac].filter(Boolean).join(' · '),
        empresa: null,
        pozos: [{ properties: p }],
      };
    }
    if (ctx.tipo === 'yacimiento') {
      const k = normNombre(ctx.nombre);
      const list = pozos.filter((f) => normNombre(f.properties.yac) === k);
      return { tipo: 'yacimiento', valor: k, etiqueta: ctx.nombre, sub: `${fmt(list.length)} pozos`, empresa: null, pozos: list };
    }
    const activos = filtros ? Object.entries(filtros).filter(([, v]) => v) : [];
    const soloEmp = activos.length === 1 && activos[0][0] === 'emp' ? activos[0][1] : null;
    return {
      tipo: 'alcance',
      valor: '',
      etiqueta: etiquetaSel,
      sub: `${fmt(seleccion.length)} pozos`,
      empresa: soloEmp,
      pozos: seleccion,
    };
  }

  /* ---- datos por alcance (cache liviano de agregados) ---- */
  /** Pone en cero los meses posteriores al corte: son reportes parciales. */
  function cortarPorAnio(porAnio) {
    for (const anio in porAnio) {
      const i = anios.indexOf(anio);
      if (i < 0) continue;
      const ini = i * 12;
      for (const k in porAnio[anio]) {
        const arr = porAnio[anio][k];
        for (let m = 0; m < 12; m++) if (ini + m > corteT) arr[m] = 0;
      }
    }
  }

  async function datosDe(alc) {
    const clave = `${alc.tipo}|${alc.etiqueta}|${alc.pozos.length}`;
    if (datos.has(clave)) return datos.get(clave);
    const ids = new Set(alc.pozos.map((f) => String(f.properties.id)));
    const base = await seriePorAnio(ids, anios);
    if (corteAplica) cortarPorAnio(base.porAnio);
    const completo = { ...base, st: estadisticas(alc.pozos, base, anios) };
    datos.set(clave, completo);
    if (datos.size > 5) datos.delete(datos.keys().next().value);
    return completo;
  }

  /* ================================================================ */
  /* pestañas                                                         */
  /* ================================================================ */
  function render() {
    btn.setAttribute('aria-expanded', String(!panel.hidden));
    document.body.classList.toggle('panel-abierto', !panel.hidden);
    if (panel.hidden) return;
    panel.querySelectorAll('.apanel__tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    if (tab === 'glosario') {
      chip.textContent = 'Glosario';
      renderGlosario();
    } else if (tab === 'comparar') {
      chip.textContent = 'Comparaciones';
      renderComparar();
    } else {
      renderAnalisis();
    }
  }

  /* ---------------- glosario ---------------- */
  function renderGlosario() {
    cuerpo.innerHTML = `
      <label class="ap-campo ap-campo--ancho">
        <span>Buscar término</span>
        <input id="glosario-buscar" type="search" placeholder="Ej.: yacimiento, concesión…" autocomplete="off" />
      </label>
      <div id="glos-lista">${glosarioHtml('')}</div>`;
  }

  /* ---------------- análisis ---------------- */
  async function renderAnalisis() {
    const mi = ++token;
    const alc = alcanceActual();
    chip.textContent = `${alc.etiqueta}${alc.sub ? ` · ${alc.sub}` : ''}`;
    cuerpo.innerHTML = `
      <div class="ap-sub"><b>${esc(alc.etiqueta)}</b><span>${esc(alc.sub)}</span></div>
      <div class="apanel__seccion"><span>Información</span></div>
      <div id="ap-info">${infoHtml(alc)}</div>
      <div class="apanel__seccion"><span>Estadísticas</span></div>
      <div id="ap-stats">${cargando('Calculando estadísticas…')}</div>
      <div class="apanel__seccion"><span>Producción</span></div>
      <div id="ap-prod">${cargando('Cargando series…')}</div>
      <div class="apanel__seccion"><span>Proyección</span><span class="badge-est">Estimación</span></div>
      <div id="ap-proy">${cargando('Preparando proyección…')}</div>`;

    let d;
    try {
      d = await datosDe(alc);
    } catch (err) {
      console.error(err);
      if (mi !== token) return;
      const msg = '<div class="vacio">No se pudo cargar la producción.</div>';
      $('ap-stats').innerHTML = msg;
      $('ap-prod').innerHTML = msg;
      $('ap-proy').innerHTML = msg;
      return;
    }
    if (mi !== token) return;

    ctxDatos = { alc, d };
    $('ap-stats').innerHTML = statsHtml(alc, d);
    $('ap-prod').innerHTML = prodHtml(d);
    pintarProd();
    $('ap-proy').innerHTML = proyHtml();
    renderValorProy();
    pintarProy();
  }

  /* ---- Información (+ área asociada desde geometría) ---- */
  function infoHtml(alc) {
    const filas = [];
    const add = (k, v, cls = '') => filas.push(`<dt>${k}</dt><dd${cls ? ` class="${cls}"` : ''}>${esc(v)}</dd>`);

    if (alc.tipo === 'pozo') {
      const p = alc.pozos[0].properties;
      add('ID', String(p.id), 'numerico');
      add('Empresa', p.emp || '—');
      add('Yacimiento', p.yac || '—');
      add('Área', p.area || '—');
      add('Provincia', p.prov || '—');
      add('Cuenca', p.cua || '—');
      add('Formación', p.form || '—');
      add('Tipo', p.tipo || '—');
      add('Estado', p.est || '—');
      add('Extracción', p.ext || '—');
      add('Profundidad', p.prof || '—');
      add('Inicio', fechaCorta(p.ini));
    } else {
      const distintos = (campo) => {
        const s = new Set();
        for (const f of alc.pozos) {
          const v = f.properties[campo];
          if (v) s.add(v);
        }
        return [...s];
      };
      const provs = distintos('prov');
      const cuas = distintos('cua');
      const emps = distintos('emp');
      const yacs = distintos('yac');
      const tips = distintos('tipo');
      add('Pozos', fmt(alc.pozos.length), 'numerico');
      add('Provincias', provs.length ? `${provs.length}` : '—', 'numerico');
      add('Cuencas', cuas.join(', ') || '—');
      add('Empresas', emps.length ? fmt(emps.length) : '—', 'numerico');
      add('Yacimientos', yacs.length ? fmt(yacs.length) : '—', 'numerico');
      add('Tipos de pozo', tips.join(', ') || '—');
      add('Período de datos', `${anios[0]} – ${anios[anios.length - 1]}`);
    }
    return `<dl class="datos">${filas.join('')}</dl>${areaHtml(alc)}`;
  }

  function areaHtml(alc) {
    const empresa = alc.tipo === 'empresa' ? alc.valor : alc.empresa || null;
    let a = null;
    try {
      a = areaAlcance({ empresa, pozos: alc.pozos, yacimientos });
    } catch (err) {
      console.error(err);
    }

    if (empresa) {
      const filas = a
        ? `<dl class="datos">
             <dt>Superficie</dt><dd class="numerico">${fmt(a.km2, 1)} km²</dd>
             <dt>Áreas (polígonos)</dt><dd class="numerico">${fmt(a.nPoligonos)}</dd>
             <dt>Provincias con áreas</dt><dd class="numerico">${a.porProv.length}</dd>
           </dl>`
        : '';
      const cuerpo_ = a
        ? listaBarras(
            a.porProv.map((p) => ({ etiqueta: p.etiqueta, valor: Math.round(p.valor) })),
            { unidad: ' km²' }
          ) +
          '<p class="nota">Suma de los polígonos donde la empresa figura como operadora o informante. Superficie geodésica (esférica) de la geometría; la provincia de cada polígono proviene de su intersección con los pozos.</p>'
        : '<p class="nota">No hay geometría de áreas donde la empresa figure como operadora o informante: no se informa superficie.</p>';
      return `${subTit('Operaciones')}${filas}${cuerpo_}`;
    }

    if (!a) {
      return `${subTit('Área asociada')}<p class="nota">No hay geometría de yacimientos o áreas asociada a este alcance: no se informa superficie.</p>`;
    }
    return `${subTit('Área asociada')}
      <div class="ap-destacado"><b>${fmt(a.km2, 1)} km²</b><span>${fmt(a.nPoligonos)} ${a.nPoligonos === 1 ? 'polígono' : 'polígonos'}</span></div>
      ${listaBarras(
        a.porProv.map((p) => ({ etiqueta: p.etiqueta, valor: Math.round(p.valor) })),
        { unidad: ' km²' }
      )}
      <p class="nota">Suma de los polígonos de los yacimientos con pozos de este alcance. Superficie geodésica (esférica) de la geometría; la provincia de cada polígono proviene de su intersección con los pozos.</p>`;
  }

  /* ---- Estadísticas ---- */
  function mesesConDatos(d) {
    let n = 0;
    for (const anio of anios) {
      const agg = d.porAnio[anio] || {};
      const claves = Object.keys(agg);
      if (!claves.length) continue;
      for (let m = 0; m < 12; m++) {
        for (const k of claves) {
          if (agg[k][m] > 0) {
            n++;
            break;
          }
        }
      }
    }
    return n;
  }

  function statsHtml(alc, d) {
    const st = d.st;
    const t = st.totales;
    const filas = [];
    const add = (k, v) => filas.push(`<dt>${k}</dt><dd class="numerico">${v}</dd>`);
    const iny = ['iny_agua', 'iny_gas', 'iny_co2', 'iny_otro'].filter((k) => t[k]);

    if (alc.tipo === 'pozo') {
      add('Petróleo acumulado', `${fmt(t.pet || 0)} m³`);
      add('Gas acumulado', `${fmt(t.gas || 0)} m³`);
      add('Agua acumulada', `${fmt(t.agua || 0)} m³`);
      for (const k of iny) add(`${variable(k).nombre} (acumulada)`, `${fmt(t[k])} m³`);
      const mc = mesesConDatos(d);
      if (mc) add('Promedio mensual (petróleo)', `${fmt((t.pet || 0) / mc)} m³`);
      add('Meses con producción', `${mc} de ${anios.length * 12}`);
      const conAnio = st.porAnio.filter((f) => f.pet > 0 || f.gas > 0);
      if (conAnio.length) {
        const mejor = conAnio.reduce((a, b) => (b.pet >= a.pet ? b : a));
        add('Mejor año (petróleo)', `${mejor.anio} · ${fmt(mejor.pet)} m³`);
      }
      return `<dl class="datos">${filas.join('')}</dl>`;
    }

    add('Pozos', fmt(st.n));
    add(
      'Pozos con producción',
      `${fmt(st.productores)}${st.n ? ` (${Math.round((st.productores / st.n) * 100)} %)` : ''}`
    );
    add('Petróleo acumulado', `${fmt(t.pet || 0)} m³`);
    add('Gas acumulado', `${fmt(t.gas || 0)} m³`);
    add('Agua acumulada', `${fmt(t.agua || 0)} m³`);
    for (const k of iny) add(`${variable(k).nombre} (acumulada)`, `${fmt(t[k])} m³`);
    add('Promedio por pozo productor', `${fmt(st.promedio.pet)} m³ · gas ${fmt(st.promedio.gas)} m³`);

    const serAnio = [
      { nombre: 'Petróleo', color: variable('pet').color, valores: st.porAnio.map((f) => f.pet) },
      { nombre: 'Gas', color: variable('gas').color, valores: st.porAnio.map((f) => f.gas) },
    ];
    const serMes = [
      { nombre: 'Petróleo', color: variable('pet').color, valores: st.perfilMes.pet },
      { nombre: 'Gas', color: variable('gas').color, valores: st.perfilMes.gas },
    ];

    const top = st.top.length
      ? `<ul class="ap-top">${st.top
          .map(
            (x) =>
              `<li><b>${esc(x.p.sigla || `ID ${x.p.id}`)}</b><span>${esc(x.p.emp || '')}</span><em>${fmt(x.pet)} m³</em></li>`
          )
          .join('')}</ul>`
      : '<p class="nota">Sin pozos con producción en este alcance.</p>';

    return `<dl class="datos">${filas.join('')}</dl>
      ${subTit('Producción por año')}
      ${chartBarras({ categorias: anios, series: serAnio, unidad: UNIDAD })}
      ${leyendaHtml(serAnio)}
      ${corteAplica ? `<p class="nota">Último año parcial: datos hasta ${etiquetaCorte}.</p>` : ''}
      ${subTit('Perfil por mes (suma de todos los años)')}
      ${chartBarras({ categorias: MES, series: serMes, unidad: UNIDAD })}
      ${leyendaHtml(serMes)}
      ${subTit('Distribución por provincia')}
      ${listaBarras(st.porProv)}
      ${subTit('Distribución por tipo de pozo')}
      ${listaBarras(st.porTipo)}
      ${subTit('Principales pozos productores')}
      ${top}`;
  }

  /* ---- Producción (período + variable) ---- */
  function prodHtml(d) {
    const vars = d.st.variables;
    if (!vars.length) {
      return `<div class="vacio">Sin producción registrada en ${anios[0]}–${anios[anios.length - 1]} para este alcance.</div>`;
    }
    if (!vars.some((v) => v.id === ui.variable)) ui.variable = vars[0].id;
    return `
      <div class="ap-controles">
        <label class="ap-campo"><span>Período</span>
          <select id="sel-periodo">
            <option value="mensual"${ui.periodo === 'mensual' ? ' selected' : ''}>Mensual (último año)</option>
            <option value="anual"${ui.periodo === 'anual' ? ' selected' : ''}>Anual</option>
            <option value="hist"${ui.periodo === 'hist' ? ' selected' : ''}>Histórico completo</option>
          </select>
        </label>
        <label class="ap-campo"><span>Variable</span>
          <select id="sel-variable">${vars
            .map((v) => `<option value="${v.id}"${v.id === ui.variable ? ' selected' : ''}>${esc(v.nombre)}</option>`)
            .join('')}</select>
        </label>
      </div>
      <div id="ap-prod-grafico"></div>`;
  }

  function pintarProd() {
    const cont = $('ap-prod-grafico');
    if (!cont || !ctxDatos) return;
    const { porAnio } = ctxDatos.d;
    const v = variable(ui.variable);

    if (ui.periodo === 'anual') {
      const serie = anualizar(porAnio, anios, ui.variable);
      cont.innerHTML =
        chartBarras({
          categorias: anios,
          series: [{ nombre: v.nombre, color: v.color, valores: serie.map((x) => x.valor) }],
          unidad: UNIDAD,
        }) + `<p class="nota">Totales anuales · ${anios[0]}–${anios[anios.length - 1]}${corteAplica ? ` · datos hasta ${etiquetaCorte}` : ''}</p>`;
      return;
    }

    if (ui.periodo === 'mensual') {
      let anio = null;
      for (let i = anios.length - 1; i >= 0; i--) {
        const arr = (porAnio[anios[i]] || {})[ui.variable];
        if (!arr) continue;
        // solo cuenta meses dentro del corte (los reportes parciales no suman)
        if (arr.some((x, m) => x > 0 && i * 12 + m <= corteT)) {
          anio = anios[i];
          break;
        }
      }
      if (!anio) {
        cont.innerHTML = `<div class="vacio">Sin datos de ${esc(v.nombre)} en el rango disponible.</div>`;
        return;
      }
      const iAnio = anios.indexOf(anio);
      const completoHasta = iAnio * 12 + 11 <= corteT; // el año completo entra en el corte
      const arr = porAnio[anio][ui.variable].map((x, m) => (iAnio * 12 + m > corteT ? null : x));
      const conDatos = arr.filter((x) => x > 0).length;
      let nota = `${esc(v.nombre)} mensual · ${anio}`;
      if (!completoHasta) nota += ` (datos hasta ${mesCorte}: ${conDatos} meses con datos)`;
      else if (conDatos < 12) nota += ` (parcial: ${conDatos} meses con datos)`;
      cont.innerHTML = chartMensual({ valores: arr, color: v.color, etiqueta: v.nombre }) + `<p class="nota">${nota}</p>`;
      return;
    }

    // histórico completo: serie mensual continua
    const plana = seriePlana(porAnio, anios, ui.variable);
    if (!plana.some((p) => p.y > 0)) {
      cont.innerHTML = `<div class="vacio">Sin datos de ${esc(v.nombre)} en el rango disponible.</div>`;
      return;
    }
    const cats = plana.map((p) => (p.mes === 0 ? String(p.anio) : ''));
    const valores = plana.map((p, i) => (i > corteT ? null : p.y)); // meses posteriores al corte
    const usados = valores.filter((x) => x !== null).length;
    cont.innerHTML =
      chartLineas({
        categorias: cats,
        series: [{ nombre: v.nombre, color: v.color, valores }],
        unidad: `${UNIDAD}/mes`,
      }) + `<p class="nota">Serie mensual continua · ${usados} meses (${anios[0]}–${anios[anios.length - 1]}${corteAplica ? ` · datos hasta ${etiquetaCorte}` : ''})</p>`;
  }

  /* ---- Proyección (alcance configurable + modelo + horizonte) ---- */
  function proyHtml() {
    const vars = variablesVisibles();
    if (!vars.some((x) => x.id === ui.proj.variable)) ui.proj.variable = 'pet';
    const opt = (v, sel) => `<option value="${v}"${String(v) === String(sel) ? ' selected' : ''}>`;
    return `
      <div class="ap-controles ap-controles--3">
        <label class="ap-campo ap-campo--ancho"><span>Alcance</span>
          <select id="sel-alcance-proy">
            ${opt('actual', ui.proj.alcance)}Contexto actual</option>
            ${opt('pozo', ui.proj.alcance)}Un pozo…</option>
            ${opt('empresa', ui.proj.alcance)}Empresa…</option>
            ${opt('yacimiento', ui.proj.alcance)}Yacimiento…</option>
            ${opt('provincia', ui.proj.alcance)}Provincia…</option>
            ${opt('cuenca', ui.proj.alcance)}Cuenca…</option>
          </select>
        </label>
        <div id="ap-proy-valor" class="ap-campo ap-campo--ancho" hidden></div>
        <label class="ap-campo"><span>Variable</span>
          <select id="sel-proy-var">${vars
            .map((x) => `<option value="${x.id}"${x.id === ui.proj.variable ? ' selected' : ''}>${esc(x.nombre)}</option>`)
            .join('')}</select>
        </label>
        <label class="ap-campo"><span>Horizonte</span>
          <select id="sel-proy-hor">
            ${opt(12, ui.proj.horizonte)}1 año</option>
            ${opt(36, ui.proj.horizonte)}3 años</option>
            ${opt(60, ui.proj.horizonte)}5 años</option>
          </select>
        </label>
        <label class="ap-campo"><span>Modelo</span>
          <select id="sel-proy-mod">${Object.values(MODELOS)
            .map((m) => `<option value="${m.id}"${m.id === ui.proj.modelo ? ' selected' : ''}>${esc(m.nombre)}</option>`)
            .join('')}</select>
        </label>
      </div>
      <div id="ap-proy-grafico"></div>`;
  }

  function opcionesDe(tipo) {
    if (!tipo || tipo === 'actual') return [];
    if (opciones.has(tipo)) return opciones.get(tipo);
    const campo = CAMPOS[tipo];
    const set = new Set();
    for (const f of pozos) {
      const v = f.properties[campo];
      if (v) set.add(String(v));
    }
    const lista = [...set].sort((a, b) => a.localeCompare(b, 'es'));
    opciones.set(tipo, lista);
    return lista;
  }

  function renderValorProy() {
    const cont = $('ap-proy-valor');
    if (!cont) return;
    const tipo = ui.proj.alcance;
    if (tipo === 'actual') {
      cont.hidden = true;
      cont.innerHTML = '';
      return;
    }
    const lista = opcionesDe(tipo);
    const ph = tipo === 'pozo' ? 'Sigla del pozo…' : `Escribí ${TITULOS[tipo].toLowerCase()}…`;
    cont.hidden = false;
    cont.innerHTML = `<span>${TITULOS[tipo]}</span>
      <input id="inp-proy-valor" list="dl-proy" placeholder="${ph}" autocomplete="off" value="${esc(ui.proj.texto)}" />
      <datalist id="dl-proy">${lista
        .slice(0, 15)
        .map((v) => `<option value="${esc(v)}"></option>`)
        .join('')}</datalist>`;
  }

  function fijarValorProy(texto) {
    const tipo = ui.proj.alcance;
    const q = String(texto || '').trim();
    if (!q) {
      ui.proj.valor = '';
      ui.proj.texto = '';
      return;
    }
    if (tipo === 'pozo') {
      const lq = q.toLowerCase();
      const p =
        pozos.find((f) => String(f.properties.sigla || '').toLowerCase() === lq) ||
        pozos.find((f) => String(f.properties.sigla || '').toLowerCase().includes(lq));
      ui.proj.valor = p ? String(p.properties.id) : '';
      ui.proj.texto = p ? String(p.properties.sigla) : q;
      return;
    }
    const lista = opcionesDe(tipo);
    const exacto = lista.find((v) => v.toLowerCase() === q.toLowerCase());
    ui.proj.valor = exacto || '';
    ui.proj.texto = exacto || q;
  }

  function notaEstimacion() {
    return `<p class="nota nota--est"><b>Estimación</b>, no un dato oficial: el modelo extrapola el historial disponible y no considera intervenciones futuras, cambios operativos ni precios. La banda es una aproximación del intervalo de incertidumbre (~95 %).</p>`;
  }

  async function pintarProy() {
    const cont = $('ap-proy-grafico');
    if (!cont) return;
    const mi = ++proyToken;
    const p = ui.proj;

    let alc = null;
    if (p.alcance === 'actual') alc = alcanceActual();
    else if (p.valor) alc = resolverAlcance({ tipo: p.alcance, valor: p.valor, pozos, seleccion });
    if (!alc) {
      cont.innerHTML = `<p class="nota">${
        p.alcance === 'actual' ? 'Sin alcance para proyectar.' : `Elegí ${p.alcance === 'pozo' ? 'un pozo' : `una ${TITULOS[p.alcance].toLowerCase()}`} para proyectar.`
      }</p>`;
      return;
    }
    if (!alc.pozos.length) {
      cont.innerHTML = '<p class="nota">El alcance seleccionado no tiene pozos.</p>';
      return;
    }

    cont.innerHTML = cargando('Cargando datos para la proyección…');
    let d;
    try {
      d = await datosDe(alc);
    } catch (err) {
      console.error(err);
      if (mi === proyToken) cont.innerHTML = '<div class="vacio">No se pudo cargar la producción.</div>';
      return;
    }
    if (mi !== proyToken) return;

    const v = variable(p.variable);
    const plana = seriePlana(d.porAnio, anios, p.variable);
    // corta en el último mes completo (meta.corteMensual): la cola de reportes
    // parciales no entra ni al histórico ni al ajuste del modelo
    let fin = Math.min(corteT, plana.length - 1);
    while (fin > 0 && plana[fin].y === 0) fin--; // meses completos sin producción al final
    const serie = plana.slice(0, fin + 1);
    if (!serie.some((x) => x.y > 0)) {
      cont.innerHTML = `<div class="vacio">Sin datos de ${esc(v.nombre)} para proyectar en este alcance.</div>`;
      return;
    }

    const res = proyectar(serie, { modelo: p.modelo, horizonteMeses: p.horizonte });
    if (!res.ok) {
      cont.innerHTML = `<div class="vacio">${esc(res.motivo)}</div>${notaEstimacion()}`;
      return;
    }

    const inicio = { anio: serie[0].anio, mes: serie[0].mes };
    const fechaDe = (t) => {
      const z = inicio.mes + t;
      return `${MES[z % 12]} ${inicio.anio + Math.floor(z / 12)}`;
    };
    const f0 = res.futuro[0];
    const fN = res.futuro[res.futuro.length - 1];

    cont.innerHTML = `
      ${chartProyeccion({ hist: serie.map((x) => ({ t: x.t, y: x.y })), fut: res.futuro, inicio, unidad: `${UNIDAD}/mes` })}
      <dl class="datos">
        <dt>Modelo</dt><dd>${esc(res.modelo.nombre)}</dd>
        <dt>Ajuste (R²)</dt><dd class="numerico">${fmt(res.r2, 2)}</dd>
        <dt>Meses usados</dt><dd class="numerico">${fmt(res.nDatos)}</dd>
        ${corteAplica ? `<dt>Último mes completo</dt><dd>${etiquetaCorte}</dd>` : ''}
        <dt>${esc(res.resumen.clave)}</dt><dd class="numerico">${esc(res.resumen.valor)}</dd>
        <dt>Período proyectado</dt><dd>${fechaDe(f0.t)} → ${fechaDe(fN.t)} (${p.horizonte} meses)</dd>
        <dt>Incertidumbre</dt><dd>${res.tieneBanda ? 'Intervalo ~95 % (banda)' : 'Sin intervalo (ajuste casi perfecto)'}</dd>
      </dl>
      ${notaEstimacion()}`;
  }

  /* ================================================================ */
  /* comparaciones                                                    */
  /* ================================================================ */
  function etiquetaDe(tipo, valor) {
    if (tipo === 'pozo') {
      const p = porProps.get(String(valor));
      return p ? String(p.sigla || `ID ${valor}`) : String(valor);
    }
    return String(valor);
  }

  function pozosDe(tipo, valor) {
    if (tipo === 'pozo') {
      const p = porProps.get(String(valor));
      return p ? [{ properties: p }] : [];
    }
    const r = resolverAlcance({ tipo, valor, pozos, seleccion });
    return r ? r.pozos : [];
  }

  function renderComparar() {
    const c = ui.cmp;
    const modo = `
      <div class="segmentado">
        <button type="button" data-modo="entidades" class="${c.modo === 'entidades' ? 'on' : ''}">Entidades</button>
        <button type="button" data-modo="variables" class="${c.modo === 'variables' ? 'on' : ''}">Variables</button>
      </div>`;

    let ctrl = '';
    if (c.modo === 'entidades') {
      const listaTipo = Object.keys(TITULOS)
        .map((t) => `<option value="${t}"${t === c.tipo ? ' selected' : ''}>${TITULOS[t]}s</option>`)
        .join('');
      ctrl = `
        <label class="ap-campo"><span>Comparar</span><select id="sel-cmp-tipo">${listaTipo}</select></label>
        ${valoresCtrlsHtml()}
        <label class="ap-campo"><span>Métrica</span>
          <select id="sel-metrica">${METRICAS.map(
            ([id, nom]) => `<option value="${id}"${id === c.metrica ? ' selected' : ''}>${nom}</option>`
          ).join('')}</select>
        </label>`;
    } else {
      ctrl = `
        <div class="ap-campo ap-campo--ancho"><span>Variables a comparar</span>
          <div class="chks">${variablesVisibles()
            .map(
              (x) =>
                `<label class="chk"><input type="checkbox" data-cmp-var value="${x.id}"${
                  c.variables.includes(x.id) ? ' checked' : ''
                } /><i style="background:${x.color}"></i>${esc(x.nombre)}</label>`
            )
            .join('')}</div>
        </div>`;
    }

    cuerpo.innerHTML = `
      <div class="ap-controles ap-controles--col">${modo}${ctrl}</div>
      <div id="ap-cmp-grafico"><p class="nota">Elegí qué comparar.</p></div>
      <div id="ap-cmp-tabla"></div>`;
    pintarComparar();
  }

  function chipsHtml() {
    const c = ui.cmp;
    if (!c.valores.length) return '';
    return `<div class="chips">${c.valores
      .map(
        (v) =>
          `<span class="chip">${esc(v.etiqueta)}<button type="button" data-quitar="${esc(v.valor)}" title="Quitar">✕</button></span>`
      )
      .join('')}</div>`;
  }

  function valoresCtrlsHtml() {
    const c = ui.cmp;
    const etiqueta = `${TITULOS[c.tipo]}s a comparar (máx. 6)`;
    if (c.tipo === 'yacimiento' || c.tipo === 'pozo') {
      return `<div class="ap-campo ap-campo--ancho"><span>${etiqueta}</span>
        ${chipsHtml()}
        <div class="ap-agregar">
          <input id="inp-cmp-valor" list="dl-cmp" placeholder="Buscar ${TITULOS[c.tipo].toLowerCase()}…" autocomplete="off" />
          <datalist id="dl-cmp">${opcionesDe(c.tipo)
            .slice(0, 15)
            .map((v) => `<option value="${esc(v)}"></option>`)
            .join('')}</datalist>
          <button type="button" id="btn-cmp-agregar">Agregar</button>
        </div>
      </div>`;
    }
    return `<div class="ap-campo ap-campo--ancho"><span>${etiqueta}</span>
      ${chipsHtml()}
      <input id="inp-cmp-buscar" type="search" placeholder="Filtrar…" autocomplete="off" value="${esc(c.texto)}" />
      <div class="chk-lista" id="ap-cmp-valores">${opcionesChecks(c.texto)}</div>
    </div>`;
  }

  function opcionesChecks(q = '') {
    const c = ui.cmp;
    const lq = String(q).trim().toLowerCase();
    const set = new Set();
    for (const f of pozos) {
      const v = f.properties[CAMPOS[c.tipo]];
      if (!v) continue;
      if (lq && !String(v).toLowerCase().includes(lq)) continue;
      set.add(String(v));
      if (set.size >= 300) break;
    }
    const lista = [...set].sort((a, b) => a.localeCompare(b, 'es'));
    if (!lista.length) return '<p class="nota">Sin coincidencias.</p>';
    return lista
      .map((v) => {
        const marcado = c.valores.some((x) => x.valor === v);
        return `<label class="chk"><input type="checkbox" data-cmp-check value="${esc(v)}"${marcado ? ' checked' : ''} /><span>${esc(v)}</span></label>`;
      })
      .join('');
  }

  function agregarValorCmp(texto) {
    const c = ui.cmp;
    const q = String(texto || '').trim();
    if (!q) return false;
    let valor = null;
    if (c.tipo === 'pozo') {
      const lq = q.toLowerCase();
      const p =
        pozos.find((f) => String(f.properties.sigla || '').toLowerCase() === lq) ||
        pozos.find((f) => String(f.properties.sigla || '').toLowerCase().includes(lq));
      if (p) valor = String(p.properties.id);
    } else if (c.tipo === 'yacimiento') {
      const k = normNombre(q);
      if (pozos.some((f) => normNombre(f.properties.yac) === k)) valor = k;
    } else {
      const lista = opcionesDe(c.tipo);
      valor = lista.find((v) => v.toLowerCase() === q.toLowerCase()) || null;
    }
    if (!valor) return false;
    if (c.valores.some((x) => x.valor === valor)) return true;
    if (c.valores.length >= 6) return false;
    c.valores.push({ valor, etiqueta: etiquetaDe(c.tipo, valor) });
    return true;
  }

  function toggleValorCmp(valor, marcado) {
    const c = ui.cmp;
    const i = c.valores.findIndex((v) => v.valor === valor);
    if (marcado) {
      if (i >= 0) return;
      if (c.valores.length >= 6) {
        renderComparar(); // respeta el máximo
        return;
      }
      c.valores.push({ valor, etiqueta: etiquetaDe(c.tipo, valor) });
    } else if (i >= 0) {
      c.valores.splice(i, 1);
    }
    pintarComparar();
  }

  async function pintarComparar() {
    const cont = $('ap-cmp-grafico');
    const tb = $('ap-cmp-tabla');
    if (!cont) return;
    const c = ui.cmp;
    const mi = ++cmpToken;

    if (c.modo === 'variables') {
      if (!c.variables.length) {
        cmpCache = null;
        cont.innerHTML = '<p class="nota">Elegí al menos una variable.</p>';
        if (tb) tb.innerHTML = '';
        return;
      }
      cont.innerHTML = cargando('Cargando series…');
      let d;
      try {
        d = await datosDe(alcanceActual());
      } catch (err) {
        console.error(err);
        if (mi === cmpToken) cont.innerHTML = '<div class="vacio">No se pudo cargar la producción.</div>';
        return;
      }
      if (mi !== cmpToken) return;
      cmpCache = {
        categorias: anios.slice(),
        ocultas: new Set(),
        unidad: UNIDAD,
        series: c.variables.map((id) => {
          const v = variable(id);
          return { nombre: v.nombre, color: v.color, valores: anualizar(d.porAnio, anios, id).map((x) => x.valor) };
        }),
      };
      pintarSerie();
      return;
    }

    if (!c.valores.length) {
      cmpCache = null;
      cont.innerHTML = '<p class="nota">Elegí al menos una entidad para comparar.</p>';
      if (tb) tb.innerHTML = '';
      return;
    }
    cont.innerHTML = cargando('Calculando series…');
    const entidades = c.valores.map((v, i) => ({
      nombre: v.etiqueta,
      color: PALETA_CMP[i % PALETA_CMP.length],
      pozos: pozosDe(c.tipo, v.valor),
    }));
    let r;
    try {
      r = await serieComparacion(
        entidades,
        anios,
        c.metrica,
        corteAplica ? { anio: anios[Math.floor(corteT / 12)], mes0: corteT % 12 } : null
      );
    } catch (err) {
      console.error(err);
      if (mi === cmpToken) cont.innerHTML = '<div class="vacio">No se pudo cargar la producción.</div>';
      return;
    }
    if (mi !== cmpToken) return;
    cmpCache = {
      categorias: r.categorias.map(String),
      ocultas: new Set(),
      unidad: UNID_METRICA[c.metrica] || UNIDAD,
      series: r.series,
    };
    pintarSerie();
  }

  function pintarSerie() {
    const cont = $('ap-cmp-grafico');
    const tb = $('ap-cmp-tabla');
    if (!cont || !cmpCache) return;
    const vis = cmpCache.series.filter((_, i) => !cmpCache.ocultas.has(i));
    cont.innerHTML =
      chartLineas({ categorias: cmpCache.categorias, series: vis, unidad: cmpCache.unidad, alto: 180 }) +
      leyendaHtml(cmpCache.series, cmpCache.ocultas) +
      (corteAplica ? `<p class="nota">Último año parcial: datos hasta ${etiquetaCorte}.</p>` : '');
    if (tb) {
      tb.innerHTML =
        subTit('Valores por año') +
        tablaHtml({
          cabeceras: ['Entidad', ...cmpCache.categorias],
          filas: vis.map((s) => [esc(s.nombre), ...s.valores.map((x) => (x === null ? '—' : fmt(x)))]),
        });
    }
  }

  /* ================================================================ */
  /* eventos (delegación dentro del cuerpo del panel)                 */
  /* ================================================================ */
  cuerpo.addEventListener('change', (e) => {
    const id = e.target.id;
    if (id === 'sel-periodo') {
      ui.periodo = e.target.value;
      pintarProd();
    } else if (id === 'sel-variable') {
      ui.variable = e.target.value;
      pintarProd();
    } else if (id === 'sel-alcance-proy') {
      ui.proj.alcance = e.target.value;
      ui.proj.valor = '';
      ui.proj.texto = '';
      renderValorProy();
      pintarProy();
    } else if (id === 'inp-proy-valor') {
      fijarValorProy(e.target.value);
      pintarProy();
    } else if (id === 'sel-proy-var') {
      ui.proj.variable = e.target.value;
      pintarProy();
    } else if (id === 'sel-proy-hor') {
      ui.proj.horizonte = Number(e.target.value);
      pintarProy();
    } else if (id === 'sel-proy-mod') {
      ui.proj.modelo = e.target.value;
      pintarProy();
    } else if (id === 'sel-cmp-tipo') {
      ui.cmp.tipo = e.target.value;
      ui.cmp.valores = [];
      ui.cmp.texto = '';
      renderComparar();
    } else if (id === 'sel-metrica') {
      ui.cmp.metrica = e.target.value;
      pintarComparar();
    } else if (id === 'inp-cmp-valor') {
      if (agregarValorCmp(e.target.value)) {
        e.target.value = '';
        renderComparar();
      }
    } else if (e.target.matches('[data-cmp-check]')) {
      toggleValorCmp(e.target.value, e.target.checked);
    } else if (e.target.matches('[data-cmp-var]')) {
      const c = ui.cmp;
      const i = c.variables.indexOf(e.target.value);
      if (e.target.checked && i < 0) c.variables.push(e.target.value);
      else if (!e.target.checked && i >= 0) c.variables.splice(i, 1);
      pintarComparar();
    }
  });

  cuerpo.addEventListener('input', (e) => {
    const id = e.target.id;
    if (id === 'glosario-buscar') {
      const el = $('glos-lista');
      if (el) el.innerHTML = glosarioHtml(e.target.value);
    } else if (id === 'inp-proy-valor') {
      llenarDatalist('dl-proy', opcionesDe(ui.proj.alcance), e.target.value);
    } else if (id === 'inp-cmp-buscar') {
      ui.cmp.texto = e.target.value;
      const el = $('ap-cmp-valores');
      if (el) el.innerHTML = opcionesChecks(ui.cmp.texto);
    } else if (id === 'inp-cmp-valor') {
      llenarDatalist('dl-cmp', opcionesDe(ui.cmp.tipo), e.target.value);
    }
  });

  cuerpo.addEventListener('click', (e) => {
    const modo = e.target.closest('[data-modo]');
    if (modo) {
      ui.cmp.modo = modo.dataset.modo;
      renderComparar();
      return;
    }
    const quitar = e.target.closest('[data-quitar]');
    if (quitar) {
      const c = ui.cmp;
      const i = c.valores.findIndex((v) => v.valor === quitar.dataset.quitar);
      if (i >= 0) c.valores.splice(i, 1);
      renderComparar();
      return;
    }
    if (e.target.closest('#btn-cmp-agregar')) {
      const inp = $('inp-cmp-valor');
      if (inp && agregarValorCmp(inp.value)) {
        inp.value = '';
        renderComparar();
      }
      return;
    }
    const ser = e.target.closest('[data-serie]');
    if (ser && cmpCache) {
      const i = Number(ser.dataset.serie);
      if (cmpCache.ocultas.has(i)) cmpCache.ocultas.delete(i);
      else cmpCache.ocultas.add(i);
      pintarSerie();
    }
  });

  function llenarDatalist(id, lista, q) {
    const dl = $(id);
    if (!dl) return;
    const lq = String(q || '').trim().toLowerCase();
    const base = lq ? lista.filter((v) => v.toLowerCase().includes(lq)) : lista;
    dl.innerHTML = base
      .slice(0, 20)
      .map((v) => `<option value="${esc(v)}"></option>`)
      .join('');
  }

  /* ---- abrir / cerrar ---- */
  function abrir() {
    panel.hidden = false;
    render();
  }
  function cerrar() {
    panel.hidden = true;
    render();
    onCerrar();
  }

  btn.addEventListener('click', () => (panel.hidden ? abrir() : cerrar()));
  $('apanel-cerrar').addEventListener('click', cerrar);
  panel.querySelectorAll('.apanel__tab').forEach((b) =>
    b.addEventListener('click', () => {
      tab = b.dataset.tab;
      render();
    })
  );
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    cerrar();
    e.stopImmediatePropagation(); // el Escape no debe cerrar también la ficha
  });

  /* ---- API para main.js ---- */
  return {
    abierto: () => !panel.hidden,
    abrir,
    cerrar,
    setPozo(props) {
      ctx = { tipo: 'pozo', props };
      tab = 'analisis';
      if (!panel.hidden) render();
    },
    setYacimiento(nombre) {
      ctx = { tipo: 'yacimiento', nombre };
      tab = 'analisis';
      if (!panel.hidden) render();
    },
    refrescar({ pozos: filtrados, etiqueta, filtros: f }) {
      seleccion = filtrados;
      etiquetaSel = etiqueta;
      filtros = f;
      if (!panel.hidden && ctx.tipo !== 'pozo') render();
    },
    /** Vuelve al alcance de filtros (p. ej. al cerrar la ficha de un pozo). */
    usarFiltros() {
      if (ctx.tipo !== 'alcance') {
        ctx = { tipo: 'alcance' };
        if (!panel.hidden) render();
      }
    },
    esPozo: () => ctx.tipo === 'pozo',
  };
}
