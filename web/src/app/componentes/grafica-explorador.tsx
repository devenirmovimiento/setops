// Gráfica del explorador (/graficas): una magnitud con una línea por caja, en SVG generado
// en el servidor y sin librerías, como `grafica.tsx`. Por defecto cada caja es la media de
// cada cubo con una banda tenue del mínimo al máximo (los puntos ya traen los extremos,
// calculados en la consulta); con «Minuto a minuto» o al acercar mucho, solo la línea. Cada
// caja se distingue por el trazo de su línea y por un marcador cada pocos puntos, además del
// color, y la leyenda va dentro del propio SVG para que salga también en la imagen
// descargada. Detrás de todo, la consigna de cada caja (banda o máximo): con varias, cada límite
// dice de cuál es al final de su línea, y el que comparten se dibuja una vez con sus nombres. Encima, las marcas
// del periodo como líneas verticales con su texto (las alertas pegadas, en una con su número). Con `dominio`, el eje Y abarca lo mismo
// que las demás gráficas de la magnitud (una por caja, con la misma escala), y con `cursor`
// el instante que se lee se marca en todas las del grupo. La capa cliente común (`lectura-grafica.tsx`, vía `MarcoGrafica`) añade la lectura
// con el puntero y el teclado, el acercamiento arrastrando y la descarga en PNG o SVG; sin
// JavaScript la gráfica es la misma.
// Para quien no la ve: un resumen en texto por caja y una tabla desplegable con las medias.

import { sufijoUnidad } from "@/lib/magnitudes";
import {
  ESTILOS_SERIE,
  agruparLimites,
  nombresDeLimite,
  magnitudDe,
  consignaDe,
  maximoQueVentila,
  extremosDe,
  serieDe,
  tablaSeries,
  valoresEje,
  type IdSerie,
  type MarcaExplorador,
  type Ventana,
} from "@/lib/explorador";
import {
  ANCHO_ESTRECHO,
  ANCHO_PANORAMICO,
  MARGENES,
  aclararMarcas,
  cifra,
  escalaVertical,
  escalaX,
  escalaY,
  etiquetaTiempo,
  fechaHora,
  geometria,
  juntarAlertas,
  marcasX,
  posicionarMarcas,
  redondear,
  resumenSerie,
  tramos,
  type Geometria,
  type PuntoLectura,
} from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { MarcoGrafica } from "./marco-grafica";
import { BandaConsigna, BandaExtremos, EjeX, EjeY, MarcasVerticales, RotulosLimite, SerieLinea, SinDatos, TablaGrafica, type RotuloLimite } from "./primitivas-grafica";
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
  magnitud: IdSerie;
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
  /**
   * Valores que el eje Y abarca además de los propios: los de las demás cajas en la vista de
   * una gráfica por caja, para que todas tengan la misma escala y se puedan comparar.
   */
  dominio?: readonly number[];
  /** Va sola en su sección: en una pantalla ancha llena la fila con un dibujo panorámico. */
  sola?: boolean;
  /** Grupo del cursor compartido: las gráficas apiladas de la página marcan el mismo instante. */
  cursor?: string;
}

/** Alto del área de dibujo, sin la leyenda de arriba; en la estrecha (el móvil) y en la panorámica, más. */
const ALTO_AREA = 210;
const ALTO_AREA_ESTRECHA = 240;
const ALTO_AREA_PANORAMICA = 250;
/** Alto de cada fila de la leyenda y entradas por fila (en la estrecha, dos; en la panorámica, cinco). */
const FILA_LEYENDA = 16;
const POR_FILA = 3;
const POR_FILA_ESTRECHA = 2;
const POR_FILA_PANORAMICA = 5;
/** Letras que caben en los nombres de las cajas de un límite, según el dibujo. */
const LETRAS_LIMITE = { ancha: 48, estrecha: 14, panoramica: 90 } as const;
/** Marcadores que lleva cada línea, más o menos. */
const MARCADORES_POR_SERIE = 8;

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
  const mag = magnitudDe(magnitud);
  const titulo = props.titulo ?? mag.titulo;
  const { desde_s, hasta_s } = visible;
  const duracion = hasta_s - desde_s;

  // La leyenda va dentro del SVG, encima del área: agranda el margen de arriba.
  const geometriaCon = (porFila: number, altoArea: number, ancho?: number) => {
    const arr = 8 + Math.ceil(series.length / porFila) * FILA_LEYENDA;
    return geometria({ ancho, alto: arr + altoArea + MARGENES.aba, margenes: { arr } });
  };
  const geo = geometriaCon(POR_FILA, ALTO_AREA);
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometriaCon(POR_FILA_ESTRECHA, ALTO_AREA_ESTRECHA, ANCHO_ESTRECHO);
  // La de una gráfica sola en una pantalla ancha.
  const geoPanoramica = geometriaCon(POR_FILA_PANORAMICA, ALTO_AREA_PANORAMICA, ANCHO_PANORAMICO);

  const datos = series.map((s) => {
    const serie = serieDe(s.puntos, magnitud);
    const estilo = ESTILOS_SERIE[s.indice % ESTILOS_SERIE.length];
    const banda = extremosDe(s.puntos, magnitud);
    const resumen = resumenSerie(serie);
    // Con la banda, el mínimo y el máximo del periodo son los de las lecturas, no los de las medias.
    const conBanda = banda?.filter((p) => p.v !== null) ?? [];
    if (resumen && conBanda.length > 0) {
      resumen.minimo = Math.min(...conBanda.map((p) => p.abajo));
      resumen.maximo = Math.max(...conBanda.map((p) => p.arriba));
    }
    return {
      ...s,
      estilo,
      serie,
      banda: conBanda.length > 0 ? banda : null,
      resumen,
      consigna: props.consigna === false ? null : consignaDe(s.puntos, magnitud),
      maximo: props.consigna === false ? null : maximoQueVentila(s.puntos, magnitud),
    };
  });
  const huecoMax = cubo_s * 3;
  const consignas = agruparLimites(datos.map((d) => d.consigna));
  const maximos = agruparLimites(datos.map((d) => d.maximo));
  const valores = [...(props.dominio ?? []), ...datos.flatMap((d) => valoresEje(d.puntos, magnitud, props.consigna !== false))];
  const conDatos = datos.some((d) => d.resumen !== null);
  const conBandas = datos.some((d) => d.banda !== null);
  const y = escalaY(valores, mag.minimoRango);

  const marcas = posicionarMarcas(props.marcas ?? [], desde_s, hasta_s, geo.x0, geo.anchoArea);
  const conUnidad = (v: number) => `${cifra(v, mag.decimales)}${sufijoUnidad(mag.unidad)}`;
  const idResumen = `resumen-${id}`;
  const idRecorte = `recorte-${id}`;
  const tipoConsigna = props.consigna === false ? "ninguna" : mag.consigna.tipo;
  const descripcionConsigna =
    tipoConsigna === "banda"
      ? datos.some((d) => d.maximo !== null)
        ? ", con la banda de consigna y el máximo que ventila"
        : ", con la banda de consigna"
      : tipoConsigna === "maximo" ? ", con el máximo de consigna" : "";
  // De quién es cada límite, por el valor con que acaba: dos que cambiaron en momentos distintos y
  // acaban igual comparten rótulo. Con una caja sola no hace falta decirlo.
  const limites: { tipo: "objetivo" | "maximo"; v: number; fin: number; nombres: string[] }[] = [];
  if (series.length > 1 && tipoConsigna !== "ninguna") {
    const grupos = [
      ...consignas.map((g) => ({ ...g, tipo: tipoConsigna === "banda" ? ("objetivo" as const) : ("maximo" as const) })),
      ...maximos.map((g) => ({ ...g, tipo: "maximo" as const })),
    ];
    for (const g of grupos) {
      const ultimo = g.puntos.findLast((p) => p.v !== null)!;
      const nombres = g.series.map((i) => datos[i].nombre);
      const igual = limites.find((l) => l.tipo === g.tipo && conUnidad(l.v) === conUnidad(ultimo.v as number));
      if (igual) {
        igual.nombres.push(...nombres);
        igual.fin = Math.max(igual.fin, ultimo.t);
      } else limites.push({ tipo: g.tipo, v: ultimo.v as number, fin: ultimo.t, nombres });
    }
  }
  const tabla = conDatos
    ? tablaSeries(
        datos.map((d) => d.serie),
        visible,
        cubo_s,
        zona,
      )
    : null;

  // Lo que se lee con el puntero o el teclado: un punto por cubo con algún dato, con el valor
  // de cada caja y, con la banda, su mínimo y su máximo.
  const porCaja = datos.map((d) => new Map(d.serie.flatMap((p) => (p.v === null ? [] : [[p.t, p.v] as const]))));
  const extremosPorCaja = datos.map((d) => new Map((d.banda ?? []).flatMap((p) => (p.v === null ? [] : [[p.t, p] as const]))));
  const instantes = [...new Set(porCaja.flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
  const ticks = marcasX(desde_s, hasta_s, zona);

  // El dibujo y su lectura en una geometría: la ancha, la estrecha del móvil o la panorámica.
  const dibujar = (geo: Geometria, variante: "ancha" | "estrecha" | "panoramica") => {
    const estrecha = variante === "estrecha";
    const px = escalaX(geo, desde_s, hasta_s);
    const py = escalaVertical(geo, y.min, y.max);
    // Cada punto representa su cubo: se dibuja en el centro.
    const xc = (t: number) => px(t + cubo_s / 2);
    const marcas = juntarAlertas(posicionarMarcas(props.marcas ?? [], desde_s, hasta_s, geo.x0, geo.anchoArea), zona);
    const rotulos: RotuloLimite[] = limites.map((l) => {
      const cifras = `${l.tipo === "maximo" ? "máx." : "objetivo"} ${conUnidad(l.v).replace(/,0+(?= |$)/, "")}`;
      return {
        tipo: l.tipo,
        x: px(Math.min(hasta_s, l.fin + cubo_s)),
        y: py(l.v),
        // Lo justo, para tapar poco: «máx. 75 %: caja1».
        texto: `${estrecha ? cifras.replace("objetivo", "obj.") : cifras}: ${nombresDeLimite(l.nombres, LETRAS_LIMITE[variante])}`,
        completo: `${cifras}: ${l.nombres.join(", ")}`,
      };
    });
    const porFila = { ancha: POR_FILA, estrecha: POR_FILA_ESTRECHA, panoramica: POR_FILA_PANORAMICA }[variante];
    // Recorte propio de cada variante: los SVG están en la misma página.
    const recorte = variante === "ancha" ? idRecorte : `${idRecorte}-${variante}`;
    const lectura: PuntoLectura[] = instantes.map((t) => ({
      x: redondear(xc(t)),
      titulo: fechaHora(t, zona),
      valores: datos.flatMap((d, i) => {
        const v = porCaja[i].get(t);
        const e = extremosPorCaja[i].get(t);
        const rango = e ? ` (${cifra(e.abajo, mag.decimales)}–${cifra(e.arriba, mag.decimales)})` : "";
        return v === undefined
          ? []
          : [{ texto: `${series.length > 1 ? `${d.nombre}: ` : ""}${conUnidad(v)}${rango}`, y: redondear(py(v)), clase: `serie-e${d.indice}` }];
      }),
    }));
    return {
      lectura: {
        puntos: lectura,
        distanciaMax: (cubo_s / duracion) * geo.anchoArea,
        marcas: marcas.map((m) => ({ x: redondear(m.x), texto: m.texto })),
      },
      nodo: (
        <>
          <defs>
            <clipPath id={recorte}>
              <rect x={geo.x0} y={geo.y0 - 4} width={geo.anchoArea} height={geo.altoArea + 8} />
            </clipPath>
          </defs>

          {/* La leyenda, dentro del SVG para que salga también en la imagen descargada. */}
          {datos.map((d, i) => {
            const x = geo.x0 + (i % porFila) * (geo.anchoArea / porFila);
            const yL = 12 + Math.floor(i / porFila) * FILA_LEYENDA;
            return (
              <g key={`l${d.indice}`}>
                {d.banda ? <rect className={`banda-extremos serie-e${d.indice}`} x={x} y={yL - 5} width={30} height={10} /> : null}
                <path className={`serie-explorador serie-e${d.indice}`} data-indice-serie={d.indice} d={`M${x},${yL}h30`} />
                <path className={`marcador-explorador serie-e${d.indice}`} d={trazoMarcador(d.indice, x + 15, yL)} />
                <text className="eje nombre-serie" x={x + 36} y={yL + 4}>
                  {nombreCorto(d.nombre, estrecha ? 16 : 26)}
                </text>
              </g>
            );
          })}

          <EjeY geo={geo} marcas={y.marcas} y={py} />
          <EjeX geo={geo} marcas={(estrecha ? aclararMarcas(ticks, 4) : ticks).map((t) => ({ v: t, texto: etiquetaTiempo(t, duracion, zona) }))} x={px} />

          <g clipPath={`url(#${recorte})`}>
            {consignas.map((g) => (
              <BandaConsigna
                key={`c${g.series[0]}`}
                tramos={tramos(g.puntos, huecoMax)}
                tipo={tipoConsigna}
                cubo_s={cubo_s}
                hasta_s={hasta_s}
                x={px}
                y={py}
              />
            ))}
            {/* El máximo que ventila, aparte de la banda. */}
            {maximos.map((g) => (
              <BandaConsigna key={`x${g.series[0]}`} tramos={tramos(g.puntos, huecoMax)} tipo="maximo" cubo_s={cubo_s} hasta_s={hasta_s} x={px} y={py} />
            ))}

            {/* La banda de cada caja, debajo de todas las líneas: ninguna media queda tapada. */}
            {datos.map((d) =>
              d.banda ? (
                <BandaExtremos
                  key={`b${d.indice}`}
                  tramos={tramos(d.banda, huecoMax)}
                  x={xc}
                  y={py}
                  className={`serie-e${d.indice}`}
                  datos={{ "data-banda-extremos": d.indice }}
                />
              ) : null,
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
                  <SerieLinea
                    tramos={partes}
                    x={xc}
                    y={py}
                    className={`serie-explorador serie-e${d.indice}`}
                    claseSuelto={null}
                    datos={{ "data-indice-serie": d.indice }}
                  />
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

          <MarcasVerticales geo={geo} marcas={marcas.map((m) => (m.cuantas > 1 ? m : { ...m, texto: `${m.texto}, ${fechaHora(m.t, zona)}` }))} />
          <RotulosLimite geo={geo} rotulos={rotulos} />

          {!conDatos ? <SinDatos geo={geo} /> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, "ancha");
  const estrecha = dibujar(geoEstrecha, "estrecha");
  const panoramica = props.sola ? dibujar(geoPanoramica, "panoramica") : null;

  return (
    <MarcoGrafica
      data-grafica-explorador
      data-varias-series={series.length > 1 ? "" : undefined}
      data-magnitud={magnitud}
      data-grafica={id}
      titulo={titulo}
      meta={mag.unidad}
      geo={geo}
      svg={{
        "aria-describedby": idResumen,
        "aria-label": conDatos
          ? `${titulo}: ${series.length === 1 ? `la línea de ${series[0].nombre}` : `una línea por caja (${series.map((s) => s.nombre).join(", ")})`}` +
            (conBandas ? ", cada una con la media y una banda del mínimo al máximo" : "") +
            descripcionConsigna +
            (marcas.length ? ` y ${marcas.length} ${marcas.length === 1 ? "marca" : "marcas"} del periodo` : "")
          : `${titulo}: sin datos en este periodo`,
      }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      panoramica={panoramica && { geo: geoPanoramica, lectura: panoramica.lectura, children: panoramica.nodo }}
      lectura={{
        ...ancha.lectura,
        nombre: `Leer los valores de ${titulo}`,
        inicio: "ultimo",
        cursor: props.cursor ? { grupo: props.cursor, desde_s, hasta_s } : undefined,
        zoom: props.hrefZoom ? { href: props.hrefZoom, desde_s, hasta_s } : undefined,
        descarga: {
          titulo: `${titulo}${mag.unidad ? ` (${mag.unidad})` : ""}, del ${fechaHora(desde_s, zona)} al ${fechaHora(hasta_s, zona)}`,
          archivo: `setops-${id}`,
        },
      }}
      despues={
        /* El mínimo, el máximo, la media y el último de cada serie: su texto alternativo (aria-describedby). */
        <Explicacion resumen="En cifras">
          <ul className="resumen-serie resumen-series" id={idResumen}>
            {datos.map((d) => (
              <li key={d.indice}>
                {d.nombre} (línea {d.estilo.trazo}, {d.estilo.marcador}):{" "}
                {d.resumen
                  ? `${d.banda ? "lecturas entre " : ""}mínimo ${conUnidad(d.resumen.minimo)}, máximo ${conUnidad(d.resumen.maximo)}, media ${conUnidad(d.resumen.media)}, último ${conUnidad(d.resumen.ultimo)}.`
                  : "sin datos en este periodo."}
              </li>
            ))}
            {limites.map((l) => (
              <li key={`${l.tipo}${l.v}`} data-limite-de={l.tipo}>
                {l.tipo === "maximo" ? "Máximo" : "Objetivo"} de {conUnidad(l.v)} al final de lo que se ve: {l.nombres.join(", ")}.
              </li>
            ))}
          </ul>
        </Explicacion>
      }
      tabla={
        tabla && tabla.filas.length ? (
          <TablaGrafica
            resumen={`Ver los datos en una tabla (media de ${tabla.nombre})`}
            etiqueta={`Tabla de ${titulo}`}
            caption={
              <>
                {titulo}: media de {tabla.nombre}{mag.unidad ? `, en ${mag.unidad}` : ""}. Horas en la zona {zona}.
              </>
            }
            columnas={[tabla.periodo === "hora" ? "Hora" : tabla.periodo === "dia" ? "Día" : "Mes", ...datos.map((d) => `${d.nombre}${mag.unidad ? ` (${mag.unidad})` : ""}`)]}
            filas={tabla.filas.map((f) => ({
              clave: f.t,
              cabecera: f.etiqueta,
              celdas: f.medias.map((v) => (v === null ? "sin dato" : cifra(v, mag.decimales))),
            }))}
          />
        ) : null
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}
