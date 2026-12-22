// `PUT /api/clave` (docs/api.md, capacidad `cambiar_clave`, firmware 0.30.0): cambiar o quitar
// la contraseña de actualización de la caja con la actual. Aquí, lo que se comprueba antes de
// enviar nada (las mismas reglas que el firmware y su portal) y la forma de la respuesta. Sin
// dependencias de Node: lo usan el cliente, las acciones y los tests.

/** Contraseña de actualización: de 8 a 64 caracteres ASCII imprimibles, sin espacios ni tildes. */
export const CLAVE_VALIDA = /^[\x21-\x7e]{8,64}$/;

/** Lo que dice el formulario de las reglas, y lo que se responde si la nueva no las cumple. */
export const REGLAS_CLAVE = "De 8 a 64 caracteres, sin espacios ni tildes.";

/** Respuesta `200` de `PUT /api/clave`: lo que queda, nunca la contraseña. */
export interface RespuestaClave {
  /** La estación tiene contraseña de actualización después del cambio. */
  clave: boolean;
  /** Como `auth` de `/api/info`: `token` o `ninguna`. */
  auth: string;
  ota: { habilitado: boolean };
}

/** Los campos del formulario «Cambiar la contraseña». */
export type CampoClave = "actual" | "nueva" | "repetir";
export type ErroresClave = Partial<Record<CampoClave, string>>;

/** `true` si la contraseña cumple las reglas del firmware. */
export function claveValida(clave: string): boolean {
  return CLAVE_VALIDA.test(clave);
}

/**
 * Lo que se puede decir del formulario sin preguntar a la caja: la actual (si se escribe) y la
 * nueva cumplen las reglas, y la nueva está repetida igual. `actual` vacía vale: la web pone la
 * que tiene guardada (y si no tiene, lo dice quien llama).
 */
export function validarCambioClave(v: { actual: string; nueva: string; repetir: string }): ErroresClave {
  const errores: ErroresClave = {};
  // Una actual que no cumple las reglas no puede ser la de la caja: no se gasta un intento.
  if (v.actual && !claveValida(v.actual)) errores.actual = `Esa no puede ser la contraseña de la caja. ${REGLAS_CLAVE}`;
  if (!v.nueva) errores.nueva = "Escribe la contraseña nueva.";
  else if (!claveValida(v.nueva)) errores.nueva = `La contraseña nueva no vale. ${REGLAS_CLAVE}`;
  if (!errores.nueva && v.repetir !== v.nueva) errores.repetir = "No coincide con la contraseña nueva.";
  return errores;
}

/** Valida la respuesta de `PUT /api/clave`, o `null` si no tiene la forma esperada. */
export function leerRespuestaClave(v: unknown): RespuestaClave | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const ota = o.ota as Record<string, unknown> | null | undefined;
  if (typeof o.clave !== "boolean" || typeof o.auth !== "string") return null;
  if (typeof ota !== "object" || ota === null || typeof ota.habilitado !== "boolean") return null;
  return { clave: o.clave, auth: o.auth, ota: { habilitado: ota.habilitado } };
}
