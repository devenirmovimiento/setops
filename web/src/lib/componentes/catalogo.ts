// Catálogo de piezas con las que se puede montar una estación: lo que conmuta una salida (lo
// que la API llama `conmutador`, docs/api.md, «/api/composicion»), lo que enciende cada salida
// (las cargas: atomizadores, ventiladores, calentadores, luz, bomba) y los sensores. Elegir
// un conmutador fija el tipo y propone la polaridad; elegir una carga dice qué función tiene
// la salida, cuánto gasta y cómo se monta. Datos sin React: lo leen la subsección
// «Placa y composición» de cada estación, el inventario (src/lib/equipo.ts) y los tests. La fuente de los
// consumos y las notas de montaje es docs/hardware.md (lista de materiales, etapa de
// potencia, protecciones y presupuesto de corriente): son valores típicos, a medir.
//
// Lo que se dice de cada pieza es lo de los módulos habituales; si el tuyo es distinto
// (otra polaridad, un puente H/L), manda lo que diga su serigrafía.

import { AVISO_BME280 } from "@/lib/api-estacion/modelos-sensor";
import { admitePwm } from "@/lib/api-estacion/composicion";
import type { Conmutador, FuncionConocida } from "@/lib/api-estacion/tipos";

export interface PiezaConmutador {
  /** Estable: va en los formularios. */
  id: string;
  nombre: string;
  /** Lo que es, en una frase corta, para la lista. */
  resumen: string;
  conmutador: Exclude<Conmutador, "sin_declarar">;
  /** Se activa con la entrada a nivel bajo (la polaridad que propone). */
  activoBajo: boolean;
  /** Se puede regular por PWM (la potencia de un ventilador, el brillo de una luz): solo un MOSFET activo a nivel alto. */
  admitePwm: boolean;
  /** Los bornes del lado de la señal, como vienen serigrafiados. */
  bornes: string;
  /** De dónde se alimenta el módulo (no la carga). */
  alimentacion: string;
  /** Lo que hay que saber al montarla. */
  notas: string[];
}

export const PIEZAS_CONMUTADOR: readonly PiezaConmutador[] = [
  {
    id: "mosfet-modulo",
    nombre: "Módulo MOSFET de nivel lógico",
    resumen: "MOSFET de canal N que conduce con los 3,3 V del ESP32 (IRLZ44N, AO3400, módulos tipo D4184)",
    conmutador: "mosfet",
    activoBajo: false,
    admitePwm: true,
    bornes: "SIG (o IN) y GND; la carga entre V+ y V−",
    alimentacion: "No necesita alimentación propia: la puerta se mueve con el GPIO",
    notas: [
      "Corta el lado de masa: el «−» de la carga va al drenador (V− o OUT−), no a GND.",
      "Con 100–220 Ω en serie en la puerta y 10 kΩ de la puerta a masa, si el módulo no las trae.",
      "Es el único que regula por PWM la potencia de un ventilador o el brillo de una luz. Los módulos con optoacoplador (PC817) no siguen los 25 kHz: con ellos déjalo al 100 %.",
    ],
  },
  {
    id: "ky-019",
    nombre: "Relé KY-019",
    resumen: "Módulo de relé de un canal (bobina de 5 V) que se activa con la entrada a nivel alto",
    conmutador: "rele",
    activoBajo: false,
    admitePwm: false,
    bornes: "S (señal), + y −; la carga entre COM y NO",
    alimentacion: "+ al 5V de la placa (la bobina gasta 60–80 mA, más de lo que da un GPIO) y − a la masa común",
    notas: [
      "Nivel alto = encendido. La entrada S va directa al GPIO: con los 3,3 V del ESP32 conmuta en las cajas de este proyecto, aunque el módulo sea de 5 V; compruébalo con «Probar las salidas».",
      "La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia.",
      "Un relé no se regula por PWM: con el ventilador en un KY-019 gira siempre al 100 %.",
    ],
  },
  {
    id: "rele-activo-bajo",
    nombre: "Relé de un canal activo a nivel bajo",
    resumen: "Módulo de relé que cierra con la entrada a masa y no trae puente H/L",
    conmutador: "rele",
    activoBajo: true,
    admitePwm: false,
    bornes: "IN, VCC y GND; la carga entre COM y NO",
    alimentacion: "VCC al 5V de la placa (la bobina gasta 60–80 mA) y GND a la masa común",
    notas: [
      "Nivel bajo = encendido. Un módulo de 5 V puede no ver como «alto» los 3,3 V del ESP32 y no llegar a apagar: compruébalo con «Probar las salidas».",
      "La carga, entre COM y NO; nunca en NC: quedaría encendida mientras la placa arranca o se reinicia.",
      "Si el módulo trae puente H/L, ponlo en H y elige el KY-019 (activo a nivel alto).",
    ],
  },
  {
    id: "ssr-continua",
    nombre: "Relé de estado sólido de continua",
    resumen: "SSR DC-DC (entrada de 3–32 V) para cargas de continua",
    conmutador: "ssr",
    activoBajo: false,
    admitePwm: false,
    bornes: "Entrada + y −; salida + y − (respeta la polaridad de la salida)",
    alimentacion: "Sin alimentación propia: la entrada + al GPIO y la − a la masa común",
    notas: [
      "Nivel alto = encendido. Elige uno de continua (DC-DC): los de alterna (DA) no cortan una carga de 5 V.",
      "Corta el lado de masa como un MOSFET: la salida + al «−» de la carga y la salida − a la masa común.",
      "No se regula por PWM: los baratos no siguen los 25 kHz.",
    ],
  },
];

export function piezaConmutador(id: string): PiezaConmutador | undefined {
  return PIEZAS_CONMUTADOR.find((p) => p.id === id);
}

/**
 * La pieza del catálogo que corresponde a lo que dice la placa, o `undefined` si ninguna
 * (sin declarar, o un conmutador con una polaridad que ninguna pieza tiene).
 */
export function piezaDe(conmutador: Conmutador, activoBajo: boolean): PiezaConmutador | undefined {
  return PIEZAS_CONMUTADOR.find((p) => p.conmutador === conmutador && p.activoBajo === activoBajo);
}

/** `true` si lo que dice cada pieza sobre el PWM es lo que dice la regla del firmware. */
export function catalogoCoherente(): boolean {
  return PIEZAS_CONMUTADOR.every((p) => p.admitePwm === admitePwm(p.conmutador, p.activoBajo));
}

// ---------------------------------------------------------------------------------------------
// Cargas: lo que enciende cada salida.
// ---------------------------------------------------------------------------------------------

/** Qué pines de la placa usa una pieza. */
export type PinesPieza =
  /** Un GPIO de salida (a través de su conmutador). */
  | "salida"
  /** Un GPIO de salida y otro para el contacto del botón de su placa (`pin_pulso`). */
  | "salida_y_pulso"
  /** El bus I²C (SDA y SCL), compartido. */
  | "i2c"
  /** Un GPIO de entrada con la resistencia interna a positivo (no del 34 al 39). */
  | "entrada"
  /** Un GPIO de un hilo con 4,7 kΩ a 3,3 V (no del 34 al 39). */
  | "un_hilo"
  /** Un GPIO del ADC1 (32 a 36 y 39) para una señal analógica. */
  | "analogica";

export const TEXTO_PINES: Record<PinesPieza, string> = {
  salida: "Un GPIO de salida, a través de su conmutador",
  salida_y_pulso: "Un GPIO de salida y otro para el contacto de su botón",
  i2c: "El bus I²C (SDA y SCL, compartido)",
  entrada: "Un GPIO de entrada con resistencia interna (no del 34 al 39) y GND",
  un_hilo: "Un GPIO con 4,7 kΩ a 3,3 V (no del 34 al 39), 3V3 y GND",
  analogica: "Un GPIO del ADC1 (32 a 36 o 39), 3V3 y GND",
};

export interface PiezaCarga {
  /** Estable: va en la base de datos (`composicion_piezas.pieza`) y en los formularios. */
  id: string;
  nombre: string;
  resumen: string;
  /** La función de la salida que la lleva. */
  funcion: FuncionConocida;
  /** Tensión de la carga. */
  tension_v: 5 | 12;
  /** Corriente típica encendida, en mA: el mínimo y el máximo habituales (a medir). */
  corriente_ma: readonly [number, number];
  /** Es inductiva (un motor, una bomba): lleva diodo en antiparalelo. */
  diodo: boolean;
  /** Se puede regular por PWM (con un MOSFET activo a nivel alto). */
  pwm: boolean;
  pines: Extract<PinesPieza, "salida" | "salida_y_pulso">;
  /** Lo que hay que saber al montarla. */
  notas: string[];
}

export const PIEZAS_CARGA: readonly PiezaCarga[] = [
  {
    id: "atomizador",
    nombre: "Atomizador ultrasónico de 20 mm",
    resumen: "Disco de 20 mm con su placa de excitación (~108 kHz) que arranca nebulizando al darle 5 V",
    funcion: "humedad",
    tension_v: 5,
    corriente_ma: [300, 500],
    diodo: false,
    pwm: false,
    pines: "salida",
    notas: [
      "Prueba: con su interruptor en ON, desenchufa y vuelve a enchufar. Si nebuliza sin tocar nada, basta la salida; si hay que pulsarlo otra vez, es el de pulso.",
      "El disco nunca en seco: con un flotador en el depósito se apaga a los 5 s de quedarse sin agua.",
      "Por un conector USB-A hembra con bornera: +5 V a la línea de 5 V y el − al conmutador.",
    ],
  },
  {
    id: "atomizador-pulso",
    nombre: "Atomizador de 20 mm con botón (por pulso)",
    resumen: "El mismo atomizador, pero su placa arranca apagada y pide pulsar el botón tras recibir alimentación",
    funcion: "humedad",
    tension_v: 5,
    corriente_ma: [300, 500],
    diodo: false,
    pwm: false,
    pines: "salida_y_pulso",
    notas: [
      "Se corta la alimentación para apagar y, medio segundo después de darla, la placa cierra 200 ms un contacto en paralelo con el botón: un transistor u optoacoplador en un segundo GPIO (el pulso de la salida).",
      "Solo vale si la placa arranca apagada y un pulso la deja nebulizando de forma continua.",
    ],
  },
  {
    id: "ventilador-usb",
    nombre: "Ventilador USB de 5 V (50 mm, sin escobillas)",
    resumen: "Ventilador de 50 mm por USB, para meter aire por el filtro",
    funcion: "extraccion",
    tension_v: 5,
    corriente_ma: [100, 200],
    diodo: true,
    pwm: true,
    pines: "salida",
    notas: [
      "Diodo Schottky 1N5819 en antiparalelo: cátodo (la raya) a +5 V y ánodo al lado del conmutador. Un 1N4007 solo vale con la potencia al 100 %.",
      "Con un MOSFET activo a nivel alto se regula por PWM (la potencia del ventilador); con un relé gira siempre al 100 %.",
    ],
  },
  {
    id: "ventilador-pc-pwm",
    nombre: "Ventilador de PC de 4 hilos (12 V, PWM)",
    resumen: "Ventilador de 80–120 mm con entrada PWM propia; más caudal y menos ruido que uno USB",
    funcion: "extraccion",
    tension_v: 12,
    corriente_ma: [100, 300],
    diodo: true,
    pwm: true,
    pines: "salida",
    notas: [
      "Necesita una fuente de 12 V con la masa común con el ESP32.",
      "Conmútalo por su alimentación (MOSFET en el lado de masa, con diodo) como los demás: el firmware no usa su hilo PWM propio ni lee el tacómetro.",
      "El hilo azul (PWM) suelto deja el ventilador al 100 %; regulado por el MOSFET, por debajo de ~30 % puede pararse.",
    ],
  },
  {
    id: "almohadilla-calefactora",
    nombre: "Almohadilla calefactora USB de 5 V",
    resumen: "Almohadilla de tela de un calentador USB de varias; dos por caja",
    funcion: "calor",
    tension_v: 5,
    corriente_ma: [500, 1000],
    diodo: false,
    pwm: false,
    pines: "salida",
    notas: [
      "Es resistiva: no necesita diodo. Mide su resistencia R con el multímetro: la corriente es 5 V / R; dos en paralelo suman.",
      "Si el calentador trae mando de niveles, quítalo: las almohadillas van directas al conmutador.",
      "Lleva tiempo máximo encendido y se apaga si falla el SHT45: no la conectes sin conmutador.",
    ],
  },
  {
    id: "tira-led-5v",
    nombre: "Tira LED de 5 V",
    resumen: "Tira de LED blancos de 5 V para el ciclo de luz",
    funcion: "luz",
    tension_v: 5,
    corriente_ma: [200, 1000],
    diodo: false,
    pwm: true,
    pines: "salida",
    notas: [
      "Unos 60 mA por cada 10 cm (tira de 60 LED/m): mide la tuya antes de sumarla al presupuesto de la fuente.",
      "Luz fría (6500 K). A las setas les basta poca; para brotes y plantas, cuenta tiras por toda la bandeja y cerca de las hojas.",
      "Con un MOSFET activo a nivel alto se regula su brillo por PWM (firmware 0.34.0); con un relé va siempre al 100 %.",
    ],
  },
  {
    id: "tira-led-12v",
    nombre: "Tira LED de 12 V",
    resumen: "Tira de LED de 12 V, para cajas con fuente de 12 V",
    funcion: "luz",
    tension_v: 12,
    corriente_ma: [200, 1000],
    diodo: false,
    pwm: true,
    pines: "salida",
    notas: [
      "Necesita una fuente de 12 V con la masa común con el ESP32.",
      "Corta el lado de masa, como las demás cargas.",
      "Con un MOSFET activo a nivel alto se regula su brillo por PWM (firmware 0.34.0); con un relé va siempre al 100 %.",
    ],
  },
  {
    id: "ventilador-interior",
    nombre: "Ventilador interior de recirculación (5 V)",
    resumen: "Ventilador pequeño (30–40 mm) que mueve el aire dentro de la caja sin sacarlo",
    funcion: "recirculacion",
    tension_v: 5,
    corriente_ma: [50, 150],
    diodo: true,
    pwm: true,
    pines: "salida",
    notas: [
      "Diodo en antiparalelo como el de renovación.",
      "Que no apunte al SHT45 ni a la niebla directamente: mezcla el aire, no lo seca.",
    ],
  },
  {
    id: "bomba-5v",
    nombre: "Bomba sumergible de 5 V",
    resumen: "Bomba pequeña que rellena el depósito de los atomizadores desde otro mayor",
    funcion: "rellenado",
    tension_v: 5,
    corriente_ma: [100, 300],
    diodo: true,
    pwm: false,
    pines: "salida",
    notas: [
      "Exige el flotador del depósito: es lo que la para. Pon además un rebosadero y, mejor, un segundo flotador de seguridad.",
      "Diodo en antiparalelo: es un motor.",
      "Puede inundar: la placa la bloquea si agota su tiempo sin que suba el nivel, hasta que alguien la rearme.",
    ],
  },
  {
    id: "bomba-riego-5v",
    nombre: "Bomba de riego de 5 V",
    resumen: "Bomba pequeña que lleva agua del depósito a la maceta, por la humedad del suelo o por horario",
    funcion: "riego",
    tension_v: 5,
    corriente_ma: [100, 300],
    diodo: true,
    pwm: false,
    pines: "salida",
    notas: [
      "Válvula antirretorno en el tubo y un corte de sifón: la salida, por encima del nivel del depósito, o un agujero de aire en el punto más alto. Si no, el agua sigue saliendo con la bomba parada.",
      "Bandeja bajo la maceta con sitio para la dosis entera; mejor, con su flotador: con agua en la bandeja no se riega.",
      "Diodo en antiparalelo: es un motor.",
      "Una sola por caja. La placa limita cada riego (120 s como mucho), la pausa entre riegos y el total del día, y la bloquea si dos riegos seguidos no mojan la tierra.",
    ],
  },
  {
    id: "enchufe-rele",
    nombre: "Enchufe con relé para el deshumidificador",
    resumen: "Enchufe de red cerrado y homologado, con entrada de control de 5 V, en el que se enchufa el deshumidificador",
    funcion: "secado",
    tension_v: 5,
    corriente_ma: [5, 100],
    diodo: false,
    pwm: false,
    pines: "salida",
    notas: [
      "Los dos cables de la caja van solo a su entrada de control. La red de 230 V no sale del enchufe: nada de relés sueltos con cables de red.",
      "Tiene que aguantar el arranque de un compresor, varias veces su consumo: mira la potencia que admite con motores.",
      "El deshumidificador, con interruptor mecánico: al darle corriente tiene que arrancar solo.",
      "Uno por caja. La placa lo apaga si falla el SHT45, si nebuliza un atomizador o si la caja se calienta, y lo deja 3 min apagado antes de volver a arrancar.",
    ],
  },
  {
    id: "deshumidificador-12v",
    nombre: "Deshumidificador Peltier de 12 V",
    resumen: "Deshumidificador pequeño sin compresor, para cajas de pocos litros, con fuente de 12 V",
    funcion: "secado",
    tension_v: 12,
    corriente_ma: [1500, 3000],
    diodo: false,
    pwm: false,
    pines: "salida",
    notas: [
      "Necesita una fuente de 12 V con la masa común con el ESP32. Nunca de los 5 V ni de un pin de la placa.",
      "Todo o nada, con un relé o un MOSFET que aguante su corriente: no se regula por PWM.",
      "Seca poco y calienta: vacía su depósito antes de que se llene, o ponle un desagüe.",
    ],
  },
  {
    id: "enchufe-frio",
    nombre: "Enchufe con contactor para el aparato de frío",
    resumen: "Enchufe de red cerrado y homologado, con contactor o relé para motores y entrada de control de 5 V, en el que se enchufa el aparato",
    funcion: "frio",
    tension_v: 5,
    corriente_ma: [5, 100],
    diodo: false,
    pwm: false,
    pines: "salida",
    notas: [
      "Los dos cables de la caja van solo a su entrada de control. La red de 230 V no sale del enchufe: nada de relés sueltos con cables de red.",
      "Un compresor es una carga inductiva: pide al arrancar de 5 a 8 veces su consumo y suelda los contactos de un relé pequeño. Mira la potencia que admite con motores (categoría AC-3), no la de resistencias.",
      "El aparato tiene que arrancar solo al darle corriente: uno con botón electrónico se queda apagado. Su propio termostato, al mínimo.",
      "Uno por caja. La placa lo apaga si falla el SHT45, si calienta un calentador o a 8 °C. Con compresor lo deja 3 min apagado entre dos arranques y no lo para antes de 2 min.",
    ],
  },
  {
    id: "enfriador-12v",
    nombre: "Enfriador Peltier de 12 V",
    resumen: "Célula Peltier con sus dos disipadores y ventiladores, sin compresor, para cajas de pocos litros, con fuente de 12 V",
    funcion: "frio",
    tension_v: 12,
    corriente_ma: [4000, 6000],
    diodo: false,
    pwm: false,
    pines: "salida",
    notas: [
      "Necesita una fuente de 12 V que dé su corriente, con la masa común con el ESP32. Nunca de los 5 V ni de un pin de la placa.",
      "Todo o nada, con un MOSFET o un relé que aguante su corriente: no se regula por PWM. En «Placa y composición» declara que no lleva compresor.",
      "El lado caliente, fuera de la caja: dentro, calienta más de lo que enfría. En el frío condensa agua: que caiga a un desagüe y no sobre la electrónica.",
    ],
  },
  {
    id: "electrovalvula-co2-12v",
    nombre: "Electroválvula de CO₂ de 12 V, normalmente cerrada",
    resumen: "Válvula de gas entre el regulador de una botella de CO₂ y la caja, para enriquecer el aire de las plantas, con fuente de 12 V",
    funcion: "co2",
    tension_v: 12,
    corriente_ma: [200, 700],
    diodo: true,
    pwm: false,
    pines: "salida",
    notas: [
      "Normalmente cerrada, sin excepción: sin corriente, con la placa apagada o reiniciándose, no pasa gas. Para gas y para la presión de salida del regulador.",
      "Detrás de un regulador con válvula de aguja y con un antirretorno hacia la caja. Botella de pie, sujeta y fuera del dormitorio.",
      "Diodo en antiparalelo: es una bobina. Con MOSFET, activo a nivel alto y con su resistencia de la puerta a masa; con relé, por el contacto NO, para que un reinicio no la abra.",
      "Una por caja, y con extracción montada. La placa da pulsos de 10 s como mucho, nunca abre por encima de 1500 ppm y la bloquea si el CO₂ no sube.",
      "El CO₂ asfixia y el sensor de la caja no mide la habitación: pon un detector de CO₂ de ambiente.",
    ],
  },
];

// ---------------------------------------------------------------------------------------------
// Sensores.
// ---------------------------------------------------------------------------------------------

/** El sensor de la estación al que corresponde (los de `GET /api/placa`). */
export type ElementoSensor = "sht45" | "scd40" | "deposito" | "sustrato" | "suelo" | "bandeja";

export interface PiezaSensor {
  id: string;
  nombre: string;
  resumen: string;
  elemento: ElementoSensor;
  tension_v: 3.3;
  /** Corriente típica (los picos, en `notas`). */
  corriente_ma: readonly [number, number];
  pines: Extract<PinesPieza, "i2c" | "entrada" | "un_hilo" | "analogica">;
  /** Dirección I²C, si va por I²C. */
  direccion?: string;
  notas: string[];
}

export const PIEZAS_SENSOR: readonly PiezaSensor[] = [
  {
    id: "sht45",
    nombre: "SHT45",
    resumen: "Temperatura y humedad de referencia: con ellas se regula",
    elemento: "sht45",
    tension_v: 3.3,
    corriente_ma: [0, 1],
    pines: "i2c",
    direccion: "0x44",
    notas: [
      "A 3,3 V (pin 3V3), nunca a 5 V. Cable corto, menos de 50 cm, y lejos de los de las cargas.",
      "Lejos de la niebla y protegido: cerca del 100 % se satura.",
    ],
  },
  {
    id: "sht31",
    nombre: "SHT31",
    resumen: "Temperatura y humedad, en lugar del SHT45: con ellas se regula",
    elemento: "sht45",
    tension_v: 3.3,
    corriente_ma: [0, 2],
    pines: "i2c",
    direccion: "0x44",
    notas: [
      "A 3,3 V (pin 3V3), nunca a 5 V. Cable corto, menos de 50 cm, y lejos de los de las cargas.",
      "Lejos de la niebla y protegido: cerca del 100 % se satura y tarda en secarse, porque la placa no usa su calentador interno.",
      "Misma dirección que el SHT45 (0x45 con ADDR a 3V3): declara el modelo en «Placa y composición».",
    ],
  },
  {
    id: "bme280",
    nombre: "BME280",
    resumen: "Temperatura, humedad y presión, en lugar del SHT45. No recomendado para setas",
    elemento: "sht45",
    tension_v: 3.3,
    corriente_ma: [0, 1],
    pines: "i2c",
    direccion: "0x76",
    notas: [
      "A 3,3 V (pin 3V3), nunca a 5 V. Cable corto, menos de 50 cm, y lejos de los de las cargas.",
      AVISO_BME280,
      "En 0x76 o 0x77 según SDO: declara el modelo en «Placa y composición». Su presión corrige el CO₂ en lugar de la altitud.",
      "Que sea BME280 y no BMP280: el BMP280 no mide la humedad y la placa no lo acepta.",
    ],
  },
  {
    id: "scd40",
    nombre: "SCD40",
    resumen: "CO₂ (y temperatura y humedad de contraste)",
    elemento: "scd40",
    tension_v: 3.3,
    corriente_ma: [15, 175],
    pines: "i2c",
    direccion: "0x62",
    notas: [
      "Picos de hasta unos 175 mA durante la medida: desde el pin 3V3, no desde un GPIO.",
      "Comparte el bus con el SHT45. Pon la altitud y calíbralo al estrenarlo (docs/hardware.md, «Altitud y calibración del CO₂»).",
    ],
  },
  {
    id: "scd41",
    nombre: "SCD41",
    resumen: "CO₂ (y temperatura y humedad de contraste), en lugar del SCD40",
    elemento: "scd40",
    tension_v: 3.3,
    corriente_ma: [15, 175],
    pines: "i2c",
    direccion: "0x62",
    notas: [
      "Se cablea, se alimenta y se calibra como el SCD40.",
      "No hay que declararlo: la placa lo identifica sola.",
    ],
  },
  {
    id: "flotador",
    nombre: "Interruptor de flotador",
    resumen: "Contacto libre de tensión (reed y boya) que dice si queda agua en el depósito",
    elemento: "deposito",
    tension_v: 3.3,
    corriente_ma: [0, 0],
    pines: "entrada",
    notas: [
      "Un cable al GPIO del flotador y el otro a GND. Nada a los 5 V de las cargas.",
      "Cerrado con agua y abierto sin ella (dale la vuelta a la boya si no): un cable roto se lee «sin agua» y falla hacia lo seguro.",
      "Actívalo con «El depósito lleva sensor de nivel» en los ajustes de la instalación.",
    ],
  },
  {
    id: "ds18b20",
    nombre: "Sonda DS18B20 sumergible",
    resumen: "Temperatura del sustrato; solo informa",
    elemento: "sustrato",
    tension_v: 3.3,
    corriente_ma: [1, 2],
    pines: "un_hilo",
    notas: [
      "Rojo a 3V3, negro a GND y datos al GPIO de la sonda, con 4,7 kΩ entre datos y 3,3 V (si su módulo no la trae).",
      "Con solo dos cables (modo parásito) no funciona.",
      "En el centro del bloque o de la maceta, con la vaina entera dentro; en una bolsa, sella el agujero.",
    ],
  },
  {
    id: "sonda-suelo",
    nombre: "Sonda capacitiva de humedad del suelo",
    resumen: "Humedad de la tierra, en % de su calibración; con ella riega la caja que lleva bomba de riego",
    elemento: "suelo",
    tension_v: 3.3,
    corriente_ma: [5, 10],
    pines: "analogica",
    notas: [
      "VCC a 3V3 (nunca a 5 V), GND a GND y AOUT a un GPIO del ADC1, con 1 MΩ entre AOUT y GND.",
      "Capacitiva, no resistiva: las de dos púas de metal desnudo se corroen en semanas y sueltan metal en la tierra.",
      "Clávala solo hasta la línea; sella con barniz o termorretráctil los cantos y la electrónica, que no aguantan el agua.",
      "Calíbrala al montarla y al cambiarla, en «Mantenimiento» → «Humedad del suelo».",
    ],
  },
  {
    id: "flotador-bandeja",
    nombre: "Flotador de la bandeja del riego",
    resumen: "Contacto libre de tensión que dice si hay agua en la bandeja de la maceta: con agua no se riega",
    elemento: "bandeja",
    tension_v: 3.3,
    corriente_ma: [0, 0],
    pines: "entrada",
    notas: [
      "Un cable a su GPIO y el otro a GND. Nada a los 5 V de las cargas.",
      "Al revés que el del depósito: cerrado con la bandeja seca y abierto con agua (dale la vuelta a la boya si no). Un cable roto se lee «con agua» y no se riega.",
      "Declara su GPIO en «Placa y composición», «Pines de los sensores».",
    ],
  },
];

/**
 * La pieza de un hueco del bus según el modelo que hay en él. Sin modelo, o con uno que no está en
 * el catálogo, la de fábrica (SHT45 o SCD40).
 */
export function piezaDelHueco(hueco: "sht45" | "scd40", modelo?: string | null): PiezaSensor {
  const suyas = PIEZAS_SENSOR.filter((p) => p.elemento === hueco);
  return suyas.find((p) => p.id === modelo) ?? suyas[0];
}

/** Cualquier pieza del catálogo. */
export type PiezaCatalogo =
  | ({ tipo: "conmutador" } & PiezaConmutador)
  | ({ tipo: "carga" } & PiezaCarga)
  | ({ tipo: "sensor" } & PiezaSensor);

export const PIEZAS_CATALOGO: readonly PiezaCatalogo[] = [
  ...PIEZAS_CONMUTADOR.map((p) => ({ tipo: "conmutador" as const, ...p })),
  ...PIEZAS_CARGA.map((p) => ({ tipo: "carga" as const, ...p })),
  ...PIEZAS_SENSOR.map((p) => ({ tipo: "sensor" as const, ...p })),
];

export function piezaCatalogo(id: string): PiezaCatalogo | undefined {
  return PIEZAS_CATALOGO.find((p) => p.id === id);
}

export function piezaCarga(id: string): PiezaCarga | undefined {
  return PIEZAS_CARGA.find((p) => p.id === id);
}

/** Las cargas que valen para una salida de esa función. */
export function cargasDeFuncion(funcion: string): PiezaCarga[] {
  return PIEZAS_CARGA.filter((p) => p.funcion === funcion);
}

/** «300–500 mA a 5 V»: el consumo de una pieza para la persona. */
export function textoConsumo(p: { corriente_ma: readonly [number, number]; tension_v: number }): string {
  const [min, max] = p.corriente_ma;
  const v = String(p.tension_v).replace(".", ",");
  if (max === 0) return `sin consumo (contacto a ${v} V)`;
  const enA = max >= 1000;
  const n = (x: number) => String(enA ? x / 1000 : x).replace(".", ",");
  const unidad = enA ? "A" : "mA";
  return `${min === max ? n(max) : `${n(min)}–${n(max)}`} ${unidad} a ${v} V`;
}

/** `true` si las piezas del catálogo son coherentes: ids únicos y PWM solo en lo de renovación. */
export function catalogoCompletoCoherente(): boolean {
  const ids = PIEZAS_CATALOGO.map((p) => p.id);
  return (
    new Set(ids).size === ids.length &&
    catalogoCoherente() &&
    PIEZAS_CARGA.every((p) => !p.pwm || ["extraccion", "recirculacion", "luz"].includes(p.funcion)) &&
    PIEZAS_CARGA.every((p) => p.pines !== "salida_y_pulso" || p.funcion === "humedad")
  );
}
