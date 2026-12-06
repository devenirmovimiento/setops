import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { listarPerfiles } from "@/lib/perfiles";
import {
  DIAS_FASE,
  MAXIMO_FASES,
  MAXIMO_TAREAS_FASE,
  RECETAS_PREDEFINIDAS,
  anclaReceta,
  esLineal,
  hastaCuando,
  idPropio,
  salidasDe,
  textoCondicion,
  listarRecetasPropias,
  type PlantillaTarea,
  type Receta,
} from "@/lib/recetas";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { TIPOS_TAREA } from "@/lib/tareas-formato";
import { BotonConfirmar } from "../componentes/boton-confirmar";
import { FormularioReceta } from "../componentes/formulario-receta";
import { SubnavegacionCultivos } from "../componentes/subnavegacion-cultivos";
import { borrar } from "./acciones";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Recetas de cultivo" };

/** «día 3 · cultivo», «al entrar, cada 7 días · cultivo». */
function textoPlantilla(t: PlantillaTarea): string {
  const cuando = t.dia === 0 ? "al entrar" : `día ${t.dia}`;
  const repite = t.repetir_dias === null ? "" : `, cada ${t.repetir_dias === 1 ? "día" : `${t.repetir_dias} días`}`;
  return `${cuando}${repite} · ${TIPOS_TAREA[t.tipo].toLowerCase()}`;
}

function Fases({ receta, perfiles }: { receta: Receta; perfiles: Map<string, string> }) {
  // Con ramas, cada fase dice sus salidas en lista (el dibujo del grafo llega con el editor).
  const lineal = esLineal(receta);
  return (
    <ol className="fases-receta">
      {receta.fases.map((f, i) => (
        <li key={i}>
          <strong>{f.nombre}</strong>
          {f.dias === null ? `, ${hastaCuando(receta, i)}` : `, ${f.dias} ${f.dias === 1 ? "día" : "días"}`} ·{" "}
          {perfiles.get(f.perfil) ?? <span className="error">perfil borrado: corrige la fase</span>}
          {!lineal && salidasDe(receta, i).length > 0 ? (
            <ul className="salidas-receta" aria-label={`Salidas de «${f.nombre}»`}>
              {salidasDe(receta, i).map((t, j) => (
                <li key={j} data-salida={receta.fases[t.a].nombre}>
                  {t.a <= i ? "Vuelve a" : "Pasa a"} «{receta.fases[t.a].nombre}» {textoCondicion(t, receta.fases)}
                  {t.nombre ? <span className="meta"> ({t.nombre})</span> : null}
                  {t.max_vueltas !== null ? (
                    <span className="meta">
                      {" "}
                      · hasta {t.max_vueltas} {t.max_vueltas === 1 ? "vez" : "veces"}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {f.tareas && f.tareas.length > 0 ? (
            <ul className="tareas-de-fase" aria-label={`Tareas al entrar en «${f.nombre}»`}>
              {f.tareas.map((t, j) => (
                <li key={j} data-plantilla={t.titulo}>
                  {t.titulo} <span className="meta">({textoPlantilla(t)})</span>
                </li>
              ))}
            </ul>
          ) : null}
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
  const comunes = { perfiles, filas: MAXIMO_FASES, diasMin: DIAS_FASE.min, diasMax: DIAS_FASE.max, filasTareas: MAXIMO_TAREAS_FASE };

  return (
    <>
      <SubnavegacionCultivos actual="recetas" />

      <section>
        <h1>Recetas de cultivo</h1>
        <p className="ayuda-seccion">
          Una receta es una serie de fases, cada una con un perfil de consignas y una duración. De una fase se pasa a la
          siguiente al cumplir sus días, o, en las recetas con ramas, al anotar un hito (una cosecha) o a mano, y se
          puede volver a una anterior para otra oleada. Al{" "}
          <Link href={enlaceNuevoCultivo()}>empezar un cultivo</Link> con una receta, la web deja programado el cambio de
          perfil de cada fase: la primera se aplica al momento y las siguientes a las 09:00 del día que les toca (lo que
          espera a un hito o a alguien, cuando ocurre). Los
          perfiles no tocan los tiempos máximos de la caja, y cerrar el cultivo cancela lo que quede pendiente. Cada fase
          puede llevar además sus tareas (revisar, abrir la bolsa…), que se crean solas en el cultivo al entrar en ella;
          si sale de la fase, las que aún no tocaban van a la papelera.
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
                          tareas: (f.tareas ?? []).map((t) => ({
                            titulo: t.titulo,
                            tipo: t.tipo,
                            dia: String(t.dia),
                            repetir: t.repetir_dias === null ? "" : String(t.repetir_dias),
                          })),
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
