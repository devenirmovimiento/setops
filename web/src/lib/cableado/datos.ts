// Fuente única del cableado de una caja: componentes, bornes y conexiones. De aquí salen
// los esquemas SVG (svg.ts), la tabla de conexiones (tabla.ts), los archivos de
// docs/esquemas/ (archivos.ts, `npm run esquemas`) y la página /cableado.
//
// Es una PROPUESTA a confirmar con la placa de expansión y los módulos reales, igual que
// la tabla de pines de docs/hardware.md. Refleja su sección «Etapa de potencia y
// alimentación»: si cambia una, cambia la otra.

import type { Conmutador } from "@/lib/api-estacion/tipos";

/**
 * GPIO de la estación, con el nombre de su constante en `firmware/include/config.h`.
 * Los números se escriben aquí una sola vez; `tests/cableado.test.ts` falla si alguno deja
 * de coincidir con el firmware.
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

/** Direcciones I²C de los sensores (fijas de fábrica). */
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
] as const;

export type Variante = (typeof VARIANTES)[number]["id"];

export function esVariante(valor: unknown): valor is Variante {
  return VARIANTES.some((v) => v.id === valor);
}

export function datosVariante(variante: Variante) {
  return VARIANTES.find((v) => v.id === variante)!;
}

/** Las cuatro salidas de una caja, con los mismos nombres que `IDS_ACTUADOR` de la API. */
export const IDS_SALIDA = ["atomizador_a", "atomizador_b", "ventilador", "calentador"] as const;
export type IdSalida = (typeof IDS_SALIDA)[number];

/** Constante de config.h del pin de cada salida. */
export const PIN_DE_SALIDA: Record<IdSalida, NombrePin> = {
  atomizador_a: "PIN_ATOMIZADOR_A",
  atomizador_b: "PIN_ATOMIZADOR_B",
  ventilador: "PIN_VENTILADOR",
  calentador: "PIN_CALENTADOR",
};

export interface SalidaConfigurada {
  /** La caja la lleva: una salida sin instalar no se dibuja. */
  instalada: boolean;
  /** Se activa con el pin a nivel bajo. */
  activoBajo: boolean;
  /**
   * Qué la conmuta, si se sabe (capacidad `composicion`). Sin él, o `sin_declarar`, se dibuja
   * con la regla de antes: activa a nivel bajo, un módulo de relé; si no, un MOSFET.
   */
  conmutador?: Conmutador;
  /** Se regula por PWM (hoy, solo el ventilador con MOSFET). */
  pwm: boolean;
  /** Canal LEDC del PWM, si se sabe. */
  canal?: number | null;
}

/**
 * Cómo está montada una caja: de aquí sale su esquema. Las variantes de /cableado y de
 * docs/esquemas/ son configuraciones concretas (`configuracionDe`); la ficha de una placa
 * (`/placas/<id>`) da la de cada estación (src/lib/esquema-placa.ts).
 */
export interface Configuracion {
  salidas: Record<IdSalida, SalidaConfigurada>;
  /** Placas de atomizador que piden pulsar su botón (ATOMIZADOR_POR_PULSO). */
  porPulso: boolean;
  /** Sensor de nivel del depósito (interruptor de flotador). */
  flotador: boolean;
  /** Sonda de temperatura del sustrato (DS18B20). */
  sonda: boolean;
  /** GPIO de cada pin cuando no es el de fábrica (`GPIO`). */
  pines?: Partial<Record<NombrePin, number>>;
}

/** Qué se dibuja en el sitio del conmutador de una salida. */
export type Montaje = "mosfet" | "rele" | "ssr";

/**
 * Lo que se dibuja para conmutar una salida: lo que diga su conmutador y, si no se sabe o
 * está sin declarar, la regla de antes (activa a nivel bajo, un relé; si no, un MOSFET).
 */
export function montajeDe(salida: Pick<SalidaConfigurada, "activoBajo" | "conmutador">): Montaje {
  switch (salida.conmutador) {
    case "rele":
    case "ssr":
    case "mosfet":
      return salida.conmutador;
    default:
      return salida.activoBajo ? "rele" : "mosfet";
  }
}

const SALIDA_CON_MOSFET: SalidaConfigurada = { instalada: true, activoBajo: false, pwm: false };

/** La configuración que dibuja cada variante: la caja base más lo que la variante añade. */
export function configuracionDe(variante: Variante): Configuracion {
  return {
    salidas: {
      atomizador_a: SALIDA_CON_MOSFET,
      atomizador_b: SALIDA_CON_MOSFET,
      ventilador: SALIDA_CON_MOSFET,
      calentador: { ...SALIDA_CON_MOSFET, instalada: variante === "con-calentador" },
    },
    porPulso: variante === "atomizador-por-pulso",
    flotador: variante === "sensor-deposito",
    sonda: variante === "sonda-sustrato",
  };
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
export type Red = "5v" | "gnd" | "3v3" | "sda" | "scl" | "puerta" | "carga" | "disco" | "boton" | "nivel" | "dato" | "vcc";

export interface Borne {
  id: string;
  /** Lo que se rotula junto al borne. Los del ESP32 llevan su GPIO. */
  rotulo: string;
  /** Solo en el ESP32: constante de config.h de ese pin. */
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
  /** La variante de /cableado que dibuja; falta en el esquema de una estación. */
  variante?: Variante;
  configuracion: Configuracion;
  componentes: Componente[];
  conexiones: Conexion[];
}


const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, "0")}`;

function sensor(id: keyof typeof I2C, nombre: string): Componente {
  return {
    id,
    tipo: "sensor",
    nombre,
    detalle: `I²C ${hex(I2C[id])}`,
    i2c: I2C[id],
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
function rele(id: string, de: string, activoBajo: boolean): Componente {
  return {
    id,
    tipo: "rele",
    nombre: `Relé ${de}`,
    detalle: activoBajo ? "módulo activo a nivel bajo" : "módulo activo a nivel alto",
    bornes: [
      { id: "g", rotulo: "IN" },
      { id: "vcc", rotulo: "VCC" },
      { id: "gnd", rotulo: "GND" },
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

/** Componentes y conexiones de una caja, según la variante. */
export function esquema(variante: Variante): Esquema {
  return { ...esquemaDe(configuracionDe(variante)), variante };
}

/**
 * Componentes y conexiones de una caja tal como está montada. Lo que la configuración no
 * tiene no sale: ni la salida sin instalar ni los sensores opcionales que no lleva.
 */
export function esquemaDe(configuracion: Configuracion): Esquema {
  const { porPulso, flotador: conFlotador, sonda: conSonda, salidas } = configuracion;
  const gpio = (pin: NombrePin) => configuracion.pines?.[pin] ?? GPIO[pin];
  const borneGpio = (id: string, pin: NombrePin, extra = "", salida = false): Borne => ({
    id,
    rotulo: `GPIO ${gpio(pin)}${extra}`,
    pin,
    gpio: gpio(pin),
    ...(salida ? { salida } : {}),
  });
  const componentes: Componente[] = [];
  const conexiones: Conexion[] = [];
  /**
   * Lo que conmuta una salida, con sus cables (`montajeDe`): un MOSFET, un módulo de relé
   * (mismo sitio y mismos tres cables, más su alimentación) o un SSR (los mismos tres, más
   * la masa de su entrada). `k` es la letra de la salida en los códigos de los cables y
   * `carga`, el componente que enciende.
   */
  const conmutar = (id: IdSalida, k: string, de: string, carga: string, extraBorne = "", notaPuerta = NOTA_PUERTA) => {
    const m = `mosfet_${k.toLowerCase()}`;
    bornesEsp.push(borneGpio(id, PIN_DE_SALIDA[id], extraBorne, true));
    const montaje = montajeDe(salidas[id]);
    if (montaje === "ssr") {
      bornesEsp.push({ id: `gnd_${id}`, rotulo: "GND" });
      componentes.push(ssr(m, de));
      conexiones.push(
        { de: `esp32.${id}`, a: `${m}.g`, red: "puerta", cable: "verde", etiqueta: `IN-${k}`, nota: NOTA_ENTRADA_SSR },
        { de: `esp32.gnd_${id}`, a: `${m}.gnd`, red: "gnd", cable: "negro", etiqueta: `GND-R${k}`, nota: NOTA_ENTRADA_MENOS_SSR },
        { de: `${m}.d`, a: `${carga}.menos`, red: "carga", cable: "violeta", etiqueta: `OUT-${k}`, nota: NOTA_SALIDA_SSR },
        { de: `${m}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `GND-O${k}`, nota: NOTA_SALIDA_MENOS_SSR },
      );
      return;
    }
    if (montaje === "mosfet") {
      componentes.push(mosfet(m, de));
      conexiones.push(
        { de: `esp32.${id}`, a: `${m}.g`, red: "puerta", cable: "verde", etiqueta: `G-${k}`, nota: notaPuerta },
        { de: `${m}.d`, a: `${carga}.menos`, red: "carga", cable: "violeta", etiqueta: `D-${k}`, nota: NOTA_DRENADOR },
        { de: `${m}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `S-${k}`, nota: NOTA_FUENTE_MOSFET },
      );
      return;
    }
    const bajo = salidas[id].activoBajo;
    bornesEsp.push({ id: `v5_${id}`, rotulo: "5V" }, { id: `gnd_${id}`, rotulo: "GND" });
    componentes.push(rele(m, de, bajo));
    conexiones.push(
      {
        de: `esp32.${id}`,
        a: `${m}.g`,
        red: "puerta",
        cable: "verde",
        etiqueta: `IN-${k}`,
        nota: bajo ? NOTA_ENTRADA_RELE : NOTA_ENTRADA_RELE_ALTO,
      },
      { de: `esp32.v5_${id}`, a: `${m}.vcc`, red: "vcc", cable: "rojo", etiqueta: `VCC-${k}`, nota: NOTA_VCC_RELE },
      { de: `esp32.gnd_${id}`, a: `${m}.gnd`, red: "gnd", cable: "negro", etiqueta: `GND-R${k}` },
      { de: `${m}.d`, a: `${carga}.menos`, red: "carga", cable: "violeta", etiqueta: `NO-${k}`, nota: NOTA_NO_RELE },
      { de: `${m}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `COM-${k}`, nota: NOTA_COM_RELE },
    );
  };
  const bornesEsp: Borne[] = [
    { id: "v3", rotulo: "3V3" },
    { id: "gnd_sensores", rotulo: "GND" },
    borneGpio("sda", "PIN_I2C_SDA", " · SDA"),
    borneGpio("scl", "PIN_I2C_SCL", " · SCL"),
  ];

  // Sensores: los dos en el mismo bus, a 3,3 V.
  componentes.push(sensor("sht45", "SHT45"), sensor("scd40", "SCD40"));
  for (const [n, id] of [
    [1, "sht45"],
    [2, "scd40"],
  ] as const) {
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

  // Atomizadores: MOSFET, placa de excitación y disco; con la variante por pulso, además
  // un contacto en paralelo con el botón de la placa.
  for (const [letra, pinBoton] of [
    ["A", "PIN_BOTON_ATOMIZADOR_A"],
    ["B", "PIN_BOTON_ATOMIZADOR_B"],
  ] as const) {
    const l = letra.toLowerCase() as "a" | "b";
    if (!salidas[`atomizador_${l}`].instalada) continue;
    if (porPulso) {
      bornesEsp.push(borneGpio(`boton_${l}`, pinBoton, "", true));
      componentes.push({
        id: `contacto_${l}`,
        tipo: "contacto",
        nombre: `Contacto del botón ${letra}`,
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
          de: `esp32.boton_${l}`,
          a: `contacto_${l}.entrada`,
          red: "puerta",
          cable: "verde",
          etiqueta: `P-${letra}`,
          nota: "Nivel alto = botón pulsado. Con la resistencia en serie que pida el optoacoplador o el transistor.",
        },
        { de: `contacto_${l}.gnd`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `GND-P${letra}` },
      );
    }
    conmutar(`atomizador_${l}`, letra, `atomizador ${letra}`, `placa_${l}`);
    componentes.push({
      id: `placa_${l}`,
      tipo: "placa",
      nombre: `Placa atomizador ${letra}`,
      detalle: "excitación del disco",
      bornes: [
        { id: "mas", rotulo: "+5 V" },
        { id: "menos", rotulo: "−" },
        { id: "disco1", rotulo: "disco" },
        { id: "disco2", rotulo: "disco" },
        ...(porPulso
          ? [
              { id: "boton1", rotulo: "botón" },
              { id: "boton2", rotulo: "botón" },
            ]
          : []),
      ],
    });
    componentes.push({
      id: `disco_${l}`,
      tipo: "disco",
      nombre: `Disco ${letra}`,
      detalle: "ultrasónico, 20 mm",
      bornes: [
        { id: "c1", rotulo: "1" },
        { id: "c2", rotulo: "2" },
      ],
    });
    conexiones.push(
      { de: "borna_5v.v5", a: `placa_${l}.mas`, red: "5v", cable: "rojo", etiqueta: `5V-${letra}`, nota: NOTA_USB },
      {
        de: `placa_${l}.disco1`,
        a: `disco_${l}.c1`,
        red: "disco",
        cable: "gris",
        etiqueta: `D${letra}-1`,
        nota: "Los dos cables del disco, a su placa.",
      },
      { de: `placa_${l}.disco2`, a: `disco_${l}.c2`, red: "disco", cable: "gris", etiqueta: `D${letra}-2` },
    );
    if (porPulso) {
      conexiones.push(
        {
          de: `contacto_${l}.c1`,
          a: `placa_${l}.boton1`,
          red: "boton",
          cable: "marron",
          etiqueta: `B${letra}-1`,
          nota: "En paralelo con el botón de la placa: el firmware lo cierra 200 ms, medio segundo después de alimentarla.",
        },
        { de: `contacto_${l}.c2`, a: `placa_${l}.boton2`, red: "boton", cable: "marron", etiqueta: `B${letra}-2` },
      );
    }
  }

  // Ventilador, con su diodo en antiparalelo.
  if (salidas.ventilador.instalada) {
    const { pwm, canal } = salidas.ventilador;
    conmutar(
      "ventilador",
      "V",
      "ventilador",
      "ventilador",
      pwm ? " · PWM" : "",
      pwm ? `${NOTA_PUERTA} Señal PWM de 25 kHz${typeof canal === "number" ? ` (canal LEDC ${canal})` : ""}: regula la potencia del ventilador.` : NOTA_PUERTA,
    );
    componentes.push(
      {
        id: "ventilador",
        tipo: "ventilador",
        nombre: "Ventilador",
        detalle: "50 mm, 5 V",
        bornes: [
          { id: "mas", rotulo: "+" },
          { id: "menos", rotulo: "−" },
        ],
      },
      {
        id: "diodo",
        tipo: "diodo",
        nombre: "Diodo",
        detalle: "1N5819 (Schottky)",
        bornes: [
          { id: "catodo", rotulo: "cátodo (raya)" },
          { id: "anodo", rotulo: "ánodo" },
        ],
      },
    );
    conexiones.push(
      { de: "borna_5v.v5", a: "ventilador.mas", red: "5v", cable: "rojo", etiqueta: "5V-V", nota: NOTA_USB },
      {
        de: "diodo.catodo",
        a: "ventilador.mas",
        red: "5v",
        cable: "rojo",
        etiqueta: "DI-K",
        nota: "Diodo en antiparalelo con el motor: el cátodo (la raya) al +5 V.",
      },
      {
        de: "diodo.anodo",
        a: "ventilador.menos",
        red: "carga",
        cable: "violeta",
        etiqueta: "DI-A",
        nota: {
          rele: "El ánodo al «−» del ventilador, que es el borne NO del relé.",
          ssr: "El ánodo al «−» del ventilador, que es la salida + del SSR.",
          mosfet: "El ánodo al «−» del ventilador, que es el drenador del MOSFET.",
        }[montajeDe(salidas.ventilador)],
      },
    );
  }

  if (salidas.calentador.instalada) {
    conmutar("calentador", "C", "calentador", "calentador");
    componentes.push({
      id: "calentador",
      tipo: "calentador",
      nombre: "Calentador",
      detalle: "2 almohadillas en paralelo",
      bornes: [
        { id: "mas", rotulo: "+" },
        { id: "menos", rotulo: "−" },
      ],
    });
    conexiones.push(
      {
        de: "borna_5v.v5",
        a: "calentador.mas",
        red: "5v",
        cable: "rojo",
        etiqueta: "5V-C",
        nota: "Sin el mando de niveles, si lo trae. Es la carga que más consume: cable grueso y corto.",
      },
    );
  }

  // Sensor opcional de nivel del depósito: un interruptor de flotador, sin polaridad, entre
  // una entrada con la resistencia interna a positivo y masa.
  if (conFlotador) {
    bornesEsp.push(borneGpio("deposito", "PIN_NIVEL_DEPOSITO"), { id: "gnd_deposito", rotulo: "GND" });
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
      borneGpio("sustrato", "PIN_SONDA_SUSTRATO"),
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

  // Alimentación de las cargas: fuente, fusible, bornas de reparto y condensador.
  bornesEsp.push({ id: "gnd", rotulo: "GND" });
  componentes.push(
    {
      id: "fuente",
      tipo: "fuente",
      nombre: "Fuente de 5 V",
      detalle: "cargas: ≥ 3 A, mejor 4 A",
      bornes: [
        { id: "mas", rotulo: "+5 V" },
        { id: "gnd", rotulo: "GND" },
      ],
    },
    {
      id: "fusible",
      tipo: "fusible",
      nombre: "Fusible",
      detalle: "4 A, o polifusible",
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
