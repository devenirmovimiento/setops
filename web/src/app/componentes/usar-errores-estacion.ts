"use client";

// Los errores con los que la estación rechaza un cambio (un 422 con `detalles`), puestos en su
// campo del formulario mientras ese campo siga con lo que se envió: en cuanto la persona lo
// cambia, el error de la estación ya no le corresponde y se quita (la validación de la web
// sigue a lo suyo). El resumen de debajo del botón sigue listándolos todos.
//
// Se hace en el render, sin efectos, como usar-base-editable.ts: al llegar un resultado nuevo
// se guarda una foto de los valores con los que se envió.

import { useState } from "react";

/** Lo que hace falta del resultado de la acción: su marca y sus errores por campo. */
export interface ResultadoConErrores {
  ok: boolean;
  marca: number;
  errores: { campo: string; mensaje: string }[];
}

/**
 * Los errores de la estación por campo, vigentes mientras el valor del campo no cambie.
 * `valores` va por el nombre del campo, igual que el `campo` de los errores.
 */
export function erroresVigentes(
  resultado: ResultadoConErrores | null | undefined,
  foto: Readonly<Record<string, unknown>> | null,
  valores: Readonly<Record<string, unknown>>,
): Map<string, string[]> {
  const porCampo = new Map<string, string[]>();
  if (!resultado || resultado.ok || !foto) return porCampo;
  for (const e of resultado.errores) {
    if (!e.campo || !(e.campo in foto)) continue;
    if (valores[e.campo] !== foto[e.campo]) continue;
    porCampo.set(e.campo, [...(porCampo.get(e.campo) ?? []), e.mensaje]);
  }
  return porCampo;
}

export function useErroresEstacion(
  resultado: ResultadoConErrores | null | undefined,
  valores: Readonly<Record<string, unknown>>,
): Map<string, string[]> {
  const [foto, setFoto] = useState<{ marca: number; valores: Readonly<Record<string, unknown>> } | null>(null);
  const marca = resultado && !resultado.ok ? resultado.marca : null;
  if (marca !== null && foto?.marca !== marca) setFoto({ marca, valores });
  // En el render en que llega el resultado, la foto aún no está guardada: son estos valores.
  const vigente = marca === null ? null : foto?.marca === marca ? foto.valores : valores;
  return erroresVigentes(resultado, vigente, valores);
}
