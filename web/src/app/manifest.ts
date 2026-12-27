// Manifiesto de la web (/manifest.webmanifest), para instalarla como aplicación (web/README.md,
// «Como aplicación»): abre `/abrir`, que lleva al panel o a las acciones rápidas según lo
// elegido en Ajustes, y trae los accesos directos a Panel, Anotar y Tareas (src/lib/aplicacion.ts).
// El service worker (src/app/sw.js/route.ts) solo guarda la página sin conexión: no hay datos
// sin conexión ni notificaciones push (los avisos van por los canales de alerta).

import type { MetadataRoute } from "next";
import { ACCESOS_DIRECTOS, RUTA_ABRIR } from "@/lib/aplicacion";
import { ICONOS_MANIFIESTO } from "@/lib/icono";
import { valorEn } from "@/lib/paleta";
import { conRutaBase } from "@/lib/ruta-base";

/**
 * --fondo del tema claro (src/lib/paleta.ts): fondo de la pantalla de arranque y color de la
 * barra hasta que carga la página. El manifiesto solo admite un color; ya abierta, la barra
 * toma el del tema de la página (`themeColor` de src/app/layout.tsx y de la página sin conexión).
 */
export const COLOR_FONDO = valorEn("fondo", "claro");

export default function manifest(): MetadataRoute.Manifest {
  // Los normales de 192 px sirven también de icono de cada acceso directo.
  const iconoAcceso = ICONOS_MANIFIESTO.find((i) => i.proposito === "any" && i.lado === 192)!;
  return {
    // Identidad fija de la aplicación instalada, aunque cambie `start_url`.
    id: conRutaBase("/"),
    name: "setops: estaciones de cultivo",
    short_name: "setops",
    description: "Cajas de cultivo de setas y plantas con el clima controlado",
    lang: "es",
    dir: "ltr",
    start_url: conRutaBase(RUTA_ABRIR),
    scope: conRutaBase("/"),
    display: "standalone",
    background_color: COLOR_FONDO,
    theme_color: COLOR_FONDO,
    icons: [
      { src: conRutaBase("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "any" },
      ...ICONOS_MANIFIESTO.map(({ src, lado, proposito }) => ({ src: conRutaBase(src), sizes: `${lado}x${lado}`, type: "image/png", purpose: proposito })),
    ],
    shortcuts: ACCESOS_DIRECTOS.map((a) => ({
      name: a.nombre,
      short_name: a.corto,
      description: a.descripcion,
      url: conRutaBase(a.url),
      icons: [{ src: conRutaBase(iconoAcceso.src), sizes: `${iconoAcceso.lado}x${iconoAcceso.lado}`, type: "image/png" }],
    })),
  };
}
