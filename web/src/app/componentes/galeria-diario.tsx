"use client";

// Galería de las fotos de un cultivo (pestaña Diario): una rejilla de miniaturas por fecha,
// en tramos por fase, cada una con su día de cultivo y su anotación. Al pulsar una se abre
// el visor a pantalla completa, un <dialog> modal como el de confirmación (usar-modal.ts):
// flechas para pasar, Escape para cerrar, deslizar en el móvil, y el foco vuelve a la
// miniatura al cerrar. «Ver la evolución» abre el visor en la primera y las pasa solas a
// ritmo fijo; con «reducir movimiento» no arranca sola, hay que darle a «Reproducir».
//
// Sin JavaScript, cada miniatura es un enlace a la foto original y «Comparar» sigue
// funcionando: es un enlace que cambia el `?comparar=` de la URL.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import Link from "./enlace";
import { Boton } from "./boton";
import { useModal } from "./usar-modal";

/** Lo que la galería sabe de cada foto, ya listo para pintar. */
export interface FotoVista {
  id: number;
  ancho: number;
  alto: number;
  /** Ancho y alto de la miniatura en la rejilla, en píxeles CSS. */
  miniAncho: number;
  miniAlto: number;
  /** URL de la miniatura y de la original. */
  mini: string;
  original: string;
  /** Momento de su anotación, segundos Unix. */
  ts: number;
  dia: number;
  fase: string;
  /** Fecha y hora ya formateadas, y en ISO para <time>. */
  fecha: string;
  fechaIso: string;
  /** «Nota», «Cosecha»…, y el texto de su anotación. */
  tipo: string;
  texto: string;
  etiquetas: string[];
  /** «87 % de humedad · 21,4 °C · 650 ppm de CO₂», vacío si no hay histórico. */
  clima: string;
  /** Si el clima es la media de la hora y no una lectura de ese minuto. */
  climaAproximado: boolean;
  /** Ancla de su anotación en el diario. */
  anotacion: string;
  /** Enlace que la elige (o la quita) para comparar, y si está elegida. */
  comparar: string;
  elegida: boolean;
}

/** Tramos seguidos de la misma fase: de `desde` a `hasta` (sin incluir) en `fotos`. */
export interface TramoGaleria {
  fase: string;
  desde: number;
  hasta: number;
}

/** Segundos que se ve cada foto en la evolución. */
export const RITMO_EVOLUCION_MS = 1500;

/** Texto alternativo de una foto. */
export function altFoto(f: Pick<FotoVista, "dia" | "fase" | "tipo" | "texto">): string {
  const texto = f.texto.length > 120 ? `${f.texto.slice(0, 119)}…` : f.texto;
  return `Día ${f.dia}, ${f.fase}: ${f.tipo.toLowerCase()}${texto ? `, «${texto}»` : ""}`;
}

/** Siguiente posición al pasar, sin salirse de la lista. */
export function pasar(actual: number, total: number, paso: -1 | 1): number {
  return Math.min(total - 1, Math.max(0, actual + paso));
}

/** Para saber si ya hay JavaScript (en el servidor, no): nada a lo que suscribirse. */
export const sinSuscripcion = () => () => {};

function prefiereSinMovimiento(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function GaleriaDiario({ fotos, tramos }: { fotos: FotoVista[]; tramos: TramoGaleria[] }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const [evolucion, setEvolucion] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  // Los botones que solo funcionan con JavaScript no se enseñan hasta que lo hay.
  const conJs = useSyncExternalStore(sinSuscripcion, () => true, () => false);

  const abrir = (indice: number, comoEvolucion = false) => {
    setEvolucion(comoEvolucion && !prefiereSinMovimiento());
    setAbierta(indice);
  };

  return (
    <div className="galeria-diario" data-galeria={fotos.length} ref={caja}>
      {fotos.length > 1 ? (
        <p className="fila hueco-2">
          <Boton
            type="button"
            variante="secundario"
            tamano="pequeno"
            hidden={!conJs}
            onClick={() => abrir(0, true)}
            data-ver-evolucion
          >
            Ver la evolución
          </Boton>
        </p>
      ) : null}
      {tramos.map((t) => (
        <section key={`${t.fase}-${t.desde}`} className="galeria-fase" data-fase={t.fase}>
          <h3>
            {t.fase}{" "}
            <span className="meta">
              {t.hasta - t.desde} {t.hasta - t.desde === 1 ? "foto" : "fotos"}
            </span>
          </h3>
          <ul className="galeria-rejilla">
            {fotos.slice(t.desde, t.hasta).map((f, k) => {
              const indice = t.desde + k;
              return (
                <li key={f.id} data-foto={f.id} data-dia={f.dia}>
                  <figure className={f.elegida ? "galeria-foto elegida" : "galeria-foto"}>
                    <a
                      href={f.original}
                      className="galeria-abrir"
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        abrir(indice);
                      }}
                      data-abrir-visor={indice}
                    >
                      {/* La foto sale de la base y pide sesión: no pasa por el optimizador de Next. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={f.mini}
                        width={f.miniAncho}
                        height={f.miniAlto}
                        loading="lazy"
                        decoding="async"
                        alt={altFoto(f)}
                      />
                    </a>
                    <figcaption>
                      <span className="galeria-dia">Día {f.dia}</span>{" "}
                      <time dateTime={f.fechaIso} className="meta">
                        {f.fecha}
                      </time>
                      <Link
                        href={f.comparar}
                        scroll={false}
                        className="galeria-comparar"
                        aria-current={f.elegida ? "true" : undefined}
                        aria-label={`${f.elegida ? "Quitar de la comparación" : "Comparar"} la foto del día ${f.dia}`}
                        data-comparar={f.id}
                      >
                        {f.elegida ? "Elegida" : "Comparar"}
                      </Link>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {abierta !== null ? (
        <VisorFotos
          fotos={fotos}
          inicial={abierta}
          reproducir={evolucion}
          alCerrar={(ultima) => {
            setAbierta(null);
            setEvolucion(false);
            // El foco vuelve a la miniatura de la última foto vista (el <dialog> se desmonta
            // y no siempre lo devuelve solo).
            requestAnimationFrame(() =>
              caja.current?.querySelector<HTMLElement>(`[data-abrir-visor="${ultima}"]`)?.focus(),
            );
          }}
        />
      ) : null}
    </div>
  );
}

/** El visor a pantalla completa. Se abre al montarse; al desmontarse devuelve el foco. */
export function VisorFotos({
  fotos,
  inicial,
  reproducir = false,
  alCerrar,
}: {
  fotos: FotoVista[];
  inicial: number;
  /** Arranca pasando las fotos solas (la evolución). */
  reproducir?: boolean;
  /** Al cerrar, con la posición de la última foto vista. */
  alCerrar: (ultima: number) => void;
}) {
  const ref = useModal();
  const cerrar = useRef<HTMLButtonElement>(null);
  // Al abrir, el foco a «Cerrar» (showModal lo pondría en el primer botón activo).
  useEffect(() => cerrar.current?.focus(), []);
  const [indice, setIndice] = useState(inicial);
  const [enMarcha, setEnMarcha] = useState(reproducir);
  const inicioToque = useRef<{ x: number; y: number } | null>(null);
  const f = fotos[indice];
  const total = fotos.length;

  const ir = useCallback(
    (paso: -1 | 1) => {
      setIndice((i) => pasar(i, total, paso));
    },
    [total],
  );

  // La evolución: una cada RITMO_EVOLUCION_MS, y se para en la última.
  const reproduciendo = enMarcha && indice < total - 1;
  useEffect(() => {
    if (!reproduciendo) return;
    const t = window.setTimeout(() => setIndice((i) => pasar(i, total, 1)), RITMO_EVOLUCION_MS);
    return () => window.clearTimeout(t);
  }, [reproduciendo, indice, total]);

  // La siguiente se pide antes de que haga falta, para que pasar no espere a la red.
  useEffect(() => {
    const siguiente = fotos[indice + 1];
    if (!siguiente) return;
    const img = new Image();
    img.src = siguiente.original;
  }, [fotos, indice]);

  const teclas = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setEnMarcha(false);
      ir(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setEnMarcha(false);
      ir(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setIndice(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setIndice(total - 1);
    }
  };

  const empezarToque = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse") return;
    inicioToque.current = { x: e.clientX, y: e.clientY };
  };
  const acabarToque = (e: PointerEvent<HTMLElement>) => {
    const inicio = inicioToque.current;
    inicioToque.current = null;
    if (!inicio) return;
    const dx = e.clientX - inicio.x;
    const dy = e.clientY - inicio.y;
    // Un deslizamiento claro de lado; si es más vertical, es desplazar la página.
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    setEnMarcha(false);
    ir(dx < 0 ? 1 : -1);
  };

  if (!f) return null;
  return (
    <dialog
      ref={ref}
      className="visor-fotos"
      aria-label="Fotos del cultivo"
      onKeyDown={teclas}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar(indice);
      }}
      data-visor
      data-indice={indice}
    >
      <div className="visor-barra fila fila-extremos">
        <p className="visor-posicion" aria-live="polite" data-posicion>
          Foto {indice + 1} de {total} · día {f.dia}
        </p>
        <div className="visor-botones fila">
          <Boton
            type="button"
            variante="secundario"
            tamano="pequeno"
            onClick={() => ir(-1)}
            disabled={indice === 0}
            data-anterior
          >
            <span aria-hidden="true">←</span> Anterior
          </Boton>
          <Boton
            type="button"
            variante="secundario"
            tamano="pequeno"
            onClick={() => ir(1)}
            disabled={indice === total - 1}
            data-siguiente
          >
            Siguiente <span aria-hidden="true">→</span>
          </Boton>
          {total > 1 ? (
            <Boton
              type="button"
              variante="secundario"
              tamano="pequeno"
              aria-pressed={reproduciendo}
              onClick={() => {
                // Desde la última, vuelve a empezar.
                if (!reproduciendo && indice >= total - 1) setIndice(0);
                setEnMarcha(!reproduciendo);
              }}
              data-reproducir
            >
              {reproduciendo ? "Pausar" : "Reproducir"}
            </Boton>
          ) : null}
          <Boton type="button" tamano="pequeno" onClick={() => alCerrar(indice)} ref={cerrar} data-cerrar-visor>
            Cerrar
          </Boton>
        </div>
      </div>
      <figure className="visor-figura" onPointerDown={empezarToque} onPointerUp={acabarToque} onPointerCancel={() => (inicioToque.current = null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={f.id} src={f.original} width={f.ancho} height={f.alto} alt={altFoto(f)} draggable={false} />
        <figcaption className="visor-pie">
          <p>
            <time dateTime={f.fechaIso}>{f.fecha}</time> · <strong>día {f.dia}</strong> · {f.fase}
          </p>
          <p>
            <span className="meta">{f.tipo}</span>
            {f.texto ? <> · {f.texto}</> : null}
          </p>
          {f.etiquetas.length > 0 ? (
            <ul className="etiquetas-anotacion" aria-label="Etiquetas">
              {f.etiquetas.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : null}
          <p className="meta" data-clima-foto>
            {f.clima
              ? `En la caja: ${f.clima}${f.climaAproximado ? " (media de esa hora)" : ""}.`
              : "Sin lecturas de la caja de ese momento."}
          </p>
          <p className="meta">
            <a href={f.anotacion} onClick={() => alCerrar(indice)}>
              Ir a la anotación
            </a>{" "}
            ·{" "}
            <a href={f.original} target="_blank" rel="noopener">
              Abrir la original
            </a>
          </p>
        </figcaption>
      </figure>
    </dialog>
  );
}
