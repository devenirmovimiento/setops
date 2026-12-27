// Prueba de una salida tal como la define docs/api.md («/api/prueba»). La autoridad es el
// firmware (lib/setops_core/src/prueba.h y api.cpp); esta copia la usan el simulador y la
// web para no enviar lo que la estación va a rechazar. Si cambia un límite, cambia en los
// tres sitios a la vez.

import { RANGOS_CO2 } from "./co2";
import { pruebaMaximaFuncion_s } from "./composicion";
import { FRIO_REPOSO_COMPRESOR_S } from "./frio";
import { SECADO_REPOSO_COMPRESOR_S } from "./secado";
import { FUNCIONES_FIJAS, IDS_ACTUADOR, esIdFijo, type DetalleError, type FuncionSalida, type SalidaActuador } from "./tipos";

/** Segundos encendido que admite una prueba, sumando sus repeticiones. */
export const PRUEBA_MAXIMA_VENTILADOR_S = 10;
export const PRUEBA_MAXIMA_OTROS_S = 5;
/** Veces que se enciende en una prueba, con `PRUEBA_APAGADO_S` apagado entre dos. */
export const PRUEBA_REPETICIONES_MAXIMAS = 3;
export const PRUEBA_APAGADO_S = 1;
/** Espera entre el final de una prueba y la siguiente del mismo actuador. */
export const PRUEBA_ESPERA_S = 60;

/**
 * Segundos que admite una prueba de esa salida, por su función (`prueba_maxima_funcion_s`):
 * 10 lo que ventila o alumbra, 5 lo que calienta o moja, 2 la válvula de CO₂. La de las cuatro de siempre sale de
 * su id; la de una añadida hay que darla (`funcion`), y sin ella se toma la más corta. Una luz
 * declarada como que `calienta`, 5.
 */
export function pruebaMaxima_s(actuador: string, funcion?: FuncionSalida | null, calienta = false): number {
  const f = funcion ?? (esIdFijo(actuador) ? FUNCIONES_FIJAS[actuador] : null);
  return f === null ? PRUEBA_MAXIMA_OTROS_S : pruebaMaximaFuncion_s(f, calienta);
}

/** Una salida que se puede probar: su id y su función (las de `salidasDe`). */
export interface SalidaProbable {
  id: string;
  funcion: FuncionSalida | null;
  /** Una luz declarada en la composición como que calienta la caja. */
  calienta?: boolean;
}

/** Las cuatro de siempre, lo único que se puede probar sin la capacidad `salidas_extra`. */
export const SALIDAS_FIJAS_PROBABLES: readonly SalidaProbable[] = IDS_ACTUADOR.map((id) => ({ id, funcion: FUNCIONES_FIJAS[id] }));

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

/** Los segundos de «Encender» en el panel: 5 o, si la salida admite menos, los que admita. */
export function segundosDeEncender(actuador: string, funcion?: FuncionSalida | null): number {
  return Math.min(PRUEBAS_DEL_PANEL.encender.duracion_s, pruebaMaxima_s(actuador, funcion));
}

export interface PeticionPrueba {
  /** Una de las cuatro de siempre o, con la capacidad `salidas_extra`, una añadida. */
  actuador: string;
  duracion_s: number;
  repeticiones: number;
}

export type ResultadoPrueba = ({ ok: true } & PeticionPrueba) | { ok: false; detalles: DetalleError[] };

/**
 * Valida el cuerpo de `POST /api/prueba`: `actuador` y `duracion_s` obligatorios,
 * `repeticiones` opcional (1 si falta) y ningún otro campo. Mismos motivos que el firmware.
 * `salidas` son las que tiene la estación (por defecto, las cuatro de siempre); el máximo de
 * cada una sale de su función.
 */
export function validarPrueba(cuerpo: unknown, salidas: readonly SalidaProbable[] = SALIDAS_FIJAS_PROBABLES): ResultadoPrueba {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const { actuador, duracion_s, repeticiones = 1, ...resto } = cuerpo as Record<string, unknown>;
  for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });

  const salida = typeof actuador === "string" ? salidas.find((s) => s.id === actuador) : undefined;
  const actuadorOk = salida !== undefined;
  if (!("actuador" in cuerpo)) {
    detalles.push({ campo: "actuador", motivo: "falta" });
  } else if (!actuadorOk) {
    // Como el firmware: las de siempre, con las añadidas antes del calentador.
    const ids = ["atomizador_a", "atomizador_b", "ventilador", ...salidas.map((s) => s.id).filter((id) => !esIdFijo(id))];
    detalles.push({ campo: "actuador", motivo: `debe ser ${ids.join(", ")} o calentador` });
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
  const maximo_s = salida ? pruebaMaxima_s(salida.id, salida.funcion, salida.calienta) : PRUEBA_MAXIMA_VENTILADOR_S;
  let duracionOk = false;
  if (!("duracion_s" in cuerpo)) detalles.push({ campo: "duracion_s", motivo: "falta" });
  else duracionOk = entero("duracion_s", duracion_s, 1, maximo_s);

  if (salida?.funcion === "secado" && repeticionesOk && repeticiones !== 1) {
    detalles.push({
      campo: "repeticiones",
      motivo: `un deshumidificador se prueba de una sola vez: su compresor necesita ${SECADO_REPOSO_COMPRESOR_S} s apagado antes de volver a arrancar`,
    });
  } else if (salida?.funcion === "frio" && repeticionesOk && repeticiones !== 1) {
    detalles.push({
      campo: "repeticiones",
      motivo: `un aparato de frío se prueba de una sola vez: un compresor necesita ${FRIO_REPOSO_COMPRESOR_S} s apagado antes de volver a arrancar`,
    });
  } else if (salida?.funcion === "co2" && repeticionesOk && repeticiones !== 1) {
    detalles.push({
      campo: "repeticiones",
      motivo: `la válvula de CO₂ se prueba de una sola vez: entre dos aperturas pasan al menos ${RANGOS_CO2.pausa_s[0]} s`,
    });
  } else if (actuadorOk && duracionOk && repeticionesOk && (duracion_s as number) * (repeticiones as number) > maximo_s) {
    detalles.push({ campo: "repeticiones", motivo: `duracion_s por repeticiones no puede pasar de ${maximo_s}` });
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return {
    ok: true,
    actuador: actuador as string,
    duracion_s: duracion_s as number,
    repeticiones: repeticiones as number,
  };
}

/** El nivel que tendrá el pin con la salida encendida o apagada, según su polaridad. */
export function nivelDe(salida: Pick<SalidaActuador, "activo_bajo">, encendido: boolean): "alto" | "bajo" {
  return encendido !== salida.activo_bajo ? "alto" : "bajo";
}
