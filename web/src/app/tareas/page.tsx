import type { Metadata } from "next";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { PARAMETROS_FILTRO_CAJAS, hayFiltroCajas, leerFiltroCajas, parametrosFiltroCajas, pasaFiltroCajas, sinParametros } from "@/lib/filtro-cajas";
import {
  TIPOS_TAREA,
  esTipoTarea,
  repartirPendientes,
  resumenTareas,
  tareasHechas,
  tareasPendientes,
  textoResumenTareas,
  urgencia,
  type TareaConNombres,
  type TipoTarea,
  type Urgencia,
} from "@/lib/tareas";
import { parametrosDeTabla } from "@/lib/tabla";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { listarZonas } from "@/lib/zonas";
import Link from "../componentes/enlace";
import { BarraFiltroCajas } from "../componentes/filtro-cajas";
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

const entero = (v: string | string[] | undefined): number | undefined =>
  typeof v === "string" && /^[1-9]\d{0,8}$/.test(v) ? Number(v) : undefined;

/** Lo que vuelve a empezar al cambiar de filtro, de tipo o de agrupación. */
const DE_LA_PAGINA = ["pagina", "tarea", "panel"];

/**
 * Lo que hay que hacer: en los cultivos, el mantenimiento, las compras y lo demás. Las
 * pendientes se filtran por tipo, caja, zona y texto (src/lib/filtro-cajas.ts), van por urgencia o
 * por caja (`?agrupar=caja`), y las que no corren prisa, por páginas (`?pagina=`). Las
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
  const estaciones = listarEstaciones();
  const zonas = listarZonas();
  const cultivos = listarCultivos();
  const filtro = leerFiltroCajas(parametros, estaciones, zonas);
  const filtrado = hayFiltroCajas(filtro);
  // La caja de una tarea: la suya; la pendiente de un cultivo, la caja en la que está ahora (pudo trasladarse).
  const cajaDelCultivo = new Map(cultivos.map((c) => [c.id, c.estacion_id]));
  const cajaDe = (t: TareaConNombres): number | null => {
    const delCultivo = t.cultivo_id === null ? null : (cajaDelCultivo.get(t.cultivo_id) ?? null);
    return t.hecha_en === null ? (delCultivo ?? t.estacion_id) : (t.estacion_id ?? delCultivo);
  };
  const nombreCaja = new Map(estaciones.map((e) => [e.id, e.nombre]));
  const pasa = (t: TareaConNombres) => {
    const caja = cajaDe(t);
    return pasaFiltroCajas(filtro, caja, [t.titulo, t.detalle, TIPOS_TAREA[t.tipo], t.cultivo_nombre, caja === null ? null : nombreCaja.get(caja)]);
  };
  const deTodosLosTipos = tareasPendientes().filter(pasa);
  const pendientes = tipo ? deTodosLosTipos.filter((t) => t.tipo === tipo) : deTodosLosTipos;
  const leidas = tareasHechas({ tipo }, MAXIMO_HECHAS);
  const hechas = leidas.filter(pasa);
  const reparto = repartirPendientes(pendientes, ahora_s, zona, { pagina: entero(parametros.pagina), tarea: entero(parametros.tarea) });
  const visibles = [...reparto.tocan, ...reparto.lejanas];
  const porCaja = parametros.agrupar === "caja" && estaciones.length > 1;
  // Por caja: primero la que tiene lo más urgente; lo que no es de ninguna, al final.
  const cajas = [...new Set(visibles.map(cajaDe))].sort((a, b) => Number(a === null) - Number(b === null));
  const enlace = (cambios: Record<string, string | undefined>) =>
    enlaceCon("/tareas", { ...sinParametros(parametros, DE_LA_PAGINA), ...parametrosFiltroCajas(filtro), ...cambios });
  const pagina = { ruta: "/tareas", parametros };
  const hechasAbierta = Object.keys(parametrosDeTabla(parametros, PREFIJO_HECHAS)).length > 0;
  const cuenta = (t: TipoTarea) => deTodosLosTipos.filter((x) => x.tipo === t).length;
  return (
    <>
      <CabeceraSeccion
        titulo="Tareas"
        debajo={
          <p className="resumen-portada" data-resumen-tareas>
            {textoResumenTareas(resumenTareas(ahora_s, zona))}. Lo que hay que hacer en los cultivos, el mantenimiento de
            las cajas, las compras y la preparación del siguiente.
          </p>
        }
      />
      {/* El tipo, en su fila; debajo, en otra si caben, el filtro («Filtros», plegado, en el móvil) y cómo agrupar. */}
      <div className="tareas-controles fila">
        <SelectorSegmentado
          className="tareas-tipos"
          etiqueta="Tipo de tarea"
          actual={tipo ?? "todas"}
          opciones={[
            { id: "todas", texto: `Todas (${deTodosLosTipos.length})`, href: enlace({ tipo: undefined }) },
            ...(Object.keys(TIPOS_TAREA) as TipoTarea[]).map((t) => ({
              id: t,
              texto: `${TIPOS_TAREA[t]} (${cuenta(t)})`,
              href: enlace({ tipo: t }),
              datos: { "data-filtro": t },
            })),
          ]}
        />
        {deTodosLosTipos.length > 0 || leidas.length > 0 || filtrado ? (
          <BarraFiltroCajas
            ruta="/tareas"
            parametros={parametros}
            olvidar={DE_LA_PAGINA}
            etiqueta="Filtrar las tareas"
            idBase="tareas"
            estaciones={estaciones}
            zonas={zonas}
            filtro={filtro}
            ejemplo="regar, filtro, caja 1…"
          />
        ) : null}
        {estaciones.length > 1 && pendientes.length > 0 ? (
          <SelectorSegmentado
            etiqueta="Agrupar las tareas"
            actual={porCaja ? "caja" : "fecha"}
            opciones={[
              { id: "fecha", texto: "Por fecha", href: enlace({ agrupar: undefined }) },
              { id: "caja", texto: "Por caja", href: enlace({ agrupar: "caja" }) },
            ]}
            data-agrupar-tareas={porCaja ? "caja" : "fecha"}
          />
        ) : null}
      </div>
      <div className="tareas-rejilla">
        <div className="tareas-pendientes">
          {pendientes.length === 0 ? (
            filtrado ? (
              <EstadoVacio
                motivo="filtro"
                accion={
                  <BotonEnlace href={enlaceCon("/tareas", sinParametros(parametros, [...PARAMETROS_FILTRO_CAJAS, ...DE_LA_PAGINA]))} variante="secundario">
                    Quitar los filtros
                  </BotonEnlace>
                }
              >
                Ninguna tarea pendiente{tipo ? ` de tipo «${TIPOS_TAREA[tipo]}»` : ""} pasa el filtro.
              </EstadoVacio>
            ) : tipo ? (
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
            <>
              {porCaja
                ? cajas.map((caja) => {
                    const suyas = visibles.filter((t) => cajaDe(t) === caja);
                    const total = pendientes.filter((t) => cajaDe(t) === caja).length;
                    const nombre = (caja === null ? undefined : nombreCaja.get(caja)) ?? "Sin caja";
                    return (
                      <Seccion
                        key={caja ?? "sin"}
                        clave={false}
                        idTitulo={`tareas-caja-${caja ?? "sin"}`}
                        etiquetadaPorTitulo
                        data-tareas-de-caja={caja ?? "sin"}
                        titulo={`${nombre} (${suyas.length < total ? `${suyas.length} de ${total}` : total})`}
                      >
                        <ListaTareas tareas={suyas} ahora_s={ahora_s} zona={zona} conAncla pagina={pagina} />
                      </Seccion>
                    );
                  })
                : GRUPOS.map((g) => {
                    const deEsta = (t: TareaConNombres) => urgencia(t, ahora_s, zona) === g.id;
                    const suyas = visibles.filter(deEsta);
                    if (suyas.length === 0) return null;
                    return (
                      <Seccion
                        key={g.id}
                        id={`grupo-${g.id.replace(/_/g, "-")}`}
                        data-grupo-tareas={g.id}
                        titulo={`${g.titulo} (${pendientes.filter(deEsta).length})`}
                      >
                        <ListaTareas tareas={suyas} ahora_s={ahora_s} zona={zona} conAncla pagina={pagina} />
                      </Seccion>
                    );
                  })}
              {reparto.paginas > 1 ? (
                <nav className="paginacion" aria-label="Páginas de las próximas y sin fecha" data-paginas-tareas={reparto.paginas}>
                  {reparto.pagina > 1 ? (
                    <Link href={enlace({ pagina: String(reparto.pagina - 1) })} rel="prev" scroll={false}>
                      ← Anteriores
                    </Link>
                  ) : (
                    <span />
                  )}
                  <span className="meta">
                    {`Próximas y sin fecha: de la ${reparto.desde + 1} a la ${reparto.desde + reparto.lejanas.length} de ${reparto.total}`}
                  </span>
                  {reparto.pagina < reparto.paginas ? (
                    <Link href={enlace({ pagina: String(reparto.pagina + 1) })} rel="next" scroll={false}>
                      Siguientes →
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              ) : null}
            </>
          )}
          {hechas.length > 0 ? (
            <Plegable
              id="hechas"
              abierto={hechasAbierta}
              resumen={
                leidas.length < MAXIMO_HECHAS
                  ? `Hechas (${hechas.length})`
                  : filtrado
                    ? `Hechas (${hechas.length} de las últimas ${leidas.length})`
                    : `Hechas (las últimas ${hechas.length})`
              }
            >
              <TablaTareasHechas tareas={hechas} url={{ ruta: "/tareas", parametros, ancla: "hechas" }} />
            </Plegable>
          ) : null}
        </div>
        <Seccion id="nueva" className="tareas-nueva pila hueco-4" titulo="Apuntar una tarea">
          {/* key: al cambiar de filtro, el tipo propuesto es el del filtro. */}
          <FormularioTarea
            key={tipo ?? "todas"}
            tipo={tipo ?? "general"}
            cultivos={cultivos
              .filter((c) => c.fin === null)
              .map((c) => ({ id: c.id, nombre: c.nombre }))}
            estaciones={estaciones.map((e) => ({ id: e.id, nombre: e.nombre }))}
          />
        </Seccion>
      </div>
      {/* «Editar» de una tarea (su menú «⋯») la abre aquí, en el panel derecho. */}
      <PanelEditarTarea panel={panelPedido(parametros)} zona={zona} ruta="/tareas" parametros={parametros} />
    </>
  );
}
