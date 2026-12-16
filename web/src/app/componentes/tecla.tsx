// `Tecla`: una tecla o un atajo de teclado (`Ctrl` `K`, `G` luego `C`, `?`). Es un `<kbd>`, el `Kbd`
// de @bardioc/ui (web/README.md, «Componentes de Bardioc»), con la clase `.atajo` de la web
// (estilos/componentes/paleta.css): el borde fino y la letra pequeña de siempre. Un `<kbd>` no se
// escribe a mano (`tests/a-mano.test.ts`). Se enseña en el catálogo (/referencia/componentes/paleta).

import type { ComponentProps } from "react";
import { TeclaBardioc } from "./bardioc";
import { clases } from "./tono";

export function Tecla({ className, ...resto }: ComponentProps<"kbd">) {
  return <TeclaBardioc className={clases("atajo", className)} {...resto} />;
}
