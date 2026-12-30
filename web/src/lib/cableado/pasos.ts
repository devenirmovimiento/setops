// Pasos de montaje de una caja, en orden, sacados de su configuración y de las notas del
// catálogo (src/lib/componentes/catalogo.ts) y de docs/hardware.md: alimentación y masa
// común, sensores, cada salida según lo que la conmuta, protecciones, flashear y declarar la
// composición en la placa, y la prueba de cada salida (con lo que calienta o moja
// desconectado al principio). Cada paso dice qué cables del esquema se ponen en él, por su
// código. Sin React: lo pintan /referencia/cableado y el «Armado» de cada estación.

import { NOMBRES_FUNCION, esIdFijo } from "@/lib/api-estacion/tipos";
import { direccionesClima2, nombreModelo } from "@/lib/api-estacion/modelos-sensor";
import { PINES_FABRICA, pruebaMaximaFuncion_s } from "@/lib/api-estacion/composicion";
import { PIEZAS_SENSOR, piezaConmutador, piezaDelHueco } from "@/lib/componentes/catalogo";
import {
  cargaDe,
  componentesDeSalida,
  conPulso,
  conScd40,
  esquemaDe,
  montajeDe,
  pinSensor,
  salidasInstaladas,
  sondasDeSuelo,
  ID_CLIMA_2,
  type Configuracion,
  type Esquema,
  type SalidaDeCaja,
} from "./datos";
import { amperios, presupuestoDe } from "./corriente";
import { nombreDeSalida } from "./materiales";

export type GrupoPaso = "preparar" | "alimentacion" | "sensores" | "salidas" | "protecciones" | "placa" | "prueba" | "cierre";

export interface Paso {
  /** Estable: el ancla del paso (`paso-<id>`). */
  id: string;
  grupo: GrupoPaso;
  titulo: string;
  /** Lo que se hace, en frases cortas y en orden. */
  texto: string[];
  /** Los códigos de los cables del esquema que se ponen en este paso. */
  cables: string[];
  /** Lo que no hay que hacer, o la salvaguarda: va destacado. */
  aviso?: string;
}

/** Cargas que calientan o mojan, que arrancan un aparato aparte o que sueltan gas: se prueban primero desconectadas (CLAUDE.md, «Seguridad física»). */
export function calientaOMoja(s: Pick<SalidaDeCaja, "funcion">): boolean {
  return s.funcion === "humedad" || s.funcion === "calor" || s.funcion === "rellenado" || s.funcion === "riego" || s.funcion === "secado" || s.funcion === "frio" || s.funcion === "co2";
}

/** Los cables de un esquema que tocan alguno de esos componentes. */
function cablesDe(e: Esquema, componentes: readonly string[], filtro: (de: string, a: string) => boolean = () => true): string[] {
  const set = new Set(componentes);
  return e.conexiones
    .filter((c) => (set.has(c.de.split(".")[0]) || set.has(c.a.split(".")[0])) && filtro(c.de, c.a))
    .map((c) => c.etiqueta);
}

/** «a», «a y b», «a, b y c». */
function listaY(partes: string[]): string {
  return partes.length <= 1 ? (partes[0] ?? "") : `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}`;
}

/** «a», «a ni b», «a, b ni c»: para «no lleva…». */
function listaNi(partes: string[]): string {
  return partes.length <= 1 ? (partes[0] ?? "") : `${partes.slice(0, -1).join(", ")} ni ${partes.at(-1)}`;
}

/** Cómo se cablea lo que conmuta la salida, según su tipo. */
function textoConmutador(s: SalidaDeCaja, nombre: string): string[] {
  const pieza = s.modulo ? piezaConmutador(s.modulo) : undefined;
  switch (montajeDe(s)) {
    case "mosfet":
      return [
        `Monta el ${pieza?.nombre ?? "módulo MOSFET"} de ${nombre} en el lado de masa: su entrada (SIG o la puerta G) al GPIO ${s.pin}, su fuente (S o GND) a la borna GND y el «−» de la carga al drenador (D o V−), nunca a GND.`,
        "Si el módulo no las trae: 100–220 Ω en serie con la puerta y 10 kΩ de la puerta a masa (la carga queda apagada mientras el ESP32 arranca).",
        ...(s.conmutador === "sin_declarar"
          ? [`La placa tiene esta salida «sin declarar»: se ha dibujado con un MOSFET por su polaridad. Declara lo que montes en la subsección «Placa y composición».`]
          : []),
      ];
    case "ssr":
      return [
        `Monta el relé de estado sólido de continua de ${nombre}: entrada + al GPIO ${s.pin} y entrada − a un GND del ESP32.`,
        "Salida + del SSR al «−» de la carga y salida − a la borna GND: corta el lado de masa, como un MOSFET. Uno de continua (DC-DC), nunca de alterna.",
      ];
    case "rele": {
      if (s.modulo === "ky-019") {
        return [
          `Monta el relé KY-019 de ${nombre}: S al GPIO ${s.pin} (nivel alto = encendido), + al 5V de la placa del ESP32 y − a un GND del ESP32. La bobina gasta 60–80 mA: nunca de un GPIO.`,
          "La carga, entre COM y NO: COM a la borna GND y NO al «−» de la carga. Nunca en NC: quedaría encendida mientras la placa arranca o se reinicia.",
          "Con los 3,3 V del ESP32 en S conmuta en las cajas del proyecto, aunque el módulo sea de 5 V: lo confirma la prueba del final.",
        ];
      }
      const bajo = s.activoBajo;
      return [
        `Monta el módulo de relé de ${nombre} (${bajo ? "activo a nivel bajo" : "activo a nivel alto"}): IN al GPIO ${s.pin}, VCC al 5V de la placa del ESP32 y GND a un GND del ESP32.`,
        "La carga, entre COM y NO: COM a la borna GND y NO al «−» de la carga. Nunca en NC: quedaría encendida mientras la placa arranca o se reinicia.",
        bajo
          ? "Nivel bajo = encendido: un módulo de 5 V puede no ver como «alto» los 3,3 V del ESP32 y no llegar a apagar. Si trae puente H/L, ponlo en H y decláralo activo a nivel alto."
          : "Nivel alto = encendido. Un relé nunca va por PWM.",
        ...(s.conmutador === "sin_declarar"
          ? ["La placa tiene esta salida «sin declarar»: se ha dibujado con un relé porque es activa a nivel bajo. Declara lo que montes en la subsección «Placa y composición»."]
          : []),
      ];
    }
  }
}

/** Los pasos de montaje de una caja. `esquema` evita volver a generarlo si ya se tiene. */
export function pasosDe(c: Configuracion, esquema: Esquema = esquemaDe(c)): Paso[] {
  const pasos: Paso[] = [];
  const salidas = salidasInstaladas(c);
  const peligrosas = salidas.filter(calientaOMoja);
  const doce = salidas.some((s) => cargaDe(s).tension_v === 12);
  const hay = (id: string) => esquema.componentes.some((k) => k.id === id);
  const presupuesto = presupuestoDe(c);
  const scd40 = conScd40(c);
  const sht = piezaDelHueco("sht45", c.modeloClima);
  const scd = piezaDelHueco("scd40", c.modeloCo2);
  // Las de siempre que la caja no lleva (el calentador aparte: tiene además su casilla en «Instalación»).
  const ausentes = c.salidas.filter((s) => esIdFijo(s.id) && !s.instalada);
  const sinCalentador = ausentes.some((s) => s.id === "calentador") || !c.salidas.some((s) => s.id === "calentador");
  const otrasAusentes = ausentes.filter((s) => s.id !== "calentador");

  pasos.push({
    id: "preparar",
    grupo: "preparar",
    titulo: "Antes de empezar",
    texto: [
      "Todo desenchufado: la fuente de las cargas y el USB del ESP32. Se cablea sin tensión.",
      "Ten a mano el esquema y la tabla de conexiones: cada cable lleva un código; rotula los dos extremos con él.",
      "Confirma con la serigrafía de tu placa de expansión dónde está cada GPIO: el esquema es de conexión, no de posición.",
      ...(peligrosas.length > 0
        ? [
            `No conectes todavía ${peligrosas.map((s) => `«${nombreDeSalida(s)}»`).join(", ")} a su conmutador: lo que calienta o moja se conecta al final, después de probar la salida en vacío.`,
          ]
        : []),
    ],
    cables: [],
  });

  // Alimentación y masa común.
  const potencia = ["fuente", "fusible", "borna_5v", "borna_gnd", "condensador", "fuente_12v", "fusible_12v", "borna_12v"];
  pasos.push({
    id: "alimentacion",
    grupo: "alimentacion",
    titulo: "Alimentación de las cargas y masa común",
    texto: [
      "Fuente de 5 V → fusible → borna de +5 V. El fusible, justo después de la fuente.",
      "El GND de la fuente a la borna GND, y un GND del ESP32 a la misma borna: es la masa común. Sin ella los conmutadores no conmutan.",
      "El condensador de 1000 µF entre las dos bornas, junto a ellas, con el + (la pata larga) a +5 V y la raya del − a GND.",
      ...(doce
        ? ["Fuente de 12 V → su fusible → borna de +12 V, y su GND a la misma borna GND. Nada de 12 V va al ESP32 ni a la borna de +5 V."]
        : []),
      "El ESP32 va aparte, por su USB con su cargador: así los arranques de las cargas no lo reinician.",
    ],
    cables: esquema.conexiones
      .filter((x) => (potencia.includes(x.de.split(".")[0]) || x.de === "esp32.gnd") && potencia.includes(x.a.split(".")[0]))
      .map((x) => x.etiqueta),
    aviso: "No conectes a la vez el USB del ESP32 y su pin 5V/VIN a otra fuente sin comprobar que la placa lleva diodo entre los dos.",
  });

  // Sensores del bus.
  pasos.push({
    id: "sensores",
    grupo: "sensores",
    titulo: scd40 ? `Sensores ${sht.nombre} y ${scd.nombre} (bus I²C)` : `Sensor ${sht.nombre} (bus I²C)`,
    texto: scd40
      ? [
          `Los dos a 3,3 V (pin 3V3), nunca a 5 V; GND a un GND del ESP32; SDA al GPIO ${pinSensor(c, "PIN_I2C_SDA")} y SCL al GPIO ${pinSensor(c, "PIN_I2C_SCL")}, compartidos.`,
          ...sht.notas,
          ...(scd.id === "scd40" ? scd.notas.slice(0, 1) : scd.notas),
          "El bus necesita resistencias a 3,3 V en SDA y SCL; las placas de sensor suelen traerlas. Si ninguna las trae, 4,7 kΩ de cada línea a 3,3 V.",
        ]
      : [
          `A 3,3 V (pin 3V3), nunca a 5 V; GND a un GND del ESP32; SDA al GPIO ${pinSensor(c, "PIN_I2C_SDA")} y SCL al GPIO ${pinSensor(c, "PIN_I2C_SCL")}.`,
          ...sht.notas,
          "El bus necesita resistencias a 3,3 V en SDA y SCL; la placa del sensor suele traerlas. Si no las trae, 4,7 kΩ de cada línea a 3,3 V.",
          `Esta caja no lleva sensor de CO₂ (SCD40): no se cablea. Los GPIO del bus siguen reservados para el ${sht.nombre}.`,
        ],
    cables: cablesDe(esquema, scd40 ? ["sht45", "scd40"] : ["sht45"]),
  });
  if (c.flotador) {
    const p = PIEZAS_SENSOR.find((x) => x.id === "flotador")!;
    pasos.push({
      id: "flotador",
      grupo: "sensores",
      titulo: "Flotador del depósito",
      texto: [
        `Un cable al GPIO ${pinSensor(c, "PIN_NIVEL_DEPOSITO")} y el otro a un GND del ESP32. Sin resistencias: la entrada usa la interna.`,
        ...p.notas.slice(1),
        "Con un polímetro en continuidad entre sus dos cables: pita con la boya arriba y deja de pitar al bajarla. Que abra cuando aún quedan unos milímetros de agua sobre los discos.",
      ],
      cables: cablesDe(esquema, ["flotador"]),
    });
  }
  if (c.sonda) {
    const p = PIEZAS_SENSOR.find((x) => x.id === "ds18b20")!;
    pasos.push({
      id: "sonda",
      grupo: "sensores",
      titulo: "Sonda DS18B20 del sustrato",
      texto: [
        `${p.notas[0].replace("al GPIO de la sonda", `al GPIO ${pinSensor(c, "PIN_SONDA_SUSTRATO")}`)}`,
        ...p.notas.slice(1),
      ],
      cables: cablesDe(esquema, ["sonda", "resistencia"]),
    });
  }

  const suelo = sondasDeSuelo(c);
  if (suelo.length > 0) {
    const p = PIEZAS_SENSOR.find((x) => x.elemento === "suelo")!;
    pasos.push({
      id: "suelo",
      grupo: "sensores",
      titulo: suelo.length > 1 ? "Sondas de humedad del suelo" : "Sonda de humedad del suelo",
      texto: [
        ...suelo.map((s) => `Sonda ${s.n}: VCC a 3V3 (nunca a 5 V), GND a un GND del ESP32 y AOUT al GPIO ${s.pin}, con 1 MΩ entre AOUT y GND.`),
        ...p.notas.slice(1),
      ],
      cables: cablesDe(esquema, suelo.flatMap((s) => [s.id, `resistencia_${s.id}`])),
    });
  }

  if (typeof c.bandeja === "number") {
    const p = PIEZAS_SENSOR.find((x) => x.elemento === "bandeja")!;
    pasos.push({
      id: "bandeja",
      grupo: "sensores",
      titulo: "Flotador de la bandeja del riego",
      texto: [
        `Un cable al GPIO ${c.bandeja} y el otro a un GND del ESP32. Sin resistencias: la entrada usa la interna.`,
        p.notas[1],
        "Con un polímetro en continuidad entre sus dos cables: pita con la bandeja seca y deja de pitar al subir la boya.",
      ],
      cables: cablesDe(esquema, ["flotador_bandeja"]),
    });
  }

  if (c.clima2) {
    const modelo = nombreModelo(c.clima2.modelo, "sht45");
    const fuera = c.clima2.sitio === "exterior";
    pasos.push({
      id: "clima-2",
      grupo: "sensores",
      titulo: `Segundo sensor de temperatura y humedad (${modelo})`,
      texto: [
        `En paralelo con los otros sensores, a los mismos cuatro pines: 3V3 (nunca 5 V), un GND del ESP32, SDA al GPIO ${pinSensor(c, "PIN_I2C_SDA")} y SCL al GPIO ${pinSensor(c, "PIN_I2C_SCL")}. No gasta ningún pin más.`,
        c.clima2.modelo === "sht31"
          ? "Une su pin ADDR a 3V3 (muchas placas traen un puente de soldadura): así contesta en la 0x45, la única dirección en la que la placa lo busca. Con ADDR al aire o a masa se queda en la 0x44, encima del principal, y ninguno de los dos mide bien."
          : `Contesta en la ${direccionesClima2(c.clima2.modelo).join(" o en la ")}, según su pin SDO. Que sea un BME280 y no un BMP280, que no mide la humedad; por encima del 80 % de humedad no es de fiar.`,
        fuera
          ? "Fuera de la caja, a la sombra y lejos de la salida de aire. Alarga el bus: el cable, lo más corto que puedas y lejos de los de las cargas; si con él empiezan los fallos «crc», acórtalo."
          : "Ponlo junto al principal: a pocos centímetros, a la misma altura y con la misma protección contra las gotas. Dos sensores en esquinas distintas de una caja húmeda no coinciden aunque los dos digan la verdad.",
        "Con tres placas en el bus, cada una con sus resistencias a 3,3 V, el conjunto queda más fuerte de lo habitual: si aparecen fallos «crc» o «sin_respuesta» que antes no había, quita las de una (suelen ir con un puente).",
        "Solo informa: la caja sigue regulando con el principal, y que este falle o diga otra cosa no enciende ni apaga nada.",
      ],
      cables: cablesDe(esquema, [ID_CLIMA_2]),
    });
  }

  // Cada salida, según su conmutador y su carga.
  for (const s of salidas) {
    const carga = cargaDe(s);
    const nombre = nombreDeSalida(s);
    const componentes = componentesDeSalida(esquema, s.id);
    const texto = [...textoConmutador(s, nombre)];
    if (conPulso(s)) {
      texto.push(
        `Contacto del botón: un optoacoplador o un transistor en el GPIO ${s.pinPulso}, con sus dos contactos en paralelo con el botón de la placa del atomizador. El firmware lo cierra 200 ms, medio segundo después de alimentarla.`,
      );
    }
    if (carga.funcion === "humedad") {
      texto.push("Los dos cables del disco, a su placa de excitación. El + de la placa a la borna de +5 V (por el conector USB-A con bornera) y su «−» al conmutador.");
    } else {
      texto.push(
        `El + de la carga a la borna de +${carga.tension_v} V${carga.id === "ventilador-usb" || carga.id === "almohadilla-calefactora" ? " (por el conector USB-A con bornera; las líneas de datos, sin conectar)" : ""} y su «−» al conmutador.`,
      );
    }
    if (carga.diodo) {
      texto.push(
        `Diodo 1N5819 en antiparalelo con el motor: el cátodo (la raya) al +${carga.tension_v} V y el ánodo al «−», junto a la carga.`,
      );
    }
    texto.push(...carga.notas.filter((n) => !/^Diodo|^Por un conector USB/.test(n)));
    const espera = calientaOMoja(s);
    pasos.push({
      id: `salida-${s.id}`,
      grupo: "salidas",
      titulo: `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)}: ${carga.nombre}, con ${s.modulo && piezaConmutador(s.modulo) ? piezaConmutador(s.modulo)!.nombre : montajeDe(s) === "mosfet" ? "MOSFET" : montajeDe(s) === "ssr" ? "SSR" : "relé"} en el GPIO ${s.pin}`,
      texto,
      cables: cablesDe(esquema, componentes),
      ...(espera
        ? { aviso: `Deja el «−» de la carga sin conectar al conmutador hasta la prueba: ${carga.funcion === "calor" ? "calienta" : carga.funcion === "secado" ? "arranca un aparato que calienta la caja" : carga.funcion === "frio" ? "arranca un aparato que condensa agua" : carga.funcion === "co2" ? "suelta gas. Y la botella, cerrada" : "moja"}.` }
        : {}),
    });
  }

  // Protecciones: repaso antes de dar tensión.
  pasos.push({
    id: "protecciones",
    grupo: "protecciones",
    titulo: "Repaso de las protecciones, sin tensión",
    texto: [
      `Fusible de ${amperios(presupuesto.fuente5.recomendada_a)} A en su sitio, justo después de la fuente${presupuesto.fuente12 ? `, y el de ${amperios(presupuesto.fuente12.recomendada_a)} A tras la de 12 V` : ""}.`,
      "Condensador con la polaridad bien: la raya del − hacia GND.",
      ...(salidas.some((s) => cargaDe(s).diodo) ? ["Cada diodo con la raya (cátodo) hacia el +: puesto al revés, cortocircuita la fuente al encender."] : []),
      "Con el polímetro en continuidad: no hay continuidad entre +5 V y GND (ni entre +12 V y GND), y sí entre el GND del ESP32 y el de cada fuente.",
      ...(hay("borna_12v") ? ["Nada de 12 V llega a un pin del ESP32 ni a la borna de +5 V."] : []),
      "Sensores a 3V3, nunca a 5V: compruébalo antes de enchufar.",
    ],
    cables: [],
  });

  // Placa: firmware y composición.
  const fabrica = PINES_FABRICA as Record<string, number>;
  const noFabrica =
    c.salidas.some((s) => fabrica[s.id] === undefined || fabrica[s.id] !== s.pin) ||
    pinSensor(c, "PIN_I2C_SDA") !== PINES_FABRICA.sda ||
    pinSensor(c, "PIN_I2C_SCL") !== PINES_FABRICA.scl ||
    pinSensor(c, "PIN_NIVEL_DEPOSITO") !== PINES_FABRICA.deposito ||
    pinSensor(c, "PIN_SONDA_SUSTRATO") !== PINES_FABRICA.sustrato;
  const declarar = salidas.map((s) => {
    const pieza = s.modulo ? piezaConmutador(s.modulo) : undefined;
    return `«${nombreDeSalida(s)}»: ${NOMBRES_FUNCION[s.funcion].toLowerCase()}, GPIO ${s.pin}${s.pinPulso !== null && conPulso(s) ? ` (pulso en el ${s.pinPulso})` : ""}, ${pieza ? pieza.nombre : s.conmutador === "sin_declarar" ? "sin declarar" : s.conmutador}${s.activoBajo ? ", activa a nivel bajo" : ""}`;
  });
  pasos.push({
    id: "placa",
    grupo: "placa",
    titulo: "Flashear y declarar la composición en la placa",
    texto: [
      "Enchufa solo el USB del ESP32 (la fuente de las cargas, todavía no). Si no tiene firmware, flashéalo (firmware/README.md); conéctalo a la WiFi desde su portal y dale una contraseña de actualización (botón BOOT 3 s): la piden la prueba y los cambios de composición.",
      "Da de alta la estación en la web y, en su subsección «Placa y composición», declara cada salida tal como la has montado (cambiar la composición pide la contraseña de actualización y reinicia la placa):",
      ...declarar,
      ...(noFabrica ? ["Las salidas añadidas y los pines que no son de fábrica piden el firmware 0.21.0 o posterior (capacidades «composicion_pines» y «salidas_extra»)."] : []),
      ...(c.flotador ? ["En «Configuración» → «Instalación», marca «El depósito lleva sensor de nivel»: de fábrica va apagado."] : []),
      ...(c.sonda ? ["En «Configuración» → «Instalación», marca la sonda de temperatura del sustrato."] : []),
      ...(suelo.length > 0
        ? [
            `En «Placa y composición», «Pines de los sensores», pon ${listaY(suelo.map((s) => `la sonda de humedad del suelo ${s.n} en el GPIO ${s.pin}`))} (firmware 0.36.0 o posterior). Después calíbrala en «Mantenimiento» → «Humedad del suelo»: sin calibrar no da porcentaje.`,
          ]
        : []),
      ...(typeof c.bandeja === "number" ? [`En «Placa y composición», «Pines de los sensores», pon el flotador de la bandeja en el GPIO ${c.bandeja} (firmware 0.37.0 o posterior).`] : []),
      ...(c.clima2
        ? [
            `En «Placa y composición», «Modelo de los sensores», pon «Segundo sensor de temperatura y humedad» en ${nombreModelo(c.clima2.modelo, "sht45")} y «Dónde está» en ${c.clima2.sitio === "exterior" ? "fuera de la caja" : "la caja"} (firmware 0.48.0 o posterior, capacidad «clima_2»). Sin declararlo, la placa no le habla nunca.`,
          ]
        : []),
      ...(salidas.some((s) => s.funcion === "riego")
        ? ["El riego viene apagado: elige el modo (por humedad del suelo o por horario) y la dosis en «Configuración» → «Luz, aire y bomba». Pide el firmware 0.37.0 o posterior."]
        : []),
      ...(salidas.some((s) => s.funcion === "secado")
        ? ["El deshumidificador enciende por encima de la «humedad máxima» de «Consignas»: ponla, o no secará nunca. Si primero se ventila o no, su tiempo máximo y su pausa van en «Configuración» → «Luz, aire y bomba». Pide el firmware 0.39.0 o posterior."]
        : []),
      ...(salidas.some((s) => s.funcion === "frio")
        ? ["El aparato de frío enciende por encima de la «temperatura máxima» de «Consignas»: ponla, o no enfriará nunca. En «Placa y composición» di si lleva compresor: con él, la placa le deja sus mínimos apagado y encendido. Si primero se ventila o no, su tiempo máximo y su pausa van en «Configuración» → «Luz, aire y bomba». Pide el firmware 0.40.0 o posterior."]
        : []),
      ...(salidas.some((s) => s.funcion === "co2")
        ? ["La válvula de CO₂ abre a pulsos por debajo del «CO₂ mínimo» de «Consignas»: ponlo (de 600 a 1200 ppm, 200 por debajo del máximo) y acepta el aviso de seguridad, o no abrirá nunca. El pulso, la pausa, el tope del día y el caudal van en «Configuración» → «Luz, aire y bomba». Solo dosifica con la luz encendida según su horario. Pide el firmware 0.41.0 o posterior."]
        : []),
      ...(otrasAusentes.length > 0
        ? [
            `Esta caja no lleva ${listaNi(otrasAusentes.map((s) => nombreDeSalida(s)))}: en «Placa y composición», desmarca «La caja lleva esta salida» en ${otrasAusentes.length > 1 ? "cada una" : "ella"}. La placa no ${otrasAusentes.length > 1 ? "las" : "la"} conmuta nunca ni da fallo por ${otrasAusentes.length > 1 ? "ellas" : "ella"}, y ${otrasAusentes.length > 1 ? `sus pines (GPIO ${listaY(otrasAusentes.map((s) => String(s.pin)))}) quedan libres` : `su pin (GPIO ${otrasAusentes[0].pin}) queda libre`} para otra salida.`,
          ]
        : []),
      ...(sinCalentador
        ? [
            `Sin calentador: desmarca «La caja lleva calentador» en «Placa y composición» o en «Configuración» → «Instalación» (es el mismo dato).${ausentes.some((s) => s.id === "calentador") ? ` Con el firmware 0.31.0 o posterior su pin (GPIO ${ausentes.find((s) => s.id === "calentador")!.pin}) queda libre para otra salida.` : ""}`,
          ]
        : []),
      ...(scd40
        ? []
        : [
            "Esta caja no lleva sensor de CO₂: en «Placa y composición», desmarca «La caja lleva sensor de CO₂ (SCD40)». Sin declararlo, la caja viviría con el fallo del SCD40. Sin él no hay control por CO₂; la renovación periódica sigue si hay ventilador.",
          ]),
      ...(sht.id !== "sht45"
        ? [
            `En «Placa y composición», pon «Sensor de temperatura y humedad» en ${sht.nombre}. Pide el firmware 0.38.0 o posterior (capacidad «modelos_sensor»): sin declararlo, la placa busca un SHT45, da el sensor por caído y no enciende la niebla ni el calor.`,
          ]
        : []),
      ...(otrasAusentes.length > 0 || !scd40
        ? ["Declarar una caja sin atomizadores, sin ventilador o sin SCD40 pide el firmware 0.31.0 o posterior (capacidad «piezas_ausentes»)."]
        : []),
      ...(otrasAusentes.some((s) => s.funcion === "humedad") && !salidas.some((s) => s.funcion === "humedad")
        ? ["Sin declararlo, una caja sin atomizadores intentaría nebulizar, de fábrica, hacia el 90 % de humedad, y acabaría avisando de que no lo consigue."]
        : []),
    ],
    cables: [],
  });

  // Prueba de cada salida: primero en vacío lo que calienta o moja.
  const prueba: string[] = [
    "Enchufa la fuente de las cargas. En «Placa y composición» de la estación, toca cada salida en la tabla «Salidas» y pruébala desde su menú: una cada vez, con la caja a la vista.",
  ];
  for (const s of salidas) {
    const nombre = nombreDeSalida(s);
    const max = pruebaMaximaFuncion_s(s.funcion);
    if (s.funcion === "secado") {
      prueba.push(
        `«${nombre}»: primero con el «−» de la carga sin conectar, «Encender 5 s» y mira el LED del módulo (o mide el nivel del GPIO ${s.pin}). Desenchufa la fuente, conecta la carga, espera los 3 min que descansa su compresor y prueba otra vez: tiene que arrancar solo, sin tocar su botón.`,
      );
      continue;
    }
    if (s.funcion === "frio") {
      prueba.push(
        `«${nombre}»: primero con el «−» de la carga sin conectar, «Encender 5 s» y mira el LED del módulo (o mide el nivel del GPIO ${s.pin}). Desenchufa la fuente, conecta la carga, espera 3 min (lo que descansa un compresor) y prueba otra vez: tiene que arrancar solo. No lo pruebes más veces de las que haga falta: un compresor sufre con arranques tan cortos.`,
      );
      continue;
    }
    if (s.funcion === "co2") {
      prueba.push(
        `«${nombre}»: primero con la botella cerrada y el «−» de la carga sin conectar, «Encender ${max} s» y mira el LED del módulo (o mide el nivel del GPIO ${s.pin}). Desenchufa la fuente, conecta la válvula y prueba otra vez pasada su pausa, aún sin gas: tiene que oírse abrir y cerrar. Reinicia la placa y comprueba que no se abre. Solo entonces, con la habitación ventilada, abre la botella con el caudal al mínimo y busca fugas con agua jabonosa.`,
      );
      continue;
    }
    prueba.push(
      calientaOMoja(s)
        ? `«${nombre}»: primero con el «−» de la carga sin conectar, «Parpadear 3 veces» y mira el LED del módulo (o mide el nivel del GPIO ${s.pin}). Si cambia al ritmo, desenchufa la fuente, conecta la carga${s.funcion === "humedad" ? " con agua en el depósito (el disco, nunca en seco)" : s.funcion === "calor" ? " sin nada encima" : s.funcion === "riego" ? " con agua en el depósito y la salida del tubo en un vaso: mide lo que echa, es tu caudal" : " con el depósito grande lleno y el rebosadero puesto"} y prueba otra vez (como mucho ${max} s).`
        : `«${nombre}»: «Parpadear 3 veces» y mira el LED del módulo y la carga (como mucho ${max} s).`,
    );
  }
  prueba.push(
    "Si una salida va al revés (encendida en reposo), desconecta la carga y cambia su polaridad o su conmutador en «Placa y composición»; no pases la carga a NC.",
  );
  pasos.push({
    id: "prueba",
    grupo: "prueba",
    titulo: "Probar cada salida",
    texto: prueba,
    cables: [],
    aviso: "La prueba enciende unos segundos (5 como mucho lo que calienta o moja) y cuenta para el tiempo máximo: no sirve para dejar nada encendido.",
  });

  pasos.push({
    id: "cierre",
    grupo: "cierre",
    titulo: "Cerrar la caja",
    texto: [
      `Recoge los cables con bridas, lejos del bus I²C y de la niebla; el ${sht.nombre} protegido de la condensación.`,
      "Guarda esta hoja impresa junto a la caja: los códigos de los cables son los del esquema.",
      "Mira en «Placas» → la estación que todos los sensores responden y que el esquema de la ficha coincide con lo montado.",
    ],
    cables: [],
  });
  return pasos;
}
