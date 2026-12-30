// Tiempo dentro y fuera de un rango: cuánto rato pasó una medida por debajo o por encima de
// unos límites, cuánto se alejó (grados·hora, puntos·hora) y en qué episodios. Solo cuentas: no
// sabe de cultivos, de cajas ni de la base. Lo que falta para llenar el periodo es «sin datos» y
// nunca cuenta como tiempo bueno.
//
// Una muestra es una lectura (vale por lo que dura: un minuto) o el resumen de una hora, con su
// media, su mínimo y su máximo. De un resumen no se sabe cuánto rato estuvo en cada valor: se
// reparte entre el mínimo y el máximo de modo que la media salga la que es (dos tramos uniformes,
// a cada lado de la media). Es exacto si la hora entera cae a un lado del límite, y aproximado si no.
//
// Las lecturas salen de src/lib/tiempo-en-rango-datos.ts; lo de un cultivo, de src/lib/estres-cultivo.ts.

/** Entre qué valores está bien; `null`, sin límite por ese lado. Los bordes están dentro. */
export interface LimitesRango {
  min: number | null;
  max: number | null;
}

export interface Muestra {
  /** El valor medido, o la media del resumen. */
  valor: number;
  /** Segundos con dato que representa. */
  dura_s: number;
  /** En un resumen de varios minutos, sus extremos. */
  min?: number;
  max?: number;
}

export type LadoRango = "debajo" | "encima";

/** Lo que estuvo fuera por un lado. */
export interface FueraDeRango {
  s: number;
  /** Lo que se alejó del límite por el tiempo que estuvo así, en unidad·hora. */
  acumulado: number;
}

export interface TiempoEnRango {
  /** Segundos del periodo: `dentro_s` + los de los dos lados + `sin_datos_s`. */
  total_s: number;
  dentro_s: number;
  debajo: FueraDeRango;
  encima: FueraDeRango;
  sin_datos_s: number;
  /** Extremos medidos en el periodo, o `null` sin datos. */
  minimo: number | null;
  maximo: number | null;
  /** Parte sale de resúmenes por hora. */
  aproximado: boolean;
}

const HORA_S = 3_600;

/** Parte de un reparto uniforme en `[a, b]` que pasa de 0, y su media contando como 0 lo que no. */
function pasaDeCero(a: number, b: number): [parte: number, exceso: number] {
  if (a >= 0) return [b > 0 ? 1 : 0, (a + b) / 2];
  if (b <= 0) return [0, 0];
  return [b / (b - a), (b * b) / (2 * (b - a))];
}

/** Cuánto de una muestra queda más allá de un límite; `signo` 1 por encima y -1 por debajo. */
function masAlla(m: Muestra, limite: number | null, signo: 1 | -1): FueraDeRango {
  if (limite === null) return { s: 0, acumulado: 0 };
  const d = (v: number) => (v - limite) * signo;
  const media = d(m.valor);
  const [a, b] = [d(m.min ?? m.valor), d(m.max ?? m.valor)].sort((x, y) => x - y);
  let [parte, exceso] = media > 0 ? [1, media] : [0, 0];
  // Entero a un lado, lo de arriba es exacto; si el límite cae entre los extremos, se reparte.
  if (a < 0 && b > 0) {
    const bajo = Math.min(1, Math.max(0, (b - media) / (b - a)));
    const [p1, e1] = pasaDeCero(a, media);
    const [p2, e2] = pasaDeCero(media, b);
    parte = bajo * p1 + (1 - bajo) * p2;
    exceso = bajo * e1 + (1 - bajo) * e2;
  }
  return { s: parte * m.dura_s, acumulado: (exceso * m.dura_s) / HORA_S };
}

/** Lo que una muestra está fuera por cada lado. */
export function fueraDeRango(m: Muestra, limites: LimitesRango): Record<LadoRango, FueraDeRango> {
  return { debajo: masAlla(m, limites.min, -1), encima: masAlla(m, limites.max, 1) };
}

/** Reparte `total_s` segundos entre dentro, fuera y sin datos, según las muestras (en cualquier orden). */
export function tiempoEnRango(muestras: Iterable<Muestra>, limites: LimitesRango, total_s: number): TiempoEnRango {
  const debajo = { s: 0, acumulado: 0 };
  const encima = { s: 0, acumulado: 0 };
  let con = 0;
  let minimo: number | null = null;
  let maximo: number | null = null;
  let aproximado = false;
  for (const m of muestras) {
    const f = fueraDeRango(m, limites);
    debajo.s += f.debajo.s;
    debajo.acumulado += f.debajo.acumulado;
    encima.s += f.encima.s;
    encima.acumulado += f.encima.acumulado;
    con += m.dura_s;
    minimo = Math.min(minimo ?? Infinity, m.min ?? m.valor);
    maximo = Math.max(maximo ?? -Infinity, m.max ?? m.valor);
    aproximado ||= m.min !== undefined || m.max !== undefined;
  }
  // Una lectura de más en un borde no puede dar más tiempo que el del periodo.
  const total = Math.max(total_s, con);
  return { total_s: total, dentro_s: Math.max(0, con - debajo.s - encima.s), debajo, encima, sin_datos_s: total - con, minimo, maximo, aproximado };
}

/** Suma varios periodos, aunque cada uno se mida contra otros límites (las fases de un cultivo). `null` sin ninguno. */
export function juntarTiempos(partes: readonly TiempoEnRango[]): TiempoEnRango | null {
  if (partes.length === 0) return null;
  const suma = (f: (t: TiempoEnRango) => number) => partes.reduce((s, t) => s + f(t), 0);
  const conDato = (f: (t: TiempoEnRango) => number | null) => partes.map(f).filter((v): v is number => v !== null);
  const [minimos, maximos] = [conDato((t) => t.minimo), conDato((t) => t.maximo)];
  return {
    total_s: suma((t) => t.total_s),
    dentro_s: suma((t) => t.dentro_s),
    debajo: { s: suma((t) => t.debajo.s), acumulado: suma((t) => t.debajo.acumulado) },
    encima: { s: suma((t) => t.encima.s), acumulado: suma((t) => t.encima.acumulado) },
    sin_datos_s: suma((t) => t.sin_datos_s),
    minimo: minimos.length > 0 ? Math.min(...minimos) : null,
    maximo: maximos.length > 0 ? Math.max(...maximos) : null,
    aproximado: partes.some((t) => t.aproximado),
  };
}

// ------------------------------------------------------------ episodios

/** Una muestra con su sitio en el tiempo (segundos Unix). */
export interface MuestraEnTiempo extends Muestra {
  desde_s: number;
  hasta_s: number;
}

/** Un rato seguido fuera por el mismo lado. */
export interface EpisodioFuera {
  lado: LadoRango;
  desde_s: number;
  hasta_s: number;
  /** Lo que de verdad estuvo fuera: sin las vueltas breves ni los huecos de en medio. */
  fuera_s: number;
  acumulado: number;
  /** El valor más alejado del límite, y ese límite. */
  peor: number;
  limite: number;
  aproximado: boolean;
}

/** Volver dentro (o quedarse sin datos) menos de esto no parte un episodio en dos. */
export const HUECO_EPISODIO_S = 10 * 60;

/**
 * Junta los episodios del mismo lado separados por `HUECO_EPISODIO_S` como mucho: también los que
 * parten un cambio de límites o de trozo. No toca los que recibe. Salen por orden de inicio.
 */
export function unirEpisodios(episodios: Iterable<EpisodioFuera>): EpisodioFuera[] {
  const orden = [...episodios].sort((a, b) => a.desde_s - b.desde_s);
  const salida: EpisodioFuera[] = [];
  const abierto: Partial<Record<LadoRango, EpisodioFuera>> = {};
  for (const e of orden) {
    const previo = abierto[e.lado];
    if (!previo || e.desde_s - previo.hasta_s > HUECO_EPISODIO_S) {
      salida.push((abierto[e.lado] = { ...e }));
      continue;
    }
    if (Math.abs(e.peor - e.limite) > Math.abs(previo.peor - previo.limite)) Object.assign(previo, { peor: e.peor, limite: e.limite });
    previo.hasta_s = Math.max(previo.hasta_s, e.hasta_s);
    previo.fuera_s += e.fuera_s;
    previo.acumulado += e.acumulado;
    previo.aproximado ||= e.aproximado;
  }
  return salida;
}

/** Los episodios de unas muestras frente a unos límites. Las que están dentro pueden faltar. */
export function episodiosFuera(muestras: Iterable<MuestraEnTiempo>, limites: LimitesRango): EpisodioFuera[] {
  const sueltos: EpisodioFuera[] = [];
  for (const m of muestras) {
    const f = fueraDeRango(m, limites);
    for (const lado of ["debajo", "encima"] as const) {
      if (f[lado].s <= 0) continue;
      sueltos.push({
        lado,
        desde_s: m.desde_s,
        hasta_s: m.hasta_s,
        fuera_s: f[lado].s,
        acumulado: f[lado].acumulado,
        peor: lado === "debajo" ? (m.min ?? m.valor) : (m.max ?? m.valor),
        limite: (lado === "debajo" ? limites.min : limites.max)!,
        aproximado: m.min !== undefined || m.max !== undefined,
      });
    }
  }
  return unirEpisodios(sueltos);
}
