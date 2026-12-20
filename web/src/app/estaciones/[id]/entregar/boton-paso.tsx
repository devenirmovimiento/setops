"use client";

// El botón que arregla un paso de «Preparar para entregar»: un `submit` normal (sin JavaScript
// el formulario recarga la página) que, con JavaScript, se queda ocupado mientras la acción
// trabaja (una actualización del firmware tarda un par de minutos).

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Boton } from "@/app/componentes/boton";

export function BotonPaso({
  children,
  variante = "primario",
  ...data
}: { children: ReactNode; variante?: "primario" | "secundario" } & Record<`data-${string}`, string>) {
  const { pending } = useFormStatus();
  return (
    <Boton type="submit" variante={variante} ocupado={pending} {...data}>
      {children}
    </Boton>
  );
}
