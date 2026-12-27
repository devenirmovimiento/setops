// El deshumidificador tal como lo define docs/api.md («Secado»): el grupo `secado` de
// `/api/funciones` (capacidad `secado`, firmware 0.39.0). La autoridad es el firmware
// (lib/setops_core/src/secado.h y control.cpp); esta copia la usan el simulador y la web, para no
// enviar lo que la estación va a rechazar.
//
// Seca por encima de `humedad.maxima_pct` de las consignas y para una banda por debajo. Sin máximo
// de humedad no enciende nunca.

import type { DetalleError, ParamSecado } from "./tipos";

/** Quién baja la humedad: ventilar antes (de fábrica), solo secar o las dos cosas a la vez. */
export const ORDENES_SECADO = ["ventilar_primero", "solo_secar", "a_la_vez"] as const satisfies readonly ParamSecado["orden"][];

/** Lo que el compresor pasa apagado antes de volver a arrancar, siempre: también en una prueba y tras un reinicio. */
export const SECADO_REPOSO_COMPRESOR_S = 180;

/** Lo de una placa que no lo ha cambiado nunca. */
export const SECADO_DE_FABRICA: ParamSecado = { orden: "ventilar_primero", max_s: 3600, pausa_s: 600 };

/** Rango de los campos numéricos: el máximo encendido y el mínimo de la pausa son salvaguardas. */
export const RANGOS_SECADO = {
  max_s: [300, 7200],
  pausa_s: [SECADO_REPOSO_COMPRESOR_S, 7200],
} as const satisfies Partial<Record<keyof ParamSecado, readonly [number, number]>>;
type CampoNumerico = keyof typeof RANGOS_SECADO;

export function esOrdenSecado(v: unknown): v is ParamSecado["orden"] {
  return (ORDENES_SECADO as readonly unknown[]).includes(v);
}

/** Los rangos (`validar_funciones`). Los campos van con su ruta, `secado.…`. */
export function validarSecado(s: ParamSecado): DetalleError[] {
  return (Object.entries(RANGOS_SECADO) as [CampoNumerico, readonly [number, number]][])
    .filter(([campo, [minimo, maximo]]) => !Number.isInteger(s[campo]) || s[campo] < minimo || s[campo] > maximo)
    .map(([campo, [minimo, maximo]]) => ({ campo: `secado.${campo}`, motivo: `debe estar entre ${minimo} y ${maximo}` }));
}

/** Aplica sobre `secado` los campos de un `PUT` (`combinar_funciones`); devuelve lo que no vale. */
export function aplicarSecado(secado: ParamSecado, datos: Record<string, unknown>): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const [campo, valor] of Object.entries(datos)) {
    const no = (motivo: string) => errores.push({ campo: `secado.${campo}`, motivo });
    if (campo === "orden") {
      if (esOrdenSecado(valor)) secado.orden = valor;
      else no("debe ser ventilar_primero, solo_secar o a_la_vez");
    } else if (Object.hasOwn(RANGOS_SECADO, campo)) {
      const [minimo, maximo] = RANGOS_SECADO[campo as CampoNumerico];
      if (typeof valor !== "number" || !Number.isInteger(valor)) no("debe ser un número entero");
      else if (valor < minimo || valor > maximo) no(`debe estar entre ${minimo} y ${maximo}`);
      else secado[campo as CampoNumerico] = valor;
    } else {
      no("campo desconocido");
    }
  }
  return errores;
}
