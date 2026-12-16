// `EtiquetaEstado` y `PuntoEstado`: el estado de algo (una caja, una salida, la conexión) en
// palabra y forma. `EtiquetaEstado` es el `StatusLabel` de @bardioc/ui: la forma de la web
// (✓ ▲ ✕ ‖ ○ ● ◆, la que se lee sin color) delante, en el color de su tono, y la palabra al
// lado, sin fondo: para filas, listas y cabeceras, donde una insignia (`Chip`) gritaría.
// `PuntoEstado` es su `StatusDot`: un punto lleno (algo vivo, como la conexión) o hueco
// (esperando); es decorativo, y la palabra va siempre al lado. Estilos en
// estilos/componentes/etiqueta-estado.css; se enseñan en el catálogo
// (/referencia/componentes/insignias).

import type { ReactNode } from "react";
import { EtiquetaEstadoBardioc, PuntoEstadoBardioc } from "./bardioc";
import { clases, type AtributosData, type TonoChip } from "./tono";

/** Los tonos de la web, en las variantes de Bardioc. */
const VARIANTE: Record<TonoChip, "neutral" | "info" | "success" | "warning" | "error"> = {
  neutro: "neutral",
  info: "info",
  exito: "success",
  aviso: "warning",
  peligro: "error",
};

export function EtiquetaEstado({
  tono,
  forma,
  className,
  title,
  children,
  ...data
}: {
  tono: TonoChip;
  /** La forma del estado, un carácter (`FORMA_NIVEL`, `FORMA_ESTADO_SALIDA`…): no es solo color. */
  forma: string;
  className?: string;
  title?: string;
  /** La palabra del estado. Nunca se parte: si no cabe, acaba en «…» (y la lleva `title`). */
  children: ReactNode;
} & AtributosData) {
  return (
    <EtiquetaEstadoBardioc variant={VARIANTE[tono]} forma={forma} className={clases("etiqueta-estado", className)} title={title} {...data}>
      {children}
    </EtiquetaEstadoBardioc>
  );
}

/** El punto de un estado: lleno (`vivo`) o hueco. Decorativo: la palabra va al lado. */
export function PuntoEstado({ vivo, className }: { vivo: boolean; className?: string }) {
  return <PuntoEstadoBardioc variant={vivo ? "filled" : "hollow"} className={clases("punto-estado", className)} aria-hidden="true" />;
}
