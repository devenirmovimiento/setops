import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { resumenDeEstacion } from "@/lib/capturas-cultivo";
import { notFound } from "next/navigation";
import { contarCultivos, contarCultivosDePaso } from "@/lib/cultivos";
import { CONFIRMACION_QUITAR, buscarEstacion } from "@/lib/estaciones";
import { resumenHistorico } from "@/lib/historico";
import { pestanasEstacion, rutaSeccion } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { eliminar } from "../../../acciones";
import { CabeceraSeccion } from "../../../componentes/cabecera-seccion";
import { cargarVista } from "@/lib/vista-activa";
import { Boton } from "@/app/componentes/boton";
import { Aviso } from "@/app/componentes/aviso";
import { formatoFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";

type Parametros = { params: Promise<{ id: string }> };

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

/** Título de la pestaña: «Quitar · caja1 · Estaciones · setops». */
export async function generateMetadata({ params }: Parametros): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `Quitar · ${estacion.nombre} · Estaciones` : "Estación no encontrada" };
}

/**
 * Confirmación para quitar una estación. Es una página aparte (y no un diálogo) para que
 * funcione sin JavaScript: el formulario lleva el campo oculto `confirmar`, sin el cual la
 * acción `eliminar` no borra nada.
 */
export default async function QuitarEstacion({ params }: Parametros) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const estacion = estacionPedida((await params).id);
  if (!estacion) notFound();
  // Se llega desde «Quitar esta estación», en la «Configuración» de la estación: allí se vuelve.
  const panel = enlaceCon(rutaSeccion(estacion.id, "quitar"), {}, "quitar");
  const resumen = resumenHistorico(estacion.id);
  const capturas = resumenDeEstacion(estacion.id).fotos;
  const fecha = formatoFecha("fechaHora", zonaHoraria());
  const lecturas = resumen.lecturas.toLocaleString("es-ES");
  // En curso y cerrados: todos se borran en cascada con la estación, con su diario.
  const cultivos = contarCultivos(estacion.id);
  // Los que pasaron por aquí y ahora están en otra caja: se conservan, pero sin este tramo de su clima.
  const dePaso = contarCultivosDePaso(estacion.id);

  return (
    <>
      {/* Sin migas: la cabecera de la estación, con «Configuración» (de donde se llega) marcada, lleva de vuelta. */}
      <CabeceraSeccion
        ancho="lectura"
        titulo={`Quitar «${estacion.nombre}»`}
        pestanas={pestanasEstacion(estacion.id)}
        actual="configuracion"
        etiqueta="Subsecciones de la estación"
      />

      <section className="panel" data-estacion={estacion.nombre}>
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

        <Aviso tono="peligro" como="p">
          Al quitarla se <strong>borra todo su histórico</strong> (lecturas, eventos, alertas y mantenimientos)
          {cultivos > 0 ? (
            <>
              {" "}
              y{" "}
              <strong data-cultivos-borrados={cultivos}>
                {cultivos === 1 ? "su cultivo" : `sus ${cultivos.toLocaleString("es-ES")} cultivos`}
              </strong>{" "}
              con su diario
              {resumen.fotos > 0 ? (
                <>
                  {" "}
                  y{" "}
                  <strong data-fotos-borradas={resumen.fotos}>
                    {resumen.fotos === 1 ? "su foto" : `sus ${resumen.fotos.toLocaleString("es-ES")} fotos`}
                  </strong>
                </>
              ) : null}
            </>
          ) : null}
          {capturas > 0 ? (
            <>
              , y{" "}
              <strong data-capturas-borradas={capturas}>
                {capturas === 1 ? "la foto automática" : `las ${capturas.toLocaleString("es-ES")} fotos automáticas`}
              </strong>{" "}
              de su cámara, que no van en la copia de la base
            </>
          ) : null}
          . No se puede deshacer: si quieres conservarlo, descarga antes el{" "}
          <a href={conRutaBase(`/estaciones/${estacion.id}/exportar.csv`)} download>
            CSV de 30 días
          </a>{" "}
          o una <a href={conRutaBase("/api/copia")} download>copia de la base de datos</a>
          {resumen.fotos > 0 ? " (las fotos solo van en la copia)" : ""}.
        </Aviso>
        {dePaso > 0 ? (
          <Aviso tono="aviso" como="p" data-cultivos-de-paso={dePaso}>
            {dePaso === 1
              ? "Un cultivo que pasó por esta caja y ahora está en otra se conserva"
              : `${dePaso.toLocaleString("es-ES")} cultivos que pasaron por esta caja y ahora están en otra se conservan`}
            , pero {dePaso === 1 ? "pierde" : "pierden"} el clima del tiempo que {dePaso === 1 ? "estuvo" : "estuvieron"}{" "}
            aquí.
          </Aviso>
        ) : null}
        <p className="meta">
          La estación sigue funcionando sola. Si sigue anunciándose por mDNS en la red, la web la volverá a dar de
          alta, pero sin el histórico borrado.
        </p>

        <form action={eliminar} className="botones-confirmar">
          <input type="hidden" name="id" value={estacion.id} />
          <input type="hidden" name="confirmar" value={CONFIRMACION_QUITAR} />
          <Boton type="submit" variante="peligro">
            Quitar y borrar el histórico
          </Boton>
          <Link href={panel} className="enlace-panel">
            Cancelar
          </Link>
        </form>
      </section>
    </>
  );
}
