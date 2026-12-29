// La explicación de una página entera (la de su sección de introducción, sin título a la vista):
// en las vistas que pliegan las explicaciones va tras un «?» junto al `h1` y no en una línea
// propia; en las demás, en su sección, como siempre. Se usa en el servidor, después de
// `cargarVista()`.

import type { ReactNode } from "react";
import { visibilidad } from "@/lib/vistas-claves";
import { claveDeSeccion, editandoVista, estadoVista } from "@/lib/vistas-estado";
import { AyudaTermino } from "./ayuda-termino";
import { BotonAyudaBloque, TextoAyudaBloque, type TerminoBloque } from "./ayuda-bloque";

const ID = "ayuda-pagina";

/**
 * Devuelve lo que va en `junto` de `CabeceraSeccion` y en `ayuda` de la `Seccion` `id`.
 * `termino`: el del título de la página, que entra en la misma ayuda para que haya un solo «?».
 */
export function ayudaDePagina({
  titulo,
  ayuda,
  termino,
  id = "intro",
}: {
  titulo: string;
  ayuda: ReactNode;
  termino?: TerminoBloque;
  id?: string;
}): { junto: ReactNode; ayuda: ReactNode } {
  const estado = estadoVista();
  const ve = visibilidad(estado.ocultos, claveDeSeccion(id, undefined, estado));
  const plegada = !editandoVista(estado) && estado.plegarExplicaciones && ve.seccion && ve.explicacion;
  if (!plegada) return { junto: termino ? <AyudaTermino clave={termino.clave} /> : undefined, ayuda };
  return {
    junto: (
      <>
        <BotonAyudaBloque id={ID} nombre={`Cómo funciona «${titulo}»`} />
        <TextoAyudaBloque id={ID} titulo={titulo} terminos={termino ? [termino] : []}>
          {ayuda}
        </TextoAyudaBloque>
      </>
    ),
    ayuda: undefined,
  };
}
