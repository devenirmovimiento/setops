// Sección «Mantenimiento» del panel de una estación (subsección «Mantenimiento»): una fila por
// tarea con la última vez, el uso desde entonces, lo que falta y «Hecho hoy». Y los avisos
// de lo vencido, que salen arriba en los dos modos.

import Link from "./enlace";
import { textoUmbral, textoUso, textosVencido, type EstadoMantenimiento, type TipoMantenimiento } from "@/lib/mantenimiento";
import { REPUESTO_DE_MANTENIMIENTO, listarInsumos } from "@/lib/inventario";
import { tareasDeMantenimiento } from "@/lib/tareas";
import { crearTareaMantenimiento } from "../estaciones/[id]/acciones-mantenimiento";
import { FormularioDeposito, FormularioHechoHoy } from "./formularios-mantenimiento";
import { Ayuda, Seccion } from "./compartidos";
import { Boton } from "./boton";
import { Aviso, ListaAvisos } from "./aviso";
import { Tarjeta } from "./tarjeta";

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
  return new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" }).format(new Date(ts_s * 1000));
}

function Falta({ e }: { e: EstadoMantenimiento }) {
  if (e.umbral === null) {
    return <>{e.tipo === "deposito" ? "Sin recordatorio: define abajo lo que aguanta el depósito." : "Sin recordatorio."}</>;
  }
  if (e.vencido) return <strong>Toca ya: el recordatorio era {textoUmbral(e.umbral, e.unidad)}.</strong>;
  // En días, lo que falta se redondea hacia arriba: con medio día por delante no faltan «0 días».
  const falta = e.unidad === "dias" ? Math.ceil(e.falta!) : e.falta!;
  return (
    <>
      {falta === 1 && e.unidad === "dias" ? "Falta" : "Faltan"} {textoUso(falta, e.unidad)} (recordatorio{" "}
      {textoUmbral(e.umbral, e.unidad)}).
    </>
  );
}

/**
 * Avisos de los mantenimientos vencidos, con un enlace a la sección y, con `estacionId`,
 * «Crear tarea» (o el enlace a la suya). Nada si no hay ninguno.
 */
export function AvisosMantenimiento({ estado, enlace, estacionId }: { estado: EstadoMantenimiento[]; enlace: string; estacionId?: number }) {
  const vencidos = estado.filter((e) => e.vencido);
  if (vencidos.length === 0) return null;
  const tareas = estacionId === undefined ? {} : tareasDeMantenimiento(estacionId);
  return (
    <ListaAvisos etiqueta="Mantenimiento pendiente" data-mantenimiento-vencido>
      {vencidos.map((e) => {
        const { titulo, mensaje } = textosVencido(e);
        return (
          <Aviso key={e.tipo} como="li" tono="aviso" data-tipo={e.tipo}>
            {titulo[0].toUpperCase() + titulo.slice(1)}. {mensaje}. <Link href={enlace}>Apuntarlo</Link>
            {estacionId === undefined ? null : (
              <>
                {" · "}
                <TareaDelAviso estacionId={estacionId} tipo={e.tipo} tareaId={tareas[e.tipo]} />
              </>
            )}
          </Aviso>
        );
      })}
    </ListaAvisos>
  );
}

export function SeccionMantenimiento({
  estacionId,
  estado,
  deposito_h,
  zona,
}: {
  estacionId: number;
  estado: EstadoMantenimiento[];
  deposito_h: number | null;
  zona: string;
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
        descontar el repuesto del <Link href="/inventario">inventario</Link>.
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
      <p className="meta">
        Los recordatorios del filtro, los discos, la calibración y la limpieza son comunes a todas las cajas y se cambian
        en la configuración del servidor (ver <Link href="/sistema#alertas">Sistema</Link>).
      </p>
    </Seccion>
  );
}
