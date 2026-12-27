// El aparato de frío tal como lo define docs/api.md («Frío»): el grupo `frio` de `/api/funciones` y el
// `aparato` de su salida en `/api/composicion` (capacidad `frio`, firmware 0.40.0). La autoridad es el
// firmware (lib/setops_core/src/frio.h y control.cpp); esta copia la usan el simulador y la web, para
// no enviar lo que la estación va a rechazar.
//
// Enfría por encima de `temperatura.maxima_c` de las consignas y para una banda por debajo. Sin máximo
// de temperatura no enciende nunca.

import type { DetalleError, ParamFrio } from "./tipos";

/** Quién baja la temperatura: ventilar antes (de fábrica), solo enfriar o las dos cosas a la vez. */
export const ORDENES_FRIO = ["ventilar_primero", "solo_enfriar", "a_la_vez"] as const satisfies readonly ParamFrio["orden"][];

/** Qué aparato es: con compresor (de fábrica, y ante la duda) lleva los dos mínimos; `otro` (una Peltier), no. */
export const APARATOS_FRIO = ["compresor", "otro"] as const;
export type AparatoFrio = (typeof APARATOS_FRIO)[number];
export function esAparatoFrio(v: unknown): v is AparatoFrio {
  return (APARATOS_FRIO as readonly unknown[]).includes(v);
}

/** Lo que un compresor pasa apagado antes de volver a arrancar, siempre: también en una prueba y tras un reinicio. */
export const FRIO_REPOSO_COMPRESOR_S = 180;
/** Lo que sigue encendido una vez que lo arranca el lazo. Cede ante cualquier otra salvaguarda. */
export const FRIO_MINIMO_ENCENDIDO_S = 120;
/** Suelo fijo: a esta temperatura o por debajo no enfría, diga lo que diga la consigna; vuelve a poder al subir la histéresis. */
export const FRIO_SUELO_C = 8;
export const HISTERESIS_SUELO_FRIO_C = 0.5;

/** Lo de una placa que no lo ha cambiado nunca. */
export const FRIO_DE_FABRICA: ParamFrio = { orden: "ventilar_primero", max_s: 3600, pausa_s: 600 };

/** Rango de los campos numéricos: el máximo encendido y el mínimo de la pausa son salvaguardas. */
export const RANGOS_FRIO = {
  max_s: [300, 7200],
  pausa_s: [FRIO_REPOSO_COMPRESOR_S, 7200],
} as const satisfies Partial<Record<keyof ParamFrio, readonly [number, number]>>;
type CampoNumerico = keyof typeof RANGOS_FRIO;

export function esOrdenFrio(v: unknown): v is ParamFrio["orden"] {
  return (ORDENES_FRIO as readonly unknown[]).includes(v);
}

/** Los rangos (`validar_funciones`). Los campos van con su ruta, `frio.…`. */
export function validarFrio(s: ParamFrio): DetalleError[] {
  return (Object.entries(RANGOS_FRIO) as [CampoNumerico, readonly [number, number]][])
    .filter(([campo, [minimo, maximo]]) => !Number.isInteger(s[campo]) || s[campo] < minimo || s[campo] > maximo)
    .map(([campo, [minimo, maximo]]) => ({ campo: `frio.${campo}`, motivo: `debe estar entre ${minimo} y ${maximo}` }));
}

/** Aplica sobre `frio` los campos de un `PUT` (`combinar_funciones`); devuelve lo que no vale. */
export function aplicarFrio(frio: ParamFrio, datos: Record<string, unknown>): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const [campo, valor] of Object.entries(datos)) {
    const no = (motivo: string) => errores.push({ campo: `frio.${campo}`, motivo });
    if (campo === "orden") {
      if (esOrdenFrio(valor)) frio.orden = valor;
      else no("debe ser ventilar_primero, solo_enfriar o a_la_vez");
    } else if (Object.hasOwn(RANGOS_FRIO, campo)) {
      const [minimo, maximo] = RANGOS_FRIO[campo as CampoNumerico];
      if (typeof valor !== "number" || !Number.isInteger(valor)) no("debe ser un número entero");
      else if (valor < minimo || valor > maximo) no(`debe estar entre ${minimo} y ${maximo}`);
      else frio[campo as CampoNumerico] = valor;
    } else {
      no("campo desconocido");
    }
  }
  return errores;
}
