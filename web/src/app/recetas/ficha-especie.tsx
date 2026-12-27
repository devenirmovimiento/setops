// La ficha de una especie, de serie (src/lib/especies.ts) o propia, en «Especies y recetas»: su
// aviso de valores de partida, los días y rangos de cada fase, sus perfiles y las notas
// de cultivo. Sus recetas van debajo, en la misma sección (page.tsx). Antes era la página
// /especies, que ahora lleva aquí.

import type { ReactNode } from "react";
import { TEMPERATURA_HABITACION_FRESCA_C, fasesFrescas, textoRango, type Especie, type Rango } from "@/lib/especies";
import { extrasDePerfil } from "@/lib/umbral-riego";
import type { Perfil } from "@/lib/perfiles";
import { textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import { Aviso } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { IlustracionEspecie } from "@/app/componentes/ilustracion";
import { Plegable } from "@/app/componentes/plegable";

const celda = (r: Rango | null) => (r ? textoRango(r) : "—");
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
          {especie.cientifico ? <i>{especie.cientifico}</i> : especie.propia ? "Sin nombre científico" : "Varias especies"}
          {notas.dificultad ? <> · dificultad {notas.dificultad}</> : null}
        </p>
      </div>
      <Aviso tono="info" como="p" className="aviso-valores">
        Valores de partida a ajustar: revísalos con tu {especie.tipo === "seta" ? "cepa" : "variedad"} y tu caja.
      </Aviso>
      {frias.length > 0 ? (
        <Aviso tono="aviso" como="p" className="aviso-valores">
          <strong>Solo en una habitación fresca o con un aparato de frío.</strong> Pide menos de {TEMPERATURA_HABITACION_FRESCA_C} °C en{" "}
          {listaDeFases(frias)}, y la caja, por sí sola, calienta pero no enfría.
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
                <dt>{especie.tipo === "seta" ? `Perfil de ${f.nombre.toLowerCase()}` : `Perfil de «${f.nombre}»`}</dt>
                <dd>
                  {p ? (
                    <>
                      {p.nombre}
                      <br />
                      <span className="meta">
                        {textoConsignas(p.consignas)}
                        {extrasDePerfil(p) ? ` · ${extrasDePerfil(p)}` : ""}
                      </span>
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
        <Plegable forma="titulo" resumen={notas.co2Alto ? "Notas de cultivo: CO₂ alto, luz y más" : "Notas de cultivo: luz y más"} data-notas-especie={especie.clave}>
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
