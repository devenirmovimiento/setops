"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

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

/**
 * Vuelve a pedir la página al servidor cada `segundos` para mostrar el estado al día.
 * docs/api.md pide no consultar /api/estado más de una vez cada 5 s por estación.
 *
 * La hora de la última actualización no es una región viva (`aria-live`): cambiaría cada
 * pocos segundos y un lector de pantalla no dejaría de leerla. El botón pausa y reanuda
 * la actualización, para leer o rellenar un formulario sin que la página se mueva.
 */
export function AutoRefresco({ segundos }: { segundos: number }) {
  const router = useRouter();
  const [actualizado, setActualizado] = useState<string | null>(null);
  // En el servidor no hay preferencia guardada: se pinta sin pausa y se corrige al hidratar.
  const pausado = useSyncExternalStore(suscribir, leerPausa, () => false);

  useEffect(() => {
    const marcar = () => setActualizado(new Date().toLocaleTimeString("es-ES"));
    // En pausa la hora se queda en la de los datos que se ven.
    if (pausado) return;
    marcar();
    const t = setInterval(() => {
      router.refresh();
      marcar();
    }, Math.max(5, segundos) * 1000);
    return () => clearInterval(t);
  }, [router, segundos, pausado]);

  function alternar() {
    const nuevo = !pausado;
    guardarPausa(nuevo);
    // Al reanudar, refresca ya en vez de esperar al siguiente ciclo.
    if (!nuevo) router.refresh();
  }

  return (
    <span className="refresco">
      {actualizado ? (
        <span data-refresco={pausado ? "pausado" : "activo"}>
          {pausado ? `Actualización en pausa · datos de las ${actualizado}` : `Se actualiza cada ${segundos} s · ${actualizado}`}
        </span>
      ) : null}
      <button type="button" className="secundario pequeno" onClick={alternar}>
        {pausado ? "Reanudar la actualización" : "Pausar la actualización"}
      </button>
    </span>
  );
}
