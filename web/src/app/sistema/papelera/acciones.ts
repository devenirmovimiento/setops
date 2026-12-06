"use server";

// Acciones de la papelera (src/lib/papelera.ts): recuperar algo (desde la papelera o con el
// «Deshacer» del aviso que sale al borrarlo), borrarlo del todo y cerrar el aviso.

import { revalidatePath } from "next/cache";
import { ponerAviso, quitarAviso } from "@/lib/aviso-servidor";
import { TEXTOS_AVISO } from "@/lib/aviso-temporal";
import { PapeleraInvalida, borrarDelTodo, esTipoPapelera, recuperar as recuperarDeLaPapelera } from "@/lib/papelera";
import { exigirSesion } from "@/lib/sesion-servidor";

function leer(datos: FormData) {
  const tipo = datos.get("tipo");
  const id = datos.get("id");
  if (!esTipoPapelera(tipo) || typeof id !== "string" || !/^\d+$/.test(id)) return null;
  return { tipo, id: Number(id) };
}

/** Saca algo de la papelera y lo deja como estaba. Lo usan «Recuperar» y «Deshacer». */
export async function recuperar(datos: FormData): Promise<void> {
  await exigirSesion();
  const pedido = leer(datos);
  if (!pedido) return;
  try {
    const hecho = recuperarDeLaPapelera(pedido.tipo, pedido.id);
    await ponerAviso(
      hecho
        ? { texto: TEXTOS_AVISO[pedido.tipo].recuperado }
        : { texto: "Eso ya no está en la papelera.", error: true },
    );
  } catch (e) {
    if (!(e instanceof PapeleraInvalida)) throw e;
    await ponerAviso({ texto: `No se ha recuperado. ${e.message}`, error: true });
  }
  // Vuelve a contar en las listas, los totales y las gráficas de su cultivo y de su caja.
  revalidatePath("/", "layout");
}

/** «Deshacer» del aviso que sale al borrar: lo mismo que recuperar desde la papelera. */
export async function deshacer(datos: FormData): Promise<void> {
  await recuperar(datos);
}

/** Borra de verdad algo de la papelera (una anotación, con sus fotos). No se puede deshacer. */
export async function borrarDefinitivamente(datos: FormData): Promise<void> {
  await exigirSesion();
  const pedido = leer(datos);
  if (!pedido) return;
  if (borrarDelTodo(pedido.tipo, pedido.id)) await ponerAviso({ texto: "Borrado del todo." });
  revalidatePath("/sistema", "layout");
}

/** Quita el aviso temporal antes de que se vaya solo. */
export async function cerrarAviso(): Promise<void> {
  await exigirSesion();
  await quitarAviso();
}
