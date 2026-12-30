// Composición de la estación tal como la define docs/api.md («/api/composicion»): qué
// conmuta cada salida, aparte de su polaridad. La autoridad es el firmware
// (lib/setops_core/src/composicion.{h,cpp} y la ruta en api.cpp); esta copia la usan el
// simulador y la web para no enviar lo que la estación va a rechazar y para saber, sin
// preguntarle, si una salida admite PWM. Si cambia una regla, cambia en los tres sitios.

import { IDS_SONDAS_AGUA } from "./agua";
import { VENTILADOR_POTENCIA_MAXIMA_PCT } from "./ajustes";
import { PRUEBA_MAXIMA_CO2_S } from "./co2";
import { esAparatoFrio, type AparatoFrio } from "./frio";
import {
  CLIMA_2_DE_FABRICA,
  MODELO_CLIMA_DE_FABRICA,
  MOTIVO_CLIMA_2_BME280,
  MOTIVO_CLIMA_2_SHT31,
  MOTIVO_MODELO_CLIMA,
  MOTIVO_MODELO_CLIMA_2,
  MOTIVO_SITIO_CLIMA,
  compartenDireccion,
  esModeloClima,
  esModeloClima2,
  esSitioClima,
  type ModeloClima,
  type ModeloClima2,
  type SitioClima,
} from "./modelos-sensor";
import { IDS_SONDAS_SUELO, PINES_ADC1, esSondaSuelo, type IdSondaSuelo } from "./suelo";
import {
  CAPACIDADES,
  CONMUTADORES,
  FUNCIONES_BASICAS,
  FUNCIONES_CON_CAPACIDAD,
  FUNCIONES_FIJAS,
  FUNCIONES_SALIDA,
  IDS_ACTUADOR,
  esIdFijo,
  type CambioComposicion,
  type CambioSalidaComposicion,
  type ComposicionEstacion,
  type Conmutador,
  type DetalleError,
  type FuncionConocida,
  type FuncionSalida,
  type IdActuador,
} from "./tipos";

/** Motivo del firmware para un conmutador que no es ninguno de los conocidos. */
export const MOTIVO_CONMUTADOR = "debe ser sin_declarar, mosfet, rele o ssr";

/** Nombre corto para la persona de cada tipo de conmutador. */
export const NOMBRES_CONMUTADOR: Record<Conmutador, string> = {
  sin_declarar: "sin declarar",
  mosfet: "MOSFET",
  rele: "relé",
  ssr: "relé de estado sólido",
};

export function esConmutador(v: unknown): v is Conmutador {
  return typeof v === "string" && (CONMUTADORES as readonly string[]).includes(v);
}

/**
 * Si una salida con ese conmutador y esa polaridad se puede regular por PWM: solo un MOSFET
 * activo a nivel alto. Un relé no conmuta a 25 kHz, aunque sea activo a nivel alto (KY-019);
 * un SSR tampoco, y lo `sin_declarar` va todo o nada.
 */
export function admitePwm(conmutador: Conmutador, activoBajo: boolean): boolean {
  return conmutador === "mosfet" && !activoBajo;
}

/** Lo que la composición guarda de cada salida y lo que cambia un `PUT`. */
export interface Composicion {
  conmutadores: Record<IdActuador, Conmutador>;
  /** La polaridad (`salidas_activas_bajo`), en el orden de la API. */
  activasBajo: IdActuador[];
}

/** Las cuatro salidas sin declarar: lo que tiene una composición que no se ha deducido aún. */
export function conmutadoresSinDeclarar(): Record<IdActuador, Conmutador> {
  return Object.fromEntries(IDS_ACTUADOR.map((id) => [id, "sin_declarar"])) as Record<IdActuador, Conmutador>;
}

/**
 * La composición del primer arranque de un firmware con la capacidad `composicion`, como
 * `composicion_de_arranque` del firmware, sin cambiar ningún nivel de pin ni lo que hacía el
 * ventilador: lo activo a nivel bajo es un relé; el ventilador activo a nivel alto con la
 * potencia por debajo del 100 % ya recibía PWM y queda como MOSFET; lo demás, sin declarar.
 */
export function composicionDeArranque(
  activasBajo: readonly IdActuador[],
  ventiladorPotenciaPct: number = VENTILADOR_POTENCIA_MAXIMA_PCT,
): Record<IdActuador, Conmutador> {
  const conmutadores = conmutadoresSinDeclarar();
  for (const id of IDS_ACTUADOR) {
    if (activasBajo.includes(id)) conmutadores[id] = "rele";
    else if (id === "ventilador" && ventiladorPotenciaPct < VENTILADOR_POTENCIA_MAXIMA_PCT) conmutadores[id] = "mosfet";
  }
  return conmutadores;
}

/**
 * Lee la composición guardada (`{"v":1,"conmutadores":{...}}`, la clave `compos` de la NVS).
 * Tolerante como el firmware: salidas que no conoce se ignoran y las que faltan quedan sin
 * declarar; `null` si no es un objeto o un conmutador conocido trae un valor que no vale.
 */
export function leerComposicionGuardada(v: unknown): Record<IdActuador, Conmutador> | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const crudos = (v as Record<string, unknown>).conmutadores;
  if (typeof crudos !== "object" || crudos === null || Array.isArray(crudos)) return null;
  const conmutadores = conmutadoresSinDeclarar();
  for (const [id, valor] of Object.entries(crudos)) {
    if (!(IDS_ACTUADOR as readonly string[]).includes(id)) continue;
    if (!esConmutador(valor)) return null;
    conmutadores[id as IdActuador] = valor;
  }
  return conmutadores;
}

/** Lo que se guarda en la NVS (y en el archivo del simulador). */
export function composicionParaGuardar(conmutadores: Record<IdActuador, Conmutador>): {
  v: 1;
  conmutadores: Record<IdActuador, Conmutador>;
} {
  return { v: 1, conmutadores: { ...conmutadores } };
}

export type ResultadoComposicion = ({ ok: true } & Composicion) | { ok: false; detalles: DetalleError[] };

/**
 * Combina un `PUT /api/composicion` (parcial: `{"salidas":{"<id>":{"conmutador","activo_bajo"}}}`)
 * con lo actual, como `combinar_composicion` del firmware. Todo o nada: rechaza campos, ids de
 * salida y valores desconocidos con los mismos motivos.
 */
export function combinarComposicion(actual: Composicion, cuerpo: unknown): ResultadoComposicion {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const conmutadores = { ...actual.conmutadores };
  const bajo = new Set<IdActuador>(actual.activasBajo);
  for (const clave of Object.keys(cuerpo)) {
    if (clave !== "salidas") detalles.push({ campo: clave, motivo: "campo desconocido" });
  }
  const salidas = (cuerpo as Record<string, unknown>).salidas;
  if (salidas === undefined || salidas === null) {
    detalles.push({ campo: "salidas", motivo: "falta: un objeto con las salidas que cambian" });
  } else if (typeof salidas !== "object" || Array.isArray(salidas)) {
    detalles.push({ campo: "salidas", motivo: "debe ser un objeto" });
  } else {
    for (const [id, datos] of Object.entries(salidas)) {
      const campo = `salidas.${id}`;
      if (!(IDS_ACTUADOR as readonly string[]).includes(id)) {
        detalles.push({ campo, motivo: "salida desconocida" });
        continue;
      }
      if (typeof datos !== "object" || datos === null || Array.isArray(datos)) {
        detalles.push({ campo, motivo: "debe ser un objeto" });
        continue;
      }
      for (const [nombre, valor] of Object.entries(datos)) {
        const ruta = `${campo}.${nombre}`;
        if (nombre === "conmutador") {
          if (esConmutador(valor)) conmutadores[id as IdActuador] = valor;
          else detalles.push({ campo: ruta, motivo: MOTIVO_CONMUTADOR });
        } else if (nombre === "activo_bajo") {
          if (typeof valor !== "boolean") detalles.push({ campo: ruta, motivo: "debe ser true o false" });
          else if (valor) bajo.add(id as IdActuador);
          else bajo.delete(id as IdActuador);
        } else {
          detalles.push({ campo: ruta, motivo: "campo desconocido" });
        }
      }
    }
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, conmutadores, activasBajo: IDS_ACTUADOR.filter((id) => bajo.has(id)) };
}

/** `true` si las dos composiciones dicen lo mismo de cada salida. */
export function mismaComposicion(a: Composicion, b: Composicion): boolean {
  return IDS_ACTUADOR.every(
    (id) => a.conmutadores[id] === b.conmutadores[id] && a.activasBajo.includes(id) === b.activasBajo.includes(id),
  );
}

/**
 * El cuerpo mínimo de `PUT /api/composicion` para pasar de `actual` a `deseada`: solo las
 * salidas y los campos que cambian. `null` si no cambia nada.
 */
export function cambioDeComposicion(
  actual: Composicion,
  deseada: Composicion,
): { salidas: Partial<Record<IdActuador, { conmutador?: Conmutador; activo_bajo?: boolean }>> } | null {
  const salidas: Partial<Record<IdActuador, { conmutador?: Conmutador; activo_bajo?: boolean }>> = {};
  for (const id of IDS_ACTUADOR) {
    const cambio: { conmutador?: Conmutador; activo_bajo?: boolean } = {};
    if (actual.conmutadores[id] !== deseada.conmutadores[id]) cambio.conmutador = deseada.conmutadores[id];
    const bajo = deseada.activasBajo.includes(id);
    if (actual.activasBajo.includes(id) !== bajo) cambio.activo_bajo = bajo;
    if (Object.keys(cambio).length > 0) salidas[id] = cambio;
  }
  return Object.keys(salidas).length > 0 ? { salidas } : null;
}

// ---------------------------------------------------------------------------------------------
// Composición completa (capacidades `composicion_pines` y `salidas_extra`): pines de cada
// salida y sensor, salidas añadidas con su función. Copia de firmware/lib/setops_core/src/
// {composicion,funcion,pines}.cpp: mismos límites, mismas reglas y mismos motivos.
// ---------------------------------------------------------------------------------------------

/** Salidas como mucho, contando las cuatro de siempre (`MAX_SALIDAS`). */
export const MAX_SALIDAS = 10;
/** Salidas regulables por PWM como mucho: canales LEDC 0 a 3 (`MAX_PWM`). */
export const MAX_PWM = 4;

/** GPIO de la ESP32 DevKit de 38 pines que valen para cualquier cosa de la composición. */
export const PINES_LIBRES = [4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33] as const;
/** De arranque (0, 2, 5, 12, 15), del puerto serie (1, 3) y de la memoria flash (6 a 11). */
export const PINES_RESERVADOS = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 15] as const;
/** Solo de entrada y sin resistencias internas. */
export const PINES_SOLO_ENTRADA = [34, 35, 36, 39] as const;
/** Emite una señal al arrancar según la bibliografía: un relé en él puede hacer clic (sin confirmar). */
export const PIN_SENAL_ARRANQUE = 14;

export type TipoPin = "no_existe" | "reservado" | "solo_entrada" | "libre";

export function tipoPin(pin: number): TipoPin {
  if ((PINES_LIBRES as readonly number[]).includes(pin)) return "libre";
  if ((PINES_RESERVADOS as readonly number[]).includes(pin)) return "reservado";
  if ((PINES_SOLO_ENTRADA as readonly number[]).includes(pin)) return "solo_entrada";
  return "no_existe";
}

/** El motivo del firmware para un pin que no vale (`pines.cpp`). */
export function motivoPin(tipo: Exclude<TipoPin, "libre">): string {
  switch (tipo) {
    case "no_existe":
      return "ese GPIO no está en la ESP32 DevKit de 38 pines";
    case "reservado":
      return "es un pin reservado de la placa (arranque, puerto serie o memoria flash): 0, 1, 2, 3, 5, 6 a 11, 12 y 15 no se usan";
    case "solo_entrada":
      return "los GPIO 34 a 39 son solo de entrada y no tienen resistencias internas: no valen para una salida, el flotador, la sonda del sustrato ni el bus I2C (sí para una sonda de humedad del suelo)";
  }
}

/** Nombres que ya usa la API y no pueden ser el id de una salida añadida (`IDS_PROHIBIDOS`). */
export const IDS_PROHIBIDOS = [
  "sht45",
  "scd40",
  "bus",
  "deposito",
  "sustrato",
  "bh1750",
  "clima_2",
  ...IDS_SONDAS_SUELO,
  "composicion",
  "hora",
  "rellenado",
  "riego",
  "bandeja",
  ...IDS_SONDAS_AGUA,
  "uptime_s",
  "temperatura_c",
  "humedad_pct",
  "co2_ppm",
] as const;

export const MOTIVO_ID =
  "debe empezar por una letra minúscula y seguir con 1 a 15 minúsculas, cifras o _, sin repetir el de otra " +
  "salida ni usar un nombre de la API (sht45, scd40, bus, deposito, sustrato, bh1750, clima_2, suelo_1, suelo_2, bandeja, ph, ec, composicion, hora, rellenado, riego ni " +
  "las columnas del historial)";

const FORMA_ID = /^[a-z][a-z0-9_]{1,15}$/;

/** Si `id` vale para una salida añadida (`id_salida_valido`). */
export function idSalidaValido(id: string): boolean {
  return FORMA_ID.test(id) && !esIdFijo(id) && !(IDS_PROHIBIDOS as readonly string[]).includes(id);
}

export function esFuncionConocida(v: unknown): v is FuncionConocida {
  return typeof v === "string" && (FUNCIONES_SALIDA as readonly string[]).includes(v);
}

/** La función de una salida: la que diga, o la de siempre de su id; `null` si no se sabe. */
export function funcionDe(id: string, funcion?: FuncionSalida | null): FuncionSalida | null {
  if (funcion) return funcion;
  return esIdFijo(id) ? FUNCIONES_FIJAS[id] : null;
}

/**
 * Las funciones con las que se pueden crear salidas en una estación: las que diga su
 * `GET /api/composicion` (`funciones`), y si no lo dice, las básicas con la capacidad
 * `salidas_extra` y cada una de las nuevas con su capacidad. Sin `salidas_extra`, ninguna.
 */
export function funcionesDisponibles(
  capacidades: readonly string[] | null | undefined,
  composicion?: Pick<ComposicionEstacion, "funciones"> | null,
): FuncionConocida[] {
  const caps = capacidades ?? [];
  if (!caps.includes(CAPACIDADES.salidas_extra)) return [];
  if (composicion?.funciones) return FUNCIONES_SALIDA.filter((f) => composicion.funciones!.includes(f));
  return [...FUNCIONES_BASICAS, ...FUNCIONES_CON_CAPACIDAD.filter((f) => caps.includes(f))];
}

/**
 * Segundos que admite una prueba de una salida de esa función (`prueba_maxima_funcion_s`): una
 * luz declarada como que `calienta`, los de lo que calienta; la válvula de CO₂, 2.
 */
export function pruebaMaximaFuncion_s(funcion: FuncionSalida | null, calienta = false): number {
  if (funcion === "co2") return PRUEBA_MAXIMA_CO2_S;
  return funcion === "extraccion" || funcion === "recirculacion" || (funcion === "luz" && !calienta) ? 10 : 5;
}

/** Si una salida de esa función se puede regular por PWM (`funcion_regulable`). */
export function funcionRegulable(funcion: string | null): boolean {
  return funcion === "extraccion" || funcion === "recirculacion" || funcion === "luz";
}

/** Si pide un canal PWM sin decir nada (`pide_pwm_de_fabrica`): solo la extracción. */
export function pidePwmDeFabrica(funcion: string | null): boolean {
  return funcion === "extraccion";
}

/** Si la salida pide PWM, dicho por la persona o por lo de fábrica de su función (`pide_pwm`). */
export function pidePwm(s: Pick<SalidaModelo, "funcion" | "pidePwm">): boolean {
  return funcionRegulable(s.funcion) && (s.pidePwm ?? pidePwmDeFabrica(s.funcion));
}

/** Qué aparato de frío es: lo que no se sepa se trata como un compresor. */
export function aparatoDe(v: unknown): AparatoFrio {
  return v === "otro" ? "otro" : "compresor";
}

/** Una salida del modelo completo. */
export interface SalidaModelo {
  id: string;
  funcion: FuncionSalida;
  conmutador: Conmutador;
  activoBajo: boolean;
  pin: number;
  /** Solo las de humedad; `null` sin pulso. */
  pinPulso: number | null;
  instalada: boolean;
  /**
   * Pide un canal PWM; sin decir, lo de fábrica de su función (`pidePwm()` lo resuelve). Solo
   * se declara en un firmware con la capacidad `luz_regulable`.
   */
  pidePwm?: boolean;
  /** Solo las de luz, con esa capacidad: un foco que calienta la caja. */
  calienta?: boolean;
  /** Solo las de frío: `otro` si no lleva compresor. Sin decir, `compresor`. */
  aparato?: AparatoFrio;
}

/** La composición entera, como la guarda el firmware: las cuatro de siempre primero. */
export interface ModeloComposicion {
  salidas: SalidaModelo[];
  deposito: number;
  sustrato: number;
  sda: number;
  scl: number;
  /**
   * La estación deja declarar piezas que no lleva (capacidad `piezas_ausentes`, firmware
   * 0.31.0): una de las cuatro de siempre con `instalada: false` no usa su pin (`usosPin` no lo
   * cuenta) y `pin` es solo el que tomaría al volver a instalarla. Sin ella (`undefined` o
   * `false`), como antes: un calentador sin instalar sigue reservando su pin.
   */
  piezasAusentes?: boolean;
  /** La caja lleva el SCD40. Solo cuenta con `piezasAusentes`; si falta, lo lleva. */
  scd40Instalado?: boolean;
  /**
   * El GPIO de cada sonda de humedad del suelo (`null`, la caja no la lleva). Solo en una
   * estación con la capacidad `suelo`; sin ella falta.
   */
  suelo?: PinesSuelo;
  /** El GPIO del flotador de la bandeja (`null`, no lo lleva). Solo con la capacidad `riego`. */
  bandeja?: number | null;
  /**
   * El modelo del sensor de temperatura y humedad. Solo con la capacidad `modelos_sensor`; sin
   * ella falta, y es un SHT45.
   */
  modeloClima?: ModeloClima;
  /**
   * El segundo sensor de temperatura y humedad, que solo informa. Solo con la capacidad
   * `clima_2`; sin ella falta. Sin instalar guarda igualmente su modelo y su sitio.
   */
  clima2?: SegundoClimaModelo;
}

/** `sensores.clima_2` de la composición: si la caja lo lleva, de qué modelo es y dónde está. */
export interface SegundoClimaModelo {
  instalado: boolean;
  modelo: ModeloClima2;
  sitio: SitioClima;
}

function mismoClima2(a: SegundoClimaModelo | undefined, b: SegundoClimaModelo | undefined): boolean {
  const [x, y] = [a ?? CLIMA_2_DE_FABRICA, b ?? CLIMA_2_DE_FABRICA];
  return x.instalado === y.instalado && x.modelo === y.modelo && x.sitio === y.sitio;
}

/**
 * El error del firmware (`validar_composicion`) para un segundo sensor instalado que se buscaría
 * en una dirección del principal, o `null` si conviven. Sin modelo del principal, un SHT45.
 */
export function errorClima2(m: Pick<ModeloComposicion, "modeloClima" | "clima2">): DetalleError | null {
  if (!m.clima2?.instalado) return null;
  if (!compartenDireccion(m.modeloClima ?? MODELO_CLIMA_DE_FABRICA, m.clima2.modelo)) return null;
  return {
    campo: "sensores.clima_2.modelo",
    motivo: m.clima2.modelo === "sht31" ? MOTIVO_CLIMA_2_SHT31 : MOTIVO_CLIMA_2_BME280,
  };
}

/** El pin de cada sonda de humedad del suelo, en el orden de `IDS_SONDAS_SUELO`. */
export type PinesSuelo = Record<IdSondaSuelo, number | null>;
export const SIN_SONDAS_SUELO: PinesSuelo = { suelo_1: null, suelo_2: null };

/** Si el modelo dice que la caja lleva el SCD40 (sin `piezasAusentes`, siempre). */
export function llevaScd40(m: Pick<ModeloComposicion, "piezasAusentes" | "scd40Instalado">): boolean {
  return !m.piezasAusentes || m.scd40Instalado !== false;
}

/**
 * Una de las cuatro de siempre declarada no instalada (`fija_ausente` del firmware): ni se
 * configura ni reserva su pin. Solo con `piezasAusentes`.
 */
export function fijaAusente(m: ModeloComposicion, i: number): boolean {
  return m.piezasAusentes === true && i >= 0 && i < IDS_ACTUADOR.length && i < m.salidas.length && !m.salidas[i].instalada;
}

/** Pines de fábrica (`firmware/include/config.h`, `PinesFabrica`). */
export const PINES_FABRICA = {
  atomizador_a: 25,
  atomizador_b: 26,
  ventilador: 27,
  calentador: 33,
  deposito: 32,
  sustrato: 4,
  sda: 21,
  scl: 22,
} as const;

/** La composición de fábrica: las cuatro de siempre sin declarar en sus pines, sin añadidas. */
export function modeloDeFabrica(conmutadores?: Partial<Record<IdActuador, Conmutador>>, activasBajo: readonly IdActuador[] = []): ModeloComposicion {
  return {
    salidas: IDS_ACTUADOR.map((id) => ({
      id,
      funcion: FUNCIONES_FIJAS[id],
      conmutador: conmutadores?.[id] ?? "sin_declarar",
      activoBajo: activasBajo.includes(id),
      pin: PINES_FABRICA[id],
      pinPulso: null,
      instalada: true,
    })),
    deposito: PINES_FABRICA.deposito,
    sustrato: PINES_FABRICA.sustrato,
    sda: PINES_FABRICA.sda,
    scl: PINES_FABRICA.scl,
  };
}

/**
 * El modelo de lo que dice `GET /api/composicion`; lo que no trae (firmware de la fase 1), de
 * fábrica. Que la estación tiene `piezas_ausentes` se sabe porque manda `sensores.scd40`.
 */
export function modeloDeEstacion(c: ComposicionEstacion): ModeloComposicion {
  const scd40 = c.sensores?.scd40;
  return {
    ...(scd40 ? { piezasAusentes: true, scd40Instalado: scd40.instalado } : {}),
    ...(c.sensores?.suelo_1 ? { suelo: { suelo_1: c.sensores.suelo_1.pin, suelo_2: c.sensores.suelo_2?.pin ?? null } } : {}),
    ...(c.sensores?.bandeja ? { bandeja: c.sensores.bandeja.pin } : {}),
    // Uno que esta web no conoce (de un firmware posterior) no se toca: como si no viniera.
    ...(esModeloClima(c.sensores?.sht45?.modelo) ? { modeloClima: c.sensores.sht45.modelo } : {}),
    ...(c.sensores?.clima_2 ? { clima2: { ...c.sensores.clima_2 } } : {}),
    salidas: Object.entries(c.salidas).map(([id, s]) => ({
      id,
      funcion: funcionDe(id, s.funcion) ?? "humedad",
      conmutador: s.conmutador,
      activoBajo: s.activo_bajo,
      pin: s.pin,
      pinPulso: s.pin_pulso ?? null,
      instalada: s.instalada,
      ...(s.pide_pwm !== undefined ? { pidePwm: s.pide_pwm } : {}),
      ...(s.calienta !== undefined ? { calienta: s.calienta } : {}),
      ...(s.aparato !== undefined ? { aparato: aparatoDe(s.aparato) } : {}),
    })),
    deposito: c.sensores?.deposito.pin ?? PINES_FABRICA.deposito,
    sustrato: c.sensores?.sustrato.pin ?? PINES_FABRICA.sustrato,
    sda: c.i2c?.sda ?? PINES_FABRICA.sda,
    scl: c.i2c?.scl ?? PINES_FABRICA.scl,
  };
}

/** Un pin que usa la composición, con el campo de la API que lo pone (para el error). */
export interface UsoPin {
  campo: string;
  pin: number;
  /** Entrada analógica (una sonda de humedad del suelo): solo vale un pin del ADC1. */
  analogico?: boolean;
}

/**
 * Los pines que usa la composición, en el orden del firmware (`usos_pin`). Los de una de las
 * cuatro de siempre que no está instalada no cuentan (con `piezasAusentes`).
 */
export function usosPin(m: ModeloComposicion): UsoPin[] {
  const usos: UsoPin[] = [];
  for (const [i, s] of m.salidas.entries()) {
    if (fijaAusente(m, i)) continue;
    usos.push({ campo: `salidas.${s.id}.pin`, pin: s.pin });
    if (s.pinPulso !== null) usos.push({ campo: `salidas.${s.id}.pin_pulso`, pin: s.pinPulso });
  }
  usos.push({ campo: "sensores.deposito.pin", pin: m.deposito });
  usos.push({ campo: "sensores.sustrato.pin", pin: m.sustrato });
  usos.push({ campo: "i2c.sda", pin: m.sda });
  usos.push({ campo: "i2c.scl", pin: m.scl });
  for (const id of IDS_SONDAS_SUELO) {
    const pin = m.suelo?.[id] ?? null;
    if (pin !== null) usos.push({ campo: `sensores.${id}.pin`, pin, analogico: true });
  }
  if (typeof m.bandeja === "number") usos.push({ campo: "sensores.bandeja.pin", pin: m.bandeja });
  return usos;
}

/** Motivo del firmware para una sonda analógica en un pin que no es del ADC1. */
export const MOTIVO_ADC1 =
  "una sonda analógica va en un pin del ADC1: 32, 33, 34, 35, 36 o 39 (los demás no miden con la WiFi encendida)";

/** Todos tienen que valer para su uso y ser distintos (`validar_usos_pin`). */
export function validarUsosPin(usos: readonly UsoPin[]): DetalleError[] {
  const errores: DetalleError[] = [];
  usos.forEach((uso, i) => {
    const tipo = tipoPin(uso.pin);
    if (uso.analogico) {
      if (!(PINES_ADC1 as readonly number[]).includes(uso.pin)) {
        errores.push({ campo: uso.campo, motivo: MOTIVO_ADC1 });
        return;
      }
    } else if (tipo !== "libre") {
      errores.push({ campo: uso.campo, motivo: motivoPin(tipo) });
      return;
    }
    const antes = usos.slice(0, i).find((u) => u.pin === uso.pin);
    if (antes) errores.push({ campo: uso.campo, motivo: `el GPIO ${uso.pin} ya lo usa ${antes.campo}` });
  });
  return errores;
}

/** Los pines libres que no usa la composición, de menor a mayor (`pines_libres`). */
export function pinesLibres(m: ModeloComposicion, salvo?: readonly number[]): number[] {
  const usados = new Set(usosPin(m).map((u) => u.pin));
  for (const p of salvo ?? []) usados.delete(p);
  return PINES_LIBRES.filter((p) => !usados.has(p));
}

/**
 * Como `aparcar_ausentes` del firmware, sobre el propio modelo: el pin guardado de una de las
 * cuatro de siempre que no está instalada no lo usa nadie, pero sigue escrito en la NVS y un
 * firmware anterior (que las da todas por instaladas) lo conmutaría. Si otra cosa ha tomado ese
 * GPIO, el guardado pasa al primero libre; sin ninguno libre se queda como está. Pierde también
 * su `pinPulso`. Dos ausentes tampoco comparten el guardado.
 */
export function aparcarAusentes(m: ModeloComposicion): void {
  const usados = usosPin(m).map((u) => u.pin);
  m.salidas.forEach((s, i) => {
    if (!fijaAusente(m, i)) return;
    s.pinPulso = null;
    if (tipoPin(s.pin) !== "libre" || usados.includes(s.pin)) {
      const libre = PINES_LIBRES.find((p) => !usados.includes(p));
      if (libre !== undefined) s.pin = libre;
    }
    usados.push(s.pin);
  });
}

/** Si la salida se regularía por PWM: lo pide y tiene un conmutador que lo admite. */
export function salidaConPwm(s: Pick<SalidaModelo, "funcion" | "conmutador" | "activoBajo" | "pidePwm">): boolean {
  return pidePwm(s) && admitePwm(s.conmutador, s.activoBajo);
}

/** Los ids de las salidas que se regularían por PWM, en su orden. */
export function salidasConPwm(m: ModeloComposicion): string[] {
  return m.salidas.filter((s, i) => !fijaAusente(m, i) && salidaConPwm(s)).map((s) => s.id);
}

export function contarPwm(m: ModeloComposicion): number {
  return salidasConPwm(m).length;
}

function motivoFuncionPosterior(funcion: string): string {
  return `las salidas de ${funcion} llegan en una versión posterior del firmware`;
}

/**
 * Lo que no puede pasar nunca (`validar_composicion`): las cuatro de siempre primero y con su
 * función, ids válidos y sin repetir, funciones que la estación controla, pulso solo en las de
 * humedad y pines válidos sin repetir.
 */
export function validarModelo(m: ModeloComposicion, funciones: readonly string[] = FUNCIONES_BASICAS): DetalleError[] {
  const errores: DetalleError[] = [];
  if (m.salidas.length < IDS_ACTUADOR.length || m.salidas.length > MAX_SALIDAS) {
    return [{ campo: "salidas", motivo: `debe haber entre ${IDS_ACTUADOR.length} y ${MAX_SALIDAS} salidas` }];
  }
  m.salidas.forEach((s, i) => {
    const campo = `salidas.${s.id}`;
    if (i < IDS_ACTUADOR.length) {
      if (s.id !== IDS_ACTUADOR[i] || s.funcion !== FUNCIONES_FIJAS[IDS_ACTUADOR[i]]) {
        errores.push({ campo, motivo: "las cuatro salidas de siempre van primero y con su función" });
      }
    } else {
      if (!idSalidaValido(s.id)) errores.push({ campo, motivo: MOTIVO_ID });
      if (m.salidas.slice(IDS_ACTUADOR.length, i).some((o) => o.id === s.id)) errores.push({ campo, motivo: "id repetido" });
      if (!funciones.includes(s.funcion)) errores.push({ campo: `${campo}.funcion`, motivo: motivoFuncionPosterior(s.funcion) });
    }
    if (s.pinPulso !== null && s.funcion !== "humedad") {
      errores.push({ campo: `${campo}.pin_pulso`, motivo: "solo lo llevan las salidas de humedad" });
    }
    if (s.calienta && s.funcion !== "luz") {
      errores.push({ campo: `${campo}.calienta`, motivo: "solo lo llevan las salidas de luz" });
    }
    if (s.aparato !== undefined && s.funcion !== "frio") {
      errores.push({ campo: `${campo}.aparato`, motivo: "solo lo llevan las salidas de frio" });
    }
    // Una sola bomba de rellenado: hay un solo flotador y un solo depósito.
    if (i >= IDS_ACTUADOR.length && s.funcion === "rellenado" && m.salidas.slice(IDS_ACTUADOR.length, i).some((o) => o.funcion === "rellenado")) {
      errores.push({ campo: `${campo}.funcion`, motivo: "como mucho una salida de rellenado: hay un solo flotador" });
    }
    // Un solo riego: sus ajustes, su tope diario y su bloqueo son uno.
    if (i >= IDS_ACTUADOR.length && s.funcion === "riego" && m.salidas.slice(IDS_ACTUADOR.length, i).some((o) => o.funcion === "riego")) {
      errores.push({ campo: `${campo}.funcion`, motivo: "como mucho una salida de riego" });
    }
    // Un solo deshumidificador: la humedad es una y sus ajustes también.
    if (i >= IDS_ACTUADOR.length && s.funcion === "secado" && m.salidas.slice(IDS_ACTUADOR.length, i).some((o) => o.funcion === "secado")) {
      errores.push({ campo: `${campo}.funcion`, motivo: "como mucho una salida de secado" });
    }
    // Un solo aparato de frío, por lo mismo.
    if (i >= IDS_ACTUADOR.length && s.funcion === "frio" && m.salidas.slice(IDS_ACTUADOR.length, i).some((o) => o.funcion === "frio")) {
      errores.push({ campo: `${campo}.funcion`, motivo: "como mucho una salida de frio" });
    }
    // Una sola válvula de CO₂, y nunca sin extracción: es lo que baja el CO₂ si se pasa.
    if (i >= IDS_ACTUADOR.length && s.funcion === "co2") {
      if (m.salidas.slice(IDS_ACTUADOR.length, i).some((o) => o.funcion === "co2")) {
        errores.push({ campo: `${campo}.funcion`, motivo: "como mucho una salida de co2" });
      }
      if (s.instalada && !m.salidas.some((o) => o.funcion === "extraccion" && o.instalada)) {
        errores.push({ campo: `${campo}.funcion`, motivo: MOTIVO_CO2_SIN_EXTRACCION });
      }
    }
  });
  // El segundo sensor de clima va en el bus del principal: en la misma dirección contestarían
  // los dos a la vez.
  const clima2 = errorClima2(m);
  if (clima2) errores.push(clima2);
  errores.push(...validarUsosPin(usosPin(m)));
  return errores;
}

/** Qué partes del `PUT` admite la estación, según sus capacidades. */
export interface AlcanceComposicion {
  /** Capacidad `composicion_pines`. */
  pines: boolean;
  /** Capacidad `salidas_extra`. */
  extras: boolean;
  /** Funciones con las que se pueden crear salidas. */
  funciones: readonly string[];
  /**
   * El ajuste `deposito_sensor` de la estación, si se sabe. Con `false`, una bomba de
   * rellenado que se monta (nueva o que pasa a instalada) se rechaza, como el firmware: la
   * bomba se para con el flotador. La que ya estaba montada no.
   */
  depositoSensor?: boolean;
  /**
   * Capacidad `piezas_ausentes`: `instalada` vale también para las cuatro de siempre,
   * `sensores.scd40.instalado` existe y una fija sin instalar deja libre su pin.
   */
  ausentes?: boolean;
  /** Capacidad `luz_regulable`: `pide_pwm` y `calienta` en las salidas. */
  regulables?: boolean;
  /** Capacidad `suelo`: `sensores.suelo_1.pin` y `sensores.suelo_2.pin`. */
  suelo?: boolean;
  /** Capacidad `riego`: `sensores.bandeja.pin`. */
  riego?: boolean;
  /** Capacidad `modelos_sensor`: `sensores.sht45.modelo`. */
  modelos?: boolean;
  /** Capacidad `clima_2`: `sensores.clima_2` (`instalado`, `modelo`, `sitio`). */
  clima2?: boolean;
}

/** Motivo del firmware para una válvula de CO₂ en una caja sin ventilador de extracción. */
export const MOTIVO_CO2_SIN_EXTRACCION = "una salida de co2 necesita un ventilador de extracción instalado";

/** Motivo del firmware para una bomba de rellenado sin el flotador del depósito. */
export const MOTIVO_RELLENADO_SIN_FLOTADOR =
  "la bomba de rellenado necesita el flotador del depósito: activa deposito_sensor en /api/ajustes";

/**
 * Las bombas de rellenado que se montan en `nueva` sin el flotador activado: las que no
 * estaban montadas en `actual` (una que ya lo estaba no se rechaza: el cambio no la toca).
 */
export function erroresRellenadoSinFlotador(actual: ModeloComposicion, nueva: ModeloComposicion): DetalleError[] {
  return nueva.salidas
    .filter((s) => s.funcion === "rellenado" && s.instalada)
    .filter((s) => !actual.salidas.some((a) => a.id === s.id && a.funcion === "rellenado" && a.instalada))
    .map((s) => ({ campo: `salidas.${s.id}.funcion`, motivo: MOTIVO_RELLENADO_SIN_FLOTADOR }));
}

export const ALCANCE_COMPLETO: AlcanceComposicion = { pines: true, extras: true, funciones: FUNCIONES_BASICAS };

export type ResultadoModelo = { ok: true; modelo: ModeloComposicion } | { ok: false; detalles: DetalleError[] };

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function leerPinApi(v: unknown, ruta: string, admiteNull: boolean, errores: DetalleError[]): number | null | undefined {
  if (admiteNull && v === null) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 39) {
    errores.push({ campo: ruta, motivo: admiteNull ? "debe ser un GPIO (0 a 39) o null" : "debe ser un GPIO (0 a 39)" });
    return undefined;
  }
  return v;
}

/**
 * Combina un `PUT /api/composicion` con lo actual, como `combinar_composicion` del firmware.
 * Todo o nada, con los mismos motivos. Con `alcance` se imita un firmware sin
 * `composicion_pines` (rechaza `pin`, `pin_pulso`, `sensores` e `i2c` como desconocidos), sin
 * `salidas_extra` (rechaza ids nuevos, `null`, `funcion` e `instalada`), sin `piezas_ausentes`
 * (rechaza `instalada` en las cuatro de siempre y `sensores.scd40`) o sin `luz_regulable`
 * (rechaza `pide_pwm` y `calienta`).
 */
export function combinarModelo(actual: ModeloComposicion, cuerpo: unknown, alcance: AlcanceComposicion = ALCANCE_COMPLETO): ResultadoModelo {
  if (!esObjetoPlano(cuerpo)) return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  const errores: DetalleError[] = [];
  const nueva: ModeloComposicion = { ...actual, salidas: actual.salidas.map((s) => ({ ...s })) };
  const ausentes = alcance.ausentes === true;
  if (ausentes) nueva.piezasAusentes = true;
  if (alcance.suelo) nueva.suelo = { ...(actual.suelo ?? SIN_SONDAS_SUELO) };
  if (alcance.riego) nueva.bandeja = actual.bandeja ?? null;
  if (alcance.modelos) nueva.modeloClima = actual.modeloClima ?? MODELO_CLIMA_DE_FABRICA;
  if (alcance.clima2) nueva.clima2 = { ...(actual.clima2 ?? CLIMA_2_DE_FABRICA) };
  const grupos = alcance.pines ? ["salidas", "sensores", "i2c"] : ["salidas"];
  let hayAlgo = false;
  for (const clave of Object.keys(cuerpo)) {
    if (grupos.includes(clave)) hayAlgo = true;
    else errores.push({ campo: clave, motivo: "campo desconocido" });
  }
  if (!hayAlgo) errores.push({ campo: "salidas", motivo: "falta: un objeto con lo que cambia (salidas, sensores o i2c)" });

  const salidas = cuerpo.salidas;
  if (salidas !== undefined && salidas !== null && !esObjetoPlano(salidas)) {
    errores.push({ campo: "salidas", motivo: "debe ser un objeto" });
  } else if (esObjetoPlano(salidas)) {
    for (const [id, datos] of Object.entries(salidas)) {
      const campo = `salidas.${id}`;
      let i = nueva.salidas.findIndex((s) => s.id === id);
      if (datos === null && alcance.extras) {
        if (i < 0) errores.push({ campo, motivo: "salida desconocida" });
        else if (i < IDS_ACTUADOR.length) errores.push({ campo, motivo: "las cuatro salidas de siempre no se quitan" });
        else nueva.salidas.splice(i, 1);
        continue;
      }
      if (!esObjetoPlano(datos)) {
        errores.push({ campo, motivo: alcance.extras ? "debe ser un objeto, o null para quitar una salida añadida" : "debe ser un objeto" });
        continue;
      }
      const esNueva = i < 0;
      if (esNueva) {
        if (!alcance.extras) {
          errores.push({ campo, motivo: "salida desconocida" });
          continue;
        }
        if (!idSalidaValido(id)) {
          errores.push({ campo, motivo: `salida desconocida; el id de una salida nueva ${MOTIVO_ID}` });
          continue;
        }
        if (nueva.salidas.length >= MAX_SALIDAS) {
          errores.push({ campo, motivo: `no caben más salidas: como mucho ${MAX_SALIDAS}` });
          continue;
        }
        nueva.salidas.push({ id, funcion: "humedad", conmutador: "sin_declarar", activoBajo: false, pin: -1, pinPulso: null, instalada: true });
        i = nueva.salidas.length - 1;
      }
      const s = nueva.salidas[i];
      const fija = i < IDS_ACTUADOR.length;
      let hayFuncion = false;
      let hayPin = false;
      for (const [nombre, valor] of Object.entries(datos)) {
        const ruta = `${campo}.${nombre}`;
        if (nombre === "conmutador") {
          if (esConmutador(valor)) s.conmutador = valor;
          else errores.push({ campo: ruta, motivo: MOTIVO_CONMUTADOR });
        } else if (nombre === "activo_bajo") {
          if (typeof valor !== "boolean") errores.push({ campo: ruta, motivo: "debe ser true o false" });
          else s.activoBajo = valor;
        } else if (nombre === "pin" && alcance.pines) {
          hayPin = true;
          const p = leerPinApi(valor, ruta, false, errores);
          if (typeof p === "number") s.pin = p;
        } else if (nombre === "pin_pulso" && alcance.pines) {
          const p = leerPinApi(valor, ruta, true, errores);
          if (p !== undefined) s.pinPulso = p;
        } else if (nombre === "funcion" && alcance.extras) {
          hayFuncion = true;
          if (!esFuncionConocida(valor)) errores.push({ campo: ruta, motivo: "debe ser humedad, extraccion, calor, luz, recirculacion, rellenado, riego, secado, frio o co2" });
          else if (!esNueva && valor !== s.funcion) {
            errores.push({ campo: ruta, motivo: "la función de una salida no cambia: quítala y crea otra" });
          } else if (!alcance.funciones.includes(valor)) errores.push({ campo: ruta, motivo: motivoFuncionPosterior(valor) });
          else s.funcion = valor;
        } else if (nombre === "instalada" && alcance.extras) {
          if (fija && !ausentes) {
            errores.push({
              campo: ruta,
              motivo: id === "calentador" ? "se cambia con calentador_instalado en /api/ajustes" : "las cuatro salidas de siempre están siempre instaladas",
            });
          } else if (typeof valor !== "boolean") errores.push({ campo: ruta, motivo: "debe ser true o false" });
          else s.instalada = valor;
        } else if (nombre === "pide_pwm" && alcance.regulables) {
          if (typeof valor !== "boolean") errores.push({ campo: ruta, motivo: "debe ser true o false" });
          else s.pidePwm = valor;
        } else if (nombre === "calienta" && alcance.regulables) {
          if (typeof valor !== "boolean") errores.push({ campo: ruta, motivo: "debe ser true o false" });
          else s.calienta = valor;
        } else if (nombre === "aparato" && alcance.funciones.includes("frio")) {
          if (!esAparatoFrio(valor)) errores.push({ campo: ruta, motivo: "debe ser compresor u otro" });
          else s.aparato = valor;
        } else {
          errores.push({ campo: ruta, motivo: "campo desconocido" });
        }
      }
      if (s.pidePwm === true && !funcionRegulable(s.funcion)) {
        errores.push({ campo: `${campo}.pide_pwm`, motivo: "solo se regulan las salidas de extracción, recirculación y luz" });
      }
      if (esNueva && !hayFuncion) errores.push({ campo: `${campo}.funcion`, motivo: "falta" });
      if (esNueva && !hayPin) errores.push({ campo: `${campo}.pin`, motivo: "falta" });
    }
  }

  if (alcance.pines && cuerpo.sensores !== undefined && cuerpo.sensores !== null) {
    if (!esObjetoPlano(cuerpo.sensores)) errores.push({ campo: "sensores", motivo: "debe ser un objeto" });
    else {
      for (const [nombre, datos] of Object.entries(cuerpo.sensores)) {
        const campo = `sensores.${nombre}`;
        if (nombre === "scd40" && ausentes) {
          // El SCD40 no tiene pin propio (va en el bus I²C): solo si la caja lo lleva.
          if (!esObjetoPlano(datos)) {
            errores.push({ campo, motivo: "debe ser un objeto" });
            continue;
          }
          for (const [dato, valor] of Object.entries(datos)) {
            const ruta = `${campo}.${dato}`;
            if (dato !== "instalado") errores.push({ campo: ruta, motivo: "campo desconocido" });
            else if (typeof valor !== "boolean") errores.push({ campo: ruta, motivo: "debe ser true o false" });
            else nueva.scd40Instalado = valor;
          }
          continue;
        }
        if (nombre === "sht45" && alcance.modelos) {
          // El de temperatura y humedad es obligatorio: solo se dice de qué modelo es.
          if (!esObjetoPlano(datos)) {
            errores.push({ campo, motivo: "debe ser un objeto" });
            continue;
          }
          for (const [dato, valor] of Object.entries(datos)) {
            const ruta = `${campo}.${dato}`;
            if (dato !== "modelo") errores.push({ campo: ruta, motivo: "campo desconocido" });
            else if (!esModeloClima(valor)) errores.push({ campo: ruta, motivo: MOTIVO_MODELO_CLIMA });
            else nueva.modeloClima = valor;
          }
          continue;
        }
        if (nombre === "clima_2" && alcance.clima2 && nueva.clima2) {
          // El segundo de temperatura y humedad: si la caja lo lleva, su modelo y dónde está. Que
          // no comparta dirección con el principal lo mira `validarModelo`.
          if (!esObjetoPlano(datos)) {
            errores.push({ campo, motivo: "debe ser un objeto" });
            continue;
          }
          for (const [dato, valor] of Object.entries(datos)) {
            const ruta = `${campo}.${dato}`;
            if (dato === "instalado") {
              if (typeof valor !== "boolean") errores.push({ campo: ruta, motivo: "debe ser true o false" });
              else nueva.clima2.instalado = valor;
            } else if (dato === "modelo") {
              if (!esModeloClima2(valor)) errores.push({ campo: ruta, motivo: MOTIVO_MODELO_CLIMA_2 });
              else nueva.clima2.modelo = valor;
            } else if (dato === "sitio") {
              if (!esSitioClima(valor)) errores.push({ campo: ruta, motivo: MOTIVO_SITIO_CLIMA });
              else nueva.clima2.sitio = valor;
            } else errores.push({ campo: ruta, motivo: "campo desconocido" });
          }
          continue;
        }
        const sonda = alcance.suelo && esSondaSuelo(nombre) ? nombre : null;
        const bandeja = nombre === "bandeja" && alcance.riego === true;
        if (nombre !== "deposito" && nombre !== "sustrato" && !sonda && !bandeja) {
          errores.push({
            campo,
            motivo: alcance.clima2
              ? "sensor desconocido: deposito, sustrato, sht45, clima_2, scd40, bandeja, suelo_1 o suelo_2"
              : alcance.modelos
              ? "sensor desconocido: deposito, sustrato, sht45, scd40, bandeja, suelo_1 o suelo_2"
              : alcance.riego
              ? "sensor desconocido: deposito, sustrato, scd40, bandeja, suelo_1 o suelo_2"
              : alcance.suelo
              ? "sensor desconocido: deposito, sustrato, scd40, suelo_1 o suelo_2"
              : ausentes
                ? "sensor desconocido: deposito, sustrato o scd40"
                : "sensor desconocido: deposito o sustrato",
          });
          continue;
        }
        if (!esObjetoPlano(datos)) {
          errores.push({ campo, motivo: "debe ser un objeto" });
          continue;
        }
        for (const [dato, valor] of Object.entries(datos)) {
          const ruta = `${campo}.${dato}`;
          if (dato !== "pin") {
            errores.push({ campo: ruta, motivo: "campo desconocido" });
            continue;
          }
          const p = leerPinApi(valor, ruta, sonda !== null || bandeja, errores);
          if (p === undefined) continue;
          if (sonda) nueva.suelo![sonda] = p;
          else if (bandeja) nueva.bandeja = p;
          else if (p !== null) nueva[nombre as "deposito" | "sustrato"] = p;
        }
      }
    }
  }
  if (alcance.pines && cuerpo.i2c !== undefined && cuerpo.i2c !== null) {
    if (!esObjetoPlano(cuerpo.i2c)) errores.push({ campo: "i2c", motivo: "debe ser un objeto" });
    else {
      for (const [nombre, valor] of Object.entries(cuerpo.i2c)) {
        const ruta = `i2c.${nombre}`;
        if (nombre !== "sda" && nombre !== "scl") {
          errores.push({ campo: ruta, motivo: "campo desconocido" });
          continue;
        }
        const p = leerPinApi(valor, ruta, false, errores);
        if (typeof p === "number") nueva[nombre] = p;
      }
    }
  }

  // Lo de conjunto solo si cada dato vale: si no, saldrían errores repetidos o engañosos.
  if (errores.length === 0) {
    if (ausentes) aparcarAusentes(nueva);
    errores.push(...validarModelo(nueva, alcance.funciones));
    if (alcance.depositoSensor === false) errores.push(...erroresRellenadoSinFlotador(actual, nueva));
    const conPwm = salidasConPwm(nueva);
    if (conPwm.length > MAX_PWM) {
      errores.push({
        campo: "salidas",
        motivo: alcance.regulables
          ? `como mucho ${MAX_PWM} salidas reguladas por PWM, y lo piden ${conPwm.length} (${conPwm.join(", ")}): pon pide_pwm a false en las que no haga falta regular`
          : `como mucho ${MAX_PWM} salidas regulables por PWM (ventiladores de renovación con MOSFET activo a nivel alto)`,
      });
    }
  }
  return errores.length > 0 ? { ok: false, detalles: errores } : { ok: true, modelo: nueva };
}

function mismaSalida(a: SalidaModelo, b: SalidaModelo): boolean {
  return (
    a.id === b.id &&
    a.funcion === b.funcion &&
    a.conmutador === b.conmutador &&
    a.activoBajo === b.activoBajo &&
    a.pin === b.pin &&
    a.pinPulso === b.pinPulso &&
    a.instalada === b.instalada &&
    pidePwm(a) === pidePwm(b) &&
    (a.calienta ?? false) === (b.calienta ?? false) &&
    aparatoDe(a.aparato) === aparatoDe(b.aparato)
  );
}

export function mismoModelo(a: ModeloComposicion, b: ModeloComposicion): boolean {
  return (
    a.salidas.length === b.salidas.length &&
    a.salidas.every((s, i) => mismaSalida(s, b.salidas[i])) &&
    a.deposito === b.deposito &&
    a.sustrato === b.sustrato &&
    a.sda === b.sda &&
    a.scl === b.scl &&
    llevaScd40(a) === llevaScd40(b) &&
    (a.bandeja ?? null) === (b.bandeja ?? null) &&
    (a.modeloClima ?? MODELO_CLIMA_DE_FABRICA) === (b.modeloClima ?? MODELO_CLIMA_DE_FABRICA) &&
    mismoClima2(a.clima2, b.clima2) &&
    IDS_SONDAS_SUELO.every((id) => (a.suelo?.[id] ?? null) === (b.suelo?.[id] ?? null))
  );
}

/**
 * El cuerpo mínimo de `PUT /api/composicion` para pasar de `actual` a `deseado`: las salidas
 * que cambian con sus campos que cambian, las nuevas con todo lo que no es de fábrica (y su
 * `funcion` y `pin`), las que desaparecen a `null`, y los pines de los sensores que cambian.
 * Con `piezasAusentes` en `deseado`, también `instalada` de las cuatro de siempre y
 * `sensores.scd40.instalado`. `null` si no cambia nada. El orden de las añadidas no se puede cambiar: una nueva va detrás.
 */
export function cambioDeModelo(actual: ModeloComposicion, deseado: ModeloComposicion): CambioComposicion | null {
  const salidas: Record<string, CambioSalidaComposicion | null> = {};
  for (const s of actual.salidas) {
    if (!deseado.salidas.some((d) => d.id === s.id)) salidas[s.id] = null;
  }
  for (const d of deseado.salidas) {
    const a = actual.salidas.find((s) => s.id === d.id);
    const fija = esIdFijo(d.id);
    const cambio: CambioSalidaComposicion = {};
    if (!a) {
      cambio.funcion = d.funcion;
      cambio.pin = d.pin;
      if (d.conmutador !== "sin_declarar") cambio.conmutador = d.conmutador;
      if (d.activoBajo) cambio.activo_bajo = true;
      if (d.pinPulso !== null) cambio.pin_pulso = d.pinPulso;
      if (!d.instalada) cambio.instalada = false;
    } else {
      if (a.conmutador !== d.conmutador) cambio.conmutador = d.conmutador;
      if (a.activoBajo !== d.activoBajo) cambio.activo_bajo = d.activoBajo;
      if (a.pin !== d.pin) cambio.pin = d.pin;
      if (a.pinPulso !== d.pinPulso) cambio.pin_pulso = d.pinPulso;
      if ((!fija || deseado.piezasAusentes) && a.instalada !== d.instalada) cambio.instalada = d.instalada;
    }
    if (pidePwm(d) !== (a ? pidePwm(a) : pidePwmDeFabrica(d.funcion))) cambio.pide_pwm = pidePwm(d);
    if ((d.calienta ?? false) !== (a?.calienta ?? false)) cambio.calienta = d.calienta ?? false;
    if (aparatoDe(d.aparato) !== aparatoDe(a?.aparato)) cambio.aparato = aparatoDe(d.aparato);
    if (Object.keys(cambio).length > 0) salidas[d.id] = cambio;
  }
  const cuerpo: CambioComposicion = {};
  if (Object.keys(salidas).length > 0) cuerpo.salidas = salidas;
  const sensores: NonNullable<CambioComposicion["sensores"]> = {};
  if (actual.deposito !== deseado.deposito) sensores.deposito = { pin: deseado.deposito };
  if (actual.sustrato !== deseado.sustrato) sensores.sustrato = { pin: deseado.sustrato };
  if (deseado.piezasAusentes && llevaScd40(actual) !== llevaScd40(deseado)) sensores.scd40 = { instalado: llevaScd40(deseado) };
  for (const id of IDS_SONDAS_SUELO) {
    const pin = deseado.suelo?.[id] ?? null;
    if (deseado.suelo && (actual.suelo?.[id] ?? null) !== pin) sensores[id] = { pin };
  }
  if (deseado.bandeja !== undefined && (actual.bandeja ?? null) !== deseado.bandeja) sensores.bandeja = { pin: deseado.bandeja };
  if (deseado.modeloClima && (actual.modeloClima ?? MODELO_CLIMA_DE_FABRICA) !== deseado.modeloClima) {
    sensores.sht45 = { modelo: deseado.modeloClima };
  }
  if (deseado.clima2 && !mismoClima2(actual.clima2, deseado.clima2)) {
    const antes = actual.clima2 ?? CLIMA_2_DE_FABRICA;
    const cambio: NonNullable<typeof sensores.clima_2> = {};
    if (antes.instalado !== deseado.clima2.instalado) cambio.instalado = deseado.clima2.instalado;
    if (antes.modelo !== deseado.clima2.modelo) cambio.modelo = deseado.clima2.modelo;
    if (antes.sitio !== deseado.clima2.sitio) cambio.sitio = deseado.clima2.sitio;
    sensores.clima_2 = cambio;
  }
  if (Object.keys(sensores).length > 0) cuerpo.sensores = sensores;
  const i2c: NonNullable<CambioComposicion["i2c"]> = {};
  if (actual.sda !== deseado.sda) i2c.sda = deseado.sda;
  if (actual.scl !== deseado.scl) i2c.scl = deseado.scl;
  if (Object.keys(i2c).length > 0) cuerpo.i2c = i2c;
  return Object.keys(cuerpo).length > 0 ? cuerpo : null;
}

/**
 * `GET /api/composicion` de un modelo (lo usa el simulador). `pwmEnPines` dice qué salidas se
 * regulan ahora mismo (lo configurado al arrancar); `calentadorInstalado`, el ajuste. Sin
 * `piezasAusentes` en el modelo, los atomizadores y el ventilador de siempre salen siempre
 * instalados y no hay `sensores.scd40`, como en un firmware anterior al 0.31.0. Con
 * `regulables` (capacidad `luz_regulable`), `pide_pwm` y `calienta` en las salidas que los llevan.
 */
export function modeloAJson(
  m: ModeloComposicion,
  pwmEnPines: (id: string) => boolean,
  calentadorInstalado: boolean,
  funciones: readonly string[] = FUNCIONES_BASICAS,
  regulables = false,
): ComposicionEstacion {
  const salidas = {} as ComposicionEstacion["salidas"];
  m.salidas.forEach((s, i) => {
    const fija = i < IDS_ACTUADOR.length;
    salidas[s.id] = {
      conmutador: s.conmutador,
      activo_bajo: s.activoBajo,
      admite_pwm: admitePwm(s.conmutador, s.activoBajo),
      pwm: pwmEnPines(s.id),
      pin: s.pin,
      instalada: s.id === "calentador" ? calentadorInstalado : fija && !m.piezasAusentes ? true : s.instalada,
      funcion: s.funcion,
      fija,
      ...(s.funcion === "humedad" ? { pin_pulso: s.pinPulso } : {}),
      ...(regulables && funcionRegulable(s.funcion) ? { pide_pwm: pidePwm(s) } : {}),
      ...(regulables && s.funcion === "luz" ? { calienta: s.calienta ?? false } : {}),
      ...(s.funcion === "frio" ? { aparato: aparatoDe(s.aparato) } : {}),
    };
  });
  return {
    salidas,
    sensores: {
      deposito: { pin: m.deposito },
      sustrato: { pin: m.sustrato },
      ...(m.modeloClima ? { sht45: { modelo: m.modeloClima } } : {}),
      ...(m.clima2 ? { clima_2: { ...m.clima2 } } : {}),
      ...(m.piezasAusentes ? { scd40: { instalado: llevaScd40(m) } } : {}),
      ...(m.suelo ? { suelo_1: { pin: m.suelo.suelo_1 }, suelo_2: { pin: m.suelo.suelo_2 } } : {}),
      ...(m.bandeja !== undefined ? { bandeja: { pin: m.bandeja } } : {}),
    },
    i2c: { sda: m.sda, scl: m.scl },
    limites: { salidas: MAX_SALIDAS, pwm: MAX_PWM },
    funciones: [...funciones],
  };
}

/**
 * Lo que se guarda en la NVS (`{"v":2,…}`, `serializar_composicion`) y en el archivo del
 * simulador. Con `piezasAusentes`, lo que la caja no lleva va en `ausentes` (los atomizadores,
 * el ventilador y `scd40`; el calentador no: lo dicen los ajustes) y solo si falta algo: una
 * composición con todo instalado se escribe igual que antes del 0.31.0. `pide_pwm` y `calienta`
 * (0.34.0), solo si no son lo de fábrica; un firmware anterior no los lee. El deshumidificador
 * (0.39.0), el aparato de frío (0.40.0) y la válvula de CO₂ (0.41.0) van aparte, en `extras_nuevas` y con su `sitio` entre las
 * añadidas: dentro de `extras`, un firmware anterior daría por inválida la composición entera.
 */
export function modeloParaGuardar(m: ModeloComposicion) {
  const fijas = m.salidas.slice(0, IDS_ACTUADOR.length);
  const ausentes = m.piezasAusentes
    ? [...fijas.filter((s) => s.id !== "calentador" && !s.instalada).map((s) => s.id), ...(llevaScd40(m) ? [] : ["scd40"])]
    : [];
  const pide = (s: SalidaModelo) => (pidePwm(s) !== pidePwmDeFabrica(s.funcion) ? { pide_pwm: pidePwm(s) } : {});
  const anadidas = m.salidas.slice(IDS_ACTUADOR.length);
  const extra = (s: SalidaModelo) => ({
    id: s.id,
    funcion: s.funcion,
    conmutador: s.conmutador,
    activo_bajo: s.activoBajo,
    pin: s.pin,
    pulso: s.pinPulso ?? -1,
    instalada: s.instalada,
    ...pide(s),
    ...(s.calienta ? { calienta: true } : {}),
    ...(s.funcion === "frio" ? { aparato: aparatoDe(s.aparato) } : {}),
  });
  const enNuevas = (s: SalidaModelo) => s.funcion === "secado" || s.funcion === "frio" || s.funcion === "co2";
  const nuevas = anadidas.flatMap((s, sitio) => (enNuevas(s) ? [{ sitio, ...extra(s) }] : []));
  return {
    v: 2 as const,
    conmutadores: Object.fromEntries(fijas.map((s) => [s.id, s.conmutador])),
    fijas: Object.fromEntries(fijas.map((s) => [s.id, { pin: s.pin, pulso: s.pinPulso ?? -1, ...pide(s) }])),
    extras: anadidas.filter((s) => !enNuevas(s)).map(extra),
    ...(nuevas.length > 0 ? { extras_nuevas: nuevas } : {}),
    sensores: {
      deposito: m.deposito,
      sustrato: m.sustrato,
      sda: m.sda,
      scl: m.scl,
      ...Object.fromEntries(IDS_SONDAS_SUELO.flatMap((id) => (typeof m.suelo?.[id] === "number" ? [[id, m.suelo[id]]] : []))),
      ...(typeof m.bandeja === "number" ? { bandeja: m.bandeja } : {}),
      // Solo si no es el de fábrica: así una caja con SHT45 se guarda igual que antes.
      ...(m.modeloClima && m.modeloClima !== MODELO_CLIMA_DE_FABRICA ? { clima: m.modeloClima } : {}),
      // Solo si la caja lo lleva: sin él se guarda igual que antes del 0.48.0.
      ...(m.clima2?.instalado ? { clima_2: { modelo: m.clima2.modelo, sitio: m.clima2.sitio } } : {}),
    },
    ...(ausentes.length > 0 ? { ausentes } : {}),
  };
}

/**
 * Lee la composición guardada: la `v:1` (solo conmutadores, pines de fábrica) o la `v:2`.
 * `null` si no se entiende o no pasa `validarModelo` (como `composicion_desde_texto`). La
 * polaridad de las cuatro de siempre no está aquí: es `activasBajo`.
 *
 * Con `piezasAusentes` (un firmware con esa capacidad) lee además la lista `ausentes` y toma
 * del ajuste `calentador_instalado` si hay calentador, que la composición guardada no dice: si
 * con él instalado su pin choca con otro (lo activó un firmware anterior), no vale. Sin ese
 * argumento `ausentes` se ignora, como hace un firmware anterior: todo instalado. Lo mismo con
 * `regulables` a `false` y `pide_pwm` y `calienta`. Con `conSuelo`, los pines de las sondas de suelo, y
 * con `conBandeja`, el del flotador de la bandeja; con `conModelos`, el modelo del sensor de
 * temperatura y humedad (`sensores.clima`); con `conClima2`, el segundo (`sensores.clima_2`), que
 * si no se entiende o compartiría dirección con el principal se da por no instalado, sin
 * invalidar lo demás.
 */
export function leerModeloGuardado(
  v: unknown,
  activasBajo: readonly IdActuador[] = [],
  funciones: readonly string[] = FUNCIONES_BASICAS,
  piezasAusentes?: { calentadorInstalado: boolean },
  regulables = true,
  conSuelo = false,
  conBandeja = false,
  conModelos = false,
  conClima2 = false,
): ModeloComposicion | null {
  const conmutadores = leerComposicionGuardada(v);
  if (!conmutadores) return null;
  const m = modeloDeFabrica(conmutadores, activasBajo);
  if (piezasAusentes) {
    m.piezasAusentes = true;
    m.scd40Instalado = true;
    m.salidas[IDS_ACTUADOR.indexOf("calentador")].instalada = piezasAusentes.calentadorInstalado;
  }
  const o = v as Record<string, unknown>;
  const entero = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x);
  if (esObjetoPlano(o.fijas)) {
    for (const s of m.salidas) {
      const f = o.fijas[s.id];
      if (!esObjetoPlano(f)) continue;
      if (f.pin !== undefined) {
        if (!entero(f.pin)) return null;
        s.pin = f.pin;
      }
      if (f.pulso !== undefined) {
        if (!entero(f.pulso)) return null;
        s.pinPulso = f.pulso < 0 ? null : f.pulso;
      }
      if (regulables && f.pide_pwm !== undefined && f.pide_pwm !== null) {
        if (typeof f.pide_pwm !== "boolean") return null;
        s.pidePwm = f.pide_pwm;
      }
    }
  }
  const listas = [o.extras, o.extras_nuevas].map((l) => (Array.isArray(l) ? l : []));
  for (const [i, lista] of listas.entries()) {
    for (const e of lista) {
      // En `extras_nuevas`, una función que este firmware no conoce: solo se pierde esa salida.
      if (i === 1 && esObjetoPlano(e) && typeof e.funcion === "string" && !funciones.includes(e.funcion)) continue;
      if (!esObjetoPlano(e) || typeof e.id !== "string" || !esFuncionConocida(e.funcion) || !esConmutador(e.conmutador)) return null;
      if (typeof e.activo_bajo !== "boolean" || typeof e.instalada !== "boolean" || !entero(e.pin)) return null;
      const pulso = e.pulso === undefined || e.pulso === null ? -1 : e.pulso;
      if (!entero(pulso)) return null;
      const propios: Pick<SalidaModelo, "pidePwm" | "calienta"> = {};
      if (regulables) {
        for (const [clave, campo] of [["pide_pwm", "pidePwm"], ["calienta", "calienta"]] as const) {
          const valor = e[clave];
          if (valor === undefined || valor === null) continue;
          if (typeof valor !== "boolean") return null;
          propios[campo] = valor;
        }
      }
      let sitio = m.salidas.length;
      if (i === 1) {
        if (!entero(e.sitio) || e.sitio < 0) return null;
        sitio = Math.min(IDS_ACTUADOR.length + e.sitio, m.salidas.length);
      }
      m.salidas.splice(sitio, 0, {
        id: e.id,
        funcion: e.funcion,
        conmutador: e.conmutador,
        activoBajo: e.activo_bajo,
        pin: e.pin,
        pinPulso: pulso < 0 ? null : pulso,
        instalada: e.instalada,
        ...propios,
        // Lo que no se entienda se trata como un compresor, que solo añade apagado y espera.
        ...(e.funcion === "frio" ? { aparato: aparatoDe(e.aparato) } : {}),
      });
    }
  }
  if (esObjetoPlano(o.sensores)) {
    for (const k of ["deposito", "sustrato", "sda", "scl"] as const) {
      const p = o.sensores[k];
      if (p === undefined) continue;
      if (!entero(p)) return null;
      m[k] = p;
    }
    if (conSuelo) {
      m.suelo = { ...SIN_SONDAS_SUELO };
      for (const id of IDS_SONDAS_SUELO) {
        const p = o.sensores[id];
        if (p === undefined || p === null) continue;
        if (!entero(p)) return null;
        m.suelo[id] = p;
      }
    }
  }
  if (conBandeja) {
    m.bandeja = null;
    const p = esObjetoPlano(o.sensores) ? o.sensores.bandeja : null;
    if (p !== undefined && p !== null) {
      if (!entero(p)) return null;
      m.bandeja = p;
    }
  }
  if (conModelos) {
    m.modeloClima = MODELO_CLIMA_DE_FABRICA;
    const clima = esObjetoPlano(o.sensores) ? o.sensores.clima : null;
    if (clima !== undefined && clima !== null) {
      if (!esModeloClima(clima)) return null;
      m.modeloClima = clima;
    }
  }
  if (conClima2) {
    m.clima2 = { ...CLIMA_2_DE_FABRICA };
    const segundo = esObjetoPlano(o.sensores) ? o.sensores.clima_2 : null;
    if (esObjetoPlano(segundo) && esModeloClima2(segundo.modelo) && esSitioClima(segundo.sitio)) {
      const leido = { instalado: true, modelo: segundo.modelo, sitio: segundo.sitio };
      if (!errorClima2({ modeloClima: m.modeloClima, clima2: leido })) m.clima2 = leido;
    }
  }
  if (piezasAusentes && o.ausentes !== undefined && o.ausentes !== null) {
    if (!Array.isArray(o.ausentes)) return null;
    for (const id of o.ausentes) {
      if (typeof id !== "string") return null;
      if (id === "scd40") m.scd40Instalado = false;
      else if (id !== "calentador") {
        const s = m.salidas.slice(0, IDS_ACTUADOR.length).find((x) => x.id === id);
        if (s) s.instalada = false;
      }
      // Lo demás es de un firmware posterior: no es de lo que este conoce.
    }
  }
  return validarModelo(m, funciones).length === 0 ? m : null;
}
export { compartenDireccion, direccionesClima2 } from "./modelos-sensor";
