import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "@/app/componentes/enlace";
import {
  TIPOS_ACTIVIDAD,
  hayFiltro,
  leerCursor,
  leerFiltroActividad,
  corteDeLaVisita,
  leerMarcaActividad,
  listarActividad,
  resumenActividad,
  separarNovedades,
  textoCursor,
  textoResumenActividad,
  type DiaActividad,
} from "@/lib/centro-actividad";
import { textoMedida } from "@/lib/cosecha";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { COOKIE_ACTIVIDAD } from "@/lib/navegacion";
import { SUBSECCIONES_ACTIVIDAD } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { leerFiltroZona, listarZonas } from "@/lib/zonas";
import { AutoRefresco } from "../componentes/auto-refresco";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Seccion, EstadoVacio } from "../componentes/compartidos";
import { SeccionPlegable } from "../componentes/seccion-plegable";
import { DiasActividad } from "../componentes/lista-actividad";
import { MarcarActividad } from "../componentes/marcar-actividad";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace } from "@/app/componentes/boton";
import { Campo, CampoCasilla } from "@/app/componentes/campo";
import { BarraFiltros } from "@/app/componentes/barra-filtros";
import { CampoZona } from "@/app/componentes/filtro-cajas";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Actividad" };

type Parametros = Record<string, string | string[] | undefined>;

const uno = (p: Parametros, k: string) => {
  const v = p[k];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};

/** La URL de la página con los mismos filtros y, si se da, otro cursor. */
function urlCon(p: Parametros, cursor: string | null): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (k === "antes" || v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) if (x !== "") q.append(k, x);
  }
  if (cursor) q.set("antes", cursor);
  const s = q.toString();
  return s ? `/actividad?${s}` : "/actividad";
}

/** «12 entradas»: las de unos días de la actividad. */
function cuantasEntradas(dias: readonly DiaActividad[]): string {
  const n = dias.reduce((t, d) => t + d.entradas.length, 0);
  return n === 1 ? "1 entrada" : `${n} entradas`;
}

/**
 * Centro de actividad: lo que ha pasado en todas las cajas y cultivos, en una línea de
 * tiempo (src/lib/centro-actividad.ts). Arriba, el resumen de las últimas 24 h; después lo
 * nuevo desde la última visita y el resto, por días. Filtros en la URL, páginas por cursor
 * (`?antes=`), y las entradas nuevas llegan solas con la actualización en vivo.
 */
export default async function Actividad({ searchParams }: { searchParams: Promise<Parametros> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const p = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const zonas = listarZonas();
  const filtro = leerFiltroActividad(p, zona, zonas);
  const cursor = leerCursor(uno(p, "antes"));
  const pagina = listarActividad(filtro, { cursor });
  // Lo nuevo se separa desde la última visita (o, la primera vez, las últimas 24 h), y con el
  // mismo corte mientras dure esta: aunque la página se refresque sola o se recargue.
  const { corte, primera } = corteDeLaVisita(leerMarcaActividad((await cookies()).get(COOKIE_ACTIVIDAD)?.value), ahora_s);
  // Lo nuevo solo se separa en la primera página: las siguientes son todas más antiguas.
  const partes = separarNovedades(pagina.entradas, cursor ? Number.MAX_SAFE_INTEGER : corte, ahora_s, zona);
  const resumen = resumenActividad(ahora_s);
  const estaciones = listarEstaciones();
  const cultivos = listarCultivos();
  const tipo = filtro.tipos?.length === 1 ? filtro.tipos[0] : "";

  return (
    <>
      <CabeceraSeccion
        titulo="Actividad"
        pestanas={SUBSECCIONES_ACTIVIDAD}
        actual="actividad"
        etiqueta="Subsecciones de Actividad"
        junto={cursor ? null : <AutoRefresco segundos={10} datos={ahora_s * 1000} zona={zona} />}
        debajo={
          <p className="resumen-portada">
            Lo que ha pasado en todas las cajas y cultivos, de lo más reciente a lo más antiguo.
          </p>
        }
      />
      <MarcarActividad corte={corte} visto={ahora_s} />

      {/* En un monitor ancho, el resumen de 24 h y los filtros van a un lado de la lista en vez
          de encima a todo lo ancho (estilos/paginas/actividad.css); en el documento siguen
          antes que ella. */}
      <div className="reparto-actividad pila">
        <div className="lateral-actividad pila">
          <Seccion id="resumen" className="resumen-actividad" enTarjeta aria-labelledby="resumen-24h" data-resumen-actividad titulo="Últimas 24 horas" idTitulo="resumen-24h">
            <p data-resumen-texto>{textoResumenActividad(resumen)}.</p>
            {resumen.fases.length > 0 || resumen.cosechas.length > 0 ? (
              <ul className="detalle-resumen-actividad">
                {resumen.fases.map((f, i) => (
                  <li key={`f${i}`} data-resumen-fase>
                    <Link href={`/cultivos/${f.cultivo.id}`}>{f.cultivo.nombre}</Link> cambia de fase: {f.texto || "sin texto"}
                  </li>
                ))}
                {resumen.cosechas.map((c, i) => (
                  <li key={`c${i}`} data-resumen-cosecha>
                    <Link href={`/cultivos/${c.cultivo.id}`}>{c.cultivo.nombre}</Link>:{" "}
                    {textoMedida(c) ? `cosecha de ${textoMedida(c)}` : "cosecha sin pesar"}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="meta">
              <Link href="/actividad?importante=1" className="enlace-panel">Ver solo lo importante</Link>
            </p>
          </Seccion>

          <BarraFiltros accion="/actividad" etiqueta="Filtrar la actividad" quitar={hayFiltro(filtro) ? "/actividad" : null} plegarEnEstrecho className="filtros-actividad" data-filtro-actividad>
            <Campo etiqueta="Texto">
              <input id="actividad-q" type="search" name="q" defaultValue={filtro.texto ?? ""} maxLength={200} placeholder="humedad, moho, caja 1…" />
            </Campo>
            <Campo etiqueta="Tipo">
              <select id="actividad-tipo" name="tipo" defaultValue={tipo}>
                <option value="">Todos</option>
                {TIPOS_ACTIVIDAD.map((t) => (
                  <option key={t.tipo} value={t.tipo}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Caja">
              <select id="actividad-caja" name="caja" defaultValue={filtro.estacion !== undefined ? String(filtro.estacion) : ""}>
                <option value="">Todas</option>
                {estaciones.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre}
                  </option>
                ))}
              </select>
            </Campo>
            <CampoZona id="actividad-zona" estaciones={estaciones} zonas={zonas} filtro={leerFiltroZona(p.zona, zonas)} />
            <Campo etiqueta="Cultivo">
              <select id="actividad-cultivo" name="cultivo" defaultValue={filtro.cultivo !== undefined ? String(filtro.cultivo) : ""}>
                <option value="">Todos</option>
                {cultivos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                    {c.fin !== null ? " (cerrado)" : ""}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Desde">
              <input id="actividad-desde" type="date" name="desde" defaultValue={filtro.desde !== undefined ? uno(p, "desde") : ""} />
            </Campo>
            <Campo etiqueta="Hasta">
              <input id="actividad-hasta" type="date" name="hasta" defaultValue={filtro.hasta !== undefined ? uno(p, "hasta") : ""} />
            </Campo>
            <CampoCasilla etiqueta="Solo lo importante (alertas, incidencias y desconexiones)">
              <input type="checkbox" name="importante" value="1" defaultChecked={filtro.importante === true} />
            </CampoCasilla>
          </BarraFiltros>
        </div>
        <div className="principal-actividad pila">
          {pagina.entradas.length === 0 ? (
            hayFiltro(filtro) || cursor ? (
              <EstadoVacio
                data-actividad-vacia
                motivo="filtro"
                accion={
                  <BotonEnlace href="/actividad" variante="secundario">
                    Quitar los filtros
                  </BotonEnlace>
                }
              >
                No hay nada que pase el filtro.
              </EstadoVacio>
            ) : (
              <EstadoVacio
                data-actividad-vacia
                para="Aquí sale lo que pasa en todas las cajas y cultivos: alertas, fases, anotaciones, tareas, consignas cambiadas…"
                accion={
                  <BotonEnlace href="/estaciones">
                    Ver las estaciones
                  </BotonEnlace>
                }
              >
                Todavía no ha pasado nada que contar: se irá llenando solo según las estaciones respondan y se anote en los
                cultivos.
              </EstadoVacio>
            )
          ) : (
            <div className="linea-actividad" data-entradas={pagina.entradas.length}>
              {partes.nuevas.length > 0 ? (
                <Seccion id="nuevo" className="nuevo-actividad" aria-labelledby="nuevo-actividad" data-nuevas={partes.cuantasNuevas} titulo={<>{primera ? "De las últimas 24 horas" : "Nuevo desde tu última visita"} ({partes.cuantasNuevas})</>} idTitulo="nuevo-actividad">
                  <DiasActividad dias={partes.nuevas} zona={zona} nuevas fuera={partes.anteriores.length > 0 ? {} : pagina.fuera} />
                </Seccion>
              ) : null}
              {partes.anteriores.length > 0 ? (
                partes.nuevas.length > 0 ? (
                  // Con novedades, lo de antes va plegado: lo que se viene a ver es lo nuevo.
                  <SeccionPlegable id="antes" titulo="Antes" resumen={cuantasEntradas(partes.anteriores)}>
                    <Seccion id="antes" className="antes-actividad" aria-labelledby="antes-actividad" data-anteriores titulo="Antes" idTitulo="antes-actividad">
                      <DiasActividad dias={partes.anteriores} zona={zona} fuera={pagina.fuera} />
                    </Seccion>
                  </SeccionPlegable>
                ) : (
                  <Seccion id="antes" className="antes-actividad" aria-labelledby="antes-actividad" data-anteriores titulo={<>{cursor
                        ? "Más antiguo"
                        : primera
                          ? "Lo último"
                          : "Sin novedades desde tu última visita"}</>} idTitulo="antes-actividad">
                    <DiasActividad dias={partes.anteriores} zona={zona} fuera={pagina.fuera} />
                  </Seccion>
                )
              ) : null}
            </div>
          )}

          {pagina.siguiente || cursor ? (
            <nav className="paginacion" aria-label="Páginas de la actividad">
              {cursor ? <Link href={urlCon(p, null)}>← Lo más reciente</Link> : <span />}
              {pagina.siguiente ? (
                <Link href={urlCon(p, textoCursor(pagina.siguiente))} rel="next" data-mas-antiguo>
                  Más antiguo →
                </Link>
              ) : null}
            </nav>
          ) : null}
        </div>
      </div>
    </>
  );
}
