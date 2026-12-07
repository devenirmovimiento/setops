import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { alertasActivas } from "@/lib/alertas";
import { fueraDeServicio } from "@/lib/api-estacion/tipos";
import { listarEstaciones } from "@/lib/estaciones";
import { cultivosEnCurso } from "@/lib/cultivos";
import { historicoEnCache } from "@/lib/historico";
import { resumenPortada } from "@/lib/portada";
import { recolector } from "@/lib/recolector";
import { vistaDePagina } from "@/lib/vista-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../componentes/auto-refresco";
import { FormularioAlta } from "../componentes/formulario-alta";
import { OMITIDO_PORTADA, TarjetaPortada } from "../componentes/tarjeta-portada";
import { FranjaVista, PieProfundidad } from "../componentes/vista";
import { Vacio } from "@/app/componentes/compartidos";

// Lee la base de datos y el estado de las estaciones en cada visita: nada se genera al
// compilar. El estado viene del recolector (src/lib/recolector.ts), no de las estaciones.
export const dynamic = "force-dynamic";

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(lecturas: { ahora: number }[]): number {
  return lecturas.reduce((max, l) => Math.max(max, l.ahora), 0) || Date.now();
}

export const metadata: Metadata = { title: "Estaciones" };

/** Todas las estaciones, una tarjeta por cada una: cómo está ahora cada caja. */
export default async function Estaciones({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Modo día a día o en profundidad (src/lib/vista.ts): la URL manda sobre la cookie.
  const vista = await vistaDePagina(await searchParams);
  const estaciones = listarEstaciones();
  const r = recolector();
  const lecturas = await Promise.all(
    estaciones.map(async (estacion) => {
      const instantanea = await r.instantanea(estacion);
      // Las 24 h salen de la caché del histórico (se recalculan como mucho una vez por
      // minuto, no en cada refresco de 5 s) y solo si hay algo que dibujar junto.
      const historico =
        instantanea.conexion === "conectada" && instantanea.vivo.estado ? historicoEnCache(estacion.id, "24h") : null;
      // Primero el que manda en la caja; los demás la comparten.
      const [cultivo = null, ...otrosCultivos] = cultivosEnCurso(estacion.id);
      return { estacion, ...instantanea, historico, cultivo, otrosCultivos };
    }),
  );
  const alertas = alertasActivas();
  const zona = zonaHoraria();
  const datos = horaDeLosDatos(lecturas);
  const resumen = resumenPortada({
    estaciones: lecturas.length,
    conectadas: lecturas.filter((l) => l.conexion === "conectada").length,
    alertas: alertas.length,
    cultivos: lecturas.reduce((n, l) => n + (l.cultivo ? 1 + l.otrosCultivos.length : 0), 0),
    fueraDeServicio: lecturas.filter((l) => fueraDeServicio(l.vivo.estado)).length,
  });

  return (
    <>
      <FranjaVista vista={vista} ruta="/estaciones" />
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
          <Vacio
            data-sin-estaciones
            para="Aquí se ve cómo está cada caja ahora: sus medidas frente a sus consignas, sus actuadores y sus alertas."
            accion={
              <a href="#direccion" className="boton">
                Dar de alta una estación
              </a>
            }
          >
            Todavía no hay estaciones. Se dan de alta solas cuando se anuncian por mDNS en la red; si no, escribe abajo su
            IP o su nombre <code>setops-&lt;nombre&gt;.local</code>. Luego, las altas, las alertas y la copia de seguridad
            están en <Link href="/sistema">Sistema</Link>.
          </Vacio>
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
                otrosCultivos={l.otrosCultivos}
                zona={zona}
                vista={vista.vista}
              />
            ))}
          </ul>
        )}
        {lecturas.length > 0 ? <PieProfundidad vista={vista.vista} omitido={OMITIDO_PORTADA} ruta="/estaciones" /> : null}
      </section>

      {lecturas.length === 0 ? (
        <section>
          <h2>Añadir una estación</h2>
          <FormularioAlta />
        </section>
      ) : null}
    </>
  );
}
