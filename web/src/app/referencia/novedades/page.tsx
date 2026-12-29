import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import Link from "@/app/componentes/enlace";
import { NoDisponible, Seccion } from "@/app/componentes/compartidos";
import { EnLinea } from "@/app/componentes/en-linea";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { VERSION_WEB, leerNovedades, marcarNovedadesVistas } from "@/lib/novedades";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";
import { formatearDia } from "@/lib/fechas";
import { Bloque, claveBloque } from "@/app/componentes/bloque";
import { Plegable } from "@/app/componentes/plegable";

/**
 * Cuántos cambios de la versión más nueva se ven sin desplegar nada; los demás, tras «Ver N
 * cambios más». Las versiones anteriores salen plegadas enteras. Así la página no pasa de unas
 * pocas pantallas en el móvil, por larga que sea la lista (tests/e2e/movil.e2e.ts).
 */
const CAMBIOS_A_LA_VISTA = 5;

function textoCambios(n: number, mas: boolean): string {
  return `Ver ${n === 1 ? "1 cambio" : `${n} cambios`}${mas ? " más" : ""}`;
}

// Lee el CHANGELOG (una vez por proceso) y apunta las novedades como vistas en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "novedades") };

/**
 * Novedades (`/referencia/novedades`): las últimas entradas de CHANGELOG.md de la web instalada
 * (src/lib/novedades.ts). Abrirla da por vistas las novedades: quita el aviso de arriba. Plegadas
 * por versión: de la más nueva se ven sus primeros cambios y de las demás, su título.
 */
export default async function Novedades() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const novedades = leerNovedades();
  marcarNovedadesVistas(novedades.huella);
  const cabecera = ayudaDePagina({
    titulo: "Novedades",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Lo que ha cambiado en la web en las últimas versiones, de lo más nuevo a lo más antiguo. Esta es la versión{" "}
        <strong data-version-web>{VERSION_WEB}</strong>. Lo del firmware de las estaciones va aparte, en su «Firmware».
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        ancho="lectura"
        titulo={TITULO_REFERENCIA}
        pestanas={SUBSECCIONES_REFERENCIA}
        actual="novedades"
        etiqueta="Subsecciones de Referencia"
      />
      <Seccion id="intro" titulo="Sobre las novedades" tituloSoloLector ayuda={cabecera.ayuda} />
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
        novedades.entradas.map((e, n) => (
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
          >
            {e.version === null ? (
              <p className="meta">Cambios que ya trae esta instalación y saldrán en la próxima versión publicada.</p>
            ) : null}
            {n === 0 ? (
              <>
                <ListaCambios cambios={e.cambios.slice(0, CAMBIOS_A_LA_VISTA)} />
                {e.cambios.length > CAMBIOS_A_LA_VISTA ? (
                  <Plegable resumen={textoCambios(e.cambios.length - CAMBIOS_A_LA_VISTA, true)} data-mas-cambios>
                    <ListaCambios cambios={e.cambios.slice(CAMBIOS_A_LA_VISTA)} />
                  </Plegable>
                ) : null}
              </>
            ) : (
              <Plegable resumen={textoCambios(e.cambios.length, false)} data-mas-cambios>
                <ListaCambios cambios={e.cambios} />
              </Plegable>
            )}
          </Bloque>
        ))
      )}
      <p className="meta">
        La ayuda y el glosario de la web están en <Link href="/referencia/ayuda">Ayuda</Link>.
      </p>
    </>
  );
}

function ListaCambios({ cambios }: { cambios: string[] }) {
  return (
    <ul>
      {cambios.map((c, i) => (
        <li key={i}>
          <EnLinea texto={c} />
        </li>
      ))}
    </ul>
  );
}
