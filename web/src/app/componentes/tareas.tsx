// Las tareas en pantalla (src/lib/tareas.ts): la lista, con cada tarea y sus botones, el
// bloque «Tareas» que se repite en el panel de inicio, en un cultivo y en una estación, y el
// panel derecho de editar una (`?panel=editar-tarea-<id>`, `PanelEditarTarea`).

import { Fragment } from "react";
import Link from "@/app/componentes/enlace";
import { listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { tareaOfreceRelleno } from "@/lib/mantenimiento";
import {
  TIPOS_TAREA,
  buscarTarea,
  fechaParaCampo,
  tareaVinculada,
  textoVence,
  urgencia,
  type TareaConNombres,
  type TipoTarea,
} from "@/lib/tareas";
import { abreviaturaUnidad } from "@/lib/inventario-formato";
import { completarConEntrada } from "../inventario/acciones";
import { borrar, completar, completarConMantenimiento, posponer, reabrir } from "../tareas/acciones";
import { EstadoVacio } from "./compartidos";
import { BotonHecha, FormularioTarea, type TareaEnFormulario } from "./formulario-tarea";
import { EnlacePanel, PanelDerecho, enlacePanel } from "./panel-derecho";
import { TablaDatos, type ColumnaTabla, type UrlTabla } from "./tabla";
import { Boton } from "@/app/componentes/boton";
import { FechaTarea } from "./fecha-tarea";
import { ConUnidad } from "./campo";
import { Plegable } from "./plegable";
import { TransicionTarea } from "./transicion-tarea";
import { BotonBorrar, MenuAcciones } from "./menu-acciones";
import { formatoFecha } from "@/lib/fechas";

const fechaHecha = formatoFecha("corta");

type Parametros = Record<string, string | string[] | undefined>;

/** La página en la que está la lista, para abrir el panel de editar una tarea sin salir de ella. */
export interface PaginaTareas {
  ruta: string;
  parametros: Parametros;
}

/** El id del panel derecho que edita la tarea `id`. */
export const panelEditarTarea = (id: number) => `editar-tarea-${id}`;

/** La tarea que pide editar el `?panel=` de la URL, o `null`. */
export function tareaDelPanel(panel: string | null): number | null {
  const m = panel ? /^editar-tarea-(\d{1,9})$/.exec(panel) : null;
  return m ? Number(m[1]) : null;
}

/**
 * La línea de datos de una tarea. Primero de quién es (cultivo o caja), como en la portada;
 * luego el tipo, cuándo toca y cada cuánto se repite. La fase solo se añade si el detalle no
 * la nombra ya (las tareas de receta lo hacen). La lista `compacta` conserva su orden.
 */
function DatosTarea({
  tarea: t,
  ahora_s,
  zona,
  conVinculo,
  compacta,
}: {
  tarea: TareaConNombres;
  ahora_s: number;
  zona: string;
  conVinculo: boolean;
  compacta: boolean;
}) {
  const deCultivo = conVinculo && t.cultivo_id !== null ? <Link href={`/cultivos/${t.cultivo_id}`}>{t.cultivo_nombre}</Link> : null;
  const deCaja =
    conVinculo && t.cultivo_id === null && t.estacion_id !== null ? (
      <Link href={`/estaciones/${t.estacion_id}/mantenimiento`}>{t.estacion_nombre}</Link>
    ) : null;
  const tipo = <span data-tarea-tipo>{TIPOS_TAREA[t.tipo]}</span>;
  const cuando =
    t.hecha_en !== null ? (
      `hecha el ${fechaHecha.format(new Date(t.hecha_en * 1000))}`
    ) : (
      <FechaTarea urgencia={urgencia(t, ahora_s, zona)}>{textoVence(t, ahora_s, zona)}</FechaTarea>
    );
  const repite = t.repetir_dias === null ? null : `cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}`;
  const fase = t.fase !== null && (compacta || !t.detalle.includes(`fase «${t.fase}»`)) ? `de la fase «${t.fase}»` : null;
  const partes = compacta ? [tipo, cuando, repite, deCultivo, fase, deCaja] : [deCultivo ?? deCaja, tipo, cuando, repite, fase];
  return partes
    .filter((parte) => parte !== null)
    .map((parte, i) => (
      <Fragment key={i}>
        {i > 0 ? " · " : null}
        {parte}
      </Fragment>
    ));
}

/** Una lista de tareas. `conVinculo`: enseña de qué cultivo o estación es cada una. */
export function ListaTareas({
  tareas,
  ahora_s,
  zona,
  conVinculo = true,
  compacta = false,
  conAncla = false,
  pagina,
}: {
  tareas: TareaConNombres[];
  ahora_s: number;
  zona: string;
  conVinculo?: boolean;
  /** Sin posponer ni borrar: solo marcar hecha (para el panel de inicio). */
  compacta?: boolean;
  /** Cada pendiente lleva su ancla (`#tarea-<id>`): solo donde la lista no se repite en la página (`/tareas`). */
  conAncla?: boolean;
  /** Con ella, el menú de cada pendiente lleva «Editar», que abre el panel derecho en esa página. */
  pagina?: PaginaTareas;
}) {
  return (
    <ul className="lista-limpia pila" data-tareas={tareas.length}>
      {tareas.map((t) => {
        const hecha = t.hecha_en !== null;
        const cuando = hecha ? "hecha" : urgencia(t, ahora_s, zona);
        return (
          // Al marcarla con su casilla, la tarjeta que se va de la lista se pliega y las de
          // debajo suben a ocupar su sitio (transicion-tarea.tsx). Sin JavaScript o sin
          // transiciones de vista, desaparece de golpe y nada deja de funcionar.
          <TransicionTarea key={t.id}>
            <li id={conAncla && !hecha ? `tarea-${t.id}` : undefined} className="tarea" data-tarea={t.id} data-urgencia={cuando} data-tipo={t.tipo}>
              <form action={hecha ? reabrir : completar}>
                <input type="hidden" name="id" value={t.id} />
                <BotonHecha titulo={t.titulo} hecha={hecha} />
              </form>
              <div className="tarea-cuerpo">
                <p className="tarea-titulo" data-tarea-titulo>{t.titulo}</p>
                {t.detalle ? <p className="meta tarea-detalle" data-tarea-detalle>{t.detalle}</p> : null}
                <p className="meta tarea-datos" data-tarea-datos>
                  <DatosTarea tarea={t} ahora_s={ahora_s} zona={zona} conVinculo={conVinculo} compacta={compacta} />
                </p>
                {!compacta && !hecha && t.mantenimiento !== null && t.estacion_id !== null ? (
                  // Hacer la tarea de un aviso ofrece apuntar el mantenimiento a la vez.
                  <form action={completarConMantenimiento} className="tarea-mantenimiento fila">
                    <input type="hidden" name="id" value={t.id} />
                    <Boton type="submit" variante="secundario" tamano="pequeno" data-hecha-y-apuntada>
                      Hecha y apuntar el mantenimiento
                    </Boton>
                    {tareaOfreceRelleno(t) ? (
                      <Boton type="submit" variante="secundario" tamano="pequeno" name="con_relleno" value="1" data-con-relleno>
                        Hecha, y rellenado
                      </Boton>
                    ) : null}
                  </form>
                ) : null}
                {!compacta && !hecha && t.insumo_id !== null ? (
                  // Hacer la tarea de compra de un insumo ofrece apuntar lo comprado a la vez.
                  <form action={completarConEntrada} className="tarea-mantenimiento tarea-compra fila" data-compra-insumo={t.insumo_id}>
                    <input type="hidden" name="id" value={t.id} />
                    <ConUnidad unidad={abreviaturaUnidad(t.insumo_unidad)}>
                      <input name="cantidad" inputMode="decimal" autoComplete="off" aria-label="Cuánto has comprado" placeholder="Cantidad" />
                    </ConUnidad>
                    <Boton type="submit" variante="secundario" tamano="pequeno" data-hecha-y-apuntada>
                      Hecha y apuntar la compra
                    </Boton>
                    <Link href={`/inventario/${t.insumo_id}`} className="meta">
                      Ver en el inventario
                    </Link>
                  </form>
                ) : null}
              </div>
              {compacta ? null : (
                <div className="tarea-acciones">
                  {hecha ? null : (
                    // «Mañana», lo más usado, a la vista; el resto, tras el «⋯».
                    <form action={posponer}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="dias" value="1" />
                      <Boton type="submit" variante="discreto" tamano="pequeno" data-posponer title="Pasarla a mañana (o un día más)" aria-label={`Mañana (pasar «${t.titulo}» un día)`}>
                        Mañana
                      </Boton>
                    </form>
                  )}
                  <MenuAcciones nombre={`la tarea: ${t.titulo}`}>
                    {hecha ? null : (
                      <>
                        {pagina ? (
                          <EnlacePanel
                            ruta={pagina.ruta}
                            parametros={pagina.parametros}
                            panel={panelEditarTarea(t.id)}
                            variante="discreto"
                            tamano="pequeno"
                            aria-label={`Editar la tarea: ${t.titulo}`}
                          >
                            Editar
                          </EnlacePanel>
                        ) : null}
                        <form action={posponer}>
                          <input type="hidden" name="id" value={t.id} />
                          <input type="hidden" name="dias" value="7" />
                          <Boton type="submit" variante="discreto" tamano="pequeno" title="Pasarla una semana">
                            Posponer 1 semana
                          </Boton>
                        </form>
                      </>
                    )}
                    <BotonBorrar accion={borrar} campos={{ id: t.id }} objeto={`la tarea: ${t.titulo}`} />
                  </MenuAcciones>
                </div>
              )}
            </li>
          </TransicionTarea>
        );
      })}
    </ul>
  );
}

/** Prefijo de los parámetros de la tabla de tareas hechas (`?hechas-orden=…`). */
export const PREFIJO_HECHAS = "hechas";

const fechaHechaLarga = formatoFecha("fecha");

/**
 * Las tareas hechas, en una tabla que se ordena, se filtra por texto y se pagina desde la
 * URL. Cada una se puede volver a dejar pendiente o borrar.
 */
export function TablaTareasHechas({ tareas, url }: { tareas: TareaConNombres[]; url?: UrlTabla }) {
  const columnas: ColumnaTabla<TareaConNombres>[] = [
    {
      id: "tarea",
      titulo: "Tarea",
      cabeceraDeFila: true,
      orden: (t) => t.titulo,
      texto: (t) => `${t.titulo} ${t.detalle} ${TIPOS_TAREA[t.tipo]} ${t.cultivo_nombre ?? t.estacion_nombre ?? ""}`,
      celda: (t) => (
        <>
          <span className="tarea-titulo" data-tarea-titulo>{t.titulo}</span>
          {t.detalle ? <span className="meta tarea-detalle" data-tarea-detalle>{t.detalle}</span> : null}
          <span className="meta tarea-datos" data-tarea-datos>
            <span data-tarea-tipo>{TIPOS_TAREA[t.tipo]}</span>
            {t.repetir_dias !== null ? ` · cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}` : null}
            {t.cultivo_id !== null ? (
              <>
                {" · "}
                <Link href={`/cultivos/${t.cultivo_id}`}>{t.cultivo_nombre}</Link>
              </>
            ) : t.estacion_id !== null ? (
              <>
                {" · "}
                <Link href={`/estaciones/${t.estacion_id}/mantenimiento`}>{t.estacion_nombre}</Link>
              </>
            ) : null}
          </span>
        </>
      ),
    },
    {
      id: "hecha",
      titulo: "Hecha el",
      primero: "desc",
      orden: (t) => t.hecha_en,
      celda: (t) =>
        t.hecha_en === null ? null : (
          <time dateTime={new Date(t.hecha_en * 1000).toISOString()}>{fechaHechaLarga.format(new Date(t.hecha_en * 1000))}</time>
        ),
    },
  ];
  return (
    <TablaDatos
      titulo="Tareas hechas"
      className="tabla-tareas-hechas"
      columnas={columnas}
      filas={tareas}
      clave={(t) => t.id}
      fila={(t) => ({ "data-tarea": t.id, "data-urgencia": "hecha", "data-tipo": t.tipo })}
      acciones={(t) => (
        <>
          <form action={reabrir}>
            <input type="hidden" name="id" value={t.id} />
            <BotonHecha titulo={t.titulo} hecha />
          </form>
          <MenuAcciones nombre={`la tarea: ${t.titulo}`}>
            <BotonBorrar accion={borrar} campos={{ id: t.id }} objeto={`la tarea: ${t.titulo}`} />
          </MenuAcciones>
        </>
      )}
      url={url}
      opciones={{ prefijo: PREFIJO_HECHAS, ordenInicial: { columna: "hecha", sentido: "desc" }, porPagina: 20, tamanos: [10, 20, 50] }}
      buscar="Buscar una tarea hecha"
      vacio="No hay tareas hechas."
    />
  );
}

/**
 * Bloque «Tareas» de un cultivo o de una estación: sus pendientes y, plegado, el formulario
 * para apuntar otra (abierto si no hay ninguna).
 */
export function BloqueTareas({
  tareas,
  ahora_s,
  zona,
  tipo,
  cultivoId,
  estacionId,
  vacio,
  pagina,
}: {
  tareas: TareaConNombres[];
  ahora_s: number;
  zona: string;
  tipo: TipoTarea;
  cultivoId?: number;
  estacionId?: number;
  vacio: string;
  /** La página en la que está, para «Editar» cada tarea en el panel derecho. */
  pagina?: PaginaTareas;
}) {
  return (
    <>
      {tareas.length === 0 ? (
        <EstadoVacio>{vacio}</EstadoVacio>
      ) : (
        <ListaTareas tareas={tareas} ahora_s={ahora_s} zona={zona} conVinculo={false} pagina={pagina} />
      )}
      <Plegable resumen="Apuntar una tarea">
        <FormularioTarea tipo={tipo} cultivoId={cultivoId} estacionId={estacionId} />
      </Plegable>
      <p className="meta">
        <Link href="/tareas" className="enlace-panel">Todas las tareas</Link>
      </p>
    </>
  );
}

/** De dónde viene una tarea vinculada, para el formulario: «de la fase «Fructificación» de su receta». */
function origenTarea(t: TareaConNombres): string | undefined {
  if (!tareaVinculada(t)) return undefined;
  if (t.programacion_id !== null) return t.fase ? `de la fase «${t.fase}» de su receta` : "de su receta";
  if (t.mantenimiento !== null) return "de un aviso de mantenimiento de su caja";
  return "de la lista de la compra del inventario";
}

/** Una tarea, como la quiere el formulario en modo edición. */
export function tareaEnFormulario(t: TareaConNombres, zona: string): TareaEnFormulario {
  return {
    id: t.id,
    tipo: t.tipo,
    titulo: t.titulo,
    detalle: t.detalle,
    vence: t.vence === null ? undefined : fechaParaCampo(t.vence, zona),
    repetir_dias: t.repetir_dias,
    cultivo_id: t.cultivo_id,
    estacion_id: t.estacion_id,
    origen: origenTarea(t),
  };
}

/**
 * El panel derecho de editar una tarea pendiente (`?panel=editar-tarea-<id>`): el mismo
 * formulario de apuntarla, relleno. Al guardar vuelve a la página sin el panel. No pinta nada
 * si el panel pedido no es ese o la tarea ya no se puede editar (hecha o en la papelera).
 */
export function PanelEditarTarea({ panel, zona, ruta, parametros }: { panel: string | null; zona: string } & PaginaTareas) {
  const id = tareaDelPanel(panel);
  const tarea = id === null ? null : buscarTarea(id);
  if (!tarea || tarea.hecha_en !== null) return null;
  // Los cultivos en curso y, si la tarea es de uno ya cerrado, también ese: no se pierde al guardar.
  const cultivos = listarCultivos()
    .filter((c) => c.fin === null || c.id === tarea.cultivo_id)
    .map((c) => ({ id: c.id, nombre: c.nombre }));
  return (
    <PanelDerecho id={panelEditarTarea(tarea.id)} titulo="Editar la tarea" subtitulo={tarea.titulo} ruta={ruta} parametros={parametros}>
      <FormularioTarea
        key={tarea.id}
        tarea={tareaEnFormulario(tarea, zona)}
        volver={enlacePanel(ruta, parametros, null)}
        cultivos={cultivos}
        estaciones={listarEstaciones().map((e) => ({ id: e.id, nombre: e.nombre }))}
      />
    </PanelDerecho>
  );
}
