// Recetas de cultivo: una lista ordenada de fases, cada una con un nombre, un perfil
// (src/lib/perfiles.ts) y una duración en días; la última puede no tener duración. Las
// predefinidas están aquí; las propias, en las tablas `recetas` y `receta_fases`.
//
// Al empezar un cultivo con una receta se deja una programación por fase
// (src/lib/programaciones.ts): la fase en la que cae «ahora» se programa para ya y las
// siguientes para las 09:00 (hora de la zona) del día en que les toca, contando los días
// desde el inicio del cultivo. Aquí no se habla con la estación: el planificador las
// aplica y reintenta como cualquier otro cambio de fase programado, y por tanto tampoco
// se tocan los tiempos máximos. Cerrar el cultivo cancela las que queden pendientes.
//
// La receta se copia al cultivo al empezarlo (su nombre en `cultivos.receta` y cada fase
// en su programación): editarla o borrarla después no cambia los cultivos ya empezados.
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
  /** Días que dura; `null` (solo la última) = hasta que se cierre el cultivo. */
  dias: number | null;
  /** Tareas que se crean al entrar en la fase; sin ellas (o vacía), ninguna. */
  tareas?: PlantillaTarea[];
}

export interface Receta {
  /** `predefinida:<clave>` o `propia:<id>`. */
  id: string;
  nombre: string;
  descripcion: string;
  propia: boolean;
  fases: FaseReceta[];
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
  {
    id: "predefinida:girgola",
    nombre: "Gírgola",
    descripcion: "Pleurotus en paja o serrín: dos semanas de colonización y a fructificar.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:melena",
    nombre: "Melena de león",
    descripcion: "Hericium en serrín enriquecido: unas tres semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 21, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:melena", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:shiitake",
    nombre: "Shiitake",
    descripcion: "Lentinula en bloque de serrín: colonización larga, con el pardeado incluido.",
    propia: false,
    fases: [
      { nombre: "Incubación y pardeado", perfil: "predefinido:incubacion", dias: 60, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:shiitake", dias: null, tareas: FRUCTIFICACION_BLOQUE },
    ],
  },
  // Una por cada especie del catálogo (src/lib/especies.ts) que no tenía la suya.
  {
    id: "predefinida:girgola-verano",
    nombre: "Gírgola de verano",
    descripcion: "Pleurotus pulmonarius en paja o serrín: coloniza deprisa con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola-verano", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:cardo",
    nombre: "Seta de cardo",
    descripcion: "Pleurotus eryngii en serrín enriquecido: unas dos semanas y media de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 16, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:cardo", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:girgola-rosa",
    nombre: "Gírgola rosa",
    descripcion: "Pleurotus djamor en paja: colonización rápida con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola-rosa", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:girgola-amarilla",
    nombre: "Gírgola amarilla",
    descripcion: "Pleurotus citrinopileatus en paja o serrín: unas dos semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12, tareas: REVISAR_CONTAMINACION },
      { nombre: "Fructificación", perfil: "predefinido:girgola-amarilla", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:reishi",
    nombre: "Reishi",
    descripcion: "Ganoderma en serrín enriquecido: unas tres semanas de colonización y una fructificación lenta.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 21, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:reishi", dias: null, tareas: FRUCTIFICACION_BOLSA },
    ],
  },
  {
    id: "predefinida:chopo",
    nombre: "Seta de chopo",
    descripcion: "Cyclocybe aegerita en serrín enriquecido: colonización algo lenta, unas cuatro semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 28, tareas: [...REVISAR_CONTAMINACION, ...REVISION_LARGA] },
      { nombre: "Fructificación", perfil: "predefinido:chopo", dias: null, tareas: FRUCTIFICACION_BOLSA },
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
}

const unaLinea = (v: string | undefined) => (v ?? "").trim().replace(/\s+/g, " ");

/**
 * Valida una receta: nombre, de 1 a `MAXIMO_FASES` fases, cada una con nombre, un perfil
 * que exista y una duración entera de 1 a 120 días (solo la última puede ir sin ella).
 * Lanza `RecetaInvalida` con un mensaje para la persona.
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
      if (!ultima) {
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
  return { nombre, descripcion, fases };
}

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
  return {
    id: `propia:${f.id}`,
    nombre: f.nombre,
    descripcion: f.descripcion,
    propia: true,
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
 * Guarda una receta propia: con `id`, sustituye a esa (nombre, descripción y fases); sin
 * él, crea una. No deja repetir un nombre, tampoco el de una predefinida.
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
    }
    const insertar = db.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (?, ?, ?, ?, ?)");
    const insertarTarea = db.prepare(
      "INSERT INTO receta_tareas (receta_id, fase, orden, titulo, tipo, dia, repetir_dias) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    r.fases.forEach((f, i) => {
      insertar.run(recetaId, i, f.nombre, f.perfil, f.dias);
      (f.tareas ?? []).forEach((t, j) => insertarTarea.run(recetaId, i, j, t.titulo, t.tipo, t.dia, t.repetir_dias));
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

/** «Incubación 14 días → Fructificación», para las listas y el selector. */
export function resumenReceta(receta: Pick<Receta, "fases">): string {
  return receta.fases
    .map((f) => (f.dias === null ? f.nombre : `${f.nombre} ${f.dias} ${f.dias === 1 ? "día" : "días"}`))
    .join(" → ");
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
 * Empieza un cultivo con una receta: lo crea, apunta el nombre de la receta y deja una
 * programación por fase. La fase que toca ahora se programa para ya (el planificador la
 * aplica en su siguiente vuelta) y las posteriores, para su fecha. Si el inicio del
 * cultivo es anterior a hoy, las fases que ya habrían terminado no se programan. O se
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
    const calendario = calendarioDeReceta(receta.fases, cultivo.inicio, zona);
    // La fase en curso: la última que ya ha empezado (la primera, si el inicio aún no ha llegado).
    let actual = 0;
    calendario.forEach((f, i) => {
      if (f.empieza <= ahora_s) actual = i;
    });
    const programaciones = calendario.slice(actual).map((f, i) =>
      programar(
        cultivo.id,
        { perfil: f.perfil, cuando: i === 0 ? ahora_s : f.empieza, fase: { nombre: f.nombre, dias: f.dias } },
        ahora_s,
        db,
      ),
    );
    // Las tareas de la fase en la que entra, contando desde cuando empezó de verdad.
    crearTareasDeFase(cultivo.id, calendario[actual], calendario[actual].empieza, programaciones[0].id, zona, ahora_s, db);
    db.exec("COMMIT");
    return { cultivo: { ...cultivo, receta: receta.nombre }, programaciones };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export interface LineaDeTiempo {
  /** Fase en la que está el cultivo, o `null` si aún no ha empezado ninguna. */
  actual: {
    nombre: string;
    /** Día de la fase, desde 1. */
    dia: number;
    /** Días que dura; `null` si no tiene fin. */
    de: number | null;
    /** Estado de su programación: `pendiente` = el perfil aún no se ha aplicado; `fallida` = no se pudo. */
    estado: Programacion["estado"];
  } | null;
  /** Fase siguiente y cuándo está programada (segundos Unix), o `null`. */
  siguiente: { nombre: string; cuando: number } | null;
}

/**
 * Fase actual y siguiente de un cultivo, sacadas de las programaciones que dejó su receta
 * (las canceladas no cuentan). `null` si no tiene ninguna.
 */
export function lineaDeTiempo(programaciones: Programacion[], ahora_s: number, zona: string): LineaDeTiempo | null {
  const fases = programaciones
    .filter((p) => p.fase !== null && p.estado !== "cancelada")
    .sort((a, b) => a.cuando - b.cuando || a.id - b.id);
  if (fases.length === 0) return null;
  const pasadas = fases.filter((p) => p.cuando <= ahora_s);
  const actual = pasadas.at(-1) ?? null;
  const siguiente = fases.find((p) => p.cuando > ahora_s) ?? null;
  let dia = actual ? diasTranscurridos(actual.cuando, ahora_s, zona) + 1 : 0;
  if (actual && actual.fase_dias !== null) {
    // Con duración y siguiente fase, se cuenta hacia atrás desde el cambio: vale también
    // para un cultivo que se dio de alta con la fase ya empezada.
    if (siguiente) dia = actual.fase_dias - diasTranscurridos(ahora_s, siguiente.cuando, zona) + 1;
    dia = Math.min(Math.max(dia, 1), actual.fase_dias);
  }
  return {
    actual: actual ? { nombre: actual.fase!, dia: Math.max(dia, 1), de: actual.fase_dias, estado: actual.estado } : null,
    siguiente: siguiente ? { nombre: siguiente.fase!, cuando: siguiente.cuando } : null,
  };
}

/** Fase de un cultivo en curso, para su tarjeta: nombre, día de la fase y cuántos dura. */
export interface FaseCultivo {
  nombre: string;
  /** Día de la fase, desde 1; `null` en «Inicio» (sería el mismo que el del cultivo). */
  dia: number | null;
  /** Días que dura, si se sabe (fase de receta con duración). */
  de: number | null;
}

/** Largo máximo del nombre de una fase sacado de una anotación libre. */
const LARGO_FASE = 60;

/**
 * Fase en la que está un cultivo: la de su receta si ya ha empezado alguna
 * (`lineaDeTiempo`); si no, el último cambio de fase anotado en el diario; y si tampoco
 * hay, «Inicio», como llama «Clima del cultivo» al tramo anterior al primer cambio.
 */
export function faseDelCultivo(
  cultivo: Pick<Cultivo, "id" | "inicio">,
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): FaseCultivo {
  const actual = lineaDeTiempo(listarProgramaciones(cultivo.id, db), ahora_s, zona)?.actual;
  if (actual) return { nombre: actual.nombre, dia: actual.dia, de: actual.de };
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
