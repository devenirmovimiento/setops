"use server";

// Acciones de «Lo último» del panel de inicio (src/lib/lo-ultimo-visto.ts): marcar una
// entrada (o un grupo de repetidas), o todas las que se veían, como vistas. Son formularios: funcionan sin JavaScript.

import { revalidatePath } from "next/cache";
import { leerCursor } from "@/lib/centro-actividad";
import { LO_ULTIMO_LECTURA, leerMarcaEntrada, marcarTodoVisto, marcarVista } from "@/lib/lo-ultimo-visto";
import { exigirSesion } from "@/lib/sesion-servidor";

/** «Marcar como visto»: una `entrada` (`textoCursor`) por cada una de las que junta la fila. */
export async function marcarEntradaVista(datos: FormData): Promise<void> {
  await exigirSesion();
  const marcas = datos
    .getAll("entrada")
    .slice(0, LO_ULTIMO_LECTURA)
    .map(leerCursor)
    .filter((m) => m !== null);
  if (marcas.length === 0) return;
  marcarVista(marcas);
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
