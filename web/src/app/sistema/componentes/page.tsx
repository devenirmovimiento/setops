import type { Metadata } from "next";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Vacio } from "@/app/componentes/compartidos";
import { PanelDerecho, panelPedido } from "@/app/componentes/panel-derecho";
import Link from "@/app/componentes/enlace";
import { cargarVista } from "@/lib/vista-activa";
import { SECCIONES_CATALOGO } from "./secciones";
import { PIEZAS } from "./piezas";
import { RUTA_CATALOGO } from "./datos";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "componentes") };

type Parametros = Record<string, string | string[] | undefined>;

/** El panel derecho de ejemplo, abierto con `?panel=ejemplo` en la página en la que se pide. */
export function PanelEjemplo({ ruta, parametros }: { ruta: string; parametros: Parametros }) {
  if (panelPedido(parametros) !== "ejemplo") return null;
  return (
    <PanelDerecho id="ejemplo" titulo="Panel de ejemplo" subtitulo="Lo que se hace sin salir de la pantalla" ruta={ruta} parametros={parametros}>
      <section>
        <p className="ayuda-seccion" data-ayuda-seccion>
          Aquí va el contenido: un formulario, casi siempre. Se cierra con «Cerrar», con Escape o pulsando fuera, y su
          ancho se cambia arrastrando el borde izquierdo.
        </p>
        <Vacio>El panel de ejemplo no tiene nada que guardar.</Vacio>
      </section>
    </PanelDerecho>
  );
}

/**
 * Catálogo de componentes: cada pieza compartida de la interfaz con sus variantes, con datos
 * de ejemplo fijos. Es la referencia al hacer una pantalla nueva; lo que se añada y sea
 * reutilizable se enseña aquí (web/README.md, «Estilos»). Cada sección vive en su archivo de
 * `piezas/` y se ve también sola en `/sistema/componentes/<id>` (`[seccion]/page.tsx`).
 */
export default async function Catalogo({ searchParams }: { searchParams: Promise<Parametros> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="componentes"
        etiqueta="Subsecciones de Sistema"
      />

      <section>
        <p className="ayuda-seccion" data-ayuda-seccion>
          Las piezas que se repiten en la web, con sus variantes y con datos de ejemplo. Para quien toca el código:
          antes de escribir algo nuevo, mira si ya está aquí; y lo nuevo que sirva en más de una pantalla, añádelo.
          Nada de lo que se pulsa en esta página cambia ningún dato. Cada sección se puede abrir también sola, por
          ejemplo <Link href={`${RUTA_CATALOGO}/fundamentos`}>{`${RUTA_CATALOGO}/fundamentos`}</Link>. Las tres
          direcciones visuales que se están probando, con las pantallas de muestra, están en{" "}
          <Link href={`${RUTA_CATALOGO}/direcciones`}>Direcciones visuales</Link>.
        </p>
        <nav aria-label="Componentes del catálogo">
          <ul className="indice-catalogo">
            {SECCIONES_CATALOGO.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.titulo}</a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      {SECCIONES_CATALOGO.map((s) => {
        const Componente = PIEZAS[s.id];
        return <Componente key={s.id} ruta={RUTA_CATALOGO} parametros={parametros} />;
      })}

      <PanelEjemplo ruta={RUTA_CATALOGO} parametros={parametros} />
    </>
  );
}
