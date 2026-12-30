// Esquema de conexión de una caja en SVG, generado de los datos de datos.ts. Función pura
// y sin dependencias: el mismo texto va a docs/esquemas/<variante>.svg y en línea a la
// página /referencia/cableado. `esquemaSvgDe` dibuja cualquier configuración (la de una estación, en
// /placas/<id>), con el estado en vivo de cada componente y las marcas que enlazan el dibujo
// con la tabla de conexiones; `esquemaSvg` es el caso de una variante, sin nada de eso.
//
// Es un esquema de CONEXIÓN: no dibuja la posición física de los pines. Cada cable lleva su
// código (el de la tabla de conexiones) además del color. Los colores son variables CSS
// con valor de respaldo: suelto se ve en claro, con su propio fondo; dentro de la web
// sigue el tema (las variables están en src/app/estilos/variables.css y los respaldos salen
// de la paleta, src/lib/paleta.ts, de la que sale también esa hoja).

import {
  buscarBorne,
  cargaDe,
  conPulso,
  datosVariante,
  esquema,
  hayDoceVoltios,
  montajeDe,
  piezasDeSalidas,
  plantillaDe,
  salidasInstaladas,
  type ColorCable,
  type Conexion,
  type Esquema,
  type SalidaDeCaja,
  type Variante,
  sondasDeSuelo,
  ID_CLIMA_2,
} from "./datos";
import type { IdSondaSuelo } from "../api-estacion/suelo";
import { type NombreColor, valorEn } from "../paleta";
import { AVISO_PROPUESTA } from "./tabla";

/**
 * Variable de los estilos (de la capa semántica de variables.css) y su valor de respaldo: el
 * del tema claro del tono de la paleta (src/lib/paleta.ts) al que apunta. Un test comprueba
 * que la variable sigue apuntando a ese tono.
 */
const deLaPaleta = (variable: string, tono: NombreColor) => [variable, valorEn(tono, "claro")] as const;

/** Colores del dibujo: variable de los estilos y su valor de respaldo. */
export const COLORES = {
  papel: deLaPaleta("--superficie-papel", "papel"),
  caja: deLaPaleta("--superficie-hundida", "hundido"),
  tinta: deLaPaleta("--texto", "tinta"),
  suave: deLaPaleta("--texto-secundario", "suave"),
  borde: deLaPaleta("--borde-control", "borde-campo"),
} as const;

/** Color de cada cable: variable de los estilos y su valor de respaldo. */
export const COLORES_CABLE: Record<ColorCable, readonly [variable: string, respaldo: string]> = {
  rojo: deLaPaleta("--cable-rojo", "cable-rojo"),
  negro: deLaPaleta("--cable-negro", "cable-negro"),
  naranja: deLaPaleta("--cable-naranja", "cable-naranja"),
  azul: deLaPaleta("--cable-azul", "cable-azul"),
  amarillo: deLaPaleta("--cable-amarillo", "cable-amarillo"),
  verde: deLaPaleta("--cable-verde", "cable-verde"),
  violeta: deLaPaleta("--cable-violeta", "cable-violeta"),
  gris: deLaPaleta("--cable-gris", "cable-gris"),
  marron: deLaPaleta("--cable-marron", "cable-marron"),
};

/** Tono del estado de un componente: cada uno lleva además su símbolo en el texto. */
export type TonoEstado = "exito" | "aviso" | "peligro" | "neutro";

/** Color del borde de la píldora de estado: variable de los estilos y su valor de respaldo. */
export const COLORES_ESTADO: Record<TonoEstado, readonly [variable: string, respaldo: string]> = {
  exito: deLaPaleta("--exito", "verde"),
  aviso: deLaPaleta("--aviso", "ambar"),
  peligro: deLaPaleta("--peligro", "rojo"),
  neutro: deLaPaleta("--texto-secundario", "suave"),
};

/** Lo que el dibujo dice de un componente en este momento. */
export interface EstadoComponente {
  /** Corto y con su símbolo («✓ responde», «● encendido»): ocupa el sitio del detalle. */
  texto: string;
  tono: TonoEstado;
  /** La frase entera (por qué está así): va en el `<title>` del componente. */
  explicacion?: string;
}

export interface OpcionesEsquema {
  /** Prefijo de los `id` del SVG: único en la página. */
  id: string;
  /** `<title>`: qué es el dibujo. Texto de fuera (el nombre de la estación): se escapa. */
  titulo: string;
  /** El rótulo que se ve arriba del dibujo. */
  rotulo: string;
  /** `<desc>`: la alternativa en texto, o dónde está. */
  descripcion: string;
  /** Las notas del pie; por defecto, las de una propuesta genérica. */
  notas?: string[];
  /** Estado en vivo, por `id` de componente. */
  estados?: Record<string, EstadoComponente>;
  /** Recuadro del bus I²C, a la derecha de los sensores: lo que responde en él. */
  bus?: { lineas: string[]; tono: TonoEstado };
  /**
   * Marca cada cable y cada componente (`id`, `data-cable`, `data-componente`…) para
   * enlazarlos con la tabla de conexiones y resaltarlos.
   */
  marcas?: boolean;
}

/** `id` del trazado de un cable en un SVG con marcas: el destino de su enlace en la tabla. */
export function idCable(idSvg: string, indice: number): string {
  return `${idSvg}-c${indice}`;
}

export const NOTA_SERIGRAFIA =
  "Es un esquema de conexión, no de posición: cada borne del ESP32 va por su GPIO; confirma la posición con la serigrafía de tu placa.";
export const NOTA_CRUCES =
  "Dos cables solo están unidos donde hay un punto: si se cruzan sin punto, no se tocan. Cada cable lleva su código, el de la tabla de conexiones.";

type Lado = "izq" | "der" | "arr" | "aba";

interface Punto {
  x: number;
  y: number;
}

/** Borne colocado: lado de la caja, distancia desde su esquina y, arriba o abajo, a qué lado del cable va el rótulo. */
type DondeBorne = [lado: Lado, distancia: number, rotulo?: "izq" | "der"];

interface Caja {
  id: string;
  nombre: string;
  detalle?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  esBorna: boolean;
  tipo: string;
  bornes: { rotulo: string; lado: Lado; x: number; y: number; alLado: "izq" | "der" }[];
}

interface Cable {
  conexion: Conexion;
  puntos: Punto[];
  /** Dónde va el código: tramo y posición dentro de él (0 a 1). Por defecto, el centro del tramo horizontal más largo. */
  rotulo?: [tramo: number, posicion: number];
}

// Columnas (x) y medidas. Todo en unidades del viewBox.
const MARGEN = 24;
const X_ESP = MARGEN;
const W_ESP = 150;
const X_SALIDA_ESP = X_ESP + W_ESP;
const X_MOSFET = 250;
const X_CARGA = 490;
const W_CAJA = 160;
const X_FINAL = 730; // discos y diodo
const W_FINAL = 120;
const X_TRONCO_5V = 890;
const X_TRONCO_GND = 985;
const ANCHO = 1080;
/** Con cargas de 12 V, el dibujo se ensancha para su tronco, a la derecha del de GND. */
const ANCHO_12V = 1160;
const X_TRONCO_12V = 1110;

const Y_SENSORES = 104;
const X_SENSOR_1 = 330;
const X_SENSOR_2 = 530;
const W_SENSOR = 130;
const H_SENSOR = 134;

const Y_BORNE = 46; // primer borne lateral, bajo el nombre y el detalle
const PASO_BORNE = 24;
const H_SIMPLE = 62;
const H_DOBLE = 86;
const PISTA = 26; // del borde de una fila a su pista de cables
const H_RELE = Y_BORNE + 2 * PASO_BORNE + 18; // un módulo de relé: IN, VCC y GND a la izquierda
const X_BUS = 700; // recuadro del bus I²C, a la derecha de los sensores

/** Una sonda de tres hilos con su resistencia: lo que la distingue de otra al dibujarla. */
interface SondaDibujada {
  /** Los `id` de sus componentes en el esquema. */
  id: string;
  resistencia: string;
  /** De arriba abajo: el borne del ESP32 y el de la sonda. */
  hilos: readonly (readonly [borneEsp: string, borneSonda: string])[];
  /** Entre qué dos hilos va la resistencia. */
  patas: readonly [number, number];
  /** A qué altura de cada pata va su código, para que no tape el cable que cruza. */
  codigos: readonly [number, number];
}

const SONDA_SUSTRATO: SondaDibujada = {
  id: "sonda",
  resistencia: "resistencia",
  hilos: [
    ["v3_sustrato", "vdd"],
    ["sustrato", "dq"],
    ["gnd_sustrato", "gnd"],
  ],
  patas: [0, 1],
  codigos: [0.31, 0.54],
};

const sondaDeSuelo = (id: IdSondaSuelo): SondaDibujada => ({
  id,
  resistencia: `resistencia_${id}`,
  hilos: [
    [`v3_${id}`, "vcc"],
    [id, "aout"],
    [`gnd_${id}`, "gnd"],
  ],
  patas: [1, 2],
  codigos: [0.6, 0.7],
});

function disponer(e: Esquema): { cajas: Caja[]; cables: Cable[]; alto: number; yNotas: number; ancho: number } {
  const cajas: Caja[] = [];
  const cables: Cable[] = [];
  const { flotador: conFlotador } = e.configuracion;
  const salidas = salidasInstaladas(e.configuracion);
  const piezas = piezasDeSalidas(e.configuracion);
  const doce = hayDoceVoltios(e.configuracion);
  const ancho = doce ? ANCHO_12V : ANCHO;
  const porPulso = salidas.some(conPulso);
  const nombre = e.variante ?? "de esta configuración";
  /** Alto de lo que conmuta una salida: un MOSFET o, más alto, un relé o un SSR. */
  const altoConmutador = (s: SalidaDeCaja) => (montajeDe(s) === "mosfet" ? H_SIMPLE : H_RELE);

  const caja = (id: string, x: number, y: number, w: number, h: number, bornes: Record<string, DondeBorne>) => {
    const componente = e.componentes.find((c) => c.id === id);
    if (!componente) throw new Error(`El esquema ${nombre} no tiene el componente ${id}`);
    const esBorna = componente.tipo === "borna";
    const colocados = componente.bornes.map((b) => {
      const donde = bornes[b.id];
      if (!donde) {
        if (esBorna) return null;
        throw new Error(`Falta colocar el borne ${id}.${b.id}`);
      }
      const [lado, d, alLado = "izq"] = donde;
      const px = lado === "izq" ? x : lado === "der" ? x + w : x + d;
      const py = lado === "arr" ? y : lado === "aba" ? y + h : y + d;
      return { rotulo: b.rotulo, lado, x: px, y: py, alLado };
    });
    cajas.push({
      id,
      nombre: componente.nombre,
      detalle: componente.detalle,
      x,
      y,
      w,
      h,
      esBorna,
      tipo: componente.tipo,
      bornes: colocados.filter((b) => b !== null),
    });
  };

  const cable = (de: string, a: string, puntos: [number, number][], rotulo?: Cable["rotulo"]) => {
    const conexion = e.conexiones.find((c) => c.de === de && c.a === a);
    if (!conexion) throw new Error(`El esquema ${nombre} no tiene la conexión ${de} → ${a}`);
    cables.push({ conexion, puntos: puntos.map(([x, y]) => ({ x, y })), rotulo });
  };

  // Sensores. El SHT45 recibe los cuatro cables en línea recta; los del SCD40 salen de un
  // nudo y lo rodean por arriba (3V3 y GND) y por abajo (SDA y SCL): así solo hay dos cruces.
  const ySensor = (k: number) => Y_SENSORES + Y_BORNE + PASO_BORNE * k;
  const bornesSensor: Record<string, DondeBorne> = {
    vin: ["izq", Y_BORNE],
    gnd: ["izq", Y_BORNE + PASO_BORNE],
    sda: ["izq", Y_BORNE + 2 * PASO_BORNE],
    scl: ["izq", Y_BORNE + 3 * PASO_BORNE],
  };
  caja("sht45", X_SENSOR_1, Y_SENSORES, W_SENSOR, H_SENSOR, bornesSensor);
  const hayScd40 = e.componentes.some((c) => c.id === "scd40");
  if (hayScd40) caja("scd40", X_SENSOR_2, Y_SENSORES, W_SENSOR, H_SENSOR, bornesSensor);
  const bornesEsp: Record<string, DondeBorne> = {};
  const hilosSensor = [
    ["v3", "vin"],
    ["gnd_sensores", "gnd"],
    ["sda", "sda"],
    ["scl", "scl"],
  ] as const;
  hilosSensor.forEach(([borneEsp, borneSensor], k) => {
    const y = ySensor(k);
    bornesEsp[borneEsp] = ["der", y - Y_SENSORES];
    cable(`esp32.${borneEsp}`, `sht45.${borneSensor}`, [
      [X_SALIDA_ESP, y],
      [X_SENSOR_1, y],
    ]);
    if (!hayScd40) return;
    const exterior = k === 0 || k === 3;
    const xNudo = exterior ? 290 : 308;
    const xBajada = exterior ? 500 : 482;
    const separacion = exterior ? 32 : 14;
    const yRodeo = k < 2 ? Y_SENSORES - separacion : Y_SENSORES + H_SENSOR + separacion;
    cable(`esp32.${borneEsp}`, `scd40.${borneSensor}`, [
      [xNudo, y],
      [xNudo, yRodeo],
      [xBajada, yRodeo],
      [xBajada, y],
      [X_SENSOR_2, y],
    ]);
  });

  // Filas de las salidas: GPIO → MOSFET → carga, de izquierda a derecha. El +5 V (o +12 V)
  // de cada carga sube a una pista sobre su fila y va a su tronco; la fuente (S) de cada
  // MOSFET baja a una pista bajo su fila y va al tronco de GND.
  // La sonda del sustrato, las de humedad del suelo y el flotador de la bandeja van en filas propias, las últimas: no llevan
  // MOSFET ni tocan los 5 V.
  type Fila = { tipo: "salida"; salida: SalidaDeCaja } | { tipo: "sonda"; sonda: SondaDibujada } | { tipo: "bandeja" } | { tipo: "clima2" };
  const filas: Fila[] = salidas.map((s) => ({ tipo: "salida", salida: s }));
  if (e.configuracion.sonda) filas.push({ tipo: "sonda", sonda: SONDA_SUSTRATO });
  for (const { id } of sondasDeSuelo(e.configuracion)) filas.push({ tipo: "sonda", sonda: sondaDeSuelo(id) });
  if (typeof e.configuracion.bandeja === "number") filas.push({ tipo: "bandeja" });
  // El segundo sensor de clima, en su fila, la última: sus cuatro hilos van a los mismos pines
  // del bus que los de arriba, que se repiten a su altura para no cruzar todo el dibujo.
  const clima2 = e.componentes.find((c) => c.id === ID_CLIMA_2);
  if (clima2) filas.push({ tipo: "clima2" });
  const clima2ConAddr = clima2?.bornes.some((b) => b.id === "addr") ?? false;
  const Y_CLIMA2 = clima2ConAddr ? 30 : 0; // con el puente de ADDR por encima, el sensor baja
  const H_SONDA = Y_BORNE + 2 * PASO_BORNE + 18;
  const Y_SONDA = 64; // la sonda, más abajo que la resistencia: sus cables pasan por debajo de ella
  const Y_MOSFET_PULSO = 102; // con el contacto del botón encima, el MOSFET del atomizador baja
  const altoFila = (f: Fila) => {
    if (f.tipo === "sonda") return Y_SONDA + H_SONDA;
    if (f.tipo === "bandeja") return H_DOBLE;
    if (f.tipo === "clima2") return Y_CLIMA2 + H_SENSOR;
    const s = f.salida;
    const conmutador = altoConmutador(s);
    if (plantillaDe(s) !== "atomizador") return conmutador;
    return conPulso(s) ? Y_MOSFET_PULSO + conmutador : Math.max(H_DOBLE, conmutador);
  };
  const pistaContacto = PISTA + 18; // GND del contacto del botón, por encima de la pista de +5 V
  const hueco = PISTA + 20 + (porPulso ? pistaContacto : PISTA);

  let y = Y_SENSORES + H_SENSOR + 32 + 22 + (porPulso ? pistaContacto : PISTA);
  const tops = filas.map((f) => {
    const top = y;
    y += altoFila(f) + hueco;
    return top;
  });
  const finFilas = y - hueco;
  const yBornas = finFilas + PISTA + 46;
  // Con cargas de 12 V, su fuente va en una fila más abajo, bajo las pistas de masa.
  const yLinea = yBornas + Y_BORNE;
  const yCondensador = yBornas + H_SIMPLE + 44;
  const yPistaFuente = yCondensador + 50 + 18;
  const yPistaEsp = yPistaFuente + 18;
  const y12 = yPistaEsp + 30;

  const xS = X_MOSFET + W_CAJA / 2;
  const xMas = X_CARGA + W_CAJA / 2;
  const bornesMosfet: Record<string, DondeBorne> = { g: ["izq", Y_BORNE], d: ["der", Y_BORNE], s: ["aba", W_CAJA / 2] };

  /**
   * MOSFET de una fila con su puerta, su drenador a la carga, su fuente a GND y el +5 V de la
   * carga. Si la conmuta un relé, en su sitio va el módulo (IN, NO y COM donde G, D y S),
   * con su VCC y su GND al ESP32; si un SSR, el SSR (IN +, OUT + y OUT −), con su IN − al GND.
   */
  const salida = (s: SalidaDeCaja, top: number, yMosfet: number, fin: number, yMenos: number) => {
    const p = piezas.get(s.id)!;
    const { borne: borneEsp, conmutador: idMosfet, carga } = p;
    const yPuerta = yMosfet + Y_BORNE;
    const alto = altoConmutador(s);
    const montaje = montajeDe(s);
    if (montaje !== "mosfet") {
      caja(idMosfet, X_MOSFET, yMosfet, W_CAJA, alto, {
        ...bornesMosfet,
        vcc: ["izq", Y_BORNE + PASO_BORNE],
        gnd: ["izq", Y_BORNE + 2 * PASO_BORNE],
      });
      // El SSR no lleva VCC: solo el hilo de masa de su entrada, a la misma altura.
      const hilos = [
        [`v5_${borneEsp}`, "vcc", 1],
        [`gnd_${borneEsp}`, "gnd", 2],
      ] as const;
      hilos.filter(([, aRele]) => montaje === "rele" || aRele === "gnd").forEach(([deEsp, aRele, k]) => {
        const yHilo = yPuerta + PASO_BORNE * k;
        bornesEsp[deEsp] = ["der", yHilo - Y_SENSORES];
        cable(`esp32.${deEsp}`, `${idMosfet}.${aRele}`, [
          [X_SALIDA_ESP, yHilo],
          [X_MOSFET, yHilo],
        ]);
      });
    } else {
      caja(idMosfet, X_MOSFET, yMosfet, W_CAJA, alto, bornesMosfet);
    }
    bornesEsp[borneEsp] = ["der", yPuerta - Y_SENSORES];
    cable(`esp32.${borneEsp}`, `${idMosfet}.g`, [
      [X_SALIDA_ESP, yPuerta],
      [X_MOSFET, yPuerta],
    ]);
    cable(
      `${idMosfet}.d`,
      `${carga}.menos`,
      [
        [X_MOSFET + W_CAJA, yMenos],
        [X_CARGA, yMenos],
      ],
      [0, 0.34],
    );
    cable(`${idMosfet}.s`, "borna_gnd.gnd", [
      [xS, yMosfet + alto],
      [xS, fin + PISTA],
      [X_TRONCO_GND, fin + PISTA],
      [X_TRONCO_GND, yBornas],
    ]);
    if (cargaDe(s).tension_v === 12) {
      cable("borna_12v.v12", `${carga}.mas`, [
        [X_TRONCO_12V, y12],
        [X_TRONCO_12V, top - PISTA],
        [xMas, top - PISTA],
        [xMas, top],
      ]);
    } else {
      cable("borna_5v.v5", `${carga}.mas`, [
        [X_TRONCO_5V, yBornas],
        [X_TRONCO_5V, top - PISTA],
        [xMas, top - PISTA],
        [xMas, top],
      ]);
    }
  };

  /** Una sonda con su resistencia, en su fila. */
  const dibujarSonda = ({ id, resistencia, hilos, patas, codigos }: SondaDibujada, top: number) => {
    // Tres cables rectos del ESP32 a la sonda; la resistencia, encima, cuelga con un nudo de
    // cada uno de sus dos cables (y cruza los demás sin tocarlos).
    const yHilo = (k: number) => top + Y_SONDA + Y_BORNE + PASO_BORNE * k;
    const [xR1, xR2] = [X_MOSFET + 50, X_MOSFET + 110];
    caja(resistencia, X_MOSFET, top, W_CAJA, H_SIMPLE, { r1: ["aba", 50], r2: ["aba", 110, "der"] });
    caja(
      id,
      X_CARGA,
      top + Y_SONDA,
      W_CAJA,
      H_SONDA,
      Object.fromEntries(hilos.map(([, borne], k): [string, DondeBorne] => [borne, ["izq", Y_BORNE + PASO_BORNE * k]])),
    );
    hilos.forEach(([borneEsp, borneSonda], k) => {
      bornesEsp[borneEsp] = ["der", yHilo(k) - Y_SENSORES];
      cable(
        `esp32.${borneEsp}`,
        `${id}.${borneSonda}`,
        [
          [X_SALIDA_ESP, yHilo(k)],
          [X_CARGA, yHilo(k)],
        ],
        [0, 0.75],
      );
    });
    cable(
      `esp32.${hilos[patas[0]][0]}`,
      `${resistencia}.r1`,
      [
        [xR1, yHilo(patas[0])],
        [xR1, top + H_SIMPLE],
      ],
      [0, codigos[0]],
    );
    cable(
      `esp32.${hilos[patas[1]][0]}`,
      `${resistencia}.r2`,
      [
        [xR2, yHilo(patas[1])],
        [xR2, top + H_SIMPLE],
      ],
      [0, codigos[1]],
    );
  };

  filas.forEach((f, i) => {
    const top = tops[i];
    const fin = top + altoFila(f);
    if (f.tipo === "sonda") {
      dibujarSonda(f.sonda, top);
      return;
    }
    if (f.tipo === "bandeja") {
      // El flotador de la bandeja: sus dos cables, rectos del ESP32 al contacto.
      caja("flotador_bandeja", X_CARGA, top, W_CAJA, H_DOBLE, { c1: ["izq", Y_BORNE], c2: ["izq", Y_BORNE + PASO_BORNE] });
      for (const [k, borneEsp] of ["bandeja", "gnd_bandeja"].entries()) {
        const yHilo = top + Y_BORNE + PASO_BORNE * k;
        bornesEsp[borneEsp] = ["der", yHilo - Y_SENSORES];
        cable(`esp32.${borneEsp}`, `flotador_bandeja.c${k + 1}`, [
          [X_SALIDA_ESP, yHilo],
          [X_CARGA, yHilo],
        ]);
      }
      return;
    }
    if (f.tipo === "clima2") {
      const ySuyo = top + Y_CLIMA2;
      const xAddr = W_CAJA / 2;
      caja(ID_CLIMA_2, X_CARGA, ySuyo, W_CAJA, H_SENSOR, { ...bornesSensor, ...(clima2ConAddr ? { addr: ["arr", xAddr, "der"] as DondeBorne } : {}) });
      hilosSensor.forEach(([, borneSensor], k) => {
        const borneEsp = `${["v3", "gnd", "sda", "scl"][k]}_clima_2`;
        const yHilo = ySuyo + Y_BORNE + PASO_BORNE * k;
        bornesEsp[borneEsp] = ["der", yHilo - Y_SENSORES];
        cable(`esp32.${borneEsp}`, `${ID_CLIMA_2}.${borneSensor}`, [
          [X_SALIDA_ESP, yHilo],
          [X_CARGA, yHilo],
        ]);
      });
      if (clima2ConAddr) {
        // El puente de ADDR: sale del hilo de 3V3 y entra en el sensor por arriba.
        const xNudo = X_CARGA - 60;
        const yPuente = top + 8;
        cable("esp32.v3_clima_2", `${ID_CLIMA_2}.addr`, [
          [xNudo, ySuyo + Y_BORNE],
          [xNudo, yPuente],
          [X_CARGA + xAddr, yPuente],
          [X_CARGA + xAddr, ySuyo],
        ]);
      }
      return;
    }
    const s = f.salida;
    const p = piezas.get(s.id)!;
    const plantilla = plantillaDe(s);
    if (plantilla === "atomizador") {
      const pulso = conPulso(s);
      const yMosfet = pulso ? top + Y_MOSFET_PULSO : top;
      const yMenos = yMosfet + Y_BORNE;
      const yDisco = pulso ? top + 48 : top;
      if (pulso) {
        caja(p.contacto, X_MOSFET, top, W_CAJA, H_DOBLE, {
          entrada: ["izq", Y_BORNE],
          gnd: ["arr", W_CAJA / 2],
          c1: ["der", Y_BORNE],
          c2: ["der", Y_BORNE + PASO_BORNE],
        });
        bornesEsp[p.borneSalidaPulso] = ["der", top + Y_BORNE - Y_SENSORES];
        cable(`esp32.${p.borneSalidaPulso}`, `${p.contacto}.entrada`, [
          [X_SALIDA_ESP, top + Y_BORNE],
          [X_MOSFET, top + Y_BORNE],
        ]);
        cable(`${p.contacto}.gnd`, "borna_gnd.gnd", [
          [xS, top],
          [xS, top - pistaContacto],
          [X_TRONCO_GND, top - pistaContacto],
          [X_TRONCO_GND, yBornas],
        ]);
        for (const n of [1, 2]) {
          const yBoton = top + Y_BORNE + PASO_BORNE * (n - 1);
          cable(`${p.contacto}.c${n}`, `${p.carga}.boton${n}`, [
            [X_MOSFET + W_CAJA, yBoton],
            [X_CARGA, yBoton],
          ]);
        }
      }
      caja(p.carga, X_CARGA, top, W_CAJA, altoFila(f), {
        mas: ["arr", W_CAJA / 2],
        menos: ["izq", yMenos - top],
        disco1: ["der", yDisco - top + Y_BORNE],
        disco2: ["der", yDisco - top + Y_BORNE + PASO_BORNE],
        boton1: ["izq", Y_BORNE],
        boton2: ["izq", Y_BORNE + PASO_BORNE],
      });
      caja(p.disco, X_FINAL, yDisco, W_FINAL, H_DOBLE, { c1: ["izq", Y_BORNE], c2: ["izq", Y_BORNE + PASO_BORNE] });
      for (const n of [1, 2]) {
        const yCable = yDisco + Y_BORNE + PASO_BORNE * (n - 1);
        cable(`${p.carga}.disco${n}`, `${p.disco}.c${n}`, [
          [X_CARGA + W_CAJA, yCable],
          [X_FINAL, yCable],
        ]);
      }
      salida(s, top, yMosfet, fin, yMenos);
    } else if (plantilla === "motor") {
      const yMenos = top + Y_BORNE;
      const finCarga = top + H_SIMPLE; // el motor y su diodo; un relé hace la fila más alta
      const xDiodo = X_FINAL + W_FINAL / 2;
      caja(p.carga, X_CARGA, top, W_CAJA, H_SIMPLE, { mas: ["arr", W_CAJA / 2], menos: ["izq", Y_BORNE] });
      caja(p.diodo, X_FINAL, top, W_FINAL, H_SIMPLE, { catodo: ["arr", W_FINAL / 2, "der"], anodo: ["aba", W_FINAL / 2, "der"] });
      salida(s, top, top, fin, yMenos);
      // El diodo, en antiparalelo: el cátodo al cable de +5 V del motor y el ánodo al cable
      // del drenador, rodeando el motor por debajo.
      cable(`${p.diodo}.catodo`, `${p.carga}.mas`, [
        [xDiodo, top],
        [xDiodo, top - 12],
        [xMas, top - 12],
      ]);
      cable(`${p.diodo}.anodo`, `${p.carga}.menos`, [
        [xDiodo, finCarga],
        [xDiodo, finCarga + 10],
        [X_CARGA - 14, finCarga + 10],
        [X_CARGA - 14, yMenos],
      ]);
    } else {
      caja(p.carga, X_CARGA, top, W_CAJA, H_SIMPLE, { mas: ["arr", W_CAJA / 2], menos: ["izq", Y_BORNE] });
      salida(s, top, top, fin, top + Y_BORNE);
    }
  });

  // Alimentación de las cargas, abajo: fuente → fusible → borna de +5 V, el condensador
  // entre las dos bornas y las masas de la fuente y del ESP32 a la borna de GND.
  // El flotador del depósito, bajo el ESP32: sus dos cables bajan rectos y la masa de las
  // cargas sale más a la derecha para no pasar por encima.
  const xGndEsp = conFlotador ? 130 : 76;
  bornesEsp.gnd = conFlotador ? ["aba", xGndEsp, "der"] : ["aba", xGndEsp];
  if (conFlotador) {
    const W_FLOTADOR = 120;
    bornesEsp.deposito = ["aba", 30];
    bornesEsp.gnd_deposito = ["aba", 80, "der"];
    caja("flotador", X_ESP, yBornas, W_FLOTADOR, H_SIMPLE, { c1: ["arr", 30], c2: ["arr", 80, "der"] });
    cable("esp32.deposito", "flotador.c1", [
      [X_ESP + 30, finFilas],
      [X_ESP + 30, yBornas],
    ]);
    cable("esp32.gnd_deposito", "flotador.c2", [
      [X_ESP + 80, finFilas],
      [X_ESP + 80, yBornas],
    ]);
  }
  caja("fuente", 200, yBornas, W_CAJA, H_SIMPLE, { mas: ["der", Y_BORNE], gnd: ["aba", W_CAJA / 2] });
  caja("fusible", 440, yBornas, 120, H_SIMPLE, { entrada: ["izq", Y_BORNE], salida: ["der", Y_BORNE] });
  caja("borna_5v", 845, yBornas, 90, H_SIMPLE, {});
  caja("borna_gnd", 965, yBornas, 90, H_SIMPLE, {});
  caja("condensador", 870, yCondensador, 150, 50, { mas: ["arr", 35], menos: ["arr", 125] });
  cable("fuente.mas", "fusible.entrada", [
    [200 + W_CAJA, yLinea],
    [440, yLinea],
  ]);
  cable("fusible.salida", "borna_5v.v5", [
    [560, yLinea],
    [845, yLinea],
  ]);
  cable("borna_5v.v5", "condensador.mas", [
    [905, yBornas + H_SIMPLE],
    [905, yCondensador],
  ]);
  cable("borna_gnd.gnd", "condensador.menos", [
    [995, yBornas + H_SIMPLE],
    [995, yCondensador],
  ]);
  cable("fuente.gnd", "borna_gnd.gnd", [
    [200 + W_CAJA / 2, yBornas + H_SIMPLE],
    [200 + W_CAJA / 2, yPistaFuente],
    [1034, yPistaFuente],
    [1034, yBornas + H_SIMPLE],
  ]);
  cable("esp32.gnd", "borna_gnd.gnd", [
    [X_ESP + xGndEsp, finFilas],
    [X_ESP + xGndEsp, yPistaEsp],
    [1046, yPistaEsp],
    [1046, yBornas + H_SIMPLE],
  ]);
  // La fuente de 12 V, si hay cargas de 12 V: en su propia fila, con su fusible y su borna
  // a la derecha, de la que sube el tronco de +12 V; su masa, a la borna GND.
  if (doce) {
    const yLinea12 = y12 + Y_BORNE;
    const xBorna12 = X_TRONCO_12V - 35;
    caja("fuente_12v", 200, y12, W_CAJA, H_SIMPLE, { mas: ["der", Y_BORNE], gnd: ["aba", W_CAJA / 2] });
    caja("fusible_12v", 440, y12, 120, H_SIMPLE, { entrada: ["izq", Y_BORNE], salida: ["der", Y_BORNE] });
    caja("borna_12v", xBorna12, y12, 70, H_SIMPLE, {});
    cable("fuente_12v.mas", "fusible_12v.entrada", [
      [200 + W_CAJA, yLinea12],
      [440, yLinea12],
    ]);
    cable("fusible_12v.salida", "borna_12v.v12", [
      [560, yLinea12],
      [xBorna12, yLinea12],
    ]);
    cable("fuente_12v.gnd", "borna_gnd.gnd", [
      [200 + W_CAJA / 2, y12 + H_SIMPLE],
      [200 + W_CAJA / 2, y12 + H_SIMPLE + 18],
      [1052, y12 + H_SIMPLE + 18],
      [1052, yBornas + H_SIMPLE],
    ]);
  }
  caja("esp32", X_ESP, Y_SENSORES, W_ESP, finFilas - Y_SENSORES, bornesEsp);

  // Nada de los datos puede quedarse sin dibujar.
  for (const c of e.componentes) if (!cajas.some((k) => k.id === c.id)) throw new Error(`Componente sin dibujar: ${c.id}`);
  for (const c of e.conexiones) {
    if (!cables.some((k) => k.conexion === c)) throw new Error(`Conexión sin dibujar: ${c.de} → ${c.a}`);
  }

  const yNotas = (doce ? y12 + H_SIMPLE + 18 : yPistaEsp) + 36;
  return { cajas, cables, alto: yNotas + 2 * 18 + 28, yNotas, ancho };
}

/** Escapa un texto para meterlo en el SVG, como contenido o dentro de un atributo. */
export const escapar = (texto: string) =>
  texto.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const variable = ([nombre, respaldo]: readonly [string, string]) => `var(${nombre}, ${respaldo})`;

/** ¿Está `p` dentro de un tramo (no en sus extremos)? */
function enElTramo(p: Punto, a: Punto, b: Punto): boolean {
  if (a.x === b.x) return p.x === a.x && p.y > Math.min(a.y, b.y) && p.y < Math.max(a.y, b.y);
  return p.y === a.y && p.x > Math.min(a.x, b.x) && p.x < Math.max(a.x, b.x);
}

/** Nudos: vértices de un cable que caen en mitad de un tramo de otro cable de la misma red. */
function nudos(cables: Cable[]): { punto: Punto; cable: Cable }[] {
  const encontrados: { punto: Punto; cable: Cable }[] = [];
  for (const c of cables) {
    for (const p of c.puntos) {
      const tocaOtro = cables.some(
        (otro) =>
          otro !== c &&
          otro.conexion.red === c.conexion.red &&
          otro.puntos.some((a, i) => i > 0 && enElTramo(p, otro.puntos[i - 1], a)),
      );
      if (tocaOtro && !encontrados.some((n) => n.punto.x === p.x && n.punto.y === p.y)) encontrados.push({ punto: p, cable: c });
    }
  }
  return encontrados;
}

/** Centro del rótulo de un cable. */
function centroRotulo(c: Cable): Punto {
  let [tramo, posicion] = c.rotulo ?? [-1, 0.5];
  if (tramo < 0) {
    let mejor = 0;
    for (let i = 1; i < c.puntos.length; i++) {
      const [a, b] = [c.puntos[i - 1], c.puntos[i]];
      const largo = a.y === b.y ? Math.abs(b.x - a.x) : 0;
      if (largo > mejor) [mejor, tramo] = [largo, i - 1];
    }
    if (tramo < 0) tramo = 0; // cable solo vertical
    posicion = 0.5;
  }
  const [a, b] = [c.puntos[tramo], c.puntos[tramo + 1]];
  return { x: Math.round(a.x + (b.x - a.x) * posicion), y: Math.round(a.y + (b.y - a.y) * posicion) };
}

/** Ancho de una píldora de estado para su texto (letra de 10 px en negrita). */
const anchoEstado = (texto: string) => Math.round(texto.length * 5.9 + 14);

function dibujarCaja(k: Caja, estado?: EstadoComponente): string[] {
  const centro = k.x + k.w / 2;
  const lineas = [
    `<rect class="esq-caja" data-pieza="caja" x="${k.x}" y="${k.y}" width="${k.w}" height="${k.h}" rx="6"/>`,
    `<text class="esq-nombre" x="${centro}" y="${k.y + 17}" text-anchor="middle">${escapar(k.nombre)}</text>`,
  ];
  if (estado) {
    // El estado ocupa el sitio del detalle: una píldora con borde del tono y el texto, que
    // lleva su símbolo, en tinta.
    const ancho = Math.min(anchoEstado(estado.texto), k.w - 6);
    lineas.push(
      `<rect class="esq-estado esq-estado-${estado.tono}" data-tono="${estado.tono}" x="${centro - ancho / 2}" y="${k.y + 22}" width="${ancho}" height="14" rx="7"/>`,
      `<text class="esq-estado-texto" x="${centro}" y="${k.y + 32.5}" text-anchor="middle">${escapar(estado.texto)}</text>`,
    );
  } else if (k.detalle) {
    lineas.push(`<text class="esq-detalle" x="${centro}" y="${k.y + 31}" text-anchor="middle">${escapar(k.detalle)}</text>`);
  }
  for (const b of k.bornes) {
    lineas.push(`<circle class="esq-borne" cx="${b.x}" cy="${b.y}" r="3.5"/>`);
    let x: number;
    let y: number;
    let ancla: "start" | "end";
    if (b.lado === "izq" || b.lado === "der") {
      // Rótulo dentro de la caja, pegado al borne.
      [x, y, ancla] = [b.lado === "izq" ? b.x + 8 : b.x - 8, b.y + 4, b.lado === "izq" ? "start" : "end"];
    } else {
      // Rótulo fuera, a un lado del cable que sale del borne.
      [x, y, ancla] = [b.alLado === "izq" ? b.x - 7 : b.x + 7, b.lado === "arr" ? b.y - 5 : b.y + 14, b.alLado === "izq" ? "end" : "start"];
    }
    lineas.push(`<text class="esq-rotulo" x="${x}" y="${y}" text-anchor="${ancla}">${escapar(b.rotulo)}</text>`);
  }
  return lineas;
}

/** Nombre de un extremo `componente.borne`, como se lee en la descripción y en la tabla. */
function nombreExtremo(e: Esquema, extremo: string, separador: string): string {
  const { componente, borne } = buscarBorne(e, extremo)!;
  if (componente.tipo === "borna") return componente.nombre;
  return separador === "(" ? `${componente.nombre} (${borne.rotulo})` : `${componente.nombre}${separador}${borne.rotulo}`;
}

/** Texto alternativo largo: todas las conexiones, en palabras. */
function descripcion(e: Esquema & { variante: Variante }): string {
  const conexiones = e.conexiones.map((c) => `${c.etiqueta}: de ${nombreExtremo(e, c.de, "(")} a ${nombreExtremo(e, c.a, "(")}`).join("; ");
  return `${datosVariante(e.variante).descripcion} ${AVISO_PROPUESTA} ${NOTA_SERIGRAFIA} Conexiones: ${conexiones}.`;
}

/** SVG autocontenido del esquema de conexión de una variante. */
export function esquemaSvg(variante: Variante): string {
  const e = { ...esquema(variante), variante };
  return esquemaSvgDe(e, {
    id: `esquema-${variante}`,
    titulo: `Esquema de conexión de una caja de setops: ${datosVariante(variante).titulo}`,
    rotulo: `Esquema de conexión: ${datosVariante(variante).titulo}`,
    descripcion: descripcion(e),
  });
}

/**
 * SVG autocontenido del esquema de una configuración cualquiera. Todo texto que llega en
 * `opciones` (el nombre de la estación, lo que responde en el bus) se escapa aquí.
 */
export function esquemaSvgDe(e: Esquema, opciones: OpcionesEsquema): string {
  const { cajas, cables, alto, yNotas, ancho: ANCHO } = disponer(e);
  const { id, estados = {}, bus, marcas = false } = opciones;
  const notas = opciones.notas ?? [AVISO_PROPUESTA, NOTA_SERIGRAFIA, NOTA_CRUCES];
  const altoTotal = alto + 18 * (notas.length - 3);
  const bornas = new Set(cajas.filter((k) => k.esBorna).map((k) => k.id));
  const enBorna = (extremo: string) => bornas.has(extremo.split(".")[0]);
  const conEstado = Object.keys(estados).length > 0 || bus !== undefined;

  const estilo = [
    `.esq-fondo{fill:${variable(COLORES.papel)}}`,
    `.esq-caja{fill:${variable(COLORES.caja)};stroke:${variable(COLORES.borde)};stroke-width:1.2}`,
    `.esq-borne{fill:${variable(COLORES.papel)};stroke:${variable(COLORES.tinta)};stroke-width:1.2}`,
    `.esq-cable{fill:none;stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round}`,
    `.esq-texto{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;fill:${variable(COLORES.tinta)}}`,
    `.esq-titulo{font-size:16px;font-weight:700}`,
    `.esq-nombre{font-size:12px;font-weight:700}`,
    `.esq-detalle{font-size:10.5px;fill:${variable(COLORES.suave)}}`,
    `.esq-rotulo{font-size:10.5px}`,
    `.esq-codigo{font-size:10px;font-weight:600}`,
    `.esq-placa{fill:${variable(COLORES.papel)};stroke-width:1}`,
    `.esq-nota{font-size:12px}`,
    ...Object.entries(COLORES_CABLE).map(([nombre, par]) => `.esq-${nombre}{stroke:${variable(par)}}.esq-nudo-${nombre}{fill:${variable(par)}}`),
    ...(conEstado
      ? [
          `.esq-estado{fill:${variable(COLORES.papel)};stroke-width:1.6}`,
          `.esq-estado-texto{font-size:10px;font-weight:700}`,
          ...Object.entries(COLORES_ESTADO).map(([tono, par]) => `.esq-estado-${tono}{stroke:${variable(par)}}`),
          // Lo grave, además de su símbolo, con el borde a trazos.
          `.esq-estado-peligro{stroke-dasharray:4 2;stroke-width:2}`,
        ]
      : []),
    ...(marcas
      ? [
          // Resaltado (lo pone src/app/placas/esquema-enlazado.tsx) y destino de un enlace de
          // la tabla (:target, sin JavaScript): más grosor, no solo otro color.
          `.esq-cable[data-resaltado],.esq-cable:target{stroke-width:5.5}`,
          `[data-resaltado] .esq-caja{stroke:${variable(COLORES.tinta)};stroke-width:3}`,
          `[data-resaltado] .esq-placa{stroke-width:2.6}`,
          `[data-resaltado] .esq-codigo{font-weight:800}`,
        ]
      : []),
  ].join("");

  const lineas: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ANCHO} ${altoTotal}" width="${ANCHO}" height="${altoTotal}" role="img" aria-labelledby="${id}-titulo ${id}-desc">`,
    `<title id="${id}-titulo">${escapar(opciones.titulo)}</title>`,
    `<desc id="${id}-desc">${escapar(opciones.descripcion)}</desc>`,
    `<style>${estilo}</style>`,
    `<rect class="esq-fondo" width="${ANCHO}" height="${altoTotal}"/>`,
    `<g class="esq-texto">`,
    `<text class="esq-titulo" x="${MARGEN}" y="34">${escapar(opciones.rotulo)}</text>`,
  ];

  /** Atributos de un cable con marcas: a qué fila de la tabla corresponde y qué une. */
  const marcaCable = (c: Conexion) =>
    `data-cable="${escapar(c.etiqueta)}" data-de="${escapar(c.de.split(".")[0])}" data-a="${escapar(c.a.split(".")[0])}"`;
  const textoCable = (c: Conexion) =>
    `Cable ${c.etiqueta}: de ${nombreExtremo(e, c.de, " · ")} a ${nombreExtremo(e, c.a, " · ")}`;

  for (const c of cables) {
    const trazado = c.puntos.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
    const marca = marcas
      ? ` id="${idCable(id, e.conexiones.indexOf(c.conexion))}" ${marcaCable(c.conexion)} data-texto="${escapar(textoCable(c.conexion))}"`
      : "";
    lineas.push(`<path class="esq-cable esq-${c.conexion.cable}" data-pieza="cable"${marca} d="${trazado}"/>`);
  }
  for (const { punto, cable } of nudos(cables)) {
    lineas.push(`<circle class="esq-nudo-${cable.conexion.cable}" data-pieza="nudo" data-color-cable="${cable.conexion.cable}" cx="${punto.x}" cy="${punto.y}" r="4"/>`);
  }
  for (const k of cajas) {
    const estado = estados[k.id];
    if (!marcas) {
      lineas.push(...dibujarCaja(k, estado));
      continue;
    }
    const texto = `${k.nombre}${estado ? `: ${estado.texto}${estado.explicacion ? `. ${estado.explicacion}` : ""}` : k.detalle ? ` (${k.detalle})` : ""}`;
    lineas.push(
      `<g data-componente="${escapar(k.id)}" data-tipo="${escapar(k.tipo)}" data-texto="${escapar(texto)}">`,
      `<title>${escapar(texto)}</title>`,
      ...dibujarCaja(k, estado),
      `</g>`,
    );
  }
  if (bus) {
    const ancho = ANCHO - MARGEN - X_BUS;
    const centro = X_BUS + ancho / 2;
    lineas.push(
      `<rect class="esq-caja" data-pieza="caja" x="${X_BUS}" y="${Y_SENSORES}" width="${ancho}" height="${42 + 16 * bus.lineas.length}" rx="6"/>`,
      `<text class="esq-nombre" x="${centro}" y="${Y_SENSORES + 17}" text-anchor="middle">Bus I²C</text>`,
      ...bus.lineas.map((linea, i) => {
        const y = Y_SENSORES + 22 + 18 * i;
        if (i > 0) return `<text class="esq-rotulo" x="${centro}" y="${y + 12}" text-anchor="middle">${escapar(linea)}</text>`;
        const anchoLinea = Math.min(anchoEstado(linea), ancho - 6);
        return [
          `<rect class="esq-estado esq-estado-${bus.tono}" data-tono="${bus.tono}" x="${centro - anchoLinea / 2}" y="${y}" width="${anchoLinea}" height="14" rx="7"/>`,
          `<text class="esq-estado-texto" x="${centro}" y="${y + 10.5}" text-anchor="middle">${escapar(linea)}</text>`,
        ].join("\n");
      }),
    );
  }
  // Dónde entra cada cable en una borna de reparto (no tienen bornes rotulados).
  for (const c of cables) {
    const extremos: [string, Punto][] = [
      [c.conexion.de, c.puntos[0]],
      [c.conexion.a, c.puntos[c.puntos.length - 1]],
    ];
    for (const [extremo, p] of extremos) {
      if (enBorna(extremo)) lineas.push(`<circle class="esq-nudo-${c.conexion.cable}" data-pieza="nudo" data-color-cable="${c.conexion.cable}" cx="${p.x}" cy="${p.y}" r="3.5"/>`);
    }
  }
  for (const c of cables) {
    const { x, y } = centroRotulo(c);
    const ancho = Math.round(c.conexion.etiqueta.length * 6.2 + 9);
    if (marcas) lineas.push(`<g ${marcaCable(c.conexion)}>`);
    lineas.push(
      `<rect class="esq-placa esq-${c.conexion.cable}" x="${x - ancho / 2}" y="${y - 7}" width="${ancho}" height="14" rx="3"/>`,
      `<text class="esq-codigo" x="${x}" y="${y + 3.5}" text-anchor="middle">${escapar(c.conexion.etiqueta)}</text>`,
    );
    if (marcas) lineas.push(`</g>`);
  }
  notas.forEach((nota, i) => {
    lineas.push(`<text class="esq-nota" x="${MARGEN}" y="${yNotas + 18 * i}">${escapar(nota)}</text>`);
  });
  lineas.push(`</g>`, `</svg>`);
  return lineas.join("\n") + "\n";
}
