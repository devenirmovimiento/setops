// Fuente única del cableado de una caja: componentes, bornes y conexiones. De aquí salen
// los esquemas SVG (svg.ts), la tabla de conexiones (tabla.ts), los archivos de
// docs/esquemas/ (archivos.ts, `npm run esquemas`) y la página /cableado.
//
// Es una PROPUESTA a confirmar con la placa de expansión y los módulos reales, igual que
// la tabla de pines de docs/hardware.md. Refleja su sección «Etapa de potencia y
// alimentación»: si cambia una, cambia la otra.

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
export type Red = "5v" | "gnd" | "3v3" | "sda" | "scl" | "puerta" | "carga" | "disco" | "boton" | "nivel" | "dato";

export interface Borne {
  id: string;
  /** Lo que se rotula junto al borne. Los del ESP32 llevan su GPIO. */
  rotulo: string;
  /** Solo en el ESP32: constante de config.h de ese pin. */
  pin?: NombrePin;
  /** Solo en el ESP32: el pin gobierna un actuador (puerta de un MOSFET o contacto de un botón). */
  salida?: boolean;
}

export type TipoComponente =
  | "esp32"
  | "sensor"
  | "mosfet"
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
  variante: Variante;
  componentes: Componente[];
  conexiones: Conexion[];
}

function borneGpio(id: string, pin: NombrePin, extra = "", salida = false): Borne {
  return { id, rotulo: `GPIO ${GPIO[pin]}${extra}`, pin, ...(salida ? { salida } : {}) };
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

/** Componentes y conexiones de una caja, según la variante. */
export function esquema(variante: Variante): Esquema {
  const conCalentador = variante === "con-calentador";
  const porPulso = variante === "atomizador-por-pulso";
  const conFlotador = variante === "sensor-deposito";
  const conSonda = variante === "sonda-sustrato";
  const componentes: Componente[] = [];
  const conexiones: Conexion[] = [];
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
  for (const [letra, pin, pinBoton] of [
    ["A", "PIN_ATOMIZADOR_A", "PIN_BOTON_ATOMIZADOR_A"],
    ["B", "PIN_ATOMIZADOR_B", "PIN_BOTON_ATOMIZADOR_B"],
  ] as const) {
    const l = letra.toLowerCase();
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
    bornesEsp.push(borneGpio(`atomizador_${l}`, pin, "", true));
    componentes.push(mosfet(`mosfet_${l}`, `atomizador ${letra}`), {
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
      { de: `esp32.atomizador_${l}`, a: `mosfet_${l}.g`, red: "puerta", cable: "verde", etiqueta: `G-${letra}`, nota: NOTA_PUERTA },
      { de: `mosfet_${l}.d`, a: `placa_${l}.menos`, red: "carga", cable: "violeta", etiqueta: `D-${letra}`, nota: NOTA_DRENADOR },
      { de: `mosfet_${l}.s`, a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: `S-${letra}`, nota: NOTA_FUENTE_MOSFET },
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
  bornesEsp.push(borneGpio("ventilador", "PIN_VENTILADOR", "", true));
  componentes.push(
    mosfet("mosfet_v", "ventilador"),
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
    { de: "esp32.ventilador", a: "mosfet_v.g", red: "puerta", cable: "verde", etiqueta: "G-V", nota: NOTA_PUERTA },
    { de: "mosfet_v.d", a: "ventilador.menos", red: "carga", cable: "violeta", etiqueta: "D-V", nota: NOTA_DRENADOR },
    { de: "mosfet_v.s", a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: "S-V", nota: NOTA_FUENTE_MOSFET },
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
      nota: "El ánodo al «−» del ventilador, que es el drenador del MOSFET.",
    },
  );

  if (conCalentador) {
    bornesEsp.push(borneGpio("calentador", "PIN_CALENTADOR", "", true));
    componentes.push(mosfet("mosfet_c", "calentador"), {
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
      { de: "esp32.calentador", a: "mosfet_c.g", red: "puerta", cable: "verde", etiqueta: "G-C", nota: NOTA_PUERTA },
      { de: "mosfet_c.d", a: "calentador.menos", red: "carga", cable: "violeta", etiqueta: "D-C", nota: NOTA_DRENADOR },
      { de: "mosfet_c.s", a: "borna_gnd.gnd", red: "gnd", cable: "negro", etiqueta: "S-C", nota: NOTA_FUENTE_MOSFET },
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
  return { variante, componentes, conexiones };
}

/** Componente y borne de un extremo `componente.borne`; `null` si no existen. */
export function buscarBorne(e: Esquema, extremo: string): { componente: Componente; borne: Borne } | null {
  const [idComponente, idBorne] = extremo.split(".");
  const componente = e.componentes.find((c) => c.id === idComponente);
  const borne = componente?.bornes.find((b) => b.id === idBorne);
  return componente && borne ? { componente, borne } : null;
}
