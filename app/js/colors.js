/** colors.js — colores de los datos (tipos de pozo y series de producción).
 *  Dirección visual "Carta técnica": sigue la convención de los mapas
 *  petroleros, petróleo en verde y gas en rojo; el agua en azules.
 *  Los mismos tonos se usan en el mapa, la leyenda, la ficha y el panel. */

/** Colores por fluido / variable de producción. */
export const SERIE = {
  pet: '#1e7f4f', // petróleo
  gas: '#c8372d', // gas
  agua: '#2f6fb0', // agua producida
  iny_agua: '#6fa3d6', // agua inyectada
  iny_gas: '#d9837a', // gas inyectado
  iny_co2: '#8e5bb5',
  iny_otro: '#7a8690',
  yacimiento: '#6b7d3f', // promedio del yacimiento (oliva, como el polígono)
  formacion: '#8e5bb5', // promedio de la formación
};

const PALETA = {
  'Petrolífero': SERIE.pet,
  'Gasífero': SERIE.gas,
  'Inyección de Agua': SERIE.agua,
  'Inyección de Gas': '#e39a91',
  'Acuífero': '#7fb7e0',
  'Sumidero': '#5f6b73',
  'Otro tipo': '#a3adb3',
  'Monitoreo de almacenamiento': '#c59b2e',
  'Bidireccional de almacenamiento': '#a0662c',
};
const POR_DEFECTO = '#a3adb3'; // p. ej. "No informado"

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
