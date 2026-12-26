// Actividad de los actuadores, agua y energía: cuánto trabaja cada salida de una caja
// (tiempo encendida, encendidos, ciclo de trabajo y duración media de cada encendido), por
// día y en total, y lo que gasta estimado con la potencia y el caudal que se ponen en la
// ficha de la placa. Aquí solo están los cálculos, sin base de datos: lo que se lee de ella
// está en src/lib/actividad-datos.ts.
//
// De dónde sale cada cifra:
// - El histórico guarda, por minuto, la fracción de los sondeos en que cada salida estaba
//   encendida (`<salida>_on`, 0–1) y, de las que dicen su potencia, esa fracción por la del PWM
//   (`ventilador_carga`). Lo que la retención ya borró queda en las medias de cada hora
//   (`lecturas_hora`), que dan el tiempo pero no los encendidos.
// - Los encendidos se cuentan por minuto, como en las franjas de las gráficas
//   (`resumenActividad`, src/lib/grafica.ts): un minuto con actividad que sigue a uno sin
//   ella, sin dato o a un hueco. Dos encendidos dentro del mismo minuto, o en minutos
//   seguidos, cuentan como uno; uno que atraviesa un hueco cuenta como dos.
// - El ciclo de trabajo es el tiempo encendida entre el tiempo con dato: los huecos (caja o
//   web apagadas) no cuentan ni a favor ni en contra.
// - Energía = potencia × tiempo encendida (el ventilador, × la potencia del PWM a la que
//   giraba, proporcional: una estimación por arriba). Agua = caudal × tiempo encendido de
//   cada atomizador y de la bomba de riego. Todo es una estimación y se presenta con su dato de partida.
// - Las salidas añadidas (capacidad `salidas_extra`) cuentan igual, con su id: su actividad
//   sale de `actividad_salidas` y lo que hacen, de su función (`humedad` lleva agua como los
//   atomizadores; los ventiladores y la luz con PWM gastan según su carga, como el ventilador). Las
//   cuatro de siempre están siempre; las añadidas, solo si tienen algún dato.

import { funcionDe, funcionRegulable } from "./api-estacion/composicion";
import { IDS_ACTUADOR, esIdFijo, nombreSalida, type FuncionSalida, type IdActuador } from "./api-estacion/tipos";
import { duracion } from "./duracion";
import { instanteLocal, partesLocales } from "./zona-horaria";
import { formatearDia } from "./fechas";
import { ordenarSalidas } from "./explicacion";

/** Los atomizadores de siempre. */
export const ATOMIZADORES = ["atomizador_a", "atomizador_b"] as const satisfies readonly IdActuador[];

/**
 * ¿Lleva agua (un atomizador: función `humedad`)? Las de siempre por su id; las añadidas,
 * por la función que se diga.
 */
export function esAtomizador(id: string, funcion?: FuncionSalida | null): boolean {
  if (esIdFijo(id)) return (ATOMIZADORES as readonly string[]).includes(id);
  return funcionDe(id, funcion) === "humedad";
}

/** ¿Es la bomba de riego? Su caudal se pone y se dice en ml/min: en ml/h serían decenas de miles. */
export function esRiego(id: string, funcion?: FuncionSalida | null): boolean {
  return funcionDe(id, funcion) === "riego";
}

/** ¿Mueve agua? Los atomizadores y la bomba de riego: las salidas con caudal. */
export function llevaAgua(id: string, funcion?: FuncionSalida | null): boolean {
  return esAtomizador(id, funcion) || esRiego(id, funcion);
}

// --- Consumo de cada salida (lo que se pone a mano) ----------------------------------------

export interface ConsumoSalida {
  /** Vatios con la salida encendida (el ventilador, a plena potencia). `null` = sin poner. */
  potencia_w: number | null;
  /** Solo atomizadores y bomba de riego: mililitros de agua por hora encendido. `null` = sin poner. */
  caudal_ml_h: number | null;
}

/** Lo de cada salida: las cuatro de siempre están siempre; las añadidas, si tienen algo puesto. */
export type ConsumoSalidas = Record<IdActuador, ConsumoSalida> & Partial<Record<string, ConsumoSalida>>;

export function consumoVacio(): ConsumoSalidas {
  return Object.fromEntries(IDS_ACTUADOR.map((id) => [id, { potencia_w: null, caudal_ml_h: null }])) as ConsumoSalidas;
}

const SIN_CONSUMO: ConsumoSalida = Object.freeze({ potencia_w: null, caudal_ml_h: null });

/** Lo puesto de una salida (sin poner si no hay nada). */
export function consumoDe(consumo: ConsumoSalidas, id: string): ConsumoSalida {
  return consumo[id] ?? SIN_CONSUMO;
}

/** Límites de lo que se acepta (los mismos que los CHECK de la migración 64). */
export const POTENCIA_MAXIMA_W = 5_000;
export const CAUDAL_MAXIMO_ML_H = 10_000;
/** El de la bomba de riego, en ml/min (lo que admite la base, en ml/h). */
export const CAUDAL_RIEGO_MAXIMO_ML_MIN = 10_000;
/** Precio del kWh: de 0 a este valor, en la moneda que se use. */
export const PRECIO_MAXIMO_KWH = 100;

/**
 * Lee un número positivo de un campo de formulario: vacío = `null` (sin poner). Acepta la
 * coma decimal. Devuelve el mensaje si no vale.
 */
export function leerPositivo(
  texto: string,
  maximo: number,
  que: string,
): { ok: true; valor: number | null } | { ok: false; mensaje: string } {
  const limpio = texto.trim();
  if (!limpio) return { ok: true, valor: null };
  const valor = Number(limpio.replace(",", "."));
  if (!Number.isFinite(valor) || valor <= 0 || valor > maximo) {
    return { ok: false, mensaje: `${que}: tiene que ser un número mayor que 0 y de ${maximo.toLocaleString("es-ES")} como mucho, o vacío.` };
  }
  return { ok: true, valor };
}

/** ¿Hay algo puesto con lo que estimar energía o agua? */
export function hayConsumo(consumo: ConsumoSalidas): boolean {
  return Object.values(consumo).some((c) => c !== undefined && (c.potencia_w !== null || c.caudal_ml_h !== null));
}

// --- Filas del histórico --------------------------------------------------------------------

/** Una fila del histórico vista por la actividad: un minuto, o una hora ya resumida. */
export interface FilaActividad {
  /** Segundos Unix: el minuto, o el inicio de la hora. */
  t: number;
  /** Fila por minuto (cuenta encendidos) o resumen de una hora (solo tiempos). */
  minuto: boolean;
  /**
   * Fracción media encendida de cada salida (0–1); `null` sin dato. Las cuatro de siempre
   * siempre; las añadidas solo si tienen dato en la fila.
   */
  on: Record<IdActuador, number | null> & Partial<Record<string, number | null>>;
  /** Minutos con dato de cada salida (en una fila por minuto, 1 o 0). */
  n: Record<IdActuador, number> & Partial<Record<string, number>>;
  /** Carga media del ventilador (encendido × potencia del PWM, 0–1) y en cuántos minutos se guardó. */
  carga: number | null;
  cargaN: number;
  /** Lo mismo de las salidas añadidas que dicen su potencia (los ventiladores y, desde el firmware 0.34.0, la luz), por id. */
  cargas?: Record<string, { media: number | null; n: number }>;
  /** La función de cada salida añadida de la fila, por id (`null` si no se sabía). */
  funciones?: Record<string, FuncionSalida | null>;
  /** Minutos con algún atomizador encendido (lo que gasta el depósito, src/lib/mantenimiento.ts). */
  atomizadorAlguno: number;
  /**
   * Minutos en que la variable de cada salida pedía encenderla: humedad por debajo de su
   * banda (atomizadores), CO₂ por encima del máximo (ventilador), temperatura por debajo de
   * su banda (calentador). En una hora resumida, con sus medias. Las añadidas, según su
   * función (las que no regulan una variable, nunca).
   */
  pide: Record<IdActuador, number> & Partial<Record<string, number>>;
  /**
   * Solo en las filas que juntan varios minutos seguidos ya sumados en la base (de un mismo
   * cuarto de hora, src/lib/actividad-datos.ts): `minuto` es `true`, `on` lleva la media y `n`
   * los minutos con dato, y esto lo que ya está contado como lo contarían sus minutos uno a uno.
   */
  suma?: {
    /** Minutos encendida de cada salida (suma de las fracciones). */
    on: Partial<Record<string, number>>;
    /** Minutos a plena potencia (`carga_s` / 60). */
    carga: Partial<Record<string, number>>;
    /** Encendidos de sus minutos, cada uno mirando el minuto anterior al suyo. */
    encendidos: Partial<Record<string, number>>;
    /**
     * Su último minuto y la fracción de cada salida en él (`null` o sin clave: sin dato), para
     * la fila por minuto que siga. Basta en la última de las sumadas de un rango: las sumadas
     * cuentan sus encendidos sin mirar lo anterior.
     */
    ultimo?: { t: number; on: Partial<Record<string, number | null>> };
  };
}

// --- Cifras ---------------------------------------------------------------------------------

export interface CifrasSalida {
  /** Segundos encendida (suma de las fracciones). */
  encendido_s: number;
  /** Segundos con dato de esta salida. */
  con_dato_s: number;
  /** Parte del tiempo con dato en que estuvo encendida (0–1); `null` sin dato. */
  ciclo: number | null;
  /** Encendidos contados por minuto; `null` si no hay filas por minuto con dato. */
  encendidos: number | null;
  /** Parte del rato solo tiene medias horarias: los encendidos se cuentan del resto. */
  encendidos_parcial: boolean;
  /** Duración media de cada encendido (de las filas por minuto); `null` sin encendidos. */
  media_s: number | null;
  /** Segundos equivalentes a plena potencia (los ventiladores y la luz con PWM); igual a `encendido_s` en las demás. */
  carga_s: number;
  /** Segundos en que su variable la pedía (ver `FilaActividad.pide`). */
  pedido_s: number;
  /** Estimaciones: `null` sin potencia o sin caudal puestos. */
  energia_kwh: number | null;
  agua_l: number | null;
}

export interface Acumulado {
  /** Las cuatro de siempre y las añadidas con algún dato. */
  salidas: Record<IdActuador, CifrasSalida> & Partial<Record<string, CifrasSalida>>;
  /** Suma de las salidas con potencia; `null` si ninguna la tiene. */
  energia_kwh: number | null;
  /** Suma de los atomizadores y del riego con caudal; `null` si ninguno lo tiene. */
  agua_l: number | null;
  /** Energía por el precio del kWh; `null` sin precio o sin energía. */
  coste: number | null;
  /** Segundos con algún atomizador encendido. */
  atomizador_alguno_s: number;
}

export interface DiaActividad extends Acumulado {
  /** `AAAA-MM-DD` del reloj de la zona. */
  dia: string;
  /** El día recortado al periodo: `[desde_s, hasta_s)`. */
  desde_s: number;
  hasta_s: number;
}

export type TipoSenal = "sin_parar" | "sin_encender";

/** Algo que destacar: una salida que no paró en un día entero, o que no se encendió cuando debía. */
export interface SenalActividad {
  salida: string;
  tipo: TipoSenal;
  /** El día, en `sin_parar`. */
  dia?: string;
  texto: string;
}

export interface ResumenActividad {
  desde_s: number;
  hasta_s: number;
  total: Acumulado;
  dias: DiaActividad[];
  /**
   * Salidas con algún dato en el periodo (instaladas), en el orden de siempre: las cuatro de
   * siempre y detrás las añadidas.
   */
  salidas: string[];
  /** Qué hace cada salida de `salidas` (`humedad`, `extraccion`…); `null` si no se sabe. */
  funciones: Record<string, FuncionSalida | null>;
  senales: SenalActividad[];
  /** Parte del periodo sale de medias horarias (la retención borró sus minutos). */
  recortado: boolean;
  consumo: ConsumoSalidas;
  precio_kwh: number | null;
}

/** Un día seguido con más de este tiempo con dato y encendida al menos el 99 % «no paró». */
export const DIA_COMPLETO_S = 20 * 3_600;
/** Tiempo con dato mínimo para decir que una salida «no se encendió nunca». */
export const MINIMO_SIN_ENCENDER_S = 6 * 3_600;
/** Y su variable tiene que haberla pedido al menos este rato. */
export const MINIMO_PEDIDO_S = 30 * 60;
/** Dos filas por minuto con más separación que esta no son seguidas: hay un hueco. */
export const SEGUIDO_S = 90;

interface Contador {
  encendido_s: number;
  con_dato_s: number;
  encendidos: number;
  conMinutos: boolean;
  conHoras: boolean;
  /** Segundos encendida en las filas por minuto: los que reparten los encendidos. */
  encendidoMinutos_s: number;
  carga_s: number;
  pedido_s: number;
}

const contadorVacio = (): Contador => ({
  encendido_s: 0,
  con_dato_s: 0,
  encendidos: 0,
  conMinutos: false,
  conHoras: false,
  encendidoMinutos_s: 0,
  carga_s: 0,
  pedido_s: 0,
});

interface Cubo {
  salidas: Record<string, Contador>;
  alguno_s: number;
}

const cuboVacio = (ids: readonly string[]): Cubo => ({
  salidas: Object.fromEntries(ids.map((id) => [id, contadorVacio()])),
  alguno_s: 0,
});

/** Energía (kWh) y agua (L) de una salida con su consumo. */
function estimar(id: string, funcion: FuncionSalida | null, c: { encendido_s: number; carga_s: number }, consumo: ConsumoSalida) {
  const energia_kwh = consumo.potencia_w === null ? null : (consumo.potencia_w * c.carga_s) / 3_600_000;
  const agua_l =
    consumo.caudal_ml_h === null || !llevaAgua(id, funcion) ? null : (consumo.caudal_ml_h * c.encendido_s) / 3_600_000;
  return { energia_kwh, agua_l };
}

function sumaONull(valores: (number | null)[]): number | null {
  const con = valores.filter((v): v is number => v !== null);
  return con.length === 0 ? null : con.reduce((s, v) => s + v, 0);
}

function cerrar(cubo: Cubo, consumo: ConsumoSalidas, precio_kwh: number | null, funciones: Record<string, FuncionSalida | null>): Acumulado {
  const ids = Object.keys(cubo.salidas);
  const salidas = Object.fromEntries(
    ids.map((id) => {
      const c = cubo.salidas[id];
      const encendidos = c.conMinutos ? c.encendidos : null;
      const cifras: CifrasSalida = {
        encendido_s: c.encendido_s,
        con_dato_s: c.con_dato_s,
        ciclo: c.con_dato_s > 0 ? Math.min(1, c.encendido_s / c.con_dato_s) : null,
        encendidos,
        encendidos_parcial: c.conMinutos && c.conHoras,
        media_s: encendidos ? c.encendidoMinutos_s / encendidos : null,
        carga_s: c.carga_s,
        pedido_s: c.pedido_s,
        ...estimar(id, funciones[id] ?? null, c, consumoDe(consumo, id)),
      };
      return [id, cifras];
    }),
  ) as Acumulado["salidas"];
  const energia_kwh = sumaONull(ids.map((id) => salidas[id]!.energia_kwh));
  return {
    salidas,
    energia_kwh,
    agua_l: sumaONull(ids.map((id) => salidas[id]!.agua_l)),
    coste: energia_kwh === null || precio_kwh === null ? null : energia_kwh * precio_kwh,
    atomizador_alguno_s: cubo.alguno_s,
  };
}

/** `AAAA-MM-DD` del día local de `t_s`. */
export function diaLocal(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${p.anio}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/** Los días locales que toca `[desde_s, hasta_s)`, cada uno recortado al periodo. */
export function diasDelPeriodo(desde_s: number, hasta_s: number, zona: string): { dia: string; desde_s: number; hasta_s: number }[] {
  const dias: { dia: string; desde_s: number; hasta_s: number }[] = [];
  let t = desde_s;
  while (t < hasta_s) {
    const p = partesLocales(t, zona);
    const fin = instanteLocal(p.anio, p.mes, p.dia + 1, 0, zona);
    dias.push({ dia: diaLocal(t, zona), desde_s: t, hasta_s: Math.min(fin, hasta_s) });
    t = fin;
  }
  return dias;
}

export interface OpcionesActividad {
  desde_s: number;
  hasta_s: number;
  zona: string;
  consumo?: ConsumoSalidas;
  precio_kwh?: number | null;
}

/** Las salidas de unas filas, por función: las cuatro de siempre y las añadidas con dato, con su función. */
function salidasDeFilas(filas: readonly FilaActividad[]): { ids: string[]; funciones: Record<string, FuncionSalida | null> } {
  const funciones: Record<string, FuncionSalida | null> = Object.fromEntries(IDS_ACTUADOR.map((id) => [id, funcionDe(id)]));
  const extras = new Set<string>();
  for (const f of filas) {
    for (const id of Object.keys(f.on)) {
      if (esIdFijo(id)) continue;
      extras.add(id);
      const funcion = f.funciones?.[id];
      if (funcion) funciones[id] = funcion;
      else funciones[id] ??= null;
    }
  }
  // Por función, como en «Ahora» y el inicio (`ordenarSalidas`): el atomizador C junto a A y B.
  const porId = Object.fromEntries([...IDS_ACTUADOR, ...[...extras].sort()].map((id) => [id, { funcion: funciones[id] ?? undefined }]));
  return { ids: ordenarSalidas(porId).map(([id]) => id), funciones };
}

/**
 * Cuánto trabajó cada salida en `[desde_s, hasta_s)`, por día local y en total, con las
 * señales que destacar. `filas` en cualquier orden; las que caen fuera del periodo se
 * ignoran (una hora resumida cuenta en el día en que empieza).
 */
export function calcularActividad(filas: FilaActividad[], opciones: OpcionesActividad): ResumenActividad {
  const { desde_s, hasta_s, zona } = opciones;
  const consumo = opciones.consumo ?? consumoVacio();
  const precio_kwh = opciones.precio_kwh ?? null;
  const dias = diasDelPeriodo(desde_s, hasta_s, zona);
  const ordenadas = filas.filter((f) => f.t >= desde_s - 3_599 && f.t < hasta_s).sort((a, b) => a.t - b.t);
  const { ids, funciones } = salidasDeFilas(ordenadas);
  const cubos = new Map(dias.map((d) => [d.dia, cuboVacio(ids)]));
  const total = cuboVacio(ids);

  // Por salida: si la fila por minuto anterior tenía actividad y cuándo fue.
  const anterior: Record<string, { encendido: boolean; t: number | null }> = Object.fromEntries(
    ids.map((id) => [id, { encendido: false, t: null as number | null }]),
  );
  let recortado = false;

  // Las filas van por orden: el día de cada una se busca avanzando por los del periodo, sin
  // pasar cada instante por el reloj de la zona (con meses de filas, eso era lo que más tardaba).
  let diaActual = 0;
  for (const f of ordenadas) {
    const instante = Math.max(f.t, desde_s);
    while (diaActual < dias.length - 1 && dias[diaActual].hasta_s <= instante) diaActual++;
    const cubo = dias.length > 0 ? cubos.get(dias[diaActual].dia) : undefined;
    const destinos = cubo ? [total, cubo] : [total];
    if (!f.minuto) recortado = true;
    for (const d of destinos) d.alguno_s += f.atomizadorAlguno * 60;
    for (const id of ids) {
      const on = f.on[id] ?? null;
      const n = f.n[id] ?? 0;
      const pedido = (f.pide[id] ?? 0) * 60;
      for (const d of destinos) d.salidas[id].pedido_s += pedido;
      if (on === null || n <= 0) {
        if (f.minuto) anterior[id] = { encendido: false, t: null };
        continue;
      }
      const suma = f.suma;
      const encendido_s = suma ? (suma.on[id] ?? 0) * 60 : on * n * 60;
      // El ventilador con PWM gasta según su potencia; sin la carga guardada, todo o nada.
      // Igual las añadidas que dicen su potencia.
      const cargaExtra = f.cargas?.[id];
      const carga_s = suma
        ? (suma.carga[id] ?? 0) * 60
        : id === "ventilador" && f.carga !== null && f.cargaN >= n
          ? f.carga * f.cargaN * 60
          : cargaExtra && cargaExtra.media !== null && cargaExtra.n >= n
            ? cargaExtra.media * cargaExtra.n * 60
            : encendido_s;
      let nuevos = 0;
      if (suma) {
        nuevos = suma.encendidos[id] ?? 0;
      } else if (f.minuto) {
        const a = anterior[id];
        const seguido = a.t !== null && f.t - a.t <= SEGUIDO_S;
        if (on > 0 && !(seguido && a.encendido)) nuevos = 1;
        anterior[id] = { encendido: on > 0, t: f.t };
      }
      for (const d of destinos) {
        const c = d.salidas[id];
        c.encendido_s += encendido_s;
        c.con_dato_s += n * 60;
        c.carga_s += carga_s;
        if (f.minuto) {
          c.conMinutos = true;
          c.encendidoMinutos_s += encendido_s;
          c.encendidos += nuevos;
        } else {
          c.conHoras = true;
        }
      }
    }
    // Varios minutos sumados: el que sigue mira el último de ellos.
    if (f.suma?.ultimo) {
      const { t, on } = f.suma.ultimo;
      for (const id of ids) {
        const u = on[id] ?? null;
        anterior[id] = u === null ? { encendido: false, t: null } : { encendido: u > 0, t };
      }
    }
  }

  const resumenDias: DiaActividad[] = dias.map((d) => ({ ...d, ...cerrar(cubos.get(d.dia)!, consumo, precio_kwh, funciones) }));
  const acumulado = cerrar(total, consumo, precio_kwh, funciones);
  const salidas = ids.filter((id) => acumulado.salidas[id]!.con_dato_s > 0);
  return {
    desde_s,
    hasta_s,
    total: acumulado,
    dias: resumenDias,
    salidas,
    funciones: Object.fromEntries(salidas.map((id) => [id, funciones[id] ?? null])),
    senales: senalesActividad(acumulado, resumenDias, salidas, funciones),
    recortado,
    consumo,
    precio_kwh,
  };
}

/** Lo que pide cada función, para el texto de «no se encendió». */
const POR_QUE_PIDE: Partial<Record<FuncionSalida, string>> = {
  humedad: "la humedad estuvo por debajo de su consigna",
  extraccion: "el CO₂ estuvo por encima de su máximo",
  calor: "la temperatura estuvo por debajo de su consigna",
};

/**
 * La variable que pide encender una salida de esa función, para `FilaActividad.pide`:
 * `hr` (humedad baja), `co2` (CO₂ alto) o `t` (temperatura baja); `null` si no regula una.
 */
export function variableQuePide(funcion: FuncionSalida | null): "hr" | "co2" | "t" | null {
  return funcion === "humedad" ? "hr" : funcion === "extraccion" ? "co2" : funcion === "calor" ? "t" : null;
}

/** Fecha corta de un día `AAAA-MM-DD`: «3 dic». */
export function textoDia(dia: string): string {
  return formatearDia(dia, "corta");
}

/**
 * Lo que se destaca: una salida que no paró en todo un día (con el día casi entero con
 * dato), o que no se encendió en todo el periodo aunque su variable la pedía un buen rato.
 */
export function senalesActividad(
  total: Acumulado,
  dias: DiaActividad[],
  salidas: readonly string[],
  funciones: Record<string, FuncionSalida | null> = {},
): SenalActividad[] {
  const senales: SenalActividad[] = [];
  for (const id of salidas) {
    const nombre = nombreSalida(id);
    const funcion = funcionDe(id, funciones[id]);
    const sinParar = dias.filter((d) => {
      const c = d.salidas[id];
      return c !== undefined && c.con_dato_s >= DIA_COMPLETO_S && c.encendido_s >= 0.99 * c.con_dato_s;
    });
    for (const d of sinParar) {
      senales.push({ salida: id, tipo: "sin_parar", dia: d.dia, texto: `${nombre}: no paró en todo el ${textoDia(d.dia)}.` });
    }
    const t = total.salidas[id];
    const porQue = funcion === null ? undefined : POR_QUE_PIDE[funcion];
    if (t && porQue && t.con_dato_s >= MINIMO_SIN_ENCENDER_S && t.encendido_s === 0 && t.pedido_s >= MINIMO_PEDIDO_S) {
      senales.push({
        salida: id,
        tipo: "sin_encender",
        texto: `${nombre}: no se encendió en todo el periodo, aunque ${porQue} durante ${duracion(t.pedido_s)}.`,
      });
    }
  }
  return senales;
}

// --- Depósito ------------------------------------------------------------------------------

/**
 * Cuánto dura el depósito al ritmo del periodo. `deposito_h` son las horas de atomizador
 * que aguanta (lo que se pone en Mantenimiento, `duracionDeposito` de
 * src/lib/mantenimiento.ts): aquí no se vuelve a calcular, solo se pasa a días con las
 * horas de atomizador al día del periodo. `null` sin ese dato, sin uso o sin días con dato.
 */
export function duracionDelDeposito(
  deposito_h: number | null,
  alguno_s: number,
  con_dato_s: number,
): { horasAlDia: number; dias: number } | null {
  if (deposito_h === null || con_dato_s <= 0 || alguno_s <= 0) return null;
  const horasAlDia = alguno_s / 3_600 / (con_dato_s / 86_400);
  return { horasAlDia, dias: deposito_h / horasAlDia };
}

// --- Reparto por cultivo --------------------------------------------------------------------

export interface EstanciaCultivo {
  cultivo_id: number;
  estacion_id: number;
  desde: number;
  /** `null` = sigue en la caja. */
  hasta: number | null;
}

/** Un rato de un cultivo en una caja y entre cuántos cultivos (él incluido) se reparte. */
export interface PiezaCultivo {
  estacion_id: number;
  desde_s: number;
  hasta_s: number;
  compartida: number;
}

/**
 * Los ratos de un cultivo en `[desde_s, hasta_s)`, cada uno con los cultivos que había a la
 * vez en la misma caja. Lo que gasta una caja se reparte a partes iguales entre los que la
 * comparten en cada momento: así, la suma por cultivo nunca pasa de lo que gastó la caja.
 * `ahora_s` cierra las estancias en curso.
 */
export function piezasDeCultivo(
  cultivoId: number,
  estancias: EstanciaCultivo[],
  desde_s: number,
  hasta_s: number,
  ahora_s: number,
): PiezaCultivo[] {
  const fin = (e: EstanciaCultivo) => Math.min(e.hasta ?? ahora_s, hasta_s);
  const piezas: PiezaCultivo[] = [];
  for (const e of estancias.filter((x) => x.cultivo_id === cultivoId)) {
    const d = Math.max(e.desde, desde_s);
    const h = fin(e);
    if (h <= d) continue;
    const vecinas = estancias.filter((x) => x.estacion_id === e.estacion_id && x.desde < h && (x.hasta ?? ahora_s) > d);
    const cortes = [...new Set([d, h, ...vecinas.flatMap((x) => [x.desde, x.hasta ?? ahora_s]).filter((t) => t > d && t < h)])].sort(
      (a, b) => a - b,
    );
    for (let i = 0; i + 1 < cortes.length; i++) {
      const [a, b] = [cortes[i], cortes[i + 1]];
      const medio = (a + b) / 2;
      const compartida = new Set(vecinas.filter((x) => x.desde <= medio && (x.hasta ?? ahora_s) > medio).map((x) => x.cultivo_id)).size;
      const ultima = piezas.at(-1);
      if (ultima && ultima.estacion_id === e.estacion_id && ultima.hasta_s === a && ultima.compartida === compartida) {
        ultima.hasta_s = b;
      } else {
        piezas.push({ estacion_id: e.estacion_id, desde_s: a, hasta_s: b, compartida: Math.max(1, compartida) });
      }
    }
  }
  return piezas;
}

/** Lo que le toca a un cultivo: la suma de cada rato dividida entre los que compartían la caja. */
export interface ConsumoCultivo {
  energia_kwh: number | null;
  agua_l: number | null;
  coste: number | null;
  /** Horas encendida de cada salida, sin repartir (lo que trabajó la caja mientras estaba él); las añadidas, si tienen dato. */
  encendido_s: Record<IdActuador, number> & Partial<Record<string, number>>;
  /** Algún rato se compartió con otro cultivo. */
  compartido: boolean;
}

export function repartirConsumo(partes: { pieza: PiezaCultivo; total: Acumulado }[]): ConsumoCultivo {
  const parte = (v: number | null, k: number) => (v === null ? null : v / k);
  const energia_kwh = sumaONull(partes.map((p) => parte(p.total.energia_kwh, p.pieza.compartida)));
  const coste = sumaONull(partes.map((p) => parte(p.total.coste, p.pieza.compartida)));
  return {
    energia_kwh,
    agua_l: sumaONull(partes.map((p) => parte(p.total.agua_l, p.pieza.compartida))),
    coste,
    encendido_s: Object.fromEntries(
      [...new Set([...IDS_ACTUADOR, ...partes.flatMap((p) => Object.keys(p.total.salidas))])].map((id) => [
        id,
        partes.reduce((s, p) => s + (p.total.salidas[id]?.encendido_s ?? 0), 0),
      ]),
    ) as ConsumoCultivo["encendido_s"],
    compartido: partes.some((p) => p.pieza.compartida > 1),
  };
}

// --- Textos ----------------------------------------------------------------------------------

function numero(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

/** «0,42 kWh», «12 Wh» si es poco. */
export function textoEnergia(kwh: number): string {
  if (kwh > 0 && kwh < 0.1) return `${numero(kwh * 1000, kwh * 1000 < 10 ? 1 : 0)} Wh`;
  return `${numero(kwh, kwh < 10 ? 2 : 1)} kWh`;
}

/** «1,3 L», «250 ml» si es poco. */
export function textoAgua(litros: number): string {
  if (litros > 0 && litros < 1) return `${numero(litros * 1000, 0)} ml`;
  return `${numero(litros, litros < 10 ? 2 : 1)} L`;
}

/** «0,12» (sin moneda: el precio se pone en la que se use). */
export function textoCoste(coste: number): string {
  return numero(coste, 2);
}

/** «1 h 20 min», o «0 min» si no estuvo encendida. */
export function textoTiempo(s: number): string {
  return s <= 0 ? "0 min" : duracion(s);
}

/**
 * Potencia media con la salida encendida, 0–1: la de un ventilador o el brillo de una luz
 * regulados por PWM. `null` si no estuvo encendida; 1 si va todo o nada.
 */
export function potenciaMedia(c: Pick<CifrasSalida, "encendido_s" | "carga_s">): number | null {
  return c.encendido_s > 0 ? Math.min(1, c.carga_s / c.encendido_s) : null;
}

/** Si en algún momento del periodo fue por debajo del 100 %: entonces se enseña su potencia media. */
export function vaRegulada(c: Pick<CifrasSalida, "encendido_s" | "carga_s">): boolean {
  const media = potenciaMedia(c);
  // Medio punto: el redondeo de las fracciones guardadas no es regular.
  return media !== null && media < 0.995;
}

/**
 * «a 24 W», «a 24 W a plena potencia» (ventiladores y luz con PWM) o «a 300 ml/h»: el
 * dato del que sale una estimación.
 */
export function datoDePartida(
  id: string,
  consumo: ConsumoSalida,
  que: "energia" | "agua",
  funcion?: FuncionSalida | null,
): string | null {
  if (que === "energia") {
    if (consumo.potencia_w === null) return null;
    const pwm = id === "ventilador" || (!esIdFijo(id) && funcionRegulable(funcion ?? null));
    return `a ${numero(consumo.potencia_w, consumo.potencia_w % 1 === 0 ? 0 : 1)} W${pwm ? " a plena potencia, proporcional a la del PWM" : ""}`;
  }
  if (consumo.caudal_ml_h === null || !llevaAgua(id, funcion)) return null;
  if (esRiego(id, funcion)) return `a ${numero(consumo.caudal_ml_h / 60, 0)} ml/min`;
  return `a ${numero(consumo.caudal_ml_h, consumo.caudal_ml_h % 1 === 0 ? 0 : 1)} ml/h`;
}

/** Los datos de partida de todas las salidas con alguno, en una frase: «Atomizador A a 2 W y 300 ml/h; …». */
export function datosDePartida(
  consumo: ConsumoSalidas,
  salidas: readonly string[] = IDS_ACTUADOR,
  funciones: Record<string, FuncionSalida | null> = {},
): string {
  return salidas
    .map((id) => {
      const c = consumoDe(consumo, id);
      const partes = [datoDePartida(id, c, "energia", funciones[id]), datoDePartida(id, c, "agua", funciones[id])?.replace(/^a /, "")].filter(
        (p): p is string => p !== null && p !== undefined,
      );
      return partes.length > 0 ? `${nombreSalida(id)} ${partes.join(" y ")}` : null;
    })
    .filter((p): p is string => p !== null)
    .join("; ");
}

/** «2 h 5 min encendido, 14 encendidos, 9 % del tiempo»: una salida en una línea de texto. */
export function lineaSalida(id: string, c: CifrasSalida): string {
  const partes = [`${textoTiempo(c.encendido_s)} encendido`];
  if (c.encendidos !== null) partes.push(`${c.encendidos} ${c.encendidos === 1 ? "encendido" : "encendidos"}${c.encendidos_parcial ? " (de lo que queda por minuto)" : ""}`);
  if (c.ciclo !== null) partes.push(`${numero(c.ciclo * 100, c.ciclo > 0 && c.ciclo < 0.01 ? 1 : 0)} % del tiempo`);
  return `${nombreSalida(id)}: ${partes.join(", ")}`;
}
