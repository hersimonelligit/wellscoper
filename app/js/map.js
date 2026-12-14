/** map.js — creación del mapa, capas geográficas y selección de pozos. */

import { Map, NavigationControl, AttributionControl, ScaleControl } from '../vendor/maplibre-gl.mjs';
import { expresionColor } from './colors.js';
import { movimientoReducido } from './tema.js';
import { imagenInsignia } from './operadoras.js';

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
    { id: 'fondo', type: 'background', paint: { 'background-color': '#dcd2bc' } },
    {
      id: 'base',
      type: 'raster',
      source: 'base',
      paint: { 'raster-opacity': 0.8, 'raster-saturation': -0.6, 'raster-contrast': -0.05, 'raster-hue-rotate': 0 },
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

/**
 * Paleta "papel kraft" para el mapa base claro (Positron recoloreado):
 * tierra color papel madera, agua gris verdoso, rutas en papel claro con
 * borde sepia y textos en tinta marrón. Se aplica por id de capa.
 */
const KRAFT = [
  [/^background$/, 'background-color', '#dcd2bc'],
  [/^water$/, 'fill-color', '#b9c4c0'],
  [/^waterway$/, 'line-color', '#a9b7b3'],
  [/^park$|^landcover_wood$/, 'fill-color', '#d2c9ac'],
  [/^landcover_(ice_shelf|glacier)$/, 'fill-color', '#e7e1d2'],
  [/^landuse_residential$/, 'fill-color', '#d6cbb2'],
  [/^building$/, 'fill-color', '#cbbfa3'],
  [/^aeroway-area$|^road_area_pier$/, 'fill-color', '#d6ccb4'],
  [/casing$/, 'line-color', '#b4a382'],
  [/^highway_(major|motorway)_(inner|subtle)$|^highway_motorway_bridge_inner$|^tunnel_motorway_inner$/, 'line-color', '#efe6d2'],
  [/^highway_(minor|path)$|^road_pier$|^aeroway-(taxiway|runway)$/, 'line-color', '#e6dcc6'],
  [/^railway/, 'line-color', '#a8987a'],
  [/^water_name|^waterway_line_label/, 'text-color', '#4f6662'],
  [/^(label_|airport|highway-name)/, 'text-color', '#4a3f2e'],
];

/** Reduce el grosor y la intensidad de los límites; normaliza atribuciones. */
function suavizarEstilo(estilo, tema = 'claro') {
  for (const l of estilo.layers || []) {
    const p = (l.paint = l.paint || {});
    const esLimite = l.id.startsWith('boundary');

    // modo claro: papel kraft; oscuro: pizarra (el estilo Dark es casi negro)
    if (tema === 'claro') {
      for (const [re, prop, color] of KRAFT) if (re.test(l.id) && prop.split('-')[0] === (l.type === 'symbol' ? 'text' : l.type)) p[prop] = color;
      if (l.type === 'symbol' && 'text-color' in p) {
        p['text-halo-color'] = 'rgba(226,216,192,0.9)';
        p['text-halo-width'] = 1.2;
      }
    } else if (l.type === 'background') p['background-color'] = '#182127';
    if (tema === 'oscuro' && l.type === 'fill' && /^water/.test(l.id)) p['fill-color'] = '#10171c';

    if (l.type === 'line') {
      if ('line-width' in p) p['line-width'] = escalarLinea(p['line-width'], 0.62);
      if (esLimite) {
        // límites administrativos: grises y transparentes, sin competir con los datos
        p['line-opacity'] = 0.35;
        p['line-color'] = tema === 'oscuro' ? '#7d8990' : '#7a6a4f';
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
    clusters: { 'circle-color': '#2a2721', 'circle-stroke-color': '#f4ecdc' },
    'clusters-count': { 'text-color': '#f4ecdc' },
    pozos: { 'circle-stroke-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#2a2721', 'rgba(250,245,233,0.95)'] },
    'seleccion-ring': { 'circle-color': 'rgba(42,39,33,0.10)', 'circle-stroke-color': '#2a2721' },
    // densidad: de arena a marrón petróleo (los polígonos se apilan: el centro se oscurece)
    'dens-fill': { 'fill-color': ['interpolate', ['linear'], ['get', 'nivel'], 0, '#f1dc9a', 3, '#dc9a45', 6, '#9c4318', 8, '#3f1206'], 'fill-opacity': 0.32 },
    'dens-line': { 'line-color': '#5e3314', 'line-opacity': 0.6 },
    'dens-etq': { 'text-color': '#4a2a10', 'text-halo-color': 'rgba(232,222,200,0.95)' },
    'op-fill': { 'fill-opacity': 0.34 },
    'op-line': { 'line-opacity': 0.85 },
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
    'dens-fill': { 'fill-color': ['interpolate', ['linear'], ['get', 'nivel'], 0, '#4d3d1c', 3, '#a86a26', 6, '#eb9d3c', 8, '#fff0b8'], 'fill-opacity': 0.3 },
    'dens-line': { 'line-color': '#f3c77a', 'line-opacity': 0.55 },
    'dens-etq': { 'text-color': '#f6deb0', 'text-halo-color': 'rgba(21,28,33,0.9)' },
    'op-fill': { 'fill-opacity': 0.3 },
    'op-line': { 'line-opacity': 0.85 },
  },
};
const OPACIDAD = (l) => (l.endsWith('fill') ? 'fill-opacity' : l.endsWith('line') ? 'line-opacity' : null);

/** Fuentes y capas que agrega WellScope sobre el mapa base (se conservan al cambiar de tema). */
const FUENTES_PROPIAS = ['yacimientos', 'concesiones', 'pozos', 'seleccion', 'densidad', 'operadoras-puntos'];
const CAPAS_PROPIAS = ['yac-fill', 'yac-line', 'dens-fill', 'dens-line', 'dens-etq', 'op-fill', 'op-line', 'op-insignias', 'conc-sel-fill', 'conc-sel-line', 'yac-sel-fill', 'yac-sel-line', 'clusters', 'clusters-count', 'pozos', 'seleccion-ring'];

/** Capas visibles en cada modo del mapa (el resto se oculta). */
const MODOS = {
  pozos: ['yac-fill', 'yac-line', 'clusters', 'clusters-count', 'pozos'],
  densidad: ['yac-line', 'dens-fill', 'dens-line', 'dens-etq'],
  operadoras: ['op-fill', 'op-line', 'op-insignias'],
};
const CAPAS_DE_MODO = [...new Set(Object.values(MODOS).flat())];

/**
 * Crea el mapa con las capas de yacimientos y pozos.
 * @param {{pozos: object[], yacimientos: object, tipos: string[], tema?: 'claro'|'oscuro', onSeleccion: Function, onYacimiento?: Function}} opts
 */
export async function crearMapa({ pozos, yacimientos, tipos, tema = 'claro', onSeleccion, onYacimiento }) {
  const style = await cargarEstilo(tema);
  let temaMapa = tema;
  let modoMapa = 'pozos';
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

  // textura de papel por encima del mapa base y por debajo de los controles
  const papel = document.createElement('div');
  papel.className = 'mapa__papel';
  map.getCanvasContainer().after(papel);

  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-right');
  map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

  map.on('error', (e) => {
    // los tiles/glyphs externos degradan sin romper el mapa: solo avisamos
    console.warn('[mapa]', (e && e.error && e.error.message) || e);
  });

  // las insignias de operadoras se dibujan a pedido (y se rehacen tras cambiar de tema)
  map.on('styleimagemissing', (e) => {
    if (!e.id.startsWith('op-') || map.hasImage(e.id)) return;
    const { imagen, pixelRatio } = imagenInsignia(e.id);
    map.addImage(e.id, imagen, { pixelRatio });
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

    /* --- modo Densidad: curvas de nivel de petróleo acumulado (ocultas al inicio) --- */
    const oculto = { visibility: 'none' };
    map.addSource('densidad', { type: 'geojson', data: geojsonVacio() });
    map.addLayer({ id: 'dens-fill', type: 'fill', source: 'densidad', layout: { ...oculto }, paint: { ...pintura('dens-fill') } });
    map.addLayer({
      id: 'dens-line',
      type: 'line',
      source: 'densidad',
      layout: { ...oculto, 'line-join': 'round' },
      paint: { ...pintura('dens-line'), 'line-width': ['interpolate', ['linear'], ['get', 'nivel'], 0, 0.6, 8, 1.4] },
    });
    map.addLayer({
      id: 'dens-etq',
      type: 'symbol',
      source: 'densidad',
      layout: {
        ...oculto,
        'symbol-placement': 'line',
        'symbol-spacing': 280,
        'text-field': ['get', 'etiqueta'],
        'text-size': 11,
        'text-font': ['Noto Sans Regular'],
        'text-max-angle': 30,
      },
      paint: { ...pintura('dens-etq'), 'text-halo-width': 1.4 },
    });

    /* --- modo Operadoras: yacimientos coloreados por operadora + insignias --- */
    map.addLayer({ id: 'op-fill', type: 'fill', source: 'yacimientos', layout: { ...oculto }, paint: { ...pintura('op-fill'), 'fill-color': '#8a8070' } });
    map.addLayer({ id: 'op-line', type: 'line', source: 'yacimientos', layout: { ...oculto }, paint: { ...pintura('op-line'), 'line-color': '#8a8070', 'line-width': 1 } });
    map.addSource('operadoras-puntos', { type: 'geojson', data: geojsonVacio() });
    map.addLayer({
      id: 'op-insignias',
      type: 'symbol',
      source: 'operadoras-puntos',
      layout: {
        ...oculto,
        'icon-image': ['get', 'icono'],
        'icon-allow-overlap': false,
        'symbol-sort-key': ['get', 'orden'],
        'icon-padding': 3,
      },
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
        'text-size': 12,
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
      for (const capa of ['op-fill', 'op-insignias']) {
        map.on('click', capa, (e) => {
          const f = e.features && e.features[0];
          const nombre = f && (f.properties.yacimiento || f.properties.nombre);
          if (nombre) onYacimiento(nombre);
        });
        map.on('mouseenter', capa, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', capa, () => (map.getCanvas().style.cursor = ''));
      }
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
    /** Datos del modo Densidad (GeoJSON de curvas de nivel). */
    setDensidad(fc) {
      map.getSource('densidad')?.setData(fc);
    },
    /** Datos del modo Operadoras (de operadoras.js → prepararOperadoras). */
    setOperadoras({ puntos, expresionColor }) {
      map.getSource('operadoras-puntos')?.setData(puntos);
      if (map.getLayer('op-fill')) {
        map.setPaintProperty('op-fill', 'fill-color', expresionColor);
        map.setPaintProperty('op-line', 'line-color', expresionColor);
      }
    },
    /** Cambia el modo del mapa: 'pozos' | 'densidad' | 'operadoras'. */
    setModo(modo) {
      if (!MODOS[modo] || !map.getLayer('pozos')) return;
      modoMapa = modo;
      const visibles = new Set(MODOS[modo]);
      for (const capa of CAPAS_DE_MODO) {
        if (!map.getLayer(capa)) continue;
        const ver = visibles.has(capa);
        const antes = map.getLayoutProperty(capa, 'visibility') !== 'none';
        map.setLayoutProperty(capa, 'visibility', ver ? 'visible' : 'none');
        // aparición gradual de las capas que se encienden
        const prop = OPACIDAD(capa);
        if (ver && !antes && prop) {
          const meta = pintura(capa)[prop] ?? 1;
          map.setPaintProperty(capa, `${prop}-transition`, { duration: 0 });
          map.setPaintProperty(capa, prop, 0);
          map.setPaintProperty(capa, `${prop}-transition`, { duration: dur(400) });
          requestAnimationFrame(() => map.getLayer(capa) && map.setPaintProperty(capa, prop, meta));
        }
      }
    },
    modo: () => modoMapa,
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
