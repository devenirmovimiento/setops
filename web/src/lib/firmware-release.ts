// Descarga del firmware de una release publicada a la carpeta de `SETOPS_FIRMWARE_DIR`, para
// que las estaciones lo ofrezcan (src/lib/firmware-disponible.ts) y las que lo tienen pedido
// se actualicen solas. Solo cuando la persona lo pide desde /sistema (o al actualizar la web
// con el botón); nunca por su cuenta.
//
// Se baja `setops-firmware-X.Y.Z.bin` y `SHA256SUMS` de la release `firmware-vX.Y.Z` (la
// dirección la arma la web, no sale de lo que dijo GitHub) y antes de dejarlo en la carpeta
// se comprueba: el nombre, el tamaño (como mucho el de la partición de la aplicación, el
// mismo tope que la subida a mano), el primer byte de una imagen del ESP32 (0xE9) y la suma
// SHA-256. Se escribe a un temporal de la misma carpeta y se renombra: o está entero o no está.

import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { carpetaFirmware } from "./firmware-disponible";
import { repositorio } from "./version-disponible";

/** Tamaño máximo de la aplicación (partición de 1 966 080 bytes, como la subida a mano). */
export const TAMANO_MAXIMO_FIRMWARE = 1_966_080;
/** Primer byte de una imagen de aplicación del ESP32. */
const BYTE_MAGICO = 0xe9;
const TAMANO_MAXIMO_SUMAS = 64 * 1024;
const TIEMPO_MAXIMO_MS = 60_000;

export interface ResultadoDescarga {
  ok: boolean;
  mensaje: string;
  /** Ruta del archivo, si se descargó. */
  ruta?: string;
}

export interface OpcionesDescarga {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

/** Lee el cuerpo entero sin pasar de `maximo` bytes (lanza si pasa). */
async function leerConTope(r: Response, maximo: number, que: string): Promise<Uint8Array> {
  const largo = Number(r.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(largo) && largo > maximo) throw new Error(`${que} es demasiado grande (${largo} bytes)`);
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const trozos: Uint8Array[] = [];
  let total = 0;
  const lector = r.body.getReader();
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximo) {
      await lector.cancel().catch(() => {});
      throw new Error(`${que} es demasiado grande (más de ${maximo} bytes)`);
    }
    trozos.push(value);
  }
  const salida = new Uint8Array(total);
  let i = 0;
  for (const t of trozos) {
    salida.set(t, i);
    i += t.byteLength;
  }
  return salida;
}

/** La suma de `nombre` en un archivo SHA256SUMS (`<hex>  <nombre>` o `<hex> *<nombre>`), o `null`. */
export function sumaDe(sumas: string, nombre: string): string | null {
  for (const linea of sumas.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(linea.trim());
    if (m && m[2] === nombre) return m[1].toLowerCase();
  }
  return null;
}

/**
 * Baja y deja en `SETOPS_FIRMWARE_DIR` el firmware `version` de la release publicada. Nunca
 * lanza: devuelve el resultado con un mensaje para la persona.
 */
export async function descargarFirmware(version: string, o: OpcionesDescarga = {}): Promise<ResultadoDescarga> {
  const env = o.env ?? process.env;
  const no = (mensaje: string): ResultadoDescarga => ({ ok: false, mensaje });
  if (!/^\d+\.\d+\.\d+$/.test(version)) return no(`«${version}» no es un número de versión.`);
  const carpeta = carpetaFirmware(env);
  if (!carpeta) {
    return no("Esta web no tiene carpeta de firmware (SETOPS_FIRMWARE_DIR): no hay dónde dejarlo. No se ha descargado nada.");
  }
  const nombre = `setops-firmware-${version}.bin`;
  const base = `https://github.com/${repositorio(env)}/releases/download/firmware-v${version}`;
  const pedir = o.fetch ?? fetch;
  const bajar = async (archivo: string, maximo: number): Promise<Uint8Array> => {
    const r = await pedir(`${base}/${archivo}`, {
      headers: { "User-Agent": "setops" },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      cache: "no-store",
      credentials: "omit",
      redirect: "follow",
    });
    if (!r.ok) throw new Error(`GitHub ha respondido ${r.status} al pedir ${archivo}`);
    return leerConTope(r, maximo, archivo);
  };

  let bytes: Uint8Array;
  try {
    const sumas = new TextDecoder().decode(await bajar("SHA256SUMS", TAMANO_MAXIMO_SUMAS));
    const esperada = sumaDe(sumas, nombre);
    if (!esperada) return no(`La release firmware-v${version} no trae la suma de ${nombre}. No se ha descargado nada.`);
    bytes = await bajar(nombre, TAMANO_MAXIMO_FIRMWARE);
    if (bytes.byteLength === 0 || bytes[0] !== BYTE_MAGICO) {
      return no(`${nombre} no es una imagen del ESP32. No se ha guardado nada.`);
    }
    const suma = createHash("sha256").update(bytes).digest("hex");
    if (suma !== esperada) return no(`La suma SHA-256 de ${nombre} no coincide con la publicada. No se ha guardado nada.`);
  } catch (e) {
    const m = (e as Error).name === "TimeoutError" ? "GitHub no ha contestado a tiempo" : (e as Error).message;
    return no(`No se ha podido descargar el firmware ${version}: ${m}. No se ha guardado nada.`);
  }

  const destino = path.join(carpeta, nombre);
  const temporal = path.join(carpeta, `.setops-firmware-descarga-${randomUUID()}.tmp`);
  try {
    await mkdir(carpeta, { recursive: true });
    await writeFile(temporal, bytes, { mode: 0o644 });
    await rename(temporal, destino);
  } catch (e) {
    await rm(temporal, { force: true }).catch(() => {});
    return no(`No se ha podido guardar ${nombre} en ${carpeta}: ${(e as Error).message}`);
  }
  return {
    ok: true,
    mensaje: `Firmware ${version} descargado y comprobado en ${carpeta}. Las estaciones lo ofrecen ya; las que tienen la actualización automática se actualizarán solas.`,
    ruta: destino,
  };
}
