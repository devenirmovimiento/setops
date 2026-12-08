"use client";

// Marca en el índice lateral (`ConIndice`, indice-lateral.tsx) el grupo que se está viendo:
// el último cuyo principio ha pasado del primer tercio de la ventana, o el último de todos al
// llegar al final de la página. El enlace marcado lleva `aria-current="location"`. Sin
// JavaScript no se marca nada y los enlaces siguen llevando a su grupo.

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
      let actual = enlaces[0];
      for (const a of enlaces) {
        const grupo = document.getElementById(a.dataset.indice ?? "");
        if (grupo && grupo.getBoundingClientRect().top <= linea) actual = a;
      }
      const raiz = document.documentElement;
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= raiz.scrollHeight - 2) actual = enlaces[enlaces.length - 1];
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
    return () => {
      if (pendiente) cancelAnimationFrame(pendiente);
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", pedir);
      window.removeEventListener("hashchange", pedir);
    };
  }, []);
  return <span ref={ref} hidden />;
}
