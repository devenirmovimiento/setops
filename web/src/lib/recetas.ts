// Recetas de cultivo: un grafo de fases. Cada fase (nodo) tiene un nombre, un perfil
// (src/lib/perfiles.ts) y una duración orientativa en días (o ninguna); las transiciones
// dicen cómo se sale de cada una:
// - por días: al acabar los días de la fase de origen (lo de siempre);
// - a mano: el cultivo espera en la fase hasta que alguien lo pasa;
// - por hito: al anotar en el diario algo concreto (una cosecha, o una anotación de un tipo
//   o con una marca en el texto, p. ej. «primordios»);
// - por fecha: al llegar un día y mes del año, a las 09:00 de la zona de la instalación (el 29
//   de febrero, en un año que no es bisiesto, el 28). Con un bucle, la receta se repite cada
//   año: crecimiento hasta el 1 de noviembre, reposo hasta el 1 de marzo, y vuelta.
// Una fase puede pasarse «fuera de la caja» (`FaseReceta.fuera`): el reposo de una carnívora
// va mejor en una ventana fría o en una nevera. En ella el cultivo sigue en curso, pero no se
// aplica su perfil ni cuenta como planta de la caja (`sacarDeLaCaja` en src/lib/cultivos.ts).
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

import { HORAS_DE_FABRICA, MENSAJE_PLAN_INVALIDO, leerPlan, planDeFase } from "./aclimatacion-pasos";
import type { DatabaseSync } from "node:sqlite";
import { crearCultivo, diasTranscurridos, type Cultivo, type DatosCultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { especieDeReceta } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { partirTextoFase } from "./nombre-fase";
import { enTransaccion, listarPerfiles } from "./perfiles";
import { listarProgramaciones, programacionesDeCultivos, programar, type Programacion } from "./programaciones";
import { crearTareasDeFase } from "./tareas-receta";
import { FRUCTIFICACION_BOLSA, REVISAR_CONTAMINACION, tareasSugeridas } from "./tareas-sugeridas";
import { LONGITUD_TAREA, TIPOS_TAREA, esTipoTarea, type TipoTarea } from "./tareas-formato";
import { instanteLocal, partesLocales } from "./zona-horaria";
import { esClaseFase, proponerClase, type ClaseFase } from "./clase-fase";
import { TIPO_POR_DEFECTO, esTipoCultivo, leerTipoCultivo, nombreTipo, type TipoCultivo } from "./tipo-cultivo";
import {
  HORA_CAMBIO_DE_FASE,
  cadenaPorDias,
  esAutomatica,
  esFechaAnual,
  esLineal,
  faseQueToca,
  moverCalendario,
  sigueElAnio,
  textoFecha,
  etiquetaFase,
  hastaCuando,
  salidasDe,
  textoCondicion,
  tieneBucles,
  transicionesLineales,
} from "./grafo-receta";

// Lo que no necesita la base de datos vive en src/lib/grafo-receta.ts (también lo usa el
// editor visual, en el navegador); se reexporta aquí para quien ya lo importaba de recetas.
export {
  HORA_CAMBIO_DE_FASE,
  MESES,
  cadenaPorDias,
  esAutomatica,
  esFechaAnual,
  esLineal,
  faseQueToca,
  moverCalendario,
  sigueElAnio,
  textoFecha,
  textoFuera,
  etiquetaFase,
  hastaCuando,
  salidasDe,
  textoCondicion,
  textoHito,
  tieneBucles,
  transicionesLineales,
  type PasoCadena,
} from "./grafo-receta";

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
  /** Qué papel tiene en el cultivo, se llame como se llame (src/lib/clase-fase.ts). */
  clase: ClaseFase;
  /** Id del perfil: `predefinido:<clave>` o `propio:<id>`. */
  perfil: string;
  /**
   * Días que dura. Con una salida por días, cuándo se pasa; sin ella, orientativo. `null` =
   * sin duración: hasta que salga por un hito o a mano, o hasta que se cierre el cultivo.
   */
  dias: number | null;
  /** Tareas que se crean al entrar en la fase; sin ellas (o vacía), ninguna. */
  tareas?: PlantillaTarea[];
  /**
   * La fase se pasa fuera de la caja (un reposo en una ventana fría o en la nevera): no se
   * aplica su perfil y el cultivo no cuenta en la caja mientras dura. Sin ella, dentro.
   */
  fuera?: boolean;
  /**
   * Aclimatar: al entrar en la fase, su perfil se pone poco a poco, en estos días (de 1 a 21),
   * partiendo de lo que tenía la caja (src/lib/aclimatacion.ts). Sin ello o 0, de golpe.
   */
  aclimatar_dias?: number;
  /** Con aclimatación, cada cuántas horas hay un paso; sin decirlo, uno al día. */
  aclimatar_cada_h?: number;
}

export type CondicionTransicion = "dias" | "manual" | "hito" | "fecha";
export const CONDICIONES_TRANSICION: readonly CondicionTransicion[] = ["dias", "manual", "hito", "fecha"];

/** Un día y un mes del año (el 29 de febrero vale: los años que no lo tienen es el 28). */
export interface FechaAnual {
  dia: number;
  mes: number;
}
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
  /** Solo en las de fecha: el día y mes en que se sigue, cada año. */
  fecha?: FechaAnual | null;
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
  /** Para qué clase de cultivo es (src/lib/tipo-cultivo.ts). */
  tipo: TipoCultivo;
  /** Clave de su especie (src/lib/especies.ts), de serie o propia; `null`, ninguna. */
  especie: string | null;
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
/** Salidas por fase, como mucho. */
export const MAXIMO_SALIDAS = 4;
/** Límite de vueltas de una transición. */
export const VUELTAS = { min: 1, max: 20 } as const;
/** Largo máximo de la marca de un hito y del nombre de una rama. */
export const LONGITUD_TRANSICION = { marca: 40, nombre: 40 } as const;

/** Una receta predefinida lineal, con sus transiciones calculadas; sin tipo, de setas. */
function lineal(r: Omit<Receta, "transiciones" | "tipo"> & { tipo?: TipoCultivo }): Receta {
  return { ...r, tipo: r.tipo ?? TIPO_POR_DEFECTO, transiciones: transicionesLineales(r.fases) };
}


// Tareas de las recetas predefinidas: lo que suele hacerse en cada fase. Se pueden borrar o
// posponer en cada cultivo; para otras, una receta propia.
/** En las incubaciones de tres semanas o más, una mirada semanal a cómo va colonizando. */
const REVISION_LARGA: PlantillaTarea[] = [
  { titulo: "Revisar cómo va la colonización", tipo: "cultivo", dia: 14, repetir_dias: 7 },
];
const FRUCTIFICACION_BLOQUE: PlantillaTarea[] = [
  { titulo: "Sacar el bloque de la bolsa y darle un remojo", tipo: "cultivo", dia: 0, repetir_dias: null },
  { titulo: "Revisar si salen primordios", tipo: "cultivo", dia: 5, repetir_dias: null },
];

const una = (titulo: string, dia = 0, repetir_dias: number | null = null): PlantillaTarea => ({ titulo, tipo: "cultivo", dia, repetir_dias });

/**
 * Una receta de microgreens: a oscuras con peso, luz y corte. El peso se quita a mitad del tiempo
 * tapado y la bandeja sigue a oscuras hasta el final (USU-M, ver «Fuentes de los valores de
 * plantas» en web/README.md).
 */
function deBrotes(r: { clave: string; nombre: string; descripcion: string; siembra: string; tapado: number; luz: number }): Receta {
  return lineal({
    id: `predefinida:${r.clave}`,
    especie: r.clave,
    tipo: "brotes",
    nombre: r.nombre,
    descripcion: r.descripcion,
    propia: false,
    fases: [
      {
        nombre: "A oscuras, con peso",
        clase: "arranque",
        perfil: "predefinido:brotes-oscuridad",
        dias: r.tapado,
        tareas: [una(r.siembra), una("Quitar el peso y dejar la bandeja tapada, sin luz", Math.floor(r.tapado / 2))],
      },
      {
        nombre: "Luz",
        clase: "crecimiento",
        perfil: "predefinido:brotes-luz",
        dias: r.luz,
        tareas: [una("Destapar las bandejas"), ...tareasSugeridas("brotes", "crecimiento", r.luz)],
      },
      { nombre: "Corte", clase: "produccion", perfil: "predefinido:brotes-luz", dias: null, tareas: tareasSugeridas("brotes", "produccion") },
    ],
  });
}

/**
 * Duraciones de partida de la bibliografía de cultivo (Stamets, *Growing Gourmet and
 * Medicinal Mushrooms*): lo que tarda el micelio en colonizar depende de la cepa, del
 * sustrato y de la temperatura, así que son un punto de partida. Para otros tiempos,
 * una receta propia. Las de brotes, plantas y propagación, dentro de los días de su ficha
 * (src/lib/especies.ts), que dice de dónde salen.
 */
export const RECETAS_PREDEFINIDAS: Receta[] = [
  lineal({
    id: "predefinida:girgola",
    especie: "girgola",
    nombre: "Gírgola",
    descripcion: "Pleurotus en paja o serrín: dos semanas de colonización y a fructificar.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 14, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:girgola", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:melena",
    especie: "melena",
    nombre: "Melena de león",
    descripcion: "Hericium en serrín enriquecido: unas tres semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 21, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:melena", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:shiitake",
    especie: "shiitake",
    nombre: "Shiitake",
    descripcion: "Lentinula en bloque de serrín: colonización larga, con el pardeado incluido.",
    propia: false,
    fases: [
      { nombre: "Incubación y pardeado", clase: "arranque", perfil: "predefinido:incubacion", dias: 60, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:shiitake", dias: null, tareas: FRUCTIFICACION_BLOQUE },
    ],
  }),
  // Una por cada especie del catálogo (src/lib/especies.ts) que no tenía la suya.
  lineal({
    id: "predefinida:girgola-verano",
    especie: "girgola-verano",
    nombre: "Gírgola de verano",
    descripcion: "Pleurotus pulmonarius en paja o serrín: coloniza deprisa con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:girgola-verano", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:cardo",
    especie: "cardo",
    nombre: "Seta de cardo",
    descripcion: "Pleurotus eryngii en serrín enriquecido: unas dos semanas y media de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 16, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:cardo", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:girgola-rosa",
    especie: "girgola-rosa",
    nombre: "Gírgola rosa",
    descripcion: "Pleurotus djamor en paja: colonización rápida con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:girgola-rosa", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:girgola-amarilla",
    especie: "girgola-amarilla",
    nombre: "Gírgola amarilla",
    descripcion: "Pleurotus citrinopileatus en paja o serrín: unas dos semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:girgola-amarilla", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:reishi",
    especie: "reishi",
    nombre: "Reishi",
    descripcion: "Ganoderma en serrín enriquecido: unas tres semanas de colonización y una fructificación lenta.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 21, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:reishi", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  lineal({
    id: "predefinida:chopo",
    especie: "chopo",
    nombre: "Seta de chopo",
    descripcion: "Cyclocybe aegerita en serrín enriquecido: colonización algo lenta, unas cuatro semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 28, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:chopo", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  }),
  // Con ramas y bucle: tras cada cosecha, un reposo y otra oleada, hasta tres; después de la
  // tercera (o cuando se decida a mano), el bloque se da por agotado.
  {
    id: "predefinida:girgola-oleadas",
    especie: "girgola",
    nombre: "Gírgola por oleadas",
    descripcion:
      "Pleurotus en bloque: tras cada cosecha, una semana de reposo y otra oleada, hasta tres. Se puede terminar antes a mano.",
    propia: false,
    tipo: TIPO_POR_DEFECTO,
    fases: [
      { nombre: "Incubación", clase: "arranque", perfil: "predefinido:incubacion", dias: 14, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", clase: "produccion", perfil: "predefinido:girgola", dias: null, tareas: FRUCTIFICACION_BOLSA },
      {
        nombre: "Reposo",
        clase: "reposo",
        perfil: "predefinido:incubacion",
        dias: 7,
        tareas: [{ titulo: "Rehidratar el bloque si ha perdido peso", tipo: "cultivo", dia: 0, repetir_dias: null }],
      },
      {
        nombre: "Bloque agotado",
        clase: "final",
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
  deBrotes({
    clave: "microgreens",
    nombre: "Microgreens en bandeja",
    descripcion: "Para casi cualquier semilla de hoja: tres días a oscuras con peso, una semana de luz y a segar.",
    siembra: "Sembrar tupido, humedecer, tapar y poner peso encima",
    tapado: 3,
    luz: 7,
  }),
  deBrotes({
    clave: "rabano",
    nombre: "Microgreens de rábano",
    descripcion: "El más rápido: dos días a oscuras con peso, una semana de luz y a segar.",
    siembra: "Sembrar tupido, humedecer, tapar y poner peso encima",
    tapado: 2,
    luz: 7,
  }),
  deBrotes({
    clave: "guisante",
    nombre: "Brotes de guisante",
    descripcion: "Semilla remojada de 6 a 12 h, tres días a oscuras con peso, seis de luz y a segar.",
    siembra: "Escurrir la semilla remojada, sembrar, tapar y poner peso encima",
    tapado: 3,
    luz: 6,
  }),
  deBrotes({
    clave: "girasol",
    nombre: "Microgreens de girasol",
    descripcion: "Semilla remojada de 6 a 12 h, tres días a oscuras con peso, una semana de luz y a segar.",
    siembra: "Escurrir la semilla remojada, sembrar, tapar y poner peso encima",
    tapado: 3,
    luz: 7,
  }),
  lineal({
    id: "predefinida:lechuga",
    especie: "lechuga",
    tipo: "planta",
    nombre: "Lechuga de siembra a cosecha",
    descripcion: "Germina en tres días bajo una cúpula, se trasplanta a las dos semanas y se corta a las seis.",
    propia: false,
    fases: [
      {
        nombre: "Germinación",
        clase: "arranque",
        perfil: "predefinido:germinacion-templada",
        dias: 3,
        tareas: [una("Quitar la cúpula en cuanto asomen", 2)],
      },
      { nombre: "Plántula", clase: "crecimiento", perfil: "predefinido:lechuga", dias: 11, tareas: [una("Revisar el riego", 1, 2)] },
      {
        nombre: "Hoja",
        clase: "crecimiento",
        perfil: "predefinido:lechuga",
        dias: 28,
        tareas: [una("Trasplantar cuando tengan 3 o 4 hojas"), ...tareasSugeridas("planta", "crecimiento", 28)],
      },
      { nombre: "Cosecha", clase: "produccion", perfil: "predefinido:lechuga", dias: null, tareas: [una("Cortar las que estén hechas", 0, 3)] },
    ],
  }),
  lineal({
    id: "predefinida:albahaca",
    especie: "albahaca",
    tipo: "planta",
    nombre: "Albahaca por cortes",
    descripcion: "Una semana de germinación con calor, unas seis de crecimiento y cortes seguidos mientras no florezca.",
    propia: false,
    fases: [
      {
        nombre: "Germinación",
        clase: "arranque",
        perfil: "predefinido:germinacion-calida",
        dias: 7,
        tareas: [una("Revisar si ha germinado y quitar la cúpula", 5)],
      },
      { nombre: "Vegetativo", clase: "crecimiento", perfil: "predefinido:albahaca", dias: 42, tareas: tareasSugeridas("planta", "crecimiento", 42) },
      {
        nombre: "Cortes",
        clase: "produccion",
        perfil: "predefinido:albahaca",
        dias: null,
        tareas: [...tareasSugeridas("planta", "produccion"), una("Quitar los botones florales", 7, 7)],
      },
    ],
  }),
  lineal({
    id: "predefinida:cilantro",
    especie: "cilantro",
    tipo: "planta",
    nombre: "Cilantro por cortes",
    descripcion: "Diez días de germinación, unas seis semanas en fresco y un corte cada par de semanas hasta que se espigue.",
    propia: false,
    fases: [
      {
        nombre: "Germinación",
        clase: "arranque",
        perfil: "predefinido:germinacion-templada",
        dias: 10,
        tareas: [una("Revisar si ha germinado y quitar la cúpula", 7)],
      },
      { nombre: "Vegetativo", clase: "crecimiento", perfil: "predefinido:cilantro", dias: 42, tareas: tareasSugeridas("planta", "crecimiento", 42) },
      {
        nombre: "Cortes",
        clase: "produccion",
        perfil: "predefinido:cilantro",
        dias: null,
        tareas: [una("Cortar las hojas de fuera", 0, 12), una("Revisar si se espiga", 7, 7)],
      },
    ],
  }),
  lineal({
    id: "predefinida:guindilla",
    especie: "guindilla",
    tipo: "planta",
    nombre: "Guindilla de siembra a fruto",
    descripcion: "Dos semanas de germinación con calor, siete de vegetativo con 16 h de luz y floración con 14 h.",
    propia: false,
    fases: [
      {
        nombre: "Germinación",
        clase: "arranque",
        perfil: "predefinido:germinacion-calida",
        dias: 14,
        tareas: [una("Revisar si ha germinado y quitar la cúpula", 8)],
      },
      { nombre: "Vegetativo", clase: "crecimiento", perfil: "predefinido:guindilla-vegetativo", dias: 49, tareas: tareasSugeridas("planta", "crecimiento", 49) },
      {
        nombre: "Floración y fruto",
        clase: "produccion",
        perfil: "predefinido:guindilla-floracion",
        dias: null,
        tareas: [
          una("Mover las flores para que cuajen", 3, 3),
          una("Revisar si hay plagas", 7, 7),
          una("Revisar si hay fruto para coger", 45, 7),
        ],
      },
    ],
  }),
  lineal({
    id: "predefinida:esquejes",
    especie: "esquejes",
    tipo: "propagacion",
    nombre: "Esquejes con cúpula",
    descripcion: "Dos semanas de enraizado con la humedad muy alta y diez días bajándola por etapas. Si aún no hay raíz, retrasa el cambio.",
    propia: false,
    fases: [
      {
        nombre: "Enraizado con cúpula",
        clase: "arranque",
        perfil: "predefinido:esquejes-enraizado",
        dias: 14,
        tareas: tareasSugeridas("propagacion", "arranque", 14),
      },
      {
        nombre: "Cúpula entreabierta",
        clase: "crecimiento",
        perfil: "predefinido:esquejes-endurecer",
        dias: 5,
        tareas: [una("Abrir la cúpula, un poco más cada día", 0, 1), una("Revisar el riego", 1, 2)],
      },
      {
        nombre: "Sin cúpula",
        clase: "crecimiento",
        perfil: "predefinido:esquejes-sin-cupula",
        dias: 5,
        tareas: [una("Quitar la cúpula y mirar si se mustian"), una("Revisar el riego", 1, 1)],
      },
      {
        nombre: "Listos para sacar",
        clase: "produccion",
        perfil: "predefinido:esquejes-sin-cupula",
        dias: null,
        tareas: tareasSugeridas("propagacion", "produccion"),
      },
    ],
  }),
  lineal({
    id: "predefinida:semillero",
    especie: "semillero",
    tipo: "propagacion",
    nombre: "Plantel de semillero",
    descripcion: "Una semana de germinación, cuatro de plantón y diez días de endurecimiento, más fresco y con más aire.",
    propia: false,
    fases: [
      {
        nombre: "Germinación",
        clase: "arranque",
        perfil: "predefinido:germinacion-templada",
        dias: 7,
        tareas: [una("Quitar la tapa si ha nacido la mitad", 3, 2)],
      },
      {
        nombre: "Plantón",
        clase: "crecimiento",
        perfil: "predefinido:plantel",
        dias: 28,
        tareas: [una("Revisar el riego", 1, 2), una("Aclarar a un plantón por alvéolo", 7), una("Revisar si hay plagas", 7, 7)],
      },
      {
        nombre: "Endurecimiento",
        clase: "crecimiento",
        perfil: "predefinido:plantel-endurecer",
        dias: 10,
        tareas: [una("Sacarlos fuera, a la sombra, más rato cada día", 0, 1)],
      },
      {
        nombre: "Listos para trasplantar",
        clase: "produccion",
        perfil: "predefinido:plantel-endurecer",
        dias: null,
        tareas: [una("Trasplantar los plantones")],
      },
    ],
  }),
  // --- Especies de clima delicado (src/lib/especies.ts, `ESPECIES_DELICADAS`): los días, de su ficha. ---
  lineal({
    id: "predefinida:cordyceps",
    especie: "cordyceps",
    nombre: "Cordyceps en frasco",
    descripcion: "Cordyceps militaris en frascos de arroz: diez días a oscuras y, con el frasco colonizado, luz 12 h al día hasta que maduren, unas seis semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación a oscuras", clase: "arranque", perfil: "predefinido:cordyceps-incubacion", dias: 10, tareas: REVISAR_CONTAMINACION },
      {
        nombre: "Fructificación con luz",
        clase: "produccion",
        perfil: "predefinido:cordyceps",
        dias: null,
        tareas: [una("Comprobar que la luz llega a los frascos"), una("Revisar si salen primordios", 5), una("Revisar si están para cosechar", 35, 3)],
      },
    ],
  }),
  // Sigue el año: la vara se induce en otoño (AOS-P), cuatro o cinco semanas (LRW-P). El 1 de octubre
  // y el 1 de mayo son criterio nuestro: se mueven con «Mover el calendario» o en una copia.
  {
    id: "predefinida:phalaenopsis",
    especie: "phalaenopsis",
    tipo: "coleccion",
    nombre: "Phalaenopsis, el año entero",
    descripcion: "Crece con calor hasta el otoño; el 1 de octubre, cinco semanas por debajo de 26 °C para que saque vara, y floración hasta mayo. Y vuelta a empezar.",
    propia: false,
    fases: [
      { nombre: "Crecimiento", clase: "crecimiento", perfil: "predefinido:phalaenopsis-crecimiento", dias: null, tareas: tareasSugeridas("coleccion", "crecimiento") },
      {
        nombre: "Inducción de la vara",
        clase: "crecimiento",
        perfil: "predefinido:phalaenopsis-induccion",
        dias: 35,
        tareas: [una("Revisar si asoma la vara entre las hojas", 14, 7)],
      },
      {
        nombre: "Vara y floración",
        clase: "produccion",
        perfil: "predefinido:phalaenopsis-floracion",
        dias: null,
        tareas: [...tareasSugeridas("coleccion", "produccion"), una("Revisar si hay plagas", 14, 14)],
      },
    ],
    transiciones: [
      { desde: 0, a: 1, condicion: "fecha", hito: null, fecha: { dia: 1, mes: 10 }, max_vueltas: null, nombre: "Otoño" },
      { desde: 1, a: 2, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
      { desde: 2, a: 0, condicion: "fecha", hito: null, fecha: { dia: 1, mes: 5 }, max_vueltas: null, nombre: "Otro año" },
    ],
  },
  lineal({
    id: "predefinida:masdevallia",
    especie: "masdevallia",
    tipo: "coleccion",
    nombre: "Masdevallia, todo el año",
    descripcion: "Una sola fase que no acaba: fresca de día, noches de 13 a 16 °C y el aire húmedo. No tiene reposo.",
    propia: false,
    fases: [
      {
        nombre: "Todo el año",
        clase: "crecimiento",
        perfil: "predefinido:masdevallia",
        dias: null,
        tareas: [...tareasSugeridas("coleccion", "crecimiento"), una("Lavar la maceta con agua de pocas sales", 30, 30)],
      },
    ],
  }),
  lineal({
    id: "predefinida:nepenthes-altura",
    especie: "nepenthes-altura",
    tipo: "coleccion",
    nombre: "Nepenthes de altura, todo el año",
    descripcion: "Una sola fase que no acaba: días cálidos, noches unos 10 °C más frescas y mucha humedad. No tiene reposo.",
    propia: false,
    fases: [
      {
        nombre: "Todo el año",
        clase: "crecimiento",
        perfil: "predefinido:nepenthes-altura",
        dias: null,
        tareas: [una("Regar por arriba con agua destilada o de lluvia", 0, 3), una("Revisar si hay plagas", 7, 14), una("Comprobar que la noche baja unos 10 °C", 1, 30)],
      },
    ],
  }),
  lineal({
    id: "predefinida:culantrillo",
    especie: "culantrillo",
    tipo: "coleccion",
    nombre: "Culantrillo, todo el año",
    descripcion: "Una sola fase que no acaba: templado, con el aire húmedo y luz suave.",
    propia: false,
    fases: [
      {
        nombre: "Todo el año",
        clase: "crecimiento",
        perfil: "predefinido:adiantum",
        dias: null,
        tareas: [una("Regar si el primer par de centímetros de tierra está seco", 1, 3), una("Revisar si hay plagas", 7, 14), una("Abonar a media dosis, de primavera a verano", 14, 30)],
      },
    ],
  }),
  // El reposo va fuera de la caja (una ventana fría, a 2-10 °C y con luz): la caja no enfría por
  // debajo de 8 °C. Del 1 de noviembre al 1 de marzo, cuatro meses: dentro de los tres a cinco de NCCE-D.
  {
    id: "predefinida:dionaea",
    especie: "dionaea",
    tipo: "coleccion",
    nombre: "Venus atrapamoscas, con reposo invernal",
    descripcion: "Luz fuerte 14 h al día de marzo a noviembre, y el reposo, del 1 de noviembre al 1 de marzo, fuera de la caja: en una ventana fría, a 2-10 °C.",
    propia: false,
    fases: [
      {
        nombre: "Crecimiento",
        clase: "crecimiento",
        perfil: "predefinido:dionaea-crecimiento",
        dias: null,
        tareas: [una("Comprobar que el plato tiene agua de pocas sales", 0, 3), una("Quitar las trampas negras", 7, 14)],
      },
      {
        // El perfil no se aplica: la fase va fuera. Lleva el de crecimiento porque una fase tiene que llevar uno.
        nombre: "Reposo invernal, fuera de la caja",
        clase: "reposo",
        perfil: "predefinido:dionaea-crecimiento",
        dias: null,
        fuera: true,
        tareas: [una("Comprobar que el sustrato sigue húmedo, sin encharcar", 7, 14), una("Comprobar que está entre 2 y 10 °C y con luz", 1, 30)],
      },
    ],
    transiciones: [
      { desde: 0, a: 1, condicion: "fecha", hito: null, fecha: { dia: 1, mes: 11 }, max_vueltas: null, nombre: "Reposo" },
      { desde: 1, a: 0, condicion: "fecha", hito: null, fecha: { dia: 1, mes: 3 }, max_vueltas: null, nombre: "Primavera" },
    ],
  },
  lineal({
    id: "predefinida:cactus-semilla",
    especie: "cactus-semilla",
    tipo: "propagacion",
    nombre: "Cactus de semilla",
    descripcion: "Tres semanas tapados con plástico, a unos 25 °C de día y 20 de noche; cinco días levantando el plástico, y a crecer hasta repicarlos.",
    propia: false,
    fases: [
      {
        nombre: "Germinación tapada",
        clase: "arranque",
        perfil: "predefinido:cactus-germinacion",
        dias: 21,
        tareas: [una("Sembrar en superficie, regar por inmersión y tapar con plástico"), una("Revisar si han nacido y si hay moho", 7, 3)],
      },
      {
        nombre: "Destapado",
        clase: "crecimiento",
        perfil: "predefinido:cactus-plantula",
        dias: 5,
        tareas: [una("Levantar el plástico por los lados, un poco más cada día", 0, 1), una("Quitar el plástico del todo", 4)],
      },
      {
        nombre: "Plántulas para repicar",
        clase: "produccion",
        perfil: "predefinido:cactus-plantula",
        dias: null,
        tareas: [una("Regar con niebla fina, sin encharcar", 0, 2), una("Revisar si alguna se pudre por la base", 2, 3), una("Repicar las que pasen de 1 cm", 30, 30)],
      },
    ],
  }),
  // Diez días tapada, diez de destete y hasta los 30 del ensayo (DAV-V). El destete se aclimata: la
  // web baja la humedad un paso al día, del 94 al 69 % (src/lib/aclimatacion.ts).
  lineal({
    id: "predefinida:in-vitro",
    especie: "in-vitro",
    tipo: "propagacion",
    nombre: "Aclimatación de planta in vitro",
    descripcion: "Diez días tapada, diez bajando la humedad un paso al día, y endurecida a 1,0 kPa hasta trasplantarla.",
    propia: false,
    fases: [
      {
        nombre: "Tapada",
        clase: "arranque",
        perfil: "predefinido:in-vitro-tapada",
        dias: 10,
        tareas: [una("Plantar, regar y tapar bien"), una("Retirar las que se pudran", 2, 2)],
      },
      {
        nombre: "Destete",
        clase: "crecimiento",
        perfil: "predefinido:in-vitro-destete",
        dias: 10,
        aclimatar_dias: 10,
        tareas: [una("Abrir la tapa un poco más cada día", 0, 1), una("Mirar si se mustian: si pasa, cerrar y esperar", 0, 1)],
      },
      {
        nombre: "Endurecida",
        clase: "produccion",
        perfil: "predefinido:in-vitro-endurecida",
        dias: null,
        tareas: [una("Quitar la tapa del todo"), una("Trasplantar las que tengan hoja nueva", 10, 7)],
      },
    ],
  }),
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
  /** Sin él, el de su especie; sin ninguna, una receta nueva es de setas y una que se edita conserva el suyo. */
  tipo?: TipoCultivo;
  /** Clave de la especie; `null`, ninguna. Sin ella, una receta que se edita conserva la suya. */
  especie?: string | null;
  /** Una fase sin `clase` lleva la que se propone por su sitio y el tipo (`proponerClase`). */
  fases: (Omit<FaseReceta, "clase"> & { clase?: ClaseFase })[];
  /** Sin ellas, la receta es una lista: cada fase pasa por días a la siguiente. */
  transiciones?: TransicionReceta[];
}

const unaLinea = (v: string | undefined) => (v ?? "").trim().replace(/\s+/g, " ");

/**
 * Valida una receta: nombre, de 1 a `MAXIMO_FASES` fases, cada una con nombre, un perfil
 * que exista y, si la lleva, una duración entera de 1 a 120 días; y sus transiciones
 * (`validarTransiciones`). Sin transiciones es una lista y solo la última fase puede ir sin
 * duración. Una fase sin clase lleva la propuesta para su sitio y el tipo de la receta (o
 * `tipoActual`, el de su especie o el que ya tenía, si no se dice). Lanza `RecetaInvalida` con un mensaje para la
 * persona.
 */
export function validarReceta(
  datos: DatosReceta,
  db: DatabaseSync = dbCompartida(),
  tipoActual: TipoCultivo = TIPO_POR_DEFECTO,
): Required<Omit<DatosReceta, "tipo" | "especie" | "fases">> & Pick<DatosReceta, "tipo" | "especie"> & { fases: FaseReceta[] } {
  const nombre = unaLinea(datos.nombre);
  if (!nombre) throw new RecetaInvalida("Pon un nombre a la receta.");
  if (nombre.length > LONGITUD_MAXIMA_RECETA.nombre) {
    throw new RecetaInvalida(`El nombre de la receta no puede pasar de ${LONGITUD_MAXIMA_RECETA.nombre} caracteres.`);
  }
  if (datos.tipo !== undefined && !esTipoCultivo(datos.tipo)) throw new RecetaInvalida("Ese tipo de cultivo no existe.");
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
    const clase = f.clase ?? proponerClase(datos.tipo ?? tipoActual, i, datos.fases.length);
    if (!esClaseFase(clase)) throw new RecetaInvalida(`La clase de la fase ${n} («${nombreFase}») no existe: elige una de la lista.`);
    const ultima = i === datos.fases.length - 1;
    if (f.fuera !== undefined && typeof f.fuera !== "boolean") {
      throw new RecetaInvalida(`Di si la fase ${n} («${nombreFase}») se pasa fuera de la caja o dentro.`);
    }
    // Solo la que va fuera lo lleva escrito: las demás quedan como eran.
    const plan = leerPlan(f.aclimatar_dias, f.aclimatar_cada_h);
    if (plan === undefined) throw new RecetaInvalida(`En la fase ${n} («${nombreFase}»): ${MENSAJE_PLAN_INVALIDO}`);
    if (plan && f.fuera === true) {
      throw new RecetaInvalida(`La fase ${n} («${nombreFase}») se pasa fuera de la caja: no se le aplica ningún perfil, así que no hay nada que aclimatar.`);
    }
    const fuera = {
      ...(f.fuera === true ? { fuera: true } : {}),
      ...(plan ? { aclimatar_dias: plan.dias, ...(plan.cada_h === HORAS_DE_FABRICA ? {} : { aclimatar_cada_h: plan.cada_h }) } : {}),
    };
    if (f.dias === null || f.dias === undefined) {
      if (!ultima && !conRamas) {
        throw new RecetaInvalida(`Falta la duración de la fase ${n} («${nombreFase}»): solo la última puede no tenerla.`);
      }
      return { nombre: nombreFase, clase, perfil: f.perfil, dias: null, tareas: validarPlantillas(f.tareas, null, n, nombreFase), ...fuera };
    }
    if (!Number.isInteger(f.dias) || f.dias < DIAS_FASE.min || f.dias > DIAS_FASE.max) {
      throw new RecetaInvalida(
        `La duración de la fase ${n} («${nombreFase}») tiene que ser un número entero de ${DIAS_FASE.min} a ${DIAS_FASE.max} días.`,
      );
    }
    return { nombre: nombreFase, clase, perfil: f.perfil, dias: f.dias, tareas: validarPlantillas(f.tareas, f.dias, n, nombreFase), ...fuera };
  });
  const transiciones = conRamas ? validarTransiciones(datos.transiciones!, fases) : transicionesLineales(fases);
  return { nombre, descripcion, tipo: datos.tipo, especie: datos.especie, fases, transiciones };
}

/**
 * Valida las transiciones de una receta: como mucho `MAXIMO_SALIDAS` por fase; cada una
 * entre dos fases que existan y distintas; las de días, desde una fase con duración; las de
 * fecha, con un día y un mes que existan; las de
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
    if (!CONDICIONES_TRANSICION.includes(t.condicion)) {
      throw new RecetaInvalida(`${mayuscula(cual)} tiene que pasar por días, a mano, al anotar un hito o por fecha.`);
    }
    if (t.condicion === "fecha" && !esFechaAnual(t.fecha)) {
      throw new RecetaInvalida(`Di el día y el mes de ${cual}: tienen que existir (del 1 al 31 y de enero a diciembre).`);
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
    // Solo las de fecha la llevan: las demás quedan como eran (y una lista sigue siendo una lista).
    if (t.condicion === "fecha") limpia.fecha = { dia: t.fecha!.dia, mes: t.fecha!.mes };
    const clave = JSON.stringify([limpia.desde, limpia.a, limpia.condicion, limpia.hito, limpia.fecha ?? null]);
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
  tipo: string;
  especie: string | null;
}

function deFila(f: FilaReceta, db: DatabaseSync): Receta {
  const fases = db
    .prepare("SELECT orden, nombre, clase, perfil, dias, fuera, aclimatar_dias, aclimatar_cada_h FROM receta_fases WHERE receta_id = ? ORDER BY orden")
    .all(f.id) as unknown as (Omit<FaseReceta, "fuera"> & { orden: number; fuera: number; aclimatar_dias: number; aclimatar_cada_h: number })[];
  const plantillas = db
    .prepare("SELECT fase, titulo, tipo, dia, repetir_dias FROM receta_tareas WHERE receta_id = ? ORDER BY fase, orden")
    .all(f.id) as unknown as (PlantillaTarea & { fase: number })[];
  const transiciones = (
    db
      .prepare(
        `SELECT desde, a, condicion, hito_tipo, hito_marca, max_vueltas, nombre, fecha_dia, fecha_mes FROM receta_transiciones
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
      fecha_dia: number | null;
      fecha_mes: number | null;
    }[]
  ).map(
    (t): TransicionReceta => ({
      desde: t.desde,
      a: t.a,
      condicion: t.condicion,
      hito: t.condicion === "hito" ? { tipo: t.hito_tipo, marca: t.hito_marca } : null,
      max_vueltas: t.max_vueltas,
      nombre: t.nombre,
      ...(t.condicion === "fecha" ? { fecha: { dia: Number(t.fecha_dia), mes: Number(t.fecha_mes) } } : {}),
    }),
  );
  return {
    id: `propia:${f.id}`,
    nombre: f.nombre,
    descripcion: f.descripcion,
    propia: true,
    tipo: leerTipoCultivo(f.tipo),
    especie: f.especie,
    transiciones,
    fases: fases.map((x) => ({
      nombre: x.nombre,
      clase: x.clase,
      perfil: x.perfil,
      dias: x.dias,
      tareas: plantillas
        .filter((t) => t.fase === x.orden)
        .map((t) => ({ titulo: t.titulo, tipo: t.tipo, dia: t.dia, repetir_dias: t.repetir_dias })),
      ...(Number(x.fuera) === 1 ? { fuera: true } : {}),
      ...(Number(x.aclimatar_dias) > 0
        ? { aclimatar_dias: Number(x.aclimatar_dias), ...(Number(x.aclimatar_cada_h) === HORAS_DE_FABRICA ? {} : { aclimatar_cada_h: Number(x.aclimatar_cada_h) }) }
        : {}),
    })),
  };
}

export function listarRecetasPropias(db: DatabaseSync = dbCompartida()): Receta[] {
  const filas = db.prepare("SELECT id, nombre, descripcion, tipo, especie FROM recetas ORDER BY nombre COLLATE NOCASE, id").all();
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
 * El tipo y la especie con los que se guarda una receta: los pedidos o, sin ellos, los que
 * tenía. La especie tiene que existir (salvo la que ya llevaba, que puede estar en la papelera)
 * y ser del mismo tipo que la receta; sin tipo pedido, la receta toma el de su especie.
 */
function tipoYEspecie(
  pedido: Pick<DatosReceta, "tipo" | "especie">,
  previa: Pick<FilaReceta, "tipo" | "especie"> | null,
  db: DatabaseSync,
): { tipo: TipoCultivo; especie: string | null } {
  const especie = pedido.especie === undefined ? (previa?.especie ?? null) : pedido.especie;
  const ficha = especieDeReceta({ especie }, catalogoEspecies(db));
  if (especie !== null && !ficha && especie !== previa?.especie) {
    throw new RecetaInvalida("Esa especie no existe: elige una de la lista o ninguna.");
  }
  const tipo = pedido.tipo ?? ficha?.tipo ?? leerTipoCultivo(previa?.tipo);
  if (ficha && ficha.tipo !== tipo) {
    throw new RecetaInvalida(
      `La especie «${ficha.nombre}» es de tipo ${nombreTipo(ficha.tipo).toLowerCase()} y la receta, de tipo ${nombreTipo(tipo).toLowerCase()}: cambia una de las dos cosas.`,
    );
  }
  return { tipo, especie };
}

/**
 * Guarda una receta propia: con `id`, sustituye a esa (nombre, descripción, fases y
 * transiciones); sin él, crea una. Sin transiciones, la receta es una lista. No deja repetir
 * un nombre, tampoco el de una predefinida.
 */
export function guardarReceta(datos: DatosReceta, id: number | null = null, db: DatabaseSync = dbCompartida()): Receta {
  const previa =
    id === null ? null : (db.prepare("SELECT tipo, especie FROM recetas WHERE id = ?").get(id) as Pick<FilaReceta, "tipo" | "especie"> | undefined);
  // Sin tipo pedido, el de su especie o el que tenía: con él se propone la clase de las fases.
  const ficha = especieDeReceta({ especie: datos.especie === undefined ? (previa?.especie ?? null) : datos.especie }, catalogoEspecies(db));
  const r = validarReceta(datos, db, ficha?.tipo ?? leerTipoCultivo(previa?.tipo));
  if (RECETAS_PREDEFINIDAS.some((p) => p.nombre.toLowerCase() === r.nombre.toLowerCase())) {
    throw new RecetaInvalida(`«${r.nombre}» es una receta predefinida; elige otro nombre.`);
  }
  if (previa === undefined) throw new RecetaInvalida("Esa receta ya no existe.");
  const { tipo, especie } = tipoYEspecie(r, previa, db);
  const otra = db.prepare("SELECT id FROM recetas WHERE nombre = ?").get(r.nombre) as { id: number } | undefined;
  if (otra && otra.id !== id) throw new RecetaInvalida(`Ya hay una receta que se llama «${r.nombre}».`);

  // Entera o nada; dentro de una transacción ya abierta (src/lib/receta-de-cultivo.ts, que crea
  // antes sus perfiles), se suma a ella.
  return enTransaccion(db, () => {
    let recetaId = id;
    if (recetaId === null) {
      const alta = db
        .prepare("INSERT INTO recetas (nombre, descripcion, tipo, especie) VALUES (?, ?, ?, ?)")
        .run(r.nombre, r.descripcion, tipo, especie);
      recetaId = Number(alta.lastInsertRowid);
    } else {
      db.prepare(
        "UPDATE recetas SET nombre = ?, descripcion = ?, tipo = ?, especie = ?, actualizada_en = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
      ).run(r.nombre, r.descripcion, tipo, especie, recetaId);
      db.prepare("DELETE FROM receta_fases WHERE receta_id = ?").run(recetaId);
      db.prepare("DELETE FROM receta_tareas WHERE receta_id = ?").run(recetaId);
      db.prepare("DELETE FROM receta_transiciones WHERE receta_id = ?").run(recetaId);
    }
    const insertar = db.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, clase, perfil, dias, fuera, aclimatar_dias, aclimatar_cada_h) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const insertarTarea = db.prepare(
      "INSERT INTO receta_tareas (receta_id, fase, orden, titulo, tipo, dia, repetir_dias) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    r.fases.forEach((f, i) => {
      insertar.run(recetaId, i, f.nombre, f.clase, f.perfil, f.dias, f.fuera ? 1 : 0, f.aclimatar_dias ?? 0, f.aclimatar_cada_h ?? HORAS_DE_FABRICA);
      (f.tareas ?? []).forEach((t, j) => insertarTarea.run(recetaId, i, j, t.titulo, t.tipo, t.dia, t.repetir_dias));
    });
    const insertarTransicion = db.prepare(
      `INSERT INTO receta_transiciones (receta_id, desde, orden, a, condicion, hito_tipo, hito_marca, max_vueltas, nombre, fecha_dia, fecha_mes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    r.transiciones.forEach((t) => {
      const orden = r.transiciones.filter((x) => x.desde === t.desde).indexOf(t);
      insertarTransicion.run(
        recetaId,
        t.desde,
        orden,
        t.a,
        t.condicion,
        t.hito?.tipo ?? null,
        t.hito?.marca ?? null,
        t.max_vueltas,
        t.nombre,
        t.fecha?.dia ?? null,
        t.fecha?.mes ?? null,
      );
    });
    return buscarReceta(`propia:${recetaId}`, db)!;
  });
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
 * Nombre libre para la copia de una receta: «Gírgola (copia)», o «(copia 2)», «(copia 3)»…
 * si ya está cogido; recortando el original para no pasar del largo máximo.
 */
export function nombreDeCopia(nombre: string, ocupados: string[]): string {
  const cogidos = new Set(ocupados.map((x) => x.toLowerCase()));
  for (let n = 1; ; n++) {
    const sufijo = n === 1 ? " (copia)" : ` (copia ${n})`;
    const base = nombre.slice(0, LONGITUD_MAXIMA_RECETA.nombre - sufijo.length).trimEnd();
    const candidato = `${base}${sufijo}`;
    if (!cogidos.has(candidato.toLowerCase())) return candidato;
  }
}

/**
 * Duplica una receta (predefinida o propia) como propia, con sus fases, sus tareas y sus
 * transiciones, para adaptarla. Devuelve la copia.
 */
export function duplicarReceta(id: string, db: DatabaseSync = dbCompartida()): Receta {
  const origen = buscarReceta(id, db);
  if (!origen) throw new RecetaInvalida("Esa receta ya no existe.");
  const nombre = nombreDeCopia(
    origen.nombre,
    listarRecetas(db).map((r) => r.nombre),
  );
  return guardarReceta(
    {
      nombre,
      descripcion: origen.descripcion.slice(0, LONGITUD_MAXIMA_RECETA.descripcion),
      tipo: origen.tipo,
      // Una especie que está en la papelera no pasa a la copia.
      especie: especieDeReceta(origen, catalogoEspecies(db))?.clave ?? null,
      fases: origen.fases.map((f) => ({ ...f, tareas: f.tareas ?? [] })),
      transiciones: esLineal(origen) ? undefined : origen.transiciones,
    },
    null,
    db,
  );
}

/** Meses que se puede mover el calendario de una receta: de 1 a 11 (6, el hemisferio sur). */
export const DESFASE_MESES = { min: 1, max: 11 } as const;

/**
 * Mueve `meses` meses más tarde todas las salidas por fecha de una receta (hemisferio sur: 6;
 * un ciclo adelantado dos meses: 10). Una propia cambia en su sitio; de una predefinida se
 * guarda una copia propia con el calendario movido. Los cambios de fase que ya estén
 * programados en un cultivo no se tocan, como al editar la receta.
 */
export function desfasarReceta(id: string, meses: number, db: DatabaseSync = dbCompartida()): Receta {
  const origen = buscarReceta(id, db);
  if (!origen) throw new RecetaInvalida("Esa receta ya no existe.");
  if (!Number.isInteger(meses) || meses < DESFASE_MESES.min || meses > DESFASE_MESES.max) {
    throw new RecetaInvalida(`El calendario se mueve de ${DESFASE_MESES.min} a ${DESFASE_MESES.max} meses.`);
  }
  if (!sigueElAnio(origen)) throw new RecetaInvalida(`«${origen.nombre}» no tiene ninguna salida por fecha: no hay calendario que mover.`);
  const propio = idPropio(origen.id);
  const nombre =
    propio !== null
      ? origen.nombre
      : nombreDeCopia(
          origen.nombre,
          listarRecetas(db).map((r) => r.nombre),
        );
  return guardarReceta(
    {
      nombre,
      descripcion: origen.descripcion.slice(0, LONGITUD_MAXIMA_RECETA.descripcion),
      tipo: origen.tipo,
      especie: especieDeReceta(origen, catalogoEspecies(db))?.clave ?? null,
      fases: origen.fases.map((f) => ({ ...f, tareas: f.tareas ?? [] })),
      transiciones: moverCalendario(origen.transiciones, meses),
    },
    propio,
    db,
  );
}

/**
 * «Incubación 14 días → Fructificación», para las listas y el selector. En una receta con
 * ramas, las fases sin duración dicen hasta cuándo («hasta la cosecha») y, si vuelve atrás,
 * se avisa al final («con vueltas»).
 */
export function resumenReceta(receta: Pick<Receta, "fases"> & Partial<Pick<Receta, "transiciones">>): string {
  const conRamas = receta.transiciones !== undefined && !esLineal({ fases: receta.fases, transiciones: receta.transiciones });
  const texto = receta.fases
    .map((f, i) => {
      const fuera = f.fuera ? "fuera de la caja, " : "";
      if (f.dias !== null) return `${f.nombre} ${f.dias} ${f.dias === 1 ? "día" : "días"}${f.fuera ? " (fuera de la caja)" : ""}`;
      if (conRamas) return `${f.nombre} (${fuera}${hastaCuando({ transiciones: receta.transiciones! }, i)})`;
      return f.fuera ? `${f.nombre} (fuera de la caja)` : f.nombre;
    })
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

/** Para comparar nombres de fase enteros, sin mayúsculas ni tildes. */
const mismoNombre = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/**
 * La clase de las fases que ha vivido un cultivo, a partir del nombre con el que quedaron en su
 * diario: la de la fase de receta de cada cambio programado (`nodoDe`, también si después
 * siguió otra receta) y, para las anotadas a mano, la de la fase de su receta que se llama
 * igual. `null` si no es una fase de receta: sin receta no hay clase.
 */
export function clasesPorNombre(
  cultivo: { receta: string | null },
  programaciones: Pick<Programacion, "fase" | "nodo" | "receta" | "estado" | "vuelta">[],
  recetas: readonly Receta[],
): (nombre: string) => ClaseFase | null {
  const clases = new Map<string, ClaseFase>();
  const recetaDe = (nombre: string | null) => recetas.find((r) => r.nombre === nombre);
  for (const p of programaciones) {
    const receta = recetaDe(p.receta ?? cultivo.receta);
    if (p.fase === null || p.estado === "cancelada" || !receta) continue;
    const nodo = nodoDe(p, receta);
    if (nodo !== null) clases.set(mismoNombre(etiquetaFase(p.fase, p.vuelta)), receta.fases[nodo].clase);
  }
  for (const f of recetaDe(cultivo.receta)?.fases ?? []) {
    if (!clases.has(mismoNombre(f.nombre))) clases.set(mismoNombre(f.nombre), f.clase);
  }
  return (nombre) => clases.get(mismoNombre(nombre)) ?? null;
}

/** Si una transición se puede seguir ya: sin límite de vueltas, o con la fase destino por debajo. */
export function transicionDisponible(t: TransicionReceta, vueltas: Map<number, number>): boolean {
  return t.max_vueltas === null || (vueltas.get(t.a) ?? 0) < t.max_vueltas;
}

/**
 * Empieza un cultivo con una receta: lo crea, apunta el nombre de la receta y programa sus
 * cambios de fase por el camino por días o por fecha desde la primera (`cadenaPorDias`), o
 * desde `faseInicial` si se dice; sin decirla, una receta que sigue el año empezada a mitad de
 * temporada arranca en la fase que toca por la fecha del inicio (`faseQueToca`). La fase que toca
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
  faseInicial: number | null = null,
): { cultivo: Cultivo; programaciones: Programacion[] } {
  const receta = buscarReceta(recetaId, db);
  if (!receta) throw new RecetaInvalida("Esa receta ya no existe: elige otra o empieza el cultivo sin receta.");
  if (faseInicial !== null && (!Number.isInteger(faseInicial) || faseInicial < 0 || faseInicial >= receta.fases.length)) {
    throw new RecetaInvalida(`La fase en la que empieza no es de la receta «${receta.nombre}»: elige una de la lista.`);
  }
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
    // Sin decirla, la que toca por la fecha: en una receta que no sigue el año, la primera.
    const cadena = cadenaPorDias(receta, faseInicial ?? faseQueToca(receta, cultivo.inicio, zona), cultivo.inicio, zona);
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
          fase: { nombre: f.nombre, dias: f.dias, nodo: paso.nodo, vuelta: paso.vuelta, receta: receta.nombre, fuera: f.fuera === true },
          aclimatar: planDeFase(f),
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
    /** Clase de la fase; `null` si no se sabe cuál es de la receta. */
    clase: ClaseFase | null;
    /** Vuelta en la fase, desde 1. */
    vuelta: number;
    /** Día de la fase, desde 1. */
    dia: number;
    /** Días que dura; `null` si no tiene fin. */
    de: number | null;
    /** Estado de su programación: `pendiente` = el perfil aún no se ha aplicado; `fallida` = no se pudo. */
    estado: Programacion["estado"];
    /**
     * Sin duración: hasta cuándo («hasta la cosecha», «hasta el cierre», «hasta el 1 de marzo» si
     * el cambio siguiente ya tiene fecha); `null` si tiene duración o no se sabe.
     */
    hasta: string | null;
    /** La fase se pasa fuera de la caja: no se aplica su perfil. */
    fuera: boolean;
  } | null;
  /** Fase siguiente y cuándo está programada (segundos Unix), o `null`. `fuera`: se pasa fuera de la caja. */
  siguiente: { nombre: string; cuando: number; fuera: boolean } | null;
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
          t.desde === nodo && (t.condicion === "manual" || t.condicion === "hito") && transicionDisponible(t, vueltas)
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
          clase: receta && nodo !== null ? receta.fases[nodo].clase : null,
          vuelta: actual.vuelta ?? 1,
          dia: Math.max(dia, 1),
          de: actual.fase_dias,
          estado: actual.estado,
          hasta:
            actual.fase_dias !== null
              ? null
              : siguiente
                ? `hasta el ${textoFecha(partesLocales(siguiente.cuando, zona))}`
                : receta && nodo !== null && salidasDe(receta, nodo).some((t) => !esAutomatica(t))
                  ? hastaCuando(receta, nodo)
                  : null,
          fuera: Number(actual.fuera) === 1,
        }
      : null,
    siguiente: siguiente
      ? { nombre: etiquetaFase(siguiente.fase!, siguiente.vuelta), cuando: siguiente.cuando, fuera: Number(siguiente.fuera) === 1 }
      : null,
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
  /** Sin duración, hasta cuándo («hasta la cosecha», «hasta el 1 de marzo»), si lo dice su receta. */
  hasta?: string | null;
  /** La fase se pasa fuera de la caja (un reposo en una ventana fría): no se aplica su perfil. */
  fuera?: boolean;
}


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
  if (actual) return faseDeLinea(actual);
  const anotada = db
    .prepare(
      "SELECT ts, texto FROM anotaciones WHERE cultivo_id = ? AND tipo = 'fase' AND borrada_en IS NULL AND ts <= ? ORDER BY ts DESC, id DESC LIMIT 1",
    )
    .get(cultivo.id, ahora_s) as { ts: number; texto: string } | undefined;
  return faseAnotada(anotada, ahora_s, zona);
}

function faseDeLinea(actual: NonNullable<LineaDeTiempo["actual"]>): FaseCultivo {
  return { nombre: actual.nombre, dia: actual.dia, de: actual.de, hasta: actual.hasta, ...(actual.fuera ? { fuera: true } : {}) };
}

function faseAnotada(anotada: { ts: number; texto: string } | undefined, ahora_s: number, zona: string): FaseCultivo {
  if (!anotada) return { nombre: "Inicio", dia: null, de: null };
  // Solo el nombre corto, sin la puntuación final (detrás va «, día N.») ni la nota.
  const { nombre } = partirTextoFase(anotada.texto);
  return { nombre, dia: diasTranscurridos(anotada.ts, ahora_s, zona) + 1, de: null };
}

/**
 * La línea de tiempo de varios cultivos, por id, leyendo las programaciones y las recetas una
 * sola vez: las páginas que enseñan todas las cajas no hacen una consulta por cultivo.
 */
export function lineasDeTiempo(
  cultivos: readonly (Pick<Cultivo, "id"> & { receta?: string | null })[],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): Map<number, LineaDeTiempo | null> {
  if (cultivos.length === 0) return new Map();
  const recetas = new Map<string, Receta>();
  // La primera de cada nombre, como `recetaPorNombre`.
  for (const r of listarRecetas(db)) if (!recetas.has(r.nombre)) recetas.set(r.nombre, r);
  const programaciones = programacionesDeCultivos(cultivos.map((c) => c.id), db);
  return new Map(
    cultivos.map((c) => [c.id, lineaDeTiempo(programaciones.get(c.id)!, ahora_s, zona, c.receta ? (recetas.get(c.receta) ?? null) : null)]),
  );
}

/** `faseDelCultivo` de varios cultivos, por id, con las mismas consultas sean dos o cien. */
export function fasesDeCultivos(
  cultivos: readonly (Pick<Cultivo, "id" | "inicio"> & { receta?: string | null })[],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): Map<number, FaseCultivo> {
  const lineas = lineasDeTiempo(cultivos, ahora_s, zona, db);
  const sinLinea = cultivos.filter((c) => !lineas.get(c.id)?.actual).map((c) => c.id);
  const anotadas = new Map<number, { ts: number; texto: string }>();
  if (sinLinea.length > 0) {
    const filas = db
      .prepare(
        `SELECT cultivo_id, ts, texto FROM anotaciones
          WHERE cultivo_id IN (SELECT value FROM json_each(?)) AND tipo = 'fase' AND borrada_en IS NULL AND ts <= ? ORDER BY ts, id`,
      )
      .all(JSON.stringify(sinLinea), ahora_s) as { cultivo_id: number; ts: number; texto: string }[];
    // Por orden de fecha: se queda la última.
    for (const f of filas) anotadas.set(Number(f.cultivo_id), f);
  }
  return new Map(
    cultivos.map((c) => {
      const actual = lineas.get(c.id)?.actual;
      return [c.id, actual ? faseDeLinea(actual) : faseAnotada(anotadas.get(c.id), ahora_s, zona)];
    }),
  );
}
