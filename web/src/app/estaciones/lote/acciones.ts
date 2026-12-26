"use server";

// Acciones sobre varias cajas a la vez (src/lib/lotes.ts): empezar la que se ha confirmado en
// `/estaciones/lote` y no seguir con las que faltan. Formularios normales que acaban en la página
// del lote: funcionan sin JavaScript. No hay modo manual ni prueba de salidas (AGENTS.md).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { RUTA_LOTE, esAccionLote, hrefLote, leerCajas } from "@/lib/acciones-lote";
import { validarPausa } from "@/lib/api-estacion/pausa";
import { ponerAviso } from "@/lib/aviso-servidor";
import { buscarEstacion } from "@/lib/estaciones";
import { lanzarLote, pararLote, type OrdenLote } from "@/lib/lotes";
import { comprobarClaveOta } from "@/lib/ota";
import { buscarPerfil } from "@/lib/perfiles";
import { exigirSesion } from "@/lib/sesion-servidor";

/** La orden del formulario, o por qué no vale. */
function leerOrden(datos: FormData, ids: readonly number[]): OrdenLote | string {
  const accion = datos.get("accion");
  if (accion === "perfil") {
    const perfil = buscarPerfil(String(datos.get("perfil") ?? ""));
    return perfil ? { accion, perfil } : "Ese perfil ya no existe. No se ha cambiado nada.";
  }
  if (accion === "pausar") {
    const minutos = Number(datos.get("minutos"));
    return validarPausa({ duracion_s: minutos * 60 }).ok ? { accion, minutos } : "Elige cuánto dura la pausa. No se ha pausado nada.";
  }
  if (accion === "reanudar") return { accion };
  if (accion === "firmware") {
    // Cada caja, la suya: una contraseña no se prueba en las demás.
    const claves = new Map<number, { clave: string; recordar: boolean }>();
    for (const id of ids) {
      const clave = String(datos.get(`clave-${id}`) ?? "").trim();
      if (!clave) continue;
      const mala = comprobarClaveOta(clave);
      if (mala) return `«${buscarEstacion(id)?.nombre ?? id}»: ${mala}`;
      claves.set(id, { clave, recordar: datos.get("recordar") === "si" });
    }
    return { accion, claves };
  }
  return "No se sabe qué hacer con esas cajas.";
}

export async function empezarLote(datos: FormData): Promise<void> {
  await exigirSesion();
  const ids = leerCajas(datos.getAll("cajas").map(String));
  const estaciones = ids.flatMap((id) => buscarEstacion(id) ?? []);
  const accion = datos.get("accion");
  const orden = leerOrden(datos, ids);
  if (typeof orden === "string" || estaciones.length === 0) {
    await ponerAviso({ texto: typeof orden === "string" ? orden : "No queda ninguna de esas cajas.", error: true });
    redirect(esAccionLote(accion) ? hrefLote(accion, ids) : "/estaciones");
  }
  const lanzado = lanzarLote(orden, estaciones);
  if (!lanzado) {
    await ponerAviso({ texto: "Ya hay una actualización de varias cajas en marcha: espera a que termine.", error: true });
    redirect("/sistema/firmware");
  }
  // Lo que falle dentro queda en el lote; aquí solo se evita un rechazo sin atender.
  lanzado.fin.catch((e: unknown) => console.error(`[setops] Fallo en un lote: ${(e as Error).message}`));
  redirect(`${RUTA_LOTE}/${lanzado.lote.id}`);
}

export async function noSeguirLote(datos: FormData): Promise<void> {
  await exigirSesion();
  const parado = pararLote(Number(datos.get("lote")));
  await ponerAviso({ texto: parado ? "No se sigue con las cajas que faltaban." : "Ya había terminado." });
  revalidatePath("/estaciones/lote/[lote]", "page");
  revalidatePath("/sistema/firmware");
}
