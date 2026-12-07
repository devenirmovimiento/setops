// Catálogo de piezas con las que se puede montar una estación. Por ahora, solo lo que
// conmuta una salida (lo que la API llama `conmutador`, docs/api.md, «/api/composicion»):
// elegir una pieza fija el tipo de conmutador y propone la polaridad. Datos sin React: lo
// leen el formulario «Qué conmuta cada salida» y los tests.
//
// Lo que se dice de cada pieza es lo de los módulos habituales; si el tuyo es distinto
// (otra polaridad, un puente H/L), manda lo que diga su serigrafía.

import { admitePwm } from "@/lib/api-estacion/composicion";
import type { Conmutador } from "@/lib/api-estacion/tipos";

export interface PiezaConmutador {
  /** Estable: va en los formularios. */
  id: string;
  nombre: string;
  /** Lo que es, en una frase corta, para la lista. */
  resumen: string;
  conmutador: Exclude<Conmutador, "sin_declarar">;
  /** Se activa con la entrada a nivel bajo (la polaridad que propone). */
  activoBajo: boolean;
  /** Se puede regular por PWM (la potencia del ventilador): solo un MOSFET activo a nivel alto. */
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
      "Es el único que regula la potencia del ventilador por PWM. Los módulos con optoacoplador (PC817) no siguen los 25 kHz: con ellos deja la potencia al 100 %.",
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
