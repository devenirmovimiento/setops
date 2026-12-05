import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos } from "@/lib/cultivos";
import { flujoDeCultivos } from "@/lib/flujo";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { zonaHoraria } from "@/lib/zona-horaria";
import { ArrastrarFases } from "../componentes/arrastrar-fases";
import { Vacio } from "../componentes/compartidos";
import { FlujoReceta, TarjetaCultivoFlujo } from "../componentes/flujo-receta";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Flujo de fases" };

/**
 * El flujo de fases: cada receta dibujada como sus pasos, con los cultivos en curso
 * colocados en el paso en el que están (src/lib/flujo.ts). Un cultivo cambia de fase
 * arrastrándolo a otro paso, de su receta o de otra.
 */
export default function Flujo() {
  const { carriles, sinReceta } = flujoDeCultivos(ahoraSegundos(), zonaHoraria());
  const conCultivos = carriles.filter((c) => c.cultivos > 0);
  const sinCultivos = carriles.filter((c) => c.cultivos === 0);
  const hayCultivos = conCultivos.length > 0 || sinReceta.length > 0;

  return (
    <>
      <header className="cabecera-panel">
        <h1>Flujo de fases</h1>
        <p className="resumen-portada">
          Cada receta es un flujo: sus fases, en orden. Cada cultivo está en la fase que le toca; para cambiarlo de
          fase, arrástralo a otro paso (o usa «Pasar a la fase…» en su página, pestaña Fases).
        </p>
      </header>
      <ArrastrarFases />

      {!hayCultivos ? (
        <Vacio data-sin-cultivos>
          No hay ningún cultivo en marcha. <Link href={enlaceNuevoCultivo(undefined, true)}>Empezar un cultivo</Link>
        </Vacio>
      ) : null}

      {conCultivos.map((c) => (
        <section key={c.receta.id} className="carril-flujo" data-carril={c.receta.nombre}>
          <h2>{c.receta.nombre}</h2>
          {c.receta.descripcion ? <p className="ayuda-seccion">{c.receta.descripcion}</p> : null}
          {c.sinFase.length > 0 ? (
            <div className="sin-fase" data-sin-fase>
              <p className="meta">Todavía en ninguna fase de la receta (arrástralos a la que toque):</p>
              <ul className="cultivos-flujo">
                {c.sinFase.map((cultivo) => (
                  <TarjetaCultivoFlujo key={cultivo.id} cultivo={cultivo} recetaId={c.receta.id} indice={null} arrastrable />
                ))}
              </ul>
            </div>
          ) : null}
          <FlujoReceta recetaId={c.receta.id} nombre={c.receta.nombre} nodos={c.nodos} arrastrable />
        </section>
      ))}

      {sinReceta.length > 0 ? (
        <section className="carril-flujo" data-carril-sin-receta>
          <h2>Sin receta</h2>
          <p className="ayuda-seccion">
            Estos cultivos no siguen ninguna receta: sus fases se anotan a mano. Arrastra uno a un paso de una receta
            (abajo, en «Otras recetas», están todas) para que la siga desde ahí.
          </p>
          <ul className="cultivos-flujo">
            {sinReceta.map((cultivo) => (
              <TarjetaCultivoFlujo key={cultivo.id} cultivo={cultivo} recetaId={null} indice={null} arrastrable />
            ))}
          </ul>
        </section>
      ) : null}

      {sinCultivos.length > 0 ? (
        <details className="otras-recetas" open={!hayCultivos || conCultivos.length === 0}>
          <summary>Otras recetas ({sinCultivos.length})</summary>
          {sinCultivos.map((c) => (
            <section key={c.receta.id} className="carril-flujo" data-carril={c.receta.nombre}>
              <h3>{c.receta.nombre}</h3>
              <FlujoReceta recetaId={c.receta.id} nombre={c.receta.nombre} nodos={c.nodos} arrastrable />
            </section>
          ))}
          <p className="meta">
            Las recetas se crean y se editan en <Link href="/recetas">Recetas</Link>.
          </p>
        </details>
      ) : null}
    </>
  );
}
