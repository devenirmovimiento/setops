// Alta, listado y baja de estaciones. Una estación se identifica por su MAC.

import type { DatabaseSync } from "node:sqlite";
import { ClienteEstacion, type OpcionesCliente } from "./api-estacion/cliente";
import { normalizarDireccion } from "./api-estacion/direccion";
import type { InfoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";

export type OrigenEstacion = "manual" | "mdns";

export interface Estacion {
  id: number;
  mac: string;
  nombre: string;
  direccion: string;
  origen: OrigenEstacion;
  version_firmware: string | null;
  version_api: number | null;
  hardware: string | null;
  creada_en: string;
  actualizada_en: string;
  vista_en: string | null;
}

export function listarEstaciones(db: DatabaseSync = dbCompartida()): Estacion[] {
  return db.prepare("SELECT * FROM estaciones ORDER BY nombre, id").all() as unknown as Estacion[];
}

export function buscarEstacion(id: number, db: DatabaseSync = dbCompartida()): Estacion | null {
  return (db.prepare("SELECT * FROM estaciones WHERE id = ?").get(id) as unknown as Estacion) ?? null;
}

export function eliminarEstacion(id: number, db: DatabaseSync = dbCompartida()): boolean {
  return Number(db.prepare("DELETE FROM estaciones WHERE id = ?").run(id).changes) > 0;
}

/**
 * Guarda (o actualiza, si ya existe esa MAC) una estación a partir de su `/api/info`.
 * Una estación dada de alta a mano por nombre `.local` conserva ese nombre aunque
 * luego aparezca por mDNS con una IP: el nombre sobrevive a los cambios de DHCP.
 */
export function guardarEstacion(
  info: InfoEstacion,
  direccion: string,
  origen: OrigenEstacion,
  db: DatabaseSync = dbCompartida(),
): { estacion: Estacion; nueva: boolean } {
  const ahora = new Date().toISOString();
  const existente = db.prepare("SELECT * FROM estaciones WHERE mac = ?").get(info.mac) as unknown as
    | Estacion
    | undefined;

  if (!existente) {
    db.prepare(
      `INSERT INTO estaciones (mac, nombre, direccion, origen, version_firmware, version_api, hardware, vista_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(info.mac, info.nombre, direccion, origen, info.version, info.api, info.hardware || null, ahora);
  } else {
    const conservarNombreLocal =
      origen === "mdns" && existente.origen === "manual" && /\.local(:\d+)?$/.test(existente.direccion);
    db.prepare(
      `UPDATE estaciones
          SET nombre = ?, direccion = ?, version_firmware = ?, version_api = ?, hardware = ?,
              origen = CASE WHEN ? = 'manual' THEN 'manual' ELSE origen END,
              actualizada_en = ?, vista_en = ?
        WHERE mac = ?`,
    ).run(
      info.nombre,
      conservarNombreLocal ? existente.direccion : direccion,
      info.version,
      info.api,
      info.hardware || null,
      origen,
      ahora,
      ahora,
      info.mac,
    );
  }
  const estacion = db.prepare("SELECT * FROM estaciones WHERE mac = ?").get(info.mac) as unknown as Estacion;
  return { estacion, nueva: !existente };
}

/** Comprueba con `GET /api/info` que en esa dirección hay una estación y la guarda. */
export async function darDeAltaPorDireccion(
  entrada: string,
  origen: OrigenEstacion = "manual",
  opciones: OpcionesCliente & { db?: DatabaseSync } = {},
): Promise<{ estacion: Estacion; nueva: boolean }> {
  const direccion = normalizarDireccion(entrada);
  const info = await new ClienteEstacion(direccion, opciones).info();
  return guardarEstacion(info, direccion, origen, opciones.db);
}

/** Apunta que la estación ha respondido. */
export function marcarVista(id: number, db: DatabaseSync = dbCompartida()): void {
  db.prepare("UPDATE estaciones SET vista_en = ? WHERE id = ?").run(new Date().toISOString(), id);
}
