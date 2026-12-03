import Link from "next/link";
import { alertasActivas, motorAlertas } from "@/lib/alertas";
import { listarEstaciones } from "@/lib/estaciones";
import { recolector } from "@/lib/recolector";
import { eliminar } from "./acciones";
import { AlertasActivas } from "./componentes/alertas";
import { AutoRefresco } from "./componentes/auto-refresco";
import { Avisos, EstadoConexion } from "./componentes/avisos";
import { FormularioAlta } from "./componentes/formulario-alta";
import { PruebaAlertas } from "./componentes/prueba-alertas";
import { TarjetaEstado } from "./componentes/tarjeta-estado";

// Lee la base de datos y el estado de las estaciones en cada visita: nada se genera al
// compilar. El estado viene del recolector (src/lib/recolector.ts), no de las estaciones.
export const dynamic = "force-dynamic";

export default async function Inicio() {
  const estaciones = listarEstaciones();
  const r = recolector();
  const lecturas = await Promise.all(
    estaciones.map(async (estacion) => ({ estacion, ...(await r.instantanea(estacion)) })),
  );
  const alertas = alertasActivas();
  const canales = motorAlertas().canales();

  return (
    <>
      <section>
        <div className="titulo-seccion">
          <h1>Estaciones</h1>
          <AutoRefresco segundos={5} />
        </div>
        {lecturas.length === 0 ? (
          <p className="vacio">
            Todavía no hay estaciones. Se dan de alta solas cuando se anuncian por mDNS en la red; si no,
            escribe abajo su IP o su nombre <code>setops-&lt;nombre&gt;.local</code>.
          </p>
        ) : (
          <ul className="estaciones">
            {lecturas.map((l) => (
              <li key={l.estacion.id} className="tarjeta" data-estacion={l.estacion.nombre}>
                <div className="tarjeta-cabecera">
                  <h2>
                    <Link href={`/estaciones/${l.estacion.id}`}>{l.estacion.nombre}</Link>
                  </h2>
                  <EstadoConexion conexion={l.conexion} />
                </div>
                <p className="meta">
                  {l.estacion.direccion} · {l.estacion.mac} · firmware {l.estacion.version_firmware ?? "?"} ·{" "}
                  {l.estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
                </p>
                <AlertasActivas alertas={alertas.filter((a) => a.estacion_id === l.estacion.id)} ahora={l.ahora} />
                <Avisos avisos={l.avisos} />
                {l.conexion === "conectada" && l.vivo.estado ? <TarjetaEstado estado={l.vivo.estado} /> : null}
                <form action={eliminar} className="pie-tarjeta">
                  <span className="enlaces-tarjeta">
                    <Link href={`/estaciones/${l.estacion.id}`} className="enlace-panel">
                      Panel e histórico →
                    </Link>
                    <a href={`/estaciones/${l.estacion.id}/exportar.csv`} className="enlace-panel" download>
                      CSV de 30 días
                    </a>
                  </span>
                  <input type="hidden" name="id" value={l.estacion.id} />
                  <button type="submit" className="discreto">
                    Quitar de la lista
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Añadir una estación</h2>
        <FormularioAlta />
      </section>

      <section>
        <h2>Copia de seguridad</h2>
        <p className="meta">
          <a href="/api/copia" className="enlace-panel" download>
            Descargar una copia de la base de datos
          </a>{" "}
          (estaciones, histórico y perfiles en un archivo SQLite). Se hace en caliente: la web sigue guardando
          lecturas mientras tanto.
        </p>
      </section>

      <section id="alertas">
        <h2>Alertas</h2>
        <p className="vacio">
          {alertas.length === 0
            ? "Ahora no hay ninguna alerta activa."
            : alertas.length === 1
              ? "Hay 1 alerta activa, en la tarjeta de su estación."
              : `Hay ${alertas.length} alertas activas, en las tarjetas de sus estaciones.`}{" "}
          {canales.length > 0 ? (
            <>
              Se notifican por <strong>{canales.join(", ")}</strong> al activarse, al resolverse y, mientras sigan
              activas, cada cierto tiempo.
            </>
          ) : (
            <>
              No hay ningún canal de notificación configurado: las alertas solo se ven aquí. Para recibirlas fuera,
              define <code>SETOPS_NTFY_URL</code>, <code>SETOPS_WEBHOOK_URL</code> o{" "}
              <code>SETOPS_TELEGRAM_TOKEN</code> y <code>SETOPS_TELEGRAM_CHAT</code> (web/README.md).
            </>
          )}
        </p>
        <PruebaAlertas hayCanales={canales.length > 0} />
      </section>
    </>
  );
}
