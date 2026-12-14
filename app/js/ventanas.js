/** ventanas.js — ventanas flotantes que se pueden mover por la pantalla.
 *
 *  Se arrastran desde su barra superior (`asa`); doble clic en la barra las
 *  devuelve a su lugar. La posición se recuerda durante la sesión.
 *  En pantallas angostas (≤ 760 px) siguen siendo hojas inferiores fijas.
 */

const ESCRITORIO = matchMedia('(min-width: 761px)');
const MARGEN = 8;
const TOPE = 52; // alto de la barra superior: la ventana no se esconde debajo

export function hacerArrastrable(ventana, asa, { clave, onCambio } = {}) {
  let arrastre = null;

  const limitar = (x, y, w, h) => [
    Math.min(Math.max(MARGEN, x), Math.max(MARGEN, innerWidth - w - MARGEN)),
    Math.min(Math.max(TOPE + MARGEN, y), Math.max(TOPE + MARGEN, innerHeight - 48)),
  ];

  function ubicar(x, y, w, h) {
    const [lx, ly] = limitar(x, y, w, h);
    Object.assign(ventana.style, {
      left: `${lx}px`,
      top: `${ly}px`,
      right: 'auto',
      bottom: 'auto',
      width: `${w}px`,
      height: `${Math.min(h, innerHeight - ly - MARGEN)}px`,
    });
    ventana.classList.add('suelta');
    onCambio?.(true);
  }

  function restaurar() {
    for (const p of ['left', 'top', 'right', 'bottom', 'width', 'height']) ventana.style[p] = '';
    ventana.classList.remove('suelta');
    onCambio?.(false);
    try {
      sessionStorage.removeItem(clave);
    } catch {}
  }

  asa.addEventListener('pointerdown', (e) => {
    if (!ESCRITORIO.matches || e.button !== 0 || e.target.closest('button, a, input, select, textarea, [role="tab"]')) return;
    const r = ventana.getBoundingClientRect();
    arrastre = { dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height };
    asa.setPointerCapture(e.pointerId);
    ventana.classList.add('arrastrando');
    e.preventDefault();
  });
  asa.addEventListener('pointermove', (e) => {
    if (!arrastre) return;
    ubicar(e.clientX - arrastre.dx, e.clientY - arrastre.dy, arrastre.w, arrastre.h);
  });
  const soltar = (e) => {
    if (!arrastre) return;
    arrastre = null;
    ventana.classList.remove('arrastrando');
    if (asa.hasPointerCapture?.(e.pointerId)) asa.releasePointerCapture(e.pointerId);
    try {
      const r = ventana.getBoundingClientRect();
      sessionStorage.setItem(clave, JSON.stringify([r.left, r.top, r.width, r.height]));
    } catch {}
  };
  asa.addEventListener('pointerup', soltar);
  asa.addEventListener('pointercancel', soltar);
  asa.addEventListener('dblclick', (e) => {
    if (!e.target.closest('button, a, input, select')) restaurar();
  });

  // la ventana nunca queda fuera de la pantalla al cambiar el tamaño
  addEventListener('resize', () => {
    if (!ESCRITORIO.matches) return restaurar();
    if (!ventana.classList.contains('suelta')) return;
    const r = ventana.getBoundingClientRect();
    ubicar(r.left, r.top, r.width, parseFloat(ventana.style.height) || r.height);
  });

  // posición recordada de esta sesión
  try {
    const g = JSON.parse(sessionStorage.getItem(clave) || 'null');
    if (g && ESCRITORIO.matches) ubicar(...g);
  } catch {}

  return { restaurar, mover: (x, y) => { const r = ventana.getBoundingClientRect(); ubicar(x, y, r.width, r.height); } };
}
