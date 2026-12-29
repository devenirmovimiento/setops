// «Actualizar todas las cajas» con un solo botón: el firmware más nuevo que se conoce (el de la
// carpeta de la web o el de la última release publicada, que se descarga en ese momento) a todas
// las cajas con uno anterior. No es otra forma de actualizar: baja el archivo
// (src/lib/firmware-release.ts) y empieza el despliegue escalonado de siempre (src/lib/lotes.ts),
// primero una caja y, si arranca bien, las demás. Solo se para antes si a alguna caja le falta su
// contraseña guardada: entonces se escriben en la confirmación del lote.

import type { DatabaseSync } from "node:sqlite";
import { CAPACIDADES } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { listarEstaciones, tieneCapacidad, type Estacion } from "./estaciones";
import { carpetaFirmware, compararVersiones, firmwareDisponible } from "./firmware-disponible";
import { firmwareFallido } from "./firmware-fallido";
import { descargarFirmware } from "./firmware-release";
import { leerAjusteWeb } from "./informes";
import { despliegueEnMarcha, lanzarLote, type OpcionesLote } from "./lotes";
import { busquedaActivada, guardarAjuste, leerVersionDisponible } from "./version-disponible";

const AJUSTE_FIRMWARE_DESCARTADO = "firmware_descartado";

type Entorno = Record<string, string | undefined>;

export interface FirmwareParaTodas {
  version: string;
  /** Está publicado pero no en la carpeta de la web: hay que bajarlo antes. */
  descargar: boolean;
  /** Las que tienen uno anterior y se actualizan por WiFi. */
  cajas: Estacion[];
}

/** El firmware que recibirían todas las cajas atrasadas y cuáles son, sin las que ya fallaron con él; `null` si no hay ninguna (o la web no tiene carpeta). */
export function firmwareParaTodas(db: DatabaseSync = dbCompartida(), env: Entorno = process.env): FirmwareParaTodas | null {
  const carpeta = carpetaFirmware(env);
  if (!carpeta) return null;
  const local = firmwareDisponible(carpeta)?.version ?? null;
  const publicado = busquedaActivada(env) ? (leerVersionDisponible(db).firmware?.version ?? null) : null;
  const descargar = publicado !== null && (local === null || (compararVersiones(publicado, local) ?? 0) > 0);
  const version = descargar ? publicado : local;
  if (version === null) return null;
  const cajas = listarEstaciones(db).filter(
    (e) =>
      (compararVersiones(e.version_firmware, version) ?? 0) < 0 &&
      (e.capacidades === null || tieneCapacidad(e, CAPACIDADES.ota)) &&
      !firmwareFallido(e.id, version, db),
  );
  return cajas.length > 0 ? { version, descargar, cajas } : null;
}

/** Lo que dice el botón: «Actualizar las 3 cajas al 0.45.0». */
export function textoActualizarTodas({ version, cajas }: FirmwareParaTodas): string {
  return cajas.length === 1 ? `Actualizar «${cajas[0].nombre}» al ${version}` : `Actualizar las ${cajas.length} cajas al ${version}`;
}

/** Lo que enseña el aviso de arriba: nada si se ha cerrado para esa versión o ya se están actualizando. */
export function avisarDeFirmware(db: DatabaseSync = dbCompartida(), env: Entorno = process.env): FirmwareParaTodas | null {
  if (despliegueEnMarcha()) return null;
  const nuevo = firmwareParaTodas(db, env);
  return nuevo && leerAjusteWeb(AJUSTE_FIRMWARE_DESCARTADO, db) !== nuevo.version ? nuevo : null;
}

/** «Ahora no»: el aviso no vuelve a salir hasta que haya otro firmware. */
export function descartarAvisoFirmware(version: string, db: DatabaseSync = dbCompartida()): void {
  if (/^\d+\.\d+\.\d+$/.test(version)) guardarAjuste(AJUSTE_FIRMWARE_DESCARTADO, version, db, Math.floor(Date.now() / 1000));
}

export type InicioDeTodas =
  /** Empezado (o ya había uno en marcha): se sigue en la página de ese lote. */
  | { tipo: "lote"; lote: number; fin: Promise<void> | null }
  /** Antes hay que escribir la contraseña de alguna; van todas las que toca actualizar. */
  | { tipo: "claves"; cajas: number[] }
  | { tipo: "nada"; mensaje: string; error: boolean };

export interface OpcionesDeTodas {
  db?: DatabaseSync;
  env?: Entorno;
  descargar?: typeof descargarFirmware;
  lote?: OpcionesLote;
}

/** Baja el firmware si hace falta y empieza a actualizar todas las cajas atrasadas. No espera a que terminen. */
export async function actualizarTodas(o: OpcionesDeTodas = {}): Promise<InicioDeTodas> {
  const db = o.db ?? dbCompartida();
  const env = o.env ?? process.env;
  const yaEnMarcha = despliegueEnMarcha();
  if (yaEnMarcha) return { tipo: "lote", lote: yaEnMarcha.id, fin: null };
  const antes = firmwareParaTodas(db, env);
  if (antes?.descargar) {
    const r = await (o.descargar ?? descargarFirmware)(antes.version, { env });
    if (!r.ok) return { tipo: "nada", mensaje: `No se ha actualizado ninguna caja. ${r.mensaje}`, error: true };
  }
  // Otra vez, después de bajarlo: puede haber cambiado algo mientras tanto.
  const ahora = firmwareParaTodas(db, env);
  if (!ahora) return { tipo: "nada", mensaje: "No hay ninguna caja que actualizar.", error: false };
  if (ahora.cajas.some((e) => !e.tiene_clave_ota)) return { tipo: "claves", cajas: ahora.cajas.map((e) => e.id) };
  const lanzado = lanzarLote({ accion: "firmware" }, ahora.cajas, o.lote);
  if (lanzado) return { tipo: "lote", lote: lanzado.lote.id, fin: lanzado.fin };
  // Otra pulsación se ha adelantado durante la descarga.
  const otro = despliegueEnMarcha();
  return otro ? { tipo: "lote", lote: otro.id, fin: null } : { tipo: "nada", mensaje: "No se ha podido empezar: vuelve a intentarlo.", error: true };
}
