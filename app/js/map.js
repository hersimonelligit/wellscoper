/** map.js — creación del mapa, capas geográficas y selección de pozos. */

import { Map, NavigationControl, AttributionControl, ScaleControl } from '../vendor/maplibre-gl.mjs';
import { expresionColor } from './colors.js';

const FUENTES = {
  /** Estilo vectorial Positron (OpenFreeMap): sin API key, se puede recolorear. */
  vectorial: 'https://tiles.openfreemap.org/styles/positron',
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
    { id: 'fondo', type: 'background', paint: { 'background-color': '#e8ecf1' } },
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
async function cargarEstilo() {
  try {
    const ctrl = new AbortController();
    const reloj = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(FUENTES.vectorial, { signal: ctrl.signal });
    clearTimeout(reloj);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const estilo = await r.json();
    suavizarEstilo(estilo);
    return estilo;
  } catch (e) {
    console.warn('[mapa] basemap vectorial no disponible, se usa OSM raster:', (e && e.message) || e);
    return estiloRaster();
  }
}

/** Reduce el grosor y la intensidad de los límites; normaliza atribuciones. */
function suavizarEstilo(estilo) {
  for (const l of estilo.layers || []) {
    const p = (l.paint = l.paint || {});
    const esLimite = l.id.startsWith('boundary');

    if (l.type === 'line') {
      if ('line-width' in p) p['line-width'] = escalarLinea(p['line-width'], 0.62);
      if (esLimite) {
        // límites administrativos: grises y transparentes, sin competir con los datos
        p['line-opacity'] = 0.35;
        p['line-color'] = '#8a97ad';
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
 * Crea el mapa con las capas de yacimientos y pozos.
 * @param {{pozos: object[], yacimientos: object, tipos: string[], onSeleccion: Function, onYacimiento?: Function}} opts
 */
export async function crearMapa({ pozos, yacimientos, tipos, onSeleccion, onYacimiento }) {
  const style = await cargarEstilo();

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
    /* --- yacimientos: polígonos turquesa, a un segundo plano --- */
    map.addSource('yacimientos', { type: 'geojson', data: yacimientos });
    map.addLayer({
      id: 'yac-fill',
      type: 'fill',
      source: 'yacimientos',
      paint: { 'fill-color': '#10b5ab', 'fill-opacity': 0.10 },
    });
    map.addLayer({
      id: 'yac-line',
      type: 'line',
      source: 'yacimientos',
      paint: { 'line-color': '#0b7f78', 'line-opacity': 0.55, 'line-width': 1 },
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
        'circle-color': '#101a2b',
        'circle-stroke-color': '#ffffff',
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
      paint: { 'text-color': '#ffffff' },
    });

    map.addLayer({
      id: 'pozos',
      type: 'circle',
      source: 'pozos',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': expresionColor(tipos),
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3, 8, 4.4, 13, 6.5],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          2.2,
          1,
        ],
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          '#eda13c', // ámbar al pasar el mouse
          'rgba(255,255,255,0.95)',
        ],
      },
    });

    /* --- pozo seleccionado: anillo turquesa --- */
    map.addSource('seleccion', { type: 'geojson', data: geojsonVacio() });
    map.addLayer({
      id: 'seleccion-ring',
      type: 'circle',
      source: 'seleccion',
      paint: {
        'circle-color': 'rgba(16,181,171,0.18)',
        'circle-radius': 15,
        'circle-stroke-color': '#10b5ab',
        'circle-stroke-width': 2,
      },
    });

    /* --- interacción --- */
    const src = map.getSource('pozos');
    map.on('click', 'clusters', (e) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0];
      if (!f) return;
      const clusterId = f.properties.cluster_id;
      src.getClusterExpansionZoom(clusterId).then((z) => {
        map.easeTo({ center: f.geometry.coordinates, zoom: z });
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
    centrarEn(coord, zoom = 13) {
      map.flyTo({ center: coord, zoom, essential: true });
    },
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
      map.fitBounds([[minX, minY], [maxX, maxY]], { padding: 70, maxZoom: 12, duration: 600 });
    },
  };
}

const geojsonVacio = () => ({ type: 'FeatureCollection', features: [] });
