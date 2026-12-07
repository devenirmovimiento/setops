"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Con JavaScript, Escape cierra el panel derecho (sin él queda el botón «Cerrar»). */
export function CerrarConEscape({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => {
      // Dentro de un campo, Escape es del campo (cerrar un desplegable, deshacer).
      const en = e.target as HTMLElement | null;
      if (e.key !== "Escape" || e.defaultPrevented || (en && /^(INPUT|TEXTAREA|SELECT)$/.test(en.tagName))) return;
      // Con un modal abierto (una confirmación dentro del panel), Escape es del modal.
      if (document.querySelector("dialog[open]")) return;
      router.push(href, { scroll: false });
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [href, router]);
  return null;
}

/**
 * El foco y el panel derecho: al abrirse, entra en él (está al final de la página: con el
 * tabulador habría que recorrerla entera); al cerrarse, vuelve al botón que lo abrió
 * (`data-abre-panel`), si sigue en la página y el foco se había quedado sin sitio.
 */
export function FocoPanel({ id }: { id: string }) {
  useEffect(() => {
    // Al llegar por una navegación de Next, el panel puede montarse aún sin verse (lo revela
    // después el streaming): entonces focus() no hace nada y se reintenta en los siguientes
    // fotogramas, mientras nadie haya puesto el foco en otro sitio.
    let marco = 0;
    let intentos = 0;
    const enfocar = () => {
      const panel = document.querySelector<HTMLElement>(`[data-panel="${CSS.escape(id)}"]`);
      const ahora = document.activeElement;
      if (!panel || panel.contains(ahora)) return;
      if (intentos > 0 && ahora && ahora !== document.body) return;
      panel.focus({ preventScroll: true });
      if (document.activeElement !== panel && ++intentos < 30) marco = requestAnimationFrame(enfocar);
    };
    enfocar();
    return () => {
      cancelAnimationFrame(marco);
      const ahora = document.activeElement;
      if (ahora && ahora !== document.body && ahora.isConnected) return;
      document.querySelector<HTMLElement>(`[data-abre-panel="${CSS.escape(id)}"]`)?.focus();
    };
  }, [id]);
  return null;
}

/** Dónde se recuerda el ancho del panel derecho (en este navegador). */
export const CLAVE_ANCHO_PANEL = "setops_panel_ancho";
/** Límites del ancho, en píxeles; el máximo real es además el 95 % de la ventana. */
export const ANCHO_PANEL = { minimo: 320, maximo: 1400, paso: 32 } as const;

/** El ancho del panel antes de cambiarlo (38rem de panel-derecho.css), para el valor del asa. */
export const ANCHO_PANEL_INICIAL = 608;

/** El ancho que se puede poner en una ventana de `ventana` píxeles, dentro de los límites. */
export function anchoPermitido(pedido: number, ventana: number): number {
  const tope = Math.max(ANCHO_PANEL.minimo, Math.min(ANCHO_PANEL.maximo, Math.floor(ventana * 0.95)));
  return Math.round(Math.max(ANCHO_PANEL.minimo, Math.min(tope, pedido)));
}

/**
 * El asa del borde izquierdo del panel derecho: arrastrándola (o con las flechas, con el foco
 * en ella) se cambia su ancho, que se recuerda en el navegador para la próxima vez que se
 * abra un panel, en cualquier página. Sin JavaScript el panel tiene su ancho de siempre.
 */
export function AsaAncho() {
  useEffect(() => {
    const asa = document.querySelector<HTMLElement>("[data-asa-ancho]");
    const panel = asa?.closest<HTMLElement>(".panel-derecho");
    if (!asa || !panel) return;
    const poner = (ancho: number, guardar: boolean) => {
      const px = anchoPermitido(ancho, window.innerWidth);
      panel.style.width = `${px}px`;
      asa.setAttribute("aria-valuenow", String(px));
      if (guardar) {
        try {
          window.localStorage.setItem(CLAVE_ANCHO_PANEL, String(px));
        } catch {
          // Sin almacenamiento (modo privado): vale para esta vez.
        }
      }
    };
    try {
      const guardado = Number(window.localStorage.getItem(CLAVE_ANCHO_PANEL));
      if (Number.isFinite(guardado) && guardado > 0) poner(guardado, false);
    } catch {
      // Sin almacenamiento: el ancho de siempre.
    }
    // El valor del asa, también con el ancho de siempre.
    asa.setAttribute("aria-valuenow", String(Math.round(panel.getBoundingClientRect().width)));

    let arrastrando = false;
    const alBajar = (e: PointerEvent) => {
      arrastrando = true;
      asa.setPointerCapture(e.pointerId);
      document.body.classList.add("cambiando-ancho");
      e.preventDefault();
    };
    // El panel está pegado a la derecha: su ancho es lo que queda desde el puntero.
    const alMover = (e: PointerEvent) => {
      if (arrastrando) poner(window.innerWidth - e.clientX, false);
    };
    const alSubir = (e: PointerEvent) => {
      if (!arrastrando) return;
      arrastrando = false;
      document.body.classList.remove("cambiando-ancho");
      poner(window.innerWidth - e.clientX, true);
    };
    const alTeclear = (e: KeyboardEvent) => {
      const actual = panel.getBoundingClientRect().width;
      if (e.key === "ArrowLeft") poner(actual + ANCHO_PANEL.paso, true);
      else if (e.key === "ArrowRight") poner(actual - ANCHO_PANEL.paso, true);
      else return;
      e.preventDefault();
    };
    asa.addEventListener("pointerdown", alBajar);
    asa.addEventListener("pointermove", alMover);
    asa.addEventListener("pointerup", alSubir);
    asa.addEventListener("pointercancel", alSubir);
    asa.addEventListener("keydown", alTeclear);
    return () => {
      asa.removeEventListener("pointerdown", alBajar);
      asa.removeEventListener("pointermove", alMover);
      asa.removeEventListener("pointerup", alSubir);
      asa.removeEventListener("pointercancel", alSubir);
      asa.removeEventListener("keydown", alTeclear);
      document.body.classList.remove("cambiando-ancho");
    };
  }, []);
  return (
    <div
      className="panel-derecho-asa"
      data-asa-ancho
      role="separator"
      aria-orientation="vertical"
      aria-label="Ancho del panel: arrastra o usa las flechas izquierda y derecha"
      aria-valuemin={ANCHO_PANEL.minimo}
      aria-valuemax={ANCHO_PANEL.maximo}
      // Sin JavaScript, el ancho de siempre (38rem en panel-derecho.css); con él, el real.
      aria-valuenow={ANCHO_PANEL_INICIAL}
      tabIndex={0}
      title="Arrastra para cambiar el ancho del panel"
    />
  );
}
