// Datos de /sistema/integraciones: lo que el generador de Home Assistant
// (src/lib/home-assistant.ts) necesita de cada estación dada de alta. Sale de SQLite y de la
// memoria del recolector: como /api/v1, no pregunta a ninguna estación.

import type { DatabaseSync } from "node:sqlite";
import type { FuenteVivo } from "./api-v1";
import { salidasInstaladas } from "./api-estacion/salidas";
import { db as dbCompartida } from "./db";
import { listarEstaciones } from "./estaciones";
import type { EquipoEstacion } from "./home-assistant";

/**
 * El equipo de cada estación, en el orden de la lista: salidas instaladas y sensores
 * opcionales según su último estado. Sin estado leído todavía, las cuatro salidas de
 * siempre y ningún sensor opcional (`conocido: false`).
 */
export function equiposDeEstaciones(fuente: FuenteVivo, db: DatabaseSync = dbCompartida()): EquipoEstacion[] {
  return listarEstaciones(db).map((e) => {
    const estado = fuente.vivo(e.id)?.estado ?? null;
    const base = { id: e.id, mac: e.mac, nombre: e.nombre };
    // Sin estado, las cuatro de siempre; con él, las instaladas, añadidas incluidas.
    if (!estado) return { ...base, actuadores: salidasInstaladas(null).map((s) => s.id), sustrato: false, deposito: false, conocido: false };
    return {
      ...base,
      actuadores: salidasInstaladas(estado)
        .filter((s) => estado.actuadores[s.id])
        .map((s) => s.id),
      sustrato: estado.sensores.sustrato !== undefined,
      deposito: estado.sensores.deposito?.instalado === true,
      conocido: true,
    };
  });
}
