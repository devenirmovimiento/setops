"use client";

// Tocar fuera cierra la explicación abierta tras un «?» (`Seccion` y `Explicacion`,
// compartidos.tsx), como cierra el navegador la de un término (`AyudaTermino`, un `popover`).
// Fuera es fuera del «?» y de su texto: en el texto se puede tocar un enlace o seleccionar sin
// que se pliegue. Va con el clic (no al bajar el dedo), así que lo que se toca recibe su toque
// antes de que la explicación se pliegue. Sin JavaScript, el «?» se cierra tocándolo otra vez.

import { useEffect } from "react";

/** El texto que despliega un «?»: el hermano de un bloque, o la explicación de su sección. */
function textoDe(plegable: HTMLDetailsElement): Element | null {
  if (plegable.parentElement?.hasAttribute("data-explicacion")) return plegable.nextElementSibling;
  return plegable.closest("section")?.querySelector(":scope > [data-ayuda-plegable]") ?? null;
}

export function CerrarAyudas() {
  useEffect(() => {
    const alTocar = (evento: MouseEvent) => {
      const objetivo = evento.target;
      if (!(objetivo instanceof Node)) return;
      for (const plegable of document.querySelectorAll<HTMLDetailsElement>("details[data-interruptor-ayuda][open]")) {
        if (plegable.contains(objetivo) || textoDe(plegable)?.contains(objetivo)) continue;
        plegable.open = false;
      }
    };
    document.addEventListener("click", alTocar);
    return () => document.removeEventListener("click", alTocar);
  }, []);
  return null;
}
