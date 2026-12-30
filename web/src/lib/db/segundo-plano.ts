// Cómo se confirma en disco lo que escribe la web. Hay dos clases de escritura sobre la misma
// conexión:
//
// - Lo que decide la persona (consignas, cultivos, diario, tareas, ajustes) y los eventos: con
//   `synchronous = FULL`, el valor de SQLite. Al volver de la escritura está en el disco, y un
//   corte de luz no la pierde. Es lo que pasa siempre, sin hacer nada.
// - Lo que la web repite sola (lecturas, resúmenes por hora, cerrojos): con `enSegundoPlano`, que
//   baja a `NORMAL` solo mientras dura su transacción. En WAL, eso no espera al disco: la base no
//   se corrompe nunca, pero un corte de luz puede perder lo último (lo que el sistema no haya
//   volcado aún, normalmente medio minuto; la caída de la web sola no pierde nada). Las lecturas
//   perdidas las devuelve la propia caja de su historial (src/lib/relleno-historial.ts).
//
// Una escritura FULL sincroniza el WAL entero, así que lleva al disco también lo que hubiera
// pendiente delante de ella: el orden no se rompe.

import type { DatabaseSync } from "node:sqlite";
import { anotarEscrituraLenta } from "../disco-medidas";

/** Conexiones con una transacción de `enSegundoPlano` abierta: dentro, otra se une a ella. */
const abiertas = new WeakSet<DatabaseSync>();

/** `f` dentro de un SAVEPOINT: si lanza, se deshace lo suyo y no lo de la transacción que haya alrededor. */
export function enPuntoDeGuardado<T>(db: DatabaseSync, f: () => T): T {
  db.exec("SAVEPOINT parte");
  try {
    const r = f();
    db.exec("RELEASE parte");
    return r;
  } catch (e) {
    try {
      db.exec("ROLLBACK TO parte");
      db.exec("RELEASE parte");
    } catch {
      // SQLite ya deshizo la transacción entera (disco lleno): lo que importa es el error original.
    }
    throw e;
  }
}

/**
 * Ejecuta `f`, que escribe algo que la web puede volver a obtener, en una sola transacción que no
 * espera al disco. Con otra transacción ya abierta se une a ella y se confirma como ella. `f` tiene
 * que ser síncrona: la conexión es de todos y al volver está otra vez en FULL.
 */
export function enSegundoPlano<T>(db: DatabaseSync, f: () => T): T {
  if (abiertas.has(db) || db.isTransaction) return enPuntoDeGuardado(db, f);
  const inicio = performance.now();
  db.exec("PRAGMA synchronous = NORMAL");
  try {
    db.exec("BEGIN IMMEDIATE");
    abiertas.add(db);
    try {
      const r = f();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ya no había transacción.
      }
      throw e;
    }
  } finally {
    abiertas.delete(db);
    db.exec("PRAGMA synchronous = FULL");
    anotarEscrituraLenta(performance.now() - inicio);
  }
}
