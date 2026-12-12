// Los datos del coste de un cultivo, de la base: sus insumos (src/lib/inventario.ts) y, con
// el precio del kWh puesto, la energía estimada que le toca (src/lib/actividad-datos.ts). La
// cuenta es `costeCultivo` (coste-cultivo.ts), la misma en el resumen, el informe, la
// comparación y el CSV.

import type { DatabaseSync } from "node:sqlite";
import { consumoDeCultivo, leerPrecioKwh } from "./actividad-datos";
import { costeCultivo, type CosteCultivo } from "./coste-cultivo";
import { db as dbCompartida } from "./db";
import { costeDeCultivo } from "./inventario";
import { zonaHoraria } from "./zona-horaria";

/**
 * Coste de la energía estimada de un cultivo en toda su vida: `null` sin precio del kWh, sin
 * actividad guardada o si no se pudo calcular (lo dice en el registro).
 */
export function costeEnergiaDeCultivo(
  cultivoId: number,
  opciones: { zona?: string; ahora_s?: number; db?: DatabaseSync } = {},
): number | null {
  const db = opciones.db ?? dbCompartida();
  if (leerPrecioKwh(db) === null) return null;
  try {
    return consumoDeCultivo(cultivoId, { db, zona: opciones.zona ?? zonaHoraria(), ahora_s: opciones.ahora_s }).coste;
  } catch (e) {
    console.error(`[setops] No se pudo calcular la energía del cultivo ${cultivoId}: ${(e as Error).message}`);
    return null;
  }
}

/** Coste total y por kilo de un cultivo con `gramos` cosechados (pesados). */
export function costeDelCultivo(
  cultivoId: number,
  gramos: number,
  opciones: { zona?: string; ahora_s?: number; db?: DatabaseSync } = {},
): CosteCultivo {
  const db = opciones.db ?? dbCompartida();
  return costeCultivo({
    insumos: costeDeCultivo(cultivoId, db),
    energia: costeEnergiaDeCultivo(cultivoId, { ...opciones, db }),
    gramos,
  });
}
