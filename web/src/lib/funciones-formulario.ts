// Los formularios de «Luz, aire y bomba» de la subsección «Configuración» de una estación
// (`PUT /api/funciones`): el horario de la luz en hh:mm, la recirculación (cada cuántos minutos
// y cuántos segundos) y la bomba de rellenado (tiempo máximo, pausa en minutos y llenados al
// día). Lógica pura, sin React: la usan los formularios, la acción de servidor y los tests.
//
// Solo se manda lo que la persona ha tocado respecto a lo que vio (como las consignas): un
// valor que no se ha tocado no se reescribe, aunque no se pueda escribir exacto en el
// formulario (una pausa de 90 s en minutos).

import {
  LUZ_TRAMO_MAXIMO_MIN,
  RANGOS_FUNCIONES,
  duracionLuzMin,
  leerHoraMinuto,
  textoMinuto,
  validarFunciones,
} from "./api-estacion/funciones";
import type { DetalleError, FuncionesEstacion, FuncionesParciales } from "./api-estacion/tipos";
import { duracion } from "./duracion";

export type GrupoFuncion = keyof FuncionesEstacion;
export const GRUPOS_FUNCION: readonly GrupoFuncion[] = ["luz", "recirculacion", "rellenado"];

export interface ValoresLuz {
  encender: string;
  apagar: string;
}
export interface ValoresRecirculacion {
  periodo_min: string;
  duracion_s: string;
  con_niebla: boolean;
}
export interface ValoresRellenado {
  max_s: string;
  pausa_min: string;
  dia_max: string;
}
export interface ValoresFunciones {
  luz: ValoresLuz;
  recirculacion: ValoresRecirculacion;
  rellenado: ValoresRellenado;
}

function minutos(s: number): string {
  const m = s / 60;
  return Number.isInteger(m) ? String(m) : m.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

/** Los valores del formulario de cada grupo, en texto, desde lo que tiene la estación. */
export function valoresFuncionesDe(f: FuncionesEstacion): ValoresFunciones {
  return {
    luz: { encender: textoMinuto(f.luz.encender_min), apagar: textoMinuto(f.luz.apagar_min) },
    recirculacion: {
      periodo_min: minutos(f.recirculacion.periodo_s),
      duracion_s: String(f.recirculacion.duracion_s),
      con_niebla: f.recirculacion.con_niebla,
    },
    rellenado: {
      max_s: String(f.rellenado.max_s),
      pausa_min: minutos(f.rellenado.pausa_s),
      dia_max: String(f.rellenado.rellenados_dia_max),
    },
  };
}

/** Nombre para la persona de cada campo de la API. */
export const ETIQUETAS_FUNCIONES: Record<string, string> = {
  "luz.encender_min": "Enciende a las",
  "luz.apagar_min": "Apaga a las",
  "recirculacion.periodo_s": "Cada",
  "recirculacion.duracion_s": "Durante",
  "recirculacion.con_niebla": "También mientras nebuliza",
  "rellenado.max_s": "Tiempo máximo de un llenado",
  "rellenado.pausa_s": "Pausa entre llenados",
  "rellenado.rellenados_dia_max": "Llenados al día",
};

/** El motivo de la estación (o de la validación espejo) dicho para la persona. */
export function mensajeDeDetalleFunciones(d: DetalleError): string {
  const etiqueta = ETIQUETAS_FUNCIONES[d.campo];
  let motivo = d.motivo;
  const maxVentilador = /^no puede pasar de tiempos_maximos\.ventilador_s \((\d+)\)$/.exec(motivo);
  if (maxVentilador) {
    motivo = `no puede pasar del tiempo máximo encendido del ventilador (${duracion(Number(maxVentilador[1]))}), que se cambia en Consignas`;
  } else if (motivo === "debe ser menor que periodo_s") {
    motivo = "tiene que ser más corto que el periodo";
  }
  return etiqueta ? `${etiqueta}: ${motivo}` : `${d.campo}: ${motivo}`;
}

export type LecturaGrupo =
  | { ok: true; cambio: FuncionesParciales; funciones: FuncionesEstacion }
  | { ok: false; detalles: DetalleError[] };

function entero(texto: string, campo: string, errores: DetalleError[], escala = 1): number | null {
  const limpio = texto.trim().replace(",", ".");
  const n = Number(limpio);
  if (limpio === "" || !Number.isFinite(n)) {
    errores.push({ campo, motivo: "escribe un número" });
    return null;
  }
  const v = Math.round(n * escala * 1000) / 1000;
  if (!Number.isInteger(v)) {
    errores.push({ campo, motivo: escala === 1 ? "debe ser un número entero" : "debe ser un número entero de segundos" });
    return null;
  }
  return v;
}

/**
 * Lee lo escrito en el formulario de un grupo frente a lo que la persona vio (`vistos`, los de
 * la estación al cargar) y devuelve lo que cambia y cómo quedarían todos, validado como la
 * estación (`maxVentilador_s`: `tiempos_maximos.ventilador_s` de las consignas, si se sabe). Lo
 * que no se ha tocado no se manda.
 */
export function leerGrupoFunciones(
  grupo: GrupoFuncion,
  valores: ValoresFunciones[GrupoFuncion],
  vistos: FuncionesEstacion,
  maxVentilador_s?: number | null,
): LecturaGrupo {
  const errores: DetalleError[] = [];
  const base = valoresFuncionesDe(vistos)[grupo] as unknown as Record<string, string | boolean>;
  const v = valores as unknown as Record<string, string | boolean>;
  const tocado = (k: string) => (typeof v[k] === "string" ? (v[k] as string).trim() !== (base[k] as string).trim() : v[k] !== base[k]);
  const cambio: Record<string, number | boolean> = {};

  if (grupo === "luz") {
    for (const [k, campo] of [
      ["encender", "encender_min"],
      ["apagar", "apagar_min"],
    ] as const) {
      if (!tocado(k)) continue;
      const m = leerHoraMinuto(String(v[k]));
      if (m === null) errores.push({ campo: `luz.${campo}`, motivo: "escribe una hora como 08:00" });
      else cambio[campo] = m;
    }
  } else if (grupo === "recirculacion") {
    if (tocado("periodo_min")) {
      const s = entero(String(v.periodo_min), "recirculacion.periodo_s", errores, 60);
      if (s !== null) cambio.periodo_s = s;
    }
    if (tocado("duracion_s")) {
      const s = entero(String(v.duracion_s), "recirculacion.duracion_s", errores);
      if (s !== null) cambio.duracion_s = s;
    }
    if (tocado("con_niebla")) cambio.con_niebla = v.con_niebla === true;
  } else {
    if (tocado("max_s")) {
      const s = entero(String(v.max_s), "rellenado.max_s", errores);
      if (s !== null) cambio.max_s = s;
    }
    if (tocado("pausa_min")) {
      const s = entero(String(v.pausa_min), "rellenado.pausa_s", errores, 60);
      if (s !== null) cambio.pausa_s = s;
    }
    if (tocado("dia_max")) {
      const s = entero(String(v.dia_max), "rellenado.rellenados_dia_max", errores);
      if (s !== null) cambio.rellenados_dia_max = s;
    }
  }
  if (errores.length > 0) return { ok: false, detalles: errores };

  const funciones: FuncionesEstacion = structuredClone(vistos);
  Object.assign(funciones[grupo], cambio);
  const invalidos = validarFunciones(funciones, maxVentilador_s).filter((d) => d.campo.startsWith(`${grupo}.`));
  if (invalidos.length > 0) return { ok: false, detalles: invalidos };
  return { ok: true, cambio: Object.keys(cambio).length > 0 ? ({ [grupo]: cambio } as FuncionesParciales) : {}, funciones };
}

/** «de 08:00 a 20:00 (12 h)», con el aviso si el tramo cruza la medianoche. */
export function resumenLuz(luz: FuncionesEstacion["luz"]): string {
  const tramo = duracionLuzMin(luz);
  const cruza = luz.apagar_min < luz.encender_min ? ", cruzando la medianoche" : "";
  return `de ${textoMinuto(luz.encender_min)} a ${textoMinuto(luz.apagar_min)} (${duracion(tramo * 60)}${cruza})`;
}

/** Lo que se le dice a la persona de los límites de cada campo. */
export const AYUDAS_FUNCIONES = {
  luz: `Puede cruzar la medianoche (de 20:00 a 08:00). Encendida como mucho ${LUZ_TRAMO_MAXIMO_MIN / 60} h al día.`,
  periodo: `De ${RANGOS_FUNCIONES.recirculacion.periodo_s[0] / 60} a ${RANGOS_FUNCIONES.recirculacion.periodo_s[1] / 60} min.`,
  duracion: `De ${RANGOS_FUNCIONES.recirculacion.duracion_s[0]} a ${RANGOS_FUNCIONES.recirculacion.duracion_s[1]} s, menos que el periodo y no más que el tiempo máximo del ventilador.`,
  max: `De ${RANGOS_FUNCIONES.rellenado.max_s[0]} a ${RANGOS_FUNCIONES.rellenado.max_s[1]} s.`,
  pausa: `De ${RANGOS_FUNCIONES.rellenado.pausa_s[0] / 60} a ${RANGOS_FUNCIONES.rellenado.pausa_s[1] / 60} min.`,
  dia: `De ${RANGOS_FUNCIONES.rellenado.rellenados_dia_max[0]} a ${RANGOS_FUNCIONES.rellenado.rellenados_dia_max[1]}.`,
} as const;
