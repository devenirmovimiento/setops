"use client";

// El visor de una imagen suelta, a pantalla completa y sin salir de la web: lo que ve la cámara de
// una caja (vista-camara.tsx) y las fotos automáticas de un cultivo (capturas-recientes.tsx). Un
// <dialog> modal como el de la galería del diario (`VisorFotos`), del que toma el aspecto. Con
// «Tamaño real» la imagen se ve píxel a píxel y se desplaza; con varias, se pasan con sus
// botones o con las flechas.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { conRutaBase } from "@/lib/ruta-base";
import { Boton, BotonEnlace } from "./boton";
import { useModal } from "./usar-modal";

export function VisorImagen({
  titulo,
  src,
  alt,
  descarga,
  nombreDescarga,
  aviso,
  posicion,
  alPasar,
  alCerrar,
}: {
  titulo: string;
  src: string;
  alt: string;
  /** De dónde se descarga, y con qué nombre. */
  descarga: string;
  nombreDescarga: string;
  /** Algo que decir debajo. */
  aviso?: ReactNode;
  /** Con varias imágenes, cuál es de cuántas. */
  posicion?: { indice: number; total: number };
  alPasar?: (paso: -1 | 1) => void;
  alCerrar: () => void;
}) {
  const ref = useModal();
  const [real, setReal] = useState(false);
  const marco = useRef<HTMLDivElement>(null);
  const hay = (paso: -1 | 1) =>
    posicion !== undefined && posicion.indice + paso >= 0 && posicion.indice + paso < posicion.total;

  // A tamaño real se empieza por el centro, que es donde suele estar lo que se mira.
  useEffect(() => {
    const m = marco.current;
    if (!real || !m) return;
    m.scrollLeft = (m.scrollWidth - m.clientWidth) / 2;
    m.scrollTop = (m.scrollHeight - m.clientHeight) / 2;
  }, [real]);

  const teclas = (e: KeyboardEvent<HTMLDialogElement>) => {
    // A tamaño real las flechas desplazan la imagen.
    if (real || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const paso = e.key === "ArrowLeft" ? -1 : 1;
    if (!hay(paso)) return;
    e.preventDefault();
    alPasar?.(paso);
  };

  return (
    <dialog
      ref={ref}
      className="visor-fotos"
      aria-label={titulo}
      onKeyDown={teclas}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
      data-visor-imagen
    >
      <div className="fila fila-extremos">
        <p className="visor-posicion" aria-live="polite">
          {titulo}
        </p>
        <div className="visor-botones fila">
          {posicion && posicion.total > 1 ? (
            <>
              <Boton type="button" variante="secundario" tamano="pequeno" disabled={!hay(-1)} onClick={() => alPasar?.(-1)}>
                <span aria-hidden="true">←</span> Anterior
              </Boton>
              <Boton type="button" variante="secundario" tamano="pequeno" disabled={!hay(1)} onClick={() => alPasar?.(1)}>
                Siguiente <span aria-hidden="true">→</span>
              </Boton>
            </>
          ) : null}
          <Boton type="button" variante="secundario" tamano="pequeno" aria-pressed={real} onClick={() => setReal(!real)}>
            Tamaño real
          </Boton>
          <BotonEnlace href={descarga} nativo download={nombreDescarga} variante="secundario" tamano="pequeno">
            Descargar
          </BotonEnlace>
          <Boton type="button" tamano="pequeno" onClick={alCerrar} data-autofoco>
            Cerrar
          </Boton>
        </div>
      </div>
      <figure className="visor-figura">
        <div
          className="visor-marco"
          data-real={real ? "" : undefined}
          ref={marco}
          tabIndex={real ? 0 : undefined}
          role={real ? "group" : undefined}
          aria-label={real ? "Imagen a tamaño real; se desplaza" : undefined}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión */}
          <img src={conRutaBase(src)} alt={alt} draggable={false} />
        </div>
        {aviso ? <figcaption className="visor-pie">{aviso}</figcaption> : null}
      </figure>
    </dialog>
  );
}
