/** main.js — punto de entrada: carga datos, arma mapa, filtros, ficha y panel de análisis. */

import { cargarMeta, cargarPozos, cargarYacimientos } from './data.js';
import { crearMapa } from './map.js';
import { crearUI } from './ui.js';
import { crearFicha } from './ficha.js';
import { crearPanel } from './panel.js';
import { tiposEnOrden } from './colors.js';

const estado = { pozos: [], filtrados: [], filtros: null, seleccion: null };

async function iniciar() {
  const meta = await cargarMeta();
  const [pozos, yacimientos] = await Promise.all([cargarPozos(), cargarYacimientos()]);
  estado.pozos = pozos;
  estado.filtrados = pozos;

  const tipos = tiposEnOrden(pozos);
  const ficha = crearFicha();

  const mapa = await crearMapa({
    pozos,
    yacimientos,
    tipos,
    onSeleccion: (props, coord) => seleccionar(props, coord, false),
    onYacimiento: (nombre) => elegirYacimiento(nombre),
  });

  // ui primero: su Escape cierra los filtros antes que el panel
  const ui = crearUI({
    pozos,
    tipos,
    onFiltro: aplicarFiltro,
    onSeleccion: (props, coord) => seleccionar(props, coord, true),
  });

  // panel lateral de análisis (contextual: pozo · yacimiento · filtros actuales)
  const panel = crearPanel({
    meta,
    pozos,
    yacimientos,
    onCerrar: () => {
      if (estado.seleccion) ficha.mostrar(estado.seleccion.props, meta.productionYears);
    },
  });

  function etiquetaDeFiltros(f) {
    const partes = [f.prov, f.cua, f.tipo, f.est, f.emp].filter(Boolean);
    return partes.length ? partes.join(' · ') : 'Todos los pozos';
  }

  function aplicarFiltro(f) {
    const filtrados = estado.pozos.filter(({ properties: p }) => {
      return (
        (!f.prov || p.prov === f.prov) &&
        (!f.cua || p.cua === f.cua) &&
        (!f.tipo || p.tipo === f.tipo) &&
        (!f.est || p.est === f.est) &&
        (!f.emp || p.emp === f.emp)
      );
    });
    estado.filtros = f;
    estado.filtrados = filtrados;
    mapa.setPozos(filtrados);
    ui.setConteo(filtrados.length);
    panel.refrescar({ pozos: filtrados, etiqueta: etiquetaDeFiltros(f), filtros: f });
  }

  function seleccionar(props, coord, volar) {
    estado.seleccion = { props, coord };
    mapa.marcarSeleccion(coord);
    if (volar) mapa.centrarEn(coord, Math.max(mapa.map.getZoom(), 12));
    if (panel.abierto()) {
      ficha.ocultar();
      panel.setPozo(props);
    } else {
      ficha.mostrar(props, meta.productionYears);
    }
    ui.ocultarResultados();
  }

  // clic sobre un polígono de yacimiento/área: abre el panel con ese contexto
  function elegirYacimiento(nombre) {
    estado.seleccion = null;
    mapa.marcarSeleccion(null);
    panel.setYacimiento(nombre);
    if (!panel.abierto()) panel.abrir();
    ficha.ocultar();
    ui.ocultarResultados();
  }

  function cerrarFicha() {
    estado.seleccion = null;
    mapa.marcarSeleccion(null);
    ficha.ocultar();
    if (panel.abierto()) panel.usarFiltros();
  }

  document.getElementById('ficha-cerrar').addEventListener('click', cerrarFicha);

  // al abrir el panel con un pozo seleccionado, el panel toma su contexto
  document.getElementById('btn-analisis').addEventListener('click', () => {
    if (panel.abierto()) {
      ficha.ocultar();
      if (estado.seleccion) panel.setPozo(estado.seleccion.props);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      // filtros y panel ya habrán consumido el Escape si estaban abiertos
      estado.seleccion = null;
      ficha.ocultar();
      mapa.marcarSeleccion(null);
      panel.usarFiltros();
    }
  });

  ui.setConteo(pozos.length);

  // cierra la pantalla de carga cuando el mapa termina de dibujar
  mapa.map.once('idle', ocultarCarga);
  mapa.map.once('load', () => setTimeout(ocultarCarga, 500));
  mapa.map.once('error', () => setTimeout(ocultarCarga, 1500));
  setTimeout(ocultarCarga, 8000); // red de lenta o pestaña en background

  // acceso de depuración desde la consola del navegador
  window.wellscope = { estado, mapa, ficha, panel, meta };
}

function ocultarCarga() {
  const el = document.getElementById('cargando');
  if (!el.hidden) {
    el.style.opacity = '0';
    setTimeout(() => (el.hidden = true), 300);
  }
}

iniciar().catch((err) => {
  console.error(err);
  const el = document.getElementById('cargando');
  el.innerHTML = `<p style="max-width:420px;text-align:center">No se pudieron cargar los datos.<br><small>${err.message}</small></p>`;
});
