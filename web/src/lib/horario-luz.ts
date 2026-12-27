// El horario de luz que puede llevar un perfil de cultivo (src/lib/perfiles.ts): a qué hora
// enciende y apaga, o «siempre apagada» (la germinación de brotes, la incubación de setas). Sin
// él, el perfil no toca la luz de la caja. Lógica pura: la usan los formularios del navegador, el
// servidor y los tests; quien lo manda a la placa es src/lib/luz-caja.ts.

import { LUZ_TRAMO_MAXIMO_MIN, LUZ_TRAMO_MINIMO_MIN, MINUTOS_DIA, duracionLuzMin, leerHoraMinuto, textoMinuto } from "./api-estacion/funciones";
import type { DetalleError } from "./api-estacion/tipos";
import { duracion } from "./duracion";

/** Un tramo de luz, en minutos de la hora local; puede cruzar la medianoche (como en la placa). */
export interface TramoLuz {
  encender_min: number;
  apagar_min: number;
}

export type HorarioLuz = TramoLuz | "apagada";

/**
 * El tramo que se manda a la placa para «siempre apagada». Con la capacidad `luz_apagada` va con
 * `apagada: true` y no enciende ningún minuto. Un firmware anterior no tiene ese valor: el tramo
 * más corto que admite es de 1 min (docs/api.md, `luz.apagar_min`), así que la enciende ese
 * minuto, a mediodía, y la interfaz lo dice (`NOTA_LUZ_APAGADA`).
 */
export const TRAMO_LUZ_APAGADA: TramoLuz = { encender_min: 12 * 60, apagar_min: 12 * 60 + LUZ_TRAMO_MINIMO_MIN };

export const NOTA_LUZ_APAGADA = `la placa la enciende 1 min al día, a las ${textoMinuto(TRAMO_LUZ_APAGADA.encender_min)}: es lo mínimo que admite`;

/** A qué cajas se refiere esa nota donde no se habla de una sola. */
export const CAJAS_SIN_LUZ_APAGADA = "las cajas con un firmware anterior al 0.43.0";

/** El grupo `luz` de la placa: su tramo y, con la capacidad `luz_apagada`, si está siempre apagada. */
export type LuzPlaca = TramoLuz & { apagada?: boolean };

/**
 * Lo que se escribe en la placa para ese horario; `conApagada`, si su firmware tiene la capacidad
 * `luz_apagada`. El tramo mínimo va también entonces: es lo que seguiría un firmware anterior al
 * que se volviera.
 */
export function luzParaPlaca(luz: HorarioLuz, conApagada: boolean): LuzPlaca {
  const tramo = luz === "apagada" ? TRAMO_LUZ_APAGADA : { encender_min: luz.encender_min, apagar_min: luz.apagar_min };
  return { ...tramo, ...(conApagada ? { apagada: luz === "apagada" } : {}) };
}

/**
 * El horario que sigue la placa. En un firmware sin `luz_apagada`, el tramo mínimo es «siempre
 * apagada»; en uno que la tiene, es un minuto de luz como otro cualquiera.
 */
export function horarioDePlaca(t: LuzPlaca): HorarioLuz {
  if (t.apagada) return "apagada";
  return t.apagada === undefined && mismoHorario(t, TRAMO_LUZ_APAGADA) ? "apagada" : { encender_min: t.encender_min, apagar_min: t.apagar_min };
}

export function mismoHorario(a: HorarioLuz | null, b: HorarioLuz | null): boolean {
  if (a === null || b === null || a === "apagada" || b === "apagada") return a === b;
  return a.encender_min === b.encender_min && a.apagar_min === b.apagar_min;
}

/** «luz 18 h (06:00–00:00)» o «luz siempre apagada». */
export function textoHorarioLuz(luz: HorarioLuz): string {
  if (luz === "apagada") return "luz siempre apagada";
  return `luz ${duracion(duracionLuzMin(luz) * 60)} (${textoMinuto(luz.encender_min)}–${textoMinuto(luz.apagar_min)})`;
}

export type LecturaLuz = { ok: true; luz: HorarioLuz | null } | { ok: false; detalles: DetalleError[] };

/** Comprueba un horario con los límites de la placa: un tramo, de 1 min a 20 h encendida. */
export function validarHorarioLuz(v: unknown): LecturaLuz {
  if (v === null || v === undefined) return { ok: true, luz: null };
  if (v === "apagada") return { ok: true, luz: "apagada" };
  if (typeof v !== "object" || Array.isArray(v)) return { ok: false, detalles: [{ campo: "luz", motivo: "no es un horario válido" }] };
  const { encender_min, apagar_min } = v as Record<string, unknown>;
  const esMinuto = (m: unknown): m is number => typeof m === "number" && Number.isInteger(m) && m >= 0 && m < MINUTOS_DIA;
  if (!esMinuto(encender_min) || !esMinuto(apagar_min)) {
    return {
      ok: false,
      detalles: [
        ...(esMinuto(encender_min) ? [] : [{ campo: "luz.encender_min", motivo: "no es una hora válida" }]),
        ...(esMinuto(apagar_min) ? [] : [{ campo: "luz.apagar_min", motivo: "no es una hora válida" }]),
      ],
    };
  }
  const luz = { encender_min, apagar_min };
  const tramo = duracionLuzMin(luz);
  if (tramo < LUZ_TRAMO_MINIMO_MIN || tramo > LUZ_TRAMO_MAXIMO_MIN) {
    return { ok: false, detalles: [{ campo: "luz.apagar_min", motivo: "la luz debe estar encendida entre 1 min y 20 h al día" }] };
  }
  return { ok: true, luz };
}

/** Lo que hace un perfil con la luz, como se elige en su formulario (campo `luz_modo`). */
export const MODOS_LUZ = [
  { id: "", texto: "No tocarla" },
  { id: "horario", texto: "Encenderla con un horario" },
  { id: "apagada", texto: "Siempre apagada" },
] as const;

/** Los campos del formulario para un horario; sin él, las horas de partida de la placa. */
export function camposDeLuz(luz: HorarioLuz | null): { luz_modo: string; "luz.encender_min": string; "luz.apagar_min": string } {
  const t = luz === null || luz === "apagada" ? { encender_min: 8 * 60, apagar_min: 20 * 60 } : luz;
  return {
    luz_modo: luz === null ? "" : luz === "apagada" ? "apagada" : "horario",
    "luz.encender_min": textoMinuto(t.encender_min),
    "luz.apagar_min": textoMinuto(t.apagar_min),
  };
}

/** Lee esos campos. Las horas solo cuentan con el modo «horario». */
export function leerCamposLuz(modo: string, encender: string, apagar: string): LecturaLuz {
  if (modo !== "horario") return validarHorarioLuz(modo === "apagada" ? "apagada" : null);
  return validarHorarioLuz({ encender_min: leerHoraMinuto(encender), apagar_min: leerHoraMinuto(apagar) });
}
