import type { Metadata } from "next";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import {
  TIPOS_TAREA,
  esTipoTarea,
  resumenTareas,
  tareasHechas,
  tareasPendientes,
  textoResumenTareas,
  urgencia,
  type TipoTarea,
  type Urgencia,
} from "@/lib/tareas";
import { parametrosDeTabla } from "@/lib/tabla";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Seccion, EstadoVacio } from "../componentes/compartidos";
import { FormularioTarea } from "../componentes/formulario-tarea";
import { ListaTareas, PREFIJO_HECHAS, PanelEditarTarea, TablaTareasHechas } from "../componentes/tareas";
import { panelPedido } from "../componentes/panel-derecho";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace } from "@/app/componentes/boton";
import { Plegable } from "@/app/componentes/plegable";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tareas" };

const GRUPOS: { id: Urgencia; titulo: string }[] = [
  { id: "vencida", titulo: "Vencidas" },
  { id: "hoy", titulo: "Hoy" },
  { id: "proxima", titulo: "Próximas" },
  { id: "sin_fecha", titulo: "Sin fecha" },
];

/** Cuántas hechas se traen como mucho: la tabla las ordena, filtra y pagina en memoria. */
const MAXIMO_HECHAS = 500;

/**
 * Lo que hay que hacer: en los cultivos, el mantenimiento, las compras y lo demás. Las
 * hechas van plegadas, en una tabla cuyos parámetros llevan el prefijo `hechas-`; con
 * alguno en la URL, sale desplegada.
 */
export default async function Tareas({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const pedido = parametros.tipo;
  const tipo: TipoTarea | undefined = esTipoTarea(pedido) ? pedido : undefined;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const pendientes = tareasPendientes({ tipo });
  const hechas = tareasHechas({ tipo }, MAXIMO_HECHAS);
  const hechasAbierta = Object.keys(parametrosDeTabla(parametros, PREFIJO_HECHAS)).length > 0;
  const todas = tipo ? tareasPendientes() : pendientes;
  const cuenta = (t: TipoTarea) => todas.filter((x) => x.tipo === t).length;
  return (
    <>
      <CabeceraSeccion
        titulo="Tareas"
        debajo={
          <p className="resumen-portada" data-resumen-tareas>
            {textoResumenTareas(resumenTareas(ahora_s, zona))}. Lo que hay que hacer en los cultivos, el mantenimiento de
            las cajas, las compras y la preparación de sustrato.
          </p>
        }
      />
      <SelectorSegmentado
        etiqueta="Tipo de tarea"
        actual={tipo ?? "todas"}
        opciones={[
          { id: "todas", texto: `Todas (${todas.length})`, href: "/tareas" },
          ...(Object.keys(TIPOS_TAREA) as TipoTarea[]).map((t) => ({
            id: t,
            texto: `${TIPOS_TAREA[t]} (${cuenta(t)})`,
            href: `/tareas?tipo=${t}`,
            datos: { "data-filtro": t },
          })),
        ]}
      />
      <div className="tareas-rejilla">
        <div className="tareas-pendientes">
          {pendientes.length === 0 ? (
            tipo ? (
              <EstadoVacio
                motivo="filtro"
                accion={
                  <BotonEnlace href="/tareas" variante="secundario">
                    Ver todas las tareas
                  </BotonEnlace>
                }
              >
                No hay tareas pendientes de tipo «{TIPOS_TAREA[tipo]}».
              </EstadoVacio>
            ) : (
              <EstadoVacio
                dibujo="en-orden"
                para="Lo que hay que hacer en las cajas y los cultivos, con su fecha: las de las recetas y las reglas salen solas."
                accion={
                  <BotonEnlace nativo href="#nueva" variante="secundario">
                    Apuntar una tarea
                  </BotonEnlace>
                }
              >
                No hay tareas pendientes.
              </EstadoVacio>
            )
          ) : (
            GRUPOS.map((g) => {
              const suyas = pendientes.filter((t) => urgencia(t, ahora_s, zona) === g.id);
              if (suyas.length === 0) return null;
              return (
                <Seccion key={g.id} id={`grupo-${g.id.replace(/_/g, "-")}`} data-grupo-tareas={g.id} titulo={`${g.titulo} (${suyas.length})`}>
                  <ListaTareas tareas={suyas} ahora_s={ahora_s} zona={zona} conAncla pagina={{ ruta: "/tareas", parametros }} />
                </Seccion>
              );
            })
          )}
          {hechas.length > 0 ? (
            <Plegable id="hechas" abierto={hechasAbierta} resumen={hechas.length === MAXIMO_HECHAS ? `Hechas (las últimas ${hechas.length})` : `Hechas (${hechas.length})`}>
              <TablaTareasHechas tareas={hechas} url={{ ruta: "/tareas", parametros, ancla: "hechas" }} />
            </Plegable>
          ) : null}
        </div>
        <Seccion id="nueva" className="tareas-nueva pila hueco-4" titulo="Apuntar una tarea">
          {/* key: al cambiar de filtro, el tipo propuesto es el del filtro. */}
          <FormularioTarea
            key={tipo ?? "todas"}
            tipo={tipo ?? "general"}
            cultivos={listarCultivos()
              .filter((c) => c.fin === null)
              .map((c) => ({ id: c.id, nombre: c.nombre }))}
            estaciones={listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }))}
          />
        </Seccion>
      </div>
      {/* «Editar» de una tarea (su menú «⋯») la abre aquí, en el panel derecho. */}
      <PanelEditarTarea panel={panelPedido(parametros)} zona={zona} ruta="/tareas" parametros={parametros} />
    </>
  );
}
