/** ui.js — barra superior: filtros, buscador, leyenda y conteo de pozos. */

import { colorPorTipo } from './colors.js';

const $ = (id) => document.getElementById(id);

export function crearUI({ pozos, tipos, onFiltro, onSeleccion }) {
  const selects = {
    prov: $('f-prov'),
    cua: $('f-cua'),
    tipo: $('f-tipo'),
    est: $('f-est'),
    emp: $('f-emp'),
  };
  const btnLimpiar = $('f-limpiar');
  const inputBuscar = $('buscar');
  const listaResultados = $('resultados');
  const visibles = $('visibles');

  /* ---- panel de filtros desplegable ---- */
  const btnFiltros = $('btn-filtros');
  const panelFiltros = $('panel-filtros');
  const badge = $('f-badge');

  function abrirPanel(si) {
    panelFiltros.hidden = !si;
    btnFiltros.setAttribute('aria-expanded', String(si));
  }
  btnFiltros.addEventListener('click', () => abrirPanel(panelFiltros.hidden));
  document.addEventListener('click', (e) => {
    if (!panelFiltros.hidden && !e.target.closest('.acciones')) abrirPanel(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panelFiltros.hidden) return;
    abrirPanel(false);
    e.stopImmediatePropagation(); // el Escape no debe cerrar también la ficha
  });

  /* ---- opciones de los filtros ---- */
  rellenar(selects.prov, valores('prov'));
  rellenar(selects.cua, valores('cua'));
  rellenar(selects.tipo, tipos);
  rellenar(selects.est, valores('est'));
  rellenar(selects.emp, valores('emp'));

  function valores(campo) {
    const set = new Set();
    for (const f of pozos) {
      const v = f.properties[campo];
      if (v) set.add(v);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }

  function rellenar(select, valores) {
    for (const v of valores) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      select.appendChild(o);
    }
  }

  function leerFiltros() {
    const f = {};
    for (const [k, el] of Object.entries(selects)) {
      f[k] = el.value;
      el.dataset.activo = el.value ? 'si' : 'no';
    }
    return f;
  }

  function avisar() {
    const f = leerFiltros();
    const n = Object.values(f).filter(Boolean).length;
    btnLimpiar.hidden = n === 0;
    badge.hidden = n === 0;
    badge.textContent = String(n);
    onFiltro(f);
  }

  Object.values(selects).forEach((el) => el.addEventListener('change', avisar));
  btnLimpiar.addEventListener('click', () => {
    Object.values(selects).forEach((el) => (el.value = ''));
    avisar();
  });

  /* ---- leyenda plegable ---- */
  const leyenda = $('leyenda');
  leyenda.hidden = false;
  leyenda.innerHTML =
    `<button class="leyenda__cab" type="button" aria-expanded="true" title="Plegar o desplegar la leyenda">
      <span class="leyenda__titulo">Tipo de pozo</span>
      <span class="leyenda__toggle" aria-hidden="true">
        <svg viewBox="0 0 12 12"><path d="M2 4.5 6 8.5 10 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </span>
    </button>
    <div class="leyenda__cuerpo">` +
    tipos
      .map(
        (t) =>
          `<div class="leyenda__item"><span class="leyenda__punto" style="background:${colorPorTipo(t)}"></span>${escapeHtml(
            t
          )}</div>`
      )
      .join('') +
    '</div>';

  const cabLeyenda = leyenda.querySelector('.leyenda__cab');
  cabLeyenda.addEventListener('click', () => {
    const plegada = leyenda.dataset.plegada === 'si';
    leyenda.dataset.plegada = plegada ? 'no' : 'si';
    cabLeyenda.setAttribute('aria-expanded', String(plegada));
  });

  /* ---- buscador ---- */
  let pendiente = null;
  inputBuscar.addEventListener('input', () => {
    clearTimeout(pendiente);
    pendiente = setTimeout(buscar, 150);
  });
  inputBuscar.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') ocultarResultados();
    if (e.key === 'Enter') {
      const primero = listaResultados.querySelector('li');
      if (primero) primero.click();
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.buscador')) ocultarResultados();
  });

  function buscar() {
    const q = inputBuscar.value.trim().toLowerCase();
    if (q.length < 2) return ocultarResultados();
    const encontrados = [];
    for (const f of pozos) {
      const p = f.properties;
      const sigla = String(p.sigla || '').toLowerCase();
      const id = String(p.id || '');
      if (sigla.startsWith(q) || id === q || sigla.includes(q)) {
        encontrados.push(f);
        if (encontrados.length >= 8) break;
      }
    }
    if (!encontrados.length) return ocultarResultados();
    listaResultados.innerHTML = encontrados
      .map(
        (f) => `<li data-x="${f.geometry.coordinates[0]}" data-y="${f.geometry.coordinates[1]}">
          <div class="r-sigla">${escapeHtml(f.properties.sigla || '(sin sigla)')} <span class="r-det">· ID ${f.properties.id}</span></div>
          <div class="r-det">${escapeHtml([f.properties.yac, f.properties.prov].filter(Boolean).join(' · '))}</div>
        </li>`
      )
      .join('');
    listaResultados.hidden = false;
    listaResultados.querySelectorAll('li').forEach((li) => {
      li.addEventListener('click', () => {
        const f = encontrados.find(
          (x) => String(x.geometry.coordinates[0]) === li.dataset.x && String(x.geometry.coordinates[1]) === li.dataset.y
        );
        if (f) onSeleccion(f.properties, f.geometry.coordinates);
        ocultarResultados();
      });
    });
  }

  function ocultarResultados() {
    listaResultados.hidden = true;
    listaResultados.innerHTML = '';
  }

  return {
    setConteo(n) {
      visibles.textContent = n.toLocaleString('es-AR');
    },
    ocultarResultados,
  };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
