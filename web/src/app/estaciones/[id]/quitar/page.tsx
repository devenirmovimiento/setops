import Link from "next/link";
import { notFound } from "next/navigation";
import { contarCultivos } from "@/lib/cultivos";
import { CONFIRMACION_QUITAR, buscarEstacion } from "@/lib/estaciones";
import { resumenHistorico } from "@/lib/historico";
import { zonaHoraria } from "@/lib/zona-horaria";
import { eliminar } from "../../../acciones";

export const dynamic = "force-dynamic";

/**
 * Confirmación para quitar una estación. Es una página aparte (y no un diálogo) para que
 * funcione sin JavaScript: el formulario lleva el campo oculto `confirmar`, sin el cual la
 * acción `eliminar` no borra nada.
 */
export default async function QuitarEstacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const estacion = /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
  if (!estacion) notFound();
  const resumen = resumenHistorico(estacion.id);
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zonaHoraria(), dateStyle: "long", timeStyle: "short" });
  const lecturas = resumen.lecturas.toLocaleString("es-ES");
  // En curso y cerrados: todos se borran en cascada con la estación, con su diario.
  const cultivos = contarCultivos(estacion.id);

  return (
    <>
      <p className="migas">
        <Link href={`/estaciones/${estacion.id}`}>← {estacion.nombre}</Link>
      </p>

      <section className="panel confirmar-quitar" data-estacion={estacion.nombre}>
        <h1>Quitar «{estacion.nombre}»</h1>
        <p className="meta">
          {estacion.direccion} · MAC {estacion.mac}
        </p>

        {resumen.primera === null ? (
          <p data-resumen-historico>Esta estación no tiene ninguna lectura guardada.</p>
        ) : (
          <p data-resumen-historico>
            Tiene guardadas <strong>{resumen.lecturas === 1 ? "1 lectura" : `${lecturas} lecturas`}</strong> por
            minuto
            {resumen.horas === 1
              ? " y 1 hora resumida"
              : resumen.horas > 0
                ? ` y ${resumen.horas.toLocaleString("es-ES")} horas resumidas`
                : ""}, desde el{" "}
            <strong>{fecha.format(resumen.primera * 1000)}</strong>
            {resumen.ultima !== null ? ` hasta el ${fecha.format(resumen.ultima * 1000)}` : ""}.
          </p>
        )}

        <p className="aviso-borrado">
          Al quitarla se <strong>borra todo su histórico</strong> (lecturas, eventos y alertas)
          {cultivos > 0 ? (
            <>
              {" "}
              y{" "}
              <strong data-cultivos-borrados={cultivos}>
                {cultivos === 1 ? "su cultivo" : `sus ${cultivos.toLocaleString("es-ES")} cultivos`}
              </strong>{" "}
              con su diario
            </>
          ) : null}
          . No se puede deshacer: si quieres conservarlo, descarga antes el{" "}
          <a href={`/estaciones/${estacion.id}/exportar.csv`} download>
            CSV de 30 días
          </a>{" "}
          o una <a href="/api/copia" download>copia de la base de datos</a>.
        </p>
        <p className="meta">
          La estación sigue funcionando sola. Si sigue anunciándose por mDNS en la red, la web la volverá a dar de
          alta, pero sin el histórico borrado.
        </p>

        <form action={eliminar} className="botones-confirmar">
          <input type="hidden" name="id" value={estacion.id} />
          <input type="hidden" name="confirmar" value={CONFIRMACION_QUITAR} />
          <button type="submit" className="peligro">
            Quitar y borrar el histórico
          </button>
          <Link href="/" className="enlace-panel">
            Cancelar
          </Link>
        </form>
      </section>
    </>
  );
}
