import { ActuadorResumen, EnConsignaResumen, MedidaResumen } from "@/app/componentes/clima-cultivo";
import type { EstadisticaActuador, EstadisticaVariable } from "@/lib/estadisticas";
import { Ejemplo, Pieza } from "../pieza";

const variable = (datos: Partial<EstadisticaVariable>): EstadisticaVariable => ({
  media: null,
  minimo: null,
  maximo: null,
  minutos: 0,
  minutos_evaluados: 0,
  en_consigna_pct: null,
  ...datos,
});

/** Humedad de una fase: media, extremos y el 92 % del tiempo en consigna. */
const HUMEDAD = variable({ media: 89.6, minimo: 81.2, maximo: 95.4, minutos: 20_160, minutos_evaluados: 20_160, en_consigna_pct: 92 });
/** Una fase sin lecturas. */
const SIN_DATOS = variable({});

const ATOMIZADOR: EstadisticaActuador = { horas: 41.5, pct: 12, minutos: 20_160 };
const POCO: EstadisticaActuador = { horas: 2.3, pct: 0.7, minutos: 20_160 };
const SIN_ACTUADOR: EstadisticaActuador = { horas: null, pct: null, minutos: 0 };

export function CatalogoClimaCultivo() {
  return (
    <Pieza
      id="clima-cultivo"
      origen={
        <>
          <code>MedidaResumen</code>, <code>EnConsignaResumen</code> y <code>ActuadorResumen</code> (<code>clima-cultivo.tsx</code>): las
          celdas de la tabla «Clima del cultivo», del informe y de comparar cultivos. Sin dato, una raya; con la
          retención ya aplicada a parte del intervalo (<code>recortado</code>), «no disponible».
        </>
      }
    >
      <Ejemplo nombre="Una fila por estado">
        <div className="tabla-desplazable" tabIndex={0} role="region" aria-label="Celdas del clima de un cultivo">
          <table data-ejemplo-clima>
            <caption>Celdas del clima de un cultivo</caption>
            <thead>
              <tr>
                <th scope="col">Caso</th>
                <th scope="col">
                  <code>MedidaResumen</code>
                </th>
                <th scope="col">
                  <code>EnConsignaResumen</code>
                </th>
                <th scope="col">
                  <code>ActuadorResumen</code>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr data-caso="con-datos">
                <th scope="row">Con datos</th>
                <td>
                  <MedidaResumen e={HUMEDAD} decimales={1} unidad="%" />
                </td>
                <td>
                  <EnConsignaResumen e={HUMEDAD} recortado={false} />
                </td>
                <td>
                  <ActuadorResumen a={ATOMIZADOR} />
                </td>
              </tr>
              <tr data-caso="poco">
                <th scope="row">Menos del 10 % del tiempo (un decimal)</th>
                <td>
                  <MedidaResumen e={HUMEDAD} decimales={0} unidad="%" />
                </td>
                <td>
                  <EnConsignaResumen e={HUMEDAD} recortado={false} />
                </td>
                <td>
                  <ActuadorResumen a={POCO} />
                </td>
              </tr>
              <tr data-caso="recortado">
                <th scope="row">Recortado por la retención</th>
                <td>
                  <MedidaResumen e={HUMEDAD} decimales={1} unidad="%" />
                </td>
                <td>
                  <EnConsignaResumen e={HUMEDAD} recortado />
                </td>
                <td>
                  <ActuadorResumen a={ATOMIZADOR} />
                </td>
              </tr>
              <tr data-caso="sin-datos">
                <th scope="row">Sin datos</th>
                <td>
                  <MedidaResumen e={SIN_DATOS} decimales={1} unidad="%" />
                </td>
                <td>
                  <EnConsignaResumen e={SIN_DATOS} recortado={false} />
                </td>
                <td>
                  <ActuadorResumen a={SIN_ACTUADOR} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Ejemplo>
    </Pieza>
  );
}
