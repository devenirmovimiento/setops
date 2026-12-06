// Actividad del micelio estimada por el CO₂: la parte que no toca la base de datos.
//
// El micelio respira: con la caja cerrada y el ventilador parado el CO₂ sube, y sube más
// deprisa cuanto más activo está el cultivo. La velocidad de subida (ppm por minuto) en los
// tramos sin ventilar es un indicador indirecto de esa actividad, y sale de lo que ya
// guarda el histórico: el CO₂ de cada minuto y la fracción del minuto con el ventilador
// encendido (`lecturas.ventilador_on`).
//
// Por cada tramo con el ventilador apagado se ajusta una recta (mínimos cuadrados) al CO₂,
// descartando lo primero (el aire aún se está mezclando tras ventilar) y quedándose
// como mucho con la primera hora (después la fuga por las juntas aplana la curva). Un tramo
// no cuenta si es corto, si le faltan lecturas, si no se sabe cuándo se paró el ventilador,
// si el CO₂ no se separa del aire de fuera (la subida se confunde con el error del sensor) o
// si llega cerca del máximo que mide el SCD40. La pendiente de cada tramo se apunta en la
// hora en que acaba su ajuste, y por hora se guarda la mediana (`micelio_hora`, migración 28;
// lo escribe src/lib/micelio-datos.ts).
//
// No es una medida absoluta: depende del volumen y la estanqueidad de la caja, de la
// temperatura y de cuánto sustrato hay. Sirve para comparar un cultivo consigo mismo a lo
// largo del tiempo; con varios cultivos en la misma caja, el CO₂ es de todos.

/** Parámetros del cálculo. */
export const PARAMETROS_MICELIO = {
  /**
   * Lo que se descarta al principio de cada tramo, contado desde el último minuto con el
   * ventilador encendido: la mezcla del aire tras ventilar y el retraso del SCD40 (responde
   * en unos 60 s). Con una lectura por minuto, se queda fuera la primera tras parar.
   */
  descarte_s: 90,
  /** Lo que como mucho se ajusta de cada tramo, contado tras el descarte. */
  ventana_max_s: 3_600,
  /** Duración mínima de lo ajustado (del primer punto al último). */
  minimo_s: 120,
  /** Lecturas mínimas en lo ajustado. */
  minimo_puntos: 3,
  /** Más separación que esta entre dos lecturas seguidas es un hueco. */
  hueco_max_s: 150,
  /** CO₂ del aire de fuera. */
  exterior_ppm: 420,
  /**
   * Un tramo cuyo CO₂ no pasa de exterior + esto se descarta: es el error del SCD40
   * (±50 ppm + 5 %), y una subida así se confunde con el ruido o con la caja abierta.
   */
  margen_exterior_ppm: 50,
  /** Lo más que mide el SCD40 (el firmware da por fallo lo que pasa de 40000). */
  techo_ppm: 40_000,
  /** Desde techo − esto, las lecturas se dan por saturadas y el ajuste se corta antes. */
  margen_techo_ppm: 2_000,
} as const;

export type ParametrosMicelio = { -readonly [K in keyof typeof PARAMETROS_MICELIO]: number };

/** Una lectura por minuto, con lo que hace falta. */
export interface LecturaMicelio {
  ts: number;
  co2_ppm: number | null;
  /** Fracción del minuto con el ventilador encendido (0–1); `null` si no se sabe. */
  ventilador_on: number | null;
}

/** Un tramo útil: lo ajustado y su pendiente. */
export interface TramoMicelio {
  /** Cuándo se paró el ventilador (la última lectura con él encendido). */
  parada_s: number;
  /** Primera y última lectura del ajuste. */
  desde_s: number;
  hasta_s: number;
  puntos: number;
  /** ppm por minuto. */
  pendiente_ppm_min: number;
  /** Bondad del ajuste (0–1). */
  r2: number;
}

export type MotivoDescarte = "corto" | "hueco" | "sin_parada" | "exterior" | "techo";

export const MOTIVOS_DESCARTE: Record<MotivoDescarte, string> = {
  corto: "demasiado corto",
  hueco: "le faltan lecturas",
  sin_parada: "no se sabe cuándo se paró el ventilador",
  exterior: "el CO₂ no se separa del aire de fuera",
  techo: "el CO₂ llega al máximo del sensor",
};

export interface TramoDescartado {
  desde_s: number;
  /** Hasta dónde llegó (la hora a la que se apunta). */
  hasta_s: number;
  motivo: MotivoDescarte;
}

export interface ResultadoTramos {
  validos: TramoMicelio[];
  descartados: TramoDescartado[];
}

const apagado = (l: LecturaMicelio) => l.ventilador_on === 0;

/** Pendiente (por segundo) y R² de la recta de mínimos cuadrados; `null` con menos de dos puntos distintos. */
export function ajusteLineal(puntos: { t: number; v: number }[]): { pendiente: number; r2: number } | null {
  const n = puntos.length;
  if (n < 2) return null;
  // Centrados, para no perder precisión con segundos Unix.
  const mt = puntos.reduce((s, p) => s + p.t, 0) / n;
  const mv = puntos.reduce((s, p) => s + p.v, 0) / n;
  let stt = 0;
  let stv = 0;
  let svv = 0;
  for (const p of puntos) {
    stt += (p.t - mt) ** 2;
    stv += (p.t - mt) * (p.v - mv);
    svv += (p.v - mv) ** 2;
  }
  if (stt === 0) return null;
  const pendiente = stv / stt;
  const r2 = svv === 0 ? 1 : (stv * stv) / (stt * svv);
  return { pendiente, r2 };
}

/**
 * Los tramos con el ventilador apagado de una serie de lecturas por minuto (en cualquier
 * orden), con su pendiente o el motivo por el que no cuentan. Un tramo empieza en la primera
 * lectura con el ventilador a 0 tras una con él encendido; si antes hay un hueco o una
 * lectura sin dato del ventilador, no se sabe cuándo se paró y no cuenta. Acaba al
 * encenderse el ventilador, al faltar lecturas o al acabarse la serie; un hueco después de
 * lo que se ajusta no le quita nada.
 */
export function tramosMicelio(lecturas: readonly LecturaMicelio[], p: ParametrosMicelio = PARAMETROS_MICELIO): ResultadoTramos {
  const l = [...lecturas].sort((a, b) => a.ts - b.ts);
  const validos: TramoMicelio[] = [];
  const descartados: TramoDescartado[] = [];
  let i = 0;
  while (i < l.length) {
    if (!apagado(l[i])) {
      i++;
      continue;
    }
    // El trozo con el ventilador apagado: de i a k - 1.
    let k = i + 1;
    while (k < l.length && apagado(l[k])) k++;
    // Lecturas buenas seguidas desde el principio: hasta el primer hueco o la primera sin CO₂.
    let buenas = 0;
    let defecto = false;
    for (let x = i; x < k; x++) {
      if (l[x].co2_ppm === null || (x > i && l[x].ts - l[x - 1].ts > p.hueco_max_s)) {
        defecto = true;
        break;
      }
      buenas++;
    }
    // Un hueco justo después del trozo: no se sabe hasta cuándo siguió apagado.
    if (!defecto && k < l.length && l[k].ts - l[k - 1].ts > p.hueco_max_s) defecto = true;
    const tramo = l.slice(i, i + buenas);
    const previa = i > 0 ? l[i - 1] : null;
    const conParada = previa !== null && previa.ventilador_on !== null && l[i].ts - previa.ts <= p.hueco_max_s;
    const parada = conParada ? previa.ts : l[i].ts;
    const finVentana = parada + p.descarte_s + p.ventana_max_s;
    const ultimo = tramo.length > 0 ? tramo[tramo.length - 1].ts : l[i].ts;
    const hasta = Math.min(ultimo, finVentana);
    const inicio = i;
    i = k;

    if (!conParada) {
      descartados.push({ desde_s: l[inicio].ts, hasta_s: hasta, motivo: "sin_parada" });
      continue;
    }
    // Un hueco solo importa si cae antes de acabar lo que se ajusta.
    if (defecto && ultimo < finVentana) {
      descartados.push({ desde_s: parada, hasta_s: hasta, motivo: "hueco" });
      continue;
    }
    let ventana = tramo
      .filter((x) => x.ts >= parada + p.descarte_s && x.ts <= finVentana)
      .map((x) => ({ t: x.ts, v: x.co2_ppm as number }));
    const saturada = ventana.findIndex((x) => x.v >= p.techo_ppm - p.margen_techo_ppm);
    const conTecho = saturada >= 0;
    if (conTecho) ventana = ventana.slice(0, saturada);
    const finAjuste = ventana.length > 0 ? ventana[ventana.length - 1].t : hasta;
    if (ventana.length < p.minimo_puntos || ventana[ventana.length - 1].t - ventana[0].t < p.minimo_s) {
      descartados.push({ desde_s: parada, hasta_s: conTecho ? hasta : finAjuste, motivo: conTecho ? "techo" : "corto" });
      continue;
    }
    if (Math.max(...ventana.map((x) => x.v)) < p.exterior_ppm + p.margen_exterior_ppm) {
      descartados.push({ desde_s: parada, hasta_s: finAjuste, motivo: "exterior" });
      continue;
    }
    const ajuste = ajusteLineal(ventana);
    if (!ajuste) {
      descartados.push({ desde_s: parada, hasta_s: finAjuste, motivo: "corto" });
      continue;
    }
    validos.push({
      parada_s: parada,
      desde_s: ventana[0].t,
      hasta_s: finAjuste,
      puntos: ventana.length,
      pendiente_ppm_min: ajuste.pendiente * 60,
      r2: ajuste.r2,
    });
  }
  return { validos, descartados };
}

/** Mediana de unos valores; `null` si no hay ninguno. */
export function mediana(valores: readonly number[]): number | null {
  if (valores.length === 0) return null;
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * Mediana ponderada: el valor que deja a cada lado la mitad del peso (con empate, la media
 * de los dos del medio). Es la de un día a partir de las medianas de sus horas, pesadas por
 * los tramos de cada una. `null` si no hay peso.
 */
export function medianaPonderada(pares: readonly { v: number; peso: number }[]): number | null {
  const p = pares.filter((x) => x.peso > 0).sort((a, b) => a.v - b.v);
  const total = p.reduce((s, x) => s + x.peso, 0);
  if (total === 0) return null;
  let acumulado = 0;
  for (let k = 0; k < p.length; k++) {
    acumulado += p[k].peso;
    if (acumulado * 2 > total) return p[k].v;
    if (acumulado * 2 === total) return (p[k].v + p[k + 1].v) / 2;
  }
  return p[p.length - 1].v;
}

/** Lo de una hora: la mediana de las pendientes de los tramos que acaban en ella. */
export interface HoraMicelio {
  hora: number;
  /** ppm/min; `null` si no hubo ningún tramo útil. */
  pendiente_ppm_min: number | null;
  tramos: number;
  descartados: number;
}

const HORA_S = 3_600;

/** Las horas de unos tramos: cada uno, en la hora UTC en que acaba lo ajustado. */
export function horasMicelio(r: ResultadoTramos): HoraMicelio[] {
  const horas = new Map<number, { pendientes: number[]; descartados: number }>();
  const de = (t: number) => {
    const h = Math.floor(t / HORA_S) * HORA_S;
    let x = horas.get(h);
    if (!x) horas.set(h, (x = { pendientes: [], descartados: 0 }));
    return x;
  };
  for (const t of r.validos) de(t.hasta_s).pendientes.push(t.pendiente_ppm_min);
  for (const t of r.descartados) de(t.hasta_s).descartados++;
  return [...horas.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hora, x]) => ({
      hora,
      pendiente_ppm_min: mediana(x.pendientes),
      tramos: x.pendientes.length,
      descartados: x.descartados,
    }));
}

/** Un punto de la serie agregada: la mediana de un cubo (varias horas o un día). */
export interface PuntoMicelio {
  t: number;
  /** ppm/min; `null` si el cubo no tuvo tramos útiles. */
  v: number | null;
  tramos: number;
  /** Tramos que no contaron (cortos, con huecos…). */
  descartados: number;
}

/**
 * Agrupa las horas en cubos (`cuboDe` da el inicio del cubo de cada hora) y da por cubo la
 * mediana ponderada por tramos. Las horas sin tramos útiles cuentan en `tramos` como 0.
 */
export function agruparMicelio(horas: readonly HoraMicelio[], cuboDe: (hora: number) => number): PuntoMicelio[] {
  const cubos = new Map<number, { pares: { v: number; peso: number }[]; descartados: number }>();
  for (const h of horas) {
    const t = cuboDe(h.hora);
    let x = cubos.get(t);
    if (!x) cubos.set(t, (x = { pares: [], descartados: 0 }));
    x.descartados += h.descartados;
    if (h.pendiente_ppm_min !== null && h.tramos > 0) x.pares.push({ v: h.pendiente_ppm_min, peso: h.tramos });
  }
  return [...cubos.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, { pares, descartados }]) => ({
      t,
      v: medianaPonderada(pares),
      tramos: pares.reduce((s, p) => s + p.peso, 0),
      descartados,
    }));
}

export type Tendencia = "aumento" | "estable" | "baja" | "sin-datos";

export const TEXTOS_TENDENCIA: Record<Tendencia, string> = {
  aumento: "Actividad en aumento",
  estable: "Actividad estable",
  baja: "Actividad a la baja",
  "sin-datos": "Aún no hay datos para ver la tendencia",
};

/** Días recientes y anteriores con los que se compara. */
export const DIAS_TENDENCIA = { recientes: 3, anteriores: 4 } as const;
/** Cambio relativo a partir del cual hay tendencia. */
export const UMBRAL_TENDENCIA = 0.15;
/** Cambio mínimo en ppm/min (con pendientes pequeñas, el relativo engaña). */
export const UMBRAL_TENDENCIA_ABSOLUTO = 0.2;

export interface ResultadoTendencia {
  tendencia: Tendencia;
  /** Mediana de los días recientes y de los anteriores (ppm/min). */
  reciente: number | null;
  anterior: number | null;
  /** Cambio relativo (0,2 = +20 %); `null` sin datos o si lo anterior es 0. */
  cambio: number | null;
}

/**
 * Tendencia de los últimos días: la mediana de los días recientes (`DIAS_TENDENCIA`)
 * frente a la de los anteriores. Hace falta al menos dos días con dato en cada lado. Hay
 * tendencia si el cambio pasa del 15 % y de 0,2 ppm/min a la vez. `dias` es la serie diaria
 * ya ordenada; se toman sus últimos 7 puntos (el último, el de hoy).
 */
export function tendenciaMicelio(dias: readonly PuntoMicelio[]): ResultadoTendencia {
  const { recientes, anteriores } = DIAS_TENDENCIA;
  const ultimos = dias.slice(-(recientes + anteriores));
  const valores = (ps: readonly PuntoMicelio[]) => ps.flatMap((p) => (p.v === null ? [] : [p.v]));
  const r = valores(ultimos.slice(-recientes));
  const a = valores(ultimos.slice(0, Math.max(0, ultimos.length - recientes)));
  if (r.length < 2 || a.length < 2) return { tendencia: "sin-datos", reciente: mediana(r), anterior: mediana(a), cambio: null };
  const reciente = mediana(r)!;
  const anterior = mediana(a)!;
  const d = reciente - anterior;
  const cambio = anterior === 0 ? null : d / Math.abs(anterior);
  const umbral = Math.max(UMBRAL_TENDENCIA * Math.abs(anterior), UMBRAL_TENDENCIA_ABSOLUTO);
  const tendencia: Tendencia = d > umbral ? "aumento" : d < -umbral ? "baja" : "estable";
  return { tendencia, reciente, anterior, cambio };
}

/** «1,8 ppm/min». */
export function textoPendiente(v: number): string {
  return `${v.toLocaleString("es-ES", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ppm/min`;
}
