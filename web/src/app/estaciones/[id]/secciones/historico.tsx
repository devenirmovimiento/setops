// Sección «Histórico» del panel de una estación: las gráficas del periodo con las franjas de
// sus actuadores y, en su subpágina, la actividad de las salidas y la descarga en CSV.

import Link from "@/app/componentes/enlace";
import { actividadEnCache } from "@/lib/actividad-datos";
import { esIdFijo, nombreSalida, type FuncionSalida, type IdActuador } from "@/lib/api-estacion/tipos";
import { funcionDe } from "@/lib/api-estacion/composicion";
import { marcasCultivo } from "@/lib/cultivos";
import { enlaceAGraficas } from "@/lib/explorador";
import { RANGOS_HISTORICO, historicoEnCache, salidasGuardadas, type RangoHistorico } from "@/lib/historico";
import { leerRetencion } from "@/lib/mantenimiento-historico";
import { serieVpd } from "@/lib/psicrometria";
import { rutaPlaca } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { BloqueActividad } from "../../../componentes/actividad";
import { Boton } from "../../../componentes/boton";
import { Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { Grafica, type ActuadorFranja } from "../../../componentes/grafica";
import { SelectorSegmentado } from "../../../componentes/selector-segmentado";
import type { ContextoPanel, Pintores } from "./contexto";

const ACTUADORES_FRANJA = {
  atomizador_a: { campo: "atomizador_a_on", nombre: "Atomizador A", corto: "Atom. A", verbo: "ha nebulizado" },
  atomizador_b: { campo: "atomizador_b_on", nombre: "Atomizador B", corto: "Atom. B", verbo: "ha nebulizado" },
  ventilador: { campo: "ventilador_on", nombre: "Ventilador", corto: "Vent.", verbo: "ha ventilado" },
  calentador: { campo: "calentador_on", nombre: "Calentador", corto: "Calor", verbo: "ha calentado" },
} satisfies Record<IdActuador, ActuadorFranja>;

/** Qué hace una salida añadida en pasado, para el resumen de su franja. */
const VERBO_FUNCION: Partial<Record<FuncionSalida, string>> = {
  humedad: "ha nebulizado",
  extraccion: "ha ventilado",
  recirculacion: "ha movido el aire",
  calor: "ha calentado",
};

/** La franja de una salida añadida: «Atomizador C», «Atom. C». */
function franjaExtra(id: string, funcion: FuncionSalida | null): ActuadorFranja {
  const nombre = nombreSalida(id);
  const [cabeza, ...resto] = id.split("_");
  const abreviada = { atomizador: "Atom.", ventilador: "Vent.", calentador: "Calor" }[cabeza];
  const corto = abreviada && resto.length > 0 ? `${abreviada} ${resto.join(" ").toUpperCase().slice(0, 4)}` : nombre.slice(0, 8);
  return { salida: id, nombre, corto, verbo: (funcion && VERBO_FUNCION[funcion]) ?? "ha estado encendida" };
}

export function SeccionHistorico({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, vivo, pagina, profundo, rango, ruta, zona, desde_s, hasta_s, cubo_s, segundos, rangoPatrones } = ctx;
  // Con caché por cubo: el refresco de cada 5 s no recalcula el histórico. Solo en su
  // subpágina: en las demás no se lee.
  const puntos = pagina === "historico" ? historicoEnCache(estacion.id, rango, hasta_s, zona) : [];
  // Cambios de fase y cosechas de sus cultivos, como marcas verticales en las gráficas.
  const marcas = pagina === "historico" ? marcasCultivo(estacion.id, desde_s, hasta_s) : [];
  const comun = { puntos, desde_s, hasta_s, cubo_s, zona, marcas };
  // Franjas de actividad bajo cada gráfica. Si la estación dice ahora que un actuador no
  // está instalado no se dibuja; si no responde, deciden los datos del periodo.
  // Las salidas añadidas van bajo la gráfica de lo que mueven (por su función): las del
  // estado y, si la estación no responde, las que tienen actividad guardada en el periodo.
  const extrasFranja =
    pagina === "historico"
      ? [
          ...Object.entries(vivo.estado?.actuadores ?? {})
            .filter(([id, a]) => !esIdFijo(id) && a?.instalado !== false)
            .map(([id, a]) => ({ id, funcion: a?.funcion ?? null })),
          ...salidasGuardadas(estacion.id, desde_s, hasta_s).filter((g) => !vivo.estado?.actuadores[g.id]),
        ]
      : [];
  const franjas = (...ids: IdActuador[]) => {
    const funciones = ids.map((a) => funcionDe(a));
    return [
      ...ids.filter((a) => vivo.estado?.actuadores[a]?.instalado !== false).map((a): ActuadorFranja => ACTUADORES_FRANJA[a]),
      ...extrasFranja
        .filter((e) => funciones.includes(e.funcion) || (e.funcion === "recirculacion" && funciones.includes("extraccion")))
        .map((e) => franjaExtra(e.id, e.funcion)),
    ];
  };

  let retencion: number | null = null;
  if (profundo) {
    try {
      retencion = leerRetencion();
    } catch {
      // Un valor que no vale no borra nada (se avisa en el registro al arrancar).
    }
  }
  // Solo en «Histórico»: recorre los minutos del periodo (con caché de un minuto).
  const actividad = profundo ? actividadEnCache(estacion.id, desde_s, hasta_s, zona) : null;
  return (
    <Seccion
      id="historico"
      titulo="Histórico"
      acciones={
        profundo ? (
          <SelectorSegmentado
            etiqueta="Periodo"
            desplazar={false}
            actual={rango}
            opciones={(Object.keys(RANGOS_HISTORICO) as RangoHistorico[]).map((r) => ({
              id: r,
              texto: RANGOS_HISTORICO[r].etiqueta,
              href: enlaceCon(ruta, { rango: r === "24h" ? undefined : r }),
            }))}
          />
        ) : null
      }
      ayudaAbajo
      ayuda={
        profundo ? (
          <p className="meta" data-leyenda-historico>
            Línea: valor medido{rango === "24h" ? " (una lectura por minuto)" : ", promediado"}. Franja: objetivo ±
            banda de la consigna en cada momento; en CO₂, línea discontinua del máximo. Los huecos son ratos en que
            la estación estaba apagada, o la web sin que la estación guardara esas lecturas. Barras bajo cada
            gráfica: parte del tiempo en que estuvo encendido cada actuador{rango === "24h" ? "; los ciclos se cuentan por minuto" : ""}. Líneas verticales: cambios
            de fase (▼) y cosechas (●) del diario de cultivo. Horas en la zona {zona}.
            {RANGOS_HISTORICO[rango].horario
              ? " En 90 días y 1 año los puntos son medias de 3 h y de un día (de medianoche a medianoche en esa zona) hechas con el resumen de cada hora."
              : ""}
            {retencion !== null && !RANGOS_HISTORICO[rango].horario && segundos > retencion * 86_400
              ? ` Las lecturas por minuto se guardan ${retencion} ${retencion === 1 ? "día" : "días"}: para ver más atrás, usa 90 días o 1 año.`
              : ""}
          </p>
        ) : null
      }
    >
      {puntos.length === 0 ? (
        <EstadoVacio dibujo="sin-datos">
          Todavía no hay histórico en este periodo. Mientras la web está en marcha guarda una lectura por minuto
          de cada estación que responde.
        </EstadoVacio>
      ) : null}
      <div className="graficas">
        <Grafica
          titulo="Humedad relativa"
          unidad="%"
          decimales={1}
          minimoRango={10}
          campo="humedad_pct"
          consigna={{ tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" }}
          tono="hr"
          actuadores={franjas("atomizador_a", "atomizador_b")}
          {...comun}
        />
        <Grafica
          titulo="CO₂"
          unidad="ppm"
          decimales={0}
          minimoRango={200}
          campo="co2_ppm"
          consigna={{ tipo: "maximo", maximo: "co2_maximo_ppm" }}
          tono="co2"
          actuadores={franjas("ventilador")}
          {...comun}
        />
        <Grafica
          titulo="Temperatura"
          unidad="°C"
          decimales={1}
          minimoRango={4}
          campo="temperatura_c"
          consigna={{ tipo: "banda", objetivo: "t_objetivo_c", banda: "t_banda_c" }}
          segunda={{ campo: "sustrato_c", nombre: "Sustrato", nombrePrincipal: "Aire" }}
          tono="temp"
          actuadores={franjas("calentador")}
          {...comun}
        />
        {profundo ? (
          <Grafica
            titulo="Déficit de presión de vapor"
            unidad="kPa"
            decimales={2}
            minimoRango={0.2}
            id="vpd"
            serie={serieVpd(puntos)}
            consigna={{ tipo: "ninguna" }}
            tono="vpd"
            nota={
              "Lo que le falta al aire para saturarse, calculado con la temperatura y la humedad: cuanto más bajo, menos se seca el cultivo." +
              (rango === "24h"
                ? ""
                : " Con promedios es una aproximación: sale de la media de temperatura y de humedad de cada tramo.")
            }
            {...comun}
          />
        ) : null}
      </div>
      <p className="meta" data-enlace-graficas>
        <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango })}>Abrir este periodo en el explorador de gráficas</Link>
        : otras cajas a la vez, más magnitudes, fechas libres y acercar un tramo. Para ver lo que se repite cada día
        y cuánto tiempo pasa la caja en cada valor:{" "}
        <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rangoPatrones, tipo: "calor" })} data-enlace-patron="calor">
          mapa de calor por día y hora
        </Link>{" "}
        y{" "}
        <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rangoPatrones, tipo: "distribucion" })} data-enlace-patron="distribucion">
          distribución
        </Link>
        .
      </p>
      {actividad ? (
        <div className="bloque-actividad-estacion" id="actividad">
          <h3>Actividad</h3>
          <p className="ayuda-seccion" data-ayuda-seccion>
            Cuánto trabajó cada salida en este periodo y, con la potencia y el caudal puestos en «Placa y composición»,
            la energía y el agua que gastó (estimadas).
          </p>
          <BloqueActividad
            id="actividad-estacion"
            actividad={actividad}
            enlaceConsumo={`${rutaPlaca(estacion.id)}#consumo`}
            deposito={actividad.deposito}
            deposito_h={actividad.deposito_h}
            cultivos={actividad.cultivos.map((c) => ({
              id: c.cultivo_id,
              nombre: c.nombre,
              energia_kwh: c.energia_kwh,
              agua_l: c.agua_l,
              coste: c.coste,
              compartido: c.compartido,
            }))}
            graficas={rango !== "24h"}
          />
          <p className="meta" data-enlace-actividad>
            <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rango === "24h" ? "7d" : rango, tipo: "actividad" })}>
              Actividad en el explorador de gráficas
            </Link>
            : varias cajas a la vez y fechas libres.
          </p>
        </div>
      ) : null}
      {profundo ? (
        <div className="exportar">
          <p>
            Descargar las lecturas de cada minuto, sin promediar, en CSV:{" "}
            <a href={`/estaciones/${estacion.id}/exportar.csv`} download>
              últimos 30 días
            </a>{" "}
            o entre dos fechas.
            {retencion !== null
              ? ` Solo quedan las de los últimos ${retencion} ${retencion === 1 ? "día" : "días"}: si pides fechas anteriores, el archivo sale incompleto y su nombre termina en «-incompleto».`
              : ""}
          </p>
          <form className="fila" action={`/estaciones/${estacion.id}/exportar.csv`} method="get">
            <label>
              Desde <input type="date" name="desde" required />
            </label>
            <label>
              hasta <input type="date" name="hasta" required />
            </label>
            <Boton type="submit" variante="secundario">
              Descargar CSV
            </Boton>
          </form>
        </div>
      ) : null}
    </Seccion>
  );
}

export const PINTORES_HISTORICO: Pintores<"historico"> = {
  historico: (ctx) => <SeccionHistorico ctx={ctx} />,
};
