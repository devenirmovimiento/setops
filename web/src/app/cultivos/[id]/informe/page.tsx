import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/componentes/enlace";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { textoAgua, textoEnergia } from "@/lib/actividad";
import { MOTIVOS_CIERRE, ahoraSegundos, cultivoConTotales, gramos } from "@/lib/cultivos";
import { TAMANOS_FOTO, medidasMiniatura, urlFoto } from "@/lib/fotos-formato";
import { informeCultivo, type EntradaCronologia } from "@/lib/informe-cultivo";
import { hayCoste, textoCostePorKilo, textoCosteTotal } from "@/lib/coste-cultivo";
import { textoCantidad, textoCoste } from "@/lib/inventario";
import { lineaDeVida } from "@/lib/linea-de-vida";
import { rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { cargarVista } from "@/lib/vista-activa";
import { duracion } from "@/lib/duracion";
import { BotonImprimirInforme } from "../../../componentes/boton-imprimir-informe";
import { ColumnasClima, EnConsignaResumen, MedidaResumen, SIN_DATO } from "../../../componentes/clima-cultivo";
import { GraficaComparar } from "../../../componentes/comparar-cultivos";
import { EstadoVacio } from "../../../componentes/compartidos";
import { Bloque } from "../../../componentes/bloque";

import { FormularioValoracion } from "../../../componentes/formularios-cultivo";
import { LineaDeVidaCultivo } from "../../../componentes/linea-de-vida";
import { InsigniaCultivo, dias, porcentaje } from "../../../componentes/lista-cultivos";
import { BarrasOleadas, TablaRendimiento } from "../../../componentes/rendimiento-cultivo";
import { Chip } from "@/app/componentes/chip";
import { Plegable } from "@/app/componentes/plegable";
import { Aviso } from "@/app/componentes/aviso";
import { CabeceraTarjeta } from "@/app/componentes/tarjeta";
import { formatoFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const cultivo = /^\d+$/.test(id) ? cultivoConTotales(Number(id)) : null;
  return { title: cultivo ? `Informe · ${cultivo.nombre} · Cultivos` : "Cultivo no encontrado" };
}

const TIPO_CRONOLOGIA: Record<EntradaCronologia["tipo"], string> = {
  inicio: "Inicio",
  fase: "Fase",
  traslado: "Traslado",
  cosecha: "Cosecha",
  incidencia: "Incidencia",
  cierre: "Cierre",
};

/**
 * Informe de un cultivo (src/lib/informe-cultivo.ts), pensado para imprimir o guardar como PDF
 * desde el navegador: ficha, cosechas, clima por fase con sus gráficas, línea de vida,
 * incidencias, notas destacadas, fotos, consumos y la valoración escrita al cerrarlo. Es la
 * página de resumen de un cultivo cerrado (se llega desde su página, Comparar y Rendimiento).
 * De uno en curso sale provisional, hasta hoy.
 */
export default async function InformeCultivo({ params }: Props) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  // La vista de este navegador: un bloque que oculta (`seccion:cultivo/informe/<bloque>`) no sale.
  await cargarVista();
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const informe = informeCultivo(Number(id), ahora_s, zona);
  if (!informe) notFound();
  const { cultivo, rendimiento: r, clima } = informe;
  const fecha = formatoFecha("fecha", zona);
  const fechaHora = formatoFecha("fechaHora", zona);
  const dia = (t: number) => fecha.format(new Date(t * 1000));
  const vida = lineaDeVida(cultivo, ahora_s, zona);
  const comparado = [{ cultivo, duracion_dias: informe.duracion_dias, medias: informe.medias }];
  const conClima = clima.total !== null && clima.total.minutos_con_dato > 0;

  return (
    <>
      <article className="informe-cultivo hoja-impresion" data-informe={cultivo.id} data-cerrado={informe.cerrado}>
        <header className="cabecera-informe">
          <p className="meta">{informe.cerrado ? "Informe de cierre" : "Informe provisional"}</p>
          <CabeceraTarjeta nivel={1} titulo={cultivo.nombre} junto={<InsigniaCultivo enCurso={!informe.cerrado} />} />
          {informe.portada ? (
            // La foto de portada del cultivo (la elegida en su pestaña Fotos o la más reciente).
            <figure className="portada-informe" data-informe-portada={informe.portada.elegida ? "elegida" : "reciente"}>
              {/* eslint-disable-next-line @next/next/no-img-element -- foto servida por la propia web, con sesión */}
              <img
                src={conRutaBase(urlFoto(informe.portada.id, "media"))}
                width={medidasMiniatura(informe.portada.ancho, informe.portada.alto, TAMANOS_FOTO.media).ancho}
                height={medidasMiniatura(informe.portada.ancho, informe.portada.alto, TAMANOS_FOTO.media).alto}
                alt={`Foto de ${cultivo.nombre}${informe.portada.texto ? `: ${informe.portada.texto}` : ""}`}
                decoding="async"
              />
              <figcaption className="meta">
                <time dateTime={new Date(informe.portada.ts * 1000).toISOString()}>{dia(informe.portada.ts)}</time>
                {informe.portada.texto ? ` · ${informe.portada.texto}` : ""}
              </figcaption>
            </figure>
          ) : null}
          {informe.cerrado ? null : (
            <Aviso tono="aviso" como="p" data-provisional>
              El cultivo sigue en curso: el informe llega hasta hoy. Al cerrarlo (en sus{" "}
              <Link href={`${rutaPaginaCultivo(cultivo.id, "ajustes")}#cerrar`}>Ajustes</Link>) se pide el
              motivo y la valoración.
            </Aviso>
          )}
          <div className="acciones-informe no-imprimir" data-acciones-informe>
            <BotonImprimirInforme />
            <span className="meta">
              Para guardarlo, elige «Guardar como PDF» en el diálogo de imprimir del navegador (o en su menú, Imprimir).
            </span>
          </div>
        </header>

        <Bloque clave="ficha" titulo="Ficha" className="bloque-informe" data-informe-bloque="ficha">
          <dl className="datos-cultivo datos-informe">
            <div>
              <dt>Especie</dt>
              <dd>{cultivo.especie || SIN_DATO}</dd>
            </div>
            <div>
              <dt>Receta</dt>
              <dd>{cultivo.receta ? `«${cultivo.receta}»` : "sin receta"}</dd>
            </div>
            <div>
              <dt>Fechas</dt>
              <dd>
                {informe.cerrado ? `Del ${dia(cultivo.inicio)} al ${dia(cultivo.fin!)}` : `Desde el ${dia(cultivo.inicio)}`} ·{" "}
                {dias(informe.duracion_dias)}
              </dd>
            </div>
            <div>
              <dt>{informe.estancias.length > 1 ? "Cajas" : "Caja"}</dt>
              <dd data-informe-cajas>
                {informe.estancias.length === 0
                  ? cultivo.estacion_nombre
                  : informe.estancias
                      .map((e) => `${e.estacion_nombre} (${dia(e.desde)}${e.hasta !== null ? ` – ${dia(e.hasta)}` : " – hoy"})`)
                      .join(" → ")}
              </dd>
            </div>
            <div>
              <dt>Sustrato</dt>
              <dd>
                {cultivo.sustrato || "sin indicar"}
                {cultivo.sustrato_g !== null ? ` (${gramos(cultivo.sustrato_g)})` : ""}
              </dd>
            </div>
            <div>
              <dt>Origen</dt>
              <dd>{informe.origen ?? "sin indicar"}</dd>
            </div>
            {informe.cerrado ? (
              <div>
                <dt>Motivo del cierre</dt>
                <dd data-informe-motivo={cultivo.cierre_motivo ?? ""}>
                  {cultivo.cierre_motivo ? MOTIVOS_CIERRE[cultivo.cierre_motivo] : "sin indicar"}
                </dd>
              </div>
            ) : null}
          </dl>
          {cultivo.notas ? <p className="notas-cultivo">{cultivo.notas}</p> : null}
        </Bloque>

        <Bloque clave="cosechas" titulo="Cosechas" className="bloque-informe" data-informe-bloque="cosechas">
          <dl className="datos-cultivo datos-informe cifras-informe">
            <div>
              <dt>Cosechado</dt>
              <dd data-informe-total>
                {gramos(r.total_g)} en {r.cosechas} {r.cosechas === 1 ? "cosecha" : "cosechas"}
              </dd>
            </div>
            <div>
              <dt>Eficiencia biológica</dt>
              <dd data-informe-eficiencia>{porcentaje(r.eficiencia_pct) ?? "sin peso del sustrato"}</dd>
            </div>
          </dl>
          {r.cosechas === 0 ? (
            <EstadoVacio data-sin-cosechas>No se anotó ninguna cosecha.</EstadoVacio>
          ) : (
            <div className="rendimiento-informe">
              <TablaRendimiento rendimiento={r} nombre={cultivo.nombre} fecha={fecha} />
              <BarrasOleadas oleadas={r.oleadas} id={`barras-informe-${cultivo.id}`} />
            </div>
          )}
        </Bloque>

        <Bloque clave="clima" titulo="Clima por fase" className="bloque-informe" data-informe-bloque="clima">
          {!conClima ? (
            <EstadoVacio data-sin-clima>No hay lecturas guardadas de la caja en las fechas de este cultivo.</EstadoVacio>
          ) : (
            <>
              <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label={`Clima por fase de ${cultivo.nombre}`}>
                <table data-tabla-clima-informe>
                  <caption>Media (mínimo–máximo) y porcentaje del tiempo en consigna de cada fase.</caption>
                  <ColumnasClima vpd={false} />
                  <thead>
                    <tr>
                      <th scope="col">Fase</th>
                      <th scope="col">Duración</th>
                      <th scope="col">Humedad</th>
                      <th scope="col">En consigna</th>
                      <th scope="col">Temperatura</th>
                      <th scope="col">En consigna</th>
                      <th scope="col">CO₂</th>
                      <th scope="col">Bajo el máximo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...clima.fases.map((f) => ({ nombre: f.fase.nombre, desde: f.fase.desde_s, e: f.estadisticas })), { nombre: "Total", desde: null, e: clima.total! }].map(
                      ({ nombre, desde, e }) => (
                        <tr key={desde ?? "total"} data-fase={desde === null ? "total" : nombre}>
                          <th scope="row">
                            {nombre}
                            {desde !== null ? <span className="desde">desde el {fechaHora.format(new Date(desde * 1000))}</span> : null}
                          </th>
                          <td>{duracion(e.hasta_s - e.desde_s)}</td>
                          <td>
                            <MedidaResumen e={e.humedad} decimales={1} unidad="%" />
                          </td>
                          <td>
                            <EnConsignaResumen e={e.humedad} recortado={e.recortado} />
                          </td>
                          <td>
                            <MedidaResumen e={e.temperatura} decimales={1} unidad="°C" />
                          </td>
                          <td>
                            <EnConsignaResumen e={e.temperatura} recortado={e.recortado} />
                          </td>
                          <td>
                            <MedidaResumen e={e.co2} decimales={0} unidad="ppm" />
                          </td>
                          <td>
                            <EnConsignaResumen e={e.co2} recortado={e.recortado} />
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              {informe.medias.length > 0 ? (
                <div className="graficas graficas-informe">
                  <GraficaComparar cultivos={comparado} variable="humedad" titulo="Humedad relativa" unidad="%" decimales={1} minimoRango={4} />
                  <GraficaComparar cultivos={comparado} variable="temperatura" titulo="Temperatura" unidad="°C" decimales={1} minimoRango={2} />
                  <GraficaComparar cultivos={comparado} variable="co2" titulo="CO₂" unidad="ppm" decimales={0} minimoRango={200} />
                </div>
              ) : null}
            </>
          )}
        </Bloque>

        <Bloque clave="vida" titulo="Línea de vida" className="bloque-informe" data-informe-bloque="vida">
          <div>
            <LineaDeVidaCultivo linea={vida} zona={zona} compacta />
          </div>
          <ol className="cronologia-informe" data-cronologia>
            {informe.cronologia.map((c, n) => (
              <li key={n} data-tipo={c.tipo}>
                <time dateTime={new Date(c.ts * 1000).toISOString()}>{dia(c.ts)}</time>{" "}
                <span className="tipo-cronologia">{TIPO_CRONOLOGIA[c.tipo]}</span> {c.texto}
              </li>
            ))}
          </ol>
        </Bloque>

        <Bloque clave="diario" titulo="Incidencias y notas destacadas" className="bloque-informe" data-informe-bloque="diario">
          <h3>Incidencias</h3>
          {informe.incidencias.length === 0 ? (
            <p className="meta" data-sin-incidencias>
              Ninguna.
            </p>
          ) : (
            <ul className="notas-informe" data-incidencias={informe.incidencias.length}>
              {informe.incidencias.map((a) => (
                <li key={a.id}>
                  <time dateTime={new Date(a.ts * 1000).toISOString()}>{dia(a.ts)}</time>: {a.texto}
                  {a.etiquetas.length > 0 ? <span className="meta"> · {a.etiquetas.join(", ")}</span> : null}
                </li>
              ))}
            </ul>
          )}
          <h3>Notas</h3>
          {informe.destacadas.length === 0 ? (
            <p className="meta">Ninguna nota en el diario.</p>
          ) : (
            <ul className="notas-informe" data-destacadas={informe.destacadas.length}>
              {informe.destacadas.map((a) => (
                <li key={a.id}>
                  <time dateTime={new Date(a.ts * 1000).toISOString()}>{dia(a.ts)}</time>: {a.texto}
                  {a.etiquetas.length > 0 ? <span className="meta"> · {a.etiquetas.join(", ")}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </Bloque>

        <Bloque clave="fotos" titulo="Fotos" className="bloque-informe" data-informe-bloque="fotos">
          {informe.fotos.length === 0 ? (
            <p className="meta" data-sin-fotos>
              El diario no tiene fotos.
            </p>
          ) : (
            <>
              <ul className="fotos-informe" data-fotos-informe={informe.fotos.length}>
                {informe.fotos.map((f) => {
                  const m = medidasMiniatura(f.ancho, f.alto, 360);
                  return (
                    <li key={f.id}>
                      <figure>
                        {/* La miniatura basta para el papel y no carga las originales. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={conRutaBase(`/cultivos/fotos/${f.id}?miniatura=1`)} width={m.ancho} height={m.alto} alt={`Día ${f.dia}, ${f.fase}${f.texto ? `: ${f.texto}` : ""}`} />
                        <figcaption>
                          Día {f.dia} · {f.fase}
                          {f.texto ? <span className="meta"> · {f.texto}</span> : null}
                        </figcaption>
                      </figure>
                    </li>
                  );
                })}
              </ul>
              {informe.total_fotos > informe.fotos.length ? (
                <p className="meta">
                  Una selección de {informe.fotos.length} de las {informe.total_fotos} fotos, repartida a lo largo del cultivo. Todas, en
                  sus <Link href={rutaPaginaCultivo(cultivo.id, "fotos")}>Fotos</Link>.
                </p>
              ) : null}
            </>
          )}
        </Bloque>

        {informe.insumos.lineas.length > 0 || informe.consumo ? (
          <Bloque clave="consumos" titulo="Consumos y coste" className="bloque-informe" data-informe-bloque="consumos">
            <dl className="datos-cultivo datos-informe">
              {informe.insumos.lineas.length > 0 ? (
                <div>
                  <dt>Insumos</dt>
                  <dd>
                    {informe.insumos.lineas.map((l) => `${textoCantidad(l.cantidad, l.unidad)} de ${l.nombre}`).join(", ")}
                    {informe.insumos.coste !== null ? ` · ${textoCoste(informe.insumos.coste)}${informe.insumos.incompleto ? " (alguno sin precio)" : ""}` : ""}
                  </dd>
                </div>
              ) : null}
              {informe.consumo ? (
                <div>
                  <dt>Energía y agua (estimadas)</dt>
                  <dd data-informe-consumo>
                    {[
                      informe.consumo.energia_kwh !== null ? textoEnergia(informe.consumo.energia_kwh) : null,
                      informe.consumo.agua_l !== null ? `${textoAgua(informe.consumo.agua_l)} de agua` : null,
                    ]
                      .filter(Boolean)
                      .join(" y ")}
                    {informe.consumo.compartido ? <span className="meta"> · a partes iguales con los cultivos con los que compartió caja</span> : null}
                  </dd>
                </div>
              ) : null}
              {informe.consumo
                ? Object.entries(informe.consumo.encendido_s)
                    .filter((e): e is [string, number] => (e[1] ?? 0) > 0)
                    .map(([a, s]) => (
                      <div key={a}>
                        <dt>{nombreSalida(a)}</dt>
                        <dd>{duracion(s)} encendido</dd>
                      </div>
                    ))
                : null}
              {hayCoste(informe.coste) ? (
                <>
                  <div>
                    <dt>Coste</dt>
                    <dd data-informe-coste>{textoCosteTotal(informe.coste)}</dd>
                  </div>
                  <div>
                    <dt>Coste por kilo</dt>
                    <dd data-informe-coste-kilo={informe.coste.por_kg ?? ""}>{textoCostePorKilo(informe.coste)}</dd>
                  </div>
                </>
              ) : null}
            </dl>
          </Bloque>
        ) : null}

        <Bloque clave="valoracion" titulo="Qué haría distinto" className="bloque-informe" data-informe-bloque="valoracion">
          {cultivo.cierre_valoracion ? (
            <blockquote className="valoracion-informe" data-valoracion>
              {cultivo.cierre_valoracion}
            </blockquote>
          ) : (
            <p className="meta" data-sin-valoracion>
              {informe.cerrado ? "No se escribió ninguna valoración al cerrarlo." : "Se escribe al cerrar el cultivo."}
            </p>
          )}
          {informe.cerrado ? (
            <Plegable className="editar-valoracion no-imprimir" data-editar-valoracion resumen={cultivo.cierre_valoracion || cultivo.cierre_motivo ? "Cambiar el motivo o la valoración" : "Escribir el motivo y la valoración"}>
              <FormularioValoracion id={cultivo.id} motivo={cultivo.cierre_motivo ?? ""} valoracion={cultivo.cierre_valoracion} />
            </Plegable>
          ) : null}
        </Bloque>

        <footer className="pie-informe">
          <p className="meta">
            setops · informe generado el {fechaHora.format(new Date(ahora_s * 1000))}
            {informe.cerrado ? null : (
              <>
                {" "}
                · <Chip tono="aviso">provisional</Chip>
              </>
            )}
          </p>
        </footer>
      </article>
    </>
  );
}
