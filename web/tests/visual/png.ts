// PNG mínimo para las capturas de `npm run test:visual`, sin dependencias: leer lo que
// guarda Chromium (8 bits por canal, sin entrelazar; gris, gris con alfa, RGB o RGBA) y
// escribir RGBA. Basta para comparar píxel a píxel y guardar la imagen de diferencias.

import { deflateSync, inflateSync } from "node:zlib";

/** Una imagen en memoria: `datos` tiene 4 bytes (R, G, B, A) por píxel, fila a fila. */
export interface Imagen {
  ancho: number;
  alto: number;
  datos: Uint8Array;
}

const FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Canales por píxel de cada tipo de color de PNG que se admite. */
const CANALES: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Lee un PNG. Lanza si no es PNG o si usa algo que no se admite (paleta, 16 bits, entrelazado). */
export function leerPng(archivo: Uint8Array): Imagen {
  const b = Buffer.from(archivo.buffer, archivo.byteOffset, archivo.byteLength);
  if (b.length < 8 || !b.subarray(0, 8).equals(FIRMA)) throw new Error("no es un PNG");
  let ancho = 0;
  let alto = 0;
  let tipo = -1;
  const idat: Buffer[] = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const largo = b.readUInt32BE(i);
    const nombre = b.toString("latin1", i + 4, i + 8);
    const cuerpo = b.subarray(i + 8, i + 8 + largo);
    if (nombre === "IHDR") {
      ancho = cuerpo.readUInt32BE(0);
      alto = cuerpo.readUInt32BE(4);
      const bits = cuerpo[8];
      tipo = cuerpo[9];
      const entrelazado = cuerpo[12];
      if (bits !== 8 || !(tipo in CANALES) || entrelazado !== 0) {
        throw new Error(`PNG no admitido: ${bits} bits, tipo de color ${tipo}, entrelazado ${entrelazado}`);
      }
    } else if (nombre === "IDAT") idat.push(cuerpo);
    else if (nombre === "IEND") break;
    i += 12 + largo;
  }
  if (!ancho || !alto || tipo < 0) throw new Error("PNG sin cabecera IHDR");
  const canales = CANALES[tipo];
  const fila = ancho * canales;
  const crudo = inflateSync(Buffer.concat(idat));
  if (crudo.length < (fila + 1) * alto) throw new Error("PNG incompleto");

  const plano = new Uint8Array(fila * alto);
  for (let y = 0; y < alto; y++) {
    const filtro = crudo[y * (fila + 1)];
    const origen = y * (fila + 1) + 1;
    const destino = y * fila;
    for (let x = 0; x < fila; x++) {
      const v = crudo[origen + x];
      const a = x >= canales ? plano[destino + x - canales] : 0;
      const arriba = y > 0 ? plano[destino - fila + x] : 0;
      const c = x >= canales && y > 0 ? plano[destino - fila + x - canales] : 0;
      let r: number;
      switch (filtro) {
        case 0: r = v; break;
        case 1: r = v + a; break;
        case 2: r = v + arriba; break;
        case 3: r = v + ((a + arriba) >> 1); break;
        case 4: r = v + paeth(a, arriba, c); break;
        default: throw new Error(`PNG con un filtro desconocido (${filtro}) en la fila ${y}`);
      }
      plano[destino + x] = r & 0xff;
    }
  }

  const datos = new Uint8Array(ancho * alto * 4);
  for (let p = 0, q = 0; p < ancho * alto; p++, q += canales) {
    const o = p * 4;
    if (canales === 1 || canales === 2) {
      datos[o] = datos[o + 1] = datos[o + 2] = plano[q];
      datos[o + 3] = canales === 2 ? plano[q + 1] : 255;
    } else {
      datos[o] = plano[q];
      datos[o + 1] = plano[q + 1];
      datos[o + 2] = plano[q + 2];
      datos[o + 3] = canales === 4 ? plano[q + 3] : 255;
    }
  }
  return { ancho, alto, datos };
}

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = TABLA_CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function trozo(nombre: string, cuerpo: Uint8Array): Buffer {
  const cabeza = Buffer.alloc(8);
  cabeza.writeUInt32BE(cuerpo.length, 0);
  cabeza.write(nombre, 4, "latin1");
  const cola = Buffer.alloc(4);
  cola.writeUInt32BE(crc32(Buffer.concat([cabeza.subarray(4), cuerpo])), 0);
  return Buffer.concat([cabeza, cuerpo, cola]);
}

/**
 * Escribe una imagen como PNG RGBA de 8 bits. Cada fila con el filtro que deja los bytes más
 * cerca de cero (la heurística de libpng): las capturas ocupan bastante menos en el repositorio.
 */
export function escribirPng({ ancho, alto, datos }: Imagen): Buffer {
  const fila = ancho * 4;
  const crudo = Buffer.alloc((fila + 1) * alto);
  const prueba = new Uint8Array(fila);
  for (let y = 0; y < alto; y++) {
    const o = y * (fila + 1);
    const actual = y * fila;
    const previa = (y - 1) * fila;
    let mejor = Infinity;
    for (let filtro = 0; filtro <= 4; filtro++) {
      let suma = 0;
      for (let x = 0; x < fila; x++) {
        const v = datos[actual + x];
        const a = x >= 4 ? datos[actual + x - 4] : 0;
        const b = y > 0 ? datos[previa + x] : 0;
        const c = x >= 4 && y > 0 ? datos[previa + x - 4] : 0;
        const prediccion = filtro === 0 ? 0 : filtro === 1 ? a : filtro === 2 ? b : filtro === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const r = (v - prediccion) & 0xff;
        prueba[x] = r;
        suma += r < 128 ? r : 256 - r;
      }
      if (suma < mejor) {
        mejor = suma;
        crudo[o] = filtro;
        crudo.set(prueba, o + 1);
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([FIRMA, trozo("IHDR", ihdr), trozo("IDAT", deflateSync(crudo, { level: 9 })), trozo("IEND", new Uint8Array())]);
}
