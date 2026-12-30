// Los errores de la propia web, guardados para el registro que la persona puede enviar
// (src/lib/registro-errores.ts): los de una página o una acción (`onRequestError`,
// src/instrumentation.ts) y los avisos del servidor (`console.error` y `console.warn` que
// empiezan por «[setops]»). Los repetidos suman en su fila, y solo se guardan los últimos.
// No sale nada de aquí hacia fuera.

import { format } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { enSegundoPlano } from "./db/segundo-plano";

const MAXIMO_ERRORES = 200;
const LARGO_MENSAJE = 500;
const LARGO_PILA = 2_000;

export interface NuevoErrorWeb {
  /** «servidor», o la ruta de la página que falló (`/estaciones/[id]`). */
  origen: string;
  mensaje: string;
  pila?: string | null;
}

/** Nunca lanza ni escribe en la consola: la vigila `vigilarConsola`. */
export function anotarErrorWeb(e: NuevoErrorWeb, ts_s: number = Math.floor(Date.now() / 1000), db?: DatabaseSync): void {
  try {
    const base = db ?? dbCompartida();
    const mensaje = e.mensaje.slice(0, LARGO_MENSAJE);
    enSegundoPlano(base, () => {
      base
        .prepare(
          `INSERT INTO errores_web (clave, origen, mensaje, pila, primera, ultima) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (clave) DO UPDATE SET mensaje = excluded.mensaje, pila = excluded.pila, ultima = excluded.ultima, veces = veces + 1`,
        )
        .run(`${e.origen}|${mensaje.replace(/\d+/g, "#")}`, e.origen, mensaje, e.pila?.slice(0, LARGO_PILA) ?? null, ts_s, ts_s);
      base.prepare("DELETE FROM errores_web WHERE id NOT IN (SELECT id FROM errores_web ORDER BY ultima DESC, id DESC LIMIT ?)").run(MAXIMO_ERRORES);
    });
  } catch {
    // Sin base (o llena) no hay dónde apuntarlo; ya ha salido en la consola.
  }
}

const global_ = globalThis as unknown as { __setopsConsola?: boolean };

/** Apunta también lo que el servidor escribe en su registro con el prefijo «[setops]». */
export function vigilarConsola(): void {
  if (global_.__setopsConsola) return;
  global_.__setopsConsola = true;
  for (const nivel of ["error", "warn"] as const) {
    const original = console[nivel].bind(console);
    console[nivel] = (...args: unknown[]) => {
      original(...args);
      if (typeof args[0] === "string" && args[0].startsWith("[setops]")) {
        anotarErrorWeb({ origen: "servidor", mensaje: format(...args).replace(/^\[setops\]\s*/, "") });
      }
    };
  }
}
