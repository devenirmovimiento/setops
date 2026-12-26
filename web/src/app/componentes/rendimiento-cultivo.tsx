// Rendimiento de un cultivo por oleada (src/lib/cultivos.ts, `rendimiento`): las cifras
// de tiempos, la tabla por oleada y un gráfico de barras SVG pequeño (`MarcoGrafica`). Para
// los lectores de pantalla, el gráfico es su resumen en texto (figcaption), y la tabla tiene
// las mismas cifras. Cómo se llama cada tanda («oleada» en setas, «corte» en plantas) y si
// hay columna de eficiencia lo dice el tipo del cultivo (src/lib/tipo-cultivo.ts).

import { textoReparto, textoTotales } from "@/lib/cosecha";
import { gramos, type OleadaRendimiento, type Rendimiento } from "@/lib/cultivos";
import { ALTO_ESTRECHO, ANCHO_ESTRECHO, escalaVertical, geometria, redondear, type Geometria, type PuntoLectura } from "@/lib/grafica";
import { dias, porcentaje } from "./lista-cultivos";
import { MarcoGrafica } from "./marco-grafica";
import { Barras } from "./primitivas-grafica";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";
import {
  TIPO_POR_DEFECTO,
  aplicaModulo,
  deTermino,
  mayuscula,
  nombreTanda,
  segundaTanda,
  vocabulario,
  type Termino,
  type TipoCultivo,
} from "@/lib/tipo-cultivo";

/** La tanda de los cultivos de setas: la que se usa si no se dice el tipo. */
const OLEADA = vocabulario(TIPO_POR_DEFECTO).tanda;

/** «Oleada 2» o «Sin oleada»; con la tanda de otro tipo, «Corte 2» o «Sin corte». */
export function nombreOleada(oleada: number | null, tanda: Termino = OLEADA): string {
  return nombreTanda(tanda, oleada);
}

/** «1,5» con un decimal como mucho. */
function decimal(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/** Resumen en texto del gráfico: «Oleada 1: 450 g; oleada 2: 150 g.». */
export function resumenOleadas(oleadas: OleadaRendimiento[], tanda: Termino = OLEADA): string {
  return (
    oleadas
      .map((o, i) => {
        const nombre = nombreOleada(o.oleada, tanda);
        return `${i === 0 ? nombre : nombre.toLowerCase()}: ${textoTotales(o.gramos, o.por_unidad)}`;
      })
      .join("; ") + "."
  );
}

/** Gráfica pequeña, sin eje Y: el peso va escrito sobre cada barra. */
const GEOMETRIA_OLEADAS = { ancho: 320, alto: 140, margenes: { izq: 0, der: 0, arr: 18, aba: 22 } };

/**
 * Barras de los gramos de cada oleada, con el peso encima y el número debajo. Si todo se contó y
 * nada se pesó no hay barras: unidades, manojos y bandejas no comparten eje (están en la tabla).
 */
export function BarrasOleadas({
  oleadas,
  id,
  tipo = TIPO_POR_DEFECTO,
}: {
  oleadas: OleadaRendimiento[];
  id: string;
  /** El tipo del cultivo, para nombrar cada tanda. */
  tipo?: TipoCultivo;
}) {
  const { tanda } = vocabulario(tipo);
  const geo = geometria(GEOMETRIA_OLEADAS);
  // La del móvil: más alta, para que las barras no se queden en una tira (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ...GEOMETRIA_OLEADAS, ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const maximo = Math.max(...oleadas.map((o) => o.gramos), 0);
  if (maximo === 0 && oleadas.some((o) => o.por_unidad.length > 0)) return null;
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
      titulo: nombreOleada(o.oleada, tanda),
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
          Gramos por {tanda.singular}. <span data-resumen-lista="">{resumenOleadas(oleadas, tanda)}</span>
        </>
      }
      geo={geo}
      svg={{ "aria-labelledby": id, fontSize: 11 }}
      lectura={{ ...ancha.lectura, nombre: `Leer los gramos de cada ${tanda.singular}` }}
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
  const voc = vocabulario(r.tipo);
  const { tanda } = voc;
  // La eficiencia biológica solo existe en setas: en los demás tipos la columna no está.
  const conEficiencia = aplicaModulo(r.tipo, "eficiencia");
  // Con algo contado, la columna ya no es solo de peso.
  const contado = r.por_unidad.length > 0;
  const porDia = textoReparto(r.total_g, r.por_unidad, r.dias_cultivo);
  const porEjemplar = textoReparto(r.total_g, r.por_unidad, r.ejemplares);
  return (
    <>
      <ListaDatos>
        <Dato termino="Hasta la primera cosecha">
          {r.dias_hasta_primera === null ? "sin cosechas" : `${dias(r.dias_hasta_primera)} desde el inicio`}
          {r.dias_desde_fase !== null && r.fase_previa !== null
            ? ` (${dias(r.dias_desde_fase)} desde «${r.fase_previa}»)`
            : ""}
        </Dato>
        <Dato termino={`Entre ${tanda.plural}`}>
          {r.dias_entre_oleadas === null ? `hace falta ${segundaTanda(tanda)}` : `${decimal(r.dias_entre_oleadas)} días de media`}
        </Dato>
        <Dato termino="Por día de cultivo">
          {porDia === null ? "sin cosechas pesadas" : `${porDia} al día`}{" "}
          <span className="meta">({dias(r.dias_cultivo)})</span>
        </Dato>
        {voc.ejemplar && porEjemplar !== null ? (
          <Dato termino={`Por ${voc.ejemplar.singular}`} data-por-ejemplar>
            {porEjemplar}{" "}
            <span className="meta">
              ({r.ejemplares} {r.ejemplares === 1 ? voc.ejemplar.singular : voc.ejemplar.plural})
            </span>
          </Dato>
        ) : null}
      </ListaDatos>
      <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label={`Rendimiento por ${tanda.singular} de ${nombre}`}>
        <table data-tabla-oleadas>
          <thead>
            <tr>
              <th scope="col">{mayuscula(tanda.singular)}</th>
              <th scope="col">Cosechas</th>
              <th scope="col">{contado ? "Cosechado" : "Peso"}</th>
              {conEficiencia ? <th scope="col">Eficiencia</th> : null}
              <th scope="col">Primera cosecha</th>
              <th scope="col">Desde la anterior</th>
            </tr>
          </thead>
          <tbody>
            {r.oleadas.map((o) => (
              <tr key={o.oleada ?? "sin"} data-oleada={o.oleada ?? "sin"}>
                <th scope="row">{nombreOleada(o.oleada, tanda)}</th>
                <td>{o.cosechas}</td>
                <td>{textoTotales(o.gramos, o.por_unidad)}</td>
                {conEficiencia ? <td>{porcentaje(o.eficiencia_pct) ?? "—"}</td> : null}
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
              <td>{textoTotales(r.total_g, r.por_unidad)}</td>
              {conEficiencia ? <td>{porcentaje(r.eficiencia_pct) ?? `sin peso ${deTermino(voc.sustrato)}`}</td> : null}
              <td />
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
