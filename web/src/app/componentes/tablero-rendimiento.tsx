// Gráficas del tablero de rendimiento (/rendimiento, src/lib/tablero-rendimiento.ts): barras
// por grupo, curvas de cosecha acumulada, cosechas apiladas por especie en el tiempo y la
// nube de clima y rendimiento. SVG generado en el servidor con `MarcoGrafica`; sin JavaScript
// se ve igual. Cada figura
// lleva un resumen en texto ligado al SVG y, desplegable, una tabla con las mismas cifras;
// las series no se distinguen solo por el color (trazo, número o leyenda en texto). Los
// estilos están en src/app/estilos/componentes/tablero-rendimiento.css.

import { marcasDias } from "@/lib/comparar";
import { gramos } from "@/lib/cultivos";
import { textoCoste } from "@/lib/inventario-formato";
import type { VariableClima } from "@/lib/estadisticas";
import {
  ALTO_ESTRECHO,
  ANCHO_ESTRECHO,
  aclararMarcas,
  escalaVertical,
  escalaX,
  escalaY,
  geometria,
  redondear,
  type Geometria,
  type PuntoLectura,
} from "@/lib/grafica";
import {
  pocoParaComparar,
  type CosechasEnElTiempo,
  type CurvaCosecha,
  type GrupoRendimiento,
  type Media,
  type PuntoClima,
} from "@/lib/tablero-rendimiento";
import { TRAZOS } from "./comparar-cultivos";
import { MarcoGrafica } from "./marco-grafica";
import { Barras, EjeX, EjeY, Leyenda, MuestraColor, MuestraTrazo, SinDatos, TablaGrafica } from "./primitivas-grafica";
import { aplicaModuloAAlguno, mayuscula, vocabularioComun, type TipoCultivo, type Vocabulario } from "@/lib/tipo-cultivo";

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
  {
    id: "contaminados",
    titulo: "Cerrados por contaminación",
    detalle: "cerrados con el motivo «contaminado», sobre todos los cerrados",
    valor: (g: GrupoRendimiento): Media => ({ n: g.contaminados.n, media: g.contaminados.pct }),
    formato: (v: number) => `${decimal(v)} %`,
  },
  {
    id: "coste_por_kg",
    titulo: "Coste por kilo",
    detalle: "media de los cerrados con coste y cosechas pesadas; solo los insumos, sin la energía",
    valor: (g: GrupoRendimiento) => g.coste_por_kg,
    formato: (v: number) => `${textoCoste(v)} por kg`,
  },
] as const;

/** Una cifra de grupo: una de `METRICAS_GRUPO`, quizá con el título de otro tipo de cultivo. */
export interface MetricaGrupo {
  id: (typeof METRICAS_GRUPO)[number]["id"];
  titulo: string;
  detalle: string;
  valor: (g: GrupoRendimiento) => Media;
  formato: (v: number) => string;
}

/** Las palabras y los módulos con los que se pinta el tablero, según los tipos de sus cultivos. */
export interface LexicoTablero {
  voc: Vocabulario;
  /** Si alguno de sus cultivos lleva eficiencia biológica (los de setas). */
  conEficiencia: boolean;
}

/** El léxico de un conjunto de cultivos (src/lib/tipo-cultivo.ts). Sin cultivos, el de setas. */
export function lexicoTablero(tipos: readonly TipoCultivo[]): LexicoTablero {
  return { voc: vocabularioComun(tipos), conEficiencia: tipos.length === 0 || aplicaModuloAAlguno(tipos, "eficiencia") };
}

/**
 * Las cifras de grupo que aplican a esos cultivos, con el nombre de su tanda: sin setas no hay
 * eficiencia, y «Gramos por oleada» es «Gramos por corte» en plantas.
 */
export function metricasGrupo({ voc, conEficiencia }: LexicoTablero): MetricaGrupo[] {
  return METRICAS_GRUPO.filter((m) => m.id !== "eficiencia" || conEficiencia).map((m) => ({
    ...m,
    titulo:
      m.id === "gramos_por_oleada" ? `Gramos por ${voc.tanda.singular}` : m.id === "oleadas" ? mayuscula(voc.tanda.plural) : m.titulo,
  }));
}

/** Barras por grupo: ancho fijo, una fila por grupo, con el nombre a la izquierda y la cifra al final. */
const ANCHO_BARRAS = 340;
const FILA = 26;
/** Sitio para los nombres: el del más largo, entre estos dos. Por letra, lo que ocupa a 12 px. */
const ETIQUETA_MINIMA = 64;
const ETIQUETA_MAXIMA = 170;
const LETRA = 6.8;

/** Recorta un nombre largo para que quepa en el SVG; el entero va en su `<title>`. */
function corto(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Barras horizontales de una cifra, una por grupo. Los grupos han de tener media (los demás, en la tabla). */
export function BarrasGrupos({ grupos, metrica }: { grupos: GrupoRendimiento[]; metrica: MetricaGrupo }) {
  const valores = grupos.map((g) => metrica.valor(g).media as number);
  const textos = valores.map((v) => metrica.formato(v));
  const maximo = Math.max(0, ...valores);
  const largo = (lista: string[]) => Math.ceil(Math.max(0, ...lista.map((s) => s.length)) * LETRA);
  const etiqueta = Math.min(ETIQUETA_MAXIMA, Math.max(ETIQUETA_MINIMA, largo(grupos.map((g) => g.nombre)) + 8));
  const geo = geometria({
    ancho: ANCHO_BARRAS,
    alto: Math.max(1, grupos.length) * FILA + 6,
    margenes: { izq: etiqueta, der: Math.max(60, largo(textos) + 8), arr: 4, aba: 2 },
  });
  const letras = Math.floor((etiqueta - 8) / LETRA);
  const px = (v: number) => (maximo > 0 ? Math.max(1, (v / maximo) * geo.anchoArea) : 0);
  const id = `barras-${metrica.id}`;
  const resumen = grupos.map((g, i) => `${g.nombre}: ${textos[i]}`).join("; ");
  const fila = (i: number) => geo.y0 + i * FILA;
  // Lo que se lee con el puntero o el teclado: una por grupo, a la altura de su fila.
  const lectura: PuntoLectura[] = grupos.map((g, i) => ({
    x: redondear(geo.x0 + px(valores[i])),
    y: redondear(fila(i) + FILA / 2),
    titulo: g.nombre,
    valores: [{ texto: textos[i] }],
  }));
  return (
    <MarcoGrafica
      className="barras-grupos"
      data-metrica={metrica.id}
      titulo={metrica.titulo}
      meta={metrica.detalle}
      geo={geo}
      svg={{ "aria-describedby": `resumen-${id}`, "aria-label": `${metrica.titulo} por grupo`, fontSize: 12 }}
      lectura={{ puntos: lectura, eje: "y", distanciaMax: FILA / 2, nombre: `Leer ${metrica.titulo.toLowerCase()} de cada grupo` }}
      despues={
        /* Los valores de cada barra en palabras: lo que lee el lector de pantalla (aria-describedby). */
        <p className="resumen-grafica meta" id={`resumen-${id}`} data-resumen-lista="">
          {resumen}.
        </p>
      }
    >
      {grupos.map((g, i) => {
        const y = fila(i);
        const w = px(valores[i]);
        return (
          <g key={g.clave}>
            <title>{g.nombre}</title>
            <text className="eje" x={geo.x0 - 8} y={y + FILA / 2 + 1} textAnchor="end" dominantBaseline="middle">
              {corto(g.nombre, letras)}
            </text>
            <Barras className="barra-grupo" rx={2} barras={[{ clave: "b", x: geo.x0, y: y + 3, ancho: w, alto: FILA - 8 }]} />
            <text className="valor" x={(geo.x0 + w + 6).toFixed(1)} y={y + FILA / 2 + 1} dominantBaseline="middle">
              {textos[i]}
            </text>
          </g>
        );
      })}
    </MarcoGrafica>
  );
}

/** Las curvas y las barras apiladas: sitio a la derecha para el número de cada curva. */
const MARGENES_TABLERO = { izq: 56, der: 28, arr: 12, aba: 28 };
const ALTO_TABLERO = 260;

/** Gramos acumulados frente a días desde el inicio: una línea en escalera por cultivo, numerada. */
export function CurvasCosecha({ curvas }: { curvas: CurvaCosecha[] }) {
  const maxDia = Math.max(1, ...curvas.map((c) => c.dias));
  const y = escalaY([0, ...curvas.flatMap((c) => c.puntos.map((p) => p.g))], 100);
  const geo = geometria({ alto: ALTO_TABLERO, margenes: MARGENES_TABLERO });
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: Math.max(ALTO_ESTRECHO, ALTO_TABLERO), margenes: MARGENES_TABLERO });
  const resumen = curvas.map((c, i) => {
    const total = c.puntos[c.puntos.length - 1].g;
    const primera = c.puntos[1]?.dia;
    return `${i + 1}. ${c.nombre}${c.en_curso ? " (en curso)" : ""}: ${gramos(total)} en ${c.dias} días; primera cosecha el día ${primera}.`;
  });
  /** Gramos acumulados de una curva el día `d` (o `null` si el cultivo ya no seguía). */
  const acumulado = (c: CurvaCosecha, d: number) =>
    d > c.dias ? null : c.puntos.reduce((g, p) => (p.dia <= d ? p.g : g), 0);
  // Lo que se lee con el puntero o el teclado: un punto por día (o cada pocos, si son muchos).
  const paso = Math.max(1, Math.ceil(maxDia / 400));
  const diasLectura = Array.from({ length: Math.floor(maxDia / paso) + 1 }, (_, i) => i * paso);
  const ticks = marcasDias(maxDia);
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil.
  const dibujar = (g: Geometria, estrecha: boolean) => {
    const px = escalaX(g, 0, maxDia);
    const py = escalaVertical(g, y.min, y.max);
    const lectura: PuntoLectura[] = diasLectura.map((d) => ({
      x: redondear(px(d)),
      titulo: `Día ${d}`,
      valores: curvas.flatMap((c, i) => {
        const gr = acumulado(c, d);
        return gr === null ? [] : [{ texto: `${i + 1}. ${c.nombre}: ${gramos(gr)}`, y: redondear(py(gr)), clase: `linea-${i % TRAZOS.length}` }];
      }),
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: Math.max(4, (paso / maxDia) * g.anchoArea) },
      nodo: (
        <>
          <EjeY geo={g} marcas={y.marcas} y={py} />
          <EjeX
            geo={g}
            marcas={(estrecha ? aclararMarcas(ticks, 4) : ticks).map((d) => ({ v: d, texto: d === 0 ? "día 0" : String(d) }))}
            x={px}
          />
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
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  return (
    <MarcoGrafica
      className="curvas-cosecha"
      titulo="Cosecha acumulada"
      meta="gramos frente a días desde el inicio de cada cultivo"
      antes={
        <Leyenda
          entradas={curvas.map((c, i) => ({
            clave: c.id,
            muestra: <MuestraTrazo className={`linea-comparar linea-${i % TRAZOS.length}`} />,
            texto: `${i + 1}. ${c.nombre}${c.en_curso ? " (en curso)" : ""}`,
          }))}
        />
      }
      geo={geo}
      svg={{ "aria-describedby": "resumen-curvas", "aria-label": "Cosecha acumulada por cultivo, una línea por cultivo" }}
      lectura={{ ...ancha.lectura, nombre: "Leer la cosecha acumulada de cada cultivo" }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <ul className="resumen-actividad" id="resumen-curvas" data-resumen-lista="">
          {resumen.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      }
      tabla={
        <TablaGrafica
          resumen="Ver los datos en una tabla (gramos acumulados)"
          etiqueta="Tabla de la cosecha acumulada"
          caption="Gramos acumulados de cada cultivo el día de cada cosecha (días desde el inicio)."
          columnas={["Cultivo", "Cosechas acumuladas"]}
          filas={curvas.map((c, i) => ({
            clave: c.id,
            cabecera: `${i + 1}. ${c.nombre}`,
            celdas: [
              c.puntos
                .slice(1)
                .map((p) => `día ${p.dia}: ${gramos(p.g)}`)
                .join("; "),
            ],
          }))}
        />
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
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
  const geo = geometria({ alto: ALTO_TABLERO, margenes: MARGENES_TABLERO });
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: Math.max(ALTO_ESTRECHO, ALTO_TABLERO), margenes: MARGENES_TABLERO });
  // Como mucho unas doce etiquetas en el eje (cuatro en el móvil).
  const cada = Math.max(1, Math.ceil(cubos.length / 12));
  const rotulos = cubos.flatMap((c, i) => (i % cada === 0 ? [{ v: i, texto: c.etiqueta }] : []));
  const nombrePeriodo = datos.periodo === "semana" ? "semana" : "mes";
  const conCosecha = cubos.filter((c) => c.total > 0);
  const mejor = conCosecha.reduce<(typeof cubos)[number] | null>((m, c) => (m === null || c.total > m.total ? c : m), null);
  const total = cubos.reduce((s, c) => s + c.total, 0);
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil.
  const dibujar = (g: Geometria, estrecha: boolean) => {
    const hueco = g.anchoArea / cubos.length;
    const barra = Math.max(2, Math.min(40, hueco * 0.7));
    const py = escalaVertical(g, y.min, y.max);
    const xBarra = (i: number) => g.x0 + hueco * i + (hueco - barra) / 2;
    // Lo que se lee con el puntero o el teclado: uno por semana o mes, con el total y lo de cada especie.
    const lectura: PuntoLectura[] = cubos.map((c, i) => ({
      x: redondear(xBarra(i) + barra / 2),
      titulo: c.etiqueta,
      valores: [
        { texto: `Total: ${gramos(c.total)}`, y: redondear(py(c.total)) },
        ...c.por_especie.flatMap((gr, j) => (gr > 0 ? [{ texto: `${especies[j]}: ${gramos(gr)}` }] : [])),
      ],
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: hueco / 2 },
      nodo: (
        <>
          <EjeY geo={g} marcas={y.marcas} y={py} />
          {cubos.map((c, i) => {
            let base = 0;
            return (
              <g key={c.clave} data-cubo={c.clave}>
                <title>{`${c.etiqueta}: ${gramos(c.total)}`}</title>
                <Barras
                  barras={c.por_especie.flatMap((gr, j) => {
                    if (gr <= 0) return [];
                    const y0 = py(base);
                    const y1 = py(base + gr);
                    base += gr;
                    return [{ clave: j, className: `segmento ${claseApilada(j, especies[j])}`, x: xBarra(i), y: y1, ancho: barra, alto: y0 - y1 }];
                  })}
                />
              </g>
            );
          })}
          <EjeX geo={g} rejilla={false} marcas={estrecha ? aclararMarcas(rotulos, 4) : rotulos} x={(i) => xBarra(i) + barra / 2} />
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  return (
    <MarcoGrafica
      className="cosechas-tiempo"
      data-periodo={datos.periodo}
      titulo={`Cosechas por ${nombrePeriodo}`}
      meta="gramos, apilados por especie"
      antes={
        <Leyenda
          entradas={especies.map((e, i) => ({
            clave: e,
            muestra: <MuestraColor className={claseApilada(i, e)} />,
            texto: `${i === 0 ? "Abajo" : i === especies.length - 1 ? "Arriba" : `${i + 1}.ª`}: ${e}`,
          }))}
        />
      }
      geo={geo}
      svg={{
        "aria-describedby": "resumen-cosechas-tiempo",
        "aria-label": `Gramos cosechados por ${nombrePeriodo}, apilados por especie`,
      }}
      lectura={{ ...ancha.lectura, nombre: `Leer los gramos de cada ${nombrePeriodo}` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <p className="resumen-grafica meta" id="resumen-cosechas-tiempo">
          {`${gramos(Math.round(total * 10) / 10)} en ${cubos.length} ${datos.periodo === "semana" ? (cubos.length === 1 ? "semana" : "semanas") : cubos.length === 1 ? "mes" : "meses"}, ${conCosecha.length} con cosecha`}
          {mejor ? `; el que más, ${mejor.etiqueta} con ${gramos(mejor.total)}` : ""}.
        </p>
      }
      tabla={
        <TablaGrafica
          resumen="Ver los datos en una tabla"
          etiqueta={`Tabla de cosechas por ${nombrePeriodo}`}
          caption={
            <>
              Gramos cosechados por {nombrePeriodo} {datos.periodo === "semana" ? "(de lunes a domingo; la fecha es la del lunes)" : ""} y
              especie.
            </>
          }
          columnas={[datos.periodo === "semana" ? "Semana del" : "Mes", ...especies, "Total"]}
          filas={conCosecha.map((c) => ({
            clave: c.clave,
            cabecera: c.etiqueta,
            celdas: [...c.por_especie.map((g) => (g > 0 ? gramos(g) : "—")), gramos(c.total)],
          }))}
        />
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}

const NOMBRE_VARIABLE: Record<VariableClima, { titulo: string; eje: string; clase: string }> = {
  humedad: { titulo: "Humedad", eje: "% del tiempo con la humedad en consigna", clase: "hr" },
  temperatura: { titulo: "Temperatura", eje: "% del tiempo con la temperatura en consigna", clase: "temp" },
  co2: { titulo: "CO₂", eje: "% del tiempo con el CO₂ bajo el máximo", clase: "co2" },
};

/** La nube: pequeña, con el rótulo del eje X debajo de sus cifras. */
const GEOMETRIA_NUBE = { ancho: 280, alto: 200, margenes: { izq: 44, der: 22, arr: 12, aba: 34 } };

/**
 * Eficiencia (eje Y) frente al tiempo en consigna de una magnitud durante la
 * fructificación (eje X, de 0 a 100 %): un punto por cultivo cerrado, con su número.
 */
export function NubeClima({ puntos, variable }: { puntos: PuntoClima[]; variable: VariableClima }) {
  const v = NOMBRE_VARIABLE[variable];
  const con = puntos.map((p, i) => ({ p, i })).filter(({ p }) => p.en_consigna[variable] !== null);
  const y = escalaY([0, ...con.map(({ p }) => p.eficiencia_pct)], 10);
  const geo = geometria(GEOMETRIA_NUBE);
  // La del móvil: a todo el ancho de la pantalla y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ...GEOMETRIA_NUBE, ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const id = `nube-${variable}`;
  const enConsigna = (p: PuntoClima) => p.en_consigna[variable] as number;
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil. Las cinco
  // marcas del eje X caben en las dos.
  const dibujar = (g: Geometria) => {
    const px = escalaX(g, 0, 100);
    const py = escalaVertical(g, y.min, y.max);
    // Lo que se lee con el puntero o el teclado: un punto por cultivo, el más cercano en el plano.
    const lectura: PuntoLectura[] = [...con]
      .sort((a, b) => enConsigna(a.p) - enConsigna(b.p))
      .map(({ p, i }) => ({
        x: redondear(px(enConsigna(p))),
        y: redondear(py(p.eficiencia_pct)),
        titulo: `${i + 1}. ${p.nombre}`,
        valores: [{ texto: `${decimal(p.eficiencia_pct)} % de eficiencia` }, { texto: `${decimal(enConsigna(p))} % en consigna` }],
      }));
    return {
      lectura: { puntos: lectura },
      nodo: (
        <>
          <EjeY geo={g} marcas={y.marcas} y={py} />
          <EjeX geo={g} yTexto={g.y1 + 14} marcas={[0, 25, 50, 75, 100].map((m) => ({ v: m, texto: `${m} %` }))} x={px} />
          <text className="eje" x={g.x0 + g.anchoArea / 2} y={g.alto - 4} textAnchor="middle">
            tiempo en consigna
          </text>
          {con.map(({ p, i }) => (
            <g key={p.id} data-punto={p.nombre}>
              <title>{`${p.nombre}: ${decimal(p.eficiencia_pct)} % de eficiencia, ${decimal(enConsigna(p))} % en consigna`}</title>
              <circle className="punto-nube" cx={px(enConsigna(p)).toFixed(1)} cy={py(p.eficiencia_pct).toFixed(1)} r={4} />
              <text className="eje" x={(px(enConsigna(p)) + 6).toFixed(1)} y={(py(p.eficiencia_pct) - 5).toFixed(1)}>
                {i + 1}
              </text>
            </g>
          ))}
          {con.length === 0 ? <SinDatos geo={g}>Sin tiempo en consigna de ningún cultivo</SinDatos> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo);
  const estrecha = dibujar(geoEstrecha);
  return (
    <MarcoGrafica
      className={`nube-clima ${v.clase}`}
      data-nube-clima
      data-variable={variable}
      titulo={v.titulo}
      meta={con.length === 1 ? "1 cultivo" : `${con.length} cultivos`}
      geo={geo}
      svg={{ "aria-describedby": `resumen-${id}`, "aria-label": `Eficiencia frente a ${v.eje}` }}
      lectura={{ ...ancha.lectura, eje: "xy", distanciaMax: 24, nombre: `Leer los cultivos de la nube de ${v.titulo.toLowerCase()}` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <p className="resumen-grafica meta" id={`resumen-${id}`} data-resumen-lista={con.length === 0 ? undefined : ""}>
          {con.length === 0
            ? "Ningún cultivo tiene el tiempo en consigna de esta magnitud (sin lecturas por minuto o sin consigna guardada)."
            : con
                .map(({ p, i }) => `${i + 1}. ${p.nombre}: ${decimal(enConsigna(p))} % en consigna, ${decimal(p.eficiencia_pct)} % de eficiencia`)
                .join("; ") + "."}
        </p>
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}
