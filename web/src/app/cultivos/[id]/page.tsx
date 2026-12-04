import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  TIPOS_ANOTACION,
  ahoraSegundos,
  cultivoConTotales,
  diasTranscurridos,
  fechaFormulario,
  fechaHoraFormulario,
  gramos,
  listarAnotaciones,
} from "@/lib/cultivos";
import { climaCultivoEnCache } from "@/lib/estadisticas";
import { listarPerfiles } from "@/lib/perfiles";
import { ESTADOS_PROGRAMACION, listarProgramaciones, type EstadoProgramacion } from "@/lib/programaciones";
import { lineaDeTiempo } from "@/lib/recetas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { TablaClima } from "../../componentes/clima-cultivo";
import { borrarAnotacion, cancelarFase } from "../acciones";
import {
  FormularioAnotacion,
  FormularioCierre,
  FormularioCultivo,
  FormularioProgramacion,
} from "../../componentes/formularios-cultivo";
import { InsigniaCultivo, dias, porcentaje } from "../../componentes/lista-cultivos";
import { Migas } from "../../componentes/migas";
import { Insignia, type TonoInsignia } from "../../componentes/compartidos";
import { BotonConfirmar } from "../../componentes/boton-confirmar";

const TONO_PROGRAMACION: Record<EstadoProgramacion, TonoInsignia> = {
  pendiente: "aviso",
  aplicada: "bien",
  fallida: "grave",
  cancelada: "neutro",
};

export const dynamic = "force-dynamic";

type Parametros = { params: Promise<{ id: string }> };

function cultivoPedido(id: string) {
  return /^\d+$/.test(id) ? cultivoConTotales(Number(id)) : null;
}

/** Título de la pestaña: el nombre del cultivo («Gírgola otoño · Cultivos · setops»). */
export async function generateMetadata({ params }: Parametros): Promise<Metadata> {
  const cultivo = cultivoPedido((await params).id);
  return { title: cultivo ? `${cultivo.nombre} · Cultivos` : "Cultivo no encontrado" };
}

/** Un cultivo: sus datos, lo cosechado, el diario y la anotación rápida. */
export default async function DetalleCultivo({ params }: Parametros) {
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) notFound();
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const anotaciones = listarAnotaciones(cultivo.id);
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" });
  const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const enCurso = cultivo.fin === null;
  const eficiencia = porcentaje(cultivo.eficiencia_pct);
  const programaciones = listarProgramaciones(cultivo.id);
  const clima = climaCultivoEnCache(cultivo, anotaciones, ahora_s);
  const linea = enCurso ? lineaDeTiempo(programaciones, ahora_s, zona) : null;
  // Propuesta: la fecha de la siguiente fase de la receta; sin ella, a los 14 días del inicio
  // (incubación → fructificación) o, si ya pasaron, en una hora.
  const propuesta = linea?.siguiente?.cuando ?? Math.max(cultivo.inicio + 14 * 86_400, ahora_s + 3600);

  return (
    <>
      <Migas niveles={[{ texto: "Cultivos", href: "/cultivos" }, { texto: cultivo.nombre }]} />

      <section className="panel" data-cultivo={cultivo.nombre}>
        <div className="tarjeta-cabecera">
          <h1>{cultivo.nombre}</h1>
          <InsigniaCultivo enCurso={enCurso} />
        </div>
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

      <section>
        <h2>Anotar</h2>
        <FormularioAnotacion cultivoId={cultivo.id} />
      </section>

      <section id="programadas">
        <h2>Cambios de fase programados</h2>
        <p className="ayuda-seccion">
          A la hora elegida, la web aplica el perfil (humedad, CO₂, temperatura y renovación; nunca los tiempos máximos) a
          la estación y lo apunta en el diario. Si la estación no responde, lo reintenta cada minuto durante 24 h. Necesita
          la web encendida: si está apagada a esa hora, la caja sigue sola con las consignas que tenía, y al volver se
          aplica si no han pasado más de 24 h.
        </p>
        {programaciones.length > 0 ? (
          <ol className="eventos diario programaciones">
            {programaciones.map((p) => (
              <li key={p.id} className={`evento programacion-${p.estado}`} data-estado={p.estado}>
                <time dateTime={new Date(p.cuando * 1000).toISOString()}>{fechaHora.format(new Date(p.cuando * 1000))}</time>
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
        ) : null}
        {enCurso ? (
          <FormularioProgramacion
            cultivoId={cultivo.id}
            perfiles={listarPerfiles().map((p) => ({ id: p.id, nombre: p.nombre }))}
            propuesta={fechaHoraFormulario(propuesta, zona)}
            minimo={fechaHoraFormulario(ahora_s, zona)}
            zona={zona}
          />
        ) : null}
      </section>

      <section id="clima" className="clima-cultivo">
        <h2>Clima del cultivo</h2>
        <p className="ayuda-seccion">
          Lo que ha medido la estación en cada fase (los tramos entre cambios de fase del diario) y en todo el cultivo.
          «En consigna» es el tiempo con la humedad y la temperatura dentro de la banda que había puesta en cada momento,
          y con el CO₂ sin pasar de su máximo; «cobertura», los minutos con lectura guardada sobre los del tramo.
        </p>
        <TablaClima clima={clima} nombre={cultivo.nombre} fechaHora={fechaHora} />
      </section>

      <section id="diario">
        <h2>Diario</h2>
        {anotaciones.length === 0 ? (
          <p className="vacio">
            Todavía no hay anotaciones. Los cambios de fase y las cosechas salen también como marcas en las gráficas
            de la estación.
          </p>
        ) : (
          <ol className="eventos diario">
            {anotaciones.map((a) => (
              <li key={a.id} className={`evento anotacion-${a.tipo}`} data-tipo={a.tipo}>
                <time dateTime={new Date(a.ts * 1000).toISOString()}>{fechaHora.format(new Date(a.ts * 1000))}</time>
                <span className="gravedad">{TIPOS_ANOTACION[a.tipo]}</span>
                <span className="mensaje">
                  {a.peso_g !== null ? <strong>{gramos(a.peso_g)}</strong> : null}
                  {a.peso_g !== null && a.texto ? " · " : null}
                  {a.texto}
                </span>
                <BotonConfirmar
                  accion={borrarAnotacion}
                  campos={{ id: a.id }}
                  objeto={`la anotación del ${fechaHora.format(new Date(a.ts * 1000))}`}
                  aviso={
                    a.peso_g !== null
                      ? `Se borra la anotación y sus ${gramos(a.peso_g)} salen del total cosechado. No se puede deshacer.`
                      : "Se borra la anotación del diario. No se puede deshacer."
                  }
                />
              </li>
            ))}
          </ol>
        )}
      </section>

      {enCurso ? (
        <section>
          <h2>Cerrar el cultivo</h2>
          <p className="ayuda-seccion">
            Al cerrarlo, la estación queda libre para empezar otro. El diario se conserva y se puede seguir anotando.
          </p>
          <FormularioCierre id={cultivo.id} hoy={fechaFormulario(ahora_s, zona)} />
        </section>
      ) : null}

      <section>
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
    </>
  );
}
