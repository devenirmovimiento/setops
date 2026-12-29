// Las fotos que la cámara de una caja hace sola (src/lib/camara-horario.ts) y sus archivos.
//
// Van en archivos junto a la base, en `<carpeta de la base>/camara/<estación>/<ts>.jpg`, y no
// dentro de SQLite como las del diario: una foto 4K pesa cerca de 1 MB y un cultivo lleva
// cientos. La tabla `capturas` dice cuáles hay; un archivo sin fila sobra (se ha borrado su
// cultivo o su estación) y lo quita la limpieza de cada hora.
//
// Solo se hacen con un cultivo en curso en la caja. Con dos procesos sobre la misma base
// (despliegue rodante) trabaja el que tiene el cerrojo `camara` (src/lib/lider.ts). El mismo
// planificador arma los timelapses pedidos (src/lib/timelapse.ts), de uno en uno.

import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { camarasConHorario, pedirFoto, type FotoCamara } from "./camara";
import { capturaPendiente } from "./camara-horario";
import { db as dbCompartida, rutaBaseDeDatos } from "./db";
import { avisarCambio } from "./en-vivo-servidor";
import { conLuzDeFoto, type OpcionesLuz } from "./foto-con-luz";
import { reductorSharp } from "./fotos-tamanos";
import { tomarLiderazgo } from "./lider";
import { armarPendiente } from "./timelapse";
import { zonaHoraria } from "./zona-horaria";

export const PERIODO_CAPTURAS_MS = 20_000;
export const RECURSO_CAMARA = "camara";
const CADUCIDAD_MS = 3 * 60_000;
const LIMPIEZA_MS = 3_600_000;
/** Con menos sitio libre que esto en el disco no se guardan más fotos ni vídeos. */
export const LIBRE_MINIMO_BYTES = 1024 ** 3;

/** La carpeta de las fotos y los vídeos de las cámaras. */
export function carpetaCamara(): string {
  return path.join(path.dirname(rutaBaseDeDatos()), "camara");
}

export function rutaCaptura(estacionId: number, ts: number, carpeta = carpetaCamara()): string {
  return path.join(carpeta, String(estacionId), `${ts}.jpg`);
}

/** Bytes libres donde van las fotos. */
export function espacioLibre(carpeta = carpetaCamara()): number {
  mkdirSync(carpeta, { recursive: true });
  const s = statfsSync(carpeta);
  return s.bavail * s.bsize;
}

const global_ = globalThis as unknown as {
  __setopsCapturas?: NodeJS.Timeout;
  /** El último fallo de cada cámara al hacer su foto; se olvida al salir bien la siguiente. */
  __setopsCapturasFallos?: Map<number, { ts: number; error: string }>;
};
const fallos = (global_.__setopsCapturasFallos ??= new Map());

export function ultimoFallo(estacionId: number): { ts: number; error: string } | null {
  return fallos.get(estacionId) ?? null;
}
export function olvidarFallo(estacionId: number): void {
  fallos.delete(estacionId);
}

export interface OpcionesCapturas {
  db?: DatabaseSync;
  carpeta?: string;
  zona?: string;
  ahora_s?: number;
  pedir?: (url: string) => Promise<FotoCamara>;
  libre?: () => number;
  luz?: Omit<OpcionesLuz, "db">;
}

/** El JPEG que se guarda: el de la cámara tal cual o, si da otro formato, convertido. */
async function enJpeg(foto: FotoCamara): Promise<Uint8Array> {
  if (foto.mime === "image/jpeg") return foto.datos;
  const reducir = await reductorSharp();
  if (!reducir) throw new Error("La cámara no da JPEG y aquí no se puede convertir.");
  return reducir(foto.datos, Math.max(foto.ancho, foto.alto), 90);
}

/** Hace las fotos que tocan ahora. Un fallo se apunta y se reintenta en la vuelta siguiente, mientras dure el margen. */
export async function hacerCapturas(o: OpcionesCapturas = {}): Promise<number> {
  const db = o.db ?? dbCompartida();
  const carpeta = o.carpeta ?? carpetaCamara();
  const ahora_s = o.ahora_s ?? Math.floor(Date.now() / 1000);
  const zona = o.zona ?? zonaHoraria();
  const pedir = o.pedir ?? ((url: string) => pedirFoto(url));
  const hechas = await Promise.all(
    camarasConHorario(db).map(async ({ estacionId, url, horario, luz }) => {
      const ts = capturaPendiente(horario, ahora_s, zona);
      if (ts === null) return 0;
      if (db.prepare("SELECT 1 FROM capturas WHERE estacion_id = ? AND ts = ?").get(estacionId, ts)) return 0;
      // Con el cultivo ya en la caja a esa hora: si no, la foto no sería de ninguno.
      if (!db.prepare("SELECT 1 FROM estancias WHERE estacion_id = ? AND hasta IS NULL AND desde <= ?").get(estacionId, ts)) return 0;
      try {
        if ((o.libre ?? (() => espacioLibre(carpeta)))() < LIBRE_MINIMO_BYTES) {
          throw new Error("Queda menos de 1 GB libre en el disco: no se guardan más fotos.");
        }
        // Con la cámara fallando se reintenta cada 20 s: primero a oscuras, para no encender la luz en cada intento.
        if (luz && fallos.has(estacionId)) await enJpeg(await pedir(url));
        const foto = await conLuzDeFoto(estacionId, luz, () => pedir(url), { ...o.luz, db });
        const datos = await enJpeg(foto);
        const destino = rutaCaptura(estacionId, ts, carpeta);
        mkdirSync(path.dirname(destino), { recursive: true });
        const temporal = `${destino}.${randomUUID()}.tmp`;
        try {
          writeFileSync(temporal, datos);
          renameSync(temporal, destino);
        } catch (e) {
          rmSync(temporal, { force: true });
          throw e;
        }
        db.prepare("INSERT OR IGNORE INTO capturas (estacion_id, ts, ancho, alto, bytes) VALUES (?, ?, ?, ?, ?)").run(
          estacionId,
          ts,
          foto.ancho,
          foto.alto,
          datos.length,
        );
        fallos.delete(estacionId);
        avisarCambio({ tipo: "evento", estacion: estacionId });
        return 1;
      } catch (e) {
        const error = (e as Error).message;
        if (fallos.get(estacionId)?.error !== error) console.error(`[setops] No se ha podido hacer la foto de la estación ${estacionId}: ${error}`);
        fallos.set(estacionId, { ts: ahora_s, error });
        return 0;
      }
    }),
  );
  return hechas.reduce<number>((a, b) => a + b, 0);
}

/**
 * Borra los archivos que ya no tienen fila (de más de una hora: uno recién escrito puede
 * estar esperando la suya). Solo mira nombres de los que pone este módulo.
 */
export function limpiarArchivos(o: { db?: DatabaseSync; carpeta?: string; ahora_ms?: number } = {}): string[] {
  const db = o.db ?? dbCompartida();
  const carpeta = o.carpeta ?? carpetaCamara();
  const limite = (o.ahora_ms ?? Date.now()) - 3_600_000;
  const listar = (dir: string) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  };
  const borrados: string[] = [];
  const captura = db.prepare("SELECT 1 FROM capturas WHERE estacion_id = ? AND ts = ?");
  const video = db.prepare("SELECT 1 FROM timelapses WHERE id = ?");
  for (const sub of listar(carpeta)) {
    if (sub !== "timelapses" && !/^\d+$/.test(sub)) continue;
    for (const nombre of listar(path.join(carpeta, sub))) {
      const m = /^(\d+)\.(jpg|mp4)(\.[0-9a-z-]+\.tmp)?$/.exec(nombre);
      if (!m) continue;
      const n = Number(m[1]);
      if (!m[3] && (sub === "timelapses" ? video.get(n) : captura.get(Number(sub), n))) continue;
      const ruta = path.join(carpeta, sub, nombre);
      try {
        if (statSync(ruta).mtimeMs > limite) continue;
        rmSync(ruta, { force: true });
        borrados.push(nombre);
      } catch {
        // Ya no está.
      }
    }
  }
  return borrados;
}

/** Arranca el planificador: fotos, vídeos pedidos y limpieza. Sin cámaras no hace casi nada. */
export function iniciarCapturas(): void {
  if (global_.__setopsCapturas) return;
  const instancia = randomUUID();
  let ocupado = false;
  let limpieza = 0;
  const vuelta = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      const ahora = Date.now();
      if (!tomarLiderazgo(dbCompartida(), RECURSO_CAMARA, instancia, ahora, CADUCIDAD_MS)) return;
      await hacerCapturas();
      // Sin esperarlo: puede tardar minutos y las fotos no esperan.
      void armarPendiente({ carpeta: carpetaCamara(), libre: () => espacioLibre() >= LIBRE_MINIMO_BYTES });
      if (ahora - limpieza >= LIMPIEZA_MS) {
        limpieza = ahora;
        limpiarArchivos();
      }
    } catch (e) {
      console.error(`[setops] Cámaras: ${(e as Error).message}`);
    } finally {
      ocupado = false;
    }
  };
  setTimeout(vuelta, 0).unref();
  global_.__setopsCapturas = setInterval(vuelta, PERIODO_CAPTURAS_MS);
  global_.__setopsCapturas.unref();
}
