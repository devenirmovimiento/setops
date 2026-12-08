// Gráfica de histórico en SVG, generada en el servidor (sin librerías). Encima, una capa
// cliente opcional (lectura-grafica.tsx) da la hora y el valor del punto bajo el puntero;
// sin JavaScript la gráfica es la misma. Dibuja la serie medida y, superpuesta, la consigna: una banda
// objetivo ± banda (humedad y temperatura) o una línea de máximo (CO₂). Debajo, una
// franja por cada actuador que actúa sobre esa magnitud, con la fracción de cada cubo
// en que estuvo encendido (altura de la barra), y un resumen en texto. Para quien no ve
// la gráfica: mínimo, máximo, media y último valor del rango en texto, y una tabla
// desplegable con la media de cada hora. Además de un campo del histórico, puede dibujar
// una serie ya calculada (el VPD, src/lib/psicrometria.ts), y la consigna puede faltar.
// Puede llevar una segunda serie (la temperatura del sustrato junto a la del aire), con
// otro trazo y una leyenda en texto: solo se dibuja si tiene algún dato en el periodo. Los cambios de fase y las cosechas del diario
// de cultivo van como líneas verticales, también listadas en texto; igual los reinicios de
// la placa en la gráfica de su señal WiFi (bloque «Salud» de /placas/<id>).

import {
  escalaY,
  etiquetaX,
  fechaHora,
  marcasX,
  porcentajeActividad,
  posicionarMarcas,
  resumenActividad,
  resumenSerie,
  caminoEscalones,
  tramos,
  tramosActividad,
  valoresPorHora,
  type MarcaGrafica,
  type PuntoSerie,
} from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { LecturaGrafica } from "./lectura-grafica";
import { Plegable } from "./plegable";
import { Explicacion } from "./compartidos";

type CampoValor = "humedad_pct" | "co2_ppm" | "temperatura_c";

export type Consigna =
  | { tipo: "banda"; objetivo: keyof PuntoHistorico; banda: keyof PuntoHistorico }
  | { tipo: "maximo"; maximo: keyof PuntoHistorico }
  /** Magnitud sin consigna propia (el VPD): solo la serie. */
  | { tipo: "ninguna" };

type CampoActividad = "atomizador_a_on" | "atomizador_b_on" | "ventilador_on" | "calentador_on";

/**
 * Actuador cuya actividad se dibuja en una franja bajo la gráfica: una de las cuatro de
 * siempre por su `campo`, o una salida añadida por su id (`salida`, de `PuntoHistorico.salidas`).
 */
export interface ActuadorFranja {
  campo?: CampoActividad;
  salida?: string;
  /** Nombre completo, para el resumen: «Atomizador A». */
  nombre: string;
  /** Etiqueta corta del margen izquierdo: «Atom. A». */
  corto: string;
  /** Verbo en pasado: «ha nebulizado». */
  verbo: string;
}

/**
 * Qué se dibuja: un campo del histórico, o una serie ya calculada con un `id` propio (para
 * el id del resumen en texto, que tiene que ser único en la página).
 */
type Datos = { campo: CampoValor; serie?: never; id?: never } | { campo?: never; serie: PuntoSerie[]; id: string };

type Props = Datos & {
  titulo: string;
  unidad: string;
  decimales: number;
  /** Rango mínimo del eje Y, para que el ruido no parezca una montaña. */
  minimoRango: number;
  consigna: Consigna;
  puntos: PuntoHistorico[];
  desde_s: number;
  hasta_s: number;
  cubo_s: number;
  /** Clase de color: `hr`, `co2` o `temp`. */
  tono: string;
  /** Zona horaria IANA de las horas del eje X (`zonaHoraria()`). */
  zona: string;
  /**
   * Actuadores instalados cuya actividad se muestra debajo. Los que no tienen ningún dato
   * en el periodo (filas antiguas, o no instalado entonces) no tienen franja.
   */
  actuadores?: ActuadorFranja[];
  /** Cambios de fase y cosechas de los cultivos de la estación: líneas verticales. */
  marcas?: MarcaGrafica[];
  /** De dónde salen las marcas, para el texto alternativo. Por defecto, «Diario». */
  tituloMarcas?: string;
  /** Frase que explica la magnitud, bajo el título. */
  nota?: string;
  /**
   * Segunda serie, en la misma escala: `campo` del histórico, su nombre para la leyenda
   * («Sustrato») y el de la serie principal («Aire»). Sin ningún dato en el periodo (la
   * caja no lleva esa sonda) no sale ni la línea ni la leyenda.
   */
  segunda?: { campo: "sustrato_c"; nombre: string; nombrePrincipal: string };
};

const ANCHO = 720;
const ALTO = 220;
const M = { izq: 52, der: 12, arr: 10, aba: 26 };
/** Alto de cada franja de actividad y separación entre franjas. */
const FRANJA = 16;
const SEP_FRANJA = 6;

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

/** Etiqueta del eje Y: sin decimales si es entera, con uno o dos si los tiene. */
function fmtEje(v: number): string {
  if (v % 1 === 0) return fmt(v, 0);
  return fmt(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? 1 : 2);
}

/** Solo los puntos con dato: lo que viaja al navegador para la capa de lectura. */
function conValor(serie: PuntoSerie[]): PuntoSerie[] {
  return serie.filter((p) => p.v !== null && Number.isFinite(p.v));
}

export function Grafica(props: Props) {
  const { titulo, unidad, decimales, minimoRango, consigna, puntos, desde_s, hasta_s, cubo_s, tono, zona } = props;
  const actuadores = props.actuadores ?? [];
  const valor = (p: PuntoHistorico, k: keyof PuntoHistorico) => p[k] as number | null;

  const campo = props.campo;
  const serie: PuntoSerie[] = campo !== undefined ? puntos.map((p) => ({ t: p.t, v: valor(p, campo) })) : props.serie;
  const limites: { t: number; v: number | null; arriba: number; abajo: number }[] = puntos.map((p) => {
    if (consigna.tipo === "ninguna") return { t: p.t, v: null, arriba: 0, abajo: 0 };
    if (consigna.tipo === "banda") {
      const o = valor(p, consigna.objetivo);
      const b = valor(p, consigna.banda);
      return o === null || b === null ? { t: p.t, v: null, arriba: 0, abajo: 0 } : { t: p.t, v: o, arriba: o + b, abajo: o - b };
    }
    const m = valor(p, consigna.maximo);
    return { t: p.t, v: m, arriba: m ?? 0, abajo: m ?? 0 };
  });

  const serieSegunda: PuntoSerie[] = props.segunda
    ? puntos.map((p) => ({ t: p.t, v: valor(p, props.segunda!.campo) }))
    : [];
  const resumenSegunda = resumenSerie(serieSegunda);
  const segunda = props.segunda && resumenSegunda ? props.segunda : null;

  const huecoMax = cubo_s * 3;
  const tramosSegunda = segunda ? tramos(serieSegunda, huecoMax) : [];
  const tramosSerie = tramos(serie, huecoMax);
  const tramosConsigna = tramos(limites, huecoMax);
  const conDatos = tramosSerie.length > 0;

  const valores = [
    ...serie.flatMap((p) => (p.v === null ? [] : [p.v])),
    ...(segunda ? serieSegunda.flatMap((p) => (p.v === null ? [] : [p.v])) : []),
    ...limites.flatMap((l) => (l.v === null ? [] : [l.arriba, l.abajo])),
  ];
  const y = escalaY(valores, minimoRango);
  const ancho = ANCHO - M.izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const px = (t: number) => M.izq + ((t - desde_s) / (hasta_s - desde_s)) * ancho;
  const py = (v: number) => M.arr + (1 - (v - y.min) / (y.max - y.min)) * alto;
  // Cada punto representa su cubo: se dibuja en el centro.
  const xc = (t: number) => px(Math.min(hasta_s, t + cubo_s / 2));
  const linea = (ps: { t: number; v: number | null }[]) =>
    ps.map((p, i) => `${i ? "L" : "M"}${xc(p.t).toFixed(1)},${py(p.v as number).toFixed(1)}`).join("");
  // La consigna, en escalones: cada punto vale para todo su cubo (src/lib/grafica.ts).
  const escalon = <P extends { t: number }>(tr: P[], valor: (p: P) => number, o?: { inverso?: boolean; continuar?: boolean }) =>
    caminoEscalones(tr, valor, cubo_s, hasta_s, px, py, o);

  const ultimo = [...serie].reverse().find((p) => p.v !== null);
  const resumen = resumenSerie(serie);
  const porHora = valoresPorHora(serie, zona);
  const porHoraSegunda = new Map(segunda ? valoresPorHora(serieSegunda, zona).map((f) => [f.t, f.media]) : []);
  const descripcionSegunda = segunda
    ? `, con ${segunda.nombrePrincipal.toLowerCase()} en línea continua y ${segunda.nombre.toLowerCase()} en línea de raya y punto`
    : "";
  const idResumen = `resumen-${campo ?? props.id}`;
  const conUnidad = (v: number) => `${fmt(v, decimales)} ${unidad}`;
  const frase = (r: typeof resumen) =>
    r
      ? `En el periodo: mínimo ${conUnidad(r.minimo)}, máximo ${conUnidad(r.maximo)}, ` +
        `media ${conUnidad(r.media)}, último ${conUnidad(r.ultimo)}.`
      : "Sin datos en este periodo.";
  // Un solo texto: con dos series, cada frase dice de cuál habla.
  const textoResumen = segunda
    ? `${segunda.nombrePrincipal}. ${frase(resumen)} ${segunda.nombre}. ${frase(resumenSegunda)}`
    : frase(resumen);
  const mx = marcasX(desde_s, hasta_s, zona);
  const conHora = hasta_s - desde_s <= 2 * 86_400;
  const descripcionConsigna =
    consigna.tipo === "banda" ? " con banda de consigna" : consigna.tipo === "maximo" ? " con máximo de consigna" : "";

  // Franjas de actividad: solo de los actuadores con algún dato en el periodo.
  const franjas = actuadores.flatMap((a) => {
    const fracciones = puntos.map((p) => ({
      t: p.t,
      f: a.campo !== undefined ? valor(p, a.campo) : (p.salidas?.[a.salida ?? ""] ?? null),
    }));
    const resumen = resumenActividad(fracciones, cubo_s);
    if (resumen.fraccion === null) return [];
    const texto =
      `${a.nombre}: ${a.verbo} el ${porcentajeActividad(resumen.fraccion)} del tiempo` +
      (resumen.ciclos === null ? "" : `; ${resumen.ciclos} ${resumen.ciclos === 1 ? "ciclo" : "ciclos"}`);
    return [{ ...a, tramos: tramosActividad(fracciones, cubo_s), texto }];
  });
  // Las franjas van entre el área de la gráfica y las etiquetas del eje X.
  const yFranja = (i: number) => ALTO - M.aba + SEP_FRANJA + i * (FRANJA + SEP_FRANJA);
  const altoTotal = ALTO + franjas.length * (FRANJA + SEP_FRANJA);
  const etiquetaFranjas = franjas.length ? `. Actividad: ${franjas.map((f) => f.texto).join(". ")}` : "";
  const marcas = posicionarMarcas(props.marcas ?? [], desde_s, hasta_s, M.izq, ancho).map((m) => ({
    ...m,
    texto: `${m.etiqueta}, ${fechaHora(m.t, zona)}`,
  }));
  const etiquetaMarcas = marcas.length ? `. ${props.tituloMarcas ?? "Diario"}: ${marcas.map((m) => m.texto).join(". ")}` : "";

  return (
    <figure className={`grafica ${tono}`} data-grafica-lineas={tono}>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        {ultimo ? (
          <span className="meta">
            último promedio {fmt(ultimo.v as number, decimales)} {unidad}
          </span>
        ) : null}
      </figcaption>
      {props.nota ? (
        <Explicacion resumen="Qué es">
          <p className="meta nota-grafica">{props.nota}</p>
        </Explicacion>
      ) : null}
      <LecturaGrafica
        geometria={{
          ancho: ANCHO,
          alto: altoTotal,
          x0: M.izq,
          x1: ANCHO - M.der,
          y0: M.arr,
          y1: ALTO - M.aba,
          desde_s,
          hasta_s,
          cubo_s,
          min: y.min,
          max: y.max,
        }}
        serie={conValor(serie)}
        segunda={
          segunda
            ? { serie: conValor(serieSegunda), nombre: segunda.nombre, nombrePrincipal: segunda.nombrePrincipal }
            : undefined
        }
        unidad={unidad}
        decimales={decimales}
        zona={zona}
      >
        <svg
          viewBox={`0 0 ${ANCHO} ${altoTotal}`}
          role="img"
          aria-describedby={idResumen}
          aria-label={
            (conDatos || segunda
              ? `${titulo}: histórico${descripcionConsigna}${descripcionSegunda}`
              : `${titulo}: sin datos en este periodo`) +
            etiquetaFranjas +
            etiquetaMarcas
          }
        >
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
              <line className="rejilla" x1={px(t)} x2={px(t)} y1={M.arr} y2={ALTO - M.aba} />
              <text className="eje" x={px(t)} y={altoTotal - 8} textAnchor="middle">
                {etiquetaX(t, conHora, zona)}
              </text>
            </g>
          ))}

          {tramosConsigna.map((tr, i) =>
            consigna.tipo === "banda" ? (
              <g key={`c${i}`}>
                <path
                  className="banda" data-consigna="banda"
                  d={
                    escalon(tr, (p) => p.arriba) + escalon(tr, (p) => p.abajo, { inverso: true, continuar: true }) + "Z"
                  }
                />
                <path className="objetivo" data-consigna="objetivo" d={escalon(tr, (p) => p.v as number)} />
              </g>
            ) : consigna.tipo === "maximo" ? (
              <path key={`c${i}`} className="maximo" data-consigna="maximo" d={escalon(tr, (p) => p.v as number)} />
            ) : null,
          )}

          {tramosSerie.map((tr, i) =>
            tr.length === 1 ? (
              <circle key={`s${i}`} className="punto-serie" cx={xc(tr[0].t)} cy={py(tr[0].v as number)} r={2} />
            ) : (
              <path key={`s${i}`} className="serie" d={linea(tr)} data-serie="principal" />
            ),
          )}

          {tramosSegunda.map((tr, i) =>
            tr.length === 1 ? (
              <circle key={`g${i}`} className="punto-serie" cx={xc(tr[0].t)} cy={py(tr[0].v as number)} r={2} />
            ) : (
              <path key={`g${i}`} className="serie serie-segunda" d={linea(tr)} data-serie="segunda" />
            ),
          )}

          {marcas.map((m, i) => (
            <g key={`m${i}`} className={`marca-cultivo marca-${m.tipo}`} data-marca={m.tipo} data-t={m.t}>
              <title>{m.texto}</title>
              <line x1={m.x.toFixed(1)} x2={m.x.toFixed(1)} y1={M.arr} y2={ALTO - M.aba} />
              {m.tipo === "cosecha" ? (
                <circle cx={m.x.toFixed(1)} cy={M.arr + 3} r={3} />
              ) : m.tipo === "reinicio" ? (
                <path d={`M${m.x.toFixed(1)},${M.arr}l3.5,3.5l-3.5,3.5l-3.5,-3.5z`} />
              ) : (
                <path d={`M${(m.x - 3.5).toFixed(1)},${M.arr}h7l-3.5,6z`} />
              )}
            </g>
          ))}

          {franjas.map((f, i) => {
            const y0 = yFranja(i);
            return (
              <g key={f.campo ?? f.salida} className="franja-actividad" data-franja-actividad={f.campo ?? f.salida}>
                <title>{f.texto}</title>
                <text className="eje" x={M.izq - 6} y={y0 + FRANJA - 4} textAnchor="end">
                  {f.corto}
                </text>
                <rect className="fondo-franja" x={M.izq} y={y0} width={ancho} height={FRANJA} />
                {f.tramos.map((tr) => {
                  const x0 = px(Math.max(desde_s, tr.desde));
                  const x1 = px(Math.min(hasta_s, tr.hasta));
                  const h = FRANJA * tr.fraccion;
                  return (
                    <rect
                      key={tr.desde}
                      className="actividad"
                      x={x0.toFixed(1)}
                      y={(y0 + FRANJA - h).toFixed(1)}
                      width={Math.max(0.8, x1 - x0).toFixed(1)}
                      height={h.toFixed(1)}
                    />
                  );
                })}
              </g>
            );
          })}

          {!conDatos && !segunda ? (
            <text className="sin-datos" x={M.izq + ancho / 2} y={M.arr + alto / 2} textAnchor="middle">
              Sin datos en este periodo
            </text>
          ) : null}
        </svg>
      </LecturaGrafica>
      {segunda ? (
        <ul className="leyenda-comparar leyenda-series" data-leyenda-series>
          <li>
            <svg className="muestra-trazo" viewBox="0 0 36 10" width="36" height="10" aria-hidden="true">
              <path className="serie" d="M0,5H36" />
            </svg>
            {segunda.nombrePrincipal} (línea continua)
          </li>
          <li>
            <svg className="muestra-trazo" viewBox="0 0 36 10" width="36" height="10" aria-hidden="true">
              <path className="serie serie-segunda" d="M0,5H36" />
            </svg>
            {segunda.nombre} (raya y punto)
          </li>
        </ul>
      ) : null}
      {/* El mínimo, el máximo, la media y el último, y lo que trabajó cada salida: su texto
          alternativo (aria-describedby), tras un «?» en las vistas que pliegan las explicaciones.
          Sin nada que contar, «Sin datos» a la vista: no hay cifras que plegar. */}
      {!conDatos && !segunda && franjas.length === 0 ? (
        <p className="resumen-serie" id={idResumen}>
          {textoResumen}
        </p>
      ) : (
        <Explicacion resumen="En cifras">
          <p className="resumen-serie" id={idResumen}>
            {textoResumen}
          </p>
          {franjas.length ? (
            <ul className="resumen-actividad">
              {franjas.map((f) => (
                <li key={f.campo ?? f.salida}>{f.texto}</li>
              ))}
            </ul>
          ) : null}
        </Explicacion>
      )}
      {marcas.length ? (
        <ul className="resumen-actividad resumen-marcas">
          {marcas.map((m, i) => (
            <li key={i} className={`marca-${m.tipo}`}>
              {m.texto}
            </li>
          ))}
        </ul>
      ) : null}
      {porHora.length ? (
        <Plegable className="tabla-grafica" resumen="Ver los datos en una tabla (media de cada hora)">
          {/* Desplazable con el teclado: recibe el foco. */}
          <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Tabla de ${titulo}`}>
            <table>
              <caption>
                {titulo}: media de cada hora, en {unidad}. Horas en la zona {zona}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Hora</th>
                  <th scope="col">
                    {segunda ? segunda.nombrePrincipal : titulo} ({unidad})
                  </th>
                  {segunda ? (
                    <th scope="col">
                      {segunda.nombre} ({unidad})
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {porHora.map((f) => (
                  <tr key={f.t}>
                    <th scope="row">{fechaHora(f.t, zona)}</th>
                    <td>{f.media === null ? "sin dato" : fmt(f.media, decimales)}</td>
                    {segunda ? (
                      <td>
                        {(porHoraSegunda.get(f.t) ?? null) === null ? "sin dato" : fmt(porHoraSegunda.get(f.t)!, decimales)}
                      </td>
                    ) : null}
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
