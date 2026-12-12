// Las piezas de la placa de una estación: la tarjeta de /placas y tres de los bloques de su
// subsección «Placa y composición» (/estaciones/<id>/composicion: placa, sensores y salidas;
// el esquema va en esquema.tsx y la salud, en salud.tsx). Sin hooks ni "use client". Qué va
// en cada fila y qué aviso sale lo decide src/lib/placas.ts; aquí solo se pinta, con la pieza
// del catálogo que la web sabe de cada una (src/lib/composicion.ts). Estilos en
// src/app/estilos/paginas/placas.css.

import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { EstadoConexion } from "@/app/componentes/avisos";
import { EsquemaCaja } from "@/app/componentes/esquema-caja";
import { esquemaDePlaca } from "@/lib/esquema-caja";
import { Ayuda, Explicacion, NoDisponible, Seccion, EstadoVacio } from "@/app/componentes/compartidos";

import { textoMotivo } from "@/lib/arranques";
import { duracion } from "@/lib/duracion";
import { NVS_POCAS_LIBRES, nvsCasiLlena, textoEntradasNvs, textoUltimoErrorNvs } from "@/lib/api-estacion/nvs";
import {
  pistasDeFallos,
  resumenCaidasRed,
  resumenFallosSensores,
  tieneDiagnosticoRed,
} from "@/lib/api-estacion/diagnostico-red";
import { NOMBRES_CONMUTADOR } from "@/lib/api-estacion/composicion";
import { piezaCatalogo } from "@/lib/componentes/catalogo";
import { piezasPorElemento, type PiezaMontada, type RolPieza } from "@/lib/composicion";
import {
  direccionesDesconocidas,
  resumenSalidas,
  resumenSensores,
  textoBytes,
  textoRevision,
  textoSenal,
  textoSinFicha,
  type AvisoPlaca,
  type DatosPlaca,
} from "@/lib/placas";
import { rutaPlaca, rutaSeccion } from "@/lib/secciones-estacion";
import { NOMBRES_FUNCION, esIdFijo, type FuncionConocida } from "@/lib/api-estacion/tipos";
import { enlaceCon, type Vista } from "@/lib/vista";
import { Chip } from "@/app/componentes/chip";
import { Aviso, ListaAvisos } from "@/app/componentes/aviso";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { EstadoActuador } from "@/app/componentes/estado-actuador";
import { MenuSalida } from "@/app/componentes/menu-salida";
import { opcionesSalida } from "@/lib/menu-salida";
import { contextoDe, estadoSalida, motivoBreve } from "@/lib/explicacion";
import { formatoFecha } from "@/lib/fechas";

export { rutaPlaca };

const USOS_PIN: Record<string, string> = {
  boton_boot: "botón BOOT (abre el portal)",
  led: "LED de la placa",
  flash: "memoria flash",
  serie_tx: "puerto serie (TX)",
  serie_rx: "puerto serie (RX)",
  boton_atomizador_a: "botón del atomizador A",
  boton_atomizador_b: "botón del atomizador B",
};

/** La hora de un dato: solo la hora si es de ahora; con la fecha si es de una estación caída. */
function formatoHora(zona: string, conFecha: boolean): Intl.DateTimeFormat {
  return formatoFecha(conFecha ? "fechaHoraSegundos" : "horaSegundos", zona);
}

function Hora({ ms, formato }: { ms: number; formato: Intl.DateTimeFormat }) {
  return <time dateTime={new Date(ms).toISOString()}>{formato.format(new Date(ms))}</time>;
}

/** Los avisos de una placa; nada si no hay ninguno. */
export function AvisosPlaca({ avisos }: { avisos: readonly AvisoPlaca[] }) {
  if (avisos.length === 0) return null;
  return (
    <ListaAvisos etiqueta="Avisos de la placa" data-avisos-placa>
      {avisos.map((a) => (
        <Aviso key={a.clave} como="li" tono={a.grave ? "peligro" : "aviso"} data-aviso={a.clave} data-gravedad={a.grave ? "grave" : "aviso"}>
          {a.mensaje}
        </Aviso>
      ))}
    </ListaAvisos>
  );
}

/**
 * Encima de «Salidas» y «Sensores» cuando sus filas salen de la última composición vista
 * (`composicionVista`, src/lib/placas.ts): de cuándo es y que no hay estado en vivo.
 */
export function AvisoComposicionVista({ datos, zona }: { datos: DatosPlaca; zona: string }) {
  if (datos.composicionVista === null) return null;
  return (
    <Aviso tono="aviso" como="p" data-composicion-vista={datos.composicionVista}>
      {datos.conexion === "comprobando" ? "La placa todavía no ha respondido" : "La placa no responde"}: esto es lo
      último que la web vio, el <Hora ms={datos.composicionVista} formato={formatoHora(zona, true)} />. Sin su estado de
      ahora.
    </Aviso>
  );
}

/** Un término y su valor en una lista de datos; sin valor, la raya de «sin dato». */
function Dato({ termino, children, ...data }: { termino: string; children: ReactNode; [k: `data-${string}`]: string }) {
  return (
    <div {...data}>
      <dt>{termino}</dt>
      <dd>{children ?? "—"}</dd>
    </div>
  );
}

/**
 * Tarjeta de una estación en /placas: nombre, conexión, la placa en pocas líneas, cuántos
 * sensores responden y cuántas salidas tiene, y sus avisos.
 */
export function TarjetaPlaca({ datos, vista }: { datos: DatosPlaca; vista: Vista }) {
  const { estacion, conexion, vivo, placa, enVivo } = datos;
  const ficha = placa.ficha;
  const profundo = vista === "profundo";
  const sensores = resumenSensores(datos.sensores);
  const salidas = resumenSalidas(datos.salidas);
  const sinFicha = textoSinFichaCorto(datos);
  return (
    <Tarjeta
      como="li"
      data-placa={estacion.nombre}
      titulo={<Link href={rutaPlaca(estacion.id)}>{estacion.nombre}</Link>}
      junto={<EstadoConexion conexion={conexion} />}
      pie={
        <span className="enlaces-tarjeta">
          <Link href={rutaPlaca(estacion.id)} className="enlace-panel">
            Sensores y salidas →
          </Link>
        </span>
      }
    >
      <AvisosPlaca avisos={datos.avisos} />
      <dl className="datos-placa">
        <Dato termino="Placa" data-dato="chip">
          {ficha ? ficha.chip.modelo : (estacion.hardware ?? "—")}
        </Dato>
        <Dato termino="IP" data-dato="ip">
          {ficha?.red.ip ?? estacion.direccion}
        </Dato>
        {profundo ? (
          <>
            <Dato termino="MAC" data-dato="mac">
              {estacion.mac}
            </Dato>
            <Dato termino="Red WiFi" data-dato="red">
              {ficha?.red.ssid ? `${ficha.red.ssid}${ficha.red.canal !== null ? ` (canal ${ficha.red.canal})` : ""}` : "—"}
            </Dato>
            <Dato termino="mDNS" data-dato="mdns">
              {ficha?.red.mdns ?? `setops-${estacion.nombre_red}.local`}
            </Dato>
          </>
        ) : null}
        <Dato termino="Firmware" data-dato="firmware">
          {(enVivo ? vivo.estado?.version : null) ?? estacion.version_firmware ?? "—"}
        </Dato>
        <Dato termino="Encendida" data-dato="uptime">
          {enVivo && vivo.estado ? `desde hace ${duracion(vivo.estado.uptime_s)}` : "—"}
        </Dato>
        <Dato termino="Señal WiFi" data-dato="senal">
          {textoSenal(datos.rssi_dbm) ?? "—"}
        </Dato>
        <Dato termino="Sensores" data-dato="sensores">
          {sensores ?? "sin datos"}
        </Dato>
        <Dato termino="Salidas" data-dato="salidas">
          {salidas ?? "sin datos"}
        </Dato>
      </dl>
      {sinFicha ? <NoDisponible data-sin-ficha={placa.motivo ?? ""}>{sinFicha}</NoDisponible> : null}
    </Tarjeta>
  );
}

/** En la tarjeta, por qué faltan datos, en corto (la ficha lo cuenta entero). */
function textoSinFichaCorto({ placa, estacion }: DatosPlaca): string | null {
  switch (placa.motivo) {
    case null:
    case "desconectada":
      // De la desconexión ya habla el aviso.
      return null;
    case "sin_capacidad":
      return `Su firmware (${estacion.version_firmware ?? "?"}) no da la ficha de la placa (llega con el 0.19.0): solo se ve lo que la web ya sabe.`;
    case "incompatible":
      return "API incompatible: no se le pide la ficha de la placa.";
    case "error":
      return `No se ha podido leer la ficha de la placa${placa.error ? ` (${placa.error})` : ""}.`;
  }
}

/**
 * Nota de la ficha cuando lo que se ve no es de ahora: por qué falta la ficha de la placa y,
 * si se guarda una anterior, de cuándo es.
 */
export function NotaSinFicha({ datos, zona }: { datos: DatosPlaca; zona: string }) {
  const { placa, estacion } = datos;
  const texto = textoSinFicha(placa.motivo, placa.error, estacion);
  if (!texto) return null;
  return (
    <NoDisponible data-sin-ficha={placa.motivo ?? ""}>
      {texto}{" "}
      {placa.ficha && placa.leida !== null ? (
        <>
          Se enseña la última ficha que leyó la web, del <Hora ms={placa.leida} formato={formatoHora(zona, true)} />.
        </>
      ) : placa.motivo === "sin_capacidad" ? null : (
        "La web no guarda ninguna ficha anterior (se pierde al reiniciar la web): se enseña lo que sabe por su alta y por su último estado."
      )}
    </NoDisponible>
  );
}

/** Bloque «Placa»: el chip, la red y el diagnóstico; en profundidad, también los pines ocupados. */
export function BloquePlaca({ datos, vista, zona }: { datos: DatosPlaca; vista: Vista; zona: string }) {
  const { estacion, vivo, placa, enVivo, conexion } = datos;
  const ficha = placa.ficha;
  const profundo = vista === "profundo";
  const estado = vivo.estado;
  const diagnostico = estado?.diagnostico;
  const caducado = estado !== null && !enVivo && conexion !== "comprobando";
  // Las caídas de la WiFi y los fallos por tipo (capacidad `diagnostico_red`): dos filas más
  // del diagnóstico, sin título propio para no alargar «Diagnóstico» en el móvil.
  const filasRed =
    ficha && tieneDiagnosticoRed(ficha) ? (
      <>
        {resumenCaidasRed(ficha.red) !== null ? (
          <Dato termino="Caídas de la WiFi" data-dato="red-caidas">
            {resumenCaidasRed(ficha.red)}
          </Dato>
        ) : null}
        {resumenFallosSensores(ficha) !== null ? (
          <Dato termino="Fallos de los sensores" data-dato="fallos-sensores">
            {resumenFallosSensores(ficha)}
          </Dato>
        ) : null}
      </>
    ) : null;
  return (
    <Seccion
      id="placa"
      titulo="Placa"
      className="bloque-placa"
      ayuda={
        <Ayuda larga vista={vista}>
          Lo que la placa dice de sí misma (<code>GET /api/placa</code>, que la web lee como mucho una vez por minuto) y
          el diagnóstico de su último estado. La contraseña de la WiFi no sale nunca de la placa.
          {ficha && tieneDiagnosticoRed(ficha) ? (
            <span data-diagnostico-red-ayuda>
              {" "}
              Las caídas de la WiFi y los fallos de los sensores los cuenta la placa desde su último arranque y los
              olvida al reiniciarse. Ante un hueco en el histórico: con caídas de la WiFi, la placa siguió regulando y
              solo faltó la red; sin ninguna y con un arranque reciente, la placa se reinició o se colgó. La placa
              libera el bus I²C cuando los dos sensores fallan a la vez.
            </span>
          ) : null}
        </Ayuda>
      }
    >
      <dl className="datos-placa">
        <Dato termino="Chip" data-dato="chip">
          {ficha ? `${ficha.chip.modelo}${profundo ? ` (revisión ${textoRevision(ficha.chip.revision)})` : ""}` : null}
        </Dato>
        {profundo ? (
          <>
            <Dato termino="Procesador" data-dato="procesador">
              {ficha ? `${ficha.chip.nucleos} ${ficha.chip.nucleos === 1 ? "núcleo" : "núcleos"} a ${ficha.chip.frecuencia_mhz} MHz` : null}
            </Dato>
            <Dato termino="Memoria flash" data-dato="flash">
              {ficha ? textoBytes(ficha.chip.flash_bytes) : null}
            </Dato>
            <Dato termino="Partición en marcha" data-dato="particion">
              {ficha?.chip.particion ?? null}
            </Dato>
            <Dato termino="ESP-IDF" data-dato="sdk">
              {ficha?.chip.sdk ?? null}
            </Dato>
            <Dato termino="Compilado para" data-dato="hardware">
              {estacion.hardware}
            </Dato>
          </>
        ) : null}
        <Dato termino="Firmware" data-dato="firmware">
          {(enVivo ? estado?.version : null) ?? estacion.version_firmware}
          {datos.actualizacion ? (
            <>
              {" "}
              <Link href={enlaceCon(rutaSeccion(estacion.id, "firmware"), {}, "firmware")}>
                Actualizar al {datos.actualizacion.version}
              </Link>
            </>
          ) : null}
        </Dato>
        <Dato termino="MAC" data-dato="mac">
          {estacion.mac}
        </Dato>
        <Dato termino="IP" data-dato="ip">
          {ficha?.red.ip ?? null}
        </Dato>
        <Dato termino="Dirección en la web" data-dato="direccion">
          {estacion.direccion}
        </Dato>
        {profundo ? (
          <>
            <Dato termino="mDNS" data-dato="mdns">
              {ficha ? ficha.red.mdns : `setops-${estacion.nombre_red}.local`}
            </Dato>
            <Dato termino="Red WiFi" data-dato="red">
              {ficha?.red.ssid ? `${ficha.red.ssid}${ficha.red.canal !== null ? ` (canal ${ficha.red.canal})` : ""}` : null}
            </Dato>
          </>
        ) : null}
        <Dato termino="Señal WiFi" data-dato="senal">
          {textoSenal(datos.rssi_dbm)}
        </Dato>
      </dl>

      <h3>Diagnóstico</h3>
      {!estado ? (
        <EstadoVacio data-sin-estado>
          {conexion === "comprobando"
            ? "Todavía no ha llegado su primer estado: aparece con el siguiente sondeo."
            : "La web no tiene ningún estado de esta estación: no ha respondido desde que la web arrancó."}
        </EstadoVacio>
      ) : (
        <>
          {caducado && vivo.ultimaRespuesta !== null ? (
            <p className="meta" data-caducado>
              Último estado conocido, del <Hora ms={vivo.ultimaRespuesta} formato={formatoHora(zona, true)} />: ya no es
              actual.
            </p>
          ) : null}
          <dl className="datos-placa">
            <Dato termino="Encendida" data-dato="uptime">
              {caducado ? `llevaba ${duracion(estado.uptime_s)}` : `desde hace ${duracion(estado.uptime_s)}`}
            </Dato>
            {diagnostico ? (
              <>
                <Dato termino="Último reinicio" data-dato="reinicio">
                  {textoMotivo(diagnostico.motivo_reinicio)}
                  {diagnostico.arranques !== undefined ? ` · arranque n.º ${diagnostico.arranques}` : ""}
                </Dato>
                <Dato termino="Memoria libre" data-dato="memoria">
                  {textoBytes(diagnostico.memoria_libre_bytes)}
                  {profundo ? ` (mínima desde el arranque: ${textoBytes(diagnostico.memoria_minima_bytes)})` : ""}
                </Dato>
                <Dato termino="Retraso del lazo" data-dato="lazo">
                  {diagnostico.ciclo_maximo_ms === null
                    ? "sin medida todavía"
                    : `${diagnostico.ciclo_maximo_ms} ms como mucho en el último minuto`}
                </Dato>
              </>
            ) : null}
            {filasRed}
          </dl>
          {!diagnostico ? (
            <NoDisponible data-sin-diagnostico>
              Su firmware no da el diagnóstico (motivo del último reinicio, memoria libre y retraso del lazo).
            </NoDisponible>
          ) : null}
        </>
      )}

      {/* Sin el último estado no hay lista de diagnóstico donde ponerlas: van en la suya. */}
      {!estado && filasRed ? <dl className="datos-placa">{filasRed}</dl> : null}
      {ficha
        ? pistasDeFallos(ficha).map((pista) => (
            <p className="meta" key={pista} data-pista-fallo>
              {pista}
            </p>
          ))
        : null}

      {ficha?.nvs ? (
        <>
          <h3 id="nvs">Memoria de la placa (NVS)</h3>
          <dl className="datos-placa" data-nvs>
            <Dato termino="Entradas" data-dato="nvs-entradas">
              {textoEntradasNvs(ficha.nvs)}
            </Dato>
            <Dato termino="Último error al guardar" data-dato="nvs-error">
              {textoUltimoErrorNvs(ficha.nvs.ultimo_error)}
            </Dato>
          </dl>
          {nvsCasiLlena(ficha.nvs) ? (
            <Aviso tono="aviso" como="p" data-nvs-llena>
              Quedan menos de {NVS_POCAS_LIBRES} entradas libres en la memoria de la placa: los cambios pueden empezar a
              fallar por memoria llena.
            </Aviso>
          ) : null}
          {ficha.nvs.ultimo_error ? (
            <p className="meta" data-nvs-pista>
              Es donde la placa guarda consignas, ajustes, composición, nombre y WiFi. Si la flash no acepta la escritura,
              lo típico es una alimentación que no aguanta el pico: prueba otra fuente o un cable USB más corto.
            </p>
          ) : null}
        </>
      ) : null}

      {profundo ? (
        <>
          <h3 id="pines">Pines ocupados</h3>
          {ficha ? (
            <div className="tabla-placa" tabIndex={0} role="region" aria-label="Pines ocupados de la placa">
              <table data-pines>
                <caption>
                  Los GPIO que no se pueden usar para otra cosa: los del bus I²C, los de los sensores y las salidas y los
                  que reserva la propia placa.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">GPIO</th>
                    <th scope="col">Uso</th>
                  </tr>
                </thead>
                <tbody>
                  {pinesOcupados(datos).map((p) => (
                    <tr key={`${p.pin}-${p.uso}`}>
                      <th scope="row">{p.pin}</th>
                      <td>{p.uso}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <NoDisponible>Los pines ocupados los da la ficha de la placa, que ahora no se tiene.</NoDisponible>
          )}
        </>
      ) : null}
    </Seccion>
  );
}

/** Todos los pines que no están libres, por número: bus, sensores, salidas y reservados. */
function pinesOcupados({ placa, sensores, salidas }: DatosPlaca): { pin: number; uso: string }[] {
  const ficha = placa.ficha;
  if (!ficha) return [];
  const pines: { pin: number; uso: string }[] = [
    { pin: ficha.i2c.sda, uso: "bus I²C (SDA)" },
    { pin: ficha.i2c.scl, uso: "bus I²C (SCL)" },
  ];
  for (const s of sensores) {
    const pin = ficha.sensores[s.id].pin;
    if (pin !== undefined) pines.push({ pin, uso: `${s.nombre}${s.instalado ? "" : " (apartado, sin instalar)"}` });
  }
  for (const s of salidas) {
    if (s.pin !== null) pines.push({ pin: s.pin, uso: `${s.nombre}${s.instalada ? "" : " (sin instalar)"}` });
  }
  for (const p of ficha.pines_reservados) pines.push({ pin: p.pin, uso: USOS_PIN[p.uso] ?? p.uso });
  return pines.sort((a, b) => a.pin - b.pin);
}

/** «Ventilador USB de 5 V · Sunon 50 mm»: la pieza del catálogo y el modelo apuntados; `null` si no hay. */
function textoPieza(piezas: readonly PiezaMontada[] | undefined, elemento: string, rol: RolPieza): string | null {
  const p = piezas ? piezasPorElemento(piezas).get(elemento)?.[rol] : undefined;
  if (!p) return null;
  const nombre = p.pieza ? (piezaCatalogo(p.pieza)?.nombre ?? p.pieza) : null;
  return [nombre, p.modelo].filter(Boolean).join(" · ") || null;
}

function siNo(valor: boolean | null): string {
  return valor === null ? "—" : valor ? "sí" : "no";
}

/** Bloque «Sensores»: una fila por sensor y lo que contesta en el bus I²C sin ser de ninguno. */
export function BloqueSensores({
  datos,
  vista,
  zona,
  piezas,
  children,
}: {
  datos: DatosPlaca;
  vista: Vista;
  zona: string;
  /** Las piezas que la web sabe de la caja: con alguna de sensor, sale la columna «Pieza». */
  piezas?: readonly PiezaMontada[];
  /** Lo que va al final del bloque: la corrección de calibración del SHT45 (correccion.tsx). */
  children?: ReactNode;
}) {
  const { placa, enVivo } = datos;
  const ficha = placa.ficha;
  const profundo = vista === "profundo";
  const formato = formatoHora(zona, !enVivo);
  const desconocidas = ficha ? direccionesDesconocidas(ficha) : [];
  const escaneo = ficha?.i2c.escaneo ?? null;
  const conPieza = (piezas ?? []).some((p) => p.rol === "sensor");
  return (
    <Seccion
      id="sensores"
      titulo="Sensores"
      className="bloque-placa"
      ayuda={
        <Ayuda larga vista={vista}>
          «Configurado» es que la caja lo lleva según sus ajustes; «detectado», que la placa lo ve conectado. Del
          flotador del depósito no se puede saber: es un contacto, igual que un cable suelto. Los fallos se cuentan
          desde el último arranque.
        </Ayuda>
      }
    >
      <AvisoComposicionVista datos={datos} zona={zona} />
      <div className="tabla-placa tabla-fichas" tabIndex={0} role="region" aria-label="Sensores de la placa">
        <table data-sensores>
          <caption>
            {enVivo
              ? "Cada sensor y su última lectura."
              : "Cada sensor y su última lectura guardada: la estación no está dando datos ahora."}
          </caption>
          <thead>
            <tr>
              <th scope="col">Sensor</th>
              <th scope="col">Estado</th>
              <th scope="col">Configurado</th>
              <th scope="col">Detectado</th>
              <th scope="col">Dirección o pin</th>
              {conPieza ? <th scope="col">Pieza</th> : null}
              {profundo ? <th scope="col">N.º de serie</th> : null}
              <th scope="col">Última lectura</th>
              {profundo ? <th scope="col">Fallos</th> : null}
            </tr>
          </thead>
          <tbody>
            {datos.sensores.map((s) => (
              <tr key={s.id} data-sensor={s.id} data-responde={s.responde === null ? "?" : String(s.responde)}>
                <th scope="row">
                  {s.nombre}
                  <span className="detalle-fila">{s.mide}</span>
                </th>
                {/* `data-titulo`: en el móvil cada fila es una ficha y cada celda lleva delante su columna. */}
                <td data-titulo="Estado">
                  <Chip tono={s.estado.tono}>{s.estado.texto}</Chip>
                </td>
                <td data-titulo="Configurado">{siNo(s.instalado)}</td>
                <td data-titulo="Detectado">{s.detectado === null ? (s.instalado && ficha ? "no se puede saber" : "—") : siNo(s.detectado)}</td>
                <td data-titulo="Dirección o pin" className="sin-partir">{s.conexion ?? "—"}</td>
                {conPieza ? <td data-titulo="Pieza" data-pieza-sensor={s.id}>{textoPieza(piezas, s.id, "sensor") ?? "—"}</td> : null}
                {profundo ? <td data-titulo="N.º de serie">{s.serie ? <code>{s.serie}</code> : "—"}</td> : null}
                <td data-titulo="Última lectura">
                  {s.lectura ?? "—"}
                  {s.lectura !== null && s.lecturaMs !== null ? (
                    <span className="detalle-fila">
                      <Hora ms={s.lecturaMs} formato={formato} />
                    </span>
                  ) : null}
                </td>
                {profundo ? <td data-titulo="Fallos">{s.fallos ?? "—"}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {ficha && escaneo ? (
        <>
          {desconocidas.length > 0 ? (
            <p data-i2c-desconocidas>
              En el bus I²C contesta además algo que no es de ningún sensor de la estación:{" "}
              {desconocidas.map((d, i) => (
                <span key={d}>
                  {i > 0 ? ", " : ""}
                  <code>{d}</code>
                </span>
              ))}
              .
            </p>
          ) : null}
          {profundo ? (
            <Explicacion resumen="Bus I²C">
            <p className="meta" data-i2c>
              Bus I²C en los GPIO {ficha.i2c.sda} (SDA) y {ficha.i2c.scl} (SCL), a{" "}
              {(ficha.i2c.frecuencia_hz / 1000).toLocaleString("es-ES")} kHz.{" "}
              {escaneo.edad_s === null
                ? "Todavía no se ha escaneado."
                : `Último escaneo ${duracion(escaneo.edad_s)} antes de leer la ficha${
                    escaneo.completo ? "" : ", sin terminar (que falte una dirección no quiere decir que no haya nadie)"
                  }: ${escaneo.direcciones.length === 0 ? "no contestó ninguna dirección" : `contestaron ${escaneo.direcciones.join(", ")}`}.`}
            </p>
            </Explicacion>
          ) : null}
        </>
      ) : (
        <NoDisponible data-sin-bus>
          La dirección o el pin de cada sensor, su número de serie, sus fallos y lo que contesta en el bus I²C los da la
          ficha de la placa, que ahora no se tiene.
        </NoDisponible>
      )}
      {children}
    </Seccion>
  );
}

const CLASE_TONO: Record<string, string> = {
  activo: "salida-activa",
  normal: "",
  alerta: "salida-alerta",
  detenido: "salida-detenida",
};

/**
 * Bloque «Salidas»: una fila por actuador. Su nombre despliega su menú (`MenuSalida`): ponerla a
 * mano o en «Auto» y probarla unos segundos.
 */
export function BloqueSalidas({
  datos,
  vista,
  zona,
  piezas,
}: {
  datos: DatosPlaca;
  vista: Vista;
  zona: string;
  /** Las piezas que la web sabe de la caja: la carga de cada salida (columna «Pieza») y su conmutador. */
  piezas?: readonly PiezaMontada[];
}) {
  const { estacion, vivo, enVivo, placa, conexion } = datos;
  const profundo = vista === "profundo";
  const caducado = vivo.estado !== null && !enVivo && conexion !== "comprobando";
  // Solo los firmwares con la capacidad `composicion` dicen qué conmuta cada salida.
  const conConmutador = datos.salidas.some((s) => s.conmutador !== null);
  // Con salidas añadidas (capacidad `salidas_extra`), qué hace cada una.
  const conFuncion = datos.salidas.some((s) => !esIdFijo(s.id));
  const conPieza = piezas !== undefined;
  const contexto = vivo.estado ? contextoDe(vivo.estado, vivo.consignas, vivo.funciones) : null;
  // El menú de cada salida (modo manual y prueba): con el estado de ahora, no con uno caducado.
  const opciones = (id: string) => opcionesSalida(estacion, enVivo ? vivo.estado : null, enVivo ? conexion : "desconectada", id);
  return (
    <Seccion
      id="salidas"
      titulo="Salidas"
      className="bloque-placa"
      ayuda={
        <Ayuda larga vista={vista}>
          El pin de cada actuador y cómo lo maneja la placa: qué lo conmuta (un MOSFET, un módulo de relé o un relé de
          estado sólido) y con qué nivel del pin se enciende. Solo un MOSFET activo a nivel alto se regula por PWM.
          Toca el nombre de una salida para encenderla o apagarla a mano, o para probarla unos segundos y comprobar el
          cableado: si el LED del relé no cambia, el relé no recibe la señal (pin, masa común, 5 V o 3,3 V); si cambia
          pero la carga no, revisa COM y NO; si va al revés, la polaridad no coincide con el módulo. Para cambiar qué
          lleva cada una, sus pines o añadir salidas, <a href="#piezas">Cambiar la composición</a>, más abajo.
        </Ayuda>
      }
    >
      {/* La caja dibujada con lo que lleva montado, en estático: el estado de cada salida va en
          «Ahora» y en la tabla. */}
      {datos.salidas.length > 0 && (placa.ficha || vivo.estado) ? <EsquemaCaja esquema={esquemaDePlaca(datos)} /> : null}
      <AvisoComposicionVista datos={datos} zona={zona} />
      <div className="tabla-placa tabla-fichas" tabIndex={0} role="region" aria-label="Salidas de la placa">
        <table data-salidas>
          <caption>
            {datos.composicionVista !== null ? (
              "Cada actuador como lo vio la web por última vez, sin su estado."
            ) : caducado && vivo.ultimaRespuesta !== null ? (
              <>
                Cada actuador y su último estado conocido, del{" "}
                <Hora ms={vivo.ultimaRespuesta} formato={formatoHora(zona, true)} />: ya no es actual.
              </>
            ) : (
              "Cada actuador y lo que hace ahora."
            )}
          </caption>
          <thead>
            <tr>
              <th scope="col">Salida</th>
              {conFuncion ? <th scope="col">Función</th> : null}
              {conPieza ? <th scope="col">Pieza</th> : null}
              <th scope="col">Pin</th>
              {conConmutador ? <th scope="col">Conmutador</th> : null}
              {profundo ? <th scope="col">Nivel activo</th> : null}
              {profundo ? <th scope="col">PWM</th> : null}
              <th scope="col">Instalada</th>
              {/* Qué hace y por qué, en una sola columna: con el motivo aparte la tabla no cabía y lo
                  que más se mira quedaba al fondo del desplazamiento. */}
              <th scope="col">Estado y motivo</th>
            </tr>
          </thead>
          <tbody>
            {datos.salidas.map((s) => (
              <tr key={s.id} data-salida={s.id} data-motivo={s.motivo ?? undefined} className={s.tono ? CLASE_TONO[s.tono] || undefined : undefined}>
                <th scope="row">
                  {opciones(s.id) ? (
                    <MenuSalida
                      estacionId={estacion.id}
                      tieneClave={estacion.tiene_clave_ota === true}
                      opciones={opciones(s.id)!}
                      nombre={s.nombre}
                      {...(enVivo && vivo.estado?.actuadores[s.id]
                        ? { ahora: `${estadoSalida(vivo.estado.actuadores[s.id])} · ${motivoBreve(s.id, vivo.estado.actuadores[s.id])}` }
                        : {})}
                    >
                      {s.nombre}
                    </MenuSalida>
                  ) : (
                    s.nombre
                  )}
                </th>
                {conFuncion ? (
                  <td data-titulo="Función" data-funcion={s.funcion ?? undefined}>
                    {s.funcion ? (NOMBRES_FUNCION[s.funcion as FuncionConocida] ?? s.funcion) : "—"}
                  </td>
                ) : null}
                {conPieza ? <td data-titulo="Pieza" data-pieza-salida={s.id}>{textoPieza(piezas, s.id, "carga") ?? "—"}</td> : null}
                <td data-titulo="Pin" className="sin-partir">{s.pin === null ? "—" : `GPIO ${s.pin}`}</td>
                {conConmutador ? (
                  <td data-titulo="Conmutador" data-conmutador={s.conmutador ?? undefined}>
                    {s.conmutador === null ? (
                      "—"
                    ) : s.conmutador === "sin_declarar" && s.instalada !== false ? (
                      <Chip tono="aviso">sin declarar</Chip>
                    ) : (
                      (textoPieza(piezas, s.id, "conmutador") ?? NOMBRES_CONMUTADOR[s.conmutador])
                    )}
                  </td>
                ) : null}
                {profundo ? (
                  <td data-titulo="Nivel activo">{s.activoBajo === null ? "—" : s.activoBajo ? "bajo" : "alto"}</td>
                ) : null}
                {profundo ? (
                  <td data-titulo="PWM" className="sin-partir">{s.pwm === null ? "—" : s.pwm ? `sí${s.canal !== null ? ` (canal ${s.canal})` : ""}` : "no"}</td>
                ) : null}
                <td data-titulo="Instalada">{siNo(s.instalada)}</td>
                <td data-titulo="Estado" className="estado-salida">
                  {s.encendida === null || s.instalada === false || !vivo.estado?.actuadores[s.id] ? (
                    s.frase ? null : "—"
                  ) : (
                    <EstadoActuador id={s.id} actuador={vivo.estado.actuadores[s.id]} contexto={contexto!} forma="punto" rotulo="estado" />
                  )}
                  {/* El motivo, tras su «?» en la vista «Por defecto»: la insignia ya dice qué hace. */}
                  {s.frase ? (
                    <Explicacion resumen="Por qué">
                      <span className="detalle-fila">{s.frase}</span>
                    </Explicacion>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!vivo.estado ? (
        <NoDisponible data-sin-estado-salidas>
          Qué hace cada salida lo dice el estado de la estación, que la web todavía no tiene.
        </NoDisponible>
      ) : null}
      {!placa.ficha && datos.salidas.every((s) => s.pin === null) ? (
        <NoDisponible data-sin-pines>
          El pin, la polaridad y el PWM de cada salida los da la ficha de la placa, que ahora no se tiene.
        </NoDisponible>
      ) : null}
    </Seccion>
  );
}
