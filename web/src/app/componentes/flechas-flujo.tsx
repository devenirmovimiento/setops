"use client";

// Las flechas del flujo de una receta (flujo-receta.tsx y el editor de recetas): un SVG
// encima del que se colocan las fases. Las fases son HTML (con sus cultivos, que se
// arrastran), así que su tamaño depende de lo que llevan: este componente las mide en el
// navegador y traza las flechas con `trazarArista` (src/lib/grafo-receta.ts), y vuelve a
// trazarlas si cambia el tamaño. La orientación la dice la hoja de estilos (`--orientacion`,
// vertical en pantallas estrechas). Sin JavaScript no hay flechas: cada fase dice sus
// salidas en texto, que sigue ahí para los lectores de pantalla (el SVG va oculto).

import { useEffect, useId, useRef, useState } from "react";
import { trazarArista, type AristaDibujo, type Caja, type Orientacion, type TipoArista, type Trazo } from "@/lib/grafo-receta";

/** Separación entre las líneas de una etiqueta, en px. */
const LINEA = 14;

interface Dibujo {
  ancho: number;
  alto: number;
  trazos: (Trazo & { tipo: TipoArista; lineas: string[]; desde: number; a: number })[];
}

export function FlechasFlujo({ aristas }: { aristas: AristaDibujo[] }) {
  const ref = useRef<SVGSVGElement>(null);
  const [dibujo, setDibujo] = useState<Dibujo | null>(null);
  const punta = `punta-${useId().replace(/[^\w-]/g, "")}`;
  const clave = JSON.stringify(aristas);

  useEffect(() => {
    const grafo = ref.current?.parentElement;
    const lista = grafo?.querySelector<HTMLElement>(":scope > ol, :scope > .flujo");
    if (!grafo || !lista) return;
    const todas = JSON.parse(clave) as AristaDibujo[];
    const medir = () => {
      const base = grafo.getBoundingClientRect();
      const cajas = new Map<number, Caja>();
      grafo.querySelectorAll<HTMLElement>("[data-nodo-grafo]").forEach((el) => {
        const b = el.getBoundingClientRect();
        cajas.set(Number(el.dataset.nodoGrafo), {
          x: b.left - base.left + grafo.scrollLeft,
          y: b.top - base.top + grafo.scrollTop,
          ancho: b.width,
          alto: b.height,
        });
      });
      if (cajas.size === 0) return;
      const valores = [...cajas.values()];
      const limites = {
        arriba: Math.min(...valores.map((c) => c.y)),
        abajo: Math.max(...valores.map((c) => c.y + c.alto)),
        izquierda: Math.min(...valores.map((c) => c.x)),
        derecha: Math.max(...valores.map((c) => c.x + c.ancho)),
      };
      const orientacion: Orientacion =
        getComputedStyle(grafo).getPropertyValue("--orientacion").trim() === "vertical" ? "vertical" : "horizontal";
      // Cada lado tiene sus carriles: en horizontal, las vueltas arriba y los saltos abajo; en
      // vertical, los dos a la derecha.
      const tipoDe = (a: AristaDibujo) => (orientacion === "vertical" ? a.tipoVertical : a.tipo);
      const ladoDe = (tipo: TipoArista) => (orientacion === "vertical" ? "vuelta" : tipo) as "vuelta" | "salto";
      const total = { vuelta: 0, salto: 0 };
      for (const a of todas) if (tipoDe(a) !== "avance") total[ladoDe(tipoDe(a))]++;
      const carriles = { vuelta: 0, salto: 0 };
      const trazos = todas.flatMap((a) => {
        const o = cajas.get(a.desde);
        const d = cajas.get(a.a);
        if (!o || !d) return [];
        const tipo = tipoDe(a);
        const lado = ladoDe(tipo);
        const carril = tipo === "avance" ? 0 : carriles[lado]++;
        return [
          { ...trazarArista(o, d, tipo, orientacion, limites, carril, total[lado]), tipo, lineas: a.lineas, desde: a.desde, a: a.a },
        ];
      });
      setDibujo({ ancho: Math.max(lista.scrollWidth, lista.offsetWidth), alto: lista.offsetHeight, trazos });
      grafo.classList.add("flujo-dibujado");
    };
    medir();
    const observador = new ResizeObserver(() => medir());
    observador.observe(grafo);
    observador.observe(lista);
    grafo.querySelectorAll("[data-nodo-grafo]").forEach((el) => observador.observe(el));
    return () => {
      observador.disconnect();
      grafo.classList.remove("flujo-dibujado");
    };
  }, [clave]);

  return (
    <svg ref={ref} className="flechas-flujo" aria-hidden="true" focusable="false" width={dibujo?.ancho ?? 0} height={dibujo?.alto ?? 0}>
      <defs>
        <marker id={punta} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="punta-flujo" />
        </marker>
      </defs>
      {dibujo?.trazos.map((t) => (
        <g key={`${t.desde}-${t.a}`} className={`arista-flujo arista-${t.tipo}`} data-arista={`${t.desde}-${t.a}`}>
          <path d={t.d} markerEnd={`url(#${punta})`} />
          <text textAnchor={t.etiqueta.ancla}>
            {t.lineas.map((linea, i) => (
              <tspan
                key={i}
                x={t.etiqueta.x}
                y={t.etiqueta.sentido === -1 ? t.etiqueta.y - (t.lineas.length - 1 - i) * LINEA : t.etiqueta.y + i * LINEA}
              >
                {i === 0 && t.tipo === "vuelta" ? `↺ ${linea}` : linea}
              </tspan>
            ))}
          </text>
        </g>
      ))}
    </svg>
  );
}
