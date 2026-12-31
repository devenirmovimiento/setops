// Reglas de alerta calladas en una caja («No avisar más de esto en caja1»): la tabla
// `alertas_calladas` (migración 49). Una regla se apaga para todas las cajas con su variable
// `SETOPS_ALERTA_*=no`; esto la apaga solo en una, sin reiniciar: la sonda que siempre marca
// de más, la caja del garaje con poca cobertura.
//
// Solo se callan reglas que nunca son graves (`REGLAS_CALLABLES`). El motor
// (src/lib/alertas.ts, `evaluarEstacion`) quita las condiciones de las calladas antes de
// activar nada y las da por evaluadas, así que la alerta que hubiera activa se resuelve sola
// en la vuelta siguiente y no vuelve a saltar. «Volver a avisar» borra la fila: la regla se
// evalúa otra vez y su espera empieza de cero.
//
// Sin React ni Next: lo usan el motor, las acciones, el panel de la estación y los tests.

import type { DatabaseSync } from "node:sqlite";
import type { ReglaAlerta } from "./alertas";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";

/**
 * Las reglas que se pueden callar en una caja, con su nombre. Son las que `evaluarEstacion`
 * da siempre con gravedad «aviso». Fuera quedan, a propósito:
 * - `desconectada`, `bomba_bloqueada`, `riego_bloqueado`, `co2_bloqueado`, `co2_peligroso`, `limite_critico` y `reinicio` (perro guardián o caída de tensión): graves.
 * - `fallo_sensor`: grave salvo en la sonda del sustrato, el sensor de luz, el segundo sensor de clima y las sondas de suelo y del agua, y la regla se calla entera.
 * - `mantenimiento`: es un «aviso», pero se quita apuntándolo o con su recordatorio.
 */
export const REGLAS_CALLABLES = {
  humedad: "Humedad fuera de consigna",
  temperatura: "Temperatura fuera de consigna",
  co2: "CO₂ por encima del máximo",
  limite_cerca: "Se acerca al límite crítico de un cultivo",
  tiempo_maximo: "Actuador en tiempo máximo una y otra vez",
  reinicios_repetidos: "Reinicios repetidos",
  sensor_congelado: "Sensor congelado",
  sensores_discrepan: "Los dos sensores discrepan",
  clima_discrepa: "Los dos sensores de clima no coinciden",
  co2_no_baja: "El CO₂ no baja",
  wifi_debil: "Señal WiFi débil",
  sustrato_caliente: "Sustrato demasiado caliente",
  atomizadores_forzados: "Atomizadores forzados",
  sin_hora: "Estación sin hora",
  luz_cortada: "Luz apagada por temperatura alta",
  luz_no_medida: "Luz encendida que no se mide",
  luz_inesperada: "Luz medida con la luz apagada",
  dli_fuera: "Luz diaria (DLI) fuera de lo que pide la fase",
  suelo_seco: "Suelo seco",
  agua_fuera: "pH o conductividad del agua fuera de su franja",
  agua_sin_calibrar: "Sonda de pH o de conductividad sin calibrar",
  agua_critica: "pH o conductividad del agua fuera del límite crítico de un cultivo",
  riego_tope: "Riego en su tope diario",
  co2_tope: "CO₂ en su tope diario",
} as const satisfies Partial<Record<ReglaAlerta, string>>;

export type ReglaCallable = keyof typeof REGLAS_CALLABLES;

export function esReglaCallable(regla: unknown): regla is ReglaCallable {
  return typeof regla === "string" && Object.hasOwn(REGLAS_CALLABLES, regla);
}

/** Nombre de una regla callada, para listas y avisos. */
export function nombreReglaCallada(regla: string): string {
  return esReglaCallable(regla) ? REGLAS_CALLABLES[regla] : regla;
}

/** Lo más largo que se guarda de la nota (lo que decía la alerta al callarla). */
export const LONGITUD_NOTA_CALLADA = 300;

export interface AlertaCallada {
  estacion_id: number;
  regla: ReglaCallable;
  /** Segundos Unix desde los que no se avisa. */
  desde: number;
  /** Lo que decía la alerta al callarla; vacía si no se sabe. */
  nota: string;
}

/**
 * Las reglas calladas en una caja, de la más antigua a la más nueva. Una fila con una regla
 * que no se puede callar (escrita a mano en la base) no cuenta: nunca calla una grave.
 */
export function reglasCalladas(estacionId: number, db: DatabaseSync = dbCompartida()): AlertaCallada[] {
  const filas = db
    .prepare("SELECT estacion_id, regla, desde, nota FROM alertas_calladas WHERE estacion_id = ? ORDER BY desde, regla")
    .all(estacionId) as unknown as AlertaCallada[];
  return filas.filter((f) => esReglaCallable(f.regla));
}

export type ResultadoCallar = { ok: true; callada: AlertaCallada; nueva: boolean } | { ok: false; mensaje: string };

/**
 * Calla una regla en una caja. Solo las de `REGLAS_CALLABLES`: cualquier otra (las graves,
 * una que no existe) se rechaza. Si ya estaba callada no cambia nada (conserva su fecha).
 */
export function callarRegla(
  estacionId: number,
  regla: unknown,
  opciones: { nota?: string; ahora_s: number; db?: DatabaseSync },
): ResultadoCallar {
  const db = opciones.db ?? dbCompartida();
  if (!esReglaCallable(regla)) return { ok: false, mensaje: "De esa alerta no se puede dejar de avisar: es grave o no se calla por caja." };
  if (!Number.isInteger(estacionId) || !db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) {
    return { ok: false, mensaje: "Esa caja ya no existe." };
  }
  const nota = (opciones.nota ?? "").trim().slice(0, LONGITUD_NOTA_CALLADA);
  const r = db
    .prepare("INSERT INTO alertas_calladas (estacion_id, regla, desde, nota) VALUES (?, ?, ?, ?) ON CONFLICT (estacion_id, regla) DO NOTHING")
    .run(estacionId, regla, Math.floor(opciones.ahora_s), nota);
  const nueva = Number(r.changes) > 0;
  if (nueva) avisarCambio({ tipo: "alerta", estacion: estacionId });
  const callada = reglasCalladas(estacionId, db).find((c) => c.regla === regla)!;
  return { ok: true, callada, nueva };
}

/** «Volver a avisar»: la regla se evalúa otra vez en esa caja. `false` si no estaba callada. */
export function volverAAvisar(estacionId: number, regla: unknown, db: DatabaseSync = dbCompartida()): boolean {
  if (!Number.isInteger(estacionId) || typeof regla !== "string") return false;
  const r = db.prepare("DELETE FROM alertas_calladas WHERE estacion_id = ? AND regla = ?").run(estacionId, regla);
  if (Number(r.changes) === 0) return false;
  avisarCambio({ tipo: "alerta", estacion: estacionId });
  return true;
}
