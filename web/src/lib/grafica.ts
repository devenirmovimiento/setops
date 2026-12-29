// Geometría común de todas las gráficas (src/app/componentes/marco-grafica.tsx y
// primitivas-grafica.tsx): el tamaño y los márgenes, las escalas, el camino de una línea, la
// cifra de los ejes y los puntos que se leen con el puntero o el teclado. Además, lo propio
// de las del histórico: tramos continuos, escala del eje Y y marcas del eje X. Separado de
// los componentes para poder probarlo.

import { instanteLocal, partesLocales } from "./zona-horaria";
import { formatearFecha } from "./fechas";

export interface PuntoSerie {
  t: number;
  v: number | null;
}

// --- Marco: tamaño, márgenes y escalas -------------------------------------------------------

/** Márgenes del área de dibujo dentro del viewBox: ejes y rótulos van en ellos. */
export interface Margenes {
  izq: number;
  der: number;
  arr: number;
  aba: number;
}

/** Los de todas las gráficas con ejes: rótulos del eje Y a la izquierda y fechas debajo. */
export const MARGENES: Margenes = { izq: 52, der: 12, arr: 10, aba: 26 };

/** Tamaño del viewBox de una gráfica a todo el ancho. El SVG escala con su figura. */
export const ANCHO_GRAFICA = 720;
export const ALTO_GRAFICA = 220;

/**
 * La variante estrecha (un móvil): un viewBox casi del ancho real de la pantalla y más alto,
 * para que la gráfica no se quede en una tira de 100 px. Se dibuja además de la ancha y el
 * CSS enseña una u otra (`MarcoGrafica`, `estrecha`).
 */
export const ANCHO_ESTRECHO = 360;
export const ALTO_ESTRECHO = 270;

/**
 * La variante panorámica (una gráfica sola en su sección, en un monitor ancho): el doble de
 * ancho y poco más de alto, para que llene la fila sin dispararse en alto. Solo se dibuja
 * donde la gráfica va sola (`MarcoGrafica`, `panoramica`).
 */
export const ANCHO_PANORAMICO = 1440;
export const ALTO_PANORAMICO = 300;

/** Como mucho `maximo` marcas, tomando una de cada pocas: las del eje X en la variante estrecha. */
export function aclararMarcas<T>(marcas: readonly T[], maximo: number): T[] {
  const cada = Math.max(1, Math.ceil(marcas.length / maximo));
  return marcas.filter((_, i) => i % cada === 0);
}

/** Tamaño del viewBox y área de dibujo (de `x0` a `x1` y de `y0` arriba a `y1` abajo). */
export interface Geometria {
  ancho: number;
  alto: number;
  m: Margenes;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  anchoArea: number;
  altoArea: number;
}

/** Geometría de una gráfica: por defecto, 720 × 220 con los márgenes comunes. */
export function geometria({
  ancho = ANCHO_GRAFICA,
  alto = ALTO_GRAFICA,
  margenes = {},
}: { ancho?: number; alto?: number; margenes?: Partial<Margenes> } = {}): Geometria {
  const m = { ...MARGENES, ...margenes };
  return {
    ancho,
    alto,
    m,
    x0: m.izq,
    x1: ancho - m.der,
    y0: m.arr,
    y1: alto - m.aba,
    anchoArea: ancho - m.izq - m.der,
    altoArea: alto - m.arr - m.aba,
  };
}

/** Escala lineal: lleva `dominio` a `rango` (sin recortar). Con dominio nulo, el inicio del rango. */
export function escala(dominio: readonly [number, number], rango: readonly [number, number]): (v: number) => number {
  const [d0, d1] = dominio;
  const [r0, r1] = rango;
  if (d1 === d0) return () => r0;
  return (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/** Escala horizontal del área: de `desde` (en `x0`) a `hasta` (en `x1`). */
export function escalaX(geo: Geometria, desde: number, hasta: number): (v: number) => number {
  return escala([desde, hasta], [geo.x0, geo.x1]);
}

/** Escala vertical del área: `min` abajo (en `y1`) y `max` arriba (en `y0`). */
export function escalaVertical(geo: Geometria, min: number, max: number): (v: number) => number {
  return escala([min, max], [geo.y1, geo.y0]);
}

/** Camino SVG de una línea que une los puntos en orden («M…L…L…»), con un decimal. */
export function caminoLinea(puntos: readonly { x: number; y: number }[]): string {
  return puntos.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");
}

/** Número en español con `decimales` fijos: «23,4». */
export function cifra(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

/** Rótulo de una marca del eje: sin decimales si es entera, con uno o dos si los tiene. */
export function cifraEje(v: number): string {
  if (v % 1 === 0) return cifra(v, 0);
  return cifra(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? 1 : 2);
}

// --- Lectura con el puntero, el dedo o el teclado ---------------------------------------------

/** Un valor de un punto de lectura: su texto y, si se marca con un punto, su altura y clase. */
export interface ValorLectura {
  texto: string;
  /** Altura en unidades del viewBox; sin ella, el valor solo sale en la etiqueta. */
  y?: number;
  /** Clase del punto (la de la serie, para su color). */
  clase?: string;
}

/**
 * Lo que se lee en un sitio de la gráfica: un instante, una barra, un punto de la nube. Lo
 * calcula el servidor, ya con su texto, y la capa cliente (lectura-grafica.tsx) solo elige el
 * más cercano al puntero o pasa de uno a otro con las flechas.
 */
export interface PuntoLectura {
  /** Posición en unidades del viewBox. `y` cuenta en las barras horizontales y en la nube. */
  x: number;
  y?: number;
  /** Encabezado de la etiqueta: la hora, el día, el intervalo, el nombre del grupo. */
  titulo: string;
  valores: ValorLectura[];
}

/** Hacia dónde se busca el punto más cercano: en horizontal, en vertical o en el plano. */
export type EjeLectura = "x" | "y" | "xy";

/** Redondea a un decimal: lo que viaja al navegador no necesita más. */
export function redondear(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Índice del punto de lectura más cercano a (`x`, `y`) según `eje`, o `null` si no hay
 * ninguno a menos de `distanciaMax` (un hueco de la serie). A igual distancia gana el primero.
 */
export function lecturaMasCercana(
  puntos: readonly PuntoLectura[],
  x: number,
  y: number,
  eje: EjeLectura = "x",
  distanciaMax = Infinity,
): number | null {
  let mejor: number | null = null;
  let distancia = Infinity;
  puntos.forEach((p, i) => {
    const dx = p.x - x;
    const dy = (p.y ?? y) - y;
    const d = eje === "x" ? Math.abs(dx) : eje === "y" ? Math.abs(dy) : Math.hypot(dx, dy);
    if (d < distancia) {
      mejor = i;
      distancia = d;
    }
  });
  return mejor !== null && distancia <= distanciaMax ? mejor : null;
}

/** Texto de un punto de lectura en una línea: lo que anuncia el lector de pantalla. */
export function textoLectura(p: PuntoLectura): string {
  return p.valores.length ? `${p.titulo}: ${p.valores.map((v) => v.texto).join(", ")}` : p.titulo;
}

/** «hace 3 h», «hace 2 días»: lo que lleva un instante antes del final de la serie. */
export function haceTanto(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  if (s < 90) return "ahora";
  if (s < 3_600) return `hace ${Math.round(s / 60)} min`;
  if (s < 2 * 86_400) {
    const h = Math.floor(s / 3_600);
    const min = Math.round((s % 3_600) / 60 / 15) * 15;
    return min > 0 && min < 60 && h < 12 ? `hace ${h} h ${min} min` : `hace ${Math.round(s / 3_600)} h`;
  }
  return `hace ${Math.round(s / 86_400)} días`;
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
 * Los puntos de la serie que caen fuera de su consigna (por debajo de `abajo` o por encima de
 * `arriba`; con tipo `maximo`, solo por encima), con el resto a `null`: partida con `tramos`,
 * es el segundo trazo que resalta en la gráfica los ratos fuera de consigna. `limites` va
 * punto a punto con `serie` (mismo índice); sin consigna en un punto, ese punto no cuenta.
 */
export function serieFueraDeConsigna<P extends PuntoSerie>(
  serie: P[],
  limites: readonly { v: number | null; arriba: number; abajo: number }[],
  tipo: "banda" | "maximo",
): P[] {
  return serie.map((p, i) => {
    const l = limites[i];
    if (p.v === null || !l || l.v === null) return { ...p, v: null };
    const fuera = p.v > l.arriba || (tipo === "banda" && p.v < l.abajo);
    return fuera ? p : { ...p, v: null };
  });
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
  return formatearFecha(t, conHora ? "hora" : "corta", zona);
}

/**
 * Etiqueta del eje X según lo que dura el tramo: la hora hasta 2 días, «3 dic» hasta 400
 * días y «dic 26» (mes y año) en los más largos, donde un día suelto no dice de qué año es.
 */
export function etiquetaTiempo(t: number, duracion_s: number, zona: string): string {
  if (duracion_s <= 400 * 86_400) return etiquetaX(t, duracion_s <= 2 * 86_400, zona);
  return formatearFecha(t, "mesCorto", zona);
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
 * Marca vertical de una gráfica: un cambio de fase, una cosecha o una incidencia del diario
 * de cultivo (`MarcaCultivo`, src/lib/cultivos.ts), una alerta que saltó
 * (src/lib/marcas-historico.ts) o un reinicio de la placa (src/lib/salud.ts).
 */
export interface MarcaGrafica {
  /** Segundos Unix. */
  t: number;
  tipo: "fase" | "cosecha" | "incidencia" | "alerta" | "reinicio";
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

/** A menos de estas unidades del viewBox, dos alertas no se distinguen: lo que ocupan la forma y su número. */
export const SEPARACION_ALERTAS = 18;

/**
 * Las marcas ya colocadas, con las alertas demasiado juntas en una sola, en el sitio de la
 * primera: `cuantas` dice cuántas son y su texto las lista (las que se repiten, con las veces).
 * Las demás marcas, y una alerta suelta, quedan como estaban (`cuantas: 1`).
 */
export function juntarAlertas<M extends { t: number; x: number; tipo: string; texto: string }>(
  marcas: readonly M[],
  zona: string,
  separacion = SEPARACION_ALERTAS,
): (M & { cuantas: number })[] {
  const salida: (M & { cuantas: number })[] = [];
  let grupo: M[] = [];
  const cerrar = () => {
    if (grupo.length === 1) salida.push({ ...grupo[0], cuantas: 1 });
    else if (grupo.length > 1) {
      const porTexto = new Map<string, number[]>();
      for (const m of grupo) porTexto.set(m.texto, [...(porTexto.get(m.texto) ?? []), m.t]);
      const lista = [...porTexto].map(([texto, ts]) => {
        const que = texto.replace(/^Alerta(?=( grave)?: )/, "").replace(/^ grave: /, "grave, ").replace(/^: /, "");
        return ts.length === 1 ? `${que}, ${fechaHora(ts[0], zona)}` : `${que}, ${ts.length} veces`;
      });
      const [primera, ultima] = [grupo[0], grupo[grupo.length - 1]];
      // «29 dic, de 08:04 a 08:40», o con los dos días si son distintos.
      const [de, a] = [fechaHora(primera.t, zona), fechaHora(ultima.t, zona)];
      const [[dia, h0], [otroDia, h1]] = [de.split(", "), a.split(", ")];
      const cuando = dia === otroDia ? `${dia}, de ${h0} a ${h1}` : `del ${de} al ${a}`;
      const texto = `${grupo.length} alertas, ${cuando}: ${lista.join("; ")}`;
      salida.push({ ...primera, texto, cuantas: grupo.length });
    }
    grupo = [];
  };
  for (const m of [...marcas].sort((a, b) => a.t - b.t)) {
    if (m.tipo !== "alerta") {
      salida.push({ ...m, cuantas: 1 });
      continue;
    }
    if (grupo.length > 0 && m.x - grupo[0].x >= separacion) cerrar();
    grupo.push(m);
  }
  cerrar();
  return salida.sort((a, b) => a.t - b.t);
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
  return formatearFecha(t, "cortaHora", zona);
}
