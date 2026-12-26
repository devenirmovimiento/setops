// El escenario «muchas cajas»: 30 estaciones como las de una instalación de verdad (una sala
// de incubación, dos de fructificación y un laboratorio), con varios cultivos por caja en
// fases distintas, unas cuantas con algo que atender, una caída y una en pausa. Sirve para
// ver y medir la web con muchas cajas (docs/interfaz/muchas-cajas.md); la demo pública sigue
// con sus dos cajas.
//
// Aquí solo está la definición, la misma para sus tres usos:
// - la siembra (`npm run sembrar -- --escenario muchas-cajas`, scripts/sembrar-muchas-cajas.ts)
//   da de alta las cajas con su histórico, sus cultivos, sus tareas y sus alertas;
// - el simulador (`npm run simulador -- --escenario muchas-cajas`) las levanta vivas, cada una
//   en su puerto y con lo que le pasa;
// - `npm run muchas-cajas` (scripts/muchas-cajas.ts) hace las dos cosas y arranca la web.
//
// Todo es determinista: los mismos nombres, puertos, semillas y cultivos en cada ejecución.

import { PAUSA_MAXIMA_S } from "../src/lib/api-estacion/pausa";
import type { Consignas, SensorId } from "../src/lib/api-estacion/tipos";
import { PERFILES_PREDEFINIDOS } from "../src/lib/perfiles";
import { RECETAS_PREDEFINIDAS } from "../src/lib/recetas";
import { arrancarSimulador, type EstacionSimulada, type OpcionesSimulador, type SimuladorEnMarcha } from "./estacion-simulada";

export const ESCENARIO_MUCHAS_CAJAS = "muchas-cajas";

/** Puerto de la primera caja con `npm run simulador` y `npm run muchas-cajas`; las demás, los siguientes. */
export const PUERTO_BASE_MUCHAS_CAJAS = 8101;

/**
 * Lo que le pasa a una caja:
 * - `sin-agua`: el depósito está vacío (con `sensorDeposito`, lo dice el flotador; sin él, los
 *   atomizadores acaban «sin efecto»);
 * - `fallo-co2` y `fallo-sht45`: ese sensor no responde;
 * - `puerta-abierta`: la humedad se va a la de fuera y sale de su consigna;
 * - `caida`: no responde (el simulador no la levanta);
 * - `pausa`: en pausa de mantenimiento;
 * - `fuera-de-servicio`: apagada a propósito, sin cultivos.
 */
export type EstadoCaja = "normal" | "sin-agua" | "fallo-co2" | "fallo-sht45" | "puerta-abierta" | "caida" | "pausa" | "fuera-de-servicio";

/** Las especies del escenario, con la receta de serie de cada una. */
export const ESPECIES_ESCENARIO = {
  girgola: { nombre: "Gírgola", especie: "Pleurotus ostreatus", receta: "predefinida:girgola", sustrato: "Paja de trigo pasteurizada", sustrato_g: 2000 },
  "girgola-rosa": { nombre: "Gírgola rosa", especie: "Pleurotus djamor", receta: "predefinida:girgola-rosa", sustrato: "Paja de trigo pasteurizada", sustrato_g: 1800 },
  "girgola-amarilla": { nombre: "Gírgola amarilla", especie: "Pleurotus citrinopileatus", receta: "predefinida:girgola-amarilla", sustrato: "Paja de trigo pasteurizada", sustrato_g: 1800 },
  cardo: { nombre: "Seta de cardo", especie: "Pleurotus eryngii", receta: "predefinida:cardo", sustrato: "Serrín de haya suplementado", sustrato_g: 2200 },
  shiitake: { nombre: "Shiitake", especie: "Lentinula edodes", receta: "predefinida:shiitake", sustrato: "Serrín de roble suplementado", sustrato_g: 2500 },
  melena: { nombre: "Melena de león", especie: "Hericium erinaceus", receta: "predefinida:melena", sustrato: "Serrín de haya suplementado", sustrato_g: 2000 },
  reishi: { nombre: "Reishi", especie: "Ganoderma lucidum", receta: "predefinida:reishi", sustrato: "Serrín de roble suplementado", sustrato_g: 2500 },
  chopo: { nombre: "Seta de chopo", especie: "Cyclocybe aegerita", receta: "predefinida:chopo", sustrato: "Serrín de chopo suplementado", sustrato_g: 2200 },
} as const;

export type EspecieEscenario = keyof typeof ESPECIES_ESCENARIO;

export interface CultivoEscenario {
  especie: EspecieEscenario;
  /** Días que lleva desde la inoculación: con la receta, deciden en qué fase está. */
  dias: number;
}

export interface CajaEscenario {
  nombre: string;
  /** La sala en la que está. */
  sala: string;
  /**
   * Su zona en la web (src/lib/zonas.ts): la sala, o `null` si aún no se le ha puesto (la caja
   * recién montada), que también hay que ver cómo queda.
   */
  zona: string | null;
  estado: EstadoCaja;
  conCalentador: boolean;
  /** Lleva flotador en el depósito. */
  sensorDeposito: boolean;
  /** Le toca rellenar el depósito: el aviso de mantenimiento vencido. */
  depositoPorRellenar: boolean;
  cultivos: CultivoEscenario[];
}

type Fila = [nombre: string, estado: EstadoCaja, cultivos: [EspecieEscenario, number][], extras?: { flotador?: true; rellenar?: true; sinZona?: true }];

const SALAS: { sala: string; conCalentador: (i: number) => boolean; cajas: Fila[] }[] = [
  {
    sala: "Sala de incubación",
    conCalentador: () => true,
    cajas: [
      ["incubacion-01", "normal", [["girgola", 3], ["girgola", 5], ["cardo", 9]]],
      ["incubacion-02", "normal", [["shiitake", 12], ["shiitake", 30]]],
      ["incubacion-03", "fallo-co2", [["melena", 6], ["reishi", 15]]],
      ["incubacion-04", "normal", [["shiitake", 45], ["chopo", 20]], { rellenar: true }],
      ["incubacion-05", "normal", [["girgola", 1], ["girgola-rosa", 4]]],
      ["incubacion-06", "pausa", [["girgola", 8], ["girgola-amarilla", 10]]],
      ["incubacion-07", "normal", [["melena", 18], ["cardo", 2]]],
      ["incubacion-08", "normal", [["chopo", 11], ["shiitake", 52], ["reishi", 7]]],
    ],
  },
  {
    sala: "Fructificación A (gírgolas)",
    conCalentador: () => false,
    cajas: [
      ["fruct-a-01", "normal", [["girgola", 18], ["girgola", 25]]],
      ["fruct-a-02", "normal", [["girgola", 21], ["girgola-rosa", 16]], { rellenar: true }],
      ["fruct-a-03", "sin-agua", [["girgola", 30], ["girgola", 16]]],
      ["fruct-a-04", "normal", [["girgola-amarilla", 19], ["girgola", 22], ["girgola", 36]]],
      ["fruct-a-05", "normal", [["girgola", 27], ["cardo", 24]]],
      ["fruct-a-06", "caida", [["girgola", 20], ["girgola", 33]]],
      ["fruct-a-07", "normal", [["girgola-rosa", 15], ["girgola-rosa", 23]]],
      ["fruct-a-08", "puerta-abierta", [["girgola", 17], ["girgola", 40]]],
      ["fruct-a-09", "normal", [["girgola", 29], ["girgola-amarilla", 14]]],
      ["fruct-a-10", "normal", [["cardo", 31], ["girgola", 19]]],
    ],
  },
  {
    sala: "Fructificación B (shiitake y melena)",
    conCalentador: (i) => i % 2 === 0,
    cajas: [
      ["fruct-b-01", "normal", [["shiitake", 70], ["shiitake", 85]]],
      ["fruct-b-02", "normal", [["melena", 26], ["melena", 33]]],
      ["fruct-b-03", "normal", [["shiitake", 64], ["melena", 29], ["chopo", 35]]],
      ["fruct-b-04", "sin-agua", [["reishi", 40], ["reishi", 55]], { flotador: true }],
      ["fruct-b-05", "normal", [["shiitake", 90], ["chopo", 41]], { rellenar: true }],
      ["fruct-b-06", "normal", [["melena", 24], ["shiitake", 75]]],
      ["fruct-b-07", "fallo-sht45", [["melena", 37], ["cardo", 28]]],
      ["fruct-b-08", "normal", [["shiitake", 68], ["reishi", 30]]],
    ],
  },
  {
    sala: "Laboratorio",
    conCalentador: () => true,
    cajas: [
      ["lab-01", "normal", [["girgola", 6], ["melena", 9]]],
      ["lab-02", "fuera-de-servicio", []],
      ["lab-03", "normal", [["chopo", 3]]],
      ["lab-04", "normal", [], { sinZona: true }],
    ],
  },
];

/** Las 30 cajas del escenario, en el orden en que se dan de alta y se levantan. */
export const CAJAS_MUCHAS_CAJAS: readonly CajaEscenario[] = SALAS.flatMap(({ sala, conCalentador, cajas }) =>
  cajas.map(([nombre, estado, cultivos, extras], i) => ({
    nombre,
    sala,
    zona: extras?.sinZona ? null : sala,
    estado,
    conCalentador: conCalentador(i),
    sensorDeposito: extras?.flotador === true,
    depositoPorRellenar: extras?.rellenar === true,
    cultivos: cultivos.map(([especie, dias]) => ({ especie, dias })),
  })),
);

/** Las zonas del escenario, en su orden: una por sala. */
export const ZONAS_MUCHAS_CAJAS: readonly string[] = SALAS.map((s) => s.sala);

/** Una frase con lo que trae el escenario, para la ayuda de la siembra y del simulador. */
export const DESCRIPCION_MUCHAS_CAJAS =
  `${CAJAS_MUCHAS_CAJAS.length} cajas en cuatro salas, con ${CAJAS_MUCHAS_CAJAS.reduce((n, c) => n + c.cultivos.length, 0)} cultivos en fases distintas, ` +
  "seis con una alerta (una caída), tres con el depósito por rellenar, una en pausa y una fuera de servicio";

/** La dirección de cada caja con el simulador en `puertoBase`. */
export function direccionesMuchasCajas(puertoBase: number = PUERTO_BASE_MUCHAS_CAJAS): Record<string, string> {
  return Object.fromEntries(CAJAS_MUCHAS_CAJAS.map((c, i) => [c.nombre, `127.0.0.1:${puertoBase + i}`]));
}

/** El sensor que le falla a la caja, si su estado es un fallo de sensor. */
export function sensorQueFalla(caja: CajaEscenario): SensorId | null {
  return caja.estado === "fallo-co2" ? "scd40" : caja.estado === "fallo-sht45" ? "sht45" : null;
}

/**
 * Las opciones del simulador de una caja. `desdeElArranque` (la caja viva) le pone ya el
 * sensor que le falla; la siembra lo deja sano y lo hace fallar a mitad del histórico.
 */
export function opcionesSimuladorMuchasCajas(caja: CajaEscenario, desdeElArranque = true): OpcionesSimulador {
  const falla = sensorQueFalla(caja);
  return {
    nombre: caja.nombre,
    conCalentador: caja.conCalentador,
    semilla: 101 + CAJAS_MUCHAS_CAJAS.indexOf(caja),
    ambiente: "ciclo",
    sensorDeposito: caja.sensorDeposito,
    sinAgua: caja.estado === "sin-agua",
    fueraDeServicio: caja.estado === "fuera-de-servicio",
    ...(desdeElArranque && falla ? { fallos: [falla] } : {}),
  };
}

/** El cultivo que manda en la caja: el más antiguo de los que tiene, como en la web. */
export function cultivoQueManda(caja: CajaEscenario): CultivoEscenario | null {
  return caja.cultivos.reduce<CultivoEscenario | null>((manda, c) => (manda === null || c.dias > manda.dias ? c : manda), null);
}

/** El perfil de la fase en que está un cultivo: el de la fase de su receta que le toca por días. */
export function perfilDeCultivo(cultivo: CultivoEscenario): string {
  const receta = RECETAS_PREDEFINIDAS.find((r) => r.id === ESPECIES_ESCENARIO[cultivo.especie].receta);
  if (!receta) throw new Error(`No existe la receta de «${cultivo.especie}»`);
  let pasados = 0;
  for (const fase of receta.fases) {
    if (fase.dias === null || cultivo.dias < pasados + fase.dias) return fase.perfil;
    pasados += fase.dias;
  }
  return receta.fases.at(-1)!.perfil;
}

/** Días que pasa un cultivo antes de su última fase (la fructificación), según su receta. */
export function diasDeIncubacion(cultivo: CultivoEscenario): number {
  const receta = RECETAS_PREDEFINIDAS.find((r) => r.id === ESPECIES_ESCENARIO[cultivo.especie].receta);
  return (receta?.fases ?? []).slice(0, -1).reduce((n, f) => n + (f.dias ?? 0), 0);
}

/**
 * Las consignas de la caja: las de fábrica (`base`) con las del perfil de la fase del cultivo
 * que manda, como las habría dejado el planificador de la web. Sin cultivos, las de fábrica.
 */
export function consignasDeCaja(caja: CajaEscenario, base: Consignas): Consignas {
  const manda = cultivoQueManda(caja);
  if (!manda) return base;
  const perfil = PERFILES_PREDEFINIDOS.find((p) => p.id === perfilDeCultivo(manda));
  if (!perfil) throw new Error(`No existe el perfil de «${manda.especie}»`);
  return { ...base, ...structuredClone(perfil.consignas) };
}

/** Deja la estación como está la caja ahora: sus consignas, la puerta abierta y la pausa. */
export function ponerEnEstado(estacion: EstacionSimulada, caja: CajaEscenario): void {
  estacion.aplicarConsignas(consignasDeCaja(caja, estacion.consignas));
  if (caja.estado === "puerta-abierta") estacion.puertaAbierta = true;
  if (caja.estado === "pausa") estacion.pausar(PAUSA_MAXIMA_S);
}

/** Segundos de historia con los que arranca una caja cuyo fallo tarda en dar la cara. */
const CALENTAMIENTO_FALLO_S = 2_700;

/** Cada cuánto se alarga la pausa de la caja en pausa: dura media hora como mucho, como en el firmware. */
const REPETIR_PAUSA_MS = 5 * 60_000;

export interface MuchasCajasEnMarcha {
  /** Las cajas que responden, en el orden del escenario (la caída no está). */
  simuladores: { caja: CajaEscenario; sim: SimuladorEnMarcha }[];
  /** La dirección de las 30, también la de la caída (un puerto en el que no escucha nadie). */
  direcciones: Record<string, string>;
  parar: () => Promise<void>;
}

/**
 * Levanta las cajas del escenario en 127.0.0.1, cada una como está (`ponerEnEstado`), menos la
 * caída. Con `puertoBase`, en puertos seguidos; con 0, en puertos libres (la caída se queda con
 * el 9, en el que no escucha nadie). Sin persistencia: cada arranque empieza igual.
 */
export async function arrancarMuchasCajas(
  opciones: {
    puertoBase?: number;
    velocidad?: number;
    /** Sin el tic de cada segundo ni ruido en las medidas (las capturas de `npm run test:visual`). */
    congeladas?: boolean;
    registro?: (caja: string, mensaje: string) => void;
  } = {},
): Promise<MuchasCajasEnMarcha> {
  const puertoBase = opciones.puertoBase ?? PUERTO_BASE_MUCHAS_CAJAS;
  const simuladores: MuchasCajasEnMarcha["simuladores"] = [];
  const direcciones: Record<string, string> = {};
  const pausas: ReturnType<typeof setInterval>[] = [];
  const parar = async () => {
    for (const p of pausas) clearInterval(p);
    await Promise.all(simuladores.map(({ sim }) => sim.parar()));
  };
  try {
    for (const [i, caja] of CAJAS_MUCHAS_CAJAS.entries()) {
      if (caja.estado === "caida") {
        direcciones[caja.nombre] = `127.0.0.1:${puertoBase === 0 ? 9 : puertoBase + i}`;
        continue;
      }
      const sim = await arrancarSimulador({
        ...opcionesSimuladorMuchasCajas(caja),
        host: "127.0.0.1",
        puerto: puertoBase === 0 ? 0 : puertoBase + i,
        velocidad: opciones.velocidad ?? 1,
        ...(opciones.congeladas ? { reloj: false, aleatorio: () => 0.5 } : {}),
        // Como las pruebas de extremo a extremo: a los 180 s la caja ya está regulando. La que
        // no tiene agua necesita más: sus atomizadores tardan media hora larga en dar «sin efecto».
        calentamiento_s: caja.estado === "sin-agua" ? CALENTAMIENTO_FALLO_S : 180,
        registro: opciones.registro ? (mensaje) => opciones.registro!(caja.nombre, mensaje) : undefined,
      });
      simuladores.push({ caja, sim });
      direcciones[caja.nombre] = `127.0.0.1:${sim.puerto}`;
      ponerEnEstado(sim.estacion, caja);
      // Con la puerta abierta desde hace un rato: la humedad ya se ha ido y los atomizadores no pueden con ella.
      if (caja.estado === "puerta-abierta") for (let s = 0; s < CALENTAMIENTO_FALLO_S; s++) sim.estacion.paso(1);
      if (caja.estado === "pausa") {
        const repetir = setInterval(() => sim.estacion.pausar(PAUSA_MAXIMA_S), REPETIR_PAUSA_MS);
        repetir.unref();
        pausas.push(repetir);
      }
    }
  } catch (e) {
    await parar();
    throw e;
  }
  return { simuladores, direcciones, parar };
}
