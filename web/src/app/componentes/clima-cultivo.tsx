import { IDS_ACTUADOR, NOMBRES_ACTUADOR } from "@/lib/api-estacion/tipos";
import type { ClimaCultivo, EstadisticaActuador, EstadisticaVariable, EstadisticasIntervalo } from "@/lib/estadisticas";

export const SIN_DATO = "—";

export function numero(v: number | null, decimales: number): string {
  return v === null
    ? SIN_DATO
    : v.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

/** «45 h» hasta dos días; después, «12,5 días». */
export function duracion(segundos: number): string {
  const horas = segundos / 3600;
  if (horas < 48) return `${numero(horas, horas < 10 ? 1 : 0)} h`;
  return `${numero(horas / 24, 1)} días`;
}

export function Medida({ e, decimales, unidad }: { e: EstadisticaVariable; decimales: number; unidad: string }) {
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

export function EnConsigna({ e, recortado }: { e: EstadisticaVariable; recortado: boolean }) {
  if (recortado) return <span className="no-disponible">no disponible</span>;
  return <>{e.en_consigna_pct === null ? SIN_DATO : `${numero(e.en_consigna_pct, 0)} %`}</>;
}

export function Actuador({ a }: { a: EstadisticaActuador }) {
  if (a.horas === null) return <>{SIN_DATO}</>;
  return (
    <>
      {numero(a.horas, 1)} h <span className="extremos">({numero(a.pct, a.pct !== null && a.pct < 10 ? 1 : 0)} %)</span>
    </>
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
  if (total === null) return <p className="vacio">El cultivo todavía no ha empezado.</p>;
  if (total.minutos_con_dato === 0) {
    return (
      <p className="vacio">
        No hay lecturas guardadas de la estación en las fechas de este cultivo: la web no estaba recogiendo datos o el
        cultivo acaba de empezar.
      </p>
    );
  }
  const actuadores = IDS_ACTUADOR.filter((id) => total.actuadores[id].minutos > 0);
  const recortado = total.recortado;
  const celdas = (e: EstadisticasIntervalo) => (
    <>
      <td>{duracion(e.hasta_s - e.desde_s)}</td>
      <td>
        <Medida e={e.humedad} decimales={1} unidad="%" />
      </td>
      <td>
        <EnConsigna e={e.humedad} recortado={e.recortado} />
      </td>
      <td>
        <Medida e={e.temperatura} decimales={1} unidad="°C" />
      </td>
      <td>
        <EnConsigna e={e.temperatura} recortado={e.recortado} />
      </td>
      <td>
        <Medida e={e.co2} decimales={0} unidad="ppm" />
      </td>
      <td>
        <EnConsigna e={e.co2} recortado={e.recortado} />
      </td>
      <td>{e.vpd_medio_kPa === null ? SIN_DATO : `${numero(e.vpd_medio_kPa, 2)} kPa`}</td>
      <td>{e.cobertura_pct === null ? SIN_DATO : `${numero(e.cobertura_pct, 0)} %`}</td>
      {actuadores.map((id) => (
        <td key={id}>
          <Actuador a={e.actuadores[id]} />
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
          <thead>
            <tr>
              <th scope="col">Fase</th>
              <th scope="col">Duración</th>
              <th scope="col">Humedad</th>
              <th scope="col">Humedad en consigna</th>
              <th scope="col">Temperatura</th>
              <th scope="col">Temperatura en consigna</th>
              <th scope="col">CO₂</th>
              <th scope="col">CO₂ bajo el máximo</th>
              <th scope="col">VPD medio</th>
              <th scope="col">Cobertura</th>
              {actuadores.map((id) => (
                <th key={id} scope="col">
                  {NOMBRES_ACTUADOR[id]}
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
                <th scope="row">
                  {fase.nombre}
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
        <p className="vacio nota-clima">
          Las lecturas por minuto del principio de este cultivo ya se han borrado (retención del histórico). En las filas
          afectadas, las medias, los extremos y las horas de actuador salen de los resúmenes por hora, y el tiempo en
          consigna no está disponible.
        </p>
      ) : null}
    </>
  );
}
