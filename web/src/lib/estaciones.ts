// Alta, listado y baja de estaciones. Una estación se identifica por su MAC.

import type { DatabaseSync } from "node:sqlite";
import { ClienteEstacion, type OpcionesCliente } from "./api-estacion/cliente";
import { normalizarDireccion } from "./api-estacion/direccion";
import { CAPACIDADES, apiCompatible, motivoIncompatible, type InfoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { readmitirEstacion } from "./estaciones-ignoradas";
import { anotarEvento } from "./eventos";
import { recalcularEquipo } from "./equipo";
import { soltarDescendenciaDeEstacion } from "./cultivos";

export type OrigenEstacion = "manual" | "mdns";

export interface Estacion {
  id: number;
  mac: string;
  /** El nombre que se ve en la web: el de la placa, o uno puesto a mano (`nombre_propio`). */
  nombre: string;
  /** El nombre de la placa: el de su `/api/info`, con el que se anuncia en la red (`setops-<nombre>.local`). */
  nombre_red: string;
  /** `nombre` se ha puesto a mano en la web y ya no sigue al de la placa. */
  nombre_propio: boolean;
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
  /**
   * `auth` de su `/api/info`: `"token"` si pide token en las escrituras, `"ninguna"` si
   * no. `null` si aún no se ha leído (alta anterior a esta columna).
   */
  auth: string | null;
  /**
   * Hay un token guardado para esta estación. El token no va en este objeto, que llega a
   * las páginas: quien lo necesita lo lee con `tokenDe`.
   */
  tiene_token: boolean;
  /**
   * Hay una contraseña de actualización guardada para esta estación (para actualizar su
   * firmware con un clic o sola). Como el token, no va en este objeto: se lee con `claveOtaDe`.
   */
  tiene_clave_ota: boolean;
  /** La web la actualiza sola cuando hay un firmware nuevo (src/lib/firmware-disponible.ts). */
  ota_auto: boolean;
  /** Cuántos cultivos en curso caben a la vez en la caja (src/lib/cultivos.ts). */
  plazas: number;
  /** La zona (sala o estantería) en la que está, o `null` si no tiene (src/lib/zonas.ts). */
  zona_id: number | null;
  /**
   * Tiene una cámara conectada (src/lib/camara.ts). Su dirección no va en este objeto, que
   * llega a las páginas: se lee con `configCamara`.
   */
  tiene_camara?: boolean;
  creada_en: string;
  actualizada_en: string;
  vista_en: string | null;
}

type FilaEstacion = Omit<
  Estacion,
  "capacidades" | "tiene_token" | "nombre_red" | "nombre_propio" | "tiene_clave_ota" | "ota_auto" | "tiene_camara"
> & {
  capacidades: string | null;
  token: string | null;
  clave_ota: string | null;
  ota_auto: number;
  nombre_red: string | null;
  nombre_propio: number;
  camara_url: string | null;
  camara_periodo_min: number | null;
  camara_desde_min: number;
  camara_hasta_min: number | null;
  camara_luz: string | null;
  camara_luz_brillo_pct: number;
  camara_luz_fallo: string | null;
};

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
  const {
    token,
    clave_ota,
    camara_url,
    camara_periodo_min,
    camara_desde_min,
    camara_hasta_min,
    camara_luz,
    camara_luz_brillo_pct,
    camara_luz_fallo,
    ...f
  } = fila as FilaEstacion;
  void [camara_periodo_min, camara_desde_min, camara_hasta_min, camara_luz, camara_luz_brillo_pct, camara_luz_fallo];
  return {
    ...f,
    tiene_camara: Boolean(camara_url),
    tiene_clave_ota: Boolean(clave_ota),
    ota_auto: Number(f.ota_auto) === 1,
    nombre_red: f.nombre_red ?? f.nombre,
    nombre_propio: Number(f.nombre_propio) === 1,
    capacidades: leerCapacidades(f.capacidades),
    tiene_token: Boolean(token),
  };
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

/** `true` si la estación anuncia que pide token en las escrituras (`auth: "token"`). */
export function pideToken(estacion: Pick<Estacion, "auth">): boolean {
  return estacion.auth === "token";
}

/** Token guardado de la estación, o `null`. Solo para mandárselo: no se muestra ni se anota. */
export function tokenDe(id: number, db: DatabaseSync = dbCompartida()): string | null {
  const fila = db.prepare("SELECT token FROM estaciones WHERE id = ?").get(id) as { token: string | null } | undefined;
  return fila?.token || null;
}

/** Guarda el token de la estación, o lo quita con `null`. `false` si la estación ya no está. */
export function guardarToken(id: number, token: string | null, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare("UPDATE estaciones SET token = ?, actualizada_en = ? WHERE id = ?")
    .run(token, new Date().toISOString(), id);
  return Number(r.changes) > 0;
}

/** Contraseña de actualización guardada de la estación, o `null`. Solo para mandársela: no se muestra ni se anota. */
export function claveOtaDe(id: number, db: DatabaseSync = dbCompartida()): string | null {
  const fila = db.prepare("SELECT clave_ota FROM estaciones WHERE id = ?").get(id) as { clave_ota: string | null } | undefined;
  return fila?.clave_ota || null;
}

/**
 * Guarda la contraseña de actualización de la estación, o la quita con `null` (y entonces
 * deja también de actualizarse sola). `false` si la estación ya no está.
 */
export function guardarClaveOta(id: number, clave: string | null, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare("UPDATE estaciones SET clave_ota = ?, ota_auto = CASE WHEN ? IS NULL THEN 0 ELSE ota_auto END, actualizada_en = ? WHERE id = ?")
    .run(clave, clave, new Date().toISOString(), id);
  return Number(r.changes) > 0;
}

/** Activa o desactiva la actualización automática; solo se activa con una contraseña guardada. */
export function ponerOtaAuto(id: number, auto: boolean, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare("UPDATE estaciones SET ota_auto = ?, actualizada_en = ? WHERE id = ? AND (? = 0 OR clave_ota IS NOT NULL)")
    .run(auto ? 1 : 0, new Date().toISOString(), id, auto ? 1 : 0);
  return Number(r.changes) > 0;
}

/**
 * Cliente para hablar con la estación, que no le envía escrituras si es incompatible y
 * que lleva su token guardado (si lo hay) en las que sí envía.
 */
export function clienteDe(
  estacion: Pick<Estacion, "id" | "direccion" | "version_api"> & Partial<Pick<Estacion, "capacidades">>,
  opciones: OpcionesCliente = {},
  db: DatabaseSync = dbCompartida(),
) {
  return new ClienteEstacion(estacion.direccion, {
    token: tokenDe(estacion.id, db),
    // Con el ciclo día y noche en la placa, las consignas que se leen y se cambian son las del
    // tramo en vigor (cliente.ts).
    ciclo: estacion.capacidades?.includes(CAPACIDADES.ciclo) ?? false,
    ...opciones,
    versionApi: estacion.version_api,
  });
}

/**
 * Valor del campo oculto `confirmar` que exige la acción de quitar una estación: lo pone
 * solo la página de confirmación `/estaciones/<id>/quitar`.
 */
export const CONFIRMACION_QUITAR = "quitar-y-borrar-historico";

/**
 * Borra la estación y, por ON DELETE CASCADE, todo lo suyo: histórico, eventos, alertas,
 * mantenimientos y cultivos. Los cultivos de otras cajas que salían de los suyos conservan
 * el linaje (src/lib/cultivos.ts, `soltarDescendenciaDeEstacion`).
 */
export function eliminarEstacion(id: number, db: DatabaseSync = dbCompartida()): boolean {
  // Todo o nada, también dentro de una transacción ya abierta.
  db.exec("SAVEPOINT quitar_estacion");
  try {
    soltarDescendenciaDeEstacion(id, db);
    const borrada = Number(db.prepare("DELETE FROM estaciones WHERE id = ?").run(id).changes) > 0;
    db.exec("RELEASE quitar_estacion");
    return borrada;
  } catch (e) {
    db.exec("ROLLBACK TO quitar_estacion");
    db.exec("RELEASE quitar_estacion");
    throw e;
  }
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
         (mac, nombre, nombre_red, direccion, origen, version_firmware, version_api, hardware, capacidades, auth, vista_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      info.mac,
      info.nombre,
      info.nombre,
      direccion,
      origen,
      info.version,
      info.api,
      info.hardware || null,
      capacidades,
      info.auth,
      ahora,
    );
  } else {
    const conservarNombreLocal =
      origen === "mdns" && existente.origen === "manual" && /\.local(:\d+)?$/.test(existente.direccion);
    db.prepare(
      `UPDATE estaciones
          SET nombre = CASE WHEN nombre_propio = 1 THEN nombre ELSE ? END, nombre_red = ?,
              direccion = ?, version_firmware = ?, version_api = ?, hardware = ?, capacidades = ?,
              auth = ?,
              origen = CASE WHEN ? = 'manual' THEN 'manual' ELSE origen END,
              actualizada_en = ?, vista_en = ?
        WHERE mac = ?`,
    ).run(
      info.nombre,
      info.nombre,
      conservarNombreLocal ? existente.direccion : direccion,
      info.version,
      info.api,
      info.hardware || null,
      capacidades,
      info.auth,
      origen,
      ahora,
      ahora,
      info.mac,
    );
  }
  const estacion = deFila(db.prepare("SELECT * FROM estaciones WHERE mac = ?").get(info.mac))!;
  if (!existente) {
    // Si se quitó al restablecer la instalación, ha vuelto porque la persona la ha dado de alta.
    readmitirEstacion(info.mac, db);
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
    // Su equipo en el inventario (src/lib/equipo.ts): la placa y los sensores de serie.
    recalcularEquipo(estacion.id, {}, undefined, db);
  }
  return { estacion, nueva: !existente };
}

/**
 * Refresca nombre, versiones, hardware, capacidades y `auth` de una estación ya dada de alta con
 * lo que dice ahora su `/api/info` (la persona puede haberla renombrado o actualizado el
 * firmware). No toca la dirección ni el origen. Quien llama ya ha comprobado la MAC.
 * Se pregunta cada 10 min: si no ha cambiado nada, no escribe.
 * Devuelve la fila actualizada, o `null` si la estación ya no está.
 */
export function actualizarIdentidad(
  id: number,
  info: InfoEstacion,
  db: DatabaseSync = dbCompartida(),
): Estacion | null {
  const leido = [info.nombre, info.version, info.api, info.hardware || null, JSON.stringify(info.capacidades), info.auth];
  db.prepare(
    `UPDATE estaciones
        SET nombre = CASE WHEN nombre_propio = 1 THEN nombre ELSE ? END, nombre_red = ?,
            version_firmware = ?, version_api = ?, hardware = ?, capacidades = ?, auth = ?,
            actualizada_en = ?
      WHERE id = ?
        AND NOT ((nombre_propio = 1 OR nombre IS ?) AND nombre_red IS ? AND version_firmware IS ? AND version_api IS ?
                 AND hardware IS ? AND capacidades IS ? AND auth IS ?)`,
  ).run(info.nombre, ...leido, new Date().toISOString(), id, info.nombre, ...leido);
  return buscarEstacion(id, db);
}

/**
 * Apunta el nombre nuevo de una estación recién renombrada (`PUT /api/nombre`) sin
 * esperar al siguiente `/api/info`. Si estaba dada de alta por su nombre mDNS
 * (`setops-<nombre>.local`, con o sin puerto), la dirección pasa al nombre nuevo: el
 * viejo deja de existir en la red. Una IP u otro nombre de host no se tocan. Devuelve la
 * fila actualizada, o `null` si la estación ya no está.
 */
export function renombrarEstacion(id: number, nombre: string, db: DatabaseSync = dbCompartida()): Estacion | null {
  const actual = buscarEstacion(id, db);
  if (!actual) return null;
  const m = /^setops-([a-z0-9-]+)\.local(:\d+)?$/i.exec(actual.direccion);
  const direccion = m ? `setops-${nombre}.local${m[2] ?? ""}` : actual.direccion;
  db.prepare(
    `UPDATE estaciones
        SET nombre = CASE WHEN nombre_propio = 1 THEN nombre ELSE ? END, nombre_red = ?, direccion = ?, actualizada_en = ?
      WHERE id = ?`,
  ).run(
    nombre,
    nombre,
    direccion,
    new Date().toISOString(),
    id,
  );
  return buscarEstacion(id, db);
}

/** Longitud máxima del nombre que se pone a mano en la web. */
export const LONGITUD_NOMBRE_WEB = 60;

export class NombreWebInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "NombreWebInvalido";
  }
}

/**
 * Pone a mano el nombre con el que la estación se ve en la web: cualquier texto de hasta
 * 60 caracteres (mayúsculas, espacios, acentos, símbolos). No toca la placa ni su nombre de
 * red. Vacío (o `null`) lo quita: vuelve a verse con el nombre de la placa. Devuelve la fila
 * actualizada, o `null` si la estación ya no está.
 */
export function ponerNombreWeb(id: number, nombre: string | null, db: DatabaseSync = dbCompartida()): Estacion | null {
  // Sin caracteres de control y con los espacios seguidos en uno.
  const limpio = (nombre ?? "")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if ([...limpio].length > LONGITUD_NOMBRE_WEB) {
    throw new NombreWebInvalido(`El nombre no puede pasar de ${LONGITUD_NOMBRE_WEB} caracteres.`);
  }
  const ahora = new Date().toISOString();
  const r = limpio
    ? db.prepare("UPDATE estaciones SET nombre = ?, nombre_propio = 1, actualizada_en = ? WHERE id = ?").run(limpio, ahora, id)
    : db
        .prepare("UPDATE estaciones SET nombre = COALESCE(nombre_red, nombre), nombre_propio = 0, actualizada_en = ? WHERE id = ?")
        .run(ahora, id);
  return Number(r.changes) > 0 ? buscarEstacion(id, db) : null;
}

/**
 * Las otras estaciones dadas de alta cuya placa se llama así. Se permite repetir nombre (la
 * identidad es la MAC), pero confunde en mDNS: el panel avisa.
 */
export function otrasConNombre(
  nombre: string,
  exceptoId: number,
  db: DatabaseSync = dbCompartida(),
): Pick<Estacion, "id" | "nombre" | "direccion">[] {
  return db
    .prepare("SELECT id, nombre, direccion FROM estaciones WHERE COALESCE(nombre_red, nombre) = ? AND id <> ? ORDER BY id")
    .all(nombre, exceptoId) as Pick<Estacion, "id" | "nombre" | "direccion">[];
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
