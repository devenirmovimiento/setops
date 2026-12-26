// Las sondas de humedad del suelo (capacidad `suelo`, firmware 0.36.0): hasta dos, capacitivas y
// analógicas. Los límites y la validación de `PUT /api/calibracion/suelo`, copia de
// firmware/lib/setops_core/src/suelo.{h,cpp}. No es la sonda `sustrato`, que mide temperatura.
// Sin React ni Next: lo usan el cliente, el simulador, el asistente de calibración y los tests.

import type { DetalleError } from "./tipos";

export const IDS_SONDAS_SUELO = ["suelo_1", "suelo_2"] as const;
export type IdSondaSuelo = (typeof IDS_SONDAS_SUELO)[number];

export function esSondaSuelo(id: string): id is IdSondaSuelo {
  return (IDS_SONDAS_SUELO as readonly string[]).includes(id);
}

/** Pines del ADC1: los únicos que miden una tensión con la WiFi encendida (`es_pin_adc1`). */
export const PINES_ADC1 = [32, 33, 34, 35, 36, 39] as const;

/** Lo que puede medir una sonda, en milivoltios: por debajo, suelta; por encima, en corto con 3V3. */
export const SUELO_MINIMA_MV = 300;
export const SUELO_MAXIMA_MV = 3000;
/** Lo mínimo entre el punto seco y el mojado: menos es una sonda que no se metió en el agua. */
export const SUELO_SEPARACION_MINIMA_MV = 300;
/** Cuánto puede salirse una lectura de los dos puntos, en % de su separación, antes de ser imposible. */
export const SUELO_MARGEN_PCT = 25;

/** Los dos puntos de una sonda, en milivoltios. Una capacitiva da más tensión cuanto más seco. */
export interface CalibracionSuelo {
  seco_mv: number;
  mojado_mv: number;
}

/** `GET` y `PUT /api/calibracion/suelo`: `null`, sin calibrar. */
export type CalibracionesSuelo = Record<IdSondaSuelo, CalibracionSuelo | null>;

/** El porcentaje de una lectura, con un decimal: 0 en el punto seco y 100 en el mojado. */
export function humedadSuelo(lectura_mv: number, c: CalibracionSuelo): number {
  const pct = ((c.seco_mv - lectura_mv) / (c.seco_mv - c.mojado_mv)) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10 + 0;
}

/** La lectura se sale de los dos puntos más del margen (`lectura_imposible`). */
export function lecturaImposible(lectura_mv: number, c: CalibracionSuelo | null): boolean {
  if (!c) return false;
  const margen = Math.trunc(((c.seco_mv - c.mojado_mv) * SUELO_MARGEN_PCT) / 100);
  return lectura_mv > c.seco_mv + margen || lectura_mv < c.mojado_mv - margen;
}

function mvValido(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= SUELO_MINIMA_MV && v <= SUELO_MAXIMA_MV;
}

/** Combina un `PUT` con lo guardado, con los motivos del firmware: todo o nada. */
export function combinarCalibraciones(
  actuales: CalibracionesSuelo,
  cuerpo: unknown,
): { ok: true; calibraciones: CalibracionesSuelo } | { ok: false; detalles: DetalleError[] } {
  const detalles: DetalleError[] = [];
  const nuevas: CalibracionesSuelo = { ...actuales };
  let alguna = false;
  for (const [id, valor] of Object.entries((cuerpo ?? {}) as Record<string, unknown>)) {
    if (!esSondaSuelo(id)) {
      detalles.push({ campo: id, motivo: "sonda desconocida: suelo_1 o suelo_2" });
      continue;
    }
    alguna = true;
    if (valor === null) {
      nuevas[id] = null;
      continue;
    }
    if (typeof valor !== "object" || Array.isArray(valor)) {
      detalles.push({ campo: id, motivo: "debe ser un objeto con seco_mv y mojado_mv, o null para borrarla" });
      continue;
    }
    const puntos = valor as Record<string, unknown>;
    const antes = detalles.length;
    for (const [nombre, v] of Object.entries(puntos)) {
      if (nombre !== "seco_mv" && nombre !== "mojado_mv") detalles.push({ campo: `${id}.${nombre}`, motivo: "campo desconocido" });
      else if (!mvValido(v)) {
        detalles.push({ campo: `${id}.${nombre}`, motivo: `debe ser un número entero entre ${SUELO_MINIMA_MV} y ${SUELO_MAXIMA_MV}` });
      }
    }
    for (const nombre of ["seco_mv", "mojado_mv"]) if (!(nombre in puntos)) detalles.push({ campo: `${id}.${nombre}`, motivo: "falta" });
    if (detalles.length !== antes) continue;
    const c = { seco_mv: puntos.seco_mv as number, mojado_mv: puntos.mojado_mv as number };
    if (c.seco_mv - c.mojado_mv < SUELO_SEPARACION_MINIMA_MV) {
      detalles.push({ campo: id, motivo: `el punto seco tiene que pasar del mojado en al menos ${SUELO_SEPARACION_MINIMA_MV} mV` });
      continue;
    }
    nuevas[id] = c;
  }
  if (!alguna && detalles.length === 0) detalles.push({ campo: "suelo_1", motivo: "falta: suelo_1 o suelo_2" });
  return detalles.length > 0 ? { ok: false, detalles } : { ok: true, calibraciones: nuevas };
}
