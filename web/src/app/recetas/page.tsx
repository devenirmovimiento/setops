import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { listarPerfiles } from "@/lib/perfiles";
import {
  DIAS_FASE,
  MAXIMO_FASES,
  RECETAS_PREDEFINIDAS,
  anclaReceta,
  idPropio,
  listarRecetasPropias,
  type Receta,
} from "@/lib/recetas";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { BotonConfirmar } from "../componentes/boton-confirmar";
import { FormularioReceta } from "../componentes/formulario-receta";
import { SubnavegacionCultivos } from "../componentes/subnavegacion-cultivos";
import { borrar } from "./acciones";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Recetas de cultivo" };

function Fases({ receta, perfiles }: { receta: Receta; perfiles: Map<string, string> }) {
  return (
    <ol className="fases-receta">
      {receta.fases.map((f, i) => (
        <li key={i}>
          <strong>{f.nombre}</strong>
          {f.dias === null ? ", hasta el cierre" : `, ${f.dias} ${f.dias === 1 ? "día" : "días"}`} ·{" "}
          {perfiles.get(f.perfil) ?? <span className="error">perfil borrado: corrige la fase</span>}
        </li>
      ))}
    </ol>
  );
}

/** Recetas de cultivo: las predefinidas y las propias, con su alta, edición y borrado. */
export default function Recetas() {
  const perfiles = listarPerfiles().map((p) => ({ id: p.id, nombre: p.nombre }));
  const nombres = new Map(perfiles.map((p) => [p.id, p.nombre]));
  const propias = listarRecetasPropias();
  const comunes = { perfiles, filas: MAXIMO_FASES, diasMin: DIAS_FASE.min, diasMax: DIAS_FASE.max };

  return (
    <>
      <SubnavegacionCultivos actual="recetas" />

      <section>
        <h1>Recetas de cultivo</h1>
        <p className="ayuda-seccion">
          Una receta es una lista ordenada de fases, cada una con un perfil de consignas y una duración. Al{" "}
          <Link href={enlaceNuevoCultivo()}>empezar un cultivo</Link> con una receta, la web deja programado el cambio de
          perfil de cada fase: la primera se aplica al momento y las siguientes a las 09:00 del día que les toca. Los
          perfiles no tocan los tiempos máximos de la caja, y cerrar el cultivo cancela lo que quede pendiente.
        </p>
        <h2>Predefinidas</h2>
        <ul className="cultivos recetas">
          {RECETAS_PREDEFINIDAS.map((r) => (
            <li key={r.id} id={anclaReceta(r.id)} className="tarjeta" data-receta={r.nombre}>
              <h3>{r.nombre}</h3>
              <p className="meta">{r.descripcion}</p>
              <Fases receta={r} perfiles={nombres} />
            </li>
          ))}
        </ul>
      </section>

      <section id="propias">
        <h2>Propias</h2>
        {propias.length === 0 ? (
          <p className="vacio">Todavía no hay ninguna.</p>
        ) : (
          <ul className="cultivos recetas">
            {propias.map((r) => {
              const id = idPropio(r.id)!;
              return (
                <li key={r.id} id={anclaReceta(r.id)} className="tarjeta" data-receta={r.nombre}>
                  <h3>{r.nombre}</h3>
                  {r.descripcion ? <p className="meta">{r.descripcion}</p> : null}
                  <Fases receta={r} perfiles={nombres} />
                  <details className="editar-cultivo">
                    <summary>Editar</summary>
                    <FormularioReceta
                      id={id}
                      valores={{
                        nombre: r.nombre,
                        descripcion: r.descripcion,
                        fases: r.fases.map((f) => ({
                          nombre: f.nombre,
                          perfil: f.perfil,
                          dias: f.dias === null ? "" : String(f.dias),
                        })),
                      }}
                      {...comunes}
                    />
                  </details>
                  <BotonConfirmar
                    accion={borrar}
                    campos={{ id }}
                    objeto={`la receta «${r.nombre}»`}
                    aviso="Se borra la receta con sus fases. Los cultivos que ya se empezaron con ella no cambian. No se puede deshacer."
                  />
                </li>
              );
            })}
          </ul>
        )}
        <p className="ayuda-seccion">
          Editar o borrar una receta no cambia los cultivos que ya se empezaron con ella: sus cambios de fase están en
          la página de cada cultivo.
        </p>
      </section>

      <section id="nueva">
        <h2>Nueva receta</h2>
        <FormularioReceta valores={{ nombre: "", descripcion: "", fases: [] }} {...comunes} />
      </section>
    </>
  );
}
