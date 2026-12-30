// Comparación de cultivos (en «Todos», /cultivos/todos?ids=…): la tabla lado a lado y una gráfica por
// magnitud con una línea por cultivo, con el eje X en días desde el inicio de cada uno.
// SVG generado en el servidor con `MarcoGrafica`; sin JavaScript se ve igual. Las líneas se distinguen por el trazo
// (continua, discontinua, punteada, de raya y punto) y una leyenda en texto, no solo por
// el color; debajo, una tabla con la media de cada día. Y las barras de lo cosechado en cada
// oleada, agrupadas por oleada con una barra por cultivo (`BarrasOleadasComparar`), cada una
// con el color y el trazo de su borde de la línea de ese cultivo.

import Link from "./enlace";
import type { ReactNode } from "react";
import { IDS_ACTUADOR, NOMBRES_ACTUADOR } from "@/lib/api-estacion/tipos";
import { marcasDias, oleadasComunes, type CultivoComparado, type MediaDiaria, type OleadaComparada } from "@/lib/comparar";
import { textoCostePorKilo, textoCosteTotal } from "@/lib/coste-cultivo";
import { textoCoste } from "@/lib/inventario-formato";
import { conCo2 } from "@/lib/co2-historico";
import { textoReparto, textoTotales } from "@/lib/cosecha";
import { cifraMedida, textoRitmo, valorConUnidad, type MedidaComparada } from "@/lib/medidas-cultivo";
import { MAGNITUDES_LIMITE } from "@/lib/limites-especie";
import { REGISTRO_MAGNITUDES } from "@/lib/magnitudes";
import { rutaInformeCultivo } from "@/lib/secciones-cultivo";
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
  tramos,
  type Geometria,
  type PuntoLectura,
} from "@/lib/grafica";
import { ActuadorResumen, EnConsignaResumen, MedidaResumen, SIN_DATO, numero } from "./clima-cultivo";
import { TextoFueraDeRango } from "./estres-cultivo";
import { dias, porcentaje } from "./lista-cultivos";
import { MarcoGrafica } from "./marco-grafica";
import { Barras, EjeY, EjeX, LineaBase, Leyenda, MuestraColor, MuestraTrazo, SerieLinea, SinDatos, TablaGrafica } from "./primitivas-grafica";
import { nombreOleada } from "./rendimiento-cultivo";
import { TIPO_POR_DEFECTO, aplicaModulo, aplicaModuloAAlguno, mayuscula, nombreTipo, seCosecha, vocabulario, vocabularioComun } from "@/lib/tipo-cultivo";

/** Trazo de la línea de cada cultivo, por su posición; el dibujo va en globals.css. */
export const TRAZOS = ["continua", "discontinua", "punteada", "de raya y punto"] as const;

/** La oleada de un cultivo, o `undefined` si no la tiene. */
function oleadaDe(c: Pick<CultivoComparado, "oleadas">, oleada: number | null): OleadaComparada | undefined {
  return c.oleadas.find((o) => o.oleada === oleada);
}

/** «450 g, día 12» o «—». */
function textoOleada(o: OleadaComparada | undefined): string {
  return o ? `${textoTotales(o.gramos, o.por_unidad)}, día ${o.dia}` : "—";
}

/** «12,5 días de media» o «—». */
function textoEntreOleadas(d: number | null): string {
  return d === null ? "—" : `${d.toLocaleString("es-ES", { maximumFractionDigits: 1 })} días de media`;
}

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
  // Sin sus dos filas si ninguna de las cajas lleva sensor de CO₂ (ni tiene datos suyos).
  const co2 = conCo2(...cultivos.map((c) => c.clima));
  // Las palabras de su tipo si todos son del mismo; mezclados, las comunes (src/lib/tipo-cultivo.ts).
  const tipos = cultivos.map((c) => c.cultivo.tipo ?? TIPO_POR_DEFECTO);
  const voc = vocabularioComun(tipos);
  // Las filas de la cosecha, solo si alguno se cosecha; al que no (una planta de colección), no le aplican.
  const conCosecha = aplicaModuloAAlguno(tipos, "cosecha");
  const cosecha = (celda: (c: CultivoComparado) => ReactNode) => (c: CultivoComparado) =>
    seCosecha(c.cultivo.tipo ?? TIPO_POR_DEFECTO) ? celda(c) : "no aplica";
  return (
    <>
      <div className="tabla-desplazable tabla-clima" tabIndex={0} role="region" aria-label="Tabla comparativa">
        <table>
          <caption>
            {conCosecha
              ? `Cultivos lado a lado: rendimiento, ${voc.tanda.plural} (gramos y día de cultivo de su primera cosecha), coste, duración y clima de todo el cultivo (media y, entre paréntesis, mínimo y máximo).`
              : "Cultivos lado a lado: coste, duración y clima de todo el cultivo (media y, entre paréntesis, mínimo y máximo)."}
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
            {new Set(tipos).size > 1 ? fila("Tipo", (c) => nombreTipo(c.cultivo.tipo ?? TIPO_POR_DEFECTO)) : null}
            {fila("Especie", (c) => c.cultivo.especie || SIN_DATO)}
            {fila(mayuscula(voc.sustrato.singular), (c) => c.cultivo.sustrato || SIN_DATO)}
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
            {conCosecha ? fila("Hasta la primera cosecha", cosecha((c) => (c.primera_cosecha_dias === null ? "sin cosechas" : dias(c.primera_cosecha_dias)))) : null}
            {conCosecha ? fila("Cosechado", cosecha((c) => textoTotales(c.cultivo.cosechado_g, c.cultivo.cosechado_por_unidad))) : null}
            {conCosecha
              ? fila("Por día de cultivo", cosecha((c) => textoReparto(c.cultivo.cosechado_g, c.cultivo.cosechado_por_unidad, Math.max(1, c.duracion_dias)) ?? SIN_DATO))
              : null}
            {tipos.some((t) => vocabulario(t).ejemplar)
              ? fila("Por planta o bandeja", (c) => {
                  const { ejemplar } = vocabulario(c.cultivo.tipo ?? TIPO_POR_DEFECTO);
                  const reparto = ejemplar ? textoReparto(c.cultivo.cosechado_g, c.cultivo.cosechado_por_unidad, c.cultivo.ejemplares) : null;
                  return ejemplar && reparto ? `${reparto} por ${ejemplar.singular}` : SIN_DATO;
                })
              : null}
            {conCosecha ? fila("Cosechas", cosecha((c) => String(c.cultivo.cosechas))) : null}
            {/* Solo si alguno es de setas; al que no lo es, no le aplica. */}
            {aplicaModuloAAlguno(tipos, "eficiencia")
              ? fila("Eficiencia biológica", (c) =>
                  aplicaModulo(c.cultivo.tipo ?? TIPO_POR_DEFECTO, "eficiencia")
                    ? (porcentaje(c.cultivo.eficiencia_pct) ?? "sin peso de sustrato")
                    : "no aplica",
                )
              : null}
            {oleadasComunes(cultivos).map((o) => (
              <tr key={o ?? "sin"} data-fila-oleada={o ?? "sin"}>
                <th scope="row">{nombreOleada(o, voc.tanda)}</th>
                {cultivos.map((c) => (
                  <td key={c.cultivo.id}>{textoOleada(oleadaDe(c, o))}</td>
                ))}
              </tr>
            ))}
            {conCosecha ? fila(`Días entre ${voc.tanda.plural}`, cosecha((c) => textoEntreOleadas(c.dias_entre_oleadas))) : null}
            {fila("Coste", (c) => (
              <span data-coste={c.coste.total ?? ""}>
                {textoCosteTotal(c.coste)}
                {c.coste.insumos !== null && c.coste.energia !== null ? (
                  <span className="meta">
                    {" "}
                    ({textoCoste(c.coste.insumos)} de insumos y {textoCoste(c.coste.energia)} de energía estimada)
                  </span>
                ) : c.coste.energia !== null ? (
                  <span className="meta"> (energía estimada)</span>
                ) : null}
              </span>
            ))}
            {conCosecha ? fila("Coste por kilo", cosecha((c) => <span data-coste-kilo={c.coste.por_kg ?? ""}>{textoCostePorKilo(c.coste)}</span>)) : null}
            {fila("Incidencias", (c) => String(c.incidencias))}
            {fila("Humedad", (c) => <MedidaResumen e={c.clima.humedad} decimales={1} unidad="%" />)}
            {fila("Humedad en consigna", (c) => <EnConsignaResumen e={c.clima.humedad} recortado={c.clima.recortado} />)}
            {fila("Temperatura", (c) => <MedidaResumen e={c.clima.temperatura} decimales={1} unidad="°C" />)}
            {fila("Temperatura en consigna", (c) => (
              <EnConsignaResumen e={c.clima.temperatura} recortado={c.clima.recortado} />
            ))}
            {co2 ? fila("CO₂", (c) => <MedidaResumen e={c.clima.co2} decimales={0} unidad="ppm" />) : null}
            {co2 ? fila("CO₂ bajo el máximo", (c) => <EnConsignaResumen e={c.clima.co2} recortado={c.clima.recortado} />) : null}
            {fila("VPD medio", (c) =>
              c.clima.vpd_medio_kPa === null ? SIN_DATO : `${numero(c.clima.vpd_medio_kPa, 2)} kPa`,
            )}
            {/* Frente a lo que admite cada especie, solo las medidas de las que alguna dice límites. */}
            {MAGNITUDES_LIMITE.flatMap((m) =>
              (["critico", "ideal"] as const).map((nivel) =>
                cultivos.some((c) => c.estres.total.some((v) => v.magnitud === m && v[nivel])) ? (
                  <tr key={`${m}-${nivel}`} data-fila-estres={`${m}-${nivel}`}>
                    <th scope="row">
                      {REGISTRO_MAGNITUDES[m].corto} fuera del {nivel === "critico" ? "crítico" : "ideal"}
                    </th>
                    {cultivos.map((c) => (
                      <td key={c.cultivo.id}>
                        <TextoFueraDeRango estres={c.estres} magnitud={m} nivel={nivel} />
                      </td>
                    ))}
                  </tr>
                ) : null,
              ),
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
      {cultivos.some((c) => c.estres.aproximado) ? (
        <p className="ayuda-seccion nota-clima" data-ayuda-seccion data-estres-aproximado>
          Parte de las horas fuera del ideal y del crítico sale de los resúmenes por hora: es aproximada.
        </p>
      ) : null}
      {recortado ? (
        <p className="ayuda-seccion nota-clima" data-ayuda-seccion>
          Las lecturas por minuto de parte de algún cultivo ya se han borrado (retención del histórico): ahí las medias y
          las horas de actuador salen de los resúmenes por hora, y el tiempo en consigna no está disponible.
        </p>
      ) : null}
    </>
  );
}

/**
 * Gráfica de una medida del cultivo (altura, peso…: src/lib/medidas-cultivo.ts), una línea por
 * cultivo, en días desde su inicio. Entre dos medidas la línea sigue: no se mide cada día.
 */
export function GraficaCompararMedida({ cultivos, medida }: { cultivos: Pick<CultivoComparado, "cultivo" | "duracion_dias">[]; medida: MedidaComparada }) {
  const valores = medida.porCultivo.flatMap((p) => p.map((x) => x.valor));
  return (
    <GraficaPorDia
      variable={`medida-${medida.clave.replace(/[^a-z0-9]+/g, "-")}`}
      series={cultivos.map((c, i) => ({ c, puntos: medida.porCultivo[i].map((p) => ({ t: p.dia, v: p.valor })) }))}
      titulo={medida.nombre}
      unidad={medida.unidad ?? ""}
      cifras={(v) => cifraMedida(v, 1)}
      minimoRango={Math.max(1, ...valores.map((v) => v * 0.1))}
      huecoMax={Infinity}
      queEs="lo medido cada día, la media si hay varios ejemplares"
      frase={(con, nombre) => {
        const ultimo = con[con.length - 1];
        const ritmo = con.length > 1 ? textoRitmo((ultimo.v - con[0].v) / (ultimo.t - con[0].t), medida.unidad) : null;
        return `${nombre}: ${valorConUnidad(ultimo.v, medida.unidad, 1)} el día ${ultimo.t}${ritmo ? `; ${ritmo} desde el día ${con[0].t}` : ""}.`;
      }}
    />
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
  const cifras = (v: number) => numero(v, decimales);
  return (
    <GraficaPorDia
      variable={variable}
      series={cultivos.map((c) => ({ c, puntos: c.medias.map((m: MediaDiaria) => ({ t: m.dia, v: m[variable] })) }))}
      titulo={titulo}
      unidad={unidad}
      cifras={cifras}
      minimoRango={minimoRango}
      // Un día sin dato corta la línea.
      huecoMax={1}
      queEs="media de cada día"
      frase={(con, nombre) => {
        const media = con.reduce((a, p) => a + p.v, 0) / con.length;
        return `${nombre}: ${con.length} ${con.length === 1 ? "día" : "días"} con dato, media de las medias diarias ${cifras(media)} ${unidad}.`;
      }}
    />
  );
}

/** Lo común a las dos: una línea por cultivo sobre los días desde su inicio. */
function GraficaPorDia({
  variable,
  series,
  titulo,
  unidad,
  cifras,
  minimoRango,
  huecoMax,
  queEs,
  frase,
}: {
  /** Qué se dibuja: de él sale el `id` de la gráfica. */
  variable: string;
  series: { c: Pick<CultivoComparado, "cultivo" | "duracion_dias">; puntos: { t: number; v: number | null }[] }[];
  titulo: string;
  unidad: string;
  cifras: (v: number) => string;
  minimoRango: number;
  /** Días sin dato que cortan la línea. */
  huecoMax: number;
  /** Qué es cada punto: «media de cada día». */
  queEs: string;
  /** El resumen en texto de un cultivo con datos. */
  frase: (con: { t: number; v: number }[], nombre: string) => string;
}) {
  const valores = series.flatMap((s) => s.puntos.flatMap((p) => (p.v === null ? [] : [p.v])));
  const conDatos = valores.length > 0;
  const maxDia = Math.max(1, ...series.map((s) => s.c.duracion_dias), ...series.flatMap((s) => s.puntos.map((p) => p.t)));
  const cruda = escalaY(valores, minimoRango);
  // Nada de lo que se dibuja baja de 0.
  const y = cruda.min < 0 && valores.every((v) => v >= 0) ? escalaY([0, ...valores, minimoRango], minimoRango) : cruda;
  const geo = geometria();
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const id = `comparar-${variable}`;
  const fmt = (v: number | null) => (v === null ? "sin dato" : cifras(v));

  // Días con algún dato en algún cultivo, para la tabla y la lectura.
  const diasTabla = [...new Set(series.flatMap((s) => s.puntos.filter((p) => p.v !== null).map((p) => p.t)))].sort(
    (a, b) => a - b,
  );
  const resumen = series.map((s, i) => {
    const con = s.puntos.filter((p): p is { t: number; v: number } => p.v !== null);
    const nombre = `«${s.c.cultivo.nombre}» (línea ${TRAZOS[i]})`;
    if (con.length === 0) return `${nombre}: sin datos.`;
    return frase(con, nombre);
  });
  const valorDia = (s: (typeof series)[number], d: number) => s.puntos.find((p) => p.t === d)?.v ?? null;
  const ticks = marcasDias(maxDia);
  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil.
  const dibujar = (g: Geometria, estrecha: boolean) => {
    const px = escalaX(g, 0, maxDia);
    const py = escalaVertical(g, y.min, y.max);
    // Lo que se lee con el puntero o el teclado: un punto por día con dato, con el valor de cada cultivo.
    const lectura: PuntoLectura[] = diasTabla.map((d) => ({
      x: redondear(px(d)),
      titulo: `Día ${d}`,
      valores: series.flatMap((s, i) => {
        const v = valorDia(s, d);
        return v === null
          ? []
          : [{ texto: `${series.length > 1 ? `${s.c.cultivo.nombre}: ` : ""}${fmt(v)}${unidad ? ` ${unidad}` : ""}`, y: redondear(py(v)), clase: `linea-${i}` }];
      }),
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: Math.max(g.anchoArea / maxDia, 8) },
      nodo: (
        <>
          <EjeY geo={g} marcas={y.marcas} y={py} />
          <EjeX
            geo={g}
            marcas={(estrecha ? aclararMarcas(ticks, 4) : ticks).map((d) => ({ v: d, texto: d === 0 ? "día 0" : String(d) }))}
            x={px}
          />
          {series.map((s, i) => (
            <g key={s.c.cultivo.id} data-serie={s.c.cultivo.nombre}>
              <SerieLinea
                tramos={tramos(s.puntos, huecoMax)}
                x={px}
                y={py}
                className={`linea-comparar linea-${i}`}
                claseSuelto={`punto-comparar linea-${i}`}
                radio={2.5}
                datos={{ "data-trazo": i }}
              />
            </g>
          ))}
          {!conDatos ? <SinDatos geo={g}>Sin datos de ninguno de los cultivos</SinDatos> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);

  return (
    <MarcoGrafica
      data-grafica-comparar
      data-variable={variable}
      titulo={titulo}
      meta={unidad ? `${queEs}, en ${unidad}` : queEs}
      antes={
        <Leyenda
          entradas={series.map((s, i) => ({
            clave: s.c.cultivo.id,
            muestra: <MuestraTrazo className={`linea-comparar linea-${i}`} />,
            texto: `Línea ${TRAZOS[i]}: ${s.c.cultivo.nombre}`,
          }))}
        />
      }
      geo={geo}
      svg={{
        "aria-describedby": `resumen-${id}`,
        "aria-label": conDatos ? `${titulo} por día de cultivo, una línea por cultivo` : `${titulo}: sin datos de ninguno de los cultivos`,
      }}
      lectura={{ ...ancha.lectura, nombre: `Leer los valores de ${titulo}` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <ul className="resumen-actividad" id={`resumen-${id}`}>
          {resumen.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      }
      tabla={
        diasTabla.length ? (
          <TablaGrafica
            resumen={`Ver los datos en una tabla (${queEs})`}
            etiqueta={`Tabla de ${titulo}`}
            caption={
              <>
                {titulo} por día de cultivo: {queEs}{unidad ? `, en ${unidad}` : ""}. El día 0 es el del inicio.
              </>
            }
            columnas={["Día", ...series.map((s) => s.c.cultivo.nombre)]}
            filas={diasTabla.map((d) => ({ clave: d, cabecera: d, celdas: series.map((s) => fmt(valorDia(s, d))) }))}
          />
        ) : null
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}

/** Geometría de las barras por oleada: un poco más baja que las de líneas. */
const GEOMETRIA_BARRAS = { alto: 200 };

/**
 * Lo cosechado en cada oleada, agrupado por oleada: una barra por cultivo, con el color y el
 * trazo del borde de su línea (comparar.css), la leyenda en texto y la tabla de datos. `null`
 * si ninguno tiene cosechas.
 */
export function BarrasOleadasComparar({ cultivos }: { cultivos: Pick<CultivoComparado, "cultivo" | "oleadas">[] }) {
  const grupos = oleadasComunes(cultivos);
  if (grupos.length === 0) return null;
  const valores = cultivos.flatMap((c) => c.oleadas.map((o) => o.gramos));
  // Todo contado y nada pesado: sin barras (unidades distintas no comparten eje); está en la tabla.
  if (Math.max(...valores) === 0 && cultivos.some((c) => c.oleadas.some((o) => o.por_unidad.length > 0))) return null;
  const y = escalaY([0, ...valores], 10);
  const geo = geometria(GEOMETRIA_BARRAS);
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO });
  const { tanda } = vocabularioComun(cultivos.map((c) => c.cultivo.tipo ?? TIPO_POR_DEFECTO));
  const rotulo = (o: number | null, corto: boolean) => (o === null ? (corto ? "sin" : nombreOleada(null, tanda)) : corto ? String(o) : nombreOleada(o, tanda));
  const dibujar = (g: Geometria, estrecha: boolean) => {
    const py = escalaVertical(g, y.min, y.max);
    const hueco = g.anchoArea / grupos.length;
    // Las barras de un grupo ocupan el 80 % de su hueco, como mucho 28 de ancho cada una.
    const ancho = Math.min(28, (hueco * 0.8) / cultivos.length);
    const inicioGrupo = (i: number) => g.x0 + hueco * i + (hueco - ancho * cultivos.length) / 2;
    const lectura: PuntoLectura[] = grupos.map((o, i) => ({
      x: redondear(g.x0 + hueco * i + hueco / 2),
      titulo: nombreOleada(o, tanda),
      valores: cultivos.flatMap((c, k) => {
        const ol = oleadaDe(c, o);
        return ol ? [{ texto: `${c.cultivo.nombre}: ${textoOleada(ol)}`, y: redondear(py(ol.gramos)), clase: `linea-${k}` }] : [];
      }),
    }));
    return {
      lectura: { puntos: lectura, distanciaMax: hueco / 2 },
      nodo: (
        <>
          <EjeY geo={g} marcas={(estrecha ? aclararMarcas(y.marcas, 4) : y.marcas)} y={py} />
          {grupos.map((o, i) => (
            <g key={o ?? "sin"} data-grupo-oleada={o ?? "sin"}>
              <Barras
                barras={cultivos.flatMap((c, k) => {
                  const ol = oleadaDe(c, o);
                  if (!ol) return [];
                  const yb = py(ol.gramos);
                  return [
                    {
                      clave: c.cultivo.id,
                      x: inicioGrupo(i) + ancho * k,
                      y: yb,
                      ancho,
                      alto: Math.max(0, g.y1 - yb),
                      className: `barra-comparar linea-${k}`,
                      titulo: `${nombreOleada(o, tanda)}, ${c.cultivo.nombre}: ${textoOleada(ol)}`,
                      datos: { "data-cultivo": c.cultivo.nombre, "data-trazo": k },
                    },
                  ];
                })}
              />
              <text className="eje" x={redondear(g.x0 + hueco * i + hueco / 2)} y={g.alto - 8} textAnchor="middle">
                {rotulo(o, estrecha)}
              </text>
            </g>
          ))}
          <LineaBase geo={g} />
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  const resumen = cultivos.map((c, i) => {
    const nombre = `«${c.cultivo.nombre}» (barra de borde ${TRAZOS[i]})`;
    if (c.oleadas.length === 0) return `${nombre}: sin cosechas.`;
    return `${nombre}: ${c.oleadas.map((o) => `${nombreOleada(o.oleada, tanda).toLowerCase()}, ${textoOleada(o)}`).join("; ")}.`;
  });
  return (
    <MarcoGrafica
      data-barras-oleadas-comparar
      titulo={`Cosechado por ${tanda.singular}`}
      meta="en gramos"
      antes={
        <Leyenda
          entradas={cultivos.map((c, i) => ({
            clave: c.cultivo.id,
            muestra: <MuestraColor className={`barra-comparar linea-${i}`} />,
            texto: `Borde ${TRAZOS[i]}: ${c.cultivo.nombre}`,
          }))}
        />
      }
      geo={geo}
      svg={{
        "aria-describedby": "resumen-comparar-oleadas",
        "aria-label": `Gramos cosechados en cada ${tanda.singular}, una barra por cultivo`,
      }}
      lectura={{ ...ancha.lectura, nombre: `Leer los gramos de cada ${tanda.singular}` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <ul className="resumen-actividad" id="resumen-comparar-oleadas">
          {resumen.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      }
      tabla={
        <TablaGrafica
          resumen={`Ver los datos en una tabla (gramos de cada ${tanda.singular})`}
          etiqueta={`Tabla de lo cosechado por ${tanda.singular}`}
          caption={<>Gramos cosechados en cada {tanda.singular} y día de cultivo de su primera cosecha (el día 0 es el del inicio).</>}
          columnas={[mayuscula(tanda.singular), ...cultivos.map((c) => c.cultivo.nombre)]}
          filas={grupos.map((o) => ({
            clave: o ?? "sin",
            cabecera: nombreOleada(o, tanda),
            celdas: cultivos.map((c) => textoOleada(oleadaDe(c, o))),
          }))}
        />
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}
