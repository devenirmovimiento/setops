// La luz regulable y la potencia de cada ventilador añadido (firmware 0.34.0), como en el
// firmware: el corte por temperatura con su histéresis (`decidir_luces`, control.cpp), el reparto
// de las potencias al arrancar (`ajustar_potencias`, funciones.cpp) y las funciones que ve un
// firmware anterior.

import { VENTILADOR_POTENCIA_MAXIMA_PCT } from "../src/lib/api-estacion/ajustes";
import type { SalidaModelo } from "../src/lib/api-estacion/composicion";
import { HISTERESIS_CORTE_LUZ_C, LUZ_REGULABLE_DE_FABRICA, RANGOS_LUZ_REGULABLE } from "../src/lib/api-estacion/funciones";
import type { FuncionesEstacion } from "../src/lib/api-estacion/tipos";

/** Lo que calienta la caja una luz encendida al 100 %, en °C por segundo: una tira LED, y un foco declarado `calienta`. */
export const LUZ_C_POR_S = 0.003;
export const FOCO_C_POR_S = 0.02;

/** El corte de todas las luces por temperatura: por encima de `corte_c` y hasta 2 °C por debajo. */
export class CorteDeLuz {
  activo = false;

  /** `temperatura_c`, la del SHT45 corregida; `null` sin lectura: se queda como estaba. */
  decidir(temperatura_c: number | null, corte_c: number = LUZ_REGULABLE_DE_FABRICA.corte_c): void {
    if (temperatura_c === null) return;
    // El tope es fijo: un corte guardado más alto no vale.
    const corte = Math.min(corte_c, RANGOS_LUZ_REGULABLE.corte_c[1]);
    if (temperatura_c > corte) this.activo = true;
    else if (temperatura_c <= corte - HISTERESIS_CORTE_LUZ_C) this.activo = false;
  }
}

/**
 * La potencia de cada ventilador añadido de la composición: la que tuviera, `heredada_pct` (la
 * única que había para todos) la primera vez que se reparten, y 100 en uno recién añadido.
 */
export function repartirPotencias(
  salidas: readonly SalidaModelo[],
  antes: Record<string, number> | undefined,
  heredada_pct: number,
): Record<string, number> {
  return Object.fromEntries(
    salidas
      .filter((s) => s.id !== "ventilador" && (s.funcion === "extraccion" || s.funcion === "recirculacion"))
      .map((s) => [s.id, antes ? (antes[s.id] ?? VENTILADOR_POTENCIA_MAXIMA_PCT) : heredada_pct]),
  );
}

/** La programación de cada luz de la composición: la suya si la tenía; si no, `null` (`ajustar_luces`). */
export function repartirLuces(salidas: readonly SalidaModelo[], antes: FuncionesEstacion["luces"]): NonNullable<FuncionesEstacion["luces"]> {
  return Object.fromEntries(salidas.filter((s) => s.funcion === "luz").map((s) => [s.id, antes?.[s.id] ?? null]));
}

/** Las funciones con el brillo, la rampa y el corte de fábrica. */
export function conLuzRegulable(f: FuncionesEstacion): FuncionesEstacion {
  return { ...f, luz: { ...f.luz, ...LUZ_REGULABLE_DE_FABRICA } };
}
