// «Cómo empezar»: el recorrido de quien llega a setops, de la caja vacía a la caja en la web.
// Lo cuentan entero la página /referencia/empezar (con /empezar, la dirección corta) y, en
// corto, la portada de la demo (componentes/promocion.tsx). Los textos y las direcciones que
// comparten salen de aquí, para que las dos no digan cosas distintas.
//
// Sin React ni Next: lo usan las páginas y los tests.

import { URL_INSTALAR, URL_REPOSITORIO } from "./demo";

/** La página entera, en Referencia (`/empezar` redirige aquí). */
export const RUTA_EMPEZAR = "/referencia/empezar";

/** El instalador del firmware desde el navegador (GitHub Pages, docs/instalar/). */
export const URL_INSTALADOR_FIRMWARE = "https://devenirmovimiento.github.io/setops/instalar/";

/**
 * Abre el Home Assistant de quien lo pulsa con el repositorio de setops listo para añadir
 * (my.home-assistant.io). Es un enlace normal: la página no pide nada a ese sitio al cargarse.
 */
export const URL_HA_ANADIR_REPOSITORIO =
  "https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fdevenirmovimiento%2Fsetops";

/** La documentación de la app de Home Assistant (la que enseña su pestaña «Documentación»). */
export const URL_DOCS_HOME_ASSISTANT = `${URL_REPOSITORIO}/blob/main/home-assistant/setops/DOCS.md`;

/** Las órdenes para instalar la web con Docker: bajar instalar.sh, leerlo y ejecutarlo. */
export const ORDENES_INSTALAR = `curl -fsSLO ${URL_INSTALAR}\nless instalar.sh\nsh instalar.sh`;

/** La dirección del portal que abre una placa sin WiFi (en su propia red, `setops-<4 letras>`). */
export const URL_PORTAL_PLACA = "http://192.168.4.1/";

export type IdPasoEmpezar = "caja" | "donde" | "despues";

/** Los tres pasos, con su resumen de una frase (el de la portada). */
export const PASOS_EMPEZAR: readonly { id: IdPasoEmpezar; titulo: string; resumen: string }[] = [
  {
    id: "caja",
    titulo: "La caja",
    resumen:
      "Móntala con la guía de construcción, graba el firmware desde el navegador y ponle la WiFi desde el móvil. Desde ahí se regula sola.",
  },
  {
    id: "donde",
    titulo: "Dónde ves y manejas tus cajas",
    resumen: "La web de setops, en tu red y sin cuenta, en uno de estos sitios:",
  },
  {
    id: "despues",
    titulo: "Después de instalar",
    resumen:
      "Da de alta la estación, sigue los primeros pasos del panel y acaba la puesta en marcha: composición, prueba de salidas, calibración y 48 h de prueba.",
  },
];

export type IdOpcionEmpezar = "docker" | "home-assistant" | "solo-caja";

export interface OpcionEmpezar {
  id: IdOpcionEmpezar;
  titulo: string;
  /** Una frase, para la portada. */
  resumen: string;
  necesitas: string;
  consigues: string;
  /** Todavía no se puede: sale con «Próximamente». */
  proximamente: boolean;
}

/** Las tres formas de tener las cajas a la vista, en su orden. */
export const OPCIONES_EMPEZAR: readonly OpcionEmpezar[] = [
  {
    id: "docker",
    titulo: "En tu servidor, con Docker",
    resumen: "Un equipo siempre encendido de tu red y el instalador, instalar.sh, que pregunta lo justo.",
    necesitas:
      "Un equipo siempre encendido en la misma red que las cajas (un mini PC, una Raspberry Pi, un NAS) con Docker y su complemento de Compose.",
    consigues:
      "La web completa en tu red, con su dirección propia: el clima en vivo, el histórico, los cultivos, las consignas y las alertas. Avisa de las versiones nuevas y, si quieres, se actualiza con un botón.",
    proximamente: false,
  },
  {
    id: "home-assistant",
    titulo: "En Home Assistant, como app",
    resumen: "La misma web en la barra lateral de Home Assistant y, con Mosquitto, las cajas como entidades.",
    necesitas:
      "Home Assistant OS o Supervised en un equipo amd64 o aarch64, como una Raspberry Pi 4 o 5 con el sistema de 64 bits, en la misma red que las cajas.",
    consigues:
      "La misma web en la barra lateral, con tu sesión de Home Assistant. Con el add-on Mosquitto, cada caja y sus cultivos salen además como dispositivos y entidades.",
    proximamente: false,
  },
  {
    id: "solo-caja",
    titulo: "Solo la caja",
    resumen: "La caja ya se regula sola; poder ajustarla también sin ningún otro equipo llegará con una versión del firmware.",
    necesitas: "La caja con su firmware, y nada más.",
    consigues:
      "Hoy la caja ya se regula sola: el control vive en su placa y sus consignas quedan guardadas en ella, así que sigue igual con la web apagada. Lo que llegará es ajustarla sin la web.",
    proximamente: true,
  },
];
