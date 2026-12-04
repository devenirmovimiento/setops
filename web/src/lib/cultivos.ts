// Cultivos (lotes) de cada estación y su diario. Un cultivo va de su inicio a su cierre;
// cada estación tiene como mucho uno en curso (índice único `cultivos_en_curso`). El
// diario son anotaciones: notas, cambios de fase, cosechas (con su peso) e incidencias.
// Las de fase y cosecha se dibujan como marcas en las gráficas del panel. Todo se borra
// con la estación.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { instanteLocal, partesLocales } from "./zona-horaria";

export type TipoAnotacion = "nota" | "fase" | "cosecha" | "incidencia";

export const TIPOS_ANOTACION: Record<TipoAnotacion, string> = {
  nota: "Nota",
  fase: "Cambio de fase",
  cosecha: "Cosecha",
  incidencia: "Incidencia",
};

export function esTipoAnotacion(v: unknown): v is TipoAnotacion {
  return typeof v === "string" && Object.hasOwn(TIPOS_ANOTACION, v);
}

export interface Cultivo {
  id: number;
  estacion_id: number;
  nombre: string;
  especie: string;
  sustrato: string;
  /** Peso del sustrato en gramos, o `null` si no se anotó. */
  sustrato_g: number | null;
  /** Segundos Unix. */
  inicio: number;
  /** Segundos Unix del cierre; `null` mientras está en curso. */
  fin: number | null;
  notas: string;
  /** Nombre de la receta con la que se empezó (src/lib/recetas.ts), o `null` sin receta. */
  receta: string | null;
}

export interface CultivoConTotales extends Cultivo {
  /** Nombre de la estación, para las listas. */
  estacion_nombre: string;
  /** Gramos cosechados (suma de las cosechas pesadas). */
  cosechado_g: number;
  /** Número de anotaciones de cosecha, pesadas o no. */
  cosechas: number;
  /** Eficiencia biológica en % (cosechado / sustrato × 100), o `null` sin peso de sustrato. */
  eficiencia_pct: number | null;
}

export interface Anotacion {
  id: number;
  cultivo_id: number;
  /** Segundos Unix. */
  ts: number;
  tipo: TipoAnotacion;
  texto: string;
  /** Gramos cosechados (solo en cosechas), o `null`. */
  peso_g: number | null;
}

export interface DatosCultivo {
  nombre: string;
  especie?: string;
  sustrato?: string;
  sustrato_g?: number | null;
  /** Segundos Unix. */
  inicio: number;
  notas?: string;
}

export interface NuevaAnotacion {
  tipo: TipoAnotacion;
  texto?: string;
  peso_g?: number | null;
  /** Segundos Unix; por defecto, ahora. */
  ts?: number;
}

export class CultivoInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "CultivoInvalido";
  }
}

export const LONGITUD_MAXIMA = { nombre: 80, especie: 80, sustrato: 120, notas: 2000, texto: 2000 } as const;

function limpio(v: string | undefined, campo: keyof typeof LONGITUD_MAXIMA, etiqueta: string): string {
  const s = (v ?? "").trim();
  const texto = campo === "notas" || campo === "texto" ? s : s.replace(/\s+/g, " ");
  if (texto.length > LONGITUD_MAXIMA[campo]) {
    throw new CultivoInvalido(`${etiqueta} no puede pasar de ${LONGITUD_MAXIMA[campo]} caracteres.`);
  }
  return texto;
}

function peso(v: number | null | undefined, etiqueta: string): number | null {
  if (v === null || v === undefined) return null;
  if (!Number.isFinite(v) || v <= 0) throw new CultivoInvalido(`${etiqueta} tiene que ser un número de gramos mayor que 0.`);
  if (v > 10_000_000) throw new CultivoInvalido(`${etiqueta} es demasiado grande.`);
  return Math.round(v * 10) / 10;
}

function instante(v: number, etiqueta: string): number {
  if (!Number.isFinite(v)) throw new CultivoInvalido(`Falta ${etiqueta} o no es una fecha válida.`);
  return Math.floor(v);
}

function validarCultivo(d: DatosCultivo) {
  const nombre = limpio(d.nombre, "nombre", "El nombre");
  if (!nombre) throw new CultivoInvalido("Pon un nombre al cultivo.");
  return {
    nombre,
    especie: limpio(d.especie, "especie", "La especie"),
    sustrato: limpio(d.sustrato, "sustrato", "El sustrato"),
    sustrato_g: peso(d.sustrato_g, "El peso del sustrato"),
    inicio: instante(d.inicio, "el inicio"),
    notas: limpio(d.notas, "notas", "Las notas"),
  };
}

function enCursoDe(estacionId: number, db: DatabaseSync): Cultivo | null {
  return (db.prepare("SELECT * FROM cultivos WHERE estacion_id = ? AND fin IS NULL").get(estacionId) ?? null) as Cultivo | null;
}

/** Empieza un cultivo en una estación. Falla si la estación no existe o ya tiene uno en curso. */
export function crearCultivo(estacionId: number, datos: DatosCultivo, db: DatabaseSync = dbCompartida()): Cultivo {
  const d = validarCultivo(datos);
  if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) {
    throw new CultivoInvalido("Esa estación no existe.");
  }
  const actual = enCursoDe(estacionId, db);
  if (actual) {
    throw new CultivoInvalido(`La estación ya tiene un cultivo en curso («${actual.nombre}»). Ciérralo antes de empezar otro.`);
  }
  const r = db
    .prepare(
      `INSERT INTO cultivos (estacion_id, nombre, especie, sustrato, sustrato_g, inicio, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(estacionId, d.nombre, d.especie, d.sustrato, d.sustrato_g, d.inicio, d.notas);
  return buscarCultivo(Number(r.lastInsertRowid), db)!;
}

/** Cambia los datos de un cultivo (no su estación ni su cierre). */
export function editarCultivo(id: number, datos: DatosCultivo, db: DatabaseSync = dbCompartida()): Cultivo {
  const d = validarCultivo(datos);
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null && d.inicio > actual.fin) {
    throw new CultivoInvalido("El inicio no puede ser posterior al cierre.");
  }
  db.prepare(
    `UPDATE cultivos SET nombre = ?, especie = ?, sustrato = ?, sustrato_g = ?, inicio = ?, notas = ? WHERE id = ?`,
  ).run(d.nombre, d.especie, d.sustrato, d.sustrato_g, d.inicio, d.notas, id);
  return buscarCultivo(id, db)!;
}

/** Cierra un cultivo en curso. El cierre no puede ser anterior al inicio. */
export function cerrarCultivo(
  id: number,
  fin_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): Cultivo {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado.");
  const fin = instante(fin_s, "el cierre");
  if (fin < actual.inicio) throw new CultivoInvalido("El cierre no puede ser anterior al inicio.");
  db.prepare("UPDATE cultivos SET fin = ? WHERE id = ?").run(fin, id);
  return buscarCultivo(id, db)!;
}

export function buscarCultivo(id: number, db: DatabaseSync = dbCompartida()): Cultivo | null {
  return (db.prepare("SELECT * FROM cultivos WHERE id = ?").get(id) ?? null) as Cultivo | null;
}

const SELECT_CON_TOTALES = `
  SELECT c.*, e.nombre AS estacion_nombre,
         COALESCE((SELECT SUM(peso_g) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'cosecha'), 0) AS cosechado_g,
         (SELECT COUNT(*) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'cosecha') AS cosechas
    FROM cultivos c JOIN estaciones e ON e.id = c.estacion_id`;

function conEficiencia(f: Omit<CultivoConTotales, "eficiencia_pct">): CultivoConTotales {
  return { ...f, cosechas: Number(f.cosechas), eficiencia_pct: eficiencia(f.cosechado_g, f.sustrato_g) };
}

/** Eficiencia biológica en %: gramos cosechados por cada 100 g de sustrato. `null` sin peso de sustrato. */
export function eficiencia(cosechado_g: number, sustrato_g: number | null): number | null {
  return sustrato_g && sustrato_g > 0 ? (cosechado_g / sustrato_g) * 100 : null;
}

/** Cultivo con su total cosechado y su eficiencia. */
export function cultivoConTotales(id: number, db: DatabaseSync = dbCompartida()): CultivoConTotales | null {
  const f = db.prepare(`${SELECT_CON_TOTALES} WHERE c.id = ?`).get(id);
  return f ? conEficiencia(f as unknown as Omit<CultivoConTotales, "eficiencia_pct">) : null;
}

/** Cultivos, los en curso primero y luego del más reciente al más antiguo. */
export function listarCultivos(
  filtro: { estacionId?: number } = {},
  db: DatabaseSync = dbCompartida(),
): CultivoConTotales[] {
  const donde = filtro.estacionId === undefined ? "" : "WHERE c.estacion_id = ?";
  const params = filtro.estacionId === undefined ? [] : [filtro.estacionId];
  const filas = db
    .prepare(`${SELECT_CON_TOTALES} ${donde} ORDER BY (c.fin IS NULL) DESC, c.inicio DESC, c.id DESC`)
    .all(...params) as unknown as Omit<CultivoConTotales, "eficiencia_pct">[];
  return filas.map(conEficiencia);
}

/** Cultivo en curso de una estación, con sus totales, o `null`. */
export function cultivoEnCurso(estacionId: number, db: DatabaseSync = dbCompartida()): CultivoConTotales | null {
  const f = db.prepare(`${SELECT_CON_TOTALES} WHERE c.estacion_id = ? AND c.fin IS NULL`).get(estacionId);
  return f ? conEficiencia(f as unknown as Omit<CultivoConTotales, "eficiencia_pct">) : null;
}

/** Si alguna estación tiene un cultivo en curso. */
export function hayCultivosEnCurso(db: DatabaseSync = dbCompartida()): boolean {
  return db.prepare("SELECT 1 FROM cultivos WHERE fin IS NULL LIMIT 1").get() !== undefined;
}

/** Cuántos cultivos (en curso y cerrados) se borrarían con la estación. */
export function contarCultivos(estacionId: number, db: DatabaseSync = dbCompartida()): number {
  return Number((db.prepare("SELECT COUNT(*) AS n FROM cultivos WHERE estacion_id = ?").get(estacionId) as { n: number }).n);
}

/** Apunta una anotación en el diario de un cultivo. El peso solo vale en las cosechas. */
export function anotar(cultivoId: number, a: NuevaAnotacion, db: DatabaseSync = dbCompartida()): Anotacion {
  if (!esTipoAnotacion(a.tipo)) throw new CultivoInvalido("Tipo de anotación desconocido.");
  const texto = limpio(a.texto, "texto", "El texto");
  const peso_g = peso(a.peso_g, "El peso cosechado");
  if (peso_g !== null && a.tipo !== "cosecha") throw new CultivoInvalido("El peso solo se apunta en las cosechas.");
  if (!texto && a.tipo !== "cosecha") throw new CultivoInvalido("Escribe algo en la anotación.");
  if (a.tipo === "fase" && !texto) throw new CultivoInvalido("Escribe a qué fase pasa.");
  const ts = a.ts === undefined ? Math.floor(Date.now() / 1000) : instante(a.ts, "la fecha");
  if (!buscarCultivo(cultivoId, db)) throw new CultivoInvalido("Ese cultivo no existe.");
  const r = db
    .prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto, peso_g) VALUES (?, ?, ?, ?, ?)")
    .run(cultivoId, ts, a.tipo, texto, peso_g);
  return db.prepare("SELECT * FROM anotaciones WHERE id = ?").get(Number(r.lastInsertRowid)) as unknown as Anotacion;
}

/** Borra una anotación. Devuelve el cultivo al que pertenecía, o `null` si no existía. */
export function eliminarAnotacion(id: number, db: DatabaseSync = dbCompartida()): number | null {
  const f = db.prepare("SELECT cultivo_id FROM anotaciones WHERE id = ?").get(id) as { cultivo_id: number } | undefined;
  if (!f) return null;
  db.prepare("DELETE FROM anotaciones WHERE id = ?").run(id);
  return f.cultivo_id;
}

/** Diario de un cultivo, del más reciente al más antiguo. */
export function listarAnotaciones(cultivoId: number, db: DatabaseSync = dbCompartida()): Anotacion[] {
  return db
    .prepare("SELECT * FROM anotaciones WHERE cultivo_id = ? ORDER BY ts DESC, id DESC")
    .all(cultivoId) as unknown as Anotacion[];
}

/** Marca vertical de una gráfica: un cambio de fase o una cosecha. */
export interface MarcaCultivo {
  /** Segundos Unix. */
  t: number;
  tipo: "fase" | "cosecha";
  /** Texto corto para el título y el resumen: «Fase: fructificación», «Cosecha: 350 g». */
  etiqueta: string;
}

/** Fases y cosechas de los cultivos de una estación entre `desde_s` y `hasta_s` (incluidos), por orden. */
export function marcasCultivo(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): MarcaCultivo[] {
  const filas = db
    .prepare(
      `SELECT a.ts, a.tipo, a.texto, a.peso_g, c.nombre AS cultivo
         FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
        WHERE c.estacion_id = ? AND a.tipo IN ('fase', 'cosecha') AND a.ts BETWEEN ? AND ?
        ORDER BY a.ts, a.id`,
    )
    .all(estacionId, desde_s, hasta_s) as unknown as {
    ts: number;
    tipo: "fase" | "cosecha";
    texto: string;
    peso_g: number | null;
  }[];
  return filas.map((f) => ({
    t: f.ts,
    tipo: f.tipo,
    etiqueta:
      f.tipo === "fase"
        ? `Fase: ${f.texto}`
        : `Cosecha${f.peso_g !== null ? `: ${gramos(f.peso_g)}` : ""}${f.texto ? ` (${f.texto})` : ""}`,
  }));
}

/** «350 g» o «1,25 kg». */
export function gramos(g: number): string {
  return g >= 1000
    ? `${(g / 1000).toLocaleString("es-ES", { maximumFractionDigits: 2 })} kg`
    : `${g.toLocaleString("es-ES", { maximumFractionDigits: 1 })} g`;
}

/** Días de calendario (en `zona`) desde el inicio hasta `hasta_s`: 0 el mismo día. */
export function diasTranscurridos(inicio_s: number, hasta_s: number, zona: string): number {
  const a = partesLocales(inicio_s, zona);
  const b = partesLocales(hasta_s, zona);
  return Math.round((Date.UTC(b.anio, b.mes - 1, b.dia) - Date.UTC(a.anio, a.mes - 1, a.dia)) / 86_400_000);
}

/** `AAAA-MM-DD` de un formulario → medianoche de ese día en `zona`. `NaN` si no es una fecha. */
export function leerFecha(v: unknown, zona: string): number {
  const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  if (!m) return NaN;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return NaN;
  return instanteLocal(anio, mes, dia, 0, zona);
}

/** `AAAA-MM-DDTHH:MM` (input datetime-local) → segundos Unix en `zona`. `NaN` si no vale. */
export function leerFechaHora(v: unknown, zona: string): number {
  const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v.trim()) : null;
  if (!m) return NaN;
  const [anio, mes, dia, hora, minuto] = m.slice(1).map(Number);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || minuto > 59) return NaN;
  return instanteLocal(anio, mes, dia, hora, zona) + minuto * 60;
}

/** Segundos Unix → `AAAA-MM-DD` en `zona`, para rellenar un input date. */
export function fechaFormulario(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${p.anio}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/** Segundos Unix → `AAAA-MM-DDTHH:MM` en `zona`, para rellenar un input datetime-local. */
export function fechaHoraFormulario(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${fechaFormulario(t_s, zona)}T${String(p.hora).padStart(2, "0")}:${String(p.minuto).padStart(2, "0")}`;
}

/** Gramos de un campo de formulario: vacío = `null`; acepta coma decimal. `NaN` si no es un número. */
export function leerGramos(v: unknown): number | null {
  const s = typeof v === "string" ? v.trim().replace(",", ".") : "";
  if (!s) return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** Segundos Unix de ahora (las páginas lo piden aquí: el render no llama a `Date.now`). */
export function ahoraSegundos(): number {
  return Math.floor(Date.now() / 1000);
}
