// Copias de seguridad programadas de la base de datos, apagadas por defecto. Con
// `SETOPS_COPIAS_DIR` definida, una vez al día (a `SETOPS_COPIAS_HORA`, en la zona de
// `SETOPS_TZ`) se hace una copia coherente con `VACUUM INTO` a un archivo temporal de esa
// carpeta, se abre aparte para pasarle `PRAGMA integrity_check` y, si sale bien, se
// renombra a `setops-copia-AAAA-MM-DD-HHMM.db`. Luego se borran las más antiguas hasta
// dejar `SETOPS_COPIAS_GUARDAR`. Solo se borran archivos con ese patrón de nombre.
//
// Si la web estaba apagada a la hora, la copia se hace al arrancar si la última tiene más
// de 24 h. Con dos procesos sobre la misma base (despliegue rodante), solo copia el que
// tiene el cerrojo `copias` de la tabla `lider` (src/lib/lider.ts).
//
// Un fallo (carpeta sin permisos, disco lleno) se registra con `console.error`, se ve en
// `/sistema`, en «Qué toca ahora» del inicio y en `GET /api/salud`, y no toca al recolector.
// El resultado del último intento se guarda en `ajustes_web` (`copias_ultimo_intento`), así
// que lo ve también el proceso que no copia y sobrevive a un reinicio. El primer fallo de
// una racha y la recuperación se avisan por los canales (src/lib/canales-alerta.ts, `tipo:
// "copia"`); los reintentos de cada minuto, no.

import { randomUUID } from "node:crypto";
import { closeSync, createReadStream, fstatSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { canalesDesdeEntorno, describirErrorCanal, type Canal, type Notificacion } from "./canales-alerta";
import { PATRON_COPIA_RESTABLECER, carpetaCopiasRestablecer, nombreCopia } from "./copia";
import { db as dbCompartida } from "./db";
import { modoDemo } from "./demo";
import { copiarBaseEnHilo } from "./disco";
import { tomarLiderazgo } from "./lider";
import { anotarSucesoWeb } from "./sucesos-web";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

export const HORA_POR_DEFECTO = "03:30";
export const GUARDAR_POR_DEFECTO = 14;
/** Cada cuánto se mira si toca copiar. */
export const PERIODO_COPIAS_MS = 60_000;
/** Nombre del recurso en la tabla `lider`. */
export const RECURSO_COPIAS = "copias";
/**
 * Caducidad del cerrojo de las copias: se renueva una vez por minuto, así que tiene que
 * durar más que eso (y que una copia larga).
 */
export const CADUCIDAD_COPIAS_MS = 10 * 60_000;
/** Tras la hora programada, durante este rato aún se hace la copia del día. */
const VENTANA_S = 3600;
const DIA_S = 86_400;

/** Nombres de las copias que se pueden borrar al rotar: los que pone `nombreCopia`. */
export const PATRON_COPIA = /^setops-copia-\d{4}-\d{2}-\d{2}-\d{4}\.db$/;
/** Temporales que deja una copia a medias (la web se paró mientras copiaba). */
const PATRON_TEMPORAL = /^\.setops-copia-temporal-[0-9a-f-]+\.db$/;

export interface ConfigCopias {
  dir: string;
  hora: number;
  minuto: number;
  guardar: number;
}

/**
 * Configuración de las copias programadas, o `null` si no hay `SETOPS_COPIAS_DIR` (no se
 * hace nada). Una hora o un número de copias que no valen son un error: mejor no copiar
 * (ni borrar) que hacerlo con valores que nadie ha pedido.
 */
export function leerConfigCopias(env: Record<string, string | undefined> = process.env): ConfigCopias | null {
  const dir = env.SETOPS_COPIAS_DIR?.trim();
  if (!dir) return null;

  const textoHora = env.SETOPS_COPIAS_HORA?.trim() || HORA_POR_DEFECTO;
  const m = /^(\d{1,2}):(\d{2})$/.exec(textoHora);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    throw new Error(`SETOPS_COPIAS_HORA no vale («${textoHora}»): pon una hora HH:MM, como 03:30.`);
  }

  const textoGuardar = env.SETOPS_COPIAS_GUARDAR?.trim();
  let guardar = GUARDAR_POR_DEFECTO;
  if (textoGuardar) {
    if (!/^\d+$/.test(textoGuardar) || Number(textoGuardar) < 1) {
      throw new Error(`SETOPS_COPIAS_GUARDAR no vale («${textoGuardar}»): pon un número entero de copias, 1 o más.`);
    }
    guardar = Number(textoGuardar);
  }
  return { dir: path.resolve(dir), hora: Number(m[1]), minuto: Number(m[2]), guardar };
}

/** La hora programada más reciente que no es posterior a `ahora_s` (segundos Unix). */
export function horaProgramadaAnterior(ahora_s: number, hora: number, minuto: number, zona: string): number {
  const p = partesLocales(Math.floor(ahora_s), zona);
  const hoy = instanteLocal(p.anio, p.mes, p.dia, hora, zona) + minuto * 60;
  return hoy <= ahora_s ? hoy : instanteLocal(p.anio, p.mes, p.dia - 1, hora, zona) + minuto * 60;
}

/**
 * ¿Toca copiar? Si no hay ninguna copia, si la última tiene 24 h o más (la web estaba
 * apagada a la hora), o si acaba de pasar la hora programada y la última es de antes.
 */
export function tocaCopia(ultima_s: number | null, ahora_s: number, programada_s: number): boolean {
  if (ultima_s === null) return true;
  if (ahora_s - ultima_s >= DIA_S) return true;
  return ultima_s < programada_s && ahora_s - programada_s < VENTANA_S;
}

export interface CopiaEnDisco {
  nombre: string;
  /** Hora de escritura, segundos Unix. */
  mtime_s: number;
  /** Tamaño en bytes. */
  tamano: number;
}

/** Copias de la carpeta (solo las del patrón), de la más antigua a la más reciente. */
export function listarCopias(dir: string): CopiaEnDisco[] {
  return readdirSync(dir)
    .filter((n) => PATRON_COPIA.test(n))
    .sort()
    .flatMap((nombre) => {
      try {
        const st = statSync(path.join(dir, nombre));
        return st.isFile() ? [{ nombre, mtime_s: st.mtimeMs / 1000, tamano: st.size }] : [];
      } catch {
        // Borrada entre leer la carpeta y mirarla (otro proceso rotando).
        return [];
      }
    });
}

/** Borra las copias más antiguas hasta dejar `guardar`. Devuelve los nombres borrados. */
export function rotarCopias(dir: string, guardar: number): string[] {
  const copias = listarCopias(dir);
  const sobran = copias.slice(0, Math.max(0, copias.length - guardar));
  for (const c of sobran) rmSync(path.join(dir, c.nombre), { force: true });
  return sobran.map((c) => c.nombre);
}

/** Pasa `PRAGMA integrity_check` a la base de `ruta`, abierta aparte y solo para leer. */
export function comprobarIntegridad(ruta: string): void {
  const copia = new DatabaseSync(ruta, { readOnly: true });
  try {
    const filas = copia.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    const mensajes = filas.map((f) => f.integrity_check);
    if (mensajes.length !== 1 || mensajes[0] !== "ok") {
      throw new Error(`la copia no pasa la comprobación de integridad: ${mensajes.slice(0, 3).join("; ")}`);
    }
  } finally {
    copia.close();
  }
}

export interface OpcionesHacerCopia {
  db?: DatabaseSync;
  zona?: string;
  ahora_s?: number;
}

/**
 * Hace una copia en `config.dir`, en otro hilo para no parar la web (src/lib/disco.ts), y rota. Devuelve el nombre del archivo creado y los
 * borrados. Si algo falla lanza, y no deja el temporal.
 */
export async function hacerCopiaProgramada(
  config: ConfigCopias,
  o: OpcionesHacerCopia = {},
): Promise<{ nombre: string; borradas: string[] }> {
  const db = o.db ?? dbCompartida();
  const zona = o.zona ?? zonaHoraria();
  const ahora_s = o.ahora_s ?? Date.now() / 1000;
  mkdirSync(config.dir, { recursive: true });

  // Temporales de una copia que se cortó (la web se paró a medias): son nuestros por el nombre.
  for (const n of readdirSync(config.dir)) {
    if (PATRON_TEMPORAL.test(n)) rmSync(path.join(config.dir, n), { force: true });
  }

  const temporal = path.join(config.dir, `.setops-copia-temporal-${randomUUID()}.db`);
  const nombre = nombreCopia(ahora_s, zona);
  try {
    await copiarBaseEnHilo(db, temporal, true);
    renameSync(temporal, path.join(config.dir, nombre));
  } catch (e) {
    rmSync(temporal, { force: true });
    throw e;
  }
  return { nombre, borradas: rotarCopias(config.dir, config.guardar) };
}

export interface EstadoCopias {
  /** Si hay `SETOPS_COPIAS_DIR`. */
  configuradas: boolean;
  /** Carpeta de destino, si están configuradas. */
  dir: string | null;
  /** Hora de la copia más reciente de la carpeta (segundos Unix), o `null` si no hay. */
  ultima: number | null;
  /** Si el último intento salió bien; `null` si aún no se ha intentado ni hay copias. */
  ok: boolean | null;
  /** Mensaje del último fallo, si el último intento falló. */
  error: string | null;
  /** Desde cuándo falla (segundos Unix): el primer fallo de la racha en curso. */
  fallandoDesde: number | null;
}

/** Resultado del último intento, tal como se guarda en `ajustes_web`. */
export interface IntentoCopia {
  ok: boolean;
  error: string | null;
  /** Hora del intento, segundos Unix. */
  ts: number;
  /** Primer fallo de la racha en curso; `null` si salió bien. */
  desde: number | null;
  /** Carpeta en la que se intentó: si cambia `SETOPS_COPIAS_DIR`, el intento viejo no cuenta. */
  dir: string;
}

/** Clave de `ajustes_web` con el último intento (JSON de `IntentoCopia`). */
export const AJUSTE_INTENTO_COPIAS = "copias_ultimo_intento";

const global_ = globalThis as unknown as {
  __setopsCopias?: NodeJS.Timeout;
  /** Copia en memoria del último intento, por si la base no deja escribirlo (disco lleno). */
  __setopsCopiasIntento?: IntentoCopia;
};

function esIntento(v: unknown): v is IntentoCopia {
  const i = v as IntentoCopia | null;
  return (
    typeof i === "object" &&
    i !== null &&
    typeof i.ok === "boolean" &&
    typeof i.ts === "number" &&
    typeof i.dir === "string" &&
    (i.error === null || typeof i.error === "string") &&
    (i.desde === null || typeof i.desde === "number")
  );
}

/**
 * El último intento: el más reciente entre el guardado en la base y el que recuerda este
 * proceso (que solo va por delante si no se pudo escribir). `null` si no hay ninguno.
 */
export function leerIntentoCopia(db: DatabaseSync = dbCompartida()): IntentoCopia | null {
  let guardado: IntentoCopia | null = null;
  try {
    const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_INTENTO_COPIAS) as { valor: string } | undefined;
    const v = f ? (JSON.parse(f.valor) as unknown) : null;
    guardado = esIntento(v) ? v : null;
  } catch {
    // Base que no responde o valor roto: vale el de memoria.
  }
  const enMemoria = global_.__setopsCopiasIntento ?? null;
  if (!guardado) return enMemoria;
  if (!enMemoria) return guardado;
  return enMemoria.ts > guardado.ts ? enMemoria : guardado;
}

/** Guarda el último intento en la base y en la memoria del proceso. Nunca lanza. */
export function guardarIntentoCopia(intento: IntentoCopia, db: DatabaseSync = dbCompartida()): void {
  global_.__setopsCopiasIntento = intento;
  try {
    db.prepare(
      `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
    ).run(AJUSTE_INTENTO_COPIAS, JSON.stringify(intento), Math.floor(intento.ts));
  } catch (e) {
    console.error(`[setops] No se ha podido guardar el resultado de la copia programada: ${(e as Error).message}`);
  }
}

/**
 * Estado para `/sistema`, «Qué toca ahora» y `GET /api/salud`. La última copia sale de la
 * carpeta y el último intento de `ajustes_web`: valen también en el proceso que no copia.
 */
export function estadoCopias(
  env: Record<string, string | undefined> = process.env,
  db: DatabaseSync | null = null,
): EstadoCopias {
  let config: ConfigCopias | null;
  try {
    config = leerConfigCopias(env);
  } catch (e) {
    return {
      configuradas: true,
      dir: env.SETOPS_COPIAS_DIR?.trim() ?? null,
      ultima: null,
      ok: false,
      error: (e as Error).message,
      fallandoDesde: null,
    };
  }
  if (!config) return { configuradas: false, dir: null, ultima: null, ok: null, error: null, fallandoDesde: null };

  let ultima: number | null = null;
  let errorCarpeta: string | null = null;
  try {
    const copias = listarCopias(config.dir);
    ultima = copias.length > 0 ? Math.floor(copias[copias.length - 1].mtime_s) : null;
  } catch (e) {
    errorCarpeta = `no se puede leer la carpeta de copias: ${(e as Error).message}`;
  }
  let intento: IntentoCopia | null = null;
  try {
    intento = leerIntentoCopia(db ?? dbCompartida());
  } catch {
    // Sin base: solo lo que dice la carpeta.
  }
  if (intento && intento.dir === config.dir) {
    return {
      configuradas: true,
      dir: config.dir,
      ultima,
      ok: intento.ok,
      error: intento.error,
      fallandoDesde: intento.ok ? null : (intento.desde ?? intento.ts),
    };
  }
  if (errorCarpeta) return { configuradas: true, dir: config.dir, ultima, ok: false, error: errorCarpeta, fallandoDesde: null };
  return { configuradas: true, dir: config.dir, ultima, ok: ultima === null ? null : true, error: null, fallandoDesde: null };
}

// ------------------------------------------------------------------ avisos por los canales

/** Intentos por canal de un aviso de copia, y la espera entre ellos. */
const INTENTOS_AVISO = 3;
const ESPERA_REINTENTO_AVISO_MS = 30_000;
const TIMEOUT_CANAL_MS = 10_000;

/**
 * La notificación `tipo: "copia"`: `fallida` en el primer fallo de una racha, `recuperada`
 * cuando vuelve a salir una copia. Lleva el motivo del fallo (va a los canales de la propia
 * persona) y la ruta de /sistema, donde están las copias.
 */
export function notificacionCopia(
  aviso: { estado: "fallida"; error: string } | { estado: "recuperada"; archivo: string },
  ahora_ms: number,
): Notificacion {
  const ts = new Date(ahora_ms).toISOString();
  if (aviso.estado === "fallida") {
    return {
      tipo: "copia",
      gravedad: "grave",
      titulo: "La copia de seguridad ha fallado",
      mensaje: `No se pudo hacer la copia de seguridad programada: ${aviso.error}. Se reintenta sola; mira «Sistema».`,
      ts,
      alerta: null,
      estacion: null,
      copia: { estado: "fallida", error: aviso.error, archivo: null, ruta: "/sistema#copia" },
    };
  }
  return {
    tipo: "copia",
    gravedad: "aviso",
    titulo: "Las copias de seguridad vuelven a funcionar",
    mensaje: `Copia de seguridad programada hecha: ${aviso.archivo}.`,
    ts,
    alerta: null,
    estacion: null,
    copia: { estado: "recuperada", error: null, archivo: aviso.archivo, ruta: "/sistema#copia" },
  };
}

export interface OpcionesAvisoCopia {
  canales?: Canal[];
  fetch?: typeof fetch;
  /** Espera entre reintentos, sustituible en los tests. */
  esperar?: (ms: number) => Promise<void>;
}

/**
 * Envía un aviso de copia por todos los canales a la vez, con tres intentos por canal.
 * Nunca lanza: devuelve los canales que no lo recibieron y su motivo (sin la dirección).
 */
export async function enviarAvisoCopia(n: Notificacion, o: OpcionesAvisoCopia = {}): Promise<{ canal: string; error: string }[]> {
  const canales = o.canales ?? canalesDesdeEntorno().canales;
  const fetch_ = o.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
  const esperar = o.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref()));
  const fallos: { canal: string; error: string }[] = [];
  await Promise.all(
    canales.map(async (canal) => {
      let error = "";
      for (let intento = 1; intento <= INTENTOS_AVISO; intento++) {
        try {
          await canal.enviar(n, { fetch: fetch_, timeoutMs: TIMEOUT_CANAL_MS });
          return;
        } catch (e) {
          error = describirErrorCanal(e, TIMEOUT_CANAL_MS);
          console.error(
            `[setops] Copias: no se ha podido avisar por ${canal.nombre} (intento ${intento} de ${INTENTOS_AVISO}): ${error}.`,
          );
          if (intento < INTENTOS_AVISO) await esperar(ESPERA_REINTENTO_AVISO_MS * intento);
        }
      }
      fallos.push({ canal: canal.nombre, error });
    }),
  );
  return fallos;
}

export interface OpcionesVuelta extends OpcionesHacerCopia {
  config: ConfigCopias;
  instancia: string;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  /**
   * Quien manda el aviso del primer fallo y de la recuperación. Por defecto, por los canales
   * del entorno y sin esperar (la vuelta no se bloquea por un canal lento).
   */
  notificar?: (n: Notificacion) => void;
}

function notificarPorCanales(n: Notificacion): void {
  void enviarAvisoCopia(n).catch((e: unknown) => console.error(`[setops] Copias: fallo al avisar: ${(e as Error).message}`));
}

/**
 * Una vuelta del planificador: si este proceso tiene (o toma) el cerrojo y toca, copia.
 * Nunca lanza: un fallo se registra y queda en el estado. Devuelve lo que ha hecho.
 */
export async function vueltaCopias(o: OpcionesVuelta): Promise<"sin-cerrojo" | "no-toca" | "copiada" | "fallo"> {
  const db = o.db ?? dbCompartida();
  const ahora_ms = (o.ahora ?? Date.now)();
  const ahora_s = o.ahora_s ?? ahora_ms / 1000;
  const zona = o.zona ?? zonaHoraria();
  try {
    if (!tomarLiderazgo(db, RECURSO_COPIAS, o.instancia, ahora_ms, CADUCIDAD_COPIAS_MS)) return "sin-cerrojo";
    let ultima: number | null = null;
    try {
      const copias = listarCopias(o.config.dir);
      ultima = copias.length > 0 ? copias[copias.length - 1].mtime_s : null;
    } catch {
      // Carpeta que aún no existe: se crea al copiar (y si no se puede, ese es el fallo).
    }
    const programada = horaProgramadaAnterior(ahora_s, o.config.hora, o.config.minuto, zona);
    if (!tocaCopia(ultima, ahora_s, programada)) return "no-toca";
    const { nombre, borradas } = await hacerCopiaProgramada(o.config, { db, zona, ahora_s });
    const antes = intentoAnterior(db, o.config.dir);
    const recuperada = antes?.ok === false;
    guardarIntentoCopia({ ok: true, error: null, ts: ahora_s, desde: null, dir: o.config.dir }, db);
    if (recuperada) {
      (o.notificar ?? notificarPorCanales)(
        notificacionCopia({ estado: "recuperada", archivo: nombre }, ahora_s * 1000),
      );
    }
    // Queda en la actividad (/actividad): la copia en sí no deja rastro en la base.
    anotarSucesoWeb(
      {
        tipo: "copia",
        gravedad: "info",
        mensaje:
          `Copia de seguridad programada hecha: ${nombre}` +
          (borradas.length === 0 ? "" : borradas.length === 1 ? " (borrada la más antigua)" : ` (borradas ${borradas.length} antiguas)`) +
          (recuperada ? "; vuelven a funcionar tras fallar" : ""),
        datos: { archivo: nombre, borradas: borradas.length, ...(recuperada ? { recuperada: true } : {}) },
      },
      ahora_s,
      db,
    );
    console.log(
      `[setops] Copia de la base de datos en ${path.join(o.config.dir, nombre)}` +
        (borradas.length > 0 ? `; borradas ${borradas.length} antiguas.` : "."),
    );
    return "copiada";
  } catch (e) {
    // El temporal lleva un nombre aleatorio: sin quitarlo, cada reintento sería un motivo
    // «nuevo» y la actividad apuntaría un fallo por minuto.
    const mensaje = (e as Error).message.replace(/\.setops-copia-temporal-[0-9a-f-]+\.db/g, ".setops-copia-temporal.db");
    const antes = intentoAnterior(db, o.config.dir);
    const enRacha = antes?.ok === false;
    const repetido = enRacha && antes.error === mensaje;
    guardarIntentoCopia({ ok: false, error: mensaje, ts: ahora_s, desde: enRacha ? (antes.desde ?? antes.ts) : ahora_s, dir: o.config.dir }, db);
    // Por los canales, solo el primer fallo de la racha (aunque cambie el motivo): se
    // reintenta cada minuto y no se avisa en cada vuelta. La racha sobrevive a un reinicio.
    if (!enRacha) (o.notificar ?? notificarPorCanales)(notificacionCopia({ estado: "fallida", error: mensaje }, ahora_s * 1000));
    // Se reintenta cada minuto: a la actividad va el primer fallo, no uno por vuelta.
    if (!repetido) {
      anotarSucesoWeb(
        { tipo: "copia_fallida", gravedad: "grave", mensaje: `No se pudo hacer la copia de seguridad programada: ${mensaje}`, datos: { error: mensaje } },
        ahora_s,
        db,
      );
    }
    console.error(`[setops] No se pudo hacer la copia programada de la base de datos en ${o.config.dir}:`, e);
    return "fallo";
  }
}

// ------------------------------------------------------------------ descarga de una copia

const sinCache = { "Cache-Control": "no-store" };

/**
 * Respuesta de `GET /api/copia/<nombre>`: una de las copias programadas de la carpeta, como
 * descarga. Solo sirve nombres con el patrón de `nombreCopia` (sin barras ni `..`, que el
 * patrón no admite) y solo dentro de `SETOPS_COPIAS_DIR`, o las de antes de restablecer, junto a la base; cualquier otro nombre, o una copia
 * que ya no está, da 404. En la demo, 403. La sesión la comprueba la ruta.
 */
export function respuestaCopiaGuardada(nombre: string, env: Record<string, string | undefined> = process.env): Response {
  if (modoDemo(env)) {
    return Response.json({ error: "demo", mensaje: "En la demo no se descargan las copias de la base de datos." }, { status: 403, headers: sinCache });
  }
  const noEsta = () => Response.json({ error: "no_encontrada", mensaje: "No hay ninguna copia con ese nombre." }, { status: 404, headers: sinCache });
  let dir: string | null = null;
  if (PATRON_COPIA_RESTABLECER.test(nombre)) {
    dir = path.resolve(carpetaCopiasRestablecer());
  } else if (PATRON_COPIA.test(nombre)) {
    try {
      dir = leerConfigCopias(env)?.dir ?? null;
    } catch {
      dir = null;
    }
  }
  if (dir === null) return noEsta();
  const ruta = path.join(dir, nombre);
  // Redundante con el patrón, pero barato: la ruta tiene que quedar justo dentro de la carpeta.
  if (path.dirname(path.resolve(ruta)) !== dir || path.basename(ruta) !== nombre) return noEsta();
  // Se abre antes de responder: si la rotación la borra mientras se descarga, se sigue
  // leyendo por el descriptor.
  let fd: number;
  try {
    fd = openSync(ruta, "r");
  } catch {
    return noEsta();
  }
  let tamano: number;
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error("no es un archivo");
    tamano = st.size;
  } catch {
    closeSync(fd);
    return noEsta();
  }
  const cuerpo = Readable.toWeb(createReadStream("", { fd, autoClose: true })) as ReadableStream<Uint8Array>;
  return new Response(cuerpo, {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Length": String(tamano),
      "Content-Disposition": `attachment; filename="${nombre}"`,
      ...sinCache,
    },
  });
}

/** El intento anterior en la misma carpeta; el de otra carpeta no cuenta. */
function intentoAnterior(db: DatabaseSync, dir: string): IntentoCopia | null {
  const i = leerIntentoCopia(db);
  return i && i.dir === dir ? i : null;
}

/** Olvida el planificador y el último intento de la memoria (para tests). */
export function reiniciarCopiasProgramadas(): void {
  if (global_.__setopsCopias) clearInterval(global_.__setopsCopias);
  global_.__setopsCopias = undefined;
  global_.__setopsCopiasIntento = undefined;
}

/** Si el planificador está en marcha en este proceso. */
export function copiasProgramadasActivas(): boolean {
  return global_.__setopsCopias !== undefined;
}

/**
 * Arranca el planificador: una vuelta nada más arrancar y otra cada minuto. Sin
 * `SETOPS_COPIAS_DIR` no hace nada (ni temporizador ni archivos) y devuelve `false`.
 */
export function iniciarCopiasProgramadas(env: Record<string, string | undefined> = process.env): boolean {
  if (global_.__setopsCopias) return true;
  let config: ConfigCopias | null;
  try {
    config = leerConfigCopias(env);
  } catch (e) {
    // `estadoCopias` lo vuelve a leer del entorno y lo enseña en /sistema.
    console.error(`[setops] ${(e as Error).message} No se hacen copias programadas.`);
    return false;
  }
  if (!config) return false;
  const instancia = randomUUID();
  let ocupado = false;
  const vuelta = async () => {
    // Una copia grande en un disco lento dura más que el minuto entre vuelta y vuelta.
    if (ocupado) return;
    ocupado = true;
    try {
      await vueltaCopias({ config, instancia });
    } finally {
      ocupado = false;
    }
  };
  setTimeout(vuelta, 0).unref();
  global_.__setopsCopias = setInterval(vuelta, PERIODO_COPIAS_MS);
  global_.__setopsCopias.unref();
  console.log(
    `[setops] Copias programadas en ${config.dir} a las ${String(config.hora).padStart(2, "0")}:` +
      `${String(config.minuto).padStart(2, "0")}, se guardan ${config.guardar}.`,
  );
  return true;
}
