// El panel de inicio: la portada (src/app/page.tsx) en modo normal y `/inicio`
// (src/app/inicio/page.tsx) en modo demo, donde la portada es la promoción (src/lib/demo.ts).
// Las dos páginas son `force-dynamic`: lee la base y el recolector en cada visita.

import Link from "@/app/componentes/enlace";
import { alertasActivas } from "@/lib/alertas";
import { loUltimo } from "@/lib/lo-ultimo-visto";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import { modoDemo, rutaInicio } from "@/lib/demo";
import { cultivosEnCurso, diasTranscurridos, gramos, listarAnotaciones, TIPOS_ANOTACION } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { historicoEnCache } from "@/lib/historico";
import { estadoMantenimientoEnCache } from "@/lib/mantenimiento";
import { progresoFase, proximosPasos, resumenPanel } from "@/lib/panel-cultivos";
import { datosPrimerosPasos, mostrarPrimerosPasos, primerosPasos, primerosPasosDescartados } from "@/lib/primeros-pasos";
import { listarProgramaciones } from "@/lib/programaciones";
import { lineaDeTiempo, recetaPorNombre } from "@/lib/recetas";
import { recolector } from "@/lib/recolector";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AlertasActivas } from "./componentes/alertas";
import { ArrastrarCultivos } from "./componentes/arrastrar-cultivos";
import { AutoRefresco } from "./componentes/auto-refresco";
import { AyudaTermino } from "./componentes/ayuda-termino";
import { Avisos, EstadoConexion } from "./componentes/avisos";
import { NoDisponible, Seccion, EstadoVacio } from "./componentes/compartidos";

import { EnlacePanel, PanelDerecho, panelPedido } from "./componentes/panel-derecho";
import { SeccionConsignas } from "./componentes/seccion-consignas";
import { porcentaje } from "./componentes/lista-cultivos";
import { AvisosMantenimiento } from "./componentes/seccion-mantenimiento";
import { InsigniaFueraDeServicio } from "./componentes/seccion-servicio";
import { ListaActividad } from "./componentes/lista-actividad";
import { TarjetaEstado } from "./componentes/tarjeta-estado";
import { ListaTareas } from "./componentes/tareas";
import { PrimerosPasos } from "./componentes/primeros-pasos";
import { CabeceraSeccion } from "./componentes/cabecera-seccion";
import { cargarVista } from "@/lib/vista-activa";
import { marcarEntradaVista, marcarLoUltimoVisto } from "./acciones-actividad";
import { resumenTareas, sumarDias, tareasPendientes, textoResumenTareas } from "@/lib/tareas";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Chip } from "@/app/componentes/chip";
import { CabeceraTarjeta, Tarjeta } from "./componentes/tarjeta";
import { formatoFecha } from "@/lib/fechas";
import { IlustracionEspecie } from "./componentes/ilustracion";


/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

/**
 * Panel de inicio: los cultivos en marcha, que es lo que se viene a controlar. Un bloque
 * por caja con cultivo, con el clima que comparten sus cultivos a un lado y cada cultivo al
 * otro (día, fase, lo siguiente, cosecha y lo último anotado), más los próximos cambios de
 * fase y las cajas con sitio. Las cajas en sí están en `/estaciones`.
 */
export async function PanelInicio({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parametros = await searchParams;
  await cargarVista();
  const zona = zonaHoraria();
  const r = recolector();
  const alertas = alertasActivas();
  const estaciones = listarEstaciones();
  // Primeros pasos: con la web recién instalada, lo que falta por hacer (src/lib/primeros-pasos.ts).
  const pasosPrimerUso = primerosPasos(datosPrimerosPasos(estaciones));
  // En la demo no: sus botones escriben y la demo ya viene con todo hecho.
  const conPrimerosPasos = !modoDemo() && mostrarPrimerosPasos(pasosPrimerUso, primerosPasosDescartados());
  const cajas = await Promise.all(
    estaciones.map(async (estacion) => {
      const cultivos = cultivosEnCurso(estacion.id);
      const instantanea = await r.instantanea(estacion);
      const conDatos = cultivos.length > 0 && instantanea.conexion === "conectada" && instantanea.vivo.estado;
      return {
        estacion,
        cultivos,
        ...instantanea,
        // Las 24 h de las minigráficas, de la caché del histórico; solo de las cajas con cultivo.
        historico: conDatos ? historicoEnCache(estacion.id, "24h") : null,
        alertas: alertas.filter((a) => a.estacion_id === estacion.id),
        mantenimiento: cultivos.length > 0 ? estadoMantenimientoEnCache(estacion.id) : [],
      };
    }),
  );
  const conCultivo = cajas.filter((c) => c.cultivos.length > 0);
  const conSitio = cajas.filter((c) => c.cultivos.length < c.estacion.plazas);
  const ahora = horaDeLosDatos(cajas);
  const ahora_s = Math.floor(ahora / 1000);
  const pasos = proximosPasos();
  // Las tareas vencidas, las de hoy y las de los próximos tres días (como mucho, seis).
  const tareas = resumenTareas(ahora_s, zona);
  const urgentes = tareasPendientes()
    .filter((t) => t.vence !== null && t.vence <= sumarDias(ahora_s, 3, zona))
    .slice(0, 6);
  // Panel derecho: las consignas de una caja (`?panel=consignas-<id>`), sin salir de aquí.
  const pedido = /^consignas-(\d+)$/.exec(panelPedido(parametros) ?? "");
  const enPanel = pedido ? (conCultivo.find((c) => c.estacion.id === Number(pedido[1])) ?? null) : null;
  // «Lo último»: las cinco entradas importantes más recientes de la actividad que no se
  // hayan marcado como vistas (src/lib/lo-ultimo-visto.ts). En /actividad salen todas.
  const ultimo = loUltimo();
  const fechaHora = formatoFecha("fechaHora", zona);
  const fecha = formatoFecha("fecha", zona);
  const resumen = resumenPanel({
    cultivos: conCultivo.reduce((n, c) => n + c.cultivos.length, 0),
    cajas: conCultivo.length,
    alertas: conCultivo.reduce((n, c) => n + c.alertas.length, 0),
    plazasLibres: conSitio.reduce((n, c) => n + c.estacion.plazas - c.cultivos.length, 0),
  });

  return (
    <>
      <CabeceraSeccion
        className="cabecera-panel"
        titulo="Cultivos en marcha"
        debajo={
          cajas.length > 0 ? (
            <p className="resumen-portada" data-resumen>
              {resumen}
            </p>
          ) : null
        }
        acciones={
          <span className="acciones-cabecera-panel fila hueco-4">
            <AutoRefresco segundos={5} datos={ahora} zona={zona} />
            {/* Un <a> y no el enlace de la web: la vista de pared se pinta sin la barra, y eso
                lo decide el layout, que solo se vuelve a pintar con una carga completa. */}
            <a href="/pared" className="enlace-panel" data-enlace-pared>
              Vista de pared
            </a>
          </span>
        }
      />

      {conPrimerosPasos ? <PrimerosPasos pasos={pasosPrimerUso} /> : null}

      {cajas.length === 0 ? (
        <EstadoVacio
          data-sin-estaciones
          dibujo="caja"
          para="Aquí se siguen los cultivos en marcha de cada caja: su clima, su fase y lo que viene."
          accion={
            <BotonEnlace href="/estaciones">
              Dar de alta una estación
            </BotonEnlace>
          }
        >
          Todavía no hay ninguna estación dada de alta: sin ella no hay cajas ni cultivos que seguir.
        </EstadoVacio>
      ) : conCultivo.length === 0 ? (
        <EstadoVacio
          data-sin-cultivos
          dibujo="sin-cultivos"
          para="Aquí se siguen los cultivos en marcha de cada caja: su clima, su fase y lo que viene."
          accion={
            <BotonEnlace href={enlaceNuevoCultivo()}>
              Empezar un cultivo
            </BotonEnlace>
          }
        >
          {cajas.length === 1 ? "La estación está dada de alta" : `Las ${cajas.length} estaciones están dadas de alta`}, pero
          no hay ningún cultivo en marcha.
        </EstadoVacio>
      ) : null}

      {/* A partir de 80rem de contenido (unos 1600 px de ventana), las tareas y lo último van en
          un lateral junto a las cajas en vez de estirarse a todo el ancho (paginas/inicio.css). */}
      <div className="panel-inicio">
        {tareas.pendientes > 0 || ultimo.length > 0 ? (
          <div className="panel-lateral">
          {tareas.pendientes > 0 ? (
            <Seccion
              id="tareas"
              className="tareas-del-panel pila hueco-4"
              data-tareas-urgentes={urgentes.length}
              titulo="Tareas"
              cabeza="tarjeta"
              acciones={<Link href="/tareas">{textoResumenTareas(tareas)}</Link>}
            >
              {urgentes.length === 0 ? (
                <p className="meta">Nada para hoy.</p>
              ) : (
                <ListaTareas tareas={urgentes} ahora_s={ahora_s} zona={zona} compacta />
              )}
            </Seccion>
          ) : null}

          {ultimo.length > 0 ? (
            <Seccion
              id="lo-ultimo"
              className="lo-ultimo"
              aria-labelledby="titulo-lo-ultimo"
              data-lo-ultimo={ultimo.length}
              titulo="Lo último"
              idTitulo="titulo-lo-ultimo"
              cabeza="tarjeta"
              acciones={
                <>
                  {/* Hasta la más reciente que se ve: lo que llegue después sigue saliendo. */}
                  <form action={marcarLoUltimoVisto} className="marcar-todo-visto">
                    <input type="hidden" name="ts" value={ultimo[0].ts} />
                    <input type="hidden" name="clave" value={ultimo[0].clave} />
                    <Boton type="submit" variante="secundario" tamano="pequeno" data-marcar-todo-visto>
                      Marcar todo como visto
                    </Boton>
                  </form>
                  <Link href="/actividad">Ver toda la actividad</Link>
                </>
              }
            >
              <ListaActividad
                entradas={ultimo}
                zona={zona}
                ahora={ahora_s}
                accion={(e) => (
                  <form action={marcarEntradaVista}>
                    <input type="hidden" name="ts" value={e.ts} />
                    <input type="hidden" name="clave" value={e.clave} />
                    <Boton
                      type="submit"
                      variante="secundario"
                      tamano="pequeno"
                      data-marcar-visto={e.clave}
                      aria-label={`Marcar como visto: ${e.nombre}, ${e.texto}`}
                    >
                      Marcar como visto
                    </Boton>
                  </form>
                )}
              />
            </Seccion>
          ) : null}
          </div>
        ) : null}
        <div className="panel-principal">
          {conCultivo.length > 0 && cajas.length > 1 ? (
            <>
              <p className="meta" data-ayuda-arrastre>
                Para trasladar un cultivo, arrástralo a otra caja con sitio o usa «Trasladar» en su tarjeta.
              </p>
              <ArrastrarCultivos />
            </>
          ) : null}

          <div className="panel-cultivos pila hueco-6">
            {conCultivo.map((c) => {
              const fuera = fueraDeServicio(c.vivo.estado);
              return (
                <Tarjeta
                  como="section"
                  className="bloque-caja"
                  key={c.estacion.id}
                  data-caja={c.estacion.nombre}
                  // Destino del arrastre de un cultivo (arrastrar-cultivos.tsx).
                  data-soltar-caja={c.estacion.id}
                  data-caja-nombre={c.estacion.nombre}
                  data-plazas-libres={c.estacion.plazas - c.cultivos.length}
                  titulo={<Link href={`/estaciones/${c.estacion.id}`}>{c.estacion.nombre}</Link>}
                  junto={
                    <>
                      {fuera ? <InsigniaFueraDeServicio /> : null}
                      <EstadoConexion conexion={c.conexion} />
                    </>
                  }
                >
                  <AlertasActivas alertas={c.alertas.filter((a) => a.regla !== "mantenimiento")} ahora={c.ahora} />
                  <Avisos avisos={c.avisos} />
                  <AvisosMantenimiento
                    estacionId={c.estacion.id}
                    estado={c.mantenimiento}
                    enlace={`${rutaSeccion(c.estacion.id, "mantenimiento")}#mantenimiento`}
                  />
                  <div className="bloque-caja-cuerpo">
                    <div className="clima-caja pila" data-clima>
                      <h3 className="solo-lector">Clima de la caja</h3>
                      {c.conexion === "conectada" && c.vivo.estado ? (
                        <TarjetaEstado
                          estado={c.vivo.estado}
                          consignas={c.vivo.consignas}
                          historico={c.historico ? { puntos: c.historico, desde_s: ahora_s - 86_400, hasta_s: ahora_s } : undefined}
                          vista="diario"
                          tamano="compacta"
                        />
                      ) : (
                        <NoDisponible>
                          La estación no responde: no hay datos de ahora.{" "}
                          <Link href={rutaPlaca(c.estacion.id)}>Ver su placa y su composición</Link>
                        </NoDisponible>
                      )}
                      <p className="meta enlaces-tarjeta">
                        <Link href={`/estaciones/${c.estacion.id}`} className="enlace-panel">
                          Ver la caja →
                        </Link>
                        <Link href={`/estaciones/${c.estacion.id}/historico`} className="enlace-panel">
                          Histórico
                        </Link>
                        <EnlacePanel ruta={rutaInicio()} parametros={parametros} panel={`consignas-${c.estacion.id}`} comoEnlace className="enlace-panel">
                          Cambiar consignas
                        </EnlacePanel>
                      </p>
                    </div>
                    <ul className="cultivos-caja">
                      {c.cultivos.map((cultivo) => {
                        const linea = lineaDeTiempo(listarProgramaciones(cultivo.id), ahora_s, zona, recetaPorNombre(cultivo.receta));
                        const progreso = linea?.actual ? progresoFase(linea.actual.dia, linea.actual.de) : null;
                        const ultima = listarAnotaciones(cultivo.id)[0];
                        const eficiencia = porcentaje(cultivo.eficiencia_pct);
                        return (
                          <li
                            className="cultivo-en-marcha"
                            key={cultivo.id}
                            data-cultivo={cultivo.nombre}
                            // Se arrastra a otra caja para trasladarlo.
                            draggable={cajas.length > 1}
                            data-cultivo-id={cultivo.id}
                            data-caja-id={c.estacion.id}
                          >
                            <div className="con-ilustracion">
                              <IlustracionEspecie especie={cultivo.especie} />
                              <div className="pila hueco-2">
                                <CabeceraTarjeta
                                  nivel={3}
                                  titulo={<Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>}
                                  junto={
                                    c.cultivos.length > 1 && cultivo.manda === 1 ? (
                                      <span>
                                        <Chip tono="exito" data-manda>
                                          Manda en las consignas
                                        </Chip>
                                        <AyudaTermino clave="manda" />
                                      </span>
                                    ) : null
                                  }
                                />
                                <p className="meta">
                                  Día {diasTranscurridos(cultivo.inicio, ahora_s, zona)}
                                  {cultivo.especie ? ` · ${cultivo.especie}` : ""}
                                  {cultivo.receta ? ` · receta «${cultivo.receta}»` : ""}
                                </p>
                              </div>
                            </div>
                            {linea?.actual ? (
                              <div className="fase-en-marcha" data-fase={linea.actual.nombre}>
                                <p>
                                  <strong>{linea.actual.nombre}</strong>, día {linea.actual.dia}
                                  {linea.actual.de !== null ? ` de ${linea.actual.de}` : ""}
                                  {linea.actual.hasta ? ` (${linea.actual.hasta})` : ""}
                                  {linea.actual.estado === "pendiente"
                                    ? " (sus consignas aún no se han aplicado)"
                                    : linea.actual.estado === "fallida"
                                      ? " (sus consignas no se pudieron aplicar)"
                                      : ""}
                                </p>
                                {progreso !== null ? (
                                  <progress max={100} value={progreso} aria-label={`Avance de la fase: ${progreso} %`} />
                                ) : null}
                              </div>
                            ) : (
                              <p className="meta" data-sin-receta>
                                Sin receta: las fases se anotan a mano.
                              </p>
                            )}
                            {linea?.siguiente ? (
                              <p className="meta">
                                Siguiente: <strong>{linea.siguiente.nombre}</strong>, el{" "}
                                <time dateTime={new Date(linea.siguiente.cuando * 1000).toISOString()}>
                                  {fechaHora.format(new Date(linea.siguiente.cuando * 1000))}
                                </time>
                              </p>
                            ) : linea && linea.enEspera.length > 0 ? (
                              <p className="meta" data-en-espera>
                                Siguiente:{" "}
                                {linea.enEspera.map((x, i) => (
                                  <span key={x.transicion}>
                                    {i > 0 ? "; " : ""}
                                    <strong>{x.fase}</strong> {x.texto}
                                  </span>
                                ))}
                              </p>
                            ) : null}
                            <dl className="datos-cultivo">
                              <div>
                                <dt>Cosechado</dt>
                                <dd>
                                  {cultivo.cosechas === 0
                                    ? "nada todavía"
                                    : `${gramos(cultivo.cosechado_g)} en ${cultivo.cosechas} ${cultivo.cosechas === 1 ? "cosecha" : "cosechas"}`}
                                </dd>
                              </div>
                              {eficiencia ? (
                                <div>
                                  <dt>
                                    Eficiencia biológica
                                    <AyudaTermino clave="eficiencia-biologica" />
                                  </dt>
                                  <dd>{eficiencia}</dd>
                                </div>
                              ) : null}
                              <div>
                                <dt>Última anotación</dt>
                                <dd>
                                  {ultima
                                    ? `${TIPOS_ANOTACION[ultima.tipo]}, el ${fecha.format(new Date(ultima.ts * 1000))}${
                                        ultima.texto ? `: ${ultima.texto.length > 90 ? `${ultima.texto.slice(0, 89)}…` : ultima.texto}` : ""
                                      }`
                                    : "ninguna todavía"}
                                </dd>
                              </div>
                            </dl>
                            <p className="fila hueco-2">
                              <BotonEnlace href={`/cultivos/${cultivo.id}?panel=anotar`}>
                                Anotar
                              </BotonEnlace>
                              <BotonEnlace href={`/cultivos/${cultivo.id}`} variante="secundario">
                                Abrir el cultivo
                              </BotonEnlace>
                              {/* La alternativa al arrastre, a la vista: con el teclado o con el dedo (el
                                  arrastre de HTML no funciona en una pantalla táctil), el formulario de
                                  traslado de su página («Caja»). */}
                              {cajas.length > 1 ? (
                                <BotonEnlace href={`/cultivos/${cultivo.id}/ajustes#traslado`} variante="secundario" data-trasladar>
                                  Trasladar
                                </BotonEnlace>
                              ) : null}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </Tarjeta>
              );
            })}
          </div>

          {conCultivo.length > 0 || conSitio.length > 0 ? (
            <div className="panel-secundario">
              {conCultivo.length > 0 ? (
                <Seccion id="proximos" data-proximos={pasos.length} titulo="Próximos cambios de fase">
                  {pasos.length === 0 ? (
                    <EstadoVacio
                      para="Los cambios de fase que vienen, de todos los cultivos: cuándo cambiarán las consignas de cada caja."
                      accion={
                        <BotonEnlace href="/flujo" variante="secundario">
                          Abrir el flujo de fases
                        </BotonEnlace>
                      }
                    >
                      No hay ningún cambio de fase programado. Se programan solos al empezar un cultivo con receta, o a mano
                      desde la página de cada cultivo.
                    </EstadoVacio>
                  ) : (
                    <ol className="lista-pasos">
                      {pasos.map((p) => (
                        <li key={p.programacion}>
                          <time dateTime={new Date(p.cuando * 1000).toISOString()}>{fechaHora.format(new Date(p.cuando * 1000))}</time>
                          <span>
                            <Link href={`/cultivos/${p.cultivo_id}`}>{p.cultivo}</Link> pasa a <strong>{p.fase}</strong> en{" "}
                            {p.estacion}
                            {p.aplica ? "" : " (solo se anota: en la caja manda otro cultivo)"}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </Seccion>
              ) : null}
              {conSitio.length > 0 ? (
                <Seccion id="sitio" data-con-sitio={conSitio.length} titulo="Cajas con sitio">
                  <ul className="lista-pasos">
                    {conSitio.map((c) => {
                      const libres = c.estacion.plazas - c.cultivos.length;
                      return (
                        <li
                          key={c.estacion.id}
                          data-soltar-caja={c.estacion.id}
                          data-caja-nombre={c.estacion.nombre}
                          data-plazas-libres={libres}
                        >
                          <span>
                            <Link href={`/estaciones/${c.estacion.id}`}>{c.estacion.nombre}</Link>:{" "}
                            {libres === 1 ? "una plaza libre" : `${libres} plazas libres`}
                            {c.cultivos.length === 0 ? ", vacía" : ""}
                          </span>
                          <Link href={enlaceNuevoCultivo(c.estacion.id)}>Empezar un cultivo aquí</Link>
                        </li>
                      );
                    })}
                  </ul>
                </Seccion>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {enPanel ? (
        <PanelDerecho
          id={`consignas-${enPanel.estacion.id}`}
          titulo="Consignas"
          subtitulo={enPanel.estacion.nombre}
          ruta={rutaInicio()}
          parametros={parametros}
        >
          <SeccionConsignas estacion={enPanel.estacion} consignas={enPanel.vivo.consignas} />
        </PanelDerecho>
      ) : null}
    </>
  );
}
