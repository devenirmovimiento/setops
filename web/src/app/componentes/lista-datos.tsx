// `ListaDatos` y `Dato`: los datos de una cosa (un cultivo, una regla, un insumo, una placa…),
// cada uno con su nombre encima, en pequeño y suave, y su valor debajo. Es una lista de
// definiciones (`<dl>`, un `<div>` por dato con su `<dt>` y su `<dd>`), el `DescriptionList` y
// el `DescriptionListItem` de @bardioc/ui (web/README.md, «Componentes de Bardioc»). Una lista de
// datos no se escribe a mano (`tests/a-mano.test.ts`).
//
// - `forma="fila"` (por defecto): los datos uno al lado del otro, y bajan si no caben.
// - `forma="columnas"`: el nombre a la izquierda y el valor a la derecha, uno por línea (la ficha
//   de una placa); es el `orientation="horizontal"` de Bardioc, que pone el valor debajo de su
//   nombre cuando la propia lista mide menos de 28rem.
//
// Sin hooks: sirve en el servidor y en el navegador. Clases en estilos/componentes/lista-datos.css;
// se enseña en el catálogo (/referencia/componentes/composicion).

import type { ReactNode } from "react";
import { ElementoDescripcionBardioc, ListaDescripcionBardioc } from "./bardioc";
import { clases, type AtributosData } from "./tono";

export function ListaDatos({
  forma = "fila",
  className,
  children,
  ...data
}: { forma?: "fila" | "columnas"; className?: string; children?: ReactNode } & AtributosData) {
  const columnas = forma === "columnas";
  return (
    <ListaDescripcionBardioc
      orientation={columnas ? "horizontal" : "vertical"}
      className={clases("lista-datos", columnas ? "lista-datos-columnas" : null, className)}
      {...data}
    >
      {children}
    </ListaDescripcionBardioc>
  );
}

/**
 * Un dato: `termino` es el `<dt>` y lo de dentro el `<dd>` (sin nada, «—»). Los `data-*` van en
 * el `<div>` del dato. El valor va como hijo: el `value` de Bardioc deja el `<dd>` vacío.
 */
export function Dato({ termino, children, ...data }: { termino: ReactNode; children?: ReactNode } & AtributosData) {
  return (
    <ElementoDescripcionBardioc label={termino} {...data}>
      {children ?? "—"}
    </ElementoDescripcionBardioc>
  );
}
