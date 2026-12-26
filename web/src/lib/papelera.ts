// Papelera: lo que se borra y se puede recuperar. Las tareas, las anotaciones del diario
// (con sus fotos), los cambios de fase que se cancelan desde la web y las especies propias no se
// borran al momento: se marcan con `borrada_en` (segundos Unix) y dejan de verse en las listas, los
// totales, las búsquedas y las exportaciones. Están en `/sistema/papelera` durante
// `DIAS_PAPELERA` días, de donde se recuperan o se borran del todo; pasado ese plazo los
// borra el mantenimiento diario (src/lib/mantenimiento-historico.ts).
//
// Las fotos de una anotación van dentro de la base (tabla `fotos`) y se quedan mientras la
// anotación esté en la papelera: se borran con ella (ON DELETE CASCADE) al purgarla o al
// borrarla del todo, no antes.
//
// Lo que se borra con un cultivo o con una estación (irreversible, con su confirmación) se
// lleva también lo suyo de la papelera.

import type { DatabaseSync } from "node:sqlite";
import type { Anotacion } from "./cultivos";
import { db as dbCompartida } from "./db";
import { especieConNombre } from "./especies-propias";
import { avisarCambio } from "./en-vivo-servidor";
import { MARGEN_REINTENTO_S, type Programacion } from "./programaciones";
import type { TipoPapelera } from "./papelera-tipos";
import type { Tarea } from "./tareas";
import type { TipoCultivo } from "./tipo-cultivo";

export { TITULOS_PAPELERA, esTipoPapelera, type TipoPapelera } from "./papelera-tipos";

/** Días que lo borrado sigue en la papelera antes de borrarse de verdad. */
export const DIAS_PAPELERA = 30;
const DIA_S = 86_400;

/** La tabla de cada tipo. */
const TABLAS: Record<TipoPapelera, "tareas" | "anotaciones" | "programaciones" | "especies"> = {
  tarea: "tareas",
  anotacion: "anotaciones",
  fase: "programaciones",
  especie: "especies",
};

/** Lo que no se puede recuperar (y por qué), para decírselo a quien lo pide. */
export class PapeleraInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "PapeleraInvalida";
  }
}

export interface TareaBorrada extends Tarea {
  borrada_en: number;
  cultivo_nombre: string | null;
  estacion_nombre: string | null;
}

export interface AnotacionBorrada extends Anotacion {
  borrada_en: number;
  cultivo_nombre: string;
  /** Fotos que tiene: se recuperan con ella y se borran con ella. */
  fotos: number;
}

export interface FaseBorrada extends Programacion {
  borrada_en: number;
  cultivo_nombre: string;
  /** El cultivo está cerrado: ya no se le pueden programar cambios. */
  cultivo_cerrado: boolean;
}

export interface EspecieBorrada {
  id: number;
  nombre: string;
  cientifico: string;
  tipo: TipoCultivo;
  borrada_en: number;
  /** Recetas que la llevan: vuelven a verse con ella al recuperarla, o se quedan sin especie al borrarla del todo. */
  recetas: number;
}

export interface Papelera {
  tareas: TareaBorrada[];
  anotaciones: AnotacionBorrada[];
  fases: FaseBorrada[];
  especies: EspecieBorrada[];
  total: number;
}

const ahoraReal = () => Math.floor(Date.now() / 1000);

/** Segundos Unix a partir de los cuales lo borrado sigue en la papelera. */
function corte(ahora_s: number, dias: number): number {
  return ahora_s - dias * DIA_S;
}

/** Lo que hay en la papelera, por tipo y de lo borrado más recientemente a lo más antiguo. */
export function listarPapelera(ahora_s: number = ahoraReal(), db: DatabaseSync = dbCompartida()): Papelera {
  const desde = corte(ahora_s, DIAS_PAPELERA);
  const tareas = db
    .prepare(
      `SELECT t.*, c.nombre AS cultivo_nombre, e.nombre AS estacion_nombre
         FROM tareas t
         LEFT JOIN cultivos c ON c.id = t.cultivo_id
         LEFT JOIN estaciones e ON e.id = t.estacion_id
        WHERE t.borrada_en > ? ORDER BY t.borrada_en DESC, t.id DESC`,
    )
    .all(desde) as unknown as TareaBorrada[];
  const anotaciones = (
    db
      .prepare(
        `SELECT a.*, c.nombre AS cultivo_nombre,
                (SELECT COUNT(*) FROM fotos f WHERE f.anotacion_id = a.id) AS fotos
           FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
          WHERE a.borrada_en > ? ORDER BY a.borrada_en DESC, a.id DESC`,
      )
      .all(desde) as unknown as AnotacionBorrada[]
  ).map((a) => ({ ...a, fotos: Number(a.fotos) }));
  const fases = (
    db
      .prepare(
        `SELECT p.*, c.nombre AS cultivo_nombre, (c.fin IS NOT NULL) AS cultivo_cerrado
           FROM programaciones p JOIN cultivos c ON c.id = p.cultivo_id
          WHERE p.borrada_en > ? ORDER BY p.borrada_en DESC, p.id DESC`,
      )
      .all(desde) as unknown as (Omit<FaseBorrada, "cultivo_cerrado"> & { cultivo_cerrado: number })[]
  ).map((p) => ({ ...p, cultivo_cerrado: Number(p.cultivo_cerrado) === 1 }));
  const especies = (
    db
      .prepare(
        `SELECT e.id, e.nombre, e.cientifico, e.tipo, e.borrada_en,
                (SELECT COUNT(*) FROM recetas r WHERE r.especie = 'propia-' || e.id) AS recetas
           FROM especies e WHERE e.borrada_en > ? ORDER BY e.borrada_en DESC, e.id DESC`,
      )
      .all(desde) as unknown as EspecieBorrada[]
  ).map((e) => ({ ...e, recetas: Number(e.recetas) }));
  return { tareas, anotaciones, fases, especies, total: tareas.length + anotaciones.length + fases.length + especies.length };
}

/** Cuántas cosas hay en la papelera. */
export function contarPapelera(ahora_s: number = ahoraReal(), db: DatabaseSync = dbCompartida()): number {
  const desde = corte(ahora_s, DIAS_PAPELERA);
  return Object.values(TABLAS).reduce(
    (suma, tabla) =>
      suma + Number((db.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE borrada_en > ?`).get(desde) as { n: number }).n),
    0,
  );
}

/** Días que le quedan en la papelera a algo borrado en `borrada_en` (como mínimo 1 mientras siga en ella). */
export function diasQueQuedan(borrada_en: number, ahora_s: number): number {
  return Math.max(1, Math.ceil((borrada_en + DIAS_PAPELERA * DIA_S - ahora_s) / DIA_S));
}

/** Lo recuperado: de qué cultivo y de qué estación era, para repintar sus páginas. */
export interface Recuperado {
  tipo: TipoPapelera;
  id: number;
  cultivo_id: number | null;
  estacion_id: number | null;
}

/**
 * Saca algo de la papelera y lo deja como estaba. Un cambio de fase vuelve a quedar
 * pendiente, así que solo se recupera si el cultivo sigue en curso y su hora no pasó hace
 * más de 24 h (el margen en el que el planificador aún lo aplicaría), y una especie, si
 * nadie ha cogido su nombre entretanto: si no, lanza `PapeleraInvalida`. `null` si no existe o no estaba en la papelera.
 */
export function recuperar(
  tipo: TipoPapelera,
  id: number,
  ahora_s: number = ahoraReal(),
  db: DatabaseSync = dbCompartida(),
): Recuperado | null {
  if (!Number.isInteger(id)) return null;
  if (tipo === "tarea") {
    const t = db.prepare("SELECT cultivo_id, estacion_id FROM tareas WHERE id = ? AND borrada_en IS NOT NULL").get(id) as
      | { cultivo_id: number | null; estacion_id: number | null }
      | undefined;
    if (!t) return null;
    db.prepare("UPDATE tareas SET borrada_en = NULL WHERE id = ?").run(id);
    return avisarRecuperado({ tipo, id, cultivo_id: t.cultivo_id, estacion_id: t.estacion_id });
  }
  if (tipo === "anotacion") {
    const a = db
      .prepare(
        `SELECT a.cultivo_id, c.estacion_id FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
          WHERE a.id = ? AND a.borrada_en IS NOT NULL`,
      )
      .get(id) as { cultivo_id: number; estacion_id: number } | undefined;
    if (!a) return null;
    db.prepare("UPDATE anotaciones SET borrada_en = NULL WHERE id = ?").run(id);
    return avisarRecuperado({ tipo, id, cultivo_id: a.cultivo_id, estacion_id: a.estacion_id });
  }
  if (tipo === "especie") {
    const e = db.prepare("SELECT nombre FROM especies WHERE id = ? AND borrada_en IS NOT NULL").get(id) as { nombre: string } | undefined;
    if (!e) return null;
    if (especieConNombre(e.nombre, db)) {
      throw new PapeleraInvalida(`Ya hay otra especie que se llama «${e.nombre}»: cámbiale antes el nombre a esa.`);
    }
    db.prepare("UPDATE especies SET borrada_en = NULL WHERE id = ?").run(id);
    // De ningún cultivo ni caja: no hay página en vivo a la que avisar.
    return { tipo, id, cultivo_id: null, estacion_id: null };
  }
  const p = db
    .prepare(
      `SELECT p.cultivo_id, p.cuando, c.estacion_id, c.fin FROM programaciones p JOIN cultivos c ON c.id = p.cultivo_id
        WHERE p.id = ? AND p.borrada_en IS NOT NULL`,
    )
    .get(id) as { cultivo_id: number; cuando: number; estacion_id: number; fin: number | null } | undefined;
  if (!p) return null;
  if (p.fin !== null) {
    throw new PapeleraInvalida("El cultivo está cerrado: ya no se le pueden programar cambios de fase.");
  }
  if (ahora_s - p.cuando > MARGEN_REINTENTO_S) {
    throw new PapeleraInvalida("La hora de ese cambio de fase pasó hace más de 24 h: prográmalo de nuevo en el cultivo.");
  }
  db.prepare(
    "UPDATE programaciones SET estado = 'pendiente', detalle = '', actualizada_en = ?, borrada_en = NULL WHERE id = ?",
  ).run(ahora_s, id);
  return avisarRecuperado({ tipo, id, cultivo_id: p.cultivo_id, estacion_id: p.estacion_id });
}

/** Avisa a las pestañas abiertas (src/lib/en-vivo-servidor.ts) de lo que vuelve de la papelera. */
function avisarRecuperado(r: Recuperado & { tipo: Exclude<TipoPapelera, "especie"> }): Recuperado {
  avisarCambio({
    tipo: r.tipo,
    ...(r.estacion_id != null ? { estacion: r.estacion_id } : {}),
    ...(r.cultivo_id != null ? { cultivo: r.cultivo_id } : {}),
  });
  return r;
}

/** Borra de verdad algo que está en la papelera (una anotación, con sus fotos). `false` si no estaba en ella. */
export function borrarDelTodo(tipo: TipoPapelera, id: number, db: DatabaseSync = dbCompartida()): boolean {
  if (!Number.isInteger(id)) return false;
  return Number(db.prepare(`DELETE FROM ${TABLAS[tipo]} WHERE id = ? AND borrada_en IS NOT NULL`).run(id).changes) > 0;
}

export interface Purga {
  tareas: number;
  anotaciones: number;
  /** Fotos que se han ido con sus anotaciones. */
  fotos: number;
  fases: number;
  especies: number;
}

/**
 * Borra de verdad lo que lleva en la papelera `dias` días o más. Las fotos de las
 * anotaciones se van con ellas (ON DELETE CASCADE). Devuelve cuánto ha borrado.
 */
export function purgarPapelera(
  ahora_s: number = ahoraReal(),
  db: DatabaseSync = dbCompartida(),
  dias: number = DIAS_PAPELERA,
): Purga {
  const hasta = corte(ahora_s, dias);
  db.exec("SAVEPOINT purga_papelera");
  try {
    const fotos = Number(
      (
        db
          .prepare("SELECT COUNT(*) AS n FROM fotos WHERE anotacion_id IN (SELECT id FROM anotaciones WHERE borrada_en <= ?)")
          .get(hasta) as { n: number }
      ).n,
    );
    const borrar = (tabla: string) => Number(db.prepare(`DELETE FROM ${tabla} WHERE borrada_en <= ?`).run(hasta).changes);
    const purga = { tareas: borrar("tareas"), anotaciones: borrar("anotaciones"), fotos, fases: borrar("programaciones"), especies: borrar("especies") };
    db.exec("RELEASE purga_papelera");
    return purga;
  } catch (e) {
    db.exec("ROLLBACK TO purga_papelera");
    db.exec("RELEASE purga_papelera");
    throw e;
  }
}
