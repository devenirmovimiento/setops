import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import Link from "@/app/componentes/enlace";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { COMO_SE_HACE, TERMINOS, URL_PROBLEMAS } from "@/lib/glosario";
import { primerosPasosDescartados } from "@/lib/primeros-pasos";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { cambiarPrimerosPasos } from "../../acciones-ayuda";
import { TablaAtajos } from "@/app/componentes/atajos-teclado";
import { Seccion } from "@/app/componentes/compartidos";
import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { AbrirPlegada } from "@/app/componentes/abrir-plegada";
import { cargarVista } from "@/lib/vista-activa";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Tecla } from "@/app/componentes/tecla";

// Lee si los primeros pasos están descartados en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "ayuda") };

/**
 * Ayuda y glosario (`/referencia/ayuda`): los términos de la web, de la misma fuente que la
 * ayuda en su sitio (src/lib/glosario.ts), cómo se hacen las tareas frecuentes y la guía de
 * problemas. Cada término tiene su ancla (`#vpd`), que es a donde lleva «Más en el glosario».
 * En el móvil, las secciones largas (glosario, cómo se hace, atajos y accesibilidad) salen
 * plegadas; un ancla a ellas o a algo de dentro las abre (`AbrirPlegada`).
 */
export default async function Ayuda() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const descartados = primerosPasosDescartados();
  const terminos = [...TERMINOS].sort((a, b) => a.termino.localeCompare(b.termino, "es"));
  const cabecera = ayudaDePagina({
    titulo: "Ayuda",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Qué significa cada término de la web y cómo se hacen las tareas de siempre. Junto a muchos términos hay un botón
        «?» que despliega aquí mismo su explicación breve.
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
        actual="ayuda"
        etiqueta="Subsecciones de Referencia"
      />
      <AbrirPlegada />

      <Seccion id="intro" titulo="Sobre la ayuda" tituloSoloLector ayuda={cabecera.ayuda}>
        <nav aria-label="En esta página">
          <p className="meta enlaces-tarjeta">
            <a href="#glosario">Glosario</a> <a href="#como-se-hace">Cómo se hace</a> <a href="#problemas">Si algo falla</a>{" "}
            <a href="#atajos">Atajos de teclado</a> <a href="#accesibilidad">Accesibilidad</a>{" "}
            <Link href="/referencia/empezar">Cómo empezar</Link> <Link href="/referencia/novedades">Novedades de esta versión</Link>
          </p>
        </nav>
      </Seccion>

      <SeccionPlegable id="glosario" titulo="Glosario" soloEstrecho>
        <Seccion id="glosario" data-glosario={terminos.length} titulo="Glosario">
          <dl className="glosario">
            {terminos.map((t) => (
              <div key={t.clave}>
                <dt id={t.clave} data-termino={t.clave}>
                  {t.termino}
                </dt>
                <dd>
                  <p>
                    <strong>{t.breve}</strong>
                  </p>
                  <p>{t.explicacion}</p>
                  <p className="meta">
                    Dónde sale:{" "}
                    {t.usos.map((u, i) => (
                      <span key={u.texto}>
                        {i > 0 ? " · " : ""}
                        <Link href={u.href}>{u.texto}</Link>
                      </span>
                    ))}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
        </Seccion>
      </SeccionPlegable>

      <SeccionPlegable id="como-se-hace" titulo="Cómo se hace" soloEstrecho>
        <Seccion id="como-se-hace" titulo="Cómo se hace">
          <ul className="como-se-hace">
            {COMO_SE_HACE.map((c) => (
              <li key={c.id} id={c.id} data-como={c.id}>
                <h3>{c.titulo}</h3>
                <ol>
                  {c.pasos.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ol>
                <p>
                  <Link href={c.enlace.href}>{c.enlace.texto}</Link>
                </p>
              </li>
            ))}
          </ul>
        </Seccion>
      </SeccionPlegable>

      <Seccion id="problemas" titulo="Si algo falla" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          La guía de problemas recoge los fallos conocidos con su causa y qué hacer: la estación que no aparece o sale
          desconectada, un sensor en fallo, los atomizadores que llegan a tiempo máximo, la actualización por WiFi que
          falla, los huecos en las gráficas…
        </p>}>
        <p>
          <BotonEnlace nativo href={URL_PROBLEMAS} variante="secundario" rel="noreferrer" target="_blank">
            Abrir la guía de problemas (docs/problemas.md)
          </BotonEnlace>
        </p>
      </Seccion>

      <SeccionPlegable id="atajos" titulo="Atajos de teclado" soloEstrecho>
        <Seccion id="atajos" titulo="Atajos de teclado" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Teclas sueltas, sin Ctrl ni Alt: no pisan las del navegador. Las de «Ir a» son dos, una detrás de otra:{" "}
            <Tecla>G</Tecla> y luego <Tecla>C</Tecla> lleva a Cultivos. No actúan mientras
            escribes en un campo ni con una ventana abierta, y <Tecla>?</Tecla> enseña esta misma lista en
            cualquier página. Se encienden y se apagan, en cada dispositivo, en <Link href="/sistema#atajos">Sistema</Link>.
          </p>}>
          <TablaAtajos />
        </Seccion>
      </SeccionPlegable>

      <SeccionPlegable id="accesibilidad" titulo="Accesibilidad" soloEstrecho>
        <Seccion id="accesibilidad" titulo="Accesibilidad" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            La web quiere poder usarse con el teclado, con un lector de pantalla, con el texto agrandado y en los dos temas.
            Esto es lo que se ha comprobado y lo que se sabe que falta.
          </p>}>
          <h3>Qué se comprueba, y con qué</h3>
          <ul>
            <li>
              Cada vez que se pasan las pruebas de extremo a extremo, una auditoría automática recorre las pantallas
              principales en los dos temas y en los dos modos con axe-core (las reglas de WCAG 2.2, niveles A y AA, y sus
              buenas prácticas) y con reglas propias: nombre de cada botón, enlace y campo; un título principal por página y
              títulos sin saltos; regiones; identificadores únicos y referencias que existen; tablas con cabeceras;
              imágenes con alternativa; idioma del documento. Un fallo grave hace fallar las pruebas.
            </li>
            <li>El contraste de los colores de los dos temas se mide con sus propios tests, sobre las variables.</li>
            <li>
              En un navegador de verdad: que el foco entra y vuelve en las ventanas (búsqueda, confirmación, atajos), que los
              atajos no actúan en los campos y que en el móvil todo lo que se toca mide al menos 44 px.
            </li>
            <li>
              A mano: el orden y la marca del foco, la alternativa con teclado de cada arrastre (botones o un desplegable a
              la vista), el resumen y la tabla de cada gráfica, que lo que cambia en vivo se anuncia sin mover el foco,
              el texto al 200 %, «reducir movimiento» y «más contraste».
            </li>
          </ul>
          <h3>Limitaciones conocidas</h3>
          <ul>
            <li>
              No se ha probado con un lector de pantalla real (NVDA, VoiceOver, TalkBack): las comprobaciones son de las
              reglas y de un navegador sin lector.
            </li>
            <li>
              La auditoría automática mira el HTML que manda el servidor, sin estilos: el contraste de cada pantalla y lo
              que solo pinta JavaScript quedan fuera, salvo las ventanas que se abren en el navegador de las pruebas.
            </li>
            <li>
              Las gráficas se leen por su resumen y su tabla; el cursor de lectura de los puntos se maneja con las flechas,
              pero un lector de pantalla no recorre el dibujo.
            </li>
            <li>La vista de pared (/pared) está pensada para mirarse de lejos, no para manejarse con el teclado.</li>
          </ul>
          <p className="meta">
            Si algo no se puede hacer con el teclado o no se entiende con un lector de pantalla, es un fallo: apúntalo en la{" "}
            <a href={URL_PROBLEMAS} rel="noreferrer" target="_blank">
              guía de problemas
            </a>
            .
          </p>
        </Seccion>
      </SeccionPlegable>

      <Seccion id="primeros-pasos-ayuda" titulo="Primeros pasos" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          {descartados
            ? "Has descartado la lista de primeros pasos del panel de inicio."
            : "El panel de inicio enseña la lista de primeros pasos mientras quede alguno por hacer."}
        </p>}>
        <p data-ayuda-empezar>
          Antes, para instalar la web y tener la primera caja en la red (o para añadir otra):{" "}
          <Link href="/referencia/empezar">Cómo empezar</Link>.
        </p>
        {descartados ? (
          <form action={cambiarPrimerosPasos}>
            <Boton type="submit" name="pasos" value="ensenar" variante="secundario">
              Volver a enseñar los primeros pasos
            </Boton>
          </form>
        ) : null}
      </Seccion>
    </>
  );
}
