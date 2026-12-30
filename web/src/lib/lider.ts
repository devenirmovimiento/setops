// Cerrojo en la base de datos para que, con dos procesos de la web sobre la misma SQLite
// (un despliegue rodante arranca el nuevo antes de parar el viejo), solo uno haga el
// trabajo que no se puede repetir: sondear las estaciones, guardar lecturas y evaluar
// alertas. El que lo tiene lo renueva en cada vuelta; si deja de hacerlo durante
// CADUCIDAD_LIDER_MS (se ha parado o colgado), lo toma el primero que lo pida.
//
// Las horas son del reloj del proceso: los dos procesos corren en la misma máquina.

import type { DatabaseSync } from "node:sqlite";
import { enSegundoPlano } from "./db/segundo-plano";

/** Sin renovar en este tiempo, el cerrojo se da por abandonado. */
export const CADUCIDAD_LIDER_MS = 30_000;

export interface Lider {
  instancia: string;
  /** ms Unix de la última renovación. */
  renovado_en: number;
}

/**
 * Toma o renueva el cerrojo de `recurso` para `instancia`. Devuelve `true` si lo tiene
 * después de la llamada: era suyo, estaba libre o el anterior había caducado. Es una sola
 * sentencia, así que dos procesos que lo piden a la vez no pueden ganar los dos.
 *
 * Si ya era suyo y le queda más de media caducidad, no lo reescribe: se pide en cada vuelta y
 * cada renovación es una escritura en el disco.
 */
export function tomarLiderazgo(
  db: DatabaseSync,
  recurso: string,
  instancia: string,
  ahora: number,
  caducidadMs = CADUCIDAD_LIDER_MS,
): boolean {
  const actual = db.prepare("SELECT instancia, renovado_en FROM lider WHERE recurso = ?").get(recurso) as Lider | undefined;
  const edad = actual?.instancia === instancia ? ahora - actual.renovado_en : null;
  if (edad !== null && edad >= 0 && edad < caducidadMs / 2) return true;
  const pedir = db
    .prepare(
      `INSERT INTO lider (recurso, instancia, renovado_en) VALUES (?, ?, ?)
       ON CONFLICT (recurso) DO UPDATE SET instancia = excluded.instancia, renovado_en = excluded.renovado_en
       WHERE lider.instancia = excluded.instancia OR lider.renovado_en < ?`,
    );
  const r = enSegundoPlano(db, () => pedir.run(recurso, instancia, ahora, ahora - caducidadMs));
  return Number(r.changes) > 0;
}

/** Quién tiene el cerrojo, si no ha caducado. */
export function liderActual(
  db: DatabaseSync,
  recurso: string,
  ahora: number,
  caducidadMs = CADUCIDAD_LIDER_MS,
): Lider | null {
  const fila = db
    .prepare("SELECT instancia, renovado_en FROM lider WHERE recurso = ? AND renovado_en >= ?")
    .get(recurso, ahora - caducidadMs) as Lider | undefined;
  return fila ?? null;
}

/** Suelta el cerrojo si es de `instancia`, para que otro proceso lo tome sin esperar a que caduque. */
export function soltarLiderazgo(db: DatabaseSync, recurso: string, instancia: string): void {
  db.prepare("DELETE FROM lider WHERE recurso = ? AND instancia = ?").run(recurso, instancia);
}
