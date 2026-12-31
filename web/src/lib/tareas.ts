// Tareas: lo que hay que hacer y aún no está hecho. Sirven para el cultivo (revisar los
// bloques, cosechar, rehidratar), el mantenimiento de una caja (limpiarla, cambiar una
// pieza), las compras (sustrato, grano, filtros), la preparación (pasteurizar, inocular) y
// lo demás. Una tarea puede ir ligada a un cultivo o a una estación, tener fecha y repetirse:
// al marcarla hecha, si se repite, se crea la siguiente.
//
// Las fechas son días, no horas: `vence` es la medianoche de ese día en la zona de la web.
// Una tarea está vencida desde el día siguiente al suyo. No son alertas: se ven en `/tareas`,
// en el panel de inicio, en su cultivo, en su estación y en el contador de la barra lateral,
// y si se pide, salen una vez al día por los canales de alerta (src/lib/resumen-tareas.ts).
//
// Además de a mano, se crean solas al entrar un cultivo en una fase de su receta
// (src/lib/tareas-receta.ts), desde un aviso de mantenimiento vencido
// (`tareaDeMantenimiento` aquí abajo) y al bajar un insumo del inventario de su mínimo
// (la tarea de compra, src/lib/inventario.ts).

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { avisarTarea } from "./en-vivo-servidor";
import { instanteLocal, partesLocales } from "./zona-horaria";

import { LONGITUD_TAREA, esTipoTarea, type TipoTarea } from "./tareas-formato";
import { formatoFecha } from "@/lib/fechas";
import { paginar } from "./tabla";

export { LONGITUD_TAREA, TIPOS_TAREA, enlaceTarea, esTipoTarea, type TipoTarea } from "./tareas-formato";

export interface Tarea {
  id: number;
  tipo: TipoTarea;
  titulo: string;
  detalle: string;
  cultivo_id: number | null;
  estacion_id: number | null;
  /** Medianoche (en la zona de la web) del día en que toca, en segundos Unix; `null` sin fecha. */
  vence: number | null;
  /** Cada cuántos días se repite; `null` si no se repite. */
  repetir_dias: number | null;
  /** Segundos Unix en que se marcó hecha; `null` mientras está pendiente. */
  hecha_en: number | null;
  creada_en: number;
  /** Segundos Unix en que se borró (está en la papelera, src/lib/papelera.ts); `null` si no. */
  borrada_en: number | null;
  /** Fase de la receta del cultivo que la creó (src/lib/tareas-receta.ts); `null` si no viene de una receta. */
  fase: string | null;
  /** Cambio de fase (programación) que la creó; `null` si no viene de una receta. */
  programacion_id: number | null;
  /** Aviso de mantenimiento de su estación del que sale (src/lib/mantenimiento.ts); `null` si ninguno. */
  mantenimiento: TipoMantenimientoTarea | null;
  /** Insumo del inventario cuya compra es (src/lib/inventario.ts); `null` si ninguno. */
  insumo_id: number | null;
}

/** Los tipos de mantenimiento de src/lib/mantenimiento.ts (aquí solo el nombre, sin importar el módulo). */
export type TipoMantenimientoTarea = "deposito" | "limpieza_deposito" | "filtro" | "discos" | "calibracion_co2" | "calibracion_ph" | "calibracion_ec" | "contraste_humedad" | "limpieza";

export interface TareaConNombres extends Tarea {
  cultivo_nombre: string | null;
  estacion_nombre: string | null;
  /** Unidad del insumo de una tarea de compra («kg», «unidades»), para apuntar lo comprado. */
  insumo_unidad?: string | null;
}

/** Cuándo toca una tarea pendiente respecto a hoy. */
export type Urgencia = "vencida" | "hoy" | "proxima" | "sin_fecha";

export interface NuevaTarea {
  tipo: TipoTarea;
  titulo: string;
  detalle?: string;
  cultivo_id?: number | null;
  estacion_id?: number | null;
  vence?: number | null;
  repetir_dias?: number | null;
  /** Origen: solo lo ponen las tareas de las recetas y de los avisos de mantenimiento, no el formulario. */
  fase?: string | null;
  programacion_id?: number | null;
  mantenimiento?: TipoMantenimientoTarea | null;
  insumo_id?: number | null;
}

export class TareaInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "TareaInvalida";
  }
}


/** Medianoche (en `zona`) del día en el que cae `t_s`. */
export function inicioDelDia(t_s: number, zona: string): number {
  const p = partesLocales(t_s, zona);
  return instanteLocal(p.anio, p.mes, p.dia, 0, zona);
}

/** Medianoche (en `zona`) del día que está `dias` días después del de `t_s` (calendario: vale con el cambio de hora). */
export function sumarDias(t_s: number, dias: number, zona: string): number {
  const p = partesLocales(t_s, zona);
  return instanteLocal(p.anio, p.mes, p.dia + dias, 0, zona);
}

/** Cuándo toca una tarea pendiente: por su día frente al de `ahora_s`. */
export function urgencia(tarea: Pick<Tarea, "vence">, ahora_s: number, zona: string): Urgencia {
  if (tarea.vence === null) return "sin_fecha";
  const hoy = inicioDelDia(ahora_s, zona);
  return tarea.vence < hoy ? "vencida" : tarea.vence === hoy ? "hoy" : "proxima";
}

/** Cuántas de las que no corren prisa (próximas y sin fecha) enseña `/tareas` por página. */
export const LEJANAS_POR_PAGINA = 20;

export interface PendientesRepartidas {
  /** Vencidas y de hoy: salen siempre, en todas las páginas. */
  tocan: TareaConNombres[];
  /** Las de esta página, de las próximas y sin fecha. */
  lejanas: TareaConNombres[];
  /** Cuántas próximas y sin fecha hay en total. */
  total: number;
  pagina: number;
  paginas: number;
  /** El puesto (desde 0) de la primera de la página. */
  desde: number;
}

/**
 * Reparte las pendientes (en su orden, `tareasPendientes`) entre las que ya tocan y una página
 * de las demás. Sin `pagina`, la que tiene la tarea `tarea` (la de `enlaceTarea`) o la primera.
 */
export function repartirPendientes(
  pendientes: readonly TareaConNombres[],
  ahora_s: number,
  zona: string,
  pedida: { pagina?: number; tarea?: number; porPagina?: number } = {},
): PendientesRepartidas {
  const porPagina = pedida.porPagina ?? LEJANAS_POR_PAGINA;
  const tocan: TareaConNombres[] = [];
  const lejanas: TareaConNombres[] = [];
  for (const t of pendientes) (["vencida", "hoy"].includes(urgencia(t, ahora_s, zona)) ? tocan : lejanas).push(t);
  const suya = Math.floor(Math.max(0, lejanas.findIndex((t) => t.id === pedida.tarea)) / porPagina) + 1;
  const { pagina, paginas, desde } = paginar(lejanas.length, pedida.pagina ?? suya, porPagina);
  return { tocan, lejanas: lejanas.slice(desde, desde + porPagina), total: lejanas.length, pagina, paginas, desde };
}

const SELECT = `
  SELECT t.*, c.nombre AS cultivo_nombre, e.nombre AS estacion_nombre, i.unidad AS insumo_unidad
    FROM tareas t
    LEFT JOIN cultivos c ON c.id = t.cultivo_id
    LEFT JOIN estaciones e ON e.id = t.estacion_id
    LEFT JOIN insumos i ON i.id = t.insumo_id`;

function validar(d: NuevaTarea, zona: string, db: DatabaseSync) {
  if (!esTipoTarea(d.tipo)) throw new TareaInvalida("Tipo de tarea desconocido.");
  const titulo = (d.titulo ?? "").replace(/\s+/g, " ").trim();
  if (!titulo) throw new TareaInvalida("Escribe qué hay que hacer.");
  if (titulo.length > LONGITUD_TAREA.titulo) throw new TareaInvalida(`El título no puede pasar de ${LONGITUD_TAREA.titulo} caracteres.`);
  const detalle = (d.detalle ?? "").trim();
  if (detalle.length > LONGITUD_TAREA.detalle) throw new TareaInvalida(`El detalle no puede pasar de ${LONGITUD_TAREA.detalle} caracteres.`);
  const cultivo_id = d.cultivo_id ?? null;
  if (cultivo_id !== null && !db.prepare("SELECT 1 FROM cultivos WHERE id = ?").get(cultivo_id)) {
    throw new TareaInvalida("Ese cultivo no existe.");
  }
  let estacion_id = d.estacion_id ?? null;
  if (estacion_id !== null && !db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacion_id)) {
    throw new TareaInvalida("Esa estación no existe.");
  }
  // La de un cultivo es también de la caja en la que está, si no se dice otra.
  if (cultivo_id !== null && estacion_id === null) {
    estacion_id = Number((db.prepare("SELECT estacion_id FROM cultivos WHERE id = ?").get(cultivo_id) as { estacion_id: number }).estacion_id);
  }
  let vence: number | null = null;
  if (d.vence !== null && d.vence !== undefined) {
    if (!Number.isFinite(d.vence)) throw new TareaInvalida("La fecha no es válida.");
    vence = inicioDelDia(d.vence, zona);
  }
  const repetir_dias = d.repetir_dias ?? null;
  if (repetir_dias !== null) {
    if (!Number.isInteger(repetir_dias) || repetir_dias < 1 || repetir_dias > 365) {
      throw new TareaInvalida("Se puede repetir cada 1 a 365 días.");
    }
    if (vence === null) throw new TareaInvalida("Una tarea que se repite necesita una fecha de la que partir.");
  }
  return {
    tipo: d.tipo,
    titulo,
    detalle,
    cultivo_id,
    estacion_id,
    vence,
    repetir_dias,
    fase: d.fase ?? null,
    programacion_id: d.programacion_id ?? null,
    mantenimiento: d.mantenimiento ?? null,
    insumo_id: d.insumo_id ?? null,
  };
}

const INSERTAR = `INSERT INTO tareas (tipo, titulo, detalle, cultivo_id, estacion_id, vence, repetir_dias, creada_en, fase, programacion_id, mantenimiento, insumo_id)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** Una tarea por su id; `null` si no existe o está en la papelera. */
export function buscarTarea(id: number, db: DatabaseSync = dbCompartida()): TareaConNombres | null {
  return (db.prepare(`${SELECT} WHERE t.id = ? AND t.borrada_en IS NULL`).get(id) ?? null) as TareaConNombres | null;
}

/** Apunta una tarea pendiente. */
export function crearTarea(
  datos: NuevaTarea,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): TareaConNombres {
  const d = validar(datos, zona, db);
  const r = db
    .prepare(INSERTAR)
    .run(d.tipo, d.titulo, d.detalle, d.cultivo_id, d.estacion_id, d.vence, d.repetir_dias, ahora_s, d.fase, d.programacion_id, d.mantenimiento, d.insumo_id);
  const id = Number(r.lastInsertRowid);
  avisarTarea(id, db);
  return buscarTarea(id, db)!;
}

/** Lo que se cambia al editar una tarea: lo mismo que se apunta, sin su origen. */
export type EdicionTarea = Omit<NuevaTarea, "fase" | "programacion_id" | "mantenimiento" | "insumo_id">;

/**
 * Si una tarea nació de una receta, de un aviso de mantenimiento o de un insumo: entonces
 * su tipo, su vínculo y su repetición son los de ese origen y al editarla no cambian.
 */
export function tareaVinculada(t: Pick<Tarea, "programacion_id" | "mantenimiento" | "insumo_id">): boolean {
  return t.programacion_id !== null || t.mantenimiento !== null || t.insumo_id !== null;
}

/**
 * Edita una tarea pendiente: título, tipo, detalle, fecha, repetición, cultivo y estación,
 * con la misma validación que al apuntarla. La de una receta, un mantenimiento o un insumo
 * (`tareaVinculada`) solo cambia título, detalle y fecha: lo demás sigue siendo el de su
 * origen, y el vínculo no se pierde. `null` si no existe, está hecha o está en la papelera.
 */
export function editarTarea(
  id: number,
  datos: EdicionTarea,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): TareaConNombres | null {
  const tarea = buscarTarea(id, db);
  if (!tarea || tarea.hecha_en !== null) return null;
  const vinculada = tareaVinculada(tarea);
  const d = validar(
    {
      tipo: vinculada ? tarea.tipo : datos.tipo,
      titulo: datos.titulo,
      detalle: datos.detalle,
      vence: datos.vence,
      cultivo_id: vinculada ? tarea.cultivo_id : datos.cultivo_id,
      estacion_id: vinculada ? tarea.estacion_id : datos.estacion_id,
      repetir_dias: vinculada ? tarea.repetir_dias : datos.repetir_dias,
    },
    zona,
    db,
  );
  const r = db
    .prepare(
      `UPDATE tareas SET tipo = ?, titulo = ?, detalle = ?, cultivo_id = ?, estacion_id = ?, vence = ?, repetir_dias = ?
        WHERE id = ? AND hecha_en IS NULL AND borrada_en IS NULL`,
    )
    .run(d.tipo, d.titulo, d.detalle, d.cultivo_id, d.estacion_id, d.vence, d.repetir_dias, id);
  if (Number(r.changes) === 0) return null;
  avisarTarea(id, db);
  return buscarTarea(id, db);
}

/**
 * Marca una tarea como hecha. Si se repite, crea la siguiente, a `repetir_dias` días de hoy
 * (no de su fecha: una tarea hecha con retraso no deja la siguiente ya vencida). Devuelve la
 * hecha y, si la hay, la nueva; `null` si no existía o ya estaba hecha.
 */
export function completarTarea(
  id: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): { hecha: TareaConNombres; siguiente: TareaConNombres | null } | null {
  const tarea = buscarTarea(id, db);
  if (!tarea || tarea.hecha_en !== null) return null;
  db.exec("SAVEPOINT tarea_hecha");
  try {
    db.prepare("UPDATE tareas SET hecha_en = ? WHERE id = ? AND hecha_en IS NULL").run(ahora_s, id);
    let siguiente: TareaConNombres | null = null;
    if (tarea.repetir_dias !== null) {
      // La siguiente sigue siendo de la misma fase o del mismo aviso: sale con ellos.
      const r = db
        .prepare(INSERTAR)
        .run(
          tarea.tipo,
          tarea.titulo,
          tarea.detalle,
          tarea.cultivo_id,
          tarea.estacion_id,
          sumarDias(ahora_s, tarea.repetir_dias, zona),
          tarea.repetir_dias,
          ahora_s,
          tarea.fase,
          tarea.programacion_id,
          tarea.mantenimiento,
          tarea.insumo_id,
        );
      siguiente = buscarTarea(Number(r.lastInsertRowid), db);
    }
    db.exec("RELEASE tarea_hecha");
    avisarTarea(id, db);
    return { hecha: buscarTarea(id, db)!, siguiente };
  } catch (e) {
    db.exec("ROLLBACK TO tarea_hecha");
    db.exec("RELEASE tarea_hecha");
    throw e;
  }
}

/** Vuelve a dejar pendiente una tarea hecha (por error). No deshace la siguiente de una que se repite. */
export function reabrirTarea(id: number, db: DatabaseSync = dbCompartida()): TareaConNombres | null {
  db.prepare("UPDATE tareas SET hecha_en = NULL WHERE id = ? AND borrada_en IS NULL").run(id);
  avisarTarea(id, db);
  return buscarTarea(id, db);
}

/**
 * Lo que dejó «Deshacer» tras marcar una tarea hecha: la tarea reabierta (`null` si ya no
 * estaba hecha o no existe, y entonces no se ha tocado nada) y qué ha pasado con la siguiente
 * de una que se repite: quitada, conservada porque alguien la cambió, o ninguna que quitar.
 */
export interface TareaDeshecha {
  reabierta: TareaConNombres | null;
  siguiente: "quitada" | "tocada" | "ninguna";
}

/**
 * «Deshacer» del aviso que sale al marcar una tarea hecha: la reabre y, si al completarla se
 * creó la siguiente (`siguienteId`, la que devolvió `completarTarea`), la quita, pero solo si
 * nadie la ha tocado: sigue pendiente y fuera de la papelera, con la misma fecha con la que se
 * creó y lo mismo que la reabierta. Si se cambió (otra fecha, otro título, ya hecha…), se
 * queda y lo dice `siguiente: "tocada"`. La siguiente se borra del todo, no va a la papelera:
 * es la copia que creó la web sin que nadie la pidiera, y volver a marcar hecha la tarea la crea
 * otra vez.
 */
export function deshacerTareaHecha(
  id: number,
  siguienteId: number | null,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): TareaDeshecha {
  const tarea = buscarTarea(id, db);
  if (!tarea || tarea.hecha_en === null) return { reabierta: null, siguiente: "ninguna" };
  const hecha_en = tarea.hecha_en;
  let siguiente: TareaDeshecha["siguiente"] = "ninguna";
  db.exec("SAVEPOINT deshacer_hecha");
  try {
    db.prepare("UPDATE tareas SET hecha_en = NULL WHERE id = ? AND borrada_en IS NULL").run(id);
    const s = siguienteId !== null && siguienteId !== id ? (db.prepare("SELECT * FROM tareas WHERE id = ?").get(siguienteId) as Tarea | undefined) : undefined;
    // En la papelera o ya borrada: alguien la quitó, no hay nada que hacer con ella.
    if (s && s.borrada_en === null) {
      const intacta =
        tarea.repetir_dias !== null &&
        s.hecha_en === null &&
        s.creada_en === hecha_en &&
        s.vence === sumarDias(hecha_en, tarea.repetir_dias, zona) &&
        s.tipo === tarea.tipo &&
        s.titulo === tarea.titulo &&
        s.detalle === tarea.detalle &&
        s.cultivo_id === tarea.cultivo_id &&
        s.estacion_id === tarea.estacion_id &&
        s.repetir_dias === tarea.repetir_dias &&
        s.fase === tarea.fase &&
        s.programacion_id === tarea.programacion_id &&
        s.mantenimiento === tarea.mantenimiento &&
        s.insumo_id === tarea.insumo_id;
      if (intacta) {
        db.prepare("DELETE FROM tareas WHERE id = ? AND hecha_en IS NULL AND borrada_en IS NULL").run(s.id);
        siguiente = "quitada";
      } else {
        siguiente = "tocada";
      }
    }
    db.exec("RELEASE deshacer_hecha");
  } catch (e) {
    db.exec("ROLLBACK TO deshacer_hecha");
    db.exec("RELEASE deshacer_hecha");
    throw e;
  }
  // La siguiente era del mismo cultivo y de la misma caja: con avisar de esta basta.
  avisarTarea(id, db);
  return { reabierta: buscarTarea(id, db), siguiente };
}

/** Pasa una tarea pendiente a `dias` días después de hoy (o de su fecha, si esa es posterior). */
export function posponerTarea(
  id: number,
  dias: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): TareaConNombres | null {
  const tarea = buscarTarea(id, db);
  if (!tarea || tarea.hecha_en !== null) return null;
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw new TareaInvalida("Se puede posponer de 1 a 365 días.");
  const base = Math.max(tarea.vence ?? 0, inicioDelDia(ahora_s, zona));
  db.prepare("UPDATE tareas SET vence = ? WHERE id = ?").run(sumarDias(base, dias, zona), id);
  avisarTarea(id, db);
  return buscarTarea(id, db);
}

/**
 * Cambia una tarea pendiente a otro día (desde el calendario: arrastrándola o con «Mover
 * a»). Vale cualquier día, también uno pasado. `null` si no existe, está en la papelera o
 * ya está hecha.
 */
export function moverTarea(
  id: number,
  dia_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): TareaConNombres | null {
  if (!Number.isFinite(dia_s)) throw new TareaInvalida("La fecha no es válida.");
  const r = db
    .prepare("UPDATE tareas SET vence = ? WHERE id = ? AND hecha_en IS NULL AND borrada_en IS NULL")
    .run(inicioDelDia(dia_s, zona), id);
  if (Number(r.changes) === 0) return null;
  avisarTarea(id, db);
  return buscarTarea(id, db);
}

/**
 * Borra una tarea: la manda a la papelera (src/lib/papelera.ts), de donde se recupera
 * durante 30 días. `false` si no existía o ya estaba borrada.
 */
export function eliminarTarea(
  id: number,
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): boolean {
  const borrada = Number(db.prepare("UPDATE tareas SET borrada_en = ? WHERE id = ? AND borrada_en IS NULL").run(ahora_s, id).changes) > 0;
  if (borrada) avisarTarea(id, db);
  return borrada;
}

export interface FiltroTareas {
  tipo?: TipoTarea;
  cultivoId?: number;
  estacionId?: number;
}

function donde(filtro: FiltroTareas): { sql: string; params: number[] | string[] | (number | string)[] } {
  const partes: string[] = [];
  const params: (number | string)[] = [];
  if (filtro.tipo) {
    partes.push("t.tipo = ?");
    params.push(filtro.tipo);
  }
  if (filtro.cultivoId !== undefined) {
    partes.push("t.cultivo_id = ?");
    params.push(filtro.cultivoId);
  }
  if (filtro.estacionId !== undefined) {
    partes.push("t.estacion_id = ?");
    params.push(filtro.estacionId);
  }
  return { sql: partes.map((p) => ` AND ${p}`).join(""), params };
}

/** Las pendientes: primero las que tienen fecha, de la más antigua a la más lejana, y al final las que no. */
export function tareasPendientes(filtro: FiltroTareas = {}, db: DatabaseSync = dbCompartida()): TareaConNombres[] {
  const d = donde(filtro);
  return db
    .prepare(`${SELECT} WHERE t.hecha_en IS NULL AND t.borrada_en IS NULL${d.sql} ORDER BY (t.vence IS NULL), t.vence, t.id`)
    .all(...d.params) as unknown as TareaConNombres[];
}

/** Las últimas hechas, de la más reciente a la más antigua. */
export function tareasHechas(filtro: FiltroTareas = {}, limite = 20, db: DatabaseSync = dbCompartida()): TareaConNombres[] {
  const d = donde(filtro);
  return db
    .prepare(`${SELECT} WHERE t.hecha_en IS NOT NULL AND t.borrada_en IS NULL${d.sql} ORDER BY t.hecha_en DESC, t.id DESC LIMIT ?`)
    .all(...d.params, limite) as unknown as TareaConNombres[];
}

/** Cuántas hay vencidas, para hoy y en total pendientes. */
export function resumenTareas(ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): { vencidas: number; hoy: number; pendientes: number } {
  const hoy = inicioDelDia(ahora_s, zona);
  const f = db
    .prepare(
      `SELECT COUNT(*) AS pendientes,
              COALESCE(SUM(vence IS NOT NULL AND vence < ?), 0) AS vencidas,
              COALESCE(SUM(vence = ?), 0) AS hoy
         FROM tareas WHERE hecha_en IS NULL AND borrada_en IS NULL`,
    )
    .get(hoy, hoy) as { pendientes: number; vencidas: number; hoy: number };
  return { vencidas: Number(f.vencidas), hoy: Number(f.hoy), pendientes: Number(f.pendientes) };
}

/** «3 tareas pendientes: 1 vencida y 1 para hoy». */
export function textoResumenTareas(r: { vencidas: number; hoy: number; pendientes: number }): string {
  if (r.pendientes === 0) return "No hay tareas pendientes";
  const total = r.pendientes === 1 ? "1 tarea pendiente" : `${r.pendientes} tareas pendientes`;
  const partes = [
    r.vencidas > 0 ? (r.vencidas === 1 ? "1 vencida" : `${r.vencidas} vencidas`) : "",
    r.hoy > 0 ? `${r.hoy} para hoy` : "",
  ].filter(Boolean);
  return partes.length > 0 ? `${total}: ${partes.join(" y ")}` : total;
}

/** Las pendientes que ya tocan: las vencidas y las de hoy, de la más antigua a la más nueva. */
export function tareasQueTocan(ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): TareaConNombres[] {
  const manana = sumarDias(ahora_s, 1, zona);
  return db
    .prepare(`${SELECT} WHERE t.hecha_en IS NULL AND t.borrada_en IS NULL AND t.vence IS NOT NULL AND t.vence < ? ORDER BY t.vence, t.id`)
    .all(manana) as unknown as TareaConNombres[];
}

// ------------------------------------------------------------ desde el mantenimiento

/** La tarea pendiente de un aviso de mantenimiento de una estación, o `null` si no hay. */
export function tareaDeMantenimiento(
  estacionId: number,
  tipo: TipoMantenimientoTarea,
  db: DatabaseSync = dbCompartida(),
): TareaConNombres | null {
  return (db
    .prepare(
      `${SELECT} WHERE t.estacion_id = ? AND t.mantenimiento = ? AND t.hecha_en IS NULL AND t.borrada_en IS NULL ORDER BY t.id LIMIT 1`,
    )
    .get(estacionId, tipo) ?? null) as TareaConNombres | null;
}

/** Las tareas pendientes de los avisos de mantenimiento de una estación, por tipo. */
export function tareasDeMantenimiento(
  estacionId: number,
  db: DatabaseSync = dbCompartida(),
): Partial<Record<TipoMantenimientoTarea, number>> {
  const filas = db
    .prepare(
      `SELECT mantenimiento, MIN(id) AS id FROM tareas
        WHERE estacion_id = ? AND mantenimiento IS NOT NULL AND hecha_en IS NULL AND borrada_en IS NULL
        GROUP BY mantenimiento`,
    )
    .all(estacionId) as { mantenimiento: TipoMantenimientoTarea; id: number }[];
  return Object.fromEntries(filas.map((f) => [f.mantenimiento, Number(f.id)]));
}

/**
 * La tarea de un aviso de mantenimiento: la crea para hoy, ligada a la estación, o devuelve
 * la que ya estaba pendiente (una por aviso). `titulo` es lo que hay que hacer («Cambiar el
 * filtro HEPA»). `creada` dice si es nueva. `null` si la estación no existe.
 */
export function crearTareaDeMantenimiento(
  estacionId: number,
  tipo: TipoMantenimientoTarea,
  titulo: string,
  detalle: string,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): { tarea: TareaConNombres; creada: boolean } | null {
  if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) return null;
  db.exec("SAVEPOINT tarea_mantenimiento");
  try {
    const previa = tareaDeMantenimiento(estacionId, tipo, db);
    const resultado = previa
      ? { tarea: previa, creada: false }
      : {
          tarea: crearTarea(
            { tipo: "mantenimiento", titulo, detalle: detalle.slice(0, LONGITUD_TAREA.detalle), estacion_id: estacionId, vence: ahora_s, mantenimiento: tipo },
            zona,
            ahora_s,
            db,
          ),
          creada: true,
        };
    db.exec("RELEASE tarea_mantenimiento");
    return resultado;
  } catch (e) {
    db.exec("ROLLBACK TO tarea_mantenimiento");
    db.exec("RELEASE tarea_mantenimiento");
    throw e;
  }
}

const fechaCorta = new Map<string, Intl.DateTimeFormat>();

/** Cuándo toca, en palabras: «hoy», «mañana», «vencida hace 3 días», «el 12 dic». */
export function textoVence(tarea: Pick<Tarea, "vence">, ahora_s: number, zona: string): string {
  if (tarea.vence === null) return "sin fecha";
  const hoy = inicioDelDia(ahora_s, zona);
  // Días de calendario entre los dos (las medianoches no distan siempre 24 h: cambio de hora).
  const dias = Math.round((tarea.vence - hoy) / 86_400);
  if (dias === 0) return "hoy";
  if (dias === 1) return "mañana";
  if (dias === -1) return "vencida ayer";
  if (dias < 0) return `vencida hace ${-dias} días`;
  if (dias < 7) return `en ${dias} días`;
  let f = fechaCorta.get(zona);
  if (!f) {
    f = formatoFecha("corta", zona);
    fechaCorta.set(zona, f);
  }
  return `el ${f.format(new Date(tarea.vence * 1000))}`;
}

/** Como `textoVence`, donde ya se dice que está vencida (bajo «Tareas vencidas»): «ayer», «hace 3 días». */
export function textoVenceSinEstado(tarea: Pick<Tarea, "vence">, ahora_s: number, zona: string): string {
  return textoVence(tarea, ahora_s, zona).replace(/^vencida /, "");
}

/** `AAAA-MM-DD` del día de `t_s` en `zona`, para un `<input type="date">`. */
export function fechaParaCampo(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${p.anio}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}
