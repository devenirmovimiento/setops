// El timelapse de un cultivo: un vídeo MP4 (H.264) con las fotos automáticas de su caja, hecho
// con ffmpeg, que va en las imágenes de Docker (web/docker/ffmpeg.sh); en una instalación con
// Node hay que tenerlo en el PATH. Se piden desde «Fotos» del cultivo, o solos al cerrarlo
// (src/lib/capturas-cultivo.ts), y los arma de uno en uno el planificador de
// src/lib/capturas.ts, con poca prioridad: la web suele ir en una máquina pequeña.

import { spawn } from "node:child_process";
import { mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DatabaseSync } from "node:sqlite";
import { capturasDeCultivo, type Captura } from "./capturas-cultivo";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";
import { MIN_FOTOS_TIMELAPSE } from "./timelapse-opciones";

export interface Timelapse {
  id: number;
  cultivo_id: number;
  creado_en: number;
  estado: "pendiente" | "haciendo" | "listo" | "error";
  fps: number;
  alto: number;
  fotos: number;
  bytes: number;
  error: string | null;
}

/** Un vídeo que tarda más que esto se da por perdido. */
const PLAZO_MS = 3 * 3_600_000;

export function rutaTimelapse(id: number, carpeta: string): string {
  return path.join(carpeta, "timelapses", `${id}.mp4`);
}

export function timelapsesDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): Timelapse[] {
  return db.prepare("SELECT * FROM timelapses WHERE cultivo_id = ? ORDER BY id DESC").all(cultivoId) as unknown as Timelapse[];
}

export function buscarTimelapse(id: number, db: DatabaseSync = dbCompartida()): Timelapse | null {
  return (db.prepare("SELECT * FROM timelapses WHERE id = ?").get(id) as unknown as Timelapse | undefined) ?? null;
}

/** Borra el vídeo; las fotos se quedan. Devuelve el cultivo, o `null` si ya no estaba. */
export function eliminarTimelapse(id: number, carpeta: string, db: DatabaseSync = dbCompartida()): number | null {
  const t = buscarTimelapse(id, db);
  if (!t) return null;
  db.prepare("DELETE FROM timelapses WHERE id = ?").run(id);
  rmSync(rutaTimelapse(id, carpeta), { force: true });
  return t.cultivo_id;
}

/** Medidas del vídeo: el alto pedido con la proporción de la foto, sin ampliarla y en pares (H.264). */
export function medidasVideo(foto: Pick<Captura, "ancho" | "alto">, altoPedido: number): { ancho: number; alto: number } {
  const alto = Math.min(altoPedido, foto.alto);
  const par = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { ancho: par((foto.ancho * alto) / foto.alto), alto: par(alto) };
}

export function argumentosFfmpeg(o: { fps: number; ancho: number; alto: number; salida: string }): string[] {
  // Todas al mismo tamaño aunque se cambiara de cámara a medias: encajadas, con franjas negras.
  const filtro = [
    `scale=${o.ancho}:${o.alto}:force_original_aspect_ratio=decrease:out_range=tv`,
    `pad=${o.ancho}:${o.alto}:(ow-iw)/2:(oh-ih)/2`,
    "setsar=1",
    "format=yuv420p",
  ].join(",");
  return [
    "-hide_banner", "-loglevel", "error", "-y",
    // Poca memoria, que la web suele ir en una Raspberry: sin hilos por foto entera ni fotos en
    // espera, un vídeo 4K pasa de 910 a 430 MB, y tarda lo mismo.
    "-threads", "1", "-filter_threads", "1",
    "-f", "image2pipe", "-framerate", String(o.fps), "-c:v", "mjpeg", "-i", "pipe:0",
    "-vf", filtro,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-threads", "2", "-x264-params", "rc-lookahead=5:sync-lookahead=0:sliced-threads=1:bframes=0",
    // El índice delante: el navegador empieza a verlo sin bajarlo entero.
    "-movflags", "+faststart", "-f", "mp4", o.salida,
  ];
}

/** Pasa las fotos a ffmpeg una detrás de otra. Las que falten en el disco se saltan. Devuelve cuántas van. */
export async function hacerVideo(fotos: string[], args: string[], ejecutable = "ffmpeg"): Promise<number> {
  const hijo = spawn(ejecutable, args, { stdio: ["pipe", "ignore", "pipe"], timeout: PLAZO_MS, killSignal: "SIGKILL" });
  let salidaError = "";
  hijo.stderr.on("data", (d: Buffer) => (salidaError = (salidaError + d.toString()).slice(-2000)));
  const fin = new Promise<void>((bien, mal) => {
    hijo.on("error", (e: NodeJS.ErrnoException) =>
      mal(new Error(e.code === "ENOENT" ? "Falta ffmpeg en el equipo de la web: instálalo y vuelve a crear el vídeo." : e.message)),
    );
    hijo.on("close", (codigo) =>
      codigo === 0 ? bien() : mal(new Error(`ffmpeg no ha podido hacer el vídeo: ${salidaError.trim().split("\n").at(-1) || "se ha cortado"}`)),
    );
  });
  try {
    if (hijo.pid) os.setPriority(hijo.pid, 19);
  } catch {
    // Sin permiso para cambiarla: va con la normal.
  }
  let van = 0;
  async function* leer() {
    for (const f of fotos) {
      let datos: Buffer;
      try {
        datos = await readFile(f);
      } catch {
        continue;
      }
      van++;
      yield datos;
    }
  }
  // Si ffmpeg se cae a medias, la tubería falla también; el motivo que vale es el suyo.
  await Promise.all([fin, pipeline(Readable.from(leer()), hijo.stdin).catch(() => {})]);
  return van;
}

export interface OpcionesTimelapse {
  carpeta: string;
  db?: DatabaseSync;
  /** Si queda sitio en el disco. */
  libre?: () => boolean;
  ejecutable?: string;
}

let armando = false;

/** Arma el siguiente vídeo pedido, si no hay otro en marcha. Nunca lanza: el fallo queda en su fila. */
export async function armarPendiente(o: OpcionesTimelapse): Promise<number | null> {
  if (armando) return null;
  armando = true;
  try {
    const db = o.db ?? dbCompartida();
    // Aquí no hay ninguno en marcha: uno «haciendo» es de antes de un reinicio. No se repite
    // solo, por si fue él quien tiró la web (poca memoria).
    db.prepare("UPDATE timelapses SET estado = 'error', error = ? WHERE estado = 'haciendo'").run(
      "La web se reinició mientras se hacía: vuelve a crearlo.",
    );
    const t = db.prepare("SELECT * FROM timelapses WHERE estado = 'pendiente' ORDER BY id LIMIT 1").get() as unknown as Timelapse | undefined;
    if (!t) return null;
    const destino = rutaTimelapse(t.id, o.carpeta);
    const temporal = `${destino}.en-curso.tmp`;
    db.prepare("UPDATE timelapses SET estado = 'haciendo' WHERE id = ?").run(t.id);
    avisarCambio({ tipo: "evento", cultivo: t.cultivo_id });
    try {
      if (o.libre && !o.libre()) throw new Error("Queda menos de 1 GB libre en el disco.");
      const fotos = capturasDeCultivo(t.cultivo_id, db);
      if (fotos.length < MIN_FOTOS_TIMELAPSE) throw new Error(`Hacen falta al menos ${MIN_FOTOS_TIMELAPSE} fotos.`);
      mkdirSync(path.dirname(destino), { recursive: true });
      const medidas = medidasVideo(fotos[0], t.alto);
      const van = await hacerVideo(
        fotos.map((f) => path.join(o.carpeta, String(f.estacion_id), `${f.ts}.jpg`)),
        argumentosFfmpeg({ fps: t.fps, ...medidas, salida: temporal }),
        o.ejecutable,
      );
      renameSync(temporal, destino);
      db.prepare("UPDATE timelapses SET estado = 'listo', fotos = ?, bytes = ?, error = NULL WHERE id = ?").run(van, statSync(destino).size, t.id);
      // Lo han borrado mientras se hacía.
      if (!buscarTimelapse(t.id, db)) rmSync(destino, { force: true });
    } catch (e) {
      rmSync(temporal, { force: true });
      const error = (e as Error).message;
      console.error(`[setops] Timelapse ${t.id}: ${error}`);
      db.prepare("UPDATE timelapses SET estado = 'error', error = ? WHERE id = ?").run(error, t.id);
    }
    avisarCambio({ tipo: "evento", cultivo: t.cultivo_id });
    return t.id;
  } catch (e) {
    console.error(`[setops] Timelapses: ${(e as Error).message}`);
    return null;
  } finally {
    armando = false;
  }
}
