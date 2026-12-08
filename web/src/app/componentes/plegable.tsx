// `Plegable`: lo único que pinta un `<details>` en la web. El `<summary>` es `resumen` y lo
// demás, el contenido. Tres formas de resumen:
//
// - `enlace` (la de siempre): se lee como un enlace («Ver los datos en una tabla», «Editar…»).
// - `titulo`: en negrita y del color del texto, para un bloque de un formulario que casi no
//   se toca («Tareas de la fase», «Cómo funcionan las recetas»).
// - `discreto`: pequeño y gris, para lo que casi nadie necesita («Usar otra contraseña»).
// - `ayuda`: el «?» que abre la explicación de una sección o de un bloque (`Seccion` y
//   `Explicacion`, compartidos.tsx). Su `resumen` lleva el círculo (`.boton-ayuda`) y el texto.
//
// `SeccionPlegable` (una sección entera de página) y `BotonConfirmar` lo usan por dentro.
// Sin hooks: sirve en el servidor y en el navegador. Estilos en
// `estilos/componentes/plegables.css`; se enseña en el catálogo (/referencia/componentes/plegables).

import type { HTMLAttributes, ReactEventHandler, ReactNode } from "react";
import { clases, type AtributosData } from "./tono";

export type FormaPlegable = "enlace" | "titulo" | "discreto" | "ayuda";

export function Plegable({
  resumen,
  forma = "enlace",
  abierto,
  id,
  className,
  propsResumen,
  onToggle,
  children,
  ...data
}: {
  /** Lo que se ve plegado: el `<summary>`. */
  resumen: ReactNode;
  forma?: FormaPlegable;
  /** Se pinta abierto. */
  abierto?: boolean;
  id?: string;
  className?: string;
  /** Atributos del `<summary>` (un `aria-label`, un `onClick` desde un componente cliente). */
  propsResumen?: Omit<HTMLAttributes<HTMLElement>, "className" | "children">;
  /** Al abrirlo o plegarlo (desde un componente cliente). */
  onToggle?: ReactEventHandler<HTMLDetailsElement>;
  children?: ReactNode;
} & AtributosData) {
  return (
    <details
      id={id}
      className={clases("plegable", forma !== "enlace" && `plegable-${forma}`, className)}
      open={abierto || undefined}
      onToggle={onToggle}
      {...data}
    >
      <summary {...propsResumen}>{resumen}</summary>
      {children}
    </details>
  );
}
