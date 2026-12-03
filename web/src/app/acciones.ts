"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirSesion } from "@/lib/sesion-servidor";
import { motorAlertas } from "@/lib/alertas";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { DireccionInvalida } from "@/lib/api-estacion/direccion";
import { buscarEnLaRed } from "@/lib/descubrimiento";
import { CONFIRMACION_QUITAR, buscarEstacion, darDeAltaPorDireccion, eliminarEstacion } from "@/lib/estaciones";

export interface EstadoFormulario {
  ok: boolean;
  mensaje: string;
}

export async function darDeAlta(_previo: EstadoFormulario | null, datos: FormData): Promise<EstadoFormulario> {
  await exigirSesion();
  const direccion = String(datos.get("direccion") ?? "");
  try {
    const { estacion, nueva } = await darDeAltaPorDireccion(direccion, "manual");
    revalidatePath("/");
    return {
      ok: true,
      mensaje: nueva
        ? `Estación «${estacion.nombre}» dada de alta.`
        : `«${estacion.nombre}» ya estaba dada de alta; se ha actualizado su dirección.`,
    };
  } catch (e) {
    if (e instanceof DireccionInvalida || e instanceof ErrorEstacion) return { ok: false, mensaje: e.message };
    console.error(e);
    return { ok: false, mensaje: "No se pudo dar de alta la estación." };
  }
}

export async function buscar(): Promise<EstadoFormulario> {
  await exigirSesion();
  try {
    const resultados = await buscarEnLaRed(3000);
    revalidatePath("/");
    if (resultados.length === 0) {
      return { ok: true, mensaje: "No se ha encontrado ninguna estación que se anuncie por mDNS." };
    }
    const partes = resultados.map((r) =>
      r.ok
        ? `${r.nombre} (${r.direccion})${r.nueva ? ": nueva" : ": ya estaba"}`
        : `${r.nombre} (${r.direccion}): no responde, ${r.error}`,
    );
    return { ok: resultados.every((r) => r.ok), mensaje: `Encontradas: ${partes.join("; ")}.` };
  } catch (e) {
    return { ok: false, mensaje: (e as Error).message };
  }
}

/** Manda una notificación de prueba por cada canal de alertas configurado. */
export async function probarNotificacion(): Promise<EstadoFormulario> {
  await exigirSesion();
  const resultados = await motorAlertas().probar();
  if (resultados.length === 0) {
    return { ok: false, mensaje: "No hay ningún canal de notificación configurado." };
  }
  const partes = resultados.map((r) => (r.ok ? `${r.canal}: enviada` : `${r.canal}: ha fallado, ${r.error}`));
  return { ok: resultados.every((r) => r.ok), mensaje: `Notificación de prueba: ${partes.join("; ")}.` };
}

/**
 * Quita una estación con todo su histórico (lecturas, horas, eventos, alertas y cultivos
 * caen con ella por ON DELETE CASCADE). Solo actúa si el formulario trae el campo
 * `confirmar`, que pone la página `/estaciones/<id>/quitar` tras explicar lo que se borra:
 * sin él no hace nada. Tras borrar vuelve a la portada.
 */
export async function eliminar(datos: FormData): Promise<void> {
  await exigirSesion();
  if (datos.get("confirmar") !== CONFIRMACION_QUITAR) return;
  const id = Number(datos.get("id"));
  const estacion = Number.isInteger(id) ? buscarEstacion(id) : null;
  if (estacion && eliminarEstacion(id)) {
    // Sus eventos se borran con ella (ON DELETE CASCADE): la baja queda en el registro del servidor.
    console.info(`[setops] Estación «${estacion.nombre}» (${estacion.mac}) quitada, con su histórico y sus eventos.`);
  }
  revalidatePath("/");
  redirect("/");
}
