"use client";

// La fila de pestañas de la cabecera de sección (cabecera-seccion.tsx) se desplaza de lado
// cuando no cabe (en el móvil, una estación tiene siete). Este componente, dentro de su
// `<nav>`, hace dos cosas; sin JavaScript no hace nada y quedan las pestañas, que son enlaces:
//
// - Trae la pestaña de la página a la vista al cargar y al pasar de una a otra. Mueve solo el
//   desplazamiento de la fila (`scrollLeft`), no el de la página: `scrollIntoView` movería
//   también la vertical si la cabecera estuviera a medio salir.
// - Dice en el `<nav>` por qué lado sigue la fila (`data-mas-izquierda`, `data-mas-derecha`) y,
//   si por ese lado queda fuera de vista una pestaña con marca, el tono de la más grave: el CSS
//   pinta un degradado en ese borde y la forma de la marca (estilos/estructura/cabecera-seccion.css).

import { useLayoutEffect, useRef } from "react";

const GRAVEDAD = ["info", "aviso", "peligro"];

/** El tono más grave de los dos, o el que haya. */
function masGrave(a: string | undefined, b: string): string {
  return !a || GRAVEDAD.indexOf(b) > GRAVEDAD.indexOf(a) ? b : a;
}

export function IndicioPestanas() {
  const ancla = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const nav = ancla.current?.closest("nav");
    const fila = nav?.querySelector("ul");
    if (!nav || !fila) return;

    const actualizar = () => {
      const caja = fila.getBoundingClientRect();
      const margen = 1;
      const izquierda = fila.scrollLeft > margen;
      const derecha = fila.scrollLeft + fila.clientWidth < fila.scrollWidth - margen;
      let marcaIzquierda: string | undefined;
      let marcaDerecha: string | undefined;
      for (const marca of fila.querySelectorAll<HTMLElement>("[data-marca-pestana]")) {
        const m = marca.getBoundingClientRect();
        const tono = marca.dataset.marcaPestana ?? "info";
        if (m.right > caja.right + margen) marcaDerecha = masGrave(marcaDerecha, tono);
        else if (m.left < caja.left - margen) marcaIzquierda = masGrave(marcaIzquierda, tono);
      }
      const poner = (nombre: string, valor: string | false | undefined) => {
        if (valor === undefined || valor === false) nav.removeAttribute(nombre);
        else nav.setAttribute(nombre, valor);
      };
      poner("data-mas-izquierda", izquierda && (marcaIzquierda ?? ""));
      poner("data-mas-derecha", derecha && (marcaDerecha ?? ""));
    };

    // La pestaña de la página, entera a la vista (centrada si estaba fuera).
    const actual = fila.querySelector<HTMLElement>("a[aria-current='page']");
    if (actual && fila.scrollWidth > fila.clientWidth) {
      const a = actual.getBoundingClientRect();
      const caja = fila.getBoundingClientRect();
      if (a.left < caja.left || a.right > caja.right) {
        fila.scrollLeft += a.left - caja.left - (caja.width - a.width) / 2;
      }
    }
    actualizar();
    fila.addEventListener("scroll", actualizar, { passive: true });
    const observador = new ResizeObserver(actualizar);
    observador.observe(fila);
    return () => {
      fila.removeEventListener("scroll", actualizar);
      observador.disconnect();
    };
  });
  return <span ref={ancla} hidden />;
}
