// Fotos de las anotaciones del diario de cultivo. Se guardan dentro de SQLite (tabla
// `fotos`, los bytes en un BLOB) para que la copia de `GET /api/copia` siga siendo un solo
// archivo con todo. Se borran con su anotación y, por ella, con el cultivo y la estación
// (claves foráneas con ON DELETE CASCADE).
//
// Solo se aceptan JPEG, PNG y WebP, reconocidos por su contenido (fotos-formato.ts), de
// 1,5 MB como mucho y cuatro por anotación.
//
// Cada foto puede llevar su miniatura (columna `miniatura`), que genera el navegador al
// subirla y se valida igual: la usan la galería y las listas del diario para no cargar las
// originales. Sin ella (fotos de antes, o subidas sin JavaScript) se sirve la original.

import type { DatabaseSync } from "node:sqlite";
import {
  CultivoInvalido,
  anotar,
  editarAnotacion,
  type Anotacion,
  type AnotacionConEtiquetas,
  type EdicionAnotacion,
  type NuevaAnotacion,
} from "./cultivos";
import { db as dbCompartida } from "./db";
import {
  LADO_MINIATURA_GALERIA_PX,
  MAX_BYTES_FOTO,
  MAX_BYTES_MINIATURA,
  MAX_FOTOS_POR_ANOTACION,
  reconocerImagen,
  tamanoLegible,
  type ImagenReconocida,
  type TipoFoto,
} from "./fotos-formato";

/** Una foto que no se puede guardar. Vuelve al formulario como cualquier otro error del cultivo. */
export class FotoInvalida extends CultivoInvalido {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "FotoInvalida";
  }
}

/** Un archivo tal como llega del formulario. El nombre solo se usa en los mensajes. */
export interface ArchivoFoto {
  nombre: string;
  bytes: Uint8Array;
}

export interface FotoValidada extends ImagenReconocida {
  bytes: Uint8Array;
  /** Su miniatura ya validada, si la trae. */
  miniatura?: (ImagenReconocida & { bytes: Uint8Array }) | null;
}

/** Lo que se sabe de una foto guardada, sin sus bytes. */
export interface Foto {
  id: number;
  anotacion_id: number;
  mime: TipoFoto;
  ancho: number;
  alto: number;
  /** Tamaño del archivo en bytes. */
  tamano: number;
  /** Segundos Unix en que se subió. */
  creada_en: number;
  /** 1 si tiene miniatura guardada. */
  con_miniatura: number;
}

/** Lo que cabe todavía en una anotación con `yaHay` fotos, como frase para un mensaje. */
export function textoCaben(yaHay: number): string {
  const caben = Math.max(0, MAX_FOTOS_POR_ANOTACION - yaHay);
  if (caben === 0) return "borra alguna antes de añadir otra.";
  return caben === 1 ? "cabe 1 más." : `caben ${caben} más.`;
}

function nombreCorto(nombre: string): string {
  const limpio = nombre.trim() || "la foto";
  return limpio.length > 60 ? `${limpio.slice(0, 57)}…` : limpio;
}

/**
 * Comprueba las fotos de un envío: cuántas son (contando las `yaHay` que tiene la
 * anotación), lo que pesa cada una y que de verdad sean un JPEG, un PNG o un WebP.
 * Lanza `FotoInvalida` con un mensaje para la persona.
 */
export function validarFotos(archivos: ArchivoFoto[], yaHay = 0): FotoValidada[] {
  if (yaHay + archivos.length > MAX_FOTOS_POR_ANOTACION) {
    throw new FotoInvalida(
      yaHay > 0
        ? `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos y esta ya tiene ${yaHay}: ${textoCaben(yaHay)}`
        : `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos: has elegido ${archivos.length}.`,
    );
  }
  return archivos.map((a) => {
    const nombre = nombreCorto(a.nombre);
    if (a.bytes.length > MAX_BYTES_FOTO) {
      throw new FotoInvalida(
        `«${nombre}» pesa ${tamanoLegible(a.bytes.length)} y el máximo por foto es ${tamanoLegible(MAX_BYTES_FOTO)}. Redúcela antes de subirla.`,
      );
    }
    const imagen = reconocerImagen(a.bytes);
    if (!imagen) throw new FotoInvalida(`«${nombre}» no es una imagen JPEG, PNG o WebP válida.`);
    return { ...imagen, bytes: a.bytes };
  });
}

const COLUMNAS =
  "id, anotacion_id, mime, ancho, alto, length(datos) AS tamano, creada_en, (miniatura IS NOT NULL) AS con_miniatura";

/**
 * Las miniaturas que acompañan a las fotos de un envío, emparejadas por orden: la primera es
 * la de la primera foto. Si no vienen tantas como fotos no se usa ninguna (no se sabe cuál
 * es de cuál); una que no sea una imagen pequeña de verdad se descarta sola. Nunca falla:
 * sin miniatura la foto se guarda igual.
 */
export function emparejarMiniaturas(fotos: FotoValidada[], miniaturas: ArchivoFoto[]): FotoValidada[] {
  if (miniaturas.length !== fotos.length) return fotos;
  return fotos.map((f, i) => {
    const m = miniaturas[i].bytes;
    if (m.length === 0 || m.length > MAX_BYTES_MINIATURA) return f;
    const imagen = reconocerImagen(m);
    // Un poco de margen sobre el lado pedido por el redondeo; más, no es una miniatura.
    if (!imagen || Math.max(imagen.ancho, imagen.alto) > LADO_MINIATURA_GALERIA_PX + 2) return f;
    return { ...f, miniatura: { ...imagen, bytes: m } };
  });
}

/** Guarda fotos ya validadas en una anotación. Vuelve a comprobar el máximo por anotación. */
export function guardarFotos(anotacionId: number, fotos: FotoValidada[], db: DatabaseSync = dbCompartida()): void {
  if (fotos.length === 0) return;
  const hay = contarFotos(anotacionId, db);
  if (hay + fotos.length > MAX_FOTOS_POR_ANOTACION) {
    throw new FotoInvalida(
      `Una anotación lleva como mucho ${MAX_FOTOS_POR_ANOTACION} fotos y esta ya tiene ${hay}: ${textoCaben(hay)}`,
    );
  }
  const alta = db.prepare(
    `INSERT INTO fotos (anotacion_id, mime, datos, ancho, alto, creada_en, miniatura, miniatura_mime)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const ahora = Math.floor(Date.now() / 1000);
  for (const f of fotos) {
    alta.run(anotacionId, f.mime, f.bytes, f.ancho, f.alto, ahora, f.miniatura?.bytes ?? null, f.miniatura?.mime ?? null);
  }
}

/**
 * Apunta una anotación con sus fotos, todo o nada: si una foto no vale, no queda la
 * anotación a medias.
 */
export function anotarConFotos(
  cultivoId: number,
  a: NuevaAnotacion,
  archivos: ArchivoFoto[],
  db: DatabaseSync = dbCompartida(),
  miniaturas: ArchivoFoto[] = [],
): Anotacion {
  const fotos = emparejarMiniaturas(validarFotos(archivos), miniaturas);
  if (fotos.length === 0) return anotar(cultivoId, a, db);
  db.exec("BEGIN IMMEDIATE");
  try {
    const anotacion = anotar(cultivoId, a, db);
    guardarFotos(anotacion.id, fotos, db);
    db.exec("COMMIT");
    return anotacion;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Cuántas fotos tiene ya una anotación. */
export function contarFotos(anotacionId: number, db: DatabaseSync = dbCompartida()): number {
  return Number(
    (db.prepare("SELECT COUNT(*) AS n FROM fotos WHERE anotacion_id = ?").get(anotacionId) as { n: number }).n,
  );
}

/**
 * Corrige una anotación (`editarAnotacion`) y le añade fotos, todo o nada: las nuevas se
 * validan contando las que ya tiene y se guardan en la misma transacción que el cambio de
 * texto, así que si una no vale no se guarda nada. Las que tenía no se tocan (se borran una
 * a una). `null` si la anotación no existe o está en la papelera.
 */
export function editarAnotacionConFotos(
  id: number,
  d: EdicionAnotacion,
  archivos: ArchivoFoto[],
  db: DatabaseSync = dbCompartida(),
  miniaturas: ArchivoFoto[] = [],
): AnotacionConEtiquetas | null {
  const fotos = emparejarMiniaturas(validarFotos(archivos, contarFotos(id, db)), miniaturas);
  return editarAnotacion(id, d, db, fotos.length === 0 ? undefined : (anotacionId) => guardarFotos(anotacionId, fotos, db));
}

/** Fotos de las anotaciones de un cultivo, por anotación y en el orden en que se subieron. */
export function fotosDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): Map<number, Foto[]> {
  const filas = db
    .prepare(
      `SELECT ${COLUMNAS} FROM fotos
        WHERE anotacion_id IN (SELECT id FROM anotaciones WHERE cultivo_id = ? AND borrada_en IS NULL) ORDER BY id`,
    )
    .all(cultivoId) as unknown as Foto[];
  const porAnotacion = new Map<number, Foto[]>();
  for (const f of filas) {
    const lista = porAnotacion.get(f.anotacion_id);
    if (lista) lista.push(f);
    else porAnotacion.set(f.anotacion_id, [f]);
  }
  return porAnotacion;
}

/** Una foto con sus bytes, para servirla. `null` si no existe o su anotación está en la papelera. */
export function leerFoto(id: number, db: DatabaseSync = dbCompartida()): (Foto & { datos: Uint8Array }) | null {
  const f = db
    .prepare(
      `SELECT ${COLUMNAS}, datos FROM fotos
        WHERE id = ? AND anotacion_id IN (SELECT id FROM anotaciones WHERE borrada_en IS NULL)`,
    )
    .get(id) as unknown as
    | (Foto & { datos: Uint8Array })
    | undefined;
  return f ?? null;
}

/** Borra una foto. Devuelve el cultivo de su anotación, o `null` si no existía. */
export function eliminarFoto(id: number, db: DatabaseSync = dbCompartida()): number | null {
  const f = db
    .prepare(
      "SELECT a.cultivo_id FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id WHERE f.id = ? AND a.borrada_en IS NULL",
    )
    .get(id) as { cultivo_id: number } | undefined;
  if (!f) return null;
  db.prepare("DELETE FROM fotos WHERE id = ?").run(id);
  return f.cultivo_id;
}

/** La foto de portada de un cultivo: la de su tarjeta, la cabecera de su resumen y su informe. */
export interface FotoPortada {
  id: number;
  anotacion_id: number;
  ancho: number;
  alto: number;
  /** Momento de su anotación (segundos Unix) y su texto. */
  ts: number;
  texto: string;
  /** La eligió la persona; si no, es la más reciente. */
  elegida: boolean;
}

const COLUMNAS_PORTADA = "f.id, f.anotacion_id, f.ancho, f.alto, a.ts, a.texto";

type FilaPortada = Omit<FotoPortada, "elegida">;

function aPortada(f: FilaPortada, elegida: boolean): FotoPortada {
  return {
    id: Number(f.id),
    anotacion_id: Number(f.anotacion_id),
    ancho: Number(f.ancho),
    alto: Number(f.alto),
    ts: Number(f.ts),
    texto: f.texto,
    elegida,
  };
}

/**
 * La portada de un cultivo: la foto elegida (`cultivos.foto_portada`) si sigue en su diario
 * y, si no se eligió ninguna o su anotación está en la papelera, la más reciente (la primera
 * de la última anotación que lleva alguna). `null` sin fotos.
 */
export function portadaDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): FotoPortada | null {
  const elegida = db
    .prepare(
      `SELECT ${COLUMNAS_PORTADA} FROM cultivos c
         JOIN fotos f ON f.id = c.foto_portada
         JOIN anotaciones a ON a.id = f.anotacion_id AND a.cultivo_id = c.id AND a.borrada_en IS NULL
        WHERE c.id = ?`,
    )
    .get(cultivoId) as FilaPortada | undefined;
  if (elegida) return aPortada(elegida, true);
  const ultima = db
    .prepare(
      `SELECT ${COLUMNAS_PORTADA} FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id
        WHERE a.cultivo_id = ? AND a.borrada_en IS NULL
        ORDER BY a.ts DESC, a.id DESC, f.id LIMIT 1`,
    )
    .get(cultivoId) as FilaPortada | undefined;
  return ultima ? aPortada(ultima, false) : null;
}

/** `portadaDeCultivo` de varios cultivos con una sola consulta: por id; el que no tiene fotos no está en el mapa. */
export function portadasDeCultivos(cultivoIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, FotoPortada> {
  if (cultivoIds.length === 0) return new Map();
  const filas = db
    .prepare(
      `SELECT cultivo_id, elegida, id, anotacion_id, ancho, alto, ts, texto FROM (
         SELECT a.cultivo_id, f.id IS c.foto_portada AS elegida, ${COLUMNAS_PORTADA},
                ROW_NUMBER() OVER (PARTITION BY a.cultivo_id
                                   ORDER BY (f.id IS c.foto_portada) DESC, a.ts DESC, a.id DESC, f.id) AS puesto
           FROM cultivos c
           JOIN anotaciones a ON a.cultivo_id = c.id AND a.borrada_en IS NULL
           JOIN fotos f ON f.anotacion_id = a.id
          WHERE c.id IN (SELECT value FROM json_each(?)))
        WHERE puesto = 1`,
    )
    .all(JSON.stringify(cultivoIds)) as unknown as (FilaPortada & { cultivo_id: number; elegida: number })[];
  return new Map(filas.map((f) => [Number(f.cultivo_id), aPortada(f, Number(f.elegida) === 1)]));
}

/**
 * Elige la foto de portada de un cultivo, o la quita con `null` (vuelve a ser la más
 * reciente). La foto tiene que ser de una anotación de ese cultivo que no esté en la papelera.
 */
export function elegirPortada(cultivoId: number, fotoId: number | null, db: DatabaseSync = dbCompartida()): void {
  if (!Number.isSafeInteger(cultivoId)) throw new FotoInvalida("Ese cultivo no existe.");
  if (fotoId !== null) {
    if (!Number.isSafeInteger(fotoId)) throw new FotoInvalida("Esa foto no es de este cultivo.");
    const suya = db
      .prepare(
        `SELECT 1 FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id
          WHERE f.id = ? AND a.cultivo_id = ? AND a.borrada_en IS NULL`,
      )
      .get(fotoId, cultivoId);
    if (!suya) throw new FotoInvalida("Esa foto no es de este cultivo.");
  }
  const cambio = db.prepare("UPDATE cultivos SET foto_portada = ? WHERE id = ?").run(fotoId, cultivoId);
  if (Number(cambio.changes) === 0) throw new FotoInvalida("Ese cultivo no existe.");
}
