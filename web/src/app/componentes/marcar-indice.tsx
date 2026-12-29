"use client";

// Marca en el índice lateral (`ConIndice`, indice-lateral.tsx) el grupo que se está viendo:
// el último cuyo principio ha pasado del primer tercio de la ventana, o el último de todos al
// llegar al final de la página. Con los grupos en columnas (`rejilla` de `ConIndice`, o las
// secciones cortas de «Configuración»), varios empiezan a la misma altura: de esa fila se marca
// el primero. Manda el grupo al que se saltó desde el índice (el ancla de la dirección) mientras
// su principio siga en el primer tercio de la ventana, aunque comparta fila con otros o sea tan
// corto que el siguiente también haya pasado; y si la página no se puede desplazar hasta él (cabe
// entera, o es de la última fila), mientras se vea. Un grupo plegado (`SeccionPlegable`) cuenta
// por su `<details>`, que es lo que se ve de él. El enlace marcado lleva
// `aria-current="location"`. Sin JavaScript no se marca nada y los enlaces siguen llevando a su
// grupo.

import { useEffect, useRef } from "react";

export function MarcarIndice() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const indice = ref.current?.closest("[data-indice-lateral]");
    if (!indice) return;
    const enlaces = [...indice.querySelectorAll<HTMLAnchorElement>("a[data-indice]")];
    let pendiente = 0;
    const marcar = () => {
      pendiente = 0;
      // Oculto (pantalla estrecha): nada que marcar.
      if (enlaces.length === 0 || (indice as HTMLElement).offsetParent === null) return;
      const linea = window.innerHeight / 3;
      const arriba = new Map<HTMLAnchorElement, number>();
      for (const a of enlaces) {
        const seccion = document.getElementById(a.dataset.indice ?? "");
        const grupo = seccion?.closest("details:not([open])") ?? seccion;
        // Un grupo que no se pinta (oculto por la vista) no cuenta.
        if (grupo && grupo.getClientRects().length > 0) arriba.set(a, grupo.getBoundingClientRect().top);
      }
      let actual = enlaces[0];
      for (const [a, y] of arriba) if (y <= linea) actual = a;
      const raiz = document.documentElement;
      const alFinal = window.innerHeight + window.scrollY >= raiz.scrollHeight - 2;
      if (window.scrollY > 0 && alFinal) actual = enlaces[enlaces.length - 1];
      // Los que comparten fila con el elegido (empiezan a su altura): el primero de ellos.
      const y = arriba.get(actual);
      const fila = y === undefined ? [actual] : [...arriba].filter(([, otra]) => Math.abs(otra - y) < 2).map(([a]) => a);
      actual = fila[0] ?? actual;
      // El ancla de la dirección: manda con su principio en el primer tercio y, sin más página
      // que desplazar, mientras se vea.
      const ancla = enlaces.find((a) => window.location.hash === `#${a.dataset.indice}`);
      const yAncla = ancla ? arriba.get(ancla) : undefined;
      if (ancla && yAncla !== undefined && yAncla >= -2 && (yAncla <= linea || (alFinal && yAncla < window.innerHeight))) actual = ancla;
      for (const a of enlaces) {
        if (a === actual) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      }
    };
    const pedir = () => {
      if (!pendiente) pendiente = requestAnimationFrame(marcar);
    };
    marcar();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    window.addEventListener("hashchange", pedir);
    // Abrir o plegar una sección mueve las demás sin desplazar la página (`toggle` no sube: en captura).
    document.addEventListener("toggle", pedir, true);
    return () => {
      if (pendiente) cancelAnimationFrame(pendiente);
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", pedir);
      window.removeEventListener("hashchange", pedir);
      document.removeEventListener("toggle", pedir, true);
    };
  }, []);
  return <span ref={ref} hidden />;
}
