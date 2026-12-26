// Inventario de insumos: lo que se gasta y se compra (sustrato, grano, bolsas, filtros,
// discos de los atomizadores, alcohol…). Cada insumo tiene su unidad, un mínimo y, si se
// quiere, un precio orientativo por unidad.
//
// Las existencias no se guardan: son la suma de los movimientos del insumo. Una entrada
// (compra) suma, una salida (gasto) resta y un ajuste deja las existencias en lo que se
// cuenta de verdad, apuntando la diferencia. Así nada cambia sin dejar rastro.
//
// Lista de la compra: cuando un insumo queda por debajo de su mínimo se crea una tarea de
// compra ligada a él (src/lib/tareas.ts, `insumo_id`), solo si no hay ya una pendiente. Al
// volver a su mínimo con una entrada, la tarea pendiente se da por hecha.
//
// Gasto: al empezar un cultivo se descuenta lo que gasta (src/app/cultivos/acciones.ts),
// con lo que la receta propone como consumo habitual (`receta_insumos`), y al cambiar un
// filtro o los discos en el mantenimiento se ofrece descontar el repuesto. Una salida que
// dejaría las existencias en negativo no se apunta salvo que se pida expresamente.
//
// Equipo: la categoría `equipo` lleva lo que monta cada caja (placa, sensores, piezas de su
// composición). Esas filas las crea y mantiene src/lib/equipo.ts; aquí se les añade lo que hay
// en uso (calculado) y sus existencias son los repuestos.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";
import { textoUso, usoDelEquipo, type UsoEquipo } from "./equipo";
import {
  CATEGORIAS_INSUMO,
  CANTIDAD_MAXIMA,
  LONGITUD_INSUMO,
  esCategoriaInsumo,
  esTipoMovimiento,
  esUnidadInsumo,
  textoCantidad,
  textoCoste,
  type CategoriaInsumo,
  type TipoMovimiento,
  type UnidadInsumo,
} from "./inventario-formato";
import { textoCompra, type ArticuloCompra } from "./lista-compra";
import { completarTarea, crearTarea, type TareaConNombres } from "./tareas";

export * from "./inventario-formato";

export interface Insumo {
  id: number;
  nombre: string;
  categoria: CategoriaInsumo;
  unidad: UnidadInsumo;
  minimo: number;
  /** Precio orientativo por unidad; `null` sin precio. */
  precio: number | null;
  notas: string;
  creado_en: number;
  /** Segundos Unix en que se retiró de la lista; `null` si está en uso. */
  retirado_en: number | null;
  /** Clave del equipo que la web lleva sola (src/lib/equipo.ts); `null` en los dados de alta a mano. */
  equipo: string | null;
}

export interface InsumoConExistencias extends Insumo {
  existencias: number;
  /** Está por debajo de su mínimo (y en uso). */
  falta: boolean;
  /** Su tarea de compra pendiente, si la hay. */
  tarea_id: number | null;
  /** Del equipo que lleva la web: cuántas hay montadas y en qué cajas; `null` en los demás. */
  en_uso: UsoEquipo | null;
}

export interface Movimiento {
  id: number;
  insumo_id: number;
  ts: number;
  tipo: TipoMovimiento;
  /** Con signo: lo que sumó o restó a las existencias. */
  cantidad: number;
  motivo: string;
  cultivo_id: number | null;
  estacion_id: number | null;
  /**
   * Salida: su coste al precio de ese momento. Entrada: lo que se pagó, si se apuntó al
   * comprarla (`apuntarCompra`). `null` sin precio y en los ajustes.
   */
  coste: number | null;
}

export interface MovimientoConNombres extends Movimiento {
  insumo_nombre: string;
  unidad: UnidadInsumo;
  cultivo_nombre: string | null;
  estacion_nombre: string | null;
  /** Existencias justo después de este movimiento. */
  existencias_despues: number;
}

export interface DatosInsumo {
  nombre: string;
  categoria: string;
  unidad: string;
  minimo?: number | null;
  precio?: number | null;
  notas?: string;
}

export class InsumoInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "InsumoInvalido";
  }
}

/** Una o varias salidas dejarían las existencias en negativo y no se pidió seguir igual. */
export class ExistenciasInsuficientes extends InsumoInvalido {
  constructor(public readonly faltan: Falta[]) {
    super(
      `No hay bastante: ${faltan
        .map((f) => `de ${f.nombre} quedan ${textoCantidad(f.existencias, f.unidad)} y se gastarían ${textoCantidad(f.pedida, f.unidad)}`)
        .join("; ")}.`,
    );
    this.name = "ExistenciasInsuficientes";
  }
}

export interface Falta {
  insumo_id: number;
  nombre: string;
  unidad: UnidadInsumo;
  existencias: number;
  pedida: number;
}

/** Un gasto de un insumo: cuánto (positivo, en su unidad). */
export interface Gasto {
  insumo_id: number;
  cantidad: number;
}

// ------------------------------------------------------------------ insumos

const unaLinea = (v: string | undefined) => (v ?? "").replace(/\s+/g, " ").trim();

function validar(d: DatosInsumo): Required<Omit<DatosInsumo, "categoria" | "unidad">> & { categoria: CategoriaInsumo; unidad: UnidadInsumo } {
  const nombre = unaLinea(d.nombre);
  if (!nombre) throw new InsumoInvalido("Escribe el nombre del insumo.");
  if (nombre.length > LONGITUD_INSUMO.nombre) throw new InsumoInvalido(`El nombre no puede pasar de ${LONGITUD_INSUMO.nombre} caracteres.`);
  if (!esCategoriaInsumo(d.categoria)) throw new InsumoInvalido("Elige la categoría.");
  if (!esUnidadInsumo(d.unidad)) throw new InsumoInvalido("Elige la unidad.");
  const minimo = d.minimo ?? 0;
  if (!Number.isFinite(minimo) || minimo < 0 || minimo > CANTIDAD_MAXIMA) throw new InsumoInvalido("El mínimo tiene que ser un número de 0 en adelante.");
  const precio = d.precio ?? null;
  if (precio !== null && (!Number.isFinite(precio) || precio < 0 || precio > CANTIDAD_MAXIMA)) {
    throw new InsumoInvalido("El precio tiene que ser un número de 0 en adelante.");
  }
  const notas = (d.notas ?? "").trim();
  if (notas.length > LONGITUD_INSUMO.notas) throw new InsumoInvalido(`Las notas no pueden pasar de ${LONGITUD_INSUMO.notas} caracteres.`);
  return { nombre, categoria: d.categoria, unidad: d.unidad, minimo, precio, notas };
}

function nombreRepetido(e: unknown): boolean {
  return /UNIQUE constraint failed: insumos\.nombre/.test((e as Error).message);
}

const SELECT_INSUMO = `
  SELECT i.*,
         COALESCE((SELECT SUM(m.cantidad) FROM movimientos_insumo m WHERE m.insumo_id = i.id), 0) AS existencias,
         (SELECT MIN(t.id) FROM tareas t WHERE t.insumo_id = i.id AND t.hecha_en IS NULL AND t.borrada_en IS NULL) AS tarea_id
    FROM insumos i`;

/** Redondeo para que 0,1 + 0,2 no deje 0,30000000000000004 de existencias. */
const redondear = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

function conExistencias(f: Record<string, unknown>, uso: Map<string, UsoEquipo>): InsumoConExistencias {
  const existencias = redondear(Number(f.existencias));
  const i = f as unknown as Insumo;
  return {
    ...i,
    equipo: i.equipo ?? null,
    en_uso: i.equipo ? (uso.get(i.equipo) ?? { total: 0, cajas: [] }) : null,
    minimo: Number(i.minimo),
    precio: i.precio === null ? null : Number(i.precio),
    existencias,
    falta: i.retirado_en === null && existencias < Number(i.minimo),
    tarea_id: f.tarea_id === null ? null : Number(f.tarea_id),
  };
}

/** Un insumo con sus existencias; `null` si no existe. */
export function buscarInsumo(id: number, db: DatabaseSync = dbCompartida()): InsumoConExistencias | null {
  const f = db.prepare(`${SELECT_INSUMO} WHERE i.id = ?`).get(id) as Record<string, unknown> | undefined;
  return f ? conExistencias(f, usoDelEquipo(db)) : null;
}

/** Los insumos en uso (o los retirados), por categoría y nombre. */
export function listarInsumos(opciones: { retirados?: boolean } = {}, db: DatabaseSync = dbCompartida()): InsumoConExistencias[] {
  const donde = opciones.retirados ? "i.retirado_en IS NOT NULL" : "i.retirado_en IS NULL";
  const orden = Object.keys(CATEGORIAS_INSUMO)
    .map((c, i) => `WHEN '${c}' THEN ${i}`)
    .join(" ");
  const uso = usoDelEquipo(db);
  return (db.prepare(`${SELECT_INSUMO} WHERE ${donde} ORDER BY CASE i.categoria ${orden} END, i.nombre COLLATE NOCASE`).all() as Record<
    string,
    unknown
  >[]).map((f) => conExistencias(f, uso));
}

/** Existencias de un insumo: la suma de sus movimientos. */
export function existencias(insumoId: number, db: DatabaseSync = dbCompartida()): number {
  const f = db.prepare("SELECT COALESCE(SUM(cantidad), 0) AS n FROM movimientos_insumo WHERE insumo_id = ?").get(insumoId) as { n: number };
  return redondear(Number(f.n));
}

/** En una transacción anidable (SAVEPOINT): todo o nada. */
function enTransaccion<T>(db: DatabaseSync, nombre: string, f: () => T): T {
  db.exec(`SAVEPOINT ${nombre}`);
  try {
    const r = f();
    db.exec(`RELEASE ${nombre}`);
    return r;
  } catch (e) {
    db.exec(`ROLLBACK TO ${nombre}`);
    db.exec(`RELEASE ${nombre}`);
    throw e;
  }
}

/**
 * Da de alta un insumo. Con `existenciasIniciales`, apunta un ajuste «Existencias
 * iniciales»; si así queda por debajo del mínimo, crea su tarea de compra.
 */
export function crearInsumo(
  datos: DatosInsumo,
  opciones: { existenciasIniciales?: number | null; zona: string; ahora_s?: number },
  db: DatabaseSync = dbCompartida(),
): InsumoConExistencias {
  const d = validar(datos);
  const ahora_s = opciones.ahora_s ?? Math.floor(Date.now() / 1000);
  const iniciales = opciones.existenciasIniciales ?? null;
  if (iniciales !== null && (!Number.isFinite(iniciales) || iniciales < 0 || iniciales > CANTIDAD_MAXIMA)) {
    throw new InsumoInvalido("Las existencias tienen que ser un número de 0 en adelante.");
  }
  return enTransaccion(db, "insumo_nuevo", () => {
    let id: number;
    try {
      id = Number(
        db
          .prepare("INSERT INTO insumos (nombre, categoria, unidad, minimo, precio, notas, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(d.nombre, d.categoria, d.unidad, d.minimo, d.precio, d.notas, ahora_s).lastInsertRowid,
      );
    } catch (e) {
      if (nombreRepetido(e)) throw new InsumoInvalido(`Ya hay un insumo que se llama «${d.nombre}».`);
      throw e;
    }
    if (iniciales !== null && iniciales > 0) {
      db.prepare("INSERT INTO movimientos_insumo (insumo_id, ts, tipo, cantidad, motivo) VALUES (?, ?, 'ajuste', ?, 'Existencias iniciales')").run(
        id,
        ahora_s,
        iniciales,
      );
    }
    revisarCompra(id, opciones.zona, ahora_s, db);
    return buscarInsumo(id, db)!;
  });
}

/**
 * Cambia los datos de un insumo (no sus existencias: eso es un movimiento). Si con el
 * mínimo nuevo queda por debajo, crea su tarea de compra.
 */
export function editarInsumo(
  id: number,
  datos: DatosInsumo,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): InsumoConExistencias {
  const actual = buscarInsumo(id, db);
  if (!actual) throw new InsumoInvalido("Ese insumo ya no existe.");
  // El equipo que lleva la web sigue siendo equipo y se cuenta en unidades.
  const d = validar(actual.equipo ? { ...datos, categoria: "equipo", unidad: "unidades" } : datos);
  return enTransaccion(db, "insumo_editado", () => {
    try {
      db.prepare("UPDATE insumos SET nombre = ?, categoria = ?, unidad = ?, minimo = ?, precio = ?, notas = ? WHERE id = ?").run(
        d.nombre,
        d.categoria,
        d.unidad,
        d.minimo,
        d.precio,
        d.notas,
        id,
      );
    } catch (e) {
      if (nombreRepetido(e)) throw new InsumoInvalido(`Ya hay un insumo que se llama «${d.nombre}».`);
      throw e;
    }
    revisarCompra(id, zona, ahora_s, db);
    return buscarInsumo(id, db)!;
  });
}

/**
 * Retira un insumo de la lista (o lo vuelve a poner en uso con `retirar = false`). Se
 * conserva con sus movimientos, que cuentan en el coste de los cultivos. Al retirarlo, su
 * tarea de compra pendiente va a la papelera.
 */
export function retirarInsumo(
  id: number,
  retirar = true,
  zona = "UTC",
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): boolean {
  const insumo = buscarInsumo(id, db);
  if (retirar && insumo?.en_uso && insumo.en_uso.total > 0) {
    throw new InsumoInvalido(`No se puede retirar: hay ${textoUso(insumo.en_uso)}. Sale de aquí al quitarlo de la composición de esas cajas.`);
  }
  return enTransaccion(db, "insumo_retirado", () => {
    const r = db
      .prepare(`UPDATE insumos SET retirado_en = ? WHERE id = ? AND retirado_en IS ${retirar ? "NULL" : "NOT NULL"}`)
      .run(retirar ? ahora_s : null, id);
    if (Number(r.changes) === 0) return false;
    if (retirar) {
      db.prepare("UPDATE tareas SET borrada_en = ? WHERE insumo_id = ? AND hecha_en IS NULL AND borrada_en IS NULL").run(ahora_s, id);
      avisarCambio({ tipo: "tarea" });
    } else {
      revisarCompra(id, zona, ahora_s, db);
    }
    return true;
  });
}

// ------------------------------------------------------------------ movimientos

export interface DatosMovimiento {
  tipo: TipoMovimiento;
  /**
   * Entrada y salida: cuánto entra o sale (positivo). Ajuste: las existencias que hay de
   * verdad (se apunta la diferencia).
   */
  cantidad: number;
  motivo?: string;
  cultivo_id?: number | null;
  estacion_id?: number | null;
  /** Apuntar una salida aunque deje las existencias en negativo. */
  forzar?: boolean;
  /** Entrada: lo que se pagó por ella (en total). En las salidas se calcula con el precio del insumo. */
  coste?: number | null;
}

function validarCantidad(cantidad: number, tipo: TipoMovimiento): void {
  if (!Number.isFinite(cantidad) || cantidad < 0 || cantidad > CANTIDAD_MAXIMA) {
    throw new InsumoInvalido("La cantidad tiene que ser un número de 0 en adelante.");
  }
  if (tipo !== "ajuste" && cantidad === 0) throw new InsumoInvalido("La cantidad tiene que ser mayor que 0.");
}

/** Lo que falta para cada gasto que dejaría su insumo en negativo (vacío si alcanza para todos). */
export function comprobarGastos(gastos: Gasto[], db: DatabaseSync = dbCompartida()): Falta[] {
  const porInsumo = new Map<number, number>();
  for (const g of gastos) porInsumo.set(g.insumo_id, (porInsumo.get(g.insumo_id) ?? 0) + g.cantidad);
  const faltan: Falta[] = [];
  for (const [id, pedida] of porInsumo) {
    const insumo = buscarInsumo(id, db);
    if (!insumo) throw new InsumoInvalido("Uno de los insumos ya no existe.");
    if (redondear(insumo.existencias - pedida) < 0) {
      faltan.push({ insumo_id: id, nombre: insumo.nombre, unidad: insumo.unidad, existencias: insumo.existencias, pedida });
    }
  }
  return faltan;
}

/**
 * Apunta un movimiento de un insumo y revisa su tarea de compra. Una salida que lo dejaría
 * en negativo lanza `ExistenciasInsuficientes` salvo con `forzar`. Devuelve el movimiento
 * y la tarea de compra creada, si la hay.
 */
export function registrarMovimiento(
  insumoId: number,
  datos: DatosMovimiento,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): { movimiento: Movimiento; tarea: TareaConNombres | null } {
  if (!esTipoMovimiento(datos.tipo)) throw new InsumoInvalido("Tipo de movimiento desconocido.");
  validarCantidad(datos.cantidad, datos.tipo);
  const motivo = unaLinea(datos.motivo);
  if (motivo.length > LONGITUD_INSUMO.motivo) throw new InsumoInvalido(`El motivo no puede pasar de ${LONGITUD_INSUMO.motivo} caracteres.`);
  return enTransaccion(db, "movimiento_insumo", () => {
    const insumo = buscarInsumo(insumoId, db);
    if (!insumo) throw new InsumoInvalido("Ese insumo ya no existe.");
    let delta: number;
    if (datos.tipo === "entrada") delta = datos.cantidad;
    else if (datos.tipo === "salida") {
      delta = -datos.cantidad;
      if (!datos.forzar && redondear(insumo.existencias + delta) < 0) {
        throw new ExistenciasInsuficientes([
          { insumo_id: insumo.id, nombre: insumo.nombre, unidad: insumo.unidad, existencias: insumo.existencias, pedida: datos.cantidad },
        ]);
      }
    } else {
      delta = redondear(datos.cantidad - insumo.existencias);
      if (delta === 0) throw new InsumoInvalido(`Ya constan ${textoCantidad(insumo.existencias, insumo.unidad)}: no hay nada que ajustar.`);
    }
    const coste =
      datos.tipo === "salida" && insumo.precio !== null
        ? redondear(datos.cantidad * insumo.precio)
        : datos.tipo === "entrada" && datos.coste !== undefined && datos.coste !== null
          ? redondear(datos.coste)
          : null;
    const id = Number(
      db
        .prepare(
          "INSERT INTO movimientos_insumo (insumo_id, ts, tipo, cantidad, motivo, cultivo_id, estacion_id, coste) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(insumo.id, ahora_s, datos.tipo, delta, motivo, datos.cultivo_id ?? null, datos.estacion_id ?? null, coste).lastInsertRowid,
    );
    const tarea = revisarCompra(insumo.id, zona, ahora_s, db);
    const movimiento = db.prepare("SELECT * FROM movimientos_insumo WHERE id = ?").get(id) as unknown as Movimiento;
    return { movimiento, tarea };
  });
}

/**
 * Descuenta varios gastos a la vez (los de un cultivo nuevo): todos o ninguno. Si alguno
 * dejaría su insumo en negativo, lanza `ExistenciasInsuficientes` con todos los que faltan,
 * salvo con `forzar`. Los gastos de cantidad 0 se saltan. Devuelve las tareas de compra creadas.
 */
export function gastar(
  gastos: Gasto[],
  opciones: { motivo: string; cultivo_id?: number | null; estacion_id?: number | null; forzar?: boolean; zona: string; ahora_s?: number },
  db: DatabaseSync = dbCompartida(),
): TareaConNombres[] {
  const utiles = gastos.filter((g) => g.cantidad > 0);
  for (const g of utiles) validarCantidad(g.cantidad, "salida");
  const ahora_s = opciones.ahora_s ?? Math.floor(Date.now() / 1000);
  return enTransaccion(db, "gastos_insumo", () => {
    if (!opciones.forzar) {
      const faltan = comprobarGastos(utiles, db);
      if (faltan.length > 0) throw new ExistenciasInsuficientes(faltan);
    }
    const tareas: TareaConNombres[] = [];
    for (const g of utiles) {
      const { tarea } = registrarMovimiento(
        g.insumo_id,
        { tipo: "salida", cantidad: g.cantidad, motivo: opciones.motivo, cultivo_id: opciones.cultivo_id, estacion_id: opciones.estacion_id, forzar: true },
        opciones.zona,
        ahora_s,
        db,
      );
      if (tarea) tareas.push(tarea);
    }
    return tareas;
  });
}

/** Los movimientos (de un insumo, o de todos), del más reciente al más antiguo, con las existencias que dejó cada uno. */
export function listarMovimientos(
  filtro: { insumoId?: number; cultivoId?: number } = {},
  limite = 500,
  db: DatabaseSync = dbCompartida(),
): MovimientoConNombres[] {
  const partes: string[] = [];
  const params: number[] = [];
  if (filtro.insumoId !== undefined) {
    partes.push("m.insumo_id = ?");
    params.push(filtro.insumoId);
  }
  if (filtro.cultivoId !== undefined) {
    partes.push("m.cultivo_id = ?");
    params.push(filtro.cultivoId);
  }
  const donde = partes.length > 0 ? `WHERE ${partes.join(" AND ")}` : "";
  const filas = db
    .prepare(
      `SELECT * FROM (
         SELECT m.*, i.nombre AS insumo_nombre, i.unidad, c.nombre AS cultivo_nombre, e.nombre AS estacion_nombre,
                SUM(m.cantidad) OVER (PARTITION BY m.insumo_id ORDER BY m.ts, m.id) AS existencias_despues
           FROM movimientos_insumo m
           JOIN insumos i ON i.id = m.insumo_id
           LEFT JOIN cultivos c ON c.id = m.cultivo_id
           LEFT JOIN estaciones e ON e.id = m.estacion_id
       ) m ${donde}
       ORDER BY m.ts DESC, m.id DESC LIMIT ?`,
    )
    .all(...params, limite) as unknown as MovimientoConNombres[];
  return filas.map((f) => ({ ...f, cantidad: Number(f.cantidad), existencias_despues: redondear(Number(f.existencias_despues)) }));
}

// ------------------------------------------------------------------ compra

/** La tarea de compra pendiente de un insumo, o `null`. */
export function tareaDeCompra(insumoId: number, db: DatabaseSync = dbCompartida()): number | null {
  const f = db
    .prepare("SELECT MIN(id) AS id FROM tareas WHERE insumo_id = ? AND hecha_en IS NULL AND borrada_en IS NULL")
    .get(insumoId) as { id: number | null };
  return f.id === null ? null : Number(f.id);
}

/** Lo que conviene comprar de un insumo para volver a su mínimo (como poco, una unidad). */
export function cantidadSugerida(insumo: Pick<InsumoConExistencias, "existencias" | "minimo" | "unidad">): number {
  const falta = redondear(insumo.minimo - insumo.existencias);
  return insumo.unidad === "unidades" ? Math.max(1, Math.ceil(falta)) : Math.max(0, falta);
}

function detalleCompra(insumo: InsumoConExistencias): string {
  const partes = [
    `Quedan ${textoCantidad(insumo.existencias, insumo.unidad)}; el mínimo es ${textoCantidad(insumo.minimo, insumo.unidad)}.`,
    insumo.precio !== null ? `Precio orientativo: ${textoCoste(insumo.precio)} por ${insumo.unidad === "unidades" ? "unidad" : insumo.unidad}.` : "",
    insumo.notas,
  ];
  return partes.filter(Boolean).join(" ").slice(0, 1000);
}

/**
 * Revisa la tarea de compra de un insumo tras un cambio: si está en uso y por debajo de su
 * mínimo y no tiene una pendiente, la crea para hoy (y la devuelve); si ya llega a su
 * mínimo y tenía una pendiente, la da por hecha.
 */
export function revisarCompra(
  insumoId: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): TareaConNombres | null {
  const insumo = buscarInsumo(insumoId, db);
  if (!insumo || insumo.retirado_en !== null) return null;
  if (insumo.falta) {
    if (insumo.tarea_id !== null) return null;
    return crearTarea(
      { tipo: "compra", titulo: `Comprar ${insumo.nombre}`.slice(0, 120), detalle: detalleCompra(insumo), vence: ahora_s, insumo_id: insumo.id },
      zona,
      ahora_s,
      db,
    );
  }
  if (insumo.tarea_id !== null) completarTarea(insumo.tarea_id, zona, ahora_s, db);
  return null;
}

export interface LineaCompra {
  insumo: InsumoConExistencias;
  /** Lo que falta para volver al mínimo. */
  cantidad: number;
}

/** Lo que falta: los insumos en uso por debajo de su mínimo, con cuánto comprar. */
export function listaDeCompra(db: DatabaseSync = dbCompartida()): LineaCompra[] {
  return listarInsumos({}, db)
    .filter((i) => i.falta)
    .map((insumo) => ({ insumo, cantidad: cantidadSugerida(insumo) }));
}

/** Una línea de la lista de la compra con lo que necesita el navegador (src/lib/lista-compra.ts). */
export function articuloCompra({ insumo, cantidad }: LineaCompra): ArticuloCompra {
  return {
    id: insumo.id,
    nombre: insumo.nombre,
    unidad: insumo.unidad,
    cantidad,
    quedan: insumo.existencias,
    precio: insumo.precio,
    notas: insumo.notas,
    tarea_id: insumo.tarea_id,
  };
}

/** La lista de la compra como texto, para copiarla: una línea por insumo. */
export function textoListaCompra(lista: LineaCompra[]): string {
  return textoCompra(lista.map(articuloCompra));
}

export interface DatosCompra {
  /** Cuánto se compró, en la unidad del insumo (mayor que 0). */
  cantidad: number;
  /** Lo que se pagó en total; `null` si no se apunta. */
  precio: number | null;
}

/**
 * «Comprado» desde la lista de la compra: apunta la entrada de lo comprado con lo que se
 * pagó y, si se pagó algo, pone al día el precio orientativo del insumo (precio por unidad
 * de esta compra). La tarea de compra se da por hecha sola si vuelve a su mínimo
 * (`revisarCompra`); si aún no llega, sigue pendiente y el insumo sigue en la lista.
 */
export function apuntarCompra(
  insumoId: number,
  datos: DatosCompra,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): { insumo: InsumoConExistencias; movimiento: Movimiento } {
  validarCantidad(datos.cantidad, "entrada");
  const precio = datos.precio;
  if (precio !== null && (!Number.isFinite(precio) || precio < 0 || precio > CANTIDAD_MAXIMA)) {
    throw new InsumoInvalido("El precio tiene que ser un número de 0 en adelante.");
  }
  return enTransaccion(db, "compra_insumo", () => {
    if (!buscarInsumo(insumoId, db)) throw new InsumoInvalido("Ese insumo ya no existe.");
    if (precio !== null) {
      db.prepare("UPDATE insumos SET precio = ? WHERE id = ?").run(redondear(precio / datos.cantidad), insumoId);
    }
    const { movimiento } = registrarMovimiento(
      insumoId,
      { tipo: "entrada", cantidad: datos.cantidad, motivo: "Compra (desde la lista de la compra)", coste: precio },
      zona,
      ahora_s,
      db,
    );
    return { insumo: buscarInsumo(insumoId, db)!, movimiento };
  });
}

// ------------------------------------------------------------------ cultivos y recetas

export interface GastoDeCultivo {
  insumo_id: number;
  nombre: string;
  unidad: UnidadInsumo;
  /** Lo gastado (positivo). */
  cantidad: number;
  /** `null` si alguna salida no tenía precio. */
  coste: number | null;
}

export interface CosteDeCultivo {
  lineas: GastoDeCultivo[];
  /** La suma de lo que tiene precio; `null` si nada lo tiene. */
  coste: number | null;
  /** Hay gastos sin precio: el coste se queda corto. */
  incompleto: boolean;
}

interface FilaGastoDeCultivo {
  insumo_id: number;
  nombre: string;
  unidad: UnidadInsumo;
  cantidad: number;
  coste: number | null;
  sin_precio: number;
}

/** Lo que gastó un cultivo, en lo que da la consulta agrupada por insumo. */
function costeDeFilas(filas: FilaGastoDeCultivo[]): CosteDeCultivo {
  const lineas = filas.map((f) => ({
    insumo_id: Number(f.insumo_id),
    nombre: f.nombre,
    unidad: f.unidad,
    cantidad: redondear(Number(f.cantidad)),
    coste: Number(f.sin_precio) > 0 ? null : redondear(Number(f.coste)),
  }));
  const conPrecio = filas.filter((f) => f.coste !== null);
  return {
    lineas,
    coste: conPrecio.length > 0 ? redondear(conPrecio.reduce((s, f) => s + Number(f.coste), 0)) : null,
    incompleto: filas.some((f) => Number(f.sin_precio) > 0),
  };
}

/** Lo que ha gastado un cultivo en insumos y lo que le costó. */
export function costeDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): CosteDeCultivo {
  const filas = db
    .prepare(
      `SELECT m.insumo_id, i.nombre, i.unidad, -SUM(m.cantidad) AS cantidad,
              SUM(m.coste) AS coste, SUM(m.coste IS NULL) AS sin_precio
         FROM movimientos_insumo m JOIN insumos i ON i.id = m.insumo_id
        WHERE m.cultivo_id = ? AND m.tipo = 'salida'
        GROUP BY m.insumo_id ORDER BY i.nombre COLLATE NOCASE`,
    )
    .all(cultivoId) as unknown as FilaGastoDeCultivo[];
  return costeDeFilas(filas);
}

/**
 * Lo mismo que `costeDeCultivo` para todos los cultivos que han gastado algo, en una sola
 * consulta (el tablero de rendimiento): por el id del cultivo. El que no está no gastó nada.
 */
export function costesDeCultivos(db: DatabaseSync = dbCompartida()): Map<number, CosteDeCultivo> {
  const porCultivo = new Map<number, FilaGastoDeCultivo[]>();
  for (const f of db
    .prepare(
      `SELECT m.cultivo_id, m.insumo_id, i.nombre, i.unidad, -SUM(m.cantidad) AS cantidad,
              SUM(m.coste) AS coste, SUM(m.coste IS NULL) AS sin_precio
         FROM movimientos_insumo m JOIN insumos i ON i.id = m.insumo_id
        WHERE m.cultivo_id IS NOT NULL AND m.tipo = 'salida'
        GROUP BY m.cultivo_id, m.insumo_id ORDER BY m.cultivo_id, i.nombre COLLATE NOCASE`,
    )
    .all() as unknown as (FilaGastoDeCultivo & { cultivo_id: number })[]) {
    const lista = porCultivo.get(Number(f.cultivo_id)) ?? [];
    lista.push(f);
    porCultivo.set(Number(f.cultivo_id), lista);
  }
  return new Map([...porCultivo].map(([id, filas]) => [id, costeDeFilas(filas)]));
}

/** El consumo habitual de cada receta (por su id), solo de los insumos en uso. */
export function consumosDeRecetas(db: DatabaseSync = dbCompartida()): Record<string, Gasto[]> {
  const filas = db
    .prepare(
      `SELECT r.receta, r.insumo_id, r.cantidad FROM receta_insumos r JOIN insumos i ON i.id = r.insumo_id
        WHERE i.retirado_en IS NULL ORDER BY r.receta, r.insumo_id`,
    )
    .all() as { receta: string; insumo_id: number; cantidad: number }[];
  const porReceta: Record<string, Gasto[]> = {};
  for (const f of filas) (porReceta[f.receta] ??= []).push({ insumo_id: Number(f.insumo_id), cantidad: Number(f.cantidad) });
  return porReceta;
}

/** Guarda el consumo habitual de una receta (sustituye al que tuviera). */
export function guardarConsumoDeReceta(receta: string, gastos: Gasto[], db: DatabaseSync = dbCompartida()): void {
  if (!/^(predefinida|propia):[\w-]+$/.test(receta)) throw new InsumoInvalido("Esa receta no existe.");
  enTransaccion(db, "consumo_receta", () => {
    db.prepare("DELETE FROM receta_insumos WHERE receta = ?").run(receta);
    const insertar = db.prepare("INSERT INTO receta_insumos (receta, insumo_id, cantidad) VALUES (?, ?, ?)");
    for (const g of gastos) if (g.cantidad > 0) insertar.run(receta, g.insumo_id, g.cantidad);
  });
}

// ------------------------------------------------------------------ lista sugerida

/** Para empezar: lo que suele hacer falta en dos cajas de fructificación. Se edita después. */
export const INSUMOS_SUGERIDOS: readonly (DatosInsumo & { categoria: CategoriaInsumo; unidad: UnidadInsumo })[] = [
  { nombre: "Paja picada", categoria: "sustrato", unidad: "kg", minimo: 5, notas: "Para pasteurizar." },
  { nombre: "Serrín de haya", categoria: "sustrato", unidad: "kg", minimo: 5, notas: "Pellets de calefacción sin aditivos." },
  { nombre: "Grano inoculado", categoria: "grano", unidad: "g", minimo: 500, notas: "Pedirlo con una semana de margen." },
  { nombre: "Semillas para brotes", categoria: "semillas", unidad: "g", minimo: 100, notas: "Sin tratar, para germinar." },
  { nombre: "Abono líquido", categoria: "nutrientes", unidad: "ml", minimo: 100, notas: "Diluido en el riego de las plantas." },
  { nombre: "Bandejas de cultivo", categoria: "macetas", unidad: "unidades", minimo: 2 },
  { nombre: "Bolsas de cultivo con filtro", categoria: "envases", unidad: "unidades", minimo: 10 },
  { nombre: "Filtro HEPA de repuesto", categoria: "filtros", unidad: "unidades", minimo: 1 },
  { nombre: "Discos de los atomizadores", categoria: "atomizadores", unidad: "unidades", minimo: 2 },
  { nombre: "Alcohol de 70°", categoria: "limpieza", unidad: "l", minimo: 0.5 },
  { nombre: "Agua destilada", categoria: "otros", unidad: "l", minimo: 5, notas: "Para los atomizadores: deja menos cal en los discos." },
];

/** Los sugeridos que aún no están en el inventario (por nombre, retirados incluidos). */
export function sugeridosQueFaltan(db: DatabaseSync = dbCompartida()): typeof INSUMOS_SUGERIDOS {
  const nombres = new Set(
    (db.prepare("SELECT nombre FROM insumos").all() as { nombre: string }[]).map((f) => f.nombre.toLocaleLowerCase("es")),
  );
  return INSUMOS_SUGERIDOS.filter((s) => !nombres.has(s.nombre.toLocaleLowerCase("es")));
}

/**
 * Da de alta de una vez varios insumos de la lista sugerida, cada uno con las existencias
 * que se hayan contado (y el mínimo, que se puede cambiar): todos o ninguno.
 */
export function crearVarios(
  insumos: { datos: DatosInsumo; existencias: number | null }[],
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): InsumoConExistencias[] {
  return enTransaccion(db, "insumos_varios", () =>
    insumos.map((i) => crearInsumo(i.datos, { existenciasIniciales: i.existencias, zona, ahora_s }, db)),
  );
}
