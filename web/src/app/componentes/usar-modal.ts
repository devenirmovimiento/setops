"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Lo común de los modales de la web (el de confirmación, la paleta de búsqueda y la hoja de
 * atajos): un `<dialog>` nativo que se abre con `showModal()` al montarse y se cierra al
 * desmontarse. Así atrapa el foco y deja el resto de la página inerte. Devuelve la referencia
 * que hay que ponerle al `<dialog>`.
 *
 * El foco:
 * - Al abrirse, va al elemento con `data-autofoco` si lo hay; si no, al primero que lo
 *   acepte (lo hace el navegador). `autoFocus` de React no basta: enfoca antes de que el
 *   `<dialog>` se abra, cuando aún no se ve.
 * - Al cerrarse, vuelve a donde estaba al abrirlo. El navegador lo haría solo con `close()`,
 *   pero React quita el `<dialog>` de la página antes de que se cierre, y entonces el foco se
 *   queda en `<body>` (lo comprueba tests/e2e/teclado.e2e.ts).
 */
export function useModal(): RefObject<HTMLDialogElement | null> {
  const ref = useRef<HTMLDialogElement>(null);
  // Lo que tenía el foco al pedir el modal (en el primer render, antes de que se monte).
  const [origen] = useState<HTMLElement | null>(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (!dialogo.open) dialogo.showModal();
    dialogo.querySelector<HTMLElement>("[data-autofoco]")?.focus();
    return () => {
      if (dialogo.open) dialogo.close();
      const ahora = document.activeElement;
      const perdido = ahora === null || ahora === document.body || !ahora.isConnected || dialogo.contains(ahora);
      if (perdido && origen?.isConnected && origen !== document.body) origen.focus();
    };
  }, [origen]);
  return ref;
}
