/** map.js — creación del mapa, capas geográficas y selección de pozos. */

import { Map, NavigationControl, AttributionControl, ScaleControl } from '../vendor/maplibre-gl.mjs';
import { expresionColor } from './colors.js';
import { movimientoReducido } from './tema.js';

const FUENTES = {
  /** Estilos vectoriales de OpenFreeMap (sin API key): Positron claro y Dark. */
  vectorial: {
    claro: 'https://tiles.openfreemap.org/styles/positron',
    oscuro: 'https://tiles.openfreemap.org/styles/dark',
  },
  /** Respaldo si no hay red o el estilo no responde: OSM raster. */
  raster: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
};

/** Estilo de respaldo: cartografía raster de OpenStreetMap. */
const estiloRaster = () => ({
  version: 8,
  glyphs: FUENTES.glyphs,
  sources: {
    base: {
      type: 'raster',
      tiles: FUENTES.raster,
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    { id: 'fondo', type: 'background', paint: { 'background-color': '#eef1f0' } },
    {
      id: 'base',
      type: 'raster',
      source: 'base',
      paint: { 'raster-opacity': 0.92, 'raster-saturation': -0.42, 'raster-contrast': -0.05 },
    },
  ],
});

/**
 * Descarga el estilo base y lo atenúa: límites más finos y discretos,
 * etiquetas un poco más suaves. Si falla, usa el respaldo raster.
 */
async function cargarEstilo(tema = 'claro') {
  try {
    const ctrl = new AbortController();
    const reloj = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(FUENTES.vectorial[tema] || FUENTES.vectorial.claro, { signal: ctrl.signal });
    clearTimeout(reloj);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const estilo = await r.json();
    suavizarEstilo(estilo, tema);
    return estilo;
  } catch (e) {
    console.warn('[mapa] basemap vectorial no disponible, se usa OSM raster:', (e && e.message) || e);
    return estiloRaster();
  }
}

/** Reduce el grosor y la intensidad de los límites; normaliza atribuciones. */
function suavizarEstilo(estilo, tema = 'claro') {
  for (const l of estilo.layers || []) {
    const p = (l.paint = l.paint || {});
    const esLimite = l.id.startsWith('boundary');

    // fondo tipo calco en modo claro; en oscuro, pizarra (el estilo Dark es casi negro)
    if (l.type === 'background') p['background-color'] = tema === 'oscuro' ? '#182127' : '#eef1f0';
    if (tema === 'oscuro' && l.type === 'fill' && /^water/.test(l.id)) p['fill-color'] = '#10171c';

    if (l.type === 'line') {
      if ('line-width' in p) p['line-width'] = escalarLinea(p['line-width'], 0.62);
      if (esLimite) {
        // límites administrativos: grises y transparentes, sin competir con los datos
        p['line-opacity'] = 0.35;
        p['line-color'] = tema === 'oscuro' ? '#7d8990' : '#8a959b';
      } else if (typeof p['line-opacity'] === 'number') {
        p['line-opacity'] = Math.min(p['line-opacity'], 0.72);
      }
    }

    if (l.type === 'symbol' && typeof p['text-opacity'] === 'number') {
      p['text-opacity'] = Math.min(p['text-opacity'], 0.92);
    }
  }

  for (const src of Object.values(estilo.sources || {})) {
    if (src.type === 'vector' && !src.attribution) {
      src.attribution = '© OpenStreetMap · © OpenMapTiles · © OpenFreeMap';
    }
  }
  return estilo;
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Escala los resultados numéricos de un valor de `line-width`.
 * Soporta números simples y expresiones `["step"|"interpolate", …, ["zoom"], …]`.
 * Nunca se envuelve la expresión: `["zoom"]` solo puede ser entrada de un
 * `step`/`interpolate` de primer nivel, si no la validación rechaza el estilo.
 * Si la expresión es otra, se devuelve tal cual (más seguro que romperla).
 */
function escalarLinea(v, f) {
  if (typeof v === 'number') return round2(v * f);
  if (!Array.isArray(v)) return v;
  const salidas = (arr, inicio) => {
    const c = [...arr];
    for (let i = inicio; i < c.length; i += 2) if (typeof c[i] === 'number') c[i] = round2(c[i] * f);
    return c;
  };
  if (v[0] === 'step' && v[1] && v[1][0] === 'zoom') return salidas(v, 2);
  if (v[0] === 'interpolate' && v[2] && v[2][0] === 'zoom') return salidas(v, 4);
  return v;
}

/**
 * Colores de las capas propias según el tema ("Carta técnica"):
 * yacimientos en oliva, concesión con contorno magenta discontinuo,
 * clusters y selección en tinta grafito (o tinta clara en modo oscuro).
 */
const PINTURA = {
  claro: {
    'yac-fill': { 'fill-color': '#7c8f4e', 'fill-opacity': 0.12 },
    'yac-line': { 'line-color': '#6b7d3f', 'line-opacity': 0.6 },
    'conc-sel-fill': { 'fill-color': '#b0368a', 'fill-opacity': 0.04 },
    'conc-sel-line': { 'line-color': '#b0368a', 'line-opacity': 0.95 },
    'yac-sel-fill': { 'fill-color': '#7c8f4e', 'fill-opacity': 0.34 },
    'yac-sel-line': { 'line-color': '#4f5f2b' },
    clusters: { 'circle-color': '#1f2a30', 'circle-stroke-color': '#ffffff' },
    'clusters-count': { 'text-color': '#ffffff' },
    pozos: { 'circle-stroke-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#1f2a30', 'rgba(255,255,255,0.95)'] },
    'seleccion-ring': { 'circle-color': 'rgba(31,42,48,0.08)', 'circle-stroke-color': '#1f2a30' },
  },
  oscuro: {
    'yac-fill': { 'fill-color': '#a9bf74', 'fill-opacity': 0.1 },
    'yac-line': { 'line-color': '#a9bf74', 'line-opacity': 0.5 },
    'conc-sel-fill': { 'fill-color': '#d86db8', 'fill-opacity': 0.06 },
    'conc-sel-line': { 'line-color': '#d86db8', 'line-opacity': 0.95 },
    'yac-sel-fill': { 'fill-color': '#a9bf74', 'fill-opacity': 0.3 },
    'yac-sel-line': { 'line-color': '#c8db99' },
    clusters: { 'circle-color': '#e3e8ea', 'circle-stroke-color': '#151c21' },
    'clusters-count': { 'text-color': '#151c21' },
    pozos: { 'circle-stroke-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#ffffff', 'rgba(21,28,33,0.9)'] },
    'seleccion-ring': { 'circle-color': 'rgba(227,232,234,0.10)', 'circle-stroke-color': '#ffffff' },
  },
};
const OPACIDAD = (l) => (l.endsWith('fill') ? 'fill-opacity' : l.endsWith('line') ? 'line-opacity' : null);

/** Fuentes y capas que agrega WellScope sobre el mapa base (se conservan al cambiar de tema). */
const FUENTES_PROPIAS = ['yacimientos', 'concesiones', 'pozos', 'seleccion'];
const CAPAS_PROPIAS = ['yac-fill', 'yac-line', 'conc-sel-fill', 'conc-sel-line', 'yac-sel-fill', 'yac-sel-line', 'clusters', 'clusters-count', 'pozos', 'seleccion-ring'];

/**
 * Crea el mapa con las capas de yacimientos y pozos.
 * @param {{pozos: object[], yacimientos: object, tipos: string[], tema?: 'claro'|'oscuro', onSeleccion: Function, onYacimiento?: Function}} opts
 */
export async function crearMapa({ pozos, yacimientos, tipos, tema = 'claro', onSeleccion, onYacimiento }) {
  const style = await cargarEstilo(tema);
  let temaMapa = tema;
  const dur = (ms) => (movimientoReducido() ? 0 : ms);
  const pintura = (id) => PINTURA[temaMapa][id] || {};

  const map = new Map({
    container: 'mapa',
    style,
    center: [-64.6, -38.4],
    zoom: 4.1,
    minZoom: 2,
    attributionControl: false,
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-right');
  map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

  map.on('error', (e) => {
    // los tiles/glyphs externos degradan sin romper el mapa: solo avisamos
    console.warn('[mapa]', (e && e.error && e.error.message) || e);
  });

  map.on('load', () => {
    /* --- yacimientos: polígonos oliva, a un segundo plano; aparecen gradualmente --- */
    map.addSource('yacimientos', { type: 'geojson', data: yacimientos });
    map.addLayer({
      id: 'yac-fill',
      type: 'fill',
      source: 'yacimientos',
      paint: { ...pintura('yac-fill'), 'fill-opacity': 0, 'fill-opacity-transition': { duration: dur(400) } },
    });
    map.addLayer({
      id: 'yac-line',
      type: 'line',
      source: 'yacimientos',
      paint: { ...pintura('yac-line'), 'line-width': 1, 'line-opacity': 0, 'line-opacity-transition': { duration: dur(400) } },
    });
    requestAnimationFrame(() => {
      map.setPaintProperty('yac-fill', 'fill-opacity', pintura('yac-fill')['fill-opacity']);
      map.setPaintProperty('yac-line', 'line-opacity', pintura('yac-line')['line-opacity']);
    });

    /* --- resaltado del pozo seleccionado: su yacimiento y su concesión --- */
    map.addSource('concesiones', { type: 'geojson', data: geojsonVacio() });
    const NINGUNO = ['==', ['get', 'id'], '__ninguno__'];
    map.addLayer({
      id: 'conc-sel-fill',
      type: 'fill',
      source: 'concesiones',
      filter: NINGUNO,
      paint: { ...pintura('conc-sel-fill') },
    });
    map.addLayer({
      id: 'conc-sel-line',
      type: 'line',
      source: 'concesiones',
      filter: NINGUNO,
      paint: { ...pintura('conc-sel-line'), 'line-width': 2, 'line-dasharray': [3, 2] },
    });
    map.addLayer({
      id: 'yac-sel-fill',
      type: 'fill',
      source: 'yacimientos',
      filter: NINGUNO,
      paint: { ...pintura('yac-sel-fill') },
    });
    map.addLayer({
      id: 'yac-sel-line',
      type: 'line',
      source: 'yacimientos',
      filter: NINGUNO,
      paint: { ...pintura('yac-sel-line'), 'line-width': 2.4 },
    });

    /* --- pozos --- */
    map.addSource('pozos', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: pozos },
      cluster: true,
      clusterRadius: 46,
      clusterMaxZoom: 11,
      promoteId: 'id',
    });

    map.addLayer({
      id: 'clusters',
      type: 'circle',
      source: 'pozos',
      filter: ['has', 'point_count'],
      paint: {
        ...pintura('clusters'),
        'circle-stroke-width': 1.6,
        'circle-radius': ['step', ['get', 'point_count'], 12, 50, 15, 500, 18, 5000, 22],
        'circle-opacity': 0.92,
      },
    });

    map.addLayer({
      id: 'clusters-count',
      type: 'symbol',
      source: 'pozos',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 11,
        'text-font': ['Noto Sans Regular'],
      },
      paint: { ...pintura('clusters-count') },
    });

    map.addLayer({
      id: 'pozos',
      type: 'circle',
      source: 'pozos',
      filter: ['!', ['has', 'point_count']],
      paint: {
        ...pintura('pozos'),
        'circle-color': expresionColor(tipos),
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3, 8, 4.4, 13, 6.5],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          2.2,
          1,
        ],
      },
    });

    /* --- pozo seleccionado: anillo de tinta --- */
    map.addSource('seleccion', { type: 'geojson', data: geojsonVacio() });
    map.addLayer({
      id: 'seleccion-ring',
      type: 'circle',
      source: 'seleccion',
      paint: { ...pintura('seleccion-ring'), 'circle-radius': 14, 'circle-stroke-width': 2 },
    });

    /* --- interacción --- */
    const src = map.getSource('pozos');
    map.on('click', 'clusters', (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0];
      if (!f) return;
      const clusterId = f.properties.cluster_id;
      src.getClusterExpansionZoom(clusterId).then((z) => {
        map.easeTo({ center: f.geometry.coordinates, zoom: z, duration: dur(400) });
      });
    });

    map.on('click', 'pozos', (e) => {
      const f = e.features && e.features[0];
      if (f) onSeleccion(f.properties, f.geometry.coordinates);
    });

    // clic sobre un polígono de yacimiento/área (si no hay un pozo encima)
    if (onYacimiento) {
      map.on('click', 'yac-fill', (e) => {
        const encima = map.queryRenderedFeatures(e.point, { layers: ['pozos', 'clusters', 'clusters-count'] });
        if (encima.length) return; // el pozo (o el cluster) tiene prioridad
        const f = e.features && e.features[0];
        if (f && f.properties.nombre) onYacimiento(f.properties.nombre);
      });
      map.on('mouseenter', 'yac-fill', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'yac-fill', () => (map.getCanvas().style.cursor = ''));
    }

    let hoverId = null;
    map.on('mousemove', 'pozos', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const f = e.features && e.features[0];
      if (!f || f.id === hoverId) return;
      if (hoverId !== null) map.setFeatureState({ source: 'pozos', id: hoverId }, { hover: false });
      hoverId = f.id;
      map.setFeatureState({ source: 'pozos', id: hoverId }, { hover: true });
    });
    map.on('mouseleave', 'pozos', () => {
      map.getCanvas().style.cursor = '';
      if (hoverId !== null) map.setFeatureState({ source: 'pozos', id: hoverId }, { hover: false });
      hoverId = null;
    });
    map.on('mouseenter', 'clusters', () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', 'clusters', () => (map.getCanvas().style.cursor = ''));
  });

  return {
    map,
    /** Reemplaza los puntos mostrados (aplica filtros). */
    setPozos(features) {
      const src = map.getSource('pozos');
      if (src) src.setData({ type: 'FeatureCollection', features });
    },
    /** Marca el pozo seleccionado. */
    marcarSeleccion(coord) {
      const src = map.getSource('seleccion');
      if (!src) return;
      src.setData(
        coord
          ? {
              type: 'FeatureCollection',
              features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: coord }, properties: {} }],
            }
          : geojsonVacio()
      );
    },
    /** Carga los polígonos de concesiones (solo se dibujan al resaltar). */
    setConcesiones(fc) {
      const src = map.getSource('concesiones');
      if (src) src.setData(fc);
      else map.once('load', () => map.getSource('concesiones')?.setData(fc));
    },
    /**
     * Resalta el yacimiento y la concesión de un pozo (ids del CSV de
     * producción: idareayacimiento / idareapermisoconcesion). null = quitar.
     */
    resaltar(sel) {
      const { yacimiento = null, concesion = null } = sel || {};
      const aplicar = () => {
        const filtro = (id) => ['==', ['get', 'id'], id ?? '__ninguno__'];
        const capas = { 'yac-sel-fill': yacimiento, 'yac-sel-line': yacimiento, 'conc-sel-fill': concesion, 'conc-sel-line': concesion };
        for (const [l, id] of Object.entries(capas)) {
          if (!map.getLayer(l)) continue;
          map.setFilter(l, filtro(id));
          // aparición gradual del resaltado: de transparente a su opacidad
          const prop = OPACIDAD(l);
          const meta = pintura(l)[prop] ?? 1;
          map.setPaintProperty(l, `${prop}-transition`, { duration: 0 });
          map.setPaintProperty(l, prop, 0);
          map.setPaintProperty(l, `${prop}-transition`, { duration: dur(320) });
          requestAnimationFrame(() => map.getLayer(l) && map.setPaintProperty(l, prop, meta));
        }
      };
      if (map.getLayer('yac-sel-fill')) aplicar();
      else map.once('load', aplicar);
    },
    centrarEn(coord, zoom = 13) {
      if (movimientoReducido()) map.jumpTo({ center: coord, zoom });
      else map.flyTo({ center: coord, zoom, duration: 400, curve: 1.2, essential: true });
    },
    /**
     * Cambia el mapa base al tema pedido conservando las capas propias
     * (yacimientos, concesiones, pozos y selección) y recolorándolas.
     */
    async setTema(tema) {
      if (tema === temaMapa || !PINTURA[tema]) return;
      temaMapa = tema;
      const base = await cargarEstilo(tema);
      if (temaMapa !== tema) return; // otro cambio más reciente
      map.setStyle(base, {
        diff: false,
        transformStyle: (previo, nuevo) => ({
          ...nuevo,
          sources: {
            ...nuevo.sources,
            ...Object.fromEntries(FUENTES_PROPIAS.filter((id) => previo.sources[id]).map((id) => [id, previo.sources[id]])),
          },
          layers: [...nuevo.layers, ...previo.layers.filter((l) => CAPAS_PROPIAS.includes(l.id))],
        }),
      });
      map.once('styledata', () => {
        for (const [id, props] of Object.entries(PINTURA[tema])) {
          if (!map.getLayer(id)) continue;
          for (const [k, v] of Object.entries(props)) map.setPaintProperty(id, k, v);
        }
      });
    },
    tema: () => temaMapa,
    /** Ajusta la vista para que se vean los pozos filtrados. */
    encuadrar(features, soloSiPocos = true) {
      if (!features.length) return;
      if (soloSiPocos && features.length > 400) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const f of features) {
        const [x, y] = f.geometry.coordinates;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 70, maxZoom: 12, duration: dur(400) });
    },
  };
}

const geojsonVacio = () => ({ type: 'FeatureCollection', features: [] });
