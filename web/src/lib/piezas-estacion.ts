// Qué lleva una estación, para lo que se calcula en el servidor sin tener su estado a mano
// (el histórico, la salud de los sensores, los informes): el último estado que el recolector
// tiene en memoria y, si no hay ninguno (la web acaba de arrancar y la caja no responde), la
// última composición que la web le vio. Sin ninguno de los dos, una caja con todo, como hasta
// el firmware 0.31.0. La regla está en src/lib/piezas-caja.ts.

import type { DatabaseSync } from "node:sqlite";
import { fotoVista } from "./composicion";
import { db as dbCompartida } from "./db";
import { PIEZAS_COMPLETAS, piezasDeFoto, piezasDeLaCaja, type PiezasCaja } from "./piezas-caja";
import { recolector } from "./recolector";

/** Qué lleva la estación: por su estado en memoria y, si no lo hay, por su composición vista. */
export function piezasDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): PiezasCaja {
  const estado = recolector().vivo(estacionId)?.estado;
  if (estado) return piezasDeLaCaja(estado);
  try {
    return piezasDeFoto(fotoVista(estacionId, db));
  } catch {
    return { ...PIEZAS_COMPLETAS };
  }
}
