// `SelectorZona`: filtrar una lista de cajas por su zona (la sala o la estantería,
// src/lib/zonas.ts). Es un `SelectorSegmentado` con «Todas», cada zona en su orden y, si hay
// cajas sin zona, «Sin zona»; cada opción dice cuántas cajas tiene y lleva a la misma página
// con `?zona=<id>` (el filtro común: lo lee `leerFiltroZona`), conservando lo demás de la
// dirección. Sin zonas creadas no pinta nada: la página queda como antes de que hubiera zonas.
// Se enseña en el catálogo (/referencia/componentes/selectores).

import { hrefConZona, valorFiltroZona, type FiltroZona, type OpcionZona } from "@/lib/zonas";
import { SelectorSegmentado } from "./selector-segmentado";
import type { AtributosData } from "./tono";

export function SelectorZona({
  ruta,
  opciones,
  filtro,
  desplazar = false,
  etiqueta = "Zona",
  ...data
}: {
  /** La dirección de la página, con su consulta y su ancla si las tiene («/estaciones?cajas=1,2»). */
  ruta: string;
  /** Las de `opcionesZona`: vacía si no hay zonas creadas. */
  opciones: readonly OpcionZona[];
  /** Lo que se está viendo (`leerFiltroZona`). */
  filtro: FiltroZona;
  /** Si al elegir se vuelve arriba de la página. */
  desplazar?: boolean;
  /** El nombre del selector para los lectores de pantalla; otro solo si hay más de uno en la página (el catálogo). */
  etiqueta?: string;
} & AtributosData) {
  if (opciones.length === 0) return null;
  return (
    <SelectorSegmentado
      etiqueta={etiqueta}
      actual={valorFiltroZona(filtro) ?? ""}
      desplazar={desplazar}
      data-selector-zona
      {...data}
      opciones={opciones.map((o) => ({
        id: o.valor,
        href: hrefConZona(ruta, o.valor === "" ? null : o.valor),
        texto: (
          <>
            {o.texto} <span className="selector-zona-cajas" data-cajas-zona={o.cajas}>
              {o.cajas}
            </span>
            <span className="solo-lector">{o.cajas === 1 ? " caja" : " cajas"}</span>
          </>
        ),
        datos: { "data-zona": o.valor === "" ? "todas" : o.valor },
      }))}
    />
  );
}
