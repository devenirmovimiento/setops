// Las fotos del diario en los tamaños de fotos-formato.ts (`TAMANOS_FOTO`): la miniatura de
// las listas y la media de la galería, la portada y el informe. Las genera el servidor con
// sharp (la misma biblioteca que usa Next.js para sus imágenes) la primera vez que se piden
// y las guarda en `fotos_tamanos` (migración 46), así que cada una se calcula una sola vez.
//
// Si una foto ya es tan pequeña como el tamaño pedido, se sirve la original. Si el navegador
// hizo la miniatura al subirla (campo-fotos.tsx), se sirve esa. Si sharp no se puede cargar
// en esta máquina o una foto no se deja reducir, se sirve también la original: la galería se
// ve igual, solo pesa más.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { TAMANOS_FOTO, medidasMiniatura, reconocerImagen, type TamanoFoto, type TipoFoto } from "./fotos-formato";

/** Calidad JPEG de los tamaños que genera el servidor. */
const CALIDAD = { miniatura: 70, media: 80 } as const satisfies Record<TamanoFoto, number>;

/** Una foto lista para servir: sus bytes y su tipo. */
export interface ImagenServida {
  id: number;
  mime: TipoFoto;
  datos: Uint8Array;
  /** De dónde sale: la original, la miniatura del navegador o un tamaño generado aquí. */
  origen: "original" | "navegador" | "servidor";
}

/** Reduce una imagen a `lado` píxeles de lado mayor, derecha según su EXIF, en JPEG. */
export type Reductor = (bytes: Uint8Array, lado: number, calidad: number) => Promise<Uint8Array>;

let reductorCargado: Promise<Reductor | null> | null = null;

/** sharp, si está instalado y carga en esta máquina; si no, `null` (se sirven las originales). */
export function reductorSharp(): Promise<Reductor | null> {
  reductorCargado ??= import("sharp")
    .then(({ default: sharp }) => {
      // Una foto cada vez: es una web local en una máquina pequeña.
      sharp.concurrency(1);
      sharp.cache(false);
      const reductor: Reductor = async (bytes, lado, calidad) => {
        const salida = await sharp(bytes, { failOn: "error", limitInputPixels: 50_000_000 })
          .rotate()
          .resize({ width: lado, height: lado, fit: "inside", withoutEnlargement: true })
          .flatten({ background: "#ffffff" })
          .jpeg({ quality: calidad, mozjpeg: true })
          .toBuffer();
        return new Uint8Array(salida.buffer, salida.byteOffset, salida.byteLength);
      };
      return reductor;
    })
    .catch((e: unknown) => {
      console.error(`[setops] Sin sharp no se generan tamaños de las fotos (se sirven las originales): ${(e as Error).message}`);
      return null;
    });
  return reductorCargado;
}

interface FilaFoto {
  id: number;
  mime: TipoFoto;
  ancho: number;
  alto: number;
  con_miniatura: number;
}

const DE_ANOTACION_VIVA = "anotacion_id IN (SELECT id FROM anotaciones WHERE borrada_en IS NULL)";

/**
 * Una foto en el tamaño pedido, para servirla. `null` si no existe o su anotación está en la
 * papelera. `reductor` es para los tests; por defecto, sharp.
 */
export async function leerFotoEnTamano(
  id: number,
  tamano: TamanoFoto,
  db: DatabaseSync = dbCompartida(),
  reductor: () => Promise<Reductor | null> = reductorSharp,
): Promise<ImagenServida | null> {
  const f = db
    .prepare(`SELECT id, mime, ancho, alto, (miniatura IS NOT NULL) AS con_miniatura FROM fotos WHERE id = ? AND ${DE_ANOTACION_VIVA}`)
    .get(id) as FilaFoto | undefined;
  if (!f) return null;
  const original = (): ImagenServida => {
    const { datos } = db.prepare("SELECT datos FROM fotos WHERE id = ?").get(id) as { datos: Uint8Array };
    return { id, mime: f.mime, datos, origen: "original" };
  };
  const lado = TAMANOS_FOTO[tamano];
  if (tamano === "miniatura" && Number(f.con_miniatura) === 1) {
    const m = db.prepare("SELECT miniatura_mime AS mime, miniatura AS datos FROM fotos WHERE id = ?").get(id) as {
      mime: TipoFoto;
      datos: Uint8Array;
    };
    return { id, mime: m.mime, datos: m.datos, origen: "navegador" };
  }
  // Ya es de ese tamaño (con un poco de margen: no merece la pena recodificarla).
  if (Math.max(Number(f.ancho), Number(f.alto)) <= lado * 1.1) return original();
  const guardada = db.prepare("SELECT mime, datos FROM fotos_tamanos WHERE foto_id = ? AND tamano = ?").get(id, tamano) as
    | { mime: TipoFoto; datos: Uint8Array }
    | undefined;
  if (guardada) return { id, mime: guardada.mime, datos: guardada.datos, origen: "servidor" };

  const reducir = await reductor();
  if (!reducir) return original();
  const servida = original();
  try {
    const datos = await reducir(servida.datos, lado, CALIDAD[tamano]);
    const imagen = reconocerImagen(datos);
    // Lo que sale tiene que ser una imagen de las que se sirven, y no mayor que la original.
    if (!imagen || datos.length >= servida.datos.length) return servida;
    const esperado = medidasMiniatura(Number(f.ancho), Number(f.alto), lado);
    if (Math.max(imagen.ancho, imagen.alto) > Math.max(esperado.ancho, esperado.alto) + 2) return servida;
    db.prepare(
      `INSERT OR REPLACE INTO fotos_tamanos (foto_id, tamano, mime, datos, ancho, alto) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, tamano, imagen.mime, datos, imagen.ancho, imagen.alto);
    return { id, mime: imagen.mime, datos, origen: "servidor" };
  } catch (e) {
    console.error(`[setops] No se pudo reducir la foto ${id} a «${tamano}»: ${(e as Error).message}`);
    return servida;
  }
}
