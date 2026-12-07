// Una sección de página que se pinta plegada: un `<details>` cuyo `<summary>` lleva el título
// (como `<h2>`) y, dentro, la sección tal cual (`Seccion`, con su `id`, sus acciones y su
// ayuda). El título propio de la sección no se repite al abrirla: lo oculta la hoja
// (`estilos/componentes/seccion-plegable.css`). Para lo que no se mira a diario en una
// subsección larga («Placa y composición» de una estación: el esquema, la salud…). Un enlace
// a su ancla, o a algo de dentro, la abre (`AbrirPlegada`, una vez por página).

import type { ReactNode } from "react";

export function SeccionPlegable({
  id,
  titulo,
  abierta = false,
  resumen,
  children,
}: {
  /** El `id` de la sección que envuelve: va en `data-plegable`. */
  id: string;
  titulo: ReactNode;
  /** Se pinta abierta (p. ej. con algo pendiente dentro). */
  abierta?: boolean;
  /** Una línea junto al título, plegada o no («3 sin probar»). */
  resumen?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="seccion-plegable" data-plegable={id} open={abierta || undefined}>
      <summary>
        <h2 className="titulo-plegable">{titulo}</h2>
        {resumen ? <span className="meta resumen-plegable">{resumen}</span> : null}
      </summary>
      {children}
    </details>
  );
}
