// Gráfica del explorador (/graficas): una magnitud con una línea por caja, en SVG generado
// en el servidor y sin librerías, como `grafica.tsx`. Cada caja se distingue por el trazo
// de su línea y por un marcador cada pocos puntos, además del color, y la leyenda va dentro
// del propio SVG para que salga también en la imagen descargada. De fondo, la consigna de
// cada caja (banda o máximo); encima, las marcas del periodo como líneas verticales con su
// texto. La capa cliente (`lienzo-explorador.tsx`) añade la lectura bajo el puntero, el
// acercamiento arrastrando y la descarga en PNG o SVG; sin JavaScript la gráfica es la misma.
// Para quien no la ve: un resumen en texto por caja y una tabla desplegable con las medias.

import {
  ESTILOS_SERIE,
  MAGNITUDES,
  consignaDe,
  serieDe,
  tablaSeries,
  type IdMagnitud,
  type Magnitud,
  type MarcaExplorador,
  type Ventana,
} from "@/lib/explorador";
import { escalaY, etiquetaTiempo, fechaHora, marcasX, posicionarMarcas, resumenSerie, tramos, caminoEscalones, type PuntoSerie } from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { LienzoExplorador } from "./lienzo-explorador";
import { Plegable } from "./plegable";
import { Explicacion } from "./compartidos";

export interface SerieGrafica {
  nombre: string;
  /** Posición de la caja entre las elegidas: su trazo, su marcador y su color. */
  indice: number;
  puntos: PuntoHistorico[];
}

interface Props {
  /** Único en la página: va en los `id` del resumen y del recorte. */
  id: string;
  magnitud: IdMagnitud;
  /** Título de la figura; por defecto, el de la magnitud. */
  titulo?: string;
  series: SerieGrafica[];
  visible: Ventana;
  cubo_s: number;
  zona: string;
  /** Marcas de esta gráfica, ya con su texto. */
  marcas?: MarcaExplorador[];
  /** Dibujar la consigna de fondo. */
  consigna?: boolean;
  /** Dirección de la página sin el acercamiento: al arrastrar se le añade `&z=…`. Sin ella no se acerca. */
  hrefZoom?: string;
}

const ANCHO = 720;
const ALTO_AREA = 210;
const M = { izq: 52, der: 12, aba: 26 };
/** Alto de cada fila de la leyenda y entradas por fila. */
const FILA_LEYENDA = 16;
const POR_FILA = 3;
/** Marcadores que lleva cada línea, más o menos. */
const MARCADORES_POR_SERIE = 8;

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

function fmtEje(v: number): string {
  if (v % 1 === 0) return fmt(v, 0);
  return fmt(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? 1 : 2);
}

/** Dibujo del marcador de la serie `indice`, centrado en (x, y). */
export function trazoMarcador(indice: number, x: number, y: number, r = 3.2): string {
  const n = (v: number) => v.toFixed(1);
  switch (indice % ESTILOS_SERIE.length) {
    case 0: // círculo
      return `M${n(x - r)},${n(y)}a${n(r)},${n(r)} 0 1,0 ${n(2 * r)},0a${n(r)},${n(r)} 0 1,0 ${n(-2 * r)},0Z`;
    case 1: // cuadrado
      return `M${n(x - r)},${n(y - r)}h${n(2 * r)}v${n(2 * r)}h${n(-2 * r)}Z`;
    case 2: // triángulo
      return `M${n(x)},${n(y - r * 1.2)}L${n(x + r * 1.1)},${n(y + r * 0.8)}L${n(x - r * 1.1)},${n(y + r * 0.8)}Z`;
    case 3: // rombo
      return `M${n(x)},${n(y - r * 1.3)}L${n(x + r * 1.3)},${n(y)}L${n(x)},${n(y + r * 1.3)}L${n(x - r * 1.3)},${n(y)}Z`;
    case 4: // triángulo invertido
      return `M${n(x)},${n(y + r * 1.2)}L${n(x + r * 1.1)},${n(y - r * 0.8)}L${n(x - r * 1.1)},${n(y - r * 0.8)}Z`;
    default: // aspa
      return `M${n(x - r)},${n(y - r)}L${n(x + r)},${n(y + r)}M${n(x - r)},${n(y + r)}L${n(x + r)},${n(y - r)}`;
  }
}

/** Nombre recortado para la leyenda del SVG, donde no se sabe lo que ocupa el texto. */
function nombreCorto(nombre: string, maximo = 26): string {
  const letras = [...nombre];
  return letras.length > maximo ? `${letras.slice(0, maximo - 1).join("")}…` : nombre;
}

export function GraficaExplorador(props: Props) {
  const { id, magnitud, series, visible, cubo_s, zona } = props;
  const mag = MAGNITUDES[magnitud] as Magnitud;
  const titulo = props.titulo ?? mag.titulo;
  const { desde_s, hasta_s } = visible;
  const duracion = hasta_s - desde_s;

  const filasLeyenda = Math.ceil(series.length / POR_FILA);
  const arr = 8 + filasLeyenda * FILA_LEYENDA;
  const alto = arr + ALTO_AREA + M.aba;
  const ancho = ANCHO - M.izq - M.der;
  const y1 = arr + ALTO_AREA;

  const datos = series.map((s) => {
    const serie = serieDe(s.puntos, magnitud);
    const estilo = ESTILOS_SERIE[s.indice % ESTILOS_SERIE.length];
    return {
      ...s,
      estilo,
      serie,
      resumen: resumenSerie(serie),
      consigna: props.consigna === false ? null : consignaDe(s.puntos, magnitud),
    };
  });
  const huecoMax = cubo_s * 3;
  const valores = [...(mag.dominio ?? [])].concat(datos.flatMap((d) => [
    ...d.serie.flatMap((p) => (p.v === null ? [] : [p.v])),
    ...(d.consigna ?? []).flatMap((l) => (l.v === null ? [] : [l.arriba, l.abajo])),
  ]));
  const conDatos = datos.some((d) => d.resumen !== null);
  const y = escalaY(valores, mag.minimoRango);
  const px = (t: number) => M.izq + ((t - desde_s) / duracion) * ancho;
  const py = (v: number) => arr + (1 - (v - y.min) / (y.max - y.min)) * ALTO_AREA;
  // Cada punto representa su cubo: se dibuja en el centro.
  const xc = (t: number) => px(t + cubo_s / 2);
  const linea = (ps: { t: number; v: number | null }[]) =>
    ps.map((p, i) => `${i ? "L" : "M"}${xc(p.t).toFixed(1)},${py(p.v as number).toFixed(1)}`).join("");
  // La consigna, en escalones: cada punto vale para todo su cubo (src/lib/grafica.ts).
  const escalon = <P extends { t: number }>(tr: P[], valor: (p: P) => number, o?: { inverso?: boolean; continuar?: boolean }) =>
    caminoEscalones(tr, valor, cubo_s, hasta_s, px, py, o);

  const mx = marcasX(desde_s, hasta_s, zona);
  const marcas = posicionarMarcas(props.marcas ?? [], desde_s, hasta_s, M.izq, ancho);
  const conUnidad = (v: number) => `${fmt(v, mag.decimales)} ${mag.unidad}`;
  const idResumen = `resumen-${id}`;
  const idRecorte = `recorte-${id}`;
  const tipoConsigna = props.consigna === false ? "ninguna" : mag.consigna.tipo;
  const descripcionConsigna =
    tipoConsigna === "banda" ? ", con la banda de consigna" : tipoConsigna === "maximo" ? ", con el máximo de consigna" : "";
  const tabla = conDatos
    ? tablaSeries(
        datos.map((d) => d.serie),
        visible,
        cubo_s,
        zona,
      )
    : null;
  /** Solo los puntos con dato: lo que viaja al navegador para la capa de lectura. */
  const conValor = (serie: PuntoSerie[]) => serie.filter((p) => p.v !== null);

  return (
    <figure className="grafica grafica-explorador" data-grafica-explorador data-magnitud={magnitud} data-grafica={id}>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        <span className="meta">{mag.unidad}</span>
      </figcaption>
      <LienzoExplorador
        geometria={{ ancho: ANCHO, alto, x0: M.izq, x1: ANCHO - M.der, y0: arr, y1, desde_s, hasta_s, cubo_s, min: y.min, max: y.max }}
        series={datos.map((d) => ({ nombre: d.nombre, indice: d.indice, puntos: conValor(d.serie) }))}
        marcas={marcas.map((m) => ({ t: m.t, x: m.x, texto: m.texto }))}
        unidad={mag.unidad}
        decimales={mag.decimales}
        zona={zona}
        hrefZoom={props.hrefZoom}
        titulo={`${titulo} (${mag.unidad}), del ${fechaHora(desde_s, zona)} al ${fechaHora(hasta_s, zona)}`}
        archivo={`setops-${id}`}
      >
        <svg
          viewBox={`0 0 ${ANCHO} ${alto}`}
          role="img"
          aria-describedby={idResumen}
          aria-label={
            conDatos
              ? `${titulo}: ${series.length === 1 ? `la línea de ${series[0].nombre}` : `una línea por caja (${series.map((s) => s.nombre).join(", ")})`}${descripcionConsigna}` +
                (marcas.length ? ` y ${marcas.length} ${marcas.length === 1 ? "marca" : "marcas"} del periodo` : "")
              : `${titulo}: sin datos en este periodo`
          }
        >
          <defs>
            <clipPath id={idRecorte}>
              <rect x={M.izq} y={arr - 4} width={ancho} height={ALTO_AREA + 8} />
            </clipPath>
          </defs>

          {datos.map((d, i) => {
            const x = M.izq + (i % POR_FILA) * (ancho / POR_FILA);
            const yL = 12 + Math.floor(i / POR_FILA) * FILA_LEYENDA;
            return (
              <g key={`l${d.indice}`} className="leyenda-serie">
                <path className={`serie-explorador serie-e${d.indice}`} data-indice-serie={d.indice} d={`M${x},${yL}h30`} />
                <path className={`marcador-explorador serie-e${d.indice}`} d={trazoMarcador(d.indice, x + 15, yL)} />
                <text className="eje nombre-serie" x={x + 36} y={yL + 4}>
                  {nombreCorto(d.nombre)}
                </text>
              </g>
            );
          })}

          {y.marcas.map((v) => (
            <g key={`y${v}`}>
              <line className="rejilla" x1={M.izq} x2={ANCHO - M.der} y1={py(v)} y2={py(v)} />
              <text className="eje" x={M.izq - 6} y={py(v) + 4} textAnchor="end">
                {fmtEje(v)}
              </text>
            </g>
          ))}
          {mx.map((t) => (
            <g key={`x${t}`}>
              <line className="rejilla" x1={px(t)} x2={px(t)} y1={arr} y2={y1} />
              <text className="eje" x={px(t)} y={alto - 8} textAnchor="middle">
                {etiquetaTiempo(t, duracion, zona)}
              </text>
            </g>
          ))}

          <g clipPath={`url(#${idRecorte})`}>
            {datos.map((d) =>
              tramos(d.consigna ?? [], huecoMax).map((tr, i) =>
                tipoConsigna === "banda" ? (
                  <g key={`c${d.indice}-${i}`}>
                    <path
                      className="banda" data-consigna="banda"
                      d={
                        escalon(tr, (p) => p.arriba) + escalon(tr, (p) => p.abajo, { inverso: true, continuar: true }) + "Z"
                      }
                    />
                    <path className="objetivo" data-consigna="objetivo" d={escalon(tr, (p) => p.v as number)} />
                  </g>
                ) : (
                  <path key={`c${d.indice}-${i}`} className="maximo" data-consigna="maximo" d={escalon(tr, (p) => p.v as number)} />
                ),
              ),
            )}

            {datos.map((d) => {
              const partes = tramos(d.serie, huecoMax);
              const conDato = partes.flat();
              const cada = Math.max(1, Math.ceil(conDato.length / MARCADORES_POR_SERIE));
              // Desplazados de una caja a otra, para que no caigan todos en el mismo sitio.
              const desfase = Math.floor((cada * d.indice) / ESTILOS_SERIE.length);
              const sueltos = new Set(partes.filter((tr) => tr.length === 1).map((tr) => tr[0].t));
              return (
                <g key={`s${d.indice}`} data-serie={d.nombre}>
                  {partes.map((tr, i) =>
                    tr.length > 1 ? <path key={i} className={`serie-explorador serie-e${d.indice}`} data-indice-serie={d.indice} d={linea(tr)} /> : null,
                  )}
                  {conDato.map((p, i) =>
                    i % cada === desfase % cada || sueltos.has(p.t) ? (
                      <path
                        key={`m${p.t}`}
                        className={`marcador-explorador serie-e${d.indice}`}
                        d={trazoMarcador(d.indice, xc(p.t), py(p.v as number))}
                      />
                    ) : null,
                  )}
                </g>
              );
            })}
          </g>

          {marcas.map((m, i) => (
            <g key={`k${i}`} className={`marca-explorador marca-${m.tipo}`} data-marca={m.tipo} data-t={m.t}>
              <title>{`${m.texto}, ${fechaHora(m.t, zona)}`}</title>
              {/* Una franja ancha e invisible, para poder señalarla sin puntería. */}
              <line className="zona-marca" x1={m.x.toFixed(1)} x2={m.x.toFixed(1)} y1={arr} y2={y1} />
              <line className="linea-marca" x1={m.x.toFixed(1)} x2={m.x.toFixed(1)} y1={arr} y2={y1} />
              <path className="cabeza-marca" d={cabezaMarca(m.tipo, m.x, arr)} />
            </g>
          ))}

          {!conDatos ? (
            <text className="sin-datos" x={M.izq + ancho / 2} y={arr + ALTO_AREA / 2} textAnchor="middle">
              Sin datos en este periodo
            </text>
          ) : null}
        </svg>
      </LienzoExplorador>
      {/* El mínimo, el máximo, la media y el último de cada serie: su texto alternativo (aria-describedby). */}
      <Explicacion resumen="En cifras">
        <ul className="resumen-serie resumen-series" id={idResumen}>
          {datos.map((d) => (
            <li key={d.indice}>
              {d.nombre} (línea {d.estilo.trazo}, {d.estilo.marcador}):{" "}
              {d.resumen
                ? `mínimo ${conUnidad(d.resumen.minimo)}, máximo ${conUnidad(d.resumen.maximo)}, media ${conUnidad(d.resumen.media)}, último ${conUnidad(d.resumen.ultimo)}.`
                : "sin datos en este periodo."}
            </li>
          ))}
        </ul>
      </Explicacion>
      {tabla && tabla.filas.length ? (
        <Plegable className="tabla-grafica" resumen={`Ver los datos en una tabla (media de ${tabla.nombre})`}>
          {/* Desplazable con el teclado: recibe el foco. */}
          <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Tabla de ${titulo}`}>
            <table>
              <caption>
                {titulo}: media de {tabla.nombre}, en {mag.unidad}. Horas en la zona {zona}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tabla.periodo === "hora" ? "Hora" : tabla.periodo === "dia" ? "Día" : "Mes"}</th>
                  {datos.map((d) => (
                    <th key={d.indice} scope="col">
                      {d.nombre} ({mag.unidad})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tabla.filas.map((f) => (
                  <tr key={f.t}>
                    <th scope="row">{f.etiqueta}</th>
                    {f.medias.map((v, i) => (
                      <td key={i}>{v === null ? "sin dato" : fmt(v, mag.decimales)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Plegable>
      ) : null}
    </figure>
  );
}

/** Dibujo de la cabeza de una marca, en lo alto de su línea: cada tipo, una forma. */
function cabezaMarca(tipo: MarcaExplorador["tipo"], x: number, y: number): string {
  const n = (v: number) => v.toFixed(1);
  switch (tipo) {
    case "fase": // triángulo hacia abajo
      return `M${n(x - 3.5)},${n(y)}h7l-3.5,6z`;
    case "cosecha": // círculo
      return `M${n(x - 3)},${n(y + 3)}a3,3 0 1,0 6,0a3,3 0 1,0 -6,0Z`;
    case "traslado": // rombo
      return `M${n(x)},${n(y - 1)}l3.5,4l-3.5,4l-3.5,-4Z`;
    case "alerta": // triángulo hacia arriba
      return `M${n(x - 3.5)},${n(y + 6)}h7l-3.5,-6z`;
    case "incidencia": // aspa
      return `M${n(x - 3)},${n(y)}l6,6M${n(x - 3)},${n(y + 6)}l6,-6`;
    default: // nota: cuadrado
      return `M${n(x - 2.5)},${n(y)}h5v5h-5Z`;
  }
}
