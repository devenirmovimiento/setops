// La cámara de una estación. setops no habla con la cámara: pide por HTTP la foto que esté
// viendo a una dirección de la red que devuelve una imagen (el servidor de cámara USB de
// instalacion/camara/, go2rtc, una cámara IP con foto por HTTP…). La web hace de intermediaria:
// el navegador nunca va a esa dirección, que puede estar en otra red, y así la vista funciona
// también dentro de Home Assistant y pide la misma sesión que lo demás.

import type { DatabaseSync } from "node:sqlite";
import { LUZ_A_MANO_BRILLO } from "./api-estacion/luces-a-mano";
import { esPeriodoCaptura, type HorarioCaptura } from "./camara-horario";
import { db as dbCompartida } from "./db";
import { reconocerImagen, type ImagenReconocida } from "./fotos-formato";

/** Lo que puede pesar una foto de la cámara (un JPEG 4K ronda 1 o 2 MB). */
export const MAX_BYTES_CAMARA = 20 * 1024 * 1024;
export const TIMEOUT_CAMARA_MS = 10_000;
/** Lado mayor de la foto que se enseña en la página de la caja; la entera se abre aparte. */
export const LADO_VISTA_CAMARA = 1600;
const LONGITUD_URL = 500;

export class CamaraInvalida extends Error {
  constructor(
    mensaje: string,
    readonly campo: "url" | "periodo" | "desde" | "hasta" | "luz" | "luz_brillo_pct" = "url",
  ) {
    super(mensaje);
  }
}
/** La cámara no ha dado una foto; el mensaje dice por qué y se puede enseñar. */
export class CamaraNoResponde extends Error {}

/** La dirección de la foto, normalizada; `null` si está vacía. */
export function leerUrlCamara(texto: string): string | null {
  const limpia = texto.trim();
  if (!limpia) return null;
  if (limpia.length > LONGITUD_URL) throw new CamaraInvalida(`La dirección es demasiado larga (${LONGITUD_URL} caracteres como mucho).`);
  let url: URL;
  try {
    url = new URL(limpia);
  } catch {
    throw new CamaraInvalida("Escribe la dirección entera, como http://192.168.1.50:8095/snapshot");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CamaraInvalida("Tiene que ser una dirección http o https que devuelva una foto; un flujo rtsp:// necesita antes un go2rtc.");
  }
  if (url.username || url.password) {
    throw new CamaraInvalida("La dirección no puede llevar usuario ni contraseña: pon delante de la cámara un go2rtc que los guarde.");
  }
  url.hash = "";
  return url.toString();
}

/** La luz que se enciende mientras se hace la foto (src/lib/foto-con-luz.ts). */
export interface LuzDeFoto {
  id: string;
  /** Solo cuenta en las que se regulan. */
  brillo_pct: number;
}

export interface ConfigCamara {
  url: string | null;
  /** La captura automática, o `null` si está apagada. */
  horario: HorarioCaptura | null;
  /** Las horas guardadas, también con la captura apagada (para el formulario). */
  desde_min: number;
  hasta_min: number | null;
  /** `null`, ninguna: lo de fábrica. */
  luz: LuzDeFoto | null;
  /** Por qué no se pudo encender en la última foto; `null` si no ha fallado. */
  luz_fallo: string | null;
}

interface FilaCamara {
  camara_url: string | null;
  camara_periodo_min: number | null;
  camara_desde_min: number;
  camara_hasta_min: number | null;
  camara_luz: string | null;
  camara_luz_brillo_pct: number;
  camara_luz_fallo: string | null;
}

function deFila(f: FilaCamara): ConfigCamara {
  const { camara_url: url, camara_periodo_min: periodo_min, camara_desde_min: desde_min, camara_hasta_min: hasta_min } = f;
  return {
    url,
    desde_min,
    hasta_min,
    horario: url && periodo_min ? { periodo_min, desde_min, hasta_min } : null,
    luz: url && f.camara_luz ? { id: f.camara_luz, brillo_pct: f.camara_luz_brillo_pct } : null,
    luz_fallo: f.camara_luz_fallo,
  };
}

const COLUMNAS = "camara_url, camara_periodo_min, camara_desde_min, camara_hasta_min, camara_luz, camara_luz_brillo_pct, camara_luz_fallo";

export function configCamara(estacionId: number, db: DatabaseSync = dbCompartida()): ConfigCamara | null {
  const fila = db.prepare(`SELECT ${COLUMNAS} FROM estaciones WHERE id = ?`).get(estacionId) as FilaCamara | undefined;
  return fila ? deFila(fila) : null;
}

/** Las estaciones con captura automática. */
export function camarasConHorario(db: DatabaseSync = dbCompartida()): { estacionId: number; url: string; horario: HorarioCaptura; luz: LuzDeFoto | null }[] {
  const filas = db
    .prepare(`SELECT id, ${COLUMNAS} FROM estaciones WHERE camara_url IS NOT NULL AND camara_periodo_min IS NOT NULL ORDER BY id`)
    .all() as unknown as (FilaCamara & { id: number })[];
  return filas.map((f) => {
    const { horario, luz } = deFila(f);
    return { estacionId: f.id, url: f.camara_url!, horario: horario!, luz };
  });
}

/** Guarda la cámara (o la quita, con `url: null`), su captura automática y la luz de sus fotos (sin `luz`, ninguna). `false` si la estación ya no está. */
export function guardarCamara(
  estacionId: number,
  c: { url: string | null; periodo_min: number | null; desde_min: number; hasta_min: number | null; luz?: LuzDeFoto | null },
  db: DatabaseSync = dbCompartida(),
): boolean {
  if (c.periodo_min !== null && !esPeriodoCaptura(c.periodo_min)) throw new CamaraInvalida("Elige cada cuánto se hace una foto.", "periodo");
  const minutoValido = (m: number) => Number.isInteger(m) && m >= 0 && m < 1440;
  if (!minutoValido(c.desde_min)) throw new CamaraInvalida("Pon una hora, como 08:00.", "desde");
  if (c.hasta_min !== null && !minutoValido(c.hasta_min)) throw new CamaraInvalida("Pon una hora, como 20:00, o déjala vacía.", "hasta");
  const luz = c.url ? (c.luz ?? null) : null;
  if (luz && !/^[a-z0-9_]{1,32}$/.test(luz.id)) throw new CamaraInvalida("Elige una luz de la caja, o ninguna.", "luz");
  const [min, max] = LUZ_A_MANO_BRILLO;
  if (luz && !(Number.isInteger(luz.brillo_pct) && luz.brillo_pct >= min && luz.brillo_pct <= max)) {
    throw new CamaraInvalida(`El brillo va de ${min} a ${max} %.`, "luz_brillo_pct");
  }
  const r = db
    .prepare(
      `UPDATE estaciones SET camara_url = ?, camara_periodo_min = ?, camara_desde_min = ?, camara_hasta_min = ?,
         camara_luz = ?, camara_luz_brillo_pct = ?, camara_luz_fallo = NULL, actualizada_en = ? WHERE id = ?`,
    )
    .run(c.url, c.url ? c.periodo_min : null, c.desde_min, c.hasta_min, luz?.id ?? null, luz?.brillo_pct ?? max, new Date().toISOString(), estacionId);
  return Number(r.changes) > 0;
}

export interface FotoCamara extends ImagenReconocida {
  datos: Uint8Array;
}

/** Pide la foto a la cámara. Solo vale una imagen de verdad: lo que no lo sea no llega a nadie. */
export async function pedirFoto(url: string, pedir: typeof fetch = fetch, timeoutMs = TIMEOUT_CAMARA_MS): Promise<FotoCamara> {
  try {
    const r = await pedir(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) {
      await r.body?.cancel();
      throw new CamaraNoResponde(`La cámara ha contestado con un error ${r.status}.`);
    }
    if (!r.body) throw new CamaraNoResponde("La cámara no ha mandado nada.");
    const trozos: Uint8Array[] = [];
    let total = 0;
    // Un flujo de vídeo (/stream) no se acaba nunca: se corta al pasar del máximo o del plazo.
    for await (const trozo of r.body as unknown as AsyncIterable<Uint8Array>) {
      total += trozo.length;
      if (total > MAX_BYTES_CAMARA) throw new CamaraNoResponde("Lo que manda la cámara es demasiado grande: ¿es la dirección del vídeo y no la de la foto?");
      trozos.push(trozo);
    }
    const datos = new Uint8Array(Buffer.concat(trozos));
    const imagen = reconocerImagen(datos);
    if (!imagen) throw new CamaraNoResponde("Lo que contesta esa dirección no es una foto (JPEG, PNG o WebP).");
    return { ...imagen, datos };
  } catch (e) {
    if (e instanceof CamaraNoResponde) throw e;
    if ((e as Error).name === "TimeoutError") {
      throw new CamaraNoResponde(`La cámara no ha acabado de mandar la foto en ${timeoutMs / 1000} s.`);
    }
    throw new CamaraNoResponde("La cámara no responde en esa dirección.");
  }
}

// Con varias pestañas abiertas, una sola petición a la cámara por segundo.
const VIGENCIA_MS = 1000;
const recientes = new Map<number, { url: string; pedida: number; foto: Promise<FotoCamara> }>();

/** La foto de ahora de la cámara de una estación; `null` si no tiene cámara. */
export async function fotoDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): Promise<FotoCamara | null> {
  const url = configCamara(estacionId, db)?.url;
  if (!url) return null;
  const antes = recientes.get(estacionId);
  if (antes && antes.url === url && Date.now() - antes.pedida < VIGENCIA_MS) return antes.foto;
  const foto = pedirFoto(url);
  const entrada = { url, pedida: Date.now(), foto };
  recientes.set(estacionId, entrada);
  // No se queda en memoria una foto de varios MB cuando nadie mira.
  const olvidar = () => {
    setTimeout(() => recientes.get(estacionId) === entrada && recientes.delete(estacionId), VIGENCIA_MS).unref();
  };
  foto.then(olvidar, olvidar);
  return foto;
}
