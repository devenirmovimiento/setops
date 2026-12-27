// Equipo de las cajas en el inventario (categoría «equipo», migración 40): lo que monta
// cada estación —la placa ESP32, los dos sensores del bus (del modelo que sean), el flotador y la sonda del sustrato si
// los lleva, y cada pieza del catálogo (src/lib/componentes/catalogo.ts) declarada en su
// composición: conmutadores y cargas—. Sus filas en `insumos` las crea y mantiene la web, una
// por clave de equipo (`insumos.equipo`: 'placa:esp32', 'pieza:<id del catálogo>').
//
// Lo montado no son existencias: cada estación deja en `equipo_montado` cuántas piezas de
// cada clave lleva ahora, y el «en uso» de una fila es la suma de todas las cajas (calculado,
// no se edita). Las existencias de la fila son los **repuestos**: se apuntan con movimientos
// como las de cualquier insumo, igual que el precio, el mínimo y las notas, y nada de lo que
// hace este módulo las toca. Con el mínimo a 0 (el de fábrica) el equipo nunca entra en la
// lista de la compra; con un mínimo de repuestos puesto, sí, como cualquier insumo.
//
// Cuándo se rehace lo montado de una estación (`recalcularEquipo`, idempotente): al guardar
// su composición desde la web, al darla de alta, al pintar su subsección «Placa y
// composición» y, con su estado, una vez por minuto desde el recolector (el flotador y la
// sonda solo los dice la placa). Al quitarla, sus filas de `equipo_montado` se van en
// cascada. Una pieza que deja de usarse conserva su fila (con sus repuestos) y queda con 0 en
// uso.

import type { DatabaseSync } from "node:sqlite";
import { nombreModelo } from "./api-estacion/modelos-sensor";
import { IDS_SONDAS_SUELO } from "./api-estacion/suelo";
import type { EstadoEstacion } from "./api-estacion/tipos";
import { piezaCatalogo, PIEZAS_SENSOR } from "./componentes/catalogo";
import { fotoVista, leerPiezas } from "./composicion";
import { db as dbCompartida } from "./db";

/** La placa: una por estación. */
export const CLAVE_PLACA = "placa:esp32";
export const NOMBRE_PLACA = "Placa ESP32 DevKit de 38 pines";

/** La clave de equipo de una pieza del catálogo. */
export function claveDePieza(id: string): string {
  return `pieza:${id}`;
}

/** El nombre con que se da de alta la fila de una clave; `null` si la clave no es de nada conocido. */
export function nombreEquipo(clave: string): string | null {
  if (clave === CLAVE_PLACA) return NOMBRE_PLACA;
  const m = /^pieza:(.+)$/.exec(clave);
  const pieza = m ? piezaCatalogo(m[1]) : undefined;
  return pieza ? pieza.nombre : null;
}

/**
 * Lo que la placa dice de sus sensores opcionales: `true` o `false` si se sabe; `null` o sin
 * poner, no se sabe (y se conserva lo último apuntado).
 */
export interface Opcionales {
  deposito?: boolean | null;
  sustrato?: boolean | null;
  /** El modelo del sensor de CO₂ que ha identificado la placa (`scd40`, `scd41`…). */
  modeloCo2?: string | null;
}

/** Los opcionales según un `/api/estado`: sin el grupo, la caja no los lleva. */
export function opcionalesDeEstado(estado: Pick<EstadoEstacion, "sensores"> | null | undefined): Opcionales {
  if (!estado) return {};
  return { deposito: estado.sensores.deposito?.instalado ?? false, sustrato: estado.sensores.sustrato !== undefined };
}

/** Lo montado ahora en una estación, por clave. */
export function montadoEn(estacionId: number, db: DatabaseSync = dbCompartida()): Map<string, number> {
  const filas = db.prepare("SELECT equipo, cantidad FROM equipo_montado WHERE estacion_id = ?").all(estacionId) as {
    equipo: string;
    cantidad: number;
  }[];
  return new Map(filas.map((f) => [f.equipo, Number(f.cantidad)]));
}

/**
 * El nombre del modelo de los dos sensores del bus según lo último que la web vio: el de
 * temperatura y humedad, de su composición; el de CO₂, del equipo montado. Para las pantallas que
 * no preguntan a la placa.
 */
export function nombresSensoresDelBus(estacionId: number, db: DatabaseSync = dbCompartida()): { sht45: string; scd40: string } {
  const clima = fotoVista(estacionId, db)?.sht45?.modelo;
  const montado = montadoEn(estacionId, db);
  const co2 = PIEZAS_SENSOR.find((p) => p.elemento === "scd40" && montado.has(claveDePieza(p.id)));
  return { sht45: nombreModelo(typeof clima === "string" ? clima : null, "sht45"), scd40: nombreModelo(co2?.id, "scd40") };
}

/**
 * Lo que monta una estación según la base: la placa, los dos sensores del bus, el flotador y
 * la sonda (con `opcionales`, o si su pieza está declarada; sin saberlo, lo apuntado antes) y
 * las piezas del catálogo de su composición (las de una salida que la placa da por no
 * instalada no cuentan).
 */
export function montajeDe(estacionId: number, opcionales: Opcionales = {}, db: DatabaseSync = dbCompartida()): Map<string, number> {
  const montaje = new Map<string, number>();
  const sumar = (clave: string) => montaje.set(clave, (montaje.get(clave) ?? 0) + 1);
  const piezas = leerPiezas(estacionId, db);
  const foto = fotoVista(estacionId, db) ?? {};
  const antes = montadoEn(estacionId, db);
  sumar(CLAVE_PLACA);
  for (const elemento of ["sht45", "scd40", "deposito", "sustrato"] as const) {
    const declarada = piezas.find((p) => p.elemento === elemento && p.rol === "sensor" && p.pieza !== null)?.pieza ?? null;
    const delCatalogo = PIEZAS_SENSOR.filter((p) => p.elemento === elemento).map((p) => p.id);
    // El de temperatura y humedad, el modelo de la composición; el de CO₂, el que ha identificado
    // la placa o, sin saberlo, el último apuntado.
    const modelo =
      elemento === "sht45"
        ? foto.sht45?.modelo
        : elemento === "scd40"
          ? (opcionales.modeloCo2 ?? delCatalogo.find((id) => antes.has(claveDePieza(id))))
          : undefined;
    const pieza = declarada ?? delCatalogo.find((id) => id === modelo) ?? delCatalogo[0];
    if (!pieza) continue;
    let lleva: boolean;
    if (elemento === "sht45") lleva = true;
    // El SCD40, salvo que la composición lo declare no instalado.
    else if (elemento === "scd40") lleva = foto.scd40?.instalado !== false;
    else {
      const sabido = opcionales[elemento];
      if (sabido === true || sabido === false) lleva = sabido;
      else if (declarada !== null) lleva = true;
      // Sin saberlo: lo último apuntado de ese sensor.
      else lleva = delCatalogo.some((id) => antes.has(claveDePieza(id)));
    }
    if (lleva) sumar(claveDePieza(pieza));
  }
  // Las sondas de humedad del suelo, por su pin en la composición.
  for (const id of IDS_SONDAS_SUELO) if (typeof foto[id]?.pin === "number") sumar(claveDePieza("sonda-suelo"));
  // Y el flotador de la bandeja del riego.
  if (typeof foto.bandeja?.pin === "number") sumar(claveDePieza("flotador-bandeja"));
  for (const p of piezas) {
    if (p.rol === "sensor" || p.pieza === null || !piezaCatalogo(p.pieza)) continue;
    if (foto[p.elemento]?.instalada === false) continue;
    sumar(claveDePieza(p.pieza));
  }
  return montaje;
}

function mismo(a: Map<string, number>, b: Map<string, number>): boolean {
  return a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
}

/** En una transacción anidable: todo o nada. */
function enTransaccion<T>(db: DatabaseSync, f: () => T): T {
  db.exec("SAVEPOINT equipo");
  try {
    const r = f();
    db.exec("RELEASE equipo");
    return r;
  } catch (e) {
    db.exec("ROLLBACK TO equipo");
    db.exec("RELEASE equipo");
    throw e;
  }
}

/**
 * Se asegura de que cada clave tiene su fila de equipo en el inventario. Si ya hay un insumo
 * a mano con ese nombre (contado en unidades y sin clave), lo adopta en vez de duplicarlo;
 * si no se puede, la fila nueva lleva « (equipo)» detrás. Una fila retirada que vuelve a
 * estar en uso se pone en uso. Nunca toca existencias, mínimo, precio ni notas.
 */
export function asegurarFilas(claves: Iterable<string>, ahora_s: number = Math.floor(Date.now() / 1000), db: DatabaseSync = dbCompartida()): void {
  for (const clave of claves) {
    const fila = db.prepare("SELECT id, retirado_en FROM insumos WHERE equipo = ?").get(clave) as
      | { id: number; retirado_en: number | null }
      | undefined;
    if (fila) {
      if (fila.retirado_en !== null) db.prepare("UPDATE insumos SET retirado_en = NULL WHERE id = ?").run(fila.id);
      continue;
    }
    const nombre = nombreEquipo(clave);
    if (!nombre) continue;
    const mismoNombre = db.prepare("SELECT id, unidad, equipo FROM insumos WHERE nombre = ?").get(nombre) as
      | { id: number; unidad: string; equipo: string | null }
      | undefined;
    if (mismoNombre && mismoNombre.equipo === null && mismoNombre.unidad === "unidades") {
      db.prepare("UPDATE insumos SET categoria = 'equipo', equipo = ?, retirado_en = NULL WHERE id = ?").run(clave, mismoNombre.id);
      continue;
    }
    const libre = mismoNombre ? `${nombre} (equipo)` : nombre;
    db.prepare(
      "INSERT INTO insumos (nombre, categoria, unidad, minimo, precio, notas, creado_en, equipo) VALUES (?, 'equipo', 'unidades', 0, NULL, '', ?, ?)",
    ).run(libre, Math.floor(ahora_s), clave);
  }
}

/**
 * Rehace lo montado de una estación y se asegura de que cada pieza tiene su fila en el
 * inventario. Idempotente: si nada cambia, no escribe. Devuelve si ha cambiado lo montado.
 */
export function recalcularEquipo(
  estacionId: number,
  opcionales: Opcionales = {},
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): boolean {
  if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) return false;
  return enTransaccion(db, () => {
    const montaje = montajeDe(estacionId, opcionales, db);
    const antes = montadoEn(estacionId, db);
    const cambia = !mismo(montaje, antes);
    if (cambia) {
      db.prepare("DELETE FROM equipo_montado WHERE estacion_id = ?").run(estacionId);
      const insertar = db.prepare("INSERT INTO equipo_montado (estacion_id, equipo, cantidad) VALUES (?, ?, ?)");
      for (const [clave, cantidad] of montaje) insertar.run(estacionId, clave, cantidad);
    }
    // También sin cambios: una fila que alguien haya retirado vuelve si está en uso.
    asegurarFilas(montaje.keys(), ahora_s, db);
    return cambia;
  });
}

/** Rehace lo montado de todas las estaciones, sin saber sus opcionales (se conserva lo apuntado). */
export function recalcularTodoElEquipo(ahora_s: number = Math.floor(Date.now() / 1000), db: DatabaseSync = dbCompartida()): void {
  const ids = (db.prepare("SELECT id FROM estaciones ORDER BY id").all() as { id: number }[]).map((f) => Number(f.id));
  for (const id of ids) recalcularEquipo(id, {}, ahora_s, db);
}

/** Lo que hay en uso de una clave: cuántas en total y en qué cajas. */
export interface UsoEquipo {
  total: number;
  cajas: { id: number; nombre: string; cantidad: number }[];
}

/** El uso de cada clave de equipo, sumando todas las estaciones. */
export function usoDelEquipo(db: DatabaseSync = dbCompartida()): Map<string, UsoEquipo> {
  const filas = db
    .prepare(
      `SELECT m.equipo, m.cantidad, e.id, e.nombre FROM equipo_montado m JOIN estaciones e ON e.id = m.estacion_id
       ORDER BY m.equipo, e.nombre COLLATE NOCASE, e.id`,
    )
    .all() as { equipo: string; cantidad: number; id: number; nombre: string }[];
  const uso = new Map<string, UsoEquipo>();
  for (const f of filas) {
    const u = uso.get(f.equipo) ?? { total: 0, cajas: [] };
    u.total += Number(f.cantidad);
    u.cajas.push({ id: Number(f.id), nombre: f.nombre, cantidad: Number(f.cantidad) });
    uso.set(f.equipo, u);
  }
  return uso;
}

/** «2 en uso: caja1, caja2 (×2)», o «sin usar». */
export function textoUso(uso: UsoEquipo | null | undefined): string {
  if (!uso || uso.total === 0) return "sin usar";
  return `${uso.total} en uso: ${uso.cajas.map((c) => (c.cantidad > 1 ? `${c.nombre} (×${c.cantidad})` : c.nombre)).join(", ")}`;
}
