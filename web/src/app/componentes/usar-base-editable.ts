"use client";

// Lo que comparten los formularios que editan algo que vive en la estación (consignas,
// ajustes de la instalación): una «base» (lo que la estación tiene guardado), los «valores»
// del formulario (texto a medio editar) y la marca del último resultado ya visto.
//
// - Tras aplicar un cambio, lo confirmado por la estación pasa a ser la base.
// - Si lo de la estación cambia por otro lado y no hay nada a medio editar, el formulario
//   se pone al día.
//
// Se hace en el render, sin efectos (el patrón de React para derivar estado de props).
// `ponerAlDia` es la lógica pura, sin React, para los tests.

import { useState } from "react";

export interface EstadoEditable<T, V> {
  base: T;
  valores: V;
  /** `marca` del último resultado ya aplicado. */
  marcaVista: number | null;
  /** JSON de lo último que llegó del servidor. */
  actualVisto: string;
}

/** Resultado de la acción que guarda: su `marca` y, si salió bien, lo que confirmó la estación. */
export interface Confirmacion<T> {
  marca: number;
  ok: boolean;
  valor?: T | null;
}

export interface OpcionesEditable<T, V> {
  valoresDe: (t: T) => V;
  iguales: (a: V, b: V) => boolean;
}

export function estadoInicial<T, V>(actual: T, { valoresDe }: Pick<OpcionesEditable<T, V>, "valoresDe">): EstadoEditable<T, V> {
  return { base: actual, valores: valoresDe(actual), marcaVista: null, actualVisto: JSON.stringify(actual) };
}

/**
 * El estado tras ver `actual` (lo que dice ahora el servidor) y `confirmacion` (el último
 * resultado de guardar). Devuelve el mismo objeto si no cambia nada.
 */
export function ponerAlDia<T, V>(
  estado: EstadoEditable<T, V>,
  actual: T,
  confirmacion: Confirmacion<T> | null,
  { valoresDe, iguales }: OpcionesEditable<T, V>,
): { estado: EstadoEditable<T, V>; confirmado: boolean } {
  let e = estado;
  let confirmado = false;
  if (confirmacion && confirmacion.marca !== e.marcaVista) {
    e = { ...e, marcaVista: confirmacion.marca };
    if (confirmacion.ok && confirmacion.valor) {
      e = { ...e, base: confirmacion.valor, valores: valoresDe(confirmacion.valor) };
      confirmado = true;
    }
  }
  const json = JSON.stringify(actual);
  if (json !== e.actualVisto) {
    const modificado = !iguales(e.valores, valoresDe(e.base));
    e = { ...e, actualVisto: json };
    if (!modificado && json !== JSON.stringify(e.base)) {
      e = { ...e, base: actual, valores: valoresDe(actual) };
    }
  }
  return { estado: e, confirmado };
}

/**
 * Base, valores y si hay cambios sin guardar. `alConfirmar` se llama (en el render) cuando
 * la estación confirma un cambio, para limpiar lo que dependa del formulario.
 */
export function useBaseEditable<T, V>(
  actual: T,
  confirmacion: Confirmacion<T> | null,
  opciones: OpcionesEditable<T, V> & { alConfirmar?: () => void },
) {
  const [guardado, setEstado] = useState(() => estadoInicial(actual, opciones));
  const { estado, confirmado } = ponerAlDia(guardado, actual, confirmacion, opciones);
  if (estado !== guardado) {
    setEstado(estado);
    if (confirmado) opciones.alConfirmar?.();
  }
  const valoresBase = opciones.valoresDe(estado.base);
  return {
    base: estado.base,
    valores: estado.valores,
    valoresBase,
    modificado: !opciones.iguales(estado.valores, valoresBase),
    setValores: (cambio: V | ((v: V) => V)) =>
      setEstado((e) => ({
        ...e,
        valores: typeof cambio === "function" ? (cambio as (v: V) => V)(e.valores) : cambio,
      })),
  };
}
