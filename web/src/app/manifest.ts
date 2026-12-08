// Manifiesto de la web (/manifest.webmanifest), para añadirla a la pantalla de inicio del
// móvil (web/README.md, «En el móvil»). Sin service worker: no funciona sin conexión ni
// manda notificaciones push (descartado en docs/roadmap.md).

import type { MetadataRoute } from "next";
import { ICONOS_MANIFIESTO } from "@/lib/icono";
import { valorEn } from "@/lib/paleta";

/** --fondo del tema claro (src/lib/paleta.ts): fondo de la pantalla de arranque y color de la barra. */
export const COLOR_FONDO = valorEn("fondo", "claro");

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "setops: estaciones de fructificación",
    short_name: "setops",
    description: "Estaciones automatizadas de cultivo de setas",
    lang: "es",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: COLOR_FONDO,
    theme_color: COLOR_FONDO,
    icons: ICONOS_MANIFIESTO.flatMap(({ src, lado }) =>
      (["any", "maskable"] as const).map((purpose) => ({ src, sizes: `${lado}x${lado}`, type: "image/png", purpose })),
    ),
  };
}
