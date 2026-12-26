// El riego del suelo tal como lo define docs/api.md («Riego»): el grupo `riego` de
// `/api/funciones` y de `/api/estado` y `POST /api/riego/desbloquear` (capacidad `riego`,
// firmware 0.37.0). La autoridad es el firmware (lib/setops_core/src/riego.cpp); esta copia la usan
// el simulador y la web, para no enviar lo que la estación va a rechazar.
//
// Los topes son los aprobados por el usuario el 2026-12-23, fijos también en el firmware: 120 s por
// dosis, 10 min de pausa como poco y 20 min de bomba al día como mucho. No se amplían.

import { duracion } from "../duracion";
import { IDS_SONDAS_SUELO, esSondaSuelo } from "./suelo";
import type { CausaRiego, DetalleError, EstadoRiego, ParamRiego } from "./tipos";

export const MODOS_RIEGO = ["apagado", "humedad", "horario"] as const satisfies readonly ParamRiego["modo"][];
export const RIEGO_HORAS_MAXIMAS = 4;
/** Un riego por horario empieza dentro de estos minutos desde su hora, o se salta. */
export const RIEGO_VENTANA_HORA_MIN = 10;
/** Riegos seguidos sin que suba la humedad que lo bloquean, y los puntos que tiene que subir. */
export const RIEGOS_SIN_SUBIDA = 2;
export const SUBIDA_MINIMA_SUELO_PCT = 3;
const DIA_S = 86_400;
const MINUTOS = 1440;

export const RIEGO_DE_FABRICA: ParamRiego = {
  modo: "apagado",
  sonda: "suelo_1",
  umbral_pct: 30,
  dosis_s: 30,
  pausa_s: 1800,
  max_dia_s: 600,
  horas_min: [],
};

/** Rango de los campos numéricos. Los máximos de la dosis y del día y el mínimo de la pausa son salvaguardas. */
export const RANGOS_RIEGO = {
  umbral_pct: [5, 80],
  dosis_s: [1, 120],
  pausa_s: [600, 86_400],
  max_dia_s: [10, 1200],
} as const satisfies Partial<Record<keyof ParamRiego, readonly [number, number]>>;
type CampoNumerico = keyof typeof RANGOS_RIEGO;
const CAMPOS_NUMERICOS = Object.keys(RANGOS_RIEGO) as CampoNumerico[];

export const MOTIVO_HORAS = `debe ser una lista de hasta ${RIEGO_HORAS_MAXIMAS} minutos del día (0 a 1439)`;
export const MOTIVO_MAX_DIA = "no puede ser menor que dosis_s";
export const MOTIVO_SIN_HORAS = "el riego por horario necesita al menos una hora";
export const MOTIVO_SEPARACION = "entre dos horas tiene que pasar al menos pausa_s";

function mod(n: number): number {
  return ((n % MINUTOS) + MINUTOS) % MINUTOS;
}

/** Los minutos entre dos horas del horario, la que menos; un día con una o ninguna. */
export function separacionHoras_min(horas: readonly number[]): number {
  let menor = MINUTOS;
  horas.forEach((a, i) => horas.forEach((b, j) => {
    if (i !== j) menor = Math.min(menor, mod(b - a));
  }));
  return menor;
}

/** Rangos y reglas de conjunto (`validar_funciones`). Los campos van con su ruta, `riego.…`. */
export function validarRiego(r: ParamRiego): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const campo of CAMPOS_NUMERICOS) {
    const [minimo, maximo] = RANGOS_RIEGO[campo];
    if (!Number.isInteger(r[campo]) || r[campo] < minimo || r[campo] > maximo) {
      errores.push({ campo: `riego.${campo}`, motivo: `debe estar entre ${minimo} y ${maximo}` });
    }
  }
  if (errores.length > 0) return errores;
  if (r.max_dia_s < r.dosis_s) errores.push({ campo: "riego.max_dia_s", motivo: MOTIVO_MAX_DIA });
  if (r.modo === "horario" && r.horas_min.length === 0) errores.push({ campo: "riego.horas_min", motivo: MOTIVO_SIN_HORAS });
  if (r.horas_min.length > 1 && separacionHoras_min(r.horas_min) * 60 < r.pausa_s) {
    errores.push({ campo: "riego.horas_min", motivo: MOTIVO_SEPARACION });
  }
  return errores;
}

/** Aplica sobre `riego` los campos de un `PUT` (`combinar_funciones`); devuelve lo que no vale. */
export function aplicarRiego(riego: ParamRiego, datos: Record<string, unknown>): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const [campo, valor] of Object.entries(datos)) {
    const no = (motivo: string) => errores.push({ campo: `riego.${campo}`, motivo });
    if (campo === "modo") {
      const modo = MODOS_RIEGO.find((m) => m === valor);
      if (modo) riego.modo = modo;
      else no("debe ser apagado, humedad u horario");
    } else if (campo === "sonda") {
      if (typeof valor === "string" && esSondaSuelo(valor)) riego.sonda = valor;
      else no("debe ser suelo_1 o suelo_2");
    } else if (campo === "horas_min") {
      const vale =
        Array.isArray(valor) &&
        valor.length <= RIEGO_HORAS_MAXIMAS &&
        valor.every((m) => typeof m === "number" && Number.isInteger(m) && m >= 0 && m < MINUTOS);
      if (vale) riego.horas_min = [...(valor as number[])].sort((a, b) => a - b);
      else no(MOTIVO_HORAS);
    } else if (Object.hasOwn(RANGOS_RIEGO, campo)) {
      const [minimo, maximo] = RANGOS_RIEGO[campo as CampoNumerico];
      if (typeof valor !== "number" || !Number.isInteger(valor)) no("debe ser un número entero");
      else if (valor < minimo || valor > maximo) no(`debe estar entre ${minimo} y ${maximo}`);
      else riego[campo as CampoNumerico] = valor;
    } else {
      no("campo desconocido");
    }
  }
  return errores;
}

/** Lo que mira el riego en cada ciclo (`EntradasRiego`). */
export interface EntradasRiego {
  ahora_s: number;
  /** Segundos UTC, día local (desde 1970) y minuto del día; `null` sin hora. */
  hora: { utc_s: number; dia: number; minuto: number } | null;
  /** Ni pausa, ni fuera de servicio, ni prueba, ni la guarda de tiempo en pausa de seguridad. */
  permiso: boolean;
  sinAgua: boolean;
  bandejaConAgua: boolean;
  /** Lo que mide la sonda elegida, o `null` si falla, no está o está sin calibrar. */
  humedad_pct: number | null;
  param: ParamRiego;
}

/** Lo que sobrevive a un reinicio (la clave `riego` de la NVS). */
export interface RiegoGuardado {
  causa: CausaRiego | null;
  hubo: boolean;
  fin_utc_s: number;
  segundos: number;
  dia: number;
  sinSubida: number;
  referencia: { sonda: ParamRiego["sonda"]; pct: number } | null;
}

/** Copia de `BombaRiego` (riego.cpp), para el simulador. */
export class BombaRiego {
  causa: CausaRiego | null = null;
  bloqueadaDesde_s = 0;
  regando = false;
  sinSubida = 0;
  private inicio_s = 0;
  private dosis_s = 0;
  private pruebaDesde_s: number | null = null;
  private hubo = false;
  private fin_s = 0;
  private fin_utc_s = 0;
  private desdeArranque = false;
  private segundos = 0;
  private dia = 0;
  private ventanaDesde_s = 0;
  private referencia: RiegoGuardado["referencia"] = null;

  restaurar(g: RiegoGuardado, ahora_s: number): void {
    this.causa = g.causa;
    this.bloqueadaDesde_s = this.fin_s = this.ventanaDesde_s = ahora_s;
    this.regando = false;
    this.pruebaDesde_s = null;
    this.hubo = this.desdeArranque = g.hubo;
    this.fin_utc_s = g.fin_utc_s;
    this.segundos = g.segundos;
    this.dia = g.dia;
    this.sinSubida = g.sinSubida;
    this.referencia = g.referencia;
  }

  guardado(): RiegoGuardado {
    const segundos = this.segundos + (this.regando ? this.dosis_s : 0);
    return {
      causa: this.causa,
      hubo: this.hubo,
      fin_utc_s: this.fin_utc_s,
      segundos,
      dia: segundos > 0 ? this.dia : 0,
      sinSubida: this.sinSubida,
      referencia: this.referencia,
    };
  }

  private contarDia(e: EntradasRiego): void {
    let nuevo = false;
    if (e.hora && this.dia === 0) {
      this.dia = e.hora.dia;
    } else if (e.hora && e.hora.dia > this.dia) {
      this.dia = e.hora.dia;
      nuevo = true;
    } else if ((!e.hora || e.hora.dia < this.dia) && e.ahora_s - this.ventanaDesde_s >= DIA_S) {
      this.dia = e.hora?.dia ?? 0;
      nuevo = true;
    }
    if (!nuevo) return;
    this.segundos = 0;
    this.ventanaDesde_s = e.ahora_s;
  }

  private situarUltimo(e: EntradasRiego): void {
    if (!this.desdeArranque || !e.hora || this.fin_utc_s <= 0 || e.hora.utc_s < this.fin_utc_s) return;
    const hace = e.hora.utc_s - this.fin_utc_s;
    this.desdeArranque = false;
    this.fin_s = e.ahora_s - hace;
    if (hace >= e.param.pausa_s) this.referencia = null;
  }

  private evaluar(e: EntradasRiego): void {
    if (!this.referencia || this.causa) return;
    if (e.param.sonda !== this.referencia.sonda) {
      this.referencia = null;
      return;
    }
    if (e.humedad_pct === null) return;
    if (e.humedad_pct - this.referencia.pct >= SUBIDA_MINIMA_SUELO_PCT) {
      this.referencia = null;
      this.sinSubida = 0;
    } else if (!this.regando && this.espera_s(e.ahora_s, e.param) === 0) {
      this.referencia = null;
      if (++this.sinSubida >= RIEGOS_SIN_SUBIDA) {
        this.causa = "sin_efecto";
        this.bloqueadaDesde_s = e.ahora_s;
      }
    }
  }

  private toca(e: EntradasRiego): boolean {
    if (e.param.modo === "humedad") return e.humedad_pct !== null && e.humedad_pct < e.param.umbral_pct;
    return e.param.modo === "horario" && e.hora !== null && e.param.horas_min.some((h) => mod(e.hora!.minuto - h) < RIEGO_VENTANA_HORA_MIN);
  }

  private terminar(e: EntradasRiego, completa: boolean): void {
    this.segundos += e.ahora_s - this.inicio_s;
    this.regando = false;
    this.fin_s = e.ahora_s;
    if (e.hora) this.fin_utc_s = e.hora.utc_s;
    if (!completa) this.referencia = null;
  }

  /** Un ciclo: si quiere la bomba encendida (la guarda de tiempo puede negarlo). */
  actualizar(e: EntradasRiego): boolean {
    this.contarDia(e);
    this.situarUltimo(e);
    this.evaluar(e);
    if (this.causa) {
      if (this.regando) this.terminar(e, false);
      return false;
    }
    const puede =
      e.permiso && !e.sinAgua && !e.bandejaConAgua && e.param.modo !== "apagado" && (e.param.modo !== "humedad" || e.humedad_pct !== null);
    if (this.regando) {
      if (e.ahora_s - this.inicio_s >= Math.min(this.dosis_s, e.param.dosis_s)) {
        this.terminar(e, true);
        return false;
      }
      if (!puede || this.segundosHoy(e.ahora_s) >= e.param.max_dia_s) {
        this.terminar(e, false);
        return false;
      }
      return true;
    }
    if (!puede || !this.toca(e) || this.espera_s(e.ahora_s, e.param) > 0 || this.topeAlcanzado(e.param, e.ahora_s)) return false;
    this.regando = this.hubo = true;
    this.inicio_s = e.ahora_s;
    this.dosis_s = e.param.dosis_s;
    this.desdeArranque = false;
    this.fin_utc_s = e.hora ? e.hora.utc_s + this.dosis_s : 0;
    this.referencia =
      e.humedad_pct !== null && e.humedad_pct + SUBIDA_MINIMA_SUELO_PCT <= 100 ? { sonda: e.param.sonda, pct: e.humedad_pct } : null;
    return true;
  }

  /** La guarda de tiempo la cortó regando. */
  cortada(e: EntradasRiego): void {
    if (this.regando) this.terminar(e, false);
  }

  admitePrueba(e: EntradasRiego): boolean {
    return !this.causa && !e.sinAgua && !e.bandejaConAgua && this.segundosHoy(e.ahora_s) < e.param.max_dia_s;
  }

  /** Lo encendido en una prueba de salida suma al tope del día. */
  anotarPrueba(encendida: boolean, ahora_s: number): void {
    if (encendida) {
      this.pruebaDesde_s ??= ahora_s;
    } else if (this.pruebaDesde_s !== null) {
      this.segundos += Math.max(1, ahora_s - this.pruebaDesde_s);
      this.pruebaDesde_s = null;
    }
  }

  /** Una persona quita el bloqueo: ni la pausa ni lo gastado hoy se ponen a cero. */
  desbloquear(): void {
    this.causa = null;
    this.sinSubida = 0;
    this.referencia = null;
  }

  /** Por qué está apagada, sin contar paradas, pruebas ni la guarda de tiempo. */
  motivoApagada(e: EntradasRiego): string {
    if (this.causa) return "sin_efecto";
    if (e.bandejaConAgua) return "bandeja_con_agua";
    if (e.sinAgua) return "sin_agua";
    if (e.param.modo === "apagado") return "sin_regular";
    if (e.param.modo === "humedad" && e.humedad_pct === null) return "fallo_sensor";
    if (e.param.modo === "horario" && !e.hora) return "sin_hora";
    if (this.topeAlcanzado(e.param, e.ahora_s)) return "tope_diario";
    if (this.toca(e)) return "reposo";
    return e.param.modo === "horario" ? "fuera_de_horario" : "en_consigna";
  }

  segundosHoy(ahora_s: number): number {
    return (
      this.segundos + (this.regando ? ahora_s - this.inicio_s : 0) + (this.pruebaDesde_s === null ? 0 : ahora_s - this.pruebaDesde_s)
    );
  }

  /** Ya no cabe otra dosis en el tope del día. */
  topeAlcanzado(p: ParamRiego, ahora_s: number): boolean {
    return !this.regando && this.segundosHoy(ahora_s) + p.dosis_s > p.max_dia_s;
  }

  espera_s(ahora_s: number, p: ParamRiego): number {
    return !this.hubo || this.regando ? 0 : Math.max(0, p.pausa_s - (ahora_s - this.fin_s));
  }

  ultimoHace_s(ahora_s: number): number | null {
    if (!this.hubo || this.desdeArranque) return null;
    return this.regando ? 0 : ahora_s - this.fin_s;
  }

  /** El grupo `riego` de `/api/estado` y la respuesta de `POST /api/riego/desbloquear`. */
  json(ahora_s: number, p: ParamRiego): EstadoRiego {
    return {
      estado: this.causa ? "bloqueado" : this.regando ? "regando" : "reposo",
      modo: p.modo,
      causa: this.causa,
      regando_s: this.regando ? ahora_s - this.inicio_s : 0,
      segundos_hoy: this.segundosHoy(ahora_s),
      max_dia_s: p.max_dia_s,
      tope_diario: p.modo !== "apagado" && this.topeAlcanzado(p, ahora_s),
      espera_s: this.causa ? 0 : this.espera_s(ahora_s, p),
      ultimo_hace_s: this.ultimoHace_s(ahora_s),
      riegos_sin_subida: this.sinSubida,
    };
  }
}

/** Por qué está bloqueado, para la persona; una causa que la web no conoce, tal cual. */
export function textoCausaRiego(causa: string | null | undefined): string {
  switch (causa) {
    case "sin_efecto":
      return "ha regado dos veces seguidas sin que suba la humedad del suelo";
    case "ilegible":
      return "la placa no entiende lo que tenía guardado del riego y, ante la duda, no riega";
    default:
      return causa ? `causa «${causa}»` : "no dice la causa";
  }
}

/** Qué hace ahora el riego, en una frase: bloqueado, regando, en espera o sin sitio hoy, con lo de hoy y el último. */
export function textoEstadoRiego(r: EstadoRiego): string {
  const hoy = `${duracion(r.segundos_hoy)} de bomba hoy, de ${duracion(r.max_dia_s)}`;
  const ultimo = r.ultimo_hace_s === null ? "" : ` · último riego hace ${duracion(r.ultimo_hace_s)}`;
  if (r.estado === "bloqueado") return `Bloqueado: ${textoCausaRiego(r.causa)}.`;
  if (r.estado === "regando") return `Regando desde hace ${duracion(r.regando_s)} · ${hoy}.`;
  if (r.modo === "apagado") return `Apagado · ${hoy}${ultimo}.`;
  if (r.tope_diario) return `Tope diario alcanzado: no riega hasta mañana · ${hoy}${ultimo}.`;
  return `En reposo${r.espera_s > 0 ? `, ${duracion(r.espera_s)} de pausa antes de poder volver a regar` : ""} · ${hoy}${ultimo}.`;
}

/** Qué hay que mirar antes de quitar el bloqueo, según la causa. */
export function revisarAntesDeDesbloquear(causa: string | null | undefined): string {
  return causa === "sin_efecto"
    ? "Mira que la bomba tiene agua, que el tubo no está suelto ni atascado y que la sonda está clavada en la maceta que se riega."
    : "Mira cómo está la tierra, y que no hay agua en la bandeja ni fuera de la maceta.";
}

/** «suelo_1» como lo dice la web: «la sonda 1». */
export function textoSondaRiego(sonda: ParamRiego["sonda"]): string {
  return `la sonda ${IDS_SONDAS_SUELO.indexOf(sonda) + 1}`;
}
