// Datos de /sistema/integraciones: lo que el generador de Home Assistant
// (src/lib/home-assistant.ts) necesita de cada estación dada de alta. Sale de SQLite y de la
// memoria del recolector: como /api/v1, no pregunta a ninguna estación.

import { IDS_SONDAS_AGUA } from "./api-estacion/agua";
import { IDS_SONDAS_SUELO } from "./api-estacion/suelo";
import type { DatabaseSync } from "node:sqlite";
import type { FuenteVivo } from "./api-v1";
import { salidasInstaladas } from "./api-estacion/salidas";
import { fotoVista } from "./composicion";
import { db as dbCompartida } from "./db";
import { listarEstaciones } from "./estaciones";
import type { EquipoEstacion } from "./home-assistant";
import { piezasDeFoto, piezasDeLaCaja } from "./piezas-caja";
import { listarZonas } from "./zonas";

/**
 * El equipo de cada estación, en el orden de la lista: salidas instaladas y sensores
 * opcionales según su último estado. Sin estado leído todavía, las cuatro salidas de
 * siempre y ningún sensor opcional (`conocido: false`), menos lo que la última composición
 * vista dé por no instalado. `co2: false` solo si la caja no lleva SCD40.
 */
export function equiposDeEstaciones(fuente: FuenteVivo, db: DatabaseSync = dbCompartida()): EquipoEstacion[] {
  const zonas = new Map(listarZonas(db).map((z) => [z.id, z.nombre]));
  return listarEstaciones(db).map((e) => {
    const estado = fuente.vivo(e.id)?.estado ?? null;
    const zona = e.zona_id !== null ? zonas.get(e.zona_id) : undefined;
    const base = { id: e.id, mac: e.mac, nombre: e.nombre, ...(zona ? { zona } : {}) };
    // Sin estado, las cuatro de siempre; con él, las instaladas, añadidas incluidas.
    if (!estado) {
      const foto = fotoVista(e.id, db);
      return {
        ...base,
        actuadores: salidasInstaladas(null)
          .map((s) => s.id)
          .filter((id) => foto?.[id]?.instalada !== false),
        ...(piezasDeFoto(foto).co2 ? {} : { co2: false }),
        sustrato: false,
        deposito: false,
        conocido: false,
      };
    }
    const sondasSuelo = IDS_SONDAS_SUELO.filter((id) => estado.sensores[id]);
    const sondasAgua = IDS_SONDAS_AGUA.filter((id) => estado.sensores[id]);
    return {
      ...base,
      actuadores: salidasInstaladas(estado)
        .filter((s) => estado.actuadores[s.id])
        .map((s) => s.id),
      ...(piezasDeLaCaja(estado).co2 ? {} : { co2: false }),
      sustrato: estado.sensores.sustrato !== undefined,
      ...(estado.sensores.bh1750 ? { sensorLuz: true } : {}),
      ...(estado.sensores.clima_2 ? { segundoClima: true } : {}),
      ...(sondasSuelo.length > 0 ? { sondasSuelo } : {}),
      ...(sondasAgua.length > 0 ? { sondasAgua } : {}),
      deposito: estado.sensores.deposito?.instalado === true,
      ...(estado.riego ? { riego: true } : {}),
      ...(Object.values(estado.actuadores).some((a) => a.funcion === "secado" && a.instalado) ? { secado: true } : {}),
      ...(Object.values(estado.actuadores).some((a) => a.funcion === "frio" && a.instalado) ? { frio: true } : {}),
      ...(estado.co2 ? { valvulaCo2: true } : {}),
      ...(estado.sensores.bandeja ? { bandeja: true } : {}),
      conocido: true,
    };
  });
}
