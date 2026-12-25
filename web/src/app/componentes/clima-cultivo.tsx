import { duracion } from "@/lib/duracion";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { salidasConDato } from "@/lib/api-estacion/salidas";
import { conCo2 } from "@/lib/co2-historico";
import type { ClimaCultivo, EstadisticaActuador, EstadisticaVariable, EstadisticasIntervalo } from "@/lib/estadisticas";
import { EstadoVacio } from "./compartidos";

export const SIN_DATO = "—";

export function numero(v: number | null, decimales: number): string {
  return v === null
    ? SIN_DATO
    : v.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

export function MedidaResumen({ e, decimales, unidad }: { e: EstadisticaVariable; decimales: number; unidad: string }) {
  if (e.media === null) return <>{SIN_DATO}</>;
  return (
    <>
      {numero(e.media, decimales)} {unidad}{" "}
      <span className="extremos">
        ({numero(e.minimo, decimales)}–{numero(e.maximo, decimales)})
      </span>
    </>
  );
}

export function EnConsignaResumen({ e, recortado }: { e: EstadisticaVariable; recortado: boolean }) {
  if (recortado) return <span className="no-disponible">no disponible</span>;
  return <>{e.en_consigna_pct === null ? SIN_DATO : `${numero(e.en_consigna_pct, 0)} %`}</>;
}

export function ActuadorResumen({ a }: { a: EstadisticaActuador }) {
  if (a.horas === null) return <>{SIN_DATO}</>;
  return (
    <>
      {numero(a.horas, 1)} h <span className="extremos">({numero(a.pct, a.pct !== null && a.pct < 10 ? 1 : 0)} %)</span>
    </>
  );
}

/**
 * Las columnas de una tabla del clima agrupadas por magnitud, con su color (el de su serie en
 * las gráficas): fase y duración; humedad, temperatura y CO₂, cada una con su media y su
 * tiempo en consigna, y el VPD si la tabla lo lleva. Las columnas de después no se declaran.
 * `co2` a `false` en la tabla de una caja sin sensor de CO₂ (`conCo2`, src/lib/co2-historico.ts).
 */
export function ColumnasClima({ vpd = true, co2 = true }: { vpd?: boolean; co2?: boolean }) {
  return (
    <colgroup>
      <col span={2} />
      <col span={2} className="col-magnitud" data-magnitud="hr" />
      <col span={2} className="col-magnitud" data-magnitud="temp" />
      {co2 ? <col span={2} className="col-magnitud" data-magnitud="co2" /> : null}
      {vpd ? <col className="col-magnitud" data-magnitud="vpd" /> : null}
    </colgroup>
  );
}

/**
 * Tabla «Clima del cultivo»: una fila por fase y otra con el total. Solo salen las
 * columnas de los actuadores que tienen algún dato en el cultivo.
 */
export function TablaClima({
  clima,
  nombre,
  fechaHora,
}: {
  clima: ClimaCultivo;
  /** Nombre del cultivo, para el título de la tabla. */
  nombre: string;
  fechaHora: Intl.DateTimeFormat;
}) {
  const { total } = clima;
  if (total === null) return <EstadoVacio>El cultivo todavía no ha empezado.</EstadoVacio>;
  if (total.minutos_con_dato === 0) {
    return (
      <EstadoVacio>
        No hay lecturas guardadas de la estación en las fechas de este cultivo: la web no estaba recogiendo datos o el
        cultivo acaba de empezar.
      </EstadoVacio>
    );
  }
  const actuadores = salidasConDato(total);
  const recortado = total.recortado;
  // Una caja sin sensor de CO₂ (y sin datos suyos en el cultivo) no lleva sus dos columnas.
  const co2 = conCo2(total);
  const celdas = (e: EstadisticasIntervalo) => (
    <>
      <td>{duracion(e.hasta_s - e.desde_s)}</td>
      <td>
        <MedidaResumen e={e.humedad} decimales={1} unidad="%" />
      </td>
      <td>
        <EnConsignaResumen e={e.humedad} recortado={e.recortado} />
      </td>
      <td>
        <MedidaResumen e={e.temperatura} decimales={1} unidad="°C" />
      </td>
      <td>
        <EnConsignaResumen e={e.temperatura} recortado={e.recortado} />
      </td>
      {co2 ? (
        <>
          <td>
            <MedidaResumen e={e.co2} decimales={0} unidad="ppm" />
          </td>
          <td>
            <EnConsignaResumen e={e.co2} recortado={e.recortado} />
          </td>
        </>
      ) : null}
      <td>{e.vpd_medio_kPa === null ? SIN_DATO : `${numero(e.vpd_medio_kPa, 2)} kPa`}</td>
      <td>{e.cobertura_pct === null ? SIN_DATO : `${numero(e.cobertura_pct, 0)} %`}</td>
      {actuadores.map((id) => (
        <td key={id}>
          <ActuadorResumen a={e.actuadores[id] ?? { horas: null, pct: null, minutos: 0 }} />
        </td>
      ))}
      <td>{e.desconexiones}</td>
      <td>{e.reinicios}</td>
      <td>{e.fallos_sensor}</td>
    </>
  );
  return (
    <>
      <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label={`Tabla del clima de ${nombre}`}>
        <table>
          <caption>
            Clima de «{nombre}» por fase: media (mínimo–máximo), tiempo en consigna, horas de cada actuador e
            incidencias.
          </caption>
          <ColumnasClima co2={co2} />
          <thead>
            <tr>
              <th scope="col">Fase</th>
              <th scope="col">Duración</th>
              <th scope="col">Humedad</th>
              <th scope="col">Humedad en consigna</th>
              <th scope="col">Temperatura</th>
              <th scope="col">Temperatura en consigna</th>
              {co2 ? (
                <>
                  <th scope="col">CO₂</th>
                  <th scope="col">CO₂ bajo el máximo</th>
                </>
              ) : null}
              <th scope="col">VPD medio</th>
              <th scope="col">Cobertura</th>
              {actuadores.map((id) => (
                <th key={id} scope="col">
                  {nombreSalida(id)}
                </th>
              ))}
              <th scope="col">Desconexiones</th>
              <th scope="col">Reinicios</th>
              <th scope="col">Fallos de sensor</th>
            </tr>
          </thead>
          <tbody>
            {clima.fases.map(({ fase, estadisticas }) => (
              <tr key={fase.desde_s} data-fase={fase.nombre}>
                {/* Solo el nombre corto; lo demás de su anotación (el perfil, por qué no cambió las
                    consignas) está en el diario, al pasar por encima y para el lector, aquí. */}
                <th scope="row" title={fase.nota ?? undefined}>
                  {fase.nombre}
                  {fase.nota ? <span className="solo-lector">{`. ${fase.nota}`}</span> : null}
                  <span className="desde">
                    desde el{" "}
                    <time dateTime={new Date(fase.desde_s * 1000).toISOString()}>
                      {fechaHora.format(new Date(fase.desde_s * 1000))}
                    </time>
                  </span>
                </th>
                {celdas(estadisticas)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr data-fase="total">
              <th scope="row">Total</th>
              {celdas(total)}
            </tr>
          </tfoot>
        </table>
      </div>
      {recortado ? (
        <p className="ayuda-seccion nota-clima" data-ayuda-seccion>
          Las lecturas por minuto del principio de este cultivo ya se han borrado (retención del histórico). En las filas
          afectadas, las medias, los extremos y las horas de actuador salen de los resúmenes por hora, y el tiempo en
          consigna no está disponible.
        </p>
      ) : null}
    </>
  );
}
