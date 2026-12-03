// Histórico de lecturas: lo escribe el recolector (una fila por estación y minuto) y lo
// leen las gráficas del panel, agregado en cubos según el rango pedido.

import type { DatabaseSync } from "node:sqlite";
import { IDS_ACTUADOR, type Consignas, type EstadoEstacion, type IdActuador } from "./api-estacion/tipos";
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
  /** Media de la fracción del minuto encendido de cada actuador (0–1), o `null` si no hay datos. */
  atomizador_a_on: number | null;
  atomizador_b_on: number | null;
  ventilador_on: number | null;
  calentador_on: number | null;
}

/**
 * Fracción (0–1) de los sondeos de un minuto en que cada actuador estaba encendido.
 * `null` si el actuador no estaba instalado (o no venía) en ninguno de esos sondeos.
 */
export type ActividadActuadores = Record<IdActuador, number | null>;

/** Muestras de los sondeos desde la última lectura guardada, para calcular la actividad. */
export interface MuestrasActividad {
  /** Sondeos en que el actuador venía y estaba instalado. */
  vistos: Record<IdActuador, number>;
  /** De esos, en cuántos estaba encendido. */
  encendidos: Record<IdActuador, number>;
}

export function muestrasVacias(): MuestrasActividad {
  const cero = () => Object.fromEntries(IDS_ACTUADOR.map((id) => [id, 0])) as Record<IdActuador, number>;
  return { vistos: cero(), encendidos: cero() };
}

/** Suma a las muestras el estado de los actuadores de un sondeo. */
export function anotarMuestra(muestras: MuestrasActividad, estado: EstadoEstacion): void {
  for (const id of IDS_ACTUADOR) {
    const a = estado.actuadores[id];
    if (!a?.instalado) continue;
    muestras.vistos[id] += 1;
    if (a.encendido) muestras.encendidos[id] += 1;
  }
}

export function actividadDe(muestras: MuestrasActividad): ActividadActuadores {
  return Object.fromEntries(
    IDS_ACTUADOR.map((id) => [id, muestras.vistos[id] > 0 ? muestras.encendidos[id] / muestras.vistos[id] : null]),
  ) as ActividadActuadores;
}

export function guardarLectura(
  estacionId: number,
  estado: EstadoEstacion,
  consignas: Consignas | null,
  ts_s: number,
  actividad: ActividadActuadores | null = null,
  db: DatabaseSync = dbCompartida(),
): void {
  const scd40 = estado.sensores.scd40;
  db.prepare(
    `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm,
                           hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c, fallos,
                           atomizador_a_on, atomizador_b_on, ventilador_on, calentador_on,
                           scd40_temperatura_c, scd40_humedad_pct, wifi_rssi_dbm, uptime_s)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    actividad?.atomizador_a ?? null,
    actividad?.atomizador_b ?? null,
    actividad?.ventilador ?? null,
    actividad?.calentador ?? null,
    // Con el SCD40 caído sus valores pueden ser viejos o nulos: solo se guardan si está ok.
    scd40.ok ? scd40.temperatura_c : null,
    scd40.ok ? scd40.humedad_pct : null,
    estado.wifi_rssi_dbm,
    Math.floor(estado.uptime_s),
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
 * web apagada) no tienen punto: la gráfica corta la línea ahí. La actividad de los
 * actuadores es la media de las fracciones del cubo (las filas sin dato no cuentan).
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
              AVG(t_banda_c) AS t_banda_c,
              AVG(atomizador_a_on) AS atomizador_a_on,
              AVG(atomizador_b_on) AS atomizador_b_on,
              AVG(ventilador_on) AS ventilador_on,
              AVG(calentador_on) AS calentador_on
         FROM lecturas
        WHERE estacion_id = :estacion AND ts > :desde AND ts <= :hasta
        GROUP BY ts / CAST(:cubo AS INTEGER)
        ORDER BY t`,
    )
    .all({ cubo: cubo_s, estacion: estacionId, desde, hasta: Math.floor(ahora_s) }) as unknown as PuntoHistorico[];
}
