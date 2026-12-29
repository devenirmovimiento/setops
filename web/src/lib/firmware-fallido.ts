// Un firmware que no ha arrancado bien en una caja: qué versión era, por qué volvió la placa al
// anterior y si ya falló antes, para no ofrecérsela otra vez (src/lib/firmware-disponible.ts).
//
// No hay tabla propia: sale de los eventos de la estación. `firmware_web` con `resultado:
// "no_arranca"` lo anota quien envía el firmware (src/lib/ota.ts, src/lib/lotes.ts); si arrancó
// y volvió atrás después, en su minuto de prueba, queda el `firmware` que anota el recolector al
// ver otra versión. Una actualización posterior que sale bien con esa versión lo borra.

import type { DatabaseSync } from "node:sqlite";
import type { ClienteEstacion } from "./api-estacion/cliente";
import { CAPACIDADES, type InfoEstacion, type MotivoReinicio } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import type { NuevoEvento } from "./eventos";
import { compararVersiones, partesVersion } from "./versiones";

/** Cuánto después de «actualizada» cuenta como vuelta atrás: el minuto de prueba, el reinicio y varios sondeos. */
const MARGEN_VUELTA_S = 300;

const VERSION_EN_EL_BINARIO = /\[setops\] Firmware (\d+\.\d+\.\d+[\w.+-]*)/;
const VERSION_EN_EL_NOMBRE = /^setops-firmware-(\d+\.\d+\.\d+)\.bin$/;
/** Firma de `esp_app_desc_t`, tras la cabecera de la imagen y la del primer segmento. */
const MAGIA_APP_DESC = 0xabcd5432;

/** `esp_app_desc_t.version` de una imagen de ESP32 (byte 48), o `null` si no la lleva. */
export function versionDeImagen(imagen: Uint8Array): string | null {
  if (imagen.byteLength < 80 || imagen[0] !== 0xe9) return null;
  const vista = new DataView(imagen.buffer, imagen.byteOffset, imagen.byteLength);
  if (vista.getUint32(32, true) !== MAGIA_APP_DESC) return null;
  const crudo = imagen.subarray(48, 80);
  const fin = crudo.indexOf(0);
  const version = Buffer.from(crudo.subarray(0, fin === -1 ? crudo.length : fin)).toString("latin1").trim();
  return version || null;
}

/**
 * La versión del firmware que se envía, o `null` si no se sabe. Primero, el texto que el firmware
 * de setops imprime al arrancar, que va dentro del binario; si no, el nombre de publicación. La
 * de `esp_app_desc_t` va la última: compilado con Arduino, ahí está la de su biblioteca.
 */
export function versionDelArchivo(archivo: { nombre: string; bytes: Uint8Array }): string | null {
  const { buffer, byteOffset, byteLength } = archivo.bytes;
  const dentro = VERSION_EN_EL_BINARIO.exec(Buffer.from(buffer, byteOffset, byteLength).toString("latin1"));
  if (dentro) return dentro[1];
  const nombre = VERSION_EN_EL_NOMBRE.exec(archivo.nombre);
  if (nombre) return nombre[1];
  const descrita = versionDeImagen(archivo.bytes);
  return partesVersion(descrita) ? descrita : null;
}

const MOTIVOS: Partial<Record<MotivoReinicio, { que: string; consejo?: string }>> = {
  panico: { que: "se ha reiniciado por un error interno" },
  perro_guardian: { que: "se ha quedado colgado y se ha reiniciado" },
  caida_tension: {
    que: "se ha reiniciado por una caída de tensión",
    consejo: "Revisa la alimentación (el cargador, el cable y las conexiones de 5 V) antes de intentarlo otra vez.",
  },
  encendido: {
    que: "se ha quedado sin corriente mientras lo probaba",
    consejo: "No cortes la corriente hasta un minuto después de actualizar.",
  },
};

/** « (se ha reiniciado por un error interno)», o nada si no se sabe el motivo. */
export function entreParentesis(motivo: string | null): string {
  const m = motivo ? MOTIVOS[motivo as MotivoReinicio] : undefined;
  return m ? ` (${m.que})` : "";
}

/** « Revisa la alimentación…», o nada. */
export function consejoDe(motivo: string | null): string {
  const consejo = motivo ? MOTIVOS[motivo as MotivoReinicio]?.consejo : undefined;
  return consejo ? ` ${consejo}` : "";
}

/**
 * Por qué arrancó la placa la última vez, si no fue un arranque normal: tras una vuelta atrás, lo
 * que tumbó al firmware nuevo. `null` si no se sabe (sin la capacidad `registro`, o si no contesta).
 */
export async function motivoDeLaVuelta(cliente: ClienteEstacion, info: Pick<InfoEstacion, "capacidades">): Promise<MotivoReinicio | null> {
  if (!info.capacidades.includes(CAPACIDADES.registro)) return null;
  try {
    const motivo = (await cliente.registro()).reinicios.at(-1)?.motivo;
    return motivo && MOTIVOS[motivo] ? motivo : null;
  } catch {
    return null;
  }
}

/** El evento de un firmware que no ha arrancado bien. `version`: `null` si no se sabe cuál era. */
export function eventoNoArranca(
  d: { version: string | null; vuelveA: string; motivo: MotivoReinicio | null; archivo: string },
  datos: Record<string, unknown> = {},
): NuevoEvento {
  return {
    tipo: "firmware_web",
    gravedad: "aviso",
    mensaje: `El firmware ${d.version ?? d.archivo} no ha arrancado bien${entreParentesis(d.motivo)} y la caja ha vuelto sola al ${d.vuelveA}`,
    datos: { ...datos, archivo: d.archivo, resultado: "no_arranca", version: d.version, motivo: d.motivo, nuevo: d.vuelveA },
  };
}

export interface FirmwareFallido {
  version: string;
  /** Cuándo falló, en segundos Unix. */
  ts: number;
  /** `motivo_reinicio` de la placa, si se supo. */
  motivo: string | null;
}

/** Si esa versión falló en esa caja la última vez que se le puso, cuándo y por qué; `null` si no. */
export function firmwareFallido(estacionId: number, version: string, db: DatabaseSync = dbCompartida()): FirmwareFallido | null {
  const filas = db
    .prepare(
      `SELECT ts, tipo, datos FROM eventos
        WHERE estacion_id = ? AND tipo IN ('firmware', 'firmware_web') AND datos IS NOT NULL
        ORDER BY ts, id`,
    )
    .all(estacionId) as { ts: number; tipo: string; datos: string }[];
  const esEsa = (v: unknown) => typeof v === "string" && compararVersiones(v, version) === 0;
  let fallo: FirmwareFallido | null = null;
  // Cuándo se puso esa versión, mientras no se haya puesto otra desde la web.
  let puesta: number | null = null;
  for (const { ts, tipo, datos } of filas) {
    let d: Record<string, unknown>;
    try {
      d = JSON.parse(datos) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (tipo === "firmware") {
      if (puesta !== null && ts - puesta <= MARGEN_VUELTA_S && esEsa(d.anterior) && !esEsa(d.nuevo)) fallo = { version, ts, motivo: null };
    } else if (d.resultado === "actualizada") {
      puesta = esEsa(d.nuevo) ? ts : null;
      if (puesta !== null) fallo = null;
    } else if (d.resultado === "no_arranca") {
      if (esEsa(d.version)) fallo = { version, ts, motivo: typeof d.motivo === "string" ? d.motivo : null };
    } else if (d.resultado === "misma_version" && !("version" in d)) {
      // Anotado por la web hasta la 0.37.0, que no distinguía los dos casos: lo dice el nombre del archivo.
      const enviada = VERSION_EN_EL_NOMBRE.exec(String(d.archivo ?? ""))?.[1];
      if (esEsa(enviada) && !esEsa(d.anterior)) fallo = { version, ts, motivo: null };
    }
  }
  return fallo;
}

/** «El firmware 0.46.0 falló en esta caja; se ofrecerá la siguiente versión.» */
export function textoFirmwareFallido(version: string): string {
  return `El firmware ${version} falló en esta caja; se ofrecerá la siguiente versión.`;
}
