// Actividad de los actuadores, agua y energía (src/lib/actividad.ts): el bloque «Actividad»
// del histórico de una estación y del explorador de gráficas. Una tabla con lo que trabajó
// cada salida en el periodo (tiempo encendida, encendidos, ciclo de trabajo y duración
// media, y la potencia o el brillo medio de las reguladas por PWM) y lo que gastó estimado, las señales que destacar, lo que dura el depósito, el
// reparto por cultivo y, por día, una gráfica de barras de cada salida (y de la energía y
// el agua si hay con qué estimarlas), con su tabla. Todo en el servidor, con `MarcoGrafica`
// como las demás gráficas. Lo estimado lleva siempre su dato de partida a la vista («a 24 W»).

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import {
  consumoDe,
  datoDePartida,
  datosDePartida,
  esAtomizador,
  llevaAgua,
  hayConsumo,
  potenciaMedia,
  textoAgua,
  textoCoste,
  textoDia,
  textoEnergia,
  textoTiempo,
  vaRegulada,
  type CifrasSalida,
  type ResumenActividad,
} from "@/lib/actividad";
import { funcionDe } from "@/lib/api-estacion/composicion";
import { nombreSalida, type FuncionSalida } from "@/lib/api-estacion/tipos";
import { tipoDeLuz } from "@/lib/tipos-luz";
import { ANCHO_ESTRECHO, MARGENES, escalaVertical, geometria, redondear, type Geometria, type PuntoLectura } from "@/lib/grafica";
import { MarcoGrafica } from "./marco-grafica";
import { Barras, EjeX, EjeY, LineaBase, SinDatos, TablaGrafica } from "./primitivas-grafica";
import { Explicacion } from "./compartidos";
import { Aviso, ListaAvisos } from "./aviso";
import { EstadoVacio } from "./compartidos";
import { TablaDatos, type ColumnaTabla } from "./tabla";

/** Tono de las barras de cada salida: el de la magnitud que mueve (por su función) o, en una luz de color, el suyo. */
const TONO: Partial<Record<FuncionSalida, string>> = { humedad: "hr", extraccion: "co2", recirculacion: "co2", calor: "temp", rellenado: "hr", riego: "hr", secado: "hr", frio: "temp", co2: "co2" };

function tonoDe(id: string, r: ResumenActividad): string | undefined {
  const funcion = funcionDe(id, r.funciones[id]);
  const tipo = funcion === "luz" ? tipoDeLuz(id) : null;
  return tipo ? `luz-${tipo}` : funcion === null ? undefined : TONO[funcion];
}

function porcentaje(ciclo: number): string {
  if (ciclo <= 0) return "0 %";
  if (ciclo < 0.01) return "menos del 1 %";
  if (ciclo > 0.99 && ciclo < 1) return "más del 99 %";
  return `${Math.round(ciclo * 100)} %`;
}

function numero(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

// --- Gráfica de barras por día --------------------------------------------------------------

/** Techo redondo del eje. */
function techo(v: number): number {
  if (v <= 0) return 1;
  const potencia = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 2, 4, 5, 10]) if (v <= f * potencia) return f * potencia;
  return 10 * potencia;
}

export interface BarraDia {
  /** `AAAA-MM-DD`. */
  dia: string;
  /** `null` = sin dato ese día. */
  valor: number | null;
}

/**
 * Una barra por día con el valor de cada uno. `formato` escribe un valor con su unidad;
 * `tono` da el color (hr, co2, temp…). Los valores, en la tabla por día del bloque.
 */
export function GraficaBarrasDias({
  id,
  titulo,
  unidad,
  barras,
  formato,
  tono,
  nota,
  suma = true,
}: {
  id: string;
  titulo: string;
  unidad: string;
  barras: BarraDia[];
  formato: (v: number) => string;
  tono?: string;
  nota?: ReactNode;
  /** Los días se suman (horas, energía); `false` en una media, que da su media de los días. */
  suma?: boolean;
}) {
  const conDato = barras.filter((b): b is { dia: string; valor: number } => b.valor !== null);
  const yMax = techo(Math.max(0, ...conDato.map((b) => b.valor)));
  const marcas = [0, yMax / 2, yMax];
  // El margen izquierdo, a la medida del rótulo más largo del eje (unos 7 unidades por letra;
  // en la estrecha del móvil, con la letra en más unidades, 9).
  const letras = Math.max(...marcas.map((v) => formato(v).length));
  const geo = geometria({ alto: 180, margenes: { izq: Math.max(MARGENES.izq, 12 + 7 * letras), arr: 14 } });
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: 230, margenes: { izq: Math.max(MARGENES.izq, 12 + 9 * letras), arr: 14 } });
  const idResumen = `resumen-${id}`;
  const total = conDato.reduce((s, b) => s + b.valor, 0);
  const mayor = conDato.reduce<{ dia: string; valor: number } | null>((m, b) => (m === null || b.valor > m.valor ? b : m), null);
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil.
  const dibujar = (geo: Geometria, estrecha: boolean) => {
    const paso = geo.anchoArea / Math.max(1, barras.length);
    const enY = escalaVertical(geo, 0, yMax);
    const py = (v: number) => enY(Math.min(v, yMax));
    const centro = (i: number) => geo.x0 + i * paso + paso / 2;
    // Como mucho unas ocho fechas en el eje (cuatro en la estrecha).
    const cada = Math.max(1, Math.ceil(barras.length / (estrecha ? 4 : 8)));
    // Lo que se lee con el puntero o el teclado: un punto por día, en el centro de su barra.
    const lectura: PuntoLectura[] = barras.map((b, i) => ({
      x: redondear(centro(i)),
      titulo: textoDia(b.dia),
      valores: [b.valor === null ? { texto: "sin dato" } : { texto: formato(b.valor), y: redondear(py(b.valor)) }],
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: paso / 2 },
      nodo: (
        <>
          <EjeY geo={geo} marcas={marcas.map((v) => ({ v, texto: formato(v) }))} y={py} />
          <Barras
            className="barra-dia"
            barras={barras.flatMap((b, i) =>
              b.valor !== null && b.valor > 0
                ? [
                    {
                      clave: b.dia,
                      x: geo.x0 + i * paso + Math.min(1, paso * 0.1),
                      y: py(b.valor),
                      ancho: Math.max(1, paso - Math.min(2, paso * 0.2)),
                      alto: Math.max(1, geo.y1 - py(b.valor)),
                      titulo: `${textoDia(b.dia)}: ${formato(b.valor)}`,
                    },
                  ]
                : [],
            )}
          />
          <EjeX
            geo={geo}
            rejilla={false}
            marcas={barras.flatMap((b, i) => (i % cada === 0 ? [{ v: i, texto: textoDia(b.dia) }] : []))}
            x={centro}
          />
          <LineaBase geo={geo} className="base-barras" />
          {conDato.length === 0 ? <SinDatos geo={geo} /> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  return (
    <MarcoGrafica
      className={["grafica-barras", tono].filter(Boolean).join(" ")}
      data-grafica={id}
      data-grafica-barras
      titulo={titulo}
      meta={unidad}
      geo={geo}
      svg={{
        "aria-describedby": idResumen,
        "aria-label": conDato.length > 0 ? `${titulo}: una barra por día` : `${titulo}: sin datos en este periodo`,
      }}
      lectura={{ ...ancha.lectura, nombre: `Leer los valores de ${titulo}` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <p className="resumen-serie" id={idResumen}>
          {conDato.length === 0
            ? "Sin datos en este periodo."
            : `${conDato.length} ${conDato.length === 1 ? "día" : "días"} con dato; ${suma ? `en total ${formato(total)}` : `de media ${formato(total / conDato.length)}`}${
                mayor && mayor.valor > 0 ? `, el que más el ${textoDia(mayor.dia)} (${formato(mayor.valor)})` : ""
              }.`}
          {nota ? <> {nota}</> : null}
        </p>
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}

// --- Bloque «Actividad» ---------------------------------------------------------------------

/** Lo que le toca a un cultivo de lo que gastó la caja (src/lib/actividad-datos.ts). */
export interface CultivoActividad {
  id: number;
  nombre: string;
  energia_kwh: number | null;
  agua_l: number | null;
  coste: number | null;
  compartido: boolean;
}

/** Celda de una estimación: el valor y, debajo, de dónde sale. */
function Estimada({ valor, partida }: { valor: string | null; partida: string | null }) {
  if (valor === null || partida === null) return <>—</>;
  // Un solo elemento: en la ficha del móvil la celda es flex y el valor no debe partirse del dato.
  return (
    <span>
      ≈ {valor}
      <small className="dato-partida" data-dato-partida>{partida}</small>
    </span>
  );
}

/** Las columnas de la tabla de lo que trabajó cada salida: la `Tabla` común (tabla.tsx). */
function columnasSalidas(r: ResumenActividad): ColumnaTabla<string>[] {
  const cifras = (id: string): CifrasSalida => r.total.salidas[id]!;
  return [
    { id: "salida", titulo: "Salida", cabeceraDeFila: true, celda: (id) => nombreSalida(id) },
    { id: "encendida", titulo: "Encendida", numerica: true, celda: (id) => textoTiempo(cifras(id).encendido_s) },
    {
      id: "encendidos",
      titulo: "Encendidos",
      numerica: true,
      celda: (id) => {
        const c = cifras(id);
        return (
          <span>
            {c.encendidos === null ? "—" : c.encendidos}
            {c.encendidos_parcial ? <small className="dato-partida">de lo que queda por minuto</small> : null}
          </span>
        );
      },
    },
    {
      id: "ciclo",
      titulo: "Ciclo de trabajo",
      numerica: true,
      celda: (id) => {
        const ciclo = cifras(id).ciclo;
        return ciclo === null ? "—" : porcentaje(ciclo);
      },
    },
    {
      id: "media",
      titulo: "Duración media",
      numerica: true,
      celda: (id) => {
        const media = cifras(id).media_s;
        return media === null ? "—" : textoTiempo(media);
      },
    },
    // Solo si alguna fue por debajo del 100 %: el brillo de la luz o la potencia de un ventilador.
    ...(r.salidas.some((id) => vaRegulada(cifras(id)))
      ? [
          {
            id: "potencia",
            titulo: "Potencia media",
            numerica: true,
            celda: (id: string) => {
              const media = potenciaMedia(cifras(id));
              return media === null || !vaRegulada(cifras(id)) ? "—" : porcentaje(media);
            },
          },
        ]
      : []),
    {
      id: "energia",
      titulo: "Energía (estimada)",
      numerica: true,
      celda: (id) => {
        const c = cifras(id);
        return (
          <Estimada
            valor={c.energia_kwh === null ? null : textoEnergia(c.energia_kwh)}
            partida={datoDePartida(id, consumoDe(r.consumo, id), "energia", r.funciones[id] ?? null)}
          />
        );
      },
    },
    {
      id: "agua",
      titulo: "Agua (estimada)",
      numerica: true,
      celda: (id) => {
        const c = cifras(id);
        const funcion = r.funciones[id] ?? null;
        return llevaAgua(id, funcion) ? (
          <Estimada valor={c.agua_l === null ? null : textoAgua(c.agua_l)} partida={datoDePartida(id, consumoDe(r.consumo, id), "agua", funcion)} />
        ) : (
          "—"
        );
      },
    },
  ];
}

/**
 * Lo que trabajó cada salida de una caja en un periodo. `id` va delante de los `id` de sus
 * gráficas (único en la página); `enlaceConsumo`, a donde se ponen la potencia y el caudal
 * («Placa y composición» de la caja); `deposito`, lo que dura el depósito (de Mantenimiento).
 */
export function BloqueActividad({
  id,
  actividad: r,
  enlaceConsumo,
  deposito,
  deposito_h = null,
  cultivos,
  graficas = true,
  etiqueta = "Actividad de cada salida",
}: {
  id: string;
  actividad: ResumenActividad;
  enlaceConsumo?: string;
  deposito?: { horas: number; horasAlDia: number; dias: number } | null;
  /** Horas de atomizador que aguanta el depósito, puestas en Mantenimiento. */
  deposito_h?: number | null;
  cultivos?: CultivoActividad[];
  /** Con las barras y la tabla de cada día (no en 24 h, que son uno o dos días a medias). */
  graficas?: boolean;
  /** Nombre de la región desplazable de la tabla: distinto si hay dos bloques en la misma página. */
  etiqueta?: string;
}) {
  if (r.salidas.length === 0) {
    return (
      <EstadoVacio data-actividad-vacia>
        Sin actividad de las salidas en este periodo: el histórico guarda, cada minuto, qué parte del tiempo estuvo
        encendida cada una.
      </EstadoVacio>
    );
  }
  const conConsumo = hayConsumo(r.consumo);
  const { total } = r;
  const unDia = r.dias.length <= 1;
  // Las gráficas por día, en una sola unidad: en Wh o ml si ningún día llega a 1 kWh o 1 L.
  const enWh = Math.max(0, ...r.dias.map((d) => d.energia_kwh ?? 0)) < 1;
  const enMl = Math.max(0, ...r.dias.map((d) => d.agua_l ?? 0)) < 1;
  return (
    <div className="bloque-actividad" data-actividad={id}>
      {r.senales.length > 0 ? (
        <ListaAvisos etiqueta="Lo que destacar">
          {r.senales.map((s) => (
            <Aviso key={`${s.salida}-${s.tipo}-${s.dia ?? ""}`} como="li" tono="aviso" data-senal={s.tipo} data-salida={s.salida}>
              {s.texto}
            </Aviso>
          ))}
        </ListaAvisos>
      ) : null}

      <TablaDatos
        titulo={etiqueta}
        columnas={columnasSalidas(r)}
        filas={r.salidas}
        clave={(id) => id}
        fila={(id) => ({ "data-salida-actividad": id })}
      />
      <Explicacion resumen="Qué es cada columna">
        <p className="meta">
          El ciclo de trabajo es la parte del tiempo con dato en que estuvo encendida; los encendidos se cuentan por
          minuto. La potencia media es la de los ventiladores y el brillo de la luz mientras estuvieron encendidos, si se
          regulan por PWM.
        </p>
      </Explicacion>

      {conConsumo ? (
        <p className="meta" data-estimacion>
          Estimación del periodo:
          {total.energia_kwh !== null ? <> ≈ {textoEnergia(total.energia_kwh)}</> : null}
          {total.energia_kwh !== null && total.agua_l !== null ? " y" : null}
          {total.agua_l !== null ? <> ≈ {textoAgua(total.agua_l)} de agua</> : null}
          {total.coste !== null && r.precio_kwh !== null ? (
            <>
              , unos {textoCoste(total.coste)} de electricidad a {numero(r.precio_kwh, 2)} el kWh
            </>
          ) : null}
          .
          {total.energia_kwh !== null && r.precio_kwh === null ? (
            <>
              {" "}
              Para el coste, pon el precio del kWh en <Link href="/sistema#consumo">Sistema</Link>.
            </>
          ) : null}
        </p>
      ) : null}
      {conConsumo ? (
        <Explicacion resumen="De dónde sale">
          <p className="meta">
            Sale del tiempo encendida de cada salida con lo puesto: {datosDePartida(r.consumo, r.salidas, r.funciones)}.
          </p>
        </Explicacion>
      ) : (
        <p className="meta" data-sin-consumo>
          Solo los tiempos: para estimar la energía y el agua, pon la potencia de cada salida y el caudal del riego y de los
          atomizadores{enlaceConsumo ? (
            <>
              {" "}
              en <Link href={enlaceConsumo}>«Placa y composición» de la caja</Link>
            </>
          ) : null}
          .
        </p>
      )}

      {deposito ? (
        <p className="meta" data-deposito-actividad>
          Depósito: aguanta {numero(deposito.horas, deposito.horas % 1 === 0 ? 0 : 1)} h de atomizador (lo puesto en
          Mantenimiento); al ritmo de este periodo, {numero(deposito.horasAlDia, 1)} h al día, dura unos{" "}
          {numero(deposito.dias, deposito.dias < 10 ? 1 : 0)} días ({numero(deposito.dias * 24, 0)} h).
        </p>
      ) : deposito_h === null && r.salidas.some((s) => esAtomizador(s, r.funciones[s])) ? (
        <p className="meta" data-deposito-actividad="sin-dato">
          Para saber cuánto dura el depósito, pon en Mantenimiento las horas de atomizador que aguanta.
        </p>
      ) : null}

      {cultivos && cultivos.length > 0 && conConsumo ? (
        <div data-actividad-cultivos>
          <p className="meta">
            Por cultivo (lo que gastó la caja mientras estaba cada uno; si la compartían, a partes iguales):
          </p>
          <ul className="lista-actividad-cultivos">
            {cultivos.map((c) => (
              <li key={c.id} data-cultivo-actividad={c.id}>
                <Link href={`/cultivos/${c.id}`}>{c.nombre}</Link>:{" "}
                {[
                  c.energia_kwh !== null ? `≈ ${textoEnergia(c.energia_kwh)}` : null,
                  c.agua_l !== null ? `≈ ${textoAgua(c.agua_l)} de agua` : null,
                  c.coste !== null ? `unos ${textoCoste(c.coste)}` : null,
                ]
                  .filter(Boolean)
                  .join(", ") || "sin estimación"}
                {c.compartido ? " (parte del tiempo, compartida)" : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {r.recortado ? (
        <p className="meta">
          Parte de este periodo ya no tiene lecturas por minuto (retención del histórico): ahí el tiempo sale de las
          medias de cada hora y los encendidos no se cuentan.
        </p>
      ) : null}

      {graficas && !unDia ? (
        <div className="graficas">
          {r.salidas.map((s) => (
            <GraficaBarrasDias
              key={s}
              id={`${id}-${s}`}
              titulo={`${nombreSalida(s)}: tiempo encendida por día`}
              unidad="h"
              tono={tonoDe(s, r)}
              formato={(v) => `${numero(v, v > 0 && v < 10 && v % 1 !== 0 ? 1 : 0)} h`}
              barras={r.dias.map((d) => {
                const c = d.salidas[s];
                return { dia: d.dia, valor: c && c.con_dato_s > 0 ? c.encendido_s / 3_600 : null };
              })}
            />
          ))}
          {r.salidas
            .filter((s) => vaRegulada(total.salidas[s]!))
            .map((s) => (
              <GraficaBarrasDias
                key={`${s}-potencia`}
                id={`${id}-${s}-potencia`}
                titulo={`${nombreSalida(s)}: ${funcionDe(s, r.funciones[s]) === "luz" ? "brillo medio" : "potencia media"} por día`}
                unidad="%"
                tono={tonoDe(s, r)}
                formato={(v) => `${numero(v, 0)} %`}
                suma={false}
                barras={r.dias.map((d) => {
                  const c = d.salidas[s];
                  const media = c ? potenciaMedia(c) : null;
                  return { dia: d.dia, valor: media === null ? null : media * 100 };
                })}
                nota="Mientras estuvo encendida; con la rampa, también su amanecer y su atardecer."
              />
            ))}
          {total.energia_kwh !== null ? (
            <GraficaBarrasDias
              id={`${id}-energia`}
              titulo="Energía estimada por día"
              unidad={enWh ? "Wh" : "kWh"}
              formato={(v) => (enWh ? `${numero(v * 1000, 0)} Wh` : `${numero(v, 2)} kWh`)}
              barras={r.dias.map((d) => ({ dia: d.dia, valor: d.energia_kwh }))}
              nota="Estimación con la potencia puesta de cada salida."
            />
          ) : null}
          {total.agua_l !== null ? (
            <GraficaBarrasDias
              id={`${id}-agua`}
              titulo="Agua estimada por día"
              unidad={enMl ? "ml" : "L"}
              tono="hr"
              formato={(v) => (enMl ? `${numero(v * 1000, 0)} ml` : `${numero(v, 1)} L`)}
              barras={r.dias.map((d) => ({ dia: d.dia, valor: d.agua_l }))}
              nota="Estimación con el caudal puesto de cada atomizador y de la bomba de riego."
            />
          ) : null}
        </div>
      ) : null}

      {graficas && !unDia ? (
        <TablaGrafica
          resumen="Ver cada día en una tabla"
          etiqueta="Actividad por día"
          caption={<>Tiempo encendida y encendidos de cada salida por día{conConsumo ? ", con lo estimado" : ""}.</>}
          columnas={[
            "Día",
            ...r.salidas.map((s) => nombreSalida(s)),
            ...(total.energia_kwh !== null ? ["Energía (estimada)"] : []),
            ...(total.agua_l !== null ? ["Agua (estimada)"] : []),
          ]}
          filas={r.dias.map((d) => ({
            clave: d.dia,
            cabecera: textoDia(d.dia),
            claseCabecera: "sin-partir",
            celdas: [
              ...r.salidas.map((s) => {
                const c = d.salidas[s];
                return (
                  <span key={s} className="sin-partir">
                    {!c || c.con_dato_s === 0
                      ? "—"
                      : `${textoTiempo(c.encendido_s)}${c.encendidos !== null ? ` · ${c.encendidos}×` : ""}${c.ciclo !== null ? ` · ${porcentaje(c.ciclo)}` : ""}`}
                  </span>
                );
              }),
              ...(total.energia_kwh !== null ? [d.energia_kwh === null ? "—" : `≈ ${textoEnergia(d.energia_kwh)}`] : []),
              ...(total.agua_l !== null ? [d.agua_l === null ? "—" : `≈ ${textoAgua(d.agua_l)}`] : []),
            ],
          }))}
        />
      ) : null}
    </div>
  );
}
