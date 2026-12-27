// El enriquecimiento de CO₂ tal como lo define docs/api.md («CO₂ para plantas»): el grupo `co2` de
// `/api/funciones` y de `/api/estado`, `co2.minimo_ppm` de las consignas y `POST /api/co2/desbloquear`
// (capacidad `co2`, firmware 0.41.0). La autoridad es el firmware (lib/setops_core/src/co2.h); esta
// copia la usan el simulador y la web, para no enviar lo que la estación va a rechazar.
//
// El CO₂ es un gas asfixiante y el sensor mide la caja, no la habitación. Los límites son los
// aprobados por el usuario el 2026-12-23, fijos también en el firmware: no se amplían.

import { duracion } from "../duracion";
import type { CausaCo2, DetalleError, EstadoCo2, ParamCo2 } from "./tipos";

/** Entre qué valores se configura el CO₂ mínimo, y lo que tiene que quedar por debajo del máximo. */
export const CO2_MINIMO_PPM = [600, 1200] as const;
export const CO2_MARGEN_PPM = 200;
/** Por encima, la válvula no abre nunca y la extracción ventila. */
export const CO2_TECHO_PPM = 1500;
/** CO₂ en la caja desde el que se avisa («ventila la habitación»), y al que deja de avisarse. */
export const CO2_PELIGRO_PPM = 2000;
export const CO2_PELIGRO_VUELTA_PPM = 1900;
/** Por debajo no es una medida creíble. */
export const CO2_DUDOSO_PPM = 200;
/** Lo que admite una prueba de la válvula. */
export const PRUEBA_MAXIMA_CO2_S = 2;
/** Pulsos seguidos sin que suba el CO₂ que la bloquean, y lo que tiene que subir. */
export const CO2_PULSOS_SIN_SUBIDA = 5;
export const CO2_SUBIDA_MINIMA_PPM = 50;
const DIA_S = 86_400;

export const CO2_DE_FABRICA: ParamCo2 = { pulso_s: 2, pausa_s: 180, max_dia_s: 600, caudal_l_h: 0 };

/** Rango de cada campo. El máximo del pulso y del día y el mínimo de la pausa son salvaguardas. */
export const RANGOS_CO2 = {
  pulso_s: [1, 10],
  pausa_s: [120, 3600],
  max_dia_s: [10, 1800],
  caudal_l_h: [0, 3000],
} as const satisfies Record<keyof ParamCo2, readonly [number, number]>;
const CAMPOS = Object.keys(RANGOS_CO2) as (keyof ParamCo2)[];

/** Rangos y reglas de conjunto (`validar_funciones`). Los campos van con su ruta, `co2.…`. */
export function validarCo2(p: ParamCo2): DetalleError[] {
  const errores = CAMPOS.filter((c) => !Number.isInteger(p[c]) || p[c] < RANGOS_CO2[c][0] || p[c] > RANGOS_CO2[c][1]).map((c) => ({
    campo: `co2.${c}`,
    motivo: `debe estar entre ${RANGOS_CO2[c][0]} y ${RANGOS_CO2[c][1]}`,
  }));
  if (errores.length === 0 && p.max_dia_s < p.pulso_s) errores.push({ campo: "co2.max_dia_s", motivo: "no puede ser menor que pulso_s" });
  return errores;
}

/** Aplica sobre `param` los campos de un `PUT` (`combinar_funciones`); devuelve lo que no vale. */
export function aplicarCo2(param: ParamCo2, datos: Record<string, unknown>): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const [campo, valor] of Object.entries(datos)) {
    const no = (motivo: string) => errores.push({ campo: `co2.${campo}`, motivo });
    if (!Object.hasOwn(RANGOS_CO2, campo)) {
      no("campo desconocido");
      continue;
    }
    const [minimo, maximo] = RANGOS_CO2[campo as keyof ParamCo2];
    if (typeof valor !== "number" || !Number.isInteger(valor)) no("debe ser un número entero");
    else if (valor < minimo || valor > maximo) no(`debe estar entre ${minimo} y ${maximo}`);
    else param[campo as keyof ParamCo2] = valor;
  }
  return errores;
}

/** Lo que mira la válvula en cada ciclo (`EntradasCo2`). */
export interface EntradasCo2 {
  ahora_s: number;
  /** Día local (desde 1970), o `null` sin hora. */
  dia: number | null;
  /** Ni pausa, ni fuera de servicio, ni prueba, ni la guarda de tiempo en pausa de seguridad. */
  permiso: boolean;
  /** Lo que mide el SCD4x; `null` si falla o la caja no lo lleva. */
  co2_ppm: number | null;
  /** Con CO₂ añadido, el sensor que se autocalibra mide de menos. */
  autocalibracion: boolean;
  /** Encendida según su horario. */
  luz: boolean;
  hayExtraccion: boolean;
  /** Extrayendo, renovando o a punto. */
  ventilando: boolean;
  /** `null`, sin enriquecer. */
  minimo_ppm: number | null;
  param: ParamCo2;
}

/** Lo que sobrevive a un reinicio (la clave `co2` de la NVS). */
export interface Co2Guardado {
  causa: CausaCo2 | null;
  segundos: number;
  dia: number;
  sinSubida: number;
}

const sobreTecho = (e: EntradasCo2) => e.co2_ppm !== null && e.co2_ppm >= CO2_TECHO_PPM;
const dudosa = (e: EntradasCo2) => e.autocalibracion || (e.co2_ppm !== null && e.co2_ppm < CO2_DUDOSO_PPM);

/** Copia de `DosificadorCo2` (co2.cpp), para el simulador. */
export class DosificadorCo2 {
  causa: CausaCo2 | null = null;
  bloqueadaDesde_s = 0;
  dosificando = false;
  peligro = false;
  peligroDesde_s = 0;
  /** Cierre de la última apertura; al principio, el arranque. */
  fin_s = 0;
  private inicio_s = 0;
  private pulso_s = 0;
  private pruebaDesde_s: number | null = null;
  private segundos = 0;
  private dia = 0;
  private ventanaDesde_s = 0;
  private sinSubida = 0;
  private referencia_ppm: number | null = null;

  restaurar(g: Co2Guardado, ahora_s: number): void {
    this.causa = g.causa;
    this.bloqueadaDesde_s = this.fin_s = this.ventanaDesde_s = ahora_s;
    this.dosificando = this.peligro = false;
    this.pruebaDesde_s = null;
    this.segundos = Math.min(g.segundos, DIA_S);
    this.dia = g.dia;
    this.sinSubida = g.sinSubida;
    this.referencia_ppm = null;
    if (!this.causa && this.sinSubida >= CO2_PULSOS_SIN_SUBIDA) this.bloquear(ahora_s);
  }

  guardado(): Co2Guardado {
    const segundos = this.segundos + (this.dosificando ? this.pulso_s : 0) + (this.pruebaDesde_s === null ? 0 : PRUEBA_MAXIMA_CO2_S);
    return { causa: this.causa, segundos, dia: segundos > 0 ? this.dia : 0, sinSubida: this.sinSubida };
  }

  private bloquear(ahora_s: number): void {
    this.causa = "sin_efecto";
    this.bloqueadaDesde_s = ahora_s;
  }

  private contarDia(e: EntradasCo2): void {
    let nuevo = false;
    if (e.dia !== null && this.dia === 0) {
      this.dia = e.dia;
    } else if (e.dia !== null && e.dia > this.dia) {
      this.dia = e.dia;
      nuevo = true;
    } else if ((e.dia === null || e.dia < this.dia) && e.ahora_s - this.ventanaDesde_s >= DIA_S) {
      this.dia = e.dia ?? 0;
      nuevo = true;
    }
    if (!nuevo) return;
    this.segundos = 0;
    this.ventanaDesde_s = e.ahora_s;
  }

  /** Lo que suba ahora no es de este pulso: ni cuenta ni perdona los anteriores. */
  private olvidarPulso(): void {
    if (this.referencia_ppm === null) return;
    this.referencia_ppm = null;
    this.sinSubida = Math.max(0, this.sinSubida - 1);
  }

  private evaluar(e: EntradasCo2): void {
    if (this.referencia_ppm === null || this.causa) return;
    if (e.co2_ppm !== null && !dudosa(e) && e.co2_ppm - this.referencia_ppm >= CO2_SUBIDA_MINIMA_PPM) {
      this.referencia_ppm = null;
      this.sinSubida = 0;
    } else if (e.ventilando) {
      this.olvidarPulso();
    } else if (!this.dosificando && e.co2_ppm !== null && this.espera_s(e.ahora_s, e.param) === 0) {
      this.referencia_ppm = null;
      if (this.sinSubida >= CO2_PULSOS_SIN_SUBIDA) this.bloquear(e.ahora_s);
    }
  }

  private cerrar(ahora_s: number): void {
    this.segundos += Math.max(1, ahora_s - this.inicio_s);
    this.dosificando = false;
    this.fin_s = ahora_s;
  }

  /** Un ciclo: si quiere la válvula abierta (la guarda de tiempo puede negarlo). */
  actualizar(e: EntradasCo2): boolean {
    this.contarDia(e);
    this.evaluar(e);
    if (e.co2_ppm !== null) {
      if (e.co2_ppm > CO2_PELIGRO_PPM && !this.peligro) {
        this.peligro = true;
        this.peligroDesde_s = e.ahora_s;
      } else if (e.co2_ppm <= CO2_PELIGRO_VUELTA_PPM) {
        this.peligro = false;
      }
    }
    const puede =
      !this.causa &&
      e.permiso &&
      e.minimo_ppm !== null &&
      e.co2_ppm !== null &&
      !dudosa(e) &&
      !sobreTecho(e) &&
      e.co2_ppm < Math.min(e.minimo_ppm, CO2_MINIMO_PPM[1]) &&
      e.dia !== null &&
      e.luz &&
      e.hayExtraccion &&
      !e.ventilando;
    if (this.dosificando) {
      if (e.ahora_s - this.inicio_s >= Math.min(this.pulso_s, e.param.pulso_s)) {
        this.cerrar(e.ahora_s);
        return false;
      }
      if (!puede || this.segundosHoy(e.ahora_s) >= e.param.max_dia_s) {
        this.olvidarPulso();
        this.cerrar(e.ahora_s);
        return false;
      }
      return true;
    }
    if (!puede || this.espera_s(e.ahora_s, e.param) > 0 || this.topeAlcanzado(e.param, e.ahora_s)) return false;
    this.dosificando = true;
    this.inicio_s = e.ahora_s;
    this.pulso_s = e.param.pulso_s;
    this.sinSubida++;
    this.referencia_ppm = e.co2_ppm;
    return true;
  }

  /** La guarda de tiempo la cerró durante un pulso. */
  cortada(ahora_s: number): void {
    if (!this.dosificando) return;
    this.olvidarPulso();
    this.cerrar(ahora_s);
  }

  admitePrueba(e: EntradasCo2): boolean {
    if (this.causa || sobreTecho(e) || e.ventilando) return false;
    if (this.pruebaDesde_s !== null) return e.ahora_s - this.pruebaDesde_s <= PRUEBA_MAXIMA_CO2_S;
    return this.espera_s(e.ahora_s, e.param) === 0 && this.segundosHoy(e.ahora_s) + PRUEBA_MAXIMA_CO2_S <= e.param.max_dia_s;
  }

  /** Lo abierto en una prueba cuenta para el tope del día y para la pausa. */
  anotarPrueba(abierta: boolean, ahora_s: number): void {
    if (abierta && this.pruebaDesde_s === null) {
      this.pruebaDesde_s = ahora_s;
      this.olvidarPulso();
    } else if (!abierta && this.pruebaDesde_s !== null) {
      this.segundos += Math.max(1, ahora_s - this.pruebaDesde_s);
      this.fin_s = ahora_s;
      this.pruebaDesde_s = null;
    }
  }

  /** Una persona quita el bloqueo: ni la pausa ni lo gastado hoy se ponen a cero. */
  desbloquear(): void {
    this.causa = null;
    this.sinSubida = 0;
    this.referencia_ppm = null;
  }

  /** Por qué está cerrada, sin contar paradas, pruebas ni la guarda de tiempo. */
  motivoCerrada(e: EntradasCo2): string {
    if (this.causa) return "sin_efecto";
    if (sobreTecho(e)) return "co2_alto";
    if (e.minimo_ppm === null) return "sin_regular";
    if (e.co2_ppm === null) return "fallo_sensor";
    if (dudosa(e)) return "lectura_dudosa";
    if (e.dia === null) return "sin_hora";
    if (!e.luz) return "sin_luz";
    if (this.topeAlcanzado(e.param, e.ahora_s)) return "tope_diario";
    if (e.co2_ppm >= e.minimo_ppm) return "en_consigna";
    if (e.ventilando) return "ventilando";
    return e.hayExtraccion ? "reposo" : "sin_extraccion";
  }

  private abierta_s(ahora_s: number): number {
    return this.dosificando ? ahora_s - this.inicio_s : this.pruebaDesde_s !== null ? ahora_s - this.pruebaDesde_s : 0;
  }

  segundosHoy(ahora_s: number): number {
    return this.segundos + this.abierta_s(ahora_s);
  }

  /** Ya no cabe otro pulso en el tope del día. */
  topeAlcanzado(p: ParamCo2, ahora_s: number): boolean {
    return !this.dosificando && this.pruebaDesde_s === null && this.segundosHoy(ahora_s) + p.pulso_s > p.max_dia_s;
  }

  espera_s(ahora_s: number, p: ParamCo2): number {
    return this.dosificando || this.pruebaDesde_s !== null ? 0 : Math.max(0, p.pausa_s - (ahora_s - this.fin_s));
  }

  /** El grupo `co2` de `/api/estado` y la respuesta de `POST /api/co2/desbloquear`. */
  json(ahora_s: number, p: ParamCo2): EstadoCo2 {
    return {
      estado: this.causa ? "bloqueado" : this.dosificando ? "dosificando" : "reposo",
      causa: this.causa,
      abierta_s: this.abierta_s(ahora_s),
      segundos_hoy: this.segundosHoy(ahora_s),
      max_dia_s: p.max_dia_s,
      tope_diario: this.topeAlcanzado(p, ahora_s),
      litros_hoy: litrosCo2(this.segundosHoy(ahora_s), p.caudal_l_h),
      espera_s: this.causa ? 0 : this.espera_s(ahora_s, p),
      pulsos_sin_subida: this.sinSubida - (this.referencia_ppm === null ? 0 : 1),
      peligro: this.peligro,
    };
  }
}

/** Litros de gas que han salido en esos segundos, a un decimal; `null` sin caudal declarado. */
export function litrosCo2(segundos: number, caudal_l_h: number): number | null {
  return caudal_l_h > 0 ? Math.round((segundos * caudal_l_h) / 360) / 10 : null;
}

/** Por qué está bloqueada, para la persona; una causa que la web no conoce, tal cual. */
export function textoCausaCo2(causa: string | null | undefined): string {
  switch (causa) {
    case "sin_efecto":
      return `se ha abierto ${CO2_PULSOS_SIN_SUBIDA} veces seguidas sin que suba el CO₂`;
    case "ilegible":
      return "la placa no puede leer o guardar lo que lleva dosificado y, ante la duda, no la abre";
    default:
      return causa ? `causa «${causa}»` : "no dice la causa";
  }
}

/** Qué hay que mirar antes de quitar el bloqueo, según la causa. */
export function revisarAntesDeDesbloquearCo2(causa: string | null | undefined): string {
  return causa === "sin_efecto"
    ? "Ventila la habitación antes de nada: si el gas no llega a la caja, puede estar saliendo fuera. Después mira que la botella no esté vacía ni cerrada y busca fugas en el regulador, las uniones y el tubo con agua jabonosa."
    : "Cierra la botella y mira que la válvula cierra del todo antes de volver a abrirla.";
}

/** «4,2 L de CO₂ hoy», o nada sin el caudal del regulador. */
export function textoLitrosCo2(e: Pick<EstadoCo2, "litros_hoy">): string | null {
  return e.litros_hoy === null ? null : `unos ${e.litros_hoy.toLocaleString("es-ES", { maximumFractionDigits: 1 })} L de CO₂ hoy`;
}

/** Qué hace ahora la válvula, en una frase: bloqueada, abierta, en espera o sin sitio hoy, con lo de hoy. */
export function textoEstadoCo2(e: EstadoCo2): string {
  const litros = textoLitrosCo2(e);
  const hoy = `${duracion(e.segundos_hoy)} abierta hoy, de ${duracion(e.max_dia_s)}${litros ? ` · ${litros}` : ""}`;
  if (e.estado === "bloqueado") return `Bloqueada: ${textoCausaCo2(e.causa)}.`;
  if (e.estado === "dosificando") return `Abierta desde hace ${duracion(e.abierta_s)} · ${hoy}.`;
  if (e.tope_diario) return `Tope diario alcanzado: no se abre hasta mañana · ${hoy}.`;
  return `Cerrada${e.espera_s > 0 ? `, ${duracion(e.espera_s)} de pausa antes de poder abrir otra vez` : ""} · ${hoy}.`;
}

/**
 * El aviso que hay que aceptar para montar la válvula o para poner un CO₂ mínimo
 * (`AvisoSeguridadCo2`). La acción del servidor lo exige con `CAMPO_ACEPTA_CO2`.
 */
export const AVISO_CO2 = [
  "La habitación está ventilada. Nunca en un sótano, un trastero o un cuarto sin ventilación: el CO₂ pesa más que el aire y se acumula abajo.",
  "La botella está fuera del dormitorio y de donde se duerme, de pie y sujeta.",
  "Hay un detector de CO₂ de ambiente en la habitación (recomendado): el sensor de la caja no mide el aire que se respira fuera.",
] as const;
export const CAMPO_ACEPTA_CO2 = "acepta_co2";
export const MENSAJE_FALTA_ACEPTAR_CO2 = "Falta aceptar el aviso de seguridad del CO₂; no se ha cambiado nada.";
