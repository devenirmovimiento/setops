// Rendimiento de un cultivo por oleada (src/lib/cultivos.ts, `rendimiento`): las cifras
// de tiempos, la tabla por oleada y un gráfico de barras SVG pequeño. El gráfico es
// decorativo para los lectores de pantalla salvo su resumen en texto (figcaption), y la
// tabla tiene las mismas cifras.

import { gramos, type OleadaRendimiento, type Rendimiento } from "@/lib/cultivos";
import { dias, porcentaje } from "./lista-cultivos";

/** «Oleada 2» o «Sin oleada». */
export function nombreOleada(oleada: number | null): string {
  return oleada === null ? "Sin oleada" : `Oleada ${oleada}`;
}

/** «1,5» con un decimal como mucho. */
function decimal(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/** Resumen en texto del gráfico: «Oleada 1: 450 g; oleada 2: 150 g.». */
export function resumenOleadas(oleadas: OleadaRendimiento[]): string {
  return (
    oleadas
      .map((o, i) => {
        const nombre = nombreOleada(o.oleada);
        return `${i === 0 ? nombre : nombre.toLowerCase()}: ${gramos(o.gramos)}`;
      })
      .join("; ") + "."
  );
}

const ANCHO = 320;
const ALTO = 140;
const MARGEN_ARRIBA = 18;
const MARGEN_ABAJO = 22;

/** Barras de los gramos de cada oleada, con el peso encima y el número debajo. */
export function BarrasOleadas({ oleadas, id }: { oleadas: OleadaRendimiento[]; id: string }) {
  const maximo = Math.max(...oleadas.map((o) => o.gramos), 0);
  const hueco = ANCHO / Math.max(oleadas.length, 1);
  const ancho = Math.min(48, hueco * 0.6);
  const alto = ALTO - MARGEN_ARRIBA - MARGEN_ABAJO;
  return (
    <figure className="barras-oleadas" data-barras-oleadas>
      {/* Los gramos de cada oleada en palabras: lo que lee el lector de pantalla; a la vista, sobre cada barra. */}
      <figcaption id={id}>
        Gramos por oleada. <span data-resumen-lista="">{resumenOleadas(oleadas)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-labelledby={id} focusable="false" fontSize={11}>
        <line className="base" x1={0} x2={ANCHO} y1={ALTO - MARGEN_ABAJO} y2={ALTO - MARGEN_ABAJO} />
        {oleadas.map((o, i) => {
          const h = maximo > 0 ? (o.gramos / maximo) * alto : 0;
          const x = hueco * i + (hueco - ancho) / 2;
          const y = ALTO - MARGEN_ABAJO - h;
          const centro = (x + ancho / 2).toFixed(1);
          return (
            <g key={o.oleada ?? "sin"} className={o.oleada === null ? "barra sin-oleada" : "barra"}>
              <rect x={x.toFixed(1)} y={y.toFixed(1)} width={ancho.toFixed(1)} height={h.toFixed(1)} />
              <text className="valor" x={centro} y={(y - 4).toFixed(1)} textAnchor="middle">
                {gramos(o.gramos)}
              </text>
              <text className="eje" x={centro} y={ALTO - 6} textAnchor="middle">
                {o.oleada === null ? "sin" : o.oleada}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Cifras de tiempo y la tabla por oleada. */
export function TablaRendimiento({
  rendimiento: r,
  nombre,
  fecha,
}: {
  rendimiento: Rendimiento;
  nombre: string;
  fecha: Intl.DateTimeFormat;
}) {
  return (
    <>
      <dl className="datos-cultivo">
        <div>
          <dt>Hasta la primera cosecha</dt>
          <dd>
            {r.dias_hasta_primera === null ? "sin cosechas" : `${dias(r.dias_hasta_primera)} desde el inicio`}
            {r.dias_desde_fase !== null && r.fase_previa !== null
              ? ` (${dias(r.dias_desde_fase)} desde «${r.fase_previa}»)`
              : ""}
          </dd>
        </div>
        <div>
          <dt>Entre oleadas</dt>
          <dd>{r.dias_entre_oleadas === null ? "hace falta una segunda oleada" : `${decimal(r.dias_entre_oleadas)} días de media`}</dd>
        </div>
        <div>
          <dt>Por día de cultivo</dt>
          <dd>
            {r.gramos_por_dia === null ? "sin cosechas pesadas" : `${gramos(Math.round(r.gramos_por_dia * 10) / 10)} al día`}{" "}
            <span className="meta">({dias(r.dias_cultivo)})</span>
          </dd>
        </div>
      </dl>
      <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label={`Rendimiento por oleada de ${nombre}`}>
        <table data-tabla-oleadas>
          <thead>
            <tr>
              <th scope="col">Oleada</th>
              <th scope="col">Cosechas</th>
              <th scope="col">Peso</th>
              <th scope="col">Eficiencia</th>
              <th scope="col">Primera cosecha</th>
              <th scope="col">Desde la anterior</th>
            </tr>
          </thead>
          <tbody>
            {r.oleadas.map((o) => (
              <tr key={o.oleada ?? "sin"} data-oleada={o.oleada ?? "sin"}>
                <th scope="row">{nombreOleada(o.oleada)}</th>
                <td>{o.cosechas}</td>
                <td>{gramos(o.gramos)}</td>
                <td>{porcentaje(o.eficiencia_pct) ?? "—"}</td>
                <td>
                  <time dateTime={new Date(o.primera * 1000).toISOString()}>{fecha.format(new Date(o.primera * 1000))}</time>
                </td>
                <td>{o.dias_desde_anterior === null ? "—" : dias(o.dias_desde_anterior)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{r.cosechas}</td>
              <td>{gramos(r.total_g)}</td>
              <td>{porcentaje(r.eficiencia_pct) ?? "sin peso del sustrato"}</td>
              <td />
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
