// Parámetros de las funciones de la caja tal como los define docs/api.md («/api/funciones»):
// el horario de la luz, la recirculación del aire y la bomba de rellenado. La autoridad es el
// firmware (lib/setops_core/src/funciones.cpp); esta copia la usan el simulador y la web para
// no enviar lo que la estación va a rechazar. Si cambia un rango, cambia en los tres sitios.

import type { DetalleError, FuncionesEstacion } from "./tipos";

export const MINUTOS_DIA = 1440;
/** La luz enciende como mucho 20 h seguidas al día (y como poco 1 min). */
export const LUZ_TRAMO_MINIMO_MIN = 1;
export const LUZ_TRAMO_MAXIMO_MIN = 20 * 60;

/** Los de fábrica del firmware (`funciones_de_fabrica`). */
export const FUNCIONES_DE_FABRICA: FuncionesEstacion = {
  luz: { encender_min: 8 * 60, apagar_min: 20 * 60 },
  recirculacion: { periodo_s: 1800, duracion_s: 120, con_niebla: true },
  rellenado: { max_s: 30, pausa_s: 1800, rellenados_dia_max: 4 },
};

type Grupo = keyof FuncionesEstacion;

/** Rango de cada campo entero, por grupo (tabla de docs/api.md). */
export const RANGOS_FUNCIONES = {
  luz: { encender_min: [0, MINUTOS_DIA - 1], apagar_min: [0, MINUTOS_DIA - 1] },
  recirculacion: { periodo_s: [60, 86400], duracion_s: [5, 3600] },
  rellenado: { max_s: [5, 300], pausa_s: [60, 86400], rellenados_dia_max: [1, 48] },
} as const satisfies Record<Grupo, Record<string, readonly [number, number]>>;

const GRUPOS: readonly Grupo[] = ["luz", "recirculacion", "rellenado"];

/** Minutos que dura el tramo de luz (0 si encender y apagar coinciden). */
export function duracionLuzMin(luz: FuncionesEstacion["luz"]): number {
  return (((luz.apagar_min - luz.encender_min) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
}

/** Si ese minuto del día cae dentro del tramo de luz: [encender, apagar). */
export function luzDentro(luz: FuncionesEstacion["luz"], minutoDelDia: number): boolean {
  if (!Number.isInteger(minutoDelDia) || minutoDelDia < 0 || minutoDelDia >= MINUTOS_DIA) return false;
  const desde = (((minutoDelDia - luz.encender_min) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
  return desde < duracionLuzMin(luz);
}

/** «08:00» de un minuto del día. */
export function textoMinuto(minuto: number): string {
  const m = ((Math.round(minuto) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** El minuto del día de «8:00», «08:00» o «20:30»; `null` si no es una hora válida. */
export function leerHoraMinuto(texto: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(texto);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Lo que no puede pasar nunca (`validar_funciones`): rangos, tramo de luz de 1 min a 20 h,
 * recirculación más corta que su periodo y, con `maxVentilador_s` (`tiempos_maximos.ventilador_s`
 * de las consignas), no más larga que él.
 */
export function validarFunciones(f: FuncionesEstacion, maxVentilador_s?: number | null): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const grupo of GRUPOS) {
    for (const [campo, [minimo, maximo]] of Object.entries(RANGOS_FUNCIONES[grupo])) {
      const valor = (f[grupo] as Record<string, number>)[campo];
      if (!Number.isInteger(valor) || valor < minimo || valor > maximo) {
        errores.push({ campo: `${grupo}.${campo}`, motivo: `debe estar entre ${minimo} y ${maximo}` });
      }
    }
  }
  if (errores.length > 0) return errores;
  const tramo = duracionLuzMin(f.luz);
  if (tramo < LUZ_TRAMO_MINIMO_MIN || tramo > LUZ_TRAMO_MAXIMO_MIN) {
    errores.push({ campo: "luz.apagar_min", motivo: "la luz debe estar encendida entre 1 min y 20 h al día" });
  }
  if (f.recirculacion.duracion_s >= f.recirculacion.periodo_s) {
    errores.push({ campo: "recirculacion.duracion_s", motivo: "debe ser menor que periodo_s" });
  }
  if (maxVentilador_s !== undefined && maxVentilador_s !== null && f.recirculacion.duracion_s > maxVentilador_s) {
    errores.push({
      campo: "recirculacion.duracion_s",
      motivo: `no puede pasar de tiempos_maximos.ventilador_s (${maxVentilador_s})`,
    });
  }
  return errores;
}

export type ResultadoFunciones = { ok: true; funciones: FuncionesEstacion } | { ok: false; detalles: DetalleError[] };

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Combina un `PUT /api/funciones` (parcial por grupo y campo) con lo actual y valida el
 * resultado, como `combinar_funciones` del firmware: todo o nada, grupos y campos
 * desconocidos rechazados, con los mismos motivos.
 */
export function combinarFunciones(actual: FuncionesEstacion, cuerpo: unknown, maxVentilador_s: number): ResultadoFunciones {
  if (!esObjeto(cuerpo)) return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  const errores: DetalleError[] = [];
  const nuevas: FuncionesEstacion = structuredClone(actual);
  for (const [grupo, datos] of Object.entries(cuerpo)) {
    if (!(GRUPOS as readonly string[]).includes(grupo)) {
      errores.push({ campo: grupo, motivo: "grupo desconocido" });
      continue;
    }
    if (!esObjeto(datos)) {
      errores.push({ campo: grupo, motivo: "debe ser un objeto" });
      continue;
    }
    const g = grupo as Grupo;
    for (const [campo, valor] of Object.entries(datos)) {
      const ruta = `${g}.${campo}`;
      if (g === "recirculacion" && campo === "con_niebla") {
        if (typeof valor === "boolean") nuevas.recirculacion.con_niebla = valor;
        else errores.push({ campo: ruta, motivo: "debe ser true o false" });
        continue;
      }
      const rango = (RANGOS_FUNCIONES[g] as Record<string, readonly [number, number]>)[campo];
      if (!rango) {
        errores.push({ campo: ruta, motivo: "campo desconocido" });
        continue;
      }
      if (typeof valor !== "number" || !Number.isInteger(valor)) {
        errores.push({ campo: ruta, motivo: "debe ser un número entero" });
      } else if (valor < rango[0] || valor > rango[1]) {
        errores.push({ campo: ruta, motivo: `debe estar entre ${rango[0]} y ${rango[1]}` });
      } else {
        (nuevas[g] as Record<string, number | boolean>)[campo] = valor;
      }
    }
  }
  if (errores.length > 0) return { ok: false, detalles: errores };
  const finales = validarFunciones(nuevas, maxVentilador_s);
  return finales.length > 0 ? { ok: false, detalles: finales } : { ok: true, funciones: nuevas };
}

/** Lo que cambia de `deseadas` respecto a `actuales`, para un `PUT` parcial; `null` si nada. */
export function cambioDeFunciones(
  actuales: FuncionesEstacion,
  deseadas: Partial<{ [G in Grupo]: Partial<FuncionesEstacion[G]> }>,
): Partial<{ [G in Grupo]: Partial<FuncionesEstacion[G]> }> | null {
  const cambio: Record<string, Record<string, unknown>> = {};
  for (const g of GRUPOS) {
    const d = deseadas[g] as Record<string, unknown> | undefined;
    if (!d) continue;
    for (const [campo, valor] of Object.entries(d)) {
      if (valor === undefined || (actuales[g] as Record<string, unknown>)[campo] === valor) continue;
      (cambio[g] ??= {})[campo] = valor;
    }
  }
  return Object.keys(cambio).length > 0 ? (cambio as ReturnType<typeof cambioDeFunciones>) : null;
}
