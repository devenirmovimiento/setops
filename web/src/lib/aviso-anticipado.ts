// Aviso anticipado: si la temperatura o la humedad de una caja siguen yendo como en la última hora,
// cuánto falta para que lleguen al límite crítico de un cultivo. Lo usa la alerta `limite_cerca`
// (src/lib/alertas.ts). Solo estima y avisa: no toca nada de la caja.
//
// La estimación, sobre las lecturas por minuto de la última hora:
// - El ritmo es la mediana de las pendientes entre cada dos lecturas (Theil-Sen) de la última media
//   hora: un pico (la puerta abierta) o una lectura suelta no la mueven.
// - Tiene que ser una tendencia: los tres tercios de la hora van hacia el mismo lado, y lo que se ha
//   movido pasa del vaivén que hacen los actuadores al encenderse y apagarse.
// - No cuenta lo que la caja hace a propósito: con ese lazo regulando, ir hacia su objetivo, ni
//   llegar hasta donde empieza a corregir (el borde de la banda, el máximo que ventila), si lleva con qué.
// - Si frena, se mira dónde se quedaría: si no llega al límite, nada. Y si además lo que la corrige
//   está trabajando, tampoco, llegue o no: la caja ya se está ocupando.
// Eso es para dar el aviso. Uno ya dado se queda mientras se siga acercando, aunque un tramo no
// cumpla todo lo de arriba: si no, saldría y se quitaría varias veces en la misma subida.
//
// Funciones puras, menos `lecturasParaTendencia`. Cuántos avisos da y cuántos aciertan en cada
// escenario del simulador: `npx tsx scripts/ensayar-aviso-anticipado.ts` (web/README.md, «Alertas»).

import type { DatabaseSync } from "node:sqlite";
import type { FuncionSalida } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import { mediana as medianaONula } from "./micelio";

/** Las magnitudes que se anticipan: las que cambian despacio y la caja mide siempre. */
export const MAGNITUDES_ANTICIPADAS = ["temperatura", "humedad"] as const;
export type MagnitudAnticipada = (typeof MAGNITUDES_ANTICIPADAS)[number];

export function esAnticipada(m: string): m is MagnitudAnticipada {
  return (MAGNITUDES_ANTICIPADAS as readonly string[]).includes(m);
}

/** Lo que se mira hacia atrás, y la parte de esos minutos que ha de tener lectura. */
export const VENTANA_TENDENCIA_S = 3600;
const COBERTURA_MINIMA = 0.9;
/** La última lectura no puede ser más vieja que esto. */
const LECTURA_RECIENTE_S = 180;
/** Frena de verdad, y no por el ruido: el último tramo recorre menos de esta parte de lo que recorrió el anterior. */
const FRENA = 0.9;
/** Lo que corrige «está trabajando» si en la última media hora ha estado encendido más de esta parte. */
const TRABAJANDO = 0.1;
/** Una alerta ya dada se mantiene hasta que lo que falta pasa de tantas veces el plazo. */
const SIGUE_HASTA = 1.5;

export interface LecturaTendencia {
  /** Segundos Unix. */
  ts: number;
  valor: number;
  /** Fracción del minuto (0–1) encendido lo que la baja y lo que la sube; 0 si no hay nada. */
  baja: number;
  sube: number;
}

export interface Tendencia {
  /** El valor de ahora: la mediana de las últimas lecturas. */
  valor: number;
  /** Lo que cambia por hora, con signo, en la última media hora. */
  porHora: number;
  /** Lleva toda la hora yendo hacia ahí, y más que el vaivén de los actuadores. */
  sostenida: boolean;
  /** Lo que aún se movería, sin signo, si sigue frenando así; `null` si no va a menos. */
  recorridoRestante: number | null;
  /** Lo que la devolvería a su sitio está trabajando, y ya se nota: frena. */
  corrigiendo: boolean;
}

const mediana = (valores: readonly number[]): number => medianaONula(valores)!;

/** Mediana de las pendientes (por hora) entre cada dos lecturas. */
function pendiente(lecturas: readonly LecturaTendencia[]): number {
  const pendientes: number[] = [];
  for (let i = 0; i < lecturas.length; i++) {
    for (let j = i + 1; j < lecturas.length; j++) {
      const dt = lecturas[j].ts - lecturas[i].ts;
      if (dt > 0) pendientes.push(((lecturas[j].valor - lecturas[i].valor) * 3600) / dt);
    }
  }
  return pendientes.length === 0 ? 0 : mediana(pendientes);
}

/** El vaivén: lo que se separan las lecturas de su recta, sin contar las más raras. */
function vaiven(lecturas: readonly LecturaTendencia[]): number {
  const recta = pendiente(lecturas);
  const restos = lecturas.map((l) => l.valor - (recta * (l.ts - lecturas[0].ts)) / 3600).sort((x, y) => x - y);
  return restos[Math.floor(restos.length * 0.9)] - restos[Math.floor(restos.length * 0.1)];
}

/**
 * Hacia dónde va una magnitud según sus lecturas por minuto (de la más vieja a la más nueva);
 * `null` si no hay bastantes para decirlo.
 */
export function tendenciaDe(m: MagnitudAnticipada, lecturas: readonly LecturaTendencia[], ahora_s: number): Tendencia | null {
  const inicio = ahora_s - VENTANA_TENDENCIA_S;
  const suyas = lecturas.filter((l) => l.ts > inicio && l.ts <= ahora_s);
  if (suyas.length < (VENTANA_TENDENCIA_S / 60) * COBERTURA_MINIMA || ahora_s - suyas.at(-1)!.ts > LECTURA_RECIENTE_S) return null;

  const ultimas = suyas.filter((l) => l.ts > ahora_s - VENTANA_TENDENCIA_S / 2);
  const porHora = pendiente(ultimas);
  const sentido = Math.sign(porHora);
  const corrige = ultimas.reduce((suma, l) => suma + (sentido > 0 ? l.baja : l.sube), 0) / ultimas.length;

  const tercio = VENTANA_TENDENCIA_S / 3;
  const [a, b, c] = [0, 1, 2].map((i) => mediana(suyas.filter((l) => l.ts > inicio + i * tercio && l.ts <= inicio + (i + 1) * tercio).map((l) => l.valor)));
  const [antes, ahora] = [(b - a) * sentido, (c - b) * sentido];
  const vaTodaLaHora = antes > 0 && ahora > 0 && antes + ahora >= REGISTRO_MAGNITUDES[m].regla.margen;
  return {
    valor: mediana(suyas.slice(-5).map((l) => l.valor)),
    porHora,
    sostenida: vaTodaLaHora && antes + ahora >= vaiven(suyas),
    // Si cada tramo recorre `antes - ahora` menos que el anterior: lo que queda hasta pararse. `c` es la
    // mitad del último tramo, así que medio tramo ya está andado.
    recorridoRestante: ahora < antes ? Math.max(0, ahora ** 2 / (2 * (antes - ahora)) - ahora) : null,
    corrigiendo: corrige > TRABAJANDO && ahora < antes * FRENA,
  };
}

/** Lo que se dice de un límite: que se llega a él, que no, o que aún no está claro (lo que hubiera sigue). */
export type VeredictoAnticipado = { que: "llega"; lado: "min" | "max"; faltan_min: number } | { que: "no_llega" } | { que: "dudoso" };

/** Hasta dónde deja ir la caja a una magnitud antes de corregirla, hacia cada lado; `null`, no la frena. */
export interface HastaDondeDeja {
  min: number | null;
  max: number | null;
}

/** De la consigna (`objetivo` y `banda`, `null` si no regula; `maximo`, el que ventila) y de las funciones de sus salidas. */
export function hastaDondeDeja(
  m: MagnitudAnticipada,
  consigna: { objetivo: number | null; banda: number; maximo: number | null },
  lleva: (funciones: readonly FuncionSalida[]) => boolean,
): HastaDondeDeja {
  const { objetivo, banda, maximo } = consigna;
  return {
    // Hacia el objetivo la lleva ella; más allá, solo si tiene con qué volver.
    min: objetivo === null ? null : lleva(CORRIGE[m].sube) ? objetivo - banda : objetivo,
    max: maximo !== null && lleva(CORRIGE[m].baja) ? Math.max(maximo, objetivo ?? maximo) : objetivo,
  };
}

/** Si con esa tendencia se llega a uno de los dos límites en menos de `plazo_min`. */
export function anticipar(t: Tendencia, limites: { min: number | null; max: number | null }, deja: HastaDondeDeja, plazo_min: number): VeredictoAnticipado {
  const lado = t.porHora > 0 ? "max" : "min";
  const limite = limites[lado];
  if (limite === null || t.porHora === 0) return { que: "no_llega" };
  const sentido = Math.sign(t.porHora);
  const falta = (limite - t.valor) * sentido;
  // Ya pasado: es cosa de la alerta crítica.
  if (falta <= 0) return { que: "dudoso" };
  const faltan_min = (falta / Math.abs(t.porHora)) * 60;
  if (faltan_min >= plazo_min * SIGUE_HASTA) return { que: "no_llega" };
  const hasta = deja[lado];
  if (hasta !== null && (hasta - t.valor) * sentido > 0 && (limite - hasta) * sentido > 0) return { que: "no_llega" };
  const seQueda = t.recorridoRestante !== null && (t.corrigiendo || t.recorridoRestante < falta);
  return faltan_min < plazo_min && t.sostenida && !seQueda ? { que: "llega", lado, faltan_min } : { que: "dudoso" };
}

/** Lo que baja y lo que sube cada magnitud: la función de las salidas de siempre y de las añadidas. */
const CORRIGE = {
  temperatura: { baja: ["extraccion", "frio"], sube: ["calor"] },
  humedad: { baja: ["extraccion", "secado"], sube: ["humedad"] },
} as const;

const DE_SIEMPRE = { extraccion: ["ventilador_on"], calor: ["calentador_on"], humedad: ["atomizador_a_on", "atomizador_b_on"] } as const;

/** Las lecturas por minuto de una magnitud en la última hora, sin pasar de `desde_s`. */
export function lecturasParaTendencia(estacionId: number, m: MagnitudAnticipada, desde_s: number, ahora_s: number, db: DatabaseSync = dbCompartida()): LecturaTendencia[] {
  const inicio = Math.max(desde_s, ahora_s - VENTANA_TENDENCIA_S);
  const filas = db
    .prepare(
      `SELECT ts, ${REGISTRO_MAGNITUDES[m].columna} AS valor, atomizador_a_on, atomizador_b_on, ventilador_on, calentador_on
         FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ? ORDER BY ts`,
    )
    .all(estacionId, inicio, ahora_s) as unknown as (Record<"atomizador_a_on" | "atomizador_b_on" | "ventilador_on" | "calentador_on", number | null> & { ts: number; valor: number | null })[];
  const { baja, sube }: Record<"baja" | "sube", readonly string[]> = CORRIGE[m];
  const anadidas = new Map<string, number>();
  for (const f of db
    .prepare("SELECT ts, funcion, fraccion FROM actividad_salidas WHERE estacion_id = ? AND ts > ? AND ts <= ?")
    .iterate(estacionId, inicio, ahora_s) as Iterable<{ ts: number; funcion: string | null; fraccion: number }>) {
    for (const [que, funciones] of [["baja", baja], ["sube", sube]] as const) {
      if (f.funcion !== null && funciones.includes(f.funcion)) anadidas.set(`${que}:${f.ts}`, Math.max(anadidas.get(`${que}:${f.ts}`) ?? 0, f.fraccion));
    }
  }
  return filas.flatMap((f) => {
    if (f.valor === null) return [];
    const encendido = (que: "baja" | "sube", funciones: readonly string[]) =>
      Math.max(anadidas.get(`${que}:${f.ts}`) ?? 0, ...Object.entries(DE_SIEMPRE).flatMap(([funcion, ids]) => (funciones.includes(funcion) ? ids.map((id) => f[id] ?? 0) : [])));
    return [{ ts: f.ts, valor: f.valor, baja: encendido("baja", baja), sube: encendido("sube", sube) }];
  });
}
