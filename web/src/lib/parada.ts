// Aviso de que setops ha estado parado: mientras lo está no puede avisar nadie, así que lo cuenta
// al volver, por los mismos canales que las alertas («setops ha estado parado de 14:28 a 15:26»).
//
// - El recolector renueva su cerrojo en cada vuelta (src/lib/lider.ts): esa hora dice hasta
//   cuándo funcionó, también tras un corte de luz. Una parada ordenada suelta el cerrojo y deja la
//   hora en `ajustes_web` (`anotarFinDeTrabajo`). No hay ninguna escritura periódica más.
// - Al volver a tomar el cerrojo tras más de `PARADA_LARGA_MS`, el recolector llama a
//   `anotarParada`: un suceso en la actividad y, si hay canales, el aviso pendiente. Se mira en
//   cada vuelta, no solo al arrancar: una Raspberry sin reloj arranca con la hora de antes del
//   corte y la corrige después, y un equipo suspendido no se reinicia.
// - El aviso se reparte con los envíos pendientes (src/lib/envios-pendientes.ts): tras un corte
//   de luz la red puede tardar más que la web, y se reintenta durante un día.

import type { DatabaseSync } from "node:sqlite";
import { TIMEOUT_CANAL_MS } from "./alertas";
import { canalesDesdeEntorno, describirErrorCanal, type Canal, type Notificacion } from "./canales-alerta";
import { db as dbCompartida } from "./db";
import { modoDemo } from "./demo";
import { duracion } from "./duracion";
import { apuntarPendientes, leerPendientes, reintentarPendientes } from "./envios-pendientes";
import { formatearFecha } from "./fechas";
import { anotarSucesoWeb } from "./sucesos-web";
import { zonaHoraria } from "./zona-horaria";

/** Más de este tiempo sin trabajar es una parada que se cuenta; una actualización dura menos. */
export const PARADA_LARGA_MS = 10 * 60_000;
/** Durante cuánto se intenta entregar el aviso. */
const PLAZO_AVISO_S = 24 * 3600;
/** Clave de `ajustes_web` con la hora (ms Unix) de la última parada ordenada. */
const AJUSTE_FIN_DE_TRABAJO = "recolector_parado_en";
/** Clave de `ajustes_web` con el aviso aún sin entregar. */
const AJUSTE_AVISO_PARADA = "aviso_parada_pendiente";

/** Apunta que el recolector deja de trabajar ahora (al soltar su cerrojo). */
export function anotarFinDeTrabajo(ahora: number, db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_FIN_DE_TRABAJO, String(ahora), Math.floor(ahora / 1000));
}

/**
 * Hasta cuándo (ms Unix) trabajó el recolector, de este proceso o de otro: la última renovación
 * del cerrojo o, si se soltó, la hora de la parada. `null` en una instalación nueva. Hay que
 * leerlo antes de volver a tomar el cerrojo.
 */
export function ultimoTrabajo(recurso: string, db: DatabaseSync): number | null {
  const cerrojo = db.prepare("SELECT renovado_en FROM lider WHERE recurso = ?").get(recurso) as { renovado_en: number } | undefined;
  if (cerrojo) return cerrojo.renovado_en;
  const parada = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_FIN_DE_TRABAJO) as { valor: string } | undefined;
  const ms = Number(parada?.valor ?? NaN);
  return Number.isFinite(ms) ? ms : null;
}

/** «de 14:28 a 15:26», con el día si no es el mismo. */
function textoIntervalo(desde_s: number, hasta_s: number, zona: string): string {
  const mismoDia = formatearFecha(desde_s, "fecha", zona) === formatearFecha(hasta_s, "fecha", zona);
  return mismoDia
    ? `de ${formatearFecha(desde_s, "hora", zona)} a ${formatearFecha(hasta_s, "hora", zona)}`
    : `del ${formatearFecha(desde_s, "cortaHora", zona)} al ${formatearFecha(hasta_s, "cortaHora", zona)}`;
}

function notificacionParada(desde_s: number, hasta_s: number, zona: string): Notificacion {
  const iso = (s: number) => new Date(s * 1000).toISOString();
  return {
    tipo: "parada",
    gravedad: "aviso",
    titulo: "setops ha estado parado",
    mensaje:
      `setops ha estado parado ${textoIntervalo(desde_s, hasta_s, zona)} (${duracion(hasta_s - desde_s)}). ` +
      "En ese tiempo no ha vigilado las cajas ni ha mandado avisos. Las cajas regulan solas, sin la web.",
    ts: iso(hasta_s),
    alerta: null,
    estacion: null,
    parada: { desde: iso(desde_s), hasta: iso(hasta_s) },
  };
}

export interface OpcionesParada {
  db?: DatabaseSync;
  canales?: Canal[];
  fetch?: typeof fetch;
  zona?: string;
}

/** Apunta una parada (ms Unix) en la actividad y deja su aviso pendiente. En modo demo, nada. */
export function anotarParada(desde: number, hasta: number, o: OpcionesParada = {}): void {
  if (modoDemo()) return;
  const db = o.db ?? dbCompartida();
  const [desde_s, hasta_s] = [Math.floor(desde / 1000), Math.floor(hasta / 1000)];
  const zona = o.zona ?? zonaHoraria();
  const canales = o.canales ?? canalesDesdeEntorno().canales;
  const mensaje = `setops ha estado parado ${textoIntervalo(desde_s, hasta_s, zona)} (${duracion(hasta_s - desde_s)})`;
  console.info(`[setops] ${mensaje}.`);
  anotarSucesoWeb({ tipo: "parada", gravedad: "aviso", mensaje, datos: { desde: desde_s, hasta: hasta_s } }, hasta_s, db);
  if (canales.length === 0) return;
  apuntarPendientes(AJUSTE_AVISO_PARADA, `${desde_s}-${hasta_s}`, canales.map((c) => ({ canal: c.nombre, error: "sin enviar todavía" })), hasta_s, db);
}

/**
 * Entrega el aviso de parada pendiente, si lo hay y toca. Lo llama el proceso que sondea al
 * acabar cada vuelta: sin nada pendiente es solo una lectura por clave.
 */
export async function entregarAvisoParada(ahora: number = Date.now(), o: OpcionesParada = {}): Promise<void> {
  const db = o.db ?? dbCompartida();
  const periodo = leerPendientes(AJUSTE_AVISO_PARADA, db)?.valor?.periodo;
  if (periodo === undefined) return;
  const [desde_s, hasta_s] = periodo.split("-").map(Number);
  const ahora_s = Math.floor(ahora / 1000);
  const zona = o.zona ?? zonaHoraria();
  const fetch_ = o.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
  await reintentarPendientes({
    clave: AJUSTE_AVISO_PARADA,
    db,
    ahora_s,
    periodoVigente: ahora_s - hasta_s < PLAZO_AVISO_S ? periodo : null,
    canales: o.canales ?? canalesDesdeEntorno().canales,
    componer: () => notificacionParada(desde_s, hasta_s, zona),
    enviar: async (canal, n) => {
      try {
        await canal.enviar(n, { fetch: fetch_, timeoutMs: TIMEOUT_CANAL_MS });
        return null;
      } catch (e) {
        const error = describirErrorCanal(e, TIMEOUT_CANAL_MS);
        console.error(`[setops] Aviso de parada: no se ha podido enviar por ${canal.nombre}: ${error}. Se reintenta más tarde.`);
        return error;
      }
    },
    queEs: () => `el aviso de que setops ha estado parado ${textoIntervalo(desde_s, hasta_s, zona)}`,
  });
}
