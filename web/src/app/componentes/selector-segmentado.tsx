// `SelectorSegmentado`: elegir una de varias opciones que cambian lo que se ve (el periodo
// del histórico, el tipo de tarea, Mes/Semana/Agenda, cómo agrupar, el paso del zoom). Es la
// única forma de hacerlo en la web: antes convivían píldoras rellenas, píldoras discontinuas,
// enlaces subrayados y pestañas (auditoría visual, «Inconsistencias entre páginas»). Las
// pestañas de la cabecera son otra cosa: cambian de subsección (`CabeceraSeccion`).
//
// Cada opción es un enlace (funciona sin JavaScript) y la elegida lleva `aria-current`. Una
// opción sin `href` sale inactiva: se ve, pero no se puede pulsar (el «Alejar» del zoom
// cuando no hay nada acercado). Las opciones son `BotonEnlace` (el `Button` de @bardioc/ui)
// en un `GrupoBotones` de lista (su `ButtonGroup`), dentro de un `<nav>` con su nombre. Estilos
// en `estilos/componentes/enlaces-y-rangos.css`; se enseña en el catálogo
// (/referencia/componentes/selectores).
//
// Con `elegidas` en vez de `actual` es un selector de varias (las cajas o las magnitudes del
// explorador de gráficas): cada opción es el enlace que la pone o la quita, la que está puesta
// sale rellena en tono suave con ✓, y para los lectores de pantalla dice «Quitar» o «Añadir».

import type { ReactNode } from "react";
import { BotonEnlace, GrupoBotones } from "./boton";
import { clases, type AtributosData } from "./tono";

export interface OpcionSelector {
  /** Lo que la identifica: se compara con `actual` y sale en `data-opcion`. */
  id: string;
  texto: ReactNode;
  /** A dónde lleva; sin él, la opción sale inactiva. */
  href: string | null;
  /** Atributos `data-*` propios de la opción (para los tests). */
  datos?: AtributosData;
}

export function SelectorSegmentado({
  etiqueta,
  opciones,
  actual,
  elegidas,
  desplazar = true,
  className,
  ...data
}: {
  /** El nombre del grupo para los lectores de pantalla: «Periodo», «Tipo de tarea». */
  etiqueta: string;
  opciones: readonly OpcionSelector[];
  /** El `id` de la opción elegida; sin él no hay ninguna marcada (un grupo de pasos). */
  actual?: string | null;
  /** Selector de varias: los `id` puestos. Cada `href` lleva a la página con esa opción cambiada. */
  elegidas?: readonly string[];
  /** Si al elegir se vuelve arriba de la página (no, cuando el selector está a media página). */
  desplazar?: boolean;
  className?: string;
} & AtributosData) {
  return (
    <nav
      className={clases("selector-segmentado", className)}
      aria-label={etiqueta}
      data-selector-segmentado
      data-varias={elegidas ? "" : undefined}
      {...data}
    >
      <GrupoBotones lista>
        {opciones.map((o) => {
          const elegida = elegidas === undefined && o.id === actual;
          return (
            <BotonEnlace
              key={o.id}
              href={o.href ?? ""}
              deshabilitado={o.href === null}
              variante={elegida ? "primario" : "secundario"}
              tamano="pequeno"
              scroll={desplazar ? undefined : false}
              aria-current={elegida ? "page" : undefined}
              data-opcion={o.id}
              data-puesta={elegidas?.includes(o.id) ? "" : undefined}
              {...o.datos}
            >
              {elegidas ? <MarcaPuesta puesta={elegidas.includes(o.id)} /> : null}
              {o.texto}
            </BotonEnlace>
          );
        })}
      </GrupoBotones>
    </nav>
  );
}

/** En el de varias, delante de cada opción: ✓ si está puesta y + si no, y para los lectores qué hace. */
function MarcaPuesta({ puesta }: { puesta: boolean }) {
  return (
    <>
      <span aria-hidden="true" className="marca-puesta">
        {puesta ? "✓" : "+"}
      </span>
      <span className="solo-lector">{puesta ? "Quitar " : "Añadir "}</span>
    </>
  );
}
