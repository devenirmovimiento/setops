"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Boton } from "./boton";

/**
 * Botón de envío de un conmutador (tema y modo de vista): mientras se manda el formulario,
 * el pulsado lleva `aria-busy`. No se desactiva, y sin JavaScript es un botón normal.
 */
export function BotonConmutador(props: ComponentProps<typeof Boton> & { name: string; value: string }) {
  const { pending, data } = useFormStatus();
  const enviando = pending && data?.get(props.name) === props.value;
  return <Boton {...props} type="submit" aria-busy={enviando || undefined} />;
}
