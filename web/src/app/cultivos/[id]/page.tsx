import Link from "next/link";
import { notFound } from "next/navigation";
import {
  TIPOS_ANOTACION,
  ahoraSegundos,
  cultivoConTotales,
  diasTranscurridos,
  fechaFormulario,
  gramos,
  listarAnotaciones,
} from "@/lib/cultivos";
import { zonaHoraria } from "@/lib/zona-horaria";
import { borrarAnotacion } from "../acciones";
import { FormularioAnotacion, FormularioCierre, FormularioCultivo } from "../../componentes/formularios-cultivo";
import { dias, porcentaje } from "../../componentes/lista-cultivos";

export const dynamic = "force-dynamic";

/** Un cultivo: sus datos, lo cosechado, el diario y la anotación rápida. */
export default async function DetalleCultivo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cultivo = /^\d+$/.test(id) ? cultivoConTotales(Number(id)) : null;
  if (!cultivo) notFound();
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const anotaciones = listarAnotaciones(cultivo.id);
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" });
  const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const enCurso = cultivo.fin === null;
  const eficiencia = porcentaje(cultivo.eficiencia_pct);

  return (
    <>
      <p className="migas">
        <Link href="/cultivos">← Cultivos</Link>
      </p>

      <section className="panel" data-cultivo={cultivo.nombre}>
        <div className="tarjeta-cabecera">
          <h1>{cultivo.nombre}</h1>
          <span className="estado-cultivo">{enCurso ? "en curso" : "cerrado"}</span>
        </div>
        <p className="meta">
          En <Link href={`/estaciones/${cultivo.estacion_id}`}>{cultivo.estacion_nombre}</Link>
          {cultivo.especie ? ` · ${cultivo.especie}` : ""}
          {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""}
          {cultivo.sustrato_g !== null ? ` (${gramos(cultivo.sustrato_g)})` : ""}
        </p>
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
                <form action={borrarAnotacion}>
                  <input type="hidden" name="id" value={a.id} />
                  <button type="submit" className="discreto" aria-label={`Borrar la anotación del ${fechaHora.format(new Date(a.ts * 1000))}`}>
                    Borrar
                  </button>
                </form>
              </li>
            ))}
          </ol>
        )}
      </section>

      {enCurso ? (
        <section>
          <h2>Cerrar el cultivo</h2>
          <p className="vacio">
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
