// Comparación de cultivos (en «Todos», /cultivos/todos?ids=…): la tabla lado a lado y una gráfica por
// magnitud con una línea por cultivo, con el eje X en días desde el inicio de cada uno.
// SVG generado en el servidor, sin JavaScript. Las líneas se distinguen por el trazo
// (continua, discontinua, punteada, de raya y punto) y una leyenda en texto, no solo por
// el color; debajo, una tabla con la media de cada día.

import Link from "./enlace";
import type { ReactNode } from "react";
import { IDS_ACTUADOR, NOMBRES_ACTUADOR } from "@/lib/api-estacion/tipos";
import { marcasDias, type CultivoComparado, type MediaDiaria } from "@/lib/comparar";
import { gramos } from "@/lib/cultivos";
import { rutaInformeCultivo } from "@/lib/secciones-cultivo";
import type { VariableClima } from "@/lib/estadisticas";
import { escalaY, tramos } from "@/lib/grafica";
import { ActuadorResumen, EnConsignaResumen, MedidaResumen, SIN_DATO, numero } from "./clima-cultivo";
import { dias, porcentaje } from "./lista-cultivos";
import { Plegable } from "./plegable";

/** Trazo de la línea de cada cultivo, por su posición; el dibujo va en globals.css. */
export const TRAZOS = ["continua", "discontinua", "punteada", "de raya y punto"] as const;

/** Tabla lado a lado: una columna por cultivo. */
export function TablaComparar({ cultivos }: { cultivos: CultivoComparado[] }) {
  // Actuadores con algún dato en alguno de los cultivos.
  const actuadores = IDS_ACTUADOR.filter((id) => cultivos.some((c) => c.clima.actuadores[id].minutos > 0));
  const fila = (titulo: string, celda: (c: CultivoComparado) => ReactNode) => (
    <tr>
      <th scope="row">{titulo}</th>
      {cultivos.map((c) => (
        <td key={c.cultivo.id}>{celda(c)}</td>
      ))}
    </tr>
  );
  const recortado = cultivos.some((c) => c.clima.recortado);
  return (
    <>
      <div className="tabla-desplazable tabla-clima tabla-comparar" tabIndex={0} role="region" aria-label="Tabla comparativa">
        <table>
          <caption>
            Cultivos lado a lado: rendimiento, duración y clima de todo el cultivo (media y, entre paréntesis, mínimo y
            máximo).
          </caption>
          <thead>
            <tr>
              <th scope="col">Cultivo</th>
              {cultivos.map((c, i) => (
                <th key={c.cultivo.id} scope="col" data-cultivo={c.cultivo.nombre}>
                  <Link href={`/cultivos/${c.cultivo.id}`}>{c.cultivo.nombre}</Link>
                  <span className="desde">línea {TRAZOS[i]}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fila("Estación", (c) => c.cultivo.estacion_nombre)}
            {fila("Especie", (c) => c.cultivo.especie || SIN_DATO)}
            {fila("Sustrato", (c) => c.cultivo.sustrato || SIN_DATO)}
            {fila("Origen", (c) => c.origen ?? SIN_DATO)}
            {fila("Linaje", (c) =>
              c.linaje.raiz.id === c.cultivo.id ? (
                "el primero del suyo"
              ) : (
                <Link href={`/cultivos/${c.linaje.raiz.id}`}>{c.linaje.raiz.nombre}</Link>
              ),
            )}
            {fila("Lote de origen", (c) => c.linaje.lote?.nombre ?? SIN_DATO)}
            {fila("Duración", (c) => `${dias(c.duracion_dias)}${c.cultivo.fin === null ? " (en curso)" : ""}`)}
            {fila("Hasta la primera cosecha", (c) =>
              c.primera_cosecha_dias === null ? "sin cosechas" : dias(c.primera_cosecha_dias),
            )}
            {fila("Cosechado", (c) => gramos(c.cultivo.cosechado_g))}
            {fila("Cosechas", (c) => String(c.cultivo.cosechas))}
            {fila("Eficiencia biológica", (c) => porcentaje(c.cultivo.eficiencia_pct) ?? "sin peso de sustrato")}
            {fila("Incidencias", (c) => String(c.incidencias))}
            {fila("Humedad", (c) => <MedidaResumen e={c.clima.humedad} decimales={1} unidad="%" />)}
            {fila("Humedad en consigna", (c) => <EnConsignaResumen e={c.clima.humedad} recortado={c.clima.recortado} />)}
            {fila("Temperatura", (c) => <MedidaResumen e={c.clima.temperatura} decimales={1} unidad="°C" />)}
            {fila("Temperatura en consigna", (c) => (
              <EnConsignaResumen e={c.clima.temperatura} recortado={c.clima.recortado} />
            ))}
            {fila("CO₂", (c) => <MedidaResumen e={c.clima.co2} decimales={0} unidad="ppm" />)}
            {fila("CO₂ bajo el máximo", (c) => <EnConsignaResumen e={c.clima.co2} recortado={c.clima.recortado} />)}
            {fila("VPD medio", (c) =>
              c.clima.vpd_medio_kPa === null ? SIN_DATO : `${numero(c.clima.vpd_medio_kPa, 2)} kPa`,
            )}
            {fila("Cobertura de datos", (c) =>
              c.clima.cobertura_pct === null ? SIN_DATO : `${numero(c.clima.cobertura_pct, 0)} %`,
            )}
            {actuadores.map((id) => (
              <tr key={id}>
                <th scope="row">{NOMBRES_ACTUADOR[id]}</th>
                {cultivos.map((c) => (
                  <td key={c.cultivo.id}>
                    <ActuadorResumen a={c.clima.actuadores[id]} />
                  </td>
                ))}
              </tr>
            ))}
            {fila("Desconexiones", (c) => String(c.clima.desconexiones))}
            {fila("Reinicios", (c) => String(c.clima.reinicios))}
            {fila("Fallos de sensor", (c) => String(c.clima.fallos_sensor))}
            {cultivos.some((c) => c.cultivo.fin !== null)
              ? fila("Informe de cierre", (c) =>
                  c.cultivo.fin === null ? (
                    "en curso"
                  ) : (
                    <Link href={rutaInformeCultivo(c.cultivo.id)} data-enlace-informe>
                      Ver el informe
                    </Link>
                  ),
                )
              : null}
          </tbody>
        </table>
      </div>
      {recortado ? (
        <p className="ayuda-seccion nota-clima" data-ayuda-seccion>
          Las lecturas por minuto de parte de algún cultivo ya se han borrado (retención del histórico): ahí las medias y
          las horas de actuador salen de los resúmenes por hora, y el tiempo en consigna no está disponible.
        </p>
      ) : null}
    </>
  );
}

const ANCHO = 720;
const ALTO = 220;
const M = { izq: 52, der: 12, arr: 10, aba: 26 };

function fmtEje(v: number): string {
  if (v % 1 === 0) return numero(v, 0);
  return numero(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? 1 : 2);
}

/** Muestra del trazo para la leyenda: el mismo dibujo que la línea. */
function MuestraTrazo({ i }: { i: number }) {
  return (
    <svg className="muestra-trazo" viewBox="0 0 36 10" width="36" height="10" aria-hidden="true">
      <line className={`linea-comparar linea-${i}`} x1="1" x2="35" y1="5" y2="5" />
    </svg>
  );
}

/** Gráfica de una magnitud con una línea por cultivo, en días desde su inicio. */
export function GraficaComparar({
  cultivos,
  variable,
  titulo,
  unidad,
  decimales,
  minimoRango,
}: {
  /** Basta con el nombre, la duración y las medias: el informe de un cultivo la usa con uno solo. */
  cultivos: Pick<CultivoComparado, "cultivo" | "duracion_dias" | "medias">[];
  variable: VariableClima;
  titulo: string;
  unidad: string;
  decimales: number;
  minimoRango: number;
}) {
  const series = cultivos.map((c) => ({
    c,
    puntos: c.medias.map((m: MediaDiaria) => ({ t: m.dia, v: m[variable] })),
  }));
  const valores = series.flatMap((s) => s.puntos.flatMap((p) => (p.v === null ? [] : [p.v])));
  const conDatos = valores.length > 0;
  const maxDia = Math.max(1, ...cultivos.map((c) => c.duracion_dias), ...series.flatMap((s) => s.puntos.map((p) => p.t)));
  const y = escalaY(valores, minimoRango);
  const ancho = ANCHO - M.izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const px = (d: number) => M.izq + (d / maxDia) * ancho;
  const py = (v: number) => M.arr + (1 - (v - y.min) / (y.max - y.min)) * alto;
  const id = `comparar-${variable}`;
  const fmt = (v: number | null) => (v === null ? "sin dato" : numero(v, decimales));

  // Días con algún dato en algún cultivo, para la tabla.
  const diasTabla = [...new Set(series.flatMap((s) => s.puntos.filter((p) => p.v !== null).map((p) => p.t)))].sort(
    (a, b) => a - b,
  );
  const resumen = series.map((s, i) => {
    const con = s.puntos.filter((p): p is { t: number; v: number } => p.v !== null);
    const nombre = `«${s.c.cultivo.nombre}» (línea ${TRAZOS[i]})`;
    if (con.length === 0) return `${nombre}: sin datos.`;
    const media = con.reduce((a, p) => a + p.v, 0) / con.length;
    return `${nombre}: ${con.length} ${con.length === 1 ? "día" : "días"} con dato, media de las medias diarias ${fmt(media)} ${unidad}.`;
  });

  return (
    <figure className="grafica grafica-comparar" data-grafica-comparar data-variable={variable}>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        <span className="meta">media de cada día, en {unidad}</span>
      </figcaption>
      <ul className="leyenda-comparar">
        {series.map((s, i) => (
          <li key={s.c.cultivo.id}>
            <MuestraTrazo i={i} /> Línea {TRAZOS[i]}: {s.c.cultivo.nombre}
          </li>
        ))}
      </ul>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        role="img"
        aria-describedby={`resumen-${id}`}
        aria-label={
          conDatos
            ? `${titulo} por día de cultivo, una línea por cultivo`
            : `${titulo}: sin datos de ninguno de los cultivos`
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
        {marcasDias(maxDia).map((d) => (
          <g key={`x${d}`}>
            <line className="rejilla" x1={px(d)} x2={px(d)} y1={M.arr} y2={ALTO - M.aba} />
            <text className="eje" x={px(d)} y={ALTO - 8} textAnchor="middle">
              {d === 0 ? "día 0" : d}
            </text>
          </g>
        ))}
        {series.map((s, i) => (
          <g key={s.c.cultivo.id} data-serie={s.c.cultivo.nombre}>
            {/* Un día sin dato corta la línea. */}
            {tramos(s.puntos, 1).map((tr, j) =>
              tr.length === 1 ? (
                <circle
                  key={j}
                  className={`punto-comparar linea-${i}`}
                  cx={px(tr[0].t).toFixed(1)}
                  cy={py(tr[0].v as number).toFixed(1)}
                  r={2.5}
                />
              ) : (
                <path
                  key={j}
                  className={`linea-comparar linea-${i}`}
                  data-trazo={i}
                  d={tr.map((p, k) => `${k ? "L" : "M"}${px(p.t).toFixed(1)},${py(p.v as number).toFixed(1)}`).join("")}
                />
              ),
            )}
          </g>
        ))}
        {!conDatos ? (
          <text className="sin-datos" x={M.izq + ancho / 2} y={M.arr + alto / 2} textAnchor="middle">
            Sin datos de ninguno de los cultivos
          </text>
        ) : null}
      </svg>
      <ul className="resumen-actividad" id={`resumen-${id}`}>
        {resumen.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ul>
      {diasTabla.length ? (
        <Plegable className="tabla-grafica" resumen="Ver los datos en una tabla (media de cada día)">
          <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Tabla de ${titulo}`}>
            <table>
              <caption>
                {titulo}: media de cada día de cultivo, en {unidad}. El día 0 es el del inicio.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Día</th>
                  {series.map((s) => (
                    <th key={s.c.cultivo.id} scope="col">
                      {s.c.cultivo.nombre}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {diasTabla.map((d) => (
                  <tr key={d}>
                    <th scope="row">{d}</th>
                    {series.map((s) => (
                      <td key={s.c.cultivo.id}>{fmt(s.puntos.find((p) => p.t === d)?.v ?? null)}</td>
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
