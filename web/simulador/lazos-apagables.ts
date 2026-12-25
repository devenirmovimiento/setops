// Los lazos que se apagan (`regular: false`, firmware 0.32.0), como en el firmware
// (firmware/lib/setops_core/src/consignas.cpp).

import { regula, sinLazos } from "../src/lib/api-estacion/consignas";
import type { Consignas } from "../src/lib/api-estacion/tipos";

/** El motivo de una salida parada porque su lazo está apagado en las consignas. */
export const MOTIVO_SIN_REGULAR = "sin_regular";

/**
 * Las consignas que el 0.32.0 deja escritas para un firmware anterior (`consignas_para_anterior`):
 * los valores llevados a sus rangos y, en lugar de un lazo apagado, lo que menos lo mueve.
 */
export function consignasParaAnterior(consignas: Consignas): Consignas {
  const c = sinLazos(consignas);
  if (!regula(consignas, "humedad")) Object.assign(c.humedad, { objetivo_pct: 60, banda_pct: 10 });
  if (!regula(consignas, "temperatura")) Object.assign(c.temperatura, { objetivo_c: 10, banda_c: 5 });
  if (!regula(consignas, "co2")) c.co2.maximo_ppm = 5000;
  if (!regula(consignas, "renovacion")) Object.assign(c.renovacion, { periodo_s: 7200, duracion_s: 10 });
  c.humedad.objetivo_pct = Math.max(60, c.humedad.objetivo_pct);
  c.temperatura.objetivo_c = Math.max(10, c.temperatura.objetivo_c);
  c.renovacion.periodo_s = Math.min(7200, c.renovacion.periodo_s);
  return c;
}
