/**
 * formaciones.js — tabla de referencia litológica por formación geológica.
 *
 * IMPORTANTE: es información REFERENCIAL POR FORMACIÓN, no un dato medido en
 * el pozo. Describe de forma general la unidad en su cuenca (edad, litología
 * dominante, ambiente y rol en el sistema petrolero); la litología real de un
 * pozo puede variar lateral y verticalmente. La UI debe mostrarla siempre con
 * la etiqueta "Referencial por formación".
 *
 * Las claves son el nombre de formación tal como aparece en el CSV de
 * producción (Capítulo IV, columna `formacion`), normalizado con `clave()`.
 * Se cubren las ~45 formaciones con más registros de producción 2020-2026.
 *
 * Fuentes generales (síntesis, no citas textuales):
 *  [N]  Leanza, H. A. et al. (eds.) 2011. Geología y Recursos Naturales de la
 *       Provincia del Neuquén. Relatorio del XVIII Congreso Geológico
 *       Argentino, Neuquén.
 *  [R]  Schiuma, M., Hinterwimmer, G. y Vergani, G. (eds.) 2002. Rocas
 *       reservorio de las cuencas productivas de la Argentina. V Congreso de
 *       Exploración y Desarrollo de Hidrocarburos, IAPG.
 *  [G]  Sylwan, C. A. 2001. Geology of the Golfo San Jorge Basin, Argentina.
 *       Journal of Iberian Geology 27: 123-157.
 *  [C]  Chebli, G. y Spalletti, L. (eds.) 1989. Cuencas Sedimentarias
 *       Argentinas. Serie Correlación Geológica 6, Universidad Nacional de
 *       Tucumán.
 *
 * Las descripciones son síntesis generales y deberían revisarse contra estas
 * fuentes antes de usarlas para algo más que orientación.
 */

/** Normaliza un nombre de formación: minúsculas, sin acentos ni espacios extra. */
export function clave(nombre) {
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^(fm\.?|formacion)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * rol: 'roca madre' | 'reservorio' | 'sello' (puede combinar varios).
 * fuentes: claves de la lista de arriba.
 */
const TABLA = {
  /* ------------------------- Cuenca Neuquina ------------------------- */
  'vaca muerta': {
    cuenca: 'Neuquina',
    edad: 'Jurásico Superior – Cretácico Inferior (Tithoniano – Valanginiano temprano)',
    litologia: 'Margas y lutitas negras ricas en materia orgánica, con intercalaciones de calizas y niveles de carbonato (“beefs”).',
    ambiente: 'Marino de cuenca a rampa externa, con fondo anóxico.',
    rol: 'Roca madre principal de la cuenca; reservorio no convencional (shale).',
    fuentes: ['N', 'R'],
  },
  quintuco: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Berriasiano – Valanginiano)',
    litologia: 'Calizas, margas y pelitas calcáreas; hacia la plataforma, carbonatos bioclásticos y algunas areniscas.',
    ambiente: 'Rampa carbonática a plataforma marina somera.',
    rol: 'Reservorio convencional y, junto a Vaca Muerta, parte del sistema no convencional.',
    fuentes: ['N', 'R'],
  },
  mulichinco: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Valanginiano)',
    litologia: 'Areniscas y conglomerados con pelitas y carbonatos subordinados.',
    ambiente: 'Fluvial a marino somero (costero).',
    rol: 'Reservorio convencional y tight.',
    fuentes: ['N', 'R'],
  },
  centenario: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Valanginiano – Barremiano)',
    litologia: 'Areniscas con intercalaciones de pelitas; sucesión equivalente marginal del Grupo Mendoza.',
    ambiente: 'Fluvial a deltaico y marino marginal.',
    rol: 'Reservorio convencional.',
    fuentes: ['N', 'R'],
  },
  agrio: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Hauteriviano – Barremiano temprano)',
    litologia: 'Lutitas y margas oscuras con bancos de calizas; miembro intermedio arenoso (Avilé).',
    ambiente: 'Marino de plataforma, con un episodio continental intermedio.',
    rol: 'Roca madre secundaria y reservorio (niveles arenosos y carbonáticos).',
    fuentes: ['N', 'R'],
  },
  huitrin: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Barremiano – Aptiano)',
    litologia: 'Evaporitas (anhidrita, halita), calizas y areniscas (miembros Troncoso, La Tosca y Chorreado).',
    ambiente: 'Continental a marino restringido, con cuerpos evaporíticos.',
    rol: 'Reservorio (Troncoso) y sello evaporítico.',
    fuentes: ['N', 'R'],
  },
  rayoso: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Aptiano – Albiano)',
    litologia: 'Areniscas y pelitas rojizas con niveles evaporíticos.',
    ambiente: 'Continental (fluvial, lacustre y de playa salina).',
    rol: 'Reservorio somero y sello local.',
    fuentes: ['N', 'R'],
  },
  'grupo neuquen': {
    cuenca: 'Neuquina',
    edad: 'Cretácico Superior (Cenomaniano – Campaniano)',
    litologia: 'Areniscas y fangolitas rojas, conglomerados subordinados.',
    ambiente: 'Continental fluvial y de planicie aluvial.',
    rol: 'Reservorio somero.',
    fuentes: ['N'],
  },
  tordillo: {
    cuenca: 'Neuquina',
    edad: 'Jurásico Superior (Kimmeridgiano)',
    litologia: 'Areniscas y conglomerados rojizos con pelitas subordinadas.',
    ambiente: 'Continental: fluvial, eólico y de abanicos aluviales.',
    rol: 'Reservorio convencional.',
    fuentes: ['N', 'R'],
  },
  'sierras blancas': {
    cuenca: 'Neuquina',
    edad: 'Jurásico Superior',
    litologia: 'Areniscas cuarzosas a feldespáticas bien seleccionadas.',
    ambiente: 'Eólico y fluvial.',
    rol: 'Reservorio convencional de buena calidad (sector oriental de la cuenca).',
    fuentes: ['N', 'R'],
  },
  lotena: {
    cuenca: 'Neuquina',
    edad: 'Jurásico Medio – Superior (Calloviano – Oxfordiano)',
    litologia: 'Areniscas y conglomerados con pelitas; incluye niveles carbonáticos y evaporíticos.',
    ambiente: 'Fluvial a marino somero.',
    rol: 'Reservorio convencional.',
    fuentes: ['N', 'R'],
  },
  lajas: {
    cuenca: 'Neuquina',
    edad: 'Jurásico Medio (Bajociano – Calloviano)',
    litologia: 'Areniscas y conglomerados con intercalaciones de pelitas y carbón.',
    ambiente: 'Deltaico a marino somero.',
    rol: 'Reservorio convencional y tight gas.',
    fuentes: ['N', 'R'],
  },
  'los molles': {
    cuenca: 'Neuquina',
    edad: 'Jurásico Inferior – Medio (Pliensbachiano – Bajociano)',
    litologia: 'Lutitas negras marinas con intercalaciones de areniscas turbidíticas.',
    ambiente: 'Marino profundo (talud y cuenca).',
    rol: 'Roca madre; reservorio no convencional (shale/tight gas).',
    fuentes: ['N', 'R'],
  },
  'punta rosada': {
    cuenca: 'Neuquina',
    edad: 'Jurásico Inferior – Medio (Grupo Cuyo, sector de plataforma)',
    litologia: 'Areniscas y conglomerados con pelitas rojizas.',
    ambiente: 'Continental fluvial.',
    rol: 'Reservorio convencional y tight.',
    fuentes: ['N', 'R'],
  },
  challaco: {
    cuenca: 'Neuquina',
    edad: 'Jurásico Medio (Grupo Cuyo)',
    litologia: 'Areniscas y conglomerados con pelitas.',
    ambiente: 'Fluvial a deltaico.',
    rol: 'Reservorio convencional.',
    fuentes: ['N'],
  },
  precuyo: {
    cuenca: 'Neuquina',
    edad: 'Triásico Superior – Jurásico Inferior',
    litologia: 'Volcanitas, piroclastitas y sedimentitas continentales del relleno inicial de rift.',
    ambiente: 'Continental volcano-sedimentario (hemigrábenes).',
    rol: 'Reservorio (fracturado o en niveles clásticos).',
    fuentes: ['N', 'R'],
  },
  'loma montosa': {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior',
    litologia: 'Carbonatos y areniscas de plataforma; equivalente marginal del sistema Quintuco.',
    ambiente: 'Plataforma marina somera.',
    rol: 'Reservorio convencional.',
    fuentes: ['N', 'R'],
  },
  chachao: {
    cuenca: 'Neuquina',
    edad: 'Cretácico Inferior (Valanginiano)',
    litologia: 'Calizas bioclásticas (coquinas) y margas.',
    ambiente: 'Plataforma carbonática somera (sur de Mendoza).',
    rol: 'Reservorio convencional.',
    fuentes: ['N', 'R'],
  },

  /* ---------------------- Cuenca Golfo San Jorge ---------------------- */
  'comodoro rivadavia': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Superior (Grupo Chubut, flanco norte)',
    litologia: 'Areniscas fluviales lenticulares intercaladas con pelitas y tobas.',
    ambiente: 'Continental fluvial con aporte volcánico.',
    rol: 'Reservorio convencional principal del flanco norte.',
    fuentes: ['G', 'R'],
  },
  'mina el carmen': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico (Albiano – Cenomaniano)',
    litologia: 'Pelitas y tobas con cuerpos de areniscas fluviales canalizadas.',
    ambiente: 'Continental fluvial y lacustre, con aporte piroclástico.',
    rol: 'Reservorio convencional.',
    fuentes: ['G', 'R'],
  },
  'canadon seco': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Superior (flanco sur)',
    litologia: 'Areniscas fluviales con pelitas tobáceas.',
    ambiente: 'Continental fluvial.',
    rol: 'Reservorio convencional principal del flanco sur.',
    fuentes: ['G', 'R'],
  },
  'bajo barreal': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Superior',
    litologia: 'Areniscas fluviales, tobas y pelitas tobáceas.',
    ambiente: 'Continental fluvial con abundante aporte volcánico.',
    rol: 'Reservorio convencional (sector central y occidental).',
    fuentes: ['G', 'R'],
  },
  castillo: {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Inferior (Albiano)',
    litologia: 'Tobas y tufitas con areniscas fluviales.',
    ambiente: 'Continental fluvial y lacustre con aporte piroclástico.',
    rol: 'Reservorio convencional.',
    fuentes: ['G', 'R'],
  },
  'pozo d-129': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Inferior (Barremiano – Aptiano)',
    litologia: 'Pelitas oscuras lacustres con tobas, areniscas y oolitas subordinadas.',
    ambiente: 'Lacustre.',
    rol: 'Roca madre principal de la cuenca; reservorio secundario.',
    fuentes: ['G', 'R'],
  },
  'grupo chubut': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico',
    litologia: 'Sucesión continental de areniscas fluviales, pelitas y abundantes piroclastitas.',
    ambiente: 'Continental fluvial y lacustre.',
    rol: 'Contiene los principales reservorios de la cuenca.',
    fuentes: ['G'],
  },
  'el trebol': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Superior',
    litologia: 'Areniscas fluviales con pelitas y tobas.',
    ambiente: 'Continental fluvial.',
    rol: 'Reservorio convencional.',
    fuentes: ['G'],
  },
  'meseta espinosa': {
    cuenca: 'Golfo San Jorge',
    edad: 'Cretácico Superior',
    litologia: 'Areniscas y pelitas tobáceas.',
    ambiente: 'Continental fluvial.',
    rol: 'Reservorio convencional.',
    fuentes: ['G'],
  },
  salamanca: {
    cuenca: 'Golfo San Jorge',
    edad: 'Paleoceno (Daniano)',
    litologia: 'Areniscas glauconíticas, pelitas y calizas.',
    ambiente: 'Marino somero.',
    rol: 'Sello regional y reservorio somero local.',
    fuentes: ['G'],
  },

  /* ------------------------- Cuenca Austral -------------------------- */
  springhill: {
    cuenca: 'Austral',
    edad: 'Jurásico Superior – Cretácico Inferior',
    litologia: 'Areniscas cuarzosas con conglomerados y pelitas carbonosas.',
    ambiente: 'Fluvial a estuarino y marino somero (transgresivo).',
    rol: 'Reservorio principal de la cuenca.',
    fuentes: ['R', 'C'],
  },
  tobifera: {
    cuenca: 'Austral',
    edad: 'Jurásico Medio – Superior',
    litologia: 'Volcanitas ácidas, ignimbritas y piroclastitas (“Serie Tobífera”).',
    ambiente: 'Volcánico continental asociado a rift.',
    rol: 'Reservorio fracturado y basamento económico.',
    fuentes: ['R', 'C'],
  },
  magallanes: {
    cuenca: 'Austral',
    edad: 'Cretácico Superior – Paleógeno',
    litologia: 'Areniscas y pelitas marinas.',
    ambiente: 'Marino (relleno de cuenca de antepaís).',
    rol: 'Reservorio somero y sello.',
    fuentes: ['C'],
  },

  /* ------------------------- Cuenca Cuyana --------------------------- */
  barrancas: {
    cuenca: 'Cuyana',
    edad: 'Triásico',
    litologia: 'Areniscas y conglomerados rojizos con niveles de basalto asociados.',
    ambiente: 'Continental fluvial y de abanicos aluviales.',
    rol: 'Reservorio convencional.',
    fuentes: ['R', 'C'],
  },
  potrerillos: {
    cuenca: 'Cuyana',
    edad: 'Triásico Medio – Superior',
    litologia: 'Areniscas y pelitas con conglomerados.',
    ambiente: 'Fluvial a lacustre.',
    rol: 'Reservorio convencional.',
    fuentes: ['R', 'C'],
  },
  cacheuta: {
    cuenca: 'Cuyana',
    edad: 'Triásico Medio – Superior',
    litologia: 'Lutitas bituminosas oscuras con tobas.',
    ambiente: 'Lacustre profundo.',
    rol: 'Roca madre principal de la cuenca.',
    fuentes: ['R', 'C'],
  },
  'rio blanco': {
    cuenca: 'Cuyana',
    edad: 'Triásico Superior',
    litologia: 'Areniscas y pelitas con conglomerados.',
    ambiente: 'Fluvial a lacustre somero.',
    rol: 'Reservorio y sello local.',
    fuentes: ['R', 'C'],
  },
  'las cabras': {
    cuenca: 'Cuyana',
    edad: 'Triásico',
    litologia: 'Areniscas, conglomerados y tobas.',
    ambiente: 'Continental fluvial y aluvial.',
    rol: 'Reservorio convencional.',
    fuentes: ['C'],
  },
  choiyoi: {
    cuenca: 'Cuyana / Neuquina',
    edad: 'Pérmico – Triásico Inferior',
    litologia: 'Volcanitas ácidas (riolitas, ignimbritas) y piroclastitas.',
    ambiente: 'Volcánico continental.',
    rol: 'Basamento económico; reservorio fracturado local.',
    fuentes: ['N', 'C'],
  },
  basamento: {
    cuenca: 'Varias',
    edad: 'Precámbrico – Paleozoico (según la cuenca)',
    litologia: 'Rocas ígneas y metamórficas.',
    ambiente: '—',
    rol: 'Reservorio fracturado local.',
    fuentes: ['C'],
  },

  /* ------------------------ Cuenca Noroeste -------------------------- */
  yacoraite: {
    cuenca: 'Noroeste',
    edad: 'Cretácico Superior – Paleoceno (Maastrichtiano – Daniano)',
    litologia: 'Calizas, dolomías, margas y areniscas calcáreas (Grupo Salta).',
    ambiente: 'Lacustre a marino marginal somero.',
    rol: 'Roca madre y reservorio.',
    fuentes: ['R', 'C'],
  },
  huamampampa: {
    cuenca: 'Noroeste',
    edad: 'Devónico',
    litologia: 'Areniscas cuarzosas duras, naturalmente fracturadas.',
    ambiente: 'Marino somero.',
    rol: 'Reservorio de gas (fracturado).',
    fuentes: ['R', 'C'],
  },
  icla: {
    cuenca: 'Noroeste',
    edad: 'Devónico',
    litologia: 'Lutitas marinas oscuras con areniscas subordinadas.',
    ambiente: 'Marino de plataforma.',
    rol: 'Roca madre y sello.',
    fuentes: ['R', 'C'],
  },
  'santa rosa': {
    cuenca: 'Noroeste',
    edad: 'Devónico Inferior',
    litologia: 'Areniscas cuarzosas.',
    ambiente: 'Marino somero.',
    rol: 'Reservorio (fracturado).',
    fuentes: ['R', 'C'],
  },
  tupambi: {
    cuenca: 'Noroeste',
    edad: 'Carbonífero',
    litologia: 'Areniscas y diamictitas.',
    ambiente: 'Glacial a fluvio-glacial.',
    rol: 'Reservorio convencional.',
    fuentes: ['R', 'C'],
  },
};

export const FUENTES = {
  N: 'Leanza et al. (eds.) 2011 — Relatorio del XVIII Congreso Geológico Argentino (Neuquén)',
  R: 'Schiuma, Hinterwimmer y Vergani (eds.) 2002 — Rocas reservorio de las cuencas productivas de la Argentina (IAPG)',
  G: 'Sylwan 2001 — Geology of the Golfo San Jorge Basin (Journal of Iberian Geology 27)',
  C: 'Chebli y Spalletti (eds.) 1989 — Cuencas Sedimentarias Argentinas (Serie Correlación Geológica 6)',
};

/** Ficha referencial de una formación, o null si no está en la tabla. */
export function formacion(nombre) {
  const k = clave(nombre);
  if (!k) return null;
  const d = TABLA[k];
  return d ? { clave: k, ...d, fuentesTexto: d.fuentes.map((f) => FUENTES[f]) } : null;
}
