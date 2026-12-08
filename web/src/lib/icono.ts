// Icono de la web: una seta sobre fondo musgo. Una sola geometría (en un lienzo de 512 x 512)
// de la que salen el SVG (src/app/icon.svg) y los PNG (src/app/apple-icon.png y
// public/icono-192.png, public/icono-512.png), dibujados aquí mismo, sin dependencias.
// `npm run iconos` escribe los archivos; tests/icono.test.ts falla si dejan de coincidir.
//
// Un icono no puede leer variables CSS: sus colores salen de la paleta (src/lib/paleta.ts),
// la misma de la que salen los de los estilos.

import { crc32, deflateSync } from "node:zlib";
import { valorEn } from "./paleta";

export const COLORES_ICONO = {
  /** --musgo del tema claro. */
  fondo: valorEn("musgo", "claro"),
  /** --ambar del tema oscuro. */
  sombrero: valorEn("ambar", "oscuro"),
  /** --papel del tema claro. */
  pie: valorEn("papel", "claro"),
} as const;

const LADO = 512;
/** Radio de las esquinas del SVG. Los PNG van a sangre: Android y iOS les ponen su máscara. */
const RADIO_SVG = 112;

// Toda la seta cabe en el círculo central de radio 0,4 x lado (zona segura de los iconos
// «maskable»), así que el mismo PNG sirve para `any` y para `maskable`.
const SOMBRERO = { cx: 256, cy: 252, rx: 150, ryArriba: 122, ryAbajo: 26 };
const PIE = { x: 212, y: 262, ancho: 88, alto: 130, radio: 34 };
const MOTAS = [
  { cx: 198, cy: 196, r: 22 },
  { cx: 286, cy: 166, r: 17 },
  { cx: 332, cy: 222, r: 14 },
];

function dentroSombrero(x: number, y: number): boolean {
  const { cx, cy, rx, ryArriba, ryAbajo } = SOMBRERO;
  const dx = (x - cx) / rx;
  const dy = (y - cy) / (y <= cy ? ryArriba : ryAbajo);
  return dx * dx + dy * dy <= 1;
}

function dentroPie(x: number, y: number): boolean {
  const { x: x0, y: y0, ancho, alto, radio } = PIE;
  const x1 = x0 + ancho;
  const y1 = y0 + alto;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const qx = Math.max(x0 + radio - x, 0, x - (x1 - radio));
  const qy = Math.max(y0 + radio - y, 0, y - (y1 - radio));
  return qx * qx + qy * qy <= radio * radio;
}

function dentroMota(x: number, y: number): boolean {
  return MOTAS.some(({ cx, cy, r }) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r);
}

/** Color del punto (x, y) del lienzo de 512, de arriba abajo: motas, sombrero, pie y fondo. */
function colorEn(x: number, y: number): string {
  if (dentroSombrero(x, y)) return dentroMota(x, y) ? COLORES_ICONO.pie : COLORES_ICONO.sombrero;
  if (dentroPie(x, y)) return COLORES_ICONO.pie;
  return COLORES_ICONO.fondo;
}

/** El icono en SVG, con las esquinas redondeadas. */
export function iconoSvg(): string {
  const { cx, cy, rx, ryArriba, ryAbajo } = SOMBRERO;
  const { x, y, ancho, alto, radio } = PIE;
  const motas = MOTAS.map((m) => `  <circle cx="${m.cx}" cy="${m.cy}" r="${m.r}" fill="${COLORES_ICONO.pie}"/>\n`).join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LADO} ${LADO}">\n` +
    `  <title>setops</title>\n` +
    `  <rect width="${LADO}" height="${LADO}" rx="${RADIO_SVG}" fill="${COLORES_ICONO.fondo}"/>\n` +
    `  <rect x="${x}" y="${y}" width="${ancho}" height="${alto}" rx="${radio}" fill="${COLORES_ICONO.pie}"/>\n` +
    `  <path d="M${cx - rx} ${cy}A${rx} ${ryArriba} 0 0 1 ${cx + rx} ${cy}A${rx} ${ryAbajo} 0 0 1 ${cx - rx} ${cy}Z" fill="${COLORES_ICONO.sombrero}"/>\n` +
    motas +
    `</svg>\n`
  );
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Un trozo de PNG: longitud, tipo, datos y CRC. */
function trozo(tipo: string, datos: Buffer): Buffer {
  const cabeza = Buffer.alloc(8);
  cabeza.writeUInt32BE(datos.length, 0);
  cabeza.write(tipo, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([cabeza.subarray(4), datos])) >>> 0, 0);
  return Buffer.concat([cabeza, datos, crc]);
}

/**
 * El icono en PNG (RGB de 8 bits), cuadrado y a sangre, de `lado` píxeles. Cada píxel es la
 * media de 4 x 4 muestras, para que los bordes salgan suavizados.
 */
export function iconoPng(lado: number): Buffer {
  const MUESTRAS = 4;
  const escala = LADO / lado;
  const fila = 1 + lado * 3;
  const crudo = Buffer.alloc(fila * lado);
  const cache = new Map<string, [number, number, number]>();
  const aRgb = (hex: string) => {
    let c = cache.get(hex);
    if (!c) cache.set(hex, (c = rgb(hex)));
    return c;
  };
  for (let py = 0; py < lado; py++) {
    crudo[py * fila] = 0; // Sin filtro.
    for (let px = 0; px < lado; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < MUESTRAS; sy++) {
        for (let sx = 0; sx < MUESTRAS; sx++) {
          const [cr, cg, cb] = aRgb(colorEn((px + (sx + 0.5) / MUESTRAS) * escala, (py + (sy + 0.5) / MUESTRAS) * escala));
          r += cr;
          g += cg;
          b += cb;
        }
      }
      const n = MUESTRAS * MUESTRAS;
      const i = py * fila + 1 + px * 3;
      crudo[i] = Math.round(r / n);
      crudo[i + 1] = Math.round(g / n);
      crudo[i + 2] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8; // Bits por canal.
  ihdr[9] = 2; // RGB.
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo("IHDR", ihdr),
    trozo("IDAT", deflateSync(crudo, { level: 9 })),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}

/** Iconos del manifiesto, servidos desde public/. */
export const ICONOS_MANIFIESTO = [
  { src: "/icono-192.png", lado: 192 },
  { src: "/icono-512.png", lado: 512 },
] as const;

/** Archivos que escribe `npm run iconos`, con su ruta relativa a web/. */
export function archivosIconos(): { ruta: string; contenido: string | Buffer }[] {
  return [
    { ruta: "src/app/icon.svg", contenido: iconoSvg() },
    { ruta: "src/app/apple-icon.png", contenido: iconoPng(180) },
    ...ICONOS_MANIFIESTO.map((i) => ({ ruta: `public${i.src}`, contenido: iconoPng(i.lado) })),
  ];
}
