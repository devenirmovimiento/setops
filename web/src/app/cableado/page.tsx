import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { VARIANTES, datosVariante, esVariante, type Variante } from "@/lib/cableado/datos";
import { COLORES_CABLE, NOTA_SERIGRAFIA, esquemaSvg } from "@/lib/cableado/svg";
import { AVISO_PROPUESTA, tablaConexiones } from "@/lib/cableado/tabla";
import { listarEstaciones } from "@/lib/estaciones";
import { SUBSECCIONES_SISTEMA } from "@/lib/secciones-web";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Migas } from "../componentes/migas";

export const metadata: Metadata = { title: "Cableado" };

/** Dónde se lee `docs/hardware.md`: la web no lleva dentro la documentación del repositorio. */
const URL_HARDWARE = "https://github.com/devenirmovimiento/setops/blob/main/docs/hardware.md";

/**
 * Esquema de conexión de una caja y su tabla de cables, generados de `src/lib/cableado/datos.ts`
 * (los mismos que `docs/esquemas/`). `?variante=` elige cuál; sin ella o con una desconocida, la base.
 * Es la referencia genérica: el esquema de cada estación está en su ficha (`/placas/<id>`).
 */
export default async function Cableado({ searchParams }: { searchParams: Promise<{ variante?: string | string[] }> }) {
  const { variante: pedida } = await searchParams;
  const variante: Variante = esVariante(pedida) ? pedida : "base";
  const datos = datosVariante(variante);
  const filas = tablaConexiones(variante);
  const estaciones = listarEstaciones();

  return (
    <>
      <Migas niveles={[{ texto: "Sistema", href: "/sistema" }, { texto: "Cableado" }]} />
      <CabeceraSeccion
        titulo="Cableado de una caja"
        pestanas={SUBSECCIONES_SISTEMA}
        actual="cableado"
        etiqueta="Subsecciones de Sistema"
      />

      <section>
        <p className="ayuda-seccion">
          Cómo se conectan el ESP32, los sensores, los MOSFET y las cargas de una estación. {NOTA_SERIGRAFIA}
        </p>
        <ul className="avisos">
          <li>{AVISO_PROPUESTA}</li>
        </ul>
        {estaciones.length > 0 ? (
          <p className="ayuda-seccion" data-esquemas-de-estaciones>
            Esto es la referencia genérica, por variantes. El esquema de cada estación tal como está montada, con sus
            pines, su polaridad y lo que hace ahora, está en su ficha:{" "}
            {estaciones.map((e, i) => (
              <span key={e.id}>
                {i > 0 ? ", " : ""}
                <Link href={`/placas/${e.id}#esquema`}>{e.nombre}</Link>
              </span>
            ))}
            .
          </p>
        ) : null}
      </section>

      <section className="cableado">
        <h2>Esquema de conexión</h2>
        <nav className="rangos" aria-label="Variante del esquema">
          {VARIANTES.map((v) => (
            <Link
              key={v.id}
              href={v.id === "base" ? "/cableado" : `/cableado?variante=${v.id}`}
              aria-current={v.id === variante ? "page" : undefined}
            >
              {v.nombre}
            </Link>
          ))}
        </nav>
        <p className="ayuda-seccion">{datos.descripcion}</p>
        {/* SVG generado por nuestro propio código a partir de datos fijos: no lleva nada de fuera. */}
        <figure className="esquema" dangerouslySetInnerHTML={{ __html: esquemaSvg(variante) }} />
      </section>

      <section className="cableado">
        <h2>Conexiones</h2>
        <div className="conexiones">
          <table>
            <caption>
              Un cable por fila, con el código que lleva en el esquema ({filas.length} cables en esta variante).
            </caption>
            <thead>
              <tr>
                <th scope="col">De</th>
                <th scope="col">A</th>
                <th scope="col">Cable</th>
                <th scope="col">Nota</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.etiqueta}>
                  <td>{f.de}</td>
                  <td>{f.a}</td>
                  <td className="cable">
                    <span className="muestra" style={{ background: `var(${COLORES_CABLE[f.color][0]})` }} aria-hidden="true" />
                    {f.cable}
                  </td>
                  <td>{f.nota}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Antes de cablear</h2>
        <p className="ayuda-seccion">
          Qué MOSFET sirve, las protecciones (diodo, fusible, condensador), cómo alimentar el ESP32 y el presupuesto de
          corriente están en <a href={URL_HARDWARE}>docs/hardware.md</a>, «Etapa de potencia y alimentación». Los mismos
          esquemas, como archivos SVG, están en <code>docs/esquemas/</code> del repositorio.
        </p>
      </section>
    </>
  );
}
