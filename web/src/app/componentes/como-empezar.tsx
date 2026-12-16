// Las instrucciones de «Cómo empezar» que salen igual en dos sitios: la portada de la demo
// (componentes/promocion.tsx) y la página entera (/referencia/empezar). `PasosCaja`, los tres
// pasos de la caja (montarla, el firmware y la WiFi); `MetodosInstalacion`, las tres formas de
// ver y manejar las cajas (Docker, Home Assistant y, más adelante, solo la caja), cada una con
// qué necesitas, qué consigues y cómo se instala, y la nota de que Docker y Home Assistant no se
// excluyen. Los textos y las direcciones, de src/lib/empezar.ts.
//
// `nativo`: los enlaces a la web, `<a>` normales con la ruta base en vez del enlace de la web.
// Lo pide la portada, que se pinta sin la barra lateral: al salir de ella el layout tiene que
// volver a pintarse, y eso solo pasa con una carga completa.
//
// Sin hooks: se pinta en el servidor. Estilos en estilos/componentes/como-empezar.css; se
// enseña en el catálogo (/referencia/componentes/demo).

import type { ReactNode } from "react";
import { URL_RELEASES, URL_REPOSITORIO } from "@/lib/demo";
import {
  OPCIONES_EMPEZAR,
  ORDENES_INSTALAR,
  URL_DOCS_HOME_ASSISTANT,
  URL_HA_ANADIR_REPOSITORIO,
  URL_INSTALADOR_FIRMWARE,
  URL_PORTAL_PLACA,
  type IdOpcionEmpezar,
} from "@/lib/empezar";
import { conRutaBase } from "@/lib/ruta-base";
import { Chip } from "./chip";
import { CopiarOrdenes } from "./copiar-ordenes";
import Link from "./enlace";
import { Dato, ListaDatos } from "./lista-datos";
import { Tarjeta } from "./tarjeta";

/** Un enlace a una página de la web: el de la web o, con `nativo`, un `<a>` con la ruta base. */
function EnlaceWeb({ href, nativo, children }: { href: string; nativo: boolean; children: ReactNode }) {
  return nativo ? <a href={conRutaBase(href)}>{children}</a> : <Link href={href}>{children}</Link>;
}

/** Los tres pasos de la caja, de la caja vacía a la caja en la WiFi. */
export function PasosCaja({ nativo = false }: { nativo?: boolean }) {
  return (
    <ol className="pasos-caja" data-pasos-caja>
      <li>
        <strong>Móntala.</strong> La{" "}
        <EnlaceWeb href="/referencia/construir" nativo={nativo}>
          guía de construcción
        </EnlaceWeb>{" "}
        lleva de una caja de almacenaje vacía a la caja cableada, con la lista del material. Si tus piezas son otras, el{" "}
        <EnlaceWeb href="/referencia/cableado" nativo={nativo}>
          configurador de cableado
        </EnlaceWeb>{" "}
        saca su lista y su esquema.
      </li>
      <li>
        <strong>Graba el firmware.</strong> Con la placa enchufada por USB a un ordenador, en Chrome o Edge, el{" "}
        <a href={URL_INSTALADOR_FIRMWARE} data-instalador-firmware>
          instalador desde el navegador
        </a>{" "}
        escribe la última versión sin instalar nada. A mano, con esptool o el flasheador de Espressif: paso 8 de la guía,{" "}
        <EnlaceWeb href="/referencia/construir#flashear-el-firmware" nativo={nativo}>
          Flashear el firmware
        </EnlaceWeb>
        .
      </li>
      <li>
        <strong>Ponle la WiFi.</strong> Sin WiFi, la placa abre su propia red, <code>setops-</code> y cuatro letras (por
        ejemplo <code>setops-b2c3</code>). Conéctate con el móvil y, si no se abre sola la página, ve a{" "}
        <code>{URL_PORTAL_PLACA}</code>. Pon la WiFi de casa, el <strong>nombre</strong> de la estación (<code>caja1</code>,{" "}
        <code>caja2</code>…) y una <strong>contraseña de actualización</strong>: guárdala, la piden la prueba de salidas, los
        cambios de composición y las actualizaciones. Lo demás del portal, en el paso 9 de la guía,{" "}
        <EnlaceWeb href="/referencia/construir#puesta-en-marcha" nativo={nativo}>
          Puesta en marcha
        </EnlaceWeb>
        .
      </li>
    </ol>
  );
}

/** Cómo se hace cada forma: lo que va bajo «Qué necesitas» y «Qué consigues». */
const COMO: Record<IdOpcionEmpezar, ReactNode> = {
  docker: (
    <>
      <p>
        Baja el instalador, léelo y ejecútalo en ese equipo. Pregunta lo justo (dónde escucha la web, la zona horaria, una
        contraseña, el actualizador y si quieres las cajas en Home Assistant), la deja en marcha y te dice su dirección.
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
        Después busca <strong>setops</strong> en la tienda, <strong>Instalar</strong>, <strong>Iniciar</strong> y actívale{" "}
        <strong>Mostrar en la barra lateral</strong>.
      </p>
      <p className="meta">
        Las opciones de la app, en su <a href={URL_DOCS_HOME_ASSISTANT}>documentación</a> (la misma de su pestaña
        «Documentación»).
      </p>
    </>
  ),
  "solo-caja": (
    <p>
      Para ajustarla todavía hace falta la web: la composición de la placa, la calibración del CO₂, las consignas y las
      actualizaciones del firmware. Una versión futura del firmware traerá esas pantallas en la propia placa, para usar la
      caja sin ningún otro equipo. Aún no tiene fecha.
    </p>
  ),
};

/**
 * Las tres formas de tener las cajas a la vista, en tarjetas, y la nota de Docker con Home
 * Assistant. `nivel`: el de los títulos de las tarjetas (3 en la página; 4 en la portada, donde
 * van dentro de un paso con su `h3`).
 */
export function MetodosInstalacion({ nativo = false, nivel = 3 }: { nativo?: boolean; nivel?: 3 | 4 }) {
  return (
    <>
      <ul className="metodos-instalacion" data-metodos-instalacion>
        {OPCIONES_EMPEZAR.map((o) => (
          <Tarjeta
            key={o.id}
            como="li"
            nivel={nivel}
            id={o.id}
            titulo={o.titulo}
            junto={o.proximamente ? <Chip tono="info">Próximamente</Chip> : undefined}
            data-opcion-empezar={o.id}
            {...(o.proximamente ? { "data-proximamente": "" } : {})}
          >
            <ListaDatos className="metodos-instalacion-datos">
              <Dato termino="Qué necesitas">{o.necesitas}</Dato>
              <Dato termino={o.proximamente ? "Qué tienes hoy" : "Qué consigues"}>{o.consigues}</Dato>
            </ListaDatos>
            {COMO[o.id]}
          </Tarjeta>
        ))}
      </ul>
      <p className="metodos-instalacion-nota" data-docker-y-home-assistant>
        <strong>Docker y Home Assistant no se excluyen.</strong> Si tu Home Assistant es Container o Core (no tienen apps) o
        está en otro equipo, instala la web con Docker y di que sí cuando el instalador pregunte por Home Assistant: con la
        dirección de tu broker MQTT (el de Mosquitto), las cajas y sus cultivos salen igual como entidades. Se comprueba en{" "}
        <EnlaceWeb href="/sistema/integraciones" nativo={nativo}>
          Sistema › Integraciones
        </EnlaceWeb>
        .
      </p>
    </>
  );
}
