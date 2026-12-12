// Hora de pared de la placa tal como la define docs/api.md («/api/hora»). La placa no tiene
// hora propia y la red de las estaciones no inicia conexiones: se la pone la web, con el
// desfase de su zona (`SETOPS_TZ`) y el próximo cambio de hora, para que la placa siga el
// horario de verano sin base de zonas. El próximo cambio se calcula con `Intl`, sin base de
// zonas propia. La validación es copia de `leer_hora` del firmware (lib/setops_core/src/hora.cpp).

import { desfase } from "../zona-horaria";
import type { CambioHora, DetalleError, HoraPlaca, OrigenHora, PeticionHora } from "./tipos";

/** 2026-01-01T00:00:00Z: una hora anterior es un reloj sin poner. */
export const HORA_EPOCH_MINIMO_S = 1_767_225_600;
/** 2100-01-01T00:00:00Z. */
export const HORA_EPOCH_MAXIMO_S = 4_102_444_800;
export const DESFASE_MINIMO_MIN = -720;
export const DESFASE_MAXIMO_MIN = 840;
/** Un cambio de hora más lejos que esto no es «el próximo» (la placa lo rechaza). */
export const CAMBIO_HORA_MAXIMO_S = 400 * 86_400;

/** La web vuelve a poner la hora si la de la placa tiene más que esto (docs/api.md). */
export const HORA_EDAD_MAXIMA_S = 6 * 3600;
/** O si difiere de la suya más que esto. */
export const HORA_DIFERENCIA_MAXIMA_S = 30;

/** Desfase de `zona` en el instante `t_s`, en minutos. */
export function desfaseMin(t_s: number, zona: string): number {
  return Math.round(desfase(t_s, zona) / 60);
}

/**
 * El próximo cambio de hora de `zona` después de `t_s`, a menos de 400 días, o `null` si la
 * zona no cambia de hora en ese tiempo. Busca día a día y afina con una búsqueda binaria
 * hasta el segundo en que empieza el desfase nuevo.
 */
export function proximoCambioHora(t_s: number, zona: string): CambioHora | null {
  const inicio = Math.floor(t_s);
  const actual = desfaseMin(inicio, zona);
  const tope = inicio + CAMBIO_HORA_MAXIMO_S - 86_400;
  for (let antes = inicio, despues = inicio + 86_400; despues <= tope; antes = despues, despues += 86_400) {
    const nuevo = desfaseMin(despues, zona);
    if (nuevo === actual) continue;
    // Entre `antes` (desfase de ahora) y `despues` (el nuevo): el primer segundo con el nuevo.
    let a = antes;
    let b = despues;
    while (b - a > 1) {
      const m = Math.floor((a + b) / 2);
      if (desfaseMin(m, zona) === actual) a = m;
      else b = m;
    }
    return { epoch_s: b, desfase_min: desfaseMin(b, zona) };
  }
  return null;
}

/** El cuerpo de `PUT /api/hora` con la hora de la web (`ahora_ms`) en `zona`. */
export function horaDeLaWeb(ahora_ms: number, zona: string): PeticionHora {
  const epoch_s = Math.floor(ahora_ms / 1000);
  return { epoch_s, desfase_min: desfaseMin(epoch_s, zona), cambio: proximoCambioHora(epoch_s, zona) };
}

/**
 * Por qué hay que volver a ponerle la hora a la placa, o `null` si no hace falta: no la tiene,
 * tiene más de 6 h, difiere de la de la web más de 30 s o lleva otro desfase (la zona de la
 * web ha cambiado). `hora` es el grupo del último estado y `ahora_ms`, cuándo se leyó.
 */
export function motivoParaPonerHora(hora: HoraPlaca, ahora_ms: number, zona: string): string | null {
  if (!hora.valida || hora.epoch_s === null) return "no tiene hora";
  if (hora.edad_s !== null && hora.edad_s > HORA_EDAD_MAXIMA_S) return "su hora tiene más de 6 h";
  const diferencia = Math.abs(hora.epoch_s - ahora_ms / 1000);
  if (diferencia > HORA_DIFERENCIA_MAXIMA_S) return `su hora difiere ${Math.round(diferencia)} s de la de la web`;
  if (hora.desfase_min !== desfaseMin(Math.floor(ahora_ms / 1000), zona)) return "lleva otro desfase horario";
  return null;
}

export type ResultadoHora = { ok: true; hora: PeticionHora } | { ok: false; detalles: DetalleError[] };

function entero(v: unknown, campo: string, minimo: number, maximo: number, errores: DetalleError[]): number | null {
  if (typeof v !== "number" || !Number.isInteger(v)) {
    errores.push({ campo, motivo: "debe ser un número entero" });
    return null;
  }
  if (v < minimo || v > maximo) {
    errores.push({ campo, motivo: `debe estar entre ${minimo} y ${maximo}` });
    return null;
  }
  return v;
}

/**
 * Valida el cuerpo de `PUT /api/hora` como `leer_hora` del firmware: `epoch_s` y `desfase_min`
 * obligatorios, `cambio` opcional (objeto con los dos, o null) posterior a `epoch_s` y a menos
 * de 400 días, y ningún otro campo.
 */
export function validarHora(cuerpo: unknown): ResultadoHora {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const errores: DetalleError[] = [];
  const c = cuerpo as Record<string, unknown>;
  for (const campo of Object.keys(c)) {
    if (campo !== "epoch_s" && campo !== "desfase_min" && campo !== "cambio") errores.push({ campo, motivo: "campo desconocido" });
  }
  let epoch: number | null = null;
  let desfaseLeido: number | null = null;
  if (!("epoch_s" in c)) errores.push({ campo: "epoch_s", motivo: "falta" });
  else epoch = entero(c.epoch_s, "epoch_s", HORA_EPOCH_MINIMO_S, HORA_EPOCH_MAXIMO_S, errores);
  if (!("desfase_min" in c)) errores.push({ campo: "desfase_min", motivo: "falta" });
  else desfaseLeido = entero(c.desfase_min, "desfase_min", DESFASE_MINIMO_MIN, DESFASE_MAXIMO_MIN, errores);
  let cambio: CambioHora | null = null;
  if (c.cambio !== undefined && c.cambio !== null) {
    if (typeof c.cambio !== "object" || Array.isArray(c.cambio)) {
      errores.push({ campo: "cambio", motivo: "debe ser un objeto con epoch_s y desfase_min, o null" });
    } else {
      const k = c.cambio as Record<string, unknown>;
      for (const campo of Object.keys(k)) {
        if (campo !== "epoch_s" && campo !== "desfase_min") errores.push({ campo: `cambio.${campo}`, motivo: "campo desconocido" });
      }
      let e: number | null = null;
      let d: number | null = null;
      if (!("epoch_s" in k)) errores.push({ campo: "cambio.epoch_s", motivo: "falta" });
      else e = entero(k.epoch_s, "cambio.epoch_s", HORA_EPOCH_MINIMO_S, HORA_EPOCH_MAXIMO_S, errores);
      if (!("desfase_min" in k)) errores.push({ campo: "cambio.desfase_min", motivo: "falta" });
      else d = entero(k.desfase_min, "cambio.desfase_min", DESFASE_MINIMO_MIN, DESFASE_MAXIMO_MIN, errores);
      if (errores.length === 0 && e !== null && d !== null && epoch !== null) {
        if (e <= epoch) errores.push({ campo: "cambio.epoch_s", motivo: "debe ser posterior a epoch_s" });
        else if (e - epoch > CAMBIO_HORA_MAXIMO_S) errores.push({ campo: "cambio.epoch_s", motivo: "debe estar a menos de 400 días de epoch_s" });
        else cambio = { epoch_s: e, desfase_min: d };
      }
    }
  }
  if (errores.length > 0 || epoch === null || desfaseLeido === null) return { ok: false, detalles: errores };
  return { ok: true, hora: { epoch_s: epoch, desfase_min: desfaseLeido, cambio } };
}

/**
 * El reloj de pared de la placa, como `RelojPared` del firmware: la hora puesta en un instante
 * de su reloj de marcha (`uptime_s`) y lo que da después. Lo usa el simulador.
 */
export class RelojPared {
  private puesta: {
    epoch_s: number;
    uptime_s: number;
    desfase_min: number;
    cambio: CambioHora | null;
    origen: OrigenHora;
  } | null = null;

  poner(p: PeticionHora, uptime_s: number): void {
    this.puesta = { epoch_s: p.epoch_s, uptime_s, desfase_min: p.desfase_min, cambio: p.cambio, origen: "web" };
  }

  /** Un encendido o una caída de tensión la pierden. */
  olvidar(): void {
    this.puesta = null;
  }

  /**
   * Un reinicio por software, un pánico o el perro guardián la conservan, como la copia en la
   * memoria RTC del firmware: sigue contando (también `edad_s`) desde `uptime_antes_s`, el
   * reloj de marcha al reiniciarse, y pasa a `restaurada`. El reinicio aquí no tarda nada.
   */
  conservarTrasReinicio(uptime_antes_s: number): void {
    if (!this.puesta) return;
    this.puesta = { ...this.puesta, uptime_s: this.puesta.uptime_s - uptime_antes_s, origen: "restaurada" };
  }

  valida(): boolean {
    return this.puesta !== null;
  }

  epoch_s(uptime_s: number): number | null {
    return this.puesta ? this.puesta.epoch_s + Math.floor(uptime_s - this.puesta.uptime_s) : null;
  }

  desfase_min(uptime_s: number): number | null {
    const p = this.puesta;
    if (!p) return null;
    return p.cambio && this.epoch_s(uptime_s)! >= p.cambio.epoch_s ? p.cambio.desfase_min : p.desfase_min;
  }

  /** Minuto de la hora local (0 a 1439); `null` sin hora. */
  minutoDelDia(uptime_s: number): number | null {
    const epoch = this.epoch_s(uptime_s);
    if (epoch === null) return null;
    const local = epoch + this.desfase_min(uptime_s)! * 60;
    return Math.floor((((local % 86_400) + 86_400) % 86_400) / 60);
  }

  /** El grupo `hora` de `/api/estado`. */
  json(uptime_s: number): HoraPlaca {
    const p = this.puesta;
    if (!p) return { valida: false, epoch_s: null, desfase_min: null, minuto_del_dia: null, edad_s: null, cambio: null, origen: null };
    const epoch = this.epoch_s(uptime_s)!;
    return {
      valida: true,
      epoch_s: epoch,
      desfase_min: this.desfase_min(uptime_s),
      minuto_del_dia: this.minutoDelDia(uptime_s),
      edad_s: Math.floor(uptime_s - p.uptime_s),
      cambio: p.cambio && epoch < p.cambio.epoch_s ? { ...p.cambio } : null,
      origen: p.origen,
    };
  }
}
