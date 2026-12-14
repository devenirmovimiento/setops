"use client";

import { useEffect } from "react";
import { RUTA_SW } from "@/lib/aplicacion-rutas";
import { RUTA_BASE, conRutaBase } from "@/lib/ruta-base";

/**
 * Registra el service worker de la web instalada (src/lib/aplicacion.ts), que solo enseña una
 * página propia cuando no se llega al servidor. Los navegadores solo lo admiten en un contexto
 * seguro (HTTPS o `localhost`): por HTTP en la red de casa no se registra y la web va igual,
 * sin esa página. En `next dev` tampoco, para no mezclarlo con la recarga en caliente. Ni con
 * ruta base (src/lib/ruta-base.ts): dentro de Home Assistant la web es un panel de otra
 * aplicación, que ya tiene su propio service worker en la misma dirección, y una página sin
 * conexión de setops no pinta nada ahí.
 */
export function RegistroServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || RUTA_BASE) return;
    if (!window.isSecureContext || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(conRutaBase(RUTA_SW), { scope: conRutaBase("/"), updateViaCache: "none" }).catch(() => {
      // Sin service worker la web funciona igual: solo falta la página sin conexión.
    });
  }, []);
  return null;
}
