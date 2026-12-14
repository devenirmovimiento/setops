// `Chip`: la insignia de un estado (conexión, estado de un cultivo, gravedad de un evento,
// fuera de servicio…), una píldora con texto, nunca solo color. Sus tonos son los de los
// avisos más `neutro` (`tono.ts`): no hay otra forma de decir «bien», «grave» o «vencida».
// Lleva `data-tono` para los tests. Es el `Badge` de @bardioc/ui (web/README.md, «Componentes de
// Bardioc»), que pone la forma (la pastilla, su tamaño y su letra); los colores de cada tono son
// los de la web (`estilos/componentes/mensajes.css`), con su contraste comprobado, y no los de
// Bardioc. Se enseña en el catálogo (/referencia/componentes/insignias).

import type { ReactNode } from "react";
import { InsigniaBardioc } from "./bardioc";
import { clases, type AtributosData, type TonoChip } from "./tono";

/** La variante de estado de Bardioc de cada tono. */
const VARIANTE_BARDIOC = {
  info: "info",
  exito: "success",
  aviso: "warning",
  peligro: "error",
  neutro: "neutral",
} as const satisfies Record<TonoChip, string>;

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
    <InsigniaBardioc variant={VARIANTE_BARDIOC[tono]} className={clases("chip", `chip-${tono}`, className)} data-tono={tono} title={title} {...data}>
      {children}
    </InsigniaBardioc>
  );
}
