"use server";

// Acciones de las gráficas guardadas (src/lib/graficas-guardadas.ts; web/README.md, «Explorador
// de gráficas»): guardar lo que se ve con un nombre, renombrar y borrar. Todas piden sesión y en
// la demo no escriben nada (src/proxy.ts ya rechaza el POST). Abrir una es un enlace normal.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { ErrorGraficaGuardada, borrarGrafica, guardarGrafica, renombrarGrafica } from "@/lib/graficas-guardadas";
import { exigirSesion } from "@/lib/sesion-servidor";

/** El id de un formulario, o `null`. */
function idDe(datos: FormData): number | null {
  const v = String(datos.get("grafica") ?? "");
  return /^\d{1,12}$/.test(v) ? Number(v) : null;
}

/** La fila de la cabecera sale en /graficas y la paleta de Ctrl+K busca en ellas. */
function revalidar(): void {
  revalidatePath("/graficas");
}

/** Un error de la gráfica guardada, como aviso; cualquier otro también, pero sin detalles. */
async function avisarError(e: unknown, que: string): Promise<void> {
  if (e instanceof ErrorGraficaGuardada) {
    await ponerAviso({ texto: e.message, error: true });
    return;
  }
  console.error(`[setops] No se ha podido ${que}: ${(e as Error).message}`);
  await ponerAviso({ texto: `No se ha podido ${que} por un error de la web: vuelve a intentarlo.`, error: true });
}

/** Guarda lo que se ve (`consulta`, sin acercamiento) con su nombre y lo abre, con el panel cerrado. */
export async function guardarGraficaActual(datos: FormData): Promise<void> {
  await exigirSesion();
  let destino: string;
  try {
    const g = guardarGrafica(datos.get("nombre"), datos.get("consulta"));
    await ponerAviso({ texto: `Gráfica «${g.nombre}» guardada: está en «Guardadas», bajo la cabecera.` });
    destino = g.href;
  } catch (e) {
    await avisarError(e, "guardar la gráfica");
    revalidar();
    return;
  }
  revalidar();
  redirect(destino);
}

export async function renombrarGraficaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos);
    if (id === null) throw new ErrorGraficaGuardada("No se sabe qué gráfica renombrar.");
    const g = renombrarGrafica(id, datos.get("nombre"));
    await ponerAviso({ texto: `Gráfica renombrada: «${g.nombre}».` });
  } catch (e) {
    await avisarError(e, "renombrar la gráfica");
  }
  revalidar();
}

/** Borra una gráfica guardada (con el modal de confirmación: no va a la papelera). */
export async function borrarGraficaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos);
    if (id === null) throw new ErrorGraficaGuardada("No se sabe qué gráfica borrar.");
    const g = borrarGrafica(id);
    await ponerAviso({ texto: `Gráfica «${g.nombre}» borrada.` });
  } catch (e) {
    await avisarError(e, "borrar la gráfica");
  }
  revalidar();
}
