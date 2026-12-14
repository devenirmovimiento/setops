"use client";

// El panel de una estación era una sola página y sus secciones se enlazaban con
// `/estaciones/<id>#consignas`. Ahora cada sección está en su subpágina: si alguien llega a
// la primera con el ancla de una sección que vive en otra (un marcador, un enlace antiguo),
// se le lleva allí conservando el modo. El ancla no llega al servidor: solo se puede aquí.

import { useEffect } from "react";
import { conRutaBase } from "@/lib/ruta-base";

export function RedirigirAncla({ destinos }: { destinos: Record<string, string> }) {
  useEffect(() => {
    const ancla = window.location.hash.slice(1);
    const destino = ancla ? destinos[ancla] : undefined;
    if (destino) window.location.replace(`${conRutaBase(destino)}${window.location.search}#${ancla}`);
  }, [destinos]);
  return null;
}
