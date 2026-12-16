import { Children, type ComponentProps, type ReactNode } from "react";
import { BotonBardioc, GiroBardioc, GrupoBotonesShadcn } from "./bardioc";
import Enlace from "./enlace";
import { conRutaBase } from "@/lib/ruta-base";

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
 * - **Estados**: hover, activo, foco visible, deshabilitado y `ocupado` (`aria-busy`, el
 *   `Spinner` de Bardioc girando en el sitio del icono, y deshabilitado mientras dura; con
 *   `aria-busy` a secas, como `BotonConmutador`, gira pero no se desactiva). Un `<button>` y un `<a>` con la misma variante y tamaño
 *   miden lo mismo.
 *
 * Por dentro, todas las variantes menos `plano` son el `Button` de @bardioc/ui (web/README.md,
 * «Componentes de Bardioc»): `primario` es su `default`, `secundario` su `outline`, `discreto`
 * su `link` y `peligro` su `destructive`; `normal` es su `lg` y `pequeno` su `default`. Lo que
 * el aspecto de Home Assistant le cambia (pastilla, letra) está en
 * `estilos/componentes/botones.css`, en `.boton[data-slot="button"]`. `plano` sigue siendo un
 * `<button>` sin aspecto, que pinta su componente, y `clasesBoton` da el aspecto nativo de
 * `.boton` a lo que pinta otro componente.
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

/** La variante y el tamaño de Bardioc de cada uno de los nuestros (`plano` no lo usa). */
const VARIANTE_BARDIOC = {
  primario: "default",
  secundario: "outline",
  discreto: "link",
  peligro: "destructive",
} as const satisfies Record<Exclude<VarianteBoton, "plano">, string>;

const TAMANO_BARDIOC = { normal: "lg", pequeno: "default" } as const satisfies Record<TamanoBoton, string>;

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
  const ocupadoYa = ocupado || resto["aria-busy"] === true || resto["aria-busy"] === "true";
  const comunes = {
    className: clasesBoton({ variante, tamano, className }),
    disabled: disabled || ocupado || undefined,
    "aria-busy": ocupadoYa || undefined,
  };
  if (variante === "plano") {
    return (
      <button {...resto} {...comunes}>
        <Contenido icono={icono}>{children}</Contenido>
      </button>
    );
  }
  return (
    <BotonBardioc {...resto} {...comunes} variant={VARIANTE_BARDIOC[variante ?? "primario"]} size={TAMANO_BARDIOC[tamano ?? "normal"]}>
      {/* Ocupado, el `Spinner` de Bardioc gira en el sitio del icono (o delante del texto):
          decorativo, lo que dice que trabaja es `aria-busy`. Solo en el navegador: el servidor
          nunca pinta un botón ocupado. */}
      <Contenido icono={ocupadoYa ? <GiroBardioc /> : icono}>{children}</Contenido>
    </BotonBardioc>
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
  let enlace: ReactNode;
  // Desactivado: sin href no es un enlace, no se enfoca ni se sigue, y aria-disabled lo dice.
  if (deshabilitado) {
    enlace = (
      <a className={clases} {...resto} role="link" aria-disabled="true">
        {contenido}
      </a>
    );
  } else if (nativo) {
    enlace = (
      <a href={conRutaBase(typeof href === "string" ? href : String(href))} className={clases} {...resto}>
        {contenido}
      </a>
    );
  } else {
    enlace = (
      <Enlace className={clases} {...resto} href={href} scroll={scroll} prefetch={prefetch} replace={replace}>
        {contenido}
      </Enlace>
    );
  }
  if (variante === "plano") return enlace;
  // El enlace se queda como es (su elemento, su href) y Bardioc le pone su aspecto (`asChild`).
  return (
    <BotonBardioc asChild variant={VARIANTE_BARDIOC[variante ?? "primario"]} size={TAMANO_BARDIOC[tamano ?? "normal"]}>
      {enlace}
    </BotonBardioc>
  );
}

/**
 * Botones que van juntos: los conmutadores (el tema, la densidad, los atajos, el modo a mano de
 * una salida…, con `aria-pressed`) y las opciones de un `SelectorSegmentado` (enlaces con
 * `aria-current`). Es el `ButtonGroup` de las primitivas de shadcn de @bardioc/ui, un `<div
 * role="group">`: `etiqueta` es su nombre (o `aria-labelledby`, si lo nombra un texto que ya
 * está a la vista). Con `lista`, es una lista (`role="list"`, cada botón en su elemento): el
 * lector de pantalla dice cuántas opciones hay, como la `<ul>` de antes.
 *
 * Shadcn pega los botones en una sola pieza; aquí van sueltos, separados, y bajan de línea si
 * no caben (un selector de seis periodos no cabe en 390 px). Sus reglas, en
 * `estilos/componentes/botones.css`.
 */
export function GrupoBotones({
  etiqueta,
  lista,
  className,
  children,
  ...resto
}: Omit<ComponentProps<"div">, "role"> & { etiqueta?: string; lista?: boolean }) {
  return (
    <GrupoBotonesShadcn
      aria-label={etiqueta}
      role={lista ? "list" : undefined}
      className={["grupo-botones", className].filter(Boolean).join(" ")}
      {...resto}
    >
      {lista
        ? Children.map(children, (hijo) =>
            hijo === null || hijo === undefined || hijo === false ? null : <span role="listitem">{hijo}</span>,
          )
        : children}
    </GrupoBotonesShadcn>
  );
}
