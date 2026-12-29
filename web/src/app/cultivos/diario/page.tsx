import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import Link from "@/app/componentes/enlace";
import { BotonEnlace } from "@/app/componentes/boton";
import { textoMedida } from "@/lib/cosecha";
import { TIPOS_ANOTACION, diasTranscurridos, listarCultivos } from "@/lib/cultivos";
import { buscarAnotaciones, etiquetasUsadas } from "@/lib/diario";
import { describirFiltro, hayFiltro, leerFiltroDiario, parametrosFiltro, textoResultado } from "@/lib/diario-filtro";
import { medidasMiniatura } from "@/lib/fotos-formato";
import { enlaceAnotacion } from "@/lib/secciones-cultivo";
import { SUBSECCIONES_CULTIVOS, tituloSubseccion, TITULO_CULTIVOS } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { Ayuda, Seccion, EstadoVacio } from "../../componentes/compartidos";
import { EtiquetasAnotacion, FiltroDiarioFormulario } from "../../componentes/filtro-diario";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { nombreOleada } from "../../componentes/rendimiento-cultivo";
import { vocabulario } from "@/lib/tipo-cultivo";
import { cargarVista } from "@/lib/vista-activa";
import { formatoFecha } from "@/lib/fechas";
import { InsigniaAnotacion } from "@/app/componentes/filtro-diario";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "diario") };

const RUTA = "/cultivos/diario";
/** Sin filtro, solo las últimas: la página es para buscar. */
const SIN_FILTRO = 50;

/**
 * El diario de todos los cultivos, con los mismos filtros que el de cada uno (tipo, texto,
 * fechas, etiqueta, solo con fotos) y además el cultivo: «todas las incidencias de este
 * año». El filtro va en la URL y lo resuelve el servidor (src/lib/diario.ts).
 */
export default async function DiarioDeTodos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const filtro = leerFiltroDiario(parametros);
  const zona = zonaHoraria();
  const filtrado = hayFiltro(filtro) || filtro.cultivo !== null;
  const { anotaciones, total } = buscarAnotaciones(filtro, zona, filtrado ? {} : { limite: SIN_FILTRO });
  const cultivos = listarCultivos()
    .map((c) => ({ id: c.id, nombre: c.nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const cultivoElegido = filtro.cultivo === null ? null : (cultivos.find((c) => c.id === filtro.cultivo) ?? null);
  const fechaHora = formatoFecha("fechaHora", zona);
  const enlaceEtiqueta = (e: string) => `${RUTA}?${parametrosFiltro({ ...filtro, etiqueta: e })}`;
  const descripcion = [describirFiltro(filtro, TIPOS_ANOTACION), cultivoElegido ? `de «${cultivoElegido.nombre}»` : ""]
    .filter(Boolean)
    .join(", ");

  const cabecera = ayudaDePagina({
    titulo: "Diario",
    id: "diario",
    ayuda: (
      <Ayuda>
        Busca en lo anotado de todos los cultivos, en curso o cerrados: por tipo, por texto (sin importar mayúsculas
        ni tildes, también en las etiquetas), por fechas, por etiqueta o solo lo que lleva fotos. Por ejemplo, todas
        las incidencias de este año.
      </Ayuda>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo={TITULO_CULTIVOS}
        pestanas={SUBSECCIONES_CULTIVOS}
        actual="diario"
        etiqueta="Subsecciones de Cultivos"
      />
      <Seccion id="diario" data-diario-todos titulo="Diario de todos los cultivos" tituloSoloLector ayuda={cabecera.ayuda}>
        <FiltroDiarioFormulario
          filtro={filtro}
          accion={RUTA}
          etiquetas={etiquetasUsadas().map((e) => e.etiqueta)}
          cultivos={cultivos}
        />
        <p className="meta" role="status" data-resultado-busqueda={total}>
          {filtrado
            ? `${textoResultado(total, descripcion)}${total > anotaciones.length ? ` Salen las ${anotaciones.length} más recientes.` : ""}`
            : total > anotaciones.length
              ? `Las ${anotaciones.length} anotaciones más recientes de ${total}. Filtra para buscar en todas.`
              : `${total} ${total === 1 ? "anotación" : "anotaciones"}.`}
        </p>
        {anotaciones.length === 0 ? (
          filtrado ? (
            <EstadoVacio
              motivo="filtro"
              accion={
                <BotonEnlace href={RUTA} variante="secundario">
                  Quitar los filtros
                </BotonEnlace>
              }
            >
              Nada cumple el filtro.
            </EstadoVacio>
          ) : (
            <EstadoVacio
              para="El diario de todos los cultivos a la vez: notas, cosechas, incidencias y cambios de fase."
              accion={
                <BotonEnlace href="/cultivos">Ir a los cultivos</BotonEnlace>
              }
            >
              Todavía no hay nada anotado. Se anota desde la página de cada cultivo.
            </EstadoVacio>
          )
        ) : (
          <ol className="eventos diario">
            {anotaciones.map((a) => {
              const cuando = fechaHora.format(new Date(a.ts * 1000));
              const medida = textoMedida(a);
              return (
                <li key={a.id} className="evento" data-tipo={a.tipo} data-anotacion={a.id}>
                  <time dateTime={new Date(a.ts * 1000).toISOString()}>{cuando}</time>
                  <InsigniaAnotacion tipo={a.tipo} />
                  <span className="mensaje">
                    <Link href={enlaceAnotacion(a.cultivo_id, a.id)}>
                      {a.cultivo_nombre}
                    </Link>
                    <span className="meta"> · día {diasTranscurridos(a.cultivo_inicio, a.ts, zona)}</span>
                    {" · "}
                    {a.tipo === "cosecha" ? `${nombreOleada(a.oleada, vocabulario(a.cultivo_tipo).tanda)}${medida || a.texto ? " · " : ""}` : null}
                    {medida ? <strong>{medida}</strong> : null}
                    {medida && a.texto ? " · " : null}
                    {a.texto}
                    <EtiquetasAnotacion etiquetas={a.etiquetas} enlace={enlaceEtiqueta} />
                  </span>
                  {a.fotos.length > 0 ? (
                    <ul className="fotos-anotacion" data-fotos={a.fotos.length}>
                      {a.fotos.map((f, i) => {
                        const mini = medidasMiniatura(f.ancho, f.alto);
                        return (
                          <li key={f.id}>
                            <a href={conRutaBase(`/cultivos/fotos/${f.id}`)}>
                              {/* La foto sale de la base y pide sesión: no pasa por el optimizador de Next. */}
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={conRutaBase(`/cultivos/fotos/${f.id}?miniatura=1`)}
                                width={mini.ancho}
                                height={mini.alto}
                                loading="lazy"
                                decoding="async"
                                alt={`Foto ${a.fotos.length > 1 ? `${i + 1} de ${a.fotos.length} ` : ""}de «${a.cultivo_nombre}», ${cuando}`}
                              />
                            </a>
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
      </Seccion>
    </>
  );
}
