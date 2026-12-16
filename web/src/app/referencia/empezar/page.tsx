import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/app/componentes/enlace";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import { Seccion } from "@/app/componentes/compartidos";
import { CopiarOrdenes } from "@/app/componentes/copiar-ordenes";
import { Chip } from "@/app/componentes/chip";
import { Dato, ListaDatos } from "@/app/componentes/lista-datos";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { URL_RELEASES, URL_REPOSITORIO } from "@/lib/demo";
import {
  OPCIONES_EMPEZAR,
  ORDENES_INSTALAR,
  PASOS_EMPEZAR,
  URL_DOCS_HOME_ASSISTANT,
  URL_HA_ANADIR_REPOSITORIO,
  URL_INSTALADOR_FIRMWARE,
  URL_PORTAL_PLACA,
  type IdOpcionEmpezar,
  type IdPasoEmpezar,
} from "@/lib/empezar";
import { URL_PROBLEMAS } from "@/lib/glosario";
import { SUBSECCIONES_REFERENCIA, tituloSubseccion, TITULO_REFERENCIA } from "@/lib/secciones-web";
import { cargarVista } from "@/lib/vista-activa";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "empezar") };

const titulo = (id: IdPasoEmpezar) => {
  const i = PASOS_EMPEZAR.findIndex((p) => p.id === id);
  return `${i + 1}. ${PASOS_EMPEZAR[i].titulo}`;
};

/** Cómo se hace cada opción: lo que va bajo «Qué necesitas» y «Qué consigues». */
const COMO: Record<IdOpcionEmpezar, ReactNode> = {
  docker: (
    <>
      <p>
        Baja el instalador, léelo y ejecútalo en ese equipo. Pregunta lo justo (dónde escucha la web, la zona horaria,
        una contraseña, el actualizador y si quieres las cajas en Home Assistant), la deja en marcha y te dice su
        dirección.
      </p>
      <CopiarOrdenes etiqueta="Órdenes para instalar" ordenes={ORDENES_INSTALAR} />
      <p className="meta">
        A mano: cada versión publicada trae su <code>docker-compose.yml</code> y su <code>.env.ejemplo</code>, con cada
        ajuste explicado, en las <a href={URL_RELEASES}>versiones del repositorio</a>.
      </p>
    </>
  ),
  "home-assistant": (
    <>
      <p>
        <a href={URL_HA_ANADIR_REPOSITORIO} rel="noreferrer" data-ha-repositorio>
          Añadir el repositorio de setops a tu Home Assistant
        </a>{" "}
        (abre tu Home Assistant con todo puesto). O a mano: <strong>Ajustes › Apps › Instalar app</strong>, menú{" "}
        <strong>⋮ › Repositorios</strong>, y añade <code>{URL_REPOSITORIO}</code>.
      </p>
      <p>
        Después busca <strong>setops</strong> en la tienda, <strong>Instalar</strong>, <strong>Iniciar</strong> y
        actívale <strong>Mostrar en la barra lateral</strong>.
      </p>
      <p className="meta">
        Las opciones de la app, en su <a href={URL_DOCS_HOME_ASSISTANT}>documentación</a> (la misma de su pestaña
        «Documentación»).
      </p>
    </>
  ),
  "solo-caja": (
    <>
      <p>
        Para ajustarla todavía hace falta la web: la composición de la placa, la calibración del CO₂, las consignas y
        las actualizaciones del firmware. Una versión futura del firmware traerá esas pantallas en la propia placa,
        para usar la caja sin ningún otro equipo. Aún no tiene fecha.
      </p>
    </>
  ),
};

/**
 * «Cómo empezar» (`/referencia/empezar`; `/empezar` redirige aquí): el recorrido entero de quien
 * llega a setops, en tres pasos. La caja (montarla, el firmware y la WiFi, con la guía de
 * construcción para el detalle), dónde se ven y se manejan las cajas (Docker, Home Assistant o,
 * más adelante, solo la caja) y lo de después de instalar. La portada de la demo lo cuenta en
 * corto con los mismos textos (src/lib/empezar.ts). Estilos en estilos/paginas/empezar.css.
 */
export default async function Empezar() {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  return (
    <>
      <CabeceraSeccion titulo={TITULO_REFERENCIA} pestanas={SUBSECCIONES_REFERENCIA} actual="empezar" etiqueta="Subsecciones de Referencia" />
      <div className="empezar" data-empezar>
        <Seccion id="intro" titulo="Cómo empezar" tituloSoloLector className="empezar-texto">
          <p>
            Para usar setops hacen falta dos cosas: al menos una caja con su placa y su firmware, y un sitio de tu red en el
            que corra la web para verla y ajustarla. Sin cuenta ni nube: todo se queda en tu casa.
          </p>
          <nav aria-label="Pasos para empezar">
            <ol className="empezar-indice">
              {PASOS_EMPEZAR.map((p) => (
                <li key={p.id}>
                  <a href={`#${p.id}`}>{p.titulo}</a>
                </li>
              ))}
            </ol>
          </nav>
        </Seccion>

        <Seccion id="caja" titulo={titulo("caja")} className="empezar-texto" data-paso-empezar="caja">
          <ol className="empezar-pasos">
            <li>
              <strong>Móntala.</strong> La <Link href="/referencia/construir">guía de construcción</Link> lleva de una
              caja de almacenaje vacía a la caja cableada, con la lista del material. Si tus piezas son otras, el{" "}
              <Link href="/referencia/cableado">configurador de cableado</Link> saca su lista y su esquema.
            </li>
            <li>
              <strong>Graba el firmware.</strong> Con la placa enchufada por USB a un ordenador, en Chrome o Edge, el{" "}
              <a href={URL_INSTALADOR_FIRMWARE} data-instalador-firmware>
                instalador desde el navegador
              </a>{" "}
              escribe la última versión sin instalar nada. A mano, con esptool o el flasheador de Espressif: paso 8 de la
              guía, <Link href="/referencia/construir#flashear-el-firmware">Flashear el firmware</Link>.
            </li>
            <li>
              <strong>Ponle la WiFi.</strong> Sin WiFi, la placa abre su propia red, <code>setops-</code> y cuatro letras
              (por ejemplo <code>setops-b2c3</code>). Conéctate con el móvil y, si no se abre sola la página, ve a{" "}
              <code>{URL_PORTAL_PLACA}</code>. Pon la WiFi de casa, el <strong>nombre</strong> de la estación (
              <code>caja1</code>, <code>caja2</code>…) y una <strong>contraseña de actualización</strong>: guárdala, la
              piden la prueba de salidas, los cambios de composición y las actualizaciones. Lo demás del portal, en el
              paso 9 de la guía, <Link href="/referencia/construir#puesta-en-marcha">Puesta en marcha</Link>.
            </li>
          </ol>
          <p className="meta">
            Desde aquí la caja se regula sola, con la web apagada o encendida: el control vive en su placa.
          </p>
        </Seccion>

        <Seccion id="donde" titulo={titulo("donde")} data-paso-empezar="donde">
          <p className="empezar-texto">
            La web de setops sigue tus cajas por la WiFi: el clima en vivo, el histórico, los cultivos, las consignas y las
            alertas. Corre en un equipo de tu red, en uno de estos sitios:
          </p>
          <ul className="empezar-opciones">
            {OPCIONES_EMPEZAR.map((o) => (
              <Tarjeta
                key={o.id}
                como="li"
                nivel={3}
                id={o.id}
                titulo={o.titulo}
                junto={o.proximamente ? <Chip tono="info">Próximamente</Chip> : undefined}
                data-opcion-empezar={o.id}
                {...(o.proximamente ? { "data-proximamente": "" } : {})}
              >
                <ListaDatos className="empezar-datos">
                  <Dato termino="Qué necesitas">{o.necesitas}</Dato>
                  <Dato termino={o.proximamente ? "Qué tienes hoy" : "Qué consigues"}>{o.consigues}</Dato>
                </ListaDatos>
                {COMO[o.id]}
              </Tarjeta>
            ))}
          </ul>
          <p className="empezar-texto" data-docker-y-home-assistant>
            <strong>Docker y Home Assistant no se excluyen.</strong> Si tu Home Assistant es Container o Core (no tienen
            apps) o está en otro equipo, instala la web con Docker y di que sí cuando el instalador pregunte por Home
            Assistant: con la dirección de tu broker MQTT (el de Mosquitto), las cajas y sus cultivos salen igual como
            entidades. Se comprueba en <Link href="/sistema/integraciones">Sistema › Integraciones</Link>.
          </p>
        </Seccion>

        <Seccion id="despues" titulo={titulo("despues")} className="empezar-texto" data-paso-empezar="despues">
          <ol className="empezar-pasos">
            <li>
              <strong>Da de alta la estación.</strong> En Home Assistant, o con la web fuera de Docker, aparece sola si
              está en la misma red: se anuncia por mDNS. Con Docker ese anuncio no llega dentro del contenedor: dala de
              alta en <Link href="/sistema#estaciones">Sistema › Estaciones</Link> con su IP (la que le da tu router) o con{" "}
              <code>setops-caja1.local</code> si tu red resuelve esos nombres.
            </li>
            <li>
              <strong>Sigue los primeros pasos del panel.</strong> El panel de inicio enseña la lista mientras quede algo
              por hacer: comprobar los sensores, calibrar el CO₂, empezar un cultivo, los avisos, las copias de seguridad y
              la contraseña.
            </li>
            <li>
              <strong>Acaba la puesta en marcha.</strong> En la estación: declara su composición, prueba las salidas una a
              una, pon la altitud, calibra el CO₂ al aire libre y déjala 48 horas sin cultivo para ver que se queda en su
              consigna. Paso a paso, en la{" "}
              <Link href="/referencia/construir#puesta-en-marcha">puesta en marcha de la guía</Link>.
            </li>
          </ol>
          <p>
            <strong>¿Otra caja?</strong> Repite el paso 1: la misma web la verá en cuanto esté en la red.
          </p>
          <p className="meta">
            Si algo no va, la <a href={URL_PROBLEMAS}>guía de problemas</a> recoge los fallos conocidos con su causa y qué
            hacer, y la <Link href="/referencia/ayuda">ayuda</Link> explica cada término de la web.
          </p>
        </Seccion>
      </div>
    </>
  );
}
