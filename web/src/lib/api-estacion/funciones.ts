// Parámetros de las funciones de la caja tal como los define docs/api.md («/api/funciones»):
// la luz (horario, brillo, rampa y corte por temperatura), la recirculación del aire, la bomba
// de rellenado y la potencia de cada ventilador añadido (el riego, en riego.ts). La autoridad es el
// firmware (lib/setops_core/src/funciones.cpp); esta copia la usan el simulador y la web para
// no enviar lo que la estación va a rechazar. Si cambia un rango, cambia en los tres sitios.

import { VENTILADOR_POTENCIA_MAXIMA_PCT, VENTILADOR_POTENCIA_MINIMA_PCT, VENTILADOR_POTENCIA_PASO_PCT } from "./ajustes";
import { CONSIGNAS_DE_FABRICA, combinarYValidar } from "./consignas";
import { aplicarCo2, validarCo2 } from "./co2";
import { aplicarFrio, validarFrio } from "./frio";
import { aplicarRiego, validarRiego } from "./riego";
import { aplicarSecado, validarSecado } from "./secado";
import { MAX_TRAMOS_EXTRA, TRAMO_MINIMO_MIN, separacionMin } from "../tramos";
import type { CicloPlaca, Consignas, DetalleError, FuncionesEstacion, GrupoFunciones, ProgramaLuz, TramoPlaca } from "./tipos";

export const MINUTOS_DIA = 1440;
/** La luz enciende como mucho 20 h seguidas al día (y como poco 1 min). */
export const LUZ_TRAMO_MINIMO_MIN = 1;
export const LUZ_TRAMO_MAXIMO_MIN = 20 * 60;

/** Lo que se baja del corte por temperatura para que la luz vuelva (`HISTERESIS_CORTE_LUZ_C`). */
export const HISTERESIS_CORTE_LUZ_C = 2;

/** Brillo, rampa y corte de fábrica de un firmware con la capacidad `luz_regulable`. */
export const LUZ_REGULABLE_DE_FABRICA = { brillo_pct: 100, rampa_min: 0, corte_c: 35 } as const;

/** Rango de esos tres campos de `luz`; solo existen con la capacidad `luz_regulable`. */
export const RANGOS_LUZ_REGULABLE = {
  brillo_pct: [5, 100],
  rampa_min: [0, 120],
  corte_c: [20, 35],
} as const satisfies Record<keyof typeof LUZ_REGULABLE_DE_FABRICA, readonly [number, number]>;

/** `true` si esas funciones son de un firmware con la capacidad `luz_regulable`. */
export function tieneLuzRegulable(f: Pick<FuncionesEstacion, "luz">): boolean {
  return f.luz.brillo_pct !== undefined;
}

/** `true` si esas funciones son de un firmware con la capacidad `luz_apagada`. */
export function admiteLuzApagada(f: Pick<FuncionesEstacion, "luz">): boolean {
  return f.luz.apagada !== undefined;
}

/** `true` si esas funciones son de un firmware con la capacidad `recirculacion_continua`. */
export function admiteRecirculacionContinua(f: Pick<FuncionesEstacion, "recirculacion">): boolean {
  return f.recirculacion.continua !== undefined;
}

/**
 * El horario que sigue la luz con ese id (`horario_de_luz` del firmware): el suyo o, si no tiene, el
 * común con su `apagada`. El corte por temperatura es siempre el común.
 */
export function luzDeSalida(f: Pick<FuncionesEstacion, "luz" | "luces">, id: string): FuncionesEstacion["luz"] {
  const propia = f.luces?.[id];
  return propia ? { ...propia, corte_c: f.luz.corte_c } : f.luz;
}

/** Los de fábrica de un firmware sin las capacidades `ciclo`, `luz_regulable` ni `potencia_propia`. */
export const FUNCIONES_DE_FABRICA: FuncionesEstacion = {
  luz: { encender_min: 8 * 60, apagar_min: 20 * 60 },
  recirculacion: { periodo_s: 1800, duracion_s: 120, con_niebla: true },
  rellenado: { max_s: 30, pausa_s: 1800, rellenados_dia_max: 4 },
};

/**
 * El grupo `ciclo` de fábrica de un firmware con la capacidad `ciclo`: apagado, día desde las
 * 08:00, noche desde las 20:00 y las consignas de noche de fábrica. Sin `tramos`: con la
 * capacidad `tramos` el grupo lleva además `tramos: []`.
 */
export const CICLO_DE_FABRICA: CicloPlaca = {
  activo: false,
  dia_desde_min: 8 * 60,
  noche_desde_min: 20 * 60,
  noche: CONSIGNAS_DE_FABRICA,
};

type Grupo = GrupoFunciones;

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

/** Si a ese minuto del día toca luz: dentro del tramo, [encender, apagar), y sin `apagada`. */
export function luzDentro(luz: FuncionesEstacion["luz"], minutoDelDia: number): boolean {
  if (luz.apagada || !Number.isInteger(minutoDelDia) || minutoDelDia < 0 || minutoDelDia >= MINUTOS_DIA) return false;
  const desde = (((minutoDelDia - luz.encender_min) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
  return desde < duracionLuzMin(luz);
}

/**
 * El brillo de una luz regulada en ese segundo del día (`brillo_luz_pct` del firmware): 0 fuera
 * del tramo, `brillo_pct` dentro y, con `rampa_min`, subiendo desde el principio del tramo y
 * bajando hasta el final. La rampa se acorta a la mitad del tramo si no cabe. Nunca 0 dentro.
 */
export function brilloLuzPct(luz: FuncionesEstacion["luz"], segundoDelDia: number): number {
  if (segundoDelDia < 0 || !luzDentro(luz, Math.floor(segundoDelDia / 60))) return 0;
  const brillo = luz.brillo_pct ?? LUZ_REGULABLE_DE_FABRICA.brillo_pct;
  const DIA_S = MINUTOS_DIA * 60;
  const tramo_s = duracionLuzMin(luz) * 60;
  const pasado_s = (((segundoDelDia - luz.encender_min * 60) % DIA_S) + DIA_S) % DIA_S;
  const rampa_s = Math.min((luz.rampa_min ?? 0) * 60, tramo_s / 2);
  const alBorde_s = Math.min(pasado_s, tramo_s - pasado_s);
  if (rampa_s <= 0 || alBorde_s >= rampa_s) return brillo;
  return Math.max(1, Math.floor((brillo * alBorde_s + rampa_s / 2) / rampa_s));
}

/** Motivo del firmware para una potencia que no vale. */
const MOTIVO_POTENCIA = `debe ser un entero entre ${VENTILADOR_POTENCIA_MINIMA_PCT} y ${VENTILADOR_POTENCIA_MAXIMA_PCT}, múltiplo de ${VENTILADOR_POTENCIA_PASO_PCT}`;
const MOTIVO_SIN_POTENCIA =
  "no es un ventilador añadido de esta caja (el de siempre va en ventilador_potencia_pct de /api/ajustes)";

function potenciaValida(v: unknown): v is number {
  return (
    typeof v === "number" &&
    Number.isInteger(v) &&
    v >= VENTILADOR_POTENCIA_MINIMA_PCT &&
    v <= VENTILADOR_POTENCIA_MAXIMA_PCT &&
    v % VENTILADOR_POTENCIA_PASO_PCT === 0
  );
}

const MOTIVO_TRAMO_LUZ = "la luz debe estar encendida entre 1 min y 20 h al día";

/** Rango de cada campo de `luces.<id>`: los de `luz` sin el corte, que es común. */
const RANGOS_PROGRAMA_LUZ = {
  ...RANGOS_FUNCIONES.luz,
  brillo_pct: RANGOS_LUZ_REGULABLE.brillo_pct,
  rampa_min: RANGOS_LUZ_REGULABLE.rampa_min,
} as const;

function tramoLuzValido(luz: FuncionesEstacion["luz"]): boolean {
  const tramo = duracionLuzMin(luz);
  return tramo >= LUZ_TRAMO_MINIMO_MIN && tramo <= LUZ_TRAMO_MAXIMO_MIN;
}

/** Lo que no vale de la programación propia de una luz. */
function validarProgramaLuz(id: string, p: ProgramaLuz): DetalleError[] {
  const errores = Object.entries(RANGOS_PROGRAMA_LUZ).flatMap(([campo, [minimo, maximo]]) => {
    const valor = p[campo as keyof typeof RANGOS_PROGRAMA_LUZ];
    return Number.isInteger(valor) && valor >= minimo && valor <= maximo
      ? []
      : [{ campo: `luces.${id}.${campo}`, motivo: `debe estar entre ${minimo} y ${maximo}` }];
  });
  return errores.length > 0 || tramoLuzValido(p) ? errores : [{ campo: `luces.${id}.apagar_min`, motivo: MOTIVO_TRAMO_LUZ }];
}

/**
 * Un `luces` parcial sobre `nuevas`, como `aplicar_luces` del firmware: `null` devuelve la luz a la
 * común, y la que estrena programación parte de la común, sin su `apagada`.
 */
function aplicarLuces(nuevas: FuncionesEstacion, datos: Record<string, unknown>): DetalleError[] {
  const errores: DetalleError[] = [];
  const luces = nuevas.luces!;
  for (const [id, valor] of Object.entries(datos)) {
    const ruta = `luces.${id}`;
    if (!Object.hasOwn(luces, id)) {
      errores.push({ campo: ruta, motivo: "no es una luz de esta caja" });
      continue;
    }
    if (valor === null) {
      luces[id] = null;
      continue;
    }
    if (!esObjeto(valor)) {
      errores.push({ campo: ruta, motivo: "debe ser un objeto o null" });
      continue;
    }
    const { encender_min, apagar_min, brillo_pct = LUZ_REGULABLE_DE_FABRICA.brillo_pct, rampa_min = 0 } = nuevas.luz;
    const p: ProgramaLuz = luces[id] ? { ...luces[id] } : { encender_min, apagar_min, brillo_pct, rampa_min, apagada: false };
    const suyos: DetalleError[] = [];
    for (const [campo, v] of Object.entries(valor)) {
      const donde = `${ruta}.${campo}`;
      if (campo === "apagada") {
        if (typeof v === "boolean") p.apagada = v;
        else suyos.push({ campo: donde, motivo: "debe ser true o false" });
      } else if (!Object.hasOwn(RANGOS_PROGRAMA_LUZ, campo)) {
        suyos.push({ campo: donde, motivo: campo === "corte_c" ? "el corte por temperatura es común: va en luz.corte_c" : "campo desconocido" });
      } else if (typeof v !== "number" || !Number.isInteger(v)) {
        suyos.push({ campo: donde, motivo: "debe ser un número entero" });
      } else {
        p[campo as keyof typeof RANGOS_PROGRAMA_LUZ] = v;
      }
    }
    if (suyos.length === 0) suyos.push(...validarProgramaLuz(id, p));
    if (suyos.length === 0) luces[id] = p;
    errores.push(...suyos);
  }
  return errores;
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
  if (tieneLuzRegulable(f)) {
    for (const [campo, [minimo, maximo]] of Object.entries(RANGOS_LUZ_REGULABLE)) {
      const valor = f.luz[campo as keyof typeof RANGOS_LUZ_REGULABLE];
      if (!Number.isInteger(valor) || valor! < minimo || valor! > maximo) {
        errores.push({ campo: `luz.${campo}`, motivo: `debe estar entre ${minimo} y ${maximo}` });
      }
    }
  }
  for (const [id, pct] of Object.entries(f.potencias ?? {})) {
    if (!potenciaValida(pct)) errores.push({ campo: `potencias.${id}`, motivo: MOTIVO_POTENCIA });
  }
  if (errores.length > 0) return errores;
  if (!tramoLuzValido(f.luz)) errores.push({ campo: "luz.apagar_min", motivo: MOTIVO_TRAMO_LUZ });
  for (const [id, p] of Object.entries(f.luces ?? {})) if (p) errores.push(...validarProgramaLuz(id, p));
  if (f.recirculacion.duracion_s >= f.recirculacion.periodo_s) {
    errores.push({ campo: "recirculacion.duracion_s", motivo: "debe ser menor que periodo_s" });
  }
  if (maxVentilador_s !== undefined && maxVentilador_s !== null && f.recirculacion.duracion_s > maxVentilador_s) {
    errores.push({
      campo: "recirculacion.duracion_s",
      motivo: `no puede pasar de tiempos_maximos.ventilador_s (${maxVentilador_s})`,
    });
  }
  if (f.riego) errores.push(...validarRiego(f.riego));
  if (f.secado) errores.push(...validarSecado(f.secado));
  if (f.frio) errores.push(...validarFrio(f.frio));
  if (f.co2) errores.push(...validarCo2(f.co2));
  if (f.ciclo) errores.push(...validarCiclo(f.ciclo));
  return errores;
}

const PREFIJO_NOCHE = "ciclo.noche";

function deNoche(detalles: DetalleError[]): DetalleError[] {
  return detalles.map((d) => ({ campo: d.campo ? `${PREFIJO_NOCHE}.${d.campo}` : PREFIJO_NOCHE, motivo: d.motivo }));
}

/** Rangos y reglas del grupo `ciclo`: las consignas de noche se validan enteras. */
export function validarCiclo(ciclo: CicloPlaca): DetalleError[] {
  const errores: DetalleError[] = [];
  for (const campo of ["dia_desde_min", "noche_desde_min"] as const) {
    const valor = ciclo[campo];
    if (!Number.isInteger(valor) || valor < 0 || valor > MINUTOS_DIA - 1) {
      errores.push({ campo: `ciclo.${campo}`, motivo: `debe estar entre 0 y ${MINUTOS_DIA - 1}` });
    }
  }
  if (errores.length > 0) return errores;
  if (ciclo.dia_desde_min === ciclo.noche_desde_min) {
    errores.push({ campo: "ciclo.noche_desde_min", motivo: "debe ser distinto de dia_desde_min" });
  }
  const noche = combinarYValidar(ciclo.noche, {});
  if (!noche.ok) errores.push(...deNoche(noche.detalles));
  // Los tramos de más (capacidad `tramos`): cada uno con unas consignas que valen enteras y, con
  // alguno, ningún tramo del día (tampoco el día ni la noche) de menos de TRAMO_MINIMO_MIN.
  const tramos = ciclo.tramos ?? [];
  if (tramos.length > MAX_TRAMOS_EXTRA) {
    errores.push({ campo: "ciclo.tramos", motivo: MOTIVO_DEMASIADOS_TRAMOS });
    return errores;
  }
  if (
    tramos.length > 0 &&
    ciclo.dia_desde_min !== ciclo.noche_desde_min &&
    separacionMin(ciclo.dia_desde_min, ciclo.noche_desde_min) < TRAMO_MINIMO_MIN
  ) {
    errores.push({ campo: "ciclo.noche_desde_min", motivo: MOTIVO_TRAMO_CORTO });
  }
  tramos.forEach((tramo, i) => {
    if (!Number.isInteger(tramo.desde_min) || tramo.desde_min < 0 || tramo.desde_min > MINUTOS_DIA - 1) {
      errores.push({ campo: `ciclo.tramos.${i}.desde_min`, motivo: `debe estar entre 0 y ${MINUTOS_DIA - 1}` });
      return;
    }
    const cerca =
      separacionMin(tramo.desde_min, ciclo.dia_desde_min) < TRAMO_MINIMO_MIN ||
      separacionMin(tramo.desde_min, ciclo.noche_desde_min) < TRAMO_MINIMO_MIN ||
      tramos.slice(0, i).some((otro) => separacionMin(tramo.desde_min, otro.desde_min) < TRAMO_MINIMO_MIN);
    if (cerca) errores.push({ campo: `ciclo.tramos.${i}.desde_min`, motivo: MOTIVO_TRAMO_CORTO });
    const suyas = combinarYValidar(tramo.consignas, {});
    if (!suyas.ok) errores.push(...deTramo(i, suyas.detalles));
  });
  return errores;
}

const MOTIVO_DEMASIADOS_TRAMOS = `como mucho ${MAX_TRAMOS_EXTRA} tramos además del día y la noche`;
const MOTIVO_TRAMO_CORTO = `cada tramo debe durar al menos ${TRAMO_MINIMO_MIN} min: su inicio debe estar a esa distancia del de los demás`;

function deTramo(indice: number, detalles: DetalleError[]): DetalleError[] {
  const prefijo = `ciclo.tramos.${indice}.consignas`;
  return detalles.map((d) => ({ campo: d.campo ? `${prefijo}.${d.campo}` : prefijo, motivo: d.motivo }));
}

/**
 * Lee `ciclo.tramos` de un `PUT /api/funciones` (`leer_tramos` del firmware): la lista entera,
 * que sustituye a la que había. A las consignas de cada tramo, lo que les falte se toma de
 * `base`. Los errores llevan el índice del tramo en la lista recibida.
 */
function leerTramos(valor: unknown, base: Consignas): { tramos: TramoPlaca[]; errores: DetalleError[] } {
  if (!Array.isArray(valor)) return { tramos: [], errores: [{ campo: "ciclo.tramos", motivo: "debe ser una lista" }] };
  if (valor.length > MAX_TRAMOS_EXTRA) return { tramos: [], errores: [{ campo: "ciclo.tramos", motivo: MOTIVO_DEMASIADOS_TRAMOS }] };
  const errores: DetalleError[] = [];
  const tramos: TramoPlaca[] = valor.map((elemento: unknown, i) => {
    const ruta = `ciclo.tramos.${i}`;
    const tramo: TramoPlaca = { desde_min: 0, consignas: structuredClone(base) };
    if (!esObjeto(elemento)) {
      errores.push({ campo: ruta, motivo: "debe ser un objeto" });
      return tramo;
    }
    for (const [campo, v] of Object.entries(elemento)) {
      if (campo === "desde_min") {
        if (typeof v !== "number" || !Number.isInteger(v)) errores.push({ campo: `${ruta}.desde_min`, motivo: "debe ser un número entero" });
        else if (v < 0 || v > MINUTOS_DIA - 1) errores.push({ campo: `${ruta}.desde_min`, motivo: `debe estar entre 0 y ${MINUTOS_DIA - 1}` });
        else tramo.desde_min = v;
      } else if (campo === "consignas") {
        if (!esObjeto(v)) {
          errores.push({ campo: `${ruta}.consignas`, motivo: "debe ser un objeto" });
          continue;
        }
        const r = combinarYValidar(base, v);
        if (r.ok) tramo.consignas = r.consignas;
        else errores.push(...deTramo(i, r.detalles));
      } else {
        errores.push({ campo: `${ruta}.${campo}`, motivo: "campo desconocido" });
      }
    }
    if (!Object.hasOwn(elemento, "desde_min")) errores.push({ campo: `${ruta}.desde_min`, motivo: "falta" });
    return tramo;
  });
  return { tramos, errores };
}

/**
 * El tramo de más con el que regula la placa (`tramo_extra_en_vigor` del firmware): su índice en
 * `ciclo.tramos`, o `null` si rigen el día o la noche. Siempre `null` con el ciclo apagado, sin
 * hora (`minutoDelDia` null) o sin tramos de más; si uno empieza a la vez que el día o la noche
 * (no pasa la validación), ganan ellos.
 */
export function extraDeLaPlaca(ciclo: CicloPlaca | undefined, minutoDelDia: number | null): number | null {
  if (!ciclo?.activo || minutoDelDia === null || !ciclo.tramos?.length) return null;
  if (!Number.isInteger(minutoDelDia) || minutoDelDia < 0 || minutoDelDia >= MINUTOS_DIA) return null;
  if (ciclo.dia_desde_min === ciclo.noche_desde_min) return null;
  const hace = (desde: number) => (((minutoDelDia - desde) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
  let mejor = Math.min(hace(ciclo.dia_desde_min), hace(ciclo.noche_desde_min));
  let indice: number | null = null;
  ciclo.tramos.forEach((tramo, i) => {
    if (hace(tramo.desde_min) < mejor) {
      mejor = hace(tramo.desde_min);
      indice = i;
    }
  });
  return indice;
}

/**
 * El tramo con el que regula la placa (`tramo_en_vigor` del firmware): noche solo con el ciclo
 * activo y el minuto de su hora local dentro de [noche_desde_min, dia_desde_min). Sin hora
 * (`minutoDelDia` null), de día.
 */
export function tramoDeLaPlaca(ciclo: CicloPlaca | undefined, minutoDelDia: number | null): "dia" | "noche" {
  if (!ciclo?.activo || minutoDelDia === null) return "dia";
  if (!Number.isInteger(minutoDelDia) || minutoDelDia < 0 || minutoDelDia >= MINUTOS_DIA) return "dia";
  if (ciclo.dia_desde_min === ciclo.noche_desde_min) return "dia";
  const mod = (n: number) => ((n % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
  return mod(minutoDelDia - ciclo.noche_desde_min) < mod(ciclo.dia_desde_min - ciclo.noche_desde_min) ? "noche" : "dia";
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export type ResultadoFunciones = { ok: true; funciones: FuncionesEstacion } | { ok: false; detalles: DetalleError[] };


/**
 * Combina un `PUT /api/funciones` (parcial por grupo y campo) con lo actual y valida el
 * resultado, como `combinar_funciones` del firmware: todo o nada, grupos y campos
 * desconocidos rechazados, con los mismos motivos. `dia` son las consignas de `/api/consignas`:
 * lo que le falte a un tramo de más de `ciclo.tramos` (sin ellas, de las de noche).
 */
export function combinarFunciones(actual: FuncionesEstacion, cuerpo: unknown, maxVentilador_s: number, dia?: Consignas): ResultadoFunciones {
  if (!esObjeto(cuerpo)) return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  const errores: DetalleError[] = [];
  const nuevas: FuncionesEstacion = structuredClone(actual);
  for (const [grupo, datos] of Object.entries(cuerpo)) {
    // Solo los firmwares con la capacidad `ciclo` tienen el grupo.
    if (grupo === "ciclo" && nuevas.ciclo) {
      if (!esObjeto(datos)) {
        errores.push({ campo: grupo, motivo: "debe ser un objeto" });
        continue;
      }
      for (const [campo, valor] of Object.entries(datos)) {
        const ruta = `ciclo.${campo}`;
        if (campo === "activo") {
          if (typeof valor === "boolean") nuevas.ciclo.activo = valor;
          else errores.push({ campo: ruta, motivo: "debe ser true o false" });
        } else if (campo === "dia_desde_min" || campo === "noche_desde_min") {
          if (typeof valor !== "number" || !Number.isInteger(valor)) {
            errores.push({ campo: ruta, motivo: "debe ser un número entero" });
          } else if (valor < 0 || valor > MINUTOS_DIA - 1) {
            errores.push({ campo: ruta, motivo: `debe estar entre 0 y ${MINUTOS_DIA - 1}` });
          } else {
            nuevas.ciclo[campo] = valor;
          }
        } else if (campo === "noche") {
          // Parcial sobre las de noche que hay, con los rangos y las reglas de las consignas.
          const noche = esObjeto(valor)
            ? combinarYValidar(nuevas.ciclo.noche, valor)
            : { ok: false as const, detalles: [{ campo: "", motivo: "debe ser un objeto" }] };
          if (noche.ok) nuevas.ciclo.noche = noche.consignas;
          else errores.push(...deNoche(noche.detalles));
        } else if (campo === "tramos" && nuevas.ciclo.tramos !== undefined) {
          // Solo con la capacidad `tramos`. La lista entera sustituye a la que había.
          const leidos = leerTramos(valor, dia ?? actual.ciclo!.noche);
          if (leidos.errores.length === 0) nuevas.ciclo.tramos = leidos.tramos;
          else errores.push(...leidos.errores);
        } else {
          errores.push({ campo: ruta, motivo: "campo desconocido" });
        }
      }
      continue;
    }
    // Solo los firmwares con la capacidad `riego` tienen el grupo.
    if (grupo === "riego" && nuevas.riego) {
      if (esObjeto(datos)) errores.push(...aplicarRiego(nuevas.riego, datos));
      else errores.push({ campo: grupo, motivo: "debe ser un objeto" });
      continue;
    }
    // Solo los firmwares con la capacidad `secado` tienen el grupo.
    if (grupo === "secado" && nuevas.secado) {
      if (esObjeto(datos)) errores.push(...aplicarSecado(nuevas.secado, datos));
      else errores.push({ campo: grupo, motivo: "debe ser un objeto" });
      continue;
    }
    // Y el del aparato de frío, con la capacidad `frio`.
    if (grupo === "frio" && nuevas.frio) {
      if (esObjeto(datos)) errores.push(...aplicarFrio(nuevas.frio, datos));
      else errores.push({ campo: grupo, motivo: "debe ser un objeto" });
      continue;
    }
    // Y el de la válvula de CO₂, con la capacidad `co2`.
    if (grupo === "co2" && nuevas.co2) {
      if (esObjeto(datos)) errores.push(...aplicarCo2(nuevas.co2, datos));
      else errores.push({ campo: grupo, motivo: "debe ser un objeto" });
      continue;
    }
    // Solo con la capacidad `potencia_propia`: un campo por ventilador añadido.
    if (grupo === "potencias" && nuevas.potencias) {
      if (!esObjeto(datos)) {
        errores.push({ campo: grupo, motivo: "debe ser un objeto" });
        continue;
      }
      for (const [id, valor] of Object.entries(datos)) {
        if (!Object.hasOwn(nuevas.potencias, id)) errores.push({ campo: `potencias.${id}`, motivo: MOTIVO_SIN_POTENCIA });
        else if (!potenciaValida(valor)) errores.push({ campo: `potencias.${id}`, motivo: MOTIVO_POTENCIA });
        else nuevas.potencias[id] = valor;
      }
      continue;
    }
    // Solo con la capacidad `luz_por_canal`: al final, porque parte de la común ya cambiada.
    if (grupo === "luces" && nuevas.luces) continue;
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
      if (g === "recirculacion" && campo === "continua" && admiteRecirculacionContinua(actual)) {
        if (typeof valor === "boolean") nuevas.recirculacion.continua = valor;
        else errores.push({ campo: ruta, motivo: "debe ser true o false" });
        continue;
      }
      if (g === "luz" && campo === "apagada" && admiteLuzApagada(actual)) {
        if (typeof valor === "boolean") nuevas.luz.apagada = valor;
        else errores.push({ campo: ruta, motivo: "debe ser true o false" });
        continue;
      }
      const rangos: Record<string, readonly [number, number]> =
        g === "luz" && tieneLuzRegulable(actual) ? { ...RANGOS_FUNCIONES.luz, ...RANGOS_LUZ_REGULABLE } : RANGOS_FUNCIONES[g];
      const rango = Object.hasOwn(rangos, campo) ? rangos[campo] : undefined;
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
  if ("luces" in cuerpo && nuevas.luces) {
    if (esObjeto(cuerpo.luces)) errores.push(...aplicarLuces(nuevas, cuerpo.luces));
    else errores.push({ campo: "luces", motivo: "debe ser un objeto" });
  }
  if (errores.length > 0) return { ok: false, detalles: errores };
  const finales = validarFunciones(nuevas, maxVentilador_s);
  if (finales.length > 0) return { ok: false, detalles: finales };
  // Ya validados, con los errores en el orden en que llegaron: se guardan por su hora.
  nuevas.ciclo?.tramos?.sort((a, b) => a.desde_min - b.desde_min);
  return { ok: true, funciones: nuevas };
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
