// Histórico de lecturas: lo escribe el recolector (una fila por estación y minuto) y lo
// leen las gráficas del panel, agregado en cubos según el rango pedido.

import type { DatabaseSync } from "node:sqlite";
import type { Consignas, EstadoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";

export const RANGOS_HISTORICO = {
  "24h": { etiqueta: "24 h", segundos: 86_400, cubo_s: 60 },
  "7d": { etiqueta: "7 días", segundos: 7 * 86_400, cubo_s: 600 },
  "30d": { etiqueta: "30 días", segundos: 30 * 86_400, cubo_s: 1_800 },
} as const;

export type RangoHistorico = keyof typeof RANGOS_HISTORICO;

export function esRangoHistorico(v: unknown): v is RangoHistorico {
  return typeof v === "string" && Object.hasOwn(RANGOS_HISTORICO, v);
}

/** Un punto agregado del histórico. `t` en segundos Unix (inicio del cubo). */
export interface PuntoHistorico {
  t: number;
  temperatura_c: number | null;
  humedad_pct: number | null;
  co2_ppm: number | null;
  hr_objetivo_pct: number | null;
  hr_banda_pct: number | null;
  co2_maximo_ppm: number | null;
  t_objetivo_c: number | null;
  t_banda_c: number | null;
}

export function guardarLectura(
  estacionId: number,
  estado: EstadoEstacion,
  consignas: Consignas | null,
  ts_s: number,
  db: DatabaseSync = dbCompartida(),
): void {
  db.prepare(
    `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm,
                           hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c, fallos)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    estacionId,
    Math.floor(ts_s),
    estado.control.temperatura_c,
    estado.control.humedad_pct,
    estado.control.co2_ppm,
    consignas?.humedad.objetivo_pct ?? null,
    consignas?.humedad.banda_pct ?? null,
    consignas?.co2.maximo_ppm ?? null,
    consignas?.temperatura.objetivo_c ?? null,
    consignas?.temperatura.banda_c ?? null,
    estado.fallos.length,
  );
}

/** Marca de tiempo (s) de la última lectura guardada de una estación, o `null`. */
export function ultimaLecturaGuardada(estacionId: number, db: DatabaseSync = dbCompartida()): number | null {
  const fila = db.prepare("SELECT MAX(ts) AS ts FROM lecturas WHERE estacion_id = ?").get(estacionId) as {
    ts: number | null;
  };
  return fila.ts ?? null;
}

/**
 * Histórico de una estación en el rango pedido, hasta `ahora_s`, promediado en cubos
 * (1 min en 24 h, 10 min en 7 días, 30 min en 30 días). Los huecos (estación caída o
 * web apagada) no tienen punto: la gráfica corta la línea ahí.
 */
export function leerHistorico(
  estacionId: number,
  rango: RangoHistorico,
  ahora_s: number = Date.now() / 1000,
  db: DatabaseSync = dbCompartida(),
): PuntoHistorico[] {
  const { segundos, cubo_s } = RANGOS_HISTORICO[rango];
  const desde = Math.floor(ahora_s) - segundos;
  return db
    .prepare(
      `SELECT (ts / CAST(:cubo AS INTEGER)) * CAST(:cubo AS INTEGER) AS t,
              AVG(temperatura_c) AS temperatura_c,
              AVG(humedad_pct) AS humedad_pct,
              AVG(co2_ppm) AS co2_ppm,
              AVG(hr_objetivo_pct) AS hr_objetivo_pct,
              AVG(hr_banda_pct) AS hr_banda_pct,
              AVG(co2_maximo_ppm) AS co2_maximo_ppm,
              AVG(t_objetivo_c) AS t_objetivo_c,
              AVG(t_banda_c) AS t_banda_c
         FROM lecturas
        WHERE estacion_id = :estacion AND ts > :desde AND ts <= :hasta
        GROUP BY ts / CAST(:cubo AS INTEGER)
        ORDER BY t`,
    )
    .all({ cubo: cubo_s, estacion: estacionId, desde, hasta: Math.floor(ahora_s) }) as unknown as PuntoHistorico[];
}
