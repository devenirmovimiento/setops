import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import { headers } from "next/headers";
import Link from "@/app/componentes/enlace";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { PREFIJO_API_V1, RUTA_CALENDARIO_ICS, tokenApiConfigurado } from "@/lib/api-v1-acceso";
import { leerDireccionQr, origenDeCabeceras } from "@/lib/etiquetas";
import { normalizarBase } from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { recolector } from "@/lib/recolector";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { claveConfigurada } from "@/lib/sesion";
import { publicadorMqtt } from "@/lib/mqtt-publicador";
import { Chip } from "@/app/componentes/chip";
import { Fecha } from "@/app/componentes/fecha";
import { GeneradorIntegraciones } from "./generador";
import { Seccion } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";

// Lee las estaciones y su último estado en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "integraciones") };

/**
 * Integraciones (`/sistema/integraciones`): el estado de la API de lectura y el texto para
 * llevar las estaciones a Home Assistant y a Prometheus, y si hay MQTT, cómo va la publicación
 * de las entidades (src/lib/mqtt-publicador.ts). Solo genera texto: no llama a Home Assistant
 * ni a ningún servicio, y el token no sale nunca en la página.
 */
export default async function Integraciones() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const conToken = tokenApiConfigurado() !== null;
  const conClave = claveConfigurada() !== null;
  const origen = origenDeCabeceras(await headers());
  const baseInicial = normalizarBase(origen ?? "") ?? leerDireccionQr() ?? "http://setops.local:3000";
  const equipos = equiposDeEstaciones(recolector());
  const sinEstado = equipos.filter((e) => !e.conocido);
  const mqtt = publicadorMqtt()?.estado() ?? null;

  const cabecera = ayudaDePagina({
    titulo: "Integraciones",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Para ver las cajas en Home Assistant, Prometheus u otro programa. Todo pasa por la API de lectura (
        <code>{PREFIJO_API_V1}</code>, en <code>docs/api-web.md</code>) o, para Home Assistant, también por MQTT: solo
        lee, y no pregunta a las estaciones. Esta página solo genera texto para copiar; no se conecta a nada.
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="integraciones"
        etiqueta="Subsecciones de Sistema"
      />

      <Seccion id="intro" titulo="Sobre las integraciones" tituloSoloLector ayuda={cabecera.ayuda} />

      <Seccion id="api" data-seccion-integraciones="api" titulo="API de lectura" ayuda={<p className="ayuda-seccion" data-ayuda-seccion data-token-api={conToken ? "definido" : "sin-definir"}>
          {conToken ? (
            <>
              El token de la API (<code>SETOPS_API_TOKEN</code>) está <strong>definido</strong>. No se enseña aquí: lo
              tienes en la configuración de la web.
            </>
          ) : conClave ? (
            <>
              <code>SETOPS_API_TOKEN</code> <strong>no está definido</strong> y la web pide contraseña: Home Assistant y
              Prometheus no pueden leer la API hasta que lo definas (por ejemplo con <code>openssl rand -hex 32</code>) y
              reinicies la web.
            </>
          ) : (
            <>
              <code>SETOPS_API_TOKEN</code> <strong>no está definido</strong> y la web va sin contraseña: la API se lee sin
              token, y lo de abajo va sin cabecera de acceso. Si un día defines <code>SETOPS_CLAVE</code>, define también
              el token y vuelve a generarlo.
            </>
          )}
        </p>}>
        <p className="meta">
          Rutas: <code>/estaciones</code>, <code>/estaciones/&lt;id&gt;</code>, <code>/estaciones/&lt;id&gt;/historico</code>,{" "}
          <code>/cultivos</code>, <code>/alertas</code>, <code>/tareas</code>, <code>/resumen</code> y{" "}
          <code>/metricas</code>, todas bajo <code>{PREFIJO_API_V1}</code>.
        </p>
      </Seccion>

      <Seccion id="mqtt" data-seccion-integraciones="mqtt" titulo="Home Assistant por MQTT" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          Con un broker MQTT (en Home Assistant, el add-on Mosquitto), las cajas y los cultivos aparecen solos en Home
          Assistant como dispositivos, sin copiar nada: un dispositivo por caja, con sus medidas, sus salidas, su cultivo
          y su fase, y otro «SetOps» con las cajas conectadas, los cultivos en curso, las tareas y las alertas. Son las
          mismas entidades, con el mismo nombre, que las del paquete de abajo, que queda para quien no tenga MQTT: usa una
          cosa o la otra, no las dos.
        </p>}>
        {mqtt ? (
          <>
            <p className="meta" data-mqtt={mqtt.conectado ? "conectado" : "desconectado"}>
              <Chip tono={mqtt.conectado ? "exito" : "aviso"}>{mqtt.conectado ? "Conectado" : "Sin conexión"}</Chip>{" "}
              {mqtt.publica
                ? `${mqtt.entidades} ${mqtt.entidades === 1 ? "entidad publicada" : "entidades publicadas"}.`
                : "Este proceso no sondea las estaciones: publica el que lo hace."}
            </p>
            <ListaDatos>
              <Dato termino="Broker">
                <code>{mqtt.broker}</code>
              </Dato>
              <Dato termino="Prefijo de descubrimiento">
                <code>{mqtt.prefijo}</code>
              </Dato>
              <Dato termino="Última publicación">{mqtt.ultimaPublicacion ? <Fecha t={mqtt.ultimaPublicacion / 1000} estilo="fechaHoraSegundos" /> : "Todavía ninguna"}</Dato>
              {mqtt.ultimoError ? (
                <Dato termino="Último fallo" data-mqtt-error>{mqtt.ultimoError}</Dato>
              ) : null}
            </ListaDatos>
          </>
        ) : (
          <p className="meta" data-mqtt="sin-configurar">
            MQTT no está configurado. En Docker, define <code>SETOPS_MQTT_URL</code> (por ejemplo{" "}
            <code>mqtt://192.168.1.10:1883</code>) y, si el broker los pide, <code>SETOPS_MQTT_USUARIO</code> y{" "}
            <code>SETOPS_MQTT_CLAVE</code>, y reinicia la web. En la app de Home Assistant se configura sola con el add-on
            Mosquitto (opción <code>mqtt</code>).
          </p>
        )}
      </Seccion>

      <Seccion id="generador" data-seccion-integraciones="generador" titulo="Configuración generada" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          Sin MQTT, un paquete con sensores <code>rest</code>: por cada estación, sus medidas, el estado de cada salida, la
          conexión, el cultivo y su fase; y en general, las alertas activas y las tareas pendientes. Una petición por
          estación cada 30 s y tres generales cada minuto. El token va como <code>!secret setops_api</code>, nunca en el
          archivo.
        </p>}>
        {sinEstado.length > 0 ? (
          <p className="ayuda-seccion" data-ayuda-seccion data-sin-estado>
            {sinEstado.map((e) => e.nombre).join(", ")}{" "}
            {sinEstado.length === 1 ? "no ha respondido" : "no han respondido"} desde que arrancó la web: van con las
            cuatro salidas de siempre y sin sensores opcionales. Vuelve a generarlo cuando respondan.
          </p>
        ) : null}
        <GeneradorIntegraciones equipos={equipos} baseInicial={baseInicial} conToken={conToken} />
      </Seccion>

      <Seccion id="calendario" data-seccion-integraciones="calendario" titulo="Calendario" ayuda={<p className="ayuda-seccion" data-ayuda-seccion data-calendario-integraciones={conToken ? "disponible" : "sin-token"}>
          {conToken ? (
            <>
              El calendario se suscribe en iCal en <code>{`${baseInicial}${RUTA_CALENDARIO_ICS}?token=••••••••`}</code>. La
              dirección completa, que lleva el token, está en{" "}
              <Link href="/sistema#calendario">Sistema, «Calendario en otras aplicaciones»</Link>.
            </>
          ) : (
            <>
              El calendario en iCal necesita <code>SETOPS_API_TOKEN</code>: sin él no hay dirección a la que suscribirse.
            </>
          )}
        </p>} />
    </>
  );
}
