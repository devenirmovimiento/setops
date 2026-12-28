"use client";

// Lo que ve la cámara de una caja: una foto que se renueva sola cada pocos segundos mientras la
// pestaña está a la vista. No es vídeo: una foto 4K cada 5 s enseña un cultivo igual de bien y
// no satura ni la red ni la máquina de la web. Tocarla abre la foto entera, a toda resolución.

import { useEffect, useRef, useState } from "react";
import { formatearFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";
import { Aviso } from "./aviso";

/** Cada cuánto se pide otra foto, desde que llega la anterior. */
const PERIODO_MS = 5_000;

export function VistaCamara({ estacionId, nombre }: { estacionId: number; nombre: string }) {
  const [foto, setFoto] = useState<{ src: string; hora: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const objeto = useRef<string | null>(null);
  const ruta = `/estaciones/${estacionId}/camara`;

  useEffect(() => {
    const corte = new AbortController();
    let espera: ReturnType<typeof setTimeout> | undefined;
    let pidiendo = false;
    const pedir = async () => {
      clearTimeout(espera);
      if (pidiendo || document.hidden) return;
      pidiendo = true;
      try {
        const r = await fetch(conRutaBase(`${ruta}?tam=vista`), { cache: "no-store", signal: corte.signal });
        if (!r.ok) {
          const cuerpo = (await r.json().catch(() => null)) as { mensaje?: string } | null;
          throw new Error(cuerpo?.mensaje ?? "La web no ha podido traer la foto.");
        }
        const src = URL.createObjectURL(await r.blob());
        if (corte.signal.aborted) return URL.revokeObjectURL(src);
        if (objeto.current) URL.revokeObjectURL(objeto.current);
        objeto.current = src;
        setFoto({ src, hora: formatearFecha(new Date(), "horaSegundos") });
        setError(null);
      } catch (e) {
        if (corte.signal.aborted) return;
        setError(e instanceof TypeError ? "No hay conexión con la web." : (e as Error).message);
      } finally {
        pidiendo = false;
        if (!corte.signal.aborted) espera = setTimeout(pedir, PERIODO_MS);
      }
    };
    void pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      corte.abort();
      clearTimeout(espera);
      document.removeEventListener("visibilitychange", pedir);
      if (objeto.current) URL.revokeObjectURL(objeto.current);
      objeto.current = null;
    };
  }, [ruta]);

  return (
    <div className="vista-camara" data-vista-camara={foto ? "foto" : error ? "error" : "cargando"}>
      <a href={conRutaBase(ruta)} target="_blank" rel="noreferrer" aria-label={`Abrir a toda resolución la foto de la cámara de ${nombre}`}>
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element -- foto en vivo servida por la propia web, con sesión
          <img src={conRutaBase(foto.src)} alt={`Lo que ve la cámara de ${nombre}`} />
        ) : (
          <span className="vista-camara-hueco">{error ? "Sin imagen" : "Pidiendo la foto…"}</span>
        )}
      </a>
      {error ? (
        <Aviso tono="aviso" como="p" data-camara-error>
          {error}
          {foto ? ` La foto es de las ${foto.hora}.` : ""}
        </Aviso>
      ) : null}
      <p className="meta">
        {foto && !error ? `De las ${foto.hora}. ` : ""}Se renueva sola cada pocos segundos; tócala para verla a toda resolución.
      </p>
    </div>
  );
}
