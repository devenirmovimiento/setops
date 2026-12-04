"use client";

import { useLinkStatus } from "next/link";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { Esqueleto, TEXTO_CARGANDO } from "./esqueleto";

/** Lo que tarda en salir el esqueleto: una navegación rápida no llega a parpadear. */
export const RETRASO_ESQUELETO_MS = 150;

// Cuántos enlaces están esperando su página (normalmente, uno o ninguno).
let esperando = 0;
const oyentes = new Set<() => void>();

function contar(cambio: 1 | -1) {
  esperando += cambio;
  for (const avisar of oyentes) avisar();
}

function suscribir(avisar: () => void): () => void {
  oyentes.add(avisar);
  return () => void oyentes.delete(avisar);
}

/**
 * Va dentro de cada `<Link>` (lo pone `enlace.tsx`): mientras ese enlace navega, lo apunta.
 * No pinta nada. De maquetación, para que el esqueleto se quite en la misma pintada en la
 * que llega la página nueva.
 */
export function SenalNavegacion() {
  const { pending } = useLinkStatus();
  useLayoutEffect(() => {
    if (!pending) return;
    contar(1);
    return () => contar(-1);
  }, [pending]);
  return null;
}

/**
 * Señal de navegación interna, una sola en el layout: si la página tarda, enseña el
 * esqueleto en lugar de la anterior y lo anuncia a los lectores de pantalla. No es un
 * `loading.tsx` a propósito: con él Next manda la primera carga por partes, y se pierden
 * los 404, las redirecciones del servidor y el uso sin JavaScript.
 */
export function EsperaNavegacion() {
  const navegando = useSyncExternalStore(
    suscribir,
    () => esperando > 0,
    () => false,
  );
  const [pasadoElRetraso, setPasadoElRetraso] = useState(false);
  useEffect(() => {
    if (!navegando) return;
    const t = setTimeout(() => setPasadoElRetraso(true), RETRASO_ESQUELETO_MS);
    return () => {
      clearTimeout(t);
      setPasadoElRetraso(false);
    };
  }, [navegando]);
  const visible = navegando && pasadoElRetraso;
  return (
    <>
      {/* Siempre en la página: una región viva que aparece ya llena no se anuncia. */}
      <p role="status" className="solo-lector anuncio-navegacion">
        {visible ? TEXTO_CARGANDO : ""}
      </p>
      {visible ? <Esqueleto /> : null}
    </>
  );
}
