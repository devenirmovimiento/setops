"use client";

// Guarda de la demo (src/lib/demo.ts) y de quien solo puede ver (src/lib/acceso.ts): cancela antes de que salga cualquier
// envío de un formulario que escribiría (las acciones de servidor, que van por POST) y enseña
// «En la demo no se puede modificar nada», o que su usuario solo puede ver. Los formularios GET (buscar, filtros) siguen
// funcionando. Las acciones que no van en un formulario (los arrastres) llaman a
// `avisarSiDemo()` antes de llamar a la acción. Si algo se escapara, el proxy responde 403.
//
// El oyente va en `window` en fase de captura: llega antes que el de React, que está en la
// raíz, y al pararlo React no llama a la acción.
//
// Con un modal abierto (`showModal()`), el resto de la página queda inerte y por debajo de la
// capa superior: el aviso de siempre quedaría tapado por el fondo del modal y su `aria-live`
// podría no leerse. Entonces el aviso se pinta dentro del modal de más arriba, como `popover`
// abierto después de él: sale encima de todo y no es inerte (tests/e2e/demo.e2e.ts).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { TEXTO_PEDIR_PERMISO, TEXTO_SOLO_VER, soloVerEnEstaPagina } from "@/lib/acceso";
import { TEXTO_SOLO_LECTURA, demoEnEstaPagina } from "@/lib/demo";

/** Evento con el que el resto de la web pide enseñar el aviso. */
const EVENTO_AVISO = "setops:demo-solo-lectura";

/**
 * ¿Escribiría este envío? Todo lo que no es GET: las acciones de React no llevan `method`
 * (o llevan POST) y su `action` es una función, que el navegador ve como `javascript:`.
 */
export function envioQueEscribe(formulario: HTMLFormElement, boton: HTMLElement | null): boolean {
  const deBoton = boton && (boton instanceof HTMLButtonElement || boton instanceof HTMLInputElement) ? boton : null;
  const metodo = (deBoton?.getAttribute("formmethod") ?? formulario.getAttribute("method") ?? "get").toLowerCase();
  const accion = deBoton?.getAttribute("formaction") ?? formulario.getAttribute("action") ?? "";
  return metodo !== "get" || accion.trim().toLowerCase().startsWith("javascript:");
}

/** En demo o si solo se puede ver, enseña el aviso y devuelve `true` (quien llama no debe seguir); fuera, `false`. */
export function avisarSiDemo(): boolean {
  if (!demoEnEstaPagina() && !soloVerEnEstaPagina()) return false;
  window.dispatchEvent(new Event(EVENTO_AVISO));
  return true;
}

/** El modal abierto de más arriba (el último de la capa superior), si hay alguno. */
function modalAbierto(): HTMLDialogElement | null {
  const modales = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].filter((d) => d.matches(":modal"));
  return modales.at(-1) ?? null;
}

/** `soloVer`: no es la demo, sino un usuario de Home Assistant que solo puede ver. */
export function GuardaDemo({ soloVer = false }: { soloVer?: boolean }) {
  const [visto, setVisto] = useState(0);
  // El modal en el que se pinta el aviso mientras siga abierto.
  const [modal, setModal] = useState<HTMLDialogElement | null>(null);

  useEffect(() => {
    const avisar = () => {
      setModal(modalAbierto());
      setVisto((n) => n + 1);
    };
    const alEnviar = (e: SubmitEvent) => {
      const formulario = e.target;
      if (!(formulario instanceof HTMLFormElement)) return;
      if (!envioQueEscribe(formulario, e.submitter)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      avisar();
    };
    window.addEventListener("submit", alEnviar, true);
    window.addEventListener(EVENTO_AVISO, avisar);
    return () => {
      window.removeEventListener("submit", alEnviar, true);
      window.removeEventListener(EVENTO_AVISO, avisar);
    };
  }, []);

  useEffect(() => {
    if (visto === 0) return;
    const t = setTimeout(() => setVisto(0), 6000);
    return () => clearTimeout(t);
  }, [visto]);

  // Si el modal se cierra antes de que acabe el aviso, el aviso vuelve a su sitio de siempre.
  useEffect(() => {
    if (!modal) return;
    const alCerrar = () => setModal(null);
    modal.addEventListener("close", alCerrar);
    return () => modal.removeEventListener("close", alCerrar);
  }, [modal]);

  const aviso =
    visto > 0 ? (
      <p className="aviso-demo" data-aviso-demo key={visto}>
        {soloVer ? `${TEXTO_SOLO_VER} ${TEXTO_PEDIR_PERMISO}` : `${TEXTO_SOLO_LECTURA} Es una instancia de demostración.`}
      </p>
    ) : null;
  const enModal = modal !== null && modal.isConnected && modal.open && visto > 0;

  return (
    <>
      <div className="guarda-demo" role="status" aria-live="polite" data-guarda-demo>
        {enModal ? null : aviso}
      </div>
      {enModal ? createPortal(<AvisoEnModal key={visto}>{aviso}</AvisoEnModal>, modal) : null}
    </>
  );
}

/**
 * El aviso dentro de un modal: un `popover` manual que se abre al montarse, así entra en la
 * capa superior por encima del modal. La región `aria-live` se monta vacía y el texto llega
 * después, para que el lector de pantalla note el cambio y lo lea.
 */
function AvisoEnModal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [listo, setListo] = useState(false);
  useEffect(() => {
    const capa = ref.current;
    if (capa && typeof capa.showPopover === "function" && !capa.matches(":popover-open")) capa.showPopover();
    const t = setTimeout(() => setListo(true), 50);
    return () => clearTimeout(t);
  }, []);
  return (
    <div
      ref={ref}
      className="guarda-demo guarda-demo-en-modal"
      popover="manual"
      role="status"
      aria-live="polite"
      data-guarda-demo-modal
    >
      {listo ? children : null}
    </div>
  );
}
