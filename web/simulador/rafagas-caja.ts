// La ráfaga y el reposo de la niebla como ajustes de la caja (capacidad `rafagas_caja`,
// firmware 0.29.0): `atomizadores_rafaga_s` y `atomizadores_reposo_s` en `/api/ajustes`, iguales
// de día y de noche, y ya no en `/api/consignas` ni en `ciclo.noche`. Solo del simulador: imita
// lib/setops_core/src/ajustes.cpp del firmware (contrato: docs/api.md, «/api/ajustes»). La web
// los valida y los ofrece en «Ajustes de la instalación» (src/lib/api-estacion/ajustes.ts, con
// los mismos rangos); aquí van aparte de los demás ajustes, con la regla de las pausas.

import {
  RAFAGA_CAJA_DE_FABRICA as DE_FABRICA,
  RAFAGA_MAXIMA_S,
  RAFAGA_MINIMA_S,
  REPOSO_MAXIMO_S,
  REPOSO_MINIMO_S,
} from "../src/lib/api-estacion/ajustes";
import { CAPACIDADES, type Consignas, type DetalleError } from "../src/lib/api-estacion/tipos";

export { RAFAGA_MAXIMA_S, RAFAGA_MINIMA_S, REPOSO_MAXIMO_S, REPOSO_MINIMO_S };

/** Nombre de la capacidad: el firmware la anuncia en lugar de `rafagas`. */
export const CAPACIDAD_RAFAGAS_CAJA = CAPACIDADES.rafagas_caja;

export const CAMPO_RAFAGA = "atomizadores_rafaga_s";
export const CAMPO_REPOSO = "atomizadores_reposo_s";


export interface RafagaCaja {
  atomizadores_rafaga_s: number;
  atomizadores_reposo_s: number;
}

/** De fábrica, por ráfagas: 30 s de niebla como mucho y 90 s de reposo. */
export const RAFAGA_CAJA_DE_FABRICA: RafagaCaja = { ...DE_FABRICA };

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Aparta de un cuerpo de `PUT /api/ajustes` (o de lo guardado) los dos campos: devuelve el
 * resto, para la validación de los demás ajustes, y los dos por separado.
 */
export function apartarRafagaCaja(cuerpo: unknown): { resto: unknown; rafaga: Record<string, unknown> } {
  if (!esObjeto(cuerpo)) return { resto: cuerpo, rafaga: {} };
  const resto = { ...cuerpo };
  const rafaga: Record<string, unknown> = {};
  for (const campo of [CAMPO_RAFAGA, CAMPO_REPOSO]) {
    if (campo in resto) {
      rafaga[campo] = resto[campo];
      delete resto[campo];
    }
  }
  return { resto, rafaga };
}

function entero(campo: string, valor: unknown, min: number, max: number, errores: DetalleError[]): number | null {
  if (typeof valor !== "number" || !Number.isFinite(valor) || !Number.isInteger(valor)) {
    errores.push({ campo, motivo: "debe ser un número entero" });
    return null;
  }
  if (valor < min || valor > max) {
    errores.push({ campo, motivo: `debe estar entre ${min} y ${max}` });
    return null;
  }
  return valor;
}

/**
 * Combina los dos campos con los actuales y valida, como `combinar_ajustes` del firmware: rangos
 * y la regla `atomizadores_reposo_s` < `tiempos_maximos.pausa_s` de las consignas de día y de las
 * de noche (las que no sean `null`), con el error en `atomizadores_reposo_s`. `pausaTramos_s`, la
 * pausa más corta de los tramos de más del ciclo (`null` si no hay): la misma regla con ella.
 */
export function combinarRafagaCaja(
  actuales: RafagaCaja,
  cambio: Record<string, unknown>,
  dia: Consignas | null,
  noche: Consignas | null,
  pausaTramos_s: number | null = null,
): { ok: true; rafaga: RafagaCaja } | { ok: false; detalles: DetalleError[] } {
  const errores: DetalleError[] = [];
  const nueva = { ...actuales };
  if (CAMPO_RAFAGA in cambio) {
    const v = entero(CAMPO_RAFAGA, cambio[CAMPO_RAFAGA], RAFAGA_MINIMA_S, RAFAGA_MAXIMA_S, errores);
    if (v !== null) nueva.atomizadores_rafaga_s = v;
  }
  if (CAMPO_REPOSO in cambio) {
    const v = entero(CAMPO_REPOSO, cambio[CAMPO_REPOSO], REPOSO_MINIMO_S, REPOSO_MAXIMO_S, errores);
    if (v !== null) nueva.atomizadores_reposo_s = v;
  }
  if (errores.length > 0) return { ok: false, detalles: errores };
  for (const [consignas, tramo] of [
    [dia, "día"],
    [noche, "noche"],
  ] as const) {
    if (consignas && nueva.atomizadores_reposo_s >= consignas.tiempos_maximos.pausa_s) {
      errores.push({
        campo: CAMPO_REPOSO,
        motivo: `debe ser menor que tiempos_maximos.pausa_s de las consignas de ${tramo} (${consignas.tiempos_maximos.pausa_s})`,
      });
    }
  }
  if (pausaTramos_s !== null && nueva.atomizadores_reposo_s >= pausaTramos_s) {
    errores.push({
      campo: CAMPO_REPOSO,
      motivo: `debe ser menor que tiempos_maximos.pausa_s de las consignas de cada tramo del ciclo (${pausaTramos_s})`,
    });
  }
  return errores.length > 0 ? { ok: false, detalles: errores } : { ok: true, rafaga: nueva };
}

/**
 * La regla vista desde las consignas (`PUT /api/consignas` o `ciclo.noche` de `/api/funciones`):
 * la pausa de seguridad tiene que ser mayor que el reposo de la caja. El error va en `campo`.
 */
export function pausaAdmiteReposo(consignas: Consignas, reposo_s: number, campo: string): DetalleError | null {
  if (reposo_s < consignas.tiempos_maximos.pausa_s) return null;
  return {
    campo,
    motivo: `debe ser mayor que el reposo de la niebla de la caja (atomizadores_reposo_s en /api/ajustes: ${reposo_s})`,
  };
}

/** Los dos campos de unas consignas de un firmware anterior, si los traen y valen. */
export function rafagaAntigua(guardado: unknown): RafagaCaja | null {
  if (!esObjeto(guardado) || !esObjeto(guardado.humedad)) return null;
  const { rafaga_s, reposo_s } = guardado.humedad;
  const vale = (v: unknown, min: number, max: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  if (!vale(rafaga_s, RAFAGA_MINIMA_S, RAFAGA_MAXIMA_S) || !vale(reposo_s, REPOSO_MINIMO_S, REPOSO_MAXIMO_S)) {
    return null;
  }
  return { atomizadores_rafaga_s: rafaga_s as number, atomizadores_reposo_s: reposo_s as number };
}

/**
 * La migración al arrancar sobre lo guardado por un firmware anterior (`migrar_rafaga` del
 * firmware): si las consignas de día traían `reposo_s` > 0, se copian su ráfaga y su reposo; si
 * no, se quedan los actuales (de fábrica, 30 y 90). En cualquier caso el reposo se recorta a la
 * menor de las dos pausas menos 1 si no cabe.
 */
export function migrarRafagaCaja(
  actuales: RafagaCaja,
  antigua: RafagaCaja | null,
  dia: Consignas,
  noche: Consignas | null,
): RafagaCaja {
  const nueva = antigua && antigua.atomizadores_reposo_s > 0 ? { ...antigua } : { ...actuales };
  const pausa = Math.min(dia.tiempos_maximos.pausa_s, noche?.tiempos_maximos.pausa_s ?? Infinity);
  if (nueva.atomizadores_reposo_s >= pausa) nueva.atomizadores_reposo_s = Math.max(REPOSO_MINIMO_S, pausa - 1);
  return nueva;
}
