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
  luzDeSalida,
  textoMinuto,
  tieneLuzRegulable,
  admiteLuzApagada,
  admiteRecirculacionContinua,
  combinarFunciones,
  validarFunciones,
} from "./api-estacion/funciones";
import { enMinuscula, nombreSalida, type DetalleError, type ProgramaLuz, type FuncionesEstacion, type FuncionesParciales, type GrupoFunciones } from "./api-estacion/tipos";
import { CO2_TECHO_PPM, RANGOS_CO2 } from "./api-estacion/co2";
import { RANGOS_FRIO, esOrdenFrio } from "./api-estacion/frio";
import { RANGOS_SECADO, esOrdenSecado } from "./api-estacion/secado";
import { MOTIVO_MAX_DIA, MOTIVO_SEPARACION, MOTIVO_SIN_HORAS, RANGOS_RIEGO, RIEGO_HORAS_MAXIMAS, RIEGO_VENTANA_HORA_MIN, textoSondaRiego } from "./api-estacion/riego";
import { duracion } from "./duracion";

/** Un formulario por grupo; `potencias`, solo con la capacidad `potencia_propia`, y `luces`, con `luz_por_canal`. */
export type GrupoFuncion = GrupoFunciones | "riego" | "secado" | "frio" | "co2" | "potencias" | "luces";
export const GRUPOS_FUNCION: readonly GrupoFuncion[] = ["luz", "recirculacion", "rellenado", "riego", "secado", "frio", "co2", "potencias", "luces"];

export interface ValoresLuz {
  encender: string;
  apagar: string;
  /** Los tres siguientes, solo con la capacidad `luz_regulable`. */
  brillo?: string;
  rampa?: string;
  corte?: string;
  /** Siempre apagada; solo con la capacidad `luz_apagada`. */
  apagada?: boolean;
}
/** Cómo va una luz en su formulario: con el horario común, con el suyo o siempre apagada. */
export const MODOS_PROGRAMA_LUZ = [
  { id: "comun", texto: "Con el horario común" },
  { id: "propia", texto: "Con su propio horario" },
  { id: "apagada", texto: "Siempre apagada" },
] as const;
export interface ValoresLuzPropia {
  modo: string;
  encender: string;
  apagar: string;
  brillo: string;
  rampa: string;
}
export interface ValoresRecirculacion {
  periodo_min: string;
  duracion_s: string;
  con_niebla: boolean;
  /** Siempre encendida; solo con la capacidad `recirculacion_continua`. */
  continua?: boolean;
}
export interface ValoresRellenado {
  max_s: string;
  pausa_min: string;
  dia_max: string;
}
export interface ValoresRiego {
  modo: string;
  sonda: string;
  umbral: string;
  dosis_s: string;
  pausa_min: string;
  dia_min: string;
  /** `hh:mm`; vacía, sin esa hora. */
  hora_1: string;
  hora_2: string;
  hora_3: string;
  hora_4: string;
}
export interface ValoresSecado {
  orden: string;
  max_min: string;
  pausa_min: string;
}
export type ValoresFrio = ValoresSecado;
export interface ValoresCo2 {
  pulso_s: string;
  pausa_min: string;
  dia_min: string;
  caudal: string;
}
export const CAMPOS_HORA_RIEGO = ["hora_1", "hora_2", "hora_3", "hora_4"] as const satisfies readonly (keyof ValoresRiego)[];
export interface ValoresFunciones {
  luz: ValoresLuz;
  recirculacion: ValoresRecirculacion;
  rellenado: ValoresRellenado;
  /** Vacío sin la capacidad `riego`. */
  riego: ValoresRiego;
  /** Vacío sin la capacidad `secado`. */
  secado: ValoresSecado;
  /** Vacío sin la capacidad `frio`. */
  frio: ValoresFrio;
  /** Vacío sin la capacidad `co2`. */
  co2: ValoresCo2;
  /** Por el id de cada ventilador añadido. */
  potencias: Record<string, string>;
  /** Por el id de cada luz. */
  luces: Record<string, ValoresLuzPropia>;
}

function minutos(s: number): string {
  const m = s / 60;
  return Number.isInteger(m) ? String(m) : m.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

function valoresRiegoDe(r: FuncionesEstacion["riego"]): ValoresRiego {
  const hora = (i: number) => (r?.horas_min[i] === undefined ? "" : textoMinuto(r.horas_min[i]));
  return {
    modo: r?.modo ?? "",
    sonda: r?.sonda ?? "",
    umbral: r ? String(r.umbral_pct) : "",
    dosis_s: r ? String(r.dosis_s) : "",
    pausa_min: r ? minutos(r.pausa_s) : "",
    dia_min: r ? minutos(r.max_dia_s) : "",
    hora_1: hora(0),
    hora_2: hora(1),
    hora_3: hora(2),
    hora_4: hora(3),
  };
}

/** Los valores del formulario de cada grupo, en texto, desde lo que tiene la estación. */
/** Los del deshumidificador y los del aparato de frío: los mismos tres campos. */
function valoresAparatoDe(p: FuncionesEstacion["secado"] | FuncionesEstacion["frio"]): ValoresSecado {
  return { orden: p?.orden ?? "", max_min: p ? minutos(p.max_s) : "", pausa_min: p ? minutos(p.pausa_s) : "" };
}

export function valoresFuncionesDe(f: FuncionesEstacion): ValoresFunciones {
  return {
    luz: {
      encender: textoMinuto(f.luz.encender_min),
      apagar: textoMinuto(f.luz.apagar_min),
      ...(tieneLuzRegulable(f)
        ? { brillo: String(f.luz.brillo_pct), rampa: String(f.luz.rampa_min), corte: String(f.luz.corte_c) }
        : {}),
      ...(admiteLuzApagada(f) ? { apagada: f.luz.apagada } : {}),
    },
    recirculacion: {
      periodo_min: minutos(f.recirculacion.periodo_s),
      duracion_s: String(f.recirculacion.duracion_s),
      con_niebla: f.recirculacion.con_niebla,
      ...(admiteRecirculacionContinua(f) ? { continua: f.recirculacion.continua } : {}),
    },
    rellenado: {
      max_s: String(f.rellenado.max_s),
      pausa_min: minutos(f.rellenado.pausa_s),
      dia_max: String(f.rellenado.rellenados_dia_max),
    },
    riego: valoresRiegoDe(f.riego),
    secado: valoresAparatoDe(f.secado),
    frio: valoresAparatoDe(f.frio),
    co2: {
      pulso_s: f.co2 ? String(f.co2.pulso_s) : "",
      pausa_min: f.co2 ? minutos(f.co2.pausa_s) : "",
      dia_min: f.co2 ? minutos(f.co2.max_dia_s) : "",
      caudal: f.co2 ? String(f.co2.caudal_l_h) : "",
    },
    potencias: Object.fromEntries(Object.entries(f.potencias ?? {}).map(([id, pct]) => [id, String(pct)])),
    // La que sigue la común enseña sus valores: de ahí parte si estrena los suyos.
    luces: Object.fromEntries(
      Object.entries(f.luces ?? {}).map(([id, propia]) => {
        const l = luzDeSalida(f, id);
        return [
          id,
          {
            modo: propia === null ? "comun" : propia.apagada ? "apagada" : "propia",
            encender: textoMinuto(l.encender_min),
            apagar: textoMinuto(l.apagar_min),
            brillo: String(l.brillo_pct ?? 100),
            rampa: String(l.rampa_min ?? 0),
          },
        ];
      }),
    ),
  };
}

/** Nombre para la persona de cada campo de la API. */
export const ETIQUETAS_FUNCIONES: Record<string, string> = {
  "luz.encender_min": "Enciende a las",
  "luz.apagar_min": "Apaga a las",
  "luz.brillo_pct": "Brillo",
  "luz.rampa_min": "Amanecer y atardecer",
  "luz.corte_c": "Se apaga por encima de",
  "luz.apagada": "Siempre apagada",
  "recirculacion.periodo_s": "Cada",
  "recirculacion.duracion_s": "Durante",
  "recirculacion.con_niebla": "También mientras nebuliza",
  "recirculacion.continua": "Siempre encendida",
  "rellenado.max_s": "Tiempo máximo de un llenado",
  "rellenado.pausa_s": "Pausa entre llenados",
  "rellenado.rellenados_dia_max": "Llenados al día",
  "riego.modo": "Cuándo riega",
  "riego.sonda": "Sonda",
  "riego.umbral_pct": "Riega por debajo de",
  "riego.dosis_s": "Dosis de cada riego",
  "riego.pausa_s": "Pausa entre riegos",
  "riego.max_dia_s": "Tope de bomba al día",
  "riego.horas_min": "Horas",
  "secado.orden": "Cómo baja la humedad",
  "secado.max_s": "Tiempo máximo seguido",
  "secado.pausa_s": "Pausa al agotarlo",
  "frio.orden": "Cómo baja la temperatura",
  "frio.max_s": "Tiempo máximo seguido",
  "frio.pausa_s": "Pausa al agotarlo",
  "co2.pulso_s": "Pulso de la válvula",
  "co2.pausa_s": "Pausa entre pulsos",
  "co2.max_dia_s": "Tope de válvula abierta al día",
  "co2.caudal_l_h": "Caudal del regulador",
};

/** El motivo de la estación (o de la validación espejo) dicho para la persona. */
export function mensajeDeDetalleFunciones(d: DetalleError): string {
  const deLuz = /^luces\.([^.]+)(?:\.(.+))?$/.exec(d.campo);
  if (deLuz) {
    const suya = deLuz[2] ? ETIQUETAS_FUNCIONES[`luz.${deLuz[2]}`] : undefined;
    return `${nombreSalida(deLuz[1])}${suya ? `, ${enMinuscula(suya)}` : ""}: ${d.motivo}`;
  }
  const etiqueta =
    ETIQUETAS_FUNCIONES[d.campo] ?? (d.campo.startsWith("potencias.") ? nombreSalida(d.campo.slice("potencias.".length)) : undefined);
  let motivo = d.motivo;
  const maxVentilador = /^no puede pasar de tiempos_maximos\.ventilador_s \((\d+)\)$/.exec(motivo);
  if (maxVentilador) {
    motivo = `no puede pasar del tiempo máximo encendido del ventilador (${duracion(Number(maxVentilador[1]))}), que se cambia en Consignas`;
  } else if (motivo === "debe ser menor que periodo_s") {
    motivo = "tiene que ser más corto que el periodo";
  } else if (motivo === MOTIVO_MAX_DIA) {
    motivo = "tiene que caber al menos una dosis";
  } else if (motivo === MOTIVO_SIN_HORAS) {
    motivo = "pon al menos una hora";
  } else if (motivo === MOTIVO_SEPARACION) {
    motivo = "entre dos horas tiene que pasar al menos la pausa entre riegos";
  } else if (motivo === "no puede ser menor que pulso_s") {
    motivo = "tiene que caber al menos un pulso";
  } else if (d.campo === "co2.pausa_s" || d.campo === "co2.max_dia_s" || d.campo === "riego.pausa_s" || d.campo === "riego.max_dia_s" || d.campo.startsWith("secado.") || d.campo.startsWith("frio.")) {
    // Los campos van en minutos y los límites de la placa, en segundos.
    const rango = /^debe estar entre (\d+) y (\d+)$/.exec(motivo);
    if (rango) motivo = `debe estar entre ${minutos(Number(rango[1]))} y ${minutos(Number(rango[2]))} min`;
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

/** Lo que cambia de la programación de cada luz: `null` la devuelve a la común; lo no tocado no va. */
function leerLuces(valores: ValoresFunciones["luces"], vistos: FuncionesEstacion, errores: DetalleError[]): NonNullable<FuncionesParciales["luces"]> {
  const base = valoresFuncionesDe(vistos).luces;
  const cambio: NonNullable<FuncionesParciales["luces"]> = {};
  for (const [id, b] of Object.entries(base)) {
    const v = valores[id];
    if (!v) continue;
    const estrena = b.modo === "comun";
    if (v.modo === "comun") {
      if (!estrena) cambio[id] = null;
      continue;
    }
    const suyo: Partial<ProgramaLuz> = {};
    if (v.modo !== "apagada" && v.modo !== "propia") {
      errores.push({ campo: `luces.${id}`, motivo: "elige cómo va" });
      continue;
    }
    if (estrena || v.modo !== b.modo) suyo.apagada = v.modo === "apagada";
    // Apagada del todo, el resto se queda como estaba.
    if (v.modo === "propia") {
      for (const [k, campo] of [
        ["encender", "encender_min"],
        ["apagar", "apagar_min"],
        ["brillo", "brillo_pct"],
        ["rampa", "rampa_min"],
      ] as const) {
        if (!estrena && v[k].trim() === b[k].trim()) continue;
        const ruta = `luces.${id}.${campo}`;
        if (k === "encender" || k === "apagar") {
          const m = leerHoraMinuto(v[k]);
          if (m === null) errores.push({ campo: ruta, motivo: "escribe una hora como 08:00" });
          else suyo[campo] = m;
        } else {
          const n = entero(v[k], ruta, errores);
          if (n !== null) suyo[campo] = n;
        }
      }
    }
    if (Object.keys(suyo).length > 0) cambio[id] = suyo;
  }
  return cambio;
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
  if (grupo === "luces") {
    const luces = leerLuces(valores as ValoresFunciones["luces"], vistos, errores);
    if (errores.length > 0) return { ok: false, detalles: errores };
    if (Object.keys(luces).length === 0) return { ok: true, cambio: {}, funciones: vistos };
    const r = combinarFunciones(vistos, { luces }, maxVentilador_s ?? Number.MAX_SAFE_INTEGER);
    return r.ok ? { ok: true, cambio: { luces }, funciones: r.funciones } : r;
  }
  const base = valoresFuncionesDe(vistos)[grupo] as unknown as Record<string, string | boolean>;
  const v = valores as unknown as Record<string, string | boolean>;
  const tocado = (k: string) => (typeof v[k] === "string" ? (v[k] as string).trim() !== (base[k] as string).trim() : v[k] !== base[k]);
  const cambio: Record<string, number | boolean | string | number[]> = {};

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
    if (admiteLuzApagada(vistos) && tocado("apagada")) cambio.apagada = v.apagada === true;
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
    if (admiteRecirculacionContinua(vistos) && tocado("continua")) cambio.continua = v.continua === true;
  } else if (grupo === "riego") {
    if (tocado("modo")) cambio.modo = v.modo;
    if (tocado("sonda")) cambio.sonda = v.sonda;
    for (const [k, campo, escala] of [
      ["umbral", "umbral_pct", 1],
      ["dosis_s", "dosis_s", 1],
      ["pausa_min", "pausa_s", 60],
      ["dia_min", "max_dia_s", 60],
    ] as const) {
      if (!tocado(k)) continue;
      const n = entero(String(v[k]), `riego.${campo}`, errores, escala);
      if (n !== null) cambio[campo] = n;
    }
    if (CAMPOS_HORA_RIEGO.some(tocado)) {
      const horas = CAMPOS_HORA_RIEGO.map((k) => String(v[k]).trim())
        .filter((t) => t !== "")
        .map(leerHoraMinuto)
        .filter((m) => m !== null);
      if (horas.length < CAMPOS_HORA_RIEGO.filter((k) => String(v[k]).trim() !== "").length) {
        errores.push({ campo: "riego.horas_min", motivo: "escribe cada hora como 08:00" });
      } else cambio.horas_min = horas.sort((a, b) => a - b);
    }
  } else if (grupo === "secado" || grupo === "frio") {
    if (tocado("orden")) {
      if (grupo === "secado" ? esOrdenSecado(v.orden) : esOrdenFrio(v.orden)) cambio.orden = v.orden;
      else errores.push({ campo: `${grupo}.orden`, motivo: "elige una de las tres" });
    }
    for (const [k, campo] of [
      ["max_min", "max_s"],
      ["pausa_min", "pausa_s"],
    ] as const) {
      if (!tocado(k)) continue;
      const s = entero(String(v[k]), `${grupo}.${campo}`, errores, 60);
      if (s !== null) cambio[campo] = s;
    }
  } else if (grupo === "co2") {
    for (const [k, campo, escala] of [
      ["pulso_s", "pulso_s", 1],
      ["pausa_min", "pausa_s", 60],
      ["dia_min", "max_dia_s", 60],
      ["caudal", "caudal_l_h", 1],
    ] as const) {
      if (!tocado(k)) continue;
      const n = entero(String(v[k]), `co2.${campo}`, errores, escala);
      if (n !== null) cambio[campo] = n;
    }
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
  else Object.assign(funciones[grupo] ?? {}, cambio);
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

/** «de 08:00 a 20:00 (12 h)», con el aviso si el tramo cruza la medianoche, o «siempre apagada». */
export function resumenLuz(luz: FuncionesEstacion["luz"]): string {
  if (luz.apagada) return "siempre apagada";
  const tramo = duracionLuzMin(luz);
  const cruza = luz.apagar_min < luz.encender_min ? ", cruzando la medianoche" : "";
  return `de ${textoMinuto(luz.encender_min)} a ${textoMinuto(luz.apagar_min)} (${duracion(tramo * 60)}${cruza})`;
}

/** «Luz azul de 06:00 a 22:00 (16 h), al 60 %; Luz roja con el horario común»: cómo va cada luz. */
export function resumenLuces(f: Pick<FuncionesEstacion, "luz" | "luces">): string {
  return Object.entries(f.luces ?? {})
    .map(([id, propia]) => `${nombreSalida(id)} ${propia ? [resumenLuz(propia), propia.apagada ? null : resumenBrillo(propia)].filter(Boolean).join(", ") : "con el horario común"}`)
    .join("; ");
}

/** «120 s cada 30 min y mientras nebuliza» o «siempre encendida». */
export function resumenRecirculacion(r: FuncionesEstacion["recirculacion"]): string {
  if (r.continua) return "siempre encendida";
  return `${r.duracion_s} s cada ${r.periodo_s / 60} min${r.con_niebla ? " y mientras nebuliza" : ""}`;
}

/** «30 s si la sonda 1 baja del 30 %», «30 s a las 08:00 y 20:00» o «apagado». */
export function resumenRiego(r: NonNullable<FuncionesEstacion["riego"]>): string {
  if (r.modo === "humedad") return `${r.dosis_s} s si ${textoSondaRiego(r.sonda)} baja del ${r.umbral_pct} %`;
  if (r.modo === "horario") {
    const horas = r.horas_min.map(textoMinuto);
    return `${r.dosis_s} s a las ${horas.length > 1 ? `${horas.slice(0, -1).join(", ")} y ${horas.at(-1)}` : horas[0]}`;
  }
  return "apagado";
}

/** Cada orden del deshumidificador, como lo elige la persona. */
export const TEXTO_ORDEN_SECADO: Record<NonNullable<FuncionesEstacion["secado"]>["orden"], string> = {
  ventilar_primero: "Primero ventilar, y secar si no baja",
  solo_secar: "Solo secar",
  a_la_vez: "Las dos cosas a la vez",
};

/** «primero ventilar, y secar si no baja; como mucho 1 h sin parar y después 10 min de pausa». */
export function resumenSecado(s: NonNullable<FuncionesEstacion["secado"]>): string {
  const orden = TEXTO_ORDEN_SECADO[s.orden];
  return `${orden.charAt(0).toLowerCase()}${orden.slice(1)}; como mucho ${duracion(s.max_s)} sin parar y después ${duracion(s.pausa_s)} de pausa`;
}

/** Cada orden del aparato de frío, como lo elige la persona. */
export const TEXTO_ORDEN_FRIO: Record<NonNullable<FuncionesEstacion["frio"]>["orden"], string> = {
  ventilar_primero: "Primero ventilar, y enfriar si no baja",
  solo_enfriar: "Solo enfriar",
  a_la_vez: "Las dos cosas a la vez",
};

/** «primero ventilar, y enfriar si no baja; como mucho 1 h sin parar y después 10 min de pausa». */
export function resumenFrio(f: NonNullable<FuncionesEstacion["frio"]>): string {
  const orden = TEXTO_ORDEN_FRIO[f.orden];
  return `${orden.charAt(0).toLowerCase()}${orden.slice(1)}; como mucho ${duracion(f.max_s)} sin parar y después ${duracion(f.pausa_s)} de pausa`;
}

/** «pulsos de 2 s con 3 min de pausa, 10 min al día como mucho». */
export function resumenCo2(p: NonNullable<FuncionesEstacion["co2"]>): string {
  return `pulsos de ${p.pulso_s} s con ${duracion(p.pausa_s)} de pausa, ${duracion(p.max_dia_s)} al día como mucho`;
}

/** Lo que se le dice a la persona de los límites de cada campo. */
export const AYUDAS_FUNCIONES = {
  luz: `Puede cruzar la medianoche (de 20:00 a 08:00). Encendida como mucho ${LUZ_TRAMO_MAXIMO_MIN / 60} h al día.`,
  periodo: `De ${RANGOS_FUNCIONES.recirculacion.periodo_s[0] / 60} a ${RANGOS_FUNCIONES.recirculacion.periodo_s[1] / 60} min.`,
  duracion: `De ${RANGOS_FUNCIONES.recirculacion.duracion_s[0]} a ${RANGOS_FUNCIONES.recirculacion.duracion_s[1]} s, menos que el periodo y que el máximo del ventilador.`,
  continua:
    "No para nunca, salvo en la pausa y fuera de servicio. Gasta y suena todo el día, y un aire que no para seca antes el sustrato: vigila el riego y, si el ventilador se regula, bájale la potencia.",
  max: `De ${RANGOS_FUNCIONES.rellenado.max_s[0]} a ${RANGOS_FUNCIONES.rellenado.max_s[1]} s.`,
  pausa: `De ${RANGOS_FUNCIONES.rellenado.pausa_s[0] / 60} a ${RANGOS_FUNCIONES.rellenado.pausa_s[1] / 60} min.`,
  brillo: `De ${RANGOS_LUZ_REGULABLE.brillo_pct[0]} a ${RANGOS_LUZ_REGULABLE.brillo_pct[1]} %. Solo en las luces reguladas por PWM; las demás van a tope.`,
  brillo_propio: `De ${RANGOS_LUZ_REGULABLE.brillo_pct[0]} a ${RANGOS_LUZ_REGULABLE.brillo_pct[1]} %.`,
  rampa: `De 0 (sin rampa) a ${RANGOS_LUZ_REGULABLE.rampa_min[1]} min, dentro del horario: sube al encender y baja antes de apagar.`,
  corte: `De ${RANGOS_LUZ_REGULABLE.corte_c[0]} a ${RANGOS_LUZ_REGULABLE.corte_c[1]} °C, que es el tope. Vuelve sola ${HISTERESIS_CORTE_LUZ_C} °C por debajo.`,
  potencia: `De ${VENTILADOR_POTENCIA_MINIMA_PCT} a ${VENTILADOR_POTENCIA_MAXIMA_PCT} %, de ${VENTILADOR_POTENCIA_PASO_PCT} en ${VENTILADOR_POTENCIA_PASO_PCT}.`,
  dia: `De ${RANGOS_FUNCIONES.rellenado.rellenados_dia_max[0]} a ${RANGOS_FUNCIONES.rellenado.rellenados_dia_max[1]}.`,
  secado_max: `De ${RANGOS_SECADO.max_s[0] / 60} a ${RANGOS_SECADO.max_s[1] / 60} min.`,
  secado_pausa: `De ${RANGOS_SECADO.pausa_s[0] / 60} min, lo que necesita un compresor, a ${RANGOS_SECADO.pausa_s[1] / 60}.`,
  frio_max: `De ${RANGOS_FRIO.max_s[0] / 60} a ${RANGOS_FRIO.max_s[1] / 60} min.`,
  frio_pausa: `De ${RANGOS_FRIO.pausa_s[0] / 60} min, lo que necesita un compresor, a ${RANGOS_FRIO.pausa_s[1] / 60}.`,
  co2_pulso: `De ${RANGOS_CO2.pulso_s[0]} a ${RANGOS_CO2.pulso_s[1]} s, el tope fijo de la placa. Un litro de gas son unas 1000 ppm por m³: en una caja pequeña empieza por poco, que un pulso no la lleve cerca de ${CO2_TECHO_PPM} ppm.`,
  co2_pausa: `De ${RANGOS_CO2.pausa_s[0] / 60} min, que es el mínimo fijo de la placa, a ${RANGOS_CO2.pausa_s[1] / 60}: lo que tarda el sensor en notarlo.`,
  co2_dia: `Hasta ${RANGOS_CO2.max_dia_s[1] / 60} min, el tope fijo de la placa. Al llegar, no se abre hasta el día siguiente.`,
  co2_caudal: `Lo que marca el caudalímetro, hasta ${RANGOS_CO2.caudal_l_h[1]}. Solo sirve para estimar el gas gastado; 0, sin estimar.`,
  riego_umbral: `De ${RANGOS_RIEGO.umbral_pct[0]} a ${RANGOS_RIEGO.umbral_pct[1]} % de la calibración de la sonda.`,
  riego_dosis: `De ${RANGOS_RIEGO.dosis_s[0]} a ${RANGOS_RIEGO.dosis_s[1]} s: ${RANGOS_RIEGO.dosis_s[1]} s es el tope fijo de la placa.`,
  riego_pausa: `De ${RANGOS_RIEGO.pausa_s[0] / 60} min, que es el mínimo fijo de la placa, a ${RANGOS_RIEGO.pausa_s[1] / 60} (un día).`,
  riego_dia: `Hasta ${RANGOS_RIEGO.max_dia_s[1] / 60} min, el tope fijo de la placa. Al llegar, no riega hasta el día siguiente.`,
  riego_horas: `Hasta ${RIEGO_HORAS_MAXIMAS}, en hora local de la web. Si a su hora no puede, lo intenta ${RIEGO_VENTANA_HORA_MIN} min y se la salta.`,
} as const;
