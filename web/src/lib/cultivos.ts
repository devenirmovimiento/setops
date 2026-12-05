// Cultivos (lotes, bloques de micelio) y su diario. Un cultivo va de su inicio a su cierre.
// Una caja admite varios en curso a la vez, hasta sus `plazas`, y como comparten el aire
// solo uno «manda»: sus cambios de fase programados aplican su perfil a la caja
// (src/lib/programaciones.ts); los de los demás solo se anotan.
//
// Un cultivo se puede trasladar a otra caja (`moverCultivo`). La tabla `estancias` guarda
// en qué caja ha estado y cuándo, y de ella sale su clima: las lecturas de cada caja
// durante su estancia. `cultivos.estacion_id` es la caja en la que está ahora (o estaba al
// cerrarse).
//
// El diario son anotaciones: notas, cambios de fase, cosechas (con su peso) e incidencias.
// Las de fase y cosecha se dibujan como marcas en las gráficas del panel de la caja en la
// que estaba el cultivo en ese momento. Un cultivo se borra con la caja en la que está; al
// quitar una caja por la que solo pasó, pierde las lecturas de esa estancia.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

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
  /** 1 si es el cultivo que manda en las consignas de su caja; 0 si no (o si está cerrado y no mandaba). */
  manda: number;
}

/** Tiempo que un cultivo ha pasado en una caja. */
export interface Estancia {
  id: number;
  cultivo_id: number;
  estacion_id: number;
  /** Segundos Unix. */
  desde: number;
  /** Segundos Unix; `null` si sigue en esa caja. */
  hasta: number | null;
}

export interface EstanciaConNombre extends Estancia {
  estacion_nombre: string;
}

/** Plazas que tiene una caja recién dada de alta, y los límites al cambiarlas. */
export const PLAZAS = { defecto: 2, minimo: 1, maximo: 8 } as const;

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
  /** Número de oleada (solo en cosechas), o `null`: las cosechas antiguas son «sin oleada». */
  oleada: number | null;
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
  /** Solo en cosechas: número de oleada. Sin él, la última apuntada (1 si es la primera). */
  oleada?: number | null;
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

/** Todo o nada, también dentro de una transacción ya abierta (p. ej. la de `crearCultivoConReceta`). */
function atomico<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("SAVEPOINT cultivos");
  try {
    const r = fn();
    db.exec("RELEASE cultivos");
    return r;
  } catch (e) {
    db.exec("ROLLBACK TO cultivos");
    db.exec("RELEASE cultivos");
    throw e;
  }
}

/** Plazas de una caja y cuántas tiene ocupadas por cultivos en curso; `null` si la caja no existe. */
export function plazasDe(estacionId: number, db: DatabaseSync = dbCompartida()): { plazas: number; ocupadas: number } | null {
  const f = db
    .prepare(
      `SELECT e.plazas, (SELECT COUNT(*) FROM cultivos c WHERE c.estacion_id = e.id AND c.fin IS NULL) AS ocupadas
         FROM estaciones e WHERE e.id = ?`,
    )
    .get(estacionId) as { plazas: number; ocupadas: number } | undefined;
  return f ? { plazas: Number(f.plazas), ocupadas: Number(f.ocupadas) } : null;
}

/** Cambia las plazas de una caja. No pueden quedar por debajo de los cultivos que tiene en curso. */
export function cambiarPlazas(estacionId: number, plazas: number, db: DatabaseSync = dbCompartida()): number {
  const actual = plazasDe(estacionId, db);
  if (!actual) throw new CultivoInvalido("Esa estación no existe.");
  if (!Number.isInteger(plazas) || plazas < PLAZAS.minimo || plazas > PLAZAS.maximo) {
    throw new CultivoInvalido(`Las plazas tienen que ser un número entero de ${PLAZAS.minimo} a ${PLAZAS.maximo}.`);
  }
  if (plazas < actual.ocupadas) {
    throw new CultivoInvalido(
      `La caja tiene ${actual.ocupadas} cultivos en curso: cierra o traslada alguno antes de dejarla en ${plazas} ${plazas === 1 ? "plaza" : "plazas"}.`,
    );
  }
  db.prepare("UPDATE estaciones SET plazas = ? WHERE id = ?").run(plazas, estacionId);
  return plazas;
}

/** Falla si la caja no existe o no le queda sitio para otro cultivo. */
function exigirPlaza(estacionId: number, db: DatabaseSync): void {
  const p = plazasDe(estacionId, db);
  if (!p) throw new CultivoInvalido("Esa estación no existe.");
  if (p.ocupadas >= p.plazas) {
    throw new CultivoInvalido(
      p.plazas === 1
        ? "La estación ya tiene un cultivo en curso y solo tiene una plaza. Ciérralo, trasládalo o dale más plazas a la caja."
        : `La estación ya tiene sus ${p.plazas} plazas ocupadas. Cierra o traslada un cultivo, o dale más plazas a la caja.`,
    );
  }
}

/** Si en la caja no manda ningún cultivo en curso, pasa a mandar el más antiguo de los que tiene. */
function heredarMando(estacionId: number, db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1").get(estacionId)) return;
  db.prepare(
    `UPDATE cultivos SET manda = 1
      WHERE id = (SELECT id FROM cultivos WHERE estacion_id = ? AND fin IS NULL ORDER BY inicio, id LIMIT 1)`,
  ).run(estacionId);
}

/**
 * Empieza un cultivo en una estación. Falla si la estación no existe o no le quedan plazas.
 * Si es el único en curso de la caja, manda en sus consignas.
 */
export function crearCultivo(estacionId: number, datos: DatosCultivo, db: DatabaseSync = dbCompartida()): Cultivo {
  const d = validarCultivo(datos);
  return atomico(db, () => {
    exigirPlaza(estacionId, db);
    const r = db
      .prepare(
        `INSERT INTO cultivos (estacion_id, nombre, especie, sustrato, sustrato_g, inicio, notas)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(estacionId, d.nombre, d.especie, d.sustrato, d.sustrato_g, d.inicio, d.notas);
    const id = Number(r.lastInsertRowid);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(id, estacionId, d.inicio);
    heredarMando(estacionId, db);
    return buscarCultivo(id, db)!;
  });
}

/** Cambia los datos de un cultivo (no su estación ni su cierre). */
export function editarCultivo(id: number, datos: DatosCultivo, db: DatabaseSync = dbCompartida()): Cultivo {
  const d = validarCultivo(datos);
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null && d.inicio > actual.fin) {
    throw new CultivoInvalido("El inicio no puede ser posterior al cierre.");
  }
  // El inicio del cultivo es el de su primera estancia.
  const primera = estanciasDe(id, db)[0];
  if (primera && primera.hasta !== null && d.inicio > primera.hasta) {
    throw new CultivoInvalido("El inicio no puede ser posterior a su primer traslado.");
  }
  return atomico(db, () => {
    db.prepare(
      `UPDATE cultivos SET nombre = ?, especie = ?, sustrato = ?, sustrato_g = ?, inicio = ?, notas = ? WHERE id = ?`,
    ).run(d.nombre, d.especie, d.sustrato, d.sustrato_g, d.inicio, d.notas, id);
    if (primera) db.prepare("UPDATE estancias SET desde = ? WHERE id = ?").run(d.inicio, primera.id);
    return buscarCultivo(id, db)!;
  });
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
  const abierta = estanciasDe(id, db).at(-1);
  if (abierta && fin < abierta.desde) {
    throw new CultivoInvalido("El cierre no puede ser anterior a su llegada a la caja en la que está.");
  }
  return atomico(db, () => {
    db.prepare("UPDATE cultivos SET fin = ? WHERE id = ?").run(fin, id);
    db.prepare("UPDATE estancias SET hasta = ? WHERE cultivo_id = ? AND hasta IS NULL").run(fin, id);
    // Si mandaba y quedan otros en la caja, manda el más antiguo.
    heredarMando(actual.estacion_id, db);
    return buscarCultivo(id, db)!;
  });
}

/**
 * Borra un cultivo con todo lo suyo (diario, fotos, cambios de fase programados y
 * estancias, por ON DELETE CASCADE). Las lecturas son de la caja y no se tocan. Si mandaba
 * en su caja, hereda el más antiguo de los que quedan. Devuelve el cultivo borrado, o
 * `null` si no existía.
 */
export function eliminarCultivo(id: number, db: DatabaseSync = dbCompartida()): Cultivo | null {
  const actual = buscarCultivo(id, db);
  if (!actual) return null;
  return atomico(db, () => {
    db.prepare("DELETE FROM cultivos WHERE id = ?").run(id);
    heredarMando(actual.estacion_id, db);
    return actual;
  });
}

/** Estancias de un cultivo, de la primera a la última. */
export function estanciasDe(cultivoId: number, db: DatabaseSync = dbCompartida()): EstanciaConNombre[] {
  return db
    .prepare(
      `SELECT s.*, e.nombre AS estacion_nombre FROM estancias s JOIN estaciones e ON e.id = s.estacion_id
        WHERE s.cultivo_id = ? ORDER BY s.desde, s.id`,
    )
    .all(cultivoId) as unknown as EstanciaConNombre[];
}

/** Holgura para trasladar «ahora mismo» con la hora de un formulario (sin segundos). */
const HOLGURA_FUTURO_S = 120;

export interface Traslado {
  cultivo: Cultivo;
  origen: { id: number; nombre: string };
  destino: { id: number; nombre: string };
  /** Segundos Unix del traslado. */
  cuando: number;
  /** El cultivo que pasa a mandar en la caja de origen porque este mandaba, o `null`. */
  heredero: Cultivo | null;
}

/**
 * Traslada un cultivo en curso a otra caja (p. ej. porque la suya se ha averiado). Cierra
 * su estancia, abre otra en el destino y lo apunta en su diario; las lecturas de la caja
 * de origen siguen contando para su clima hasta ese momento. En el destino manda solo si
 * la caja estaba vacía; en el origen, si mandaba, hereda el más antiguo de los que quedan.
 */
export function moverCultivo(
  id: number,
  destinoId: number,
  cuando_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Traslado {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado: no se puede trasladar.");
  const cuando = instante(cuando_s, "la fecha del traslado");
  const nombreDe = (estacionId: number) =>
    (db.prepare("SELECT nombre FROM estaciones WHERE id = ?").get(estacionId) as { nombre: string } | undefined)?.nombre;
  const destinoNombre = nombreDe(destinoId);
  if (destinoNombre === undefined) throw new CultivoInvalido("Esa estación no existe.");
  if (destinoId === actual.estacion_id) throw new CultivoInvalido("El cultivo ya está en esa estación.");
  if (cuando > ahora_s + HOLGURA_FUTURO_S) throw new CultivoInvalido("El traslado no puede ser en el futuro.");
  const abierta = estanciasDe(id, db).at(-1);
  if (abierta && cuando < abierta.desde) {
    throw new CultivoInvalido("El traslado no puede ser anterior a su llegada a la caja en la que está.");
  }
  const origen = { id: actual.estacion_id, nombre: nombreDe(actual.estacion_id) ?? "" };
  return atomico(db, () => {
    exigirPlaza(destinoId, db);
    const mandaba = actual.manda === 1;
    db.prepare("UPDATE estancias SET hasta = ? WHERE cultivo_id = ? AND hasta IS NULL").run(cuando, id);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(id, destinoId, cuando);
    db.prepare("UPDATE cultivos SET estacion_id = ?, manda = 0 WHERE id = ?").run(destinoId, id);
    heredarMando(origen.id, db);
    heredarMando(destinoId, db);
    db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (?, ?, 'nota', ?)").run(
      id,
      cuando,
      `Trasladado de «${origen.nombre}» a «${destinoNombre}».`,
    );
    const heredero = mandaba
      ? ((db.prepare("SELECT * FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1").get(origen.id) ?? null) as Cultivo | null)
      : null;
    return { cultivo: buscarCultivo(id, db)!, origen, destino: { id: destinoId, nombre: destinoNombre }, cuando, heredero };
  });
}

/** Hace que un cultivo en curso sea el que manda en las consignas de su caja, en vez del que mandaba. */
export function hacerMandar(id: number, db: DatabaseSync = dbCompartida()): Cultivo {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado.");
  return atomico(db, () => {
    db.prepare("UPDATE cultivos SET manda = 0 WHERE estacion_id = ? AND fin IS NULL AND id <> ?").run(actual.estacion_id, id);
    db.prepare("UPDATE cultivos SET manda = 1 WHERE id = ?").run(id);
    return buscarCultivo(id, db)!;
  });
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

/** Orden de la lista de cultivos cerrados de `/cultivos` (`?orden=`). */
export type OrdenCerrados = "reciente" | "eficiencia";

/** `?orden=eficiencia` ordena por eficiencia; cualquier otra cosa, del más reciente al más antiguo. */
export function leerOrdenCerrados(v: unknown): OrdenCerrados {
  return v === "eficiencia" ? "eficiencia" : "reciente";
}

/**
 * Cultivos en el orden pedido. `reciente` deja el de `listarCultivos`; `eficiencia` va de
 * la mayor a la menor, con los que no la tienen (sin peso de sustrato) al final y, a
 * igualdad, el más reciente antes.
 */
export function ordenarCultivos(cultivos: CultivoConTotales[], orden: OrdenCerrados): CultivoConTotales[] {
  if (orden === "reciente") return cultivos;
  return [...cultivos].sort((a, b) => {
    if (a.eficiencia_pct === null || b.eficiencia_pct === null) {
      if (a.eficiencia_pct !== b.eficiencia_pct) return a.eficiencia_pct === null ? 1 : -1;
    } else if (a.eficiencia_pct !== b.eficiencia_pct) {
      return b.eficiencia_pct - a.eficiencia_pct;
    }
    return b.inicio - a.inicio || b.id - a.id;
  });
}

/** Cultivos en curso de una estación, con sus totales: primero el que manda y luego por antigüedad. */
export function cultivosEnCurso(estacionId: number, db: DatabaseSync = dbCompartida()): CultivoConTotales[] {
  const filas = db
    .prepare(`${SELECT_CON_TOTALES} WHERE c.estacion_id = ? AND c.fin IS NULL ORDER BY c.manda DESC, c.inicio, c.id`)
    .all(estacionId) as unknown as Omit<CultivoConTotales, "eficiencia_pct">[];
  return filas.map(conEficiencia);
}

/** El cultivo en curso que manda en una estación (el único, si solo hay uno), con sus totales, o `null`. */
export function cultivoEnCurso(estacionId: number, db: DatabaseSync = dbCompartida()): CultivoConTotales | null {
  return cultivosEnCurso(estacionId, db)[0] ?? null;
}

/** Si alguna estación tiene un cultivo en curso. */
export function hayCultivosEnCurso(db: DatabaseSync = dbCompartida()): boolean {
  return db.prepare("SELECT 1 FROM cultivos WHERE fin IS NULL LIMIT 1").get() !== undefined;
}

/** Cuántos cultivos (en curso y cerrados) se borrarían con la estación. */
export function contarCultivos(estacionId: number, db: DatabaseSync = dbCompartida()): number {
  return Number((db.prepare("SELECT COUNT(*) AS n FROM cultivos WHERE estacion_id = ?").get(estacionId) as { n: number }).n);
}

/**
 * Cuántos cultivos de otras cajas pasaron por esta: no se borran con ella, pero pierden las
 * lecturas (y con ellas el clima) del tiempo que estuvieron aquí.
 */
export function contarCultivosDePaso(estacionId: number, db: DatabaseSync = dbCompartida()): number {
  return Number(
    (
      db
        .prepare(
          `SELECT COUNT(DISTINCT s.cultivo_id) AS n FROM estancias s JOIN cultivos c ON c.id = s.cultivo_id
            WHERE s.estacion_id = ? AND c.estacion_id <> ?`,
        )
        .get(estacionId, estacionId) as { n: number }
    ).n,
  );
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
  const oleada = oleadaDeAnotacion(cultivoId, a, db);
  const r = db
    .prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto, peso_g, oleada) VALUES (?, ?, ?, ?, ?, ?)")
    .run(cultivoId, ts, a.tipo, texto, peso_g, oleada);
  return db.prepare("SELECT * FROM anotaciones WHERE id = ?").get(Number(r.lastInsertRowid)) as unknown as Anotacion;
}

/** Número de la última oleada con alguna cosecha en el cultivo, o `null` si no hay ninguna con oleada. */
export function ultimaOleada(cultivoId: number, db: DatabaseSync = dbCompartida()): number | null {
  const f = db
    .prepare("SELECT MAX(oleada) AS n FROM anotaciones WHERE cultivo_id = ? AND tipo = 'cosecha'")
    .get(cultivoId) as { n: number | null };
  return f.n === null ? null : Number(f.n);
}

/**
 * Oleada que se guarda con una anotación: `null` si no es una cosecha; en una cosecha, la
 * pedida (de 1 a la siguiente de la última, sin saltarse números) o, sin pedir, la última.
 */
function oleadaDeAnotacion(cultivoId: number, a: NuevaAnotacion, db: DatabaseSync): number | null {
  const pedida = a.oleada ?? null;
  if (a.tipo !== "cosecha") {
    if (pedida !== null) throw new CultivoInvalido("La oleada solo se apunta en las cosechas.");
    return null;
  }
  const ultima = ultimaOleada(cultivoId, db);
  if (pedida === null) return ultima ?? 1;
  if (!Number.isInteger(pedida) || pedida < 1) throw new CultivoInvalido("La oleada tiene que ser un número entero desde 1.");
  const siguiente = (ultima ?? 0) + 1;
  if (pedida > siguiente) {
    throw new CultivoInvalido(`La oleada no puede saltarse números: la siguiente es la ${siguiente}.`);
  }
  return pedida;
}

/** Lo cosechado en una oleada (o en las cosechas «sin oleada», con `oleada: null`). */
export interface OleadaRendimiento {
  /** Número de oleada, o `null` para las cosechas antiguas sin oleada. */
  oleada: number | null;
  /** Anotaciones de cosecha, pesadas o no. */
  cosechas: number;
  /** Suma de las cosechas pesadas. */
  gramos: number;
  /** Eficiencia biológica de esta oleada en %, o `null` sin peso de sustrato. */
  eficiencia_pct: number | null;
  /** Segundos Unix de su primera y su última cosecha. */
  primera: number;
  ultima: number;
  /** Días de calendario desde la primera cosecha de la oleada anterior a la de esta; `null` en la primera y en «sin oleada». */
  dias_desde_anterior: number | null;
}

export interface Rendimiento {
  /** Por número de oleada; las cosechas «sin oleada», si las hay, al final. */
  oleadas: OleadaRendimiento[];
  cosechas: number;
  total_g: number;
  eficiencia_pct: number | null;
  /** La oleada más alta apuntada, o `null`. */
  ultima_oleada: number | null;
  /** Segundos Unix de la primera cosecha, o `null` sin cosechas. */
  primera_cosecha: number | null;
  /** Días de calendario del inicio a la primera cosecha (0 el mismo día). */
  dias_hasta_primera: number | null;
  /** El último cambio de fase anotado antes de la primera cosecha (su texto), o `null`. */
  fase_previa: string | null;
  /** Días de ese cambio de fase a la primera cosecha. */
  dias_desde_fase: number | null;
  /** Media de `dias_desde_anterior` de las oleadas numeradas, o `null` con menos de dos. */
  dias_entre_oleadas: number | null;
  /** Días de cultivo: del inicio al cierre (o a ahora), como mínimo 1. */
  dias_cultivo: number;
  /** Gramos cosechados por día de cultivo, o `null` sin cosechas pesadas. */
  gramos_por_dia: number | null;
}

/**
 * Rendimiento de un cultivo: gramos y eficiencia por oleada, días hasta la primera cosecha
 * (desde el inicio y desde el último cambio de fase), días entre oleadas y gramos por día
 * de cultivo. Los días son de calendario en `zona`. `null` si el cultivo no existe.
 */
export function rendimiento(
  cultivoId: number,
  zona: string = zonaHoraria(),
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Rendimiento | null {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) return null;
  const filas = db
    .prepare(
      `SELECT ts, tipo, texto, peso_g, oleada FROM anotaciones
        WHERE cultivo_id = ? AND tipo IN ('fase', 'cosecha') ORDER BY ts, id`,
    )
    .all(cultivoId) as unknown as Pick<Anotacion, "ts" | "tipo" | "texto" | "peso_g" | "oleada">[];
  const cosechas = filas.filter((f) => f.tipo === "cosecha");
  const grupos = new Map<number | null, OleadaRendimiento>();
  for (const c of cosechas) {
    const clave = c.oleada === null ? null : Number(c.oleada);
    const g = grupos.get(clave) ?? {
      oleada: clave,
      cosechas: 0,
      gramos: 0,
      eficiencia_pct: null,
      primera: c.ts,
      ultima: c.ts,
      dias_desde_anterior: null,
    };
    g.cosechas += 1;
    g.gramos += c.peso_g ?? 0;
    g.ultima = c.ts;
    grupos.set(clave, g);
  }
  const oleadas = [...grupos.values()].sort((a, b) =>
    a.oleada === null ? 1 : b.oleada === null ? -1 : a.oleada - b.oleada,
  );
  const intervalos: number[] = [];
  let anterior: OleadaRendimiento | null = null;
  for (const o of oleadas) {
    o.gramos = Math.round(o.gramos * 10) / 10;
    o.eficiencia_pct = eficiencia(o.gramos, cultivo.sustrato_g);
    if (o.oleada === null) continue;
    if (anterior) {
      o.dias_desde_anterior = diasTranscurridos(anterior.primera, o.primera, zona);
      intervalos.push(o.dias_desde_anterior);
    }
    anterior = o;
  }
  const total_g = Math.round(cosechas.reduce((s, c) => s + (c.peso_g ?? 0), 0) * 10) / 10;
  const primera = cosechas[0]?.ts ?? null;
  const fase = primera === null ? undefined : filas.filter((f) => f.tipo === "fase" && f.ts <= primera).at(-1);
  const dias_cultivo = Math.max(1, diasTranscurridos(cultivo.inicio, cultivo.fin ?? ahora_s, zona));
  const numeradas = oleadas.filter((o) => o.oleada !== null);
  return {
    oleadas,
    cosechas: cosechas.length,
    total_g,
    eficiencia_pct: eficiencia(total_g, cultivo.sustrato_g),
    ultima_oleada: numeradas.length ? numeradas[numeradas.length - 1].oleada : null,
    primera_cosecha: primera,
    dias_hasta_primera: primera === null ? null : diasTranscurridos(cultivo.inicio, primera, zona),
    fase_previa: fase ? fase.texto : null,
    dias_desde_fase: fase && primera !== null ? diasTranscurridos(fase.ts, primera, zona) : null,
    dias_entre_oleadas: intervalos.length ? intervalos.reduce((s, d) => s + d, 0) / intervalos.length : null,
    dias_cultivo,
    gramos_por_dia: total_g > 0 ? total_g / dias_cultivo : null,
  };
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

/**
 * Fases y cosechas, entre `desde_s` y `hasta_s` (incluidos) y por orden, de los cultivos que
 * estaban en la estación en el momento de cada una (un cultivo trasladado deja aquí las de
 * su estancia y se lleva las demás).
 */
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
        WHERE a.tipo IN ('fase', 'cosecha') AND a.ts BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM estancias s
                       WHERE s.cultivo_id = c.id AND s.estacion_id = ?
                         AND a.ts >= s.desde AND (s.hasta IS NULL OR a.ts < s.hasta OR (a.ts = s.hasta AND c.fin = s.hasta)))
        ORDER BY a.ts, a.id`,
    )
    .all(desde_s, hasta_s, estacionId) as unknown as {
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
