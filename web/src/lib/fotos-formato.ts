// Fotos del diario de cultivo: límites y reconocimiento del formato por los primeros bytes
// del archivo. No depende de Node ni de la base de datos: lo usan el servidor
// (src/lib/fotos.ts) y el campo del formulario, que corre en el navegador.

/** Los únicos tipos que se guardan y se sirven. Nunca SVG ni HTML. */
export const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"] as const;
export type TipoFoto = (typeof TIPOS_FOTO)[number];

export const MAX_FOTOS_POR_ANOTACION = 4;
/** 1,5 MB por foto, ya reducida. */
export const MAX_BYTES_FOTO = 1.5 * 1024 * 1024;
/**
 * Lo que pueden sumar las fotos de un envío. El cuerpo de una acción de servidor tiene un
 * límite de 3 MB (next.config.ts) y lleva además el resto de campos y los separadores.
 */
export const MAX_BYTES_ENVIO = 2.75 * 1024 * 1024;
/** Lado mayor y calidad JPEG a los que el navegador reduce cada foto antes de enviarla. */
export const LADO_MAXIMO_PX = 1600;
export const CALIDAD_JPEG = 0.8;
/** Lado mayor de la miniatura del diario, en píxeles CSS. */
export const LADO_MINIATURA_PX = 120;
/**
 * Miniatura que el navegador genera al subir cada foto, para la galería del diario y las
 * listas: lado mayor en píxeles (el doble de lo que ocupa en pantalla, para las pantallas
 * densas), calidad JPEG y lo que puede pesar. Una que no cumpla se descarta y la galería
 * sirve la original.
 */
export const LADO_MINIATURA_GALERIA_PX = 360;
export const CALIDAD_MINIATURA = 0.7;
export const MAX_BYTES_MINIATURA = 96 * 1024;

/**
 * Los tamaños en que se sirve cada foto (`/cultivos/fotos/<id>?tam=…`), por su lado mayor en
 * píxeles: la miniatura de las listas y la media de la galería a buen tamaño, la portada y el
 * informe. Los genera el servidor la primera vez que se piden (src/lib/fotos-tamanos.ts) y
 * los guarda; la miniatura que trae del navegador una foto subida con JavaScript se usa tal
 * cual. Sin `tam`, la original (1600 px como mucho si la redujo el navegador).
 */
export const TAMANOS_FOTO = { miniatura: LADO_MINIATURA_GALERIA_PX, media: 960 } as const;
export type TamanoFoto = keyof typeof TAMANOS_FOTO;

export function esTamanoFoto(v: unknown): v is TamanoFoto {
  return typeof v === "string" && Object.hasOwn(TAMANOS_FOTO, v);
}

/** La dirección de una foto en un tamaño, o la de la original sin `tam`. */
export function urlFoto(id: number, tam?: TamanoFoto): string {
  return tam ? `/cultivos/fotos/${id}?tam=${tam}` : `/cultivos/fotos/${id}`;
}

/**
 * `srcset` de una foto con sus tamaños (y la original, si es mayor que la media), para que el
 * navegador elija el que le baste según lo que ocupa y la densidad de la pantalla.
 */
export function srcsetFoto(id: number, ancho: number, alto: number): string {
  const lado = Math.max(ancho, alto, 1);
  const anchoA = (l: number) => Math.max(1, Math.round((ancho * Math.min(l, lado)) / lado));
  const partes = [`${urlFoto(id, "miniatura")} ${anchoA(TAMANOS_FOTO.miniatura)}w`];
  if (lado > TAMANOS_FOTO.miniatura) partes.push(`${urlFoto(id, "media")} ${anchoA(TAMANOS_FOTO.media)}w`);
  if (lado > TAMANOS_FOTO.media) partes.push(`${urlFoto(id)} ${ancho}w`);
  return partes.join(", ");
}

export interface ImagenReconocida {
  mime: TipoFoto;
  /** Píxeles tal como se ve: con la orientación EXIF de un JPEG ya aplicada. */
  ancho: number;
  alto: number;
}

export function esTipoFoto(v: unknown): v is TipoFoto {
  return typeof v === "string" && (TIPOS_FOTO as readonly string[]).includes(v);
}

const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b: Uint8Array, i: number, texto: string) =>
  i + texto.length <= b.length && [...texto].every((c, k) => b[i + k] === c.charCodeAt(0));

/**
 * Qué imagen es, mirando solo su contenido (ni el nombre ni el `Content-Type`, que los pone
 * quien la envía). `null` si no es un JPEG, un PNG o un WebP con unas medidas legibles.
 */
export function reconocerImagen(bytes: Uint8Array): ImagenReconocida | null {
  const medidas = png(bytes) ?? jpeg(bytes) ?? webp(bytes);
  if (!medidas) return null;
  const { ancho, alto } = medidas;
  if (!Number.isInteger(ancho) || !Number.isInteger(alto) || ancho < 1 || alto < 1) return null;
  return medidas;
}

function png(b: Uint8Array): ImagenReconocida | null {
  const firma = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || !firma.every((v, i) => b[i] === v) || !ascii(b, 12, "IHDR")) return null;
  return { mime: "image/png", ancho: u32(b, 16), alto: u32(b, 20) };
}

function jpeg(b: Uint8Array): ImagenReconocida | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let girada = false;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marca = b[i + 1];
    // Relleno entre segmentos.
    if (marca === 0xff) {
      i++;
      continue;
    }
    // Marcas sin cuerpo.
    if (marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7)) {
      i += 2;
      continue;
    }
    // Fin de la imagen o comienzo de los datos comprimidos sin haber visto las medidas.
    if (marca === 0xd9 || marca === 0xda) return null;
    const largo = u16(b, i + 2);
    if (largo < 2) return null;
    // SOF0 a SOF15, salvo DHT (C4), JPG (C8) y DAC (CC): alto y ancho de la imagen.
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
      if (i + 9 > b.length) return null;
      const alto = u16(b, i + 5);
      const ancho = u16(b, i + 7);
      return girada ? { mime: "image/jpeg", ancho: alto, alto: ancho } : { mime: "image/jpeg", ancho, alto };
    }
    if (marca === 0xe1) {
      const orientacion = orientacionExif(b.subarray(i + 4, Math.min(b.length, i + 2 + largo)));
      // De la 5 a la 8 la foto está tumbada: el navegador la gira al enseñarla.
      if (orientacion !== null) girada = orientacion >= 5 && orientacion <= 8;
    }
    i += 2 + largo;
  }
  return null;
}

/** Orientación (1 a 8) de un segmento APP1 con Exif, o `null` si no la trae. */
function orientacionExif(s: Uint8Array): number | null {
  if (!ascii(s, 0, "Exif\0\0") || s.length < 14) return null;
  const t = s.subarray(6);
  const pequeno = ascii(t, 0, "II");
  if (!pequeno && !ascii(t, 0, "MM")) return null;
  const corto = (i: number) => (pequeno ? u16le(t, i) : u16(t, i));
  const largo = (i: number) => (pequeno ? (u16le(t, i) | (u16le(t, i + 2) << 16)) >>> 0 : u32(t, i));
  if (corto(2) !== 42) return null;
  const ifd = largo(4);
  if (ifd + 2 > t.length) return null;
  const entradas = corto(ifd);
  for (let k = 0; k < entradas; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > t.length) return null;
    if (corto(e) === 0x0112) {
      const valor = corto(e + 8);
      return valor >= 1 && valor <= 8 ? valor : null;
    }
  }
  return null;
}

function webp(b: Uint8Array): ImagenReconocida | null {
  if (b.length < 30 || !ascii(b, 0, "RIFF") || !ascii(b, 8, "WEBP")) return null;
  const mime = "image/webp" as const;
  if (ascii(b, 12, "VP8 ")) {
    // Con pérdida: cabecera del fotograma, código de inicio 9D 01 2A y 14 bits por medida.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { mime, ancho: u16le(b, 26) & 0x3fff, alto: u16le(b, 28) & 0x3fff };
  }
  if (ascii(b, 12, "VP8L")) {
    if (b[20] !== 0x2f) return null;
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { mime, ancho: (bits & 0x3fff) + 1, alto: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, "VP8X")) return { mime, ancho: u24le(b, 24) + 1, alto: u24le(b, 27) + 1 };
  return null;
}

/** Medidas de la miniatura: la foto entera a escala, con `lado` píxeles en su lado mayor. */
export function medidasMiniatura(
  ancho: number,
  alto: number,
  lado = LADO_MINIATURA_PX,
): { ancho: number; alto: number } {
  const escala = lado / Math.max(ancho, alto, 1);
  return { ancho: Math.max(1, Math.round(ancho * escala)), alto: Math.max(1, Math.round(alto * escala)) };
}

/** «1,2 MB» o «340 kB», para los mensajes. */
export function tamanoLegible(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("es-ES")} kB`;
}
