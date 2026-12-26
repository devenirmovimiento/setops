// Las acciones sobre varias cajas a la vez que se ofrecen en la barra de selección de
// «Estaciones», en la cabecera de una zona y en «Firmware de las cajas»: cuáles hay y el enlace
// a su confirmación (`/estaciones/lote`). Sin React y sin servidor: lo usa también el navegador.
// Quien las ejecuta es src/lib/lotes.ts.
//
// El modo manual y la prueba de salidas no están, a propósito (AGENTS.md, seguridad física):
// encender una salida a mano se hace caja a caja, mirándola. No se añaden aquí.

import type { ParametrosPagina } from "./tabla";
import { enlaceCon } from "./vista";

export const ACCIONES_LOTE = [
  { id: "perfil", texto: "Aplicar un perfil" },
  { id: "pausar", texto: "Pausa de mantenimiento" },
  { id: "reanudar", texto: "Quitar la pausa" },
  { id: "firmware", texto: "Actualizar el firmware" },
] as const;

export type AccionLote = (typeof ACCIONES_LOTE)[number]["id"];

export const RUTA_LOTE = "/estaciones/lote";

export function esAccionLote(v: unknown): v is AccionLote {
  return ACCIONES_LOTE.some((a) => a.id === v);
}

export function textoAccionLote(accion: AccionLote): string {
  return ACCIONES_LOTE.find((a) => a.id === accion)!.texto;
}

/** La confirmación de esa acción con esas cajas. */
export function hrefLote(accion: AccionLote, ids: readonly number[]): string {
  return enlaceCon(RUTA_LOTE, { accion, cajas: ids.join(",") });
}

/** Los ids de `?cajas=1,2` o de casillas repetidas (`cajas=1&cajas=2`), sin repetir y en su orden. */
export function leerCajas(valor: ParametrosPagina[string]): number[] {
  const partes = (Array.isArray(valor) ? valor : [valor ?? ""]).flatMap((v) => v.split(","));
  return [...new Set(partes.map((p) => p.trim()).filter((p) => /^\d{1,12}$/.test(p)).map(Number))];
}
