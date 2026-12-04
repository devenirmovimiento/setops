"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/**
 * Botón de envío de un conmutador (tema y modo de vista): mientras se manda el formulario,
 * el pulsado lleva `aria-busy`. No se desactiva, y sin JavaScript es un botón normal.
 */
export function BotonConmutador(props: ComponentProps<"button"> & { name: string; value: string }) {
  const { pending, data } = useFormStatus();
  const enviando = pending && data?.get(props.name) === props.value;
  return <button {...props} type="submit" aria-busy={enviando || undefined} />;
}
