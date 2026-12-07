import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import {
  ESPECIES,
  TEMPERATURA_HABITACION_FRESCA_C,
  necesitaHabitacionFresca,
  textoRango,
  type Especie,
} from "@/lib/especies";
import { PERFILES_PREDEFINIDOS, type Perfil } from "@/lib/perfiles";
import { RECETAS_PREDEFINIDAS, resumenReceta } from "@/lib/recetas";
import { enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { SUBSECCIONES_CULTIVOS } from "@/lib/secciones-web";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";

export const metadata: Metadata = { title: "Especies" };

const FASES = [
  { clave: "incubacion", texto: "Incubación" },
  { clave: "primordios", texto: "Primordios" },
  { clave: "fructificacion", texto: "Fructificación" },
] as const;

const coma = (n: number) => String(n).replace(".", ",");

/** «HR 90 % ± 4 · CO₂ hasta 900 ppm · 22 °C ± 1,5 · aire 60 s cada 15 min». */
function resumenConsignas(p: Perfil): string {
  const c = p.consignas;
  const cada = c.renovacion.periodo_s % 60 === 0 ? `${c.renovacion.periodo_s / 60} min` : `${c.renovacion.periodo_s} s`;
  return [
    `HR ${coma(c.humedad.objetivo_pct)} % ± ${coma(c.humedad.banda_pct)}`,
    `CO₂ hasta ${c.co2.maximo_ppm} ppm`,
    `${coma(c.temperatura.objetivo_c)} °C ± ${coma(c.temperatura.banda_c)}`,
    `aire ${c.renovacion.duracion_s} s cada ${cada}`,
  ].join(" · ");
}

function Ficha({ especie }: { especie: Especie }) {
  const perfil = (id: string) => PERFILES_PREDEFINIDOS.find((p) => p.id === id);
  const receta = RECETAS_PREDEFINIDAS.find((r) => r.id === especie.receta);
  const frias = FASES.filter((f) => especie.temperatura[f.clave].min < TEMPERATURA_HABITACION_FRESCA_C);
  return (
    <li className="tarjeta" id={especie.clave} data-especie={especie.nombre}>
      <h2>{especie.nombre}</h2>
      <p className="meta">
        <i>{especie.cientifico}</i> · dificultad {especie.notas.dificultad}
      </p>
      <p className="aviso-valores">Valores de partida a ajustar: revísalos con tu cepa y tu caja.</p>
      {necesitaHabitacionFresca(especie) ? (
        <p className="aviso-fresca">
          <strong>Solo en una habitación fresca.</strong> Pide menos de {TEMPERATURA_HABITACION_FRESCA_C} °C en{" "}
          {frias.map((f) => f.texto.toLowerCase()).join(" y ")}, y la caja calienta pero no enfría.
        </p>
      ) : null}
      <table className="tabla-especie">
        <caption>Días y temperaturas orientativos</caption>
        <thead>
          <tr>
            <th scope="col">Fase</th>
            <th scope="col">Días</th>
            <th scope="col">°C</th>
          </tr>
        </thead>
        <tbody>
          {FASES.map((f) => (
            <tr key={f.clave}>
              <th scope="row">{f.texto}</th>
              <td>{textoRango(especie.dias[f.clave])}</td>
              <td>{textoRango(especie.temperatura[f.clave])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ficha-especie">
        {(["incubacion", "fructificacion"] as const).map((fase) => {
          const p = perfil(especie.perfiles[fase]);
          return (
            <div key={fase}>
              <dt>Perfil de {fase === "incubacion" ? "incubación" : "fructificación"}</dt>
              <dd>
                {p ? (
                  <>
                    {p.nombre}
                    <br />
                    <span className="meta">{resumenConsignas(p)}</span>
                  </>
                ) : (
                  <span className="error">perfil que no existe</span>
                )}
              </dd>
            </div>
          );
        })}
        <div>
          <dt>Receta de partida</dt>
          <dd>
            {receta ? (
              <>
                <Link href="/recetas">{receta.nombre}</Link>: {resumenReceta(receta)}
              </>
            ) : (
              <span className="error">receta que no existe</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Con CO₂ alto</dt>
          <dd>{especie.notas.co2Alto}</dd>
        </div>
        <div>
          <dt>Luz</dt>
          <dd>{especie.notas.luz}</dd>
        </div>
        {especie.notas.otras ? (
          <div>
            <dt>Además</dt>
            <dd>{especie.notas.otras}</dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}

/** Catálogo de especies (src/lib/especies.ts): una ficha por especie con sus perfiles y su receta. */
export default function Especies() {
  return (
    <>
      <CabeceraSeccion titulo="Especies" pestanas={SUBSECCIONES_CULTIVOS} actual="especies" etiqueta="Subsecciones de Cultivos" />

      <section>
        <p className="ayuda-seccion">
          Ficha de cada especie con sus perfiles de incubación y de fructificación, su{" "}
          <Link href="/recetas">receta</Link> de partida, los días y temperaturas orientativos de cada fase y cómo se
          nota que algo no va. Al <Link href={enlaceNuevoCultivo()}>empezar un cultivo</Link>, el campo «Especie» las
          sugiere y propone su receta, pero admite cualquier otra.
        </p>
        <p className="aviso-valores">
          <strong>Valores de partida a ajustar.</strong> Salen de la bibliografía (Stamets, <i>Growing Gourmet and
          Medicinal Mushrooms</i>, y guías de productores) y cada cepa, sustrato y caja piden los suyos: revísalos antes
          de fiarte de ellos y guarda tus ajustes en un perfil o una receta propios. Las cajas calientan pero no enfrían:
          lo que pida menos de {TEMPERATURA_HABITACION_FRESCA_C} °C solo se consigue en una habitación fresca. No hay
          cifras de rendimiento: dependen demasiado de la cepa y del sustrato.
        </p>
        <nav aria-label="Índice de especies" className="indice-especies">
          <ul>
            {ESPECIES.map((e) => (
              <li key={e.clave}>
                <a href={`#${e.clave}`}>{e.nombre}</a>
              </li>
            ))}
          </ul>
        </nav>
        <ul className="cultivos especies">
          {ESPECIES.map((e) => (
            <Ficha key={e.clave} especie={e} />
          ))}
        </ul>
      </section>
    </>
  );
}
