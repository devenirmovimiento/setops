// Gráficas del tablero de rendimiento (/rendimiento, src/lib/tablero-rendimiento.ts): barras
// por grupo, curvas de cosecha acumulada, cosechas apiladas por especie en el tiempo y la
// nube de clima y rendimiento. SVG generado en el servidor, sin JavaScript. Cada figura
// lleva un resumen en texto ligado al SVG y, desplegable, una tabla con las mismas cifras;
// las series no se distinguen solo por el color (trazo, número o leyenda en texto). Los
// estilos están en src/app/estilos/componentes/tablero-rendimiento.css.

import { marcasDias } from "@/lib/comparar";
import { gramos } from "@/lib/cultivos";
import type { VariableClima } from "@/lib/estadisticas";
import { escalaY } from "@/lib/grafica";
import {
  pocoParaComparar,
  type CosechasEnElTiempo,
  type CurvaCosecha,
  type GrupoRendimiento,
  type Media,
  type PuntoClima,
} from "@/lib/tablero-rendimiento";
import { numero } from "./clima-cultivo";
import { TRAZOS } from "./comparar-cultivos";
import { Plegable } from "./plegable";

/** «12,5 %», «3,2 oleadas»… con un decimal como mucho. */
export function decimal(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/** Una cifra de grupo: el valor o por qué no lo hay. */
export function textoMedia(m: Media, formato: (v: number) => string): string {
  return m.media === null ? pocoParaComparar(m.n) : formato(m.media);
}

/** Las cifras que se comparan entre grupos, con cómo se leen y se escriben. */
export const METRICAS_GRUPO = [
  {
    id: "eficiencia",
    titulo: "Eficiencia biológica",
    detalle: "media de los cerrados con peso de sustrato",
    valor: (g: GrupoRendimiento) => g.eficiencia,
    formato: (v: number) => `${decimal(v)} %`,
  },
  {
    id: "gramos_por_oleada",
    titulo: "Gramos por oleada",
    detalle: "media de los cerrados con alguna cosecha pesada",
    valor: (g: GrupoRendimiento) => g.gramos_por_oleada,
    formato: (v: number) => gramos(Math.round(v)),
  },
  {
    id: "oleadas",
    titulo: "Oleadas",
    detalle: "media de los cerrados",
    valor: (g: GrupoRendimiento) => g.oleadas,
    formato: (v: number) => decimal(v),
  },
  {
    id: "dias_primera",
    titulo: "Días hasta la primera cosecha",
    detalle: "media de los que ya la tienen, cerrados o en curso",
    valor: (g: GrupoRendimiento) => g.dias_primera,
    formato: (v: number) => `${decimal(v)} días`,
  },
  {
    id: "incidencias",
    titulo: "Con incidencias",
    detalle: "cultivos con alguna incidencia anotada, sobre todos",
    valor: (g: GrupoRendimiento): Media => ({ n: g.incidencias.n, media: g.incidencias.pct }),
    formato: (v: number) => `${decimal(v)} %`,
  },
] as const;

export type MetricaGrupo = (typeof METRICAS_GRUPO)[number];

const ANCHO_BARRAS = 340;
const FILA = 26;
const ETIQUETA = 96;

/** Recorta un nombre largo para que quepa en el SVG; el entero va en su `<title>`. */
function corto(s: string, max = 14): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Barras horizontales de una cifra, una por grupo; los grupos con poca muestra lo dicen en vez de barra. */
export function BarrasGrupos({ grupos, metrica }: { grupos: GrupoRendimiento[]; metrica: MetricaGrupo }) {
  const valores = grupos.map((g) => metrica.valor(g));
  const maximo = Math.max(0, ...valores.map((v) => v.media ?? 0));
  const alto = Math.max(1, grupos.length) * FILA + 6;
  const ancho = ANCHO_BARRAS - ETIQUETA - 60;
  const id = `barras-${metrica.id}`;
  const resumen = grupos.map((g, i) => `${g.nombre}: ${textoMedia(valores[i], metrica.formato)}`).join("; ");
  return (
    <figure className="grafica barras-grupos" data-metrica={metrica.id}>
      <figcaption>
        <span className="titulo-grafica">{metrica.titulo}</span>
        <span className="meta">{metrica.detalle}</span>
      </figcaption>
      <svg viewBox={`0 0 ${ANCHO_BARRAS} ${alto}`} role="img" aria-describedby={`resumen-${id}`} aria-label={`${metrica.titulo} por grupo`} fontSize={12}>
        {grupos.map((g, i) => {
          const v = valores[i];
          const y = i * FILA + 4;
          const w = v.media !== null && maximo > 0 ? Math.max(1, (v.media / maximo) * ancho) : 0;
          return (
            <g key={g.clave} className={v.media === null ? "fila-barra sin-media" : "fila-barra"}>
              <title>{g.nombre}</title>
              <text className="eje" x={ETIQUETA - 8} y={y + FILA / 2 + 1} textAnchor="end" dominantBaseline="middle">
                {corto(g.nombre)}
              </text>
              {v.media === null ? (
                <text className="poco" x={ETIQUETA} y={y + FILA / 2 + 1} dominantBaseline="middle">
                  {pocoParaComparar(v.n)}
                </text>
              ) : (
                <>
                  <rect className="barra-grupo" x={ETIQUETA} y={y + 3} width={w.toFixed(1)} height={FILA - 8} rx={2} />
                  <text className="valor" x={(ETIQUETA + w + 6).toFixed(1)} y={y + FILA / 2 + 1} dominantBaseline="middle">
                    {metrica.formato(v.media)}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
      {/* Los valores de cada barra en palabras: lo que lee el lector de pantalla (aria-describedby). */}
      <p className="resumen-grafica meta" id={`resumen-${id}`} data-resumen-lista="">
        {resumen}.
      </p>
    </figure>
  );
}

/** Muestra del trazo de una línea para la leyenda: el mismo dibujo que la línea. */
function MuestraTrazo({ i }: { i: number }) {
  return (
    <svg className="muestra-trazo" viewBox="0 0 36 10" width="36" height="10" aria-hidden="true">
      <line className={`linea-comparar linea-${i % TRAZOS.length}`} x1="1" x2="35" y1="5" y2="5" />
    </svg>
  );
}

const ANCHO = 720;
const ALTO = 260;
const M = { izq: 56, der: 28, arr: 12, aba: 28 };

function fmtEje(v: number): string {
  return v % 1 === 0 ? numero(v, 0) : numero(v, 1);
}

/** Gramos acumulados frente a días desde el inicio: una línea en escalera por cultivo, numerada. */
export function CurvasCosecha({ curvas }: { curvas: CurvaCosecha[] }) {
  const maxDia = Math.max(1, ...curvas.map((c) => c.dias));
  const y = escalaY([0, ...curvas.flatMap((c) => c.puntos.map((p) => p.g))], 100);
  const ancho = ANCHO - M.izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const px = (d: number) => M.izq + (d / maxDia) * ancho;
  const py = (g: number) => M.arr + (1 - (g - y.min) / (y.max - y.min)) * alto;
  const resumen = curvas.map((c, i) => {
    const total = c.puntos[c.puntos.length - 1].g;
    const primera = c.puntos[1]?.dia;
    return `${i + 1}. ${c.nombre}${c.en_curso ? " (en curso)" : ""}: ${gramos(total)} en ${c.dias} días; primera cosecha el día ${primera}.`;
  });
  return (
    <figure className="grafica curvas-cosecha">
      <figcaption>
        <span className="titulo-grafica">Cosecha acumulada</span>
        <span className="meta">gramos frente a días desde el inicio de cada cultivo</span>
      </figcaption>
      <ul className="leyenda-comparar">
        {curvas.map((c, i) => (
          <li key={c.id}>
            <MuestraTrazo i={i} /> {i + 1}. {c.nombre}
            {c.en_curso ? " (en curso)" : ""}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-describedby="resumen-curvas" aria-label="Cosecha acumulada por cultivo, una línea por cultivo">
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
        {curvas.map((c, i) => {
          // Escalera: el total se mantiene hasta la siguiente cosecha, y llega hasta el cierre (o hoy).
          let d = `M${px(0).toFixed(1)},${py(0).toFixed(1)}`;
          for (const p of c.puntos.slice(1)) d += `H${px(p.dia).toFixed(1)}V${py(p.g).toFixed(1)}`;
          d += `H${px(c.dias).toFixed(1)}`;
          const ultimo = c.puntos[c.puntos.length - 1];
          return (
            <g key={c.id} data-curva={c.nombre}>
              <path className={`linea-comparar linea-${i % TRAZOS.length}`} d={d} />
              <text className="numero-curva" x={(px(c.dias) + 4).toFixed(1)} y={(py(ultimo.g) + 4).toFixed(1)} fontSize={11}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className="resumen-actividad" id="resumen-curvas" data-resumen-lista="">
        {resumen.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <Plegable className="tabla-grafica" resumen="Ver los datos en una tabla (gramos acumulados)">
        <div className="tabla-desplazable" tabIndex={0} role="region" aria-label="Tabla de la cosecha acumulada">
          <table>
            <caption>Gramos acumulados de cada cultivo el día de cada cosecha (días desde el inicio).</caption>
            <thead>
              <tr>
                <th scope="col">Cultivo</th>
                <th scope="col">Cosechas acumuladas</th>
              </tr>
            </thead>
            <tbody>
              {curvas.map((c, i) => (
                <tr key={c.id}>
                  <th scope="row">
                    {i + 1}. {c.nombre}
                  </th>
                  <td>
                    {c.puntos
                      .slice(1)
                      .map((p) => `día ${p.dia}: ${gramos(p.g)}`)
                      .join("; ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Plegable>
    </figure>
  );
}

/** Clase del color de la serie apilada `i` de `n` (la última es «otras» si hay más de las que caben). */
function claseApilada(i: number, nombre: string): string {
  return nombre === "Otras especies" ? "apilada-otras" : `apilada-${i}`;
}

/** Gramos por semana o por mes, apilados por especie. */
export function CosechasApiladas({ datos }: { datos: CosechasEnElTiempo }) {
  const { cubos, especies } = datos;
  const maximo = Math.max(1, ...cubos.map((c) => c.total));
  const y = escalaY([0, maximo], 100);
  const ancho = ANCHO - M.izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const hueco = ancho / cubos.length;
  const barra = Math.max(2, Math.min(40, hueco * 0.7));
  const py = (g: number) => M.arr + (1 - (g - y.min) / (y.max - y.min)) * alto;
  // Como mucho unas doce etiquetas en el eje.
  const cada = Math.max(1, Math.ceil(cubos.length / 12));
  const nombrePeriodo = datos.periodo === "semana" ? "semana" : "mes";
  const conCosecha = cubos.filter((c) => c.total > 0);
  const mejor = conCosecha.reduce<(typeof cubos)[number] | null>((m, c) => (m === null || c.total > m.total ? c : m), null);
  const total = cubos.reduce((s, c) => s + c.total, 0);
  return (
    <figure className="grafica cosechas-tiempo" data-periodo={datos.periodo}>
      <figcaption>
        <span className="titulo-grafica">Cosechas por {nombrePeriodo}</span>
        <span className="meta">gramos, apilados por especie</span>
      </figcaption>
      <ul className="leyenda-comparar">
        {especies.map((e, i) => (
          <li key={e}>
            <svg className="muestra-color" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <rect className={claseApilada(i, e)} x="0" y="0" width="12" height="12" rx="2" />
            </svg>
            {i === 0 ? "Abajo" : i === especies.length - 1 ? "Arriba" : `${i + 1}.ª`}: {e}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-describedby="resumen-cosechas-tiempo" aria-label={`Gramos cosechados por ${nombrePeriodo}, apilados por especie`}>
        {y.marcas.map((v) => (
          <g key={`y${v}`}>
            <line className="rejilla" x1={M.izq} x2={ANCHO - M.der} y1={py(v)} y2={py(v)} />
            <text className="eje" x={M.izq - 6} y={py(v) + 4} textAnchor="end">
              {fmtEje(v)}
            </text>
          </g>
        ))}
        {cubos.map((c, i) => {
          const x = M.izq + hueco * i + (hueco - barra) / 2;
          let base = 0;
          return (
            <g key={c.clave} data-cubo={c.clave}>
              <title>{`${c.etiqueta}: ${gramos(c.total)}`}</title>
              {c.por_especie.map((g, j) => {
                if (g <= 0) return null;
                const y0 = py(base);
                const y1 = py(base + g);
                base += g;
                return <rect key={j} className={`segmento ${claseApilada(j, especies[j])}`} x={x.toFixed(1)} y={y1.toFixed(1)} width={barra.toFixed(1)} height={(y0 - y1).toFixed(1)} />;
              })}
              {i % cada === 0 ? (
                <text className="eje" x={(x + barra / 2).toFixed(1)} y={ALTO - 8} textAnchor="middle">
                  {c.etiqueta}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <p className="resumen-grafica meta" id="resumen-cosechas-tiempo">
        {`${gramos(Math.round(total * 10) / 10)} en ${cubos.length} ${datos.periodo === "semana" ? (cubos.length === 1 ? "semana" : "semanas") : cubos.length === 1 ? "mes" : "meses"}, ${conCosecha.length} con cosecha`}
        {mejor ? `; el que más, ${mejor.etiqueta} con ${gramos(mejor.total)}` : ""}.
      </p>
      <Plegable className="tabla-grafica" resumen="Ver los datos en una tabla">
        <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Tabla de cosechas por ${nombrePeriodo}`}>
          <table>
            <caption>
              Gramos cosechados por {nombrePeriodo} {datos.periodo === "semana" ? "(de lunes a domingo; la fecha es la del lunes)" : ""} y
              especie.
            </caption>
            <thead>
              <tr>
                <th scope="col">{datos.periodo === "semana" ? "Semana del" : "Mes"}</th>
                {especies.map((e) => (
                  <th key={e} scope="col">
                    {e}
                  </th>
                ))}
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {conCosecha.map((c) => (
                <tr key={c.clave}>
                  <th scope="row">{c.etiqueta}</th>
                  {c.por_especie.map((g, j) => (
                    <td key={j}>{g > 0 ? gramos(g) : "—"}</td>
                  ))}
                  <td>{gramos(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Plegable>
    </figure>
  );
}

const NOMBRE_VARIABLE: Record<VariableClima, { titulo: string; eje: string; clase: string }> = {
  humedad: { titulo: "Humedad", eje: "% del tiempo con la humedad en consigna", clase: "hr" },
  temperatura: { titulo: "Temperatura", eje: "% del tiempo con la temperatura en consigna", clase: "temp" },
  co2: { titulo: "CO₂", eje: "% del tiempo con el CO₂ bajo el máximo", clase: "co2" },
};

const ANCHO_NUBE = 280;
const ALTO_NUBE = 200;
const MN = { izq: 44, der: 22, arr: 12, aba: 34 };

/**
 * Eficiencia (eje Y) frente al tiempo en consigna de una magnitud durante la
 * fructificación (eje X, de 0 a 100 %): un punto por cultivo cerrado, con su número.
 */
export function NubeClima({ puntos, variable }: { puntos: PuntoClima[]; variable: VariableClima }) {
  const v = NOMBRE_VARIABLE[variable];
  const con = puntos.map((p, i) => ({ p, i })).filter(({ p }) => p.en_consigna[variable] !== null);
  const y = escalaY([0, ...con.map(({ p }) => p.eficiencia_pct)], 10);
  const ancho = ANCHO_NUBE - MN.izq - MN.der;
  const alto = ALTO_NUBE - MN.arr - MN.aba;
  const px = (pct: number) => MN.izq + (pct / 100) * ancho;
  const py = (e: number) => MN.arr + (1 - (e - y.min) / (y.max - y.min)) * alto;
  const id = `nube-${variable}`;
  return (
    <figure className={`grafica nube-clima ${v.clase}`} data-nube-clima data-variable={variable}>
      <figcaption>
        <span className="titulo-grafica">{v.titulo}</span>
        <span className="meta">{con.length === 1 ? "1 cultivo" : `${con.length} cultivos`}</span>
      </figcaption>
      <svg viewBox={`0 0 ${ANCHO_NUBE} ${ALTO_NUBE}`} role="img" aria-describedby={`resumen-${id}`} aria-label={`Eficiencia frente a ${v.eje}`}>
        {y.marcas.map((m) => (
          <g key={`y${m}`}>
            <line className="rejilla" x1={MN.izq} x2={ANCHO_NUBE - MN.der} y1={py(m)} y2={py(m)} />
            <text className="eje" x={MN.izq - 6} y={py(m) + 4} textAnchor="end">
              {fmtEje(m)}
            </text>
          </g>
        ))}
        {[0, 25, 50, 75, 100].map((m) => (
          <g key={`x${m}`}>
            <line className="rejilla" x1={px(m)} x2={px(m)} y1={MN.arr} y2={ALTO_NUBE - MN.aba} />
            <text className="eje" x={px(m)} y={ALTO_NUBE - MN.aba + 14} textAnchor="middle">
              {m} %
            </text>
          </g>
        ))}
        <text className="eje" x={MN.izq + ancho / 2} y={ALTO_NUBE - 4} textAnchor="middle">
          tiempo en consigna
        </text>
        {con.map(({ p, i }) => (
          <g key={p.id} data-punto={p.nombre}>
            <title>{`${p.nombre}: ${decimal(p.eficiencia_pct)} % de eficiencia, ${decimal(p.en_consigna[variable] as number)} % en consigna`}</title>
            <circle className="punto-nube" cx={px(p.en_consigna[variable] as number).toFixed(1)} cy={py(p.eficiencia_pct).toFixed(1)} r={4} />
            <text className="eje" x={(px(p.en_consigna[variable] as number) + 6).toFixed(1)} y={(py(p.eficiencia_pct) - 5).toFixed(1)}>
              {i + 1}
            </text>
          </g>
        ))}
        {con.length === 0 ? (
          <text className="sin-datos" x={MN.izq + ancho / 2} y={MN.arr + alto / 2} textAnchor="middle">
            Sin tiempo en consigna de ningún cultivo
          </text>
        ) : null}
      </svg>
      <p className="resumen-grafica meta" id={`resumen-${id}`} data-resumen-lista={con.length === 0 ? undefined : ""}>
        {con.length === 0
          ? "Ningún cultivo tiene el tiempo en consigna de esta magnitud (sin lecturas por minuto o sin consigna guardada)."
          : con
              .map(({ p, i }) => `${i + 1}. ${p.nombre}: ${decimal(p.en_consigna[variable] as number)} % en consigna, ${decimal(p.eficiencia_pct)} % de eficiencia`)
              .join("; ") + "."}
      </p>
    </figure>
  );
}
