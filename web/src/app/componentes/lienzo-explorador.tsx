"use client";

// Capa cliente de una gráfica del explorador (mejora progresiva sobre el SVG del servidor):
// - lectura: al mover el puntero o tocar, una línea vertical, un punto por caja y una
//   etiqueta con la hora, el valor de cada caja y el texto de la marca más cercana;
// - acercar: arrastrando en horizontal se elige un tramo y la página navega a él (el
//   acercamiento va en la dirección, `z=desde-hasta`); con teclado se hace con los botones
//   de la página, que son enlaces;
// - descargar la gráfica como PNG o SVG, con sus estilos puestos dentro del archivo.
// En el servidor y sin JavaScript solo es un contenedor alrededor del SVG. La capa es
// decorativa (aria-hidden): la alternativa accesible son el resumen en texto y la tabla.

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { tramoArrastrado } from "@/lib/explorador";
import { fechaHora, puntoMasCercano, type PuntoSerie } from "@/lib/grafica";
import type { GeometriaLectura } from "./lectura-grafica";
import { Boton } from "@/app/componentes/boton";

interface Props {
  geometria: GeometriaLectura;
  series: { nombre: string; indice: number; puntos: PuntoSerie[] }[];
  /** Marcas ya colocadas (`x` en unidades del viewBox). */
  marcas: { t: number; x: number; texto: string }[];
  unidad: string;
  decimales: number;
  zona: string;
  /** Dirección de la página sin acercamiento; sin ella no se puede acercar arrastrando. */
  hrefZoom?: string;
  /** Título que se escribe en la imagen descargada y nombre del archivo (sin extensión). */
  titulo: string;
  archivo: string;
  children: ReactNode;
}

interface Lectura {
  t: number;
  x: number;
  valores: { nombre: string; indice: number; v: number; y: number }[];
  marca: string | null;
}

/** A menos de estas unidades del viewBox, el puntero «señala» una marca. */
const CERCA_DE_MARCA = 6;

/** Propiedades de dibujo que se copian a cada elemento del SVG descargado. */
const PROPIEDADES = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linejoin",
  "stroke-linecap",
  "stroke-opacity",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
] as const;

/** Alto de la cabecera que lleva el título en el archivo descargado. */
const CABECERA = 24;

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

const sinSuscripcion = () => () => {};

/**
 * El SVG de la gráfica como archivo suelto: una copia con los estilos de la página puestos
 * en cada elemento (fuera de la web no hay hoja de estilos), el fondo del tema y el título.
 */
function svgSuelto(original: SVGSVGElement, titulo: string): { texto: string; ancho: number; alto: number } {
  const copia = original.cloneNode(true) as SVGSVGElement;
  const de = original.querySelectorAll("*");
  const a = copia.querySelectorAll("*");
  de.forEach((elemento, i) => {
    const estilo = getComputedStyle(elemento);
    const destino = a[i];
    for (const propiedad of PROPIEDADES) {
      const valor = estilo.getPropertyValue(propiedad);
      if (valor) destino.setAttribute(propiedad, valor);
    }
    destino.removeAttribute("class");
  });
  const caja = original.viewBox.baseVal;
  const figura = original.closest("figure");
  const estiloFigura = getComputedStyle(figura ?? original);
  const xmlns = "http://www.w3.org/2000/svg";
  const fondo = document.createElementNS(xmlns, "rect");
  fondo.setAttribute("x", "0");
  fondo.setAttribute("y", String(-CABECERA));
  fondo.setAttribute("width", String(caja.width));
  fondo.setAttribute("height", String(caja.height + CABECERA));
  fondo.setAttribute("fill", estiloFigura.backgroundColor);
  const rotulo = document.createElementNS(xmlns, "text");
  rotulo.setAttribute("x", "12");
  rotulo.setAttribute("y", String(-CABECERA + 16));
  rotulo.setAttribute("fill", estiloFigura.color);
  rotulo.setAttribute("font-family", estiloFigura.fontFamily);
  rotulo.setAttribute("font-size", "13");
  rotulo.setAttribute("font-weight", "600");
  rotulo.textContent = titulo;
  copia.prepend(fondo, rotulo);
  copia.setAttribute("xmlns", xmlns);
  copia.setAttribute("viewBox", `0 ${-CABECERA} ${caja.width} ${caja.height + CABECERA}`);
  copia.setAttribute("width", String(caja.width));
  copia.setAttribute("height", String(caja.height + CABECERA));
  copia.removeAttribute("class");
  copia.removeAttribute("aria-describedby");
  return { texto: new XMLSerializer().serializeToString(copia), ancho: caja.width, alto: caja.height + CABECERA };
}

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function LienzoExplorador({ geometria: g, series, marcas, unidad, decimales, zona, hrefZoom, titulo, archivo, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [lectura, setLectura] = useState<Lectura | null>(null);
  /** Arrastre en curso: dónde empezó y por dónde va, en unidades del viewBox. */
  const [arrastre, setArrastre] = useState<{ x0: number; x1: number } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  // Los botones de descarga solo valen con JavaScript: en el HTML del servidor no salen.
  const conJs = useSyncExternalStore(
    sinSuscripcion,
    () => true,
    () => false,
  );

  const duracion = g.hasta_s - g.desde_s;
  const xDe = (t: number) => g.x0 + ((t + g.cubo_s / 2 - g.desde_s) / duracion) * (g.x1 - g.x0);
  const yDe = (v: number) => g.y0 + (1 - (v - g.min) / (g.max - g.min)) * (g.y1 - g.y0);

  /** Posición del puntero en unidades del viewBox, o `null` si el lienzo aún no tiene tamaño. */
  function xDelPuntero(e: PointerEvent<HTMLDivElement>): number | null {
    const svg = ref.current?.querySelector("svg");
    const caja = svg?.getBoundingClientRect();
    if (!caja || caja.width === 0 || !(duracion > 0)) return null;
    return ((e.clientX - caja.left) / caja.width) * g.ancho;
  }

  function leer(x: number) {
    if (x < g.x0 || x > g.x1) {
      setLectura(null);
      return;
    }
    const instante = g.desde_s + ((x - g.x0) / (g.x1 - g.x0)) * duracion - g.cubo_s / 2;
    // A más de un cubo del puntero no hay dato de ese instante: es un hueco.
    const cercanos = series.map((s) => ({ s, p: puntoMasCercano(s.puntos, instante, g.cubo_s) }));
    const primero = cercanos.find((c) => c.p !== null)?.p ?? null;
    const marca = marcas
      .filter((m) => Math.abs(m.x - x) <= CERCA_DE_MARCA)
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
    if (!primero && !marca) {
      setLectura(null);
      return;
    }
    const t = primero?.t ?? marca.t;
    setLectura({
      t,
      x: primero ? xDe(primero.t) : marca.x,
      valores: cercanos.flatMap(({ s, p }) => (p ? [{ nombre: s.nombre, indice: s.indice, v: p.v, y: yDe(p.v) }] : [])),
      marca: marca ? marca.texto : null,
    });
  }

  function alBajar(e: PointerEvent<HTMLDivElement>) {
    const x = xDelPuntero(e);
    if (x === null) return;
    leer(x);
    if (!hrefZoom || e.button !== 0 || x < g.x0 || x > g.x1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastre({ x0: x, x1: x });
  }

  function alMover(e: PointerEvent<HTMLDivElement>) {
    const x = xDelPuntero(e);
    if (x === null) return;
    if (arrastre) setArrastre({ x0: arrastre.x0, x1: Math.min(g.x1, Math.max(g.x0, x)) });
    leer(x);
  }

  function alSoltar() {
    if (!arrastre || !hrefZoom) return;
    setArrastre(null);
    const fraccion = (x: number) => (x - g.x0) / (g.x1 - g.x0);
    const tramo = tramoArrastrado({ desde_s: g.desde_s, hasta_s: g.hasta_s }, fraccion(arrastre.x0), fraccion(arrastre.x1));
    if (tramo) router.push(`${hrefZoom}&z=${tramo.desde_s}-${tramo.hasta_s}`, { scroll: false });
  }

  async function bajar(formato: "svg" | "png") {
    const original = ref.current?.querySelector("svg");
    if (!original) return;
    setFallo(null);
    try {
      const { texto, ancho, alto } = svgSuelto(original, titulo);
      const svg = new Blob([texto], { type: "image/svg+xml;charset=utf-8" });
      if (formato === "svg") {
        descargar(svg, `${archivo}.svg`);
        return;
      }
      const url = URL.createObjectURL(svg);
      try {
        const imagen = new Image();
        await new Promise<void>((bien, mal) => {
          imagen.onload = () => bien();
          imagen.onerror = () => mal(new Error("imagen"));
          imagen.src = url;
        });
        // Al doble de tamaño, para que no salga borrosa.
        const lienzo = document.createElement("canvas");
        lienzo.width = ancho * 2;
        lienzo.height = alto * 2;
        const contexto = lienzo.getContext("2d");
        if (!contexto) throw new Error("lienzo");
        contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
        const png = await new Promise<Blob | null>((bien) => lienzo.toBlob(bien, "image/png"));
        if (!png) throw new Error("png");
        descargar(png, `${archivo}.png`);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      setFallo("No se ha podido generar la imagen en este navegador. Prueba con SVG.");
    }
  }

  // La etiqueta se ancla al lado izquierdo o derecho de la línea según dónde quepa.
  const izquierda = lectura ? lectura.x > (g.x0 + g.x1) / 2 : false;
  const seleccion = arrastre ? { x: Math.min(arrastre.x0, arrastre.x1), ancho: Math.abs(arrastre.x1 - arrastre.x0) } : null;

  return (
    <>
      <div
        ref={ref}
        className={`lienzo-grafica lienzo-explorador${hrefZoom ? " con-zoom" : ""}`}
        onPointerDown={alBajar}
        onPointerMove={alMover}
        onPointerUp={alSoltar}
        onPointerCancel={() => setArrastre(null)}
        onPointerLeave={(e) => {
          // Con el dedo la lectura se queda hasta el siguiente toque.
          if (e.pointerType === "mouse" && !arrastre) setLectura(null);
        }}
      >
        {children}
        {lectura || seleccion ? (
          <div className="capa-lectura" aria-hidden="true">
            <svg viewBox={`0 0 ${g.ancho} ${g.alto}`} preserveAspectRatio="xMidYMid meet">
              {seleccion ? (
                <rect className="seleccion-zoom" x={seleccion.x} y={g.y0} width={seleccion.ancho} height={g.y1 - g.y0} />
              ) : null}
              {lectura ? (
                <>
                  <line className="linea-lectura" x1={lectura.x} x2={lectura.x} y1={g.y0} y2={g.y1} />
                  {lectura.valores.map((v) => (
                    <circle key={v.indice} className={`punto-lectura serie-e${v.indice}`} cx={lectura.x} cy={v.y} r={3.5} />
                  ))}
                </>
              ) : null}
            </svg>
            {lectura ? (
              <div
                className={`etiqueta-lectura etiqueta-explorador${izquierda ? " a-la-izquierda" : ""}`}
                style={{ left: `${(lectura.x / g.ancho) * 100}%` }}
              >
                <span className="hora-lectura">{fechaHora(lectura.t, zona)}</span>
                {lectura.valores.map((v) => (
                  <span key={v.indice}>
                    {series.length > 1 ? `${v.nombre}: ` : ""}
                    {fmt(v.v, decimales)} {unidad}
                  </span>
                ))}
                {lectura.marca ? <span className="marca-lectura">{lectura.marca}</span> : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {conJs ? (
        <p className="descargar-grafica">
          <Boton type="button" variante="secundario" onClick={() => bajar("png")}>
            Descargar PNG
          </Boton>
          <Boton type="button" variante="secundario" onClick={() => bajar("svg")}>
            Descargar SVG
          </Boton>
          {fallo ? <span role="alert">{fallo}</span> : null}
        </p>
      ) : null}
    </>
  );
}
