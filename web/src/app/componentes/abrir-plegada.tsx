"use client";

// Abre la sección plegada (`SeccionPlegable`) a la que apunta el ancla de la URL, al llegar y
// al cambiar el ancla (`/estaciones/<id>/composicion#salud`, un enlace del índice). Los
// navegadores recientes ya abren el `<details>` solos; esto cubre a los demás. Sin
// JavaScript, la sección sigue ahí: se abre con un clic.

import { useEffect } from "react";

export function AbrirPlegada() {
  useEffect(() => {
    const abrir = () => {
      const ancla = decodeURIComponent(window.location.hash.slice(1));
      if (!ancla) return;
      const destino = document.getElementById(ancla);
      if (!destino) return;
      // Todas las que lo envuelven: un panel del acordeón y, dentro, lo que vaya plegado.
      let abierta = false;
      for (let plegada = destino.closest("details"); plegada; plegada = plegada.parentElement?.closest("details") ?? null) {
        if (plegada.open) continue;
        plegada.open = true;
        abierta = true;
      }
      if (abierta) destino.scrollIntoView();
    };
    abrir();
    window.addEventListener("hashchange", abrir);
    return () => window.removeEventListener("hashchange", abrir);
  }, []);
  return null;
}
