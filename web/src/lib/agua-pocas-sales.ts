// «Agua de pocas sales (destilada, de ósmosis o de lluvia)»: lo que la persona declara de cada
// caja, y las especies que la piden (decisión 5 de docs/especies-delicadas.md).
//
// La niebla ultrasónica echa al aire los minerales del agua del depósito, que acaban en las hojas.
// La web no mide el agua: la caja la declara su dueño con una casilla (columna
// `estaciones.agua_pocas_sales`; 0, lo de fábrica, es «no se sabe») y la especie dice si la pide
// (`notas.aguaPocasSales`). Cuando un cultivo de una especie que la pide va a una caja que no la
// declara, se avisa: al elegir la caja, al empezarlo, al trasladarlo y, mientras siga ahí, en su
// página. Nunca se impide: es un aviso, no una salvaguarda.

import type { DatabaseSync } from "node:sqlite";
import type { Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import type { Especie } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { especieDeCultivo } from "./limites-caja";

/** La etiqueta de la casilla de la caja. */
export const ETIQUETA_AGUA_POCAS_SALES = "Agua de pocas sales (destilada, de ósmosis o de lluvia)";

/** `true` si la caja declara que su agua es de pocas sales; `false` es «no se sabe» (o la caja no existe). */
export function declaraAguaPocasSales(estacionId: number, db: DatabaseSync = dbCompartida()): boolean {
  const f = db.prepare("SELECT agua_pocas_sales FROM estaciones WHERE id = ?").get(estacionId) as { agua_pocas_sales: number } | undefined;
  return Number(f?.agua_pocas_sales ?? 0) === 1;
}

/** Las cajas que la declaran, con una sola consulta. */
export function estacionesConAguaPocasSales(db: DatabaseSync = dbCompartida()): Set<number> {
  const filas = db.prepare("SELECT id FROM estaciones WHERE agua_pocas_sales = 1").all() as { id: number }[];
  return new Set(filas.map((f) => Number(f.id)));
}

/** Guarda la casilla. Devuelve `false` si la estación ya no existe. */
export function guardarAguaPocasSales(estacionId: number, declara: boolean, db: DatabaseSync = dbCompartida()): boolean {
  return Number(db.prepare("UPDATE estaciones SET agua_pocas_sales = ? WHERE id = ?").run(declara ? 1 : 0, estacionId).changes) > 0;
}

/** La especie del cultivo, si es del catálogo y pide agua de pocas sales; si no, `null`. */
export function especieQuePideAgua(cultivo: Pick<Cultivo, "especie" | "tipo">, catalogo: readonly Especie[]): Especie | null {
  const especie = especieDeCultivo(cultivo, catalogo);
  return especie?.notas.aguaPocasSales ? especie : null;
}

/**
 * La especie de un cultivo que pide agua de pocas sales en una caja que no la declara, o `null`
 * si no hay nada que avisar (no la pide, no es del catálogo o la caja la declara).
 */
export function faltaAguaPocasSales(
  cultivo: Pick<Cultivo, "especie" | "tipo">,
  estacionId: number,
  db: DatabaseSync = dbCompartida(),
): Especie | null {
  const especie = especieQuePideAgua(cultivo, catalogoEspecies(db));
  return especie && !declaraAguaPocasSales(estacionId, db) ? especie : null;
}

/** El aviso, en una frase: qué pasa y dónde se declara. Cabe en un aviso temporal. */
export function textoFaltaAgua(especie: Pick<Especie, "nombre">, caja: string): string {
  return `${especie.nombre} pide agua de pocas sales y «${caja}» no la declara. Se marca en su «Mantenimiento».`;
}
