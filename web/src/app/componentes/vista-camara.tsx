"use client";

// Lo que ve la cámara de una caja: una foto que se renueva sola cada pocos segundos mientras la
// pestaña está a la vista. No es vídeo: una foto 4K cada 5 s enseña un cultivo igual de bien y
// no satura ni la red ni la máquina de la web. Tocarla la abre
// en el visor (visor-imagen.tsx), sin salir de la web, a toda resolución.

import { useEffect, useRef, useState } from "react";
import { formatearFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";
import { Aviso } from "./aviso";
import { VisorImagen } from "./visor-imagen";

/** Pide una foto a la web; si no la da, lanza el motivo que se puede enseñar. */
async function traerFoto(ruta: string, signal: AbortSignal): Promise<Blob> {
  const r = await fetch(conRutaBase(ruta), { cache: "no-store", signal });
  if (r.ok) return r.blob();
  const cuerpo = (await r.json().catch(() => null)) as { mensaje?: string } | null;
  throw new Error(cuerpo?.mensaje ?? "La web no ha podido traer la foto.");
}

const motivo = (e: unknown) => (e instanceof TypeError ? "No hay conexión con la web." : (e as Error).message);
const ahora = () => formatearFecha(new Date(), "horaSegundos");

/** Cada cuánto se pide otra foto, desde que llega la anterior: en la caja, y en el Panel, donde puede haber varias. */
const PERIODO_MS = 5_000;
const PERIODO_PANEL_MS = 20_000;

/** `enPanel`: la de la tarjeta de la caja en el Panel, sin la explicación. */
export function VistaCamara({ estacionId, nombre, enPanel = false }: { estacionId: number; nombre: string; enPanel?: boolean }) {
  const [foto, setFoto] = useState<{ src: string; hora: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const objeto = useRef<string | null>(null);
  const [abierto, setAbierto] = useState(false);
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
        const src = URL.createObjectURL(await traerFoto(`${ruta}?tam=vista`, corte.signal));
        if (corte.signal.aborted) return URL.revokeObjectURL(src);
        if (objeto.current) URL.revokeObjectURL(objeto.current);
        objeto.current = src;
        setFoto({ src, hora: ahora() });
        setError(null);
      } catch (e) {
        if (corte.signal.aborted) return;
        setError(motivo(e));
      } finally {
        pidiendo = false;
        if (!corte.signal.aborted) espera = setTimeout(pedir, enPanel ? PERIODO_PANEL_MS : PERIODO_MS);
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
  }, [ruta, enPanel]);

  return (
    <div className="vista-camara" data-vista-camara={foto ? "foto" : error ? "error" : "cargando"}>
      <a
        href={conRutaBase(ruta)}
        aria-label={`Ampliar la foto de la cámara de ${nombre}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          if (foto) setAbierto(true);
        }}
      >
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
      {enPanel ? null : (
        <p className="meta">
          {foto && !error ? `De las ${foto.hora}. ` : ""}Se renueva sola cada pocos segundos; tócala para ampliarla.
        </p>
      )}
      {abierto && foto ? <VisorCamara ruta={ruta} nombre={nombre} previa={foto} alCerrar={() => setAbierto(false)} /> : null}
    </div>
  );
}

/** El visor con la foto de ahora a toda resolución; mientras llega, la reducida que ya se veía. */
function VisorCamara({
  ruta,
  nombre,
  previa,
  alCerrar,
}: {
  ruta: string;
  nombre: string;
  previa: { src: string; hora: string };
  alCerrar: () => void;
}) {
  const [entera, setEntera] = useState<{ src: string; hora: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const corte = new AbortController();
    let src: string | null = null;
    traerFoto(ruta, corte.signal).then(
      (datos) => {
        if (corte.signal.aborted) return;
        src = URL.createObjectURL(datos);
        setEntera({ src, hora: ahora() });
      },
      (e: unknown) => {
        if (!corte.signal.aborted) setError(motivo(e));
      },
    );
    return () => {
      corte.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [ruta]);
  const foto = entera ?? previa;
  return (
    <VisorImagen
      titulo={`Cámara de ${nombre} · ${foto.hora}`}
      src={foto.src}
      alt={`Lo que ve la cámara de ${nombre}`}
      descarga={entera?.src ?? ruta}
      nombreDescarga={`setops-camara-${foto.hora.replaceAll(":", "")}.jpg`}
      aviso={error ? <p>No ha llegado a toda resolución: {error}</p> : entera ? null : <p>Trayéndola a toda resolución…</p>}
      alCerrar={alCerrar}
    />
  );
}
