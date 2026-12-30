import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import {
  DIAS_SEMANA,
  MODOS_CALENDARIO,
  NOMBRE_EVENTO,
  TIPOS_CALENDARIO,
  barrasDeFila,
  carrilesDe,
  diasEntre,
  eventosCalendario,
  eventosDelDia,
  fechaVecina,
  leerDia,
  leerPeticionCalendario,
  parametrosCalendario,
  periodoCalendario,
  periodoEnCurso,
  textoDia,
  textoDiasAnteriores,
  textoHora,
  tituloPeriodo,
  type EventoCalendario,
  type ModoCalendario,
  type TipoCalendario,
} from "@/lib/calendario";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { TIPOS_TAREA, buscarTarea, enlaceTarea as enlaceEnTareas, fechaParaCampo, inicioDelDia, resumenTareas, textoVence } from "@/lib/tareas";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { leerFiltroZona, listarZonas } from "@/lib/zonas";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { EstadoVacio } from "../componentes/compartidos";
import { FormularioTarea } from "../componentes/formulario-tarea";
import { Plegable } from "../componentes/plegable";
import { EnlacePanel, PanelDerecho, enlacePanel, panelPedido } from "../componentes/panel-derecho";
import { PanelEditarTarea, panelEditarTarea } from "../componentes/tareas";
import { moverDesdePanel } from "./acciones";
import { ArrastrarTareas } from "./arrastrar-tareas";
import { IconoCalendario } from "./iconos";
import { cargarVista } from "@/lib/vista-activa";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import { BarraFiltros } from "@/app/componentes/barra-filtros";
import { CampoZona } from "@/app/componentes/filtro-cajas";
import { IlustracionEspecie } from "@/app/componentes/ilustracion";
import { formatoFecha } from "@/lib/fechas";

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

/** Los hitos: los cambios de fase y la próxima oleada estimada. Se dibujan con un rombo. */
const CLASES_HITO: ReadonlySet<EventoCalendario["clase"]> = new Set(["cambio_fase", "oleada"]);

/** Cuántos colores de cultivo hay (`--categoria-1` a `--categoria-4`, paginas/calendario.css). */
const COLORES_CULTIVO = 4;

/** Un evento de un día, con el rango de días que cubre si es una estimación de varios (la oleada). */
type Punto = EventoCalendario & { rango?: string };

/**
 * Un evento de un día: su icono (o su rombo, si es un hito), su nombre (para lectores de
 * pantalla, o a la vista en la agenda), su enlace y su detalle. Es un punto compacto: el
 * detalle sale al pasar por encima o al enfocar (o tocar) su enlace; en la rejilla, flotando
 * sobre los días, y en la agenda, debajo.
 */
function Evento({
  e,
  zona,
  conNombre,
  enlaceTarea,
  fecha,
}: {
  e: Punto;
  zona: string;
  conNombre: boolean;
  enlaceTarea: (id: number) => string;
  /** Su día, junto a la marca, si sale fuera de él (lo vencido, encima de hoy). */
  fecha?: string;
}) {
  const marca = MARCA_ESTADO[e.estado];
  // Una tarea pendiente abre su panel (con «Mover a»); lo demás lleva a su página.
  const href = e.tarea_movible !== null ? enlaceTarea(e.tarea_movible) : e.href;
  const detalle = [e.rango, e.detalle].filter(Boolean).join(" ");
  return (
    <li
      className="cal-evento"
      data-tipo={e.tipo}
      data-clase={e.clase}
      data-estado={e.estado}
      data-uid={e.uid}
      data-hito={CLASES_HITO.has(e.clase) ? "si" : undefined}
      draggable={e.tarea_movible !== null ? true : undefined}
      data-tarea-mover={e.tarea_movible ?? undefined}
      data-titulo={e.tarea_movible !== null ? e.titulo : undefined}
    >
      <IconoCalendario tipo={e.tipo} />
      {conNombre ? (
        // En la agenda, el texto fluye en un bloque junto al icono.
        <span className="cal-evento-cuerpo">
          <span className="cal-nombre-tipo">{`${NOMBRE_EVENTO[e.tipo]}: `}</span>
          {e.hora_s !== null ? <time className="cal-hora">{`${textoHora(e.hora_s, zona)} `}</time> : null}
          <Link href={href} scroll={e.tarea_movible === null}>
            {e.titulo}
          </Link>
          {marca ? <span className="cal-marca">{` (${[marca, fecha].filter(Boolean).join(", ")})`}</span> : null}
          {detalle ? <span className="cal-detalle">{` ${detalle}`}</span> : null}
        </span>
      ) : (
        <>
          <span className="solo-lector">{`${NOMBRE_EVENTO[e.tipo]}: `}</span>
          {e.hora_s !== null ? <time className="cal-hora">{textoHora(e.hora_s, zona)}</time> : null}
          <Link href={href} scroll={e.tarea_movible === null}>
            {e.titulo}
          </Link>
          {marca ? <span className="solo-lector">{` (${marca})`}</span> : null}
          <span className="cal-detalle">
            <strong aria-hidden="true">{e.titulo}</strong>
            {detalle ? <span>{` ${detalle}`}</span> : null}
          </span>
        </>
      )}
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
  const zonas = listarZonas();
  const peticion = leerPeticionCalendario(parametros, zona, ahora_s, zonas);
  const { modo, fecha_s, filtro } = peticion;
  const { desde_s, hasta_s } = periodoCalendario(modo, fecha_s, zona);
  const eventos = eventosCalendario(desde_s, hasta_s, { zona, ahora_s, filtro });
  // Lo que dura varios días y va de fondo, como barra: las fases y los días de una aclimatación.
  const esTramo = (e: EventoCalendario) => e.clase === "tramo_fase" || e.clase === "aclimatacion";
  const tramos = eventos.filter(esTramo);
  const dias = diasEntre(desde_s, hasta_s, zona);
  const corta = formatoFecha("corta", zona);
  const fechaCorta = (d: number) => corta.format(new Date(d * 1000));
  // Lo de un día. La oleada estimada es un hito: se pone en el primer día de su rango que se
  // ve, y el rango va en su detalle.
  const puntuales: Punto[] = eventos
    .filter((e) => !esTramo(e))
    .map((e) => {
      // El aviso de un compañero, en hoy (o en su primer día a la vista); su detalle dice el día del cambio.
      if (e.clase === "companero") {
        const dia = Math.min(e.hasta_dia_s, Math.max(e.dia_s, hoy, dias[0] ?? e.dia_s));
        return { ...e, dia_s: dia, hasta_dia_s: dia };
      }
      if (e.clase !== "oleada" || e.dia_s === e.hasta_dia_s) return e;
      const dia = Math.max(e.dia_s, dias[0] ?? e.dia_s);
      return { ...e, dia_s: dia, hasta_dia_s: dia, rango: `Hacia el ${fechaCorta(e.dia_s)}–${fechaCorta(e.hasta_dia_s)}.` };
    });
  const cultivos = listarCultivos();
  // Cada cultivo con fases a la vista, su color (por orden de aparición) y su especie.
  const colorDe = new Map<number, number>();
  for (const t of tramos) if (t.cultivo_id !== null && !colorDe.has(t.cultivo_id)) colorDe.set(t.cultivo_id, (colorDe.size % COLORES_CULTIVO) + 1);
  const especieDe = new Map(cultivos.map((c) => [c.id, c.especie]));
  const textoTramo = (t: EventoCalendario) =>
    `${t.dia_s === t.hasta_dia_s ? textoDia(t.dia_s, zona) : `del ${textoDia(t.dia_s, zona)} al ${textoDia(t.hasta_dia_s, zona)}`}${t.estado === "prevision" ? " (previsto)" : ""}`;
  const semanas = Array.from({ length: Math.ceil(dias.length / 7) }, (_, i) => dias.slice(i * 7, i * 7 + 7));
  const estaciones = listarEstaciones();
  const resumen = resumenTareas(ahora_s, zona);

  const base = parametrosCalendario({ ...peticion, fecha_s: peticion.fechaPedida ? fecha_s : null }, zona);
  const enlace = (cambios: Parametros) => enlaceCon("/calendario", { ...base, ...cambios });
  const enlaceDia = (fecha: number, m: ModoCalendario) => enlace({ fecha: fechaParaCampo(fecha, zona), ver: m === "mes" ? undefined : m });
  const enlaceTarea = (id: number) => enlacePanel("/calendario", parametros, `tarea-${id}`);
  const enlaceNueva = (dia: number) =>
    enlaceCon("/calendario", { ...parametros, panel: "nueva-tarea", dia: fechaParaCampo(dia, zona) });
  const hayFiltros = filtro.tipos.length > 0 || filtro.estacionId !== undefined || filtro.zonaId !== undefined || filtro.cultivoId !== undefined;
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
            {pendiente ? (
              <p className="fila">
                <EnlacePanel ruta="/calendario" parametros={{ ...parametros, dia: undefined }} panel={panelEditarTarea(tarea.id)}>
                  Editar la tarea
                </EnlacePanel>
              </p>
            ) : null}
            <p className="meta">
              <Link href={pendiente ? enlaceEnTareas(tarea.id) : "/tareas#hechas"}>Verla en Tareas</Link>, donde se marca
              hecha, se pospone o se borra.
            </p>
          </div>
        ),
      };
    }
  }

  // La agenda del periodo en curso empieza en hoy: en estrecho, los días pasados y las fases
  // terminadas van plegados (`plegable-estrecho`: con sitio se ven abiertos, sin el resumen).
  const enCurso = periodoEnCurso(modo, fecha_s, ahora_s, zona);
  const diasAgenda = (lista: number[]) => (
    <ol className="cal-agenda">
      {lista.map((d) => {
        const delDia = eventosDelDia(puntuales, d);
        return (
          <li key={d} data-dia={fechaParaCampo(d, zona)} data-hoy={d === hoy ? "si" : undefined}>
            <h3>
              {textoDia(d, zona)}
              {d === hoy ? <span className="meta"> · hoy</span> : null}
            </h3>
            {delDia.length > 0 ? (
              <ul className="cal-lista lista-limpia pila hueco-1">
                {delDia.map((e) => (
                  <Evento key={e.uid} e={e} zona={zona} conNombre enlaceTarea={enlaceTarea} />
                ))}
              </ul>
            ) : (
              <p className="meta">{hayFiltros ? "Nada para hoy con estos filtros." : "Nada para hoy."}</p>
            )}
            <Link href={enlaceNueva(d)} scroll={false} className="cal-apuntar" aria-label={`Apuntar una tarea el ${textoDia(d, zona)}`} title="Apuntar una tarea este día">
              +
            </Link>
          </li>
        );
      })}
    </ol>
  );
  const fasesAgenda = (barras: ReturnType<typeof barrasDeFila<EventoCalendario>>) => (
    <ul className="cal-lista lista-limpia pila hueco-2">
      {barras.map(({ tramo: t, desde, hasta }) => (
        <li
          key={t.uid}
          className="cal-tramo-agenda"
          data-tramo-fase={t.uid}
          data-estado={t.estado}
          data-color={t.cultivo_id !== null ? colorDe.get(t.cultivo_id) : undefined}
          style={{ "--desde": desde, "--hasta": hasta + 1, "--total": dias.length } as CSSProperties}
        >
          <IlustracionEspecie especie={t.cultivo_id !== null ? especieDe.get(t.cultivo_id) : null} tamano="pequena" className="cal-ilustracion" />
          <Link href={t.href}>
            {t.clase === "aclimatacion" ? null : <span className="solo-lector">Fase: </span>}
            {t.titulo}
          </Link>{" "}
          <span className="cal-tramo-fechas meta">{textoTramo(t)}</span>
          <span className="cal-pista" aria-hidden="true">
            <span />
          </span>
        </li>
      ))}
    </ul>
  );

  const listaAgenda = (clase: string) => {
    const conEventos = dias.filter((d) => eventosDelDia(puntuales, d).length > 0);
    const pasados = enCurso ? conEventos.filter((d) => d < hoy) : [];
    // Hoy sale siempre en el periodo en curso, aunque no tenga nada.
    const abiertos = enCurso ? dias.filter((d) => d === hoy || (d > hoy && conEventos.includes(d))) : conEventos;
    const anteriores = puntuales.filter((e) => e.dia_s < hoy);
    const vencidas = pasados.length > 0 ? anteriores.filter((e) => e.estado === "vencida") : [];
    const barras = barrasDeFila(tramos, dias);
    const terminadas = enCurso ? barras.filter((b) => b.tramo.hasta_dia_s < hoy) : [];
    const vigentes = barras.filter((b) => !terminadas.includes(b));
    return (
      <div className={clase} data-agenda>
        {tramos.length > 0 ? (
          <section className="cal-fases-agenda" aria-labelledby={`${clase}-fases`}>
            <h3 id={`${clase}-fases`}>Fases de los cultivos en este periodo</h3>
            <div className="cal-escala meta" aria-hidden="true">
              <span>{fechaCorta(dias[0])}</span>
              <span>{fechaCorta(dias[dias.length - 1])}</span>
            </div>
            {terminadas.length > 0 ? (
              <Plegable
                resumen={terminadas.length === 1 ? "1 fase terminada" : `${terminadas.length} fases terminadas`}
                className="plegable-estrecho"
                data-fases-terminadas={terminadas.length}
              >
                {fasesAgenda(terminadas)}
              </Plegable>
            ) : null}
            {vigentes.length > 0 ? fasesAgenda(vigentes) : null}
          </section>
        ) : null}
        {conEventos.length === 0 ? (
          hayFiltros ? (
            <EstadoVacio motivo="filtro">Nada con estos filtros en este periodo.</EstadoVacio>
          ) : (
            <EstadoVacio
              para="El calendario junta lo que tiene fecha: tareas, cambios de fase programados y cosechas."
              accion={
                <BotonEnlace href="/tareas#nueva" variante="secundario">
                  Apuntar una tarea
                </BotonEnlace>
              }
            >
              Nada con fecha en este periodo.
            </EstadoVacio>
          )
        ) : (
          <>
            {pasados.length > 0 ? (
              <Plegable
                resumen={textoDiasAnteriores(
                  dias.filter((d) => d < hoy).length,
                  anteriores,
                  filtro.tipos.length === 0 || filtro.tipos.includes("tarea"),
                )}
                className="plegable-estrecho cal-pasados"
                data-dias-anteriores={pasados.length}
              >
                {diasAgenda(pasados)}
              </Plegable>
            ) : null}
            {/* Lo vencido, a la vista con los días pasados plegados; abiertos, ya sale en su día. */}
            {vencidas.length > 0 ? (
              <ul className="cal-agenda cal-vencidas" data-vencidas-agenda={vencidas.length}>
                <li>
                  <h3>Vencidas sin hacer</h3>
                  <ul className="cal-lista lista-limpia pila hueco-1">
                    {vencidas.map((e) => (
                      <Evento key={e.uid} e={e} zona={zona} conNombre enlaceTarea={enlaceTarea} fecha={fechaCorta(e.dia_s)} />
                    ))}
                  </ul>
                </li>
              </ul>
            ) : null}
            {diasAgenda(abiertos)}
          </>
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
        <nav className="fila hueco-2" aria-label="Periodo">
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
        <SelectorSegmentado
          etiqueta="Vista"
          actual={modo}
          opciones={(Object.keys(MODOS_CALENDARIO) as ModoCalendario[]).map((m) => ({
            id: m,
            texto: MODOS_CALENDARIO[m],
            href: enlace({ ver: m === "mes" ? undefined : m }),
            datos: { "data-modo": m },
          }))}
        />
      </div>

      <BarraFiltros
        accion="/calendario"
        etiqueta="Filtrar el calendario"
        ocultos={[...(modo !== "mes" ? [["ver", modo] as const] : []), ...(peticion.fechaPedida ? [["fecha", fechaParaCampo(fecha_s, zona)] as const] : [])]}
        quitar={hayFiltros ? enlaceCon("/calendario", { ver: base.ver, fecha: base.fecha }) : null}
        plegarEnEstrecho
        data-filtros-calendario
      >
        <fieldset>
          <legend>Qué sale</legend>
          {(Object.keys(TIPOS_CALENDARIO) as TipoCalendario[]).map((t) => (
            <CampoCasilla
              key={t}
              className="cal-leyenda"
              data-tipo={t}
              etiqueta={
                <>
                  <IconoCalendario tipo={t} /> {TIPOS_CALENDARIO[t]}
                </>
              }
            >
              <input type="checkbox" name="tipo" value={t} defaultChecked={filtro.tipos.length === 0 || filtro.tipos.includes(t)} />
            </CampoCasilla>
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
        <CampoZona id="cal-zona" estaciones={estaciones} zonas={zonas} filtro={leerFiltroZona(parametros.zona, zonas)} />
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
      </BarraFiltros>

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
            <ol className="cal-semanas">
              {semanas.map((semana) => {
                const barras = barrasDeFila(tramos, semana);
                return (
                  <li key={semana[0]} className="cal-semana" data-carriles={carrilesDe(barras)} style={{ "--carriles": carrilesDe(barras) } as CSSProperties}>
                    {barras.length > 0 ? (
                      <ul className="cal-carriles lista-limpia" aria-label={`Fases de la semana del ${textoDia(semana[0], zona)}`}>
                        {barras.map(({ tramo: t, desde, hasta, carril, sigueAntes, sigueDespues }) => (
                          <li
                            key={t.uid}
                            className="cal-fase"
                            data-barra-fase={t.uid}
                            data-estado={t.estado}
                            data-color={t.cultivo_id !== null ? colorDe.get(t.cultivo_id) : undefined}
                            data-sigue-antes={sigueAntes ? "si" : undefined}
                            data-sigue-despues={sigueDespues ? "si" : undefined}
                            style={{ "--desde": desde + 1, "--dias": hasta - desde + 1, "--carril": carril + 1 } as CSSProperties}
                          >
                            <Link href={t.href} title={`${t.titulo}, ${textoTramo(t)}. ${t.detalle}`}>
                              <IlustracionEspecie especie={t.cultivo_id !== null ? especieDe.get(t.cultivo_id) : null} tamano="pequena" className="cal-ilustracion" />
                              {t.clase === "aclimatacion" ? null : <span className="solo-lector">Fase: </span>}
                              <span className="cal-fase-texto">{t.titulo}</span>
                              <span className="solo-lector">{`, ${textoTramo(t)}. ${t.detalle}`}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <ol className="cal-dias">
                      {semana.map((d, i) => {
                        const fecha = fechaParaCampo(d, zona);
                        const delDia = eventosDelDia(puntuales, d);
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
                                <span aria-hidden="true">{modo === "semana" ? `${DIAS_SEMANA[i].slice(0, 3)} ${fecha.slice(8).replace(/^0/, "")}` : fecha.slice(8).replace(/^0/, "")}</span>
                                <span className="solo-lector">{`${textoDia(d, zona)}${d === hoy ? ", hoy" : ""}`}</span>
                              </h3>
                              <Link href={enlaceNueva(d)} scroll={false} className="cal-apuntar" aria-label={`Apuntar una tarea el ${textoDia(d, zona)}`} title="Apuntar una tarea este día">
                                +
                              </Link>
                            </div>
                            {barras.length > 0 ? <div className="cal-hueco-barras" aria-hidden="true" /> : null}
                            {visibles.length > 0 ? (
                              <ul className="cal-lista lista-limpia">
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
      {/* «Editar la tarea» desde su panel: el mismo formulario, relleno. */}
      <PanelEditarTarea panel={panel} zona={zona} ruta="/calendario" parametros={{ ...parametros, dia: undefined }} />
    </>
  );
}
