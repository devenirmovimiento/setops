// Bloque «Salud» de la placa de una estación (/estaciones/<id>/composicion#salud): cómo han ido en los últimos 30
// días sus sensores (lecturas válidas, fallos, recuperaciones y huecos), su señal WiFi (en
// gráfica, con los reinicios marcados) y, si hay más cajas, la diferencia de sus lecturas
// con las de cada una. Sin hooks ni "use client". Qué se cuenta lo decide src/lib/salud.ts;
// aquí solo se pinta. Estilos en src/app/estilos/paginas/placas.css.

import Link from "@/app/componentes/enlace";
import { Ayuda, Seccion, Vacio } from "@/app/componentes/compartidos";

import { Grafica } from "@/app/componentes/grafica";
import { duracion } from "@/lib/duracion";
import { HORA_S } from "@/lib/historico";
import { WIFI_FLOJA_DBM, calidadSenal } from "@/lib/placas";
import {
  DIAS_SALUD,
  HORAS_MINIMAS_DERIVA,
  HUECO_MINIMO_S,
  marcasReinicios,
  type ComparacionCajas,
  type DiferenciaVariable,
  type Hueco,
  type SaludPlaca,
  type VariableComparada,
} from "@/lib/salud";
import type { Vista } from "@/lib/vista";
import { rutaPlaca } from "./piezas";
import { Chip } from "@/app/componentes/chip";

const VARIABLES: Record<VariableComparada, { nombre: string; unidad: string; decimales: number }> = {
  humedad: { nombre: "Humedad", unidad: "%", decimales: 1 },
  temperatura: { nombre: "Temperatura", unidad: "°C", decimales: 1 },
  co2: { nombre: "CO₂", unidad: "ppm", decimales: 0 },
};

function numero(v: number, decimales = 0): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

/** Sin redondear hacia arriba: 99,96 % no se enseña como 100 %. */
function porcentaje(pct: number): string {
  return `${numero(Math.floor(pct * 10) / 10, 1)} %`;
}

function conSigno(v: number, decimales: number, unidad: string): string {
  const redondeado = Number(v.toFixed(decimales));
  return `${redondeado > 0 ? "+" : redondeado < 0 ? "−" : ""}${numero(Math.abs(redondeado), decimales)} ${unidad}`;
}

function Fecha({ t, formato }: { t: number; formato: Intl.DateTimeFormat }) {
  return <time dateTime={new Date(t * 1000).toISOString()}>{formato.format(new Date(t * 1000))}</time>;
}

/** Por qué no había dato en un hueco, según las lecturas guardadas dentro de él. */
function causaHueco(h: Hueco): string {
  if (h.sin_dato === 0) return "la web no recibió lecturas de la caja (apagada, sin red o la web parada)";
  return `el sensor no daba dato en ${numero(h.sin_dato)} ${h.sin_dato === 1 ? "lectura guardada" : "lecturas guardadas"}`;
}

function textoHueco(h: Hueco): string {
  return `${duracion(h.duracion_s)}${h.abierto ? " (sigue)" : ""}`;
}

function indicio(d: DiferenciaVariable): { texto: string; tono: "aviso" | "neutro" | "exito" } {
  if (d.deriva) return { texto: "posible deriva", tono: "aviso" };
  if (d.horas < HORAS_MINIMAS_DERIVA) return { texto: "pocas horas para decirlo", tono: "neutro" };
  return { texto: "sin indicio", tono: "exito" };
}

function TablaComparacion({ c, propia }: { c: ComparacionCajas; propia: string }) {
  const derivas = c.variables.filter((d) => d.deriva);
  return (
    <div data-comparacion={c.otra.id}>
      <p className="meta">
        {propia} frente a <Link href={rutaPlaca(c.otra.id)}>{c.otra.nombre}</Link>: diferencia media (esta caja menos la
        otra) en las horas en que las dos estaban en consigna con el mismo objetivo.
      </p>
      <div className="tabla-placa" tabIndex={0} role="region" aria-label={`Comparación con ${c.otra.nombre}`}>
        <table>
          <caption>
            {propia} frente a {c.otra.nombre}
          </caption>
          <thead>
            <tr>
              <th scope="col">Variable</th>
              <th scope="col">Horas comparables</th>
              <th scope="col">Diferencia media</th>
              <th scope="col">Indicio</th>
            </tr>
          </thead>
          <tbody>
            {c.variables.map((d) => {
              const v = VARIABLES[d.variable];
              const i = indicio(d);
              return (
                <tr key={d.variable} data-variable={d.variable} data-deriva={String(d.deriva)}>
                  <th scope="row">{v.nombre}</th>
                  <td>{numero(d.horas)}</td>
                  <td className="sin-partir">{d.media === null ? "—" : conSigno(d.media, v.decimales, v.unidad)}</td>
                  <td>{d.horas === 0 ? "—" : <Chip tono={i.tono}>{i.texto}</Chip>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {derivas.length > 0 ? (
        <p data-deriva-aviso>
          {derivas.map((d) => VARIABLES[d.variable].nombre).join(", ")}: la diferencia con {c.otra.nombre} se mantiene
          hacia el mismo lado en casi todas las horas comparables. Puede ser que uno de los dos sensores se esté
          desviando, pero es solo un indicio, no un diagnóstico: dos cajas distintas (su sitio, su cultivo, su
          ventilación) no miden lo mismo aunque sus sensores estén bien. Antes de tocar nada, contrasta los dos sensores
          juntos en el mismo aire.
        </p>
      ) : null}
    </div>
  );
}

/** Bloque «Salud»: sensores, señal WiFi con reinicios y comparación con las otras cajas. */
export function BloqueSalud({ salud, nombre, vista, zona }: { salud: SaludPlaca; nombre: string; vista: Vista; zona: string }) {
  const profundo = vista === "profundo";
  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "medium" });
  const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: zona, dateStyle: "short", timeStyle: "short" });
  const { wifi, reinicios, sensores, bus } = salud;
  // Con menos de un día de margen sobre el inicio del periodo, el periodo está entero.
  const recortado = salud.primera_lectura !== null && salud.primera_lectura > salud.desde + 86_400;
  const anormales = reinicios.filter((r) => r.anormal).length;
  const senalDesde = wifi.datos_desde !== null && wifi.datos_desde > salud.desde + 86_400 ? wifi.datos_desde : null;
  const conHuecos = sensores.filter((s) => s.huecos.length > 0);

  return (
    <Seccion
      id="salud"
      titulo="Salud"
      className="bloque-placa bloque-salud"
      ayuda={
        <Ayuda larga vista={vista}>
          Lo de arriba es cómo está la placa ahora; esto, cómo ha ido en los últimos {DIAS_SALUD} días, con lo que la
          web ha ido guardando: una lectura por minuto, los fallos de sensor que vio empezar y acabar, las veces que
          la estación dejó de responder y el registro de arranques de la placa. Lo que pasó con la web apagada no
          está, salvo lo que la estación guardó y se recuperó después.
        </Ayuda>
      }
    >
      <p className="meta" data-salud-periodo>
        Últimos {DIAS_SALUD} días.
        {recortado ? (
          <>
            {" "}
            Hay lecturas guardadas desde el <Fecha t={salud.primera_lectura!} formato={fecha} />: lo de antes no cuenta.
          </>
        ) : null}
      </p>

      <h3 id="salud-sensores">Sensores</h3>
      {salud.primera_lectura === null ? (
        <Vacio data-salud-sin-lecturas>
          Todavía no hay lecturas guardadas de esta estación en el periodo: la salud de sus sensores se irá viendo
          según lleguen.
        </Vacio>
      ) : (
        <>
          <p className="meta">
            Una fila por sensor. Un hueco es un rato de más de {duracion(HUECO_MINIMO_S)} sin ningún dato válido suyo.
          </p>
          <div className="tabla-placa" tabIndex={0} role="region" aria-label="Salud de los sensores">
            <table data-salud-sensores>
              <caption>Salud de cada sensor en el periodo</caption>
              <thead>
                <tr>
                  <th scope="col">Sensor</th>
                  <th scope="col">Lecturas válidas</th>
                  <th scope="col">Fallos</th>
                  <th scope="col">Recuperaciones</th>
                  <th scope="col">Huecos</th>
                  <th scope="col">El más largo</th>
                </tr>
              </thead>
              <tbody>
                {sensores.map((s) => (
                  <tr key={s.id} data-salud-sensor={s.id}>
                    <th scope="row">{s.nombre}</th>
                    <td>
                      {s.validas_pct === null ? "—" : porcentaje(s.validas_pct)}
                      <span className="detalle-fila">
                        {numero(s.validas)} de {numero(s.lecturas)}
                      </span>
                    </td>
                    <td>{numero(s.fallos)}</td>
                    <td>{numero(s.recuperaciones)}</td>
                    <td>{numero(s.huecos_total)}</td>
                    <td>
                      {s.huecos[0] ? (
                        <>
                          {textoHueco(s.huecos[0])}
                          <span className="detalle-fila">
                            desde el <Fecha t={s.huecos[0].desde} formato={fechaHora} />
                          </span>
                        </>
                      ) : (
                        "ninguno"
                      )}
                    </td>
                  </tr>
                ))}
                <tr data-salud-sensor="bus">
                  <th scope="row">
                    Bus I²C
                    <span className="detalle-fila">el cableado del SHT45 y el SCD40</span>
                  </th>
                  <td>—</td>
                  <td>{numero(bus.fallos)}</td>
                  <td>{numero(bus.recuperaciones)}</td>
                  <td>—</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
          </div>
          {profundo && conHuecos.length > 0 ? (
            <ul className="huecos-salud" data-salud-huecos>
              {conHuecos.flatMap((s) =>
                s.huecos.map((h) => (
                  <li key={`${s.id}-${h.desde}`}>
                    {s.nombre}: {textoHueco(h)}, del <Fecha t={h.desde} formato={fechaHora} /> al{" "}
                    <Fecha t={h.hasta} formato={fechaHora} />; {causaHueco(h)}.
                  </li>
                )),
              )}
            </ul>
          ) : null}
        </>
      )}

      <h3 id="salud-wifi">Señal WiFi y reinicios</h3>
      <Grafica
        id="wifi"
        serie={wifi.serie}
        titulo="Señal WiFi"
        unidad="dBm"
        decimales={0}
        minimoRango={20}
        consigna={{ tipo: "ninguna" }}
        puntos={[]}
        desde_s={salud.desde}
        hasta_s={salud.hasta}
        cubo_s={HORA_S}
        tono="wifi"
        zona={zona}
        marcas={marcasReinicios(reinicios)}
        tituloMarcas="Reinicios"
        nota={`Media de cada hora. Cuanto más cerca de cero, mejor; por debajo de ${numero(WIFI_FLOJA_DBM)} dBm la señal es floja.`}
      />
      <p data-salud-wifi>
        {wifi.media_dbm === null ? (
          "Todavía no hay datos de la señal guardados."
        ) : (
          <>
            Señal media de {numero(wifi.media_dbm)} dBm ({calidadSenal(wifi.media_dbm).texto}); la peor lectura,{" "}
            {numero(wifi.minimo_dbm!)} dBm.
          </>
        )}{" "}
        {senalDesde !== null ? (
          <>
            Hay datos de la señal desde el <Fecha t={senalDesde} formato={fecha} />.{" "}
          </>
        ) : null}
        {wifi.desconexiones === 0
          ? "La estación no ha dejado de responder a la web ninguna vez."
          : `La estación ha dejado de responder a la web ${wifi.desconexiones === 1 ? "1 vez" : `${numero(wifi.desconexiones)} veces`}${
              wifi.sin_respuesta_s > 0 ? ` (${duracion(wifi.sin_respuesta_s)} en total)` : ""
            }.`}{" "}
        {reinicios.length === 0
          ? "No se ha anotado ningún reinicio de la placa."
          : `La placa ha arrancado ${reinicios.length === 1 ? "1 vez" : `${numero(reinicios.length)} veces`}${
              anormales === 0
                ? ", siempre por un encendido o un reinicio pedido"
                : `, ${anormales === 1 ? "1 de ellas" : `${numero(anormales)} de ellas`} por un motivo que no es normal`
            }: están marcadas en la gráfica y listadas debajo de ella.`}
      </p>
      {profundo ? (
        <p className="meta">
          «Dejar de responder» lo ve la web: puede ser la WiFi de la estación, pero también la red o el equipo donde
          corre la web. Cada cuánto arranca y por qué lo cuenta la placa en su registro de arranques.
        </p>
      ) : null}

      {salud.comparaciones.length > 0 ? (
        <>
          <h3 id="salud-comparacion">Comparación con {salud.comparaciones.length === 1 ? "la otra caja" : "las otras cajas"}</h3>
          {salud.comparaciones.map((c) => (
            <TablaComparacion key={c.otra.id} c={c} propia={nombre} />
          ))}
          <p className="meta">
            Se señala una diferencia cuando hay al menos {HORAS_MINIMAS_DERIVA} horas comparables y casi todas van
            hacia el mismo lado. El CO₂ depende además de cuánto respira cada cultivo: ahí una diferencia dice poco
            del sensor.
          </p>
        </>
      ) : null}
    </Seccion>
  );
}
