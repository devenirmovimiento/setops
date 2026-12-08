import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import {
  DIAS_SEMANA,
  MODOS_CALENDARIO,
  NOMBRE_EVENTO,
  TIPOS_CALENDARIO,
  diasEntre,
  eventosCalendario,
  eventosDelDia,
  fechaVecina,
  leerDia,
  leerPeticionCalendario,
  parametrosCalendario,
  periodoCalendario,
  textoDia,
  textoHora,
  tituloPeriodo,
  type EventoCalendario,
  type ModoCalendario,
  type TipoCalendario,
} from "@/lib/calendario";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { TIPOS_TAREA, buscarTarea, fechaParaCampo, inicioDelDia, resumenTareas, textoVence } from "@/lib/tareas";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Vacio } from "../componentes/compartidos";
import { FormularioTarea } from "../componentes/formulario-tarea";
import { PanelDerecho, enlacePanel, panelPedido } from "../componentes/panel-derecho";
import { moverDesdePanel } from "./acciones";
import { ArrastrarTareas } from "./arrastrar-tareas";
import { IconoCalendario } from "./iconos";
import { cargarVista } from "@/lib/vista-activa";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Calendario" };

type Parametros = Record<string, string | string[] | undefined>;

/** En el mes, cuántos eventos caben en un día antes del «N más». */
const EVENTOS_POR_DIA_MES = 4;

const MARCA_ESTADO: Partial<Record<EventoCalendario["estado"], string>> = {
  vencida: "vencida",
  prevision: "previsto",
  hecha: "hecha",
};

/** Un evento: su icono, su nombre (para lectores de pantalla, o a la vista en la agenda) y su enlace. */
function Evento({
  e,
  zona,
  conNombre,
  enlaceTarea,
}: {
  e: EventoCalendario;
  zona: string;
  conNombre: boolean;
  enlaceTarea: (id: number) => string;
}) {
  const marca = MARCA_ESTADO[e.estado];
  // Una tarea pendiente abre su panel (con «Mover a»); lo demás lleva a su página.
  const href = e.tarea_movible !== null ? enlaceTarea(e.tarea_movible) : e.href;
  return (
    <li
      className="cal-evento"
      data-tipo={e.tipo}
      data-clase={e.clase}
      data-estado={e.estado}
      data-uid={e.uid}
      draggable={e.tarea_movible !== null ? true : undefined}
      data-tarea-mover={e.tarea_movible ?? undefined}
      data-titulo={e.tarea_movible !== null ? e.titulo : undefined}
      title={e.detalle || undefined}
    >
      <IconoCalendario tipo={e.tipo} />
      <span className={conNombre ? "cal-nombre-tipo" : "solo-lector"}>{`${NOMBRE_EVENTO[e.tipo]}: `}</span>
      {e.hora_s !== null ? <time className="cal-hora">{textoHora(e.hora_s, zona)}</time> : null}
      <Link href={href} scroll={e.tarea_movible === null}>
        {e.titulo}
      </Link>
      {marca ? <span className={conNombre ? "cal-marca" : "solo-lector"}>{` (${marca})`}</span> : null}
    </li>
  );
}

export default async function Calendario({ searchParams }: { searchParams: Promise<Parametros> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const hoy = inicioDelDia(ahora_s, zona);
  const peticion = leerPeticionCalendario(parametros, zona, ahora_s);
  const { modo, fecha_s, filtro } = peticion;
  const { desde_s, hasta_s } = periodoCalendario(modo, fecha_s, zona);
  const eventos = eventosCalendario(desde_s, hasta_s, { zona, ahora_s, filtro });
  const tramos = eventos.filter((e) => e.clase === "tramo_fase");
  const puntuales = eventos.filter((e) => e.clase !== "tramo_fase");
  const dias = diasEntre(desde_s, hasta_s, zona);
  const cultivos = listarCultivos();
  const estaciones = listarEstaciones();
  const resumen = resumenTareas(ahora_s, zona);

  const base = parametrosCalendario({ ...peticion, fecha_s: peticion.fechaPedida ? fecha_s : null }, zona);
  const enlace = (cambios: Parametros) => enlaceCon("/calendario", { ...base, ...cambios });
  const enlaceDia = (fecha: number, m: ModoCalendario) => enlace({ fecha: fechaParaCampo(fecha, zona), ver: m === "mes" ? undefined : m });
  const enlaceTarea = (id: number) => enlacePanel("/calendario", parametros, `tarea-${id}`);
  const enlaceNueva = (dia: number) =>
    enlaceCon("/calendario", { ...parametros, panel: "nueva-tarea", dia: fechaParaCampo(dia, zona) });
  const hayFiltros = filtro.tipos.length > 0 || filtro.estacionId !== undefined || filtro.cultivoId !== undefined;
  const mesDeLaFecha = fechaParaCampo(fecha_s, zona).slice(0, 7);
  const titulo = tituloPeriodo(modo, fecha_s, zona);

  // El panel derecho: apuntar una tarea en un día, o una tarea con «Mover a».
  const panel = panelPedido(parametros);
  let contenidoPanel: { id: string; titulo: string; subtitulo?: string; cuerpo: ReactNode } | null = null;
  if (panel === "nueva-tarea") {
    const dia = leerDia(typeof parametros.dia === "string" ? parametros.dia : undefined, zona) ?? hoy;
    contenidoPanel = {
      id: panel,
      titulo: "Apuntar una tarea",
      subtitulo: `Para el ${textoDia(dia, zona)}`,
      cuerpo: (
        <FormularioTarea
          key={fechaParaCampo(dia, zona)}
          vence={fechaParaCampo(dia, zona)}
          cultivos={cultivos.filter((c) => c.fin === null).map((c) => ({ id: c.id, nombre: c.nombre }))}
          estaciones={estaciones.map((e) => ({ id: e.id, nombre: e.nombre }))}
        />
      ),
    };
  } else if (panel?.startsWith("tarea-")) {
    const tarea = buscarTarea(Number(panel.slice("tarea-".length)));
    if (tarea) {
      const pendiente = tarea.hecha_en === null;
      contenidoPanel = {
        id: panel,
        titulo: tarea.titulo,
        subtitulo: `${TIPOS_TAREA[tarea.tipo]} · ${pendiente ? textoVence(tarea, ahora_s, zona) : "hecha"}`,
        cuerpo: (
          <div className="cal-panel-tarea" data-panel-tarea={tarea.id}>
            {tarea.detalle ? <p>{tarea.detalle}</p> : null}
            <ul className="cal-vinculos">
              {tarea.cultivo_id !== null ? (
                <li>
                  Cultivo: <Link href={`/cultivos/${tarea.cultivo_id}`}>{tarea.cultivo_nombre}</Link>
                </li>
              ) : null}
              {tarea.estacion_id !== null ? (
                <li>
                  Estación: <Link href={`/estaciones/${tarea.estacion_id}`}>{tarea.estacion_nombre}</Link>
                </li>
              ) : null}
              {tarea.repetir_dias !== null ? <li>{`Se repite cada ${tarea.repetir_dias} ${tarea.repetir_dias === 1 ? "día" : "días"}.`}</li> : null}
            </ul>
            {pendiente && tarea.vence !== null ? (
              <form action={moverDesdePanel} className="formulario-cultivo pila hueco-4" data-formulario="mover-tarea">
                <input type="hidden" name="id" value={tarea.id} />
                <input type="hidden" name="volver" value={enlaceCon("/calendario", parametros)} />
                <div className="campos">
                  <Campo etiqueta="Mover a">
                    <input id={`mover-tarea-${tarea.id}`} name="fecha" type="date" required defaultValue={fechaParaCampo(tarea.vence, zona)} />
                  </Campo>
                </div>
                <div className="fila">
                  <Boton type="submit">Mover</Boton>
                </div>
              </form>
            ) : null}
            <p className="meta">
              <Link href={pendiente ? `/tareas#tarea-${tarea.id}` : "/tareas#hechas"}>Verla en Tareas</Link>, donde se marca
              hecha, se pospone o se borra.
            </p>
          </div>
        ),
      };
    }
  }

  const listaAgenda = (clase: string) => {
    const conEventos = dias.filter((d) => eventosDelDia(puntuales, d).length > 0);
    return (
      <div className={clase} data-agenda>
        {tramos.length > 0 ? (
          <section className="cal-fases-agenda" aria-labelledby={`${clase}-fases`}>
            <h3 id={`${clase}-fases`}>Fases de los cultivos en este periodo</h3>
            <ul className="cal-lista lista-limpia pila hueco-1">
              {tramos.map((t) => (
                <li key={t.uid} className="cal-tramo-agenda" data-uid={t.uid} data-estado={t.estado}>
                  <IconoCalendario tipo="fase" />
                  <Link href={t.href}>{t.titulo}</Link>{" "}
                  <span className="meta">
                    {t.dia_s === t.hasta_dia_s
                      ? textoDia(t.dia_s, zona)
                      : `del ${textoDia(t.dia_s, zona)} al ${textoDia(t.hasta_dia_s, zona)}`}
                    {t.estado === "prevision" ? " (previsto)" : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {conEventos.length === 0 ? (
          hayFiltros ? (
            <Vacio motivo="filtro">Nada con estos filtros en este periodo.</Vacio>
          ) : (
            <Vacio
              para="El calendario junta lo que tiene fecha: tareas, cambios de fase programados y cosechas."
              accion={
                <BotonEnlace href="/tareas#nueva" variante="secundario">
                  Apuntar una tarea
                </BotonEnlace>
              }
            >
              Nada con fecha en este periodo.
            </Vacio>
          )
        ) : (
          <ol className="cal-agenda">
            {conEventos.map((d) => (
              <li key={d} data-dia={fechaParaCampo(d, zona)} data-hoy={d === hoy ? "si" : undefined}>
                <h3>
                  {textoDia(d, zona)}
                  {d === hoy ? <span className="meta"> · hoy</span> : null}
                </h3>
                <ul className="cal-lista lista-limpia pila hueco-1">
                  {eventosDelDia(puntuales, d).map((e) => (
                    <Evento key={e.uid} e={e} zona={zona} conNombre enlaceTarea={enlaceTarea} />
                  ))}
                </ul>
                <p className="meta">
                  <Link href={enlaceNueva(d)} scroll={false}>
                    Apuntar una tarea este día
                  </Link>
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  };

  return (
    <>
      <CabeceraSeccion
        titulo="Calendario"
        debajo={
          <p className="resumen-portada">
            Lo que tiene fecha, junto: cambios de fase, tareas, cosechas, mantenimientos e inicio y cierre de cultivos.{" "}
            {resumen.vencidas > 0 ? (
              <Link href="/tareas" data-vencidas={resumen.vencidas}>
                {resumen.vencidas === 1 ? "Hay 1 tarea vencida" : `Hay ${resumen.vencidas} tareas vencidas`}
              </Link>
            ) : null}
          </p>
        }
      />

      <div className="cal-barra">
        <nav className="cal-navegacion fila hueco-2" aria-label="Periodo">
          <BotonEnlace href={enlace({ fecha: fechaParaCampo(fechaVecina(modo, fecha_s, -1, zona), zona) })} variante="secundario" tamano="pequeno" rel="prev">
            {modo === "semana" ? "Semana anterior" : "Mes anterior"}
          </BotonEnlace>
          <BotonEnlace href={enlace({ fecha: undefined })} variante="secundario" tamano="pequeno" aria-current={!peticion.fechaPedida ? "page" : undefined}>
            Hoy
          </BotonEnlace>
          <BotonEnlace href={enlace({ fecha: fechaParaCampo(fechaVecina(modo, fecha_s, 1, zona), zona) })} variante="secundario" tamano="pequeno" rel="next">
            {modo === "semana" ? "Semana siguiente" : "Mes siguiente"}
          </BotonEnlace>
        </nav>
        <h2 className="cal-titulo" data-periodo={modo === "semana" ? fechaParaCampo(desde_s, zona) : mesDeLaFecha}>
          {titulo.charAt(0).toUpperCase() + titulo.slice(1)}
        </h2>
        <nav className="cal-modos rangos" aria-label="Vista">
          {(Object.keys(MODOS_CALENDARIO) as ModoCalendario[]).map((m) => (
            <Link key={m} href={enlace({ ver: m === "mes" ? undefined : m })} aria-current={modo === m ? "page" : undefined} data-modo={m}>
              {MODOS_CALENDARIO[m]}
            </Link>
          ))}
        </nav>
      </div>

      <form method="get" action="/calendario" className="cal-filtros" data-filtros-calendario>
        {modo !== "mes" ? <input type="hidden" name="ver" value={modo} /> : null}
        {peticion.fechaPedida ? <input type="hidden" name="fecha" value={fechaParaCampo(fecha_s, zona)} /> : null}
        <fieldset>
          <legend>Qué sale</legend>
          {(Object.keys(TIPOS_CALENDARIO) as TipoCalendario[]).map((t) => (
            <label key={t} className="casilla cal-leyenda" data-tipo={t}>
              <input type="checkbox" name="tipo" value={t} defaultChecked={filtro.tipos.length === 0 || filtro.tipos.includes(t)} />
              <IconoCalendario tipo={t} /> {TIPOS_CALENDARIO[t]}
            </label>
          ))}
        </fieldset>
        <Campo etiqueta="Caja">
          <select id="cal-caja" name="caja" defaultValue={filtro.estacionId ?? ""}>
            <option value="">Todas</option>
            {estaciones.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Cultivo">
          <select id="cal-cultivo" name="cultivo" defaultValue={filtro.cultivoId ?? ""}>
            <option value="">Todos</option>
            {cultivos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fin === null ? c.nombre : `${c.nombre} (cerrado)`}
              </option>
            ))}
          </select>
        </Campo>
        <div className="fila">
          <Boton type="submit" variante="secundario">
            Filtrar
          </Boton>
          {hayFiltros ? (
            <Link href={enlaceCon("/calendario", { ver: base.ver, fecha: base.fecha })} data-quitar-filtros>
              Quitar los filtros
            </Link>
          ) : null}
        </div>
      </form>

      {modo === "agenda" ? (
        listaAgenda("cal-agenda-sola")
      ) : (
        <>
          <section className="cal-rejilla" data-modo={modo} aria-label={`Calendario: ${titulo}`}>
            <ol className="cal-cabecera" aria-hidden="true">
              {DIAS_SEMANA.map((d) => (
                <li key={d}>{d.slice(0, 3)}</li>
              ))}
            </ol>
            <ol className="cal-dias">
              {dias.map((d) => {
                const fecha = fechaParaCampo(d, zona);
                const delDia = eventosDelDia(puntuales, d);
                const fondo = eventosDelDia(tramos, d);
                const visibles = modo === "mes" ? delDia.slice(0, EVENTOS_POR_DIA_MES) : delDia;
                const fuera = modo === "mes" && fecha.slice(0, 7) !== mesDeLaFecha;
                return (
                  <li
                    key={d}
                    className="cal-dia"
                    data-dia={fecha}
                    data-soltar-dia={fecha}
                    data-hoy={d === hoy ? "si" : undefined}
                    data-fuera={fuera ? "si" : undefined}
                    data-vacio={delDia.length === 0 ? "si" : undefined}
                  >
                    <div className="cal-dia-cabecera">
                      <h3 className="cal-fecha">
                        <span aria-hidden="true">{modo === "semana" ? `${DIAS_SEMANA[(dias.indexOf(d)) % 7].slice(0, 3)} ${fecha.slice(8).replace(/^0/, "")}` : fecha.slice(8).replace(/^0/, "")}</span>
                        <span className="solo-lector">{`${textoDia(d, zona)}${d === hoy ? ", hoy" : ""}`}</span>
                      </h3>
                      <Link href={enlaceNueva(d)} scroll={false} className="cal-apuntar" aria-label={`Apuntar una tarea el ${textoDia(d, zona)}`} title="Apuntar una tarea este día">
                        +
                      </Link>
                    </div>
                    {fondo.length > 0 ? (
                      <ul className="cal-fondo lista-limpia pila hueco-1">
                        {fondo.map((t) => (
                          <li key={t.uid} data-uid={t.uid} data-estado={t.estado} title={t.detalle}>
                            <span className="solo-lector">Fase: </span>
                            <Link href={t.href}>{t.titulo}</Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {visibles.length > 0 ? (
                      <ul className="cal-lista lista-limpia pila hueco-1">
                        {visibles.map((e) => (
                          <Evento key={e.uid} e={e} zona={zona} conNombre={false} enlaceTarea={enlaceTarea} />
                        ))}
                      </ul>
                    ) : null}
                    {delDia.length > visibles.length ? (
                      <Link href={enlaceDia(d, "semana")} className="cal-mas meta">
                        {`${delDia.length - visibles.length} más`}
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>
          {/* En pantallas estrechas la rejilla no cabe: se ve esta agenda (paginas/calendario.css). */}
          {listaAgenda("cal-agenda-movil")}
          <ArrastrarTareas />
          <p className="ayuda-seccion" data-ayuda-seccion>
            Pulsa «+» en un día para apuntar una tarea. Una tarea se cambia de día arrastrándola, o abriéndola y usando «Mover
            a». Los cambios de fase se reprograman desde su cultivo.
          </p>
        </>
      )}
      <p className="meta">
        Para verlo en otro calendario (el del móvil, Thunderbird…), suscríbete a su dirección iCal: está en{" "}
        <Link href="/sistema#calendario">Sistema</Link>.
      </p>

      {contenidoPanel ? (
        <PanelDerecho id={contenidoPanel.id} titulo={contenidoPanel.titulo} subtitulo={contenidoPanel.subtitulo} ruta="/calendario" parametros={{ ...parametros, dia: undefined }}>
          {contenidoPanel.cuerpo}
        </PanelDerecho>
      ) : null}
    </>
  );
}
