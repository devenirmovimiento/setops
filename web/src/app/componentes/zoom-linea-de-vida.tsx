"use client";

// Capa cliente de la línea de vida de un cultivo (src/app/componentes/linea-de-vida.tsx):
// acerca y aleja el dibujo, que es HTML del servidor colocado con porcentajes. Acercar es
// ensancharlo (×2, ×4…) dentro de su caja, que se desplaza en horizontal con la barra, el
// dedo o las flechas del teclado; al cambiar de nivel se conserva lo que había en el centro.
// Con cada nivel cambia también el paso de las fechas del eje (`data-paso`). Sin JavaScript
// queda el dibujo entero, sin botones.

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { pasoEje } from "@/lib/linea-de-vida-eje";
import { Boton } from "@/app/componentes/boton";

const sinSuscripcion = () => () => {};

export function ZoomLineaDeVida({
  niveles,
  dias,
  etiqueta,
  children,
}: {
  /** Niveles de acercamiento, de menor a mayor (`nivelesZoom`). */
  niveles: number[];
  /** Días del eje. */
  dias: number;
  /** Nombre accesible de la zona desplazable. */
  etiqueta: string;
  children: ReactNode;
}) {
  const [indice, setIndice] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  /** Fracción del ancho que estaba en el centro antes de cambiar de nivel. */
  const centro = useRef<number | null>(null);
  const hidratado = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  const zoom = niveles[Math.min(indice, niveles.length - 1)] ?? 1;

  useLayoutEffect(() => {
    const el = caja.current;
    if (!el || centro.current === null) return;
    el.scrollLeft = centro.current * el.scrollWidth - el.clientWidth / 2;
    centro.current = null;
  }, [zoom]);

  const cambiar = (nuevo: number) => {
    const el = caja.current;
    if (el && el.scrollWidth > 0) centro.current = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
    setIndice(Math.min(niveles.length - 1, Math.max(0, nuevo)));
  };

  return (
    <div className="lv-marco">
      {hidratado && niveles.length > 1 ? (
        <div className="lv-zoom" role="group" aria-label="Acercar la línea de vida">
          <Boton type="button" variante="secundario" tamano="pequeno" onClick={() => cambiar(indice - 1)} disabled={indice === 0}>
            Alejar
          </Boton>
          <Boton
            type="button"
            variante="secundario"
            tamano="pequeno"
            onClick={() => cambiar(indice + 1)}
            disabled={indice >= niveles.length - 1}
          >
            Acercar
          </Boton>
          <Boton type="button" variante="discreto" tamano="pequeno" onClick={() => cambiar(0)} disabled={indice === 0}>
            Ver entera
          </Boton>
          <output className="meta" aria-live="polite" data-zoom={zoom}>
            {zoom === 1 ? "Entera" : `×${zoom}: unos ${Math.round(dias / zoom)} días a la vista`}
          </output>
        </div>
      ) : null}
      <div className="lv-desplazable" ref={caja} tabIndex={0} role="group" aria-label={etiqueta}>
        <div
          className="lv-lienzo"
          data-paso={pasoEje(dias / zoom)}
          style={{ "--zoom": zoom, "--dias": dias } as CSSProperties}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
