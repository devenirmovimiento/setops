import { Boton, BotonEnlace } from "@/app/componentes/boton";
import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import {
  CATEGORIAS_INSUMO,
  articuloCompra,
  INSUMOS_SUGERIDOS,
  listaDeCompra,
  listarInsumos,
  listarMovimientos,
  sugeridosQueFaltan,
  textoCantidad,
  textoCoste,
  type CategoriaInsumo,
  type InsumoConExistencias,
} from "@/lib/inventario";
import { recalcularTodoElEquipo, textoUso } from "@/lib/equipo";
import { rutaPagina } from "@/lib/secciones-estacion";
import { parametrosDeTabla } from "@/lib/tabla";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Ayuda, Seccion, EstadoVacio } from "../componentes/compartidos";
import { BotonImprimir, FormularioInsumo, FormularioMovimiento, FormularioSugeridos } from "../componentes/formularios-inventario";
import { ListaCompra } from "../componentes/lista-compra";
import { TablaDatos, type ColumnaTabla } from "../componentes/tabla";
import { retirar } from "./acciones";
import { Existencias, PREFIJO_MOVIMIENTOS, TablaMovimientos } from "./piezas";
import { cargarVista } from "@/lib/vista-activa";
import { Plegable } from "@/app/componentes/plegable";
import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { AbrirPlegada } from "@/app/componentes/abrir-plegada";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inventario" };

/** Cuántos movimientos se traen como mucho: la tabla los ordena, filtra y pagina en memoria. */
const MAXIMO_MOVIMIENTOS = 1000;

/**
 * Inventario de insumos: arriba lo que falta (la lista de la compra, que se marca en la tienda,
 * se apunta como comprada y se comparte, se copia o se imprime), al lado apuntar un movimiento; debajo los insumos con sus existencias, el equipo
 * de las cajas (lo que monta cada una, con sus repuestos), los últimos movimientos, el alta
 * (o la lista sugerida para empezar) y los retirados.
 */
export default async function Inventario({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  // El equipo de las cajas se pone al día solo (src/lib/equipo.ts): aquí, por si alguna
  // estación es anterior a la migración 40 o cambió sin pasar por la web. Idempotente.
  try {
    recalcularTodoElEquipo();
  } catch (e) {
    console.warn(`[setops] No se pudo poner al día el equipo de las cajas: ${(e as Error).message}`);
  }
  const todos = listarInsumos();
  const insumos = todos.filter((i) => i.categoria !== "equipo");
  const equipo = todos.filter((i) => i.categoria === "equipo");
  const retirados = listarInsumos({ retirados: true });
  const compra = listaDeCompra();
  const movimientos = listarMovimientos({}, MAXIMO_MOVIMIENTOS);
  const sugeridos = sugeridosQueFaltan();
  const movimientosAbiertos = Object.keys(parametrosDeTabla(parametros, PREFIJO_MOVIMIENTOS)).length > 0;

  const columnas: ColumnaTabla<InsumoConExistencias>[] = [
    {
      id: "insumo",
      titulo: "Insumo",
      cabeceraDeFila: true,
      orden: (i) => i.nombre.toLocaleLowerCase("es"),
      texto: (i) => `${i.nombre} ${i.notas}`,
      celda: (i) => (
        <>
          <Link href={`/inventario/${i.id}`}>{i.nombre}</Link>
          {i.notas ? <span className="meta insumo-notas">{i.notas}</span> : null}
        </>
      ),
    },
    {
      id: "categoria",
      titulo: "Categoría",
      orden: (i) => Object.keys(CATEGORIAS_INSUMO).indexOf(i.categoria),
      filtro: {
        valor: (i) => i.categoria,
        opciones: (Object.keys(CATEGORIAS_INSUMO) as CategoriaInsumo[])
          .filter((c) => c !== "equipo")
          .map((c) => ({ valor: c, texto: CATEGORIAS_INSUMO[c] })),
        todos: "Todas",
      },
      celda: (i) => CATEGORIAS_INSUMO[i.categoria],
    },
    {
      id: "existencias",
      titulo: "Hay",
      numerica: true,
      orden: (i) => i.existencias - i.minimo,
      celda: (i) => <Existencias insumo={i} />,
    },
    {
      id: "minimo",
      titulo: "Mínimo",
      numerica: true,
      celda: (i) => textoCantidad(i.minimo, i.unidad),
    },
    {
      id: "precio",
      titulo: "Precio",
      numerica: true,
      orden: (i) => i.precio,
      celda: (i) => (i.precio === null ? <span className="meta">sin precio</span> : `${textoCoste(i.precio)} / ${i.unidad === "unidades" ? "unidad" : i.unidad}`),
    },
  ];

  const columnasEquipo: ColumnaTabla<InsumoConExistencias>[] = [
    { ...columnas[0], titulo: "Pieza" },
    {
      id: "en_uso",
      titulo: "En uso",
      numerica: true,
      orden: (i) => i.en_uso?.total ?? 0,
      texto: (i) => textoUso(i.en_uso),
      celda: (i) =>
        !i.en_uso || i.en_uso.total === 0 ? (
          <span className="meta">sin usar</span>
        ) : (
          <span data-en-uso={i.en_uso.total}>
            {i.en_uso.total}
            <span className="meta insumo-notas" data-cajas-insumo>
              {i.en_uso.cajas.map((c, n) => (
                <span key={c.id}>
                  {n > 0 ? ", " : ""}
                  {/* Una sola caja no es una frase: el enlace es toda la línea. */}
                  <Link href={rutaPagina(c.id, "composicion")} className={i.en_uso?.cajas.length === 1 && c.cantidad === 1 ? "enlace-panel" : undefined}>
                    {c.nombre}
                  </Link>
                  {c.cantidad > 1 ? ` (×${c.cantidad})` : ""}
                </span>
              ))}
            </span>
          </span>
        ),
    },
    { ...columnas[2], titulo: "Repuestos" },
    columnas[3],
    columnas[4],
  ];

  return (
    <>
      <CabeceraSeccion
        titulo="Inventario"
        debajo={
          <p className="resumen-portada" data-resumen-inventario>
            {insumos.length === 0
              ? "Aún no hay insumos."
              : `${insumos.length === 1 ? "1 insumo" : `${insumos.length} insumos`}; ${
                  compra.length === 0 ? "no falta nada" : compra.length === 1 ? "1 por debajo de su mínimo" : `${compra.length} por debajo de su mínimo`
                }.`}{" "}
            Lo que se gasta y se compra: sustrato, grano, semillas, bolsas, filtros, discos de los atomizadores…
          </p>
        }
      />

      <AbrirPlegada />
      <div className="inventario-rejilla">
        <Seccion
          id="compra"
          titulo={`Lista de la compra (${compra.length})`}
          className="inventario-compra pila hueco-4"
          data-lista-compra={compra.length}
          acciones={compra.length > 0 ? <BotonImprimir /> : undefined}
          ayuda={
            <Ayuda>
              Lo que está por debajo de su mínimo, con lo que falta para volver a él. En la tienda, marca lo que metes en el
              carro; «Comprado» apunta la entrada (y, si lo escribes, lo que pagaste). Cada uno tiene también su tarea de
              compra en <Link href="/tareas?tipo=compra">Tareas</Link>, que se da por hecha al volver a su mínimo.
            </Ayuda>
          }
        >
          {compra.length === 0 ? <EstadoVacio dibujo="en-orden">No falta nada.</EstadoVacio> : <ListaCompra articulos={compra.map(articuloCompra)} />}
        </Seccion>

        {todos.length > 0 ? (
          <Seccion id="apuntar" titulo="Apuntar un movimiento" className="inventario-apuntar pila hueco-4">
            <FormularioMovimiento
              insumos={todos.map((i) => ({ id: i.id, nombre: i.nombre, unidad: i.unidad, existencias: i.existencias }))}
            />
          </Seccion>
        ) : null}
      </div>

      {/* En un monitor ancho, los insumos, el equipo y lo plegado van lado a lado (utilidades.css):
          cada tabla mide lo que su contenido, sin separar el nombre de sus cifras. */}
      <div className="rejilla-secciones inventario-reparto" data-reparto-inventario>
        <Seccion
          id="insumos"
          titulo="Insumos"
          className="inventario-insumos pila hueco-4"
          ayuda={
            <Ayuda>
              Las existencias salen de las entradas, las salidas y los ajustes apuntados; para corregirlas, un ajuste con lo que
              hay de verdad. Al empezar un cultivo se descuenta lo que gasta.
            </Ayuda>
          }
        >
          {insumos.length === 0 ? (
            <EstadoVacio
              para="El inventario lleva lo que se gasta y se compra, y avisa de lo que baja de su mínimo."
              accion={
                <>
                  {sugeridos.length > 0 ? (
                    <BotonEnlace nativo href="#sugeridos">
                      Empezar con la lista sugerida
                    </BotonEnlace>
                  ) : null}
                  <BotonEnlace nativo href="#nuevo" variante="secundario">
                    Dar de alta un insumo
                  </BotonEnlace>
                </>
              }
            >
              Aún no hay insumos.
            </EstadoVacio>
          ) : (
            <TablaDatos
              titulo="Insumos"
              columnas={columnas}
              filas={insumos}
              clave={(i) => i.id}
              fila={(i) => ({ "data-insumo": i.id, "data-falta": i.falta ? "si" : "no" })}
              url={{ ruta: "/inventario", parametros, ancla: "insumos" }}
              opciones={{ prefijo: "ins", porPagina: 0 }}
              buscar="Buscar un insumo"
              acciones={(i) => (
                <Link href={`/inventario/${i.id}`} className="pequeno" aria-label={`Ficha de ${i.nombre}`}>
                  Ficha
                </Link>
              )}
            />
          )}
        </Seccion>

        {equipo.length > 0 ? (
          // En el móvil sale plegado: es lo que menos se mira y la página no se alarga.
          <SeccionPlegable id="equipo" titulo="Equipo de las cajas" soloEstrecho>
            <Seccion
              id="equipo"
              titulo="Equipo de las cajas"
              className="inventario-insumos pila hueco-4"
              ayuda={
                <Ayuda>
                  Lo que monta cada caja, al día solo: la placa, los sensores y las piezas de su composición. «En uso» se
                  calcula; lo que se apunta son los repuestos, con su precio y, si quieres que entren en la lista de la compra,
                  un mínimo.
                </Ayuda>
              }
            >
              <TablaDatos
                titulo="Equipo de las cajas"
                columnas={columnasEquipo}
                filas={equipo}
                clave={(i) => i.id}
                fila={(i) => ({ "data-equipo": i.equipo ?? "", "data-insumo": i.id, "data-falta": i.falta ? "si" : "no" })}
                url={{ ruta: "/inventario", parametros, ancla: "equipo" }}
                opciones={{ prefijo: "equ", porPagina: 0 }}
                acciones={(i) => (
                  <Link href={`/inventario/${i.id}`} className="pequeno" aria-label={`Ficha de ${i.nombre}`}>
                    Ficha
                  </Link>
                )}
              />
            </Seccion>
          </SeccionPlegable>
        ) : null}

        <div className="inventario-plegados">
          {sugeridos.length > 0 ? (
            <Plegable id="sugeridos" className="inventario-sugeridos" abierto={insumos.length === 0} resumen={insumos.length === 0 ? "Empezar con la lista sugerida" : `Lista sugerida (${sugeridos.length} que no tienes)`}>
              <Ayuda>
                Lo que suele hacer falta. Marca lo que uses, apunta cuánto hay y ajusta el mínimo; luego se edita cada uno en su
                ficha.
              </Ayuda>
              <FormularioSugeridos
                sugeridos={sugeridos.map((s) => ({
                  nombre: s.nombre,
                  categoria: s.categoria,
                  unidad: s.unidad,
                  minimo: s.minimo ?? 0,
                  notas: s.notas ?? "",
                  indice: INSUMOS_SUGERIDOS.indexOf(s),
                }))}
              />
            </Plegable>
          ) : null}

          <Plegable id="nuevo" className="inventario-nuevo" abierto={insumos.length === 0 && sugeridos.length === 0} resumen="Dar de alta un insumo">
            <FormularioInsumo />
          </Plegable>

          <Plegable id="movimientos" className="inventario-movimientos" abierto={movimientosAbiertos || undefined} resumen={movimientos.length === MAXIMO_MOVIMIENTOS ? `Movimientos (los últimos ${movimientos.length})` : `Movimientos (${movimientos.length})`}>
            <TablaMovimientos
              movimientos={movimientos}
              zona={zona}
              url={{ ruta: "/inventario", parametros, ancla: "movimientos" }}
              vacioAccion={
                todos.length > 0 ? (
                  <BotonEnlace nativo href="#apuntar" variante="secundario">
                    Apuntar un movimiento
                  </BotonEnlace>
                ) : (
                  <BotonEnlace nativo href="#nuevo" variante="secundario">
                    Dar de alta un insumo
                  </BotonEnlace>
                )
              }
            />
            <p className="meta">
              Exportar a CSV: <a href={conRutaBase("/inventario/insumos.csv")} download>insumos</a> ·{" "}
              <a href={conRutaBase("/inventario/movimientos.csv")} download>
                movimientos
              </a>
            </p>
          </Plegable>

          {retirados.length > 0 ? (
            <Plegable id="retirados" className="inventario-retirados" resumen={`Retirados (${retirados.length})`}>
              <Ayuda>Ya no se usan: no salen en la lista ni en el alta de los cultivos, y sus movimientos se conservan.</Ayuda>
              <ul className="lista-limpia pila">
                {retirados.map((i) => (
                  <li key={i.id} className="fila" data-retirado={i.id}>
                    <Link href={`/inventario/${i.id}`}>{i.nombre}</Link>
                    <span className="meta"> · quedan {textoCantidad(i.existencias, i.unidad)}</span>
                    <form action={retirar}>
                      <input type="hidden" name="id" value={i.id} />
                      <input type="hidden" name="volver" value="1" />
                      <Boton type="submit" variante="discreto" tamano="pequeno">
                        Volver a usar
                      </Boton>
                    </form>
                  </li>
                ))}
              </ul>
            </Plegable>
          ) : null}
        </div>
      </div>
    </>
  );
}
