// `SelectorSegmentado`: elegir una de varias opciones que cambian lo que se ve (el periodo
// del histórico, el tipo de tarea, Mes/Semana/Agenda, cómo agrupar, el paso del zoom). Es la
// única forma de hacerlo en la web: antes convivían píldoras rellenas, píldoras discontinuas,
// enlaces subrayados y pestañas (auditoría visual, «Inconsistencias entre páginas»). Las
// pestañas de la cabecera son otra cosa: cambian de subsección (`CabeceraSeccion`).
//
// Cada opción es un enlace (funciona sin JavaScript) y la elegida lleva `aria-current`. Una
// opción sin `href` sale inactiva: se ve, pero no se puede pulsar (el «Alejar» del zoom
// cuando no hay nada acercado). Estilos en `estilos/componentes/enlaces-y-rangos.css`; se
// enseña en el catálogo (/referencia/componentes/selectores).

import type { ReactNode } from "react";
import Link from "./enlace";
import { clases, type AtributosData } from "./tono";

export interface OpcionSelector {
  /** Lo que la identifica: se compara con `actual` y sale en `data-opcion`. */
  id: string;
  texto: ReactNode;
  /** A dónde lleva; sin él, la opción sale inactiva. */
  href: string | null;
  /** Al pasar por encima. */
  title?: string;
  /** Atributos `data-*` propios de la opción (para los tests). */
  datos?: AtributosData;
}

export function SelectorSegmentado({
  etiqueta,
  opciones,
  actual,
  desplazar = true,
  className,
  ...data
}: {
  /** El nombre del grupo para los lectores de pantalla: «Periodo», «Tipo de tarea». */
  etiqueta: string;
  opciones: readonly OpcionSelector[];
  /** El `id` de la opción elegida; sin él no hay ninguna marcada (un grupo de pasos). */
  actual?: string | null;
  /** Si al elegir se vuelve arriba de la página (no, cuando el selector está a media página). */
  desplazar?: boolean;
  className?: string;
} & AtributosData) {
  return (
    <nav className={clases("selector-segmentado", className)} aria-label={etiqueta} data-selector-segmentado {...data}>
      <ul>
        {opciones.map((o) => (
          <li key={o.id}>
            {o.href === null ? (
              <span aria-disabled="true" data-opcion={o.id} title={o.title} {...o.datos}>
                {o.texto}
              </span>
            ) : (
              <Link
                href={o.href}
                scroll={desplazar ? undefined : false}
                aria-current={o.id === actual ? "page" : undefined}
                data-opcion={o.id}
                title={o.title}
                {...o.datos}
              >
                {o.texto}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
