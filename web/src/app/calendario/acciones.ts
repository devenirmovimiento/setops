"use server";

// Acciones del calendario: cambiar una tarea de día. Arrastrándola (`moverTareaA`, que
// devuelve el resultado para el aviso) o con «Mover a» en su panel (`moverDesdePanel`, un
// formulario que funciona sin JavaScript y vuelve al calendario en el día nuevo). Los
// cambios de fase no se mueven aquí: se reprograman desde su cultivo.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { leerDia, textoDia } from "@/lib/calendario";
import { exigirSesion } from "@/lib/sesion-servidor";
import { moverTarea } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

export interface ResultadoMover {
  ok: boolean;
  mensaje: string;
}

function mover(id: number, fecha: string): ResultadoMover {
  const zona = zonaHoraria();
  if (!Number.isInteger(id) || id < 1) return { ok: false, mensaje: "Esa tarea no existe." };
  const dia = leerDia(fecha, zona);
  if (dia === null) return { ok: false, mensaje: "La fecha no es válida." };
  const tarea = moverTarea(id, dia, zona);
  if (!tarea) return { ok: false, mensaje: "Esa tarea ya no está pendiente: no se puede mover." };
  revalidatePath("/", "layout");
  return { ok: true, mensaje: `«${tarea.titulo}» pasa al ${textoDia(tarea.vence!, zona)}.` };
}

/** Cambia de día una tarea pendiente (`fecha` en `AAAA-MM-DD`). */
export async function moverTareaA(id: number, fecha: string): Promise<ResultadoMover> {
  await exigirSesion();
  return mover(id, fecha);
}

/** La ruta del calendario a la que volver: solo `/calendario`, con `fecha` cambiada si se da. */
function rutaDeVuelta(volver: string, fecha: string | null): string {
  let url: URL;
  try {
    url = new URL(volver, "http://x");
  } catch {
    return "/calendario";
  }
  if (url.pathname !== "/calendario" || url.origin !== "http://x") return "/calendario";
  if (fecha) url.searchParams.set("fecha", fecha);
  return `${url.pathname}?${url.searchParams.toString()}`;
}

/** «Mover a» del panel de una tarea: la cambia y vuelve al calendario en su día nuevo, con el panel abierto. */
export async function moverDesdePanel(datos: FormData): Promise<void> {
  await exigirSesion();
  const v = (campo: string) => {
    const x = datos.get(campo);
    return typeof x === "string" ? x : "";
  };
  const fecha = v("fecha");
  const r = mover(Number(v("id")), fecha);
  redirect(rutaDeVuelta(v("volver"), r.ok ? fecha : null));
}
