// `Aviso`: cualquier mensaje que se le enseña a la persona y no es un resultado de acción
// suelto ni un aviso temporal: una advertencia de una página, un aviso de una estación, un
// error de un formulario, una versión nueva… Cuatro tonos (información, éxito, aviso y
// peligro; `tono.ts`) y dos formas: **bloque** (la de siempre: título si lo hay, el texto
// debajo y las acciones al pie) y **en línea** (`enLinea`: la frase y sus acciones en una
// sola fila, que baja si no cabe; para el aviso de una versión nueva arriba de la página).
//
// El tono se lee por el icono, el fondo y el borde completo, y siempre hay texto: nunca solo
// un borde lateral de color. Sin hooks: sirve en el servidor y en el navegador. Estilos en
// `estilos/componentes/mensajes.css`; se enseña en el catálogo (/referencia/componentes/avisos).

import type { ReactNode } from "react";
import { clases, type AtributosData, type Tono } from "./tono";

/** El icono de cada tono, dibujado en SVG (decorativo: el texto dice lo mismo). */
const ICONOS: Record<Tono, ReactNode> = {
  info: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v5M10 6.2v.1" />
    </>
  ),
  exito: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M6.5 10.2l2.4 2.4 4.6-4.9" />
    </>
  ),
  aviso: (
    <>
      <path d="M10 3l7.5 13.5h-15z" />
      <path d="M10 8.5v3.5M10 14.3v.1" />
    </>
  ),
  peligro: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M7.3 7.3l5.4 5.4M12.7 7.3l-5.4 5.4" />
    </>
  ),
};

export function IconoTono({ tono }: { tono: Tono }) {
  return (
    <svg
      className="aviso-icono"
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONOS[tono]}
    </svg>
  );
}

type Elemento = "div" | "p" | "li" | "section" | "aside";

export function Aviso({
  tono = "info",
  titulo,
  acciones,
  enLinea = false,
  como = "div",
  icono = true,
  role,
  "aria-labelledby": nombradoPor,
  id,
  className,
  children,
  ...data
}: {
  tono?: Tono;
  /** El título del bloque («Hay cambios sin probar»). */
  titulo?: ReactNode;
  /** Botones o enlaces del aviso: al pie, o al final de la fila si va `enLinea`. */
  acciones?: ReactNode;
  /** La frase y las acciones en una fila. */
  enLinea?: boolean;
  /** El elemento que lo envuelve: un `li` en una lista de avisos, un `p` en un texto. */
  como?: Elemento;
  /** Sin icono, para un aviso dentro de otro o de una celda estrecha. */
  icono?: boolean;
  role?: "alert" | "status" | "note" | "group";
  /** El `id` de lo que lo nombra (con `role="group"`). */
  "aria-labelledby"?: string;
  id?: string;
  className?: string;
  children?: ReactNode;
} & AtributosData) {
  const Raiz = como;
  // Dentro de un `<p>` solo cabe texto: el cuerpo va en un `<span>`.
  const Cuerpo = como === "p" ? "span" : "div";
  return (
    <Raiz
      id={id}
      role={role}
      aria-labelledby={nombradoPor}
      className={clases("aviso", `aviso-${tono}`, enLinea && "aviso-en-linea", !icono && "aviso-sin-icono", className)}
      data-tono={tono}
      {...data}
    >
      {icono ? <IconoTono tono={tono} /> : null}
      <Cuerpo className="aviso-cuerpo">
        {titulo !== undefined ? <strong className="aviso-titulo">{titulo}</strong> : null}
        {children}
        {acciones !== undefined ? <Cuerpo className="aviso-acciones fila hueco-2">{acciones}</Cuerpo> : null}
      </Cuerpo>
    </Raiz>
  );
}

/**
 * Lista de avisos (los de una estación, las alertas activas, el mantenimiento vencido…): una
 * `<ul>` sin viñetas cuyos elementos son `Aviso como="li"`, más compactos que uno suelto. No
 * se pinta vacía: quien la usa decide si hay algo que avisar.
 */
export function ListaAvisos({
  etiqueta,
  className,
  children,
  ...data
}: {
  /** El nombre de la lista para los lectores de pantalla («Avisos», «Alertas activas»). */
  etiqueta?: string;
  className?: string;
  children?: ReactNode;
} & AtributosData) {
  return (
    <ul className={clases("avisos", className)} aria-label={etiqueta} {...data}>
      {children}
    </ul>
  );
}
