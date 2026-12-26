// La luz que mide el BH1750 de una caja (`sensores.bh1750`, capacidad `bh1750`): las horas de luz
// reales del día y si lo que se mide cuadra con lo que la placa dice que tiene encendido (las
// alertas `luz_no_medida` y `luz_inesperada` de src/lib/alertas.ts). Solo informa.
//
// Sin React ni Next: lo usan el motor de alertas, el panel de la estación y los tests.

import type { DatabaseSync } from "node:sqlite";
import { salidasInstaladas } from "./api-estacion/salidas";
import { luzMedida, type EstadoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { inicioDelDia, sumarDias } from "./tareas";

/**
 * Lux a partir de los que se cuenta que hay luz, de fábrica (`SETOPS_ALERTA_LUZ_LUX`): por encima
 * de lo que se cuela en una caja cerrada y muy por debajo de lo que da cualquier foco de cultivo.
 */
export const LUX_CON_LUZ = 100;

/** Con todas las luces por debajo de este brillo (amanece, atardece) que no se mida luz no dice nada. */
export const BRILLO_MINIMO_PCT = 20;

/** Cada lectura guardada vale un minuto. */
const MINUTO_S = 60;

export interface LuzFrenteASalidas {
  /** La regla sobre la que se puede decir algo ahora: con una luz encendida, una; con todas apagadas, la otra. */
  regla: "luz_no_medida" | "luz_inesperada";
  /** Lo medido no cuadra con las salidas. */
  discrepa: boolean;
  lux: number;
  /** Las luces de las que se habla. */
  salidas: string[];
}

/**
 * Compara la luz medida con las salidas de luz de la placa. `no_aplica`: la caja no lleva sensor
 * de luz o no tiene ninguna luz montada. `null`: ahora no se puede decir nada (el sensor no
 * contesta, la caja está en pausa o la luz va a muy poco brillo).
 */
export function luzFrenteASalidas(
  estado: Pick<EstadoEstacion, "sensores" | "actuadores" | "pausa">,
  umbral_lux: number = LUX_CON_LUZ,
): LuzFrenteASalidas | "no_aplica" | null {
  const luces = salidasInstaladas(estado).filter((s) => s.funcion === "luz" && estado.actuadores[s.id]);
  if (!estado.sensores.bh1750 || luces.length === 0) return "no_aplica";
  const lux = luzMedida(estado);
  if (lux === null || estado.pausa?.activa) return null;
  const hayLuz = lux >= umbral_lux;
  const encendidas = luces.filter((s) => estado.actuadores[s.id].encendido);
  if (encendidas.length === 0) return { regla: "luz_inesperada", discrepa: hayLuz, lux, salidas: luces.map((s) => s.id) };
  const conBrillo = encendidas.some((s) => (estado.actuadores[s.id].potencia_pct ?? 100) >= BRILLO_MINIMO_PCT);
  if (!hayLuz && !conBrillo) return null;
  return { regla: "luz_no_medida", discrepa: !hayLuz, lux, salidas: encendidas.map((s) => s.id) };
}

export interface LuzDelDia {
  /** Segundos con luz medida: los minutos guardados que llegan al umbral. */
  con_luz_s: number;
  /** Luz acumulada, en lux·hora: la integral de lo medido. */
  lux_h: number;
  /** Minutos con lectura de luz ese día. */
  minutos: number;
}

export interface LuzMedidaDias {
  hoy: LuzDelDia | null;
  ayer: LuzDelDia | null;
}

/**
 * La luz real de hoy (hasta ahora) y de ayer, por días de `zona`, de las lecturas por minuto
 * guardadas. `null` el día sin ninguna. Los minutos sin lectura (web parada, sensor caído) no
 * cuentan: con huecos, las horas se quedan cortas.
 */
export function luzDeHoyYAyer(
  estacionId: number,
  ahora_s: number,
  zona: string,
  umbral_lux: number = LUX_CON_LUZ,
  db: DatabaseSync = dbCompartida(),
): LuzMedidaDias {
  const consulta = db.prepare(
    `SELECT COUNT(luz_lux) AS n, COALESCE(SUM(luz_lux >= ?), 0) AS con_luz, COALESCE(SUM(luz_lux), 0) AS suma
       FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ?`,
  );
  const dia = (desde_s: number, hasta_s: number): LuzDelDia | null => {
    const f = consulta.get(umbral_lux, estacionId, desde_s, hasta_s) as { n: number; con_luz: number; suma: number };
    return f.n === 0 ? null : { con_luz_s: f.con_luz * MINUTO_S, lux_h: (f.suma * MINUTO_S) / 3600, minutos: f.n };
  };
  const hoy = inicioDelDia(ahora_s, zona);
  return { hoy: dia(hoy, ahora_s + 1), ayer: dia(sumarDias(hoy, -1, zona), hoy) };
}
