/** modos.js — selector de modo del mapa (Pozos · Densidad · Operadoras)
 *  y la leyenda que corresponde a cada uno. */

import { cargarDensidad } from './data.js';
import { prepararOperadoras, COLOR_OTRAS } from './operadoras.js';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const mes = (am) => (am ? `${MESES[Number(am.slice(5, 7)) - 1]} ${am.slice(0, 4)}` : '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ETIQUETAS = { pozos: 'Pozos', densidad: 'Densidad de petróleo', operadoras: 'Operadoras' };
const TITULOS = { pozos: 'Tipo de pozo', densidad: 'Petróleo extraído', operadoras: 'Operadora por yacimiento' };

/** Colores de la rampa de densidad en la leyenda (iguales a los del mapa, modo claro). */
const RAMPA = ['#f1dc9a', '#ebc47c', '#e4ac60', '#dc9a45', '#c97535', '#b25a26', '#9c4318', '#6e2a0f', '#3f1206'];

export function crearModos({ mapa, yacimientos, meta }) {
  const cont = document.getElementById('modos');
  const leyenda = document.getElementById('leyenda');
  const titulo = leyenda.querySelector('.leyenda__titulo');
  const cuerpo = leyenda.querySelector('.leyenda__cuerpo');
  const original = { titulo: titulo.textContent, cuerpo: cuerpo.innerHTML };
  let operadoras = null;
  let actual = 'pozos';

  cont.innerHTML = Object.entries(ETIQUETAS)
    .map(
      ([id, txt]) =>
        `<button type="button" role="radio" data-modo="${id}" aria-checked="${id === 'pozos'}">${txt}</button>`
    )
    .join('');
  cont.hidden = false;
  document.getElementById('mapa').appendChild(cont); // flota sobre el mapa, arriba a la izquierda
  const botones = [...cont.querySelectorAll('button')];
  botones.forEach((b) => b.addEventListener('click', () => elegir(b.dataset.modo)));
  cont.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = botones.findIndex((b) => b.dataset.modo === actual);
    const sig = botones[(i + (e.key === 'ArrowRight' ? 1 : botones.length - 1)) % botones.length];
    elegir(sig.dataset.modo);
    sig.focus();
  });

  function leyendaDensidad() {
    const d = meta.densidad;
    if (!d) return '<p class="leyenda__nota">Sin curvas de densidad: correr <code>npm run process</code>.</p>';
    const niveles = d.niveles
      .slice()
      .reverse()
      .map((v, j, arr) => {
        const i = arr.length - 1 - j;
        const txt = v >= 1e6 ? `${v / 1e6} M` : v >= 1e3 ? `${v / 1e3} mil` : String(v);
        return `<div class="leyenda__item"><span class="leyenda__rampa" style="background:${RAMPA[Math.min(i, RAMPA.length - 1)]}"></span>más de ${txt}</div>`;
      })
      .join('');
    return `<p class="leyenda__unidad">m³ por km², acumulado ${mes(d.desde)} – ${mes(d.hasta)}</p>${niveles}
      <p class="leyenda__nota">Dónde se extrajo más petróleo, no dónde quedan reservas. Volumen de ${d.pozos.toLocaleString('es-AR')} pozos repartido en un radio de ~${d.sigmaKm * 3} km.</p>`;
  }

  function leyendaOperadoras() {
    const top = operadoras.ranking.filter((r) => r.color !== COLOR_OTRAS);
    const resto = operadoras.ranking.length - top.length;
    return (
      top
        .map(
          (r) =>
            `<div class="leyenda__item" title="${esc(r.nombre)}"><span class="leyenda__insignia" style="background:${r.color}">${esc(r.sigla)}</span><span class="leyenda__n">${r.n}</span></div>`
        )
        .join('') +
      `<div class="leyenda__item"><span class="leyenda__insignia" style="background:${COLOR_OTRAS}">Otras</span><span class="leyenda__n">${resto} empresas</span></div>
      <p class="leyenda__nota">Cantidad de yacimientos que opera cada empresa. Siglas y colores propios de WellScope, no logos oficiales.</p>`
    );
  }

  async function elegir(modo) {
    if (modo === actual || !ETIQUETAS[modo]) return;
    actual = modo;
    botones.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.modo === modo)));
    document.body.dataset.modo = modo;
    if (modo === 'densidad') {
      try {
        mapa.setDensidad(await cargarDensidad());
      } catch (err) {
        console.warn('[densidad]', err.message);
      }
    }
    if (modo === 'operadoras' && !operadoras) {
      operadoras = prepararOperadoras(yacimientos);
      mapa.setOperadoras(operadoras);
    }
    if (actual !== modo) return; // otro clic mientras cargaba
    mapa.setModo(modo);
    titulo.textContent = TITULOS[modo];
    cuerpo.innerHTML = modo === 'pozos' ? original.cuerpo : modo === 'densidad' ? leyendaDensidad() : leyendaOperadoras();
    leyenda.dataset.modo = modo;
  }

  return { elegir, actual: () => actual };
}
