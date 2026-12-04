"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { estadoRefresco, intervaloMs, sinRespuesta } from "@/lib/refresco";

/** Clave de localStorage: la pausa se mantiene al cambiar de página y al recargar. */
const CLAVE_PAUSA = "setops:refresco-pausado";

// La pausa vive en localStorage (compartida entre pestañas por el evento `storage`); sin
// localStorage (modo privado estricto) vale solo mientras no se recargue la página.
let pausaEnMemoria = false;
const oyentes = new Set<() => void>();

function leerPausa(): boolean {
  try {
    return localStorage.getItem(CLAVE_PAUSA) === "1";
  } catch {
    return pausaEnMemoria;
  }
}

function guardarPausa(pausado: boolean) {
  pausaEnMemoria = pausado;
  try {
    if (pausado) localStorage.setItem(CLAVE_PAUSA, "1");
    else localStorage.removeItem(CLAVE_PAUSA);
  } catch {
    // Se queda en memoria.
  }
  for (const avisar of oyentes) avisar();
}

function suscribir(avisar: () => void): () => void {
  oyentes.add(avisar);
  window.addEventListener("storage", avisar);
  return () => {
    oyentes.delete(avisar);
    window.removeEventListener("storage", avisar);
  };
}

/** Cada cuánto se mira si toca pedir la página o avisar de que no llega nada. */
const TIC_MS = 1000;

/**
 * Si el servidor de la web contesta. Se pregunta antes de `router.refresh()` porque, si la
 * petición de este falla por la red, Next navega a la página entera y el navegador acaba
 * en su pantalla de error, en vez de quedarse con los datos y avisar. Basta con que
 * conteste algo: el manifiesto es estático, ligero y no pide sesión.
 */
async function servidorResponde(limite_ms: number): Promise<boolean> {
  try {
    await fetch("/manifest.webmanifest", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(limite_ms) });
    return true;
  } catch {
    return false;
  }
}

function visible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

/**
 * Vuelve a pedir la página al servidor cada `segundos` para mostrar el estado al día.
 * docs/api.md pide no consultar /api/estado más de una vez cada 5 s por estación.
 *
 * La hora que enseña es la de los datos (`datos`, el instante de la instantánea del
 * servidor, escrita en la zona `zona`), no la del navegador: si `router.refresh()` deja de
 * traer datos nuevos (la web no responde), la hora se queda quieta y, pasados tres
 * intervalos, lo dice con estilo de aviso hasta que vuelvan a llegar. Con la pestaña
 * oculta no pide nada, y al volver a ella pide ya.
 *
 * La hora de la última actualización no es una región viva (`aria-live`): cambiaría cada
 * pocos segundos y un lector de pantalla no dejaría de leerla. Solo se anuncia, en una
 * región aparte, que la web ha dejado de responder. El botón pausa y reanuda la
 * actualización, para leer o rellenar un formulario sin que la página se mueva.
 */
export function AutoRefresco({ segundos, datos, zona }: { segundos: number; datos: number; zona: string }) {
  const router = useRouter();
  // En el servidor no hay preferencia guardada: se pinta sin pausa y se corrige al hidratar.
  const pausado = useSyncExternalStore(suscribir, leerPausa, () => false);
  // Hora del navegador desde la que se esperan datos nuevos, y los últimos que se vieron.
  const esperandoDesde = useRef(0);
  const ultimosDatos = useRef(datos);
  // Los datos con los que se ha visto que la web no responde: deja de valer en cuanto llegan otros.
  const [sinRespuestaCon, setSinRespuestaCon] = useState<number | null>(null);

  useEffect(() => {
    ultimosDatos.current = datos;
    esperandoDesde.current = Date.now();
  }, [datos]);

  useEffect(() => {
    if (pausado) return;
    let ultimaPeticion = Date.now();
    esperandoDesde.current = Date.now();
    const pedir = async () => {
      ultimaPeticion = Date.now();
      // Sin respuesta, la página se queda como está y el aviso sale solo al pasar el tiempo.
      if (await servidorResponde(intervaloMs(segundos) - TIC_MS)) router.refresh();
    };
    const t = setInterval(() => {
      if (!visible()) return;
      const ahora = Date.now();
      if (ahora - ultimaPeticion >= intervaloMs(segundos)) void pedir();
      const vencido = sinRespuesta({ segundos, esperandoDesde_ms: esperandoDesde.current, ahora_ms: ahora });
      setSinRespuestaCon(vencido ? ultimosDatos.current : null);
    }, TIC_MS);
    const alCambiarVisibilidad = () => {
      if (!visible()) return;
      // Mientras estaba oculta no se ha pedido nada: se vuelve a contar desde ahora.
      esperandoDesde.current = Date.now();
      setSinRespuestaCon(null);
      void pedir();
    };
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, [router, segundos, pausado]);

  function alternar() {
    const nuevo = !pausado;
    guardarPausa(nuevo);
    setSinRespuestaCon(null);
    // Al reanudar, refresca ya en vez de esperar al siguiente ciclo.
    if (!nuevo) {
      esperandoDesde.current = Date.now();
      void servidorResponde(intervaloMs(segundos) - TIC_MS).then((ok) => ok && router.refresh());
    }
  }

  const { estado, texto } = estadoRefresco({
    segundos,
    pausado,
    sinRespuesta: sinRespuestaCon === datos,
    datos_ms: datos,
    zona,
  });

  return (
    <span className="refresco">
      <span data-refresco={estado} className={estado === "sin-respuesta" ? "refresco-aviso" : undefined}>
        {texto}
      </span>
      <span role="status" className="solo-lector">
        {estado === "sin-respuesta" ? texto : ""}
      </span>
      <button type="button" className="secundario pequeno" onClick={alternar}>
        {pausado ? "Reanudar la actualización" : "Pausar la actualización"}
      </button>
    </span>
  );
}
