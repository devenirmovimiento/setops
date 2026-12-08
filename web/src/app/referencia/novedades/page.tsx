import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { NoDisponible, Seccion } from "@/app/componentes/compartidos";
import { EnLinea } from "@/app/componentes/en-linea";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { VERSION_WEB, leerNovedades, marcarNovedadesVistas } from "@/lib/novedades";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import { formatearDia } from "@/lib/fechas";
import { Bloque, claveBloque } from "@/app/componentes/bloque";

// Lee el CHANGELOG (una vez por proceso) y apunta las novedades como vistas en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "novedades") };

/**
 * Novedades (`/referencia/novedades`): las últimas entradas de CHANGELOG.md de la web instalada
 * (src/lib/novedades.ts). Abrirla da por vistas las novedades: quita el aviso de arriba.
 */
export default async function Novedades() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const novedades = leerNovedades();
  marcarNovedadesVistas(novedades.huella);
  return (
    <>
      <CabeceraSeccion
        ancho="lectura"
        titulo={TITULO_REFERENCIA}
        pestanas={SUBSECCIONES_REFERENCIA}
        actual="novedades"
        etiqueta="Subsecciones de Referencia"
      />
      <Seccion id="intro" titulo="Sobre las novedades" tituloSoloLector ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          Lo que ha cambiado en la web en las últimas versiones, de lo más nuevo a lo más antiguo. Esta es la versión{" "}
          <strong data-version-web>{VERSION_WEB}</strong>. Lo del firmware de las estaciones va aparte, en su «Firmware».
        </p>} />
      {novedades.huella === null ? (
        <NoDisponible data-sin-changelog>
          Esta instalación no trae la lista de cambios (CHANGELOG.md): la web la busca en su carpeta, en la de arriba o
          donde diga <code>SETOPS_CHANGELOG</code>. Las imágenes que publica <code>scripts/publicar.sh</code> la llevan.
          Mientras, está en el repositorio.
        </NoDisponible>
      ) : novedades.entradas.length === 0 ? (
        <NoDisponible data-sin-changelog>
          La lista de cambios no tiene ninguna entrada de la web hasta la versión {VERSION_WEB}.
        </NoDisponible>
      ) : (
        novedades.entradas.map((e) => (
          <Bloque
            key={e.version ?? "sin-publicar"}
            clave={claveBloque("version", e.version ?? "sin-publicar")}
            titulo={
              <>
                {e.version ? `Versión ${e.version}` : "Aún sin versión"}
                {e.nota ? (
                  <span className="meta">
                    {" "}
                    ·{" "}
                    {/^\d{4}-\d{2}-\d{2}$/.test(e.nota) ? <time dateTime={e.nota}>{formatearDia(e.nota, "fecha")}</time> : e.nota}
                  </span>
                ) : null}
              </>
            }
            data-novedades={e.version ?? "sin-publicar"}
            className="novedades-version"
          >
            {e.version === null ? (
              <p className="meta">Cambios que ya trae esta instalación y saldrán en la próxima versión publicada.</p>
            ) : null}
            <ul>
              {e.cambios.map((c, i) => (
                <li key={i}>
                  <EnLinea texto={c} />
                </li>
              ))}
            </ul>
          </Bloque>
        ))
      )}
      <p className="meta">
        La ayuda y el glosario de la web están en <Link href="/referencia/ayuda">Ayuda</Link>.
      </p>
    </>
  );
}
