// El bloque repetido con título: una sección con su título que sale varias veces en una
// página, una por cosa (el carril de cada receta en el flujo, cada día de la actividad, cada
// grupo de resultados de la búsqueda, cada versión de las novedades, cada bloque del informe de
// cierre). Es una `Seccion` (compartidos.tsx) sin `id` de ancla, con el título enlazado a la
// sección por `aria-labelledby` y una `clave` de vista que dice qué es: así se oculta con las
// vistas como las demás secciones (web/README.md, «Vistas»).

import type { ReactNode } from "react";
import { Seccion } from "./compartidos";
import type { AtributosData } from "./tono";

/**
 * Lo que va en la clave de un bloque: en minúsculas, sin acentos y con «-» en vez de lo que
 * una clave no admite («Versión 0.4.1» → `version-0-4-1`, «Anotaciones del día» → `anotaciones-del-dia`).
 */
export function claveBloque(...partes: (string | number)[]): string {
  return partes
    .map((p) =>
      String(p)
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, ""),
    )
    .filter(Boolean)
    .join("-");
}

/**
 * Un bloque repetido con título. `clave` es la de la vista (sin `seccion:`; dentro del ámbito de
 * la página, como el `id` de una `Seccion`): por lo que es el bloque (`ficha`, `grupo-cultivos`)
 * o, si hay uno por cosa, por esa cosa (`carril-3`, `version-0-4-1`). `idTitulo` da el `id` del
 * título y la sección se etiqueta con él. Sin vista cargada (un test, el catálogo) se pinta
 * siempre, igual que una `section` con su título.
 */
export function Bloque({
  clave,
  titulo,
  nivel = 2,
  idTitulo,
  acciones,
  ayuda,
  className,
  children,
  ...data
}: {
  clave: string | false;
  titulo: ReactNode;
  nivel?: 2 | 3;
  idTitulo?: string;
  acciones?: ReactNode;
  /** La explicación del bloque (una `Ayuda`): en las vistas, «Explicación». */
  ayuda?: ReactNode;
  className?: string;
  children?: ReactNode;
} & AtributosData) {
  return (
    <Seccion
      clave={clave}
      titulo={titulo}
      nivel={nivel}
      idTitulo={idTitulo}
      etiquetadaPorTitulo={idTitulo !== undefined}
      acciones={acciones}
      ayuda={ayuda}
      className={className}
      {...data}
    >
      {children}
    </Seccion>
  );
}
