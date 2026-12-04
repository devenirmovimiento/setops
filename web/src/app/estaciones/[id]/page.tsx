import Link from "next/link";
import { notFound } from "next/navigation";
import { alertasActivas, alertasResueltas } from "@/lib/alertas";
import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { CAPACIDADES, fueraDeServicio, type IdActuador } from "@/lib/api-estacion/tipos";
import { cultivoEnCurso, diasTranscurridos, marcasCultivo } from "@/lib/cultivos";
import { avisoIncompatible, buscarEstacion, listarEstaciones, pideToken, tieneCapacidad } from "@/lib/estaciones";
import { duracion } from "@/lib/duracion";
import { listarEventos } from "@/lib/eventos";
import { ventiladorCitaRenovacion } from "@/lib/explicacion";
import { TAMANO_MAXIMO_FIRMWARE } from "@/lib/ota";
import { listarPerfiles } from "@/lib/perfiles";
import { RANGOS_HISTORICO, esRangoHistorico, historicoEnCache, type RangoHistorico } from "@/lib/historico";
import { leerRetencion } from "@/lib/mantenimiento-historico";
import { serieVpd } from "@/lib/psicrometria";
import { recolector } from "@/lib/recolector";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AlertasActivas, AlertasResueltas } from "../../componentes/alertas";
import { AutoRefresco } from "../../componentes/auto-refresco";
import { Avisos, EstadoConexion } from "../../componentes/avisos";
import { FormularioConsignas } from "../../componentes/formulario-consignas";
import { FormularioFirmware } from "../../componentes/formulario-firmware";
import { FormularioToken } from "../../componentes/formulario-token";
import { Grafica, type ActuadorFranja } from "../../componentes/grafica";
import { resumenCosecha } from "../../componentes/lista-cultivos";
import { ListaEventos } from "../../componentes/lista-eventos";
import { SeccionInstalacion } from "../../componentes/seccion-instalacion";
import { SeccionNombre } from "../../componentes/seccion-nombre";
import { SeccionPausa } from "../../componentes/seccion-pausa";
import { SeccionPrueba } from "../../componentes/seccion-prueba";
import { InsigniaFueraDeServicio, SeccionServicio } from "../../componentes/seccion-servicio";
import { TarjetaEstado } from "../../componentes/tarjeta-estado";

export const dynamic = "force-dynamic";

const ACTUADORES_FRANJA = {
  atomizador_a: { campo: "atomizador_a_on", nombre: "Atomizador A", corto: "Atom. A", verbo: "ha nebulizado" },
  atomizador_b: { campo: "atomizador_b_on", nombre: "Atomizador B", corto: "Atom. B", verbo: "ha nebulizado" },
  ventilador: { campo: "ventilador_on", nombre: "Ventilador", corto: "Vent.", verbo: "ha ventilado" },
  calentador: { campo: "calentador_on", nombre: "Calentador", corto: "Calor", verbo: "ha calentado" },
} satisfies Record<IdActuador, ActuadorFranja>;

function n(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

export default async function PanelEstacion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ rango?: string | string[] }>;
}) {
  const { id } = await params;
  const { rango: rangoPedido } = await searchParams;
  const estacion = /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
  if (!estacion) notFound();
  const rango: RangoHistorico = esRangoHistorico(rangoPedido) ? rangoPedido : "24h";

  const { vivo, conexion, avisos, ahora } = await recolector().instantanea(estacion);

  const hasta_s = Math.floor(ahora / 1000);
  const { segundos, cubo_s } = RANGOS_HISTORICO[rango];
  const desde_s = hasta_s - segundos;
  // Con caché por cubo: el refresco de cada 5 s no recalcula el histórico.
  const zona = zonaHoraria();
  const puntos = historicoEnCache(estacion.id, rango, hasta_s, zona);
  let retencion: number | null = null;
  try {
    retencion = leerRetencion();
  } catch {
    // Un valor que no vale no borra nada (se avisa en el registro al arrancar).
  }
  // Cambios de fase y cosechas de sus cultivos, como marcas verticales en las gráficas.
  const marcas = marcasCultivo(estacion.id, desde_s, hasta_s);
  const comun = { puntos, desde_s, hasta_s, cubo_s, zona, marcas };
  const cultivo = cultivoEnCurso(estacion.id);
  const c = vivo.consignas;
  const incompatible = avisoIncompatible(estacion);
  // `capacidades` null = aún sin leer (alta anterior): se ofrece como hasta ahora.
  const eventos = listarEventos(estacion.id, { porPagina: 20 });
  const alertas = alertasActivas(estacion.id);
  const resueltas = alertasResueltas(estacion.id, 10);
  // Franjas de actividad bajo cada gráfica. Si la estación dice ahora que un actuador no
  // está instalado no se dibuja; si no responde, deciden los datos del periodo.
  const franjas = (...ids: IdActuador[]) =>
    ids.filter((a) => vivo.estado?.actuadores[a]?.instalado !== false).map((a) => ACTUADORES_FRANJA[a]);
  const sinOta = estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.ota);
  const loPide = pideToken(estacion);
  const fuera = fueraDeServicio(vivo.estado);
  const sinConsignas = estacion.capacidades !== null && !tieneCapacidad(estacion, CAPACIDADES.consignas);

  // Los ajustes de la instalación no los guarda el recolector: salen de una caché de un
  // minuto por estación, no de una petición a la placa en cada refresco de 5 s.
  const { ajustes, error: errorAjustes } = await ajustesDelPanel(estacion, conexion);

  return (
    <>
      <p className="migas">
        <Link href="/">← Estaciones</Link>
      </p>

      <section className="panel" data-estacion={estacion.nombre}>
        <div className="titulo-seccion">
          <div className="tarjeta-cabecera">
            <h1>{estacion.nombre}</h1>
            {fuera ? <InsigniaFueraDeServicio /> : null}
            <EstadoConexion conexion={conexion} />
          </div>
          <AutoRefresco segundos={5} datos={ahora} zona={zona} />
        </div>
        <p className="meta">
          {estacion.direccion} · {estacion.mac} · firmware {vivo.estado?.version ?? estacion.version_firmware ?? "?"}
        </p>

        <AlertasActivas alertas={alertas} ahora={ahora} />
        <Avisos avisos={avisos} />

        {vivo.estado ? (
          <div className={conexion === "desconectada" ? "tarjeta caducada" : "tarjeta"}>
            {conexion === "desconectada" ? (
              <p className="meta">Último estado conocido, ya no es actual:</p>
            ) : null}
            <TarjetaEstado estado={vivo.estado} consignas={c} />
          </div>
        ) : null}

        {/* Cada medida ya lleva su objetivo y la frase del ventilador dice cada cuánto renueva
            el aire; aquí solo queda lo que no diga ninguna de las dos. */}
        {c && !vivo.estado ? (
          <p className="meta consignas-resumen">
            Consignas: HR {n(c.humedad.objetivo_pct)} ± {n(c.humedad.banda_pct)} % · CO₂ máx.{" "}
            {n(c.co2.maximo_ppm)} ppm · {n(c.temperatura.objetivo_c)} ± {n(c.temperatura.banda_c)} °C · renovación{" "}
            {duracion(c.renovacion.duracion_s)} cada {duracion(c.renovacion.periodo_s)}
          </p>
        ) : c && !fuera && !ventiladorCitaRenovacion(vivo.estado?.actuadores.ventilador, c) ? (
          <p className="meta consignas-resumen">
            Renovación del aire: {duracion(c.renovacion.duracion_s)} cada {duracion(c.renovacion.periodo_s)}
          </p>
        ) : null}
      </section>

      <SeccionServicio estacion={estacion} fuera={vivo.estado?.fuera_de_servicio} conexion={conexion} />

      <SeccionPausa estacion={estacion} pausa={vivo.estado?.pausa} conexion={conexion} fuera={fuera} />

      <section id="cultivo">
        <div className="titulo-seccion">
          <h2>Cultivo</h2>
          <Link href={`/cultivos?estacion=${estacion.id}`}>Todos los cultivos</Link>
        </div>
        {cultivo ? (
          <div className="tarjeta en-curso" data-cultivo={cultivo.nombre}>
            <div className="tarjeta-cabecera">
              <h3>
                <Link href={`/cultivos/${cultivo.id}`}>{cultivo.nombre}</Link>
              </h3>
              <Link href={`/cultivos/${cultivo.id}#anotar`} className="boton">
                Anotar
              </Link>
            </div>
            <p className="meta">
              Día {diasTranscurridos(cultivo.inicio, hasta_s, zona)}
              {cultivo.especie ? ` · ${cultivo.especie}` : ""}
              {cultivo.sustrato ? ` · ${cultivo.sustrato}` : ""} · {resumenCosecha(cultivo)}
            </p>
          </div>
        ) : (
          <p className="vacio">
            No hay ningún cultivo en curso en esta estación.{" "}
            <Link href={`/cultivos?estacion=${estacion.id}#nuevo`}>Empezar uno</Link>
          </p>
        )}
      </section>

      {loPide || estacion.tiene_token ? (
        <section id="token">
          <h2>Token de la estación</h2>
          <p>
            {loPide
              ? "Esta estación solo acepta cambios de consignas, de ajustes, calibraciones del CO₂, pausas, cambios de servicio y de nombre con su token. Verla no lo necesita."
              : "Esta estación no pide token ahora mismo, pero la web guarda uno suyo: se manda con cada cambio. Quítalo si ya no lo usa."}
            {loPide && estacion.tiene_token ? " La web tiene uno guardado." : ""}
          </p>
          <FormularioToken estacionId={estacion.id} tieneToken={estacion.tiene_token} loPide={loPide} />
        </section>
      ) : null}

      <section id="consignas">
        <h2>Cambiar consignas</h2>
        {incompatible ? (
          <p className="vacio">
            No se pueden cambiar las consignas de esta estación desde la web: {incompatible}. Sigue con las que tiene
            guardadas.
          </p>
        ) : sinConsignas ? (
          <p className="vacio">
            El firmware de esta estación no anuncia que admita cambiar las consignas por la API (capacidad{" "}
            <code>consignas</code>). Actualiza su firmware para cambiarlas desde aquí.
          </p>
        ) : c ? (
          <FormularioConsignas estacionId={estacion.id} consignas={c} perfiles={listarPerfiles()} />
        ) : (
          <p className="vacio">
            Todavía no se han podido leer las consignas de esta estación. Cuando responda podrás cambiarlas aquí;
            mientras tanto sigue con las que tiene guardadas.
          </p>
        )}
      </section>

      <SeccionNombre
        estacion={estacion}
        otrosNombres={listarEstaciones()
          .filter((e) => e.id !== estacion.id)
          .map((e) => e.nombre)}
        conexion={conexion}
      />

      <SeccionInstalacion
        estacion={estacion}
        ajustes={ajustes}
        errorAjustes={errorAjustes}
        sensorConfigurado={vivo.estado?.sensores.scd40.configurado}
      />

      <SeccionPrueba estacion={estacion} estado={vivo.estado ?? null} conexion={conexion} />

      <section>
        <div className="titulo-seccion">
          <h2>Histórico</h2>
          <nav className="rangos" aria-label="Periodo">
            {(Object.keys(RANGOS_HISTORICO) as RangoHistorico[]).map((r) => (
              <Link
                key={r}
                href={`/estaciones/${estacion.id}?rango=${r}`}
                aria-current={r === rango ? "page" : undefined}
                scroll={false}
              >
                {RANGOS_HISTORICO[r].etiqueta}
              </Link>
            ))}
          </nav>
        </div>
        {puntos.length === 0 ? (
          <p className="vacio">
            Todavía no hay histórico en este periodo. Mientras la web está en marcha guarda una lectura por minuto
            de cada estación que responde.
          </p>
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
            tono="temp"
            actuadores={franjas("calentador")}
            {...comun}
          />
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
        </div>
        <p className="meta">
          Línea: valor medido{rango === "24h" ? " (una lectura por minuto)" : ", promediado"}. Franja: objetivo ±
          banda de la consigna en cada momento; en CO₂, línea discontinua del máximo. Los huecos son ratos en que
          la estación estaba apagada, o la web sin que la estación guardara esas lecturas. Barras bajo cada gráfica: parte del tiempo en que estuvo encendido
          cada actuador{rango === "24h" ? "; los ciclos se cuentan por minuto" : ""}. Líneas verticales: cambios
          de fase (▼) y cosechas (●) del diario de cultivo. Horas en la zona {zona}.
          {RANGOS_HISTORICO[rango].horario
            ? " En 90 días y 1 año los puntos son medias de 3 h y de un día (de medianoche a medianoche en esa zona) hechas con el resumen de cada hora."
            : ""}
          {retencion !== null && !RANGOS_HISTORICO[rango].horario && segundos > retencion * 86_400
            ? ` Las lecturas por minuto se guardan ${retencion} ${retencion === 1 ? "día" : "días"}: para ver más atrás, usa 90 días o 1 año.`
            : ""}
        </p>
        <div className="exportar">
          <p>
            Descargar las lecturas de cada minuto, sin promediar, en CSV:{" "}
            <a href={`/estaciones/${estacion.id}/exportar.csv`} download>
              últimos 30 días
            </a>{" "}
            o entre dos fechas.
            {retencion !== null
              ? ` Solo quedan las de los últimos ${retencion} ${retencion === 1 ? "día" : "días"} (SETOPS_RETENCION_DIAS): si pides fechas anteriores, el archivo sale incompleto y su nombre termina en «-incompleto».`
              : ""}
          </p>
          <form className="fila" action={`/estaciones/${estacion.id}/exportar.csv`} method="get">
            <label>
              Desde <input type="date" name="desde" required />
            </label>
            <label>
              hasta <input type="date" name="hasta" required />
            </label>
            <button type="submit" className="secundario">
              Descargar CSV
            </button>
          </form>
        </div>
      </section>

      <section id="alertas">
        <h2>Alertas</h2>
        <p className="vacio">
          {alertas.length === 0
            ? "Ahora no hay ninguna alerta activa en esta estación."
            : "Las alertas activas están arriba, bajo el nombre de la estación."}{" "}
          Salta una cuando algo lleva mal más que su espera: sin conexión, fallo de sensor, humedad, temperatura o
          CO₂ fuera de consigna, un actuador que llega a su tiempo máximo una y otra vez o un reinicio por perro
          guardián o caída de tensión. Con la caja fuera de servicio solo saltan las de conexión, fallo de sensor y
          reinicio.
        </p>
        {resueltas.length > 0 ? (
          <>
            <h3>Últimas resueltas</h3>
            <AlertasResueltas alertas={resueltas} zona={zona} />
          </>
        ) : null}
      </section>

      <section id="firmware">
        <h2>Firmware</h2>
        <p>
          Versión instalada: <strong>{vivo.estado?.version ?? estacion.version_firmware ?? "desconocida"}</strong>
        </p>
        {sinOta ? (
          <p className="vacio">
            El firmware de esta estación no admite la actualización por WiFi (capacidad <code>ota</code>, desde la
            versión 0.3.0). Hay que flashearla una vez por USB; las siguientes ya se pueden hacer desde aquí.
          </p>
        ) : (
          <>
            <div className="nota-firmware">
              <p>
                <strong>Mientras se actualiza, la caja no controla:</strong> apaga los atomizadores, el ventilador y el
                calentador hasta que arranca con el firmware nuevo (unos 15–30 s de subida y unos segundos de
                reinicio).
              </p>
              <p>
                <strong>No cortes la alimentación de la caja</strong> durante la actualización ni en el minuto
                siguiente: el firmware nuevo queda a prueba 60 s y, si se reinicia en ese rato, vuelve solo al
                anterior.
              </p>
            </div>
            <FormularioFirmware estacionId={estacion.id} maximoBytes={TAMANO_MAXIMO_FIRMWARE} />
          </>
        )}
      </section>

      <section id="eventos">
        <div className="titulo-seccion">
          <h2>Eventos</h2>
          {eventos.total > 0 ? (
            <Link href={`/estaciones/${estacion.id}/eventos`}>
              {eventos.total > eventos.eventos.length ? `Ver los ${eventos.total} eventos` : "Ver en su página"}
            </Link>
          ) : null}
        </div>
        {eventos.eventos.length === 0 ? (
          <p className="vacio">
            Todavía no hay eventos. Aquí aparecen las desconexiones, los fallos de sensor, los reinicios, las pausas,
            las pruebas de salida, los cambios de servicio y los cambios de consignas desde que la web la vigila.
          </p>
        ) : (
          <ListaEventos eventos={eventos.eventos} zona={zona} />
        )}
      </section>
    </>
  );
}
