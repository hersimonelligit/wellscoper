/**
 * smoke.mjs — verificación rápida de la app en un Chrome real.
 * Abre el mapa, espera a que las capas de pozos/yacimientos se dibujen,
 * reporta errores de consola y guarda una captura.
 *
 * Uso: npm run smoke   (requiere `npm run serve` en otra terminal)
 */
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = process.env.APP_URL || 'http://localhost:8080';
const CANDIDATOS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const CHROME = CANDIDATOS.find(existsSync);
if (!CHROME) throw new Error('No se encontró Chrome/Edge instalado');

const OUT = path.join(ROOT, 'screenshots');
mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--hide-scrollbars', '--disable-gpu'],
  defaultViewport: { width: 1440, height: 900 },
});

const page = await browser.newPage();
const consola = [];
const errores = [];
page.on('console', (m) => {
  if (m.type() === 'error') {
    const t = `[error] ${m.text()}`;
    consola.push(t);
    errores.push(t);
  } else if (m.type() === 'warning') {
    consola.push(`[warning] ${m.text()}`);
  }
});
page.on('pageerror', (e) => {
  const t = `[pageerror] ${e.message}`;
  consola.push(t);
  errores.push(t);
});

const fallos = [];
const chequear = (cond, msg) => {
  if (!cond) fallos.push(msg);
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const t0 = Date.now();
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

const capas = () =>
  page.evaluate(() => {
    try {
      const m = window.wellscope.mapa.map;
      return m.getStyle().layers.map((l) => l.id);
    } catch {
      return [];
    }
  });

await page.waitForFunction(
  () => {
    try {
      return window.wellscope.mapa.map.getStyle().layers.some((l) => l.id === 'pozos');
    } catch {
      return false;
    }
  },
  { timeout: 60000 }
);

await page.waitForFunction(
  () => {
    try {
      const m = window.wellscope.mapa.map;
      const a = m.queryRenderedFeatures({ layers: ['clusters'] }).length;
      const b = m.queryRenderedFeatures({ layers: ['pozos'] }).length;
      return a + b > 0;
    } catch {
      return false;
    }
  },
  { timeout: 60000 }
);

await new Promise((r) => setTimeout(r, 2500));

const info = await page.evaluate(() => {
  const m = window.wellscope.mapa.map;
  const q = (l) => {
    try {
      return m.queryRenderedFeatures({ layers: [l] }).length;
    } catch {
      return -1;
    }
  };
  return {
    pozosEnMapa: window.wellscope.estado.filtrados.length,
    clusters: q('clusters'),
    puntos: q('pozos'),
    yacimientos: q('yac-fill'),
    capas: m.getStyle().layers.map((l) => l.id),
    zoom: Number(m.getZoom().toFixed(2)),
    conteoUI: document.getElementById('visibles').textContent,
    cargandoOculto: document.getElementById('cargando').hidden,
  };
});

const captura = path.join(OUT, 'mapa.png');
await page.screenshot({ path: captura });

// --- panel de filtros desplegable ---
await page.click('#btn-filtros');
await new Promise((r) => setTimeout(r, 350));
const panel = await page.evaluate(() => ({
  abierto: !document.getElementById('panel-filtros').hidden,
  ariaExpandido: document.getElementById('btn-filtros').getAttribute('aria-expanded'),
  selects: document.querySelectorAll('#panel-filtros select').length,
}));
await page.screenshot({ path: path.join(OUT, 'panel-filtros.png') });
await page.evaluate(() => document.body.click()); // clic fuera del panel
await new Promise((r) => setTimeout(r, 250));
panel.cerroAlClickearFuera = await page.evaluate(() => document.getElementById('panel-filtros').hidden);

// --- interacción: filtrar por provincia y abrir una ficha ---
await page.select('#f-prov', 'Neuquén');
await new Promise((r) => setTimeout(r, 1200));
const trasFiltro = await page.evaluate(() => ({
  pozos: window.wellscope.estado.filtrados.length,
  badge: document.getElementById('f-badge').textContent,
  badgeVisible: !document.getElementById('f-badge').hidden,
}));
await page.evaluate(() => {
  document.getElementById('f-limpiar').click();
});
await new Promise((r) => setTimeout(r, 800));

await page.evaluate(() => {
  const ws = window.wellscope;
  const p = ws.estado.pozos.find((f) => String(f.properties.id) === '9393') || ws.estado.pozos[0];
  ws.ficha.mostrar(p.properties, ws.meta.productionYears);
  ws.mapa.marcarSeleccion(p.geometry.coordinates);
});
await page.waitForFunction(() => document.querySelectorAll('#produccion svg rect').length > 0, {
  timeout: 30000,
});
await new Promise((r) => setTimeout(r, 800));
const ficha = await page.evaluate(() => {
  const el = document.getElementById('ficha');
  const r = el.getBoundingClientRect();
  return {
    sigla: document.querySelector('.ficha__sigla')?.textContent,
    campos: document.querySelectorAll('.ficha .datos dt').length,
    barras: document.querySelectorAll('#produccion svg rect').length,
    oculta: el.hidden,
    rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    display: getComputedStyle(el).display,
  };
});
const capturaFicha = path.join(OUT, 'ficha.png');
await page.screenshot({ path: capturaFicha });

// --- leyenda plegable ---
const leyenda = await page.evaluate(() => {
  const l = document.getElementById('leyenda');
  const cab = l.querySelector('.leyenda__cab');
  cab.click();
  const plegada = l.dataset.plegada === 'si' && cab.getAttribute('aria-expanded') === 'false';
  cab.click();
  return { plegada, reabierta: l.dataset.plegada !== 'si' };
});

// --- producción histórica: cambiar de año ---
await page.select('#prod-anio', '2022');
await page.waitForFunction(
  () => {
    const t = document.querySelector('.chart__anio, #produccion .vacio');
    return !!t && t.textContent.includes('2022');
  },
  { timeout: 30000 }
);
const anio2022 = await page.evaluate(() => ({
  anio: document.getElementById('prod-anio')?.value,
  etiqueta: (document.querySelector('.chart__anio, #produccion .vacio') || {}).textContent?.trim(),
  barras: document.querySelectorAll('#produccion svg rect').length,
}));

/* ================================================================== */
/* panel lateral "Análisis"                                            */
/* ================================================================== */

// --- abrir con alcance = filtros actuales ---
await page.click('#btn-analisis');
await page.waitForFunction(() => !document.getElementById('panel-analisis').hidden, { timeout: 5000 });
await page.waitForFunction(
  () =>
    document.querySelectorAll('#apanel-cuerpo .apanel__seccion').length >= 4 &&
    document.querySelectorAll('#ap-stats .datos dt').length > 3 &&
    document.querySelectorAll('#ap-prod-grafico svg').length > 0 &&
    document.querySelectorAll('#ap-proy-grafico svg').length > 0,
  { timeout: 120000 }
);
await esperar(400);

const panelAlcance = await page.evaluate(() => {
  const cuerpo = document.getElementById('apanel-cuerpo');
  const dt = (id) => [...document.querySelectorAll(`#${id} dt`)].map((d) => d.textContent);
  const ddDe = (id, etq) => {
    const i = dt(id).indexOf(etq);
    return i < 0 ? null : document.querySelectorAll(`#${id} dd`)[i]?.textContent || null;
  };
  return {
    abierto: !document.getElementById('panel-analisis').hidden,
    ariaExpandido: document.getElementById('btn-analisis').getAttribute('aria-expanded'),
    fichaOculta: document.getElementById('ficha').hidden,
    claseBody: document.body.classList.contains('panel-abierto'),
    secciones: [...document.querySelectorAll('#apanel-cuerpo .apanel__seccion')].map((s) => s.textContent.trim()),
    contexto: document.querySelector('.ap-sub b')?.textContent,
    filasEstadisticas: dt('ap-stats').length,
    pozosContados: ddDe('ap-stats', 'Pozos'),
    conProduccion: ddDe('ap-stats', 'Pozos con producción'),
    area: document.querySelector('#ap-info .ap-destacado b')?.textContent || null,
    areaPoligonos: document.querySelector('#ap-info .ap-destacado span')?.textContent || null,
    notaAnual: document.querySelector('#ap-stats .nota')?.textContent || null,
    controlesProd: ['sel-periodo', 'sel-variable'].every((i) => !!document.getElementById(i)),
    controlesProy: ['sel-alcance-proy', 'sel-proy-var', 'sel-proy-hor', 'sel-proy-mod'].every((i) => !!document.getElementById(i)),
    banda: document.querySelectorAll('#ap-proy-grafico .chart__banda').length,
    badgeEstimacion: document.querySelector('#apanel-cuerpo .badge-est')?.textContent.trim() || null,
    notaEstimacion: (document.querySelector('#ap-proy-grafico .nota--est')?.textContent || '').slice(0, 46),
    modelo: ddDe('ap-proy-grafico', 'Modelo'),
    r2: ddDe('ap-proy-grafico', 'Ajuste (R²)'),
    periodoProyectado: ddDe('ap-proy-grafico', 'Período proyectado'),
    ultimoMesCompleto: ddDe('ap-proy-grafico', 'Último mes completo'),
    ctrlMapaDerecha: getComputedStyle(document.querySelector('.maplibregl-ctrl-top-right')).right,
    sinTextoRoto: !cuerpo.textContent.includes('undefined') && !cuerpo.textContent.includes('NaN'),
  };
});
chequear(panelAlcance.secciones.length >= 4, 'panel: 4 secciones');
chequear(panelAlcance.fichaOculta, 'panel: la ficha se oculta al abrir el panel');
chequear(panelAlcance.claseBody, 'panel: body.panel-abierto presente');
chequear(!!panelAlcance.area, 'panel: área asociada desde geometría');
chequear(panelAlcance.banda > 0, 'panel: intervalo de incertidumbre (banda) en la proyección');
chequear(panelAlcance.badgeEstimacion === 'Estimación', 'panel: proyección etiquetada como Estimación');
chequear(panelAlcance.modelo === 'Declinación exponencial', 'panel: modelo de proyección por defecto');
chequear(!!panelAlcance.ultimoMesCompleto, 'panel: la proyección informa el último mes completo');
chequear(
  (panelAlcance.notaAnual || '').includes('Último año parcial'),
  `panel: nota de año parcial en estadísticas (obtenido: ${panelAlcance.notaAnual})`
);
chequear(
  Number(String(panelAlcance.r2).replace(',', '.')) > 0.5,
  `panel: R² del ajuste razonable (obtenido: ${panelAlcance.r2})`
);
chequear(panelAlcance.sinTextoRoto, 'panel: sin undefined/NaN en el texto');
await page.screenshot({ path: path.join(OUT, 'panel-analisis.png') });

// --- producción: períodos y variables ---
await page.select('#sel-periodo', 'hist');
await page.waitForFunction(() => (document.querySelector('#ap-prod-grafico .nota') || {}).textContent?.includes('Serie mensual'), {
  timeout: 20000,
});
const prodHist = await page.evaluate(() => ({
  nota: document.querySelector('#ap-prod-grafico .nota').textContent.trim(),
  caminos: document.querySelectorAll('#ap-prod-grafico svg path').length,
}));

await page.select('#sel-periodo', 'mensual');
await page.waitForFunction(() => (document.querySelector('#ap-prod-grafico .nota') || {}).textContent?.includes('mensual ·'), {
  timeout: 20000,
});
const prodMes = await page.evaluate(() => ({
  nota: document.querySelector('#ap-prod-grafico .nota').textContent.trim(),
  barras: document.querySelectorAll('#ap-prod-grafico svg rect').length,
}));
chequear(prodMes.barras >= 6 && prodMes.barras <= 12, `producción mensual: ${prodMes.barras} barras (meses completos con datos)`);

await page.select('#sel-periodo', 'anual');
await page.waitForFunction(() => (document.querySelector('#ap-prod-grafico .nota') || {}).textContent?.includes('Totales anuales'), {
  timeout: 20000,
});

const varCambiada = await page.evaluate(() => {
  const s = document.getElementById('sel-variable');
  const disponible = [...s.options].some((o) => o.value === 'iny_agua');
  if (disponible) {
    s.value = 'iny_agua';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return disponible;
});
await esperar(500);

// --- proyección: alcance configurable + horizonte ---
await page.select('#sel-alcance-proy', 'provincia');
await page.waitForSelector('#inp-proy-valor', { timeout: 5000 });
await page.evaluate(() => {
  const i = document.getElementById('inp-proy-valor');
  i.value = 'Neuquén';
  i.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForFunction(
  () => document.querySelectorAll('#ap-proy-grafico svg').length > 0 && !!document.querySelector('#ap-proy-grafico .nota--est'),
  { timeout: 90000 }
);
await page.select('#sel-proy-hor', '60');
await page.waitForFunction(() => [...document.querySelectorAll('#ap-proy-grafico dd')].some((d) => d.textContent.includes('60 meses')), {
  timeout: 30000,
});
const proyProvincia = await page.evaluate(() => {
  const dds = [...document.querySelectorAll('#ap-proy-grafico dd')];
  const i = [...document.querySelectorAll('#ap-proy-grafico dt')].findIndex((d) => d.textContent === 'Modelo');
  return {
    alcance: document.getElementById('sel-alcance-proy').value,
    valor: document.getElementById('inp-proy-valor')?.value,
    modelo: i >= 0 ? dds[i].textContent : null,
    horizonte: document.getElementById('sel-proy-hor').value,
    banda: document.querySelectorAll('#ap-proy-grafico .chart__banda').length,
  };
});
chequear(proyProvincia.horizonte === '60' && proyProvincia.banda > 0, 'proyección: horizonte configurable con banda');

// --- pestaña Glosario ---
await page.click('.apanel__tab[data-tab="glosario"]');
await page.waitForFunction(() => document.querySelectorAll('#glos-lista .glosario__item').length >= 17, { timeout: 10000 });
const glosarioTotal = await page.evaluate(() => document.querySelectorAll('#glos-lista .glosario__item').length);
await page.type('#glosario-buscar', 'yac');
await esperar(350);
const filtrado = await page.evaluate(() => ({
  filtrados: document.querySelectorAll('#glos-lista .glosario__item').length,
  conBusqueda: document.getElementById('glosario-buscar').value,
}));
const glosario = { total: glosarioTotal, ...filtrado };
chequear(glosario.total >= 17, `glosario: ${glosario.total} términos`);
chequear(
  glosario.conBusqueda === 'yac' && glosario.filtrados > 0 && glosario.filtrados < glosario.total,
  `glosario: filtro reduce ${glosario.total} → ${glosario.filtrados}`
);
await page.screenshot({ path: path.join(OUT, 'panel-glosario.png') });

// --- pestaña Comparaciones ---
await page.click('.apanel__tab[data-tab="comparar"]');
await page.waitForSelector('#sel-cmp-tipo', { timeout: 5000 });
await page.select('#sel-cmp-tipo', 'provincia');
await page.waitForSelector('[data-cmp-check]', { timeout: 5000 });
await page.evaluate(() => {
  const cbs = [...document.querySelectorAll('[data-cmp-check]')].slice(0, 2);
  for (const cb of cbs) {
    cb.checked = true;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForFunction(
  () =>
    document.querySelectorAll('#ap-cmp-grafico svg path').length >= 2 &&
    document.querySelectorAll('#ap-cmp-tabla tbody tr').length >= 2,
  { timeout: 90000 }
);
const cmpAntes = await page.evaluate(() => document.querySelector('#ap-cmp-tabla').textContent);

await page.select('#sel-metrica', 'iniciados');
await page.waitForFunction((t) => document.querySelector('#ap-cmp-tabla').textContent !== t, {}, cmpAntes);

const pathsAntes = await page.evaluate(() => document.querySelectorAll('#ap-cmp-grafico svg path').length);
await page.evaluate(() => document.querySelector('#ap-cmp-grafico button.lg-btn').click());
await page.waitForFunction((n) => document.querySelectorAll('#ap-cmp-grafico svg path').length < n, {}, pathsAntes);

await page.click('[data-modo="variables"]');
await page.waitForFunction(() => document.querySelectorAll('#ap-cmp-grafico svg path').length >= 2, { timeout: 60000 });
const comparar = await page.evaluate(() => ({
  filas: document.querySelectorAll('#ap-cmp-tabla tbody tr').length,
  columnas: document.querySelectorAll('#ap-cmp-tabla thead th').length,
  series: document.querySelectorAll('#ap-cmp-grafico svg path').length,
  metrica: document.getElementById('sel-metrica')?.value || 'variables',
  modo: document.querySelector('[data-modo].on')?.dataset.modo,
  notaParcial: document.querySelector('#ap-cmp-grafico .nota')?.textContent || null,
  sinTextoRoto: !document.getElementById('apanel-cuerpo').textContent.includes('NaN'),
}));
chequear(comparar.filas >= 2 && comparar.columnas >= 3, 'comparaciones: gráfico + tabla');
chequear(comparar.modo === 'variables', 'comparaciones: modo variables activo');
chequear(
  (comparar.notaParcial || '').includes('Último año parcial'),
  `comparaciones: nota de año parcial (obtenido: ${comparar.notaParcial})`
);
await page.screenshot({ path: path.join(OUT, 'panel-comparar.png') });

// --- contexto: pozo individual ---
await page.evaluate(() => {
  const ws = window.wellscope;
  const p = ws.estado.pozos.find((f) => String(f.properties.id) === '9393') || ws.estado.pozos[0];
  ws.estado.seleccion = { props: p.properties, coord: p.geometry.coordinates };
  ws.mapa.marcarSeleccion(p.geometry.coordinates);
  ws.ficha.ocultar();
  ws.panel.setPozo(p.properties);
});
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('#ap-info dt')].some((d) => d.textContent === 'Profundidad') &&
    document.querySelectorAll('#ap-prod-grafico svg, #ap-prod .vacio').length > 0,
  { timeout: 60000 }
);
const panelPozo = await page.evaluate(() => ({
  contexto: document.querySelector('.ap-sub b')?.textContent,
  pestaña: document.querySelector('.apanel__tab[aria-selected="true"]')?.textContent,
  fichaOculta: document.getElementById('ficha').hidden,
  filasInfo: document.querySelectorAll('#ap-info dt').length,
  filasStats: document.querySelectorAll('#ap-stats dt').length,
  tieneProduccion: document.querySelectorAll('#ap-prod-grafico svg, #ap-prod .vacio').length > 0,
  poligonos: document.querySelector('#ap-info .ap-destacado span')?.textContent || null,
  sinTextoRoto: !document.getElementById('apanel-cuerpo').textContent.includes('undefined'),
}));
chequear(panelPozo.contexto && panelPozo.contexto !== 'Todos los pozos', 'panel pozo: contexto correcto');
chequear(panelPozo.fichaOculta, 'panel pozo: ficha oculta mientras el panel está abierto');
chequear(panelPozo.filasInfo >= 10, 'panel pozo: información completa');
chequear(panelPozo.poligonos === '1 polígono', `panel pozo: plural del área ("${panelPozo.poligonos}")`);
await page.screenshot({ path: path.join(OUT, 'panel-pozo.png') });

// --- cierre: la ficha del pozo vuelve a mostrarse ---
await page.click('#apanel-cerrar');
await esperar(450);
const cierre = await page.evaluate(() => ({
  panelOculto: document.getElementById('panel-analisis').hidden,
  aria: document.getElementById('btn-analisis').getAttribute('aria-expanded'),
  fichaVisible: !document.getElementById('ficha').hidden,
  sinClaseBody: !document.body.classList.contains('panel-abierto'),
}));
chequear(cierre.panelOculto && cierre.fichaVisible && cierre.sinClaseBody, 'cierre del panel restaura la ficha');

// --- Escape cierra el panel (sin cerrar la ficha) ---
await page.click('#btn-analisis');
await page.waitForFunction(() => !document.getElementById('panel-analisis').hidden, { timeout: 5000 });
await page.keyboard.press('Escape');
await page.waitForFunction(() => document.getElementById('panel-analisis').hidden, { timeout: 5000 });
const escapeCierra = await page.evaluate(() => ({
  panelOculto: document.getElementById('panel-analisis').hidden,
  fichaSigueVisible: !document.getElementById('ficha').hidden,
}));
chequear(escapeCierra.panelOculto && escapeCierra.fichaSigueVisible, 'Escape cierra el panel y conserva la ficha');


// --- zoom a una zona productiva: pozos sueltos + yacimientos ---
await page.evaluate(() => window.wellscope.mapa.map.jumpTo({ center: [-68.79, -38.15], zoom: 11 }));
await new Promise((r) => setTimeout(r, 3500));
const zoom = await page.evaluate(() => {
  const m = window.wellscope.mapa.map;
  const q = (l) => {
    try {
      return m.queryRenderedFeatures({ layers: [l] }).length;
    } catch {
      return -1;
    }
  };
  let enSource = -1;
  try {
    enSource = m.querySourceFeatures('yacimientos').length;
  } catch {}
  return {
    clusters: q('clusters'),
    puntos: q('pozos'),
    yacCapa: q('yac-fill'),
    yacEnSource: enSource,
    zoom: Number(m.getZoom().toFixed(2)),
  };
});
const capturaZoom = path.join(OUT, 'zoom.png');
await page.screenshot({ path: capturaZoom });

// --- responsive: vista móvil ---
await page.setViewport({ width: 390, height: 780 });
await esperar(1800);
await page.screenshot({ path: path.join(OUT, 'movil.png') });
const movil = await page.evaluate(() => ({
  viewport: `${window.innerWidth}x${window.innerHeight}`,
  fichaAncho: Math.round(document.getElementById('ficha').getBoundingClientRect().width),
}));

// --- el panel en móvil es hoja inferior ---
await page.evaluate(() => window.wellscope.panel.abrir());
await page.waitForFunction(() => !document.getElementById('panel-analisis').hidden, { timeout: 5000 });
await esperar(1500);
const movilPanel = await page.evaluate(() => {
  const r = document.getElementById('panel-analisis').getBoundingClientRect();
  return {
    ancho: Math.round(r.width),
    alto: Math.round(r.height),
    abajo: Math.round(r.bottom),
    vh: window.innerHeight,
    secciones: document.querySelectorAll('.apanel__seccion').length,
    sinTextoRoto: !document.getElementById('apanel-cuerpo').textContent.includes('undefined'),
  };
});
chequear(movilPanel.ancho <= 390 && movilPanel.abajo <= movilPanel.vh, 'móvil: el panel es una hoja inferior');
chequear(movilPanel.secciones >= 4, 'móvil: el panel conserva sus secciones');
await page.screenshot({ path: path.join(OUT, 'movil-panel.png') });
await page.evaluate(() => window.wellscope.panel.cerrar());

await browser.close();

console.log(
  JSON.stringify(
    {
      'ms en cargar': Date.now() - t0,
      ...info,
      panelFiltros: panel,
      pozosNeuquen: trasFiltro,
      ficha,
      leyenda,
      anio2022,
      panelAnalisis: panelAlcance,
      produccion: { hist: prodHist, mensual: prodMes, inyAguaDisponible: varCambiada },
      proyeccion: proyProvincia,
      glosario,
      comparaciones: comparar,
      panelPozo,
      cierre,
      escapeCierra,
      zoom,
      movil,
      movilPanel,
      capturas: [
        captura,
        path.join(OUT, 'panel-filtros.png'),
        capturaFicha,
        path.join(OUT, 'panel-analisis.png'),
        path.join(OUT, 'panel-glosario.png'),
        path.join(OUT, 'panel-comparar.png'),
        path.join(OUT, 'panel-pozo.png'),
        capturaZoom,
        path.join(OUT, 'movil.png'),
        path.join(OUT, 'movil-panel.png'),
      ],
      fallos: fallos.length ? fallos : 'ninguno',
      'errores de consola': consola.length ? consola.slice(0, 10) : 'ninguno',
    },
    null,
    2
  )
);

if (errores.length || fallos.length) {
  console.error(`\n✗ smoke con problemas: ${errores.length} errores de consola, ${fallos.length} fallos`);
  fallos.forEach((f) => console.error('  -', f));
  process.exitCode = 1;
} else {
  console.log('\n✓ smoke ok: sin errores de consola y con todas las verificaciones pasadas');
}
