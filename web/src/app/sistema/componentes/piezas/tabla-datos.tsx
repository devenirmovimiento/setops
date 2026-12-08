import { TablaDatos, type ColumnaTabla } from "@/app/componentes/tabla";
import { Ejemplo, Pieza, type PropsPieza } from "../pieza";
import { Boton } from "@/app/componentes/boton";

/** Lotes de ejemplo para la tabla de datos: bastantes para que se pagine. */
export interface Lote {
  id: number;
  nombre: string;
  especie: string;
  caja: string;
  dias: number;
  cosechado_g: number | null;
}

export const LOTES: Lote[] = [
  ["Gírgola en paja", "Gírgola", "caja1", 41, 1570],
  ["Shiitake en serrín", "Shiitake", "caja2", 96, 820],
  ["Melena de león", "Melena de león", "caja1", 38, 410],
  ["Gírgola rosa", "Gírgola", "caja2", 29, 640],
  ["Gírgola en café", "Gírgola", "caja1", 33, null],
  ["Seta de cardo", "Seta de cardo", "caja2", 52, 930],
  ["Shiitake en tronco", "Shiitake", "caja1", 180, 1210],
  ["Gírgola dorada", "Gírgola", "caja2", 27, 380],
  ["Pioppino", "Pioppino", "caja1", 47, 290],
  ["Reishi", "Reishi", "caja2", 88, null],
  ["Gírgola azul", "Gírgola", "caja1", 31, 1105],
  ["Enoki", "Enoki", "caja2", 44, 260],
].map(([nombre, especie, caja, dias, cosechado_g], i) => ({ id: i + 1, nombre, especie, caja, dias, cosechado_g }) as Lote);

export const COLUMNAS_LOTES: ColumnaTabla<Lote>[] = [
  { id: "lote", titulo: "Lote", cabeceraDeFila: true, orden: (l) => l.nombre, texto: (l) => l.nombre, celda: (l) => l.nombre },
  {
    id: "especie",
    titulo: "Especie",
    orden: (l) => l.especie,
    texto: (l) => l.especie,
    celda: (l) => l.especie,
  },
  {
    id: "caja",
    titulo: "Caja",
    orden: (l) => l.caja,
    filtro: {
      valor: (l) => l.caja,
      opciones: [
        { valor: "caja1", texto: "caja1" },
        { valor: "caja2", texto: "caja2" },
      ],
      todos: "Todas",
    },
    celda: (l) => l.caja,
  },
  { id: "dias", titulo: "Días", numerica: true, primero: "desc", orden: (l) => l.dias, celda: (l) => l.dias },
  {
    id: "cosechado",
    titulo: "Cosechado",
    numerica: true,
    primero: "desc",
    orden: (l) => l.cosechado_g,
    celda: (l) => (l.cosechado_g === null ? "—" : `${l.cosechado_g.toLocaleString("es-ES")} g`),
  },
];

export function CatalogoTablaDatos({ ruta, parametros }: PropsPieza) {
  return (
    <Pieza
      id="tabla-datos"
      origen={
        <>
          <code>TablaDatos</code> y <code>Tabla</code> (<code>tabla.tsx</code>): una lista que se ordena pulsando la
          cabecera de una columna (con <code>aria-sort</code>), se filtra por texto o por el valor de una columna y
          se pagina. El estado va en la URL (<code>src/lib/tabla.ts</code>), así que funciona sin JavaScript y el
          enlace se puede compartir; con <code>prefijo</code>, dos tablas conviven en una página. En pantallas
          estrechas cada fila es una ficha o, con <code>estrecho=&quot;desplaza&quot;</code>, la tabla se desplaza
          con la primera columna fija. Sin filas, el estado vacío.
        </>
      }
    >
      <div className="ejemplos-apilados pila hueco-6">
        <Ejemplo nombre="Con filtros, acciones y paginación (filas en ficha en el móvil)">
          <div id="tabla-ejemplo">
            <TablaDatos
              titulo="Lotes de ejemplo"
              columnas={COLUMNAS_LOTES}
              filas={LOTES}
              clave={(l) => l.id}
              fila={(l) => ({ "data-lote": l.id })}
              acciones={(l) => (
                <Boton type="button" variante="discreto" tamano="pequeno" aria-label={`Ver el lote ${l.nombre}`}>
                  Ver
                </Boton>
              )}
              url={{ ruta, parametros, ancla: "tabla-ejemplo" }}
              opciones={{ prefijo: "lotes", porPagina: 5, tamanos: [5, 10, 25] }}
              buscar="Buscar un lote"
            />
          </div>
        </Ejemplo>
        <Ejemplo nombre={<code>estrecho=&quot;desplaza&quot;</code>}>
          <TablaDatos
            titulo="Lotes de ejemplo, sin controles"
            columnas={COLUMNAS_LOTES}
            filas={LOTES.slice(0, 4)}
            clave={(l) => l.id}
            estrecho="desplaza"
          />
        </Ejemplo>
        <Ejemplo nombre="Sin filas">
          <TablaDatos
            titulo="Lotes de ejemplo, vacía"
            columnas={COLUMNAS_LOTES}
            filas={[]}
            clave={(l) => l.id}
            vacio="Todavía no hay ningún lote."
          />
        </Ejemplo>
      </div>
    </Pieza>
  );
}
