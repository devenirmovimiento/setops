// `MarcoGrafica`: lo común a todas las gráficas SVG de la web. La figura con su título (y una
// cifra o unidad a la derecha), lo que va antes del dibujo (una nota, la leyenda), el SVG con
// su viewBox y su texto alternativo dentro de la capa de lectura (lectura-grafica.tsx: puntero,
// toque y teclado), lo que va después (el resumen en texto, la leyenda) y la tabla de datos
// alternativa (`TablaGrafica`, primitivas-grafica.tsx). El dibujo son las primitivas de
// primitivas-grafica.tsx con la geometría de src/lib/grafica.ts. Se pinta en el servidor y
// funciona sin JavaScript: la lectura interactiva es una mejora.
//
// Con `estrecha`, la figura lleva dos dibujos: el de siempre y otro con un viewBox más
// estrecho y alto, para el móvil; el CSS (graficas.css) enseña solo uno según el ancho de
// `contenido`. El título, el resumen y la tabla van una vez. Con `panoramica`, además, un
// tercero muy ancho para la gráfica que va sola en su sección: en un monitor ancho llena la
// fila en vez de quedarse en su tope. Solo lo piden las que van solas (`sola` en `Grafica` y
// `GraficaExplorador`), porque es otro dibujo entero en el HTML.
//
// `como="span"` es la forma en línea (la minigráfica, dentro de un texto): sin figura ni
// título, solo el SVG con su lectura.

import type { CSSProperties, ReactNode } from "react";
import type { Geometria } from "@/lib/grafica";
import { LecturaConZoom, LecturaGrafica, type PropsLectura } from "./lectura-grafica";
import { clases, type AtributosData } from "./tono";

type AtributosSvg = {
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  /** Sin texto alternativo propio: el SVG es decorativo y lo dice un texto aparte. */
  "aria-hidden"?: true;
  /** Letra en unidades del viewBox (en las gráficas pequeñas, que escalan con su figura). */
  fontSize?: number;
};

/** Otro dibujo de la misma gráfica, con su geometría y su lectura (lo que cambia de `lectura`). */
interface Variante {
  geo: Geometria;
  lectura: Partial<PropsLectura>;
  children: ReactNode;
}

export function MarcoGrafica({
  className,
  como = "figure",
  titulo,
  meta,
  cabecera,
  idCabecera,
  antes,
  despues,
  tabla,
  geo,
  svg,
  lectura,
  children,
  estrecha,
  panoramica,
  ...data
}: {
  className?: string;
  como?: "figure" | "span";
  /** Título de la figura (`.titulo-grafica`) y, a su derecha, la unidad o la última cifra. */
  titulo?: ReactNode;
  meta?: ReactNode;
  /** Contenido entero del `figcaption`, en vez de título y meta. */
  cabecera?: ReactNode;
  idCabecera?: string;
  antes?: ReactNode;
  despues?: ReactNode;
  /** La tabla de datos alternativa (`TablaGrafica`). */
  tabla?: ReactNode;
  geo: Geometria;
  svg: AtributosSvg;
  lectura: PropsLectura;
  /** El dibujo: primitivas dentro del SVG. */
  children: ReactNode;
  /** El dibujo para pantallas estrechas. */
  estrecha?: Variante;
  /** El dibujo para una gráfica sola en una pantalla ancha. Va siempre con `estrecha`. */
  panoramica?: Variante | null;
} & AtributosData) {
  const estirada = como === "span";
  // Solo el explorador acerca arrastrando, y solo esa capa necesita el enrutador.
  const Capa = lectura.zoom ? LecturaConZoom : LecturaGrafica;
  const capa = (geo: Geometria, lectura: PropsLectura, children: ReactNode) => (
    <Capa geometria={geo} estirada={estirada} como={estirada ? "span" : "div"} {...lectura}>
      <svg
        viewBox={`0 0 ${geo.ancho} ${geo.alto}`}
        role={svg["aria-hidden"] ? undefined : "img"}
        {...svg}
        // El ancho del viewBox, para que la letra de los rótulos no encoja con el SVG (graficas.css).
        style={{ "--ancho-vb": geo.ancho } as CSSProperties}
        focusable="false"
        preserveAspectRatio={estirada ? "none" : undefined}
      >
        {children}
      </svg>
    </Capa>
  );
  const dibujo = estrecha ? (
    <>
      <div className="variante-ancha" data-variante="ancha">{capa(geo, lectura, children)}</div>
      <div className="variante-estrecha" data-variante="estrecha">{capa(estrecha.geo, { ...lectura, ...estrecha.lectura }, estrecha.children)}</div>
      {panoramica ? (
        <div className="variante-panoramica" data-variante="panoramica">{capa(panoramica.geo, { ...lectura, ...panoramica.lectura }, panoramica.children)}</div>
      ) : null}
    </>
  ) : (
    capa(geo, lectura, children)
  );
  if (como === "span") {
    return (
      <span className={clases(className)} {...data}>
        {dibujo}
        {despues}
      </span>
    );
  }
  const conCabecera = cabecera !== undefined || titulo !== undefined;
  return (
    <figure className={clases("grafica", className)} {...data}>
      {conCabecera ? (
        <figcaption id={idCabecera}>
          {cabecera ?? (
            <>
              <span className="titulo-grafica">{titulo}</span>
              {meta !== undefined && meta !== null ? <span className="meta">{meta}</span> : null}
            </>
          )}
        </figcaption>
      ) : null}
      {antes}
      {dibujo}
      {despues}
      {tabla}
    </figure>
  );
}
