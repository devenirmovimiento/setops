"use client";

// Las flechas ← y → de la cabecera de una sección (cabecera-seccion.tsx): llevan a la
// subsección anterior o a la siguiente. No hacen nada mientras se escribe o se elige en un
// campo, con un modal abierto, con una tecla modificadora, ni si otro control ya ha usado la
// flecha (un deslizador, el asa del panel derecho, una gráfica que se recorre con ellas).
// Sin JavaScript quedan las pestañas, que son enlaces.
//
// En una pantalla táctil, deslizar el dedo hace lo mismo: hacia la izquierda, la subsección
// siguiente; hacia la derecha, la anterior (cuándo cuenta como deslizar: src/lib/deslizar.ts).
// Tampoco hace nada si el gesto empieza en algo que ya usa el dedo de lado (una tabla o las
// pestañas que se desplazan, una gráfica que se lee con el dedo, un deslizador, algo que se
// arrastra), con un modal o el panel derecho abiertos, con dos dedos o con la página ampliada.

import { useRouter } from "next/navigation";
import { useLayoutEffect } from "react";
import { esCampo } from "@/lib/atajos";
import { direccionDeslizar, type Toque } from "@/lib/deslizar";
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

/** ¿Se desplaza de lado `el`? (una tabla ancha, la fila de pestañas que no cabe). */
function desplazaDeLado(el: Element): boolean {
  return el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX);
}

/** Lo que hace del dedo un `touch-action` propio: `pan-y` (una gráfica, la galería), `none` (el asa del panel). */
function gestoPropio(el: Element): boolean {
  const accion = getComputedStyle(el).touchAction;
  return accion !== "" && accion !== "auto" && accion !== "manipulation";
}

/**
 * ¿El dedo de lado es de otro? Lo que toca, o alguno de sus antepasados, usa las flechas o el
 * dedo para sí, se desplaza de lado, se arrastra, se edita o lo pide (`data-sin-deslizar`).
 */
export function deslizarDeOtro(el: Element | null): boolean {
  if (flechaDeOtro(el)) return true;
  for (let x: Element | null = el; x && x !== document.body; x = x.parentElement) {
    if (x.hasAttribute("data-sin-deslizar") || x.getAttribute("draggable") === "true") return true;
    if ((x as HTMLElement).isContentEditable) return true;
    if (desplazaDeLado(x) || gestoPropio(x)) return true;
  }
  return false;
}

/** Con un modal abierto (la paleta, una confirmación, la galería) o el panel derecho, las flechas y el dedo son suyos. */
function hayCapaEncima(): boolean {
  return Boolean(document.querySelector("dialog[open]") || document.querySelector(".panel-derecho"));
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
      if (hayCapaEncima()) return;
      // Una tabla o un bloque más ancho que la pantalla se desplaza con las flechas: si el foco está en uno, es suyo.
      for (let x = foco; x && x !== document.body; x = x.parentElement) {
        if (desplazaDeLado(x)) return;
      }
      e.preventDefault();
      // Como al pulsar la pestaña: Next anuncia la página nueva a los lectores de pantalla, y
      // la página se funde con la siguiente (transiciones-vista.ts).
      router.push(destino, { transitionTypes: [TIPO_PESTANA] });
    };
    // El dedo: dónde y cuándo empezó el gesto, o `null` si no cuenta (dos dedos, algo que es de otro).
    let inicio: Toque | null = null;
    const alTocar = (e: TouchEvent) => {
      inicio = null;
      if (e.touches.length !== 1 || (!anterior && !siguiente)) return;
      if (hayCapaEncima() || deslizarDeOtro(e.target as Element | null)) return;
      // Con la página ampliada, deslizar es mirar lo que queda a un lado.
      if ((window.visualViewport?.scale ?? 1) > 1.01) return;
      const t = e.touches[0];
      inicio = { x: t.clientX, y: t.clientY, t: e.timeStamp };
    };
    const alMover = (e: TouchEvent) => {
      if (e.touches.length > 1) inicio = null;
    };
    const alSoltar = (e: TouchEvent) => {
      const desde = inicio;
      inicio = null;
      if (!desde || e.touches.length > 0 || e.changedTouches.length !== 1) return;
      // Seleccionando texto con el dedo, no se cambia de página.
      if (!(document.getSelection()?.isCollapsed ?? true)) return;
      const t = e.changedTouches[0];
      const direccion = direccionDeslizar(desde, { x: t.clientX, y: t.clientY, t: e.timeStamp }, window.innerWidth);
      const destino = direccion === "anterior" ? anterior : direccion === "siguiente" ? siguiente : null;
      if (!destino) return;
      router.push(destino, { transitionTypes: [TIPO_PESTANA] });
    };
    const alCancelar = () => {
      inicio = null;
    };
    const pasivo = { passive: true } as const;
    window.addEventListener("keydown", alPulsar);
    window.addEventListener("touchstart", alTocar, pasivo);
    window.addEventListener("touchmove", alMover, pasivo);
    window.addEventListener("touchend", alSoltar, pasivo);
    window.addEventListener("touchcancel", alCancelar, pasivo);
    return () => {
      window.removeEventListener("keydown", alPulsar);
      window.removeEventListener("touchstart", alTocar);
      window.removeEventListener("touchmove", alMover);
      window.removeEventListener("touchend", alSoltar);
      window.removeEventListener("touchcancel", alCancelar);
    };
  }, [anterior, siguiente, router]);
  return null;
}
