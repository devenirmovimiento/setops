"use server";

// «Crear receta de este cultivo» (src/lib/receta-de-cultivo.ts): guarda la receta y sus perfiles
// propios con lo elegido en la página. La propuesta se vuelve a calcular aquí: del formulario
// solo se leen las elecciones.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ponerAviso } from "@/lib/aviso-servidor";
import { ahoraSegundos, buscarCultivo } from "@/lib/cultivos";
import { crearRecetaDeCultivo, leerElecciones, parametrosDeElecciones, rutaRecetaDeCultivo } from "@/lib/receta-de-cultivo";
import { RecetaInvalida, anclaReceta } from "@/lib/recetas";
import { exigirSesion } from "@/lib/sesion-servidor";

export async function guardar(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = String(datos.get("cultivo") ?? "");
  const cultivo = /^\d+$/.test(id) ? buscarCultivo(Number(id)) : null;
  if (!cultivo) {
    await ponerAviso({ texto: "Ese cultivo ya no existe.", error: true });
    redirect("/cultivos");
  }
  const elecciones = leerElecciones((clave) => {
    const v = datos.get(clave);
    return typeof v === "string" ? v : null;
  });
  let destino: string;
  try {
    const { receta, perfiles } = crearRecetaDeCultivo(cultivo, elecciones, ahoraSegundos());
    await ponerAviso({
      texto: `Receta «${receta.nombre}» guardada, con ${perfiles.length === 1 ? "un perfil propio nuevo" : `${perfiles.length} perfiles propios nuevos`}.`,
    });
    destino = `/recetas#${anclaReceta(receta.id)}`;
  } catch (e) {
    if (!(e instanceof RecetaInvalida)) throw e;
    await ponerAviso({ texto: `No se ha guardado nada. ${e.message}`.slice(0, 200), error: true });
    destino = `${rutaRecetaDeCultivo(cultivo.id)}?${new URLSearchParams({ ...parametrosDeElecciones(elecciones), paso: "diferencias" })}`;
  }
  revalidatePath("/recetas");
  revalidatePath("/perfiles");
  revalidatePath("/cultivos");
  revalidatePath("/flujo");
  redirect(destino);
}
