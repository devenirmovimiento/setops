// Recetas de cultivo: un grafo de fases. Cada fase (nodo) tiene un nombre, un perfil
// (src/lib/perfiles.ts) y una duración orientativa en días (o ninguna); las transiciones
// dicen cómo se sale de cada una:
// - por días: al acabar los días de la fase de origen (lo de siempre);
// - a mano: el cultivo espera en la fase hasta que alguien lo pasa;
// - por hito: al anotar en el diario algo concreto (una cosecha, o una anotación de un tipo
//   o con una marca en el texto, p. ej. «primordios»).
// Una fase puede tener varias salidas (una rama: tras una cosecha, «otra oleada» o
// «terminar»), que se prueban por orden, y una transición puede volver a una fase anterior
// (un bucle de oleadas), con un máximo de vueltas opcional: solo se sigue si la fase destino
// lleva menos vueltas que eso. Las predefinidas están aquí; las propias, en las tablas
// `recetas`, `receta_fases` y `receta_transiciones`.
//
// Una receta sin ramas es una lista: cada fase con duración pasa a la siguiente por días
// (`transicionesLineales`). Así eran todas antes de las ramas, y así se siguen comportando.
//
// Al empezar un cultivo con una receta se programan sus cambios de fase
// (src/lib/programaciones.ts): la fase en la que cae «ahora» para ya y, mientras el camino
// vaya por días, las siguientes para las 09:00 (hora de la zona) del día en que les toca. Lo
// que depende de un hito o de una persona no se puede programar: se resuelve cuando ocurre
// (src/lib/transiciones.ts). Aquí no se habla con la estación: el planificador aplica y
// reintenta los cambios como cualquier otro programado, y tampoco se tocan los tiempos
// máximos. Cerrar el cultivo cancela lo que quede pendiente.
//
// La receta se copia al cultivo al empezarlo (su nombre en `cultivos.receta` y cada fase
// en su programación): editarla o borrarla después no cambia los cambios ya programados.
//
// Cada fase puede llevar tareas plantilla (`FaseReceta.tareas`): al entrar el cultivo en la
// fase se crean sus tareas (src/lib/tareas-receta.ts). Esas sí se leen de la receta al
// entrar en cada fase: una plantilla editada vale para las fases que aún no han empezado.

import type { DatabaseSync } from "node:sqlite";
import { crearCultivo, diasTranscurridos, type Cultivo, type DatosCultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { listarPerfiles } from "./perfiles";
import { listarProgramaciones, programar, type Programacion } from "./programaciones";
import { crearTareasDeFase } from "./tareas-receta";
import { LONGITUD_TAREA, TIPOS_TAREA, esTipoTarea, type TipoTarea } from "./tareas-formato";
import { instanteLocal, partesLocales } from "./zona-horaria";

/**
 * Una tarea que se crea sola al entrar un cultivo en la fase (src/lib/tareas-receta.ts),
 * ligada al cultivo, `dia` días después del inicio de la fase (0 = el mismo día).
 */
export interface PlantillaTarea {
  titulo: string;
  tipo: TipoTarea;
  dia: number;
  /** Cada cuántos días se repite mientras dure la fase; `null` si no se repite. */
  repetir_dias: number | null;
}

export interface FaseReceta {
  nombre: string;
  /** Id del perfil: `predefinido:<clave>` o `propio:<id>`. */
  perfil: string;
  /**
   * Días que dura. Con una salida por días, cuándo se pasa; sin ella, orientativo. `null` =
   * sin duración: hasta que salga por un hito o a mano, o hasta que se cierre el cultivo.
   */
  dias: number | null;
  /** Tareas que se crean al entrar en la fase; sin ellas (o vacía), ninguna. */
  tareas?: PlantillaTarea[];
}

export type CondicionTransicion = "dias" | "manual" | "hito";
/** Tipos de anotación del diario que pueden ser un hito (los cambios de fase no). */
export type TipoHito = "cosecha" | "nota" | "incidencia";
export const TIPOS_HITO: TipoHito[] = ["cosecha", "nota", "incidencia"];

/** Qué anotación hace pasar de fase: de un tipo, con una marca en el texto, o las dos cosas. */
export interface Hito {
  tipo: TipoHito | null;
  /** Texto que tiene que contener la anotación (sin distinguir mayúsculas ni tildes). */
  marca: string | null;
}

/** Una salida de una fase hacia otra (o hacia una anterior, en un bucle). */
export interface TransicionReceta {
  /** Posición de la fase de origen y de la de destino, desde 0. */
  desde: number;
  a: number;
  condicion: CondicionTransicion;
  /** Solo en las de hito. */
  hito: Hito | null;
  /** Se sigue solo si la fase destino lleva menos vueltas que esto; `null` = sin límite. */
  max_vueltas: number | null;
  /** Nombre de la rama («Otra oleada», «Terminar»); vacío si no tiene. */
  nombre: string;
}

export interface Receta {
  /** `predefinida:<clave>` o `propia:<id>`. */
  id: string;
  nombre: string;
  descripcion: string;
  propia: boolean;
  fases: FaseReceta[];
  /** Salidas de cada fase, por orden de prioridad dentro de cada una. */
  transiciones: TransicionReceta[];
}

export const DIAS_FASE = { min: 1, max: 120 } as const;
export const MAXIMO_FASES = 6;
export const LONGITUD_MAXIMA_RECETA = { nombre: 60, descripcion: 300, fase: 40 } as const;
/** Tareas plantilla por fase, como mucho. */
export const MAXIMO_TAREAS_FASE = 5;
/** Repetición de una tarea plantilla, en días (la misma que la de una tarea, src/lib/tareas.ts). */
export const REPETIR_TAREA = { min: 1, max: 365 } as const;
/** Hora de reloj (en la zona de la web) a la que se programan los cambios de fase de una receta. */
export const HORA_CAMBIO_DE_FASE = 9;
/** Salidas por fase, como mucho. */
export const MAXIMO_SALIDAS = 4;
/** Límite de vueltas de una transición. */
export const VUELTAS = { min: 1, max: 20 } as const;
/** Largo máximo de la marca de un hito y del nombre de una rama. */
export const LONGITUD_TRANSICION = { marca: 40, nombre: 40 } as const;

/**
 * Las transiciones de una receta sin ramas: cada fase con duración pasa por días a la
 * siguiente. Es lo que eran todas las recetas antes de las ramas.
 */
export function transicionesLineales(fases: Pick<FaseReceta, "dias">[]): TransicionReceta[] {
  return fases.flatMap((f, i) =>
    f.dias !== null && i + 1 < fases.length
      ? [{ desde: i, a: i + 1, condicion: "dias" as const, hito: null, max_vueltas: null, nombre: "" }]
      : [],
  );
}

/** Si la receta es una lista sin ramas (sus transiciones son las lineales). */
export function esLineal(receta: Pick<Receta, "fases" | "transiciones">): boolean {
  return JSON.stringify(receta.transiciones) === JSON.stringify(transicionesLineales(receta.fases));
}

/** Una receta predefinida lineal, con sus transiciones calculadas. */
function lineal(r: Omit<Receta, "transiciones">): Receta {
  return { ...r, transiciones: transicionesLineales(r.fases) };
}

/** Salidas de una fase, por orden de prioridad. */
export function salidasDe(receta: Pick<Receta, "transiciones">, nodo: number): TransicionReceta[] {
  return receta.transiciones.filter((t) => t.desde === nodo);
}

/** «Fructificación» o, a partir de la segunda vez, «Fructificación, 2.ª vuelta». */
export function etiquetaFase(nombre: string, vuelta: number | null | undefined): string {
  return vuelta && vuelta > 1 ? `${nombre}, ${vuelta}.ª vuelta` : nombre;
}

const ARTICULO_HITO: Record<TipoHito, string> = { cosecha: "una cosecha", nota: "una nota", incidencia: "una incidencia" };

/** «al anotar una cosecha», «al anotar «primordios»», «al anotar una nota con «primordios»». */
export function textoHito(h: Hito): string {
  if (h.tipo && h.marca) return `al anotar ${ARTICULO_HITO[h.tipo]} con «${h.marca}»`;
  if (h.marca) return `al anotar «${h.marca}»`;
  return `al anotar ${ARTICULO_HITO[h.tipo ?? "nota"]}`;
}

/** Cuándo se sigue una transición: «a los 7 días», «a mano», «al anotar una cosecha». */
export function textoCondicion(t: TransicionReceta, fases: Pick<FaseReceta, "dias">[]): string {
  if (t.condicion === "manual") return "a mano";
  if (t.condicion === "hito") return t.hito ? textoHito(t.hito) : "al anotar un hito";
  const dias = fases[t.desde]?.dias ?? null;
  return dias === null ? "por días" : `a los ${dias} ${dias === 1 ? "día" : "días"}`;
}

/**
 * Hasta cuándo dura una fase sin duración: «hasta la cosecha» si sale al anotar una,
 * «hasta anotar «primordios»», «hasta pasarla a mano» o, sin salidas, «hasta el cierre».
 */
export function hastaCuando(receta: Pick<Receta, "transiciones">, nodo: number): string {
  const salidas = salidasDe(receta, nodo).filter((t) => t.condicion !== "dias");
  if (salidas.length === 0) return "hasta el cierre";
  const textos = salidas.map((t) =>
    t.condicion === "manual"
      ? "hasta pasarla a mano"
      : t.hito?.tipo === "cosecha" && !t.hito.marca
        ? "hasta la cosecha"
        : `hasta ${textoHito(t.hito ?? { tipo: null, marca: null }).replace(/^al /, "")}`,
  );
  return textos.filter((x, i) => textos.indexOf(x) === i).join(" o ");
}

/** Si alguna transición vuelve a una fase anterior (o a la misma): oleadas. */
export function tieneBucles(receta: Pick<Receta, "transiciones">): boolean {
  return receta.transiciones.some((t) => t.a <= t.desde);
}

// Tareas de las recetas predefinidas: lo que suele hacerse en cada fase. Se pueden borrar o
// posponer en cada cultivo; para otras, una receta propia.
const REVISAR_CONTAMINACION: PlantillaTarea[] = [
  { titulo: "Revisar si hay contaminación", tipo: "cultivo", dia: 3, repetir_dias: null },
  { titulo: "Revisar si hay contaminación", tipo: "cultivo", dia: 7, repetir_dias: null },
];
/** En las incubaciones de tres semanas o más, una mirada semanal a cómo va colonizando. */
const REVISION_LARGA: PlantillaTarea[] = [
  { titulo: "Revisar cómo va la colonización", tipo: "cultivo", dia: 14, repetir_dias: 7 },
];
const FRUCTIFICACION_BOLSA: PlantillaTarea[] = [
  { titulo: "Abrir la bolsa", tipo: "cultivo", dia: 0, repetir_dias: null },
  { titulo: "Revisar si salen primordios", tipo: "cultivo", dia: 4, repetir_dias: null },
];
const FRUCTIFICACION_BLOQUE: PlantillaTarea[] = [
  { titulo: "Sacar el bloque de la bolsa y darle un remojo", tipo: "cultivo", dia: 0, repetir_dias: null },
  { titulo: "Revisar si salen primordios", tipo: "cultivo", dia: 5, repetir_dias: null },
];

/**
 * Duraciones de partida de la bibliografía de cultivo (Stamets, *Growing Gourmet and
 * Medicinal Mushrooms*): lo que tarda el micelio en colonizar depende de la cepa, del
 * sustrato y de la temperatura, así que son un punto de partida. Para otros tiempos,
 * una receta propia.
 */
export const RECETAS_PREDEFINIDAS: Receta[] = [
  lineal({
    id: "predefinida:girgola",
    nombre: "Gírgola",
    descripcion: "Pleurotus en paja o serrín: dos semanas de colonización y a fructificar.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:melena",
    nombre: "Melena de león",
    descripcion: "Hericium en serrín enriquecido: unas tres semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 21, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:melena", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:shiitake",
    nombre: "Shiitake",
    descripcion: "Lentinula en bloque de serrín: colonización larga, con el pardeado incluido.",
    propia: false,
    fases: [
      { nombre: "Incubación y pardeado", perfil: "predefinido:incubacion", dias: 60, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:shiitake", dias: null, tareas: FRUCTIFICACION_BLOQUE },
    ],
  }),
  // Una por cada especie del catálogo (src/lib/especies.ts) que no tenía la suya.
  lineal({
    id: "predefinida:girgola-verano",
    nombre: "Gírgola de verano",
    descripcion: "Pleurotus pulmonarius en paja o serrín: coloniza deprisa con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola-verano", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:cardo",
    nombre: "Seta de cardo",
    descripcion: "Pleurotus eryngii en serrín enriquecido: unas dos semanas y media de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 16, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:cardo", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:girgola-rosa",
    nombre: "Gírgola rosa",
    descripcion: "Pleurotus djamor en paja: colonización rápida con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola-rosa", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:girgola-amarilla",
    nombre: "Gírgola amarilla",
    descripcion: "Pleurotus citrinopileatus en paja o serrín: unas dos semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola-amarilla", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:reishi",
    nombre: "Reishi",
    descripcion: "Ganoderma en serrín enriquecido: unas tres semanas de colonización y una fructificación lenta.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 21, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:reishi", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:chopo",
    nombre: "Seta de chopo",
    descripcion: "Cyclocybe aegerita en serrín enriquecido: colonización algo lenta, unas cuatro semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 28, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:chopo", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  // Con ramas y bucle: tras cada cosecha, un reposo y otra oleada, hasta tres; después de la
  // tercera (o cuando se decida a mano), el bloque se da por agotado.
  {
    id: "predefinida:girgola-oleadas",
    nombre: "Gírgola por oleadas",
    descripcion:
      "Pleurotus en bloque: tras cada cosecha, una semana de reposo y otra oleada, hasta tres. Se puede terminar antes a mano.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null, tareas: FRUCTIFICACION_BOLSA },
      {
        nombre: "Reposo",
        perfil: "predefinido:incubacion",
        dias: 7,
        tareas: [{ titulo: "Rehidratar el bloque si ha perdido peso", tipo: "cultivo", dia: 0, repetir_dias: null }],
      },
      {
        nombre: "Bloque agotado",
        perfil: "predefinido:incubacion",
        dias: null,
        tareas: [{ titulo: "Retirar el bloque y cerrar el cultivo", tipo: "cultivo", dia: 0, repetir_dias: null }],
      },
    ],
    transiciones: [
      { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
      // Tres oleadas: el reposo, como mucho dos veces; agotadas, la cosecha lleva al final.
      { desde: 1, a: 2, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: 2, nombre: "Otra oleada" },
      { desde: 1, a: 3, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: null, nombre: "Terminar" },
      { desde: 1, a: 3, condicion: "manual", hito: null, max_vueltas: null, nombre: "Terminar ya" },
      { desde: 2, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "Otra oleada" },
    ],
  },
];

export class RecetaInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "RecetaInvalida";
  }
}

export interface DatosReceta {
  nombre: string;
  descripcion?: string;
  fases: { nombre: string; perfil: string; dias: number | null; tareas?: PlantillaTarea[] }[];
  /** Sin ellas, la receta es una lista: cada fase pasa por días a la siguiente. */
  transiciones?: TransicionReceta[];
}

const unaLinea = (v: string | undefined) => (v ?? "").trim().replace(/\s+/g, " ");

/**
 * Valida una receta: nombre, de 1 a `MAXIMO_FASES` fases, cada una con nombre, un perfil
 * que exista y, si la lleva, una duración entera de 1 a 120 días; y sus transiciones
 * (`validarTransiciones`). Sin transiciones es una lista y solo la última fase puede ir sin
 * duración. Lanza `RecetaInvalida` con un mensaje para la persona.
 */
export function validarReceta(datos: DatosReceta, db: DatabaseSync = dbCompartida()): Required<DatosReceta> {
  const nombre = unaLinea(datos.nombre);
  if (!nombre) throw new RecetaInvalida("Pon un nombre a la receta.");
  if (nombre.length > LONGITUD_MAXIMA_RECETA.nombre) {
    throw new RecetaInvalida(`El nombre de la receta no puede pasar de ${LONGITUD_MAXIMA_RECETA.nombre} caracteres.`);
  }
  const descripcion = unaLinea(datos.descripcion);
  if (descripcion.length > LONGITUD_MAXIMA_RECETA.descripcion) {
    throw new RecetaInvalida(`La descripción no puede pasar de ${LONGITUD_MAXIMA_RECETA.descripcion} caracteres.`);
  }
  if (!Array.isArray(datos.fases) || datos.fases.length === 0) {
    throw new RecetaInvalida("La receta necesita al menos una fase.");
  }
  if (datos.fases.length > MAXIMO_FASES) {
    throw new RecetaInvalida(`Una receta tiene como mucho ${MAXIMO_FASES} fases.`);
  }
  const conRamas = datos.transiciones !== undefined;
  const perfiles = new Set(listarPerfiles(db).map((p) => p.id));
  const fases = datos.fases.map((f, i) => {
    const n = i + 1;
    const nombreFase = unaLinea(f.nombre);
    if (!nombreFase) throw new RecetaInvalida(`Pon un nombre a la fase ${n}.`);
    if (nombreFase.length > LONGITUD_MAXIMA_RECETA.fase) {
      throw new RecetaInvalida(`El nombre de la fase ${n} no puede pasar de ${LONGITUD_MAXIMA_RECETA.fase} caracteres.`);
    }
    if (typeof f.perfil !== "string" || !perfiles.has(f.perfil)) {
      throw new RecetaInvalida(`El perfil de la fase ${n} («${nombreFase}») no existe: elige uno de la lista.`);
    }
    const ultima = i === datos.fases.length - 1;
    if (f.dias === null || f.dias === undefined) {
      if (!ultima && !conRamas) {
        throw new RecetaInvalida(`Falta la duración de la fase ${n} («${nombreFase}»): solo la última puede no tenerla.`);
      }
      return { nombre: nombreFase, perfil: f.perfil, dias: null, tareas: validarPlantillas(f.tareas, null, n, nombreFase) };
    }
    if (!Number.isInteger(f.dias) || f.dias < DIAS_FASE.min || f.dias > DIAS_FASE.max) {
      throw new RecetaInvalida(
        `La duración de la fase ${n} («${nombreFase}») tiene que ser un número entero de ${DIAS_FASE.min} a ${DIAS_FASE.max} días.`,
      );
    }
    return { nombre: nombreFase, perfil: f.perfil, dias: f.dias, tareas: validarPlantillas(f.tareas, f.dias, n, nombreFase) };
  });
  const transiciones = conRamas ? validarTransiciones(datos.transiciones!, fases) : transicionesLineales(fases);
  return { nombre, descripcion, fases, transiciones };
}

/**
 * Valida las transiciones de una receta: como mucho `MAXIMO_SALIDAS` por fase; cada una
 * entre dos fases que existan y distintas; las de días, desde una fase con duración; las de
 * hito, con un tipo de anotación (cosecha, nota o incidencia), una marca o las dos; un límite
 * de vueltas entero de 1 a 20 si lo lleva; sin repetir la misma salida; y todas las fases
 * alcanzables desde la primera. Devuelve las transiciones limpias, por fase de origen y en
 * el orden en que venían dentro de cada una.
 */
export function validarTransiciones(
  transiciones: TransicionReceta[],
  fases: Pick<FaseReceta, "nombre" | "dias">[],
): TransicionReceta[] {
  if (!Array.isArray(transiciones)) throw new RecetaInvalida("Las transiciones de la receta no valen.");
  const nombre = (i: number) => `la fase ${i + 1} («${fases[i].nombre}»)`;
  const vistas = new Set<string>();
  const limpias = transiciones.map((t, k) => {
    const cual = `la transición ${k + 1}`;
    const valido = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < fases.length;
    if (!valido(t?.desde) || !valido(t?.a)) throw new RecetaInvalida(`${mayuscula(cual)} une fases que no son de la receta.`);
    if (t.desde === t.a) throw new RecetaInvalida(`${mayuscula(cual)} sale y llega a ${nombre(t.desde)}: tiene que ir a otra fase.`);
    if (t.condicion !== "dias" && t.condicion !== "manual" && t.condicion !== "hito") {
      throw new RecetaInvalida(`${mayuscula(cual)} tiene que pasar por días, a mano o al anotar un hito.`);
    }
    if (t.condicion === "dias" && fases[t.desde].dias === null) {
      throw new RecetaInvalida(`${mayuscula(nombre(t.desde))} sale por días pero no tiene duración: pónsela o cambia la salida.`);
    }
    let hito: Hito | null = null;
    if (t.condicion === "hito") {
      const tipo = t.hito?.tipo ?? null;
      if (tipo !== null && !TIPOS_HITO.includes(tipo)) {
        throw new RecetaInvalida(`El hito de ${cual} tiene que ser una cosecha, una nota o una incidencia.`);
      }
      const marca = unaLinea(t.hito?.marca ?? "") || null;
      if (marca !== null && marca.length > LONGITUD_TRANSICION.marca) {
        throw new RecetaInvalida(`La marca del hito de ${cual} no puede pasar de ${LONGITUD_TRANSICION.marca} caracteres.`);
      }
      if (tipo === null && marca === null) {
        throw new RecetaInvalida(`Di qué hay que anotar para seguir ${cual}: un tipo de anotación, una palabra o las dos cosas.`);
      }
      hito = { tipo, marca };
    }
    const max = t.max_vueltas ?? null;
    if (max !== null && (!Number.isInteger(max) || max < VUELTAS.min || max > VUELTAS.max)) {
      throw new RecetaInvalida(`El límite de vueltas de ${cual} tiene que ser un número entero de ${VUELTAS.min} a ${VUELTAS.max}.`);
    }
    const rama = unaLinea(t.nombre);
    if (rama.length > LONGITUD_TRANSICION.nombre) {
      throw new RecetaInvalida(`El nombre de ${cual} no puede pasar de ${LONGITUD_TRANSICION.nombre} caracteres.`);
    }
    const limpia: TransicionReceta = { desde: t.desde, a: t.a, condicion: t.condicion, hito, max_vueltas: max, nombre: rama };
    const clave = JSON.stringify([limpia.desde, limpia.a, limpia.condicion, limpia.hito]);
    if (vistas.has(clave)) throw new RecetaInvalida(`${mayuscula(cual)} repite otra salida de ${nombre(t.desde)}.`);
    vistas.add(clave);
    return limpia;
  });
  for (let i = 0; i < fases.length; i++) {
    if (limpias.filter((t) => t.desde === i).length > MAXIMO_SALIDAS) {
      throw new RecetaInvalida(`${mayuscula(nombre(i))} tiene como mucho ${MAXIMO_SALIDAS} salidas.`);
    }
  }
  // Todas las fases se alcanzan desde la primera.
  const alcanzadas = new Set([0]);
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const t of limpias) {
      if (alcanzadas.has(t.desde) && !alcanzadas.has(t.a)) {
        alcanzadas.add(t.a);
        cambio = true;
      }
    }
  }
  const suelta = fases.findIndex((_, i) => !alcanzadas.has(i));
  if (suelta >= 0) throw new RecetaInvalida(`No se llega a ${nombre(suelta)} desde la primera fase: dale una entrada.`);
  // Estable: por fase de origen, y dentro de cada una, en el orden dado (es su prioridad).
  return limpias.map((t, k) => ({ t, k })).sort((x, y) => x.t.desde - y.t.desde || x.k - y.k).map((x) => x.t);
}

const mayuscula = (v: string) => `${v[0].toUpperCase()}${v.slice(1)}`;

/**
 * Valida las tareas plantilla de una fase: como mucho `MAXIMO_TAREAS_FASE`, cada una con
 * título, un tipo de tarea, un día entero desde 0 y dentro de la fase (antes de que acabe,
 * si tiene duración) y, si se repite, cada 1 a 365 días.
 */
function validarPlantillas(tareas: PlantillaTarea[] | undefined, dias: number | null, n: number, fase: string): PlantillaTarea[] {
  if (tareas === undefined) return [];
  if (!Array.isArray(tareas)) throw new RecetaInvalida(`Las tareas de la fase ${n} («${fase}») no valen.`);
  if (tareas.length > MAXIMO_TAREAS_FASE) {
    throw new RecetaInvalida(`La fase ${n} («${fase}») tiene como mucho ${MAXIMO_TAREAS_FASE} tareas.`);
  }
  const limite = dias === null ? DIAS_FASE.max : dias - 1;
  return tareas.map((t, j) => {
    const cual = `la tarea ${j + 1} de la fase ${n} («${fase}»)`;
    const titulo = unaLinea(t.titulo);
    if (!titulo) throw new RecetaInvalida(`Pon un título a ${cual}.`);
    if (titulo.length > LONGITUD_TAREA.titulo) {
      throw new RecetaInvalida(`El título de ${cual} no puede pasar de ${LONGITUD_TAREA.titulo} caracteres.`);
    }
    if (!esTipoTarea(t.tipo)) {
      throw new RecetaInvalida(`El tipo de ${cual} tiene que ser uno de: ${Object.values(TIPOS_TAREA).join(", ").toLowerCase()}.`);
    }
    if (!Number.isInteger(t.dia) || t.dia < 0 || t.dia > limite) {
      throw new RecetaInvalida(
        dias === null
          ? `El día de ${cual} tiene que ser un número entero de 0 a ${limite}.`
          : `El día de ${cual} tiene que ser un número entero de 0 a ${limite}: la fase dura ${dias} ${dias === 1 ? "día" : "días"}.`,
      );
    }
    const repetir = t.repetir_dias ?? null;
    if (repetir !== null && (!Number.isInteger(repetir) || repetir < REPETIR_TAREA.min || repetir > REPETIR_TAREA.max)) {
      throw new RecetaInvalida(`${cual[0].toUpperCase()}${cual.slice(1)} se puede repetir cada ${REPETIR_TAREA.min} a ${REPETIR_TAREA.max} días.`);
    }
    return { titulo, tipo: t.tipo, dia: t.dia, repetir_dias: repetir };
  });
}

interface FilaReceta {
  id: number;
  nombre: string;
  descripcion: string;
}

function deFila(f: FilaReceta, db: DatabaseSync): Receta {
  const fases = db
    .prepare("SELECT orden, nombre, perfil, dias FROM receta_fases WHERE receta_id = ? ORDER BY orden")
    .all(f.id) as unknown as (FaseReceta & { orden: number })[];
  const plantillas = db
    .prepare("SELECT fase, titulo, tipo, dia, repetir_dias FROM receta_tareas WHERE receta_id = ? ORDER BY fase, orden")
    .all(f.id) as unknown as (PlantillaTarea & { fase: number })[];
  const transiciones = (
    db
      .prepare(
        `SELECT desde, a, condicion, hito_tipo, hito_marca, max_vueltas, nombre FROM receta_transiciones
          WHERE receta_id = ? ORDER BY desde, orden`,
      )
      .all(f.id) as unknown as {
      desde: number;
      a: number;
      condicion: CondicionTransicion;
      hito_tipo: TipoHito | null;
      hito_marca: string | null;
      max_vueltas: number | null;
      nombre: string;
    }[]
  ).map((t) => ({
    desde: t.desde,
    a: t.a,
    condicion: t.condicion,
    hito: t.condicion === "hito" ? { tipo: t.hito_tipo, marca: t.hito_marca } : null,
    max_vueltas: t.max_vueltas,
    nombre: t.nombre,
  }));
  return {
    id: `propia:${f.id}`,
    nombre: f.nombre,
    descripcion: f.descripcion,
    propia: true,
    transiciones,
    fases: fases.map((x) => ({
      nombre: x.nombre,
      perfil: x.perfil,
      dias: x.dias,
      tareas: plantillas
        .filter((t) => t.fase === x.orden)
        .map((t) => ({ titulo: t.titulo, tipo: t.tipo, dia: t.dia, repetir_dias: t.repetir_dias })),
    })),
  };
}

export function listarRecetasPropias(db: DatabaseSync = dbCompartida()): Receta[] {
  const filas = db.prepare("SELECT id, nombre, descripcion FROM recetas ORDER BY nombre COLLATE NOCASE, id").all();
  return (filas as unknown as FilaReceta[]).map((f) => deFila(f, db));
}

/** Predefinidas primero y luego las propias. */
export function listarRecetas(db: DatabaseSync = dbCompartida()): Receta[] {
  return [...RECETAS_PREDEFINIDAS, ...listarRecetasPropias(db)];
}

export function buscarReceta(id: string, db: DatabaseSync = dbCompartida()): Receta | null {
  return listarRecetas(db).find((r) => r.id === id) ?? null;
}

/** Ancla de la ficha de una receta en `/recetas` (`predefinida:girgola` → `receta-predefinida-girgola`). */
export function anclaReceta(id: string): string {
  return `receta-${id.replace(/[^\w-]+/g, "-")}`;
}

/** Número de una receta propia a partir de su id (`propia:7` → 7), o `null`. */
export function idPropio(id: string): number | null {
  const m = /^propia:(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

/**
 * Guarda una receta propia: con `id`, sustituye a esa (nombre, descripción, fases y
 * transiciones); sin él, crea una. Sin transiciones, la receta es una lista. No deja repetir
 * un nombre, tampoco el de una predefinida.
 */
export function guardarReceta(datos: DatosReceta, id: number | null = null, db: DatabaseSync = dbCompartida()): Receta {
  const r = validarReceta(datos, db);
  if (RECETAS_PREDEFINIDAS.some((p) => p.nombre.toLowerCase() === r.nombre.toLowerCase())) {
    throw new RecetaInvalida(`«${r.nombre}» es una receta predefinida; elige otro nombre.`);
  }
  if (id !== null && !db.prepare("SELECT 1 FROM recetas WHERE id = ?").get(id)) {
    throw new RecetaInvalida("Esa receta ya no existe.");
  }
  const otra = db.prepare("SELECT id FROM recetas WHERE nombre = ?").get(r.nombre) as { id: number } | undefined;
  if (otra && otra.id !== id) throw new RecetaInvalida(`Ya hay una receta que se llama «${r.nombre}».`);

  db.exec("BEGIN IMMEDIATE");
  try {
    let recetaId = id;
    if (recetaId === null) {
      const alta = db.prepare("INSERT INTO recetas (nombre, descripcion) VALUES (?, ?)").run(r.nombre, r.descripcion);
      recetaId = Number(alta.lastInsertRowid);
    } else {
      db.prepare(
        "UPDATE recetas SET nombre = ?, descripcion = ?, actualizada_en = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
      ).run(r.nombre, r.descripcion, recetaId);
      db.prepare("DELETE FROM receta_fases WHERE receta_id = ?").run(recetaId);
      db.prepare("DELETE FROM receta_tareas WHERE receta_id = ?").run(recetaId);
      db.prepare("DELETE FROM receta_transiciones WHERE receta_id = ?").run(recetaId);
    }
    const insertar = db.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (?, ?, ?, ?, ?)");
    const insertarTarea = db.prepare(
      "INSERT INTO receta_tareas (receta_id, fase, orden, titulo, tipo, dia, repetir_dias) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    r.fases.forEach((f, i) => {
      insertar.run(recetaId, i, f.nombre, f.perfil, f.dias);
      (f.tareas ?? []).forEach((t, j) => insertarTarea.run(recetaId, i, j, t.titulo, t.tipo, t.dia, t.repetir_dias));
    });
    const insertarTransicion = db.prepare(
      `INSERT INTO receta_transiciones (receta_id, desde, orden, a, condicion, hito_tipo, hito_marca, max_vueltas, nombre)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    r.transiciones.forEach((t) => {
      const orden = r.transiciones.filter((x) => x.desde === t.desde).indexOf(t);
      insertarTransicion.run(recetaId, t.desde, orden, t.a, t.condicion, t.hito?.tipo ?? null, t.hito?.marca ?? null, t.max_vueltas, t.nombre);
    });
    db.exec("COMMIT");
    return buscarReceta(`propia:${recetaId}`, db)!;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Borra una receta propia (sus fases van con ella, y su consumo habitual de insumos,
 * src/lib/inventario.ts). Los cultivos que la usaron no cambian.
 */
export function eliminarReceta(id: number, db: DatabaseSync = dbCompartida()): boolean {
  const borrada = Number(db.prepare("DELETE FROM recetas WHERE id = ?").run(id).changes) > 0;
  if (borrada) db.prepare("DELETE FROM receta_insumos WHERE receta = ?").run(`propia:${id}`);
  return borrada;
}

/**
 * «Incubación 14 días → Fructificación», para las listas y el selector. En una receta con
 * ramas, las fases sin duración dicen hasta cuándo («hasta la cosecha») y, si vuelve atrás,
 * se avisa al final («con vueltas»).
 */
export function resumenReceta(receta: Pick<Receta, "fases"> & Partial<Pick<Receta, "transiciones">>): string {
  const conRamas = receta.transiciones !== undefined && !esLineal({ fases: receta.fases, transiciones: receta.transiciones });
  const texto = receta.fases
    .map((f, i) =>
      f.dias !== null
        ? `${f.nombre} ${f.dias} ${f.dias === 1 ? "día" : "días"}`
        : conRamas
          ? `${f.nombre} (${hastaCuando({ transiciones: receta.transiciones! }, i)})`
          : f.nombre,
    )
    .join(" → ");
  return conRamas && tieneBucles({ transiciones: receta.transiciones! }) ? `${texto}, con vueltas` : texto;
}

/** La receta que sigue un cultivo, por el nombre que guardó al empezar; `null` si no tiene o ya no existe. */
export function recetaPorNombre(nombre: string | null, db: DatabaseSync = dbCompartida()): Receta | null {
  return nombre === null ? null : (listarRecetas(db).find((r) => r.nombre === nombre) ?? null);
}

export interface FaseConFecha extends FaseReceta {
  /** Segundos Unix en que empieza: la primera, con el cultivo; las demás, a las 09:00 de su día. */
  empieza: number;
}

/**
 * Cuándo empieza cada fase de un cultivo que arranca en `inicio_s`: la primera, en el
 * inicio; cada una de las siguientes, a las 09:00 (reloj de `zona`) del día que resulta
 * de sumar al día del inicio las duraciones de las anteriores. Son días de calendario:
 * un cambio de hora por el medio no mueve las 09:00.
 */
export function calendarioDeReceta(fases: FaseReceta[], inicio_s: number, zona: string): FaseConFecha[] {
  const p = partesLocales(inicio_s, zona);
  let dias = 0;
  return fases.map((f, i) => {
    const empieza = i === 0 ? inicio_s : instanteLocal(p.anio, p.mes, p.dia + dias, HORA_CAMBIO_DE_FASE, zona);
    dias += f.dias ?? 0;
    return { ...f, empieza };
  });
}

export interface PasoCadena {
  /** Fase de la receta (posición, desde 0). */
  nodo: number;
  /** Segundos Unix en que se entra: la primera, en la entrada; las demás, a las 09:00 de su día. */
  empieza: number;
  /** Vuelta en esa fase (1 = la primera vez). */
  vuelta: number;
}

/**
 * El camino por días que sigue un cultivo que entra en la fase `nodo` en `entrada_s`: esa
 * fase y, mientras la última tenga duración y una salida por días que se pueda seguir (la
 * primera de sus salidas por días cuyo límite de vueltas no se ha alcanzado), la fase a la
 * que lleva, a las 09:00 (reloj de `zona`) del día que resulta de sumar al día de la entrada
 * las duraciones de las anteriores (como `calendarioDeReceta`: un cambio de hora no mueve las
 * 09:00). Se para en una fase sin salida por días (espera un hito, a alguien o el cierre) y
 * al volver a una fase que ya está en el camino: lo que sigue se programa al llegar a ella.
 *
 * `vueltas(n)` dice cuántas veces ha entrado ya el cultivo en la fase `n` sin contar este
 * camino; con `entradaContada`, la entrada en `nodo` ya está contada ahí.
 */
export function cadenaPorDias(
  receta: Pick<Receta, "fases" | "transiciones">,
  nodo: number,
  entrada_s: number,
  zona: string,
  vueltas: (n: number) => number = () => 0,
  entradaContada = false,
): PasoCadena[] {
  const p = partesLocales(entrada_s, zona);
  const enCamino = new Map<number, number>([[nodo, entradaContada ? 0 : 1]]);
  const llevadas = (n: number) => vueltas(n) + (enCamino.get(n) ?? 0);
  const pasos: PasoCadena[] = [{ nodo, empieza: entrada_s, vuelta: llevadas(nodo) }];
  const vistos = new Set([nodo]);
  let dias = 0;
  for (let actual = nodo; ; ) {
    const duracion = receta.fases[actual]?.dias ?? null;
    if (duracion === null) break;
    const t = salidasDe(receta, actual).find((x) => x.condicion === "dias" && (x.max_vueltas === null || llevadas(x.a) < x.max_vueltas));
    if (!t) break;
    dias += duracion;
    enCamino.set(t.a, (enCamino.get(t.a) ?? 0) + 1);
    pasos.push({ nodo: t.a, empieza: instanteLocal(p.anio, p.mes, p.dia + dias, HORA_CAMBIO_DE_FASE, zona), vuelta: llevadas(t.a) });
    if (vistos.has(t.a)) break;
    vistos.add(t.a);
    actual = t.a;
  }
  return pasos;
}

/**
 * Nodo de la receta al que corresponde un cambio de fase: el que guardó o, en los
 * anteriores a las recetas con ramas, el de la primera fase con su nombre. `null` si no es de
 * esta receta o la fase ya no está.
 */
export function nodoDe(p: Pick<Programacion, "fase" | "nodo" | "receta">, receta: Pick<Receta, "nombre" | "fases">): number | null {
  if (p.fase === null || (p.receta !== null && p.receta !== receta.nombre)) return null;
  if (p.nodo !== null) return p.nodo >= 0 && p.nodo < receta.fases.length ? p.nodo : null;
  const i = receta.fases.findIndex((f) => f.nombre === p.fase);
  return i >= 0 ? i : null;
}

/**
 * Cuántas veces ha entrado (o tiene programado entrar) un cultivo en cada fase de su receta,
 * por sus cambios de fase no cancelados.
 */
export function vueltasPorNodo(
  programaciones: Pick<Programacion, "fase" | "nodo" | "receta" | "estado">[],
  receta: Pick<Receta, "nombre" | "fases">,
): Map<number, number> {
  const cuenta = new Map<number, number>();
  for (const p of programaciones) {
    if (p.estado === "cancelada") continue;
    const n = nodoDe(p, receta);
    if (n !== null) cuenta.set(n, (cuenta.get(n) ?? 0) + 1);
  }
  return cuenta;
}

/** Si una transición se puede seguir ya: sin límite de vueltas, o con la fase destino por debajo. */
export function transicionDisponible(t: TransicionReceta, vueltas: Map<number, number>): boolean {
  return t.max_vueltas === null || (vueltas.get(t.a) ?? 0) < t.max_vueltas;
}

/**
 * Empieza un cultivo con una receta: lo crea, apunta el nombre de la receta y programa sus
 * cambios de fase por el camino por días desde la primera (`cadenaPorDias`). La fase que toca
 * ahora se programa para ya (el planificador la aplica en su siguiente vuelta) y las
 * posteriores, para su fecha. Si el inicio del cultivo es anterior a hoy, las fases que ya
 * habrían terminado no se programan. En una receta lineal es una programación por fase. O se
 * guarda todo o nada. No habla con la estación.
 */
export function crearCultivoConReceta(
  estacionId: number,
  datos: DatosCultivo,
  recetaId: string,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): { cultivo: Cultivo; programaciones: Programacion[] } {
  const receta = buscarReceta(recetaId, db);
  if (!receta) throw new RecetaInvalida("Esa receta ya no existe: elige otra o empieza el cultivo sin receta.");
  // Un perfil propio se puede haber borrado después de guardar la receta.
  const perfiles = new Set(listarPerfiles(db).map((p) => p.id));
  const sinPerfil = receta.fases.find((f) => !perfiles.has(f.perfil));
  if (sinPerfil) {
    throw new RecetaInvalida(
      `La receta «${receta.nombre}» usa en la fase «${sinPerfil.nombre}» un perfil que ya no existe. Corrígela en Recetas o empieza el cultivo sin receta.`,
    );
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const cultivo = crearCultivo(estacionId, datos, db);
    db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(receta.nombre, cultivo.id);
    const cadena = cadenaPorDias(receta, 0, cultivo.inicio, zona);
    // La fase en curso: la última que ya ha empezado (la primera, si el inicio aún no ha llegado).
    let actual = 0;
    cadena.forEach((f, i) => {
      if (f.empieza <= ahora_s) actual = i;
    });
    const programaciones = cadena.slice(actual).map((paso, i) => {
      const f = receta.fases[paso.nodo];
      return programar(
        cultivo.id,
        {
          perfil: f.perfil,
          cuando: i === 0 ? ahora_s : paso.empieza,
          fase: { nombre: f.nombre, dias: f.dias, nodo: paso.nodo, vuelta: paso.vuelta, receta: receta.nombre },
        },
        ahora_s,
        db,
      );
    });
    // Las tareas de la fase en la que entra, contando desde cuando empezó de verdad.
    crearTareasDeFase(cultivo.id, receta.fases[cadena[actual].nodo], cadena[actual].empieza, programaciones[0].id, zona, ahora_s, db);
    db.exec("COMMIT");
    return { cultivo: { ...cultivo, receta: receta.nombre }, programaciones };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Una salida de la fase actual que no va por días: espera a un hito o a una persona. */
export interface SalidaEnEspera {
  /** Índice de la transición en `receta.transiciones`. */
  transicion: number;
  /** Fase a la que lleva (posición) y su nombre. */
  a: number;
  fase: string;
  /** Nombre de la rama, si lo tiene. */
  rama: string;
  condicion: "manual" | "hito";
  /** «a mano», «al anotar una cosecha». */
  texto: string;
}

export interface LineaDeTiempo {
  /** Fase en la que está el cultivo, o `null` si aún no ha empezado ninguna. */
  actual: {
    /** Nombre para enseñar: «Fructificación» o «Fructificación, 2.ª vuelta». */
    nombre: string;
    /** Nombre de la fase en la receta, sin la vuelta. */
    fase: string;
    /** Posición de la fase en la receta, si se sabe (con la receta). */
    nodo: number | null;
    /** Vuelta en la fase, desde 1. */
    vuelta: number;
    /** Día de la fase, desde 1. */
    dia: number;
    /** Días que dura; `null` si no tiene fin. */
    de: number | null;
    /** Estado de su programación: `pendiente` = el perfil aún no se ha aplicado; `fallida` = no se pudo. */
    estado: Programacion["estado"];
    /** Sin duración: hasta cuándo («hasta la cosecha», «hasta el cierre»); `null` si tiene duración o no se sabe. */
    hasta: string | null;
  } | null;
  /** Fase siguiente y cuándo está programada (segundos Unix), o `null`. */
  siguiente: { nombre: string; cuando: number } | null;
  /** Con la receta: las salidas de la fase actual que esperan a un hito o a alguien y se pueden seguir. */
  enEspera: SalidaEnEspera[];
}

/**
 * Fase actual y siguiente de un cultivo, sacadas de sus cambios de fase de receta (las
 * canceladas no cuentan). Con la receta, además, en qué fase del grafo está y qué salidas
 * suyas esperan a un hito o a una persona. `null` si no tiene ninguna.
 */
export function lineaDeTiempo(
  programaciones: Programacion[],
  ahora_s: number,
  zona: string,
  receta: Receta | null = null,
): LineaDeTiempo | null {
  const fases = programaciones
    .filter((p) => p.fase !== null && p.estado !== "cancelada")
    .sort((a, b) => a.cuando - b.cuando || a.id - b.id);
  if (fases.length === 0) return null;
  const pasadas = fases.filter((p) => p.cuando <= ahora_s);
  const actual = pasadas.at(-1) ?? null;
  const siguiente = fases.find((p) => p.cuando > ahora_s) ?? null;
  const nodo = actual && receta ? nodoDe(actual, receta) : null;
  const vueltas = receta ? vueltasPorNodo(fases.filter((p) => p.cuando <= ahora_s), receta) : new Map<number, number>();
  const enEspera: SalidaEnEspera[] =
    receta && nodo !== null
      ? receta.transiciones.flatMap((t, i) =>
          t.desde === nodo && t.condicion !== "dias" && transicionDisponible(t, vueltas)
            ? [
                {
                  transicion: i,
                  a: t.a,
                  fase: receta.fases[t.a].nombre,
                  rama: t.nombre,
                  condicion: t.condicion,
                  texto: textoCondicion(t, receta.fases),
                },
              ]
            : [],
        )
      : [];
  let dia = actual ? diasTranscurridos(actual.cuando, ahora_s, zona) + 1 : 0;
  if (actual && actual.fase_dias !== null) {
    // Con duración y siguiente fase, se cuenta hacia atrás desde el cambio: vale también
    // para un cultivo que se dio de alta con la fase ya empezada.
    if (siguiente) dia = actual.fase_dias - diasTranscurridos(ahora_s, siguiente.cuando, zona) + 1;
    // Una duración orientativa (la fase sale por un hito o a mano) se puede pasar.
    dia = Math.max(dia, 1);
    if (siguiente || enEspera.length === 0) dia = Math.min(dia, actual.fase_dias);
  }
  return {
    actual: actual
      ? {
          nombre: etiquetaFase(actual.fase!, actual.vuelta),
          fase: actual.fase!,
          nodo,
          vuelta: actual.vuelta ?? 1,
          dia: Math.max(dia, 1),
          de: actual.fase_dias,
          estado: actual.estado,
          hasta:
            actual.fase_dias === null && receta && nodo !== null && !siguiente && salidasDe(receta, nodo).some((t) => t.condicion !== "dias")
              ? hastaCuando(receta, nodo)
              : null,
        }
      : null,
    siguiente: siguiente ? { nombre: etiquetaFase(siguiente.fase!, siguiente.vuelta), cuando: siguiente.cuando } : null,
    enEspera,
  };
}

/** Fase de un cultivo en curso, para su tarjeta: nombre, día de la fase y cuántos dura. */
export interface FaseCultivo {
  /** Con la vuelta si no es la primera: «Fructificación, 2.ª vuelta». */
  nombre: string;
  /** Día de la fase, desde 1; `null` en «Inicio» (sería el mismo que el del cultivo). */
  dia: number | null;
  /** Días que dura, si se sabe (fase de receta con duración). */
  de: number | null;
  /** Sin duración, hasta cuándo («hasta la cosecha»), si lo dice su receta. */
  hasta?: string | null;
}

/** Largo máximo del nombre de una fase sacado de una anotación libre. */
const LARGO_FASE = 60;

/**
 * Fase en la que está un cultivo: la de su receta si ya ha empezado alguna
 * (`lineaDeTiempo`); si no, el último cambio de fase anotado en el diario; y si tampoco
 * hay, «Inicio», como llama «Clima del cultivo» al tramo anterior al primer cambio.
 */
export function faseDelCultivo(
  cultivo: Pick<Cultivo, "id" | "inicio"> & { receta?: string | null },
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): FaseCultivo {
  const receta = cultivo.receta ? recetaPorNombre(cultivo.receta, db) : null;
  const actual = lineaDeTiempo(listarProgramaciones(cultivo.id, db), ahora_s, zona, receta)?.actual;
  if (actual) return { nombre: actual.nombre, dia: actual.dia, de: actual.de, hasta: actual.hasta };
  const anotada = db
    .prepare(
      "SELECT ts, texto FROM anotaciones WHERE cultivo_id = ? AND tipo = 'fase' AND borrada_en IS NULL AND ts <= ? ORDER BY ts DESC, id DESC LIMIT 1",
    )
    .get(cultivo.id, ahora_s) as { ts: number; texto: string } | undefined;
  if (anotada) {
    // Sin la puntuación final: detrás va «, día N.».
    const texto = anotada.texto.trim().replace(/\s+/g, " ").replace(/[.,;:]+$/, "");
    const nombre = texto.length > LARGO_FASE ? `${texto.slice(0, LARGO_FASE - 1).trimEnd()}…` : texto;
    return { nombre, dia: diasTranscurridos(anotada.ts, ahora_s, zona) + 1, de: null };
  }
  return { nombre: "Inicio", dia: null, de: null };
}
