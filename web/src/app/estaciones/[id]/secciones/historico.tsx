// Sección «Histórico» del panel de una estación: las gráficas del periodo con las franjas de
// sus actuadores y, en su subpágina, la actividad de las salidas y la descarga en CSV.

import { IDS_SONDAS_AGUA } from "@/lib/api-estacion/agua";
import Link from "@/app/componentes/enlace";
import { actividadEnCache } from "@/lib/actividad-datos";
import { esIdFijo, nombreSalida, type FuncionSalida, type IdActuador } from "@/lib/api-estacion/tipos";
import { funcionDe } from "@/lib/api-estacion/composicion";
import { anadirDli } from "@/lib/dli-datos";
import { MARCAS_MAXIMAS, enlaceAGraficas } from "@/lib/explorador";
import { estacionConCo2, estacionConMagnitud } from "@/lib/co2-historico";
import { consignaAnteriorEnCache, NOMBRE_PERIODO_ANTERIOR } from "@/lib/consigna-anterior";
import { GrupoMedidas, MedidaPeriodo } from "../../../componentes/medida";
import { RANGOS_HISTORICO, historicoEnCache, type RangoHistorico } from "@/lib/historico";
import { REGISTRO_MAGNITUDES, propsGrafica } from "@/lib/magnitudes";
import { leerRetencion } from "@/lib/mantenimiento-historico";
import { periodoHistoricoEnCache } from "@/lib/periodo-historico";
import { fechaHora } from "@/lib/grafica";
import { serieVpd } from "@/lib/psicrometria";
import { rutaPlaca } from "@/lib/secciones-estacion";
import { enlaceCon } from "@/lib/vista";
import { BloqueActividad } from "../../../componentes/actividad";
import { Boton } from "../../../componentes/boton";
import { Campo } from "../../../componentes/campo";
import { Plegable } from "../../../componentes/plegable";
import { Explicacion, Seccion, EstadoVacio } from "../../../componentes/compartidos";
import { Grafica, type ActuadorFranja } from "../../../componentes/grafica";
import { SelectorSegmentado } from "../../../componentes/selector-segmentado";
import type { ContextoPanel, Pintores } from "./contexto";
import { conRutaBase } from "@/lib/ruta-base";

const ACTUADORES_FRANJA = {
  atomizador_a: { campo: "atomizador_a_on", nombre: "Atomizador A", verbo: "ha nebulizado" },
  atomizador_b: { campo: "atomizador_b_on", nombre: "Atomizador B", verbo: "ha nebulizado" },
  ventilador: { campo: "ventilador_on", nombre: "Ventilador", verbo: "ha ventilado" },
  calentador: { campo: "calentador_on", nombre: "Calentador", verbo: "ha calentado" },
} satisfies Record<IdActuador, ActuadorFranja>;

/** Qué hace una salida añadida en pasado, para el resumen de su franja. */
const VERBO_FUNCION: Partial<Record<FuncionSalida, string>> = {
  humedad: "ha nebulizado",
  extraccion: "ha ventilado",
  recirculacion: "ha movido el aire",
  calor: "ha calentado",
};

/** La franja de una salida añadida: «Atomizador C», con su nombre entero. */
function franjaExtra(id: string, funcion: FuncionSalida | null): ActuadorFranja {
  return { salida: id, nombre: nombreSalida(id), verbo: (funcion && VERBO_FUNCION[funcion]) ?? "ha estado encendida" };
}

export function SeccionHistorico({ ctx }: { ctx: ContextoPanel }) {
  const { estacion, vivo, pagina, profundo, rango, ruta, zona, desde_s, hasta_s, cubo_s, segundos, rangoPatrones } = ctx;
  // Con caché por cubo: el refresco de cada 5 s no recalcula el histórico. Solo en su
  // subpágina: en las demás no se lee.
  const puntos = pagina === "historico" ? historicoEnCache(estacion.id, rango, hasta_s, zona) : [];
  // Lo demás del periodo, con caché por el mismo cubo (src/lib/periodo-historico.ts), que se
  // recalcula en cuanto se anota algo o salta una alerta:
  // - cambios de fase, cosechas e incidencias de sus cultivos y alertas que saltaron, como
  //   marcas verticales en las gráficas; con tope, para que un año no se llene de líneas;
  // - cuánto tiempo estuvo cada magnitud en consigna (la misma cifra que los informes y los
  //   cultivos);
  // - las salidas añadidas con actividad guardada.
  const delPeriodo = pagina === "historico" ? periodoHistoricoEnCache(estacion.id, rango, hasta_s, zona) : null;
  const marcas = delPeriodo?.marcas ?? [];
  const marcasOmitidas = delPeriodo?.omitidas ?? 0;
  const periodo = delPeriodo?.estadisticas ?? null;
  // Y el del periodo anterior de la misma duración, para decir si es mejor o peor: es pasado,
  // así que va con caché por cubo y el refresco de cada 5 s no lo vuelve a consultar. Si el de
  // ahora ya lo recorta la retención, el anterior también: ni se mira.
  const anterior = periodo && !periodo.recortado ? consignaAnteriorEnCache(estacion.id, rango, desde_s) : null;
  const comparar = { periodoAnterior: NOMBRE_PERIODO_ANTERIOR[rango] };
  // Una caja sin sensor de CO₂ no enseña el suyo, salvo que lo llevara en el periodo.
  const conCo2 = estacionConCo2(estacion.id, puntos.some((p) => p.co2_ppm !== null) || (periodo?.co2.minutos ?? 0) > 0);
  // La luz medida, solo en las cajas con sensor de luz (o con datos de cuando lo llevaban).
  const conLuz = estacionConMagnitud(estacion.id, "luz", puntos.some((p) => p.luz_lux !== null));
  // Lo del segundo sensor de clima, solo en las cajas que lo llevan (o con datos de cuando lo
  // llevaban): en la gráfica de la humedad, junto al principal, y la temperatura en una suya.
  const conClima2 = estacionConMagnitud(estacion.id, "humedad_2", puntos.some((p) => p.humedad_2_pct !== null || p.temperatura_2_c !== null));
  const nombresClima2 = {
    nombre: vivo.estado?.sensores.clima_2?.sitio === "exterior" ? "Fuera de la caja" : "Segundo sensor",
    nombrePrincipal: "Sensor principal",
  };
  // La luz diaria estimada (DLI): un valor por día, así que en 24 h no dice nada.
  const dli = rango === "24h" ? null : anadirDli(puntos, estacion.id, zona, hasta_s).map((p) => ({ t: p.t, v: p.dli_mol ?? null }));
  // La humedad del suelo, igual: la segunda sonda va en la misma gráfica.
  const suelo = (["suelo_1", "suelo_2"] as const)
    .map((clave) => ({ clave, columna: REGISTRO_MAGNITUDES[clave].columna }))
    .filter(({ clave, columna }) => estacionConMagnitud(estacion.id, clave, puntos.some((p) => p[columna] !== null)));
  // El pH y la conductividad del agua, cada una en la suya: no comparten escala.
  const agua = IDS_SONDAS_AGUA.map((clave) => ({ clave, columna: REGISTRO_MAGNITUDES[clave].columna })).filter(({ clave, columna }) =>
    estacionConMagnitud(estacion.id, clave, puntos.some((p) => p[columna] !== null)),
  );
  // Las gráficas apiladas comparten cursor: leer una marca el mismo instante en las demás.
  const comun = {
    puntos,
    desde_s,
    hasta_s,
    cubo_s,
    zona,
    marcas,
    tituloMarcas: "Diario y alertas",
    sinListaMarcas: true,
    cursor: `historico-${estacion.id}`,
  };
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
          ...(delPeriodo?.salidas ?? []).filter((g) => !vivo.estado?.actuadores[g.id]),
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
            banda de la consigna en cada momento{conCo2 ? "; en CO₂, línea discontinua del máximo" : ""}. Los huecos son ratos en que
            la estación estaba apagada, o la web sin que la estación guardara esas lecturas. Barras bajo cada
            gráfica: parte del tiempo en que estuvo encendido cada actuador{rango === "24h" ? "; los ciclos se cuentan por minuto" : ""}. Líneas verticales: cambios
            de fase (▼), cosechas (●) e incidencias (✕) del diario de cultivo, y alertas que saltaron (▲); como mucho
            {` ${MARCAS_MAXIMAS}`}, las más importantes si hay más. Horas en la zona {zona}.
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
      {periodo && puntos.length > 0 ? (
        <GrupoMedidas columnas={conCo2 ? 3 : 2} data-en-consigna-periodo>
          <MedidaPeriodo magnitud="humedad" titulo="Humedad" unidad="%" decimales={1} recortado={periodo.recortado} enConsignaPct={periodo.humedad.en_consigna_pct} anteriorPct={anterior?.humedad} {...comparar} media={periodo.humedad.media} minimo={periodo.humedad.minimo} maximo={periodo.humedad.maximo} />
          {conCo2 ? <MedidaPeriodo magnitud="co2" titulo="CO₂" unidad="ppm" decimales={0} recortado={periodo.recortado} enConsignaPct={periodo.co2.en_consigna_pct} anteriorPct={anterior?.co2} {...comparar} media={periodo.co2.media} minimo={periodo.co2.minimo} maximo={periodo.co2.maximo} /> : null}
          <MedidaPeriodo magnitud="temperatura" titulo="Temperatura" unidad="°C" decimales={1} recortado={periodo.recortado} enConsignaPct={periodo.temperatura.en_consigna_pct} anteriorPct={anterior?.temperatura} {...comparar} media={periodo.temperatura.media} minimo={periodo.temperatura.minimo} maximo={periodo.temperatura.maximo} />
        </GrupoMedidas>
      ) : null}
      <div className="graficas" data-graficas="historico">
        <Grafica
          {...propsGrafica("humedad")}
          campo="humedad_pct"
          {...(conClima2 ? { segunda: { campo: "humedad_2_pct" as const, ...nombresClima2 } } : {})}
          // Sin gráfica de CO₂, la franja del ventilador va aquí: renovar el aire baja la humedad.
          actuadores={conCo2 ? franjas("atomizador_a", "atomizador_b") : franjas("atomizador_a", "atomizador_b", "ventilador")}
          {...comun}
        />
        {conCo2 ? <Grafica
          {...propsGrafica("co2")}
          campo="co2_ppm"
          actuadores={franjas("ventilador")}
          {...comun}
        /> : null}
        <Grafica
          {...propsGrafica("temperatura")}
          campo="temperatura_c"
          segunda={{ campo: "sustrato_c", nombre: REGISTRO_MAGNITUDES.sustrato.corto, nombrePrincipal: "Aire" }}
          actuadores={franjas("calentador")}
          {...comun}
        />
        {conClima2 ? (
          <Grafica
            {...propsGrafica("temperatura_2")}
            id="temperatura-2"
            titulo="Temperatura: los dos sensores"
            serie={puntos.map((p) => ({ t: p.t, v: p.temperatura_c }))}
            segunda={{ campo: "temperatura_2_c", ...nombresClima2 }}
            nota="El segundo sensor solo informa: la caja regula con el principal. Si los dos están en la caja y sus líneas se separan de forma sostenida, uno de los dos miente."
            {...comun}
          />
        ) : null}
        {conLuz ? (
          <Grafica
            {...propsGrafica("luz")}
            id="luz"
            serie={puntos.map((p) => ({ t: p.t, v: p.luz_lux }))}
            actuadores={extrasFranja.filter((e) => e.funcion === "luz").map((e) => franjaExtra(e.id, e.funcion))}
            {...comun}
          />
        ) : null}
        {dli?.some((d) => d.v !== null) ? (
          <Grafica
            {...propsGrafica("dli")}
            id="dli"
            serie={dli}
            nota="Lo estimado cada día con el sensor de luz o con el horario. Cada punto lleva el total de su día; hoy y los días con huecos se quedan sin línea."
            {...comun}
          />
        ) : null}
        {suelo.length > 0 ? (
          <Grafica
            {...propsGrafica(suelo[0].clave)}
            titulo={suelo.length > 1 ? REGISTRO_MAGNITUDES.suelo_1.titulo : REGISTRO_MAGNITUDES[suelo[0].clave].titulo}
            id="suelo"
            serie={puntos.map((p) => ({ t: p.t, v: p[suelo[0].columna] }))}
            segunda={suelo.length > 1 ? { campo: "suelo_2_pct", nombre: "Sonda 2", nombrePrincipal: "Sonda 1" } : undefined}
            {...comun}
          />
        ) : null}
        {agua.map(({ clave, columna }) => (
          <Grafica key={clave} {...propsGrafica(clave)} id={clave} serie={puntos.map((p) => ({ t: p.t, v: p[columna] }))} {...comun} />
        ))}
        {profundo ? (
          <Grafica
            {...propsGrafica("vpd")}
            id="vpd"
            serie={serieVpd(puntos)}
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
      {marcas.length > 0 ? (
        <div data-marcas-periodo>
          <h3 className="meta">Alertas y diario del periodo</h3>
          <ul className="resumen-actividad resumen-marcas">
            {[...marcas]
              .sort((a, b) => a.t - b.t)
              .map((m, i) => (
                <li key={i} className={`marca-${m.tipo}`}>
                  {m.etiqueta}, {fechaHora(m.t, zona)}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      {marcasOmitidas > 0 ? (
        <p className="meta" data-marcas-omitidas={marcasOmitidas}>
          Hay {marcasOmitidas} {marcasOmitidas === 1 ? "marca más que no se dibuja" : "marcas más que no se dibujan"} para no
          tapar las gráficas (se quedan las fases, las cosechas y las incidencias antes que las alertas, y las más
          recientes): elige un periodo más corto para verlas todas.
        </p>
      ) : null}
      <p className="meta enlaces-tarjeta" data-enlace-graficas>
        <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango })}>Abrir en el explorador de gráficas</Link>
        <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rangoPatrones, tipo: "calor" })} data-enlace-patron="calor">
          mapa de calor
        </Link>
        <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rangoPatrones, tipo: "distribucion" })} data-enlace-patron="distribucion">
          distribución
        </Link>
      </p>
      {actividad ? (
        // Una tarjeta por salida: en el móvil es lo más largo de la página y lo que menos se
        // mira, así que ahí va plegado (`plegable-estrecho`, como los grupos de Rendimiento);
        // con sitio, abierto y con su título de siempre. `#actividad` lo abre (`AbrirPlegada`).
        <Plegable
          className="seccion-plegable plegable-estrecho"
          data-plegable="actividad"
          resumen={<h3 className="titulo-plegable">Actividad</h3>}
        >
          <div id="actividad">
            <h3>Actividad</h3>
            <Explicacion>
              <p className="ayuda-seccion" data-ayuda-seccion>
                Cuánto trabajó cada salida en este periodo y, con la potencia y el caudal puestos en «Placa y composición»,
                la energía y el agua que gastó (estimadas). En el explorador de gráficas (abajo), varias cajas a la vez y
                fechas libres.
              </p>
            </Explicacion>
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
              <Link href={enlaceAGraficas({ estaciones: [estacion.id], rango: rango === "24h" ? "7d" : rango, tipo: "actividad" })} className="enlace-panel">
                Actividad en el explorador de gráficas
              </Link>
            </p>
          </div>
        </Plegable>
      ) : null}
      {profundo ? (
        <div className="exportar">
          <p>
            Descargar las lecturas de cada minuto, sin promediar, en CSV:{" "}
            <a href={conRutaBase(`/estaciones/${estacion.id}/exportar.csv`)} download>
              últimos 30 días
            </a>{" "}
            o entre dos fechas.
            {retencion !== null
              ? ` Solo quedan las de los últimos ${retencion} ${retencion === 1 ? "día" : "días"}: si pides fechas anteriores, el archivo sale incompleto y su nombre termina en «-incompleto».`
              : ""}
          </p>
          <form className="fila fila-continua hueco-3 exportar-fechas" action={conRutaBase(`/estaciones/${estacion.id}/exportar.csv`)} method="get">
            <Campo etiqueta="Desde">
              <input type="date" name="desde" required />
            </Campo>
            <Campo etiqueta="Hasta">
              <input type="date" name="hasta" required />
            </Campo>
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
