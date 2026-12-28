"use server";

// Acciones de la pestaña «Versión» de Sistema (src/app/sistema/seccion-version.tsx):
// comprobar ahora si hay versión nueva, cerrar su aviso, bajar el firmware de la release y,
// con actualizador, actualizar la web o volver a la anterior. Todas piden sesión.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ResultadoAccion } from "@/app/componentes/compartidos";
import { RUTA_LOTE, hrefLote } from "@/lib/acciones-lote";
import { pedirActualizacion, pedirVuelta } from "@/lib/actualizacion-web";
import { actualizarTodas, descartarAvisoFirmware } from "@/lib/actualizar-todas";
import { ponerAviso } from "@/lib/aviso-servidor";
import { descargarFirmware } from "@/lib/firmware-release";
import { exigirSesion } from "@/lib/sesion-servidor";
import { busquedaActivada, buscarVersiones, descartarAvisoVersion, leerVersionDisponible } from "@/lib/version-disponible";

export interface ResultadoVersion extends ResultadoAccion {
  /** Versión a la que se va, cuando el actualizador ha aceptado: el navegador espera a verla en /api/salud. */
  version?: string;
}

/** «Comprobar ahora». */
export async function comprobarVersionesAhora(): Promise<ResultadoVersion> {
  await exigirSesion();
  if (!busquedaActivada()) {
    return { ok: false, mensaje: "La comprobación de versiones está apagada (SETOPS_BUSCAR_VERSIONES=no)." };
  }
  const v = await buscarVersiones();
  revalidatePath("/sistema/version");
  revalidatePath("/", "layout");
  if (v.error) return { ok: false, mensaje: `No se ha podido comprobar: ${v.error}` };
  return {
    ok: true,
    mensaje: v.web ? `Comprobado. La última versión publicada de la web es la ${v.web.version}.` : "Comprobado. Todavía no hay ninguna versión de la web publicada.",
  };
}

/** «Ahora no» del aviso de arriba: no vuelve a salir hasta la siguiente versión. */
export async function descartarVersion(datos: FormData): Promise<void> {
  await exigirSesion();
  const version = datos.get("version");
  if (typeof version === "string") descartarAvisoVersion(version);
  revalidatePath("/", "layout");
}

/** «Descargar el firmware X.Y.Z»: el de la última release, a SETOPS_FIRMWARE_DIR. */
export async function descargarFirmwareDeRelease(): Promise<ResultadoVersion> {
  await exigirSesion();
  const firmware = leerVersionDisponible().firmware;
  if (!firmware) return { ok: false, mensaje: "No se sabe de ningún firmware publicado: comprueba antes si hay versiones." };
  const r = await descargarFirmware(firmware.version);
  revalidatePath("/sistema/version");
  return r;
}

/** «Actualizar las N cajas»: baja el firmware si hace falta y empieza el despliegue escalonado en todas las atrasadas. */
export async function actualizarTodasLasCajas(): Promise<void> {
  await exigirSesion();
  const r = await actualizarTodas();
  revalidatePath("/", "layout");
  if (r.tipo === "claves") redirect(hrefLote("firmware", r.cajas));
  if (r.tipo === "lote") {
    r.fin?.catch((e: unknown) => console.error(`[setops] Fallo al actualizar las cajas: ${(e as Error).message}`));
    redirect(`${RUTA_LOTE}/${r.lote}`);
  }
  await ponerAviso({ texto: r.mensaje, error: r.error });
  redirect("/sistema/firmware");
}

/** «Ahora no» del aviso del firmware: no vuelve a salir hasta el siguiente. */
export async function descartarFirmware(datos: FormData): Promise<void> {
  await exigirSesion();
  const version = datos.get("version");
  if (typeof version === "string") descartarAvisoFirmware(version);
  revalidatePath("/", "layout");
}

/** «Actualizar a X.Y.Z», a la versión que dice la última comprobación (no la que diga el formulario). */
export async function actualizarWeb(): Promise<ResultadoVersion> {
  await exigirSesion();
  return pedirActualizacion();
}

/** «Volver a la versión anterior» (con confirmación: restaurar los datos no se deshace). */
export async function volverAVersionAnterior(datos: FormData): Promise<void> {
  await exigirSesion();
  const r = await pedirVuelta(datos.get("restaurar") === "si");
  await ponerAviso({ texto: r.mensaje, error: !r.ok });
  revalidatePath("/sistema/version");
}
