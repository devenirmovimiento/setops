import Link from "next/link";
import { listarEstaciones } from "@/lib/estaciones";
import { recolector } from "@/lib/recolector";
import { eliminar } from "./acciones";
import { AutoRefresco } from "./componentes/auto-refresco";
import { Avisos, EstadoConexion } from "./componentes/avisos";
import { FormularioAlta } from "./componentes/formulario-alta";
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
    </>
  );
}
