"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Lo común de los modales de la web (el de confirmación y la paleta de búsqueda): un
 * `<dialog>` nativo que se abre con `showModal()` al montarse y se cierra al desmontarse.
 * Así atrapa el foco, deja el resto de la página inerte y, al cerrarse, devuelve el foco a
 * donde estaba. Devuelve la referencia que hay que ponerle al `<dialog>`.
 */
export function useModal(): RefObject<HTMLDialogElement | null> {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (!dialogo.open) dialogo.showModal();
    return () => {
      if (dialogo.open) dialogo.close();
    };
  }, []);
  return ref;
}
