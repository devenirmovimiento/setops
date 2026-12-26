// La ficha de una especie, de serie (src/lib/especies.ts) o propia, en «Especies y recetas»: su
// aviso de valores de partida, los días y rangos de cada fase, sus perfiles y las notas
// de cultivo. Sus recetas van debajo, en la misma sección (page.tsx). Antes era la página
// /especies, que ahora lleva aquí.

import type { ReactNode } from "react";
import { TEMPERATURA_HABITACION_FRESCA_C, fasesFrescas, textoRango, type Especie, type Rango } from "@/lib/especies";
import type { Perfil } from "@/lib/perfiles";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { IlustracionEspecie } from "@/app/componentes/ilustracion";
import { Plegable } from "@/app/componentes/plegable";

const celda = (r: Rango | null) => (r ? textoRango(r) : "—");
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

/** «incubación», «primordios y fructificación», «a, b y c». */
function listaDeFases(fases: { nombre: string }[]): string {
  const nombres = fases.map((f) => f.nombre.toLowerCase());
  return nombres.length <= 1 ? nombres.join("") : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`;
}

export function FichaEspecie({ especie, perfiles, children }: { especie: Especie; perfiles: Perfil[]; children?: ReactNode }) {
  const { notas } = especie;
  const frias = fasesFrescas(especie);
  const conHumedad = especie.fases.some((f) => f.humedad !== null);
  const conPerfil = especie.fases.filter((f) => f.perfil !== null);
  return (
    <Tarjeta className="ficha-de-especie" data-ficha-especie={especie.clave}>
      <div className="con-ilustracion">
        <IlustracionEspecie especie={especie.nombre} />
        <p className="meta">
          {especie.cientifico ? <i>{especie.cientifico}</i> : "Sin nombre científico"}
          {notas.dificultad ? <> · dificultad {notas.dificultad}</> : null}
        </p>
      </div>
      <Aviso tono="info" como="p" className="aviso-valores">
        Valores de partida a ajustar: revísalos con tu cepa y tu caja.
      </Aviso>
      {frias.length > 0 ? (
        <Aviso tono="aviso" como="p" className="aviso-valores">
          <strong>Solo en una habitación fresca.</strong> Pide menos de {TEMPERATURA_HABITACION_FRESCA_C} °C en{" "}
          {listaDeFases(frias)}, y la caja calienta pero no enfría.
        </Aviso>
      ) : null}
      {especie.fases.length > 0 ? (
        <table className="tabla-especie">
          <caption>{conHumedad ? "Días, temperaturas y humedad orientativos" : "Días y temperaturas orientativos"}</caption>
          <thead>
            <tr>
              <th scope="col">Fase</th>
              <th scope="col">Días</th>
              <th scope="col">°C</th>
              {conHumedad ? <th scope="col">% HR</th> : null}
            </tr>
          </thead>
          <tbody>
            {especie.fases.map((f, i) => (
              <tr key={i}>
                <th scope="row">{f.nombre}</th>
                <td>{celda(f.dias)}</td>
                <td>{celda(f.temperatura)}</td>
                {conHumedad ? <td>{celda(f.humedad)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="meta">Todavía no tiene fases: añádelas en «Editar la especie».</p>
      )}
      {conPerfil.length > 0 ? (
        <dl className="ficha-especie pila">
          {conPerfil.map((f, i) => {
            const p = perfiles.find((x) => x.id === f.perfil);
            return (
              <div key={i}>
                <dt>Perfil de {f.nombre.toLowerCase()}</dt>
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
      ) : null}
      {notas.co2Alto || notas.luz || notas.otras ? (
        <Plegable forma="titulo" resumen="Notas de cultivo: CO₂ alto, luz y más" data-notas-especie={especie.clave}>
          <dl className="ficha-especie pila">
            {notas.co2Alto ? (
              <div>
                <dt>Con CO₂ alto</dt>
                <dd>{notas.co2Alto}</dd>
              </div>
            ) : null}
            {notas.luz ? (
              <div>
                <dt>Luz</dt>
                <dd>{notas.luz}</dd>
              </div>
            ) : null}
            {notas.otras ? (
              <div>
                <dt>Además</dt>
                <dd>{notas.otras}</dd>
              </div>
            ) : null}
          </dl>
        </Plegable>
      ) : null}
      {children}
    </Tarjeta>
  );
}
