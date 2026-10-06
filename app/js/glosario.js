/** glosario.js — mini-glosario de términos Oil & Gas para público no especializado. */

export const GLOSARIO = [
  ['Pozo petrolero', 'Excavación profunda de la que se extrae principalmente petróleo.'],
  ['Pozo gasífero', 'Pozo del que se extrae principalmente gas natural.'],
  ['Pozo inyector', 'No produce: bombea agua o gas hacia el yacimiento para ayudar a que los pozos vecinos extraigan más.'],
  ['Pozo exploratorio', 'Se perfora para averiguar si hay hidrocarburos en la zona; a veces no encuentra nada.'],
  ['Pozo productor', 'Pozo que está extrayendo petróleo o gas de forma efectiva.'],
  ['Yacimiento', 'Roca porosa bajo tierra que contiene petróleo o gas atrapados en un mismo lugar.'],
  ['Cuenca', 'Región amplia del subsuelo donde se formaron y acumularon hidrocarburos (Neuquén, Golfo San Jorge, etc.).'],
  ['Formación', 'Capa o unidad de roca con características parecidas, identificada por los geólogos.'],
  ['Formación convencional', 'Roca permeable: el fluido fluye con relativa facilidad hacia el pozo.'],
  ['Formación no convencional', 'Roca dura y poco permeable: hay que fracturarla para que el gas o el petróleo fluyan.'],
  ['Vaca Muerta', 'Formación no convencional de la cuenca Neuquina, con enorme cantidad de hidrocarburos atrapados.'],
  ['Profundidad', 'Hasta dónde llega el pozo bajo la superficie, medida en metros.'],
  ['Producción', 'Cantidad de petróleo, gas o agua extraída en un período (por mes o por año).'],
  ['Producción acumulada', 'Suma de toda la producción desde que el pozo empezó hasta hoy.'],
  ['Concesión', 'Permiso oficial para explorar o explotar hidrocarburos en un área determinada.'],
  ['Área', 'Zona geográfica asociada a una concesión o yacimiento; en los mapas se ve como polígono.'],
  ['Sistema de extracción', 'Cómo se saca el fluido a superficie: por la presión del yacimiento, con bombeo mecánico, con gas lift, etc.'],
  ['Inyección', 'Se inyectan agua o gas en el yacimiento para mantener la presión y recuperar más hidrocarburos.'],
];

/** HTML del glosario con filtro de texto. */
export function glosarioHtml(consulta = '') {
  const q = consulta.trim().toLowerCase();
  const items = q ? GLOSARIO.filter(([t, d]) => t.toLowerCase().includes(q) || d.toLowerCase().includes(q)) : GLOSARIO;
  if (!items.length) return '<p class="nota">Sin términos que coincidan con la búsqueda.</p>';
  return `<dl class="glosario">${items
    .map(([t, d]) => `<div class="glosario__item"><dt>${esc2(t)}</dt><dd>${esc2(d)}</dd></div>`)
    .join('')}</dl>`;
}

function esc2(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
