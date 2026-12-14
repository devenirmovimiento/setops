// `npm run logo-home-assistant`: escribe home-assistant/setops/logo.png, el logo de la página
// de la app en Home Assistant (unos 250 x 100 px; docs/home-assistant.md): el icono de la web
// (src/lib/icono.ts) y «setops» al lado, con sharp. Home Assistant lo enseña sobre fondo claro
// u oscuro, así que la palabra va en el ámbar del icono, que se lee en los dos. El icono de la
// app (icon.png) no sale de aquí: lo escribe `npm run iconos`, como los demás.

import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { COLORES_ICONO, iconoPng } from "../src/lib/icono";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.join(web, "../home-assistant/setops/logo.png");

const ANCHO = 500;
const ALTO = 200;
const LADO_ICONO = 176;

const palabra = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO - LADO_ICONO - 24}" height="${ALTO}">
  <text x="0" y="${ALTO / 2}" dominant-baseline="central" font-family="IBM Plex Sans, Noto Sans, DejaVu Sans, sans-serif"
    font-weight="600" font-size="90" fill="${COLORES_ICONO.sombrero}">setops</text>
</svg>`,
);

await sharp({ create: { width: ANCHO, height: ALTO, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([
    { input: iconoPng(LADO_ICONO, { redondeado: true }), left: 0, top: (ALTO - LADO_ICONO) / 2 },
    { input: palabra, left: LADO_ICONO + 24, top: 0 },
  ])
  .png({ compressionLevel: 9 })
  .toFile(destino);
console.log(path.relative(process.cwd(), destino));
