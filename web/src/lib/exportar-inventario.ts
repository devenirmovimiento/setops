// Exportación del inventario (src/lib/inventario.ts) a CSV: `insumos.csv` (un insumo por
// línea, con sus existencias) y `movimientos.csv` (un movimiento por línea, del más antiguo
// al más reciente, con lo que quedó tras cada uno). Mismo formato que el resto de CSV
// (src/lib/exportar.ts): coma, punto decimal, vacío lo que no hay y fechas ISO 8601 con el
// desfase de la zona. La copia de seguridad (/api/copia) ya lleva sus tablas: es la base entera.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { celda, isoConZona } from "./exportar";
import { listarInsumos, listarMovimientos } from "./inventario";
import { zonaHoraria } from "./zona-horaria";

export const CABECERA_INSUMOS_CSV = ["insumo_id", "nombre", "categoria", "unidad", "existencias", "minimo", "precio", "notas", "retirado"].join(",");

export const CABECERA_MOVIMIENTOS_CSV = [
  "movimiento_id",
  "fecha_hora",
  "insumo_id",
  "insumo",
  "unidad",
  "tipo",
  "cantidad",
  "existencias_despues",
  "motivo",
  "cultivo_id",
  "cultivo",
  "estacion",
  "coste",
].join(",");

export type ArchivoInventario = "insumos" | "movimientos";

const linea = (valores: unknown[]) => valores.map(celda).join(",");

/** Los insumos, en uso y retirados. */
export function csvInsumos(db: DatabaseSync = dbCompartida()): string {
  const insumos = [...listarInsumos({}, db), ...listarInsumos({ retirados: true }, db)];
  const lineas = insumos.map((i) =>
    linea([i.id, i.nombre, i.categoria, i.unidad, i.existencias, i.minimo, i.precio, i.notas, i.retirado_en === null ? 0 : 1]),
  );
  return [CABECERA_INSUMOS_CSV, ...lineas].join("\n") + "\n";
}

/** Todos los movimientos, del más antiguo al más reciente. */
export function csvMovimientos(zona: string, db: DatabaseSync = dbCompartida()): string {
  const movimientos = listarMovimientos({}, -1, db).reverse();
  const lineas = movimientos.map((m) =>
    linea([
      m.id,
      isoConZona(m.ts, zona),
      m.insumo_id,
      m.insumo_nombre,
      m.unidad,
      m.tipo,
      m.cantidad,
      m.existencias_despues,
      m.motivo,
      m.cultivo_id,
      m.cultivo_nombre,
      m.estacion_nombre,
      m.coste,
    ]),
  );
  return [CABECERA_MOVIMIENTOS_CSV, ...lineas].join("\n") + "\n";
}

/** Respuesta de `GET /inventario/insumos.csv` y `GET /inventario/movimientos.csv`. */
export function respuestaExportacionInventario(
  archivo: ArchivoInventario,
  opciones: { db?: DatabaseSync; zona?: string } = {},
): Response {
  const db = opciones.db ?? dbCompartida();
  const cuerpo = archivo === "insumos" ? csvInsumos(db) : csvMovimientos(opciones.zona ?? zonaHoraria(), db);
  return new Response(cuerpo, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="setops-${archivo}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
