import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { textoEstadoAlertas } from "@/lib/navegacion";
import { alertasActivas, alertasPendientes, haceCuanto, motorAlertas } from "@/lib/alertas";
import { recolector } from "@/lib/recolector";
import { EstadoCanales } from "./estado-canales";
import { EstadoDelLatido } from "./estado-latido";
import { latido } from "@/lib/latido";
import { estadoCopias, listarCopias, type CopiaEnDisco } from "@/lib/copias-programadas";
import { textoBytes } from "@/lib/placas";
import { ahoraSegundos, fechaHoraFormulario } from "@/lib/cultivos";
import { informeActivado } from "@/lib/informes";
import { leerRetencion } from "@/lib/mantenimiento-historico";
import { estadoDisco, textoTiempoDisco } from "@/lib/disco-medidas";
import { recomendarRetencion, tamanoDeLaBase } from "@/lib/tamano-base";
import { GRUPOS_AJUSTES, SUBSECCIONES_SISTEMA, tituloSubseccion, TITULO_SISTEMA } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { listarEstaciones } from "@/lib/estaciones";
import { cajasPorZona, listarZonas } from "@/lib/zonas";
import { GestionZonas } from "./zonas";
import { carpetaFirmware, firmwareDisponible } from "@/lib/firmware-disponible";
import { leerPrecioKwh } from "@/lib/actividad-datos";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { FormularioAlta } from "../componentes/formulario-alta";
import { FormularioPrecioKwh } from "../componentes/formulario-consumo";
import { PruebaAlertas } from "../componentes/prueba-alertas";
import { FormularioResumenTareas } from "../componentes/formulario-resumen-tareas";
import { leerHoraResumen } from "@/lib/resumen-tareas";
import { cookies, headers } from "next/headers";
import { cambiarAlAbrir, cambiarAtajos } from "../acciones";
import { ACCESOS_DIRECTOS, COOKIE_AL_ABRIR, OPCIONES_AL_ABRIR, esOrigenSeguro, leerAlAbrir } from "@/lib/aplicacion";
import { BotonConmutador } from "../componentes/boton-conmutador";
import { COOKIE_ATAJOS, atajosActivos } from "@/lib/atajos";
import { RUTA_CALENDARIO_ICS, tokenApiConfigurado } from "@/lib/api-v1-acceso";
import { CopiarDireccion } from "./copiar-direccion";
import { claveConfigurada } from "@/lib/sesion";
import { leerDireccionQr, origenDeCabeceras } from "@/lib/etiquetas";
import { FormularioDireccionQr } from "../componentes/formularios-etiquetas";
import { Seccion } from "@/app/componentes/compartidos";
import { ConIndice } from "@/app/componentes/indice-lateral";
import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { RedirigirAncla } from "@/app/componentes/redirigir-ancla";
import { AbrirPlegada } from "@/app/componentes/abrir-plegada";
import { Aviso } from "@/app/componentes/aviso";
import { Plegable } from "@/app/componentes/plegable";
import { Tabla } from "@/app/componentes/tabla";
import { GRUPOS_VARIABLES, VARIABLES_DESPLIEGUE, estadoVariable, type VariableDespliegue } from "@/lib/variables-despliegue";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace, GrupoBotones } from "@/app/componentes/boton";
import { conRutaBase } from "@/lib/ruta-base";
import { Tecla } from "@/app/componentes/tecla";

// Cuenta estaciones y alertas en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "sistema") };

/** El momento de la petición (ms Unix). */
const instante = () => Date.now();

/** «12 h» desde `t_s` (segundos Unix) hasta ahora. */
function haceDesdeAhora(t_s: number): string {
  return haceCuanto(t_s, Date.now());
}

/** Origen de la web tal como la abre el navegador (tras un proxy, el que dice él), o `null`. */
async function origenDeLaPeticion(): Promise<string | null> {
  return origenDeCabeceras(await headers());
}

/** Anclas de cuando Ajustes llevaba también lo que ahora tiene pestaña propia o está en Referencia. */
const ANCLAS_MOVIDAS: Record<string, string> = {
  version: "/sistema/version",
  integraciones: "/sistema/integraciones",
  papelera: "/sistema/papelera",
  ayuda: "/referencia/ayuda",
  montaje: "/referencia/cableado",
  desarrollo: "/referencia/componentes",
};

/** Una fila de la tabla «Solo desde el despliegue». */
type FilaVariable = VariableDespliegue & { ahora: string; titulo_grupo: string };

/**
 * Ajustes de la web (`/sistema`): lo que se cambia aquí, cada grupo con su estado y sus
 * controles, y que se guarda por separado. Lo que solo se cambia desde el despliegue
 * (variables de entorno) va al final, en una tabla plegada con su estado. Lo que se usa de
 * vez en cuando tiene pestaña propia (Vistas, Integraciones, Versión, Papelera), y lo que es
 * de consulta está en Referencia.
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
  const almacen = await cookies();
  const atajos = atajosActivos(almacen.get(COOKIE_ATAJOS)?.value);
  const alAbrir = leerAlAbrir(almacen.get(COOKIE_AL_ABRIR)?.value);
  // Los navegadores solo instalan la web (y registran su service worker) por HTTPS o en localhost.
  const instalable = origen === null || esOrigenSeguro(origen);
  const listaEstaciones = listarEstaciones();
  const estaciones = listaEstaciones.length;
  const firmware = firmwareDisponible();
  // Como la barra: las pendientes; las pospuestas, aparte.
  const alertas = alertasPendientes().length;
  const pospuestas = alertasActivas().length - alertas;
  const canales = motorAlertas().canales();
  const copias = estadoCopias();
  // Las copias de la carpeta, de la más reciente a la más antigua; `null` si no se puede leer
  // (el motivo ya sale en `copias.error`).
  let enCarpeta: CopiaEnDisco[] | null = null;
  if (copias.dir !== null && copias.configuradas) {
    try {
      enCarpeta = listarCopias(copias.dir).reverse();
    } catch {
      enCarpeta = null;
    }
  }
  let retencion: number | null = null;
  try {
    retencion = leerRetencion();
  } catch {
    // Un valor que no vale no borra nada (se avisa en el registro al arrancar).
  }

  const recomendada = recomendarRetencion(estaciones, retencion);
  const ahora_ms = instante();
  const disco = estadoDisco(ahora_ms);

  const titulo = (id: (typeof GRUPOS_AJUSTES)[number]["id"]) => GRUPOS_AJUSTES.find((g) => g.id === id)!.titulo;
  // Cada grupo: en el móvil, un acordeón (el primero, abierto); en escritorio, abierto y en el índice.
  // En un monitor ancho se reparten en columnas (`rejilla` de `ConIndice`); el de la tabla de
  // variables, a lo ancho de todas.
  const grupo = (id: (typeof GRUPOS_AJUSTES)[number]["id"], seccion: ReactNode, abierta = false) => (
    <SeccionPlegable id={id} titulo={titulo(id)} soloEstrecho abierta={abierta} anchoCompleto={id === "despliegue"}>
      {seccion}
    </SeccionPlegable>
  );
  const variables: FilaVariable[] = VARIABLES_DESPLIEGUE.map((v) => ({
    ...v,
    ahora: estadoVariable(v, process.env),
    titulo_grupo: GRUPOS_VARIABLES.find((g) => g.id === v.grupo)!.titulo,
  }));
  const definidas = variables.filter((v) => !v.ahora.startsWith("Sin definir")).length;

  const cabecera = ayudaDePagina({
    titulo: "Los ajustes",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Los ajustes de la web, cada uno con cómo está ahora; cada grupo se guarda por separado. Lo que solo se cambia
        al desplegar la web está al final, en «Solo desde el despliegue».
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo={TITULO_SISTEMA}
        pestanas={SUBSECCIONES_SISTEMA}
        actual="sistema"
        etiqueta="Subsecciones de Sistema"
      />
      <RedirigirAncla destinos={ANCLAS_MOVIDAS} />
      <AbrirPlegada />
      {/* Sin datos: con la explicación junto al título, la sección quedaría vacía y dejaría un hueco. */}
      {cabecera.ayuda ? <Seccion id="intro" titulo="Sobre los ajustes" tituloSoloLector ayuda={cabecera.ayuda} /> : null}

      <ConIndice entradas={GRUPOS_AJUSTES} etiqueta="Grupos de ajustes" rejilla data-secciones-sistema>
        {grupo(
          "estaciones",
          <Seccion id="estaciones" data-seccion-sistema="estaciones" titulo={titulo("estaciones")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Se dan de alta solas cuando se anuncian por mDNS en la red; si no, escribe su IP o su nombre{" "}
              <code>setops-&lt;nombre&gt;.local</code>. Para quitar una, usa «Quitar de la lista…» al final de su
              «Configuración».
            </p>}>
            <p data-estado-ajuste="estaciones">
              {estaciones === 0
                ? "Todavía no hay estaciones."
                : estaciones === 1
                  ? "Hay 1 estación dada de alta."
                  : `Hay ${estaciones} estaciones dadas de alta.`}
            </p>
            <FormularioAlta />
            <p className="meta" data-firmware-disponible={firmware?.version ?? ""}>
              {firmware ? (
                <>
                  Firmware disponible para las estaciones: <strong>{firmware.version}</strong>. Cada una se actualiza desde su
                  «Firmware», con un clic o sola; todas de una vez, en{" "}
                  <Link href="/sistema/firmware">Firmware de las cajas</Link>.
                </>
              ) : carpetaFirmware() ? (
                "Sin firmware que ofrecer a las estaciones: la carpeta del firmware no tiene ninguno."
              ) : (
                "Sin firmware que ofrecer a las estaciones: se sube a mano en cada una (la carpeta se define al desplegar)."
              )}
            </p>
            <GestionZonas zonas={listarZonas()} estaciones={listaEstaciones} cajas={cajasPorZona()} />
          </Seccion>,
          true,
        )}

        {grupo(
          "alertas",
          <Seccion id="alertas" data-seccion-sistema="alertas" titulo={titulo("alertas")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Las alertas salen en el <Link href="/actividad/alertas">centro de alertas</Link>, en la tarjeta de su estación y, con un canal de notificación, también fuera de
              la web: al activarse, al resolverse y, mientras sigan activas, cada cierto tiempo. Los canales y los
              recordatorios de mantenimiento comunes a todas las cajas se definen al desplegar; el del depósito, en el
              panel de cada estación.
            </p>}>
            <div className="pila hueco-2">
              <p data-estado-ajuste="alertas">
                {textoEstadoAlertas(alertas, pospuestas)}{" "}
                {canales.length > 0 ? (
                  <>
                    Se notifican por <strong>{canales.join(", ")}</strong>.
                  </>
                ) : (
                  <>
                    <strong>Sin canal de notificación</strong>: solo se ven en la web.
                  </>
                )}
              </p>
              {canales.length > 0 ? (
                <EstadoCanales
                  estados={motorAlertas().estadoCanales()}
                  ahora_s={ahoraSegundos()}
                  envia={process.env.SETOPS_RECOLECTOR !== "no" && recolector().esLider()}
                />
              ) : null}
              <EstadoDelLatido estado={latido()?.estado() ?? null} ahora_s={ahoraSegundos()} />
              <PruebaAlertas hayCanales={canales.length > 0} />
            </div>
            <FormularioResumenTareas hora={leerHoraResumen()} hayCanales={canales.length > 0} />
            <p className="meta" id="informe" data-informe-semanal={informeActivado() ? "si" : "no"}>
              <Link href="/informes">Informe semanal</Link> de cada estación (tiempo en consigna, medias, horas de cada
              actuador con el agua y la energía estimadas, alertas, reinicios y el cultivo):{" "}
              {!informeActivado()
                ? "su envío de cada lunes está apagado."
                : canales.length > 0
                  ? `sale cada lunes a las 08:00 por ${canales.join(", ")}.`
                  : "con un canal de notificación, sale también cada lunes a las 08:00."}
            </p>
          </Seccion>,
        )}

        {grupo(
          "consumo",
          <Seccion id="consumo" data-seccion-sistema="consumo" titulo={titulo("consumo")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              La actividad de cada estación (en su histórico, en el explorador de gráficas y en el informe semanal) estima
              la energía y el agua que gastan sus salidas con la potencia y el caudal puestos en «Placa y composición» de
              cada <Link href="/estaciones">estación</Link>. Con el precio del kWh, también el coste.
            </p>}>
            <FormularioPrecioKwh precio={leerPrecioKwh()} />
          </Seccion>,
        )}

        {grupo(
          "etiquetas",
          <Seccion id="etiquetas" data-seccion-sistema="etiquetas" titulo={titulo("etiquetas")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Cada cultivo y cada caja tiene una etiqueta imprimible con un QR que abre su página (
              <Link href="/cultivos/etiquetas">hoja de etiquetas</Link>). El QR se genera en la propia web, sin servicios de
              fuera, y lleva esta dirección:
            </p>}>
            <FormularioDireccionQr guardada={leerDireccionQr()} actual={origen} />
          </Seccion>,
        )}

        {grupo(
          "calendario",
          <Seccion id="calendario" data-seccion-sistema="calendario" titulo={titulo("calendario")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Lo del <Link href="/calendario">calendario</Link> (cambios de fase, tareas, cosechas, mantenimientos e inicio
              y cierre de cultivos) se puede ver en el calendario del móvil o del ordenador suscribiéndose a su dirección
              iCal, que se actualiza sola.
            </p>}>
            {tokenApi === null ? (
              <p data-calendario-ics="sin-token">
                <strong>Sin dirección</strong>: para suscribirse hace falta el token de la API, que se define al desplegar.
              </p>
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
            {tokenApi !== null ? (
              <p className="meta">
                La dirección lleva el token: quien la tenga puede leer la API. Añade <code>&amp;tipo=tarea</code>,{" "}
                <code>&amp;caja=</code> o <code>&amp;cultivo=</code> para suscribirte solo a una parte, con los mismos
                filtros que la página.
              </p>
            ) : null}
          </Seccion>,
        )}

        {grupo(
          "copia",
          <Seccion
            id="copia"
            data-seccion-sistema="copia"
            titulo={titulo("copia")}
            ayuda={
              <p className="ayuda-seccion" data-ayuda-seccion>
                La copia lleva las estaciones, el histórico y los perfiles en un archivo SQLite. Se hace en caliente: la
                web sigue guardando lecturas mientras tanto.
              </p>
            }
          >
            <p data-copias={copias.configuradas ? (copias.ok === false ? "fallo" : "ok") : "sin-configurar"}>
              {!copias.configuradas ? (
                <>
                  Copias automáticas: <strong>sin configurar</strong> (se definen al desplegar).
                </>
              ) : copias.ultima !== null ? (
                <>
                  Última copia automática: <strong>{fechaHoraFormulario(copias.ultima, zonaHoraria()).replace("T", " ")}</strong>{" "}
                  (hace {haceDesdeAhora(copias.ultima)}).
                </>
              ) : (
                "Copias automáticas: todavía no se ha hecho ninguna."
              )}
            </p>
            {copias.error ? (
              <p className="error" role="alert">
                La última copia automática falló
                {copias.fallandoDesde !== null ? ` (falla desde hace ${haceDesdeAhora(copias.fallandoDesde)})` : ""}: {copias.error}
              </p>
            ) : null}
            {enCarpeta !== null && enCarpeta.length > 0 ? (
              <Tabla<CopiaEnDisco>
                titulo="Copias automáticas guardadas"
                estrecho="fichas"
                clave={(c) => c.nombre}
                fila={(c) => ({ "data-copia": c.nombre })}
                columnas={[
                  {
                    id: "fecha",
                    titulo: "Fecha",
                    celda: (c) => fechaHoraFormulario(Math.floor(c.mtime_s), zonaHoraria()).replace("T", " "),
                    cabeceraDeFila: true,
                  },
                  { id: "tamano", titulo: "Tamaño", celda: (c) => textoBytes(c.tamano) },
                  {
                    id: "descargar",
                    titulo: "Archivo",
                    celda: (c) => (
                      <a href={conRutaBase(`/api/copia/${c.nombre}`)} download data-descargar-copia>
                        {c.nombre}
                      </a>
                    ),
                  },
                ]}
                pagina={{ filas: enCarpeta, total: enCarpeta.length, sinFiltrar: enCarpeta.length, pagina: 1, paginas: 1, porPagina: 0 }}
              />
            ) : null}
            <p className="meta">
              <a href={conRutaBase("/api/copia")} className="enlace-panel" download>
                Descargar una copia de la base de datos
              </a>
            </p>
            <p className="meta" data-retencion>
              {retencion === null
                ? "Las lecturas de cada minuto se guardan sin límite"
                : `Las lecturas de cada minuto se guardan ${retencion} ${retencion === 1 ? "día" : "días"}`}
              ; los resúmenes por hora, que usan los rangos de 90 días y 1 año, se guardan siempre.
            </p>
            {disco.ultima ? (
              <p className="meta" data-disco={disco.lento ? "lento" : "bien"}>
                Guardar en el disco tardó <strong>{textoTiempoDisco(disco.ultima.ms)}</strong> la última vez que se midió (hace{" "}
                {haceCuanto(Math.floor(disco.ultima.en / 1000), ahora_ms)}).
              </p>
            ) : null}
            {disco.peor_ms !== null ? (
              <Aviso tono="aviso" titulo="El disco va muy lento" data-disco-lento>
                <p>
                  En la última hora, guardar ha llegado a tardar <strong>{textoTiempoDisco(disco.peor_ms)}</strong>; lo normal son
                  décimas de segundo. Lo que guardes puede tardar en responder, pero las cajas siguen regulando solas.
                </p>
                <p>
                  Suele ser una tarjeta SD gastada, casi llena o que otro programa del equipo tiene ocupada. Descarga una copia de
                  la base de datos y, si se repite, cambia la tarjeta o pasa los datos a un disco SSD.
                </p>
              </Aviso>
            ) : null}
            {recomendada ? (
              <Aviso tono="aviso" titulo="La base de datos va a crecer mucho" data-recomendar-retencion={recomendada.dias}>
                <p>
                  Ahora ocupa {textoBytes(tamanoDeLaBase())}. Con {estaciones} cajas y sin límite crece unos{" "}
                  <strong>{textoBytes(recomendada.porAnio)} al año</strong>, y cada copia, lo mismo.
                </p>
                <p>
                  Recomendado: <code>SETOPS_RETENCION_DIAS={recomendada.dias}</code> al desplegar, y las lecturas de cada minuto
                  se quedan en unos {textoBytes(recomendada.conRetencion)}. Los resúmenes por hora se conservan siempre. Mientras no
                  la pongas, la web no borra nada.
                </p>
              </Aviso>
            ) : null}
          </Seccion>,
        )}

        {grupo(
          "atajos",
          <Seccion id="atajos" data-seccion-sistema="atajos" titulo={titulo("atajos")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Teclas sueltas para ir a las secciones (<Tecla>G</Tecla> y luego <Tecla>C</Tecla>,
              Cultivos), buscar, anotar o apuntar una tarea; <Tecla>?</Tecla> enseña todos. No actúan
              mientras se escribe en un campo. Si molestan (por ejemplo, con un lector de pantalla o un programa de
              dictado), se apagan aquí, solo en este dispositivo. La lista está también en la{" "}
              <Link href="/referencia/ayuda#atajos">ayuda</Link>.
            </p>}>
            <form action={cambiarAtajos} className="conmutador-atajos" aria-label="Atajos de teclado">
              <GrupoBotones>
                <BotonConmutador name="atajos" value="si" aria-pressed={atajos} variante="secundario" tamano="pequeno" data-atajos-si>
                  Encendidos
                </BotonConmutador>
                <BotonConmutador name="atajos" value="no" aria-pressed={!atajos} variante="secundario" tamano="pequeno" data-atajos-no>
                  Apagados
                </BotonConmutador>
              </GrupoBotones>
            </form>
          </Seccion>,
        )}

        {grupo(
          "aplicacion",
          <Seccion id="aplicacion" data-seccion-sistema="aplicacion" titulo={titulo("aplicacion")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Instalada desde el navegador, la web se abre con su icono en su propia ventana, con accesos directos a{" "}
              {ACCESOS_DIRECTOS.map((a) => a.nombre).join(", ").replace(/, ([^,]*)$/, " y $1")} (mantén pulsado el icono). Sin
              conexión enseña una página que lo dice, nunca datos viejos. Se instala desde el menú del navegador (en Android,
              ⋮ → «Instalar aplicación»; en iPhone, Compartir → «Añadir a pantalla de inicio»), y solo si la web se abre por
              HTTPS o en <code>localhost</code>.
            </p>}>
            {instalable ? null : (
              <p className="meta" data-no-instalable>
                Esta web se abre por HTTP: el navegador no ofrecerá instalarla, solo añadir un acceso directo que se abre en el
                navegador.
              </p>
            )}
            <p>Al tocar el icono, en este dispositivo, se abre:</p>
            <form action={cambiarAlAbrir} className="conmutador-al-abrir" aria-label="Qué abre el icono de la aplicación">
              <GrupoBotones>
                {OPCIONES_AL_ABRIR.map((o) => (
                  <BotonConmutador
                    key={o.valor}
                    name="al_abrir"
                    value={o.valor}
                    aria-pressed={alAbrir === o.valor}
                    variante="secundario"
                    tamano="pequeno"
                    data-al-abrir={o.valor}
                  >
                    {o.texto}
                  </BotonConmutador>
                ))}
              </GrupoBotones>
            </form>
          </Seccion>,
        )}

        {grupo(
          "acceso",
          <Seccion id="acceso" data-seccion-sistema="acceso" titulo={titulo("acceso")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              La contraseña y el token de la API se definen al desplegar la web y se aplican al reiniciarla (web/README.md,
              «Contraseña de acceso»). Sin TLS la contraseña viaja en claro: úsala solo en una red privada.
            </p>}>
            <p data-clave={claveConfigurada() ? "definida" : "sin-definir"}>
              {claveConfigurada() ? (
                <>
                  La web <strong>pide contraseña</strong>: sin ella solo se ve la pantalla de entrada.
                </>
              ) : (
                <>
                  La web <strong>no pide contraseña</strong>: cualquiera que llegue a su dirección entra y puede cambiar
                  consignas.
                </>
              )}
            </p>
            <p className="meta" data-token-api={tokenApi === null ? "sin-definir" : "definido"}>
              {tokenApi === null ? (
                "La API de lectura no tiene token: Home Assistant, Prometheus y el calendario en iCal no pueden leerla."
              ) : (
                <>
                  La API de lectura tiene token; lo que se puede hacer con ella, en{" "}
                  <Link href="/sistema/integraciones">Integraciones</Link>.
                </>
              )}
            </p>
          </Seccion>,
        )}

        {grupo(
          "restablecer",
          <Seccion id="restablecer" data-seccion-sistema="restablecer" titulo={titulo("restablecer")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Borra los datos de la instalación para empezar de nuevo, por ejemplo al acabar las pruebas. Eliges qué: solo el
              histórico, también los cultivos, o hasta la conexión con las cajas.
            </p>}>
            <BotonEnlace href="/sistema/restablecer" variante="secundario">
              Elegir qué borrar
            </BotonEnlace>
          </Seccion>,
        )}

        {grupo(
          "despliegue",
          <Seccion id="despliegue" data-seccion-sistema="despliegue" titulo={titulo("despliegue")} ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
              Lo que no se cambia desde aquí sino con variables de entorno al desplegar la web (el <code>.env</code> de la
              instalación o el entorno del servicio), y que se aplica al reiniciarla. Cada una está explicada en
              web/README.md. De lo secreto solo se dice si está definido.
            </p>}>
            <Plegable
              forma="titulo"
              resumen={`Las ${variables.length} variables (${definidas === 1 ? "1 definida" : `${definidas} definidas`})`}
              data-variables-despliegue
            >
              <Tabla<FilaVariable>
                titulo="Variables de entorno de la web"
                estrecho="fichas"
                clave={(v) => v.nombre}
                fila={(v) => ({ "data-variable": v.nombre })}
                columnas={[
                  { id: "nombre", titulo: "Variable", celda: (v) => <code>{v.nombre}</code>, cabeceraDeFila: true },
                  { id: "para", titulo: "Para qué", celda: (v) => v.para },
                  { id: "ahora", titulo: "Ahora", celda: (v) => (v.secreto || v.ahora.startsWith("Sin definir") ? v.ahora : <code>{v.ahora}</code>) },
                ]}
                pagina={{ filas: variables, total: variables.length, sinFiltrar: variables.length, pagina: 1, paginas: 1, porPagina: 0 }}
              />
            </Plegable>
          </Seccion>,
        )}
      </ConIndice>
    </>
  );
}
