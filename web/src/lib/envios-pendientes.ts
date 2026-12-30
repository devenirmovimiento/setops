// Envíos programados que no han salido por algún canal: el informe semanal
// (src/lib/informes.ts), el resumen de la mañana (src/lib/resumen-tareas.ts) y el aviso de que
// setops ha estado parado (src/lib/parada.ts), que se entrega entero por aquí.
//
// Cada planificador reclama su semana o su día antes de enviar (para no mandarlo dos veces) y
// prueba cada canal tres veces en la misma vuelta. Lo que aun así no sale se apunta aquí, en
// `ajustes_web` (una clave por planificador, sin migración), y se reintenta en las vueltas
// siguientes con una espera creciente mientras dure su plazo. Al acabarse, se abandona con un
// suceso en la actividad (`envio_abandonado`) que dice qué no se entregó y por qué canal.
//
// Todas las escrituras son condicionales sobre el valor leído («compara y cambia»): de dos
// procesos sobre la misma base que intentan el mismo reintento, solo uno lo hace, aunque el
// cerrojo de src/lib/lider.ts haya caducado mientras el otro esperaba.

import type { DatabaseSync } from "node:sqlite";
import type { Canal, Notificacion } from "./canales-alerta";
import { anotarSucesoWeb } from "./sucesos-web";

/** Un envío sin entregar: por qué canal y, en el informe, de qué estación. */
export interface EnvioSinEntregar {
  canal: string;
  /** Estación del informe; el resumen no lleva. */
  estacion_id?: number;
  estacion?: string;
  /** Motivo del último fallo. */
  error: string;
}

export interface EnviosPendientes {
  /** Semana (`AAAA-Www`) o día (`AAAA-MM-DD`) al que pertenecen. */
  periodo: string;
  envios: EnvioSinEntregar[];
  /** Vueltas de reintento hechas (sin contar el primer envío). */
  reintentos: number;
  /** Segundos Unix a partir de los que toca el siguiente reintento. */
  siguiente_s: number;
}

/** Espera antes del reintento `n` (desde 1): 1, 2, 4, 8, 16 y luego cada 30 minutos. */
export function esperaReintento_s(n: number): number {
  return Math.min(60 * 2 ** Math.max(0, n - 1), 30 * 60);
}

/**
 * Mientras un proceso reintenta, el siguiente reintento queda apartado este tiempo: si el
 * proceso muere a medias, otro lo retoma después.
 */
export const RESERVA_REINTENTO_S = 10 * 60;

/** El valor tal cual está en la base (para la escritura condicional) y ya leído. */
export interface PendientesLeidos {
  crudo: string;
  valor: EnviosPendientes | null;
}

export function leerPendientes(clave: string, db: DatabaseSync): PendientesLeidos | null {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(clave) as { valor: string } | undefined;
  if (!f) return null;
  try {
    const v = JSON.parse(f.valor) as EnviosPendientes;
    const valido =
      typeof v?.periodo === "string" &&
      Array.isArray(v.envios) &&
      typeof v.reintentos === "number" &&
      typeof v.siguiente_s === "number";
    return { crudo: f.valor, valor: valido ? v : null };
  } catch {
    return { crudo: f.valor, valor: null };
  }
}

/**
 * Cambia los pendientes solo si siguen como se leyeron (`antes`; `null` = no había).
 * `nuevo = null` los borra. Devuelve si ha escrito: `false` es que otro proceso se adelantó.
 */
export function cambiarPendientes(
  clave: string,
  antes: string | null,
  nuevo: EnviosPendientes | null,
  ahora_s: number,
  db: DatabaseSync,
): boolean {
  const t = Math.floor(ahora_s);
  if (nuevo === null) {
    if (antes === null) return true;
    return Number(db.prepare("DELETE FROM ajustes_web WHERE clave = ? AND valor = ?").run(clave, antes).changes) > 0;
  }
  const valor = JSON.stringify(nuevo);
  if (antes === null) {
    return (
      Number(
        db
          .prepare("INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?) ON CONFLICT (clave) DO NOTHING")
          .run(clave, valor, t).changes,
      ) > 0
    );
  }
  return (
    Number(
      db.prepare("UPDATE ajustes_web SET valor = ?, actualizado_en = ? WHERE clave = ? AND valor = ?").run(valor, t, clave, antes)
        .changes,
    ) > 0
  );
}

/** Apunta lo que no ha salido en el primer envío (sustituye lo que hubiera). */
export function apuntarPendientes(
  clave: string,
  periodo: string,
  envios: EnvioSinEntregar[],
  ahora_s: number,
  db: DatabaseSync,
): void {
  const valor: EnviosPendientes = { periodo, envios, reintentos: 0, siguiente_s: Math.floor(ahora_s) + esperaReintento_s(1) };
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(clave, JSON.stringify(valor), Math.floor(ahora_s));
}

/** «de «caja1» por ntfy (HTTP 503), de «caja2» por ntfy (HTTP 503)» o «por ntfy (HTTP 503)». */
export function describirSinEntregar(envios: EnvioSinEntregar[]): string {
  return envios.map((e) => `${e.estacion ? `de «${e.estacion}» ` : ""}por ${e.canal} (${e.error})`).join(", ");
}

export type ResultadoReintento =
  /** No hay nada pendiente, o aún no toca, u otro proceso se ha adelantado. */
  | { estado: "nada" | "esperando" | "otro_proceso" }
  | { estado: "reintentado"; periodo: string; entregados: EnvioSinEntregar[]; quedan: EnvioSinEntregar[] }
  | { estado: "abandonado"; periodo: string; envios: EnvioSinEntregar[] };

export interface OpcionesReintento {
  clave: string;
  db: DatabaseSync;
  ahora_s: number;
  /** El periodo que aún se puede entregar ahora (`null`: ninguno); otro distinto se abandona. */
  periodoVigente: string | null;
  canales: Canal[];
  /** La notificación de un envío pendiente, o `null` si ya no hace falta (se descarta). */
  componer: (envio: EnvioSinEntregar) => Notificacion | null;
  /** Un intento por un canal: el motivo del fallo, o `null` si ha salido. */
  enviar: (canal: Canal, n: Notificacion) => Promise<string | null>;
  /** «el informe semanal 2026-W48», para el suceso del abandono. */
  queEs: (periodo: string) => string;
}

/**
 * Una vuelta de reintento: abandona lo que ha pasado de plazo (con su suceso) o, si toca,
 * vuelve a probar una vez cada envío pendiente por su canal y apunta lo que queda.
 */
export async function reintentarPendientes(o: OpcionesReintento): Promise<ResultadoReintento> {
  const { clave, db, ahora_s } = o;
  const leidos = leerPendientes(clave, db);
  if (!leidos) return { estado: "nada" };
  const p = leidos.valor;
  if (!p) {
    cambiarPendientes(clave, leidos.crudo, null, ahora_s, db);
    return { estado: "nada" };
  }
  if (p.periodo !== o.periodoVigente) {
    // Solo el proceso que lo borra deja el suceso.
    if (!cambiarPendientes(clave, leidos.crudo, null, ahora_s, db)) return { estado: "otro_proceso" };
    if (p.envios.length > 0) {
      const que = o.queEs(p.periodo);
      console.error(`[setops] Se deja de reintentar ${que}: sin entregar ${describirSinEntregar(p.envios)}.`);
      anotarSucesoWeb(
        {
          tipo: "envio_abandonado",
          gravedad: "aviso",
          mensaje: `No se ha entregado ${que} ${describirSinEntregar(p.envios)}: se acabó su plazo tras ${p.reintentos} ${p.reintentos === 1 ? "reintento" : "reintentos"}`,
          datos: { clave, periodo: p.periodo, envios: p.envios },
        },
        ahora_s,
        db,
      );
    }
    return { estado: "abandonado", periodo: p.periodo, envios: p.envios };
  }
  if (ahora_s < p.siguiente_s) return { estado: "esperando" };

  // Se aparta el reintento antes de enviar: otro proceso que lea ahora ve que aún no toca.
  const reintentos = p.reintentos + 1;
  const reservado: EnviosPendientes = { ...p, reintentos, siguiente_s: Math.floor(ahora_s) + RESERVA_REINTENTO_S };
  if (!cambiarPendientes(clave, leidos.crudo, reservado, ahora_s, db)) return { estado: "otro_proceso" };

  const entregados: EnvioSinEntregar[] = [];
  const quedan: EnvioSinEntregar[] = [];
  await Promise.all(
    p.envios.map(async (e) => {
      const canal = o.canales.find((c) => c.nombre === e.canal);
      if (!canal) {
        quedan.push({ ...e, error: "el canal ya no está configurado" });
        return;
      }
      const n = o.componer(e);
      if (!n) return;
      const error = await o.enviar(canal, n);
      if (error === null) entregados.push(e);
      else quedan.push({ ...e, error });
    }),
  );
  // En el orden de antes, para que el estado guardado no dependa de qué canal contesta antes.
  const orden = (l: EnvioSinEntregar[]) => p.envios.flatMap((e) => l.filter((x) => x.canal === e.canal && x.estacion_id === e.estacion_id));
  const restantes = orden(quedan);
  cambiarPendientes(
    clave,
    JSON.stringify(reservado),
    restantes.length === 0 ? null : { ...p, envios: restantes, reintentos, siguiente_s: Math.floor(ahora_s) + esperaReintento_s(reintentos + 1) },
    ahora_s,
    db,
  );
  return { estado: "reintentado", periodo: p.periodo, entregados: orden(entregados), quedan: restantes };
}
