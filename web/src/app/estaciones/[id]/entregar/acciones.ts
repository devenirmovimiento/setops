"use server";

// Acciones de «Preparar para entregar» (`/estaciones/<id>/entregar`, src/lib/entrega.ts). Son
// formularios normales que vuelven a la página con un aviso (`ponerAviso`): funcionan igual
// sin JavaScript. Solo usan la API que ya existe: OTA, `PUT /api/servicio` y `PUT /api/manual`.
// La contraseña de actualización de la placa no se lee ni se cambia desde aquí: la que se
// escribe para actualizar o para el modo manual viaja a la placa y no se guarda.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type CambioManual } from "@/lib/api-estacion/tipos";
import { ponerAviso } from "@/lib/aviso-servidor";
import { cacheAjustes } from "@/lib/ajustes-en-cache";
import { marcarClaveRevisada, salidasEnManual } from "@/lib/entrega";
import { avisoIncompatible, buscarEstacion, claveOtaDe, clienteDe, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { anotarManual, anotarServicio } from "@/lib/eventos";
import { actualizarAlDisponible, reinstalarDisponible } from "@/lib/firmware-disponible";
import { TIMEOUT_PETICION_MS, recolector } from "@/lib/recolector";
import { exigirSesion } from "@/lib/sesion-servidor";

function estacionDe(datos: FormData): Estacion | null {
  const id = Number(datos.get("estacion_id"));
  return Number.isInteger(id) && id > 0 ? buscarEstacion(id) : null;
}

/** Vuelve a la página de la entrega, al paso tocado, con el aviso del resultado. */
async function volver(estacion: Estacion | null, paso: string, texto: string, ok: boolean): Promise<never> {
  await ponerAviso({ texto, error: !ok });
  if (!estacion) redirect("/");
  revalidatePath("/estaciones/[id]", "page");
  revalidatePath(`/estaciones/${estacion.id}/entregar`);
  redirect(`/estaciones/${estacion.id}/entregar#paso-${paso}`);
}

/**
 * Las dos pasadas del firmware publicado: `orden=actualizar` lo instala (la primera) y
 * `orden=reinstalar` lo vuelve a mandar con la misma versión, para la otra partición. Con la
 * contraseña escrita o, sin ella, la que la web tenga guardada.
 */
export async function pasadaFirmware(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacion = estacionDe(datos);
  if (!estacion) return volver(null, "firmware", "Esa estación ya no está dada de alta.", false);
  const orden = datos.get("orden");
  const clave = String(datos.get("clave") ?? "").trim() || null;
  let ok = false;
  let mensaje: string;
  try {
    const opciones = { recolector: recolector() };
    const resultado =
      orden === "reinstalar"
        ? await reinstalarDisponible(estacion, clave, opciones)
        : orden === "actualizar"
          ? await actualizarAlDisponible(estacion, clave, opciones)
          : { ok: false, enviado: false, mensaje: "No se ha enviado nada: la petición no vale." };
    if (resultado.enviado) {
      cacheAjustes().olvidar(estacion.id);
      const alDia = buscarEstacion(estacion.id);
      if (alDia) await recolector().sondearEstacion(alDia).catch(() => {});
    }
    ok = resultado.ok;
    mensaje = resultado.mensaje;
  } catch (e) {
    // Sin el FormData en el registro: lleva la contraseña.
    console.error(`[setops] Fallo al preparar el firmware de ${estacion.nombre}: ${(e as Error).message}`);
    mensaje = "No se ha podido actualizar el firmware por un error de la web.";
  }
  return volver(estacion, "firmware", mensaje, ok);
}

/** Quita «Fuera de servicio» (`PUT /api/servicio`). */
export async function reactivarServicio(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacion = estacionDe(datos);
  if (!estacion) return volver(null, "servicio", "Esa estación ya no está dada de alta.", false);
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return volver(estacion, "servicio", `No se ha cambiado nada: ${incompatible}.`, false);
  if (!tieneCapacidad(estacion, CAPACIDADES.fuera_de_servicio)) {
    return volver(estacion, "servicio", "El firmware de esta estación no se puede poner fuera de servicio: ya regula.", true);
  }
  let ok = false;
  let mensaje: string;
  try {
    const servicio = await clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).cambiarServicio(false);
    try {
      anotarServicio(estacion.id, servicio.fuera_de_servicio, "web");
    } catch (e) {
      console.error(`[setops] No se ha podido anotar el cambio de servicio: ${(e as Error).message}`);
    }
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    ok = !servicio.fuera_de_servicio;
    mensaje = ok ? `«${estacion.nombre}» vuelve a estar en servicio: regula con sus consignas.` : "La caja sigue fuera de servicio.";
  } catch (e) {
    if (!(e instanceof ErrorEstacion)) console.error(e);
    mensaje =
      e instanceof ErrorEstacion
        ? `No se ha podido reactivar: ${e.message.replace(/\.$/, "")}. La caja sigue fuera de servicio.`
        : "No se ha cambiado nada por un error de la web.";
  }
  return volver(estacion, "servicio", mensaje, ok);
}

/**
 * Devuelve a `auto` las salidas que estén en manual (`PUT /api/manual`), con la contraseña de
 * actualización escrita o la guardada (la pide la placa para el modo manual).
 */
export async function volverAAutomatico(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacion = estacionDe(datos);
  if (!estacion) return volver(null, "automatico", "Esa estación ya no está dada de alta.", false);
  const nada = "No se ha cambiado nada";
  const incompatible = avisoIncompatible(estacion);
  if (incompatible) return volver(estacion, "automatico", `${nada}: ${incompatible}.`, false);
  if (!tieneCapacidad(estacion, CAPACIDADES.manual)) {
    return volver(estacion, "automatico", "El firmware de esta estación no tiene modo manual: todas sus salidas van en automático.", true);
  }
  const clave = String(datos.get("clave") ?? "") || claveOtaDe(estacion.id);
  if (!clave) {
    return volver(estacion, "automatico", `${nada}: escribe la contraseña de actualización de la estación (o reiníciala: el modo manual no sobrevive a un reinicio).`, false);
  }
  let ok = false;
  let mensaje: string;
  try {
    const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
    const enManual = salidasEnManual({ manual: await cliente.manual() });
    if (enManual.length === 0) {
      ok = true;
      mensaje = "Ya estaban todas las salidas en automático.";
    } else {
      const cambio: CambioManual = Object.fromEntries(enManual.map((id) => [id, "auto"]));
      const modos = await cliente.cambiarManual(cambio, clave);
      for (const id of enManual) {
        try {
          anotarManual(estacion.id, id, modos[id], "web");
        } catch (e) {
          console.error(`[setops] No se ha podido anotar el cambio de modo manual: ${(e as Error).message}`);
        }
      }
      await recolector().sondearDeNuevo(estacion).catch(() => {});
      ok = salidasEnManual({ manual: modos }).length === 0;
      mensaje = ok ? "Todas las salidas vuelven a ir en automático." : "Alguna salida sigue en manual: vuelve a comprobar.";
    }
  } catch (e) {
    if (!(e instanceof ErrorEstacion)) console.error(e);
    // El mensaje viene de la estación o del cliente: nunca lleva la contraseña.
    mensaje = e instanceof ErrorEstacion ? `${nada}: ${e.message.replace(/\.$/, "")}.` : `${nada} por un error de la web.`;
  }
  return volver(estacion, "automatico", mensaje, ok);
}

/** Marca (`revisada=si`) o desmarca la contraseña de actualización como cambiada o quitada en el portal. */
export async function marcarClave(datos: FormData): Promise<void> {
  await exigirSesion();
  const estacion = estacionDe(datos);
  if (!estacion) return volver(null, "clave", "Esa estación ya no está dada de alta.", false);
  const revisada = datos.get("revisada") === "si";
  marcarClaveRevisada(estacion.id, revisada);
  return volver(
    estacion,
    "clave",
    revisada ? "Apuntado: la contraseña de actualización está cambiada o quitada." : "Desmarcado: la contraseña queda por revisar.",
    true,
  );
}
