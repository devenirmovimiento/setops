// Una sección de página que se pinta plegada: un `Plegable` cuyo resumen lleva el título
// (un `<h2>`, o un `<h3>` con `nivel`) y, dentro, la sección tal cual (`Seccion`, con su `id`, sus acciones y su
// ayuda). El título propio de la sección no se repite al abrirla: lo oculta la hoja
// (`estilos/componentes/plegables.css`). Para lo que no se mira a diario en una
// subsección larga («Placa y composición» de una estación: el esquema, la salud…). Un enlace
// a su ancla, o a algo de dentro, la abre (`AbrirPlegada`, una vez por página).
//
// Con `soloEstrecho` se pliega solo en pantallas estrechas: es un grupo de una página con
// índice lateral (`ConIndice`, indice-lateral.tsx), que en escritorio se ve abierto, con su
// título de siempre y sin el resumen, y en el móvil hace de acordeón. Lo hace la hoja
// (`::details-content`), así que sale bien también sin JavaScript.
//
// Vistas: si la vista oculta la sección que envuelve (misma clave, por su `id`), no se pinta
// ni el `<details>`; en «Editar vista» se pinta abierta, para ver sus casillas.

import type { ReactNode } from "react";
import { Plegable } from "./plegable";
import { clases } from "./tono";
import { claveDeSeccion, editandoVista, estadoVista } from "@/lib/vistas-estado";

export function SeccionPlegable({
  id,
  titulo,
  nivel = 2,
  abierta = false,
  resumen,
  children,
  clave,
  soloEstrecho = false,
  className,
  enColumna = false,
  anchoCompleto = false,
}: {
  /** El `id` de la sección que envuelve: va en `data-plegable`. */
  id: string;
  titulo: ReactNode;
  /** El nivel de su título: `3`, bajo el `<h2>` de un grupo (las especies de un tipo). */
  nivel?: 2 | 3;
  /** Se pinta abierta (p. ej. con algo pendiente dentro). */
  abierta?: boolean;
  /** Una línea junto al título, plegada o no («3 sin probar»). */
  resumen?: ReactNode;
  children: ReactNode;
  /** La clave de la sección que envuelve, si no es la de su `id` (como en `Seccion`). */
  clave?: string | false;
  /** Plegada solo en pantallas estrechas (un grupo de una página con `ConIndice`). */
  soloEstrecho?: boolean;
  /** Clases de más para el `<details>` (la ficha de una especie en la rejilla de `/recetas`). */
  className?: string;
  /**
   * En un grupo que reparte sus secciones en columnas (`rejilla-secciones`, «Configuración» de
   * una estación), ocupa una columna: una sección corta. Sin él, va a lo ancho de todas.
   */
  enColumna?: boolean;
  /** En una rejilla de secciones (`ConIndice` con `rejilla`), a lo ancho de todas: lleva una tabla. */
  anchoCompleto?: boolean;
}) {
  const Titulo = `h${nivel}` as const;
  const estado = estadoVista();
  const claveVista = claveDeSeccion(id, clave, estado);
  const editando = claveVista !== null && editandoVista(estado);
  if (claveVista && !editando && estado.ocultos.has(claveVista)) return null;
  return (
    <Plegable
      className={clases(
        "seccion-plegable",
        soloEstrecho && "plegable-estrecho",
        anchoCompleto && "ancho-completo",
        className,
      )}
      data-en-columna={enColumna || undefined}
      data-plegable={id}
      data-solo-estrecho={soloEstrecho || undefined}
      abierto={abierta || editando}
      resumen={
        <>
          <Titulo className="titulo-plegable">{titulo}</Titulo>
          {resumen ? (
            <span className="meta" data-resumen-plegable>
              {resumen}
            </span>
          ) : null}
        </>
      }
    >
      {children}
    </Plegable>
  );
}
