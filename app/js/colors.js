/** colors.js — paleta por tipo de pozo (categorías del dato fuente).
 *  Tono alineado con la paleta general: ámbar (petróleo), azul (gas),
 *  turquesa (inyección) y neutros azul noche para el resto. */

const PALETA = {
  'Petrolífero': '#e8a13a',
  'Gasífero': '#3b82f6',
  'Inyección de Agua': '#10b5ab',
  'Inyección de Gas': '#8b7cf6',
  'Acuífero': '#f2d264',
  'Sumidero': '#64748b',
  'Otro tipo': '#93a0b4',
  'Monitoreo de almacenamiento': '#d946ef',
  'Bidireccional de almacenamiento': '#ec4899',
};
const POR_DEFECTO = '#93a0b4'; // p. ej. "No informado"

export function colorPorTipo(tipo) {
  return PALETA[tipo] || POR_DEFECTO;
}

/** Expresión MapLibre para colorear los puntos según la propiedad `tipo`. */
export function expresionColor(tipos) {
  const expr = ['match', ['get', 'tipo']];
  for (const t of tipos) expr.push(t, colorPorTipo(t));
  expr.push(POR_DEFECTO);
  return expr;
}

export function tiposEnOrden(pozos) {
  const vistos = new Set();
  for (const f of pozos) if (f.properties.tipo) vistos.add(f.properties.tipo);
  return [...vistos].sort((a, b) => {
    const ea = a in PALETA ? 0 : 1;
    const eb = b in PALETA ? 0 : 1;
    if (ea !== eb) return ea - eb;
    return a.localeCompare(b, 'es');
  });
}
