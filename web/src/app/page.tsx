import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { listarEstaciones, marcarVista, type Estacion } from "@/lib/estaciones";
import { eliminar } from "./acciones";
import { AutoRefresco } from "./componentes/auto-refresco";
import { FormularioAlta } from "./componentes/formulario-alta";
import { TarjetaEstado } from "./componentes/tarjeta-estado";

// Lee la base de datos y las estaciones en cada visita: nada se genera al compilar.
export const dynamic = "force-dynamic";

type Lectura = { estacion: Estacion } & ({ estado: EstadoEstacion; error?: never } | { estado?: never; error: string });

async function leer(estacion: Estacion): Promise<Lectura> {
  try {
    const estado = await new ClienteEstacion(estacion.direccion, { timeoutMs: 3000 }).estado();
    marcarVista(estacion.id);
    return { estacion, estado };
  } catch (e) {
    return { estacion, error: (e as Error).message };
  }
}

export default async function Inicio() {
  const estaciones = listarEstaciones();
  const lecturas = await Promise.all(estaciones.map(leer));

  return (
    <>
      <section>
        <div className="titulo-seccion">
          <h1>Estaciones</h1>
          <AutoRefresco segundos={10} />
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
                  <h2>{l.estacion.nombre}</h2>
                  <span className={l.estado ? "punto ok" : "punto caido"} aria-hidden />
                  <span className="conexion">{l.estado ? "conectada" : "sin respuesta"}</span>
                </div>
                <p className="meta">
                  {l.estacion.direccion} · {l.estacion.mac} · firmware {l.estacion.version_firmware ?? "?"} ·{" "}
                  {l.estacion.origen === "mdns" ? "descubierta por mDNS" : "alta manual"}
                </p>
                {l.estado ? <TarjetaEstado estado={l.estado} /> : <p className="error">{l.error}</p>}
                <form action={eliminar} className="pie-tarjeta">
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
    </>
  );
}
