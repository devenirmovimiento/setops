import type { ComponentProps, ReactNode } from "react";
import Enlace from "./enlace";

/**
 * Botones de toda la web. Un botón no se escribe a mano (`<button>` ni `className="boton…"`):
 * se usa `Boton`, `BotonEnlace` o, si otro componente pinta el elemento (un `<Link>` ajeno, la
 * etiqueta de un selector de archivos), `clasesBoton`. Lo comprueba
 * `tests/primitivas-boton-campo.test.ts`.
 *
 * - **Variante**: `primario` (la acción principal, relleno de acento), `secundario` (borde de
 *   acento), `discreto` (aspecto de enlace: «Borrar», «Quitar», «Ver todas»), `peligro` (lo
 *   que borra o no se deshace) y `plano` (sin aspecto: los que pinta su propio componente,
 *   como una pestaña, la «?» de la ayuda o la casilla de una tarea; su hoja pone el hover).
 * - **Tamaño**: `normal` o `pequeno`.
 * - **Estados**: hover, activo, foco visible, deshabilitado y `ocupado` (`aria-busy`, y
 *   deshabilitado mientras dura). Un `<button>` y un `<a>` con la misma variante y tamaño
 *   miden lo mismo: la geometría es la de `.boton` en `estilos/componentes/botones.css`.
 */

export type VarianteBoton = "primario" | "secundario" | "discreto" | "peligro" | "plano";
export type TamanoBoton = "normal" | "pequeno";

type PropsAspecto = {
  /** Por defecto, `primario`. */
  variante?: VarianteBoton;
  /** Por defecto, `normal`. */
  tamano?: TamanoBoton;
  /** Un icono delante del texto (decorativo: el texto del botón ya lo nombra). */
  icono?: ReactNode;
};

/** Las clases de un botón. Para cuando el elemento lo pinta otro componente. */
export function clasesBoton({
  variante = "primario",
  tamano = "normal",
  className,
}: { variante?: VarianteBoton; tamano?: TamanoBoton; className?: string } = {}): string {
  return ["boton", variante, tamano === "pequeno" ? "pequeno" : null, className].filter(Boolean).join(" ");
}

function Contenido({ icono, children }: { icono?: ReactNode; children?: ReactNode }) {
  if (!icono) return <>{children}</>;
  return (
    <>
      <span className="boton-icono" aria-hidden="true">
        {icono}
      </span>
      {children}
    </>
  );
}

/**
 * Un `<button>`. Sin `type`, el del HTML (`submit` dentro de un formulario), para que los
 * formularios sigan funcionando sin JavaScript.
 */
export function Boton({
  variante,
  tamano,
  icono,
  ocupado,
  className,
  disabled,
  children,
  ...resto
}: ComponentProps<"button"> &
  PropsAspecto & {
    /** Trabajando: lleva `aria-busy` y no se puede volver a pulsar. */
    ocupado?: boolean;
  }) {
  return (
    <button
      {...resto}
      className={clasesBoton({ variante, tamano, className })}
      disabled={disabled || ocupado || undefined}
      aria-busy={ocupado || resto["aria-busy"] || undefined}
    >
      <Contenido icono={icono}>{children}</Contenido>
    </button>
  );
}

/**
 * Un enlace con aspecto de botón. Navega con el `Enlace` de la web (el `<Link>` de Next); con
 * `nativo`, un `<a>` normal: descargas, CSV, rutas de la API o enlaces fuera de la web.
 * Desactivado (`deshabilitado`) no se puede seguir: queda como texto con `aria-disabled`.
 */
export function BotonEnlace({
  variante,
  tamano,
  icono,
  nativo,
  deshabilitado,
  className,
  children,
  href,
  scroll,
  prefetch,
  replace,
  ...resto
}: Omit<ComponentProps<"a">, "href"> &
  PropsAspecto & {
    href: ComponentProps<typeof Enlace>["href"];
    nativo?: boolean;
    deshabilitado?: boolean;
    scroll?: boolean;
    prefetch?: boolean | null;
    replace?: boolean;
  }) {
  const clases = clasesBoton({ variante, tamano, className });
  const contenido = <Contenido icono={icono}>{children}</Contenido>;
  // Desactivado: sin href no es un enlace, no se enfoca ni se sigue, y aria-disabled lo dice.
  if (deshabilitado) {
    return (
      <a className={clases} {...resto} role="link" aria-disabled="true">
        {contenido}
      </a>
    );
  }
  if (nativo) {
    return (
      <a href={typeof href === "string" ? href : String(href)} className={clases} {...resto}>
        {contenido}
      </a>
    );
  }
  return (
    <Enlace className={clases} {...resto} href={href} scroll={scroll} prefetch={prefetch} replace={replace}>
      {contenido}
    </Enlace>
  );
}
