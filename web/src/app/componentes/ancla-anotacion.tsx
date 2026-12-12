"use client";

// El diario de un cultivo va por páginas de 50. Los enlaces a una anotación llevan
// `?anotacion=<id>` y el servidor abre la página que la contiene (src/lib/secciones-cultivo.ts,
// `enlaceAnotacion`), pero un marcador antiguo solo trae el ancla (`#anotacion-<id>`), que no
// llega al servidor: si esa anotación no está en la página, se recarga pidiéndola.

import { useEffect } from "react";

export function AnclaAnotacion() {
  useEffect(() => {
    const m = /^#anotacion-(\d{1,9})$/.exec(window.location.hash);
    if (!m || document.getElementById(`anotacion-${m[1]}`)) return;
    const url = new URL(window.location.href);
    // Ya se pidió (está en la papelera o no es de este cultivo): no se insiste.
    if (url.searchParams.get("anotacion") === m[1]) return;
    url.searchParams.delete("antes");
    url.searchParams.set("anotacion", m[1]);
    window.location.replace(url.toString());
  }, []);
  return null;
}
