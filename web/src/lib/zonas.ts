// Zonas (migración 51; web/README.md, «Zonas»): la sala o la estantería donde está cada caja,
// para agruparlas cuando son muchas. Una caja sin zona es válida y es lo normal con pocas: con
// ninguna zona creada la web no enseña nada de esto (ni selector ni cabeceras de grupo).
//
// Aquí está todo lo que no es React: crear, renombrar, ordenar y borrar zonas, poner la de cada
// caja, la agrupación que usan las listas (`agruparPorZona`, `estacionesPorZona`) y el filtro
// común `?zona=<id>` (`leerFiltroZona`, `filtrarPorZona`, `opcionesZona`). Se gestionan en
// «Sistema › Estaciones»; el selector es `componentes/selector-zona.tsx`.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { listarEstaciones, type Estacion } from "./estaciones";

export interface Zona {
  id: number;
  nombre: string;
  /** Su sitio en las listas, de menor a mayor. */
  orden: number;
}

/** Longitud máxima del nombre de una zona. */
export const LARGO_NOMBRE_ZONA = 40;

/** Un error que se le enseña a la persona tal cual («Ya hay una zona con ese nombre»). */
export class ErrorZona extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorZona";
  }
}

/** Una fila de SQLite (sin prototipo) como objeto normal: se pasa tal cual a los componentes del navegador. */
const plana = (f: unknown): Zona => {
  const z = f as Zona;
  return { id: Number(z.id), nombre: z.nombre, orden: Number(z.orden) };
};

/** Las zonas, en su orden (y, a igual orden, por nombre). */
export function listarZonas(db: DatabaseSync = dbCompartida()): Zona[] {
  return db.prepare("SELECT id, nombre, orden FROM zonas ORDER BY orden, nombre COLLATE NOCASE, id").all().map(plana);
}

export function buscarZona(id: number, db: DatabaseSync = dbCompartida()): Zona | null {
  if (!Number.isSafeInteger(id)) return null;
  const f = db.prepare("SELECT id, nombre, orden FROM zonas WHERE id = ?").get(id);
  return f ? plana(f) : null;
}

/** Cuántas cajas tiene cada zona, por id (las que no tienen ninguna no salen). */
export function cajasPorZona(db: DatabaseSync = dbCompartida()): Map<number, number> {
  const filas = db.prepare("SELECT zona_id, COUNT(*) AS n FROM estaciones WHERE zona_id IS NOT NULL GROUP BY zona_id").all() as {
    zona_id: number;
    n: number;
  }[];
  return new Map(filas.map((f) => [Number(f.zona_id), Number(f.n)]));
}

/** El nombre de una zona, limpio (sin caracteres de control ni espacios de más), o lanza `ErrorZona`. */
function nombreLibre(texto: unknown, db: DatabaseSync, salvo?: number): string {
  const limpio =
    typeof texto === "string"
      ? texto
          .normalize("NFC")
          .replace(/[\u0000-\u001f\u007f]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  const largo = [...limpio].length;
  if (largo < 1 || largo > LARGO_NOMBRE_ZONA) {
    throw new ErrorZona(`El nombre de la zona tiene que tener entre 1 y ${LARGO_NOMBRE_ZONA} caracteres.`);
  }
  const otra = db.prepare("SELECT id FROM zonas WHERE nombre = ? COLLATE NOCASE").get(limpio) as { id: number } | undefined;
  if (otra && Number(otra.id) !== salvo) throw new ErrorZona(`Ya hay una zona que se llama «${limpio}»: elige otro nombre.`);
  return limpio;
}

/** Crea una zona, la última de la lista. */
export function crearZona(nombre: unknown, db: DatabaseSync = dbCompartida()): Zona {
  const limpio = nombreLibre(nombre, db);
  const { siguiente } = db.prepare("SELECT COALESCE(MAX(orden), 0) + 1 AS siguiente FROM zonas").get() as { siguiente: number };
  const r = db.prepare("INSERT INTO zonas (nombre, orden) VALUES (?, ?)").run(limpio, siguiente);
  return buscarZona(Number(r.lastInsertRowid), db)!;
}

export function renombrarZona(id: number, nombre: unknown, db: DatabaseSync = dbCompartida()): Zona {
  const z = buscarZona(id, db);
  if (!z) throw new ErrorZona("Esa zona ya no existe.");
  const limpio = nombreLibre(nombre, db, id);
  db.prepare("UPDATE zonas SET nombre = ? WHERE id = ?").run(limpio, id);
  return { ...z, nombre: limpio };
}

export type SentidoZona = "subir" | "bajar";

/**
 * Mueve la zona un puesto hacia arriba o hacia abajo en la lista. Renumera todas (1, 2, 3…),
 * así que da igual cómo estuvieran los `orden` antes. Devuelve `false` si ya estaba en ese
 * extremo (no cambia nada).
 */
export function moverZona(id: number, sentido: SentidoZona, db: DatabaseSync = dbCompartida()): boolean {
  const zonas = listarZonas(db);
  const i = zonas.findIndex((z) => z.id === id);
  if (i < 0) throw new ErrorZona("Esa zona ya no existe.");
  const j = sentido === "subir" ? i - 1 : i + 1;
  if (j < 0 || j >= zonas.length) return false;
  [zonas[i], zonas[j]] = [zonas[j], zonas[i]];
  // Todo o nada, también dentro de una transacción ya abierta.
  db.exec("SAVEPOINT mover_zona");
  try {
    const poner = db.prepare("UPDATE zonas SET orden = ? WHERE id = ?");
    zonas.forEach((z, n) => poner.run(n + 1, z.id));
    db.exec("RELEASE mover_zona");
  } catch (e) {
    db.exec("ROLLBACK TO mover_zona");
    db.exec("RELEASE mover_zona");
    throw e;
  }
  return true;
}

/**
 * Borra una zona: sus cajas quedan sin zona (no se borra nada de ellas). No va a la papelera:
 * se confirma antes. Devuelve la zona borrada y cuántas cajas tenía.
 */
export function borrarZona(id: number, db: DatabaseSync = dbCompartida()): { zona: Zona; cajas: number } {
  const zona = buscarZona(id, db);
  if (!zona) throw new ErrorZona("Esa zona ya no existe.");
  db.exec("SAVEPOINT borrar_zona");
  try {
    // La clave foránea ya lo hace (ON DELETE SET NULL), pero solo con `foreign_keys` activo.
    const cajas = Number(db.prepare("UPDATE estaciones SET zona_id = NULL WHERE zona_id = ?").run(id).changes);
    db.prepare("DELETE FROM zonas WHERE id = ?").run(id);
    db.exec("RELEASE borrar_zona");
    return { zona, cajas };
  } catch (e) {
    db.exec("ROLLBACK TO borrar_zona");
    db.exec("RELEASE borrar_zona");
    throw e;
  }
}

/**
 * Pone la zona de una caja, o la deja sin zona con `null`. Devuelve si cambió algo (`false` si
 * ya estaba ahí). Lanza `ErrorZona` si la caja o la zona ya no existen.
 */
export function ponerZonaDeEstacion(estacionId: number, zonaId: number | null, db: DatabaseSync = dbCompartida()): boolean {
  if (zonaId !== null && !buscarZona(zonaId, db)) throw new ErrorZona("Esa zona ya no existe.");
  const actual = Number.isSafeInteger(estacionId)
    ? (db.prepare("SELECT zona_id FROM estaciones WHERE id = ?").get(estacionId) as { zona_id: number | null } | undefined)
    : undefined;
  if (!actual) throw new ErrorZona("Esa estación ya no está dada de alta.");
  if ((actual.zona_id ?? null) === zonaId) return false;
  db.prepare("UPDATE estaciones SET zona_id = ? WHERE id = ?").run(zonaId, estacionId);
  return true;
}

/** Un grupo de la lista: una zona con sus cajas, o (`zona: null`) las que no tienen zona. */
export interface GrupoZona<E> {
  zona: Zona | null;
  estaciones: E[];
}

/**
 * Las estaciones agrupadas por zona: las zonas en su orden y, al final, las cajas sin zona.
 * Dentro de cada grupo, en el orden en que venían. Las zonas sin cajas no salen, salvo con
 * `vacias`. Sin ninguna zona creada es un solo grupo sin zona con todas (o ninguno, sin
 * cajas): quien pinta no pone cabeceras si `zonas` está vacía. Una caja cuya zona no está en
 * `zonas` cuenta como sin zona.
 */
export function agruparPorZona<E extends Pick<Estacion, "zona_id">>(
  estaciones: readonly E[],
  zonas: readonly Zona[],
  opciones: { vacias?: boolean } = {},
): GrupoZona<E>[] {
  const porZona = new Map<number, E[]>(zonas.map((z) => [z.id, []]));
  const sin: E[] = [];
  for (const e of estaciones) (e.zona_id !== null && e.zona_id !== undefined ? (porZona.get(e.zona_id) ?? sin) : sin).push(e);
  const grupos: GrupoZona<E>[] = zonas.map((z) => ({ zona: z, estaciones: porZona.get(z.id)! }));
  return [...grupos.filter((g) => opciones.vacias || g.estaciones.length > 0), ...(sin.length > 0 ? [{ zona: null, estaciones: sin }] : [])];
}

/**
 * La función única de las listas (la barra, el inicio, «Estaciones»): las estaciones dadas de
 * alta, agrupadas por zona en su orden (`agruparPorZona`) y, dentro de cada una, por nombre.
 */
export function estacionesPorZona(db: DatabaseSync = dbCompartida(), opciones: { vacias?: boolean } = {}): GrupoZona<Estacion>[] {
  return agruparPorZona(listarEstaciones(db), listarZonas(db), opciones);
}

/** Parámetro de la dirección con la zona elegida (`?zona=3`). */
export const PARAMETRO_ZONA = "zona";
/** Valor de `?zona=` para las cajas que no tienen zona. */
export const VALOR_SIN_ZONA = "0";
/** Cómo se llama el grupo de las cajas sin zona. */
export const NOMBRE_SIN_ZONA = "Sin zona";

/** Lo que pide `?zona=`: todas las cajas, las de una zona o las que no tienen. */
export type FiltroZona = { tipo: "todas" } | { tipo: "zona"; zona: Zona } | { tipo: "sin" };

/**
 * Lee `?zona=` (el ayudante común de las páginas que filtran por zona). Sin parámetro, vacío,
 * con una zona que no existe o sin ninguna zona creada, todas: una dirección antigua nunca deja
 * la lista vacía por una zona borrada.
 */
export function leerFiltroZona(valor: string | string[] | undefined | null, zonas: readonly Zona[]): FiltroZona {
  const v = (Array.isArray(valor) ? valor[0] : valor)?.trim() ?? "";
  if (zonas.length === 0 || !/^\d{1,12}$/.test(v)) return { tipo: "todas" };
  if (v === VALOR_SIN_ZONA) return { tipo: "sin" };
  const zona = zonas.find((z) => z.id === Number(v));
  return zona ? { tipo: "zona", zona } : { tipo: "todas" };
}

/** El valor de `?zona=` de un filtro; `null` si son todas (no lleva parámetro). */
export function valorFiltroZona(filtro: FiltroZona): string | null {
  return filtro.tipo === "zona" ? String(filtro.zona.id) : filtro.tipo === "sin" ? VALOR_SIN_ZONA : null;
}

/** ¿Pasa el filtro esta caja? */
export function enFiltroZona(estacion: Pick<Estacion, "zona_id">, filtro: FiltroZona): boolean {
  if (filtro.tipo === "todas") return true;
  return filtro.tipo === "sin" ? (estacion.zona_id ?? null) === null : estacion.zona_id === filtro.zona.id;
}

/** Las cajas que pasan el filtro, en el orden en que venían. */
export function filtrarPorZona<E extends Pick<Estacion, "zona_id">>(estaciones: readonly E[], filtro: FiltroZona): E[] {
  return filtro.tipo === "todas" ? [...estaciones] : estaciones.filter((e) => enFiltroZona(e, filtro));
}

/** Una dirección con `?zona=` puesto (o quitado, con `null`), conservando lo demás y el ancla. */
export function hrefConZona(ruta: string, valor: string | null): string {
  const [sinAncla, ancla] = ruta.split(/#(.*)/s);
  const [camino, consulta = ""] = sinAncla.split(/\?(.*)/s);
  const p = new URLSearchParams(consulta);
  p.delete(PARAMETRO_ZONA);
  if (valor !== null) p.set(PARAMETRO_ZONA, valor);
  const q = p.toString();
  return `${camino}${q ? `?${q}` : ""}${ancla ? `#${ancla}` : ""}`;
}

/** Una opción del selector de zona: «Todas», cada zona con cajas y «Sin zona». */
export interface OpcionZona {
  /** El valor de `?zona=`; `""` para «Todas». */
  valor: string;
  texto: string;
  /** Cuántas cajas tiene. */
  cajas: number;
}

/**
 * Las opciones del selector de zona para esas cajas: «Todas», cada zona en su orden (también
 * las vacías, que se pueden elegir) y, si hay cajas sin zona, «Sin zona». Sin zonas creadas,
 * ninguna: no hay selector.
 */
export function opcionesZona(estaciones: readonly Pick<Estacion, "zona_id">[], zonas: readonly Zona[]): OpcionZona[] {
  if (zonas.length === 0) return [];
  const grupos = agruparPorZona(estaciones, zonas, { vacias: true });
  return [
    { valor: "", texto: "Todas", cajas: estaciones.length },
    ...grupos.map((g) => ({
      valor: g.zona ? String(g.zona.id) : VALOR_SIN_ZONA,
      texto: g.zona ? g.zona.nombre : NOMBRE_SIN_ZONA,
      cajas: g.estaciones.length,
    })),
  ];
}
