// Resumen diario de tareas por los canales de alerta (src/lib/canales-alerta.ts): una vez al
// día, a la hora elegida en /sistema, las tareas vencidas y las de hoy (src/lib/tareas.ts).
//
// - Está apagado mientras no se elija una hora; la hora se guarda en `ajustes_web`
//   (`resumen_tareas_hora`, de 0 a 23, en la zona de la web) y se cambia sin reiniciar.
// - Sale una sola vez por día: el último día tratado (`resumen_tareas_ultimo`, `AAAA-MM-DD`)
//   se apunta con una sola sentencia condicional antes de enviar, bajo el cerrojo de
//   src/lib/lider.ts, como el informe semanal. Si la web estaba apagada a esa hora, sale al
//   arrancar, ese mismo día.
// - Solo si hay algo que decir: si a esa hora no hay ninguna vencida ni para hoy, no se manda
//   nada y el día queda tratado (no vuelve a mirar hasta mañana).
// - Al elegir una hora que hoy ya ha pasado, el primero sale mañana.
// - Sin canales configurados no hace nada.
// - Lo que no sale por un canal tras tres intentos se reintenta en las vueltas siguientes,
//   con espera creciente, hasta el final de ese día; al acabarse, queda un suceso en la
//   actividad (src/lib/envios-pendientes.ts). El reintento manda las tareas de ese momento.

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { canalesDesdeEntorno, describirErrorCanal, type Canal, type Notificacion } from "./canales-alerta";
import { db as dbCompartida } from "./db";
import { apuntarPendientes, leerPendientes, reintentarPendientes, type EnvioSinEntregar } from "./envios-pendientes";
import { soltarLiderazgo, tomarLiderazgo } from "./lider";
import { fechaParaCampo, tareasQueTocan, textoVence, urgencia, type TareaConNombres } from "./tareas";
import { partesLocales, zonaHoraria } from "./zona-horaria";

/** Clave de `ajustes_web` con la hora del resumen (`0`–`23`); sin ella, apagado. */
export const AJUSTE_HORA_RESUMEN = "resumen_tareas_hora";
/** Clave de `ajustes_web` con el último día tratado (`AAAA-MM-DD`). */
export const AJUSTE_ULTIMO_RESUMEN = "resumen_tareas_ultimo";
/** Recurso del cerrojo (tabla `lider`) mientras se envía. */
export const RECURSO_RESUMEN = "resumen_tareas";
/** Clave de `ajustes_web` con los canales por los que el resumen del día aún no ha salido. */
export const AJUSTE_RESUMEN_PENDIENTE = "resumen_tareas_pendiente";
/** Cada cuánto mira el planificador si toca enviar. */
export const PERIODO_RESUMEN_MS = 60_000;
/** Tareas que se nombran una a una en el mensaje; del resto, solo cuántas. */
export const TAREAS_EN_EL_RESUMEN = 15;
const INTENTOS = 3;
const ESPERA_REINTENTO_MS = 30_000;
const TIMEOUT_CANAL_MS = 10_000;

function leerAjuste(clave: string, db: DatabaseSync): string | null {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(clave) as { valor: string } | undefined;
  return f?.valor ?? null;
}

/** La hora elegida (0–23), o `null` si el resumen está apagado. */
export function leerHoraResumen(db: DatabaseSync = dbCompartida()): number | null {
  const v = leerAjuste(AJUSTE_HORA_RESUMEN, db);
  return v !== null && /^\d{1,2}$/.test(v) && Number(v) <= 23 ? Number(v) : null;
}

/** `AAAA-MM-DD` del día de `ahora_s` en `zona`. */
export function diaDe(ahora_s: number, zona: string): string {
  return fechaParaCampo(ahora_s, zona);
}

/**
 * Apunta `dia` como tratado si no lo estaba ya ni uno posterior. Una sola sentencia: de dos
 * procesos que lo intentan a la vez, solo uno ve `true`.
 */
export function reclamarDia(dia: string, ahora_s: number, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare(
      `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en
       WHERE ajustes_web.valor < excluded.valor`,
    )
    .run(AJUSTE_ULTIMO_RESUMEN, dia, Math.floor(ahora_s));
  return Number(r.changes) > 0;
}

/**
 * Guarda la hora del resumen (`null` lo apaga). Si hoy ya ha pasado esa hora, da el día por
 * tratado: el primero sale mañana, no al guardar.
 */
export function guardarHoraResumen(
  hora: number | null,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): void {
  if (hora !== null && (!Number.isInteger(hora) || hora < 0 || hora > 23)) throw new RangeError("La hora va de 0 a 23.");
  if (hora === null) {
    // Apagarlo también olvida lo que quedara por reintentar.
    db.prepare("DELETE FROM ajustes_web WHERE clave IN (?, ?)").run(AJUSTE_HORA_RESUMEN, AJUSTE_RESUMEN_PENDIENTE);
    return;
  }
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_HORA_RESUMEN, String(hora), ahora_s);
  if (partesLocales(ahora_s, zona).hora >= hora) reclamarDia(diaDe(ahora_s, zona), ahora_s, db);
}

/** «08:00». */
export function textoHora(hora: number): string {
  return `${String(hora).padStart(2, "0")}:00`;
}

/** Título y texto del resumen, o `null` si no hay ninguna vencida ni para hoy. */
export function textoResumenDiario(
  tareas: TareaConNombres[],
  ahora_s: number,
  zona: string,
): { titulo: string; mensaje: string; vencidas: number; hoy: number } | null {
  const vencidas = tareas.filter((t) => urgencia(t, ahora_s, zona) === "vencida").length;
  const hoy = tareas.filter((t) => urgencia(t, ahora_s, zona) === "hoy").length;
  if (vencidas + hoy === 0) return null;
  const partes = [
    vencidas > 0 ? (vencidas === 1 ? "1 vencida" : `${vencidas} vencidas`) : "",
    hoy > 0 ? `${hoy} para hoy` : "",
  ].filter(Boolean);
  const lineas = tareas
    .slice(0, TAREAS_EN_EL_RESUMEN)
    .map((t) => {
      const de = t.cultivo_nombre ?? t.estacion_nombre;
      return `- ${t.titulo} (${textoVence(t, ahora_s, zona)})${de ? ` · ${de}` : ""}`;
    });
  if (tareas.length > TAREAS_EN_EL_RESUMEN) {
    const resto = tareas.length - TAREAS_EN_EL_RESUMEN;
    lineas.push(resto === 1 ? "- y 1 más" : `- y ${resto} más`);
  }
  return { titulo: `Tareas: ${partes.join(" y ")}`, mensaje: lineas.join("\n"), vencidas, hoy };
}

/** La notificación `tipo: "tareas"` del día, o `null` si no hay nada que decir. */
export function notificacionResumen(
  tareas: TareaConNombres[],
  ahora_ms: number,
  zona: string,
): Notificacion | null {
  const ahora_s = Math.floor(ahora_ms / 1000);
  const texto = textoResumenDiario(tareas, ahora_s, zona);
  if (!texto) return null;
  return {
    tipo: "tareas",
    gravedad: "aviso",
    titulo: texto.titulo,
    mensaje: texto.mensaje,
    ts: new Date(ahora_ms).toISOString(),
    alerta: null,
    estacion: null,
    tareas: { dia: diaDe(ahora_s, zona), vencidas: texto.vencidas, hoy: texto.hoy, ruta: "/tareas" },
  };
}

export type ResultadoResumen =
  | { estado: "apagado" | "sin_canales" | "fuera_de_hora" }
  | { estado: "ya_enviado" | "otro_proceso" | "nada_que_decir"; dia: string }
  | { estado: "enviado"; dia: string; tareas: number; fallos: { canal: string; error: string }[] }
  | { estado: "reintentado"; dia: string; entregados: string[]; quedan: string[] }
  | { estado: "abandonado"; dia: string; canales: string[] };

export interface OpcionesResumen {
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  /** Canales; por defecto, los del entorno. */
  canales?: Canal[];
  fetch?: typeof fetch;
  zona?: string;
  instancia?: string;
  /** Espera entre reintentos, sustituible en los tests. */
  esperar?: (ms: number) => Promise<void>;
}

export class PlanificadorResumenTareas {
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private readonly canales: Canal[];
  private readonly fetch_: typeof fetch;
  private readonly zona: () => string;
  readonly instancia: string;
  private readonly esperar: (ms: number) => Promise<void>;
  private temporizador: NodeJS.Timeout | null = null;
  private enCurso: Promise<ResultadoResumen> | null = null;

  constructor(opciones: OpcionesResumen = {}) {
    this.db = opciones.db ? () => opciones.db! : dbCompartida;
    this.ahora = opciones.ahora ?? Date.now;
    this.canales = opciones.canales ?? canalesDesdeEntorno().canales;
    this.fetch_ = opciones.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.zona = opciones.zona ? () => opciones.zona! : zonaHoraria;
    this.instancia = opciones.instancia ?? randomUUID();
    this.esperar = opciones.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Una vuelta: si es la hora y nadie lo ha hecho hoy, manda el resumen. */
  vuelta(): Promise<ResultadoResumen> {
    this.enCurso ??= this.hacerVuelta().finally(() => {
      this.enCurso = null;
    });
    return this.enCurso;
  }

  private async hacerVuelta(): Promise<ResultadoResumen> {
    const db = this.db();
    const hora = leerHoraResumen(db);
    if (hora === null) return { estado: "apagado" };
    if (this.canales.length === 0) return { estado: "sin_canales" };
    const ahora = this.ahora();
    const ahora_s = Math.floor(ahora / 1000);
    const zona = this.zona();
    const reintento = await this.reintentar(diaDe(ahora_s, zona), ahora, zona, db);
    if (reintento) return reintento;
    if (partesLocales(ahora_s, zona).hora < hora) return { estado: "fuera_de_hora" };
    const dia = diaDe(ahora_s, zona);
    const ultimo = leerAjuste(AJUSTE_ULTIMO_RESUMEN, db);
    if (ultimo !== null && ultimo >= dia) return { estado: "ya_enviado", dia };

    if (!tomarLiderazgo(db, RECURSO_RESUMEN, this.instancia, ahora)) return { estado: "otro_proceso", dia };
    try {
      if (!reclamarDia(dia, ahora_s, db)) return { estado: "ya_enviado", dia };
      const tareas = tareasQueTocan(ahora_s, zona, db);
      const n = notificacionResumen(tareas, ahora, zona);
      if (!n) return { estado: "nada_que_decir", dia };
      const fallos: { canal: string; error: string }[] = [];
      await Promise.all(
        this.canales.map(async (canal) => {
          const error = await this.enviar(canal, n);
          if (error) fallos.push({ canal: canal.nombre, error });
        }),
      );
      // Lo que no ha salido se reintenta en las vueltas siguientes, hasta que acabe el día.
      if (fallos.length > 0) apuntarPendientes(AJUSTE_RESUMEN_PENDIENTE, dia, fallos.map((f) => ({ ...f })), Math.floor(this.ahora() / 1000), db);
      console.info(
        `[setops] Resumen de tareas del ${dia}: ${tareas.length} por ${this.canales.map((c) => c.nombre).join(", ")}` +
          (fallos.length > 0 ? `, ${fallos.length} envíos fallidos.` : "."),
      );
      return { estado: "enviado", dia, tareas: tareas.length, fallos };
    } finally {
      try {
        soltarLiderazgo(db, RECURSO_RESUMEN, this.instancia);
      } catch {
        // Caduca solo.
      }
    }
  }

  /**
   * Los canales por los que no salió el resumen: los reintenta si toca, o los abandona con un
   * suceso si ya es otro día. `null` si no había nada que hacer con ellos en esta vuelta.
   */
  private async reintentar(dia: string, ahora: number, zona: string, db: DatabaseSync): Promise<ResultadoResumen | null> {
    const leidos = leerPendientes(AJUSTE_RESUMEN_PENDIENTE, db);
    if (!leidos) return null;
    if (leidos.valor && leidos.valor.periodo === dia && Math.floor(ahora / 1000) < leidos.valor.siguiente_s) return null;
    if (!tomarLiderazgo(db, RECURSO_RESUMEN, this.instancia, ahora)) return null;
    try {
      let n: Notificacion | null | undefined;
      const r = await reintentarPendientes({
        clave: AJUSTE_RESUMEN_PENDIENTE,
        db,
        ahora_s: Math.floor(ahora / 1000),
        periodoVigente: dia,
        canales: this.canales,
        // Las tareas de ahora: si ya no queda ninguna vencida ni para hoy, no se manda.
        componer: () => {
          if (n === undefined) n = notificacionResumen(tareasQueTocan(Math.floor(ahora / 1000), zona, db), ahora, zona);
          return n;
        },
        enviar: (canal, notif) => this.enviar(canal, notif, 1),
        queEs: (periodo) => `el resumen de tareas del ${periodo}`,
      });
      const nombres = (l: EnvioSinEntregar[]) => l.map((e) => e.canal);
      if (r.estado === "reintentado") {
        console.info(
          `[setops] Resumen de tareas del ${r.periodo}: reintento` +
            (r.entregados.length > 0 ? `, entregado por ${nombres(r.entregados).join(", ")}` : "") +
            (r.quedan.length > 0 ? `, aún sin entregar por ${nombres(r.quedan).join(", ")}.` : "."),
        );
        return { estado: "reintentado", dia: r.periodo, entregados: nombres(r.entregados), quedan: nombres(r.quedan) };
      }
      if (r.estado === "abandonado") return { estado: "abandonado", dia: r.periodo, canales: nombres(r.envios) };
      return null;
    } finally {
      try {
        soltarLiderazgo(db, RECURSO_RESUMEN, this.instancia);
      } catch {
        // Caduca solo.
      }
    }
  }

  /** Envía con reintentos. Devuelve el motivo del último fallo, o `null` si salió. */
  private async enviar(canal: Canal, n: Notificacion, intentos = INTENTOS): Promise<string | null> {
    let error = "";
    for (let intento = 1; intento <= intentos; intento++) {
      try {
        await canal.enviar(n, { fetch: this.fetch_, timeoutMs: TIMEOUT_CANAL_MS });
        return null;
      } catch (e) {
        error = describirErrorCanal(e, TIMEOUT_CANAL_MS);
        console.error(`[setops] Resumen de tareas: no se ha podido enviar por ${canal.nombre} (intento ${intento} de ${intentos}): ${error}.`);
        if (intento < intentos) await this.esperar(ESPERA_REINTENTO_MS * intento);
      }
    }
    return error;
  }

  iniciar(periodoMs = PERIODO_RESUMEN_MS): void {
    if (this.temporizador) return;
    const tic = () =>
      void this.vuelta().catch((e: unknown) =>
        console.warn(`[setops] Fallo en el planificador del resumen de tareas: ${(e as Error).message}`),
      );
    tic();
    this.temporizador = setInterval(tic, periodoMs);
    this.temporizador.unref();
  }

  parar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }
}

const global_ = globalThis as unknown as { __setopsResumenTareas?: PlanificadorResumenTareas };

/** Arranca el planificador del resumen diario (una vez, aunque `next dev` recargue). */
export function iniciarResumenTareas(): void {
  global_.__setopsResumenTareas ??= new PlanificadorResumenTareas();
  global_.__setopsResumenTareas.iniciar();
}
