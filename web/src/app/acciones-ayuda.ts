"use server";

// Acciones de la ayuda: descartar los primeros pasos de la portada y dar por vistas las
// novedades de una actualización. Son formularios: funcionan sin JavaScript.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { leerNovedades, marcarNovedadesVistas } from "@/lib/novedades";
import { descartarPrimerosPasos } from "@/lib/primeros-pasos";
import { exigirSesion } from "@/lib/sesion-servidor";

/** «Descartar» (`pasos=descartar`) o «Volver a enseñar» (`pasos=ensenar`) los primeros pasos. */
export async function cambiarPrimerosPasos(datos: FormData): Promise<void> {
  await exigirSesion();
  const valor = datos.get("pasos");
  if (valor !== "descartar" && valor !== "ensenar") return;
  descartarPrimerosPasos(valor === "descartar");
  revalidatePath("/");
  revalidatePath("/referencia/ayuda");
}

/** Cierra el aviso de novedades; con `ir=1`, además lleva a ellas. */
export async function cerrarAvisoNovedades(datos: FormData): Promise<void> {
  await exigirSesion();
  marcarNovedadesVistas(leerNovedades().huella);
  revalidatePath("/", "layout");
  if (datos.get("ir") === "1") redirect("/referencia/novedades");
}
