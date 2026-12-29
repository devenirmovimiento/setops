// Actividad del micelio estimada por el CO₂ (src/lib/micelio.ts): la explicación de qué es
// y qué no es, la sección de «Rendimiento y clima» de un cultivo (la serie a lo largo de su
// vida, con sus fases, cosechas y traslados marcados) y el resumen de «Cómo va» (la
// tendencia de los últimos días en una frase, con una minigráfica). Todo en el servidor.

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { ESTILOS_SERIE, enlaceAGraficas, type MarcaExplorador } from "@/lib/explorador";
import { fechaHora } from "@/lib/grafica";
import { TEXTOS_TENDENCIA, textoPendiente } from "@/lib/micelio";
import { puntosParaGrafica, type CompanieroMicelio, type MicelioCultivo, type ResumenMicelio } from "@/lib/micelio-datos";
import { Explicacion, EstadoVacio } from "./compartidos";
import { GraficaExplorador, type SerieGrafica } from "./grafica-explorador";
import type { Vista } from "@/lib/vista";
import { Minigrafica, textoMinigrafica } from "./minigrafica";

/** Lo corto de la explicación, para el día a día (una ayuda de una línea). */
export const EXPLICACION_CORTA_MICELIO =
  "Velocidad de subida del CO₂ con el ventilador parado: un indicador indirecto de la actividad, para comparar el cultivo consigo mismo; no es una medida absoluta.";

/**
 * Qué es la actividad del micelio y qué no es. Sale junto a cada sitio donde se enseña: en
 * día a día (`vista="diario"`), en una línea; si no, entera.
 */
export function ExplicacionMicelio({ children, vista }: { children?: ReactNode; vista?: Vista }) {
  if (vista === "diario") {
    return (
      <p className="ayuda-seccion" data-ayuda-seccion data-explicacion-micelio="corta">
        {EXPLICACION_CORTA_MICELIO}
      </p>
    );
  }
  return (
    <p className="ayuda-seccion" data-ayuda-seccion data-explicacion-micelio>
      Es la velocidad a la que sube el CO₂ de la caja mientras el ventilador está parado (la mediana de los
      tramos entre ventilaciones, en ppm por minuto): el micelio respira, y cuanto más activo está, más deprisa
      sube. Es una estimación indirecta: depende del volumen y de lo estanca que sea la caja, de la temperatura
      y de cuánto sustrato hay. Sirve para comparar un cultivo consigo mismo a lo largo del tiempo (cómo avanza
      la colonización, cuándo arranca una oleada, cuándo se apaga), no como medida absoluta ni para comparar
      cajas distintas sin más. No cuenta la primera lectura tras ventilar (el aire aún se mezcla), ni los tramos
      cortos o a los que les faltan lecturas, ni aquellos en que el CO₂ se queda cerca del aire de fuera o llega al
      máximo del sensor.
      {children ? <> {children}</> : null}
    </p>
  );
}

/** «Comparte la caja con «Shiitake 2»: …». `null` si no la comparte. */
export function AvisoCompartida({ companeros }: { companeros: CompanieroMicelio[] }) {
  if (companeros.length === 0) return null;
  const nombres = companeros.map((c, i) => (
    <span key={c.id}>
      {i > 0 ? (i === companeros.length - 1 ? " y " : ", ") : ""}
      <Link href={`/cultivos/${c.id}`}>«{c.nombre}»</Link>
    </span>
  ));
  return (
    <p className="meta" data-micelio-compartida>
      Ha compartido caja con {nombres}: el CO₂ es de todos los cultivos de la caja, así que esta actividad es la de
      la caja entera, no la de este cultivo solo.
    </p>
  );
}

/** La serie de un cultivo a lo largo de su vida (pestaña «Rendimiento y clima»). */
export function SeccionMicelio(props: {
  cultivoId: number;
  datos: MicelioCultivo;
  /** Del inicio del cultivo a ahora o a su cierre. */
  visible: { desde_s: number; hasta_s: number };
  marcas: MarcaExplorador[];
  zona: string;
  /** En día a día, la explicación va en una línea. */
  vista?: Vista;
  /** La explicación va aquí, delante de la serie; `false` si la lleva la sección como su `ayuda`. */
  conExplicacion?: boolean;
}) {
  const { cultivoId, datos, visible, marcas, zona } = props;
  // Una serie por caja (si volvió a una caja, sus estancias van en la misma serie).
  const porCaja = new Map<number, SerieGrafica>();
  for (const c of datos.cajas) {
    const s = porCaja.get(c.estacion_id);
    const puntos = puntosParaGrafica(c.puntos);
    if (s) s.puntos.push(...puntos);
    else porCaja.set(c.estacion_id, { nombre: c.nombre, indice: porCaja.size % ESTILOS_SERIE.length, puntos });
  }
  const series = [...porCaja.values()];
  const conDato = datos.cajas.flatMap((c) => c.puntos.filter((p) => p.v !== null));
  const cubo = datos.cubo_s >= 86_400 ? "un día" : "3 horas";

  return (
    <>
      {props.conExplicacion === false ? null : <ExplicacionMicelio vista={props.vista} />}
      <AvisoCompartida companeros={datos.compartida} />
      {conDato.length === 0 ? (
        <EstadoVacio data-micelio-vacio>
          Todavía no hay ningún tramo útil con el ventilador parado en las cajas de este cultivo. Se calcula cada hora a
          partir de las lecturas guardadas.
          {datos.descartados > 0
            ? ` Hay ${datos.descartados} ${datos.descartados === 1 ? "tramo que no ha servido" : "tramos que no han servido"} (cortos, con lecturas que faltan…): si el ventilador se enciende cada pocos minutos porque el CO₂ sube muy deprisa, no para lo bastante para medir la subida.`
            : ""}
        </EstadoVacio>
      ) : (
        <>
          <GraficaExplorador
            id={`micelio-${cultivoId}`}
            magnitud="micelio"
            titulo="Actividad del micelio (subida del CO₂ con el ventilador parado)"
            series={series}
            visible={visible}
            cubo_s={datos.cubo_s}
            zona={zona}
            marcas={marcas}
            consigna={false}
            sola
          />
          <Explicacion resumen="De dónde sale">
            <p className="meta" data-micelio-resumen>
              Cada punto: la mediana de {cubo}. {datos.tramos} {datos.tramos === 1 ? "tramo útil" : "tramos útiles"}
              {datos.descartados > 0 ? ` (y ${datos.descartados} que no sirvieron: cortos, con huecos…)` : ""} en toda su vida, del {fechaHora(conDato[0].t, zona)} al {fechaHora(conDato[conDato.length - 1].t, zona)}. Las líneas
              verticales son sus cambios de fase, cosechas y traslados.
            </p>
          </Explicacion>
        </>
      )}
      <p className="meta">
        <Link href={enlaceAGraficas({ cultivo: cultivoId, magnitudes: ["co2", "micelio"] })} className="enlace-panel" data-enlace-micelio>
          Verla en el explorador, junto al CO₂
        </Link>
      </p>
    </>
  );
}

/** La tendencia de los últimos días, para «Cómo va». */
export function ResumenActividadMicelio(props: {
  resumen: ResumenMicelio;
  companeros: CompanieroMicelio[];
  href: string;
}) {
  const { resumen, companeros, href } = props;
  const { tendencia, reciente, anterior } = resumen;
  const linea = resumen.linea.map((p) => ({ t: p.t, v: p.v }));
  const conDato = linea.some((p) => p.v !== null);
  const cifras =
    reciente !== null && anterior !== null && tendencia !== "sin-datos"
      ? ` (${textoPendiente(reciente)} en los últimos días, frente a ${textoPendiente(anterior)} antes)`
      : "";
  return (
    <div className="micelio-resumen" data-micelio-tendencia={tendencia}>
      <p>
        <strong>{TEXTOS_TENDENCIA[tendencia]}</strong>
        {cifras}.
      </p>
      {conDato ? (
        <Minigrafica
          serie={linea}
          desde_s={resumen.desde_s}
          hasta_s={resumen.hasta_s}
          unidad="ppm/min"
          decimales={1}
          minimoRango={1}
          tono="co2"
          cubo_s={6 * 3_600}
          texto={(textoMinigrafica(linea, "ppm/min", 1) ?? "").replace("últimas 24 h", "últimos días, en tramos de 6 h")}
        />
      ) : null}
      <p className="meta">
        Velocidad de subida del CO₂ con el ventilador parado, comparada consigo misma: no es una medida absoluta.
        {companeros.length > 0 ? " Comparte la caja con otros cultivos: es la actividad de la caja entera." : ""}{" "}
        <Link href={href}>Qué es y su serie entera</Link>
      </p>
    </div>
  );
}
