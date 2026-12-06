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

import type { DatabaseSync } from "node:sqlite";
import { crearCultivo, diasTranscurridos, type Cultivo, type DatosCultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { listarPerfiles } from "./perfiles";
import { listarProgramaciones, programar, type Programacion } from "./programaciones";
import { instanteLocal, partesLocales } from "./zona-horaria";

export interface FaseReceta {
  nombre: string;
  /** Id del perfil: `predefinido:<clave>` o `propio:<id>`. */
  perfil: string;
  /** Días que dura; `null` (solo la última) = hasta que se cierre el cultivo. */
  dias: number | null;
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
/** Hora de reloj (en la zona de la web) a la que se programan los cambios de fase de una receta. */
export const HORA_CAMBIO_DE_FASE = 9;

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
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14 },
      { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null },
    ],
  },
  {
    id: "predefinida:melena",
    nombre: "Melena de león",
    descripcion: "Hericium en serrín enriquecido: unas tres semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 21 },
      { nombre: "Fructificación", perfil: "predefinido:melena", dias: null },
    ],
  },
  {
    id: "predefinida:shiitake",
    nombre: "Shiitake",
    descripcion: "Lentinula en bloque de serrín: colonización larga, con el pardeado incluido.",
    propia: false,
    fases: [
      { nombre: "Incubación y pardeado", perfil: "predefinido:incubacion", dias: 60 },
      { nombre: "Fructificación", perfil: "predefinido:shiitake", dias: null },
    ],
  },
  // Una por cada especie del catálogo (src/lib/especies.ts) que no tenía la suya.
  {
    id: "predefinida:girgola-verano",
    nombre: "Gírgola de verano",
    descripcion: "Pleurotus pulmonarius en paja o serrín: coloniza deprisa con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12 },
      { nombre: "Fructificación", perfil: "predefinido:girgola-verano", dias: null },
    ],
  },
  {
    id: "predefinida:cardo",
    nombre: "Seta de cardo",
    descripcion: "Pleurotus eryngii en serrín enriquecido: unas dos semanas y media de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 16 },
      { nombre: "Fructificación", perfil: "predefinido:cardo", dias: null },
    ],
  },
  {
    id: "predefinida:girgola-rosa",
    nombre: "Gírgola rosa",
    descripcion: "Pleurotus djamor en paja: colonización rápida con calor, unas dos semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12 },
      { nombre: "Fructificación", perfil: "predefinido:girgola-rosa", dias: null },
    ],
  },
  {
    id: "predefinida:girgola-amarilla",
    nombre: "Gírgola amarilla",
    descripcion: "Pleurotus citrinopileatus en paja o serrín: unas dos semanas de colonización.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 12 },
      { nombre: "Fructificación", perfil: "predefinido:girgola-amarilla", dias: null },
    ],
  },
  {
    id: "predefinida:reishi",
    nombre: "Reishi",
    descripcion: "Ganoderma en serrín enriquecido: unas tres semanas de colonización y una fructificación lenta.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 21 },
      { nombre: "Fructificación", perfil: "predefinido:reishi", dias: null },
    ],
  },
  {
    id: "predefinida:chopo",
    nombre: "Seta de chopo",
    descripcion: "Cyclocybe aegerita en serrín enriquecido: colonización algo lenta, unas cuatro semanas.",
    propia: false,
    fases: [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 28 },
      { nombre: "Fructificación", perfil: "predefinido:chopo", dias: null },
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
  fases: { nombre: string; perfil: string; dias: number | null }[];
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
      return { nombre: nombreFase, perfil: f.perfil, dias: null };
    }
    if (!Number.isInteger(f.dias) || f.dias < DIAS_FASE.min || f.dias > DIAS_FASE.max) {
      throw new RecetaInvalida(
        `La duración de la fase ${n} («${nombreFase}») tiene que ser un número entero de ${DIAS_FASE.min} a ${DIAS_FASE.max} días.`,
      );
    }
    return { nombre: nombreFase, perfil: f.perfil, dias: f.dias };
  });
  return { nombre, descripcion, fases };
}

interface FilaReceta {
  id: number;
  nombre: string;
  descripcion: string;
}

function deFila(f: FilaReceta, db: DatabaseSync): Receta {
  const fases = db
    .prepare("SELECT nombre, perfil, dias FROM receta_fases WHERE receta_id = ? ORDER BY orden")
    .all(f.id) as unknown as FaseReceta[];
  return {
    id: `propia:${f.id}`,
    nombre: f.nombre,
    descripcion: f.descripcion,
    propia: true,
    fases: fases.map((x) => ({ nombre: x.nombre, perfil: x.perfil, dias: x.dias })),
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
    }
    const insertar = db.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (?, ?, ?, ?, ?)");
    r.fases.forEach((f, i) => insertar.run(recetaId, i, f.nombre, f.perfil, f.dias));
    db.exec("COMMIT");
    return buscarReceta(`propia:${recetaId}`, db)!;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Borra una receta propia (sus fases van con ella). Los cultivos que la usaron no cambian. */
export function eliminarReceta(id: number, db: DatabaseSync = dbCompartida()): boolean {
  return Number(db.prepare("DELETE FROM recetas WHERE id = ?").run(id).changes) > 0;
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
