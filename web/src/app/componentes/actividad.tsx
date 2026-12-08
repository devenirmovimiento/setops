// Actividad de los actuadores, agua y energía (src/lib/actividad.ts): el bloque «Actividad»
// del histórico de una estación y del explorador de gráficas. Una tabla con lo que trabajó
// cada salida en el periodo (tiempo encendida, encendidos, ciclo de trabajo y duración
// media) y lo que gastó estimado, las señales que destacar, lo que dura el depósito, el
// reparto por cultivo y, por día, una gráfica de barras de cada salida (y de la energía y
// el agua si hay con qué estimarlas), con su tabla. Todo en el servidor, como las demás
// gráficas. Lo estimado lleva siempre su dato de partida a la vista («a 24 W»).

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import {
  consumoDe,
  datoDePartida,
  datosDePartida,
  esAtomizador,
  hayConsumo,
  textoAgua,
  textoCoste,
  textoDia,
  textoEnergia,
  textoTiempo,
  type CifrasSalida,
  type ResumenActividad,
} from "@/lib/actividad";
import { funcionDe } from "@/lib/api-estacion/composicion";
import { nombreSalida, type FuncionSalida } from "@/lib/api-estacion/tipos";
import { Plegable } from "./plegable";
import { Explicacion } from "./compartidos";
import { Aviso, ListaAvisos } from "./aviso";
import { EstadoVacio } from "./compartidos";

/** Tono de las barras de cada salida: el de la magnitud que mueve (por su función). */
const TONO: Partial<Record<FuncionSalida, string>> = { humedad: "hr", extraccion: "co2", recirculacion: "co2", calor: "temp", rellenado: "hr" };

function tonoDe(id: string, r: ResumenActividad): string | undefined {
  const funcion = funcionDe(id, r.funciones[id]);
  return funcion === null ? undefined : TONO[funcion];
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

const ANCHO = 720;
const ALTO = 180;
const M = { izq: 48, der: 12, arr: 14, aba: 26 };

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
 * `tono` da el color (hr, co2, temp…). Debajo, en una tabla plegada, los valores.
 */
export function GraficaBarrasDias({
  id,
  titulo,
  unidad,
  barras,
  formato,
  tono,
  nota,
}: {
  id: string;
  titulo: string;
  unidad: string;
  barras: BarraDia[];
  formato: (v: number) => string;
  tono?: string;
  nota?: ReactNode;
}) {
  const conDato = barras.filter((b): b is { dia: string; valor: number } => b.valor !== null);
  const yMax = techo(Math.max(0, ...conDato.map((b) => b.valor)));
  const marcas = [0, yMax / 2, yMax];
  // El margen izquierdo, a la medida del rótulo más largo del eje (unos 7 px por letra).
  const izq = Math.max(M.izq, 12 + 7 * Math.max(...marcas.map((v) => formato(v).length)));
  const ancho = ANCHO - izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const y1 = M.arr + alto;
  const paso = ancho / Math.max(1, barras.length);
  const py = (v: number) => y1 - (Math.min(v, yMax) / yMax) * alto;
  // Como mucho unas ocho fechas en el eje.
  const cada = Math.max(1, Math.ceil(barras.length / 8));
  const idResumen = `resumen-${id}`;
  const total = conDato.reduce((s, b) => s + b.valor, 0);
  const mayor = conDato.reduce<{ dia: string; valor: number } | null>((m, b) => (m === null || b.valor > m.valor ? b : m), null);
  return (
    <figure className={`grafica grafica-barras ${tono ?? ""}`} data-grafica={id} data-grafica-barras>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        <span className="meta">{unidad}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        role="img"
        aria-describedby={idResumen}
        aria-label={conDato.length > 0 ? `${titulo}: una barra por día` : `${titulo}: sin datos en este periodo`}
      >
        {marcas.map((v) => (
          <g key={`y${v}`}>
            <line className="rejilla" x1={izq} x2={ANCHO - M.der} y1={py(v)} y2={py(v)} />
            <text className="eje" x={izq - 6} y={py(v) + 4} textAnchor="end">
              {formato(v)}
            </text>
          </g>
        ))}
        {barras.map((b, i) =>
          b.valor !== null && b.valor > 0 ? (
            <rect
              key={b.dia}
              className="barra-dia"
              x={izq + i * paso + Math.min(1, paso * 0.1)}
              y={py(b.valor)}
              width={Math.max(1, paso - Math.min(2, paso * 0.2))}
              height={Math.max(1, y1 - py(b.valor))}
            >
              <title>{`${textoDia(b.dia)}: ${formato(b.valor)}`}</title>
            </rect>
          ) : null,
        )}
        {barras.map((b, i) =>
          i % cada === 0 ? (
            <text key={`x${b.dia}`} className="eje" x={izq + i * paso + paso / 2} y={ALTO - 8} textAnchor="middle">
              {textoDia(b.dia)}
            </text>
          ) : null,
        )}
        <line className="rejilla base-barras" x1={izq} x2={ANCHO - M.der} y1={y1} y2={y1} />
        {conDato.length === 0 ? (
          <text className="sin-datos" x={izq + ancho / 2} y={M.arr + alto / 2} textAnchor="middle">
            Sin datos en este periodo
          </text>
        ) : null}
      </svg>
      <p className="resumen-serie" id={idResumen}>
        {conDato.length === 0
          ? "Sin datos en este periodo."
          : `${conDato.length} ${conDato.length === 1 ? "día" : "días"} con dato; en total ${formato(total)}${
              mayor && mayor.valor > 0 ? `, el que más el ${textoDia(mayor.dia)} (${formato(mayor.valor)})` : ""
            }.`}
        {nota ? <> {nota}</> : null}
      </p>
    </figure>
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
  return (
    <>
      ≈ {valor}
      <small className="dato-partida" data-dato-partida>{partida}</small>
    </>
  );
}

function filaSalida(id: string, c: CifrasSalida, r: ResumenActividad) {
  const consumo = consumoDe(r.consumo, id);
  const funcion = r.funciones[id] ?? null;
  return (
    <tr key={id} data-salida-actividad={id}>
      <th scope="row">{nombreSalida(id)}</th>
      <td className="sin-partir">{textoTiempo(c.encendido_s)}</td>
      <td>
        {c.encendidos === null ? "—" : c.encendidos}
        {c.encendidos_parcial ? <small className="dato-partida">de lo que queda por minuto</small> : null}
      </td>
      <td className="sin-partir">{c.ciclo === null ? "—" : porcentaje(c.ciclo)}</td>
      <td className="sin-partir">{c.media_s === null ? "—" : textoTiempo(c.media_s)}</td>
      <td>
        <Estimada
          valor={c.energia_kwh === null ? null : textoEnergia(c.energia_kwh)}
          partida={datoDePartida(id, consumo, "energia", funcion)}
        />
      </td>
      <td>
        {esAtomizador(id, funcion) ? (
          <Estimada valor={c.agua_l === null ? null : textoAgua(c.agua_l)} partida={datoDePartida(id, consumo, "agua", funcion)} />
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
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

      <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={etiqueta}>
        <table className="tabla-actividad">
          <caption>Lo que trabajó cada salida en el periodo</caption>
          <thead>
            <tr>
              <th scope="col">Salida</th>
              <th scope="col">Encendida</th>
              <th scope="col">Encendidos</th>
              <th scope="col">Ciclo de trabajo</th>
              <th scope="col">Duración media</th>
              <th scope="col">Energía (estimada)</th>
              <th scope="col">Agua (estimada)</th>
            </tr>
          </thead>
          <tbody>{r.salidas.map((s) => filaSalida(s, total.salidas[s]!, r))}</tbody>
        </table>
      </div>
      <Explicacion resumen="Qué es cada columna">
        <p className="meta">
          El ciclo de trabajo es la parte del tiempo con dato en que estuvo encendida; los encendidos se cuentan por
          minuto.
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
          Solo los tiempos: para estimar la energía y el agua, pon la potencia de cada salida y el caudal de los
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
              nota="Estimación con el caudal puesto de cada atomizador."
            />
          ) : null}
        </div>
      ) : null}

      {graficas && !unDia ? (
        <Plegable className="tabla-grafica" resumen="Ver cada día en una tabla">
          <div className="tabla-desplazable" tabIndex={0} role="region" aria-label="Actividad por día">
            <table>
              <caption>Tiempo encendida y encendidos de cada salida por día{conConsumo ? ", con lo estimado" : ""}.</caption>
              <thead>
                <tr>
                  <th scope="col">Día</th>
                  {r.salidas.map((s) => (
                    <th key={s} scope="col">
                      {nombreSalida(s)}
                    </th>
                  ))}
                  {total.energia_kwh !== null ? <th scope="col">Energía (estimada)</th> : null}
                  {total.agua_l !== null ? <th scope="col">Agua (estimada)</th> : null}
                </tr>
              </thead>
              <tbody>
                {r.dias.map((d) => (
                  <tr key={d.dia}>
                    <th scope="row" className="sin-partir">
                      {textoDia(d.dia)}
                    </th>
                    {r.salidas.map((s) => {
                      const c = d.salidas[s];
                      return (
                        <td key={s} className="sin-partir">
                          {!c || c.con_dato_s === 0
                            ? "—"
                            : `${textoTiempo(c.encendido_s)}${c.encendidos !== null ? ` · ${c.encendidos}×` : ""}${c.ciclo !== null ? ` · ${porcentaje(c.ciclo)}` : ""}`}
                        </td>
                      );
                    })}
                    {total.energia_kwh !== null ? <td>{d.energia_kwh === null ? "—" : `≈ ${textoEnergia(d.energia_kwh)}`}</td> : null}
                    {total.agua_l !== null ? <td>{d.agua_l === null ? "—" : `≈ ${textoAgua(d.agua_l)}`}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Plegable>
      ) : null}
    </div>
  );
}
