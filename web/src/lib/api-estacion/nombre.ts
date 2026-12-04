// Nombre de la estación tal como lo define docs/api.md («/api/nombre»). La autoridad es
// el firmware (lib/setops_core/src/nombre.cpp y api.cpp); esta copia la usan el simulador
// y la web para no enviar lo que la estación va a rechazar. Mismo criterio que el portal
// de la placa: se quitan los espacios de los extremos, se pasan a minúsculas las letras
// A-Z y lo que queda tiene que ser de 1 a 24 caracteres [a-z0-9-] sin guion en los
// extremos.

import { esNombreValido } from "./direccion";
import type { DetalleError } from "./tipos";

export const LONGITUD_MAXIMA_NOMBRE = 24;

/** Motivo de `detalles` cuando el nombre no vale: el mismo texto que el firmware. */
export const MOTIVO_NOMBRE_INVALIDO =
  "de 1 a 24 letras minúsculas, números o guiones, sin guion al principio ni al final";

/**
 * Como `normalizar_nombre()` del firmware: quita espacios, tabuladores y saltos de línea
 * de los extremos y pasa a minúsculas solo A-Z (una «Ñ» sigue siendo «Ñ» y no vale).
 */
export function normalizarNombre(nombre: string): string {
  return nombre.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "").replace(/[A-Z]/g, (c) => c.toLowerCase());
}

export type ResultadoNombre = { ok: true; nombre: string } | { ok: false; detalles: DetalleError[] };

/**
 * Valida el cuerpo de `PUT /api/nombre`: `nombre` obligatorio, texto y válido tras
 * normalizarlo, y ningún otro campo. Mismos motivos que el firmware.
 */
export function validarCuerpoNombre(cuerpo: unknown): ResultadoNombre {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const { nombre, ...resto } = cuerpo as Record<string, unknown>;
  for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });
  let normalizado = "";
  if (!("nombre" in cuerpo)) {
    detalles.push({ campo: "nombre", motivo: "falta" });
  } else if (typeof nombre !== "string") {
    detalles.push({ campo: "nombre", motivo: "debe ser un texto" });
  } else {
    normalizado = normalizarNombre(nombre);
    if (!esNombreValido(normalizado)) detalles.push({ campo: "nombre", motivo: MOTIVO_NOMBRE_INVALIDO });
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, nombre: normalizado };
}

/**
 * Lo que escribe la persona en el panel, ya normalizado, o por qué no vale (para
 * mostrarlo junto al campo).
 */
export function validarNombre(entrada: string): { ok: true; nombre: string } | { ok: false; mensaje: string } {
  const nombre = normalizarNombre(entrada);
  if (nombre === "") return { ok: false, mensaje: "Escribe un nombre." };
  if (nombre.length > LONGITUD_MAXIMA_NOMBRE) {
    return { ok: false, mensaje: `Como mucho ${LONGITUD_MAXIMA_NOMBRE} caracteres (tiene ${nombre.length}).` };
  }
  if (nombre.startsWith("-") || nombre.endsWith("-")) {
    return { ok: false, mensaje: "No puede empezar ni terminar por guion." };
  }
  if (!esNombreValido(nombre)) {
    return {
      ok: false,
      mensaje: "Solo letras minúsculas sin tilde (a-z), números y guiones: nada de espacios, eñes, puntos ni guiones bajos.",
    };
  }
  return { ok: true, nombre };
}

/**
 * Aviso de que `cuantas` estaciones más dadas de alta se llaman igual, o `undefined` si
 * ninguna. Se permite (la web las distingue por su MAC), pero confunde.
 */
export function avisoNombreRepetido(nombre: string, cuantas: number): string | undefined {
  if (cuantas <= 0) return undefined;
  const quien =
    cuantas === 1 ? "Otra estación dada de alta también se llama" : `Otras ${cuantas} estaciones dadas de alta también se llaman`;
  return (
    `${quien} «${nombre}». Se permite, porque la web distingue las estaciones por su MAC, pero en las listas ` +
    `y en la red (setops-${nombre}.local) se confunden.`
  );
}
