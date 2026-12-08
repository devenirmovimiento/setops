import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { alertasActivas, haceCuanto, motorAlertas } from "@/lib/alertas";
import { estadoCopias } from "@/lib/copias-programadas";
import { fechaHoraFormulario } from "@/lib/cultivos";
import { informeActivado } from "@/lib/informes";
import { leerRetencion } from "@/lib/mantenimiento-historico";
import { DIAS_PAPELERA, contarPapelera } from "@/lib/papelera";
import { SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { listarEstaciones } from "@/lib/estaciones";
import { carpetaFirmware, firmwareDisponible } from "@/lib/firmware-disponible";
import { leerPrecioKwh } from "@/lib/actividad-datos";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { FormularioAlta } from "../componentes/formulario-alta";
import { FormularioPrecioKwh } from "../componentes/formulario-consumo";
import { PruebaAlertas } from "../componentes/prueba-alertas";
import { FormularioResumenTareas } from "../componentes/formulario-resumen-tareas";
import { leerHoraResumen } from "@/lib/resumen-tareas";
import { cookies, headers } from "next/headers";
import { cambiarAtajos } from "../acciones";
import { BotonConmutador } from "../componentes/boton-conmutador";
import { COOKIE_ATAJOS, atajosActivos } from "@/lib/atajos";
import { RUTA_CALENDARIO_ICS, tokenApiConfigurado } from "@/lib/api-v1-acceso";
import { CopiarDireccion } from "./copiar-direccion";
import { SeccionVersion } from "./seccion-version";
import { estadoActualizador } from "@/lib/actualizacion-web";
import { claveConfigurada } from "@/lib/sesion";
import { leerDireccionQr, origenDeCabeceras } from "@/lib/etiquetas";
import { FormularioDireccionQr } from "../componentes/formularios-etiquetas";
import { DetallesTecnicos, Seccion } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace } from "@/app/componentes/boton";

// Cuenta estaciones y alertas en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "sistema") };

/** «12 h» desde `t_s` (segundos Unix) hasta ahora. */
function haceDesdeAhora(t_s: number): string {
  return haceCuanto(t_s, Date.now());
}

/** Origen de la web tal como la abre el navegador (tras un proxy, el que dice él), o `null`. */
async function origenDeLaPeticion(): Promise<string | null> {
  return origenDeCabeceras(await headers());
}

/**
 * Administración de la web, lo que no hace falta en el uso diario: alta de estaciones,
 * canales de alerta, copia de seguridad, el calendario en otras aplicaciones, la papelera,
 * montaje de una caja y el catálogo de componentes.
 */
export default async function Sistema({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
} = {}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const verToken = (await searchParams)?.calendario === "ver";
  const tokenApi = tokenApiConfigurado();
  const origen = await origenDeLaPeticion();
  const direccionIcs = (token: string) => `${origen ?? ""}${RUTA_CALENDARIO_ICS}?token=${encodeURIComponent(token)}`;
  const atajos = atajosActivos((await cookies()).get(COOKIE_ATAJOS)?.value);
  const estaciones = listarEstaciones().length;
  const firmware = firmwareDisponible();
  const alertas = alertasActivas().length;
  const canales = motorAlertas().canales();
  const copias = estadoCopias();
  const enPapelera = contarPapelera();
  // Sin SETOPS_ACTUALIZADOR_URL no pregunta a nadie.
  const actualizador = await estadoActualizador();
  let retencion: number | null = null;
  try {
    retencion = leerRetencion();
  } catch {
    // Un valor que no vale no borra nada (se avisa en el registro al arrancar).
  }

  return (
    <>
      <CabeceraSeccion
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="sistema"
        etiqueta="Subsecciones de Sistema"
      />
      <Seccion id="intro" titulo="Sobre Sistema" tituloSoloLector ayuda={<p className="ayuda-seccion" data-ayuda-seccion>Lo que no hace falta en el día a día: altas, avisos fuera de la web, copias y montaje.</p>} />

      {/* En escritorio, las secciones en dos columnas (utilidades.css, `.dos-columnas`). */}
      <div className="dos-columnas" data-secciones-sistema>
        <Seccion id="estaciones" data-seccion-sistema="estaciones" titulo="Estaciones" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            {estaciones === 0
              ? "Todavía no hay estaciones."
              : estaciones === 1
                ? "Hay 1 estación dada de alta."
                : `Hay ${estaciones} estaciones dadas de alta.`}{" "}
            Se dan de alta solas cuando se anuncian por mDNS en la red; si no, escribe su IP o su nombre{" "}
            <code>setops-&lt;nombre&gt;.local</code>. Para quitar una, usa «Quitar de la lista…» al final de su
            «Configuración».
          </p>}>
          <FormularioAlta />
          <p className="meta" data-firmware-disponible={firmware?.version ?? ""}>
            {firmware ? (
              <>
                Firmware disponible para las estaciones: <strong>{firmware.version}</strong>. Cada una se actualiza desde su
                «Firmware», con un clic o sola.
              </>
            ) : (
              "Sin firmware que ofrecer a las estaciones: se sube a mano en cada una."
            )}
          </p>
          <DetallesTecnicos data-detalles-firmware="">
            <p className="meta">
              {firmware ? (
                <>
                  El archivo es <code>{firmware.archivo}</code>, en la carpeta de <code>SETOPS_FIRMWARE_DIR</code>.
                </>
              ) : carpetaFirmware() ? (
                <>
                  La carpeta de <code>SETOPS_FIRMWARE_DIR</code> no tiene ningún <code>setops-firmware-X.Y.Z.bin</code>.
                </>
              ) : (
                <>
                  Para actualizar las estaciones con un clic o solas, define <code>SETOPS_FIRMWARE_DIR</code> con una carpeta
                  en la que dejar los <code>setops-firmware-X.Y.Z.bin</code>.
                </>
              )}
            </p>
          </DetallesTecnicos>
        </Seccion>

        <Seccion id="alertas" data-seccion-sistema="alertas" titulo="Alertas" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            {alertas === 0
              ? "Ahora no hay ninguna alerta activa."
              : alertas === 1
                ? "Hay 1 alerta activa, en la tarjeta de su estación en la portada."
                : `Hay ${alertas} alertas activas, en las tarjetas de sus estaciones en la portada.`}{" "}
            {canales.length > 0 ? (
              <>
                Se notifican por <strong>{canales.join(", ")}</strong> al activarse, al resolverse y, mientras sigan
                activas, cada cierto tiempo.
              </>
            ) : (
              <>
                No hay ningún canal de notificación configurado: las alertas solo se ven en la web. Para recibirlas fuera,
                define <code>SETOPS_NTFY_URL</code>, <code>SETOPS_WEBHOOK_URL</code> o{" "}
                <code>SETOPS_TELEGRAM_TOKEN</code> y <code>SETOPS_TELEGRAM_CHAT</code> (web/README.md).
              </>
            )}
          </p>}>
          <PruebaAlertas hayCanales={canales.length > 0} />
          <FormularioResumenTareas hora={leerHoraResumen()} hayCanales={canales.length > 0} />
          <DetallesTecnicos>
            <p className="meta" data-variables-mantenimiento>
              Los recordatorios de mantenimiento comunes a todas las cajas se cambian con{" "}
              <code>SETOPS_MANTENIMIENTO_FILTRO_H</code>, <code>SETOPS_MANTENIMIENTO_DISCOS_H</code>,{" "}
              <code>SETOPS_MANTENIMIENTO_CALIBRACION_DIAS</code> y <code>SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS</code>; el del
              depósito, en el panel de cada estación.
            </p>
          </DetallesTecnicos>
        </Seccion>

        <Seccion id="informe" data-seccion-sistema="informe" titulo="Informe semanal" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            <Link href="/informes">Informe de la última semana</Link> de cada estación: tiempo en consigna, medias,
            horas de cada actuador con el agua y la energía estimadas, alertas, reinicios y el cultivo.{" "}
            {!informeActivado() ? (
              <>
                El envío de cada lunes está apagado con <code>SETOPS_INFORME_SEMANAL=no</code>.
              </>
            ) : canales.length > 0 ? (
              <>
                Sale también cada lunes a las 08:00 por {canales.join(", ")}; se apaga con{" "}
                <code>SETOPS_INFORME_SEMANAL=no</code>.
              </>
            ) : (
              "Con un canal de notificación configurado, sale también cada lunes a las 08:00."
            )}
          </p>} />

        <Seccion id="consumo" data-seccion-sistema="consumo" titulo="Agua y energía" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            La actividad de cada estación (en su histórico, en el explorador de gráficas y en el informe semanal) estima
            la energía y el agua que gastan sus salidas con la potencia y el caudal puestos en «Placa y composición» de cada{" "}
            <Link href="/estaciones">estación</Link>. Con el precio del kWh, también el coste.
          </p>}>
          <FormularioPrecioKwh precio={leerPrecioKwh()} />
        </Seccion>

        <SeccionVersion actualizador={actualizador} />

        <Seccion
          id="copia"
          data-seccion-sistema="copia"
          titulo="Copia de seguridad"
          ayuda={
            <p className="ayuda-seccion" data-ayuda-seccion>
              La copia lleva las estaciones, el histórico y los perfiles en un archivo SQLite. Se hace en caliente: la web
              sigue guardando lecturas mientras tanto.
            </p>
          }
        >
          <p className="meta">
            <a href="/api/copia" className="enlace-panel" download>
              Descargar una copia de la base de datos
            </a>
          </p>
          <p className="meta" data-copias={copias.configuradas ? (copias.ok === false ? "fallo" : "ok") : "sin-configurar"}>
            {!copias.configuradas ? (
              "Copias automáticas: sin configurar."
            ) : copias.ultima !== null ? (
              <>
                Última copia automática: <strong>{fechaHoraFormulario(copias.ultima, zonaHoraria()).replace("T", " ")}</strong>{" "}
                (hace {haceDesdeAhora(copias.ultima)}).
              </>
            ) : (
              "Copias automáticas: todavía no se ha hecho ninguna."
            )}
          </p>
          <DetallesTecnicos>
            {copias.configuradas ? (
              <p className="meta">
                Las copias automáticas van a <code>{copias.dir}</code>.
              </p>
            ) : (
              <p className="meta">
                Para tener una copia cada día en una carpeta, define <code>SETOPS_COPIAS_DIR</code> (web/README.md, «Base de
                datos y migraciones»).
              </p>
            )}
            <p className="meta" data-retencion>
              {retencion === null
                ? "Las lecturas de cada minuto se guardan sin límite"
                : `Las lecturas de cada minuto se guardan ${retencion} ${retencion === 1 ? "día" : "días"}`}{" "}
              (<code>SETOPS_RETENCION_DIAS</code>); los resúmenes por hora, que usan los rangos de 90 días y 1 año, se
              guardan siempre.
            </p>
          </DetallesTecnicos>
          {copias.error ? (
            <p className="error" role="alert">
              La última copia automática falló: {copias.error}
            </p>
          ) : null}
        </Seccion>

        <Seccion id="acceso" data-seccion-sistema="acceso" titulo="Contraseña de acceso" ayuda={<p className="ayuda-seccion" data-ayuda-seccion data-clave={claveConfigurada() ? "definida" : "sin-definir"}>
            {claveConfigurada() ? (
              <>
                La web <strong>pide contraseña</strong> (<code>SETOPS_CLAVE</code>): sin ella solo se ve la pantalla de
                entrada.
              </>
            ) : (
              <>
                La web <strong>no pide contraseña</strong>: cualquiera que llegue a su dirección entra y puede cambiar
                consignas. Para pedirla, define <code>SETOPS_CLAVE</code> y reinicia la web (web/README.md, «Contraseña de
                acceso»). Sin TLS viaja en claro: úsala solo en una red privada.
              </>
            )}
          </p>} />

        <Seccion id="calendario" data-seccion-sistema="calendario" titulo="Calendario en otras aplicaciones" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Lo del <Link href="/calendario">calendario</Link> (cambios de fase, tareas, cosechas, mantenimientos e inicio y
            cierre de cultivos) se puede ver en el calendario del móvil o del ordenador suscribiéndose a su dirección iCal,
            que se actualiza sola.
          </p>}>
          {tokenApi === null ? (
            <>
              <p className="meta" data-calendario-ics="sin-token">
                Para suscribirse hace falta el token de la API.
              </p>
              <DetallesTecnicos>
                <p className="meta">
                  Define <code>SETOPS_API_TOKEN</code> (web/README.md, «API de lectura») y vuelve aquí a por la dirección.
                </p>
              </DetallesTecnicos>
            </>
          ) : verToken ? (
            <div className="fila" data-calendario-ics="visible">
              <input
                readOnly
                aria-label="Dirección del calendario en iCal"
                value={direccionIcs(tokenApi)}
                className="campo-ancho"
                data-direccion-ics
              />
              <CopiarDireccion texto={direccionIcs(tokenApi)} />
              <BotonEnlace href="/sistema#calendario" variante="secundario" tamano="pequeno">
                Ocultar
              </BotonEnlace>
            </div>
          ) : (
            <p className="meta" data-calendario-ics="oculto">
              <code>{`${origen ?? ""}${RUTA_CALENDARIO_ICS}?token=••••••••`}</code>{" "}
              <Link href="/sistema?calendario=ver#calendario" className="enlace-panel">
                Mostrar la dirección completa
              </Link>
            </p>
          )}
          <p className="meta">
            La dirección lleva el token: quien la tenga puede leer la API. Añade <code>&amp;tipo=tarea</code>,{" "}
            <code>&amp;caja=</code> o <code>&amp;cultivo=</code> para suscribirte solo a una parte, con los mismos filtros
            que la página.
          </p>
        </Seccion>

        <Seccion id="integraciones" data-seccion-sistema="integraciones" titulo="Integraciones" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Para ver las cajas en Home Assistant o Prometheus: el estado de la API de lectura y la configuración generada
            para copiar, en <Link href="/sistema/integraciones">Integraciones</Link>.
          </p>} />

        <Seccion id="etiquetas" data-seccion-sistema="etiquetas" titulo="Etiquetas con QR" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Cada cultivo y cada caja tiene una etiqueta imprimible con un QR que abre su página (
            <Link href="/cultivos/etiquetas">hoja de etiquetas</Link>). El QR se genera en la propia web, sin servicios de
            fuera, y lleva esta dirección:
          </p>}>
          <FormularioDireccionQr guardada={leerDireccionQr()} actual={origen} />
        </Seccion>

        <Seccion id="papelera" data-seccion-sistema="papelera" titulo="Papelera" ayuda={<p className="ayuda-seccion" data-ayuda-seccion data-papelera-total={enPapelera}>
            Las tareas, las anotaciones del diario y los cambios de fase cancelados no se borran al momento: van a la{" "}
            <Link href="/sistema/papelera">papelera</Link>, de donde se recuperan durante {DIAS_PAPELERA} días.{" "}
            {enPapelera === 0 ? "Ahora está vacía." : enPapelera === 1 ? "Ahora tiene 1 cosa." : `Ahora tiene ${enPapelera} cosas.`}
          </p>} />

        <Seccion id="ayuda" data-seccion-sistema="ayuda" titulo="Ayuda y novedades" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Qué significa cada término (VPD, banda, oleada…) y cómo se hacen las tareas de siempre, en la{" "}
            <Link href="/sistema/ayuda">ayuda</Link>. Lo que ha cambiado en esta versión de la web, en{" "}
            <Link href="/sistema/novedades">novedades</Link>.
          </p>} />

        <Seccion id="atajos" data-seccion-sistema="atajos" titulo="Atajos de teclado" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Teclas sueltas para ir a las secciones (<kbd className="atajo">G</kbd> y luego <kbd className="atajo">C</kbd>,
            Cultivos), buscar, anotar o apuntar una tarea; <kbd className="atajo">?</kbd> enseña todos. No actúan mientras
            se escribe en un campo. Si molestan (por ejemplo, con un lector de pantalla o un programa de dictado), se apagan
            aquí, solo en este dispositivo. La lista está también en la <Link href="/sistema/ayuda#atajos">ayuda</Link>.
          </p>}>
          <form action={cambiarAtajos} className="conmutador-atajos" aria-label="Atajos de teclado">
            <BotonConmutador name="atajos" value="si" aria-pressed={atajos} variante="secundario" tamano="pequeno" data-atajos-si>
              Encendidos
            </BotonConmutador>
            <BotonConmutador name="atajos" value="no" aria-pressed={!atajos} variante="secundario" tamano="pequeno" data-atajos-no>
              Apagados
            </BotonConmutador>
          </form>
        </Seccion>

        <Seccion id="montaje" data-seccion-sistema="montaje" titulo="Montaje" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Para montar o revisar una caja: el esquema de conexión y la tabla de cables están en{" "}
            <Link href="/cableado">Cableado</Link>.
          </p>} />

        <Seccion id="desarrollo" data-seccion-sistema="desarrollo" titulo="Para tocar el código" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
            Las piezas de la interfaz (botones, insignias, tarjetas, campos, gráficas…) con sus variantes están en el{" "}
            <Link href="/sistema/componentes">catálogo de componentes</Link>.
          </p>} />
      </div>
    </>
  );
}
