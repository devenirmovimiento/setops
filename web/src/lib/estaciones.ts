// Alta, listado y baja de estaciones. Una estación se identifica por su MAC.

import type { DatabaseSync } from "node:sqlite";
import { ClienteEstacion, type OpcionesCliente } from "./api-estacion/cliente";
import { normalizarDireccion } from "./api-estacion/direccion";
import { apiCompatible, motivoIncompatible, type InfoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { anotarEvento } from "./eventos";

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
  /**
   * `capacidades` de su `/api/info` (docs/api.md). `null` si aún no se han leído (alta
   * anterior a esta columna); vacía si el firmware no las anuncia.
   */
  capacidades: string[] | null;
  creada_en: string;
  actualizada_en: string;
  vista_en: string | null;
}

type FilaEstacion = Omit<Estacion, "capacidades"> & { capacidades: string | null };

function leerCapacidades(json: string | null): string[] | null {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : null;
  } catch {
    return null;
  }
}

function deFila(fila: unknown): Estacion | null {
  if (!fila) return null;
  const f = fila as FilaEstacion;
  return { ...f, capacidades: leerCapacidades(f.capacidades) };
}

export function listarEstaciones(db: DatabaseSync = dbCompartida()): Estacion[] {
  return db
    .prepare("SELECT * FROM estaciones ORDER BY nombre, id")
    .all()
    .map((f) => deFila(f)!);
}

export function buscarEstacion(id: number, db: DatabaseSync = dbCompartida()): Estacion | null {
  return deFila(db.prepare("SELECT * FROM estaciones WHERE id = ?").get(id));
}

/** `true` si el firmware de la estación anuncia esa capacidad (`CAPACIDADES`) en su `/api/info`. */
export function tieneCapacidad(estacion: Pick<Estacion, "capacidades">, nombre: string): boolean {
  return estacion.capacidades?.includes(nombre) ?? false;
}

/** `true` si la web no entiende la versión de la API de la estación (ver `API_MINIMA`). */
export function esIncompatible(estacion: Pick<Estacion, "version_api">): boolean {
  return !apiCompatible(estacion.version_api);
}

/** Qué hay que actualizar para que la web y la estación se entiendan, o `null` si ya se entienden. */
export function avisoIncompatible(estacion: Pick<Estacion, "version_api">): string | null {
  return esIncompatible(estacion) ? motivoIncompatible(estacion.version_api!) : null;
}

/** Cliente para hablar con la estación, que no le envía escrituras si es incompatible. */
export function clienteDe(estacion: Pick<Estacion, "direccion" | "version_api">, opciones: OpcionesCliente = {}) {
  return new ClienteEstacion(estacion.direccion, { ...opciones, versionApi: estacion.version_api });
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
  const existente = deFila(db.prepare("SELECT * FROM estaciones WHERE mac = ?").get(info.mac));
  const capacidades = JSON.stringify(info.capacidades);

  if (!existente) {
    db.prepare(
      `INSERT INTO estaciones
         (mac, nombre, direccion, origen, version_firmware, version_api, hardware, capacidades, vista_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(info.mac, info.nombre, direccion, origen, info.version, info.api, info.hardware || null, capacidades, ahora);
  } else {
    const conservarNombreLocal =
      origen === "mdns" && existente.origen === "manual" && /\.local(:\d+)?$/.test(existente.direccion);
    db.prepare(
      `UPDATE estaciones
          SET nombre = ?, direccion = ?, version_firmware = ?, version_api = ?, hardware = ?, capacidades = ?,
              origen = CASE WHEN ? = 'manual' THEN 'manual' ELSE origen END,
              actualizada_en = ?, vista_en = ?
        WHERE mac = ?`,
    ).run(
      info.nombre,
      conservarNombreLocal ? existente.direccion : direccion,
      info.version,
      info.api,
      info.hardware || null,
      capacidades,
      origen,
      ahora,
      ahora,
      info.mac,
    );
  }
  const estacion = deFila(db.prepare("SELECT * FROM estaciones WHERE mac = ?").get(info.mac))!;
  if (!existente) {
    anotarEvento(
      estacion.id,
      {
        tipo: "alta",
        gravedad: "info",
        mensaje: `Dada de alta ${origen === "mdns" ? "al descubrirla en la red" : "a mano"} en ${direccion} (firmware ${info.version})`,
        datos: { origen, direccion, version: info.version, api: info.api },
      },
      undefined,
      db,
    );
  }
  return { estacion, nueva: !existente };
}

/**
 * Refresca nombre, versiones, hardware y capacidades de una estación ya dada de alta con
 * lo que dice ahora su `/api/info` (la persona puede haberla renombrado o actualizado el
 * firmware). No toca la dirección ni el origen. Quien llama ya ha comprobado la MAC.
 * Devuelve la fila actualizada, o `null` si la estación ya no está.
 */
export function actualizarIdentidad(
  id: number,
  info: InfoEstacion,
  db: DatabaseSync = dbCompartida(),
): Estacion | null {
  db.prepare(
    `UPDATE estaciones
        SET nombre = ?, version_firmware = ?, version_api = ?, hardware = ?, capacidades = ?, actualizada_en = ?
      WHERE id = ?`,
  ).run(
    info.nombre,
    info.version,
    info.api,
    info.hardware || null,
    JSON.stringify(info.capacidades),
    new Date().toISOString(),
    id,
  );
  return buscarEstacion(id, db);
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
