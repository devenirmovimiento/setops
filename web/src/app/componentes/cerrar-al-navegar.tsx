"use client";

import { useEffect, useRef } from "react";

/**
 * Cierra el `popover` en el que está cuando la página cambia de dirección (`url`, la que ha
 * pintado el servidor). Un enlace de dentro navega sin recargar y, sin esto, el menú se quedaría
 * abierto encima de la página nueva. Un refresco de la misma página no lo cierra. Sin JavaScript no
 * hace falta: la página se carga entera.
 */
export function CerrarAlNavegar({ url }: { url: string }) {
  const marca = useRef<HTMLSpanElement>(null);
  const anterior = useRef(url);
  useEffect(() => {
    if (anterior.current === url) return;
    anterior.current = url;
    marca.current?.closest<HTMLElement>(":popover-open")?.hidePopover();
  }, [url]);
  return <span ref={marca} hidden />;
}
