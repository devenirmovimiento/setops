// La vista que usa este navegador (cookie `setops_vista_activa`, src/lib/vistas-claves.ts) y
// lo que oculta, leídos una sola vez por petición (`cache()` de React): cada página llama a
// `await cargarVista()` al empezar y las secciones lo leen después sin consultar nada
// (src/lib/vistas-estado.ts). Solo en el servidor: usa las cookies y las cabeceras de Next.

import { cookies, headers } from "next/headers";
import { cache } from "react";
import { ambitoDeRuta, CABECERA_URL, COOKIE_VISTA, editandoEn, plegaExplicaciones } from "./vistas-claves";
import { fijarEstadoVista, ESTADO_NEUTRO, type EstadoVista } from "./vistas-estado";
import { listarVistas, ocultosDe, resolverVista } from "./vistas";

/** La ruta y la búsqueda de la página, sin los parámetros internos de Next (`_rsc`). */
export function urlDePagina(cabecera: string | null | undefined): string {
  const [ruta, busqueda = ""] = (cabecera || "/").split("?");
  const p = new URLSearchParams(busqueda);
  p.delete("_rsc");
  const q = p.toString();
  return `${ruta || "/"}${q ? `?${q}` : ""}`;
}

/**
 * Lee la vista de esta petición, sin dejarla para las secciones (lo que usa el layout para la
 * barra: así una página que no llama a `cargarVista` se pinta siempre igual, entera, y no según
 * quién acabe antes). Si algo falla (fuera de Next, en un test sin cabeceras), el estado
 * neutro: todo visible.
 */
export const leerVista = cache(async (): Promise<EstadoVista> => {
  let estado: EstadoVista;
  try {
    const [almacen, cabeceras] = await Promise.all([cookies(), headers()]);
    const url = urlDePagina(cabeceras.get(CABECERA_URL));
    const vista = resolverVista(almacen.get(COOKIE_VISTA)?.value);
    estado = {
      cargado: true,
      vista,
      vistas: listarVistas(),
      ocultos: ocultosDe(vista),
      editando: editandoEn(url.split("?")[1] ?? ""),
      editable: vista.tipo !== "todo",
      plegarExplicaciones: plegaExplicaciones(vista),
      ambito: ambitoDeRuta(url),
      url,
    };
  } catch {
    estado = ESTADO_NEUTRO;
  }
  return estado;
});

/**
 * Carga la vista de esta petición y la deja para las secciones, las pestañas y «Editar vista»
 * de la página. Toda página con `CabeceraSeccion` la llama al empezar
 * (tests/vistas.test.ts lo comprueba).
 */
export async function cargarVista(): Promise<EstadoVista> {
  const estado = await leerVista();
  fijarEstadoVista(estado);
  return estado;
}
