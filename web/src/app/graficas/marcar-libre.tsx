"use client";

import { useEffect } from "react";

/**
 * Mejora con JavaScript: cambiar una fecha del periodo marca «Entre dos fechas». Sin JavaScript
 * lo mismo lo decide el servidor (`r0`, `desde0` y `hasta0` en `leerEstado`).
 */
export function MarcarLibreAlCambiarFecha() {
  useEffect(() => {
    const alCambiar = (e: Event) => {
      const campo = e.target;
      if (!(campo instanceof HTMLInputElement) || !campo.hasAttribute("data-fecha-libre")) return;
      campo.form?.querySelector<HTMLInputElement>('input[name="r"][value="libre"]')?.click();
    };
    document.addEventListener("change", alCambiar);
    return () => document.removeEventListener("change", alCambiar);
  }, []);
  return null;
}
