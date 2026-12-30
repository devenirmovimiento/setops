// Lista de materiales de una caja, sacada de su configuración: cada pieza del catálogo
// (src/lib/componentes/catalogo.ts) con su cantidad, lo que pide cada una al montarla
// (resistencias de un MOSFET, diodo de un motor, contacto de un atomizador por pulso,
// conector USB), las protecciones y la alimentación de docs/hardware.md («Lista de la compra
// por caja», «Protecciones», «Alimentación del ESP32»), los cables por color del esquema y el
// presupuesto de corriente con la fuente recomendada. Sin React: la pintan /referencia/cableado y el
// «Armado» de cada estación, y la comprueba tests/armado.test.ts.

import { PIEZAS_CARGA, PIEZAS_SENSOR, piezaConmutador, piezaDelHueco } from "@/lib/componentes/catalogo";
import { NOMBRES_CONMUTADOR } from "@/lib/api-estacion/composicion";
import { direccionesClima2 } from "@/lib/api-estacion/modelos-sensor";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { CABLES, cargaDe, conPulso, conScd40, esquemaDe, montajeDe, salidasInstaladas, sondasDeSuelo, type ColorCable, type Configuracion, type Esquema, type SalidaDeCaja } from "./datos";
import { amperios, presupuestoDe, textoFuente, unidadesDeCarga, type Presupuesto } from "./corriente";

export type GrupoMaterial = "control" | "sensores" | "cargas" | "conmutacion" | "protecciones" | "alimentacion" | "conexion";

export const GRUPOS_MATERIAL: readonly { id: GrupoMaterial; titulo: string }[] = [
  { id: "control", titulo: "Controlador" },
  { id: "sensores", titulo: "Sensores" },
  { id: "cargas", titulo: "Cargas" },
  { id: "conmutacion", titulo: "Conmutación" },
  { id: "protecciones", titulo: "Protecciones" },
  { id: "alimentacion", titulo: "Alimentación" },
  { id: "conexion", titulo: "Conexiones y cables" },
];

export interface LineaMaterial {
  /** Estable y única en la lista. */
  clave: string;
  grupo: GrupoMaterial;
  nombre: string;
  cantidad: number;
  /** Para qué es: qué salidas o sensores la usan. */
  uso: string;
  nota?: string;
  /** Solo hace falta si el módulo no la trae ya. */
  siNoLaTrae?: boolean;
  /** Id del catálogo, si es una pieza suya. */
  pieza?: string;
}

export interface CablesDeColor {
  color: ColorCable;
  nombre: string;
  /** Tramos de ese color en el esquema. */
  cantidad: number;
  etiquetas: string[];
}

export interface Materiales {
  lineas: LineaMaterial[];
  cables: CablesDeColor[];
  presupuesto: Presupuesto;
}

/** Cargas que van por un conector USB-A hembra con bornera (docs/hardware.md, «Cada salida»). */
const CARGAS_USB = new Set(["atomizador", "atomizador-pulso", "ventilador-usb", "almohadilla-calefactora"]);

/** «atomizador A, atomizador B y ventilador». */
function lista(nombres: string[]): string {
  return nombres.length <= 1 ? (nombres[0] ?? "") : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
}

/** Cómo se nombra una salida en la lista: «atomizador A», «luz», «atomizador C». */
export function nombreDeSalida(s: Pick<SalidaDeCaja, "id">): string {
  const n = nombreSalida(s.id);
  return n.charAt(0).toLowerCase() + n.slice(1);
}

/** La lista de materiales de una caja. `esquema` evita volver a generarlo si ya se tiene. */
export function materialesDe(c: Configuracion, esquema: Esquema = esquemaDe(c)): Materiales {
  const lineas: LineaMaterial[] = [];
  const salidas = salidasInstaladas(c);
  const presupuesto = presupuestoDe(c);
  const usos = (filtro: (s: SalidaDeCaja) => boolean) => lista(salidas.filter(filtro).map(nombreDeSalida));
  const cuantas = (filtro: (s: SalidaDeCaja) => boolean) => salidas.filter(filtro).length;
  const anadir = (l: LineaMaterial) => {
    if (l.cantidad > 0) lineas.push(l);
  };

  // Controlador.
  anadir({
    clave: "esp32",
    grupo: "control",
    nombre: "ESP32 DevKit de 38 pines (CP2102) con placa de expansión",
    cantidad: 1,
    uso: "Controlador: el control vive en él, también sin la web",
  });
  anadir({
    clave: "cargador-esp32",
    grupo: "control",
    nombre: "Cargador USB para el ESP32 (1 A o más)",
    cantidad: 1,
    uso: "Alimenta el ESP32, los sensores y las bobinas de los relés, aparte de las cargas",
  });

  // Sensores: el de temperatura y humedad siempre; el de CO₂, salvo en una caja declarada sin él (los dos, del
  // modelo que sean); el flotador y las sondas que lleve.
  const suelo = sondasDeSuelo(c).length;
  const clima = piezaDelHueco("sht45", c.modeloClima);
  const co2 = piezaDelHueco("scd40", c.modeloCo2);
  for (const p of PIEZAS_SENSOR) {
    const lleva = p === clima || (p === co2 && conScd40(c)) || (p.elemento === "deposito" && c.flotador) || (p.elemento === "sustrato" && c.sonda) || (p.elemento === "suelo" && suelo > 0) || (p.elemento === "bandeja" && typeof c.bandeja === "number");
    if (!lleva) continue;
    anadir({
      clave: p.id,
      grupo: "sensores",
      nombre: p.direccion ? `${p.nombre} (I²C ${p.direccion})` : p.nombre,
      cantidad: p.elemento === "suelo" ? suelo : 1,
      uso: p.resumen,
      pieza: p.id,
      ...(p.notas[0] ? { nota: p.notas[0] } : {}),
    });
  }
  // El segundo sensor de temperatura y humedad: una pieza más, aunque sea del modelo del principal no puede serlo.
  if (c.clima2) {
    const p = piezaDelHueco("sht45", c.clima2.modelo);
    const direcciones = direccionesClima2(c.clima2.modelo).join(" o ");
    anadir({
      clave: "clima-2",
      grupo: "sensores",
      nombre: `${p.nombre} (I²C ${direcciones}), segundo sensor de temperatura y humedad`,
      cantidad: 1,
      uso: `Contrasta al sensor principal${c.clima2.sitio === "exterior" ? ", desde fuera de la caja" : ""}: solo informa, la caja no regula con él`,
      pieza: p.id,
      nota: c.clima2.modelo === "sht31"
        ? "Con su pin ADDR unido a 3V3 (muchas placas traen un puente de soldadura): así contesta en la 0x45 y no encima del principal."
        : "Un BME280, no un BMP280, que no mide la humedad. Por encima del 80 % de humedad no es de fiar.",
    });
  }
  if (c.sonda) {
    anadir({
      clave: "resistencia-4k7",
      grupo: "sensores",
      nombre: "Resistencia de 4,7 kΩ",
      cantidad: 1,
      uso: "Entre el hilo de datos de la sonda y 3,3 V",
      siNoLaTrae: true,
    });
  }

  anadir({
    clave: "resistencia-1m",
    grupo: "sensores",
    nombre: "Resistencia de 1 MΩ",
    cantidad: suelo,
    uso: "De la señal de cada sonda de humedad del suelo a GND: con el cable suelto se lee 0 V y sale en fallo",
  });

  // Cargas, por pieza del catálogo.
  for (const p of PIEZAS_CARGA) {
    const suyas = salidas.filter((s) => cargaDe(s).id === p.id);
    if (suyas.length === 0) continue;
    const unidades = suyas.reduce((t, s) => t + unidadesDeCarga(s), 0);
    anadir({
      clave: p.id,
      grupo: "cargas",
      nombre: p.nombre,
      cantidad: unidades,
      uso: `${lista(suyas.map(nombreDeSalida))}${unidades > suyas.length ? ` (${unidades / suyas.length} por salida, en paralelo)` : ""}`,
      pieza: p.id,
      ...(p.notas[0] ? { nota: p.notas[0] } : {}),
    });
  }
  if (salidas.some((s) => cargaDe(s).funcion === "rellenado")) {
    anadir({
      clave: "segundo-flotador",
      grupo: "protecciones",
      nombre: "Segundo flotador de seguridad y rebosadero (recomendados)",
      cantidad: 1,
      uso: "Bomba de rellenado: corta la bomba por hardware si el agua sube de más",
      nota: "Va en serie con el + de la bomba, más alto que el flotador del depósito. El rebosadero lleva el exceso fuera.",
    });
  }

  if (salidas.some((s) => cargaDe(s).funcion === "riego")) {
    anadir({
      clave: "antirretorno-riego",
      grupo: "protecciones",
      nombre: "Válvula antirretorno y corte de sifón para el tubo del riego",
      cantidad: 1,
      uso: "Bomba de riego: que el agua no siga saliendo con la bomba parada",
      nota: "El antirretorno, junto a la bomba; el corte de sifón (un agujero de aire o una T abierta), en el punto más alto del tubo y por encima del nivel del depósito.",
    });
    anadir({
      clave: "bandeja-riego",
      grupo: "protecciones",
      nombre: "Bandeja bajo la maceta",
      cantidad: 1,
      uso: "Recoge lo que escurre: que quepa al menos la dosis entera de un riego",
      ...(typeof c.bandeja === "number" ? {} : { nota: "Mejor con su flotador (recomendado): con agua en la bandeja, la placa no riega." }),
    });
  }

  if (salidas.some((s) => cargaDe(s).id === "enchufe-rele")) {
    anadir({
      clave: "aparato-secado",
      grupo: "cargas",
      nombre: "Deshumidificador con interruptor mecánico",
      cantidad: 1,
      uso: "Se enchufa al enchufe con relé: seca la caja cuando ventilar no basta",
      nota: "Tiene que arrancar solo al darle corriente: uno con botón electrónico se queda apagado. Con compresor, el enchufe tiene que aguantar su arranque.",
    });
  }

  if (salidas.some((s) => cargaDe(s).id === "enchufe-frio")) {
    anadir({
      clave: "aparato-frio",
      grupo: "cargas",
      nombre: "Aparato de frío que arranque solo al darle corriente",
      cantidad: 1,
      uso: "Se enchufa al enchufe con contactor: enfría la caja cuando ventilar no basta",
      nota: "Su termostato propio, al mínimo, para que mande la caja. El calor lo tiene que echar fuera, y el agua que condensa, a un desagüe.",
    });
  }

  if (salidas.some((s) => cargaDe(s).funcion === "co2")) {
    anadir({
      clave: "botella-co2",
      grupo: "cargas",
      nombre: "Botella de CO₂ con regulador, manómetros y válvula de aguja",
      cantidad: 1,
      uso: "El gas de la válvula de CO₂, con el caudal al mínimo",
      nota: "De pie y sujeta, fuera del dormitorio y en un sitio ventilado. Con caudalímetro la web estima el gas gastado. En una caja pequeña sobra con muy poco: 0,1 L en 100 L de caja son unas 1000 ppm.",
    });
    anadir({
      clave: "antirretorno-co2",
      grupo: "protecciones",
      nombre: "Válvula antirretorno y tubo para CO₂",
      cantidad: 1,
      uso: "Entre la electroválvula y la caja: que no vuelva humedad al regulador",
      nota: "Comprueba cada unión con agua jabonosa: una fuga llena la habitación, no la caja.",
    });
    anadir({
      clave: "detector-co2",
      grupo: "protecciones",
      nombre: "Detector de CO₂ de ambiente con alarma (recomendado)",
      cantidad: 1,
      uso: "Avisa si el gas se acumula en la habitación: el sensor de la caja no la mide",
      nota: "A baja altura, donde se respira sentado o tumbado: el CO₂ pesa más que el aire. No vale uno de monóxido (CO).",
    });
  }

  // Conmutación: un módulo por salida, y lo que pide cada uno.
  const porModulo = new Map<string, SalidaDeCaja[]>();
  for (const s of salidas) {
    const id = s.modulo && piezaConmutador(s.modulo) ? s.modulo : `sin-pieza-${montajeDe(s)}`;
    porModulo.set(id, [...(porModulo.get(id) ?? []), s]);
  }
  for (const [id, suyas] of porModulo) {
    const pieza = piezaConmutador(id);
    const montaje = montajeDe(suyas[0]);
    anadir({
      clave: `conmutador-${id}`,
      grupo: "conmutacion",
      nombre: pieza?.nombre ?? (montaje === "mosfet" ? "Módulo MOSFET de nivel lógico (AO3400, D4184)" : `Módulo de ${NOMBRES_CONMUTADOR[montaje]}`),
      cantidad: suyas.length,
      uso: lista(suyas.map(nombreDeSalida)),
      ...(pieza ? { pieza: pieza.id, nota: pieza.notas[0] } : {}),
    });
  }
  const conMosfet = (s: SalidaDeCaja) => montajeDe(s) === "mosfet";
  anadir({
    clave: "resistencia-puerta",
    grupo: "conmutacion",
    nombre: "Resistencia de 100–220 Ω",
    cantidad: cuantas(conMosfet),
    uso: `En serie con la puerta de cada MOSFET (${usos(conMosfet)})`,
    siNoLaTrae: true,
  });
  anadir({
    clave: "resistencia-10k",
    grupo: "conmutacion",
    nombre: "Resistencia de 10 kΩ",
    cantidad: cuantas(conMosfet),
    uso: `De la puerta a masa: la carga queda apagada mientras el ESP32 arranca (${usos(conMosfet)})`,
    siNoLaTrae: true,
  });
  anadir({
    clave: "contacto-pulso",
    grupo: "conmutacion",
    nombre: "Optoacoplador (PC817) o transistor NPN, con su resistencia",
    cantidad: cuantas(conPulso),
    uso: `Contacto en paralelo con el botón de la placa del atomizador (${usos(conPulso)})`,
  });

  // Protecciones.
  const conDiodo = (s: SalidaDeCaja) => cargaDe(s).diodo;
  anadir({
    clave: "diodo",
    grupo: "protecciones",
    nombre: "Diodo Schottky 1N5819",
    cantidad: cuantas(conDiodo),
    uso: `En antiparalelo con cada motor (${usos(conDiodo)})`,
    nota: "Un 1N4007 solo vale si el motor nunca va por PWM.",
  });
  anadir({
    clave: "fusible-5v",
    grupo: "protecciones",
    nombre: `Fusible de ${amperios(presupuesto.fuente5.recomendada_a)} A con portafusibles, o polifusible`,
    cantidad: 1,
    uso: "En la entrada de 5 V de las cargas, justo después de la fuente",
  });
  if (presupuesto.fuente12) {
    anadir({
      clave: "fusible-12v",
      grupo: "protecciones",
      nombre: `Fusible de ${amperios(presupuesto.fuente12.recomendada_a)} A con portafusibles, o polifusible`,
      cantidad: 1,
      uso: "En la entrada de 12 V de las cargas, justo después de su fuente",
    });
  }
  anadir({
    clave: "condensador",
    grupo: "protecciones",
    nombre: "Condensador electrolítico de 1000 µF, 10 V o más",
    cantidad: 1,
    uso: "Junto a las bornas de 5 V: absorbe los picos de arranque",
  });

  // Alimentación.
  anadir({
    clave: "fuente-5v",
    grupo: "alimentacion",
    nombre: `Fuente de 5 V para las cargas (${textoFuente(presupuesto.fuente5)})`,
    cantidad: 1,
    uso: "Las cargas de 5 V, aparte del ESP32, con su GND unido al del ESP32",
  });
  if (presupuesto.fuente12) {
    anadir({
      clave: "fuente-12v",
      grupo: "alimentacion",
      nombre: `Fuente de 12 V para las cargas (${textoFuente(presupuesto.fuente12)})`,
      cantidad: 1,
      uso: `Las cargas de 12 V (${usos((s) => cargaDe(s).tension_v === 12)}), con su GND a la masa común`,
    });
  }

  // Conexiones.
  const conUsb = (s: SalidaDeCaja) => CARGAS_USB.has(cargaDe(s).id);
  anadir({
    clave: "usb-a",
    grupo: "conexion",
    nombre: "Conector USB-A hembra con bornera",
    cantidad: cuantas(conUsb),
    uso: `Para no cortar el cable de las cargas USB (${usos(conUsb)})`,
  });
  anadir({
    clave: "bornas",
    grupo: "conexion",
    nombre: "Borna de tornillo de reparto",
    cantidad: presupuesto.fuente12 ? 3 : 2,
    uso: presupuesto.fuente12 ? "+5 V, +12 V y GND (masa común)" : "+5 V y GND (masa común)",
  });

  const cables = new Map<ColorCable, string[]>();
  for (const x of esquema.conexiones) cables.set(x.cable, [...(cables.get(x.cable) ?? []), x.etiqueta]);
  const totalCables = esquema.conexiones.length;
  anadir({
    clave: "cables",
    grupo: "conexion",
    nombre: "Cable de conexión (dupont o rígido de 0,5 mm²; más grueso en el calentador)",
    cantidad: totalCables,
    uso: "Un tramo por cable del esquema, cada uno con su código",
    nota: "Los colores son una propuesta: lo que importa es el código de cada cable.",
  });

  return {
    lineas,
    cables: [...cables].map(([color, etiquetas]) => ({ color, nombre: CABLES[color], cantidad: etiquetas.length, etiquetas })),
    presupuesto,
  };
}
