"use client";

// Enlaza el esquema de conexión con su tabla (bloque «Esquema de conexión» de /placas/<id>):
// al señalar o enfocar un cable, un sensor o una salida en el dibujo se resalta su fila, y al
// revés. Trabaja sobre los `data-*` que ya trae el HTML del servidor (el SVG con `marcas` de
// src/lib/cableado/svg.ts y las filas de esquema.tsx); qué se resalta lo decide
// src/lib/cableado/enlace.ts. Sin JavaScript el dibujo y la tabla se ven igual, y el enlace
// de cada fila sigue llevando a su cable (`:target`).
//
// Con teclado: el dibujo es una imagen (`role="img"`) y no tiene nada enfocable dentro, así
// que se recorre desde su marco con las flechas; cada fila de la tabla tiene además su enlace.

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { mismoSenalado, seResalta, vecino, type Marcas, type Senalado } from "@/lib/cableado/enlace";

const MARCADOS = "[data-cable],[data-componente]";

function marcasDe(el: Element): Marcas {
  const d = (el as HTMLElement | SVGElement).dataset;
  return { cable: d.cable, de: d.de, a: d.a, componente: d.componente };
}

function senaladoDe(el: Element | null): Senalado | null {
  if (!el) return null;
  const { cable, componente } = marcasDe(el);
  if (cable !== undefined) return { cable };
  return componente !== undefined ? { componente } : null;
}

export function EsquemaEnlazado({ esquema, tabla, children }: { esquema: ReactNode; tabla: ReactNode; children?: ReactNode }) {
  const raiz = useRef<HTMLDivElement>(null);
  const aviso = useRef<HTMLParagraphElement>(null);
  /** Lo que el puntero tiene debajo; manda sobre lo fijado. */
  const [encima, setEncima] = useState<Senalado | null>(null);
  /** Lo fijado con el foco, las flechas o un clic. */
  const [fijo, setFijo] = useState<Senalado | null>(null);
  const senalado = encima ?? fijo;

  // Tras cada pintado (el SVG llega entero del servidor en cada refresco y pierde sus marcas):
  // pone `data-resaltado` a lo que toca y dice en texto qué está señalado.
  useEffect(() => {
    const contenedor = raiz.current;
    if (!contenedor) return;
    const elementos = [...contenedor.querySelectorAll(MARCADOS)];
    let extremos: { de: string; a: string } | undefined;
    let texto = "";
    if (senalado) {
      const propio = elementos.find((el) => el instanceof SVGElement && mismoSenalado(senaladoDe(el), senalado) && el.hasAttribute("data-texto"));
      texto = propio?.getAttribute("data-texto") ?? "";
      if ("cable" in senalado && propio) {
        const m = marcasDe(propio);
        if (m.de !== undefined && m.a !== undefined) extremos = { de: m.de, a: m.a };
      }
    }
    for (const el of elementos) {
      if (seResalta(senalado, marcasDe(el), extremos)) el.setAttribute("data-resaltado", "");
      else el.removeAttribute("data-resaltado");
    }
    if (aviso.current) aviso.current.textContent = texto ? `Señalado: ${texto}` : "";
  });

  const marcado = (objetivo: EventTarget | null): Element | null => {
    const el = objetivo instanceof Element ? objetivo.closest(MARCADOS) : null;
    return el && raiz.current?.contains(el) ? el : null;
  };

  const alPasar = (e: PointerEvent) => {
    const nuevo = senaladoDe(marcado(e.target));
    setEncima((antes) => (mismoSenalado(antes, nuevo) ? antes : nuevo));
  };

  const alEnfocar = (e: FocusEvent) => {
    const nuevo = senaladoDe(marcado(e.target));
    // El marco del dibujo no está marcado: al enfocarlo se conserva lo que hubiera.
    if (nuevo) setFijo(nuevo);
  };

  const alDesenfocar = (e: FocusEvent) => {
    if (!(e.relatedTarget instanceof Node) || !raiz.current?.contains(e.relatedTarget)) setFijo(null);
  };

  const alPulsar = (e: MouseEvent) => {
    const el = marcado(e.target);
    if (!(el instanceof SVGElement)) return;
    const nuevo = senaladoDe(el);
    setFijo(nuevo);
    // La fila del cable, o la primera del componente, a la vista.
    const filas = [...(raiz.current?.querySelectorAll("tr[data-cable]") ?? [])];
    filas.find((f) => seResalta(nuevo, marcasDe(f)))?.scrollIntoView({ block: "nearest" });
  };

  const alTeclear = (e: KeyboardEvent) => {
    const marco = e.target instanceof HTMLElement && e.target.hasAttribute("data-esquema-teclado") ? e.target : null;
    if (!marco) return;
    if (e.key === "Escape") {
      setFijo(null);
      return;
    }
    if (e.key === "Enter") {
      const fila = raiz.current?.querySelector<HTMLElement>("tr[data-resaltado] a");
      if (fila) {
        e.preventDefault();
        fila.focus();
      }
      return;
    }
    const paso = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (paso === 0 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    // Primero los componentes y después los cables, en el orden del dibujo y de la tabla.
    const orden = [...marco.querySelectorAll("g[data-componente]"), ...marco.querySelectorAll("path[data-cable]")];
    const actual = orden.findIndex((el) => mismoSenalado(senaladoDe(el), fijo));
    const indice = e.key === "Home" ? 0 : e.key === "End" ? orden.length - 1 : vecino(orden, actual, paso as 1 | -1);
    const elegido = orden[indice];
    if (!elegido) return;
    setFijo(senaladoDe(elegido));
    elegido.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <div
      ref={raiz}
      className="esquema-enlazado pila"
      onPointerOver={alPasar}
      onPointerLeave={() => setEncima(null)}
      onFocus={alEnfocar}
      onBlur={alDesenfocar}
      onClick={alPulsar}
      onKeyDown={alTeclear}
    >
      {esquema}
      <p ref={aviso} className="meta senalado-esquema" role="status" data-senalado />
      {children}
      {tabla}
    </div>
  );
}
