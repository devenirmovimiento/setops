"use server";

// Acciones de la trazabilidad: la dirección base de los QR de las etiquetas (/sistema#etiquetas)
// y las tareas de revisar los hermanos de un cultivo contaminado (página del cultivo).

import { revalidatePath } from "next/cache";
import { DireccionInvalida, guardarDireccionQr } from "@/lib/etiquetas";
import { crearTareasHermanos } from "@/lib/genealogia";
import { exigirSesion } from "@/lib/sesion-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";

export interface EstadoEtiquetas {
  ok: boolean;
  mensaje: string;
  /** Cambia en cada respuesta. */
  marca: number;
}

const respuesta = (ok: boolean, mensaje: string): EstadoEtiquetas => ({ ok, mensaje, marca: Date.now() });

/** Guarda la dirección con la que los QR abren la web; vacía, la de cada petición. */
export async function guardarDireccionEtiquetas(_previo: EstadoEtiquetas | null, datos: FormData): Promise<EstadoEtiquetas> {
  await exigirSesion();
  let guardada: string | null;
  try {
    guardada = guardarDireccionQr(String(datos.get("direccion") ?? ""));
  } catch (e) {
    if (e instanceof DireccionInvalida) return respuesta(false, `No se ha guardado: ${e.message}`);
    console.error(`[setops] No se ha podido guardar la dirección de las etiquetas: ${(e as Error).message}`);
    return respuesta(false, "No se ha guardado nada por un error de la web.");
  }
  revalidatePath("/sistema");
  revalidatePath("/cultivos", "layout");
  revalidatePath("/estaciones/[id]/etiqueta", "page");
  return respuesta(
    true,
    guardada === null
      ? "Guardado: los QR llevan la dirección con la que se abra la página de la etiqueta."
      : `Guardado: los QR llevan ${guardada}.`,
  );
}

/** Crea a los hermanos en curso de un cultivo contaminado la tarea de revisarlos. */
export async function revisarHermanos(_previo: EstadoEtiquetas | null, datos: FormData): Promise<EstadoEtiquetas> {
  await exigirSesion();
  const id = Number(datos.get("cultivo"));
  if (!Number.isInteger(id) || id <= 0) return respuesta(false, "Falta el cultivo.");
  try {
    const { creadas, yaTenian } = crearTareasHermanos(id, zonaHoraria());
    revalidatePath("/cultivos", "layout");
    revalidatePath("/tareas");
    if (creadas === 0 && yaTenian === 0) return respuesta(false, "No queda ningún cultivo hermano en curso que revisar.");
    const partes = [
      creadas > 0 ? `${creadas} ${creadas === 1 ? "tarea creada" : "tareas creadas"} para hoy` : "",
      yaTenian > 0 ? `${yaTenian} ya la ${yaTenian === 1 ? "tenía" : "tenían"} pendiente` : "",
    ].filter(Boolean);
    return respuesta(true, `${partes.join("; ")}.`.replace(/^./, (c) => c.toLocaleUpperCase("es")));
  } catch (e) {
    console.error(`[setops] No se han podido crear las tareas de los hermanos: ${(e as Error).message}`);
    return respuesta(false, "No se ha creado ninguna tarea por un error de la web.");
  }
}
