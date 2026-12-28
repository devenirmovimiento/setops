// Comprobación de versiones nuevas de setops (sección «Versión» de /sistema y el aviso de
// arriba). Una vez al día, el proceso líder pregunta a la API pública de GitHub por las
// releases del repositorio (`GET /repos/<dueño>/<repo>/releases`), sin credenciales, sin
// cookies y con un `User-Agent` genérico: no se envía ningún dato de la instalación. Se
// queda con la mayor `web-vX.Y.Z` y la mayor `firmware-vX.Y.Z` publicadas (ni borradores ni
// preliminares) y lo guarda en `ajustes_web` (`version_disponible`, JSON).
//
// Es la única salida a internet que hace la web por su cuenta. Se apaga con
// `SETOPS_BUSCAR_VERSIONES=no` y no existe en modo demo: sin ella no se arranca ningún
// temporizador ni se llama nunca a `fetch`. Un fallo (sin red, límite de la API) se guarda
// para enseñarlo y se reintenta al día siguiente; no molesta.

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { modoDemo } from "./demo";
import { compararVersiones } from "./firmware-disponible";
import { leerAjusteWeb } from "./informes";
import { tomarLiderazgo } from "./lider";

/** Repositorio por defecto (otro con `SETOPS_REPO=dueño/repo`, para una copia propia). */
export const REPO_POR_DEFECTO = "devenirmovimiento/setops";
/** Clave de `ajustes_web` con lo último que se supo. */
export const AJUSTE_VERSION = "version_disponible";
/** Clave de `ajustes_web` con la versión cuyo aviso se cerró con «Ahora no». */
export const AJUSTE_VERSION_DESCARTADA = "version_descartada";
/** Recurso de la tabla `lider`: con dos procesos sobre la misma base, solo uno pregunta. */
export const RECURSO_VERSIONES = "versiones";

/** Primera vuelta tras arrancar. */
export const PRIMERA_VUELTA_MS = 5 * 60_000;
/** Cada cuánto se mira si toca preguntar (pregunta como mucho una vez cada `INTERVALO_S`). */
export const PERIODO_VERSIONES_MS = 60 * 60_000;
/** Una comprobación al día. */
export const INTERVALO_S = 24 * 3600;
/** El cerrojo dura más que una vuelta. */
const CADUCIDAD_VERSIONES_MS = 2 * PERIODO_VERSIONES_MS;
/** Tiempo máximo de la petición a GitHub. */
export const TIEMPO_MAXIMO_MS = 10_000;
/** Las notas de una release se guardan como mucho con este largo. */
const NOTAS_MAXIMO = 20_000;

const ETIQUETA_WEB = /^web-v(\d+\.\d+\.\d+)$/;
const ETIQUETA_FIRMWARE = /^firmware-v(\d+\.\d+\.\d+)$/;

export interface ArchivoRelease {
  nombre: string;
  bytes: number;
}

export interface ReleaseWeb {
  version: string;
  /** Página de la release en GitHub. */
  url: string;
  /** Las notas (markdown, las de CHANGELOG.md de esa versión). */
  notas: string;
  /** ISO 8601, o `null` si GitHub no la dice. */
  publicada: string | null;
}

export interface ReleaseFirmware {
  version: string;
  url: string;
  archivos: ArchivoRelease[];
  publicada: string | null;
}

export interface VersionDisponible {
  web: ReleaseWeb | null;
  firmware: ReleaseFirmware | null;
  /** Segundos Unix de la última vez que se preguntó (con éxito o no). */
  comprobado_en: number | null;
  /** Mensaje del último intento, si falló; `null` si salió bien. */
  error: string | null;
  /** ETag de la última respuesta: GitHub contesta 304 si no ha cambiado (y no cuenta para su límite). */
  etag: string | null;
}

const VACIA: VersionDisponible = { web: null, firmware: null, comprobado_en: null, error: null, etag: null };

type Entorno = Record<string, string | undefined>;

/** Si la web pregunta por versiones nuevas: sí, salvo `SETOPS_BUSCAR_VERSIONES=no` o en modo demo. */
export function busquedaActivada(env: Entorno = process.env): boolean {
  if (modoDemo(env)) return false;
  return !/^(no|0|false)$/i.test(env.SETOPS_BUSCAR_VERSIONES?.trim() ?? "");
}

/** `dueño/repo` de `SETOPS_REPO` o el de fábrica; uno mal escrito no vale (se usa el de fábrica). */
export function repositorio(env: Entorno = process.env): string {
  const propio = env.SETOPS_REPO?.trim();
  return propio && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(propio) ? propio : REPO_POR_DEFECTO;
}

/** Lo guardado de la última comprobación (o todo vacío si nunca se ha hecho o no se entiende). */
export function leerVersionDisponible(db: DatabaseSync = dbCompartida()): VersionDisponible {
  const texto = leerAjusteWeb(AJUSTE_VERSION, db);
  if (!texto) return { ...VACIA };
  try {
    return { ...VACIA, ...(JSON.parse(texto) as Partial<VersionDisponible>) };
  } catch {
    return { ...VACIA };
  }
}

export function guardarAjuste(clave: string, valor: string, db: DatabaseSync, ahora_s: number): void {
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(clave, valor, ahora_s);
}

function guardarVersionDisponible(v: VersionDisponible, db: DatabaseSync, ahora_s: number): void {
  guardarAjuste(AJUSTE_VERSION, JSON.stringify(v), db, ahora_s);
}

interface ReleaseGitHub {
  tag_name?: unknown;
  html_url?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

const texto = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * La mayor release de la web y la mayor del firmware de una lista de la API de GitHub. Se
 * saltan los borradores, las preliminares y las etiquetas que no son exactamente
 * `web-vX.Y.Z` o `firmware-vX.Y.Z`.
 */
export function elegirReleases(lista: unknown, repo: string = REPO_POR_DEFECTO): Pick<VersionDisponible, "web" | "firmware"> {
  if (!Array.isArray(lista)) throw new Error("GitHub no ha devuelto una lista de versiones");
  let web: ReleaseWeb | null = null;
  let firmware: ReleaseFirmware | null = null;
  for (const r of lista as ReleaseGitHub[]) {
    if (!r || typeof r !== "object" || r.draft === true || r.prerelease === true) continue;
    const etiqueta = texto(r.tag_name) ?? "";
    const url = texto(r.html_url) ?? `https://github.com/${repo}/releases/tag/${etiqueta}`;
    const publicada = texto(r.published_at);
    const mw = ETIQUETA_WEB.exec(etiqueta);
    if (mw) {
      if (!web || (compararVersiones(mw[1], web.version) ?? 0) > 0) {
        web = { version: mw[1], url, notas: (texto(r.body) ?? "").slice(0, NOTAS_MAXIMO), publicada };
      }
      continue;
    }
    const mf = ETIQUETA_FIRMWARE.exec(etiqueta);
    if (mf && (!firmware || (compararVersiones(mf[1], firmware.version) ?? 0) > 0)) {
      const archivos = Array.isArray(r.assets)
        ? (r.assets as { name?: unknown; size?: unknown }[])
            .filter((a) => typeof a?.name === "string")
            .map((a) => ({ nombre: a.name as string, bytes: typeof a.size === "number" ? a.size : 0 }))
        : [];
      firmware = { version: mf[1], url, archivos, publicada };
    }
  }
  return { web, firmware };
}

export interface OpcionesBuscar {
  db?: DatabaseSync;
  env?: Entorno;
  fetch?: typeof fetch;
  ahora_s?: number;
}

/**
 * Pregunta a GitHub una vez y guarda el resultado (o el error, sin perder lo que ya se
 * sabía). Nunca lanza. Con la búsqueda apagada no hace nada y devuelve lo guardado.
 */
export async function buscarVersiones(o: OpcionesBuscar = {}): Promise<VersionDisponible> {
  const db = o.db ?? dbCompartida();
  const env = o.env ?? process.env;
  const previa = leerVersionDisponible(db);
  if (!busquedaActivada(env)) return previa;
  const ahora_s = o.ahora_s ?? Math.floor(Date.now() / 1000);
  const repo = repositorio(env);
  const pedir = o.fetch ?? fetch;
  let nueva: VersionDisponible;
  try {
    const cabeceras: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      // Genérico a propósito: ni versión, ni dirección, ni nada de esta instalación.
      "User-Agent": "setops",
    };
    if (previa.etag && previa.comprobado_en !== null && previa.error === null) cabeceras["If-None-Match"] = previa.etag;
    const r = await pedir(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
      headers: cabeceras,
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      cache: "no-store",
      credentials: "omit",
      redirect: "follow",
    });
    if (r.status === 304) {
      nueva = { ...previa, comprobado_en: ahora_s, error: null };
    } else if (r.status === 403 || r.status === 429) {
      throw new Error(
        "GitHub no contesta ahora: se ha pasado el límite de peticiones sin cuenta (60 por hora y dirección). Se reintentará mañana.",
      );
    } else if (!r.ok) {
      throw new Error(`GitHub ha respondido ${r.status}`);
    } else {
      let lista: unknown;
      try {
        lista = await r.json();
      } catch {
        throw new Error("la respuesta de GitHub no se entiende (JSON roto)");
      }
      nueva = { ...elegirReleases(lista, repo), comprobado_en: ahora_s, error: null, etag: r.headers.get("etag") };
    }
  } catch (e) {
    const mensaje =
      (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError"
        ? "GitHub no ha contestado a tiempo."
        : (e as Error).message;
    nueva = { ...previa, comprobado_en: ahora_s, error: mensaje || "no se ha podido preguntar a GitHub" };
  }
  try {
    guardarVersionDisponible(nueva, db, ahora_s);
  } catch (e) {
    console.warn(`[setops] No se pudo guardar la comprobación de versiones: ${(e as Error).message}`);
  }
  if (nueva.error) console.warn(`[setops] Comprobación de versiones: ${nueva.error}`);
  return nueva;
}

/** La versión de la web publicada más nueva que la instalada, o `null`. */
export function webMasNueva(v: VersionDisponible, instalada: string): ReleaseWeb | null {
  return v.web && (compararVersiones(v.web.version, instalada) ?? 0) > 0 ? v.web : null;
}

/** Si hay que enseñar el aviso de arriba: hay una más nueva y no se ha cerrado su aviso. */
export function avisarDeVersion(instalada: string, db: DatabaseSync = dbCompartida(), env: Entorno = process.env): ReleaseWeb | null {
  if (!busquedaActivada(env)) return null;
  const nueva = webMasNueva(leerVersionDisponible(db), instalada);
  if (!nueva) return null;
  return leerAjusteWeb(AJUSTE_VERSION_DESCARTADA, db) === nueva.version ? null : nueva;
}

/** «Ahora no»: el aviso no vuelve a salir hasta que se publique otra versión. */
export function descartarAvisoVersion(version: string, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): void {
  if (/^\d+\.\d+\.\d+$/.test(version)) guardarAjuste(AJUSTE_VERSION_DESCARTADA, version, db, ahora_s);
}

/** ¿Toca preguntar? Si nunca se ha hecho o la última vez fue hace un día o más. */
export function tocaBuscar(comprobado_en: number | null, ahora_s: number): boolean {
  return comprobado_en === null || ahora_s - comprobado_en >= INTERVALO_S || comprobado_en > ahora_s;
}

export interface OpcionesPlanificador extends OpcionesBuscar {
  instancia?: string;
}

/**
 * Una vuelta del planificador: con el cerrojo y si toca, pregunta. Devuelve si ha preguntado.
 */
export async function vueltaVersiones(o: OpcionesPlanificador = {}): Promise<boolean> {
  const env = o.env ?? process.env;
  if (!busquedaActivada(env)) return false;
  const db = o.db ?? dbCompartida();
  const ahora_ms = o.ahora_s !== undefined ? o.ahora_s * 1000 : Date.now();
  if (!tomarLiderazgo(db, RECURSO_VERSIONES, o.instancia ?? instanciaProceso(), ahora_ms, CADUCIDAD_VERSIONES_MS)) return false;
  if (!tocaBuscar(leerVersionDisponible(db).comprobado_en, Math.floor(ahora_ms / 1000))) return false;
  await buscarVersiones({ ...o, db, env });
  return true;
}

const global_ = globalThis as unknown as {
  __setopsVersiones?: { inicio: NodeJS.Timeout; periodo?: NodeJS.Timeout };
  __setopsVersionesInstancia?: string;
};

function instanciaProceso(): string {
  return (global_.__setopsVersionesInstancia ??= randomUUID());
}

/**
 * Arranca la comprobación diaria (una vez por proceso): la primera vuelta a los 5 min y
 * luego una por hora, que solo pregunta si ha pasado un día. Con la búsqueda apagada no
 * arranca nada. Devuelve si la ha arrancado.
 */
export function iniciarBusquedaVersiones(o: OpcionesPlanificador = {}): boolean {
  if (!busquedaActivada(o.env ?? process.env)) return false;
  if (global_.__setopsVersiones) return true;
  const tic = () =>
    void vueltaVersiones(o).catch((e: unknown) => console.warn(`[setops] Fallo al comprobar versiones: ${(e as Error).message}`));
  const inicio = setTimeout(() => {
    tic();
    const periodo = setInterval(tic, PERIODO_VERSIONES_MS);
    periodo.unref();
    if (global_.__setopsVersiones) global_.__setopsVersiones.periodo = periodo;
  }, PRIMERA_VUELTA_MS);
  inicio.unref();
  global_.__setopsVersiones = { inicio };
  return true;
}

/** Para los temporizadores (para los tests). */
export function pararBusquedaVersiones(): void {
  const t = global_.__setopsVersiones;
  if (t) {
    clearTimeout(t.inicio);
    if (t.periodo) clearInterval(t.periodo);
  }
  global_.__setopsVersiones = undefined;
}

/**
 * Los cambios de las notas de una release (las de CHANGELOG.md): cada elemento de lista con
 * sus líneas unidas, sin los títulos ni el apartado «Archivos» que añade la publicación.
 */
export function cambiosDeNotas(notas: string, maximo = 40): string[] {
  const salida: string[] = [];
  let fuera = false;
  for (const linea of notas.split(/\r?\n/)) {
    if (/^#{1,6} /.test(linea)) {
      fuera = /^#{1,6} Archivos\s*$/i.test(linea);
      continue;
    }
    if (fuera) continue;
    if (/^[-*] /.test(linea)) salida.push(linea.slice(2).trim());
    else if (salida.length > 0 && linea.trim() !== "" && /^\s/.test(linea)) salida[salida.length - 1] += ` ${linea.trim()}`;
  }
  return salida.slice(0, maximo);
}
