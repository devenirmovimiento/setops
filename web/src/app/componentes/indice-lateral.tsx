// `ConIndice`: una página de ajustes larga (Sistema › Ajustes, Configuración de una estación)
// con su índice. En escritorio, el índice va a la izquierda, fijo al desplazarse, con un
// enlace al ancla de cada grupo, y marca el grupo que se está viendo (`MarcarIndice`, con
// JavaScript; sin él, los enlaces funcionan igual). En pantallas estrechas no hay sitio para
// él: cada grupo es una `SeccionPlegable` con `soloEstrecho` y la página se lee como un
// acordeón de títulos (componentes/seccion-plegable.tsx).
//
// Sin hooks: el índice se pinta en el servidor. Estilos en
// `estilos/componentes/indice-lateral.css`; se enseña en el catálogo
// (/referencia/componentes/plegables).

import type { ReactNode } from "react";
import { MarcarIndice } from "./marcar-indice";
import { clases, type AtributosData } from "./tono";

export interface EntradaIndice {
  /** El `id` del grupo: el ancla del enlace. */
  id: string;
  titulo: string;
}

export function ConIndice({
  entradas,
  etiqueta = "En esta página",
  ancho = false,
  rejilla = false,
  className,
  children,
  ...data
}: {
  entradas: readonly EntradaIndice[];
  /** El nombre del índice para los lectores de pantalla. */
  etiqueta?: string;
  /** Solo en pantallas muy anchas (desde 80rem de contenido): para una página cuya tabla no cabe con el índice al lado antes. */
  ancho?: boolean;
  /**
   * Los grupos, en tantas columnas como quepan (`rejilla-secciones`, utilidades.css) en vez de
   * uno debajo de otro: para una página de grupos cortos (Sistema › Ajustes). El índice marca el
   * grupo al que se saltó aunque comparta fila con otros.
   */
  rejilla?: boolean;
  className?: string;
  children: ReactNode;
} & AtributosData) {
  return (
    <div className={clases("con-indice", className)} data-indice-ancho={ancho ? "" : undefined} {...data}>
      <nav className="indice-lateral" aria-label={etiqueta} data-indice-lateral>
        <ol className="lista-limpia indice-lateral-lista">
          {entradas.map((e) => (
            <li key={e.id}>
              <a href={`#${e.id}`} data-indice={e.id}>
                {e.titulo}
              </a>
            </li>
          ))}
        </ol>
        <MarcarIndice />
      </nav>
      <div className={clases("con-indice-contenido", rejilla && "rejilla-secciones")}>{children}</div>
    </div>
  );
}
