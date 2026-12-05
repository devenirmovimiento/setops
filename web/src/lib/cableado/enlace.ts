// Qué se resalta a la vez en el esquema y en la tabla de conexiones. Sin DOM: lo usa
// src/app/placas/esquema-enlazado.tsx sobre los `data-*` que ponen svg.ts (con `marcas`) y
// las filas de la tabla, y lo comprueba tests/esquema-placa.test.ts.

/** Lo señalado: un cable (por su código) o un componente (por su `id`). */
export type Senalado = { cable: string } | { componente: string };

/** Las marcas de un elemento: las de un cable (trazado, rótulo o fila) o las de un componente. */
export interface Marcas {
  cable?: string;
  de?: string;
  a?: string;
  componente?: string;
}

/**
 * ¿Se resalta este elemento? Con un cable señalado, todo lo que lleva su código y los dos
 * componentes que une; con un componente, él y todos los cables que salen de él o llegan a él.
 */
export function seResalta(senalado: Senalado | null, marcas: Marcas, extremos?: { de: string; a: string }): boolean {
  if (!senalado) return false;
  if ("cable" in senalado) {
    if (marcas.cable !== undefined) return marcas.cable === senalado.cable;
    return marcas.componente !== undefined && extremos !== undefined && (marcas.componente === extremos.de || marcas.componente === extremos.a);
  }
  if (marcas.componente !== undefined) return marcas.componente === senalado.componente;
  return marcas.cable !== undefined && (marcas.de === senalado.componente || marcas.a === senalado.componente);
}

/** Con las flechas: el siguiente (o el anterior) de la lista, dando la vuelta; sin actual, el primero o el último. */
export function vecino<T>(orden: readonly T[], actual: number, paso: 1 | -1): number {
  if (orden.length === 0) return -1;
  if (actual < 0) return paso === 1 ? 0 : orden.length - 1;
  return (actual + paso + orden.length) % orden.length;
}

export function mismoSenalado(a: Senalado | null, b: Senalado | null): boolean {
  if (a === null || b === null) return a === b;
  if ("cable" in a) return "cable" in b && a.cable === b.cable;
  return "componente" in b && a.componente === b.componente;
}
