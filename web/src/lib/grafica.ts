// Geometría de las gráficas del histórico: tramos continuos, escala del eje Y y marcas
// del eje X. Separado del componente para poder probarlo.

import { instanteLocal, partesLocales } from "./zona-horaria";

export interface PuntoSerie {
  t: number;
  v: number | null;
}

/**
 * Camino SVG en escalones de una consigna: cada punto vale para todo su cubo, de `t` a
 * `t + cubo_s` (sin pasar de `hasta_s`), así que un cambio de consigna (el ciclo día y
 * noche, un cambio de fase) se ve como un escalón y no como una rampa entre dos puntos.
 * `x` e `y` pasan de tiempo y valor a coordenadas.
 */
export function caminoEscalones<P extends { t: number }>(
  tramo: P[],
  valor: (p: P) => number,
  cubo_s: number,
  hasta_s: number,
  x: (t: number) => number,
  y: (v: number) => number,
  { inverso = false, continuar = false }: { inverso?: boolean; continuar?: boolean } = {},
): string {
  const puntos = tramo.flatMap((p) => [
    { t: p.t, v: valor(p) },
    { t: Math.min(hasta_s, p.t + cubo_s), v: valor(p) },
  ]);
  if (inverso) puntos.reverse();
  return puntos.map((p, i) => `${i || continuar ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
}

/**
 * Parte la serie en tramos continuos. Un valor nulo o un salto de más de `huecoMax_s`
 * entre dos puntos (estación caída, web apagada) corta la línea.
 */
export function tramos<P extends PuntoSerie>(puntos: P[], huecoMax_s: number): P[][] {
  const resultado: P[][] = [];
  let actual: P[] = [];
  let anterior: P | null = null;
  for (const p of puntos) {
    if (p.v === null) {
      if (actual.length) resultado.push(actual);
      actual = [];
      anterior = null;
      continue;
    }
    if (anterior && p.t - anterior.t > huecoMax_s) {
      resultado.push(actual);
      actual = [];
    }
    actual.push(p);
    anterior = p;
  }
  if (actual.length) resultado.push(actual);
  return resultado;
}

/** Paso «bonito» (1, 2, 2,5 o 5 × 10ⁿ) para unas `n` divisiones. */
function pasoBonito(rango: number, n: number): number {
  const bruto = rango / n;
  const base = 10 ** Math.floor(Math.log10(bruto));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= bruto) return m * base;
  return 10 * base;
}

/** Dominio y marcas del eje Y que abarcan todos los valores, con algo de margen. */
export function escalaY(valores: number[], minimoRango: number): { min: number; max: number; marcas: number[] } {
  if (valores.length === 0) return { min: 0, max: 1, marcas: [0, 1] };
  let min = Math.min(...valores);
  let max = Math.max(...valores);
  if (max - min < minimoRango) {
    const centro = (max + min) / 2;
    min = centro - minimoRango / 2;
    max = centro + minimoRango / 2;
  }
  const paso = pasoBonito(max - min, 4);
  min = Math.floor(min / paso) * paso;
  max = Math.ceil(max / paso) * paso;
  const marcas: number[] = [];
  for (let v = min; v <= max + paso / 2; v += paso) marcas.push(Number(v.toFixed(6)));
  return { min, max, marcas };
}

/**
 * Marcas del eje X en la hora de reloj de `zona`: cada 4 h (00, 04, 08…) en 24 h, cada
 * medianoche en 7 días, cada 5 medianoches en 30 días, los días 1 y 15 de cada mes en
 * 90 días y el día 1 de cada mes en un año. Devuelve segundos Unix. No
 * depende de la zona del proceso, y los días de cambio de hora siguen el reloj local.
 *
 * Para los tramos del explorador (/graficas), que pueden ser más cortos o más largos: cada
 * 5 min hasta 45 min, cada cuarto de hora hasta 3 h y cada hora en punto hasta 12 h; el día
 * 1 de cada trimestre a partir de 400 días y el 1 de enero a partir de unos tres años.
 */
export function marcasX(desde_s: number, hasta_s: number, zona: string): number[] {
  const duracion = hasta_s - desde_s;
  const marcas: number[] = [];
  if (duracion <= 12 * 3_600) {
    // Tramos cortos: cada 5 min, cada cuarto de hora o cada hora en punto del reloj local.
    const paso_min = duracion <= 45 * 60 ? 5 : duracion <= 3 * 3_600 ? 15 : 60;
    const CINCO = 300;
    for (let t = Math.ceil(desde_s / CINCO) * CINCO; t <= hasta_s; t += CINCO) {
      const p = partesLocales(t, zona);
      if (p.segundo === 0 && p.minuto % paso_min === 0) marcas.push(t);
    }
  } else if (duracion <= 2 * 86_400) {
    // Todas las zonas actuales desfasan UTC en múltiplos de 15 min: basta con mirar
    // cada cuarto de hora qué hora marca el reloj local.
    const CUARTO = 900;
    for (let t = Math.ceil(desde_s / CUARTO) * CUARTO; t <= hasta_s; t += CUARTO) {
      const p = partesLocales(t, zona);
      if (p.minuto === 0 && p.segundo === 0 && p.hora % 4 === 0) marcas.push(t);
    }
  } else if (duracion > 40 * 86_400) {
    // 90 días: los días 1 y 15 de cada mes; un año: el día 1; más: cada trimestre o cada año.
    const dias = duracion <= 120 * 86_400 ? [1, 15] : [1];
    const cadaMeses = duracion <= 400 * 86_400 ? 1 : duracion <= 1_100 * 86_400 ? 3 : 12;
    const inicio = partesLocales(desde_s, zona);
    // Con trimestres o años se empieza en enero, para que caigan en ene, abr, jul y oct.
    const mesInicial = cadaMeses === 1 ? inicio.mes : 1;
    for (let m = 0; ; m += cadaMeses) {
      let pasado = false;
      for (const d of dias) {
        const t = instanteLocal(inicio.anio, mesInicial + m, d, 0, zona);
        if (t > hasta_s) pasado = true;
        else if (t >= desde_s) marcas.push(t);
      }
      if (pasado) break;
    }
  } else {
    const cada = duracion <= 10 * 86_400 ? 1 : 5;
    const inicio = partesLocales(desde_s, zona);
    for (let n = 1; ; n += cada) {
      const t = instanteLocal(inicio.anio, inicio.mes, inicio.dia + n, 0, zona);
      if (t > hasta_s) break;
      marcas.push(t);
    }
  }
  return marcas;
}

/** Etiqueta del eje X en la hora de reloj de `zona`: «08:00» con hora, «3 dic» sin ella. */
export function etiquetaX(t: number, conHora: boolean, zona: string): string {
  const opciones: Intl.DateTimeFormatOptions = conHora
    ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat("es-ES", { ...opciones, timeZone: zona }).format(new Date(t * 1000));
}

/**
 * Etiqueta del eje X según lo que dura el tramo: la hora hasta 2 días, «3 dic» hasta 400
 * días y «dic 26» (mes y año) en los más largos, donde un día suelto no dice de qué año es.
 */
export function etiquetaTiempo(t: number, duracion_s: number, zona: string): string {
  if (duracion_s <= 400 * 86_400) return etiquetaX(t, duracion_s <= 2 * 86_400, zona);
  return new Intl.DateTimeFormat("es-ES", { month: "short", year: "2-digit", timeZone: zona }).format(new Date(t * 1000));
}

/** Un tramo de la franja de actividad: cubos seguidos con la misma fracción (redondeada). */
export interface TramoActividad {
  /** Inicio y fin en segundos Unix. */
  desde: number;
  hasta: number;
  /** Fracción del tiempo encendido en esos cubos (0–1), redondeada a décimas. */
  fraccion: number;
}

/**
 * Convierte las fracciones de actividad por cubo (`f`, 0–1, o `null` sin dato) en
 * tramos para dibujar la franja. Los cubos apagados o sin dato no se dibujan; los
 * seguidos con la misma fracción redondeada a décimas se juntan en uno solo. Una
 * fracción encendida pero menor de 0,05 se dibuja como 0,1 para que no desaparezca.
 */
export function tramosActividad(puntos: { t: number; f: number | null }[], cubo_s: number): TramoActividad[] {
  const resultado: TramoActividad[] = [];
  for (const p of puntos) {
    if (p.f === null || !(p.f > 0)) continue;
    const fraccion = Math.min(1, Math.max(0.1, Math.round(p.f * 10) / 10));
    const ultimo = resultado.at(-1);
    if (ultimo && ultimo.hasta === p.t && ultimo.fraccion === fraccion) {
      ultimo.hasta = p.t + cubo_s;
    } else {
      resultado.push({ desde: p.t, hasta: p.t + cubo_s, fraccion });
    }
  }
  return resultado;
}

export interface ResumenActividad {
  /** Fracción del tiempo con datos en que estuvo encendido (0–1), o `null` sin datos. */
  fraccion: number | null;
  /**
   * Encendidos contados por cubo: veces que un cubo con actividad sigue a uno apagado,
   * sin dato o a un hueco. Solo tiene sentido con cubos de un minuto (`null` si no).
   */
  ciclos: number | null;
}

/** Porcentaje de tiempo encendido y número de ciclos de un actuador en el rango. */
export function resumenActividad(puntos: { t: number; f: number | null }[], cubo_s: number): ResumenActividad {
  const conDato = puntos.filter((p): p is { t: number; f: number } => p.f !== null);
  if (conDato.length === 0) return { fraccion: null, ciclos: null };
  const fraccion = conDato.reduce((s, p) => s + p.f, 0) / conDato.length;
  if (cubo_s > 60) return { fraccion, ciclos: null };
  let ciclos = 0;
  let anteriorEncendido = false;
  let anteriorT: number | null = null;
  for (const p of puntos) {
    const encendido = p.f !== null && p.f > 0;
    const seguido = anteriorT !== null && p.t - anteriorT <= cubo_s;
    if (encendido && !(seguido && anteriorEncendido)) ciclos += 1;
    anteriorEncendido = encendido;
    anteriorT = p.t;
  }
  return { fraccion, ciclos };
}

/** «7 %», «menos del 1 %» o «0 %». */
export function porcentajeActividad(fraccion: number): string {
  if (fraccion <= 0) return "0 %";
  if (fraccion < 0.01) return "menos del 1 %";
  if (fraccion > 0.99 && fraccion < 1) return "más del 99 %";
  return `${Math.round(fraccion * 100)} %`;
}

/** Resumen en texto de una serie: lo que una persona que no ve la gráfica necesita saber. */
export interface ResumenSerie {
  minimo: number;
  maximo: number;
  /** Media de los puntos con dato (promedios por cubo, todos del mismo tamaño). */
  media: number;
  /** Último punto con dato. */
  ultimo: number;
  /** Puntos con dato que entran en el resumen. */
  puntos: number;
}

/** Mínimo, máximo, media y último valor de la serie, sin contar los nulos. `null` si no hay ninguno. */
export function resumenSerie(serie: PuntoSerie[]): ResumenSerie | null {
  const con = serie.filter((p): p is { t: number; v: number } => p.v !== null && Number.isFinite(p.v));
  if (con.length === 0) return null;
  let minimo = Infinity;
  let maximo = -Infinity;
  let suma = 0;
  for (const p of con) {
    if (p.v < minimo) minimo = p.v;
    if (p.v > maximo) maximo = p.v;
    suma += p.v;
  }
  const ultimo = con.reduce((a, b) => (b.t >= a.t ? b : a)).v;
  return { minimo, maximo, media: suma / con.length, ultimo, puntos: con.length };
}

/** Una fila de la tabla alternativa de una gráfica: una hora de reloj. */
export interface FilaHora {
  /** Inicio de la hora en el reloj de la zona, en segundos Unix. */
  t: number;
  /** Media de la hora, o `null` si en ella no hay ningún dato. */
  media: number | null;
}

/**
 * Agrupa la serie por horas de reloj de `zona` (la hora local que empieza en :00) y da la
 * media de cada una. Solo salen las horas con algún punto (con o sin dato), en orden. No
 * depende de la zona del proceso; en los cambios de hora cada hora local es su propia fila.
 */
export function valoresPorHora(serie: PuntoSerie[], zona: string): FilaHora[] {
  const horas = new Map<number, { suma: number; n: number }>();
  for (const p of [...serie].sort((a, b) => a.t - b.t)) {
    const l = partesLocales(p.t, zona);
    const inicio = p.t - l.minuto * 60 - l.segundo;
    const h = horas.get(inicio) ?? { suma: 0, n: 0 };
    if (p.v !== null && Number.isFinite(p.v)) {
      h.suma += p.v;
      h.n += 1;
    }
    horas.set(inicio, h);
  }
  return [...horas].map(([t, h]) => ({ t, media: h.n ? h.suma / h.n : null }));
}

/**
 * Marca vertical de una gráfica: un cambio de fase o una cosecha del diario de cultivo
 * (`MarcaCultivo`, src/lib/cultivos.ts), o un reinicio de la placa (src/lib/salud.ts).
 */
export interface MarcaGrafica {
  /** Segundos Unix. */
  t: number;
  tipo: "fase" | "cosecha" | "reinicio";
  /** Texto corto para el título y el resumen. */
  etiqueta: string;
}

/**
 * Posición horizontal de las marcas verticales (cambios de fase, cosechas) en una gráfica
 * que va de `desde_s` (en `x0`) a `hasta_s` (en `x0 + ancho`). Descarta las que caen
 * fuera del rango y las devuelve ordenadas por tiempo.
 */
export function posicionarMarcas<M extends { t: number }>(
  marcas: M[],
  desde_s: number,
  hasta_s: number,
  x0: number,
  ancho: number,
): (M & { x: number })[] {
  if (!(hasta_s > desde_s)) return [];
  return marcas
    .filter((m) => m.t >= desde_s && m.t <= hasta_s)
    .sort((a, b) => a.t - b.t)
    .map((m) => ({ ...m, x: x0 + ((m.t - desde_s) / (hasta_s - desde_s)) * ancho }));
}

/**
 * Punto con dato más cercano al instante `t`, para leer la gráfica al pasar el puntero.
 * No mira el orden de la serie y salta los nulos. Si el más cercano está a más de
 * `distanciaMax_s` (un hueco de la serie: estación caída, web apagada), devuelve `null`
 * para no dar como valor de ese instante uno de otra hora. A igual distancia gana el
 * anterior. Sin ningún punto con dato, `null`.
 */
export function puntoMasCercano(
  serie: PuntoSerie[],
  t: number,
  distanciaMax_s = Infinity,
): { t: number; v: number } | null {
  let mejor: { t: number; v: number } | null = null;
  let distancia = Infinity;
  for (const p of serie) {
    if (p.v === null || !Number.isFinite(p.v)) continue;
    const d = Math.abs(p.t - t);
    if (d < distancia || (d === distancia && mejor !== null && p.t < mejor.t)) {
      mejor = { t: p.t, v: p.v };
      distancia = d;
    }
  }
  return mejor !== null && distancia <= distanciaMax_s ? mejor : null;
}

/** «3 dic, 14:00» en el reloj de `zona`. */
export function fechaHora(t: number, zona: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: zona,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(t * 1000));
}
