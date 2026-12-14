/** main.js — punto de entrada: carga datos, arma mapa, filtros, ficha y panel de análisis. */

import { cargarMeta, cargarPozos, cargarYacimientos, cargarConcesiones } from './data.js';
import { crearMapa } from './map.js';
import { crearUI } from './ui.js';
import { crearFicha } from './ficha.js';
import { crearPanel } from './panel.js';
import { tiposEnOrden } from './colors.js';
import { crearTema, temaActual } from './tema.js';
import { crearModos } from './modos.js';
import { hacerArrastrable } from './ventanas.js';

const estado = { pozos: [], filtrados: [], filtros: null, seleccion: null };

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "Datos actualizados a: agosto 2026" (último mes completo del extracto). */
function mostrarFechaDatos(meta) {
  const el = document.getElementById('datos-fecha');
  const corte = meta.datosActualizadosA || meta.corteMensual;
  if (!el || !corte) return;
  const [a, m] = corte.split('-');
  el.textContent = `Datos actualizados a: ${MESES[Number(m) - 1]} ${a}`;
  el.dataset.corto = `Datos a ${MESES_CORTOS[Number(m) - 1]} ${a}`; // pantallas angostas
  el.title = 'Último mes con producción declarada completa (meses posteriores con reportes parciales se excluyen)';
  el.hidden = false;
}

async function iniciar() {
  const meta = await cargarMeta();
  mostrarFechaDatos(meta);
  const [pozos, yacimientos] = await Promise.all([cargarPozos(), cargarYacimientos()]);
  estado.pozos = pozos;
  estado.filtrados = pozos;

  const tipos = tiposEnOrden(pozos);
  // la ficha avisa cuándo tiene el detalle del pozo, para resaltar su
  // yacimiento y su concesión en el mapa (el mapa se crea más abajo)
  let mapaRef = null;
  const codigo = (s) => (/\(([^()]+)\)\s*$/.exec(s || '') || [])[1] || null; // "EL TRAPIAL (TRA)" → "TRA"
  const ficha = crearFicha({
    meta,
    onDetalle: (p, det) =>
      mapaRef?.resaltar({
        yacimiento: det?.capIV?.idareayacimiento || codigo(p.yac),
        concesion: det?.capIV?.idareapermisoconcesion || codigo(p.area),
      }),
    onCerrar: () => mapaRef?.resaltar(null),
  });

  const mapa = await crearMapa({
    pozos,
    yacimientos,
    tipos,
    tema: temaActual(),
    onSeleccion: (props, coord) => seleccionar(props, coord, false),
    onYacimiento: (nombre) => elegirYacimiento(nombre),
  });

  mapaRef = mapa;
  crearTema({ boton: document.getElementById('btn-tema'), onCambio: (t) => mapa.setTema(t) });
  cargarConcesiones()
    .then((fc) => mapa.setConcesiones(fc))
    .catch((err) => console.warn('[concesiones]', err.message));

  // ui primero: su Escape cierra los filtros antes que el panel
  const ui = crearUI({
    pozos,
    tipos,
    onFiltro: aplicarFiltro,
    onSeleccion: (props, coord) => seleccionar(props, coord, true),
  });
  // ventanas flotantes que se pueden mover (ficha y panel de análisis)
  const ventanas = {
    ficha: hacerArrastrable(document.getElementById('ficha'), document.getElementById('ficha-asa'), { clave: 'wellscope-ficha' }),
    panel: hacerArrastrable(document.getElementById('panel-analisis'), document.querySelector('.apanel__cab'), {
      clave: 'wellscope-panel',
      onCambio: (suelto) => document.body.classList.toggle('apanel-suelto', suelto),
    }),
  };
  // modos del mapa (usa la leyenda que arma ui)
  const modos = crearModos({ mapa, yacimientos, meta });

  // panel lateral de análisis (contextual: pozo · yacimiento · filtros actuales)
  const panel = crearPanel({
    meta,
    pozos,
    yacimientos,
    onCerrar: () => {
      if (estado.seleccion) ficha.mostrar(estado.seleccion.props);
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
      ficha.mostrar(props);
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
  window.wellscope = { estado, mapa, ficha, panel, meta, temaActual, modos, ventanas };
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
