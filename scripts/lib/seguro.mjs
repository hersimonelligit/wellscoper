/**
 * seguro.mjs — utilidades para que los scripts NUNCA borren nada.
 *
 * Regla del proyecto: ningún script elimina archivos o carpetas. Cuando algo
 * se regenera, la versión anterior se conserva en una carpeta con fecha y es
 * el usuario quien decide qué hacer con ella.
 */
import { existsSync, mkdirSync, readdirSync, cpSync } from 'node:fs';
import path from 'node:path';

/** Sello de fecha-hora local, apto para nombres de archivo: 2026-12-13_0142. */
export function sello(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Crea una carpeta que todavía no existe. Si ya existe, falla (no pisa nada). */
export function carpetaNueva(dir) {
  if (existsSync(dir)) throw new Error(`Ya existe ${dir}: no se sobrescribe`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Copia el contenido actual de `dir` a `destino` (carpeta nueva) antes de que
 * se regenere. No hace nada si `dir` no existe o está vacía.
 * @returns {string|null} carpeta de respaldo creada
 */
export function respaldar(dir, destino) {
  if (!existsSync(dir) || readdirSync(dir).length === 0) return null;
  if (existsSync(destino)) throw new Error(`Ya existe ${destino}: no se sobrescribe`);
  mkdirSync(path.dirname(destino), { recursive: true });
  cpSync(dir, destino, { recursive: true, errorOnExist: true, force: false });
  return destino;
}
