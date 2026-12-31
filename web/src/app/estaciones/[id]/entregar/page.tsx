import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { notFound } from "next/navigation";
import { cacheAjustes } from "@/lib/ajustes-en-cache";
import { CAPACIDADES, type Consignas, type EstadoEstacion, type InfoEstacion, type TramoPlaca } from "@/lib/api-estacion/tipos";
import { deTramo, idDeExtra } from "@/lib/tramos";
import {
  claveRevisada,
  comprobarEntrega,
  enlaceGuiaTraspaso,
  lineasAjustes,
  lineasComposicion,
  lineasConsignas,
  ultimaPasadaFirmware,
  ultimaPublicada,
  type EstadoPaso,
  type FaseFirmware,
  type LineaFicha,
  type PasoEntrega,
} from "@/lib/entrega";
import { nombresSensoresDelBus } from "@/lib/equipo";
import { FORMA_NIVEL } from "@/lib/estado-general";
import { buscarEstacion, clienteDe, type Estacion } from "@/lib/estaciones";
import { firmwareDisponible } from "@/lib/firmware-disponible";
import { firmwareFallido } from "@/lib/firmware-fallido";
import { TIMEOUT_PETICION_MS } from "@/lib/recolector";
import { conRutaBase } from "@/lib/ruta-base";
import { pestanasEstacion, rutaSeccion } from "@/lib/secciones-estacion";
import { leerVersionDisponible, repositorio } from "@/lib/version-disponible";
import { enlaceCon } from "@/lib/vista";
import { cargarVista } from "@/lib/vista-activa";
import { Aviso } from "@/app/componentes/aviso";
import { BotonEnlace } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { Explicacion, Seccion } from "@/app/componentes/compartidos";
import { EtiquetaEstado } from "@/app/componentes/etiqueta-estado";
import { ListaDatos, Dato } from "@/app/componentes/lista-datos";
import type { TonoChip } from "@/app/componentes/tono";
import { BotonImprimirInforme } from "../../../componentes/boton-imprimir-informe";
import { CabeceraSeccion } from "../../../componentes/cabecera-seccion";
import { marcarClave, pasadaFirmware, reactivarServicio, volverAAutomatico } from "./acciones";
import { BotonPaso } from "./boton-paso";

export const dynamic = "force-dynamic";

type Parametros = { params: Promise<{ id: string }> };

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

/** Título de la pestaña: «Entregar · caja1 · Estaciones · setops». */
export async function generateMetadata({ params }: Parametros): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `Entregar · ${estacion.nombre} · Estaciones` : "Estación no encontrada" };
}

/** Lo que dice la placa ahora, preguntado de una en una (la placa atiende las peticiones así). */
interface LecturaPlaca {
  info: InfoEstacion | null;
  estado: EstadoEstacion | null;
  /** En su dirección contesta otra placa (otra MAC). */
  otra: string | null;
  consignas: Consignas | null;
  consignasNoche: Consignas | null;
  /** Los tramos de más del ciclo de la placa (capacidad `tramos`), si tiene alguno. */
  tramos: TramoPlaca[];
}

async function leerPlaca(estacion: Estacion): Promise<LecturaPlaca> {
  const cliente = clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS });
  const lectura: LecturaPlaca = { info: null, estado: null, otra: null, consignas: null, consignasNoche: null, tramos: [] };
  try {
    const info = await cliente.info();
    if (info.mac !== estacion.mac) {
      lectura.otra = `«${info.nombre}», ${info.mac}`;
      return lectura;
    }
    lectura.info = info;
  } catch {
    return lectura;
  }
  lectura.estado = await cliente.estado().catch(() => null);
  lectura.consignas = await cliente.consignasDeDia().catch(() => null);
  if (lectura.estado?.ciclo?.activo) {
    const ciclo = await cliente
      .funciones()
      .then((f) => f.ciclo ?? null)
      .catch(() => null);
    lectura.consignasNoche = ciclo?.noche ?? null;
    lectura.tramos = ciclo?.tramos ?? [];
  }
  return lectura;
}

const ASPECTO: Record<EstadoPaso, { tono: TonoChip; forma: string; texto: string }> = {
  hecho: { tono: "exito", forma: FORMA_NIVEL.bien, texto: "Hecho" },
  falta: { tono: "aviso", forma: FORMA_NIVEL.aviso, texto: "Falta" },
  esperando: { tono: "info", forma: FORMA_NIVEL["sin-datos"], texto: "Esperando" },
  no_se_sabe: { tono: "neutro", forma: FORMA_NIVEL["sin-datos"], texto: "No se sabe" },
};

function Paso({ paso, children }: { paso: PasoEntrega; children?: ReactNode }) {
  const aspecto = ASPECTO[paso.estado];
  return (
    <li id={`paso-${paso.id}`} className="paso-entrega" data-paso={paso.id} data-estado={paso.estado}>
      <div className="paso-entrega-cabeza">
        <h3>{paso.titulo}</h3>
        <EtiquetaEstado tono={aspecto.tono} forma={aspecto.forma}>
          {aspecto.texto}
        </EtiquetaEstado>
      </div>
      <p data-detalle>{paso.detalle}</p>
      {children}
    </li>
  );
}

/** La contraseña de actualización, si la web no la tiene guardada: viaja a la placa y no se guarda. */
function CampoClave({ estacion, para }: { estacion: Estacion; para: string }) {
  if (estacion.tiene_clave_ota) return null;
  return (
    <Campo etiqueta="Contraseña de actualización de la estación" ayuda={`La pide la placa para ${para}. No se guarda.`}>
      <input id={`clave-${para.replace(/\W+/g, "-")}`} name="clave" type="password" minLength={8} maxLength={64} autoComplete="off" />
    </Campo>
  );
}

function AccionFirmware({ estacion, fase }: { estacion: Estacion; fase: FaseFirmware }) {
  const porQue = (
    <p className="meta" data-por-que>
      El ESP32 guarda dos particiones de aplicación y la que no está en marcha conserva el firmware anterior: un binario
      compilado con tu <code>secrets.h</code> lleva tu contraseña dentro. Con dos pasadas del publicado no queda ninguno.
    </p>
  );
  if (fase.fase !== "actualizar" && fase.fase !== "segunda") return fase.fase === "hecho" ? null : porQue;
  const segunda = fase.fase === "segunda";
  if (fase.sinOta) {
    return (
      <>
        {porQue}
        <p className="meta" data-sin-ota>
          No se puede actualizar por WiFi: {fase.sinOta}.
        </p>
      </>
    );
  }
  if (!fase.enLaWeb) {
    return (
      <>
        {porQue}
        <p className="meta" data-sin-binario>
          La web no tiene el firmware {fase.publicada} para mandarlo: descárgalo en{" "}
          <Link href="/sistema#version">Sistema › Versión</Link> y vuelve aquí.
        </p>
      </>
    );
  }
  const fallo = segunda ? null : firmwareFallido(estacion.id, fase.publicada);
  return (
    <>
      {porQue}
      {fallo ? (
        <p data-firmware-fallido={fallo.version}>El firmware {fallo.version} ya falló en esta caja: espera a la siguiente versión.</p>
      ) : null}
      <form action={pasadaFirmware} className="formulario-paso" data-formulario={segunda ? "reinstalar" : "actualizar"}>
        <input type="hidden" name="estacion_id" value={estacion.id} />
        <input type="hidden" name="orden" value={segunda ? "reinstalar" : "actualizar"} />
        <CampoClave estacion={estacion} para={segunda ? "la segunda pasada" : "actualizar"} />
        <p className="meta">
          Mientras se actualiza la caja no regula; tarda un par de minutos y vuelve sola. No la desenchufes.
        </p>
        <BotonPaso variante={fallo ? "secundario" : "primario"} data-accion-firmware={segunda ? "reinstalar" : "actualizar"}>
          {fallo ? "Intentarlo otra vez" : segunda ? `Segunda pasada: volver a instalar el ${fase.publicada}` : `Actualizar al ${fase.publicada} (primera pasada)`}
        </BotonPaso>
      </form>
    </>
  );
}

function Ficha({ termino, lineas, vacio, ...data }: { termino: string; lineas: LineaFicha[] | null; vacio: string } & Record<`data-${string}`, string>) {
  return (
    <div className="ficha-entrega-bloque" {...data}>
      <h3>{termino}</h3>
      {lineas && lineas.length > 0 ? (
        <ListaDatos forma="columnas">
          {lineas.map((l) => (
            <Dato key={l.termino} termino={l.termino}>
              {l.valor}
            </Dato>
          ))}
        </ListaDatos>
      ) : (
        <p className="meta">{vacio}</p>
      )}
    </div>
  );
}

/**
 * Preparar una estación para entregarla a otra persona: el repaso de docs/traspaso.md («Quien
 * entrega») comprobado en vivo contra la placa, con el botón que arregla cada cosa cuando se
 * puede, la ficha de entrega para imprimir y, al final, exportar y quitarla. Es una página
 * aparte (como `/quitar`) para que funcione sin JavaScript: cada arreglo es un formulario.
 */
export default async function EntregarEstacion({ params }: Parametros) {
  await cargarVista();
  const estacion = estacionPedida((await params).id);
  if (!estacion) notFound();

  const placa = await leerPlaca(estacion);
  const disponible = firmwareDisponible();
  const publicada = ultimaPublicada(leerVersionDisponible().firmware?.version, disponible?.version);
  const comprobacion = comprobarEntrega({
    info: placa.info,
    estado: placa.estado,
    sensoresDelBus: nombresSensoresDelBus(estacion.id),
    publicada,
    enLaWeb: disponible?.version ?? null,
    ultimaPasada: ultimaPasadaFirmware(estacion.id),
    claveRevisada: claveRevisada(estacion.id),
  });
  const instalacion = placa.info ? await cacheAjustes().obtener(estacion) : null;
  const paso = Object.fromEntries(comprobacion.pasos.map((p) => [p.id, p])) as Record<PasoEntrega["id"], PasoEntrega>;
  // Fuera de esta web (GitHub): sin la ruta base.
  const URL_GUIA = enlaceGuiaTraspaso(repositorio());
  const nombreRed = placa.info?.nombre ?? estacion.nombre_red;
  const volverA = enlaceCon(rutaSeccion(estacion.id, "entregar"), {}, "entregar");
  const quitar = `/estaciones/${estacion.id}/quitar`;

  return (
    <>
      {/* Sin migas: la cabecera de la estación, con «Configuración» (de donde se llega) marcada, lleva de vuelta. */}
      <CabeceraSeccion
        titulo={`Preparar «${estacion.nombre}» para entregar`}
        pestanas={pestanasEstacion(estacion.id)}
        actual="configuracion"
        etiqueta="Subsecciones de la estación"
      />

      {/* Lo que hay que hacer, a un lado; la ficha que se entrega y el final, al otro (paginas/entregar.css). */}
      <div className="reparto-entrega">
        <div className="columna-entrega">
          <Seccion
            id="comprobaciones"
            clave={false}
            titulo="Lo que hay que dejar hecho"
            tituloSoloLector
            className="panel"
            data-estacion={estacion.nombre}
            data-lista={comprobacion.lista ? "si" : "no"}
          >
            <p>
              Lo que hay que dejar hecho antes de dar la caja a otra persona, comprobado ahora mismo en la placa. La placa
              guarda en su memoria la composición, los ajustes, las consignas, el nombre y la WiFi: viajan con ella. El
              histórico, los cultivos, las alertas y los mantenimientos se quedan en esta web. Todo, en la{" "}
              <a href={URL_GUIA}>guía de traspaso</a>.
            </p>
            {placa.otra ? (
              <Aviso tono="peligro" como="p" data-otra-estacion>
                En {estacion.direccion} contesta otra estación ({placa.otra}): no se puede comprobar nada.
              </Aviso>
            ) : !placa.info ? (
              <Aviso tono="aviso" como="p" data-sin-respuesta>
                La placa no contesta en {estacion.direccion}: enchúfala a la red y vuelve a cargar la página.
              </Aviso>
            ) : comprobacion.lista ? (
              <Aviso tono="exito" como="p" data-todo-hecho>
                Todo hecho: imprime la ficha, exporta lo que quieras conservar y quítala de la web.
              </Aviso>
            ) : null}

            <ol className="pasos-entrega">
              <Paso paso={paso.firmware}>
                <AccionFirmware estacion={estacion} fase={comprobacion.firmware} />
              </Paso>

              <Paso paso={paso.servicio}>
                {comprobacion.fuera ? (
                  <form action={reactivarServicio} className="formulario-paso">
                    <input type="hidden" name="estacion_id" value={estacion.id} />
                    <BotonPaso data-accion="reactivar">Reactivar la caja</BotonPaso>
                  </form>
                ) : null}
              </Paso>

              <Paso paso={paso.automatico}>
                {comprobacion.enManual.length > 0 ? (
                  <form action={volverAAutomatico} className="formulario-paso">
                    <input type="hidden" name="estacion_id" value={estacion.id} />
                    <CampoClave estacion={estacion} para="cambiar el modo manual" />
                    <BotonPaso data-accion="auto">Devolver todas a automático</BotonPaso>
                  </form>
                ) : null}
              </Paso>

              <Paso paso={paso.sensores}>
                {comprobacion.fallos.length > 0 ? (
                  <p className="meta">
                    Revisa el cableado en <Link href={`/estaciones/${estacion.id}/composicion#sensores`}>Placa y composición</Link>.
                    Si una sonda lee con un desfase conocido, apúntalo en la ficha para quien la recibe.
                  </p>
                ) : null}
              </Paso>

              <Paso paso={paso.clave}>
                {placa.info?.capacidades.includes(CAPACIDADES.cambiar_clave) ? (
                  <p className="meta" data-clave-desde-la-web>
                    Se cambia o se quita sin tocar la placa en{" "}
                    <Link href={enlaceCon(rutaSeccion(estacion.id, "clave"), {}, "clave")}>Configuración › Contraseña de la caja</Link>.
                  </p>
                ) : null}
                <Explicacion resumen="Cómo cambiarla o quitarla en el portal">
                  <p>
                    La web no la puede leer: se cambia con la actual, aquí o en el portal de la placa. Pulsa el botón <strong>BOOT</strong> 3
                    segundos, conéctate a la red <code>setops-{nombreRed}</code> y abre <code>http://192.168.4.1/</code>.
                    Escribe la actual y una nueva para quien la recibe, o marca «Quitar la contraseña y desactivar la
                    actualización por WiFi». No entregues la de tu instalación: es la de tus otras cajas.
                  </p>
                </Explicacion>
                <form action={marcarClave} className="formulario-paso">
                  <input type="hidden" name="estacion_id" value={estacion.id} />
                  <input type="hidden" name="revisada" value={paso.clave.estado === "hecho" ? "no" : "si"} />
                  <BotonPaso variante="secundario" data-accion="clave">
                    {paso.clave.estado === "hecho" ? "Desmarcar" : "Ya la he cambiado o quitado"}
                  </BotonPaso>
                </form>
              </Paso>
            </ol>
          </Seccion>

        </div>

        <div className="columna-entrega">
          <Seccion id="ficha" clave={false} titulo="Ficha de entrega" className="panel">
            <p>
              Para dársela a quien la recibe, con la caja. Al imprimir sale solo la ficha. Sin JavaScript, imprime desde el
              menú del navegador.
            </p>
            <p>
              <BotonImprimirInforme />
            </p>
          </Seccion>

          <article className="ficha-entrega hoja-impresion" data-ficha-entrega>
            <header>
              <h2>Caja «{nombreRed}»</h2>
              <p className="meta">Ficha de entrega de una estación setops</p>
            </header>
            <ListaDatos forma="columnas" data-identidad>
              <Dato termino="Nombre de red">
                <code>setops-{nombreRed}.local</code>
              </Dato>
              <Dato termino="MAC">
                <code>{estacion.mac}</code>
              </Dato>
              <Dato termino="Firmware">{placa.info?.version ?? estacion.version_firmware ?? "desconocido"}</Dato>
              <Dato termino="Placa">{placa.info?.hardware ?? estacion.hardware ?? "desconocida"}</Dato>
              <Dato termino="Contraseña de actualización">
                {comprobacion.conClave === null ? "no se sabe" : comprobacion.conClave ? "tiene (te la dan aparte)" : "no tiene: pónsela en el portal"}
              </Dato>
            </ListaDatos>
            <Ficha
              termino="Composición"
              data-ficha="composicion"
              lineas={instalacion?.composicion ? lineasComposicion(instalacion.composicion, instalacion.ajustes) : null}
              vacio={placa.info ? "Esta placa no dice su composición (firmware sin la capacidad)." : "La placa no contesta."}
            />
            <Ficha
              termino="Ajustes de la instalación"
              data-ficha="ajustes"
              lineas={instalacion?.ajustes ? lineasAjustes(instalacion.ajustes) : null}
              vacio="La placa no contesta."
            />
            <Ficha
              termino={placa.consignasNoche ? "Consignas de día" : "Consignas"}
              data-ficha="consignas"
              lineas={placa.consignas ? lineasConsignas(placa.consignas) : null}
              vacio="La placa no contesta."
            />
            {placa.consignasNoche ? (
              <Ficha termino="Consignas de noche" data-ficha="consignas-noche" lineas={lineasConsignas(placa.consignasNoche)} vacio="" />
            ) : null}
            {placa.tramos.map((t) => (
              <Ficha
                key={t.desde_min}
                termino={`Consignas ${deTramo(idDeExtra(t.desde_min))}`}
                data-ficha={`consignas-${idDeExtra(t.desde_min)}`}
                lineas={lineasConsignas(t.consignas)}
                vacio=""
              />
            ))}
            <p className="meta">
              Qué hacer al recibirla (ponerle tu WiFi, darla de alta, tu contraseña): <a href={URL_GUIA}>{URL_GUIA}</a>
            </p>
          </article>

          <Seccion id="exportar-y-quitar" clave={false} titulo="Exportar y quitar" className="panel" data-final-entrega="">
            <p>
              El histórico se queda en esta web: descarga antes lo que quieras conservar. Después, quita la estación de la
              lista.
            </p>
            <p className="enlaces-tarjeta">
              <a href={conRutaBase(`/estaciones/${estacion.id}/exportar.csv`)} download data-exportar>
                CSV de 30 días
              </a>
            </p>
            <Aviso tono="aviso" como="p" data-aviso-mdns>
              Si la caja sigue enchufada en esta red, la app de Home Assistant la vuelve a encontrar por mDNS y la da de alta
              otra vez: quítala cuando ya esté desenchufada.
            </Aviso>
            <p className="fila">
              <BotonEnlace href={quitar} variante="peligro" data-quitar>
                Quitar esta estación…
              </BotonEnlace>
              <Link href={volverA} className="enlace-panel">
                Volver a la configuración
              </Link>
            </p>
          </Seccion>
        </div>
      </div>
    </>
  );
}
