// El umbral de riego que puede llevar un perfil de cultivo (src/lib/perfiles.ts): por debajo de qué
// humedad del suelo riega la caja en esa fase (`riego.umbral_pct` de `PUT /api/funciones`). Sin él,
// el perfil no toca el riego. Un perfil nunca enciende el riego, ni le cambia el modo, la dosis, la
// pausa o el tope: eso es de cada caja. Lógica pura: la usan los formularios del navegador, el
// servidor y los tests; quien lo manda a la placa es src/lib/riego-caja.ts.

import { RANGOS_RIEGO } from "./api-estacion/riego";
import type { DetalleError } from "./api-estacion/tipos";
import { textoBrilloLuz } from "./brillo-luz";
import { textoFranjaAgua, type FranjaAgua } from "./franja-agua";
import { textoHorarioLuz, type HorarioLuz } from "./horario-luz";
import { textoLucesPerfil, type LucesPerfil } from "./luces-perfil";

/** El campo del umbral en los formularios de perfil y en los errores. */
export const CAMPO_UMBRAL_RIEGO = "riego_umbral_pct";

const [MINIMO, MAXIMO] = RANGOS_RIEGO.umbral_pct;

export const AYUDA_UMBRAL_RIEGO = `Vacío, no lo toca. De ${MINIMO} a ${MAXIMO} %. Solo cuenta en una caja que riega por la humedad del suelo: el perfil no enciende el riego.`;

export type LecturaUmbral = { ok: true; umbral: number | null } | { ok: false; detalles: DetalleError[] };

/** Comprueba un umbral con los límites de la placa; `null` o sin decir, no toca el riego. */
export function validarUmbralRiego(v: unknown): LecturaUmbral {
  if (v === null || v === undefined) return { ok: true, umbral: null };
  if (typeof v === "number" && Number.isInteger(v) && v >= MINIMO && v <= MAXIMO) return { ok: true, umbral: v };
  return { ok: false, detalles: [{ campo: CAMPO_UMBRAL_RIEGO, motivo: `debe ser un número entero de ${MINIMO} a ${MAXIMO}, o vacío` }] };
}

/** Lee el campo del formulario: vacío, no toca el riego. */
export function leerCampoUmbral(texto: string): LecturaUmbral {
  const limpio = texto.trim();
  return validarUmbralRiego(limpio === "" ? null : Number(limpio.replace(",", ".")));
}

/** «riego por debajo del 30 % de humedad del suelo». */
export function textoUmbralRiego(umbral: number): string {
  return `riego por debajo del ${umbral} % de humedad del suelo`;
}

/** Lo que puede llevar un perfil además de las consignas. */
export interface ExtrasPerfil {
  luz?: HorarioLuz | null;
  luz_brillo_pct?: number | null;
  luces?: LucesPerfil | null;
  riego_umbral_pct?: number | null;
  agua?: FranjaAgua | null;
}

/**
 * Lo que un perfil pone en la caja además de las consignas, en una línea: «luz 16 h (06:00–22:00) ·
 * riego por debajo del 30 % de humedad del suelo». Detrás, la franja del agua, que solo avisa.
 * Vacío si no lleva nada.
 */
export function extrasDePerfil(p: ExtrasPerfil | null | undefined): string {
  return [
    p?.luz ? textoHorarioLuz(p.luz) : "",
    p?.luz_brillo_pct != null ? textoBrilloLuz(p.luz_brillo_pct) : "",
    p?.luces ? textoLucesPerfil(p.luces) : "",
    p?.riego_umbral_pct != null ? textoUmbralRiego(p.riego_umbral_pct) : "",
    p?.agua ? textoFranjaAgua(p.agua) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * El nombre de un perfil en un desplegable, con sus horas de luz, su umbral de riego y su franja del agua
 * si los lleva. El brillo de cada luz no cabe: sale en su ficha y en la receta.
 */
export function nombreConExtras(p: { nombre: string } & ExtrasPerfil): string {
  return [p.nombre, extrasDePerfil({ ...p, luz_brillo_pct: null, luces: null })].filter(Boolean).join(" · ");
}
