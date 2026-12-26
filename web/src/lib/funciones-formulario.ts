// Los formularios de «Luz, aire y bomba» de la subsección «Configuración» de una estación
// (`PUT /api/funciones`): el horario de la luz en hh:mm con su brillo, su rampa y su corte por
// temperatura, la recirculación (cada cuántos minutos y cuántos segundos), la bomba de rellenado
// (tiempo máximo, pausa en minutos y llenados al día) y la potencia de cada ventilador añadido. Lógica pura, sin React: la usan los formularios, la acción de servidor y los tests.
//
// Solo se manda lo que la persona ha tocado respecto a lo que vio (como las consignas): un
// valor que no se ha tocado no se reescribe, aunque no se pueda escribir exacto en el
// formulario (una pausa de 90 s en minutos).

import { VENTILADOR_POTENCIA_MAXIMA_PCT, VENTILADOR_POTENCIA_MINIMA_PCT, VENTILADOR_POTENCIA_PASO_PCT } from "./api-estacion/ajustes";
import {
  HISTERESIS_CORTE_LUZ_C,
  LUZ_TRAMO_MAXIMO_MIN,
  RANGOS_FUNCIONES,
  RANGOS_LUZ_REGULABLE,
  duracionLuzMin,
  leerHoraMinuto,
  textoMinuto,
  tieneLuzRegulable,
  validarFunciones,
} from "./api-estacion/funciones";
import { nombreSalida, type DetalleError, type FuncionesEstacion, type FuncionesParciales, type GrupoFunciones } from "./api-estacion/tipos";
import { duracion } from "./duracion";

/** Un formulario por grupo; `potencias`, solo con la capacidad `potencia_propia`. */
export type GrupoFuncion = GrupoFunciones | "potencias";
export const GRUPOS_FUNCION: readonly GrupoFuncion[] = ["luz", "recirculacion", "rellenado", "potencias"];

export interface ValoresLuz {
  encender: string;
  apagar: string;
  /** Los tres siguientes, solo con la capacidad `luz_regulable`. */
  brillo?: string;
  rampa?: string;
  corte?: string;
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
  /** Por el id de cada ventilador añadido. */
  potencias: Record<string, string>;
}

function minutos(s: number): string {
  const m = s / 60;
  return Number.isInteger(m) ? String(m) : m.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

/** Los valores del formulario de cada grupo, en texto, desde lo que tiene la estación. */
export function valoresFuncionesDe(f: FuncionesEstacion): ValoresFunciones {
  return {
    luz: {
      encender: textoMinuto(f.luz.encender_min),
      apagar: textoMinuto(f.luz.apagar_min),
      ...(tieneLuzRegulable(f)
        ? { brillo: String(f.luz.brillo_pct), rampa: String(f.luz.rampa_min), corte: String(f.luz.corte_c) }
        : {}),
    },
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
    potencias: Object.fromEntries(Object.entries(f.potencias ?? {}).map(([id, pct]) => [id, String(pct)])),
  };
}

/** Nombre para la persona de cada campo de la API. */
export const ETIQUETAS_FUNCIONES: Record<string, string> = {
  "luz.encender_min": "Enciende a las",
  "luz.apagar_min": "Apaga a las",
  "luz.brillo_pct": "Brillo",
  "luz.rampa_min": "Amanecer y atardecer",
  "luz.corte_c": "Se apaga por encima de",
  "recirculacion.periodo_s": "Cada",
  "recirculacion.duracion_s": "Durante",
  "recirculacion.con_niebla": "También mientras nebuliza",
  "rellenado.max_s": "Tiempo máximo de un llenado",
  "rellenado.pausa_s": "Pausa entre llenados",
  "rellenado.rellenados_dia_max": "Llenados al día",
};

/** El motivo de la estación (o de la validación espejo) dicho para la persona. */
export function mensajeDeDetalleFunciones(d: DetalleError): string {
  const etiqueta =
    ETIQUETAS_FUNCIONES[d.campo] ?? (d.campo.startsWith("potencias.") ? nombreSalida(d.campo.slice("potencias.".length)) : undefined);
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
    if (tieneLuzRegulable(vistos)) {
      for (const [k, campo] of [
        ["brillo", "brillo_pct"],
        ["rampa", "rampa_min"],
        ["corte", "corte_c"],
      ] as const) {
        if (typeof v[k] !== "string" || !tocado(k)) continue;
        const n = entero(v[k], `luz.${campo}`, errores);
        if (n !== null) cambio[campo] = n;
      }
    }
  } else if (grupo === "potencias") {
    for (const id of Object.keys(vistos.potencias ?? {})) {
      if (typeof v[id] !== "string" || !tocado(id)) continue;
      const n = entero(v[id], `potencias.${id}`, errores);
      if (n !== null) cambio[id] = n;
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
  if (grupo === "potencias") funciones.potencias = { ...funciones.potencias, ...(cambio as Record<string, number>) };
  else Object.assign(funciones[grupo], cambio);
  const invalidos = validarFunciones(funciones, maxVentilador_s).filter((d) => d.campo.startsWith(`${grupo}.`));
  if (invalidos.length > 0) return { ok: false, detalles: invalidos };
  return { ok: true, cambio: Object.keys(cambio).length > 0 ? ({ [grupo]: cambio } as FuncionesParciales) : {}, funciones };
}

/** «al 60 %, con 30 min de amanecer y atardecer»; `null` si la luz va siempre a tope y sin rampa. */
export function resumenBrillo(luz: FuncionesEstacion["luz"]): string | null {
  const partes = [
    ...(luz.brillo_pct !== undefined && luz.brillo_pct < 100 ? [`al ${luz.brillo_pct} %`] : []),
    ...(luz.rampa_min ? [`con ${duracion(luz.rampa_min * 60)} de amanecer y atardecer`] : []),
  ];
  return partes.length > 0 ? partes.join(", ") : null;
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
  duracion: `De ${RANGOS_FUNCIONES.recirculacion.duracion_s[0]} a ${RANGOS_FUNCIONES.recirculacion.duracion_s[1]} s, menos que el periodo y que el máximo del ventilador.`,
  max: `De ${RANGOS_FUNCIONES.rellenado.max_s[0]} a ${RANGOS_FUNCIONES.rellenado.max_s[1]} s.`,
  pausa: `De ${RANGOS_FUNCIONES.rellenado.pausa_s[0] / 60} a ${RANGOS_FUNCIONES.rellenado.pausa_s[1] / 60} min.`,
  brillo: `De ${RANGOS_LUZ_REGULABLE.brillo_pct[0]} a ${RANGOS_LUZ_REGULABLE.brillo_pct[1]} %. Solo en las luces reguladas por PWM; las demás van a tope.`,
  rampa: `De 0 (sin rampa) a ${RANGOS_LUZ_REGULABLE.rampa_min[1]} min, dentro del horario: sube al encender y baja antes de apagar.`,
  corte: `De ${RANGOS_LUZ_REGULABLE.corte_c[0]} a ${RANGOS_LUZ_REGULABLE.corte_c[1]} °C, que es el tope. Vuelve sola ${HISTERESIS_CORTE_LUZ_C} °C por debajo.`,
  potencia: `De ${VENTILADOR_POTENCIA_MINIMA_PCT} a ${VENTILADOR_POTENCIA_MAXIMA_PCT} %, de ${VENTILADOR_POTENCIA_PASO_PCT} en ${VENTILADOR_POTENCIA_PASO_PCT}.`,
  dia: `De ${RANGOS_FUNCIONES.rellenado.rellenados_dia_max[0]} a ${RANGOS_FUNCIONES.rellenado.rellenados_dia_max[1]}.`,
} as const;
