// Cuánto va a crecer la base de datos con las cajas que hay y qué retención recomendar. Solo lo
// dice («Sistema», grupo de las copias): borrar lecturas lo decide la persona al desplegar, con
// `SETOPS_RETENCION_DIAS` (src/lib/mantenimiento-historico.ts).

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";

/** Lo que ocupa una lectura por minuto con su índice; medido (tests/tamano-base.test.ts lo vigila). */
export const BYTES_POR_LECTURA = 175;
/** Lo que ocupa una hora resumida en `lecturas_hora`. */
export const BYTES_POR_HORA = 230;
/** Con más cajas que estas y sin retención, «Sistema» la recomienda. */
export const CAJAS_SIN_RETENCION = 8;
/** Lo que puede ocupar el histórico por minuto sin que estorbe al hacer y guardar copias. */
export const TAMANO_COMODO = 1024 ** 3;
/** Las retenciones que se recomiendan, de más a menos. La menor deja enteras las gráficas de 30 días y un cultivo largo. */
export const RETENCIONES = [365, 180, 90] as const;

const MINUTOS_POR_DIA = 1440;
const DIAS_POR_ANIO = 365;

/** Lo que ocupan las lecturas por minuto de esas cajas durante esos días. */
export function bytesDeLecturas(cajas: number, dias: number): number {
  return cajas * dias * MINUTOS_POR_DIA * BYTES_POR_LECTURA;
}

/** Lo que crece la base en un año sin retención: las lecturas por minuto y sus resúmenes por hora. */
export function crecimientoAnual(cajas: number): number {
  return bytesDeLecturas(cajas, DIAS_POR_ANIO) + cajas * DIAS_POR_ANIO * 24 * BYTES_POR_HORA;
}

export interface RecomendacionRetencion {
  dias: number;
  /** Lo que crecería la base en un año sin borrar nada. */
  porAnio: number;
  /** En lo que se queda el histórico por minuto con esa retención. */
  conRetencion: number;
}

/**
 * La retención que se recomienda, o `null` si ya hay una puesta o son pocas cajas: la más larga
 * con la que las lecturas por minuto no pasan de `TAMANO_COMODO` (o la más corta, si ninguna).
 */
export function recomendarRetencion(cajas: number, retencion: number | null): RecomendacionRetencion | null {
  if (retencion !== null || cajas <= CAJAS_SIN_RETENCION) return null;
  const dias = RETENCIONES.find((d) => bytesDeLecturas(cajas, d) <= TAMANO_COMODO) ?? RETENCIONES[RETENCIONES.length - 1];
  return { dias, porAnio: crecimientoAnual(cajas), conRetencion: bytesDeLecturas(cajas, dias) };
}

/** Lo que ocupa ahora la base, en bytes (sin el registro WAL). */
export function tamanoDeLaBase(db: DatabaseSync = dbCompartida()): number {
  const { page_count } = db.prepare("PRAGMA page_count").get() as { page_count: number };
  const { page_size } = db.prepare("PRAGMA page_size").get() as { page_size: number };
  return Number(page_count) * Number(page_size);
}
