// Línea de vida de un cultivo: su historia entera sobre un eje de tiempo, en bandas
// alineadas (fases, cajas, cosechas, incidencias, notas y fotos, clima de cada día y
// tareas). Los datos vienen ya colocados de `src/lib/linea-de-vida.ts`.
//
// El dibujo es HTML: cada elemento lleva su sitio en el eje en dos variables (`--i`, dónde
// empieza, y `--l`, cuánto ocupa, las dos en %), y la hoja de estilos las usa a lo ancho en
// el escritorio y a lo alto en el móvil, donde el eje baja en vertical con un renglón por
// día. Nada depende solo del color: las fases que aún no han llegado van con trazo
// discontinuo, cada hito tiene su símbolo y el clima se lee en la altura de su barra.
//
// Cada elemento es un enlace a su detalle: la anotación en el diario, las fases en su
// pestaña y los tramos (una caja, un día) en el explorador de gráficas. Debajo va la tabla
// cronológica, con lo mismo día a día: es la alternativa para lector de pantalla y teclado
// (las celdas del clima del dibujo no reciben el foco: son una por día y magnitud).
//
// `compacta` la deja en pequeño y sin interacción (ni enlaces, ni acercar, ni tabla), para
// meterla en un informe.

import type { CSSProperties, ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { sumarUnidades, textoTotales } from "@/lib/cosecha";
import { VARIABLES_CLIMA, type VariableClima } from "@/lib/estadisticas";
import {
  NIVELES_CLIMA,
  NOMBRES_CLIMA,
  PASOS_EJE,
  nivelClima,
  nivelesZoom,
  pasoEje,
  posicion,
  textoClima,
  tramosEnRenglones,
  type CajaVida,
  type DiaVida,
  type FaseVida,
  type HitoVida,
  type LineaDeVida,
  type NivelClima,
  type TareaVida,
  type TipoHito,
} from "@/lib/linea-de-vida";
import { ZoomLineaDeVida } from "./zoom-linea-de-vida";
import { Plegable } from "./plegable";
import { Explicacion } from "./compartidos";
import { formatoFecha } from "@/lib/fechas";
import { conRutaBase } from "@/lib/ruta-base";

const SIMBOLO_HITO: Record<TipoHito, string> = { cosecha: "◆", hecho: "✿", incidencia: "▲", nota: "●" };
const SIMBOLO_TAREA: Record<TareaVida["estado"], string> = { hecha: "✓", pendiente: "○", vencida: "!" };
const CARRILES_COMUNES: { tipo: TipoHito; titulo: string }[] = [
  { tipo: "incidencia", titulo: "Incidencias" },
  { tipo: "nota", titulo: "Notas y fotos" },
];
const CARRIL_COSECHAS = { tipo: "cosecha" as TipoHito, titulo: "Cosechas" };
/** En una planta de colección, en vez de las cosechas: lo que le pasa (src/lib/hechos-planta.ts). */
const CARRIL_HECHOS = { tipo: "hecho" as TipoHito, titulo: "Floración y cuidados" };

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function sitio(i: number, l?: number): CSSProperties {
  return { "--i": i, ...(l === undefined ? {} : { "--l": l }) } as CSSProperties;
}

/** El sitio de un tramo: el real (`--i`, `--l`) y el de renglones enteros del móvil (`--ir`, `--lr`). */
function sitioTramo(i: number, l: number, r: { i: number; l: number }): CSSProperties {
  return { ...sitio(i, l), "--ir": r.i, "--lr": r.l } as CSSProperties;
}

/** Enlace en la versión normal; texto sin más en la compacta. */
function Pieza({
  href,
  compacta,
  children,
  ...resto
}: { href: string | null; compacta: boolean; children?: ReactNode } & Record<string, unknown>) {
  if (compacta || href === null) {
    const { "aria-label": etiqueta, tabIndex: _sinFoco, ...sin } = resto as { "aria-label"?: string; tabIndex?: number };
    void _sinFoco;
    return (
      <span {...sin} role={etiqueta ? "img" : undefined} aria-label={etiqueta}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} {...resto}>
      {children}
    </Link>
  );
}

function Banda({ id, titulo, children, decorativa = false }: { id: string; titulo: string; children: ReactNode; decorativa?: boolean }) {
  return (
    <div className="lv-banda" data-banda={id}>
      <div className="lv-etiqueta">
        <span>{titulo}</span>
      </div>
      <div className="lv-pista" data-pista aria-hidden={decorativa || undefined}>
        {children}
      </div>
    </div>
  );
}

export function LineaDeVidaCultivo({
  linea,
  zona,
  compacta = false,
}: {
  linea: LineaDeVida;
  zona: string;
  compacta?: boolean;
}) {
  const fechaCorta = formatoFecha("corta", zona);
  const fecha = formatoFecha("fecha", zona);
  const fechaHora = formatoFecha("fechaHora", zona);
  const d = (t: number) => new Date(t * 1000);
  const pos = (t: number) => posicion(linea, t);
  const largo = (desde: number, hasta: number) => Math.max(0, Math.round((pos(hasta) - pos(desde)) * 1000) / 1000);
  const centro = (dia: DiaVida) => pos((dia.desde_s + dia.hasta_s) / 2);
  const tramo = (x: { desde_s: number; hasta_s: number }) =>
    `del ${fechaHora.format(d(x.desde_s))} al ${fechaHora.format(d(x.hasta_s))}`;

  const dias = linea.dias.length;
  const hoy = linea.hoy_s === null ? null : <span className="lv-hoy" data-marca-hoy style={sitio(pos(linea.hoy_s))} aria-hidden="true" />;
  const total_g = linea.hitos.reduce((s, h) => s + (h.peso_g ?? 0), 0);
  const contado = sumarUnidades(linea.hitos);
  const cuenta = (tipo: TipoHito) => linea.hitos.filter((h) => h.tipo === tipo).length;
  const CARRILES = [linea.sinCosecha ? CARRIL_HECHOS : CARRIL_COSECHAS, ...CARRILES_COMUNES];
  const ocurridas = linea.fases.filter((f) => f.estado === "pasada" || f.estado === "actual");
  const programadas = linea.fases.filter((f) => f.estado === "programada").length;
  const vividos = linea.dias.filter((x) => x.hasta_s > linea.inicio_s && x.desde_s < linea.fin_s).length;

  const renglonesFases = tramosEnRenglones(linea.dias, linea.fases);
  const renglonesCajas = tramosEnRenglones(linea.dias, linea.cajas);

  const tituloFase = (f: FaseVida) =>
    `${f.texto}${f.aviso ? ` (${f.aviso})` : ""}, ${f.estado === "programada" || f.estado === "prevista" ? "previsto " : ""}${tramo(f)}`;
  const mando = (c: CajaVida) => (c.manda === null ? "" : `${mandoCorto(c, linea.enCurso)} en sus consignas`);
  const tituloCaja = (c: CajaVida) => `${c.nombre}${mando(c) ? `, ${mando(c)}` : ""}, ${tramo(c)}${c.abierta ? " (sigue en ella)" : ""}`;

  const bandas = (
    <>
      <Banda id="eje" titulo="Días" decorativa>
        {linea.dias.map((x) => (
          <span
            key={x.indice}
            className={["lv-marca", ...PASOS_EJE.filter((p) => p > 1 && x.indice % p === 0).map((p) => `p${p}`)].join(" ")}
            data-pasos-eje={PASOS_EJE.filter((p) => p > 1 && x.indice % p === 0).join(" ")}
            data-hoy={x.hoy || undefined}
            style={sitio(pos(x.desde_s), largo(x.desde_s, x.hasta_s))}
          >
            <span className="lv-fecha">{fechaCorta.format(d(x.desde_s))}</span>
            <span className="lv-dia">{x.dia >= 1 ? `día ${x.dia}` : ""}</span>
          </span>
        ))}
        {hoy}
      </Banda>

      {/* Las fotos del diario sobre el eje: la primera de cada día, en miniatura, enlazada a su anotación. */}
      {linea.hitos.some((h) => h.foto) ? (
        <Banda id="fotos" titulo="Fotos">
          {linea.dias.map((x) => {
            const conFoto = x.hitos.filter((h) => h.foto);
            if (conFoto.length === 0) return null;
            const total = conFoto.reduce((n, h) => n + h.fotos, 0);
            const etiqueta = `${fecha.format(d(x.desde_s))}: ${plural(total, "foto", "fotos")} (${conFoto.map((h) => h.etiqueta).join("; ")})`;
            return (
              <Pieza
                key={x.indice}
                href={conFoto[0].href}
                compacta={compacta}
                className="lv-foto"
                style={sitio(centro(x))}
                title={etiqueta}
                aria-label={etiqueta}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- miniatura ya pequeña, servida por la propia web */}
                <img src={conRutaBase(conFoto[0].foto!.mini)} alt="" loading="lazy" decoding="async" />
                {total > 1 ? (
                  <span className="lv-cuenta" aria-hidden="true">
                    {total}
                  </span>
                ) : null}
              </Pieza>
            );
          })}
          {hoy}
        </Banda>
      ) : null}

      <Banda id="fases" titulo="Fases">
        {linea.fases.map((f, i) => (
          <Pieza
            key={`${f.desde_s}-${f.estado}`}
            href={linea.hrefFases}
            compacta={compacta}
            className="lv-tramo lv-fase"
            data-momento={f.estado}
            data-par={i % 2 === 0 || undefined}
            data-aviso={f.aviso ? "si" : undefined}
            style={sitioTramo(pos(f.desde_s), largo(f.desde_s, f.hasta_s), renglonesFases[i])}
            title={tituloFase(f)}
            aria-label={`Fase ${tituloFase(f)}`}
          >
            {/* Lo que queda de la fase en curso no repite su nombre: es el mismo tramo, en discontinuo. */}
            {f.estado === "prevista" ? null : (
            <span className="lv-texto">
              <strong>{f.nombre}</strong>{" "}
              <span className="lv-detalle">
                {f.estado === "actual"
                  ? `día ${f.dia ?? 1}${f.previstos !== null ? ` de ${f.previstos}` : ""}`
                  : f.estado === "programada"
                      ? `programada${f.previstos !== null ? ` · ${f.previstos} d` : ""}`
                      : f.dias !== null
                        ? `${f.dias} d`
                        : ""}
                {f.aviso ? " · !" : ""}
              </span>
            </span>
            )}
          </Pieza>
        ))}
        {hoy}
      </Banda>

      <Banda id="cajas" titulo="Cajas">
        {linea.cajas.map((c, i) => (
          <Pieza
            key={`${c.estacion_id}-${c.desde_s}`}
            href={c.href}
            compacta={compacta}
            className="lv-tramo lv-caja"
            data-par={c.estancia % 2 === 0 || undefined}
            data-manda={c.manda === null ? "sin-dato" : c.manda ? "si" : "no"}
            style={sitioTramo(pos(c.desde_s), largo(c.desde_s, c.hasta_s), renglonesCajas[i])}
            title={tituloCaja(c)}
            aria-label={`Caja ${tituloCaja(c)}. Ver sus gráficas`}
          >
            <span className="lv-texto">
              <strong>{c.nombre}</strong>{" "}
              <span className="lv-detalle">{mandoCorto(c, linea.enCurso)}</span>
            </span>
          </Pieza>
        ))}
        {hoy}
      </Banda>

      {CARRILES.map(({ tipo, titulo }) => (
        <Banda key={tipo} id={tipo} titulo={titulo}>
          {linea.dias.map((x) => {
            const suyos = x.hitos.filter((h) => h.tipo === tipo);
            if (suyos.length === 0) return null;
            const conFoto = suyos.some((h) => h.fotos > 0);
            const etiqueta =
              `${fecha.format(d(x.desde_s))}: ${suyos.map((h) => h.etiqueta).join("; ")}` +
              (suyos.length > 1 ? `. Abre la primera de ${suyos.length} en el diario` : "");
            return (
              <Pieza
                key={x.indice}
                href={suyos[0].href}
                compacta={compacta}
                className="lv-hito"
                data-tipo={tipo}
                data-fotos={conFoto ? "si" : undefined}
                style={sitio(centro(x))}
                title={etiqueta}
                aria-label={etiqueta}
              >
                <span aria-hidden="true">{SIMBOLO_HITO[tipo]}</span>
                {suyos.length > 1 ? (
                  <span className="lv-cuenta" aria-hidden="true">
                    {suyos.length}
                  </span>
                ) : null}
              </Pieza>
            );
          })}
          {hoy}
        </Banda>
      ))}

      {linea.conClima
        ? VARIABLES_CLIMA.map((v) => (
            // Una celda por día: no reciben el foco ni se anuncian; lo mismo está en la tabla.
            <Banda key={v} id={`clima-${v}`} titulo={NOMBRES_CLIMA[v]} decorativa>
              {linea.dias.map((x) => {
                if (!x.clima) return null;
                const pct = x.clima.en_consigna[v];
                return (
                  <Pieza
                    key={x.indice}
                    href={x.href}
                    compacta={compacta}
                    className="lv-celda"
                    tabIndex={-1}
                    data-nivel={nivelClima(pct)}
                    style={{ ...sitio(pos(x.desde_s), largo(x.desde_s, x.hasta_s)), "--pct": pct === null ? 0 : Math.max(4, Math.round(pct)) } as CSSProperties}
                    title={`${fecha.format(d(x.desde_s))}. ${textoClima(v, x.clima)}`}
                  />
                );
              })}
              {hoy}
            </Banda>
          ))
        : null}

      {linea.tareas.length > 0 ? (
        <Banda id="tareas" titulo="Tareas">
          {linea.dias.map((x) => {
            if (x.tareas.length === 0) return null;
            // La que más urge da el símbolo del día.
            const estado = (["vencida", "pendiente", "hecha"] as const).find((e) => x.tareas.some((t) => t.estado === e))!;
            const primera = x.tareas.find((t) => t.estado === estado)!;
            const etiqueta = `${fecha.format(d(x.desde_s))}: ${x.tareas.map((t) => t.etiqueta).join("; ")}`;
            return (
              <Pieza
                key={x.indice}
                href={primera.href}
                compacta={compacta}
                className="lv-hito lv-tarea"
                data-momento={estado}
                style={sitio(centro(x))}
                title={etiqueta}
                aria-label={etiqueta}
              >
                <span aria-hidden="true">{SIMBOLO_TAREA[estado]}</span>
                {x.tareas.length > 1 ? (
                  <span className="lv-cuenta" aria-hidden="true">
                    {x.tareas.length}
                  </span>
                ) : null}
              </Pieza>
            );
          })}
          {hoy}
        </Banda>
      ) : null}
    </>
  );

  const etiquetaDibujo = `Línea de vida de ${linea.nombre}: del ${fecha.format(d(linea.inicio_s))} ${
    linea.enCurso ? "a hoy" : `al ${fecha.format(d(linea.fin_s))}`
  }. Se desplaza en horizontal`;

  return (
    <div className="linea-de-vida" data-linea-de-vida={linea.cultivo_id} data-compacta={compacta || undefined} data-dias={dias}>
      <p className="lv-resumen" data-resumen-vida>
        {plural(vividos, "día", "días")} · {plural(ocurridas.length, "fase", "fases")}
        {programadas > 0 ? ` y ${plural(programadas, "programada", "programadas")}` : ""} · {plural(new Set(linea.cajas.map((c) => c.estancia)).size, "caja", "cajas")} ·{" "}
        {linea.sinCosecha ? (
          plural(cuenta("hecho"), "floración o cuidado", "floraciones y cuidados")
        ) : (
          <>
            {plural(cuenta("cosecha"), "cosecha", "cosechas")}
            {total_g > 0 || contado.length > 0 ? ` (${textoTotales(total_g, contado)})` : ""}
          </>
        )}{" "}
        ·{" "}
        {plural(cuenta("incidencia"), "incidencia", "incidencias")}
      </p>

      {compacta ? (
        <div className="lv-marco">
          <div className="lv-desplazable" role="img" aria-label={etiquetaDibujo.replace(". Se desplaza en horizontal", "")}>
            <div className="lv-lienzo" data-paso={pasoEje(dias)} style={{ "--zoom": 1, "--dias": dias } as CSSProperties}>
              {bandas}
            </div>
          </div>
        </div>
      ) : (
        <ZoomLineaDeVida niveles={nivelesZoom(dias)} dias={dias} etiqueta={etiquetaDibujo}>
          {bandas}
        </ZoomLineaDeVida>
      )}

      {compacta ? null : (
        <>
          <ul className="lv-leyenda" aria-label="Cómo se lee">
            <li className="fila fila-continua hueco-2">
              <span className="lv-muestra lv-tramo lv-fase" data-momento="pasada" data-par="true" aria-hidden="true" /> fase ya vivida
            </li>
            <li className="fila fila-continua hueco-2">
              <span className="lv-muestra lv-tramo lv-fase" data-momento="programada" aria-hidden="true" /> programada (trazo discontinuo)
            </li>
            {CARRILES.map(({ tipo, titulo }) => (
              <li key={tipo} className="fila fila-continua hueco-2">
                <span className="lv-hito lv-muestra-hito" data-tipo={tipo} aria-hidden="true">
                  {SIMBOLO_HITO[tipo]}
                </span>{" "}
                {titulo.toLowerCase()}
              </li>
            ))}
            {linea.tareas.length > 0 ? (
              <li className="fila fila-continua hueco-2">
                <span aria-hidden="true">✓ ○ !</span> tarea hecha, pendiente y vencida
              </li>
            ) : null}
            {linea.conClima
              ? (Object.keys(NIVELES_CLIMA) as NivelClima[]).map((n) => (
                  <li key={n} className="fila fila-continua hueco-2">
                    <span className="lv-muestra lv-celda" data-nivel={n} style={{ "--pct": n === "bien" ? 100 : n === "regular" ? 70 : n === "mal" ? 35 : 0 } as CSSProperties} aria-hidden="true" />{" "}
                    {NIVELES_CLIMA[n]}
                  </li>
                ))
              : null}
            {linea.hoy_s !== null ? (
              <li className="fila fila-continua hueco-2">
                <span className="lv-muestra lv-muestra-hoy" aria-hidden="true" /> hoy
              </li>
            ) : null}
          </ul>
          {linea.conClima ? null : <p className="meta lv-notas">Todavía no hay clima que resumir.</p>}
          <Explicacion resumen="Cómo leerla">
            <p className="meta lv-notas">
              Cada elemento lleva a su detalle: una anotación, al diario; una fase, a la pestaña Fases; una caja o un día
              del clima, a las gráficas de ese tramo.{" "}
              {linea.conClima
                ? "La barra de cada día, del color de su magnitud (el mismo que en las gráficas), es más alta cuanto más tiempo estuvo en consigna: llena si fue bien, más clara si regular y solo el contorno si mal. "
                : null}
              {linea.cajas.some((c) => c.manda === null)
                ? "De las estancias de antes de que se guardara no se sabe si mandaba en sus consignas. "
                : ""}
            </p>
          </Explicacion>
          {linea.hitos_fuera > 0 || linea.tareas_fuera > 0 ? (
            <p className="meta lv-notas">
              {linea.hitos_fuera > 0
                ? `${plural(linea.hitos_fuera, "anotación fechada", "anotaciones fechadas")} muy lejos del cultivo no ${linea.hitos_fuera === 1 ? "cabe" : "caben"} en el eje: ${linea.hitos_fuera === 1 ? "está" : "están"} en el diario. `
                : ""}
              {linea.tareas_fuera > 0
                ? `${plural(linea.tareas_fuera, "tarea pendiente", "tareas pendientes")} sin fecha (o con una muy lejana) no ${linea.tareas_fuera === 1 ? "sale" : "salen"} en el eje. `
                : ""}
            </p>
          ) : null}
          <TablaVida linea={linea} zona={zona} />
        </>
      )}
    </div>
  );
}

/** «manda», «no mandaba»…: en presente solo el tramo en el que sigue un cultivo en curso. */
function mandoCorto(c: CajaVida, enCurso: boolean): string {
  if (c.manda === null) return "";
  return `${c.manda ? "" : "no "}${enCurso && c.abierta ? "manda" : "mandaba"}`;
}

function Pct({ dia, variable }: { dia: DiaVida; variable: VariableClima }) {
  if (!dia.clima) return <>—</>;
  const pct = dia.clima.en_consigna[variable];
  if (pct !== null) return <>{Math.round(pct)} %</>;
  return <span className="no-disponible">{dia.clima.recortado ? "sin detalle" : "sin lecturas"}</span>;
}

/** La línea de vida como tabla: un renglón por día, con las mismas cosas y los mismos enlaces. */
export function TablaVida({ linea, zona }: { linea: LineaDeVida; zona: string }) {
  const fecha = formatoFecha("fecha", zona);
  const nombreFase = (f: FaseVida) =>
    f.estado === "programada" ? `${f.nombre} (programada)` : f.estado === "prevista" ? `${f.nombre} (sigue)` : f.nombre;
  const entradas = (x: DiaVida): (HitoVida | TareaVida)[] => [...x.hitos, ...x.tareas];
  return (
    <Plegable className="tabla-grafica tabla-vida" data-tabla-vida resumen="Ver la línea de vida como tabla, día a día">
      <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Tabla cronológica de ${linea.nombre}`}>
        <table>
          <caption>
            Cronología de {linea.nombre}: fase, caja, anotaciones, tareas y cuánto de cada día estuvo cada magnitud en
            consigna
          </caption>
          <thead>
            <tr>
              <th scope="col">Día</th>
              <th scope="col">Fase</th>
              <th scope="col">Caja</th>
              <th scope="col">Diario y tareas</th>
              {VARIABLES_CLIMA.map((v) => (
                <th scope="col" key={v}>
                  {NOMBRES_CLIMA[v]} en consigna
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linea.dias.map((x) => {
              const texto = `${fecha.format(new Date(x.desde_s * 1000))}`;
              return (
                <tr key={x.indice} data-dia={x.fecha} data-futuro={x.futuro || undefined}>
                  <th scope="row">
                    {x.href ? <Link href={x.href} aria-label={`${texto}: ver las gráficas de ese día`}>{texto}</Link> : texto}
                    <span className="lv-dia">
                      {x.dia >= 1 ? ` · día ${x.dia}` : ""}
                      {x.hoy ? " · hoy" : ""}
                    </span>
                  </th>
                  <td>
                    {x.fases.length === 0 ? (
                      "—"
                    ) : (
                      <Link href={linea.hrefFases}>{x.fases.map(nombreFase).filter((n, i, a) => a.indexOf(n) === i).join(" → ")}</Link>
                    )}
                  </td>
                  <td>
                    {x.cajas.length === 0
                      ? "—"
                      : x.cajas.map((c, i) => (
                          <span key={`${c.estacion_id}-${c.desde_s}`}>
                            {i > 0 ? " → " : ""}
                            <Link href={c.href}>{c.nombre}</Link>
                            {c.manda === null ? "" : ` (${mandoCorto(c, linea.enCurso)})`}
                          </span>
                        ))}
                  </td>
                  <td>
                    {entradas(x).length === 0 ? (
                      "—"
                    ) : (
                      <ul className="lista-limpia">
                        {entradas(x).map((e) => (
                          <li key={`${"tipo" in e ? "a" : "t"}${e.id}`}>
                            <Link href={e.href}>{e.etiqueta}</Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  {VARIABLES_CLIMA.map((v) => (
                    <td key={v} className="lv-numero">
                      <Pct dia={x} variable={v} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Plegable>
  );
}
