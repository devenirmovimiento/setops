// Registro de eventos de cada estación: lo que ha pasado y cuándo. El recolector anota
// las transiciones que ve al sondear (no el estado de cada sondeo) y las acciones de la
// web anotan lo que hace la persona (cambio de consignas, alta). Se borran con la estación.

import type { DatabaseSync } from "node:sqlite";
import type { Consignas } from "./api-estacion/tipos";
import { CAMPOS, formatearValor } from "./consignas-formulario";
import { db as dbCompartida } from "./db";

export type GravedadEvento = "info" | "aviso" | "grave";

/** Tipos que anota la web. Es texto libre en la tabla: uno nuevo no necesita migración. */
export type TipoEvento =
  | "alta"
  | "desconexion"
  | "reconexion"
  | "otra_estacion"
  | "otra_estacion_fin"
  | "reinicio"
  | "firmware"
  | "fallo_sensor_inicio"
  | "fallo_sensor_fin"
  | "tiempo_maximo"
  | "consignas"
  | (string & {});

export interface NuevoEvento {
  tipo: TipoEvento;
  gravedad: GravedadEvento;
  mensaje: string;
  datos?: Record<string, unknown> | null;
}

export interface Evento {
  id: number;
  estacion_id: number;
  /** Segundos Unix. */
  ts: number;
  tipo: TipoEvento;
  gravedad: GravedadEvento;
  mensaje: string;
  datos: Record<string, unknown> | null;
}

export const EVENTOS_POR_PAGINA = 50;

/**
 * Apunta un evento. Si la estación ya no existe (se ha quitado mientras se le
 * preguntaba), no apunta nada y devuelve `null`.
 */
export function anotarEvento(
  estacionId: number,
  evento: NuevoEvento,
  ts_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): number | null {
  const r = db
    .prepare(
      `INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje, datos)
       SELECT id, ?, ?, ?, ?, ? FROM estaciones WHERE id = ?`,
    )
    .run(
      Math.floor(ts_s),
      evento.tipo,
      evento.gravedad,
      evento.mensaje,
      evento.datos ? JSON.stringify(evento.datos) : null,
      estacionId,
    );
  return Number(r.changes) > 0 ? Number(r.lastInsertRowid) : null;
}

function leerDatos(json: string | null): Record<string, unknown> | null {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface PaginaEventos {
  eventos: Evento[];
  total: number;
  /** Página pedida, desde 1, ajustada al rango que existe. */
  pagina: number;
  paginas: number;
  porPagina: number;
}

/** Eventos de una estación, del más nuevo al más viejo, por páginas (desde 1). */
export function listarEventos(
  estacionId: number,
  opciones: { pagina?: number; porPagina?: number } = {},
  db: DatabaseSync = dbCompartida(),
): PaginaEventos {
  const porPagina = Math.max(1, Math.floor(opciones.porPagina ?? EVENTOS_POR_PAGINA));
  const { n: total } = db.prepare("SELECT COUNT(*) AS n FROM eventos WHERE estacion_id = ?").get(estacionId) as {
    n: number;
  };
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const pedida = Math.floor(opciones.pagina ?? 1);
  const pagina = Number.isFinite(pedida) ? Math.min(Math.max(1, pedida), paginas) : 1;
  const filas = db
    .prepare(
      `SELECT id, estacion_id, ts, tipo, gravedad, mensaje, datos FROM eventos
        WHERE estacion_id = ? ORDER BY ts DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .all(estacionId, porPagina, (pagina - 1) * porPagina) as (Omit<Evento, "datos"> & { datos: string | null })[];
  return {
    eventos: filas.map((f) => ({ ...f, datos: leerDatos(f.datos) })),
    total,
    pagina,
    paginas,
    porPagina,
  };
}

/** Campos de consignas que cambian entre `anteriores` y `nuevas`, por ruta (`humedad.objetivo_pct`). */
export function cambiosDeConsignas(
  anteriores: Consignas,
  nuevas: Consignas,
): { anterior: Record<string, number>; nuevo: Record<string, number> } {
  const anterior: Record<string, number> = {};
  const nuevo: Record<string, number> = {};
  for (const c of CAMPOS) {
    const a = (anteriores[c.grupo] as unknown as Record<string, number>)[c.campo];
    const b = (nuevas[c.grupo] as unknown as Record<string, number>)[c.campo];
    if (a !== b) {
      anterior[c.ruta] = a;
      nuevo[c.ruta] = b;
    }
  }
  return { anterior, nuevo };
}

/**
 * Apunta un cambio de consignas hecho desde la web con los valores anterior y nuevo de
 * cada campo que ha cambiado. Si no cambia ninguno, no apunta nada.
 */
export function anotarCambioConsignas(
  estacionId: number,
  anteriores: Consignas,
  nuevas: Consignas,
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const { anterior, nuevo } = cambiosDeConsignas(anteriores, nuevas);
  const rutas = Object.keys(nuevo);
  if (rutas.length === 0) return null;
  const partes = rutas.map((ruta) => {
    const c = CAMPOS.find((x) => x.ruta === ruta)!;
    return `${c.etiqueta} ${formatearValor(anterior[ruta])} → ${formatearValor(nuevo[ruta])} ${c.unidad}`;
  });
  return anotarEvento(
    estacionId,
    {
      tipo: "consignas",
      gravedad: "info",
      mensaje: `Consignas cambiadas desde la web: ${partes.join(", ")}`,
      datos: { anterior, nuevo },
    },
    ts_s,
    db,
  );
}
