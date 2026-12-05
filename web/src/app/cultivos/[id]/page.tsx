import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { notFound } from "next/navigation";
import {
  TIPOS_ANOTACION,
  ahoraSegundos,
  cultivoConTotales,
  cultivosEnCurso,
  diasTranscurridos,
  estanciasDe,
  fechaFormulario,
  fechaHoraFormulario,
  gramos,
  listarAnotaciones,
  rendimiento,
} from "@/lib/cultivos";
import { buscarEstacion, listarEstaciones } from "@/lib/estaciones";
import { recolector } from "@/lib/recolector";
import { climaCultivoEnCache } from "@/lib/estadisticas";
import { fotosDeCultivo } from "@/lib/fotos";
import { medidasMiniatura } from "@/lib/fotos-formato";
import { listarPerfiles } from "@/lib/perfiles";
import { ESTADOS_PROGRAMACION, listarProgramaciones, type EstadoProgramacion } from "@/lib/programaciones";
import { lineaDeTiempo } from "@/lib/recetas";
import {
  ANOTACIONES_EN_DIARIO,
  omitidoCultivo,
  seccionesCultivo,
  type IdSeccionCultivo,
} from "@/lib/secciones-cultivo";
import { enlaceVista } from "@/lib/vista";
import { vistaDePagina } from "@/lib/vista-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";
import { TablaClima } from "../../componentes/clima-cultivo";
import { BarrasOleadas, TablaRendimiento, nombreOleada } from "../../componentes/rendimiento-cultivo";
import { borrarAnotacion, borrarFoto, cancelarFase } from "../acciones";
import {
  BotonMandar,
  FormularioAnotacion,
  FormularioCierre,
  FormularioTraslado,
  FormularioCultivo,
  FormularioProgramacion,
} from "../../componentes/formularios-cultivo";
import { InsigniaCultivo, dias, porcentaje } from "../../componentes/lista-cultivos";
import { Migas } from "../../componentes/migas";
import { Ayuda, Insignia, Vacio, type TonoInsignia } from "../../componentes/compartidos";
import { BotonConfirmar } from "../../componentes/boton-confirmar";
import { FranjaVista, PieProfundidad } from "../../componentes/vista";
import { EnlacePanel, PanelDerecho, panelPedido } from "../../componentes/panel-derecho";
import { SeccionConsignas } from "../../componentes/seccion-consignas";

const TONO_PROGRAMACION: Record<EstadoProgramacion, TonoInsignia> = {
  pendiente: "aviso",
  aplicada: "bien",
  fallida: "grave",
  cancelada: "neutro",
};

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function cultivoPedido(id: string) {
  return /^\d+$/.test(id) ? cultivoConTotales(Number(id)) : null;
}

/** Título de la pestaña: el nombre del cultivo («Gírgola otoño · Cultivos · setops»). */
export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const cultivo = cultivoPedido((await params).id);
  return { title: cultivo ? `${cultivo.nombre} · Cultivos` : "Cultivo no encontrado" };
}

/**
 * Un cultivo: sus datos, lo cosechado, el diario y la anotación rápida. Qué secciones hay
 * y en qué modo sale cada una lo dice `src/lib/secciones-cultivo.ts`. Día a día: cabecera,
 * línea de tiempo, datos, «Anotar», los cambios de fase pendientes y las últimas
 * anotaciones con las miniaturas de sus fotos, y si hay cosechas, el total y la última oleada; en profundidad, además,
 * todas las programaciones con su formulario, el rendimiento por oleada, el clima del cultivo, el diario completo, cerrar y editar.
 */
export default async function DetalleCultivo({ params, searchParams }: Parametros) {
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) notFound();
  const parametros = await searchParams;
  const vista = await vistaDePagina(parametros);
  const profundo = vista.vista === "profundo";
  const ruta = `/cultivos/${cultivo.id}`;
  // Panel derecho: las consignas de su caja (`?panel=consignas`), sin salir del cultivo.
  const cajaEnPanel = cultivo.fin === null && panelPedido(parametros) === "consignas" ? buscarEstacion(cultivo.estacion_id) : null;
  const consignasDeCaja = cajaEnPanel ? (await recolector().instantanea(cajaEnPanel)).vivo.consignas : null;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const anotaciones = listarAnotaciones(cultivo.id);
  const fotos = fotosDeCultivo(cultivo.id);
  const cosecha = rendimiento(cultivo.id, zona, undefined, ahora_s)!;
  const ultima = cosecha.oleadas.find((o) => o.oleada !== null && o.oleada === cosecha.ultima_oleada) ?? null;
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" });
  const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const enCurso = cultivo.fin === null;
  const eficiencia = porcentaje(cultivo.eficiencia_pct);
  const programaciones = listarProgramaciones(cultivo.id);
  // En día a día, solo los cambios de fase que aún no se han aplicado.
  const programacionesVistas = profundo ? programaciones : programaciones.filter((p) => p.estado === "pendiente");
  const anotacionesVistas = profundo ? anotaciones : anotaciones.slice(0, ANOTACIONES_EN_DIARIO);
  // Su caja: las estancias (más de una si se ha trasladado) y los cultivos con los que la comparte.
  const estancias = estanciasDe(cultivo.id);
  const enLaCaja = enCurso ? cultivosEnCurso(cultivo.estacion_id) : [];
  const companeros = enLaCaja.filter((c) => c.id !== cultivo.id);
  const queManda = enLaCaja.find((c) => c.manda === 1) ?? null;
  const destinos = enCurso
    ? listarEstaciones()
        .filter((e) => e.id !== cultivo.estacion_id)
        .map((e) => {
          const ocupadas = cultivosEnCurso(e.id).length;
          return { id: e.id, nombre: e.nombre, llena: ocupadas >= e.plazas ? "sin plazas libres" : null };
        })
    : [];
  const presentes: Partial<Record<IdSeccionCultivo, boolean>> = {
    caja: enCurso || estancias.length > 1,
    programadas: enCurso || programaciones.length > 0,
    cerrar: enCurso,
    rendimiento: cosecha.cosechas > 0,
  };
  const pintadas = new Set(seccionesCultivo(vista.vista, presentes).map((s) => s.id));
  const omitido = omitidoCultivo(presentes, {
    diario: anotaciones.length <= ANOTACIONES_EN_DIARIO,
    programadas: !enCurso && programacionesVistas.length === programaciones.length,
    // Cerrado, la sección solo cuenta por qué cajas pasó: en profundidad no hay más.
    caja: !enCurso,
  });
  // El clima del cultivo (consultas agregadas sobre sus lecturas) solo se calcula en profundidad.
  const clima = pintadas.has("clima") ? climaCultivoEnCache(cultivo, anotaciones, ahora_s) : null;
  const linea = enCurso ? lineaDeTiempo(programaciones, ahora_s, zona) : null;
  // Propuesta: la fecha de la siguiente fase de la receta; sin ella, a los 14 días del inicio
  // (incubación → fructificación) o, si ya pasaron, en una hora.
  const propuesta = linea?.siguiente?.cuando ?? Math.max(cultivo.inicio + 14 * 86_400, ahora_s + 3600);

  return (
    <>
      <Migas niveles={[{ texto: "Cultivos", href: "/cultivos" }, { texto: cultivo.nombre }]} />
      <FranjaVista vista={vista} ruta={ruta} />

      <section id="resumen" className="panel" data-cultivo={cultivo.nombre}>
        <div className="tarjeta-cabecera">
          <h1>{cultivo.nombre}</h1>
          <InsigniaCultivo enCurso={enCurso} />
        </div>
        {profundo ? (
          <nav className="indice-estacion" aria-label="Secciones del cultivo" data-indice>
            <ul>
              {seccionesCultivo("profundo", presentes)
                .filter((s) => s.id !== "resumen")
                .map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`}>{s.titulo}</a>
                  </li>
                ))}
            </ul>
          </nav>
        ) : null}
        <p className="meta">
          En <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
          {cultivo.especie ? ` · ${cultivo.especie}` : ""}
          {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""}
          {cultivo.sustrato_g !== null ? ` (${gramos(cultivo.sustrato_g)})` : ""}
          {cultivo.receta ? ` · receta «${cultivo.receta}»` : ""}
        </p>
        {linea ? (
          <p className="linea-de-tiempo" data-linea-de-tiempo>
            {linea.actual ? (
              <>
                <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                {linea.actual.estado === "pendiente"
                  ? " (el perfil aún no se ha aplicado)"
                  : linea.actual.estado === "fallida"
                    ? " (el perfil no se pudo aplicar)"
                    : ""}
                .
              </>
            ) : null}
            {linea.siguiente ? (
              <>
                {" "}
                Siguiente: <strong>{linea.siguiente.nombre}</strong>, el{" "}
                <time dateTime={new Date(linea.siguiente.cuando * 1000).toISOString()}>
                  {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
                </time>
                .
              </>
            ) : (
              " Es la última fase de la receta."
            )}
          </p>
        ) : null}
        <dl className="datos-cultivo">
          <div>
            <dt>{enCurso ? "Día" : "Duración"}</dt>
            <dd>
              {enCurso
                ? `${diasTranscurridos(cultivo.inicio, ahora_s, zona)}, desde el ${fecha.format(new Date(cultivo.inicio * 1000))}`
                : `${dias(diasTranscurridos(cultivo.inicio, cultivo.fin!, zona))}, del ${fecha.format(
                    new Date(cultivo.inicio * 1000),
                  )} al ${fecha.format(new Date(cultivo.fin! * 1000))}`}
            </dd>
          </div>
          <div>
            <dt>Cosechado</dt>
            <dd>
              {gramos(cultivo.cosechado_g)} en {cultivo.cosechas} {cultivo.cosechas === 1 ? "cosecha" : "cosechas"}
            </dd>
          </div>
          <div>
            <dt>Eficiencia biológica</dt>
            <dd>{eficiencia ?? "sin peso del sustrato"}</dd>
          </div>
        </dl>
        {cultivo.notas ? <p className="notas-cultivo">{cultivo.notas}</p> : null}
      </section>

      <section id="anotar">
        <h2>Anotar</h2>
        <FormularioAnotacion cultivoId={cultivo.id} ultimaOleada={cosecha.ultima_oleada} />
      </section>

      {pintadas.has("programadas") ? (
        <section id="programadas">
          <h2>{profundo ? "Cambios de fase programados" : "Cambios de fase pendientes"}</h2>
          <Ayuda larga vista={vista.vista}>
            A la hora elegida, la web aplica el perfil (humedad, CO₂, temperatura y renovación; nunca los tiempos
            máximos) a la estación y lo apunta en el diario. Si la estación no responde, lo reintenta cada minuto
            durante 24 h. Necesita la web encendida: si está apagada a esa hora, la caja sigue sola con las consignas
            que tenía, y al volver se aplica si no han pasado más de 24 h.
          </Ayuda>
          {programacionesVistas.length > 0 ? (
            <ol className="eventos diario programaciones">
              {programacionesVistas.map((p) => (
                <li key={p.id} className={`evento programacion-${p.estado}`} data-estado={p.estado}>
                  <time dateTime={new Date(p.cuando * 1000).toISOString()}>
                    {fechaHora.format(new Date(p.cuando * 1000))}
                  </time>
                  <Insignia tono={TONO_PROGRAMACION[p.estado]} className="gravedad">
                    {ESTADOS_PROGRAMACION[p.estado]}
                  </Insignia>
                  <span className="mensaje">
                    {p.fase ? `${p.fase}: ` : ""}
                    {p.perfil_nombre}
                    {p.detalle && p.estado !== "cancelada" ? (
                      <>
                        {" · "}
                        {p.estado === "pendiente" ? `Reintentando: ${p.detalle}` : p.detalle}
                      </>
                    ) : null}
                  </span>
                  {p.estado === "pendiente" ? (
                    <BotonConfirmar
                      accion={cancelarFase}
                      campos={{ id: p.id }}
                      etiqueta="Cancelar"
                      confirmar="Sí, cancelar"
                      objeto={`«${p.perfil_nombre}» del ${fechaHora.format(new Date(p.cuando * 1000))}`}
                      aviso={`La estación no cambiará a «${p.perfil_nombre}» a esa hora. El cambio queda en la lista como cancelado; para recuperarlo hay que programarlo de nuevo.`}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          ) : profundo ? null : (
            <Vacio>
              Ningún cambio de fase pendiente.{" "}
              {enCurso ? <Link href={enlaceVista(ruta, {}, "profundo", "programadas")}>Programar uno</Link> : null}
            </Vacio>
          )}
          {profundo && enCurso ? (
            <FormularioProgramacion
              cultivoId={cultivo.id}
              perfiles={listarPerfiles().map((p) => ({ id: p.id, nombre: p.nombre }))}
              propuesta={fechaHoraFormulario(propuesta, zona)}
              minimo={fechaHoraFormulario(ahora_s, zona)}
              zona={zona}
            />
          ) : null}
        </section>
      ) : null}

      {pintadas.has("rendimiento") ? (
        <section id="rendimiento" className="rendimiento-cultivo">
          <h2>Rendimiento</h2>
          <p data-rendimiento-resumen>
            Cosechado: <strong>{gramos(cosecha.total_g)}</strong> en {cosecha.cosechas}{" "}
            {cosecha.cosechas === 1 ? "cosecha" : "cosechas"}
            {ultima ? (
              <>
                {" "}
                · última oleada: <strong>la {ultima.oleada}</strong>, {gramos(ultima.gramos)} en {ultima.cosechas}{" "}
                {ultima.cosechas === 1 ? "cosecha" : "cosechas"}
              </>
            ) : (
              " · sin oleada apuntada"
            )}
            .
          </p>
          {profundo ? (
            <>
              <Ayuda larga vista={vista.vista}>
                Una oleada es una tanda de setas: tras cosecharla, el sustrato descansa y vuelve a fructificar. Los días
                son de calendario. Las cosechas apuntadas antes de que hubiera oleadas salen como «sin oleada» y no
                cuentan para los días entre oleadas.
              </Ayuda>
              <TablaRendimiento rendimiento={cosecha} nombre={cultivo.nombre} fecha={fecha} />
              <BarrasOleadas oleadas={cosecha.oleadas} id={`barras-oleadas-${cultivo.id}`} />
            </>
          ) : null}
        </section>
      ) : null}

      {clima ? (
        <section id="clima" className="clima-cultivo">
          <h2>Clima del cultivo</h2>
          <p className="ayuda-seccion">
            Lo que ha medido la estación en cada fase (los tramos entre cambios de fase del diario) y en todo el
            cultivo. «En consigna» es el tiempo con la humedad y la temperatura dentro de la banda que había puesta en
            cada momento, y con el CO₂ sin pasar de su máximo; «cobertura», los minutos con lectura guardada sobre los
            del tramo.
          </p>
          <TablaClima clima={clima} nombre={cultivo.nombre} fechaHora={fechaHora} />
        </section>
      ) : null}

      <section id="diario">
        <h2>Diario</h2>
        {anotaciones.length === 0 ? (
          <p className="vacio">
            Todavía no hay anotaciones. Los cambios de fase y las cosechas salen también como marcas en las gráficas de
            la estación.
          </p>
        ) : (
          <ol className="eventos diario">
            {anotacionesVistas.map((a) => {
              const suyas = fotos.get(a.id) ?? [];
              const cuando = fechaHora.format(new Date(a.ts * 1000));
              return (
                <li key={a.id} className={`evento anotacion-${a.tipo}`} data-tipo={a.tipo}>
                  <time dateTime={new Date(a.ts * 1000).toISOString()}>{cuando}</time>
                  <span className="gravedad">{TIPOS_ANOTACION[a.tipo]}</span>
                  <span className="mensaje">
                    {a.tipo === "cosecha" ? (
                      <span className="oleada" data-oleada={a.oleada ?? "sin"}>
                        {nombreOleada(a.oleada)}
                        {a.peso_g !== null || a.texto ? " · " : null}
                      </span>
                    ) : null}
                    {a.peso_g !== null ? <strong>{gramos(a.peso_g)}</strong> : null}
                    {a.peso_g !== null && a.texto ? " · " : null}
                    {a.texto}
                  </span>
                  <BotonConfirmar
                    accion={borrarAnotacion}
                    campos={{ id: a.id }}
                    objeto={`la anotación del ${cuando}`}
                    aviso={`${
                      a.peso_g !== null
                        ? `Se borra la anotación y sus ${gramos(a.peso_g)} salen del total cosechado.`
                        : "Se borra la anotación del diario."
                    }${
                      suyas.length === 1
                        ? " También se borra su foto."
                        : suyas.length > 1
                          ? ` También se borran sus ${suyas.length} fotos.`
                          : ""
                    } No se puede deshacer.`}
                  />
                  {suyas.length > 0 ? (
                    <ul className="fotos-anotacion" data-fotos={suyas.length}>
                      {suyas.map((f, i) => {
                        const mini = medidasMiniatura(f.ancho, f.alto);
                        const cual = suyas.length > 1 ? `Foto ${i + 1} de ${suyas.length}` : "Foto";
                        const de = `de la anotación del ${cuando} (${TIPOS_ANOTACION[a.tipo].toLowerCase()})`;
                        return (
                          <li key={f.id}>
                            <a href={`/cultivos/fotos/${f.id}`}>
                              {/* La foto sale de la base y pide sesión: no pasa por el optimizador de Next. */}
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/cultivos/fotos/${f.id}`}
                                width={mini.ancho}
                                height={mini.alto}
                                loading="lazy"
                                decoding="async"
                                alt={`${cual} ${de}`}
                              />
                            </a>
                            <BotonConfirmar
                              accion={borrarFoto}
                              campos={{ id: f.id }}
                              objeto={`la ${cual.toLowerCase()} ${de}`}
                              aviso="Se borra solo esta foto; la anotación se queda. No se puede deshacer."
                            />
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
        {anotacionesVistas.length < anotaciones.length ? (
          <p className="meta" data-diario-recortado>
            Las {anotacionesVistas.length} últimas de {anotaciones.length}.{" "}
            <Link href={enlaceVista(ruta, {}, "profundo", "diario")}>Ver todas las anotaciones</Link>
          </p>
        ) : null}
      </section>

      {pintadas.has("caja") ? (
        <section id="caja" data-caja={cultivo.estacion_nombre}>
          <h2>Caja</h2>
          {enCurso ? (
            <p className="acciones-fila">
              <EnlacePanel ruta={ruta} parametros={parametros} panel="consignas">
                Consignas de la caja
              </EnlacePanel>
              <Link href={`/estaciones/${cultivo.estacion_id}`} className="boton secundario pequeno">
                Ver la caja
              </Link>
            </p>
          ) : null}
          {enCurso ? (
            <p data-en-caja>
              Está en <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
              {companeros.length === 0 ? (
                ", sin compartirla: manda en sus consignas."
              ) : (
                <>
                  , que comparte con{" "}
                  {companeros.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 ? (i === companeros.length - 1 ? " y " : ", ") : ""}
                      <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link>
                    </span>
                  ))}
                  .{" "}
                  {cultivo.manda === 1 ? (
                    <strong data-manda="si">Este cultivo manda en las consignas de la caja.</strong>
                  ) : (
                    <span data-manda="no">
                      En las consignas manda «{queManda?.nombre ?? "otro cultivo"}»: los cambios de fase de este solo se
                      anotan en su diario.
                    </span>
                  )}
                </>
              )}
            </p>
          ) : null}
          {estancias.length > 1 ? (
            <>
              <h3>Cajas por las que ha pasado</h3>
              <ol className="estancias" data-estancias>
                {estancias.map((e) => (
                  <li key={e.id}>
                    <Link href={`/estaciones/${e.estacion_id}`}>{e.estacion_nombre}</Link>: del{" "}
                    {fechaHora.format(new Date(e.desde * 1000))}{" "}
                    {e.hasta === null ? "hasta hoy" : `al ${fechaHora.format(new Date(e.hasta * 1000))}`}
                  </li>
                ))}
              </ol>
              <p className="meta">
                El clima y la comparación de este cultivo salen de las lecturas de cada caja mientras estuvo en ella.
              </p>
            </>
          ) : null}
          {profundo && enCurso ? (
            <>
              {companeros.length > 0 && cultivo.manda !== 1 ? <BotonMandar id={cultivo.id} /> : null}
              <h3>Trasladar a otra caja</h3>
              {destinos.length === 0 ? (
                <Vacio>No hay otra caja dada de alta a la que trasladarlo.</Vacio>
              ) : (
                <>
                  <p className="ayuda-seccion">
                    Por ejemplo, si esta caja se avería. El cultivo conserva su diario, sus cosechas y el clima que
                    tuvo aquí; desde el traslado, su clima es el de la caja nueva.
                  </p>
                  <FormularioTraslado id={cultivo.id} destinos={destinos} ahora={fechaHoraFormulario(ahora_s, zona)} />
                </>
              )}
            </>
          ) : null}
        </section>
      ) : null}

      {pintadas.has("cerrar") ? (
        <section id="cerrar">
          <h2>Cerrar el cultivo</h2>
          <p className="ayuda-seccion">
            Al cerrarlo, deja libre su plaza en la estación. El diario se conserva y se puede seguir anotando.
          </p>
          <FormularioCierre id={cultivo.id} hoy={fechaFormulario(ahora_s, zona)} />
        </section>
      ) : null}

      {pintadas.has("editar") ? (
        <section id="editar">
          <details className="editar-cultivo">
            <summary>Editar los datos del cultivo</summary>
            <FormularioCultivo
              valores={{
                id: cultivo.id,
                nombre: cultivo.nombre,
                especie: cultivo.especie,
                sustrato: cultivo.sustrato,
                sustrato_g: cultivo.sustrato_g,
                inicio: fechaFormulario(cultivo.inicio, zona),
                notas: cultivo.notas,
              }}
            />
          </details>
        </section>
      ) : null}

      {cajaEnPanel ? (
        <PanelDerecho id="consignas" titulo="Consignas" subtitulo={cajaEnPanel.nombre} ruta={ruta} parametros={parametros}>
          {cultivo.manda !== 1 ? (
            <p className="ayuda-seccion">
              Este cultivo comparte la caja y no manda en sus consignas: lo que cambies aquí vale para todos los que
              están en ella.
            </p>
          ) : null}
          <SeccionConsignas estacion={cajaEnPanel} consignas={consignasDeCaja} />
        </PanelDerecho>
      ) : null}

      <PieProfundidad vista={vista.vista} omitido={omitido} ruta={ruta} />
    </>
  );
}
