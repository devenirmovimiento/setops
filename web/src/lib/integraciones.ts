// Datos de /sistema/integraciones: lo que el generador de Home Assistant
// (src/lib/home-assistant.ts) necesita de cada estación dada de alta. Sale de SQLite y de la
// memoria del recolector: como /api/v1, no pregunta a ninguna estación.

import type { DatabaseSync } from "node:sqlite";
import type { FuenteVivo } from "./api-v1";
import { IDS_ACTUADOR } from "./api-estacion/tipos";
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
    if (!estado) return { ...base, actuadores: [...IDS_ACTUADOR], sustrato: false, deposito: false, conocido: false };
    return {
      ...base,
      actuadores: Object.entries(estado.actuadores)
        .filter(([, a]) => a.instalado)
        .map(([id]) => id),
      sustrato: estado.sensores.sustrato !== undefined,
      deposito: estado.sensores.deposito?.instalado === true,
      conocido: true,
    };
  });
}
