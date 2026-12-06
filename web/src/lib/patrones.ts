// Patrones del histórico: las dos vistas del explorador (/graficas) que enseñan lo que una
// línea en el tiempo esconde. El mapa de calor por día y hora (filas = días, columnas = horas
// del reloj de la zona, una celda por la media de esa hora) y la distribución (histograma de
// una magnitud en el periodo, con el tiempo dentro, por encima y por debajo de la consigna,
// la mediana y los percentiles 5 y 95). Aquí va la parte que no toca la base de datos: sin
// dependencias de Node ni de React, la usan el servidor, la capa cliente y los tests. Lo que
// se lee de la base está en src/lib/patrones-datos.ts.

import { MAGNITUDES, type IdMagnitud, type Magnitud, type Ventana } from "./explorador";
import type { PuntoHistorico } from "./historico";
import { instanteLocal, partesLocales } from "./zona-horaria";

/** Las magnitudes que tienen mapa de calor y distribución. */
export const MAGNITUDES_PATRON: readonly IdMagnitud[] = ["humedad", "temperatura", "co2", "vpd"];

/** Las que salen si no se elige ninguna de ellas. */
export const MAGNITUDES_PATRON_POR_DEFECTO: readonly IdMagnitud[] = ["humedad", "temperatura", "co2"];

/** Las magnitudes elegidas que tienen estas vistas, o las de por defecto si no hay ninguna. */
export function magnitudesPatron(elegidas: readonly IdMagnitud[]): IdMagnitud[] {
  const validas = MAGNITUDES_PATRON.filter((m) => elegidas.includes(m));
  return validas.length > 0 ? validas : [...MAGNITUDES_PATRON_POR_DEFECTO];
}

/** Días (filas) que como mucho lleva un mapa de calor: de un periodo más largo salen los últimos. */
export const DIAS_MAXIMOS_MAPA = 92;

/** Pasos de la escala de color del mapa (`--calor-1` a `--calor-5` en estilos/variables.css). */
export const PASOS_CALOR = 5;

const HORA_S = 3_600;

export function formatoNumero(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

// --- Consigna ---------------------------------------------------------------------------

/** Dónde cae un valor respecto a su consigna. */
export type PosicionConsigna = "dentro" | "encima" | "debajo";

export const NOMBRE_POSICION: Record<PosicionConsigna, string> = {
  dentro: "dentro de la consigna",
  encima: "por encima de la consigna",
  debajo: "por debajo de la consigna",
};

/** La consigna en valores de la magnitud: una banda (objetivo ± banda) o un máximo. */
export type FranjaConsigna = { tipo: "banda"; abajo: number; arriba: number } | { tipo: "maximo"; maximo: number };

/** La consigna de una magnitud guardada en un punto del histórico, o `null` si no tiene o no se sabía. */
export function franjaDe(p: PuntoHistorico, magnitud: IdMagnitud): FranjaConsigna | null {
  const { consigna } = MAGNITUDES[magnitud] as Magnitud;
  if (consigna.tipo === "banda") {
    const o = p[consigna.objetivo];
    const b = p[consigna.banda];
    return o === null || b === null ? null : { tipo: "banda", abajo: o - b, arriba: o + b };
  }
  if (consigna.tipo === "maximo") {
    const m = p[consigna.maximo];
    return m === null ? null : { tipo: "maximo", maximo: m };
  }
  return null;
}

/**
 * Dónde cae `v` respecto a la consigna y a qué distancia de ella (0 si está dentro). Los
 * bordes de la banda y el propio máximo cuentan como dentro, igual que en las estadísticas
 * del clima (src/lib/estadisticas.ts).
 */
export function posicionConsigna(v: number, franja: FranjaConsigna): { posicion: PosicionConsigna; distancia: number } {
  const arriba = franja.tipo === "banda" ? franja.arriba : franja.maximo;
  if (v > arriba) return { posicion: "encima", distancia: v - arriba };
  if (franja.tipo === "banda" && v < franja.abajo) return { posicion: "debajo", distancia: franja.abajo - v };
  return { posicion: "dentro", distancia: 0 };
}

/** «87,0–93,0 %» o «máximo 800 ppm». */
export function textoFranja(franja: FranjaConsigna, magnitud: IdMagnitud): string {
  const { decimales, unidad } = MAGNITUDES[magnitud];
  return franja.tipo === "banda"
    ? `${formatoNumero(franja.abajo, decimales)}–${formatoNumero(franja.arriba, decimales)} ${unidad}`
    : `máximo ${formatoNumero(franja.maximo, decimales)} ${unidad}`;
}

// --- Mapa de calor ------------------------------------------------------------------------

export interface CeldaCalor {
  /** Hora del reloj de la zona: 0 a 23. */
  hora: number;
  /**
   * `dato`: hay media; `sin-dato`: esa hora no hay lecturas (o queda fuera del periodo);
   * `no-existe`: el reloj se la saltó (el día de 23 horas del cambio de hora).
   */
  estado: "dato" | "sin-dato" | "no-existe";
  v: number | null;
  /** La hora ocurrió dos veces (el día de 25 horas): `v` es la media de las dos. */
  repetida: boolean;
  /** La consigna vigente en esa hora, si la magnitud la tiene y se guardó. */
  franja: FranjaConsigna | null;
  posicion: PosicionConsigna | null;
  /** Lo que se aleja de la consigna, en unidades de la magnitud (0 dentro o sin consigna). */
  distancia: number;
}

export interface FilaCalor {
  /** Día del reloj de la zona, `AAAA-MM-DD`. */
  dia: string;
  /** Instante (s) en que empieza ese día en la zona. */
  t: number;
  /** Horas que duró: 24, o 23 y 25 los días de cambio de hora. */
  horas: number;
  /** Siempre 24, una por hora de reloj. */
  celdas: CeldaCalor[];
}

export interface MapaCalor {
  magnitud: IdMagnitud;
  /** Una fila por día del periodo, tenga datos o no, del más antiguo al más reciente. */
  filas: FilaCalor[];
  /** Media de cada hora de reloj entre todos los días con dato (la fila «Media»). */
  mediasPorHora: (number | null)[];
  /** Días del principio del periodo que no caben (`DIAS_MAXIMOS_MAPA`). */
  diasOmitidos: number;
  /** Celdas con dato, y cuántas de ellas tenían consigna. */
  conDato: number;
  conConsigna: number;
}

const dos = (n: number) => String(n).padStart(2, "0");

/** `AAAA-MM-DD` del día que va `i` días después del (anio, mes, dia) dado, por el calendario. */
function diaMas(anio: number, mes: number, dia: number, i: number): { anio: number; mes: number; dia: number; clave: string } {
  const f = new Date(Date.UTC(anio, mes - 1, dia + i));
  const [a, m, d] = [f.getUTCFullYear(), f.getUTCMonth() + 1, f.getUTCDate()];
  return { anio: a, mes: m, dia: d, clave: `${a}-${dos(m)}-${dos(d)}` };
}

function media(valores: number[]): number | null {
  return valores.length > 0 ? valores.reduce((s, v) => s + v, 0) / valores.length : null;
}

/** Junta las consignas de las dos horas repetidas: la media de sus bordes. */
function franjaMedia(franjas: FranjaConsigna[]): FranjaConsigna | null {
  if (franjas.length === 0) return null;
  const bandas = franjas.filter((f) => f.tipo === "banda");
  if (bandas.length === franjas.length) {
    return { tipo: "banda", abajo: media(bandas.map((f) => f.abajo))!, arriba: media(bandas.map((f) => f.arriba))! };
  }
  const maximos = franjas.flatMap((f) => (f.tipo === "maximo" ? [f.maximo] : []));
  return maximos.length === franjas.length ? { tipo: "maximo", maximo: media(maximos)! } : null;
}

/**
 * El mapa de calor de una magnitud: una fila por día de reloj de `zona` que toca la ventana
 * `[desde_s, hasta_s)` y 24 columnas, una por hora de reloj. `puntos` son las medias
 * horarias del histórico (`leerHistoricoEntre` con cubos de una hora, que ya siguen el reloj
 * de la zona); cada una va a la celda de la hora local en la que empieza.
 *
 * Los días de cambio de hora siguen teniendo 24 columnas: en el de 23 horas, la hora que el
 * reloj se salta queda marcada como que no existió; en el de 25, las dos horas que comparten
 * nombre se juntan en una celda con su media. Una hora sin lecturas es una celda sin dato, y
 * una sin consigna guardada tiene valor pero no posición. Si el periodo pasa de
 * `DIAS_MAXIMOS_MAPA` días, salen los últimos.
 */
export function mapaDeCalor(puntos: PuntoHistorico[], magnitud: IdMagnitud, ventana: Ventana, zona: string): MapaCalor {
  const mag = MAGNITUDES[magnitud] as Magnitud;
  const porCelda = new Map<string, { valores: number[]; franjas: FranjaConsigna[] }>();
  for (const p of puntos) {
    // El cubo cuenta si toca la ventana.
    if (p.t + HORA_S <= ventana.desde_s || p.t >= ventana.hasta_s) continue;
    const v = mag.valor(p);
    if (v === null || !Number.isFinite(v)) continue;
    const l = partesLocales(p.t, zona);
    const clave = `${l.anio}-${dos(l.mes)}-${dos(l.dia)}|${l.hora}`;
    let c = porCelda.get(clave);
    if (!c) porCelda.set(clave, (c = { valores: [], franjas: [] }));
    c.valores.push(v);
    const franja = franjaDe(p, magnitud);
    if (franja) c.franjas.push(franja);
  }

  const primero = partesLocales(ventana.desde_s, zona);
  const ultimo = partesLocales(Math.max(ventana.desde_s, ventana.hasta_s - 1), zona);
  const dias =
    Math.round((Date.UTC(ultimo.anio, ultimo.mes - 1, ultimo.dia) - Date.UTC(primero.anio, primero.mes - 1, primero.dia)) / 86_400_000) + 1;
  const diasOmitidos = Math.max(0, dias - DIAS_MAXIMOS_MAPA);

  const filas: FilaCalor[] = [];
  const sumaHora = Array.from({ length: 24 }, () => ({ suma: 0, n: 0 }));
  let conDato = 0;
  let conConsigna = 0;
  for (let i = diasOmitidos; i < dias; i++) {
    const d = diaMas(primero.anio, primero.mes, primero.dia, i);
    const t = instanteLocal(d.anio, d.mes, d.dia, 0, zona);
    const horas = Math.round((instanteLocal(d.anio, d.mes, d.dia + 1, 0, zona) - t) / HORA_S);
    const celdas: CeldaCalor[] = [];
    for (let hora = 0; hora < 24; hora++) {
      const c = porCelda.get(`${d.clave}|${hora}`);
      if (!c) {
        // Solo en un día que no dura 24 horas puede faltar una del reloj.
        const existe = horas === 24 || partesLocales(instanteLocal(d.anio, d.mes, d.dia, hora, zona), zona).hora === hora;
        celdas.push({ hora, estado: existe ? "sin-dato" : "no-existe", v: null, repetida: false, franja: null, posicion: null, distancia: 0 });
        continue;
      }
      const v = media(c.valores)!;
      // La consigna vale si la tenían todas las horas que se juntan.
      const franja = c.franjas.length === c.valores.length ? franjaMedia(c.franjas) : null;
      const pos = franja ? posicionConsigna(v, franja) : null;
      celdas.push({ hora, estado: "dato", v, repetida: c.valores.length > 1, franja, posicion: pos?.posicion ?? null, distancia: pos?.distancia ?? 0 });
      sumaHora[hora].suma += v;
      sumaHora[hora].n += 1;
      conDato += 1;
      if (franja) conConsigna += 1;
    }
    filas.push({ dia: d.clave, t, horas, celdas });
  }
  return {
    magnitud,
    filas,
    mediasPorHora: sumaHora.map((h) => (h.n > 0 ? h.suma / h.n : null)),
    diasOmitidos,
    conDato,
    conConsigna,
  };
}

/** Escala de color de un mapa: `PASOS_CALOR` tramos iguales entre el mínimo y el máximo. */
export interface EscalaCalor {
  min: number;
  max: number;
  /** Los tramos, del más bajo (`--calor-1`) al más alto. */
  pasos: { desde: number; hasta: number }[];
}

/**
 * La escala para unos valores, con los bordes redondeados a lo que se enseña (`decimales`).
 * Si casi no varían, se ensancha alrededor de ellos para que cada paso abarque al menos una
 * unidad de las que se leen. `null` sin valores.
 */
export function escalaCalor(valores: number[], decimales: number, pasos = PASOS_CALOR): EscalaCalor | null {
  const finitos = valores.filter((v) => Number.isFinite(v));
  if (finitos.length === 0) return null;
  const u = 10 ** -decimales;
  let min = Math.floor(Math.min(...finitos) / u + 1e-9) * u;
  let max = Math.ceil(Math.max(...finitos) / u - 1e-9) * u;
  const falta = pasos * u - (max - min);
  if (falta > 1e-12) {
    const antes = Math.floor(falta / u / 2 + 1e-9) * u;
    min -= antes;
    max = min + pasos * u;
  }
  const limpio = (v: number) => Number(v.toFixed(decimales + 2));
  const ancho = (max - min) / pasos;
  return {
    min: limpio(min),
    max: limpio(max),
    pasos: Array.from({ length: pasos }, (_, i) => ({ desde: limpio(min + i * ancho), hasta: limpio(min + (i + 1) * ancho) })),
  };
}

/** Paso (1 a `pasos`) de la escala en el que cae `v`. */
export function pasoCalor(v: number, escala: EscalaCalor): number {
  const n = escala.pasos.length;
  const i = Math.floor(((v - escala.min) / (escala.max - escala.min)) * n + 1e-9);
  return Math.min(n, Math.max(1, i + 1));
}

/** «mié 3 dic» del día de una fila. */
export function etiquetaDia(fila: Pick<FilaCalor, "dia">): string {
  const [a, m, d] = fila.dia.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(
    new Date(Date.UTC(a, m - 1, d)),
  );
}

export const etiquetaHora = (hora: number) => `${dos(hora)}:00`;

/**
 * Lo que dice una celda al señalarla o enfocarla: el día, la hora, su valor y, si hay
 * consigna, dónde cae y cuánto se aleja. Es también lo que lee un lector de pantalla.
 */
export function textoCelda(fila: Pick<FilaCalor, "dia">, celda: CeldaCalor, magnitud: IdMagnitud): string {
  const { decimales, unidad } = MAGNITUDES[magnitud];
  const cuando = `${etiquetaDia(fila)}, ${etiquetaHora(celda.hora)}`;
  if (celda.estado === "no-existe") return `${cuando}: esa hora no existió (cambio de hora)`;
  if (celda.estado === "sin-dato" || celda.v === null) return `${cuando}: sin dato`;
  let texto = `${cuando}: ${formatoNumero(celda.v, decimales)} ${unidad}`;
  if (celda.franja && celda.posicion) {
    texto +=
      celda.posicion === "dentro"
        ? `, dentro de la consigna (${textoFranja(celda.franja, magnitud)})`
        : `, ${formatoNumero(celda.distancia, decimales)} ${unidad} ${NOMBRE_POSICION[celda.posicion]} (${textoFranja(celda.franja, magnitud)})`;
  } else if (MAGNITUDES[magnitud].consigna.tipo !== "ninguna") {
    texto += ", sin consigna guardada";
  }
  if (celda.repetida) texto += `; media de las dos ${etiquetaHora(celda.hora)} del cambio de hora`;
  return texto;
}

export interface ResumenMapa {
  /** Hora de reloj con la media más baja y con la más alta entre todos los días. */
  horaMinima: { hora: number; media: number } | null;
  horaMaxima: { hora: number; media: number } | null;
  /** Celdas con consigna dentro, por encima y por debajo. */
  dentro: number;
  encima: number;
  debajo: number;
  /** Hora de reloj que más días estuvo fuera de la consigna, si alguna lo estuvo. */
  horaPeor: { hora: number; fuera: number; dias: number } | null;
}

/** Lo que el mapa enseña, en cifras: para decirlo en texto junto al dibujo. */
export function resumenMapa(mapa: MapaCalor): ResumenMapa {
  const medias = mapa.mediasPorHora.flatMap((m, hora) => (m === null ? [] : [{ hora, media: m }]));
  const cuenta = { dentro: 0, encima: 0, debajo: 0 };
  const fuera = Array.from({ length: 24 }, () => ({ fuera: 0, dias: 0 }));
  for (const f of mapa.filas) {
    for (const c of f.celdas) {
      if (c.posicion === null) continue;
      cuenta[c.posicion] += 1;
      fuera[c.hora].dias += 1;
      if (c.posicion !== "dentro") fuera[c.hora].fuera += 1;
    }
  }
  const peor = fuera.map((f, hora) => ({ hora, ...f })).reduce((a, b) => (b.fuera > a.fuera ? b : a));
  return {
    horaMinima: medias.length > 0 ? medias.reduce((a, b) => (b.media < a.media ? b : a)) : null,
    horaMaxima: medias.length > 0 ? medias.reduce((a, b) => (b.media > a.media ? b : a)) : null,
    ...cuenta,
    horaPeor: peor.fuera > 0 ? peor : null,
  };
}

// --- Distribución ---------------------------------------------------------------------------

/** Un valor (ya redondeado a lo que se enseña) y los minutos que la magnitud pasó en él. */
export interface Muestra {
  v: number;
  /** Minutos. */
  n: number;
  /** Dónde caía respecto a la consigna de cada momento; `null` si no había consigna guardada. */
  posicion: PosicionConsigna | null;
}

export interface Distribucion {
  /** Minutos con dato. */
  minutos: number;
  /** De esos, los que tenían consigna guardada: sobre ellos van los tres porcentajes. */
  evaluados: number;
  dentro_pct: number | null;
  encima_pct: number | null;
  debajo_pct: number | null;
  minimo: number | null;
  maximo: number | null;
  mediana: number | null;
  p5: number | null;
  p95: number | null;
}

/**
 * Percentil `p` (0–1) de unas muestras ordenadas por valor: el menor valor que deja por
 * debajo o en él al menos esa parte del tiempo (rango más cercano, sin interpolar).
 */
function percentil(ordenadas: { v: number; n: number }[], total: number, p: number): number {
  const objetivo = p * total;
  let acumulado = 0;
  for (const m of ordenadas) {
    acumulado += m.n;
    if (acumulado >= objetivo - 1e-9) return m.v;
  }
  return ordenadas[ordenadas.length - 1].v;
}

/** Las cifras de la distribución de unas muestras: tiempo en consigna, mediana y percentiles. */
export function distribucion(muestras: Muestra[]): Distribucion {
  const validas = muestras.filter((m) => m.n > 0 && Number.isFinite(m.v));
  const minutos = validas.reduce((s, m) => s + m.n, 0);
  if (minutos === 0) {
    return { minutos: 0, evaluados: 0, dentro_pct: null, encima_pct: null, debajo_pct: null, minimo: null, maximo: null, mediana: null, p5: null, p95: null };
  }
  const de = (posicion: PosicionConsigna) => validas.reduce((s, m) => s + (m.posicion === posicion ? m.n : 0), 0);
  const [dentro, encima, debajo] = [de("dentro"), de("encima"), de("debajo")];
  const evaluados = dentro + encima + debajo;
  const pct = (n: number) => (evaluados > 0 ? (n / evaluados) * 100 : null);
  const ordenadas = [...validas].sort((a, b) => a.v - b.v);
  return {
    minutos,
    evaluados,
    dentro_pct: pct(dentro),
    encima_pct: pct(encima),
    debajo_pct: pct(debajo),
    minimo: ordenadas[0].v,
    maximo: ordenadas[ordenadas.length - 1].v,
    mediana: percentil(ordenadas, minutos, 0.5),
    p5: percentil(ordenadas, minutos, 0.05),
    p95: percentil(ordenadas, minutos, 0.95),
  };
}

/** Los intervalos de un histograma: `n` de ancho `paso` desde `desde`. */
export interface Intervalos {
  desde: number;
  paso: number;
  n: number;
}

/** Intervalos que se buscan en un histograma, más o menos. */
const INTERVALOS_OBJETIVO = 24;

/**
 * Intervalos para un histograma que abarque de `min` a `max`: de ancho redondo (1, 2 o 5 por
 * una potencia de diez, nunca más fino que lo que se enseña) y con los bordes en múltiplos
 * de ese ancho. Con los mismos intervalos, dos histogramas se comparan barra a barra.
 */
export function intervalosPara(min: number, max: number, decimales: number, objetivo = INTERVALOS_OBJETIVO): Intervalos {
  const u = 10 ** -decimales;
  const bruto = Math.max(u, (max - min) / objetivo);
  const potencia = 10 ** Math.floor(Math.log10(bruto) + 1e-9);
  const paso = Number(([1, 2, 5, 10].find((f) => f * potencia >= bruto - 1e-12)! * potencia).toFixed(decimales + 2));
  const desde = Number((Math.floor(min / paso + 1e-9) * paso).toFixed(decimales + 2));
  const n = Math.max(1, Math.floor((max - desde) / paso + 1e-9) + 1);
  return { desde, paso, n };
}

/** Porcentaje del tiempo con dato que cae en cada intervalo (los valores de fuera, en el del borde). */
export function histograma(muestras: Muestra[], intervalos: Intervalos): number[] {
  const cuenta = Array.from({ length: intervalos.n }, () => 0);
  let total = 0;
  for (const m of muestras) {
    if (m.n <= 0 || !Number.isFinite(m.v)) continue;
    const i = Math.min(intervalos.n - 1, Math.max(0, Math.floor((m.v - intervalos.desde) / intervalos.paso + 1e-9)));
    cuenta[i] += m.n;
    total += m.n;
  }
  return cuenta.map((c) => (total > 0 ? (c * 100) / total : 0));
}

/** Borde de abajo del intervalo `i` (o el de arriba del último, con `i = n`). */
export function bordeIntervalo(intervalos: Intervalos, i: number): number {
  return Number((intervalos.desde + i * intervalos.paso).toFixed(6));
}

/** «82 %», «0,4 %» (un decimal por debajo de 10), o «sin dato». */
export function textoPorcentaje(pct: number | null): string {
  if (pct === null) return "sin dato";
  return `${formatoNumero(pct, pct > 0 && pct < 10 ? 1 : 0)} %`;
}

/**
 * La distribución en una frase: el tiempo dentro, por encima y por debajo de la consigna (si
 * la magnitud la tiene y se guardó), la mediana y los percentiles 5 y 95.
 */
export function textoDistribucion(d: Distribucion, magnitud: IdMagnitud): string {
  if (d.minutos === 0 || d.mediana === null || d.p5 === null || d.p95 === null) return "Sin datos en este periodo.";
  const { decimales, unidad, consigna } = MAGNITUDES[magnitud] as Magnitud;
  const valor = (v: number) => `${formatoNumero(v, decimales)} ${unidad}`;
  let enConsigna = "";
  if (d.evaluados > 0) {
    enConsigna =
      `Dentro de la consigna el ${textoPorcentaje(d.dentro_pct)} del tiempo, por encima el ${textoPorcentaje(d.encima_pct)}` +
      (consigna.tipo === "banda" ? ` y por debajo el ${textoPorcentaje(d.debajo_pct)}` : "") +
      ". ";
  } else if (consigna.tipo !== "ninguna") {
    enConsigna = "No hay consigna guardada en este periodo: no se puede decir cuánto tiempo estuvo dentro. ";
  }
  return `${enConsigna}Mediana ${valor(d.mediana)}; el 90 % del tiempo estuvo entre ${valor(d.p5)} (percentil 5) y ${valor(d.p95)} (percentil 95).`;
}
