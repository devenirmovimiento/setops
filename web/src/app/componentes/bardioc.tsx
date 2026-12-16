"use client";

// Las piezas de @bardioc/ui que usa la web, en un solo sitio (web/README.md, «Componentes de
// Bardioc»). Sus componentes llevan hooks y no se marcan `"use client"` (solo lo hacen sus
// primitivas de shadcn), así que un componente de servidor no puede importarlos directamente:
// los importa de aquí, que los convierte en componentes de cliente. Se pintan igual en el
// servidor (el HTML sale entero y funciona sin JavaScript) y luego se hidratan.
//
// Solo se tocan desde las primitivas de `componentes/` (`Boton`, `Chip`, `Campo`, `Tabla`…):
// el resto de la web sigue usando esas primitivas, con su API en español.

import type { ComponentProps, ReactElement } from "react";
import { StatusLabel } from "@bardioc/ui/components";
import { buttonVariants, Spinner as SpinnerShadcn } from "@bardioc/ui/shadcn";
import Enlace from "./enlace";

export {
  Button as BotonBardioc,
  Badge as InsigniaBardioc,
  Input as EntradaBardioc,
  InputGroup as GrupoEntradaBardioc,
  InputGroupInput as EntradaDeGrupoBardioc,
  InputGroupAddon as AnadidoGrupoBardioc,
  InputGroupText as TextoGrupoBardioc,
  DescriptionList as ListaDescripcionBardioc,
  DescriptionListItem as ElementoDescripcionBardioc,
  Kbd as TeclaBardioc,
  StatusDot as PuntoEstadoBardioc,
} from "@bardioc/ui/components";
export {
  Textarea as AreaTextoShadcn,
  Table as TablaShadcn,
  TableHeader as CabeceraTablaShadcn,
  TableBody as CuerpoTablaShadcn,
  TableRow as FilaTablaShadcn,
  TableHead as CeldaCabeceraShadcn,
  TableCell as CeldaShadcn,
  TableCaption as TituloTablaShadcn,
  Pagination as PaginacionShadcn,
  PaginationContent as ContenidoPaginacionShadcn,
  PaginationItem as ElementoPaginacionShadcn,
  Empty as VacioShadcn,
  EmptyHeader as CabeceraVacioShadcn,
  EmptyMedia as DibujoVacioShadcn,
  ButtonGroup as GrupoBotonesShadcn,
  Skeleton as EsqueletoShadcn,
} from "@bardioc/ui/shadcn";

/**
 * El `PaginationLink` de shadcn, pero con el `Enlace` de la web: el suyo es un `<a>` sin
 * `asChild`, y con él Next recargaría la página entera (y la subiría arriba) en cada cambio de
 * página. Mismo marcado que el suyo (`data-slot`, `data-active`, `aria-current` y las clases de
 * su `buttonVariants`: `ghost`, u `outline` el activo).
 */
export function EnlacePaginacionBardioc({
  activo,
  tamano = "icon",
  className,
  ...resto
}: ComponentProps<typeof Enlace> & { activo?: boolean; tamano?: "icon" | "default" }) {
  return (
    <Enlace
      aria-current={activo ? "page" : undefined}
      data-slot="pagination-link"
      data-active={activo || undefined}
      className={[buttonVariants({ variant: activo ? "outline" : "ghost", size: tamano }), className].filter(Boolean).join(" ")}
      {...resto}
    />
  );
}

type PropsIcono = { className?: string; "aria-hidden"?: boolean | "true" | "false" };

/** El icono de cada forma (✓ ▲ ✕ ‖ ○ ● ◆…), hecho una vez: el `StatusLabel` pide un componente. */
const ICONOS_FORMA = new Map<string, (props: PropsIcono) => ReactElement>();

function iconoDeForma(forma: string) {
  let icono = ICONOS_FORMA.get(forma);
  if (!icono) {
    icono = function FormaEstado({ className, ...resto }: PropsIcono) {
      return (
        <span className={[className, "etiqueta-estado-forma"].filter(Boolean).join(" ")} data-forma {...resto}>
          {forma}
        </span>
      );
    };
    ICONOS_FORMA.set(forma, icono);
  }
  return icono;
}

/**
 * El `StatusLabel` de Bardioc con la forma de la web (un carácter: ✓ ▲ ✕ ‖ ○…) en lugar de su
 * icono: la forma es la que se lee sin color, en toda la web la misma. Sin `forma`, el icono de
 * Bardioc. La forma va aquí y no en `EtiquetaEstado` porque `icon` es un componente, y un
 * componente no pasa del servidor al cliente.
 */
export function EtiquetaEstadoBardioc({ forma, ...resto }: Omit<ComponentProps<typeof StatusLabel>, "icon"> & { forma?: string }) {
  return <StatusLabel {...resto} icon={forma ? iconoDeForma(forma) : undefined} />;
}

/**
 * El `Spinner` de shadcn de @bardioc/ui, siempre decorativo: sin `role="status"` ni su `aria-label` en
 * inglés («Loading»). Lo que se espera lo dice un texto al lado o una región viva.
 */
export function GiroBardioc({ className }: { className?: string }) {
  return <SpinnerShadcn role={undefined} aria-label={undefined} aria-hidden="true" className={className} />;
}
