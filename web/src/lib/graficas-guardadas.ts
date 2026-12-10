// Gráficas guardadas del explorador (web/README.md, «Explorador de gráficas»; migración 47): una
// combinación de cajas o cultivo, magnitudes, periodo y cómo se ve, con un nombre. Como las
// vistas, son de la instalación (la web no tiene cuentas) y se ven desde cualquier dispositivo.
//
// Se guarda la consulta de `consultaExplorador` (src/lib/explorador.ts) sin el acercamiento: un
// rango rápido queda relativo («7 días» son siempre los últimos siete) y uno libre, con sus
// fechas. Al leerla pasa otra vez por `leerEstado`, que ignora lo que ya no reconozca: una
// guardada con una versión anterior abre siempre algo. No van a la papelera: borrar se confirma.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { consultaExplorador, enlaceExplorador, leerEstado, type EstadoExplorador, type Parametros } from "./explorador";

/** Largo máximo del nombre, como el de una vista. */
export const LARGO_NOMBRE_GRAFICA = 60;

/** Como mucho, para que la fila de la cabecera no crezca sin fin. */
export const MAX_GRAFICAS_GUARDADAS = 50;

export interface GraficaGuardada {
  id: number;
  nombre: string;
  /** La consulta ya normalizada (pasada por `leerEstado`), sin `?`. */
  consulta: string;
  /** `/graficas?…`: abre lo guardado. */
  href: string;
  /** Segundos Unix. */
  creada_en: number;
}

/** Un error que se le enseña a la persona tal cual («Ya hay una gráfica con ese nombre»). */
export class ErrorGraficaGuardada extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorGraficaGuardada";
  }
}

/** Los parámetros de una consulta (`e=1,2&m=humedad`), como los da Next en `searchParams`. */
export function parametrosDeConsulta(consulta: string): Parametros {
  const p: Parametros = {};
  for (const [k, v] of new URLSearchParams(consulta)) {
    const antes = p[k];
    p[k] = antes === undefined ? v : Array.isArray(antes) ? [...antes, v] : [antes, v];
  }
  return p;
}

/** El estado que se guarda: el de la página sin el acercamiento, que es un vistazo y no una gráfica. */
export function estadoParaGuardar(estado: EstadoExplorador): EstadoExplorador {
  return { ...estado, zoom: null };
}

/** Una consulta cualquiera (de la base o de un formulario), leída y vuelta a escribir limpia. */
export function normalizarConsulta(consulta: unknown): string {
  const texto = typeof consulta === "string" ? consulta.replace(/^\?/, "").slice(0, 2000) : "";
  return consultaExplorador(estadoParaGuardar(leerEstado(parametrosDeConsulta(texto))));
}

function plana(f: unknown): GraficaGuardada {
  const g = f as { id: number; nombre: string; consulta: string; creada_en: number };
  const estado = estadoParaGuardar(leerEstado(parametrosDeConsulta(g.consulta)));
  return { id: g.id, nombre: g.nombre, consulta: consultaExplorador(estado), href: enlaceExplorador(estado), creada_en: g.creada_en };
}

/** Todas, por nombre. */
export function listarGraficasGuardadas(db: DatabaseSync = dbCompartida()): GraficaGuardada[] {
  return db.prepare("SELECT id, nombre, consulta, creada_en FROM graficas_guardadas ORDER BY nombre COLLATE NOCASE, id").all().map(plana);
}

export function buscarGraficaGuardada(id: number, db: DatabaseSync = dbCompartida()): GraficaGuardada | null {
  if (!Number.isSafeInteger(id)) return null;
  const f = db.prepare("SELECT id, nombre, consulta, creada_en FROM graficas_guardadas WHERE id = ?").get(id);
  return f ? plana(f) : null;
}

/** El nombre limpio (espacios juntos y sin los de los bordes), o `null` si queda vacío o es largo. */
export function nombreGraficaValido(nombre: unknown): string | null {
  if (typeof nombre !== "string") return null;
  const limpio = nombre.replace(/\s+/g, " ").trim();
  return limpio.length >= 1 && limpio.length <= LARGO_NOMBRE_GRAFICA ? limpio : null;
}

function nombreLibre(texto: unknown, db: DatabaseSync, salvo?: number): string {
  const nombre = nombreGraficaValido(texto);
  if (!nombre) throw new ErrorGraficaGuardada(`El nombre de la gráfica tiene que tener entre 1 y ${LARGO_NOMBRE_GRAFICA} caracteres.`);
  // Sin mirar mayúsculas, también en las letras con tilde («Desván» y «DESVÁN»), que el
  // COLLATE NOCASE de SQLite solo iguala en ASCII. Son pocas: se comparan aquí.
  const clave = nombre.toLocaleLowerCase("es");
  const filas = db.prepare("SELECT id, nombre FROM graficas_guardadas").all() as { id: number; nombre: string }[];
  const otra = filas.find((f) => f.nombre.toLocaleLowerCase("es") === clave);
  if (otra && otra.id !== salvo) throw new ErrorGraficaGuardada(`Ya hay una gráfica guardada que se llama «${nombre}»: elige otro nombre.`);
  return nombre;
}

/** Si otra petición se adelantó con el mismo nombre, el UNIQUE de la tabla da el mismo error claro. */
function sinRepetir<T>(nombre: string, escribir: () => T): T {
  try {
    return escribir();
  } catch (e) {
    if (/UNIQUE/i.test((e as Error).message)) {
      throw new ErrorGraficaGuardada(`Ya hay una gráfica guardada que se llama «${nombre}»: elige otro nombre.`);
    }
    throw e;
  }
}

/** Guarda la consulta con un nombre que no tenga otra. Devuelve la nueva. */
export function guardarGrafica(
  nombre: unknown,
  consulta: unknown,
  db: DatabaseSync = dbCompartida(),
  ahora_s = Math.floor(Date.now() / 1000),
): GraficaGuardada {
  const limpio = nombreLibre(nombre, db);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM graficas_guardadas").get() as { n: number };
  if (n >= MAX_GRAFICAS_GUARDADAS) {
    throw new ErrorGraficaGuardada(`Ya hay ${MAX_GRAFICAS_GUARDADAS} gráficas guardadas: borra alguna antes de guardar otra.`);
  }
  const r = sinRepetir(limpio, () =>
    db.prepare("INSERT INTO graficas_guardadas (nombre, consulta, creada_en) VALUES (?, ?, ?)").run(limpio, normalizarConsulta(consulta), ahora_s),
  );
  return buscarGraficaGuardada(Number(r.lastInsertRowid), db)!;
}

/** Cambia el nombre (lo que abre no cambia). */
export function renombrarGrafica(id: number, nombre: unknown, db: DatabaseSync = dbCompartida()): GraficaGuardada {
  const g = buscarGraficaGuardada(id, db);
  if (!g) throw new ErrorGraficaGuardada("Esa gráfica guardada ya no existe.");
  const limpio = nombreLibre(nombre, db, id);
  sinRepetir(limpio, () => db.prepare("UPDATE graficas_guardadas SET nombre = ? WHERE id = ?").run(limpio, id));
  return { ...g, nombre: limpio };
}

/** La borra (no va a la papelera: se confirma antes). Devuelve la que era. */
export function borrarGrafica(id: number, db: DatabaseSync = dbCompartida()): GraficaGuardada {
  const g = buscarGraficaGuardada(id, db);
  if (!g) throw new ErrorGraficaGuardada("Esa gráfica guardada ya no existe.");
  db.prepare("DELETE FROM graficas_guardadas WHERE id = ?").run(id);
  return g;
}
