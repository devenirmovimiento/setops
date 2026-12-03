// Prueba de una salida tal como la define docs/api.md («/api/prueba»). La autoridad es el
// firmware (lib/setops_core/src/prueba.h y api.cpp); esta copia la usan el simulador y la
// web para no enviar lo que la estación va a rechazar. Si cambia un límite, cambia en los
// tres sitios a la vez.

import { IDS_ACTUADOR, type DetalleError, type IdActuador, type SalidaActuador } from "./tipos";

/** Segundos encendido que admite una prueba, sumando sus repeticiones. */
export const PRUEBA_MAXIMA_VENTILADOR_S = 10;
export const PRUEBA_MAXIMA_OTROS_S = 5;
/** Veces que se enciende en una prueba, con `PRUEBA_APAGADO_S` apagado entre dos. */
export const PRUEBA_REPETICIONES_MAXIMAS = 3;
export const PRUEBA_APAGADO_S = 1;
/** Espera entre el final de una prueba y la siguiente del mismo actuador. */
export const PRUEBA_ESPERA_S = 60;

export function pruebaMaxima_s(actuador: IdActuador): number {
  return actuador === "ventilador" ? PRUEBA_MAXIMA_VENTILADOR_S : PRUEBA_MAXIMA_OTROS_S;
}

/** Lo que dura una prueba entera, con los tramos apagados entre repeticiones. */
export function duracionTotal_s(duracion_s: number, repeticiones: number): number {
  return duracion_s * repeticiones + PRUEBA_APAGADO_S * (repeticiones - 1);
}

/** Las dos pruebas que ofrece el panel para cada salida. */
export const PRUEBAS_DEL_PANEL = {
  encender: { duracion_s: 5, repeticiones: 1, texto: "Encender 5 s" },
  parpadear: { duracion_s: 1, repeticiones: 3, texto: "Parpadear 3 veces" },
} as const;
export type PruebaDelPanel = keyof typeof PRUEBAS_DEL_PANEL;

export interface PeticionPrueba {
  actuador: IdActuador;
  duracion_s: number;
  repeticiones: number;
}

export type ResultadoPrueba = ({ ok: true } & PeticionPrueba) | { ok: false; detalles: DetalleError[] };

function esActuador(v: unknown): v is IdActuador {
  return typeof v === "string" && (IDS_ACTUADOR as readonly string[]).includes(v);
}

/**
 * Valida el cuerpo de `POST /api/prueba`: `actuador` y `duracion_s` obligatorios,
 * `repeticiones` opcional (1 si falta) y ningún otro campo. Mismos motivos que el firmware.
 */
export function validarPrueba(cuerpo: unknown): ResultadoPrueba {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const { actuador, duracion_s, repeticiones = 1, ...resto } = cuerpo as Record<string, unknown>;
  for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });

  const actuadorOk = esActuador(actuador);
  if (!("actuador" in cuerpo)) {
    detalles.push({ campo: "actuador", motivo: "falta" });
  } else if (!actuadorOk) {
    detalles.push({ campo: "actuador", motivo: `debe ser ${IDS_ACTUADOR.slice(0, -1).join(", ")} o ${IDS_ACTUADOR.at(-1)}` });
  }

  const entero = (campo: string, v: unknown, minimo: number, maximo: number): boolean => {
    if (typeof v !== "number" || !Number.isInteger(v)) {
      detalles.push({ campo, motivo: "debe ser un número entero" });
      return false;
    }
    if (v < minimo || v > maximo) {
      detalles.push({ campo, motivo: `debe estar entre ${minimo} y ${maximo}` });
      return false;
    }
    return true;
  };
  const repeticionesOk = entero("repeticiones", repeticiones, 1, PRUEBA_REPETICIONES_MAXIMAS);
  // Sin saber el actuador, el rango más ancho.
  const maximo_s = actuadorOk ? pruebaMaxima_s(actuador) : PRUEBA_MAXIMA_VENTILADOR_S;
  let duracionOk = false;
  if (!("duracion_s" in cuerpo)) detalles.push({ campo: "duracion_s", motivo: "falta" });
  else duracionOk = entero("duracion_s", duracion_s, 1, maximo_s);

  if (actuadorOk && duracionOk && repeticionesOk && (duracion_s as number) * (repeticiones as number) > maximo_s) {
    detalles.push({ campo: "repeticiones", motivo: `duracion_s por repeticiones no puede pasar de ${maximo_s}` });
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return {
    ok: true,
    actuador: actuador as IdActuador,
    duracion_s: duracion_s as number,
    repeticiones: repeticiones as number,
  };
}

/** El nivel que tendrá el pin con la salida encendida o apagada, según su polaridad. */
export function nivelDe(salida: Pick<SalidaActuador, "activo_bajo">, encendido: boolean): "alto" | "bajo" {
  return encendido !== salida.activo_bajo ? "alto" : "bajo";
}
