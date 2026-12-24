"use server";

// Acciones de las zonas (src/lib/zonas.ts; web/README.md, «Zonas»): crear, renombrar, ordenar
// y borrar zonas y poner la de cada caja, en «Sistema › Estaciones», y la de una sola caja en
// su «Configuración». Todas piden sesión y en la demo no escriben nada. Filtrar por zona no es
// una acción: es un enlace (`?zona=<id>`).

import { revalidatePath } from "next/cache";
import { ponerAviso } from "@/lib/aviso-servidor";
import { buscarEstacion } from "@/lib/estaciones";
import { exigirSesion } from "@/lib/sesion-servidor";
import { borrarZona, buscarZona, crearZona, ErrorZona, moverZona, ponerZonaDeEstacion, renombrarZona } from "@/lib/zonas";

/** Un id (de zona o de estación) de un formulario, o `null`. */
function idDe(datos: FormData, campo: string): number | null {
  const v = String(datos.get(campo) ?? "");
  return /^\d{1,12}$/.test(v) ? Number(v) : null;
}

/** La zona elegida en un `<select>`: su id, `null` para «Sin zona» o `undefined` si no vale. */
function zonaElegida(valor: FormDataEntryValue | null): number | null | undefined {
  const v = String(valor ?? "").trim();
  if (v === "" || v === "0") return null;
  return /^\d{1,12}$/.test(v) ? Number(v) : undefined;
}

/** Las zonas agrupan las cajas en la barra y en las listas de casi todas las páginas. */
function revalidarTodo(): void {
  revalidatePath("/", "layout");
}

/** Un error de la zona, como aviso; cualquier otro sigue su camino. */
async function avisarError(e: unknown, que: string): Promise<void> {
  if (e instanceof ErrorZona) {
    await ponerAviso({ texto: e.message, error: true });
    return;
  }
  console.error(`[setops] No se ha podido ${que}: ${(e as Error).message}`);
  await ponerAviso({ texto: `No se ha podido ${que} por un error de la web: vuelve a intentarlo.`, error: true });
}

export async function crearZonaNueva(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const z = crearZona(datos.get("nombre"));
    await ponerAviso({ texto: `Zona «${z.nombre}» creada. Elige abajo qué cajas están en ella.` });
  } catch (e) {
    await avisarError(e, "crear la zona");
  }
  revalidarTodo();
}

export async function renombrarZonaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos, "zona");
    if (id === null) throw new ErrorZona("No se sabe qué zona renombrar.");
    const z = renombrarZona(id, datos.get("nombre"));
    await ponerAviso({ texto: `Zona renombrada: «${z.nombre}».` });
  } catch (e) {
    await avisarError(e, "renombrar la zona");
  }
  revalidarTodo();
}

/** Sube o baja una zona un puesto (`sentido`: `subir` o `bajar`). */
export async function moverZonaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos, "zona");
    const sentido = datos.get("sentido");
    if (id === null || (sentido !== "subir" && sentido !== "bajar")) throw new ErrorZona("No se sabe qué zona mover.");
    moverZona(id, sentido);
  } catch (e) {
    await avisarError(e, "ordenar las zonas");
  }
  revalidarTodo();
}

/** Borra una zona; sus cajas quedan sin zona. */
export async function borrarZonaGuardada(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos, "zona");
    if (id === null) throw new ErrorZona("No se sabe qué zona borrar.");
    const { zona, cajas } = borrarZona(id);
    await ponerAviso({
      texto:
        cajas === 0
          ? `Zona «${zona.nombre}» borrada.`
          : `Zona «${zona.nombre}» borrada: ${cajas === 1 ? "su caja queda" : `sus ${cajas} cajas quedan`} sin zona.`,
    });
  } catch (e) {
    await avisarError(e, "borrar la zona");
  }
  revalidarTodo();
}

/**
 * Pone la zona de varias cajas a la vez: un campo `zona-<id de la estación>` por caja, con el id
 * de la zona o vacío para dejarla sin zona (la tabla de «Sistema › Estaciones»).
 */
export async function asignarZonas(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    let cambiadas = 0;
    for (const [campo, valor] of datos.entries()) {
      const m = /^zona-(\d{1,12})$/.exec(campo);
      if (!m) continue;
      const zona = zonaElegida(valor);
      if (zona === undefined) throw new ErrorZona("No se reconoce la zona elegida.");
      if (ponerZonaDeEstacion(Number(m[1]), zona)) cambiadas++;
    }
    await ponerAviso({
      texto: cambiadas === 0 ? "Las cajas ya estaban en esas zonas." : cambiadas === 1 ? "1 caja cambiada de zona." : `${cambiadas} cajas cambiadas de zona.`,
    });
  } catch (e) {
    await avisarError(e, "guardar las zonas de las cajas");
  }
  revalidarTodo();
}

/** Pone la zona de una caja (`estacion_id`, `zona`), desde su «Configuración». */
export async function cambiarZonaDeEstacion(datos: FormData): Promise<void> {
  await exigirSesion();
  try {
    const id = idDe(datos, "estacion_id");
    const zona = zonaElegida(datos.get("zona"));
    if (id === null) throw new ErrorZona("Esa estación ya no está dada de alta.");
    if (zona === undefined) throw new ErrorZona("No se reconoce la zona elegida.");
    ponerZonaDeEstacion(id, zona);
    const nombre = buscarEstacion(id)?.nombre ?? "La caja";
    await ponerAviso({ texto: zona === null ? `«${nombre}» queda sin zona.` : `«${nombre}» está ahora en «${buscarZona(zona)?.nombre ?? "su zona"}».` });
  } catch (e) {
    await avisarError(e, "cambiar la zona de la caja");
  }
  revalidarTodo();
}
