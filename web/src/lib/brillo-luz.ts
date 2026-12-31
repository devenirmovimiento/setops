// El brillo de la luz común que puede llevar un perfil de cultivo (src/lib/perfiles.ts): el
// `luz.brillo_pct` de `PUT /api/funciones`, el de todas las luces de la caja que no van por su
// cuenta (las que sí, por su color, en src/lib/luces-perfil.ts). Sin él, el perfil no toca el brillo
// que tenga la caja. Solo cuenta con la capacidad `luz_regulable`: en las demás no se hace ni se dice
// nada. Lógica pura: la usan los formularios del navegador, el servidor y los tests; quien lo manda a
// la placa es src/lib/luz-caja.ts.

import { RANGOS_LUZ_REGULABLE } from "./api-estacion/funciones";
import type { DetalleError } from "./api-estacion/tipos";
import type { HorarioLuz } from "./horario-luz";

/** El campo en los formularios de perfil y en los errores (el mismo que en la placa). */
export const CAMPO_BRILLO_LUZ = "luz.brillo_pct";

const [MINIMO, MAXIMO] = RANGOS_LUZ_REGULABLE.brillo_pct;

export const AYUDA_BRILLO_LUZ = `Vacío, no lo toca. De ${MINIMO} a ${MAXIMO} %. Solo cuenta en una luz que se regule y no lleve su propio brillo.`;

export type LecturaBrillo = { ok: true; brillo: number | null } | { ok: false; detalles: DetalleError[] };

/** Comprueba el brillo con los límites de la placa. Con la luz del perfil siempre apagada no hay brillo que valga. */
export function validarBrilloLuz(v: unknown, luz: HorarioLuz | null): LecturaBrillo {
  if (v === null || v === undefined || luz === "apagada") return { ok: true, brillo: null };
  if (typeof v === "number" && Number.isInteger(v) && v >= MINIMO && v <= MAXIMO) return { ok: true, brillo: v };
  return { ok: false, detalles: [{ campo: CAMPO_BRILLO_LUZ, motivo: `debe ser un número entero de ${MINIMO} a ${MAXIMO}, o vacío` }] };
}

/** Lee el campo del formulario: vacío, no toca el brillo. */
export function leerCampoBrillo(texto: string, luz: HorarioLuz | null): LecturaBrillo {
  const limpio = texto.trim();
  return validarBrilloLuz(limpio === "" ? null : Number(limpio.replace(",", ".")), luz);
}

/** «luz al 60 % de brillo». */
export function textoBrilloLuz(brillo: number): string {
  return `luz al ${brillo} % de brillo`;
}
