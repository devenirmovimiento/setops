// Gráfica de una medida del cultivo (altura, hojas, peso…: src/lib/medidas-cultivo.ts): una línea
// por ejemplar, con un marcador en cada medida, sobre las fases del cultivo, que van de fondo con
// su nombre. Debajo, en texto, la última medida y a qué ritmo cambia. La usan «Medidas» del
// cultivo y el explorador, donde comparte eje de tiempo y cursor con las del clima.
//
// SVG pintado en el servidor con `MarcoGrafica`: sin JavaScript se ve igual.

import type { FaseCultivo } from "@/lib/estadisticas";
import { ESTILOS_SERIE, type Ventana } from "@/lib/explorador";
import {
  ALTO_ESTRECHO,
  ANCHO_ESTRECHO,
  aclararMarcas,
  escalaVertical,
  escalaX,
  escalaY,
  etiquetaTiempo,
  fechaHora,
  geometria,
  marcasX,
  redondear,
  type Geometria,
  type PuntoLectura,
} from "@/lib/grafica";
import { cifraMedida, resumenLinea, textoCambioMedida, textoRitmo, valorConUnidad, type LineaMedida, type SerieMedida } from "@/lib/medidas-cultivo";
import { trazoMarcador } from "./grafica-explorador";
import { MarcoGrafica } from "./marco-grafica";
import { EjeX, EjeY, Leyenda, MuestraTrazo, SerieLinea, SinDatos, TablaGrafica } from "./primitivas-grafica";

/** Letras que caben, más o menos, por unidad de ancho del viewBox en el nombre de una fase. */
const ANCHO_LETRA = 7;

const nombreLinea = (l: LineaMedida, sola: boolean) => l.ejemplar ?? (sola ? "" : "Sin ejemplar");

/** «Planta 1: última 12,5 cm (3 dic, 10:00). +2 cm desde la anterior, a un ritmo de +1,4 cm a la semana.» */
function FraseLinea({ linea, unidad, zona, sola }: { linea: LineaMedida; unidad: string | null; zona: string; sola: boolean }) {
  const r = resumenLinea(linea);
  const primera = linea.puntos[0];
  const quien = nombreLinea(linea, sola);
  const total = textoRitmo(r.ritmoTotal, unidad);
  return (
    <li data-ritmo={r.ritmo ?? ""}>
      {quien ? `${quien}: ` : ""}
      <strong>{valorConUnidad(r.ultima.valor, unidad)}</strong> el {fechaHora(r.ultima.ts, zona)}.{" "}
      {r.anterior ? (
        <>
          {textoCambioMedida(r.anterior.valor, r.ultima.valor, unidad)} desde el {fechaHora(r.anterior.ts, zona)}: <strong>{textoRitmo(r.ritmo, unidad)}</strong>
          {total && r.anterior.id !== primera.id ? `; ${total} desde la primera` : ""}.
        </>
      ) : (
        "Con otra medida, un día después o más tarde, se verá a qué ritmo cambia."
      )}
    </li>
  );
}

export function GraficaMedida({
  id,
  serie,
  fases,
  visible,
  zona,
  titulo = serie.nombre,
  cursor,
  hrefZoom,
}: {
  /** Único en la página: de él salen los `id` del dibujo. */
  id: string;
  serie: SerieMedida;
  /** Las del diario (`fasesCultivo`), para el fondo. */
  fases: readonly FaseCultivo[];
  visible: Ventana;
  zona: string;
  titulo?: string;
  /** Grupo de gráficas que leen el mismo instante a la vez. */
  cursor?: string;
  hrefZoom?: string;
}) {
  const { desde_s, hasta_s } = visible;
  const { unidad } = serie;
  const sola = serie.lineas.length === 1;
  // Más ejemplares de los que se distinguen por el trazo: los demás, en la tabla.
  const lineas = serie.lineas.slice(0, ESTILOS_SERIE.length);
  const dentro = (t: number) => t >= desde_s && t <= hasta_s;
  const visibles = lineas.map((l) => l.puntos.filter((p) => dentro(p.ts)));
  const conDatos = visibles.some((v) => v.length > 0);
  // Los de justo antes y después también cuentan para la escala: la línea entra y sale por ellos.
  const valores = lineas.flatMap((l) =>
    l.puntos.filter((p, i) => dentro(p.ts) || (l.puntos[i + 1] && dentro(l.puntos[i + 1].ts)) || (i > 0 && dentro(l.puntos[i - 1].ts))).map((p) => p.valor),
  );
  const minimoRango = Math.max(unidad === null ? 4 : 0.4, Math.max(0, ...valores) * 0.1);
  const cruda = escalaY(valores, minimoRango);
  const y = cruda.min < 0 ? escalaY([0, ...valores, minimoRango], minimoRango) : cruda;
  const geo = geometria();
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const ticks = marcasX(desde_s, hasta_s, zona);
  const fondo = fases.filter((f) => f.hasta_s > desde_s && f.desde_s < hasta_s);
  const instantes = [...new Set(visibles.flatMap((v) => v.map((p) => p.ts)))].sort((a, b) => a - b);

  const dibujar = (g: Geometria, estrecha: boolean) => {
    const px = escalaX(g, desde_s, hasta_s);
    const py = escalaVertical(g, y.min, y.max);
    const recorte = `recorte-${id}${estrecha ? "-estrecha" : ""}`;
    const lectura: PuntoLectura[] = instantes.map((t) => ({
      x: redondear(px(t)),
      titulo: fechaHora(t, zona),
      valores: visibles.flatMap((v, i) =>
        v
          .filter((p) => p.ts === t)
          .slice(-1)
          .map((p) => ({ texto: `${sola ? "" : `${nombreLinea(lineas[i], sola)}: `}${valorConUnidad(p.valor, unidad)}`, y: redondear(py(p.valor)), clase: `serie-e${i}` })),
      ),
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: g.anchoArea },
      nodo: (
        <>
          <defs>
            <clipPath id={recorte}>
              <rect x={g.x0 - 4} y={g.y0 - 4} width={g.anchoArea + 8} height={g.altoArea + 8} />
            </clipPath>
          </defs>
          {fondo.map((f, i) => {
            const x = px(Math.max(desde_s, f.desde_s));
            const ancho = px(Math.min(hasta_s, f.hasta_s)) - x;
            return (
              <g key={f.desde_s} data-fase={f.nombre}>
                <title>{`Fase: ${f.nombre}, desde el ${fechaHora(f.desde_s, zona)}`}</title>
                <rect className={i % 2 ? "fondo-fase fondo-fase-par" : "fondo-fase"} x={redondear(x)} y={g.y0} width={redondear(ancho)} height={g.altoArea} />
                {ancho >= f.nombre.length * ANCHO_LETRA + 8 ? (
                  <text className="eje" x={redondear(x + 4)} y={g.y0 + 12}>
                    {f.nombre}
                  </text>
                ) : null}
              </g>
            );
          })}
          <EjeY geo={g} marcas={y.marcas.map((v) => ({ v, texto: cifraMedida(v) }))} y={py} />
          <EjeX geo={g} marcas={(estrecha ? aclararMarcas(ticks, 4) : ticks).map((t) => ({ v: t, texto: etiquetaTiempo(t, hasta_s - desde_s, zona) }))} x={px} />
          <g clipPath={`url(#${recorte})`}>
            {lineas.map((l, i) => (
              <g key={l.ejemplar ?? ""} data-serie={nombreLinea(l, sola)}>
                <SerieLinea
                  tramos={[l.puntos.map((p) => ({ t: p.ts, v: p.valor }))]}
                  x={px}
                  y={py}
                  className={`serie-explorador serie-e${i}`}
                  claseSuelto={null}
                  datos={{ "data-indice-serie": i }}
                />
                {visibles[i].map((p) => (
                  <path key={p.id} className={`marcador-explorador serie-e${i}`} d={trazoMarcador(i, px(p.ts), py(p.valor))} data-medida={p.id} />
                ))}
              </g>
            ))}
          </g>
          {conDatos ? null : <SinDatos geo={g}>Sin medidas en este periodo</SinDatos>}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  const filas = serie.lineas
    .flatMap((l) => l.puntos.map((p, i) => ({ l, p, previo: l.puntos[i - 1] })))
    .filter(({ p }) => dentro(p.ts))
    .sort((a, b) => a.p.ts - b.p.ts || a.p.id - b.p.id);

  return (
    <MarcoGrafica
      data-grafica-medida={serie.clave}
      data-grafica={id}
      titulo={titulo}
      meta={unidad}
      antes={
        sola ? null : (
          <Leyenda
            entradas={lineas.map((l, i) => ({
              clave: l.ejemplar ?? "",
              muestra: <MuestraTrazo className={`serie-explorador serie-e${i}`} />,
              texto: `${nombreLinea(l, sola)} (línea ${ESTILOS_SERIE[i].trazo}, ${ESTILOS_SERIE[i].marcador})`,
            }))}
          />
        )
      }
      geo={geo}
      svg={{
        "aria-describedby": `resumen-${id}`,
        "aria-label": conDatos
          ? `${titulo}: ${sola ? "una línea" : "una línea por ejemplar"}${fondo.length > 0 ? `, sobre las fases del cultivo (${fondo.map((f) => f.nombre).join(", ")})` : ""}`
          : `${titulo}: sin medidas en este periodo`,
      }}
      lectura={{
        ...ancha.lectura,
        nombre: `Leer los valores de ${titulo}`,
        inicio: "ultimo",
        cursor: cursor ? { grupo: cursor, desde_s, hasta_s } : undefined,
        zoom: hrefZoom ? { href: hrefZoom, desde_s, hasta_s } : undefined,
        descarga: { titulo: `${titulo}${unidad ? ` (${unidad})` : ""}, del ${fechaHora(desde_s, zona)} al ${fechaHora(hasta_s, zona)}`, archivo: `setops-${id}` },
      }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <ul className="resumen-serie resumen-series" id={`resumen-${id}`} data-resumen-medida>
          {serie.lineas.map((l) => (
            <FraseLinea key={l.ejemplar ?? ""} linea={l} unidad={unidad} zona={zona} sola={sola} />
          ))}
        </ul>
      }
      tabla={
        filas.length > 0 ? (
          <TablaGrafica
            resumen="Ver las medidas en una tabla"
            etiqueta={`Tabla de ${titulo}`}
            caption={
              <>
                {titulo}
                {unidad ? `, en ${unidad}` : ""}. Horas en la zona {zona}.
              </>
            }
            columnas={["Cuándo", ...(sola ? [] : ["Ejemplar"]), titulo, "Cambio"]}
            filas={filas.map(({ l, p, previo }) => ({
              clave: p.id,
              cabecera: fechaHora(p.ts, zona),
              celdas: [...(sola ? [] : [nombreLinea(l, sola)]), cifraMedida(p.valor), previo ? textoCambioMedida(previo.valor, p.valor, null) : "—"],
            }))}
          />
        ) : null
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}
