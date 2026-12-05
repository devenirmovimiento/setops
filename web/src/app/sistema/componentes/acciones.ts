"use server";

import { exigirSesion } from "@/lib/sesion-servidor";

/**
 * Acción de los ejemplos del catálogo que envían un formulario (el botón que pregunta antes
 * de borrar): no hace nada, para que el ejemplo se pueda pulsar sin tocar ningún dato.
 */
export async function accionDeEjemplo(datos: FormData): Promise<void> {
  void datos;
  await exigirSesion();
}
