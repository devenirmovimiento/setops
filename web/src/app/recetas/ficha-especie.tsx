// La ficha de una especie del catálogo (src/lib/especies.ts) en «Especies y recetas»: su
// aviso de valores de partida, los días y temperaturas de cada fase, sus perfiles y las notas
// de cultivo. Sus recetas van debajo, en la misma sección (page.tsx). Antes era la página
// /especies, que ahora lleva aquí.

import { TEMPERATURA_HABITACION_FRESCA_C, necesitaHabitacionFresca, textoRango, type Especie } from "@/lib/especies";
import { PERFILES_PREDEFINIDOS, type Perfil } from "@/lib/perfiles";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { IlustracionEspecie } from "@/app/componentes/ilustracion";
import { Plegable } from "@/app/componentes/plegable";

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

export function FichaEspecie({ especie }: { especie: Especie }) {
  const perfil = (id: string) => PERFILES_PREDEFINIDOS.find((p) => p.id === id);
  const frias = FASES.filter((f) => especie.temperatura[f.clave].min < TEMPERATURA_HABITACION_FRESCA_C);
  return (
    <Tarjeta className="ficha-de-especie" data-ficha-especie={especie.clave}>
      <div className="con-ilustracion">
        <IlustracionEspecie especie={especie.nombre} />
        <p className="meta">
          <i>{especie.cientifico}</i> · dificultad {especie.notas.dificultad}
        </p>
      </div>
      <Aviso tono="info" como="p" className="aviso-valores">
        Valores de partida a ajustar: revísalos con tu cepa y tu caja.
      </Aviso>
      {necesitaHabitacionFresca(especie) ? (
        <Aviso tono="aviso" como="p" className="aviso-valores">
          <strong>Solo en una habitación fresca.</strong> Pide menos de {TEMPERATURA_HABITACION_FRESCA_C} °C en{" "}
          {frias.map((f) => f.texto.toLowerCase()).join(" y ")}, y la caja calienta pero no enfría.
        </Aviso>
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
      <dl className="ficha-especie pila">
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
      </dl>
      <Plegable forma="titulo" resumen="Notas de cultivo: CO₂ alto, luz y más" data-notas-especie={especie.clave}>
        <dl className="ficha-especie pila">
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
      </Plegable>
    </Tarjeta>
  );
}
