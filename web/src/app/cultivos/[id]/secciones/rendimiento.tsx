// «Rendimiento y clima» de un cultivo: su línea de vida, la actividad del micelio (solo en
// setas), lo cosechado por oleada (o por corte: src/lib/tipo-cultivo.ts), lo medido en la planta o el bloque y el clima por fases. Cada una se calcula solo si se pinta.

import Link from "@/app/componentes/enlace";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { textoTotales } from "@/lib/cosecha";
import { listarAnotaciones } from "@/lib/cultivos";
import { MAXIMO_COMPARAR, enlaceComparar } from "@/lib/comparar";
import { ofreceCrearReceta, rutaRecetaDeCultivo } from "@/lib/receta-de-cultivo";
import { BotonEnlace } from "@/app/componentes/boton";
import { climaCultivoEnCache, fasesCultivo } from "@/lib/estadisticas";
import { mismaEspecieConMedidas, seriesDeCultivo } from "@/lib/medidas-cultivo-datos";
import { enlaceAnotar } from "@/lib/secciones-cultivo";
import { enlaceAGraficas } from "@/lib/explorador";
import { marcasExplorador } from "@/lib/explorador-datos";
import { lineaDeVida } from "@/lib/linea-de-vida";
import { estacionConCo2 } from "@/lib/co2-historico";
import { micelioDeCultivo } from "@/lib/micelio-datos";
import { laTanda, ultimaTanda, vocabulario } from "@/lib/tipo-cultivo";
import { TablaClima } from "../../../componentes/clima-cultivo";
import { Ayuda, Seccion } from "../../../componentes/compartidos";
import { LineaDeVidaCultivo } from "../../../componentes/linea-de-vida";
import { GraficaMedida } from "../../../componentes/grafica-medida";
import { ExplicacionMicelio, SeccionMicelio } from "../../../componentes/micelio";
import { BarrasOleadas, TablaRendimiento } from "../../../componentes/rendimiento-cultivo";
import type { ContextoCultivo, PintoresCultivo } from "./contexto";

/** Toda la historia del cultivo sobre un mismo eje (una consulta de clima por día vivido). */
export function SeccionVida({ ctx }: { ctx: ContextoCultivo }) {
  const vida = lineaDeVida(ctx.cultivo, ctx.ahora_s, ctx.zona);
  return (
    <Seccion
      id="vida"
      titulo="Línea de vida"
      ayuda={
        <Ayuda larga vista={ctx.vista}>
          Toda la historia del cultivo sobre un mismo eje de tiempo: sus fases (las que aún no han llegado, con
          trazo discontinuo), las cajas por las que ha pasado, lo anotado en el diario, cuánto de cada día estuvo
          cada magnitud en consigna y sus tareas. En un cultivo largo se puede acercar y desplazar; en el móvil se
          lee de arriba abajo.
        </Ayuda>
      }
    >
      <LineaDeVidaCultivo linea={vida} zona={ctx.zona} />
    </Seccion>
  );
}

/** La serie entera de la actividad del micelio, con sus fases, cosechas y traslados marcados. */
export function SeccionMicelioCultivo({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, ahora_s, zona } = ctx;
  const micelio = micelioDeCultivo(cultivo, ahora_s, zona);
  // Sale del CO₂: sin su sensor en ninguna de sus cajas (ni datos de cuando lo llevaran), no hay serie.
  const conSensor = micelio.cajas.length === 0 || micelio.cajas.some((c) => estacionConCo2(c.estacion_id, c.puntos.some((p) => p.v !== null)));
  const marcasMicelio = marcasExplorador(
    micelio.cajas.map((c) => ({
      estacion: { id: c.estacion_id, nombre: c.nombre },
      tramos: [{ desde_s: c.desde_s, hasta_s: c.hasta_s }],
    })),
    cultivo.id,
  ).filter((m) => m.tipo === "fase" || m.tipo === "cosecha" || m.tipo === "traslado");
  return (
    <Seccion
      id="micelio"
      ayuda={<ExplicacionMicelio vista={ctx.vista} />}
      titulo={
        <>
          Actividad del micelio
          <AyudaTermino clave="actividad-micelio" />
        </>
      }
    >
      {conSensor ? (
        <SeccionMicelio
          cultivoId={cultivo.id}
          datos={micelio}
          visible={{ desde_s: cultivo.inicio, hasta_s: Math.max(cultivo.fin ?? ahora_s, cultivo.inicio + 3_600) }}
          marcas={marcasMicelio}
          zona={zona}
          vista={ctx.vista}
          conExplicacion={false}
        />
      ) : (
        <p className="meta" data-sin-sensor-co2>
          La caja no lleva sensor de CO₂, y esta actividad se calcula con él.
        </p>
      )}
    </Seccion>
  );
}

export function SeccionRendimiento({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, cosecha, profundo, vista, fecha } = ctx;
  const voc = vocabulario(cultivo.tipo);
  const { tanda } = voc;
  const ultima = cosecha.oleadas.find((o) => o.oleada !== null && o.oleada === cosecha.ultima_oleada) ?? null;
  return (
    <Seccion
      id="rendimiento"
      className="rendimiento-cultivo"
      titulo="Rendimiento"
      ayuda={
        profundo ? (
          <Ayuda larga vista={vista}>
            {voc.explicacionTanda} Los días son de calendario. Las cosechas apuntadas antes de que hubiera{" "}
            {tanda.plural} salen como «sin {tanda.singular}» y no cuentan para los días entre {tanda.plural}.
          </Ayuda>
        ) : null
      }
    >
      <p data-rendimiento-resumen>
        Cosechado: <strong>{textoTotales(cosecha.total_g, cosecha.por_unidad)}</strong> en {cosecha.cosechas}{" "}
        {cosecha.cosechas === 1 ? "cosecha" : "cosechas"}
        {ultima ? (
          <>
            {" "}
            · {ultimaTanda(tanda)}: <strong>{laTanda(tanda, ultima.oleada!)}</strong>, {textoTotales(ultima.gramos, ultima.por_unidad)} en {ultima.cosechas}{" "}
            {ultima.cosechas === 1 ? "cosecha" : "cosechas"}
          </>
        ) : (
          ` · sin ${tanda.singular} ${tanda.femenino ? "apuntada" : "apuntado"}`
        )}
        .
      </p>
      {profundo ? (
        <>
          <TablaRendimiento rendimiento={cosecha} nombre={cultivo.nombre} fecha={fecha} />
          <BarrasOleadas oleadas={cosecha.oleadas} id={`barras-oleadas-${cultivo.id}`} tipo={cultivo.tipo} />
        </>
      ) : null}
      {/* Con el clima pintado debajo, el enlace a las gráficas va allí. */}
      {ctx.pintadas.has("clima") ? null : (
        <p className="meta" data-enlace-graficas>
          <Link href={enlaceAGraficas({ cultivo: cultivo.id })}>Ver las gráficas de todo el cultivo</Link>, con sus
          fases, cosechas y traslados marcados.
        </p>
      )}
    </Seccion>
  );
}

/** Lo medido en la planta o el bloque: una gráfica por medida, sobre las fases, con su ritmo. */
export function SeccionMedidas({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo, ahora_s, zona } = ctx;
  const series = seriesDeCultivo(cultivo.id);
  const fechas = series.flatMap((s) => s.lineas.flatMap((l) => l.puntos.map((p) => p.ts)));
  // De su inicio a su cierre o a ahora; una medida apuntada con una fecha de fuera, también cabe.
  const visible = {
    desde_s: Math.min(cultivo.inicio, ...fechas),
    hasta_s: Math.max(cultivo.fin ?? ahora_s, cultivo.inicio + 3_600, ...fechas),
  };
  const fases = fasesCultivo(cultivo, listarAnotaciones(cultivo.id), ahora_s);
  const parecidos = mismaEspecieConMedidas(cultivo, series.map((s) => s.clave), MAXIMO_COMPARAR - 1);
  return (
    <Seccion
      id="medidas"
      titulo="Medidas"
      ayuda={
        <Ayuda larga vista={ctx.vista}>
          Lo que has medido en la planta o el bloque, con una gráfica por medida: una línea por ejemplar, sobre las fases
          del cultivo. El ritmo es lo que ha cambiado desde la medida anterior, repartido por día o por semana. Para
          corregir o borrar una medida, búscala en el diario.
        </Ayuda>
      }
    >
      <div className="graficas">
        {series.map((s) => (
          <GraficaMedida key={s.clave} id={`medida-${s.clave.replace(/[^a-z0-9]+/g, "-")}`} serie={s} fases={fases} visible={visible} zona={zona} cursor="medidas" />
        ))}
      </div>
      <p className="meta enlaces-tarjeta" data-enlaces-medidas>
        <Link href={enlaceAnotar(cultivo.id, "medida")}>Apuntar una medida</Link>
        <Link href={enlaceAGraficas({ cultivo: cultivo.id, medidas: true })}>Verlas junto al clima</Link>
        {parecidos.length > 0 ? (
          <Link href={enlaceComparar([cultivo.id, ...parecidos])} data-comparar-medidas>
            {`Compararlas con ${parecidos.length === 1 ? "otro cultivo" : `otros ${parecidos.length} cultivos`} de ${cultivo.especie}`}
          </Link>
        ) : null}
      </p>
    </Seccion>
  );
}

/** El clima por fases: consultas agregadas sobre sus lecturas, solo en su subpágina. */
export function SeccionClima({ ctx }: { ctx: ContextoCultivo }) {
  const { cultivo } = ctx;
  // Todo el diario: los tramos del clima van de un cambio de fase al siguiente.
  const clima = climaCultivoEnCache(cultivo, listarAnotaciones(cultivo.id), ctx.ahora_s);
  return (
    <Seccion
      id="clima"
      className="clima-cultivo"
      titulo="Clima del cultivo"
      ayuda={
        <p className="ayuda-seccion" data-ayuda-seccion>
          Lo que ha medido la estación en cada fase (los tramos entre cambios de fase del diario) y en todo el
          cultivo. «En consigna» es el tiempo con la humedad y la temperatura dentro de la banda que había puesta en
          cada momento, y con el CO₂ sin pasar de su máximo; «cobertura», los minutos con lectura guardada sobre los
          del tramo. En las gráficas de todo el cultivo, el clima de cada caja durante su estancia lleva marcadas las
          fases, las cosechas y los traslados, y la actividad de las salidas, el agua y la energía que le tocan
          (estimadas, a partes iguales si compartía la caja).
        </p>
      }
    >
      <TablaClima clima={clima} nombre={cultivo.nombre} fechaHora={ctx.fechaHora} />
      <p className="meta enlaces-tarjeta" data-enlace-graficas>
        <Link href={enlaceAGraficas({ cultivo: cultivo.id })}>Gráficas de todo el cultivo</Link>
        <Link href={enlaceAGraficas({ cultivo: cultivo.id, tipo: "calor" })} data-enlace-patron="calor">
          mapa de calor
        </Link>
        <Link href={enlaceAGraficas({ cultivo: cultivo.id, tipo: "distribucion" })} data-enlace-patron="distribucion">
          distribución por fase
        </Link>
        <Link href={enlaceAGraficas({ cultivo: cultivo.id, tipo: "actividad" })} data-enlace-patron="actividad">
          actividad de las salidas
        </Link>
      </p>
      {/* Cerrado, o en curso con más de una fase: una receta con lo que de verdad tuvo (src/lib/receta-de-cultivo.ts). */}
      {ofreceCrearReceta(cultivo, clima.fases.length) ? (
        <p data-crear-receta>
          <BotonEnlace href={rutaRecetaDeCultivo(cultivo.id)} variante="secundario">
            Crear receta de este cultivo
          </BotonEnlace>{" "}
          <span className="meta">Con lo que duró cada fase y las consignas que más tiempo estuvieron puestas; antes de guardar se ve qué cambia.</span>
        </p>
      ) : null}
    </Seccion>
  );
}

export const PINTORES_RENDIMIENTO: PintoresCultivo<"vida" | "micelio" | "rendimiento" | "medidas" | "clima"> = {
  vida: (ctx) => <SeccionVida ctx={ctx} />,
  micelio: (ctx) => <SeccionMicelioCultivo ctx={ctx} />,
  rendimiento: (ctx) => <SeccionRendimiento ctx={ctx} />,
  medidas: (ctx) => <SeccionMedidas ctx={ctx} />,
  clima: (ctx) => <SeccionClima ctx={ctx} />,
};
