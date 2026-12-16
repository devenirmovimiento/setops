import { TablaDatos, type ColumnaTabla } from "@/app/componentes/tabla";
import { EQUIVALENCIAS, NATIVOS, type Equivalencia, type Nativo } from "../bardioc";
import { Pieza } from "../pieza";

const COLUMNAS_EQUIVALENCIAS: ColumnaTabla<Equivalencia>[] = [
  {
    id: "setops",
    titulo: "En la web",
    cabeceraDeFila: true,
    celda: (e) => (
      <>
        <code>{e.setops}</code> <span className="meta">({e.archivo})</span>
      </>
    ),
  },
  {
    id: "bardioc",
    titulo: "De @bardioc/ui",
    celda: (e) => (
      <>
        <code>{e.bardioc}</code>
        {e.de === "shadcn" ? <span className="meta"> (shadcn)</span> : null}
      </>
    ),
  },
  { id: "notas", titulo: "Lo que le pone la web", celda: (e) => e.notas },
];

const COLUMNAS_NATIVOS: ColumnaTabla<Nativo>[] = [
  { id: "pieza", titulo: "En la web", cabeceraDeFila: true, celda: (n) => n.pieza },
  { id: "bardioc", titulo: "En vez de", celda: (n) => <code>{n.bardioc}</code> },
  { id: "porque", titulo: "Por qué", celda: (n) => n.porque },
];

export function CatalogoBardioc() {
  return (
    <Pieza
      id="bardioc"
      origen={
        <>
          La galería de componentes de la web es <strong>@bardioc/ui</strong> (sus componentes y sus primitivas de
          shadcn, sobre Tailwind 4), usada donde encaja con una web que funciona sin JavaScript. La web no la usa
          directamente: la usan sus piezas de <code>componentes/</code>, con su API en español, y solo{" "}
          <code>bardioc.tsx</code> la importa. Cada sección de este catálogo dice qué lleva debajo. La tabla sale de{" "}
          <code>referencia/componentes/bardioc.ts</code>; el detalle, en <code>web/README.md</code>, «Componentes de
          Bardioc».
        </>
      }
    >
      <div className="pila">
        <TablaDatos
          titulo="Piezas de la web sobre Bardioc"
          columnas={COLUMNAS_EQUIVALENCIAS}
          filas={EQUIVALENCIAS}
          clave={(e) => e.setops}
          fila={(e) => ({ "data-equivalencia": e.bardioc })}
          estrecho="fichas"
        />
        <h3>Lo que se queda nativo, a propósito</h3>
        <TablaDatos
          titulo="Lo que se queda nativo"
          columnas={COLUMNAS_NATIVOS}
          filas={NATIVOS}
          clave={(n) => n.pieza}
          fila={(n) => ({ "data-nativo": n.bardioc })}
          estrecho="fichas"
        />
      </div>
    </Pieza>
  );
}
