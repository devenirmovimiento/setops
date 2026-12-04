// Sección «Mantenimiento» del panel de una estación (modo en profundidad): una fila por
// tarea con la última vez, el uso desde entonces, lo que falta y «Hecho hoy». Y los avisos
// de lo vencido, que salen arriba en los dos modos.

import Link from "./enlace";
import { textoUmbral, textoUso, textosVencido, type EstadoMantenimiento } from "@/lib/mantenimiento";
import { FormularioDeposito, FormularioHechoHoy } from "./formularios-mantenimiento";
import { Ayuda, Seccion } from "./compartidos";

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

/** Avisos de los mantenimientos vencidos, con un enlace a la sección. Nada si no hay ninguno. */
export function AvisosMantenimiento({ estado, enlace }: { estado: EstadoMantenimiento[]; enlace: string }) {
  const vencidos = estado.filter((e) => e.vencido);
  if (vencidos.length === 0) return null;
  return (
    <ul className="avisos" aria-label="Mantenimiento pendiente" data-mantenimiento-vencido>
      {vencidos.map((e) => {
        const { titulo, mensaje } = textosVencido(e);
        return (
          <li key={e.tipo} data-tipo={e.tipo}>
            {titulo[0].toUpperCase() + titulo.slice(1)}. {mensaje}. <Link href={enlace}>Apuntarlo</Link>
          </li>
        );
      })}
    </ul>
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
  return (
    <Seccion
      id="mantenimiento"
      titulo="Mantenimiento"
      ayuda={
        <Ayuda>
          Cuánto se ha usado la caja desde la última vez que se hizo cada tarea. Las horas salen de la actividad guardada
        de los atomizadores y del ventilador; lo que nunca se ha apuntado cuenta desde el alta de la estación. Al pasar
        un recordatorio salta una alerta, que se resuelve al pulsar «Hecho hoy».
        </Ayuda>
      }
    >
      <ul className="mantenimientos">
        {estado.map((e) => (
          <li key={e.tipo} className={`tarjeta${e.vencido ? " vencido" : ""}`} data-tipo={e.tipo} data-vencido={e.vencido || undefined}>
            <h3>{e.nombre}</h3>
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
            <FormularioHechoHoy estacionId={estacionId} tipo={e.tipo} nombre={e.nombre} />
          </li>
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
