"use client";

// La fila de pestañas de la cabecera de sección (cabecera-seccion.tsx) se desplaza de lado
// cuando no cabe (en el móvil, una estación tiene siete). Este componente, dentro de su
// `<nav>`, hace dos cosas; sin JavaScript no hace nada y quedan las pestañas, que son enlaces:
//
// - Trae la pestaña de la página a la vista al cargar y al pasar de una a otra, fuera de lo que
//   tapan los bordes (`scroll-padding-inline`) y dejando ver un trozo de la siguiente. Mueve solo el
//   desplazamiento de la fila (`scrollLeft`), no el de la página: `scrollIntoView` movería
//   también la vertical si la cabecera estuviera a medio salir.
// - Dice en el `<nav>` por qué lado sigue la fila (`data-mas-izquierda`, `data-mas-derecha`) y,
//   si por ese lado queda fuera de vista una pestaña con marca, el tono de la más grave: el CSS
//   pinta un degradado en ese borde y la forma de la marca (estilos/estructura/cabecera-seccion.css),
//   sobre un hueco opaco (`--hueco-marca`): la pestaña cuya marca queda debajo cuenta como fuera.

import { useLayoutEffect, useRef } from "react";

const GRAVEDAD = ["info", "aviso", "peligro"];

/** El tono más grave de los dos, o el que haya. */
function masGrave(a: string | undefined, b: string): string {
  return !a || GRAVEDAD.indexOf(b) > GRAVEDAD.indexOf(a) ? b : a;
}

export function IndicioPestanas() {
  const ancla = useRef<HTMLSpanElement>(null);
  const traida = useRef<string | null>(null);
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
      const hueco = parseFloat(getComputedStyle(nav).getPropertyValue("--hueco-marca")) || 0;
      const bordeDerecho = caja.right - (derecha ? hueco : 0);
      const bordeIzquierdo = caja.left + (izquierda ? hueco : 0);
      for (const marca of fila.querySelectorAll<HTMLElement>("[data-marca-pestana]")) {
        const m = marca.getBoundingClientRect();
        const tono = marca.dataset.marcaPestana ?? "info";
        if (m.right > bordeDerecho + margen) marcaDerecha = masGrave(marcaDerecha, tono);
        else if (m.left < bordeIzquierdo - margen) marcaIzquierda = masGrave(marcaIzquierda, tono);
      }
      const poner = (nombre: string, valor: string | false | undefined) => {
        if (valor === undefined || valor === false) nav.removeAttribute(nombre);
        else nav.setAttribute(nombre, valor);
      };
      poner("data-mas-izquierda", izquierda && (marcaIzquierda ?? ""));
      poner("data-mas-derecha", derecha && (marcaDerecha ?? ""));
    };

    // La pestaña de la página, a la vista: al llegar a ella y si queda fuera (centrada). Sin
    // tocar el desplazamiento que haga la persona mientras se siga viendo entera.
    const actual = fila.querySelector<HTMLElement>("a[aria-current='page']");
    if (actual && fila.scrollWidth > fila.clientWidth) {
      const a = actual.getBoundingClientRect();
      const caja = fila.getBoundingClientRect();
      const fuera = a.left < caja.left || a.right > caja.right;
      const href = actual.getAttribute("href");
      if (fuera || href !== traida.current) {
        traida.current = href;
        const borde = parseFloat(getComputedStyle(fila).scrollPaddingLeft) || 0;
        const inicio = a.left - caja.left + fila.scrollLeft;
        let destino = fuera ? inicio - (caja.width - a.width) / 2 : fila.scrollLeft;
        // Con otra detrás, que asome: la de la página no llega hasta el borde derecho.
        if (actual.closest("li")?.nextElementSibling) destino = Math.max(destino, inicio + a.width + borde - caja.width);
        // Y manda que no quede bajo el borde izquierdo.
        fila.scrollLeft = Math.min(destino, inicio - borde);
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
