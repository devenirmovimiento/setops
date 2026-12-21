// Sección «Mantenimiento» del panel de una estación (subsección «Mantenimiento»): una fila por
// tarea con la última vez, el uso desde entonces, lo que falta y «Hecho hoy». Y los avisos
// de lo vencido, que salen arriba en los dos modos.

import { tituloAlerta } from "@/lib/titulo-alerta";
import Link from "./enlace";
import { textoUso, textosVencido, vencidosSinPosponer, type EstadoMantenimiento, type TipoMantenimiento } from "@/lib/mantenimiento";
import { REPUESTO_DE_MANTENIMIENTO, listarInsumos } from "@/lib/inventario";
import { tareasDeMantenimiento } from "@/lib/tareas";
import { crearTareaMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { FormularioDeposito, FormularioHechoHoy } from "./formularios-mantenimiento";
import { Ayuda, Seccion } from "./compartidos";
import { Boton } from "./boton";
import { Aviso, ListaAvisos } from "./aviso";
import { Tarjeta } from "./tarjeta";
import { formatearFecha, formatoFecha } from "@/lib/fechas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { apuntarMantenimiento } from "../actividad/alertas/acciones";

/**
 * La tarea de un aviso vencido: «Crear tarea» si aún no la hay, o el enlace a la que ya está
 * pendiente (una por aviso).
 */
export function TareaDelAviso({ estacionId, tipo, tareaId }: { estacionId: number; tipo: TipoMantenimiento; tareaId?: number }) {
  if (tareaId !== undefined) {
    return (
      <Link href={`/tareas#tarea-${tareaId}`} data-tarea-del-aviso={tareaId}>
        Ver su tarea
      </Link>
    );
  }
  return (
    <form action={crearTareaMantenimiento} className="tarea-del-aviso" data-crear-tarea={tipo}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="tipo" value={tipo} />
      <Boton type="submit" variante="discreto" tamano="pequeno">
        Crear tarea
      </Boton>
    </form>
  );
}

function fecha(ts_s: number, zona: string): string {
  return formatoFecha("fecha", zona).format(new Date(ts_s * 1000));
}

/** «a las 500 h» o «a los 30 días»: la clase de horas ya la dice el uso de la misma frase. */
function umbralCorto(valor: number, unidad: EstadoMantenimiento["unidad"], conArticulo = true): string {
  const texto = unidad === "dias" ? textoUso(valor, unidad) : textoUso(valor, unidad).replace(/ de \S+$/, "");
  return conArticulo ? `${unidad === "dias" ? "a los" : "a las"} ${texto}` : texto;
}

function Falta({ e }: { e: EstadoMantenimiento }) {
  if (e.umbral === null) {
    return <>{e.tipo === "deposito" ? "Sin recordatorio: define abajo lo que aguanta el depósito." : "Sin recordatorio."}</>;
  }
  if (e.vencido) return <strong>Toca ya (aviso {umbralCorto(e.umbral, e.unidad)}).</strong>;
  // En días, lo que falta se redondea hacia arriba: con medio día por delante no faltan «0 días».
  const falta = e.unidad === "dias" ? Math.ceil(e.falta!) : e.falta!;
  return (
    <>
      {falta === 1 && e.unidad === "dias" ? "Falta" : "Faltan"} {umbralCorto(falta, e.unidad, false)} (aviso{" "}
      {umbralCorto(e.umbral, e.unidad)}).
    </>
  );
}

/** «mar, 22 dic, 08:00»: hasta cuándo está pospuesta la alerta de un mantenimiento. */
function hastaCuando(hasta_s: number, zona: string): string {
  return formatearFecha(hasta_s, "diaSemanaHora", zona);
}

/**
 * Avisos de los mantenimientos vencidos. Con `estacionId`, cada uno se apunta ahí mismo
 * («Hecho hoy», un formulario que funciona sin JavaScript), se pasa a una tarea («Crear
 * tarea», o el enlace a la suya) o se apunta con nota o repuesto en la sección; sin él, solo
 * el enlace a la sección. Los de `pospuestos` (tipo → hasta cuándo, `mantenimientosPospuestos`)
 * no son aviso: una línea discreta dice hasta cuándo, con el enlace al centro de alertas.
 * Nada si no hay ninguno vencido.
 */
export function AvisosMantenimiento({
  estado,
  enlace,
  estacionId,
  pospuestos = {},
  zona,
}: {
  estado: EstadoMantenimiento[];
  enlace: string;
  estacionId?: number;
  pospuestos?: Partial<Record<TipoMantenimiento, number>>;
  zona?: string;
}) {
  const vencidos = estado.filter((e) => e.vencido);
  if (vencidos.length === 0) return null;
  const avisar = vencidosSinPosponer(estado, pospuestos);
  const callados = vencidos.filter((e) => pospuestos[e.tipo] !== undefined);
  const tareas = estacionId === undefined || avisar.length === 0 ? {} : tareasDeMantenimiento(estacionId);
  return (
    <>
      {avisar.length > 0 ? (
        <ListaAvisos etiqueta="Mantenimiento pendiente" data-mantenimiento-vencido>
          {avisar.map((e) => {
            const { titulo, mensaje } = textosVencido(e);
            return (
              <Aviso
                key={e.tipo}
                como="li"
                tono="aviso"
                data-tipo={e.tipo}
                titulo={tituloAlerta(titulo)}
                acciones={
                  estacionId === undefined ? (
                    <Link href={enlace}>Apuntarlo</Link>
                  ) : (
                    <>
                      <form action={apuntarMantenimiento} data-hecho-hoy={e.tipo}>
                        <input type="hidden" name="estacion_id" value={estacionId} />
                        <input type="hidden" name="tipo" value={e.tipo} />
                        <Boton type="submit" tamano="pequeno" aria-label={`Hecho hoy: ${e.nombre}`}>
                          Hecho hoy
                        </Boton>
                      </form>
                      <TareaDelAviso estacionId={estacionId} tipo={e.tipo} tareaId={tareas[e.tipo]} />
                      <Link href={enlace} className="meta" data-con-nota={e.tipo}>
                        Con nota o repuesto
                      </Link>
                    </>
                  )
                }
              >
                <p className="meta">{mensaje}.</p>
              </Aviso>
            );
          })}
        </ListaAvisos>
      ) : null}
      {callados.map((e) => (
        <p key={e.tipo} className="meta" data-mantenimiento-pospuesto={e.tipo}>
          {e.nombre}: pospuesto hasta el {hastaCuando(pospuestos[e.tipo]!, zona ?? zonaHoraria())} ·{" "}
          <Link href="/actividad/alertas">Reanudar en el centro de alertas</Link>
        </p>
      ))}
    </>
  );
}

export function SeccionMantenimiento({
  estacionId,
  estado,
  deposito_h,
  zona,
  pospuestos = {},
}: {
  estacionId: number;
  estado: EstadoMantenimiento[];
  deposito_h: number | null;
  zona: string;
  /** Tipo → hasta cuándo está pospuesta su alerta (`mantenimientosPospuestos`). */
  pospuestos?: Partial<Record<TipoMantenimiento, number>>;
}) {
  const tareas = tareasDeMantenimiento(estacionId);
  // Los repuestos del inventario (filtros, discos) que se ofrece descontar al cambiar la pieza.
  const insumos = listarInsumos();
  const repuestosDe = (tipo: TipoMantenimiento) =>
    insumos
      .filter((i) => i.categoria === REPUESTO_DE_MANTENIMIENTO[tipo])
      .map((i) => ({ id: i.id, nombre: i.nombre, unidad: i.unidad, existencias: i.existencias }));
  return (
    <Seccion
      id="mantenimiento"
      titulo="Mantenimiento"
      ayuda={
        <Ayuda>
          Cuánto se ha usado la caja desde la última vez que se hizo cada tarea. Las horas salen de la actividad guardada
        de los atomizadores y del ventilador; lo que nunca se ha apuntado cuenta desde el alta de la estación. Al pasar
        un recordatorio salta una alerta, que se resuelve al pulsar «Hecho hoy». Lo vencido se puede pasar a una tarea
        («Crear tarea», una por aviso); «Hecho hoy» la da por hecha. Al cambiar el filtro o los discos se ofrece
        descontar el repuesto del <Link href="/inventario">inventario</Link>. Los recordatorios del filtro, los discos,
        la calibración y la limpieza son comunes a todas las cajas y se cambian en la configuración del servidor (ver{" "}
        <Link href="/sistema#alertas">Sistema</Link>); el del depósito, aquí abajo.
        </Ayuda>
      }
    >
      <ul className="mantenimientos">
        {estado.map((e) => (
          <Tarjeta como="li" key={e.tipo} variante={e.vencido ? "aviso" : "normal"} data-tipo={e.tipo} data-vencido={e.vencido || undefined} titulo={e.nombre} nivel={3}>
            <p className="meta">
              {e.ultimo ? (
                <>
                  Última vez: <time dateTime={new Date(e.ultimo.fecha * 1000).toISOString()}>{fecha(e.ultimo.fecha, zona)}</time>
                  {e.ultimo.origen === "calibracion" ? " (recalibración desde el panel)" : ""}
                  {e.ultimo.nota ? ` · ${e.ultimo.nota}` : ""}
                </>
              ) : (
                "Nunca apuntado."
              )}
            </p>
            <p>
              <span data-uso>{textoUso(e.uso, e.unidad)}</span> desde entonces. <Falta e={e} />
              {e.vencido && pospuestos[e.tipo] !== undefined ? (
                <>
                  {" "}
                  <span className="meta" data-pospuesto>
                    Pospuesto hasta el {hastaCuando(pospuestos[e.tipo]!, zona)}.
                  </span>
                </>
              ) : null}
            </p>
            <FormularioHechoHoy estacionId={estacionId} tipo={e.tipo} nombre={e.nombre} repuestos={repuestosDe(e.tipo)} />
            {e.vencido || tareas[e.tipo] !== undefined ? (
              <p className="meta">
                <TareaDelAviso estacionId={estacionId} tipo={e.tipo} tareaId={tareas[e.tipo]} />
              </p>
            ) : null}
          </Tarjeta>
        ))}
      </ul>
      <FormularioDeposito estacionId={estacionId} horas={deposito_h} />
    </Seccion>
  );
}
