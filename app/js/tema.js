/** tema.js — modo claro / oscuro y preferencia de movimiento reducido.
 *  El tema se guarda en localStorage; si nunca se eligió, sigue al sistema.
 *  El <head> de index.html aplica el tema antes de pintar (sin parpadeo). */

const CLAVE = 'wellscope-tema';
const consultaOscuro = matchMedia('(prefers-color-scheme: dark)');
const consultaMovimiento = matchMedia('(prefers-reduced-motion: reduce)');

export function temaActual() {
  return document.documentElement.dataset.tema === 'oscuro' ? 'oscuro' : 'claro';
}

function guardado() {
  try {
    const t = localStorage.getItem(CLAVE);
    return t === 'oscuro' || t === 'claro' ? t : null;
  } catch {
    return null;
  }
}

export function movimientoReducido() {
  return consultaMovimiento.matches;
}

/**
 * Conecta el botón de tema. `onCambio(tema)` se llama cada vez que cambia
 * (por el botón o porque el sistema cambió y el usuario no eligió uno).
 */
export function crearTema({ boton, onCambio }) {
  const aplicar = (tema, guardar) => {
    document.documentElement.dataset.tema = tema;
    if (guardar) {
      try {
        localStorage.setItem(CLAVE, tema);
      } catch {
        /* modo privado: no se recuerda */
      }
    }
    if (boton) {
      const oscuro = tema === 'oscuro';
      boton.setAttribute('aria-pressed', String(oscuro));
      boton.title = oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
      boton.setAttribute('aria-label', boton.title);
    }
    onCambio?.(tema);
  };

  aplicar(temaActual(), false);
  boton?.addEventListener('click', () => aplicar(temaActual() === 'oscuro' ? 'claro' : 'oscuro', true));
  consultaOscuro.addEventListener('change', (e) => {
    if (!guardado()) aplicar(e.matches ? 'oscuro' : 'claro', false);
  });
  return { actual: temaActual, aplicar: (t) => aplicar(t, true) };
}
