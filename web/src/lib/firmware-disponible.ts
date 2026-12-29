// Firmware disponible para las estaciones y su actualización con un clic o sola.
//
// La web no compila el firmware: lo lee de una carpeta (`SETOPS_FIRMWARE_DIR`) en la que
// alguien deja los binarios de la aplicación con su nombre de publicación,
// `setops-firmware-X.Y.Z.bin` (los de una release, docs/publicar.md, o los que copie el
// despliegue). El más nuevo es «el disponible»; una estación con una versión anterior
// tiene una actualización pendiente.
//
// Para no escribir la contraseña de actualización cada vez, la web puede guardarla por
// estación (`estaciones.clave_ota`). Con ella guardada se actualiza con un clic y, si se
// marca `ota_auto`, sola: `ActualizadorAutomatico` da una vuelta cada pocos minutos y
// actualiza, de una en una, las que tienen pendiente, están conectadas y no están en pausa
// ni con una prueba en marcha. Una versión que ya falló en una caja no se le vuelve a ofrecer ni
// a poner sola (src/lib/firmware-fallido.ts): espera a la siguiente. Usa el mismo `actualizarFirmware` que el formulario: la
// estación comprueba el binario, lo prueba 60 s y vuelve sola al anterior si falla.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { claveOtaDe, listarEstaciones, type Estacion } from "./estaciones";
import { anotarEvento } from "./eventos";
import { actualizarFirmware, type OpcionesActualizacion, type ResultadoActualizacion } from "./ota";
import { firmwareFallido } from "./firmware-fallido";
import type { Recolector } from "./recolector";
import { compararVersiones, partesVersion } from "./versiones";

export { compararVersiones, partesVersion };

const NOMBRE = /^setops-firmware-(\d+)\.(\d+)\.(\d+)\.bin$/;

export interface FirmwareDisponible {
  version: string;
  archivo: string;
  ruta: string;
  bytes: number;
}

/** La carpeta de los firmwares, o `null` si no está configurada. */
export function carpetaFirmware(entorno: Record<string, string | undefined> = process.env): string | null {
  const v = entorno.SETOPS_FIRMWARE_DIR?.trim();
  return v ? v : null;
}

/** El firmware más nuevo de la carpeta, o `null` si no hay carpeta, no se puede leer o no tiene ninguno. */
export function firmwareDisponible(carpeta: string | null = carpetaFirmware()): FirmwareDisponible | null {
  if (!carpeta) return null;
  let nombres: string[];
  try {
    nombres = readdirSync(carpeta);
  } catch {
    return null;
  }
  let mejor: FirmwareDisponible | null = null;
  for (const archivo of nombres) {
    const m = NOMBRE.exec(archivo);
    if (!m) continue;
    const version = `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`;
    if (mejor && (compararVersiones(version, mejor.version) ?? 0) <= 0) continue;
    const ruta = path.join(carpeta, archivo);
    try {
      const datos = statSync(ruta);
      if (datos.isFile() && datos.size > 0) mejor = { version, archivo, ruta, bytes: datos.size };
    } catch {
      // Borrado entretanto: no cuenta.
    }
  }
  return mejor;
}

/** La versión a la que se puede actualizar la estación, o `null` si ya está al día (o no se sabe su versión). */
export function actualizacionPara(
  estacion: Pick<Estacion, "version_firmware">,
  disponible: FirmwareDisponible | null = firmwareDisponible(),
): FirmwareDisponible | null {
  if (!disponible) return null;
  const orden = compararVersiones(estacion.version_firmware, disponible.version);
  return orden !== null && orden < 0 ? disponible : null;
}

/** Como `actualizacionPara`, pero sin la versión que ya falló en esa caja: lo que se le ofrece y lo que se pone sola. */
export function actualizacionOfrecida(
  estacion: Pick<Estacion, "id" | "version_firmware">,
  disponible: FirmwareDisponible | null = firmwareDisponible(),
  db: DatabaseSync = dbCompartida(),
): FirmwareDisponible | null {
  const para = actualizacionPara(estacion, disponible);
  return para && !firmwareFallido(estacion.id, para.version, db) ? para : null;
}

/**
 * Actualiza la estación al firmware disponible con la contraseña dada o, sin ella, con la
 * guardada. Nunca lanza: devuelve el resultado con un mensaje para la persona.
 */
export async function actualizarAlDisponible(
  estacion: Estacion,
  clave: string | null,
  opciones: OpcionesActualizacion = {},
  disponible: FirmwareDisponible | null = firmwareDisponible(),
): Promise<ResultadoActualizacion> {
  const no = (mensaje: string): ResultadoActualizacion => ({ ok: false, mensaje, enviado: false });
  const para = actualizacionPara(estacion, disponible);
  if (!disponible) return no("La web no tiene ningún firmware disponible. No se ha enviado nada.");
  if (!para) return no(`«${estacion.nombre}» ya tiene el firmware ${estacion.version_firmware ?? "?"}: no hay nada que actualizar.`);
  const usada = clave?.trim() || claveOtaDe(estacion.id, opciones.db);
  if (!usada) return no("Falta la contraseña de actualización de la estación. No se ha enviado nada.");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(para.ruta));
  } catch (e) {
    return no(`No se ha podido leer ${para.archivo}: ${(e as Error).message}. No se ha enviado nada.`);
  }
  return actualizarFirmware(estacion, { nombre: para.archivo, bytes }, usada, opciones);
}

/**
 * Vuelve a mandar a la estación el firmware disponible que ya lleva, para que quede también en
 * su otra partición de aplicación (preparar la caja para entregarla, src/lib/entrega.ts). Solo
 * si la estación tiene justo esa versión. Nunca lanza.
 */
export async function reinstalarDisponible(
  estacion: Estacion,
  clave: string | null,
  opciones: OpcionesActualizacion = {},
  disponible: FirmwareDisponible | null = firmwareDisponible(),
): Promise<ResultadoActualizacion> {
  const no = (mensaje: string): ResultadoActualizacion => ({ ok: false, mensaje, enviado: false });
  if (!disponible) return no("La web no tiene ningún firmware disponible. No se ha enviado nada.");
  if (compararVersiones(estacion.version_firmware, disponible.version) !== 0) {
    return no(
      `«${estacion.nombre}» tiene el firmware ${estacion.version_firmware ?? "?"} y la web el ${disponible.version}: primero actualízala. No se ha enviado nada.`,
    );
  }
  const usada = clave?.trim() || claveOtaDe(estacion.id, opciones.db);
  if (!usada) return no("Falta la contraseña de actualización de la estación. No se ha enviado nada.");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(disponible.ruta));
  } catch (e) {
    return no(`No se ha podido leer ${disponible.archivo}: ${(e as Error).message}. No se ha enviado nada.`);
  }
  return actualizarFirmware(estacion, { nombre: disponible.archivo, bytes }, usada, { ...opciones, reinstalar: true });
}

/** Cada cuánto mira el actualizador si alguna estación tiene una actualización pendiente. */
export const PERIODO_ACTUALIZADOR_MS = 5 * 60_000;
/** Tras un intento fallido, cuánto se espera para volver a intentar la misma versión en esa estación. */
export const ESPERA_REINTENTO_MS = 6 * 3600_000;

export interface OpcionesActualizador {
  db?: DatabaseSync;
  recolector?: () => Recolector;
  ahora?: () => number;
  disponible?: () => FirmwareDisponible | null;
  /** Mientras devuelva `true` no actualiza ninguna: hay un despliegue escalonado en marcha (src/lib/lotes.ts). */
  retenido?: () => boolean;
  actualizacion?: OpcionesActualizacion;
}

/**
 * Actualiza solas las estaciones que lo tienen pedido (`ota_auto` y contraseña guardada).
 * En cada vuelta, como mucho una: la primera con una versión pendiente que esté conectada y
 * no esté en pausa de mantenimiento ni con una prueba de salida en marcha. Un intento que
 * falla no se repite con esa versión hasta pasadas 6 h (o hasta reiniciar la web); si la caja la
 * recibió y no arrancó bien, no se repite.
 */
export class ActualizadorAutomatico {
  private readonly intentos = new Map<number, { version: string; cuando: number }>();
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private ocupado = false;

  constructor(private readonly opciones: OpcionesActualizador = {}) {}

  /** Da una vuelta. Devuelve la estación que ha intentado actualizar y cómo ha ido, o `null` si no tocaba ninguna. */
  async vuelta(): Promise<{ estacion: Estacion; resultado: ResultadoActualizacion } | null> {
    if (this.ocupado || this.opciones.retenido?.()) return null;
    this.ocupado = true;
    try {
      const db = this.opciones.db ?? dbCompartida();
      const ahora = (this.opciones.ahora ?? Date.now)();
      const disponible = (this.opciones.disponible ?? firmwareDisponible)();
      if (!disponible) return null;
      for (const estacion of listarEstaciones(db)) {
        if (!estacion.ota_auto || !estacion.tiene_clave_ota || !actualizacionOfrecida(estacion, disponible, db)) continue;
        const previo = this.intentos.get(estacion.id);
        if (previo && previo.version === disponible.version && ahora - previo.cuando < ESPERA_REINTENTO_MS) continue;
        const recolector = this.opciones.recolector?.();
        const vivo = recolector?.vivo(estacion.id);
        // Solo con la caja a la vista del recolector y sin nadie trabajando en ella.
        if (recolector && (!vivo?.estado || vivo.estado.pausa?.activa || vivo.estado.prueba?.activa)) continue;
        this.intentos.set(estacion.id, { version: disponible.version, cuando: ahora });
        const resultado = await actualizarAlDisponible(
          estacion,
          null,
          { db, recolector: recolector ?? null, ...this.opciones.actualizacion },
          disponible,
        );
        if (!resultado.ok) {
          const despues = firmwareFallido(estacion.id, disponible.version, db)
            ? "No se volverá a intentar con esa versión: se pondrá la siguiente."
            : "Se reintentará en 6 h.";
          try {
            anotarEvento(
              estacion.id,
              {
                tipo: "firmware_auto_fallido",
                gravedad: "aviso",
                mensaje: `No se ha podido actualizar sola al firmware ${disponible.version}: ${resultado.mensaje} ${despues}`,
                datos: { version: disponible.version },
              },
              undefined,
              db,
            );
          } catch {
            // El evento es informativo.
          }
        } else {
          this.intentos.delete(estacion.id);
        }
        return { estacion, resultado };
      }
      return null;
    } finally {
      this.ocupado = false;
    }
  }

  iniciar(periodoMs = PERIODO_ACTUALIZADOR_MS): void {
    if (this.temporizador) return;
    const tic = () =>
      void this.vuelta().catch((e: unknown) => console.warn(`[setops] Fallo en el actualizador de firmware: ${(e as Error).message}`));
    this.temporizador = setInterval(tic, periodoMs);
    this.temporizador.unref();
  }

  parar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }
}

const global_ = globalThis as unknown as { __setopsActualizador?: ActualizadorAutomatico };

/** Arranca el actualizador del proceso (una vez). Se desactiva con SETOPS_OTA_AUTO=no, o sin carpeta de firmware. */
export function iniciarActualizador(opciones: OpcionesActualizador = {}): void {
  if (process.env.SETOPS_OTA_AUTO === "no" || !carpetaFirmware()) return;
  global_.__setopsActualizador ??= new ActualizadorAutomatico(opciones);
  global_.__setopsActualizador.iniciar();
}
