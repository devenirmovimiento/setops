"use client";

// Las piezas de @bardioc/ui que usa la web, en un solo sitio (web/README.md, «Componentes de
// Bardioc»). Sus componentes llevan hooks y no se marcan `"use client"` (solo lo hacen sus
// primitivas de shadcn), así que un componente de servidor no puede importarlos directamente:
// los importa de aquí, que los convierte en componentes de cliente. Se pintan igual en el
// servidor (el HTML sale entero y funciona sin JavaScript) y luego se hidratan.
//
// Solo se tocan desde las primitivas de `componentes/` (`Boton`, `Chip`, `Campo`, `Aviso`):
// el resto de la web sigue usando esas primitivas, con su API en español.

export { Button as BotonBardioc, Badge as InsigniaBardioc, Input as EntradaBardioc } from "@bardioc/ui/components";
export { Alert as AlertaShadcn, AlertDescription as DescripcionAlertaShadcn, AlertTitle as TituloAlertaShadcn, Textarea as AreaTextoShadcn } from "@bardioc/ui/shadcn";
