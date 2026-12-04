import { alertasActivas, motorAlertas } from "@/lib/alertas";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import { listarEstaciones } from "@/lib/estaciones";
import { cultivoEnCurso } from "@/lib/cultivos";
import { historicoEnCache } from "@/lib/historico";
import { resumenPortada } from "@/lib/portada";
import { recolector } from "@/lib/recolector";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "./componentes/auto-refresco";
import { FormularioAlta } from "./componentes/formulario-alta";
import { PruebaAlertas } from "./componentes/prueba-alertas";
import { TarjetaPortada } from "./componentes/tarjeta-portada";

// Lee la base de datos y el estado de las estaciones en cada visita: nada se genera al
// compilar. El estado viene del recolector (src/lib/recolector.ts), no de las estaciones.
export const dynamic = "force-dynamic";

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

export default async function Inicio() {
  const estaciones = listarEstaciones();
  const r = recolector();
  const lecturas = await Promise.all(
    estaciones.map(async (estacion) => {
      const instantanea = await r.instantanea(estacion);
      // Las 24 h salen de la caché del histórico (se recalculan como mucho una vez por
      // minuto, no en cada refresco de 5 s) y solo si hay algo que dibujar junto.
      const historico =
        instantanea.conexion === "conectada" && instantanea.vivo.estado ? historicoEnCache(estacion.id, "24h") : null;
      return { estacion, ...instantanea, historico, cultivo: cultivoEnCurso(estacion.id) };
    }),
  );
  const alertas = alertasActivas();
  const zona = zonaHoraria();
  const datos = horaDeLosDatos(lecturas);
  const resumen = resumenPortada({
    estaciones: lecturas.length,
    conectadas: lecturas.filter((l) => l.conexion === "conectada").length,
    alertas: alertas.length,
    cultivos: lecturas.filter((l) => l.cultivo).length,
    fueraDeServicio: lecturas.filter((l) => fueraDeServicio(l.vivo.estado)).length,
  });
  const canales = motorAlertas().canales();

  return (
    <>
      <section>
        <div className="titulo-seccion">
          <h1>Estaciones</h1>
          <AutoRefresco segundos={5} datos={datos} zona={zona} />
        </div>
        {lecturas.length > 0 ? (
          <p className="resumen-portada" data-resumen>
            {resumen}
          </p>
        ) : null}
        {lecturas.length === 0 ? (
          <p className="vacio">
            Todavía no hay estaciones. Se dan de alta solas cuando se anuncian por mDNS en la red; si no,
            escribe abajo su IP o su nombre <code>setops-&lt;nombre&gt;.local</code>.
          </p>
        ) : (
          <ul className="estaciones">
            {lecturas.map((l) => (
              <TarjetaPortada
                key={l.estacion.id}
                estacion={l.estacion}
                conexion={l.conexion}
                vivo={l.vivo}
                avisos={l.avisos}
                alertas={alertas.filter((a) => a.estacion_id === l.estacion.id)}
                ahora={l.ahora}
                historico={l.historico}
                cultivo={l.cultivo}
                zona={zona}
              />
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
