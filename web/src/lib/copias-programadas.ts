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
// Un fallo (carpeta sin permisos, disco lleno) se registra con `console.error` y se ve en
// `/sistema` y en `GET /api/salud`; no toca al recolector.

import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { nombreCopia, volcarBase } from "./copia";
import { db as dbCompartida } from "./db";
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
}

/** Copias de la carpeta (solo las del patrón), de la más antigua a la más reciente. */
export function listarCopias(dir: string): CopiaEnDisco[] {
  return readdirSync(dir)
    .filter((n) => PATRON_COPIA.test(n))
    .sort()
    .map((nombre) => ({ nombre, mtime_s: statSync(path.join(dir, nombre)).mtimeMs / 1000 }));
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
 * Hace una copia en `config.dir` y rota. Devuelve el nombre del archivo creado y los
 * borrados. Si algo falla lanza, y no deja el temporal.
 */
export function hacerCopiaProgramada(
  config: ConfigCopias,
  o: OpcionesHacerCopia = {},
): { nombre: string; borradas: string[] } {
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
    volcarBase(db, temporal);
    comprobarIntegridad(temporal);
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
}

interface Intento {
  ok: boolean;
  error: string | null;
}

const global_ = globalThis as unknown as {
  __setopsCopias?: NodeJS.Timeout;
  __setopsCopiasIntento?: Intento;
};

/**
 * Estado para `/sistema` y `GET /api/salud`. La última copia sale de la carpeta (vale
 * también en el proceso que no copia); el fallo, del último intento de este proceso.
 */
export function estadoCopias(env: Record<string, string | undefined> = process.env): EstadoCopias {
  let config: ConfigCopias | null;
  try {
    config = leerConfigCopias(env);
  } catch (e) {
    return { configuradas: true, dir: env.SETOPS_COPIAS_DIR?.trim() ?? null, ultima: null, ok: false, error: (e as Error).message };
  }
  if (!config) return { configuradas: false, dir: null, ultima: null, ok: null, error: null };

  let ultima: number | null = null;
  let errorCarpeta: string | null = null;
  try {
    const copias = listarCopias(config.dir);
    ultima = copias.length > 0 ? Math.floor(copias[copias.length - 1].mtime_s) : null;
  } catch (e) {
    errorCarpeta = `no se puede leer la carpeta de copias: ${(e as Error).message}`;
  }
  const intento = global_.__setopsCopiasIntento;
  if (intento) return { configuradas: true, dir: config.dir, ultima, ok: intento.ok, error: intento.error };
  if (errorCarpeta) return { configuradas: true, dir: config.dir, ultima, ok: false, error: errorCarpeta };
  return { configuradas: true, dir: config.dir, ultima, ok: ultima === null ? null : true, error: null };
}

export interface OpcionesVuelta extends OpcionesHacerCopia {
  config: ConfigCopias;
  instancia: string;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
}

/**
 * Una vuelta del planificador: si este proceso tiene (o toma) el cerrojo y toca, copia.
 * Nunca lanza: un fallo se registra y queda en el estado. Devuelve lo que ha hecho.
 */
export function vueltaCopias(o: OpcionesVuelta): "sin-cerrojo" | "no-toca" | "copiada" | "fallo" {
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
    const { nombre, borradas } = hacerCopiaProgramada(o.config, { db, zona, ahora_s });
    global_.__setopsCopiasIntento = { ok: true, error: null };
    // Queda en la actividad (/actividad): la copia en sí no deja rastro en la base.
    anotarSucesoWeb(
      {
        tipo: "copia",
        gravedad: "info",
        mensaje:
          `Copia de seguridad programada hecha: ${nombre}` +
          (borradas.length === 0 ? "" : borradas.length === 1 ? " (borrada la más antigua)" : ` (borradas ${borradas.length} antiguas)`),
        datos: { archivo: nombre, borradas: borradas.length },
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
    const mensaje = (e as Error).message;
    const repetido = global_.__setopsCopiasIntento?.ok === false && global_.__setopsCopiasIntento.error === mensaje;
    global_.__setopsCopiasIntento = { ok: false, error: mensaje };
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

/** Olvida el planificador y el último intento (para tests). */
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
    const mensaje = (e as Error).message;
    global_.__setopsCopiasIntento = { ok: false, error: mensaje };
    console.error(`[setops] ${mensaje} No se hacen copias programadas.`);
    return false;
  }
  if (!config) return false;
  const instancia = randomUUID();
  const vuelta = () => void vueltaCopias({ config, instancia });
  setTimeout(vuelta, 0).unref();
  global_.__setopsCopias = setInterval(vuelta, PERIODO_COPIAS_MS);
  global_.__setopsCopias.unref();
  console.log(
    `[setops] Copias programadas en ${config.dir} a las ${String(config.hora).padStart(2, "0")}:` +
      `${String(config.minuto).padStart(2, "0")}, se guardan ${config.guardar}.`,
  );
  return true;
}
