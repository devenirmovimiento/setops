// ¿Se enseña el CO₂ de un periodo pasado de una estación? La regla del histórico, los
// informes y las comparativas para las cajas sin sensor de CO₂ (SCD40; firmware 0.31.0,
// src/lib/piezas-caja.ts): se calla solo si la caja no lo lleva ahora **y** además no hay ni
// un dato de CO₂ en el periodo. Una caja a la que se le quitó el sensor sigue enseñando su
// histórico de cuando lo tenía; una que lo lleva y no tiene datos (sensor caído, web parada)
// sigue diciendo «sin datos», como siempre.
//
// Solo para el servidor: mira el estado en memoria del recolector (src/lib/piezas-estacion.ts).

import type { DatabaseSync } from "node:sqlite";
import { definicion, llevaMagnitud, type ClaveMagnitud } from "./magnitudes";
import { piezasDeEstacion } from "./piezas-estacion";
import { recolector } from "./recolector";

/** ¿Se enseña el CO₂ de la estación en un periodo? `hayDatos`: si el periodo tiene algún dato de CO₂. */
export function estacionConCo2(estacionId: number, hayDatos: boolean, db?: DatabaseSync): boolean {
  return hayDatos || piezasDeEstacion(estacionId, db).co2;
}

/**
 * Lo mismo de cualquier magnitud (src/lib/magnitudes.ts): no se enseña si la caja no lleva su
 * sensor y no hay datos de cuando lo llevara.
 */
export function estacionConMagnitud(estacionId: number, clave: ClaveMagnitud, hayDatos: boolean, db?: DatabaseSync): boolean {
  if (hayDatos) return true;
  // El SCD40 se sabe también por la composición guardada, sin estado en memoria.
  if (definicion(clave).sensor?.id === "scd40") return estacionConCo2(estacionId, false, db);
  const estado = recolector().vivo(estacionId)?.estado;
  // Sin haber leído la caja, un sensor opcional (con capacidad propia) no se supone: sería una gráfica vacía.
  if (!estado && definicion(clave).sensor?.capacidad) return false;
  return llevaMagnitud(estado, clave);
}

/** Lo mínimo de unas `EstadisticasIntervalo` que mira `conCo2`. */
type ConEstadisticaCo2 = { estacion_id: number; co2: { minutos: number } };

/**
 * ¿Se enseña el CO₂ de estas estadísticas (un intervalo, o varios de la misma tabla)? Basta
 * con que uno tenga datos o sea de una caja con sensor. Sin ninguna (`null`, lista vacía), sí.
 */
export function conCo2(...estadisticas: (ConEstadisticaCo2 | null | undefined)[]): boolean {
  const hay = estadisticas.filter((e): e is ConEstadisticaCo2 => e != null);
  if (hay.length === 0) return true;
  return hay.some((e) => e.co2.minutos > 0) || hay.some((e) => piezasDeEstacion(e.estacion_id).co2);
}
