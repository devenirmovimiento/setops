// Vistas guardadas (web/README.md, «Vistas»; migración 41): qué partes de la web se ven. La
// web no tiene cuentas, así que las vistas son de la instalación y se ven desde cualquier
// dispositivo; cada navegador recuerda cuál usa (cookie, src/lib/vista-activa.ts).
//
// Dos de fábrica: «Todo» (tipo `todo`) lo enseña todo, no oculta nada y no se edita ni se
// borra; «Por defecto» (`defecto`) es la que se usa si el navegador no ha elegido otra (o la
// que eligió ya no existe): se edita, pero no se renombra ni se borra. Las demás (`propia`) se
// crean, se renombran, se duplican y se borran. Lo que oculta cada una son claves de
// src/lib/vistas-claves.ts en `vistas_ocultos`; aparte, cada una dice si enseña las
// explicaciones de las secciones abiertas o plegadas tras su «?» (`explicaciones`, migración
// 44): «Por defecto» nace plegada y «Todo» las enseña siempre abiertas.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import {
  esClaveValida,
  leerModoExplicaciones,
  nombreVistaValido,
  LARGO_NOMBRE_VISTA,
  type ModoExplicaciones,
  type TipoVista,
  type VistaGuardada,
} from "./vistas-claves";

export type { VistaGuardada } from "./vistas-claves";

/** Un error que se le enseña a la persona tal cual («Ya hay una vista con ese nombre»). */
export class ErrorVista extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorVista";
  }
}

/** Una fila de SQLite (sin prototipo) como objeto normal: se pasa tal cual a los componentes del navegador. */
const plana = (f: unknown): VistaGuardada => {
  const v = f as VistaGuardada;
  return { id: v.id, nombre: v.nombre, tipo: v.tipo, creada_en: v.creada_en, explicaciones: leerModoExplicaciones(v.explicaciones) };
};

const COLUMNAS = "id, nombre, tipo, creada_en, explicaciones";

const ORDEN_TIPO = "CASE tipo WHEN 'todo' THEN 0 WHEN 'defecto' THEN 1 ELSE 2 END";

/** Todas las vistas: «Todo», «Por defecto» y las propias por nombre. */
export function listarVistas(db: DatabaseSync = dbCompartida()): VistaGuardada[] {
  return db.prepare(`SELECT ${COLUMNAS} FROM vistas ORDER BY ${ORDEN_TIPO}, nombre COLLATE NOCASE`).all().map(plana);
}

export function buscarVista(id: number, db: DatabaseSync = dbCompartida()): VistaGuardada | null {
  if (!Number.isSafeInteger(id)) return null;
  const f = db.prepare(`SELECT ${COLUMNAS} FROM vistas WHERE id = ?`).get(id);
  return f ? plana(f) : null;
}

/** La vista fija de un tipo («Todo» o «Por defecto»). Si faltara (una base tocada a mano), se vuelve a crear. */
export function vistaFija(tipo: Exclude<TipoVista, "propia">, db: DatabaseSync = dbCompartida()): VistaGuardada {
  const v = db.prepare(`SELECT ${COLUMNAS} FROM vistas WHERE tipo = ?`).get(tipo);
  if (v) return plana(v);
  const nombre = tipo === "todo" ? "Todo" : "Por defecto";
  // Si una propia ya se llamara así, la fija lleva el tipo detrás.
  const libre = db.prepare("SELECT 1 FROM vistas WHERE nombre = ?").get(nombre) ? `${nombre} (${tipo})` : nombre;
  // «Por defecto» nace con las explicaciones plegadas tras su «?», como en una instalación nueva.
  const r = db
    .prepare("INSERT INTO vistas (nombre, tipo, creada_en, explicaciones) VALUES (?, ?, ?, ?)")
    .run(libre, tipo, Math.floor(Date.now() / 1000), tipo === "defecto" ? "plegadas" : "abiertas");
  return buscarVista(Number(r.lastInsertRowid), db)!;
}

/**
 * La vista que usa un navegador, a partir de su cookie (el id): esa si existe; si no (sin
 * cookie, mal escrita o una vista ya borrada), «Por defecto».
 */
export function resolverVista(cookie: string | null | undefined, db: DatabaseSync = dbCompartida()): VistaGuardada {
  const id = cookie && /^\d{1,12}$/.test(cookie.trim()) ? Number(cookie.trim()) : null;
  return (id !== null ? buscarVista(id, db) : null) ?? vistaFija("defecto", db);
}

/** Lo que oculta una vista. «Todo» no oculta nada, aunque su tabla tuviera algo. */
export function ocultosDe(vista: Pick<VistaGuardada, "id" | "tipo">, db: DatabaseSync = dbCompartida()): Set<string> {
  if (vista.tipo === "todo") return new Set();
  const filas = db.prepare("SELECT clave FROM vistas_ocultos WHERE vista_id = ? ORDER BY clave").all(vista.id) as { clave: string }[];
  return new Set(filas.map((f) => f.clave));
}

/** Cuántas cosas oculta cada vista, por id. */
export function cuentaOcultos(db: DatabaseSync = dbCompartida()): Map<number, number> {
  const filas = db.prepare("SELECT vista_id, COUNT(*) AS n FROM vistas_ocultos GROUP BY vista_id").all() as { vista_id: number; n: number }[];
  return new Map(filas.map((f) => [f.vista_id, f.n]));
}

/** La vista `id`, si se puede editar (todas menos «Todo»). */
function editable(id: number, db: DatabaseSync): VistaGuardada {
  const v = buscarVista(id, db);
  if (!v) throw new ErrorVista("Esa vista ya no existe.");
  if (v.tipo === "todo") throw new ErrorVista("La vista «Todo» enseña siempre todo: no se edita. Edita «Por defecto» o crea una vista nueva.");
  return v;
}

/** Oculta (`oculto`) o vuelve a enseñar la clave en la vista. */
export function ponerOculto(id: number, clave: string, oculto: boolean, db: DatabaseSync = dbCompartida()): void {
  editable(id, db);
  if (!esClaveValida(clave)) throw new ErrorVista("No se reconoce qué hay que ocultar.");
  if (oculto) db.prepare("INSERT OR IGNORE INTO vistas_ocultos (vista_id, clave) VALUES (?, ?)").run(id, clave);
  else db.prepare("DELETE FROM vistas_ocultos WHERE vista_id = ? AND clave = ?").run(id, clave);
}

/** Cambia la clave de oculta a visible o al revés; devuelve si queda oculta. */
export function alternarOculto(id: number, clave: string, db: DatabaseSync = dbCompartida()): boolean {
  editable(id, db);
  const oculta = Boolean(db.prepare("SELECT 1 FROM vistas_ocultos WHERE vista_id = ? AND clave = ?").get(id, clave));
  ponerOculto(id, clave, !oculta, db);
  return !oculta;
}

/**
 * Cambia cómo enseña la vista las explicaciones (abiertas o tras el «?»). No toca lo que
 * oculta: una explicación oculta sigue oculta. «Todo» no se cambia.
 */
export function ponerExplicaciones(id: number, modo: ModoExplicaciones, db: DatabaseSync = dbCompartida()): VistaGuardada {
  const v = editable(id, db);
  db.prepare("UPDATE vistas SET explicaciones = ? WHERE id = ?").run(modo, id);
  return { ...v, explicaciones: modo };
}

/** Vuelve a enseñarlo todo en la vista (borra lo que ocultaba; las explicaciones, plegadas o no, como estaban). */
export function restablecerVista(id: number, db: DatabaseSync = dbCompartida()): void {
  editable(id, db);
  db.prepare("DELETE FROM vistas_ocultos WHERE vista_id = ?").run(id);
}

function nombreLibre(texto: unknown, db: DatabaseSync, salvo?: number): string {
  const nombre = nombreVistaValido(texto);
  if (!nombre) throw new ErrorVista(`El nombre de la vista tiene que tener entre 1 y ${LARGO_NOMBRE_VISTA} caracteres.`);
  const otra = db.prepare("SELECT id FROM vistas WHERE nombre = ? COLLATE NOCASE").get(nombre) as { id: number } | undefined;
  if (otra && otra.id !== salvo) throw new ErrorVista(`Ya hay una vista que se llama «${nombre}»: elige otro nombre.`);
  return nombre;
}

/**
 * Crea una vista propia; con `desde`, a partir de otra (duplicar: se copia lo que oculta y cómo
 * enseña las explicaciones; de «Todo», abiertas). Sin `desde`, nace como «Por defecto» de
 * fábrica: sin ocultar nada y con las explicaciones plegadas. Devuelve la nueva.
 */
export function crearVista(nombre: unknown, desde: number | null = null, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): VistaGuardada {
  const limpio = nombreLibre(nombre, db);
  const origen = desde !== null ? buscarVista(desde, db) : null;
  if (desde !== null && !origen) throw new ErrorVista("La vista de la que partir ya no existe.");
  db.exec("BEGIN IMMEDIATE");
  try {
    const explicaciones: ModoExplicaciones = origen ? (origen.tipo === "todo" ? "abiertas" : origen.explicaciones) : "plegadas";
    const r = db
      .prepare("INSERT INTO vistas (nombre, tipo, creada_en, explicaciones) VALUES (?, 'propia', ?, ?)")
      .run(limpio, ahora_s, explicaciones);
    const id = Number(r.lastInsertRowid);
    if (origen && origen.tipo !== "todo") {
      db.prepare("INSERT INTO vistas_ocultos (vista_id, clave) SELECT ?, clave FROM vistas_ocultos WHERE vista_id = ?").run(id, origen.id);
    }
    db.exec("COMMIT");
    return buscarVista(id, db)!;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Cambia el nombre de una vista propia («Todo» y «Por defecto» no se renombran). */
export function renombrarVista(id: number, nombre: unknown, db: DatabaseSync = dbCompartida()): VistaGuardada {
  const v = buscarVista(id, db);
  if (!v) throw new ErrorVista("Esa vista ya no existe.");
  if (v.tipo !== "propia") throw new ErrorVista(`«${v.nombre}» es de fábrica: no se renombra.`);
  const limpio = nombreLibre(nombre, db, id);
  db.prepare("UPDATE vistas SET nombre = ? WHERE id = ?").run(limpio, id);
  return { ...v, nombre: limpio };
}

/**
 * Borra una vista propia con lo que ocultaba (no va a la papelera: se confirma antes). Los
 * navegadores que la usaban pasan solos a «Por defecto» (`resolverVista`).
 */
export function borrarVista(id: number, db: DatabaseSync = dbCompartida()): VistaGuardada {
  const v = buscarVista(id, db);
  if (!v) throw new ErrorVista("Esa vista ya no existe.");
  if (v.tipo !== "propia") throw new ErrorVista(`«${v.nombre}» es de fábrica: no se borra.`);
  db.prepare("DELETE FROM vistas WHERE id = ?").run(id);
  return v;
}
