// Actualización de la web con un botón (sección «Versión» de /sistema), en las instalaciones
// con el actualizador (actualizador/, instalacion/docker-compose.yml). La web no toca Docker:
// hace la copia de la base, baja el firmware nuevo si tiene carpeta para él y le pide al
// actualizador, por la red interna de Compose y con su token, que cambie de versión. El
// actualizador baja la imagen, reinicia la web y, si la nueva no contesta sana, vuelve sola
// a la anterior restaurando esa copia (web/docker/restaurar.sh).
//
// Sin `SETOPS_ACTUALIZADOR_URL` no existe nada de esto: no hay botón, no se hace ninguna
// petición y la acción responde que esta instalación no tiene actualizador.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { volcarBase } from "./copia";
import { comprobarIntegridad } from "./copias-programadas";
import { db as dbCompartida, rutaBaseDeDatos } from "./db";
import { modoDemo } from "./demo";
import { carpetaFirmware, compararVersiones, firmwareDisponible } from "./firmware-disponible";
import { descargarFirmware } from "./firmware-release";
import { VERSION_WEB } from "./novedades";
import { leerVersionDisponible, webMasNueva, type VersionDisponible } from "./version-disponible";

type Entorno = Record<string, string | undefined>;

/** Copias de antes de actualizar que se guardan. */
export const COPIAS_ACTUALIZACION_GUARDAR = 3;
/** Nombre de las copias (el mismo patrón que aceptan el actualizador y setops-restaurar). */
export const PATRON_COPIA_ACTUALIZACION = /^setops-antes-de-\d{1,4}\.\d{1,4}\.\d{1,4}-\d{8}-\d{6}\.db$/;
const TIEMPO_MAXIMO_MS = 5_000;

/** Dirección del actualizador, o `null` si esta instalación no lo tiene. */
export function urlActualizador(env: Entorno = process.env): string | null {
  const v = env.SETOPS_ACTUALIZADOR_URL?.trim();
  return v && /^https?:\/\/[^\s]+$/.test(v) ? v.replace(/\/+$/, "") : null;
}

/** Cómo está instalada la web: con la imagen de Docker (lleva setops-restaurar) o desde el código. */
export function instalacionDocker(): boolean {
  return existsSync("/usr/local/bin/setops-restaurar");
}

/** Carpeta de las copias de antes de actualizar: `copias-actualizacion` junto a la base. */
export function carpetaCopiasActualizacion(rutaBase: string = rutaBaseDeDatos()): string {
  return path.join(path.dirname(rutaBase), "copias-actualizacion");
}

const dos = (n: number) => String(n).padStart(2, "0");

/** `setops-antes-de-0.3.0-20261207-101500.db` (hora UTC). */
export function nombreCopiaActualizacion(version: string, ahora_ms: number = Date.now()): string {
  const d = new Date(ahora_ms);
  const fecha = `${d.getUTCFullYear()}${dos(d.getUTCMonth() + 1)}${dos(d.getUTCDate())}`;
  const hora = `${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}${dos(d.getUTCSeconds())}`;
  return `setops-antes-de-${version}-${fecha}-${hora}.db`;
}

/**
 * Copia coherente de la base (`VACUUM INTO` + `integrity_check`) en la carpeta de las copias
 * de actualización, y borra las más antiguas hasta dejar tres. Devuelve el nombre. Lanza si falla.
 */
export function hacerCopiaPrevia(
  version: string,
  o: { db?: DatabaseSync; carpeta?: string; ahora_ms?: number } = {},
): string {
  const db = o.db ?? dbCompartida();
  const carpeta = o.carpeta ?? carpetaCopiasActualizacion();
  mkdirSync(carpeta, { recursive: true });
  const nombre = nombreCopiaActualizacion(version, o.ahora_ms);
  const temporal = path.join(carpeta, `.setops-antes-temporal-${randomUUID()}.db`);
  try {
    volcarBase(db, temporal);
    comprobarIntegridad(temporal);
    renameSync(temporal, path.join(carpeta, nombre));
  } catch (e) {
    rmSync(temporal, { force: true });
    throw e;
  }
  // Las más antiguas primero: el nombre lleva la fecha, pero la versión va antes; se ordena por fecha.
  const fecha = (n: string) => n.slice(-18, -3);
  const copias = readdirSync(carpeta)
    .filter((n) => PATRON_COPIA_ACTUALIZACION.test(n))
    .sort((a, b) => fecha(a).localeCompare(fecha(b)));
  for (const n of copias.slice(0, Math.max(0, copias.length - COPIAS_ACTUALIZACION_GUARDAR))) {
    rmSync(path.join(carpeta, n), { force: true });
  }
  return nombre;
}

export interface UltimaOperacion {
  operacion: "actualizar" | "volver";
  estado: "en_curso" | "actualizada" | "revertida" | "vuelta" | "fallo";
  version: string;
  desde: string | null;
  motivo?: string | null;
  registro?: string;
  restaurada?: boolean;
  terminado?: number;
}

export type EstadoActualizador =
  | { configurado: false }
  | { configurado: true; ok: false; error: string }
  | {
      configurado: true;
      ok: true;
      version: string | null;
      anterior: string | null;
      en_curso: boolean;
      ultima: UltimaOperacion | null;
      actualizador: string | null;
    };

export interface OpcionesActualizacion {
  env?: Entorno;
  fetch?: typeof fetch;
}

async function pedirAlActualizador(
  ruta: "/estado" | "/actualizar" | "/volver",
  cuerpo: unknown,
  o: OpcionesActualizacion,
): Promise<{ status: number; datos: Record<string, unknown> | null }> {
  const env = o.env ?? process.env;
  const base = urlActualizador(env);
  if (!base) throw new Error("sin actualizador");
  const r = await (o.fetch ?? fetch)(`${base}${ruta}`, {
    method: cuerpo === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${env.SETOPS_ACTUALIZADOR_TOKEN ?? ""}`,
      ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    cache: "no-store",
  });
  let datos: Record<string, unknown> | null = null;
  try {
    datos = (await r.json()) as Record<string, unknown>;
  } catch {
    // Sin cuerpo.
  }
  return { status: r.status, datos };
}

function mensajeDeError(status: number, datos: Record<string, unknown> | null): string {
  if (status === 401) return "el actualizador no acepta el token (SETOPS_ACTUALIZADOR_TOKEN no es el mismo en los dos)";
  if (status === 429) return "el actualizador está bloqueado un minuto tras varios intentos con un token malo";
  return typeof datos?.mensaje === "string" ? datos.mensaje : `el actualizador ha respondido ${status}`;
}

/** Lo que dice el actualizador (`GET /estado`). Sin actualizador no pregunta nada. */
export async function estadoActualizador(o: OpcionesActualizacion = {}): Promise<EstadoActualizador> {
  if (!urlActualizador(o.env ?? process.env)) return { configurado: false };
  try {
    const { status, datos } = await pedirAlActualizador("/estado", undefined, o);
    if (status !== 200 || !datos) return { configurado: true, ok: false, error: mensajeDeError(status, datos) };
    const texto = (v: unknown) => (typeof v === "string" ? v : null);
    return {
      configurado: true,
      ok: true,
      version: texto(datos.version),
      anterior: texto(datos.anterior),
      en_curso: datos.en_curso === true,
      ultima: datos.ultima && typeof datos.ultima === "object" ? (datos.ultima as UltimaOperacion) : null,
      actualizador: texto(datos.actualizador),
    };
  } catch (e) {
    return { configurado: true, ok: false, error: `el actualizador no contesta (${(e as Error).message})` };
  }
}

export interface ResultadoPeticion {
  ok: boolean;
  mensaje: string;
  /** La versión a la que se va, si se ha aceptado. */
  version?: string;
}

export interface OpcionesPedir extends OpcionesActualizacion {
  db?: DatabaseSync;
  carpetaCopias?: string;
  instalada?: string;
  /** Para los tests: la descarga del firmware. */
  descargar?: typeof descargarFirmware;
  disponible?: VersionDisponible;
}

const SIN_ACTUALIZADOR =
  "Esta instalación no tiene actualizador: actualiza a mano (las instrucciones están en esta misma sección).";

/**
 * «Actualizar a X.Y.Z»: (1) solo a la versión que dice la última comprobación (el navegador
 * no elige), (2) copia de la base, (3) el firmware de la release si hay carpeta para él y es
 * más nuevo, (4) la petición al actualizador. Nunca lanza.
 */
export async function pedirActualizacion(o: OpcionesPedir = {}): Promise<ResultadoPeticion> {
  const env = o.env ?? process.env;
  if (modoDemo(env)) return { ok: false, mensaje: "En la demo no se puede actualizar." };
  if (!urlActualizador(env)) return { ok: false, mensaje: SIN_ACTUALIZADOR };
  const db = o.db ?? dbCompartida();
  const disponible = o.disponible ?? leerVersionDisponible(db);
  const nueva = webMasNueva(disponible, o.instalada ?? VERSION_WEB);
  if (!nueva) return { ok: false, mensaje: "No hay ninguna versión más nueva que la instalada. Comprueba de nuevo." };

  let copia: string;
  try {
    copia = hacerCopiaPrevia(nueva.version, { db, carpeta: o.carpetaCopias });
  } catch (e) {
    return { ok: false, mensaje: `No se ha podido hacer la copia de la base: ${(e as Error).message}. No se actualiza sin copia.` };
  }

  // El firmware de la release, si la web tiene carpeta para él y es más nuevo que el que tiene.
  let firmware = "";
  if (disponible.firmware && carpetaFirmware(env)) {
    const tiene = firmwareDisponible(carpetaFirmware(env));
    if (!tiene || (compararVersiones(disponible.firmware.version, tiene.version) ?? 0) > 0) {
      const r = await (o.descargar ?? descargarFirmware)(disponible.firmware.version, { env, fetch: o.fetch });
      firmware = r.ok ? ` ${r.mensaje}` : ` Aviso: ${r.mensaje}`;
    }
  }

  try {
    const { status, datos } = await pedirAlActualizador("/actualizar", { version: nueva.version, copia }, o);
    if (status !== 202) return { ok: false, mensaje: `No se ha empezado a actualizar: ${mensajeDeError(status, datos)}.${firmware}` };
  } catch (e) {
    return { ok: false, mensaje: `No se ha podido hablar con el actualizador: ${(e as Error).message}.${firmware}` };
  }
  return {
    ok: true,
    version: nueva.version,
    mensaje: `Actualizando a la versión ${nueva.version}: la web se reiniciará en unos minutos. Copia de la base hecha (${copia}).${firmware}`,
  };
}

/** «Volver a la versión anterior», restaurando o no la copia de antes de actualizar. Nunca lanza. */
export async function pedirVuelta(restaurar: boolean, o: OpcionesActualizacion = {}): Promise<ResultadoPeticion> {
  const env = o.env ?? process.env;
  if (modoDemo(env)) return { ok: false, mensaje: "En la demo no se puede cambiar de versión." };
  if (!urlActualizador(env)) return { ok: false, mensaje: SIN_ACTUALIZADOR };
  try {
    const { status, datos } = await pedirAlActualizador("/volver", { restaurar }, o);
    if (status !== 202) return { ok: false, mensaje: `No se ha vuelto a la versión anterior: ${mensajeDeError(status, datos)}.` };
    const version = typeof datos?.version === "string" ? datos.version : undefined;
    return { ok: true, version, mensaje: `Volviendo a la versión ${version ?? "anterior"}: la web se reiniciará en unos minutos.` };
  } catch (e) {
    return { ok: false, mensaje: `No se ha podido hablar con el actualizador: ${(e as Error).message}.` };
  }
}
