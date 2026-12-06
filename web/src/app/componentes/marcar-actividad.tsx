"use client";

import { useEffect } from "react";
import { COOKIE_ACTIVIDAD } from "@/lib/navegacion";

/** Un año: la cookie es una preferencia del dispositivo, como el tema. */
const UN_ANO_S = 365 * 86_400;
/** Cada cuánto se renueva lo visto mientras la página sigue abierta. */
const RENOVAR_MS = 60_000;

/**
 * Recuerda en una cookie que se está mirando la actividad: `corte.visto` (segundos Unix,
 * src/lib/centro-actividad.ts, `MarcaActividad`). `visto` es la hora de los datos del
 * servidor (no la del navegador) más lo que lleva abierta; `corte`, desde dónde separa lo
 * nuevo esta visita. Se escribe al entrar (la barra deja de marcar novedades en la carga
 * siguiente), cada minuto y al salir: mientras la visita siga, el servidor sigue separando
 * lo nuevo con el mismo corte aunque la página se refresque. Sin JavaScript no se recuerda
 * nada y cuenta como nuevo lo de las últimas 24 h.
 */
export function MarcarActividad({ corte, visto }: { corte: number; visto: number }) {
  useEffect(() => {
    const desde = Date.now();
    const guardar = () => {
      const ahora = Math.floor(visto + (Date.now() - desde) / 1000);
      document.cookie = `${COOKIE_ACTIVIDAD}=${Math.floor(corte)}.${ahora}; path=/; max-age=${UN_ANO_S}; samesite=lax`;
    };
    guardar();
    const intervalo = window.setInterval(guardar, RENOVAR_MS);
    window.addEventListener("pagehide", guardar);
    return () => {
      window.clearInterval(intervalo);
      window.removeEventListener("pagehide", guardar);
      guardar();
    };
  }, [corte, visto]);
  return null;
}
