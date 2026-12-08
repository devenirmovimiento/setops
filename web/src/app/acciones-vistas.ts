"use server";

// Acciones de las vistas (src/lib/vistas.ts; web/README.md, «Vistas»): ocultar y volver a
// enseñar algo en «Editar vista», y crear, renombrar, duplicar, restablecer, borrar y elegir
// cómo salen las explicaciones (abiertas o tras su «?») en
// «Gestionar vistas» (/sistema/vistas). Todas piden sesión y en la demo no escriben nada.
// Cambiar de vista no es una acción: es un GET (/vistas/usar), así que funciona también en la
// demo y sin JavaScript.

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { exigirSesion } from "@/lib/sesion-servidor";
import { COOKIE_VISTA, DURACION_COOKIE_VISTA_S, enlaceEditarVista, leerModoExplicaciones, rutaDeVuelta } from "@/lib/vistas-claves";
import {
  alternarOculto,
  borrarVista,
  buscarVista,
  crearVista,
  ErrorVista,
  ponerExplicaciones,
  renombrarVista,
  restablecerVista,
} from "@/lib/vistas";

/** El id de vista de un formulario, o `null`. */
function idDe(datos: FormData, campo = "vista"): number | null {
  const v = String(datos.get(campo) ?? "");
  return /^\d{1,12}$/.test(v) ? Number(v) : null;
}

/** Lo oculto cambia lo que se pinta en todas las páginas y en la barra. */
function revalidarTodo(): void {
  revalidatePath("/", "layout");
}

/** Un error de la vista, como aviso; cualquier otro sigue su camino. */
async function avisarError(e: unknown, que: string): Promise<void> {
  if (e instanceof ErrorVista) {
    await ponerAviso({ texto: e.message, error: true });
    return;
  }
  console.error(`[setops] No se ha podido ${que}: ${(e as Error).message}`);
  await ponerAviso({ texto: `No se ha podido ${que} por un error de la web: vuelve a intentarlo.`, error: true });
}

/** Oculta o vuelve a enseñar una clave en la vista (los botones de «Editar vista»). */
export async function alternarOcultoVista(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = idDe(datos);
  try {
    if (id === null) throw new ErrorVista("No se sabe qué vista editar.");
    alternarOculto(id, String(datos.get("clave") ?? ""));
  } catch (e) {
    await avisarError(e, "cambiar la vista");
  }
  revalidarTodo();
}

/**
 * Crea una vista (con `desde`, a partir de otra: duplicar) y, si se pide (`usar`), este
 * navegador pasa a usarla. Con `volver`, vuelve a esa página en «Editar vista».
 */
export async function crearVistaNueva(datos: FormData): Promise<void> {
  await exigirSesion();
  const volver = datos.get("volver");
  let nueva;
  try {
    nueva = crearVista(datos.get("nombre"), idDe(datos, "desde"));
  } catch (e) {
    await avisarError(e, "crear la vista");
    revalidarTodo();
    return;
  }
  if (datos.get("usar") === "si" || volver) {
    (await cookies()).set(COOKIE_VISTA, String(nueva.id), { path: "/", sameSite: "lax", maxAge: DURACION_COOKIE_VISTA_S, httpOnly: true });
  }
  await ponerAviso({ texto: `Vista «${nueva.nombre}» creada.` });
  revalidarTodo();
  if (typeof volver === "string" && volver) redirect(enlaceEditarVista(rutaDeVuelta(volver), true));
}

export async function renombrarVistaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos);
    if (id === null) throw new ErrorVista("No se sabe qué vista renombrar.");
    const v = renombrarVista(id, datos.get("nombre"));
    await ponerAviso({ texto: `Vista renombrada: «${v.nombre}».` });
  } catch (e) {
    await avisarError(e, "renombrar la vista");
  }
  revalidarTodo();
}

/** Explicaciones de las secciones tras su «?» o abiertas, en una vista (no toca lo que oculta). */
export async function cambiarExplicacionesVista(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos);
    if (id === null) throw new ErrorVista("No se sabe qué vista cambiar.");
    const v = ponerExplicaciones(id, leerModoExplicaciones(datos.get("explicaciones")));
    await ponerAviso({
      texto: v.explicaciones === "plegadas" ? `«${v.nombre}» enseña las explicaciones tras su «?».` : `«${v.nombre}» enseña las explicaciones abiertas.`,
    });
  } catch (e) {
    await avisarError(e, "cambiar las explicaciones de la vista");
  }
  revalidarTodo();
}

/** Vuelve a enseñarlo todo en una vista. */
export async function restablecerVistaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos);
    if (id === null) throw new ErrorVista("No se sabe qué vista restablecer.");
    restablecerVista(id);
    await ponerAviso({ texto: `«${buscarVista(id)?.nombre ?? "La vista"}» vuelve a enseñarlo todo.` });
  } catch (e) {
    await avisarError(e, "restablecer la vista");
  }
  revalidarTodo();
}

/**
 * Borra una vista propia. Si este navegador la usaba, vuelve a «Por defecto» (los demás
 * navegadores que la usaran, también: su cookie ya no lleva a ninguna).
 */
export async function borrarVistaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos);
    if (id === null) throw new ErrorVista("No se sabe qué vista borrar.");
    const v = borrarVista(id);
    const almacen = await cookies();
    if (almacen.get(COOKIE_VISTA)?.value === String(id)) almacen.delete(COOKIE_VISTA);
    await ponerAviso({ texto: `Vista «${v.nombre}» borrada.` });
  } catch (e) {
    await avisarError(e, "borrar la vista");
  }
  revalidarTodo();
}
