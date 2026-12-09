"use client";

import { useEffect } from "react";
import { RUTA_SW } from "@/lib/aplicacion-rutas";

/**
 * Registra el service worker de la web instalada (src/lib/aplicacion.ts), que solo enseña una
 * página propia cuando no se llega al servidor. Los navegadores solo lo admiten en un contexto
 * seguro (HTTPS o `localhost`): por HTTP en la red de casa no se registra y la web va igual,
 * sin esa página. En `next dev` tampoco, para no mezclarlo con la recarga en caliente.
 */
export function RegistroServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!window.isSecureContext || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(RUTA_SW, { scope: "/", updateViaCache: "none" }).catch(() => {
      // Sin service worker la web funciona igual: solo falta la página sin conexión.
    });
  }, []);
  return null;
}
