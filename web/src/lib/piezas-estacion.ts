// Qué lleva una estación, para lo que se calcula en el servidor sin tener su estado a mano
// (el histórico, la salud de los sensores, los informes): el último estado que el recolector
// tiene en memoria y, si no hay ninguno (la web acaba de arrancar y la caja no responde), la
// última composición que la web le vio. Sin ninguno de los dos, una caja con todo, como hasta
// el firmware 0.31.0. La regla está en src/lib/piezas-caja.ts.

import type { DatabaseSync } from "node:sqlite";
import { fotoVista, fotosVistas } from "./composicion";
import { db as dbCompartida } from "./db";
import { PIEZAS_COMPLETAS, llevaLuz, piezasDeFoto, piezasDeLaCaja, type PiezasCaja } from "./piezas-caja";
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

/** Si la estación lleva salida de luz (`llevaLuz`); `null` si no se sabe. */
export function luzDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): boolean | null {
  const estado = recolector().vivo(estacionId)?.estado;
  if (estado) return llevaLuz(estado);
  try {
    return llevaLuz(null, fotoVista(estacionId, db));
  } catch {
    return null;
  }
}

/** `piezasDeEstacion` de varias estaciones: lee la base una vez, y solo por las que no tienen estado en memoria. */
export function piezasDeEstaciones(estacionIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, PiezasCaja> {
  const r = recolector();
  const piezas = new Map<number, PiezasCaja>();
  const sinEstado: number[] = [];
  for (const id of estacionIds) {
    const estado = r.vivo(id)?.estado;
    if (estado) piezas.set(id, piezasDeLaCaja(estado));
    else sinEstado.push(id);
  }
  let fotos: ReturnType<typeof fotosVistas> = new Map();
  try {
    fotos = fotosVistas(sinEstado, db);
  } catch {
    // Sin poder leerlas, como si no se hubieran visto: una caja con todo.
  }
  for (const id of sinEstado) piezas.set(id, piezasDeFoto(fotos.get(id) ?? null));
  return piezas;
}
