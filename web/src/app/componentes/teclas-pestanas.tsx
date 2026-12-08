"use client";

// Las flechas ← y → de la cabecera de una sección (cabecera-seccion.tsx): llevan a la
// subsección anterior o a la siguiente. No hacen nada mientras se escribe o se elige en un
// campo, con un modal abierto, con una tecla modificadora, ni si otro control ya ha usado la
// flecha (un deslizador, el asa del panel derecho, una gráfica que se recorre con ellas).
// Sin JavaScript quedan las pestañas, que son enlaces.

import { useRouter } from "next/navigation";
import { useLayoutEffect } from "react";
import { esCampo } from "@/lib/atajos";
import { TIPO_PESTANA } from "./transiciones-vista";

/** Roles que usan las flechas para moverse dentro de sí mismos. */
const ROLES_CON_FLECHAS = new Set(["slider", "separator", "tablist", "tab", "listbox", "option", "menu", "menubar", "menuitem", "radiogroup", "grid", "gridcell", "tree", "treeitem", "application"]);

/** ¿La flecha es de otro? El elemento con el foco, o alguno de sus antepasados, la usa. */
export function flechaDeOtro(el: Element | null): boolean {
  for (let x: Element | null = el; x && x !== document.body; x = x.parentElement) {
    const rol = x.getAttribute("role");
    if (rol && ROLES_CON_FLECHAS.has(rol)) return true;
    if (x.hasAttribute("data-flechas-propias")) return true;
    const etiqueta = x.tagName;
    if (etiqueta === "INPUT" || etiqueta === "SELECT" || etiqueta === "TEXTAREA" || etiqueta === "VIDEO" || etiqueta === "AUDIO") return true;
  }
  return false;
}

export function TeclasPestanas({ anterior, siguiente }: { anterior: string | null; siguiente: string | null }) {
  const router = useRouter();
  // De maquetación y no `useEffect`: al pasar de pestaña, la página nueva entra con una
  // transición de vista y React deja los efectos normales para cuando acaba; mientras, la
  // flecha seguiría llevando a las vecinas de la pestaña anterior.
  useLayoutEffect(() => {
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      const destino = e.key === "ArrowLeft" ? anterior : siguiente;
      if (!destino) return;
      const foco = document.activeElement;
      if (esCampo(e.target as HTMLElement | null) || esCampo(foco as HTMLElement | null)) return;
      if (flechaDeOtro(e.target as Element | null) || flechaDeOtro(foco)) return;
      // Con un modal abierto (la paleta, una confirmación) o el panel derecho, las flechas son suyas.
      if (document.querySelector("dialog[open]") || document.querySelector(".panel-derecho")) return;
      // Una tabla o un bloque más ancho que la pantalla se desplaza con las flechas: si el foco está en uno, es suyo.
      for (let x = foco; x && x !== document.body; x = x.parentElement) {
        if (x.scrollWidth > x.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(x).overflowX)) return;
      }
      e.preventDefault();
      // Como al pulsar la pestaña: Next anuncia la página nueva a los lectores de pantalla, y
      // la página se funde con la siguiente (transiciones-vista.ts).
      router.push(destino, { transitionTypes: [TIPO_PESTANA] });
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [anterior, siguiente, router]);
  return null;
}
