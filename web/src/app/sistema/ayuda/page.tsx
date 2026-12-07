import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { Migas } from "@/app/componentes/migas";
import { COMO_SE_HACE, TERMINOS, URL_PROBLEMAS } from "@/lib/glosario";
import { primerosPasosDescartados } from "@/lib/primeros-pasos";
import { cambiarPrimerosPasos } from "../../acciones-ayuda";

// Lee si los primeros pasos están descartados en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Ayuda" };

/**
 * Ayuda y glosario (`/sistema/ayuda`): los términos de la web, de la misma fuente que la
 * ayuda en su sitio (src/lib/glosario.ts), cómo se hacen las tareas frecuentes y la guía de
 * problemas. Cada término tiene su ancla (`#vpd`), que es a donde lleva «Más en el glosario».
 */
export default function Ayuda() {
  const descartados = primerosPasosDescartados();
  const terminos = [...TERMINOS].sort((a, b) => a.termino.localeCompare(b.termino, "es"));
  return (
    <>
      <Migas niveles={[{ texto: "Sistema", href: "/sistema" }, { texto: "Ayuda" }]} />

      <section>
        <h1>Ayuda</h1>
        <p className="ayuda-seccion">
          Qué significa cada término de la web y cómo se hacen las tareas de siempre. Junto a muchos términos hay un botón
          «?» que despliega aquí mismo su explicación breve.
        </p>
        <nav aria-label="En esta página">
          <p className="meta enlaces-tarjeta">
            <a href="#glosario">Glosario</a> <a href="#como-se-hace">Cómo se hace</a> <a href="#problemas">Si algo falla</a>{" "}
            <Link href="/sistema/novedades">Novedades de esta versión</Link>
          </p>
        </nav>
      </section>

      <section id="glosario" data-glosario={terminos.length}>
        <h2>Glosario</h2>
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
      </section>

      <section id="como-se-hace">
        <h2>Cómo se hace</h2>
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
      </section>

      <section id="problemas">
        <h2>Si algo falla</h2>
        <p className="ayuda-seccion">
          La guía de problemas recoge los fallos conocidos con su causa y qué hacer: la estación que no aparece o sale
          desconectada, un sensor en fallo, los atomizadores que llegan a tiempo máximo, la actualización por WiFi que
          falla, los huecos en las gráficas…
        </p>
        <p>
          <a href={URL_PROBLEMAS} className="boton secundario" rel="noreferrer" target="_blank">
            Abrir la guía de problemas (docs/problemas.md)
          </a>
        </p>
      </section>

      <section id="primeros-pasos-ayuda">
        <h2>Primeros pasos</h2>
        <p className="ayuda-seccion">
          {descartados
            ? "Has descartado la lista de primeros pasos del panel de inicio."
            : "El panel de inicio enseña la lista de primeros pasos mientras quede alguno por hacer."}
        </p>
        {descartados ? (
          <form action={cambiarPrimerosPasos}>
            <button type="submit" name="pasos" value="ensenar" className="secundario">
              Volver a enseñar los primeros pasos
            </button>
          </form>
        ) : null}
      </section>
    </>
  );
}
