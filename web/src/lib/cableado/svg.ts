// Esquema de conexión de una caja en SVG, generado de los datos de datos.ts. Función pura
// y sin dependencias: el mismo texto va a docs/esquemas/<variante>.svg y en línea a la
// página /cableado.
//
// Es un esquema de CONEXIÓN: no dibuja la posición física de los pines. Cada cable lleva su
// código (el de la tabla de conexiones) además del color. Los colores son variables CSS
// con valor de respaldo: suelto se ve en claro, con su propio fondo; dentro de la web
// sigue el tema (las variables están en src/app/globals.css y un test comprueba que los
// respaldos son sus valores claros).

import { buscarBorne, datosVariante, esquema, type ColorCable, type Conexion, type Esquema, type Variante } from "./datos";
import { AVISO_PROPUESTA } from "./tabla";

/** Variable de globals.css y su valor de respaldo (el del tema claro). */
export const COLORES = {
  papel: ["--papel", "#fffdf8"],
  caja: ["--fondo", "#f4f1ea"],
  tinta: ["--tinta", "#2b2721"],
  suave: ["--suave", "#6f675b"],
  borde: ["--borde-campo", "#8a8070"],
} as const;

/** Color de cada cable: variable de globals.css y su valor de respaldo. */
export const COLORES_CABLE: Record<ColorCable, readonly [variable: string, respaldo: string]> = {
  rojo: ["--cable-rojo", "#c0392b"],
  negro: ["--cable-negro", "#2b2721"],
  naranja: ["--cable-naranja", "#b85a0b"],
  azul: ["--cable-azul", "#2563a8"],
  amarillo: ["--cable-amarillo", "#8f7400"],
  verde: ["--cable-verde", "#2e7d4f"],
  violeta: ["--cable-violeta", "#7a4ea3"],
  gris: ["--cable-gris", "#6f675b"],
  marron: ["--cable-marron", "#7a4a2b"],
};

export const NOTA_SERIGRAFIA =
  "Es un esquema de conexión, no de posición: cada borne del ESP32 va por su GPIO; confirma la posición con la serigrafía de tu placa.";
const NOTA_CRUCES =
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

function disponer(e: Esquema): { cajas: Caja[]; cables: Cable[]; alto: number; yNotas: number } {
  const cajas: Caja[] = [];
  const cables: Cable[] = [];
  const porPulso = e.variante === "atomizador-por-pulso";
  const conFlotador = e.variante === "sensor-deposito";

  const caja = (id: string, x: number, y: number, w: number, h: number, bornes: Record<string, DondeBorne>) => {
    const componente = e.componentes.find((c) => c.id === id);
    if (!componente) throw new Error(`El esquema ${e.variante} no tiene el componente ${id}`);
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
    cajas.push({ id, nombre: componente.nombre, detalle: componente.detalle, x, y, w, h, esBorna, bornes: colocados.filter((b) => b !== null) });
  };

  const cable = (de: string, a: string, puntos: [number, number][], rotulo?: Cable["rotulo"]) => {
    const conexion = e.conexiones.find((c) => c.de === de && c.a === a);
    if (!conexion) throw new Error(`El esquema ${e.variante} no tiene la conexión ${de} → ${a}`);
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
  caja("scd40", X_SENSOR_2, Y_SENSORES, W_SENSOR, H_SENSOR, bornesSensor);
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

  // Filas de las salidas: GPIO → MOSFET → carga, de izquierda a derecha. El +5 V de cada
  // carga sube a una pista sobre su fila y va al tronco de +5 V; la fuente (S) de cada
  // MOSFET baja a una pista bajo su fila y va al tronco de GND.
  // La sonda del sustrato va en una fila propia, la última: no lleva MOSFET ni toca los 5 V.
  type Fila = { tipo: "atomizador"; letra: "a" | "b" } | { tipo: "ventilador" } | { tipo: "calentador" } | { tipo: "sonda" };
  const filas: Fila[] = [{ tipo: "atomizador", letra: "a" }, { tipo: "atomizador", letra: "b" }, { tipo: "ventilador" }];
  if (e.variante === "con-calentador") filas.push({ tipo: "calentador" });
  if (e.variante === "sonda-sustrato") filas.push({ tipo: "sonda" });
  const H_SONDA = Y_BORNE + 2 * PASO_BORNE + 18;
  const Y_SONDA = 64; // la sonda, más abajo que la resistencia: sus cables pasan por debajo de ella
  const altoFila = (f: Fila) =>
    f.tipo === "atomizador" ? (porPulso ? 164 : H_DOBLE) : f.tipo === "sonda" ? Y_SONDA + H_SONDA : H_SIMPLE;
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

  const xS = X_MOSFET + W_CAJA / 2;
  const xMas = X_CARGA + W_CAJA / 2;
  const bornesMosfet: Record<string, DondeBorne> = { g: ["izq", Y_BORNE], d: ["der", Y_BORNE], s: ["aba", W_CAJA / 2] };

  /** MOSFET de una fila con su puerta, su drenador a la carga, su fuente a GND y el +5 V de la carga. */
  const salida = (borneEsp: string, idMosfet: string, carga: string, top: number, yMosfet: number, fin: number, yMenos: number) => {
    const yPuerta = yMosfet + Y_BORNE;
    caja(idMosfet, X_MOSFET, yMosfet, W_CAJA, H_SIMPLE, bornesMosfet);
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
      [xS, yMosfet + H_SIMPLE],
      [xS, fin + PISTA],
      [X_TRONCO_GND, fin + PISTA],
      [X_TRONCO_GND, yBornas],
    ]);
    cable("borna_5v.v5", `${carga}.mas`, [
      [X_TRONCO_5V, yBornas],
      [X_TRONCO_5V, top - PISTA],
      [xMas, top - PISTA],
      [xMas, top],
    ]);
  };

  filas.forEach((f, i) => {
    const top = tops[i];
    const fin = top + altoFila(f);
    if (f.tipo === "atomizador") {
      const l = f.letra;
      const yMosfet = porPulso ? top + 102 : top;
      const yMenos = yMosfet + Y_BORNE;
      const yDisco = porPulso ? top + 48 : top;
      if (porPulso) {
        caja(`contacto_${l}`, X_MOSFET, top, W_CAJA, H_DOBLE, {
          entrada: ["izq", Y_BORNE],
          gnd: ["arr", W_CAJA / 2],
          c1: ["der", Y_BORNE],
          c2: ["der", Y_BORNE + PASO_BORNE],
        });
        bornesEsp[`boton_${l}`] = ["der", top + Y_BORNE - Y_SENSORES];
        cable(`esp32.boton_${l}`, `contacto_${l}.entrada`, [
          [X_SALIDA_ESP, top + Y_BORNE],
          [X_MOSFET, top + Y_BORNE],
        ]);
        cable(`contacto_${l}.gnd`, "borna_gnd.gnd", [
          [xS, top],
          [xS, top - pistaContacto],
          [X_TRONCO_GND, top - pistaContacto],
          [X_TRONCO_GND, yBornas],
        ]);
        for (const n of [1, 2]) {
          const yBoton = top + Y_BORNE + PASO_BORNE * (n - 1);
          cable(`contacto_${l}.c${n}`, `placa_${l}.boton${n}`, [
            [X_MOSFET + W_CAJA, yBoton],
            [X_CARGA, yBoton],
          ]);
        }
      }
      caja(`placa_${l}`, X_CARGA, top, W_CAJA, altoFila(f), {
        mas: ["arr", W_CAJA / 2],
        menos: ["izq", yMenos - top],
        disco1: ["der", yDisco - top + Y_BORNE],
        disco2: ["der", yDisco - top + Y_BORNE + PASO_BORNE],
        boton1: ["izq", Y_BORNE],
        boton2: ["izq", Y_BORNE + PASO_BORNE],
      });
      caja(`disco_${l}`, X_FINAL, yDisco, W_FINAL, H_DOBLE, { c1: ["izq", Y_BORNE], c2: ["izq", Y_BORNE + PASO_BORNE] });
      for (const n of [1, 2]) {
        const yCable = yDisco + Y_BORNE + PASO_BORNE * (n - 1);
        cable(`placa_${l}.disco${n}`, `disco_${l}.c${n}`, [
          [X_CARGA + W_CAJA, yCable],
          [X_FINAL, yCable],
        ]);
      }
      salida(`atomizador_${l}`, `mosfet_${l}`, `placa_${l}`, top, yMosfet, fin, yMenos);
    } else if (f.tipo === "ventilador") {
      const yMenos = top + Y_BORNE;
      const xDiodo = X_FINAL + W_FINAL / 2;
      caja("ventilador", X_CARGA, top, W_CAJA, H_SIMPLE, { mas: ["arr", W_CAJA / 2], menos: ["izq", Y_BORNE] });
      caja("diodo", X_FINAL, top, W_FINAL, H_SIMPLE, { catodo: ["arr", W_FINAL / 2, "der"], anodo: ["aba", W_FINAL / 2, "der"] });
      salida("ventilador", "mosfet_v", "ventilador", top, top, fin, yMenos);
      // El diodo, en antiparalelo: el cátodo al cable de +5 V del ventilador y el ánodo
      // al cable del drenador, rodeando el ventilador por debajo.
      cable("diodo.catodo", "ventilador.mas", [
        [xDiodo, top],
        [xDiodo, top - 12],
        [xMas, top - 12],
      ]);
      cable("diodo.anodo", "ventilador.menos", [
        [xDiodo, fin],
        [xDiodo, fin + 10],
        [X_CARGA - 14, fin + 10],
        [X_CARGA - 14, yMenos],
      ]);
    } else if (f.tipo === "sonda") {
      // Tres cables rectos del ESP32 a la sonda; la resistencia, encima, cuelga con un nudo
      // del de 3,3 V y otro del de datos (este cruza el de 3,3 V sin tocarlo).
      const yHilo = (k: number) => top + Y_SONDA + Y_BORNE + PASO_BORNE * k;
      const [xR1, xR2] = [X_MOSFET + 50, X_MOSFET + 110];
      caja("resistencia", X_MOSFET, top, W_CAJA, H_SIMPLE, { r1: ["aba", 50], r2: ["aba", 110, "der"] });
      caja("sonda", X_CARGA, top + Y_SONDA, W_CAJA, H_SONDA, {
        vdd: ["izq", Y_BORNE],
        dq: ["izq", Y_BORNE + PASO_BORNE],
        gnd: ["izq", Y_BORNE + 2 * PASO_BORNE],
      });
      (
        [
          ["v3_sustrato", "vdd"],
          ["sustrato", "dq"],
          ["gnd_sustrato", "gnd"],
        ] as const
      ).forEach(([borneEsp, borneSonda], k) => {
        bornesEsp[borneEsp] = ["der", yHilo(k) - Y_SENSORES];
        cable(
          `esp32.${borneEsp}`,
          `sonda.${borneSonda}`,
          [
            [X_SALIDA_ESP, yHilo(k)],
            [X_CARGA, yHilo(k)],
          ],
          [0, 0.75],
        );
      });
      cable(
        "esp32.v3_sustrato",
        "resistencia.r1",
        [
          [xR1, yHilo(0)],
          [xR1, top + H_SIMPLE],
        ],
        [0, 0.31],
      );
      cable(
        "esp32.sustrato",
        "resistencia.r2",
        [
          [xR2, yHilo(1)],
          [xR2, top + H_SIMPLE],
        ],
        [0, 0.54],
      );
    } else {
      caja("calentador", X_CARGA, top, W_CAJA, H_SIMPLE, { mas: ["arr", W_CAJA / 2], menos: ["izq", Y_BORNE] });
      salida("calentador", "mosfet_c", "calentador", top, top, fin, top + Y_BORNE);
    }
  });

  // Alimentación de las cargas, abajo: fuente → fusible → borna de +5 V, el condensador
  // entre las dos bornas y las masas de la fuente y del ESP32 a la borna de GND.
  const yLinea = yBornas + Y_BORNE;
  const yCondensador = yBornas + H_SIMPLE + 44;
  const yPistaFuente = yCondensador + 50 + 18;
  const yPistaEsp = yPistaFuente + 18;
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
  caja("esp32", X_ESP, Y_SENSORES, W_ESP, finFilas - Y_SENSORES, bornesEsp);

  // Nada de los datos puede quedarse sin dibujar.
  for (const c of e.componentes) if (!cajas.some((k) => k.id === c.id)) throw new Error(`Componente sin dibujar: ${c.id}`);
  for (const c of e.conexiones) {
    if (!cables.some((k) => k.conexion === c)) throw new Error(`Conexión sin dibujar: ${c.de} → ${c.a}`);
  }

  const yNotas = yPistaEsp + 36;
  return { cajas, cables, alto: yNotas + 2 * 18 + 28, yNotas };
}

const escapar = (texto: string) => texto.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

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

function dibujarCaja(k: Caja): string[] {
  const centro = k.x + k.w / 2;
  const lineas = [
    `<rect class="esq-caja" x="${k.x}" y="${k.y}" width="${k.w}" height="${k.h}" rx="6"/>`,
    `<text class="esq-nombre" x="${centro}" y="${k.y + 17}" text-anchor="middle">${escapar(k.nombre)}</text>`,
  ];
  if (k.detalle) {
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

/** Texto alternativo largo: todas las conexiones, en palabras. */
function descripcion(e: Esquema): string {
  const nombre = (extremo: string) => {
    const { componente, borne } = buscarBorne(e, extremo)!;
    return componente.tipo === "borna" ? componente.nombre : `${componente.nombre} (${borne.rotulo})`;
  };
  const conexiones = e.conexiones.map((c) => `${c.etiqueta}: de ${nombre(c.de)} a ${nombre(c.a)}`).join("; ");
  return `${datosVariante(e.variante).descripcion} ${AVISO_PROPUESTA} ${NOTA_SERIGRAFIA} Conexiones: ${conexiones}.`;
}

/** SVG autocontenido del esquema de conexión de una variante. */
export function esquemaSvg(variante: Variante): string {
  const e = esquema(variante);
  const { cajas, cables, alto, yNotas } = disponer(e);
  const titulo = `Esquema de conexión de una caja de setops: ${datosVariante(variante).titulo}`;
  const id = `esquema-${variante}`;
  const bornas = new Set(cajas.filter((k) => k.esBorna).map((k) => k.id));
  const enBorna = (extremo: string) => bornas.has(extremo.split(".")[0]);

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
  ].join("");

  const lineas: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ANCHO} ${alto}" width="${ANCHO}" height="${alto}" role="img" aria-labelledby="${id}-titulo ${id}-desc">`,
    `<title id="${id}-titulo">${escapar(titulo)}</title>`,
    `<desc id="${id}-desc">${escapar(descripcion(e))}</desc>`,
    `<style>${estilo}</style>`,
    `<rect class="esq-fondo" width="${ANCHO}" height="${alto}"/>`,
    `<g class="esq-texto">`,
    `<text class="esq-titulo" x="${MARGEN}" y="34">${escapar(`Esquema de conexión: ${datosVariante(variante).titulo}`)}</text>`,
  ];

  for (const c of cables) {
    const trazado = c.puntos.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
    lineas.push(`<path class="esq-cable esq-${c.conexion.cable}" d="${trazado}"/>`);
  }
  for (const { punto, cable } of nudos(cables)) {
    lineas.push(`<circle class="esq-nudo-${cable.conexion.cable}" cx="${punto.x}" cy="${punto.y}" r="4"/>`);
  }
  for (const k of cajas) lineas.push(...dibujarCaja(k));
  // Dónde entra cada cable en una borna de reparto (no tienen bornes rotulados).
  for (const c of cables) {
    const extremos: [string, Punto][] = [
      [c.conexion.de, c.puntos[0]],
      [c.conexion.a, c.puntos[c.puntos.length - 1]],
    ];
    for (const [extremo, p] of extremos) {
      if (enBorna(extremo)) lineas.push(`<circle class="esq-nudo-${c.conexion.cable}" cx="${p.x}" cy="${p.y}" r="3.5"/>`);
    }
  }
  for (const c of cables) {
    const { x, y } = centroRotulo(c);
    const ancho = Math.round(c.conexion.etiqueta.length * 6.2 + 9);
    lineas.push(
      `<rect class="esq-placa esq-${c.conexion.cable}" x="${x - ancho / 2}" y="${y - 7}" width="${ancho}" height="14" rx="3"/>`,
      `<text class="esq-codigo" x="${x}" y="${y + 3.5}" text-anchor="middle">${escapar(c.conexion.etiqueta)}</text>`,
    );
  }
  [AVISO_PROPUESTA, NOTA_SERIGRAFIA, NOTA_CRUCES].forEach((nota, i) => {
    lineas.push(`<text class="esq-nota" x="${MARGEN}" y="${yNotas + 18 * i}">${escapar(nota)}</text>`);
  });
  lineas.push(`</g>`, `</svg>`);
  return lineas.join("\n") + "\n";
}
