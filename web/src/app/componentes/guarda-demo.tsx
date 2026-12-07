"use client";

// Guarda de la demo (src/lib/demo.ts), solo en modo demo: cancela antes de que salga cualquier
// envío de un formulario que escribiría (las acciones de servidor, que van por POST) y enseña
// «En la demo no se puede modificar nada». Los formularios GET (buscar, filtros) siguen
// funcionando. Las acciones que no van en un formulario (los arrastres) llaman a
// `avisarSiDemo()` antes de llamar a la acción. Si algo se escapara, el proxy responde 403.
//
// El oyente va en `window` en fase de captura: llega antes que el de React, que está en la
// raíz, y al pararlo React no llama a la acción.

import { useEffect, useState } from "react";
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

/** En demo, enseña el aviso y devuelve `true` (quien llama no debe seguir); fuera, `false`. */
export function avisarSiDemo(): boolean {
  if (!demoEnEstaPagina()) return false;
  window.dispatchEvent(new Event(EVENTO_AVISO));
  return true;
}

export function GuardaDemo() {
  const [visto, setVisto] = useState(0);

  useEffect(() => {
    const alEnviar = (e: SubmitEvent) => {
      const formulario = e.target;
      if (!(formulario instanceof HTMLFormElement)) return;
      if (!envioQueEscribe(formulario, e.submitter)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setVisto((n) => n + 1);
    };
    const alAvisar = () => setVisto((n) => n + 1);
    window.addEventListener("submit", alEnviar, true);
    window.addEventListener(EVENTO_AVISO, alAvisar);
    return () => {
      window.removeEventListener("submit", alEnviar, true);
      window.removeEventListener(EVENTO_AVISO, alAvisar);
    };
  }, []);

  useEffect(() => {
    if (visto === 0) return;
    const t = setTimeout(() => setVisto(0), 6000);
    return () => clearTimeout(t);
  }, [visto]);

  return (
    <div className="guarda-demo" role="status" aria-live="polite" data-guarda-demo>
      {visto > 0 ? (
        <p className="aviso-demo" data-aviso-demo key={visto}>
          {TEXTO_SOLO_LECTURA} Es una instancia de demostración.
        </p>
      ) : null}
    </div>
  );
}
