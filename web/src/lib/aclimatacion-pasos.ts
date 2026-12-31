// Los escalones de una aclimatación (src/lib/aclimatacion.ts): pasar de unas consignas a las de
// un perfil poco a poco, en varios días. Lógica pura: la usan el planificador, los formularios y
// los tests.
//
// - El plan dice en cuántos días (de 1 a 21) y cada cuántas horas hay un paso (24 de fábrica: uno
//   al día). Los pasos se cuentan desde el instante en que empieza, en tramos iguales de reloj: no
//   son días naturales. El paso `k` de `n` pone el origen más `k/n` del camino, así que el primero
//   ya se mueve y el último es el perfil tal cual.
// - Se interpolan la humedad (objetivo, banda y máxima), la temperatura (objetivo, banda y
//   máxima), el CO₂ máximo y el brillo de la luz común y de cada tipo de luz, de día y de noche. Lo demás es del
//   perfil nuevo desde el primer paso: la renovación, los horarios, el riego y todo lo que es sí
//   o no (si un lazo regula, si hay máximo, si una luz enciende).
// - Cada valor se redondea al paso de su campo (docs/api.md) y después se recoloca lo justo para
//   que el juego entero cumpla las reglas de las consignas: el redondeo de dos valores que
//   cumplían por los pelos puede dejar de cumplirlas por medio punto.

import { HOLGURA_MAXIMO_HUMEDAD_PCT, HOLGURA_MAXIMO_TEMPERATURA_C, RANGOS, regula, type Rango } from "./api-estacion/consignas";
import { RANGOS_LUZ_REGULABLE } from "./api-estacion/funciones";
import type { ConsignasPerfil } from "./consignas-formulario";
import type { LucesPerfil } from "./luces-perfil";
import type { Perfil, TramoPerfil } from "./perfiles";
import { idDeExtra, tramoEnMinuto } from "./tramos";
import { TIPOS_LUZ, type TipoLuz } from "./tipos-luz";

/** Días que puede durar una aclimatación; 0 es sin ella. */
export const DIAS_ACLIMATAR = { min: 0, max: 21 } as const;
/** Cada cuántas horas puede haber un paso. La primera es la de fábrica: uno al día. */
export const HORAS_ENTRE_PASOS = [24, 12, 8, 6, 4] as const;
export const HORAS_DE_FABRICA = HORAS_ENTRE_PASOS[0];

export interface PlanAclimatacion {
  dias: number;
  cada_h: number;
}

/** Lo que tenía la caja antes de empezar: de aquí parte cada valor. */
export interface OrigenAclimatacion {
  dia: ConsignasPerfil;
  /** Las de noche, si las tenía; `null`: las mismas que de día. */
  noche: ConsignasPerfil | null;
  /** El brillo de cada tipo de luz, en % (0, apagada); `null` si no se sabe o la caja no las distingue. */
  luces: Record<TipoLuz, number> | null;
  /** El brillo de la luz común, igual. Sin decir, en las aclimataciones empezadas antes de la migración 79. */
  luz_brillo_pct?: number | null;
  /**
   * A qué horas empezaban su día y su noche y sus tramos de más (src/lib/tramos.ts), si tenía ciclo:
   * de ahí parte cada tramo de más del perfil nuevo. Sin decir (también en las aclimataciones
   * empezadas antes de los tramos), esos parten de las de día.
   */
  horas?: { dia_desde_min: number; noche_desde_min: number } | null;
  tramos?: TramoPerfil[] | null;
}

/**
 * De qué consignas parte un tramo de más del perfil nuevo que empieza a `desde_min`: del tramo del
 * origen que empezaba a esa misma hora o, si no lo había, de lo que regía entonces a esa hora.
 */
export function origenDelTramo(origen: OrigenAclimatacion, desde_min: number): ConsignasPerfil {
  const tramos = origen.tramos ?? [];
  const mismo = tramos.find((t) => t.desde_min === desde_min);
  if (mismo) return mismo.consignas;
  if (!origen.horas) return origen.dia;
  const id = tramoEnMinuto({ ...origen.horas, tramos }, desde_min);
  if (id === "dia") return origen.dia;
  if (id === "noche") return origen.noche ?? origen.dia;
  return tramos.find((t) => idDeExtra(t.desde_min) === id)?.consignas ?? origen.dia;
}

/**
 * El plan que dicen unos días y unas horas entre pasos, venga de donde venga (un formulario, un
 * archivo, la base); `null` sin aclimatación (0 días o nada). `undefined` si no valen.
 */
export function leerPlan(dias: unknown, cada_h: unknown = HORAS_DE_FABRICA): PlanAclimatacion | null | undefined {
  const d = dias === undefined || dias === null || dias === "" ? 0 : Number(dias);
  if (!Number.isInteger(d) || d < DIAS_ACLIMATAR.min || d > DIAS_ACLIMATAR.max) return undefined;
  if (d === 0) return null;
  const h = cada_h === undefined || cada_h === null || cada_h === "" ? HORAS_DE_FABRICA : Number(cada_h);
  if (!(HORAS_ENTRE_PASOS as readonly number[]).includes(h)) return undefined;
  return { dias: d, cada_h: h };
}

export const MENSAJE_PLAN_INVALIDO = `La aclimatación dura de ${DIAS_ACLIMATAR.min} a ${DIAS_ACLIMATAR.max} días enteros (0, sin ella), con un paso cada ${HORAS_ENTRE_PASOS.slice(0, -1).join(", ")} o ${HORAS_ENTRE_PASOS.at(-1)} horas.`;

/** El plan de una fase de receta (o de lo que lleve esos dos campos), o `null` si no aclimata. */
export function planDeFase(f: { aclimatar_dias?: number | null; aclimatar_cada_h?: number | null }): PlanAclimatacion | null {
  return leerPlan(f.aclimatar_dias ?? 0, f.aclimatar_cada_h ?? HORAS_DE_FABRICA) ?? null;
}

/** «al día» · «cada 6 horas»: las opciones del desplegable. */
export function textoCadaHoras(h: number): string {
  return h === 24 ? "al día" : `cada ${h} horas`;
}

/** Lo que dicen los formularios de receta junto a «Aclimatar en». */
export const AYUDA_ACLIMATAR_FASE = `Para no cambiar el clima de golpe al entrar en la fase: su perfil se pone poco a poco, por pasos, en esos días (hasta ${DIAS_ACLIMATAR.max}; 0 o en blanco, de golpe). Cambian por pasos la humedad, la temperatura, el CO₂ máximo y el brillo de las luces; los horarios, el riego y lo que es sí o no cambian al empezar.`;

/** Lo que dice «Aplicar poco a poco» al programar un perfil a mano. */
export const AYUDA_POCO_A_POCO = `En blanco o 0, entero a esa hora. Con días (hasta ${DIAS_ACLIMATAR.max}), la caja pasa de lo que tenga a este perfil por pasos.`;

/** Lo que dice «Aplicar poco a poco» en el formulario de consignas de una estación. */
export const AYUDA_POCO_A_POCO_SUELTA = `En blanco o 0, de golpe. Con días (hasta ${DIAS_ACLIMATAR.max}), por pasos la humedad, la temperatura, el CO₂ máximo y las luces; lo demás (y el VPD), al empezar.`;

/** Lo que pasa con la web parada: se dice junto a cada aclimatación en curso y en la ayuda. */
export const AYUDA_WEB_PARADA =
  "Los pasos los pone la web: si está parada, la caja sigue regulando, segura, con el último paso que recibió, y al volver se pone directamente el que toque ese día. «Saltar al final» pone ya lo del último paso; «Parar aquí» deja la caja con las consignas que tiene.";

/** Cuántos pasos tiene. */
export function pasosDe(plan: PlanAclimatacion): number {
  return Math.round((plan.dias * 24) / plan.cada_h);
}

/** El paso que toca en `ahora_s` (de 1 al último) de una aclimatación empezada en `inicio_s`. */
export function pasoEn(plan: PlanAclimatacion, inicio_s: number, ahora_s: number): number {
  const paso = Math.floor((ahora_s - inicio_s) / (plan.cada_h * 3600)) + 1;
  return Math.max(1, Math.min(pasosDe(plan), paso));
}

/** Cuándo empieza un paso. */
export function inicioDelPaso(plan: PlanAclimatacion, inicio_s: number, paso: number): number {
  return inicio_s + (paso - 1) * plan.cada_h * 3600;
}

/** El día de la aclimatación (desde 1) en que cae un paso. */
export function diaDelPaso(plan: PlanAclimatacion, paso: number): number {
  return Math.min(plan.dias, Math.floor(((paso - 1) * plan.cada_h) / 24) + 1);
}

/** «en 6 días, un paso al día» · «en 2 días, un paso cada 6 h». */
export function textoPlan(plan: PlanAclimatacion): string {
  return `en ${plan.dias} ${plan.dias === 1 ? "día" : "días"}, un paso ${plan.cada_h === 24 ? "al día" : `cada ${plan.cada_h} h`}`;
}

/** «día 3 de 7» y, si hay más de un paso al día, «, paso 9 de 28». */
export function textoPaso(plan: PlanAclimatacion, paso: number): string {
  const dia = `día ${diaDelPaso(plan, paso)} de ${plan.dias}`;
  return plan.cada_h === 24 ? dia : `${dia}, paso ${paso} de ${pasosDe(plan)}`;
}

function alPaso(valor: number, rango: Rango): number {
  const decimales = Math.max(0, -Math.floor(Math.log10(rango.paso)));
  const redondeado = Number((Math.round(valor / rango.paso) * rango.paso).toFixed(decimales));
  return Math.max(rango.min, Math.min(rango.max, redondeado));
}

const entre = (a: number, b: number, f: number) => a + (b - a) * f;
const fijo = (n: number) => Number(n.toFixed(2));

/**
 * Las consignas a la fracción `f` (de 0 a 1) del camino entre `origen` y `destino`. Un lazo que no
 * regulaba en el origen no tiene de dónde partir: sus valores son los del destino desde el principio.
 */
export function consignasIntermedias(origen: ConsignasPerfil, destino: ConsignasPerfil, f: number): ConsignasPerfil {
  if (f >= 1) return structuredClone(destino);
  const c = structuredClone(destino);
  const gradual = (lazo: "humedad" | "temperatura" | "co2") => regula(origen, lazo) && regula(destino, lazo);

  if (gradual("humedad")) {
    const r = RANGOS.humedad;
    c.humedad.objetivo_pct = alPaso(entre(origen.humedad.objetivo_pct, destino.humedad.objetivo_pct, f), r.objetivo_pct);
    c.humedad.banda_pct = alPaso(entre(origen.humedad.banda_pct, destino.humedad.banda_pct, f), r.banda_pct);
    // Lo que el redondeo saque de las reglas, de vuelta con el objetivo: medio punto como mucho.
    const sobra = fijo(c.humedad.objetivo_pct + c.humedad.banda_pct - 99);
    if (sobra > 0) c.humedad.objetivo_pct = fijo(c.humedad.objetivo_pct - sobra);
    const maxima = destino.humedad.maxima_pct ?? null;
    if (maxima !== null) {
      const antes = origen.humedad.maxima_pct ?? null;
      // Sin máximo de partida, el del perfil nuevo; pero nunca por debajo de donde aún nebuliza.
      const minima = fijo(c.humedad.objetivo_pct + c.humedad.banda_pct + HOLGURA_MAXIMO_HUMEDAD_PCT);
      const valor = Math.max(minima, antes === null ? maxima : alPaso(entre(antes, maxima, f), r.maxima_pct));
      // Si ni así cabe, este paso va sin máximo: es lo que tenía la caja de partida.
      c.humedad.maxima_pct = valor <= r.maxima_pct.max ? valor : null;
    }
  }

  if (gradual("temperatura")) {
    const r = RANGOS.temperatura;
    c.temperatura.objetivo_c = alPaso(entre(origen.temperatura.objetivo_c, destino.temperatura.objetivo_c, f), r.objetivo_c);
    c.temperatura.banda_c = alPaso(entre(origen.temperatura.banda_c, destino.temperatura.banda_c, f), r.banda_c);
    const sobra = fijo(c.temperatura.objetivo_c + c.temperatura.banda_c - 32);
    if (sobra > 0) c.temperatura.objetivo_c = fijo(c.temperatura.objetivo_c - sobra);
    const maxima = destino.temperatura.maxima_c ?? null;
    if (maxima !== null) {
      const antes = origen.temperatura.maxima_c ?? null;
      const minima = fijo(c.temperatura.objetivo_c + c.temperatura.banda_c + HOLGURA_MAXIMO_TEMPERATURA_C);
      const valor = Math.max(minima, antes === null ? maxima : alPaso(entre(antes, maxima, f), r.maxima_c));
      c.temperatura.maxima_c = valor <= r.maxima_c.max ? valor : null;
    }
  }

  if (gradual("co2")) {
    c.co2.maximo_ppm = alPaso(entre(origen.co2.maximo_ppm, destino.co2.maximo_ppm, f), RANGOS.co2.maximo_ppm);
  }
  return c;
}

const [BRILLO_MINIMO, BRILLO_MAXIMO] = RANGOS_LUZ_REGULABLE.brillo_pct;

/**
 * El brillo de una luz a la fracción `f`, de `a` a `b` (0, apagada): sin bajar del mínimo que regula la
 * placa, salvo para acabar apagada.
 */
function brilloIntermedio(a: number, b: number, f: number): number {
  const v = Math.round(entre(a, b, f));
  return v <= 0 ? 0 : v < BRILLO_MINIMO ? (b === 0 ? 0 : BRILLO_MINIMO) : Math.min(BRILLO_MAXIMO, v);
}

/**
 * El brillo de la luz común a la fracción `f`; `null` si el perfil nuevo no lo dice (no lo toca).
 * Sin brillo de partida, el del perfil nuevo.
 */
export function brilloComunIntermedio(origen: number | null | undefined, destino: number | null | undefined, f: number): number | null {
  if (destino == null) return null;
  if (origen == null || f >= 1) return destino;
  // La luz común no se apaga por su brillo: aunque aún redondee a 0, va al mínimo.
  return Math.max(BRILLO_MINIMO, brilloIntermedio(origen, destino, f));
}

/**
 * El brillo de cada tipo de luz a la fracción `f`. Una luz no baja del mínimo que regula la placa:
 * por debajo, queda en ese mínimo, o apagada si el perfil nuevo la apaga. Las horas son las del
 * perfil nuevo. Sin brillos de partida, los del perfil nuevo.
 */
export function lucesIntermedias(origen: Record<TipoLuz, number> | null, destino: LucesPerfil | null | undefined, f: number): LucesPerfil | null {
  if (!destino) return null;
  if (!origen || f >= 1) return structuredClone(destino);
  const luces = structuredClone(destino);
  for (const tipo of TIPOS_LUZ) luces[tipo] = brilloIntermedio(origen[tipo] ?? 0, destino[tipo], f);
  return luces;
}

/**
 * El perfil como queda en el paso `paso` de `total`: el nuevo, con las consignas de día y de noche
 * y el brillo de las luces a medio camino. En el último paso es el perfil nuevo, sin tocar.
 */
export function perfilDelPaso(origen: OrigenAclimatacion, destino: Perfil, paso: number, total: number): Perfil {
  if (paso >= total) return destino;
  const f = Math.max(0, paso) / total;
  return {
    ...destino,
    consignas: consignasIntermedias(origen.dia, destino.consignas, f),
    noche: destino.noche
      ? {
          ...destino.noche,
          consignas: consignasIntermedias(origen.noche ?? origen.dia, destino.noche.consignas, f),
          ...(destino.noche.tramos
            ? { tramos: destino.noche.tramos.map((t) => ({ ...t, consignas: consignasIntermedias(origenDelTramo(origen, t.desde_min), t.consignas, f) })) }
            : {}),
        }
      : null,
    ...(destino.luz_brillo_pct != null ? { luz_brillo_pct: brilloComunIntermedio(origen.luz_brillo_pct, destino.luz_brillo_pct, f) } : {}),
    ...(destino.luces ? { luces: lucesIntermedias(origen.luces, destino.luces, f) } : {}),
  };
}

/** Todos los pasos de una aclimatación, para enseñarla antes de empezar y para comprobarla. */
export function pasosDeAclimatacion(origen: OrigenAclimatacion, destino: Perfil, plan: PlanAclimatacion): { paso: number; dia: number; perfil: Perfil }[] {
  const total = pasosDe(plan);
  return Array.from({ length: total }, (_, i) => ({ paso: i + 1, dia: diaDelPaso(plan, i + 1), perfil: perfilDelPaso(origen, destino, i + 1, total) }));
}
