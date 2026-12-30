import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { rutaPlaca } from "@/lib/secciones-estacion";
import type { ReactNode } from "react";
import { motorAlertas } from "@/lib/alertas";
import { salidasConDato } from "@/lib/api-estacion/salidas";
import { nombreSalida } from "@/lib/api-estacion/tipos";
import { conCo2 } from "@/lib/co2-historico";
import { textoTotales } from "@/lib/cosecha";
import { ahoraSegundos } from "@/lib/cultivos";
import {
  HORA_ENVIO,
  informeActivado,
  informesSemana,
  leerSemana,
  rangoSemana,
  rutaInforme,
  semanaDe,
  semanaRelativa,
  ultimaSemanaCompleta,
  textoConsumoSemana,
  type InformeEstacion,
} from "@/lib/informes";
import { zonaHoraria } from "@/lib/zona-horaria";
import { ActuadorResumen, EnConsignaResumen, MedidaResumen, SIN_DATO, numero } from "../componentes/clima-cultivo";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { NoDisponible, Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace } from "@/app/componentes/boton";
import { Aviso } from "@/app/componentes/aviso";
import { formatoFecha } from "@/lib/fechas";
import { TablaDatos, type ColumnaTabla } from "@/app/componentes/tabla";

// Calcula el informe en cada visita: la semana en curso cambia cada minuto.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Informe semanal · Sistema" };

/** Una fila del informe: qué se mide y lo de esa semana. */
interface DatoInforme {
  id: string;
  titulo: string;
  valor: ReactNode;
}

/** Las dos columnas del informe, con la cabecera, la caja y la letra de la tabla común (tabla.tsx). */
const COLUMNAS_INFORME: readonly ColumnaTabla<DatoInforme>[] = [
  { id: "dato", titulo: "Dato", cabeceraDeFila: true, celda: (d) => d.titulo },
  // En un solo elemento: en la ficha del móvil la celda es flex y partiría el texto en columnas.
  { id: "semana", titulo: "Esa semana", sinEtiqueta: true, celda: (d) => <span>{d.valor}</span> },
];

function Informe({ informe, fechaHora }: { informe: InformeEstacion; fechaHora: Intl.DateTimeFormat }) {
  const { estacion, estadisticas: e, alertas, cultivo } = informe;
  const actuadores = salidasConDato(e);
  const conDatos = e.minutos_con_dato > 0;
  const clima: DatoInforme[] = conDatos
    ? [
        { id: "datos", titulo: "Datos", valor: e.cobertura_pct === null ? SIN_DATO : `${numero(e.cobertura_pct, 0)} % del tiempo` },
        {
          id: "humedad",
          titulo: "Humedad",
          valor: (
            <>
              <MedidaResumen e={e.humedad} decimales={1} unidad="%" /> · en consigna{" "}
              <EnConsignaResumen e={e.humedad} recortado={e.recortado} />
            </>
          ),
        },
        {
          id: "temperatura",
          titulo: "Temperatura",
          valor: (
            <>
              <MedidaResumen e={e.temperatura} decimales={1} unidad="°C" /> · en consigna{" "}
              <EnConsignaResumen e={e.temperatura} recortado={e.recortado} />
            </>
          ),
        },
        ...(conCo2(e) ? [{
          id: "co2",
          titulo: "CO₂",
          valor: (
            <>
              <MedidaResumen e={e.co2} decimales={0} unidad="ppm" /> · bajo el máximo{" "}
              <EnConsignaResumen e={e.co2} recortado={e.recortado} />
            </>
          ),
        }] : []),
        { id: "vpd", titulo: "VPD medio", valor: e.vpd_medio_kPa === null ? SIN_DATO : `${numero(e.vpd_medio_kPa, 2)} kPa` },
        ...actuadores.map((id) => ({
          id: `salida-${id}`,
          titulo: nombreSalida(id),
          valor: <ActuadorResumen a={e.actuadores[id] ?? { horas: null, pct: null, minutos: 0 }} />,
        })),
        ...(informe.actividad
          ? [
              {
                id: "actividad",
                titulo: "Actividad",
                valor: (
                  <ul className="alertas-informe">
                    {informe.actividad.lineas.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                    {informe.actividad.senales.map((l) => (
                      <li key={l} data-senal-informe>
                        <strong>Destacado:</strong> {l}
                      </li>
                    ))}
                  </ul>
                ),
              },
              {
                id: "consumo",
                titulo: "Consumo",
                valor: textoConsumoSemana(informe.actividad) ?? (
                  <>
                    Sin estimar: pon la potencia y el caudal de cada salida en la{" "}
                    <Link href={`${rutaPlaca(estacion.id)}#consumo`}>Placa y composición</Link>.
                  </>
                ),
              },
            ]
          : []),
      ]
    : [];
  const resto: DatoInforme[] = [
    {
      id: "alertas",
      titulo: "Alertas",
      valor:
        alertas.length === 0 ? (
          "ninguna"
        ) : (
          <ul className="alertas-informe">
            {alertas.map((a, i) => (
              <li key={i}>
                <time dateTime={new Date(a.activada_en * 1000).toISOString()}>
                  {fechaHora.format(new Date(a.activada_en * 1000))}
                </time>{" "}
                {a.titulo}
                {a.gravedad === "grave" ? " (grave)" : ""}
              </li>
            ))}
          </ul>
        ),
    },
    {
      id: "incidencias",
      titulo: "Incidencias",
      valor: (
        <>
          {e.reinicios} {e.reinicios === 1 ? "reinicio" : "reinicios"}, {e.desconexiones}{" "}
          {e.desconexiones === 1 ? "desconexión" : "desconexiones"}, {e.fallos_sensor}{" "}
          {e.fallos_sensor === 1 ? "fallo de sensor" : "fallos de sensor"}
        </>
      ),
    },
    {
      id: "cultivo",
      titulo: "Cultivo",
      valor: cultivo ? (
        <>
          <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>:{" "}
          {cultivo.cerrado ? `cerrado el día ${cultivo.dia}` : `día ${cultivo.dia}`}
          {cultivo.sin_cosecha
            ? null
            : cultivo.cosechas === 0
              ? ", sin cosechas esa semana"
              : `, ${cultivo.cosechas} ${cultivo.cosechas === 1 ? "cosecha" : "cosechas"} esa semana${
                  cultivo.cosechado_g > 0 || cultivo.cosechado_por_unidad.length > 0
                    ? ` (${textoTotales(cultivo.cosechado_g, cultivo.cosechado_por_unidad)})`
                    : ""
                }`}
        </>
      ) : (
        "sin cultivo en curso"
      ),
    },
  ];
  return (
    <Seccion id={`estacion-${estacion.id}`} className="informe" data-informe-estacion={estacion.id} titulo={<><Link href={`/estaciones/${estacion.id}`}>{estacion.nombre}</Link></>}>
      {conDatos ? null : <EstadoVacio>Sin lecturas guardadas esa semana: la web no recogió datos de esta estación.</EstadoVacio>}
      <TablaDatos
        titulo={`Informe de ${estacion.nombre}`}
        columnas={COLUMNAS_INFORME}
        filas={[...clima, ...resto]}
        clave={(d) => d.id}
        fila={(d) => ({ "data-dato-informe": d.id })}
      />
    </Seccion>
  );
}

/**
 * Informe semanal de todas las estaciones (`/informes?semana=AAAA-Www`), por defecto el de
 * la última semana completa. No está en la cabecera: se llega desde «Sistema» y desde el
 * grupo Registro del panel de cada estación. Es igual en los dos modos.
 */
export default async function Informes({ searchParams }: { searchParams: Promise<{ semana?: string | string[] }> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const { semana: pedida } = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const leida = typeof pedida === "string" ? leerSemana(pedida, zona) : null;
  const invalida = typeof pedida === "string" && pedida !== "" && leida === null;
  const semana = leida ?? ultimaSemanaCompleta(ahora_s, zona);
  const actual = semanaDe(ahora_s, zona);
  const anterior = semanaRelativa(semana, -1, zona);
  const siguiente = semanaRelativa(semana, 1, zona);
  const futura = semana.clave > actual.clave;
  const informes = futura ? [] : informesSemana(semana, { zona, ahora_s });
  const enCurso = semana.clave === actual.clave;
  const fechaHora = formatoFecha("diaSemanaHora", zona);
  const canales = motorAlertas().canales();

  return (
    <>
      <CabeceraSeccion titulo="Informe semanal" />

      <Seccion id="semana" titulo="La semana" tituloSoloLector>
        <p className="meta" data-semana={semana.clave}>
          Semana {semana.numero} de {semana.anio}, {rangoSemana(semana)}.
          {enCurso ? " Aún no ha terminado: cuenta lo que va de ella." : ""}
        </p>
        {invalida ? (
          <Aviso tono="aviso" como="p" role="status">
            «{pedida}» no es una semana (se escribe AAAA-Www, p. ej. {actual.clave}): se muestra la última completa.
          </Aviso>
        ) : null}
        <nav className="paginacion" aria-label="Semanas">
          <Link href={rutaInforme(anterior.clave)} rel="prev">
            ← Semana anterior
          </Link>
          <span className="meta">{semana.clave}</span>
          {siguiente.clave <= actual.clave ? (
            <Link href={rutaInforme(siguiente.clave)} rel="next">
              Semana siguiente →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      </Seccion>

      {futura ? (
        <Seccion id="estaciones" titulo="Informes de cada estación" tituloSoloLector>
          <NoDisponible>Esa semana todavía no ha empezado.</NoDisponible>
        </Seccion>
      ) : informes.length === 0 ? (
        <Seccion id="estaciones" titulo="Informes de cada estación" tituloSoloLector>
          <EstadoVacio
            para="El informe de cada semana resume, por caja, el clima frente a sus consignas, las alertas y lo anotado."
            accion={
              <BotonEnlace href="/estaciones">
                Dar de alta una estación
              </BotonEnlace>
            }
          >
            Todavía no hay estaciones.
          </EstadoVacio>
        </Seccion>
      ) : (
        // En un monitor ancho, las cajas lado a lado (utilidades.css): cada tabla junto a su dato.
        <div className="rejilla-secciones" data-informes>
          {informes.map((i) => (
            <Informe key={i.estacion.id} informe={i} fechaHora={fechaHora} />
          ))}
        </div>
      )}

      <Seccion id="envio" titulo="Envío" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          {!informeActivado() ? (
            <>
              El envío está apagado en la configuración del servidor (ver <Link href="/sistema#informe">Sistema</Link>).
            </>
          ) : canales.length === 0 ? (
            <>
              No hay canales de notificación configurados: el informe solo se ve aquí. Con un canal (
              <Link href="/sistema#alertas">Sistema</Link>), sale cada lunes a las {String(HORA_ENVIO).padStart(2, "0")}
              :00.
            </>
          ) : (
            <>
              Sale cada lunes a las {String(HORA_ENVIO).padStart(2, "0")}:00 por <strong>{canales.join(", ")}</strong>,
              un mensaje por estación con el resumen de la semana anterior.
            </>
          )}
        </p>} />
    </>
  );
}
