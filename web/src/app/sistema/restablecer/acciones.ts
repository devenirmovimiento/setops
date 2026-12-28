"use server";

// Acciones de «Restablecer la instalación» (src/app/sistema/restablecer/page.tsx). Piden sesión.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { borrarCopiaRestablecer, restablecer } from "@/lib/restablecer";
import { exigirSesion } from "@/lib/sesion-servidor";
import { PALABRA_RESTABLECER } from "./palabra";

const RUTA = "/sistema/restablecer";

/** Borra lo elegido, solo con la palabra escrita. */
export async function restablecerInstalacion(datos: FormData): Promise<void> {
  await exigirSesion();
  const partes = datos.getAll("partes").filter((p): p is string => typeof p === "string");
  const volver = new URLSearchParams([["paso", "confirmar"], ...partes.map((p) => ["partes", p])]);
  if (String(datos.get("palabra") ?? "").trim().toUpperCase() !== PALABRA_RESTABLECER) {
    volver.set("error", "palabra");
    redirect(`${RUTA}?${volver}#confirmar`);
  }
  let hecho: string;
  try {
    const r = restablecer(partes, { copia: datos.get("copia") === "si" });
    console.info(`[setops] Instalación restablecida: ${r.partes.map((p) => p.id).join(", ")}${r.copia ? `; copia en ${r.copia}` : "; sin copia"}`);
    hecho = r.copia ? "copia" : "sin-copia";
  } catch (e) {
    console.error(`[setops] No se ha podido restablecer la instalación: ${(e as Error).message}`);
    volver.set("error", "fallo");
    redirect(`${RUTA}?${volver}#confirmar`);
  }
  revalidatePath("/", "layout");
  redirect(`${RUTA}?hecho=${hecho}`);
}

export async function borrarCopiaPrevia(datos: FormData): Promise<void> {
  await exigirSesion();
  const nombre = datos.get("nombre");
  if (typeof nombre === "string" && borrarCopiaRestablecer(nombre)) await ponerAviso({ texto: "Copia borrada." });
  revalidatePath(RUTA);
}
