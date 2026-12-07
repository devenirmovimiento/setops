"use server";

// Acciones de «Lo último» del panel de inicio (src/lib/lo-ultimo-visto.ts): marcar una
// entrada, o todas las que se veían, como vistas. Son formularios: funcionan sin JavaScript.

import { revalidatePath } from "next/cache";
import { leerMarcaEntrada, marcarTodoVisto, marcarVista } from "@/lib/lo-ultimo-visto";
import { exigirSesion } from "@/lib/sesion-servidor";

/** «Marcar como visto» una entrada (`ts` y `clave`). */
export async function marcarEntradaVista(datos: FormData): Promise<void> {
  await exigirSesion();
  const marca = leerMarcaEntrada(datos.get("ts"), datos.get("clave"));
  if (!marca) return;
  marcarVista(marca);
  revalidatePath("/");
}

/** «Marcar todo como visto»: hasta la entrada más reciente que se veía (`ts` y `clave`). */
export async function marcarLoUltimoVisto(datos: FormData): Promise<void> {
  await exigirSesion();
  const marca = leerMarcaEntrada(datos.get("ts"), datos.get("clave"));
  if (!marca) return;
  marcarTodoVisto(marca);
  revalidatePath("/");
}
