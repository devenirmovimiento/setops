"use client";

// Capa de lectura de todas las gráficas (mejora progresiva sobre el SVG del servidor). La
// única implementación: `MarcoGrafica` (marco-grafica.tsx) la pone alrededor de cada SVG.
// - Puntero y dedo: al mover o tocar, una línea (o un anillo en la nube de puntos), un punto
//   por valor y una etiqueta con lo que dice el punto de lectura más cercano. Con el dedo la
//   lectura se queda hasta el siguiente toque.
// - Teclado: con JavaScript, un deslizador encima de la gráfica (Tab llega a él); las flechas
//   pasan de un punto al siguiente, Inicio y Fin van a los extremos, Re Pág y Av Pág saltan un
//   décimo, y Escape la quita. Su `aria-valuetext` es la lectura, así que el lector de
//   pantalla la dice al moverse.
// - Cursor compartido (`cursor`): las gráficas apiladas de un grupo marcan el instante que se
//   lee en cualquiera de ellas, con su línea, sus puntos y su etiqueta (cursor-compartido.ts).
// - Opcional, solo en el explorador: acercar arrastrando (la página navega a `&z=…`) y
//   descargar la gráfica como PNG o SVG con sus estilos dentro.
// Los puntos de lectura (`PuntoLectura`, src/lib/grafica.ts) vienen hechos del servidor, con
// su texto. En el servidor y sin JavaScript solo es un contenedor alrededor del SVG, que queda
// como estaba: el resumen en texto y la tabla siguen siendo la alternativa.

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { tramoArrastrado } from "@/lib/explorador";
import { lecturaMasCercana, textoLectura, type EjeLectura, type PuntoLectura } from "@/lib/grafica";
import { Boton } from "@/app/componentes/boton";
import { instanteDeX, leerCursor, publicarCursor, suscribirCursor, xDeInstante } from "./cursor-compartido";

/** Lo que la capa necesita de la geometría: el viewBox y el área de dibujo. */
export interface GeometriaLectura {
  ancho: number;
  alto: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface PropsLectura {
  puntos: PuntoLectura[];
  /** Hacia dónde se busca el más cercano (por defecto, en horizontal). */
  eje?: EjeLectura;
  /** A más de esto (unidades del viewBox) no hay lectura: un hueco de la serie. */
  distanciaMax?: number;
  /** Nombre del deslizador para el teclado: «Leer los valores de Humedad relativa». */
  nombre: string;
  /** Marcas ya colocadas (`x` en unidades del viewBox): su texto se añade si están cerca. */
  marcas?: { x: number; texto: string }[];
  /** Acercar arrastrando: dirección sin el acercamiento y el tramo visible. */
  zoom?: { href: string; desde_s: number; hasta_s: number };
  /** Descargar como PNG o SVG: título que se escribe en la imagen y nombre del archivo. */
  descarga?: { titulo: string; archivo: string };
  /** Punto que se lee al llegar con el teclado: el primero, o el último (lo más reciente de una serie). */
  inicio?: "primero" | "ultimo";
  /**
   * Cursor compartido con las demás gráficas del mismo `grupo` (solo en gráficas de tiempo,
   * eje `x`): el tramo de tiempo que va de `x0` a `x1` del área.
   */
  cursor?: { grupo: string; desde_s: number; hasta_s: number };
}

interface Props extends PropsLectura {
  geometria: GeometriaLectura;
  /** Navegar a la dirección del acercamiento (`LecturaConZoom`). */
  navegar?: (href: string) => void;
  /** El SVG se estira sin conservar la proporción (la minigráfica). */
  estirada?: boolean;
  /** `span` dentro de un texto (la minigráfica); `div` en una figura. */
  como?: "div" | "span";
  className?: string;
  children: ReactNode;
}

interface Lectura {
  indice: number | null;
  /** Posición de la línea y de la etiqueta, en unidades del viewBox. */
  x: number;
  y: number;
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
  "paint-order",
] as const;

/** Alto de la cabecera que lleva el título en el archivo descargado. */
const CABECERA = 24;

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

export function LecturaGrafica({
  geometria: g,
  puntos,
  eje = "x",
  distanciaMax = Infinity,
  nombre,
  marcas = [],
  zoom,
  descarga,
  inicio = "primero",
  cursor,
  estirada = false,
  como = "div",
  className,
  navegar,
  children,
}: Props) {
  const ref = useRef<HTMLElement>(null);
  const [lectura, setLectura] = useState<Lectura | null>(null);
  /** Arrastre en curso: dónde empezó y por dónde va, en unidades del viewBox. */
  const [arrastre, setArrastre] = useState<{ x0: number; x1: number } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const id = useId();
  const grupo = eje === "x" ? (cursor?.grupo ?? null) : null;
  const suscribir = useCallback((avisar: () => void) => (grupo ? suscribirCursor(grupo, avisar) : () => {}), [grupo]);
  const compartido = useSyncExternalStore(
    suscribir,
    () => (grupo ? leerCursor(grupo) : null),
    () => null,
  );
  const ejeTiempo = cursor ? { x0: g.x0, x1: g.x1, desde_s: cursor.desde_s, hasta_s: cursor.hasta_s } : null;
  // Lo que se lee aquí se publica para las demás gráficas del grupo; al soltarlo, se quita.
  const tPropio = lectura && ejeTiempo ? instanteDeX(lectura.x, ejeTiempo) : null;
  useEffect(() => {
    if (!grupo) return;
    if (tPropio === null) publicarCursor(grupo, null, id);
    else publicarCursor(grupo, { origen: id, t: tPropio });
  }, [grupo, id, tPropio]);
  useEffect(() => () => (grupo ? publicarCursor(grupo, null, id) : undefined), [grupo, id]);
  // El deslizador y los botones de descarga solo valen con JavaScript: en el HTML del servidor no salen.
  const conJs = useSyncExternalStore(
    sinSuscripcion,
    () => true,
    () => false,
  );

  /** Marca más cercana a `x`, si está a menos de `CERCA_DE_MARCA`. */
  function marcaCerca(x: number): { x: number; texto: string } | null {
    return (
      marcas
        .filter((m) => Math.abs(m.x - x) <= CERCA_DE_MARCA)
        .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0] ?? null
    );
  }

  function leerIndice(indice: number) {
    const p = puntos[indice];
    setLectura({ indice, x: p.x, y: p.y ?? g.y0, marca: marcaCerca(p.x)?.texto ?? null });
  }

  /** Posición del puntero en unidades del viewBox, o `null` si la gráfica aún no tiene tamaño. */
  function delPuntero(e: PointerEvent<HTMLElement>): { x: number; y: number } | null {
    const svg = ref.current?.querySelector("svg");
    const caja = svg?.getBoundingClientRect();
    if (!caja || caja.width === 0 || caja.height === 0) return null;
    return { x: ((e.clientX - caja.left) / caja.width) * g.ancho, y: ((e.clientY - caja.top) / caja.height) * g.alto };
  }

  function leer({ x, y }: { x: number; y: number }) {
    const fuera = eje === "y" ? y < g.y0 || y > g.y1 : x < g.x0 || x > g.x1;
    if (fuera) {
      setLectura(null);
      return;
    }
    const indice = lecturaMasCercana(puntos, x, y, eje, distanciaMax);
    const marca = eje === "x" ? marcaCerca(x) : null;
    if (indice === null && !marca) {
      setLectura(null);
      return;
    }
    const p = indice === null ? null : puntos[indice];
    setLectura({ indice, x: p ? p.x : marca!.x, y: p?.y ?? g.y0, marca: marca?.texto ?? null });
  }

  function alBajar(e: PointerEvent<HTMLElement>) {
    const pos = delPuntero(e);
    if (pos === null) return;
    leer(pos);
    if (!zoom || !navegar || e.button !== 0 || pos.x < g.x0 || pos.x > g.x1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastre({ x0: pos.x, x1: pos.x });
  }

  function alMover(e: PointerEvent<HTMLElement>) {
    const pos = delPuntero(e);
    if (pos === null) return;
    if (arrastre) setArrastre({ x0: arrastre.x0, x1: Math.min(g.x1, Math.max(g.x0, pos.x)) });
    leer(pos);
  }

  function alSoltar() {
    if (!arrastre || !zoom) return;
    setArrastre(null);
    const fraccion = (x: number) => (x - g.x0) / (g.x1 - g.x0);
    const tramo = tramoArrastrado({ desde_s: zoom.desde_s, hasta_s: zoom.hasta_s }, fraccion(arrastre.x0), fraccion(arrastre.x1));
    if (tramo) navegar?.(`${zoom.href}&z=${tramo.desde_s}-${tramo.hasta_s}`);
  }

  function alTeclear(e: KeyboardEvent<HTMLElement>) {
    if (puntos.length === 0) return;
    const ultimo = puntos.length - 1;
    const actual = lectura?.indice ?? null;
    const salto = Math.max(1, Math.round(puntos.length / 10));
    // En las barras horizontales (eje Y) los puntos van de arriba abajo: «abajo» es el siguiente.
    const siguiente = eje === "y" ? ["ArrowDown", "ArrowRight"] : ["ArrowRight", "ArrowUp"];
    const anterior = eje === "y" ? ["ArrowUp", "ArrowLeft"] : ["ArrowLeft", "ArrowDown"];
    let indice: number | null;
    if (siguiente.includes(e.key)) indice = actual === null ? 0 : Math.min(ultimo, actual + 1);
    else if (anterior.includes(e.key)) indice = actual === null ? ultimo : Math.max(0, actual - 1);
    else if (e.key === "PageUp") indice = Math.min(ultimo, (actual ?? 0) + salto);
    else if (e.key === "PageDown") indice = Math.max(0, (actual ?? ultimo) - salto);
    else if (e.key === "Home") indice = 0;
    else if (e.key === "End") indice = ultimo;
    else if (e.key === "Escape" && lectura) {
      setLectura(null);
      e.preventDefault();
      return;
    } else return;
    e.preventDefault();
    leerIndice(indice);
  }

  async function bajar(formato: "svg" | "png") {
    const original = ref.current?.querySelector("svg");
    if (!original || !descarga) return;
    setFallo(null);
    try {
      const { texto, ancho, alto } = svgSuelto(original, descarga.titulo);
      const svg = new Blob([texto], { type: "image/svg+xml;charset=utf-8" });
      if (formato === "svg") {
        descargar(svg, `${descarga.archivo}.svg`);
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
        descargar(png, `${descarga.archivo}.png`);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      setFallo("No se ha podido generar la imagen en este navegador. Prueba con SVG.");
    }
  }

  // El instante que se lee en otra gráfica del grupo, llevado a este eje: el punto más cercano.
  let reflejo: Lectura | null = null;
  if (!lectura && compartido && compartido.origen !== id && ejeTiempo) {
    const x = xDeInstante(compartido.t, ejeTiempo);
    const indice = x === null ? null : lecturaMasCercana(puntos, x, g.y0, "x", distanciaMax);
    if (x !== null) reflejo = { indice, x: indice === null ? x : puntos[indice].x, y: g.y0, marca: null };
  }
  const textoPropio = lectura?.indice != null ? textoLectura(puntos[lectura.indice]) + (lectura.marca ? `. ${lectura.marca}` : "") : null;
  const textoDeslizador = textoPropio ?? "Sin lectura";
  // A partir de aquí, lo que se dibuja: la lectura propia o, sin ella, la del grupo.
  const vista = lectura ?? reflejo;
  const punto = vista?.indice != null ? puntos[vista.indice] : null;
  // La etiqueta se ancla al lado izquierdo o derecho del punto según dónde quepa, y en la
  // nube y las barras horizontales, a su altura.
  const izquierda = vista ? vista.x > (g.x0 + g.x1) / 2 : false;
  const conAltura = eje !== "x";
  const seleccion = arrastre ? { x: Math.min(arrastre.x0, arrastre.x1), ancho: Math.abs(arrastre.x1 - arrastre.x0) } : null;
  const Envoltorio = como;

  return (
    <>
      <Envoltorio
        ref={ref as never}
        className={["lienzo-grafica", zoom ? "con-zoom" : null, className].filter(Boolean).join(" ")}
        onPointerDown={alBajar}
        onPointerMove={alMover}
        onPointerUp={alSoltar}
        onPointerCancel={() => setArrastre(null)}
        onPointerLeave={(e: PointerEvent<HTMLElement>) => {
          // Con el dedo la lectura se queda hasta el siguiente toque.
          // Con el deslizador enfocado, la lectura es la del teclado y se queda.
          if (e.pointerType === "mouse" && !arrastre && !ref.current?.contains(document.activeElement)) setLectura(null);
        }}
      >
        {children}
        {conJs && puntos.length > 0 ? (
          <span
            className="foco-lectura"
            role="slider"
            tabIndex={0}
            aria-label={nombre}
            aria-orientation={eje === "y" ? "vertical" : "horizontal"}
            aria-valuemin={1}
            aria-valuemax={puntos.length}
            aria-valuenow={(lectura?.indice ?? 0) + 1}
            aria-valuetext={textoDeslizador}
            onKeyDown={alTeclear}
            onFocus={() => {
              if (!lectura) leerIndice(inicio === "ultimo" ? puntos.length - 1 : 0);
            }}
            onBlur={() => setLectura(null)}
          />
        ) : null}
        {vista || seleccion ? (
          <span className={`capa-lectura${reflejo ? " lectura-compartida" : ""}`} aria-hidden="true" data-cursor-compartido={reflejo ? "" : undefined}>
            <svg viewBox={`0 0 ${g.ancho} ${g.alto}`} preserveAspectRatio={estirada ? "none" : "xMidYMid meet"}>
              {seleccion ? (
                <rect className="seleccion-zoom" x={seleccion.x} y={g.y0} width={seleccion.ancho} height={g.y1 - g.y0} />
              ) : null}
              {vista && eje === "x" ? (
                <line className="linea-lectura" x1={vista.x} x2={vista.x} y1={g.y0} y2={g.y1} />
              ) : null}
              {vista && eje === "y" ? (
                <line className="linea-lectura" x1={g.x0} x2={g.x1} y1={vista.y} y2={vista.y} />
              ) : null}
              {vista && eje === "xy" ? <circle className="anillo-lectura" cx={vista.x} cy={vista.y} r={7} /> : null}
              {/* En la minigráfica, estirada sin proporción, un punto saldría ovalado: basta la línea. */}
              {punto?.valores.map((v, i) =>
                v.y === undefined || estirada ? null : (
                  <circle
                    key={i}
                    className={["punto-lectura", v.clase].filter(Boolean).join(" ")}
                    cx={vista!.x}
                    cy={v.y}
                    r={3.5}
                  />
                ),
              )}
            </svg>
            {vista && (punto || vista.marca) ? (
              <span
                className={`etiqueta-lectura${izquierda ? " a-la-izquierda" : ""}`}
                style={{
                  left: `${(vista.x / g.ancho) * 100}%`,
                  // Una marca que junta varias alertas trae un texto largo: que se parta antes de salirse por el lado.
                  ...(vista.marca ? { maxWidth: `min(18rem, calc(${Math.round((izquierda ? vista.x / g.ancho : 1 - vista.x / g.ancho) * 100)}% - var(--espacio-2)))` } : {}),
                  ...(conAltura ? { top: `${(vista.y / g.alto) * 100}%` } : {}),
                }}
              >
                {punto ? <span className="hora-lectura">{punto.titulo}</span> : null}
                {punto?.valores.map((v, i) => <span key={i}>{v.texto}</span>)}
                {vista.marca ? <span className="marca-lectura">{vista.marca}</span> : null}
              </span>
            ) : null}
          </span>
        ) : null}
      </Envoltorio>
      {conJs && descarga ? (
        <p className="descargar-grafica">
          <span aria-hidden="true">Descargar la imagen:</span>
          <Boton type="button" variante="discreto" tamano="pequeno" aria-label="Descargar en PNG" onClick={() => bajar("png")}>
            PNG
          </Boton>
          <Boton type="button" variante="discreto" tamano="pequeno" aria-label="Descargar en SVG" onClick={() => bajar("svg")}>
            SVG
          </Boton>
          {fallo ? <span role="alert">{fallo}</span> : null}
        </p>
      ) : null}
    </>
  );
}

/**
 * La capa con el acercamiento arrastrando: navega con el enrutador de Next sin subir al
 * principio de la página. Aparte para que las demás gráficas no dependan del enrutador.
 */
export function LecturaConZoom(props: Omit<Props, "navegar">) {
  const router = useRouter();
  return <LecturaGrafica {...props} navegar={(href) => router.push(href, { scroll: false })} />;
}
