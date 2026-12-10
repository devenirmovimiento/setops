// Rendimiento de un cultivo por oleada (src/lib/cultivos.ts, `rendimiento`): las cifras
// de tiempos, la tabla por oleada y un gráfico de barras SVG pequeño (`MarcoGrafica`). Para
// los lectores de pantalla, el gráfico es su resumen en texto (figcaption), y la tabla tiene
// las mismas cifras.

import { gramos, type OleadaRendimiento, type Rendimiento } from "@/lib/cultivos";
import { ALTO_ESTRECHO, ANCHO_ESTRECHO, escalaVertical, geometria, redondear, type Geometria, type PuntoLectura } from "@/lib/grafica";
import { dias, porcentaje } from "./lista-cultivos";
import { MarcoGrafica } from "./marco-grafica";
import { Barras } from "./primitivas-grafica";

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

/** Gráfica pequeña, sin eje Y: el peso va escrito sobre cada barra. */
const GEOMETRIA_OLEADAS = { ancho: 320, alto: 140, margenes: { izq: 0, der: 0, arr: 18, aba: 22 } };

/** Barras de los gramos de cada oleada, con el peso encima y el número debajo. */
export function BarrasOleadas({ oleadas, id }: { oleadas: OleadaRendimiento[]; id: string }) {
  const geo = geometria(GEOMETRIA_OLEADAS);
  // La del móvil: más alta, para que las barras no se queden en una tira (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ...GEOMETRIA_OLEADAS, ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const maximo = Math.max(...oleadas.map((o) => o.gramos), 0);
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil. Un rótulo por
  // oleada en las dos: son pocas.
  const dibujar = (g: Geometria) => {
    const hueco = g.anchoArea / Math.max(oleadas.length, 1);
    const ancho = Math.min(48, hueco * 0.6);
    const py = escalaVertical(g, 0, maximo || 1);
    const barras = oleadas.map((o, i) => {
      const y = maximo > 0 ? py(o.gramos) : g.y1;
      return { o, x: g.x0 + hueco * i + (hueco - ancho) / 2, y };
    });
    // Lo que se lee con el puntero o el teclado: una por oleada, en lo alto de su barra.
    const lectura: PuntoLectura[] = barras.map(({ o, x, y }) => ({
      x: redondear(x + ancho / 2),
      titulo: nombreOleada(o.oleada),
      valores: [{ texto: `${gramos(o.gramos)} en ${o.cosechas} ${o.cosechas === 1 ? "cosecha" : "cosechas"}`, y: redondear(y) }],
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: hueco / 2 },
      nodo: (
        <>
          <line className="base" x1={g.x0} x2={g.x1} y1={g.y1} y2={g.y1} />
          {barras.map(({ o, x, y }) => {
            const centro = (x + ancho / 2).toFixed(1);
            return (
              <g key={o.oleada ?? "sin"} className={o.oleada === null ? "barra sin-oleada" : "barra"}>
                <Barras barras={[{ clave: "b", x, y, ancho, alto: g.y1 - y }]} />
                <text className="valor" x={centro} y={(y - 4).toFixed(1)} textAnchor="middle">
                  {gramos(o.gramos)}
                </text>
                <text className="eje" x={centro} y={g.alto - 6} textAnchor="middle">
                  {o.oleada === null ? "sin" : o.oleada}
                </text>
              </g>
            );
          })}
        </>
      ),
    };
  };
  const ancha = dibujar(geo);
  const estrecha = dibujar(geoEstrecha);
  return (
    <MarcoGrafica
      className="barras-oleadas"
      data-barras-oleadas
      /* Los gramos de cada oleada en palabras: lo que lee el lector de pantalla; a la vista, sobre cada barra. */
      idCabecera={id}
      cabecera={
        <>
          Gramos por oleada. <span data-resumen-lista="">{resumenOleadas(oleadas)}</span>
        </>
      }
      geo={geo}
      svg={{ "aria-labelledby": id, fontSize: 11 }}
      lectura={{ ...ancha.lectura, nombre: "Leer los gramos de cada oleada" }}
      // Con el viewBox más ancho, la letra de las cifras sube un punto para medir lo mismo en pantalla.
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: <g fontSize={12}>{estrecha.nodo}</g> }}
    >
      {ancha.nodo}
    </MarcoGrafica>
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
