// `Chip`: la insignia de un estado (conexión, estado de un cultivo, gravedad de un evento,
// fuera de servicio…), una píldora con texto, nunca solo color. Sus tonos son los de los
// avisos más `neutro` (`tono.ts`): no hay otra forma de decir «bien», «grave» o «vencida».
// Lleva `data-tono` para los tests. Estilos en `estilos/componentes/mensajes.css`; se enseña
// en el catálogo (/referencia/componentes/insignias).

import type { ReactNode } from "react";
import { clases, type AtributosData, type TonoChip } from "./tono";

export function Chip({
  tono,
  className,
  title,
  children,
  ...data
}: {
  tono: TonoChip;
  className?: string;
  /** El porqué en una línea, al pasar por encima. */
  title?: string;
  children?: ReactNode;
} & AtributosData) {
  return (
    <span className={clases("chip", `chip-${tono}`, className)} data-tono={tono} title={title} {...data}>
      {children}
    </span>
  );
}
