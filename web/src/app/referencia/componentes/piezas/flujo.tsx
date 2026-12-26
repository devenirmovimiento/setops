import { FlujoReceta } from "@/app/componentes/flujo-receta";
import { FormularioSalidas } from "@/app/componentes/formularios-cultivo";
import { TableroFases } from "@/app/componentes/tablero-fases";
import { tableroDeFlujo } from "@/lib/tablero-fases";
import type { ClaseFase } from "@/lib/clase-fase";
import type { NodoFlujo } from "@/lib/flujo";
import { previsualizar } from "@/lib/grafo-receta";
import type { TransicionReceta } from "@/lib/recetas";
import { VistaPreviaReceta } from "@/app/componentes/vista-previa-receta";
import { AHORA_S, ZONA } from "../datos";
import { Pieza } from "../pieza";

const NODOS: NodoFlujo[] = [
  { indice: 0, nombre: "Incubación", dias: 14, hasta: "hasta el cierre", perfil: "incubacion", perfil_nombre: "Incubación", cultivos: [], salidas: [] },
  {
    indice: 1,
    hasta: "hasta el cierre",
    salidas: [],
    nombre: "Inducción",
    dias: 5,
    perfil: "induccion",
    perfil_nombre: "Inducción de primordios",
    cultivos: [
      {
        id: -1,
        nombre: "Gírgola de ejemplo",
        estacion_id: -1,
        estacion_nombre: "caja1",
        dia: 16,
        manda: true,
        fase: { dia: 2, de: 5, estado: "aplicada", vuelta: 1, hasta: null },
      },
      {
        id: -2,
        nombre: "Shiitake de ejemplo",
        estacion_id: -1,
        estacion_nombre: "caja1",
        dia: 15,
        manda: false,
        fase: { dia: 1, de: 5, estado: "pendiente", vuelta: 1, hasta: null },
      },
    ],
  },
  { indice: 2, nombre: "Fructificación", dias: null, hasta: "hasta el cierre", perfil: "fructificacion", perfil_nombre: "Fructificación", cultivos: [], salidas: [] },
];

/** Una receta con ramas y un bucle de oleadas, con un cultivo en su segunda fructificación. */
const NODOS_OLEADAS: NodoFlujo[] = [
  {
    indice: 0,
    nombre: "Incubación",
    dias: 14,
    hasta: "hasta el cierre",
    perfil: "incubacion",
    perfil_nombre: "Incubación",
    cultivos: [],
    salidas: [{ a: 1, fase: "Fructificación", condicion: "a los 14 días", rama: "", max_vueltas: null }],
  },
  {
    indice: 1,
    nombre: "Fructificación",
    dias: null,
    hasta: "hasta la cosecha o hasta pasarla a mano",
    perfil: "girgola",
    perfil_nombre: "Gírgola",
    cultivos: [
      {
        id: -3,
        nombre: "Bloque de ejemplo",
        estacion_id: -1,
        estacion_nombre: "caja2",
        dia: 30,
        manda: true,
        fase: { dia: 3, de: null, estado: "aplicada", vuelta: 2, hasta: "hasta la cosecha o hasta pasarla a mano" },
      },
    ],
    salidas: [
      { a: 2, fase: "Reposo", condicion: "al anotar una cosecha", rama: "Otra oleada", max_vueltas: 2 },
      { a: 3, fase: "Bloque agotado", condicion: "al anotar una cosecha", rama: "Terminar", max_vueltas: null },
      { a: 3, fase: "Bloque agotado", condicion: "a mano", rama: "Terminar ya", max_vueltas: null },
    ],
  },
  {
    indice: 2,
    nombre: "Reposo",
    dias: 7,
    hasta: "hasta el cierre",
    perfil: "incubacion",
    perfil_nombre: "Incubación",
    cultivos: [],
    salidas: [{ a: 1, fase: "Fructificación", condicion: "a los 7 días", rama: "Otra oleada", max_vueltas: null }],
  },
  { indice: 3, nombre: "Bloque agotado", dias: null, hasta: "hasta el cierre", perfil: "incubacion", perfil_nombre: "Incubación", cultivos: [], salidas: [] },
];

/** Las transiciones de la receta de oleadas: una rama tras la cosecha y la vuelta del reposo. */
const TRANSICIONES_OLEADAS: TransicionReceta[] = [
  { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
  { desde: 1, a: 2, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: 2, nombre: "Otra oleada" },
  { desde: 1, a: 3, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: null, nombre: "Terminar" },
  { desde: 1, a: 3, condicion: "manual", hito: null, max_vueltas: null, nombre: "Terminar ya" },
  { desde: 2, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "Otra oleada" },
];

const CLASES_OLEADAS: ClaseFase[] = ["arranque", "produccion", "reposo", "final"];

/** El tablero de la receta de oleadas, con un cultivo más en incubación. */
const TABLERO = tableroDeFlujo({
  carriles: [
    {
      receta: {
        id: "ejemplo-oleadas",
        nombre: "Gírgola por oleadas",
        descripcion: "",
        propia: false,
        tipo: "seta",
        especie: null,
        fases: NODOS_OLEADAS.map((n, i) => ({ nombre: n.nombre, clase: CLASES_OLEADAS[i], perfil: n.perfil, dias: n.dias })),
        transiciones: TRANSICIONES_OLEADAS,
      },
      nodos: NODOS_OLEADAS.map((n) =>
        n.indice === 0
          ? {
              ...n,
              cultivos: [
                {
                  id: -4,
                  nombre: "Shiitake en incubación",
                  especie: "Shiitake",
                  estacion_id: -1,
                  estacion_nombre: "caja1",
                  dia: 5,
                  manda: true,
                  fase: { dia: 6, de: 14, estado: "aplicada" as const, vuelta: 1, hasta: null },
                },
              ],
            }
          : n,
      ),
      sinFase: [],
      cultivos: 2,
    },
  ],
  sinReceta: [],
});

export function CatalogoFlujo() {
  return (
    <Pieza
      id="flujo"
      origen={
        <>
          <code>FlujoReceta</code> (<code>flujo-receta.tsx</code>): las fases de una receta colocadas por niveles
          (de arriba abajo en pantallas estrechas), unidas por flechas con su condición escrita, con los cultivos
          que están en cada una. <code>actual</code> resalta una fase. Las flechas las traza{" "}
          <code>FlechasFlujo</code> en el navegador; sin JavaScript, una lineal pone «→» entre fases y una con
          ramas dice sus salidas en lista. El ejemplo no se puede pulsar: sus cultivos no existen.
        </>
      }
    >
      <div inert>
        <FlujoReceta recetaId="ejemplo" nombre="Gírgola en paja" nodos={NODOS} actual={1} />
      </div>
      <p className="meta">
        Con ramas (<code>transiciones</code>): una fase con varias salidas se abre en dos filas, y la vuelta del
        reposo es un arco discontinuo por encima con ↺. La lista de salidas de cada fase se queda para los lectores
        de pantalla. Debajo,{" "}
        <code>FormularioSalidas</code> (<code>formularios-cultivo.tsx</code>): un botón por cada salida de la fase actual
        que no va por días.
      </p>
      <div inert>
        <FlujoReceta
          recetaId="ejemplo-oleadas"
          nombre="Gírgola por oleadas"
          nodos={NODOS_OLEADAS}
          transiciones={TRANSICIONES_OLEADAS}
          actual={1}
        />
        <FormularioSalidas
          cultivoId={-3}
          salidas={[
            { transicion: 1, fase: "Reposo", rama: "Otra oleada", condicion: "hito", texto: "al anotar una cosecha" },
            { transicion: 3, fase: "Bloque agotado", rama: "Terminar ya", condicion: "manual", texto: "a mano" },
          ]}
        />
      </div>
      <p className="meta">
        <code>TableroFases</code> (<code>tablero-fases.tsx</code>), la vista por defecto de <code>/flujo</code>: una
        columna por clase de fase (<code>src/lib/clase-fase.ts</code>), titulada según el tipo de los cultivos, con una
        tarjeta ilustrada por cultivo, con su caja, su fase y su avance. Se cambia de fase arrastrando la tarjeta a
        otra columna o con su «Pasar a…» (<code>pasar-a-fase.tsx</code>), que va también sin JavaScript.
      </p>
      <div inert>
        <TableroFases tablero={TABLERO} idBase="ejemplo-tablero" />
      </div>
      <p className="meta">
        <code>VistaPreviaReceta</code> (<code>vista-previa-receta.tsx</code>): el calendario de una receta empezada un
        día, si todo fuera por días (<code>previsualizar</code>), con la fase que espera un hito o una decisión
        marcada. Lo enseñan las fichas de <code>/recetas</code> y el editor visual.
      </p>
      <VistaPreviaReceta
        previa={previsualizar(
          { fases: NODOS_OLEADAS.map((n, i) => ({ nombre: n.nombre, clase: CLASES_OLEADAS[i], perfil: n.perfil, dias: n.dias })), transiciones: TRANSICIONES_OLEADAS },
          AHORA_S,
          ZONA,
        )}
        zona={ZONA}
      />
    </Pieza>
  );
}
