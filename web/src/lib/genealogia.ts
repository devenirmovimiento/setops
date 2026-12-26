// Genealogía de los cultivos (trazabilidad): de dónde viene cada uno y qué ha salido de él.
//
// Un cultivo puede decir su origen (columnas de `cultivos`, migración 32): otro cultivo de
// la web, del que se inoculó o del que es una división, una semilla, un esqueje o un trasplante, o un lote externo descrito a mano
// (proveedor, referencia del grano o de la cepa, fecha). Con eso:
// - su ascendencia: de quién viene, hasta el primero de la cadena (y el lote de éste);
// - su descendencia: el árbol de lo que ha salido de él;
// - sus hermanos: los que tienen su mismo origen (el mismo cultivo, o el mismo lote externo
//   por proveedor y referencia). Si uno se contamina, conviene revisar los demás;
// - su linaje y su lote de origen, para agrupar en /rendimiento: el primero de su cadena y
//   el lote externo de éste.
//
// La web no deja hacer ciclos (src/lib/cultivos.ts, `comprobarOrigen`), y aun así aquí cada
// recorrido lleva la cuenta de lo visitado: una base tocada a mano no cuelga la página.

import type { DatabaseSync } from "node:sqlite";
import {
  buscarCultivo,
  type Cultivo,
  type RelacionOrigen,
} from "./cultivos";
import { db as dbCompartida } from "./db";
import { crearTarea, inicioDelDia } from "./tareas";
import { TIPO_POR_DEFECTO, vocabulario, type TipoCultivo } from "./tipo-cultivo";

/** Lo que se enseña de cada cultivo en el árbol. */
export interface NodoLinaje {
  id: number;
  nombre: string;
  especie: string;
  inicio: number;
  fin: number | null;
  estacion_nombre: string;
  /** Cómo viene de su padre en el árbol; `null` si no viene de un cultivo. */
  relacion: RelacionOrigen | null;
  /** Su tipo de cultivo: con él se dice esa relación («Inoculado», «De semilla», «Esqueje»). */
  tipo?: TipoCultivo;
}

export interface NodoDescendencia extends NodoLinaje {
  hijos: NodoDescendencia[];
}

export interface LoteExterno {
  proveedor: string;
  referencia: string;
  /** Segundos Unix, o `null`. */
  fecha: number | null;
}

export interface Ascendencia {
  /** Del padre al primero de la cadena. Vacía si no viene de otro cultivo. */
  antepasados: NodoLinaje[];
  /** El lote externo del que viene el primero de la cadena (o él mismo, sin antepasados), o `null`. */
  lote: LoteExterno | null;
}

type FilaCultivo = Cultivo & { estacion_nombre: string };

/** Todos los cultivos con el nombre de su caja, por id: los árboles se arman en memoria. */
function todos(db: DatabaseSync): Map<number, FilaCultivo> {
  const filas = db
    .prepare("SELECT c.*, e.nombre AS estacion_nombre FROM cultivos c JOIN estaciones e ON e.id = c.estacion_id")
    .all() as unknown as FilaCultivo[];
  return new Map(filas.map((f) => [Number(f.id), f]));
}

function nodo(c: FilaCultivo): NodoLinaje {
  return {
    id: Number(c.id),
    nombre: c.nombre,
    especie: c.especie,
    inicio: Number(c.inicio),
    fin: c.fin === null ? null : Number(c.fin),
    estacion_nombre: c.estacion_nombre,
    relacion: c.origen_cultivo_id === null ? null : c.origen_relacion,
    tipo: c.tipo,
  };
}

/** El lote externo de un cultivo, o `null` si no dice ninguno. */
export function loteDe(c: Pick<Cultivo, "lote_proveedor" | "lote_referencia" | "lote_fecha">): LoteExterno | null {
  if (!c.lote_proveedor && !c.lote_referencia) return null;
  return { proveedor: c.lote_proveedor, referencia: c.lote_referencia, fecha: c.lote_fecha === null ? null : Number(c.lote_fecha) };
}

/** Clave para reconocer el mismo lote escrito dos veces: proveedor y referencia sin mayúsculas ni espacios de más. */
export function claveLote(l: Pick<LoteExterno, "proveedor" | "referencia">): string {
  const n = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
  return `${n(l.proveedor)}|${n(l.referencia)}`;
}

/** «Micelios del Norte, ref. PO-2211» (sin la fecha). */
export function textoLote(l: Pick<LoteExterno, "proveedor" | "referencia">): string {
  return [l.proveedor, l.referencia ? `ref. ${l.referencia}` : ""].filter(Boolean).join(", ");
}

/**
 * «Inoculado con» / «División de», en minúscula para ir dentro de una frase; con el tipo del
 * cultivo que procede del otro, sus palabras («semilla de», «esqueje de»: src/lib/tipo-cultivo.ts).
 */
export function textoRelacion(r: RelacionOrigen | null, tipo: TipoCultivo = TIPO_POR_DEFECTO): string {
  return r ? vocabulario(tipo).relaciones[r].toLocaleLowerCase("es") : "viene de";
}

/** La cadena de un cultivo hacia arriba, sin él: del padre al primero. */
function cadena(c: FilaCultivo, mapa: Map<number, FilaCultivo>): FilaCultivo[] {
  const res: FilaCultivo[] = [];
  const vistos = new Set<number>([Number(c.id)]);
  let p = c.origen_cultivo_id === null ? undefined : mapa.get(Number(c.origen_cultivo_id));
  while (p && !vistos.has(Number(p.id))) {
    vistos.add(Number(p.id));
    res.push(p);
    p = p.origen_cultivo_id === null ? undefined : mapa.get(Number(p.origen_cultivo_id));
  }
  return res;
}

/** De quién viene un cultivo, hasta el primero de su cadena, y el lote de éste. `null` si no existe. */
export function ascendencia(id: number, db: DatabaseSync = dbCompartida()): Ascendencia | null {
  const mapa = todos(db);
  const c = mapa.get(id);
  if (!c) return null;
  const arriba = cadena(c, mapa);
  return { antepasados: arriba.map(nodo), lote: loteDe(arriba.at(-1) ?? c) };
}

/** Lo que ha salido de un cultivo: sus hijos, con los suyos, por fecha de inicio. */
export function descendencia(id: number, db: DatabaseSync = dbCompartida()): NodoDescendencia[] {
  const mapa = todos(db);
  const hijosDe = new Map<number, FilaCultivo[]>();
  for (const c of mapa.values()) {
    if (c.origen_cultivo_id === null) continue;
    const lista = hijosDe.get(Number(c.origen_cultivo_id)) ?? [];
    lista.push(c);
    hijosDe.set(Number(c.origen_cultivo_id), lista);
  }
  const vistos = new Set<number>([id]);
  const bajar = (padre: number): NodoDescendencia[] =>
    (hijosDe.get(padre) ?? [])
      .filter((h) => !vistos.has(Number(h.id)))
      .sort((a, b) => a.inicio - b.inicio || a.id - b.id)
      .map((h) => {
        vistos.add(Number(h.id));
        return { ...nodo(h), hijos: bajar(Number(h.id)) };
      });
  return bajar(id);
}

/** Cuántos cultivos hay en un árbol de descendencia. */
export function contarDescendencia(arbol: readonly NodoDescendencia[]): number {
  return arbol.reduce((s, n) => s + 1 + contarDescendencia(n.hijos), 0);
}

export interface Hermano extends NodoLinaje {
  en_curso: boolean;
}

/**
 * Los cultivos con el mismo origen que uno, sin él: los que vienen del mismo cultivo, o
 * (si viene de un lote externo) del mismo lote, por proveedor y referencia. Vacío si no
 * dice su origen. En curso primero y luego por fecha de inicio.
 */
export function hermanos(id: number, db: DatabaseSync = dbCompartida()): Hermano[] {
  const c = buscarCultivo(id, db);
  if (!c) return [];
  const mapa = todos(db);
  const lote = c.origen_cultivo_id === null ? loteDe(c) : null;
  if (c.origen_cultivo_id === null && lote === null) return [];
  const clave = lote ? claveLote(lote) : null;
  return [...mapa.values()]
    .filter((o) => Number(o.id) !== id)
    .filter((o) =>
      c.origen_cultivo_id !== null
        ? o.origen_cultivo_id !== null && Number(o.origen_cultivo_id) === Number(c.origen_cultivo_id)
        : o.origen_cultivo_id === null && loteDe(o) !== null && claveLote(loteDe(o)!) === clave,
    )
    .map((o) => ({ ...nodo(o), en_curso: o.fin === null }))
    .sort((a, b) => Number(b.en_curso) - Number(a.en_curso) || a.inicio - b.inicio || a.id - b.id);
}

/**
 * El linaje en una línea, para el título de su plegable en la ficha del cultivo: «lote
 * externo, 1 hermano», «viene de «Gírgola madre», 2 descendientes» o «sin origen apuntado».
 */
export function resumenLinaje(asc: Ascendencia, desc: readonly NodoDescendencia[], hermanosDe: readonly Hermano[]): string {
  const padre = asc.antepasados[0];
  const hijos = contarDescendencia(desc);
  const partes = [
    padre ? `viene de «${padre.nombre}»` : asc.lote ? "lote externo" : null,
    hermanosDe.length > 0 ? `${hermanosDe.length} ${hermanosDe.length === 1 ? "hermano" : "hermanos"}` : null,
    hijos > 0 ? `${hijos} ${hijos === 1 ? "descendiente" : "descendientes"}` : null,
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(", ") : "sin origen apuntado";
}

/** Linaje y lote de origen de un cultivo, para agrupar. */
export interface Linaje {
  /** El primero de su cadena (él mismo si no viene de otro cultivo). */
  raiz: { id: number; nombre: string };
  /** Clave y texto del lote externo de la raíz; `null` si no dice ninguno. */
  lote: { clave: string; nombre: string } | null;
}

/** El linaje de cada cultivo, por id, con una sola consulta. */
export function linajes(db: DatabaseSync = dbCompartida()): Map<number, Linaje> {
  const mapa = todos(db);
  const res = new Map<number, Linaje>();
  for (const c of mapa.values()) {
    const raiz = cadena(c, mapa).at(-1) ?? c;
    const lote = loteDe(raiz);
    res.set(Number(c.id), {
      raiz: { id: Number(raiz.id), nombre: raiz.nombre },
      lote: lote ? { clave: claveLote(lote), nombre: textoLote(lote) } : null,
    });
  }
  return res;
}

// --- Contaminación y hermanos ------------------------------------------------------------

/** Palabras de una incidencia que la hacen de contaminación (moho, bacterias, Trichoderma…). */
const CONTAMINACION =
  /contamina|moho|trichoderma|bacteri|neurospora|penicil|aspergil|rhizopus|mucor|telara[ñn]a|cobweb|podrid/i;

/** ¿Habla de contaminación el texto de una incidencia? */
export function esContaminacion(texto: string): boolean {
  return CONTAMINACION.test(texto);
}

export interface IncidenciaContaminacion {
  id: number;
  ts: number;
  texto: string;
}

/** La última incidencia de contaminación de un cultivo (sin las de la papelera), o `null`. */
export function ultimaContaminacion(cultivoId: number, db: DatabaseSync = dbCompartida()): IncidenciaContaminacion | null {
  const filas = db
    .prepare(
      `SELECT id, ts, texto FROM anotaciones
        WHERE cultivo_id = ? AND tipo = 'incidencia' AND borrada_en IS NULL ORDER BY ts DESC, id DESC`,
    )
    .all(cultivoId) as unknown as IncidenciaContaminacion[];
  const f = filas.find((a) => esContaminacion(a.texto));
  return f ? { id: Number(f.id), ts: Number(f.ts), texto: f.texto } : null;
}

/** Título de la tarea que se propone a los hermanos de un cultivo contaminado. */
export const TITULO_REVISAR_HERMANO = "Revisar si hay contaminación";

export interface AvisoHermanos {
  incidencia: IncidenciaContaminacion;
  /** Los hermanos en curso, con si ya tienen pendiente la tarea de revisarlos. */
  hermanos: (Hermano & { con_tarea: boolean })[];
}

function tieneTareaDeRevision(cultivoId: number, db: DatabaseSync): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM tareas WHERE cultivo_id = ? AND titulo = ? AND hecha_en IS NULL AND borrada_en IS NULL LIMIT 1`,
      )
      .get(cultivoId, TITULO_REVISAR_HERMANO) !== undefined
  );
}

/**
 * Si un cultivo tiene una incidencia de contaminación y hermanos en curso, el aviso para
 * su página: la incidencia y los hermanos que conviene revisar. `null` si no hace falta.
 */
export function avisoHermanos(cultivoId: number, db: DatabaseSync = dbCompartida()): AvisoHermanos | null {
  const incidencia = ultimaContaminacion(cultivoId, db);
  if (!incidencia) return null;
  const enCurso = hermanos(cultivoId, db).filter((h) => h.en_curso);
  if (enCurso.length === 0) return null;
  return { incidencia, hermanos: enCurso.map((h) => ({ ...h, con_tarea: tieneTareaDeRevision(h.id, db) })) };
}

/**
 * Crea a cada hermano en curso de un cultivo contaminado la tarea de revisarlo, para hoy,
 * salvo a los que ya la tienen pendiente. Devuelve cuántas ha creado y cuántos ya la tenían.
 */
export function crearTareasHermanos(
  cultivoId: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): { creadas: number; yaTenian: number } {
  const aviso = avisoHermanos(cultivoId, db);
  const origen = buscarCultivo(cultivoId, db);
  if (!aviso || !origen) return { creadas: 0, yaTenian: 0 };
  let creadas = 0;
  let yaTenian = 0;
  const resumen = aviso.incidencia.texto.length > 200 ? `${aviso.incidencia.texto.slice(0, 199)}…` : aviso.incidencia.texto;
  for (const h of aviso.hermanos) {
    if (h.con_tarea) {
      yaTenian++;
      continue;
    }
    crearTarea(
      {
        tipo: "cultivo",
        titulo: TITULO_REVISAR_HERMANO,
        detalle: `Tiene el mismo origen que «${origen.nombre}», que se ha contaminado: ${resumen}`,
        cultivo_id: h.id,
        vence: inicioDelDia(ahora_s, zona),
      },
      zona,
      ahora_s,
      db,
    );
    creadas++;
  }
  return { creadas, yaTenian };
}

/**
 * Cultivos que se pueden elegir como origen en el formulario: todos, salvo (al editar) el
 * propio y los que salen de él, que harían un ciclo. En curso primero, luego los más nuevos.
 */
export function opcionesOrigen(
  excluir: number | null = null,
  db: DatabaseSync = dbCompartida(),
): { id: number; nombre: string; detalle: string }[] {
  const fuera = new Set<number>();
  if (excluir !== null) {
    fuera.add(excluir);
    for (const d of descendientes(excluir, db)) fuera.add(d);
  }
  return [...todos(db).values()]
    .filter((c) => !fuera.has(Number(c.id)))
    .sort((a, b) => Number(a.fin !== null) - Number(b.fin !== null) || b.inicio - a.inicio || b.id - a.id)
    .map((c) => ({ id: Number(c.id), nombre: c.nombre, detalle: `${c.estacion_nombre}${c.fin === null ? "" : ", cerrado"}` }));
}

function descendientes(id: number, db: DatabaseSync): number[] {
  const ids: number[] = [];
  const recorrer = (nodos: NodoDescendencia[]) => {
    for (const n of nodos) {
      ids.push(n.id);
      recorrer(n.hijos);
    }
  };
  recorrer(descendencia(id, db));
  return ids;
}

/** Un grupo de cultivos con el mismo linaje o el mismo lote de origen, para compararlos. */
export interface GrupoOrigen {
  tipo: "linaje" | "lote";
  clave: string;
  nombre: string;
  /** Sus cultivos, del más reciente al más antiguo. */
  ids: number[];
}

/**
 * Los linajes y los lotes de origen con dos cultivos o más, del grupo más grande al más
 * pequeño: en «Comparar», para poner lado a lado los de una misma cepa o un mismo proveedor.
 */
export function gruposDeOrigen(db: DatabaseSync = dbCompartida()): GrupoOrigen[] {
  const mapa = todos(db);
  const recientes = [...mapa.values()].sort((a, b) => b.inicio - a.inicio || b.id - a.id);
  const lin = linajes(db);
  const grupos = new Map<string, GrupoOrigen>();
  const meter = (tipo: GrupoOrigen["tipo"], clave: string, nombre: string, id: number) => {
    const k = `${tipo}:${clave}`;
    const g = grupos.get(k) ?? { tipo, clave, nombre, ids: [] };
    g.ids.push(id);
    grupos.set(k, g);
  };
  for (const c of recientes) {
    const l = lin.get(Number(c.id))!;
    meter("linaje", String(l.raiz.id), l.raiz.nombre, Number(c.id));
    if (l.lote) meter("lote", l.lote.clave, l.lote.nombre, Number(c.id));
  }
  return [...grupos.values()]
    .filter((g) => g.ids.length >= 2)
    .sort((a, b) => b.ids.length - a.ids.length || a.nombre.localeCompare(b.nombre, "es"));
}
