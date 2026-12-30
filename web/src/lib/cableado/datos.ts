// Fuente única del cableado de una caja: componentes, bornes y conexiones. De aquí salen
// los esquemas SVG (svg.ts), la tabla de conexiones (tabla.ts), la lista de materiales
// (materiales.ts), los pasos de montaje (pasos.ts), los archivos de docs/esquemas/
// (archivos.ts, `npm run esquemas`), el configurador de /referencia/cableado y el «Armado» de cada
// estación.
//
// Una caja se describe con una `Configuracion`: una lista de salidas (función, carga del
// catálogo, conmutador, polaridad, pin y pin del pulso) y los sensores opcionales. Cada
// salida se dibuja con la plantilla de su carga (atomizador con su placa y su disco; motor
// con su diodo; carga resistiva) y con lo que la conmuta (`montajeDe`). Las variantes de
// /referencia/cableado y de docs/esquemas/ son preajustes: configuraciones concretas (`configuracionDe`).
//
// Es una PROPUESTA a confirmar con la placa de expansión y los módulos reales, igual que
// la tabla de pines de docs/hardware.md. Refleja su sección «Etapa de potencia y
// alimentación»: si cambia una, cambia la otra.

import { DIRECCIONES_CLIMA, direccionesClima2, nombreModelo, type ModeloClima, type ModeloClima2, type SitioClima } from "@/lib/api-estacion/modelos-sensor";
import type { PinesSuelo } from "@/lib/api-estacion/composicion";
import { IDS_SONDAS_SUELO, type IdSondaSuelo } from "@/lib/api-estacion/suelo";
import { IDS_ACTUADOR, nombreSalida, type Conmutador, type FuncionConocida } from "@/lib/api-estacion/tipos";
import { piezaCarga, type PiezaCarga } from "@/lib/componentes/catalogo";
import { textoFuente, textoFusible, presupuestoDe } from "./corriente";

/**
 * GPIO de la estación, con el nombre de su constante en `firmware/include/config.h`.
 * Los números se escriben aquí una sola vez; `tests/cableado.test.ts` falla si alguno deja
 * de coincidir con el firmware. Son los de fábrica: la composición de cada placa puede
 * moverlos (capacidad `composicion_pines`).
 */
export const GPIO = {
  PIN_I2C_SDA: 21,
  PIN_I2C_SCL: 22,
  PIN_ATOMIZADOR_A: 25,
  PIN_ATOMIZADOR_B: 26,
  PIN_VENTILADOR: 27,
  PIN_CALENTADOR: 33,
  PIN_BOTON_ATOMIZADOR_A: 18,
  PIN_BOTON_ATOMIZADOR_B: 19,
  /** Entrada del sensor opcional de nivel del depósito (interruptor de flotador). */
  PIN_NIVEL_DEPOSITO: 32,
  /** Hilo de datos de la sonda opcional de temperatura del sustrato (DS18B20). */
  PIN_SONDA_SUSTRATO: 4,
  /** Botón BOOT de la propia placa: no se cablea, pero su GPIO queda ocupado. */
  PIN_BOTON_PORTAL: 0,
} as const;

export type NombrePin = keyof typeof GPIO;

/** Los pines del bus y de los sensores opcionales: los que no son de una salida. */
export type PinSensor = "PIN_I2C_SDA" | "PIN_I2C_SCL" | "PIN_NIVEL_DEPOSITO" | "PIN_SONDA_SUSTRATO";

/** Direcciones I²C de los sensores de fábrica (las de los otros modelos, `DIRECCIONES_CLIMA`). */
export const I2C = { sht45: 0x44, scd40: 0x62 } as const;

export const VARIANTES = [
  {
    id: "base",
    nombre: "Base",
    titulo: "caja base, sin calentador",
    descripcion: "Dos sensores, dos atomizadores y el ventilador. La caja no lleva calentador.",
  },
  {
    id: "con-calentador",
    nombre: "Con calentador",
    titulo: "caja con calentador",
    descripcion: "La caja base más el calentador de dos almohadillas, con su MOSFET en el GPIO 33.",
  },
  {
    id: "atomizador-por-pulso",
    nombre: "Atomizador por pulso",
    titulo: "placas de atomizador que piden pulsar su botón",
    descripcion:
      "La caja base más un contacto en paralelo con el botón de cada placa de atomizador (GPIO 18 y 19), " +
      "para las placas que no nebulizan al recibir alimentación (ATOMIZADOR_POR_PULSO en config.h). " +
      "Si la caja lleva calentador, se añade igual que en la variante «con calentador».",
  },
  {
    id: "sensor-deposito",
    nombre: "Con sensor de nivel",
    titulo: "depósito con sensor de nivel (flotador)",
    descripcion:
      "La caja base más un interruptor de flotador en el depósito, entre el GPIO 32 y masa, que cierra cuando " +
      "hay agua: sin agua los atomizadores se apagan (ajuste «deposito_sensor»). Es opcional y se añade igual " +
      "a las otras variantes.",
  },
  {
    id: "sonda-sustrato",
    nombre: "Con sonda del sustrato",
    titulo: "sonda de temperatura del sustrato (DS18B20)",
    descripcion:
      "La caja base más una sonda DS18B20 clavada en el sustrato: datos en el GPIO 4, alimentada a 3,3 V y con " +
      "una resistencia de 4,7 kΩ entre datos y 3,3 V. Solo informa, no interviene en el control (ajuste " +
      "«sonda_sustrato»). Es opcional y se añade igual a las otras variantes.",
  },
  {
    id: "con-reles-ky019",
    nombre: "Con relés KY-019",
    titulo: "caja con calentador y relés KY-019 en las cuatro salidas",
    descripcion:
      "La caja con calentador, pero con un módulo de relé KY-019 en cada salida en lugar de un MOSFET, como " +
      "las cajas del proyecto: S al GPIO (nivel alto = encendido), + al 5V de la placa, − a masa y la carga " +
      "entre COM y NO. Un relé no se regula por PWM: el ventilador y la luz van siempre al 100 %.",
  },
  {
    id: "propagador",
    nombre: "Propagador",
    titulo: "propagador con cúpula, para esquejes y plantel",
    descripcion:
      "Una bandeja con cúpula: la humedad la guarda la tapa, así que no lleva atomizadores, ventilador ni sensor de " +
      "CO₂. Un SHT45 dentro de la cúpula, el calentador bajo la bandeja (GPIO 33) y una tira LED de 5 V con horario " +
      "(GPIO 13). Necesita el firmware 0.31.0 para declarar lo que no lleva.",
  },
  {
    id: "microgreens",
    nombre: "Bandejas de microgreens",
    titulo: "bandejas de microgreens",
    descripcion:
      "Bandejas de brotes bajo luz: el ventilador (GPIO 27) renueva el aire para que no salga moho y una tira LED de " +
      "5 V con horario (GPIO 13) hace el día. Sin atomizadores, calentador ni sensor de CO₂. Necesita el firmware " +
      "0.31.0 para declarar lo que no lleva.",
  },
  {
    id: "armario-plantas",
    nombre: "Armario de plantas",
    titulo: "armario de plantas con luz y extracción",
    descripcion:
      "Un armario con macetas: luz de 12 V con horario y brillo regulable (GPIO 13), extracción (GPIO 27) que también " +
      "baja el calor y la humedad, SHT45, SCD40 y una sonda de humedad del suelo (GPIO 34). Sin atomizadores ni " +
      "calentador. Necesita el firmware 0.36.0; la bomba de riego se añade en el configurador (0.37.0).",
  },
] as const;

export type Variante = (typeof VARIANTES)[number]["id"];

/** Las cajas para plantas y brotes: no son la caja de setas con algo más, sino otras piezas. */
export const VARIANTES_PLANTAS = ["propagador", "microgreens", "armario-plantas"] as const satisfies readonly Variante[];
export type VariantePlantas = (typeof VARIANTES_PLANTAS)[number];

const esDePlantas = (v: Variante): v is VariantePlantas => (VARIANTES_PLANTAS as readonly Variante[]).includes(v);

/** GPIO de la luz de esas cajas: libre en la placa de fábrica (el mismo del simulador). */
const PIN_LUZ = 13;
/** GPIO de la primera sonda de humedad del suelo: solo de entrada. */
const PIN_SUELO = 34;

export function esVariante(valor: unknown): valor is Variante {
  return VARIANTES.some((v) => v.id === valor);
}

export function datosVariante(variante: Variante) {
  return VARIANTES.find((v) => v.id === variante)!;
}

/** Las cuatro salidas de siempre, con los mismos nombres que `IDS_ACTUADOR` de la API. */
export const IDS_SALIDA = IDS_ACTUADOR;
export type IdSalida = (typeof IDS_SALIDA)[number];

/** Constante de config.h del pin de cada salida de siempre. */
export const PIN_DE_SALIDA: Record<IdSalida, NombrePin> = {
  atomizador_a: "PIN_ATOMIZADOR_A",
  atomizador_b: "PIN_ATOMIZADOR_B",
  ventilador: "PIN_VENTILADOR",
  calentador: "PIN_CALENTADOR",
};

/** Constante de config.h del contacto del botón de cada atomizador de siempre. */
const PIN_DE_PULSO: Partial<Record<IdSalida, NombrePin>> = {
  atomizador_a: "PIN_BOTON_ATOMIZADOR_A",
  atomizador_b: "PIN_BOTON_ATOMIZADOR_B",
};

/** Lo que se sabe de cómo se activa una salida: con eso se decide qué se dibuja. */
interface Activacion {
  /** Se activa con el pin a nivel bajo. */
  activoBajo: boolean;
  /**
   * Qué la conmuta, si se sabe (capacidad `composicion`). Sin él, o `sin_declarar`, se dibuja
   * con la regla de antes: activa a nivel bajo, un módulo de relé; si no, un MOSFET.
   */
  conmutador?: Conmutador;
}

/** Una salida en una caja: la unidad del esquema, de la lista de materiales y de los pasos. */
export interface SalidaDeCaja extends Activacion {
  /** El de la API: los cuatro de siempre (`IDS_SALIDA`) o el de una salida añadida. */
  id: string;
  funcion: FuncionConocida;
  /** La pieza del catálogo que enciende (`PIEZAS_CARGA`). */
  carga: string;
  conmutador: Conmutador;
  /**
   * La pieza del catálogo que la conmuta (`PIEZAS_CONMUTADOR`), si se sabe: con `ky-019`, el
   * módulo se rotula con sus bornes (S, + y −).
   */
  modulo?: string;
  /** Su GPIO. */
  pin: number;
  /** GPIO del contacto del botón de su placa (atomizador por pulso); `null` sin pulso. */
  pinPulso: number | null;
  /** La caja la lleva: una salida sin instalar no se dibuja ni se compra. */
  instalada: boolean;
  /** Se regula por PWM (un ventilador o una luz con un MOSFET activo a nivel alto). */
  pwm: boolean;
  /** Canal LEDC del PWM, si se sabe. */
  canal?: number | null;
}

/**
 * Cómo está montada una caja: de aquí sale su esquema, su lista de materiales y sus pasos.
 * Las salidas, en el orden de la composición (las cuatro de siempre primero).
 */
export interface Configuracion {
  salidas: SalidaDeCaja[];
  /** Sensor de nivel del depósito (interruptor de flotador). */
  flotador: boolean;
  /** Sonda de temperatura del sustrato (DS18B20). */
  sonda: boolean;
  /**
   * Sensor de CO₂ (SCD40). Solo se pone a `false` en una caja declarada sin él (capacidad
   * `piezas_ausentes`, firmware 0.31.0); si falta, la caja lo lleva. El SHT45 va siempre.
   */
  scd40?: boolean;
  /** Modelo del sensor de temperatura y humedad (firmware 0.38.0); si falta, un SHT45. */
  modeloClima?: ModeloClima;
  /** Su dirección I²C, si la placa la ha dicho; si falta, la primera de su modelo. */
  direccionClima?: number;
  /** Modelo del sensor de CO₂ (`scd41`); si falta, un SCD40. */
  modeloCo2?: string;
  /** GPIO de cada sonda de humedad del suelo (`null`, no la lleva). Si falta, ninguna. */
  suelo?: PinesSuelo;
  /** GPIO del flotador de la bandeja del riego (`null` o sin él, no lo lleva). */
  bandeja?: number | null;
  /** El segundo sensor de temperatura y humedad (firmware 0.48.0); si falta, la caja no lo lleva. */
  clima2?: Clima2DeCaja;
  /** GPIO del bus y de los sensores opcionales cuando no son los de fábrica (`GPIO`). */
  pines?: Partial<Record<PinSensor, number>>;
}

/**
 * El segundo sensor de temperatura y humedad de una caja: en el mismo bus I²C que el principal,
 * en otra dirección. Solo informa (docs/hardware.md, «Segundo sensor de temperatura y humedad»).
 */
export interface Clima2DeCaja {
  modelo: ModeloClima2;
  /** Dónde está; si falta, en la caja. */
  sitio?: SitioClima;
  /** Su dirección I²C, si la placa la ha dicho; si falta, la primera en la que se busca. */
  direccion?: number;
}

/** Una de las cuatro salidas de siempre en la forma de antes (la ficha de una placa). */
export interface SalidaConfigurada extends Activacion {
  /** La caja la lleva: una salida sin instalar no se dibuja. */
  instalada: boolean;
  /** Se regula por PWM (hoy, solo el ventilador con MOSFET). */
  pwm: boolean;
  /** Canal LEDC del PWM, si se sabe. */
  canal?: number | null;
}

/**
 * La forma de antes, con las cuatro salidas fijas por nombre: la que saca
 * src/lib/esquema-placa.ts de la ficha de una placa. `esquemaDe` la acepta y la pasa a lista.
 */
export interface ConfiguracionFija {
  salidas: Record<IdSalida, SalidaConfigurada>;
  /** Placas de atomizador que piden pulsar su botón (ATOMIZADOR_POR_PULSO). */
  porPulso: boolean;
  flotador: boolean;
  sonda: boolean;
  /** `false` en una caja declarada sin SCD40; si falta, lo lleva. */
  scd40?: boolean;
  /** Modelo del sensor de temperatura y humedad (firmware 0.38.0); si falta, un SHT45. */
  modeloClima?: ModeloClima;
  /** Su dirección I²C, si la placa la ha dicho; si falta, la primera de su modelo. */
  direccionClima?: number;
  /** Modelo del sensor de CO₂ (`scd41`); si falta, un SCD40. */
  modeloCo2?: string;
  /** GPIO de cada sonda de humedad del suelo; si falta, ninguna. */
  suelo?: PinesSuelo;
  /** El segundo sensor de temperatura y humedad; si falta, la caja no lo lleva. */
  clima2?: Clima2DeCaja;
  /** GPIO de cada pin cuando no es el de fábrica (`GPIO`). */
  pines?: Partial<Record<NombrePin, number>>;
}

/** Qué se dibuja en el sitio del conmutador de una salida. */
export type Montaje = "mosfet" | "rele" | "ssr";

/**
 * Lo que se dibuja para conmutar una salida: lo que diga su conmutador y, si no se sabe o
 * está sin declarar, la regla de antes (activa a nivel bajo, un relé; si no, un MOSFET).
 */
export function montajeDe(salida: Activacion): Montaje {
  switch (salida.conmutador) {
    case "rele":
    case "ssr":
    case "mosfet":
      return salida.conmutador;
    default:
      return salida.activoBajo ? "rele" : "mosfet";
  }
}

/** La carga de cada función si no se dice otra: la de la caja de siempre. */
export const CARGA_POR_DEFECTO: Record<FuncionConocida, string> = {
  humedad: "atomizador",
  extraccion: "ventilador-usb",
  calor: "almohadilla-calefactora",
  luz: "tira-led-5v",
  recirculacion: "ventilador-interior",
  rellenado: "bomba-5v",
  riego: "bomba-riego-5v",
  secado: "enchufe-rele",
  frio: "enchufe-frio",
  co2: "electrovalvula-co2-12v",
};

/** La pieza de la carga de una salida (la de su función si no es del catálogo). */
export function cargaDe(s: Pick<SalidaDeCaja, "carga" | "funcion">): PiezaCarga {
  const p = piezaCarga(s.carga);
  return p && p.funcion === s.funcion ? p : piezaCarga(CARGA_POR_DEFECTO[s.funcion])!;
}

/** Cómo se dibuja la carga: un atomizador (placa y disco), un motor (con su diodo) o una carga resistiva. */
export type Plantilla = "atomizador" | "motor" | "resistiva";

export function plantillaDe(s: Pick<SalidaDeCaja, "carga" | "funcion">): Plantilla {
  const p = cargaDe(s);
  return p.funcion === "humedad" ? "atomizador" : p.diodo ? "motor" : "resistiva";
}

/** Lleva contacto de botón: un atomizador con su pin de pulso. */
export function conPulso(s: Pick<SalidaDeCaja, "funcion" | "pinPulso">): boolean {
  return s.funcion === "humedad" && s.pinPulso !== null;
}

/** La salida de siempre `id` de una caja con MOSFET, en su pin de fábrica. */
function salidaDeFabrica(id: IdSalida, cambios: Partial<SalidaDeCaja> = {}): SalidaDeCaja {
  const funcion = ({ atomizador_a: "humedad", atomizador_b: "humedad", ventilador: "extraccion", calentador: "calor" } as const)[id];
  return {
    id,
    funcion,
    carga: CARGA_POR_DEFECTO[funcion],
    conmutador: "mosfet",
    modulo: "mosfet-modulo",
    activoBajo: false,
    pin: GPIO[PIN_DE_SALIDA[id]],
    pinPulso: null,
    instalada: true,
    pwm: false,
    ...cambios,
  };
}

/** Una caja de plantas: de las salidas de siempre, las que lleva, y su luz. */
function configuracionDePlantas(variante: VariantePlantas): Configuracion {
  const lleva: Record<VariantePlantas, readonly IdSalida[]> = {
    propagador: ["calentador"],
    microgreens: ["ventilador"],
    "armario-plantas": ["ventilador"],
  };
  const armario = variante === "armario-plantas";
  const luz: SalidaDeCaja = {
    id: "luz",
    funcion: "luz",
    carga: armario ? "tira-led-12v" : "tira-led-5v",
    conmutador: "mosfet",
    modulo: "mosfet-modulo",
    activoBajo: false,
    pin: PIN_LUZ,
    pinPulso: null,
    instalada: true,
    pwm: false,
  };
  return {
    salidas: [...IDS_SALIDA.map((id) => salidaDeFabrica(id, { instalada: lleva[variante].includes(id) })), luz],
    flotador: false,
    sonda: false,
    ...(armario ? { suelo: { suelo_1: PIN_SUELO, suelo_2: null } } : { scd40: false }),
  };
}

/** La configuración de cada preajuste: la caja base más lo que añade o, en las de plantas, sus piezas. */
export function configuracionDe(variante: Variante): Configuracion {
  if (esDePlantas(variante)) return configuracionDePlantas(variante);
  const pulso = variante === "atomizador-por-pulso";
  const ky019 = variante === "con-reles-ky019";
  const rele: Partial<SalidaDeCaja> = ky019 ? { conmutador: "rele", modulo: "ky-019", activoBajo: false } : {};
  return {
    salidas: IDS_SALIDA.map((id) =>
      salidaDeFabrica(id, {
        ...rele,
        ...(id === "calentador" ? { instalada: variante === "con-calentador" || ky019 } : {}),
        ...(pulso && PIN_DE_PULSO[id] ? { pinPulso: GPIO[PIN_DE_PULSO[id]!], carga: "atomizador-pulso" } : {}),
      }),
    ),
    flotador: variante === "sensor-deposito",
    sonda: variante === "sonda-sustrato",
  };
}

/** La forma de antes (cuatro salidas por nombre) como lista. */
export function configuracionDeFija(c: ConfiguracionFija): Configuracion {
  const gpio = (pin: NombrePin) => c.pines?.[pin] ?? GPIO[pin];
  const pines: Partial<Record<PinSensor, number>> = {};
  for (const p of ["PIN_I2C_SDA", "PIN_I2C_SCL", "PIN_NIVEL_DEPOSITO", "PIN_SONDA_SUSTRATO"] as const) {
    if (c.pines?.[p] !== undefined) pines[p] = c.pines[p];
  }
  return {
    salidas: IDS_SALIDA.map((id) => {
      const s = c.salidas[id];
      const boton = PIN_DE_PULSO[id];
      const pinPulso = c.porPulso && boton ? gpio(boton) : null;
      return salidaDeFabrica(id, {
        conmutador: s.conmutador ?? "sin_declarar",
        modulo: undefined,
        activoBajo: s.activoBajo,
        pin: gpio(PIN_DE_SALIDA[id]),
        pinPulso,
        ...(pinPulso !== null ? { carga: "atomizador-pulso" } : {}),
        instalada: s.instalada,
        pwm: s.pwm,
        ...(s.canal !== undefined ? { canal: s.canal } : {}),
      });
    }),
    flotador: c.flotador,
    sonda: c.sonda,
    ...(c.scd40 === false ? { scd40: false } : {}),
    ...(c.modeloClima ? { modeloClima: c.modeloClima } : {}),
    ...(c.direccionClima !== undefined ? { direccionClima: c.direccionClima } : {}),
    ...(c.modeloCo2 ? { modeloCo2: c.modeloCo2 } : {}),
    ...(c.suelo ? { suelo: c.suelo } : {}),
    ...(c.clima2 ? { clima2: c.clima2 } : {}),
    ...(Object.keys(pines).length > 0 ? { pines } : {}),
  };
}

/** El `id` del segundo sensor de temperatura y humedad en el esquema: el de la API (`sensores.clima_2`). */
export const ID_CLIMA_2 = "clima_2";

/** La caja lleva el sensor de CO₂ (SCD40): siempre, salvo que se declare sin él. */
export function conScd40(c: Pick<Configuracion, "scd40">): boolean {
  return c.scd40 !== false;
}

/** Las sondas de humedad del suelo que lleva la caja, con su GPIO. */
export function sondasDeSuelo(c: Pick<Configuracion, "suelo">): { id: IdSondaSuelo; n: number; pin: number }[] {
  return IDS_SONDAS_SUELO.flatMap((id, i) => {
    const pin = c.suelo?.[id] ?? null;
    return pin === null ? [] : [{ id, n: i + 1, pin }];
  });
}

function esFija(c: Configuracion | ConfiguracionFija): c is ConfiguracionFija {
  return !Array.isArray(c.salidas);
}

/** El GPIO de un pin del bus o de un sensor opcional en esta caja. */
export function pinSensor(c: Pick<Configuracion, "pines">, pin: PinSensor): number {
  return c.pines?.[pin] ?? GPIO[pin];
}

/** Color del cable propuesto para cada conexión. */
export const CABLES = {
  rojo: "rojo",
  negro: "negro",
  naranja: "naranja",
  azul: "azul",
  amarillo: "amarillo",
  verde: "verde",
  violeta: "violeta",
  gris: "gris",
  marron: "marrón",
} as const;

export type ColorCable = keyof typeof CABLES;

/** Qué lleva el cable: sirve para dibujarlo y para saber qué cables forman un mismo nudo. */
export type Red =
  | "5v"
  | "12v"
  | "gnd"
  | "3v3"
  | "sda"
  | "scl"
  | "puerta"
  | "carga"
  | "disco"
  | "boton"
  | "nivel"
  | "dato"
  | "vcc";

export interface Borne {
  id: string;
  /** Lo que se rotula junto al borne. Los del ESP32 llevan su GPIO. */
  rotulo: string;
  /** Solo en el ESP32 y en las salidas de siempre y el bus: constante de config.h de ese pin. */
  pin?: NombrePin;
  /** Solo en el ESP32: el GPIO de ese pin en esta caja (el de fábrica si no se dice otro). */
  gpio?: number;
  /** Solo en el ESP32: el pin gobierna un actuador (puerta de un MOSFET o contacto de un botón). */
  salida?: boolean;
}

export type TipoComponente =
  | "esp32"
  | "sensor"
  | "mosfet"
  | "rele"
  | "placa"
  | "disco"
  | "ventilador"
  | "diodo"
  | "calentador"
  | "carga"
  | "contacto"
  | "flotador"
  | "sonda"
  | "resistencia"
  | "fuente"
  | "fusible"
  | "borna"
  | "condensador";

export interface Componente {
  id: string;
  tipo: TipoComponente;
  nombre: string;
  detalle?: string;
  /** Solo en los sensores: su dirección en el bus. */
  i2c?: number;
  bornes: Borne[];
}

export interface Conexion {
  /** `componente.borne` */
  de: string;
  a: string;
  red: Red;
  cable: ColorCable;
  /** Código corto y único del cable: es lo que se rotula en el esquema y en la tabla. */
  etiqueta: string;
  nota?: string;
}

export interface Esquema {
  /** El preajuste de /referencia/cableado que dibuja; falta en el esquema de una estación o de una configuración elegida. */
  variante?: Variante;
  configuracion: Configuracion;
  componentes: Componente[];
  conexiones: Conexion[];
}

/**
 * Los `id` de los componentes de una salida y la letra de sus cables. Las cuatro de siempre
 * conservan los de antes (`mosfet_a`, `placa_a`, `G-A`…); las añadidas llevan su id.
 */
export interface PiezasDeSalida {
  /** Código de la salida en las etiquetas de los cables: A, B, V, C; L1, R1, BO1, A3… */
  k: string;
  /** Borne del ESP32 de la salida y del contacto del pulso. */
  borne: string;
  borneSalidaPulso: string;
  conmutador: string;
  /** La carga: la placa de excitación en un atomizador. */
  carga: string;
  disco: string;
  contacto: string;
  diodo: string;
  /** Cómo se nombra en «MOSFET atomizador A»: en minúscula. */
  de: string;
}

/** Prefijo del código de las salidas añadidas de cada función, y la primera cifra. */
const PREFIJO: Record<FuncionConocida, [prefijo: string, primera: number]> = {
  humedad: ["A", 3],
  extraccion: ["V", 2],
  calor: ["C", 2],
  luz: ["L", 1],
  recirculacion: ["R", 1],
  rellenado: ["BO", 1],
  riego: ["RI", 1],
  secado: ["DH", 1],
  frio: ["FR", 1],
  co2: ["VG", 1],
};

const minusculaInicial = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** Los ids y códigos de cada salida de la configuración, por su id. */
export function piezasDeSalidas(c: Pick<Configuracion, "salidas">): Map<string, PiezasDeSalida> {
  const mapa = new Map<string, PiezasDeSalida>();
  const cuenta: Partial<Record<FuncionConocida, number>> = {};
  for (const s of c.salidas) {
    if ((IDS_SALIDA as readonly string[]).includes(s.id)) {
      const k = { atomizador_a: "A", atomizador_b: "B", ventilador: "V", calentador: "C" }[s.id as IdSalida];
      const l = k.toLowerCase();
      const humedad = s.id === "atomizador_a" || s.id === "atomizador_b";
      mapa.set(s.id, {
        k,
        borne: s.id,
        borneSalidaPulso: `boton_${l}`,
        conmutador: `mosfet_${l}`,
        carga: humedad ? `placa_${l}` : s.id,
        disco: `disco_${l}`,
        contacto: `contacto_${l}`,
        diodo: s.id === "ventilador" ? "diodo" : `diodo_${l}`,
        de: humedad ? `atomizador ${k}` : s.id,
      });
      continue;
    }
    const [prefijo, primera] = PREFIJO[s.funcion];
    const n = primera + (cuenta[s.funcion] ?? 0);
    cuenta[s.funcion] = (cuenta[s.funcion] ?? 0) + 1;
    mapa.set(s.id, {
      k: `${prefijo}${n}`,
      borne: `salida_${s.id}`,
      borneSalidaPulso: `pulso_${s.id}`,
      conmutador: `conmutador_${s.id}`,
      carga: `carga_${s.id}`,
      disco: `disco_${s.id}`,
      contacto: `contacto_${s.id}`,
      diodo: `diodo_${s.id}`,
      de: minusculaInicial(nombreSalida(s.id)),
    });
  }
  return mapa;
}

/** Nombre corto de cada carga en el dibujo y su detalle (caben en una caja de 160). */
const DIBUJO_CARGA: Record<string, { nombre: string; detalle: string }> = {
  "ventilador-usb": { nombre: "Ventilador", detalle: "50 mm, 5 V" },
  "ventilador-pc-pwm": { nombre: "Ventilador de PC", detalle: "4 hilos, 12 V" },
  "almohadilla-calefactora": { nombre: "Calentador", detalle: "2 almohadillas en paralelo" },
  "tira-led-5v": { nombre: "Tira LED", detalle: "5 V" },
  "tira-led-12v": { nombre: "Tira LED", detalle: "12 V" },
  "ventilador-interior": { nombre: "Ventilador interior", detalle: "recirculación, 5 V" },
  "bomba-5v": { nombre: "Bomba", detalle: "sumergible, 5 V" },
  "bomba-riego-5v": { nombre: "Bomba de riego", detalle: "con antirretorno, 5 V" },
  "enchufe-rele": { nombre: "Enchufe con relé", detalle: "entrada de control, 5 V" },
  "deshumidificador-12v": { nombre: "Deshumidificador", detalle: "Peltier, 12 V" },
  "enchufe-frio": { nombre: "Enchufe con contactor", detalle: "entrada de control, 5 V" },
  "enfriador-12v": { nombre: "Enfriador", detalle: "Peltier, 12 V" },
  "electrovalvula-co2-12v": { nombre: "Válvula de CO₂", detalle: "normalmente cerrada, 12 V" },
};

/** Lo que hay que saber del cable de + de cada carga. */
const NOTA_MAS: Record<string, string> = {
  atomizador: "",
  "almohadilla-calefactora": "Sin el mando de niveles, si lo trae. Es la carga que más consume: cable grueso y corto.",
  "ventilador-pc-pwm":
    "De la borna de +12 V al hilo de alimentación del ventilador (amarillo o rojo). El azul (PWM) y el verde (tacómetro) quedan sin conectar.",
  "tira-led-5v": "Al + de la tira. Mide lo que gasta la tuya (unos 60 mA cada 10 cm) antes de sumarla a la fuente.",
  "tira-led-12v": "De la borna de +12 V al + de la tira.",
  "ventilador-interior": "Al + del ventilador interior.",
  "bomba-5v":
    "Al + de la bomba. Si pones el segundo flotador de seguridad, va en serie en este cable: corta la bomba por hardware si el agua sube de más.",
  "enchufe-rele":
    "Al + de la entrada de control del enchufe. Es solo la orden: el deshumidificador va enchufado a él y la red no entra en la caja de la electrónica.",
  "deshumidificador-12v": "De la borna de +12 V al + del aparato. Nunca de los 5 V ni de un pin de la placa.",
  "enchufe-frio":
    "Al + de la entrada de control del enchufe. Es solo la orden: el aparato de frío va enchufado a él y la red no entra en la caja de la electrónica.",
  "enfriador-12v": "De la borna de +12 V al + del enfriador, con cable grueso: pide varios amperios. Nunca de los 5 V ni de un pin de la placa.",
  "electrovalvula-co2-12v":
    "De la borna de +12 V a un hilo de la bobina. La válvula, normalmente cerrada: sin corriente no pasa gas. Nunca de los 5 V ni de un pin de la placa.",
  "bomba-riego-5v":
    "Al + de la bomba. La salida del tubo, por encima del nivel del depósito y con antirretorno: si no, hace sifón y sigue regando parada.",
};

const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, "0")}`;

function sensor(id: keyof typeof I2C, nombre: string, direccion: number = I2C[id]): Componente {
  return {
    id,
    tipo: "sensor",
    nombre,
    detalle: `I²C ${hex(direccion)}`,
    i2c: direccion,
    bornes: [
      { id: "vin", rotulo: "VIN (3,3 V)" },
      { id: "gnd", rotulo: "GND" },
      { id: "sda", rotulo: "SDA" },
      { id: "scl", rotulo: "SCL" },
    ],
  };
}

function mosfet(id: string, de: string): Componente {
  return {
    id,
    tipo: "mosfet",
    nombre: `MOSFET ${de}`,
    detalle: "canal N, nivel lógico",
    bornes: [
      { id: "g", rotulo: "G" },
      { id: "d", rotulo: "D" },
      { id: "s", rotulo: "S" },
    ],
  };
}

const NOTA_PUERTA = "100–220 Ω en serie y 10 kΩ de la puerta a masa, si el módulo MOSFET no las trae.";
const NOTA_USB = "Por un conector USB-A hembra con bornera; las líneas de datos quedan sin conectar.";
const NOTA_DRENADOR = "El MOSFET corta el lado de masa: el «−» de la carga va al drenador, no a GND.";
const NOTA_FUENTE_MOSFET = "Fuente (S) del MOSFET a la masa común.";
const NOTA_ENTRADA_RELE =
  "Nivel bajo = encendido (ajuste «Polaridad de las salidas»). Un módulo de 5 V puede no ver como «alto» los 3,3 V del ESP32 y no llegar a apagar: compruébalo con «Probar las salidas».";
const NOTA_ENTRADA_RELE_ALTO =
  "Nivel alto = encendido, como el KY-019 (borne S). Un módulo de 5 V suele conmutar con los 3,3 V del ESP32, pero no todos: compruébalo con «Probar las salidas». Un relé nunca va por PWM.";
const NOTA_ENTRADA_SSR =
  "Entrada + del SSR al GPIO: nivel alto = encendido. Un SSR no va por PWM.";
const NOTA_ENTRADA_MENOS_SSR = "Entrada − del SSR a un GND del ESP32.";
const NOTA_SALIDA_SSR =
  "Salida + del SSR al «−» de la carga: corta el lado de masa, como un MOSFET. Uno de continua (DC-DC), nunca de alterna.";
const NOTA_SALIDA_MENOS_SSR = "Salida − del SSR a la masa común.";
const NOTA_NO_RELE =
  "La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia.";
const NOTA_COM_RELE = "COM del relé a la masa común: corta el lado de masa de la carga, igual que un MOSFET.";
const NOTA_VCC_RELE = "El módulo de relé se alimenta del 5V de la placa (la bobina gasta 60–80 mA), no de un GPIO.";

/** Módulo de relé de una salida: ocupa el sitio del MOSFET, con su alimentación. */
function rele(id: string, de: string, activoBajo: boolean, modulo?: string): Componente {
  const ky019 = modulo === "ky-019";
  return {
    id,
    tipo: "rele",
    nombre: `Relé ${de}`,
    detalle: ky019 ? "KY-019, activo a nivel alto" : activoBajo ? "módulo activo a nivel bajo" : "módulo activo a nivel alto",
    bornes: [
      { id: "g", rotulo: ky019 ? "S" : "IN" },
      { id: "vcc", rotulo: ky019 ? "+" : "VCC" },
      { id: "gnd", rotulo: ky019 ? "−" : "GND" },
      { id: "d", rotulo: "NO" },
      { id: "s", rotulo: "COM" },
    ],
  };
}

/** Relé de estado sólido de continua de una salida: ocupa el sitio del MOSFET, sin alimentación propia. */
function ssr(id: string, de: string): Componente {
  return {
    id,
    tipo: "rele",
    nombre: `SSR ${de}`,
    detalle: "relé de estado sólido, continua",
    bornes: [
      { id: "g", rotulo: "IN +" },
      { id: "gnd", rotulo: "IN −" },
      { id: "d", rotulo: "OUT +" },
      { id: "s", rotulo: "OUT −" },
    ],
  };
}

/** Componentes y conexiones de una caja, según el preajuste. */
export function esquema(variante: Variante): Esquema {
  return { ...esquemaDe(configuracionDe(variante)), variante };
}

/** Las salidas que se dibujan (las instaladas), en su orden. */
export function salidasInstaladas(c: Pick<Configuracion, "salidas">): SalidaDeCaja[] {
  return c.salidas.filter((s) => s.instalada);
}

/** Hay alguna carga de 12 V: la caja lleva una segunda fuente. */
export function hayDoceVoltios(c: Pick<Configuracion, "salidas">): boolean {
  return salidasInstaladas(c).some((s) => cargaDe(s).tension_v === 12);
}

/**
 * Componentes y conexiones de una caja tal como está montada. Lo que la configuración no
 * tiene no sale: ni la salida sin instalar ni los sensores opcionales que no lleva.
 */
export function esquemaDe(entrada: Configuracion | ConfiguracionFija): Esquema {
  const configuracion = esFija(entrada) ? configuracionDeFija(entrada) : entrada;
  const { flotador: conFlotador, sonda: conSonda } = configuracion;
  const piezas = piezasDeSalidas(configuracion);
  const gpio = (pin: PinSensor) => pinSensor(configuracion, pin);
  const borneSensor = (id: string, pin: PinSensor, extra = ""): Borne => ({
    id,
    rotulo: `GPIO ${gpio(pin)}${extra}`,
    pin,
    gpio: gpio(pin),
  });
  /** Borne de un GPIO de salida: con su constante de config.h si es una de las de siempre. */
  const borneSalida = (id: string, numero: number, pin: NombrePin | undefined, extra = ""): Borne => ({
    id,
    rotulo: `GPIO ${numero}${extra}`,
    ...(pin ? { pin } : {}),
    gpio: numero,
    salida: true,
  });
  const componentes: Componente[] = [];
  const conexiones: Conexion[] = [];
  /**
   * Lo que conmuta una salida, con sus cables (`montajeDe`): un MOSFET, un módulo de relé
   * (mismo sitio y mismos tres cables, más su alimentación) o un SSR (los mismos tres, más
   * la masa de su entrada).
   */
  const conmutar = (s: SalidaDeCaja, p: PiezasDeSalida, extraBorne = "", notaPuerta = NOTA_PUERTA) => {
    const { k, conmutador: m, carga, borne } = p;
    bornesEsp.push(borneSalida(borne, s.pin, PIN_DE_SALIDA[s.id as IdSalida], extraBorne));
    const montaje = montajeDe(s);
    if (montaje === "ssr") {
      bornesEsp.push({ id: `gnd_${borne}`, rotulo: "GND" });
      componentes.push(ssr(m, p.de));
      conexiones.push(
        { de: `esp32.${borne}`, a: `${m}.g`, red: "puerta", cable: "verde", etiqueta: `IN-${k}`, nota: NOTA_ENTRADA_SSR },
        { de: `esp32.gnd_${borne}`, a: `${m}.gnd`, red: "gnd", cable: "negro", etiqueta: `GND-R${k}`, nota: NOTA_ENTRADA_MENOS_SSR },
        { de: `${m}.d`, a: `${carga}.menos`, red: "carga", cable: "violeta", etiqueta: `OUT-${k}`, nota: NOTA_SALIDA_SSR },
        { de: `${m}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `GND-O${k}`, nota: NOTA_SALIDA_MENOS_SSR },
      );
      return;
    }
    if (montaje === "mosfet") {
      componentes.push(mosfet(m, p.de));
      conexiones.push(
        { de: `esp32.${borne}`, a: `${m}.g`, red: "puerta", cable: "verde", etiqueta: `G-${k}`, nota: notaPuerta },
        { de: `${m}.d`, a: `${carga}.menos`, red: "carga", cable: "violeta", etiqueta: `D-${k}`, nota: NOTA_DRENADOR },
        { de: `${m}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `S-${k}`, nota: NOTA_FUENTE_MOSFET },
      );
      return;
    }
    const bajo = s.activoBajo;
    bornesEsp.push({ id: `v5_${borne}`, rotulo: "5V" }, { id: `gnd_${borne}`, rotulo: "GND" });
    componentes.push(rele(m, p.de, bajo, s.modulo));
    conexiones.push(
      {
        de: `esp32.${borne}`,
        a: `${m}.g`,
        red: "puerta",
        cable: "verde",
        etiqueta: `IN-${k}`,
        nota: bajo ? NOTA_ENTRADA_RELE : NOTA_ENTRADA_RELE_ALTO,
      },
      { de: `esp32.v5_${borne}`, a: `${m}.vcc`, red: "vcc", cable: "rojo", etiqueta: `VCC-${k}`, nota: NOTA_VCC_RELE },
      { de: `esp32.gnd_${borne}`, a: `${m}.gnd`, red: "gnd", cable: "negro", etiqueta: `GND-R${k}` },
      { de: `${m}.d`, a: `${carga}.menos`, red: "carga", cable: "violeta", etiqueta: `NO-${k}`, nota: NOTA_NO_RELE },
      { de: `${m}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `COM-${k}`, nota: NOTA_COM_RELE },
    );
  };
  /** El cable de + de una carga: de la borna de su tensión. */
  const mas = (s: SalidaDeCaja, p: PiezasDeSalida, nota: string): Conexion => {
    const doce = cargaDe(s).tension_v === 12;
    return {
      de: doce ? "borna_12v.v12" : "borna_5v.v5",
      a: `${p.carga}.mas`,
      red: doce ? "12v" : "5v",
      cable: "rojo",
      etiqueta: `${doce ? "12V" : "5V"}-${p.k}`,
      ...(nota ? { nota } : {}),
    };
  };
  const bornesEsp: Borne[] = [
    { id: "v3", rotulo: "3V3" },
    { id: "gnd_sensores", rotulo: "GND" },
    borneSensor("sda", "PIN_I2C_SDA", " · SDA"),
    borneSensor("scl", "PIN_I2C_SCL", " · SCL"),
  ];

  // Sensores: los dos en el mismo bus, a 3,3 V. El SCD40, solo si la caja lo lleva.
  const sensoresBus: (readonly [number, keyof typeof I2C])[] = [[1, "sht45"]];
  const clima = configuracion.modeloClima;
  componentes.push(
    sensor("sht45", nombreModelo(clima, "sht45"), configuracion.direccionClima ?? Number(DIRECCIONES_CLIMA[clima ?? "sht45"][0])),
  );
  if (conScd40(configuracion)) {
    componentes.push(sensor("scd40", nombreModelo(configuracion.modeloCo2, "scd40")));
    sensoresBus.push([2, "scd40"]);
  }
  for (const [n, id] of sensoresBus) {
    conexiones.push(
      { de: "esp32.v3", a: `${id}.vin`, red: "3v3", cable: "naranja", etiqueta: `3V3-${n}`, nota: "A 3,3 V, nunca a 5 V." },
      { de: "esp32.gnd_sensores", a: `${id}.gnd`, red: "gnd", cable: "negro", etiqueta: `GND-${n}` },
      {
        de: "esp32.sda",
        a: `${id}.sda`,
        red: "sda",
        cable: "azul",
        etiqueta: `SDA-${n}`,
        nota: "Bus I²C compartido: cable corto (menos de 50 cm) y lejos de los cables de las cargas.",
      },
      { de: "esp32.scl", a: `${id}.scl`, red: "scl", cable: "amarillo", etiqueta: `SCL-${n}` },
    );
  }

  // Las salidas, en su orden, cada una con la plantilla de su carga.
  for (const s of salidasInstaladas(configuracion)) {
    const p = piezas.get(s.id)!;
    const plantilla = plantillaDe(s);
    const carga = cargaDe(s);
    if (plantilla === "atomizador") {
      // Conmutador, placa de excitación y disco; con pulso, además un contacto en paralelo
      // con el botón de la placa.
      const pulso = conPulso(s);
      const { k } = p;
      if (pulso) {
        bornesEsp.push(borneSalida(p.borneSalidaPulso, s.pinPulso!, PIN_DE_PULSO[s.id as IdSalida]));
        componentes.push({
          id: p.contacto,
          tipo: "contacto",
          nombre: `Contacto del botón ${k}`,
          detalle: "optoacoplador o transistor",
          bornes: [
            { id: "entrada", rotulo: "entrada" },
            { id: "gnd", rotulo: "GND" },
            { id: "c1", rotulo: "contacto" },
            { id: "c2", rotulo: "contacto" },
          ],
        });
        conexiones.push(
          {
            de: `esp32.${p.borneSalidaPulso}`,
            a: `${p.contacto}.entrada`,
            red: "puerta",
            cable: "verde",
            etiqueta: `P-${k}`,
            nota: "Nivel alto = botón pulsado. Con la resistencia en serie que pida el optoacoplador o el transistor.",
          },
          { de: `${p.contacto}.gnd`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `GND-P${k}` },
        );
      }
      conmutar(s, p);
      componentes.push({
        id: p.carga,
        tipo: "placa",
        nombre: `Placa ${p.de}`,
        detalle: "excitación del disco",
        bornes: [
          { id: "mas", rotulo: "+5 V" },
          { id: "menos", rotulo: "−" },
          { id: "disco1", rotulo: "disco" },
          { id: "disco2", rotulo: "disco" },
          ...(pulso
            ? [
                { id: "boton1", rotulo: "botón" },
                { id: "boton2", rotulo: "botón" },
              ]
            : []),
        ],
      });
      componentes.push({
        id: p.disco,
        tipo: "disco",
        nombre: `Disco ${k}`,
        detalle: "ultrasónico, 20 mm",
        bornes: [
          { id: "c1", rotulo: "1" },
          { id: "c2", rotulo: "2" },
        ],
      });
      conexiones.push(
        mas(s, p, NOTA_USB),
        {
          de: `${p.carga}.disco1`,
          a: `${p.disco}.c1`,
          red: "disco",
          cable: "gris",
          etiqueta: `D${k}-1`,
          nota: "Los dos cables del disco, a su placa.",
        },
        { de: `${p.carga}.disco2`, a: `${p.disco}.c2`, red: "disco", cable: "gris", etiqueta: `D${k}-2` },
      );
      if (pulso) {
        conexiones.push(
          {
            de: `${p.contacto}.c1`,
            a: `${p.carga}.boton1`,
            red: "boton",
            cable: "marron",
            etiqueta: `B${k}-1`,
            nota: "En paralelo con el botón de la placa: el firmware lo cierra 200 ms, medio segundo después de alimentarla.",
          },
          { de: `${p.contacto}.c2`, a: `${p.carga}.boton2`, red: "boton", cable: "marron", etiqueta: `B${k}-2` },
        );
      }
      continue;
    }

    const dibujo = DIBUJO_CARGA[carga.id] ?? { nombre: carga.nombre, detalle: `${carga.tension_v} V` };
    const fija = (IDS_SALIDA as readonly string[]).includes(s.id);
    // Las añadidas con el mismo nombre que otra carga llevan su código detrás.
    const repetida =
      !fija &&
      salidasInstaladas(configuracion).some(
        (o) => o.id !== s.id && plantillaDe(o) !== "atomizador" && (DIBUJO_CARGA[cargaDe(o).id]?.nombre ?? cargaDe(o).nombre) === dibujo.nombre,
      );
    const nombreCarga = repetida ? `${dibujo.nombre} ${p.k}` : dibujo.nombre;
    const tipoCarga: TipoComponente = s.id === "ventilador" ? "ventilador" : s.id === "calentador" ? "calentador" : "carga";

    if (plantilla === "motor") {
      // Motor (ventilador, bomba), con su diodo en antiparalelo.
      const pwmTexto = s.pwm ? " · PWM" : "";
      conmutar(
        s,
        p,
        pwmTexto,
        s.pwm
          ? `${NOTA_PUERTA} Señal PWM de 25 kHz${typeof s.canal === "number" ? ` (canal LEDC ${s.canal})` : ""}: regula la potencia del ventilador.`
          : NOTA_PUERTA,
      );
      componentes.push(
        {
          id: p.carga,
          tipo: tipoCarga,
          nombre: nombreCarga,
          detalle: dibujo.detalle,
          bornes: [
            { id: "mas", rotulo: "+" },
            { id: "menos", rotulo: "−" },
          ],
        },
        {
          id: p.diodo,
          tipo: "diodo",
          nombre: s.id === "ventilador" ? "Diodo" : `Diodo ${p.k}`,
          detalle: "1N5819 (Schottky)",
          bornes: [
            { id: "catodo", rotulo: "cátodo (raya)" },
            { id: "anodo", rotulo: "ánodo" },
          ],
        },
      );
      const quien = s.id === "ventilador" ? "del ventilador" : "de la carga";
      const etiquetaDiodo = s.id === "ventilador" ? "DI" : `DI${p.k}`;
      conexiones.push(
        mas(s, p, NOTA_MAS[carga.id] ?? (carga.id === "ventilador-usb" ? NOTA_USB : "")),
        {
          de: `${p.diodo}.catodo`,
          a: `${p.carga}.mas`,
          red: carga.tension_v === 12 ? "12v" : "5v",
          cable: "rojo",
          etiqueta: `${etiquetaDiodo}-K`,
          nota: `Diodo en antiparalelo con el motor: el cátodo (la raya) al +${carga.tension_v} V.`,
        },
        {
          de: `${p.diodo}.anodo`,
          a: `${p.carga}.menos`,
          red: "carga",
          cable: "violeta",
          etiqueta: `${etiquetaDiodo}-A`,
          nota: {
            rele: `El ánodo al «−» ${quien}, que es el borne NO del relé.`,
            ssr: `El ánodo al «−» ${quien}, que es la salida + del SSR.`,
            mosfet: `El ánodo al «−» ${quien}, que es el drenador del MOSFET.`,
          }[montajeDe(s)],
        },
      );
      continue;
    }

    // Carga resistiva (calentador, luz): solo su conmutador y su +.
    if (s.pwm) conmutar(s, p, " · PWM", `${NOTA_PUERTA} Señal PWM de 25 kHz${typeof s.canal === "number" ? ` (canal LEDC ${s.canal})` : ""}: regula el brillo de la luz.`);
    else conmutar(s, p);
    componentes.push({
      id: p.carga,
      tipo: tipoCarga,
      nombre: nombreCarga,
      detalle: dibujo.detalle,
      bornes: [
        { id: "mas", rotulo: "+" },
        { id: "menos", rotulo: "−" },
      ],
    });
    conexiones.push(mas(s, p, NOTA_MAS[carga.id] ?? ""));
  }

  // Sensor opcional de nivel del depósito: un interruptor de flotador, sin polaridad, entre
  // una entrada con la resistencia interna a positivo y masa.
  if (conFlotador) {
    bornesEsp.push(borneSensor("deposito", "PIN_NIVEL_DEPOSITO"), { id: "gnd_deposito", rotulo: "GND" });
    componentes.push({
      id: "flotador",
      tipo: "flotador",
      nombre: "Flotador",
      detalle: "nivel del depósito",
      bornes: [
        { id: "c1", rotulo: "1" },
        { id: "c2", rotulo: "2" },
      ],
    });
    conexiones.push(
      {
        de: "esp32.deposito",
        a: "flotador.c1",
        red: "nivel",
        cable: "marron",
        etiqueta: "NIV",
        nota:
          "Entrada con la resistencia interna a positivo: sin resistencias externas. El flotador tiene que cerrar " +
          "CON agua; si cierra al bajar, dale la vuelta en su vástago. Un cable suelto se lee como «sin agua».",
      },
      {
        de: "esp32.gnd_deposito",
        a: "flotador.c2",
        red: "gnd",
        cable: "negro",
        etiqueta: "GND-N",
        nota: "A un GND del ESP32. Los dos cables del flotador son iguales: no tiene polaridad.",
      },
    );
  }

  // Sonda opcional de temperatura del sustrato: una DS18B20 a 3,3 V en un bus de un hilo,
  // con su resistencia de 4,7 kΩ entre el hilo de datos y 3,3 V.
  if (conSonda) {
    bornesEsp.push(
      { id: "v3_sustrato", rotulo: "3V3" },
      borneSensor("sustrato", "PIN_SONDA_SUSTRATO"),
      { id: "gnd_sustrato", rotulo: "GND" },
    );
    componentes.push(
      {
        id: "resistencia",
        tipo: "resistencia",
        nombre: "Resistencia",
        detalle: "4,7 kΩ, entre datos y 3,3 V",
        bornes: [
          { id: "r1", rotulo: "1" },
          { id: "r2", rotulo: "2" },
        ],
      },
      {
        id: "sonda",
        tipo: "sonda",
        nombre: "Sonda DS18B20",
        detalle: "en el sustrato, sumergible",
        bornes: [
          { id: "vdd", rotulo: "VDD (3,3 V)" },
          { id: "dq", rotulo: "DQ (datos)" },
          { id: "gnd", rotulo: "GND" },
        ],
      },
    );
    conexiones.push(
      {
        de: "esp32.v3_sustrato",
        a: "sonda.vdd",
        red: "3v3",
        cable: "naranja",
        etiqueta: "3V3-S",
        nota:
          "A 3,3 V, nunca a 5 V: el hilo de datos entra directo en el ESP32. En las sondas sumergibles suele ser " +
          "el cable rojo; confírmalo con la hoja de la tuya.",
      },
      {
        de: "esp32.sustrato",
        a: "sonda.dq",
        red: "dato",
        cable: "amarillo",
        etiqueta: "DQ",
        nota:
          "Bus de un hilo. En las sondas sumergibles suele ser el cable amarillo (a veces blanco o azul). Sin la " +
          "resistencia de 4,7 kΩ la sonda no contesta.",
      },
      {
        de: "esp32.gnd_sustrato",
        a: "sonda.gnd",
        red: "gnd",
        cable: "negro",
        etiqueta: "GND-S",
        nota: "A un GND del ESP32. Con solo dos cables («modo parásito») no funciona: hacen falta los tres.",
      },
      {
        de: "esp32.v3_sustrato",
        a: "resistencia.r1",
        red: "3v3",
        cable: "naranja",
        etiqueta: "R-3V3",
        nota: "Una pata de la resistencia de 4,7 kΩ a 3,3 V. No tiene polaridad.",
      },
      {
        de: "esp32.sustrato",
        a: "resistencia.r2",
        red: "dato",
        cable: "amarillo",
        etiqueta: "R-DQ",
        nota: "La otra pata, al hilo de datos, cerca del ESP32. Algunos módulos con bornera ya la traen: entonces sobra.",
      },
    );
  }

  // Sondas opcionales de humedad del suelo: capacitivas y analógicas, a 3,3 V, cada una con una
  // resistencia de 1 MΩ de la señal a masa, para que un cable suelto se lea 0 V y salga en fallo.
  for (const { id, n, pin } of sondasDeSuelo(configuracion)) {
    bornesEsp.push(
      { id: `v3_${id}`, rotulo: "3V3" },
      { id, rotulo: `GPIO ${pin} (ADC1)`, gpio: pin },
      { id: `gnd_${id}`, rotulo: "GND" },
    );
    componentes.push(
      {
        id: `resistencia_${id}`,
        tipo: "resistencia",
        nombre: "Resistencia",
        detalle: "1 MΩ, entre señal y GND",
        bornes: [
          { id: "r1", rotulo: "1" },
          { id: "r2", rotulo: "2" },
        ],
      },
      {
        id,
        tipo: "sonda",
        nombre: `Humedad del suelo ${n}`,
        detalle: "sonda capacitiva v1.2",
        bornes: [
          { id: "vcc", rotulo: "VCC (3,3 V)" },
          { id: "aout", rotulo: "AOUT (señal)" },
          { id: "gnd", rotulo: "GND" },
        ],
      },
    );
    conexiones.push(
      {
        de: `esp32.v3_${id}`,
        a: `${id}.vcc`,
        red: "3v3",
        cable: "naranja",
        etiqueta: `3V3-H${n}`,
        nota: "A 3,3 V, nunca a 5 V: su salida analógica entra directa en el ESP32.",
      },
      {
        de: `esp32.${id}`,
        a: `${id}.aout`,
        red: "dato",
        cable: "amarillo",
        etiqueta: `AO-${n}`,
        nota: "Señal analógica: solo vale un pin del ADC1 (32 a 36 y 39). Cable corto, lejos de los de las cargas.",
      },
      {
        de: `esp32.gnd_${id}`,
        a: `${id}.gnd`,
        red: "gnd",
        cable: "negro",
        etiqueta: `GND-H${n}`,
        nota: "A un GND del ESP32.",
      },
      {
        de: `esp32.${id}`,
        a: `resistencia_${id}.r1`,
        red: "dato",
        cable: "amarillo",
        etiqueta: `R-AO${n}`,
        nota: "Una pata de la resistencia de 1 MΩ a la señal, junto al ESP32. No tiene polaridad.",
      },
      {
        de: `esp32.gnd_${id}`,
        a: `resistencia_${id}.r2`,
        red: "gnd",
        cable: "negro",
        etiqueta: `R-GH${n}`,
        nota: "La otra pata, a GND. Sin ella, un cable de señal suelto flota y puede leerse como una humedad cualquiera.",
      },
    );
  }

  // Flotador opcional de la bandeja del riego: como el del depósito, pero cierra en seco.
  if (typeof configuracion.bandeja === "number") {
    const pin = configuracion.bandeja;
    bornesEsp.push({ id: "bandeja", rotulo: `GPIO ${pin}`, gpio: pin }, { id: "gnd_bandeja", rotulo: "GND" });
    componentes.push({
      id: "flotador_bandeja",
      tipo: "flotador",
      nombre: "Flotador de bandeja",
      detalle: "cierra en seco",
      bornes: [
        { id: "c1", rotulo: "1" },
        { id: "c2", rotulo: "2" },
      ],
    });
    conexiones.push(
      {
        de: "esp32.bandeja",
        a: "flotador_bandeja.c1",
        red: "nivel",
        cable: "marron",
        etiqueta: "BAN",
        nota:
          "Entrada con la resistencia interna a positivo: sin resistencias externas. Tiene que cerrar con la bandeja SECA " +
          "y abrir con agua, al revés que el del depósito: un cable suelto se lee como «con agua» y no se riega.",
      },
      {
        de: "esp32.gnd_bandeja",
        a: "flotador_bandeja.c2",
        red: "gnd",
        cable: "negro",
        etiqueta: "GND-B",
        nota: "A un GND del ESP32. No tiene polaridad.",
      },
    );
  }

  // Segundo sensor opcional de temperatura y humedad: en el mismo bus que los otros dos, en
  // paralelo (mismos 3V3, GND, SDA y SCL), en otra dirección. El SHT31 lleva además su pin ADDR
  // unido a 3V3: así contesta en la 0x45 y no encima del principal.
  const clima2 = configuracion.clima2;
  if (clima2) {
    const fuera = clima2.sitio === "exterior";
    const conAddr = clima2.modelo === "sht31";
    bornesEsp.push(
      { id: "v3_clima_2", rotulo: "3V3" },
      { id: "gnd_clima_2", rotulo: "GND" },
      { id: "sda_clima_2", rotulo: `GPIO ${gpio("PIN_I2C_SDA")} · SDA`, gpio: gpio("PIN_I2C_SDA") },
      { id: "scl_clima_2", rotulo: `GPIO ${gpio("PIN_I2C_SCL")} · SCL`, gpio: gpio("PIN_I2C_SCL") },
    );
    const direccion = clima2.direccion ?? Number(direccionesClima2(clima2.modelo)[0]);
    componentes.push({
      id: ID_CLIMA_2,
      tipo: "sensor",
      nombre: `${nombreModelo(clima2.modelo, "sht45")} (segundo)`,
      detalle: `I²C ${hex(direccion)} · ${fuera ? "fuera de la caja" : "junto al principal"}`,
      i2c: direccion,
      bornes: [
        { id: "vin", rotulo: "VIN (3,3 V)" },
        { id: "gnd", rotulo: "GND" },
        { id: "sda", rotulo: "SDA" },
        { id: "scl", rotulo: "SCL" },
        ...(conAddr ? [{ id: "addr", rotulo: "ADDR" }] : []),
      ],
    });
    conexiones.push(
      {
        de: "esp32.v3_clima_2",
        a: `${ID_CLIMA_2}.vin`,
        red: "3v3",
        cable: "naranja",
        etiqueta: "3V3-C2",
        nota: "A 3,3 V, nunca a 5 V. En paralelo con los otros sensores: al mismo pin 3V3.",
      },
      { de: "esp32.gnd_clima_2", a: `${ID_CLIMA_2}.gnd`, red: "gnd", cable: "negro", etiqueta: "GND-C2" },
      {
        de: "esp32.sda_clima_2",
        a: `${ID_CLIMA_2}.sda`,
        red: "sda",
        cable: "azul",
        etiqueta: "SDA-C2",
        nota: fuera
          ? "Al mismo GPIO que el SDA de los otros sensores: es el mismo bus, y su cable cuenta. Fuera de la caja lo alarga: lo más corto que puedas y lejos de los cables de las cargas."
          : "Al mismo GPIO que el SDA de los otros sensores: es el mismo bus, y su cable cuenta (menos de 50 cm hasta el sensor más lejano).",
      },
      { de: "esp32.scl_clima_2", a: `${ID_CLIMA_2}.scl`, red: "scl", cable: "amarillo", etiqueta: "SCL-C2", nota: "Al mismo GPIO que el SCL de los otros sensores." },
    );
    if (conAddr) {
      conexiones.push({
        de: "esp32.v3_clima_2",
        a: `${ID_CLIMA_2}.addr`,
        red: "3v3",
        cable: "naranja",
        etiqueta: "ADDR",
        nota:
          "El pin ADDR del SHT31, unido a 3V3: así contesta en la 0x45. Al aire o a masa se queda en la 0x44, encima del " +
          "sensor principal, y ninguno de los dos mediría bien. Muchas placas traen un puente de soldadura para esto.",
      });
    }
  }

  // Alimentación de las cargas: fuente, fusible, bornas de reparto y condensador.
  const presupuesto = presupuestoDe(configuracion);
  bornesEsp.push({ id: "gnd", rotulo: "GND" });
  componentes.push(
    {
      id: "fuente",
      tipo: "fuente",
      nombre: "Fuente de 5 V",
      detalle: `cargas: ${textoFuente(presupuesto.fuente5)}`,
      bornes: [
        { id: "mas", rotulo: "+5 V" },
        { id: "gnd", rotulo: "GND" },
      ],
    },
    {
      id: "fusible",
      tipo: "fusible",
      nombre: "Fusible",
      detalle: `${textoFusible(presupuesto.fuente5)}, o polifusible`,
      bornes: [
        { id: "entrada", rotulo: "entra" },
        { id: "salida", rotulo: "sale" },
      ],
    },
    { id: "borna_5v", tipo: "borna", nombre: "Borna +5 V", detalle: "reparto", bornes: [{ id: "v5", rotulo: "+5 V" }] },
    { id: "borna_gnd", tipo: "borna", nombre: "Borna GND", detalle: "masa común", bornes: [{ id: "gnd", rotulo: "GND" }] },
    {
      id: "condensador",
      tipo: "condensador",
      nombre: "Condensador",
      detalle: "1000 µF, 10 V o más",
      bornes: [
        { id: "mas", rotulo: "+" },
        { id: "menos", rotulo: "−" },
      ],
    },
  );
  conexiones.push(
    {
      de: "fuente.mas",
      a: "fusible.entrada",
      red: "5v",
      cable: "rojo",
      etiqueta: "5V-F",
      nota: "El fusible, justo después de la fuente.",
    },
    { de: "fusible.salida", a: "borna_5v.v5", red: "5v", cable: "rojo", etiqueta: "5V-E" },
    {
      de: "borna_5v.v5",
      a: "condensador.mas",
      red: "5v",
      cable: "rojo",
      etiqueta: "C+",
      nota: "Electrolítico, junto a las bornas: respeta la polaridad.",
    },
    { de: "borna_gnd.gnd", a: "condensador.menos", red: "gnd", cable: "negro", etiqueta: "C−" },
    { de: "fuente.gnd", a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: "GND-F" },
    {
      de: "esp32.gnd",
      a: "borna_gnd.gnd",
      red: "gnd",
      cable: "negro",
      etiqueta: "GND-E",
      nota: "Masa común entre el ESP32 y la fuente de las cargas: sin ella los MOSFET no conmutan.",
    },
  );

  // Con alguna carga de 12 V, una segunda fuente con su fusible y su borna, y la masa común.
  if (presupuesto.fuente12) {
    componentes.push(
      {
        id: "fuente_12v",
        tipo: "fuente",
        nombre: "Fuente de 12 V",
        detalle: `cargas: ${textoFuente(presupuesto.fuente12)}`,
        bornes: [
          { id: "mas", rotulo: "+12 V" },
          { id: "gnd", rotulo: "GND" },
        ],
      },
      {
        id: "fusible_12v",
        tipo: "fusible",
        nombre: "Fusible 12 V",
        detalle: `${textoFusible(presupuesto.fuente12)}, o polifusible`,
        bornes: [
          { id: "entrada", rotulo: "entra" },
          { id: "salida", rotulo: "sale" },
        ],
      },
      { id: "borna_12v", tipo: "borna", nombre: "Borna +12 V", detalle: "reparto", bornes: [{ id: "v12", rotulo: "+12 V" }] },
    );
    conexiones.push(
      {
        de: "fuente_12v.mas",
        a: "fusible_12v.entrada",
        red: "12v",
        cable: "rojo",
        etiqueta: "12V-F",
        nota: "El fusible, justo después de la fuente de 12 V. Nada de 12 V toca el ESP32 ni la borna de +5 V.",
      },
      { de: "fusible_12v.salida", a: "borna_12v.v12", red: "12v", cable: "rojo", etiqueta: "12V-E" },
      {
        de: "fuente_12v.gnd",
        a: "borna_gnd.gnd",
        red: "gnd",
        cable: "negro",
        etiqueta: "GND-F12",
        nota: "La masa de la fuente de 12 V, a la misma borna GND: masa común con el ESP32 y la fuente de 5 V.",
      },
    );
  }

  componentes.unshift({
    id: "esp32",
    tipo: "esp32",
    nombre: "ESP32 DevKit",
    detalle: "USB y cargador propios",
    bornes: bornesEsp,
  });
  return { configuracion, componentes, conexiones };
}

/** Componente y borne de un extremo `componente.borne`; `null` si no existen. */
export function buscarBorne(e: Esquema, extremo: string): { componente: Componente; borne: Borne } | null {
  const [idComponente, idBorne] = extremo.split(".");
  const componente = e.componentes.find((c) => c.id === idComponente);
  const borne = componente?.bornes.find((b) => b.id === idBorne);
  return componente && borne ? { componente, borne } : null;
}

/** Los `id` de los componentes de una salida en el esquema (los que existan). */
export function componentesDeSalida(e: Esquema, id: string): string[] {
  const p = piezasDeSalidas(e.configuracion).get(id);
  if (!p) return [];
  const ids = [p.conmutador, p.carga, p.disco, p.contacto, p.diodo];
  return ids.filter((x) => e.componentes.some((c) => c.id === x));
}
