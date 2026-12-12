// El coste de un cultivo y su coste por kilo: una sola cuenta para el resumen del cultivo,
// su informe, la comparación de cultivos y el CSV de cultivos, para que todos den la misma
// cifra. Función pura: lo que gastó en insumos (src/lib/inventario.ts, `costeDeCultivo`), la
// energía estimada que le toca si hay precio del kWh (src/lib/actividad-datos.ts) y los
// gramos cosechados. Los datos los reúne `costeDelCultivo` (coste-cultivo-datos.ts).

import { textoCoste } from "./inventario-formato";

export interface EntradaCosteCultivo {
  /** Lo que costaron sus insumos (`null` si nada tenía precio) y si alguno no lo tenía. */
  insumos: { coste: number | null; incompleto: boolean };
  /** Coste de la energía estimada, o `null` sin precio del kWh o sin actividad guardada. */
  energia: number | null;
  /** Suma de las cosechas pesadas, en gramos. */
  gramos: number;
}

export interface CosteCultivo {
  insumos: number | null;
  energia: number | null;
  /** Insumos más energía; `null` si no hay ni una cosa ni otra. */
  total: number | null;
  /** Algún gasto de insumos sin precio: el coste se queda corto. */
  incompleto: boolean;
  /** `total` por kilo cosechado; `null` sin coste o sin cosechas pesadas. */
  por_kg: number | null;
}

const centimos = (v: number) => Math.round(v * 100) / 100;

/** Coste total y por kilo de un cultivo. Nunca da un cero por falta de datos: da `null`. */
export function costeCultivo({ insumos, energia, gramos }: EntradaCosteCultivo): CosteCultivo {
  const total = insumos.coste === null && energia === null ? null : centimos((insumos.coste ?? 0) + (energia ?? 0));
  return {
    insumos: insumos.coste,
    energia,
    total,
    incompleto: insumos.incompleto,
    por_kg: total !== null && gramos > 0 ? centimos(total / (gramos / 1000)) : null,
  };
}

/** Lo que se escribe cuando no hay cifra. */
export const SIN_DATO_COSTE = "sin dato";

const sufijo = (c: CosteCultivo) => (c.incompleto ? " (incompleto)" : "");

/** «12,50», «12,50 (incompleto)» o «sin dato». */
export function textoCosteTotal(c: CosteCultivo): string {
  return c.total === null ? SIN_DATO_COSTE : `${textoCoste(c.total)}${sufijo(c)}`;
}

/** «25,00 por kg», «25,00 por kg (incompleto)» o «sin dato». */
export function textoCostePorKilo(c: CosteCultivo): string {
  return c.por_kg === null ? SIN_DATO_COSTE : `${textoCoste(c.por_kg)} por kg${sufijo(c)}`;
}

/** Hay algo que contar: algún gasto, con precio o sin él. */
export function hayCoste(c: CosteCultivo): boolean {
  return c.total !== null || c.incompleto;
}
