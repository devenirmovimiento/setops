// Una sección de página que se pinta plegada: un `Plegable` cuyo resumen lleva el título
// (como `<h2>`) y, dentro, la sección tal cual (`Seccion`, con su `id`, sus acciones y su
// ayuda). El título propio de la sección no se repite al abrirla: lo oculta la hoja
// (`estilos/componentes/plegables.css`). Para lo que no se mira a diario en una
// subsección larga («Placa y composición» de una estación: el esquema, la salud…). Un enlace
// a su ancla, o a algo de dentro, la abre (`AbrirPlegada`, una vez por página).
//
// Vistas: si la vista oculta la sección que envuelve (misma clave, por su `id`), no se pinta
// ni el `<details>`; en «Editar vista» se pinta abierta, para ver sus casillas.

import type { ReactNode } from "react";
import { Plegable } from "./plegable";
import { claveDeSeccion, editandoVista, estadoVista } from "@/lib/vistas-estado";

export function SeccionPlegable({
  id,
  titulo,
  abierta = false,
  resumen,
  children,
  clave,
}: {
  /** El `id` de la sección que envuelve: va en `data-plegable`. */
  id: string;
  titulo: ReactNode;
  /** Se pinta abierta (p. ej. con algo pendiente dentro). */
  abierta?: boolean;
  /** Una línea junto al título, plegada o no («3 sin probar»). */
  resumen?: ReactNode;
  children: ReactNode;
  /** La clave de la sección que envuelve, si no es la de su `id` (como en `Seccion`). */
  clave?: string | false;
}) {
  const estado = estadoVista();
  const claveVista = claveDeSeccion(id, clave, estado);
  const editando = claveVista !== null && editandoVista(estado);
  if (claveVista && !editando && estado.ocultos.has(claveVista)) return null;
  return (
    <Plegable
      className="seccion-plegable"
      data-plegable={id}
      abierto={abierta || editando}
      resumen={
        <>
          <h2 className="titulo-plegable">{titulo}</h2>
          {resumen ? <span className="meta resumen-plegable">{resumen}</span> : null}
        </>
      }
    >
      {children}
    </Plegable>
  );
}
