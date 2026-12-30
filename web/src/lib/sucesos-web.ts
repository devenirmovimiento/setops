// Sucesos de la web que no son de ninguna estación (tabla `sucesos_web`, migración 37): las
// copias de seguridad de la base, programadas (src/lib/copias-programadas.ts) o descargadas
// desde /sistema (src/lib/copia.ts), y la salud de los canales de aviso de las alertas
// (src/lib/alertas.ts): el primer fallo de una racha, la recuperación y el aviso abandonado,
// y el informe semanal o el resumen diario que se dejan sin entregar (src/lib/envios-pendientes.ts). También las paradas de la propia web (src/lib/parada.ts). Sin esto no quedaba rastro de ellas en
// ninguna tabla y el centro de actividad (src/lib/centro-actividad.ts) no podía enseñarlas.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";

export type TipoSucesoWeb =
  | "copia"
  | "copia_fallida"
  | "copia_descargada"
  | "canal_fallo"
  | "canal_recuperado"
  | "aviso_abandonado"
  | "envio_abandonado"
  | "restablecida"
  | "parada";

export interface NuevoSucesoWeb {
  tipo: TipoSucesoWeb;
  gravedad: "info" | "aviso" | "grave";
  mensaje: string;
  datos?: Record<string, unknown> | null;
}

/**
 * Apunta un suceso de la web. Nunca lanza: si la base no deja escribir (disco lleno, la
 * misma causa que hizo fallar la copia), se dice en el registro del proceso y sigue.
 */
export function anotarSucesoWeb(
  suceso: NuevoSucesoWeb,
  ts_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): number | null {
  try {
    const r = db
      .prepare("INSERT INTO sucesos_web (ts, tipo, gravedad, mensaje, datos) VALUES (?, ?, ?, ?, ?)")
      .run(Math.floor(ts_s), suceso.tipo, suceso.gravedad, suceso.mensaje, suceso.datos ? JSON.stringify(suceso.datos) : null);
    avisarCambio({ tipo: "evento" });
    return Number(r.lastInsertRowid);
  } catch (e) {
    console.error(`[setops] No se ha podido apuntar el suceso «${suceso.tipo}»: ${(e as Error).message}`);
    return null;
  }
}
