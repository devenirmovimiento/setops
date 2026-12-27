// Lo que pinta una medida en vivo (`Medida`, src/app/componentes/medida.tsx), sin React para
// poder probarlo: su estado frente a la consigna, la forma que lo dice sin color y el
// indicador de franja (dónde cae el valor dentro de su banda, con objetivo y límites) y su
// texto alternativo.

import { maximoDe, regula } from "./api-estacion/consignas";
import type { Consignas } from "./api-estacion/tipos";
import { frenteConsigna, type FrenteConsigna, type Magnitud } from "./portada";

/** El estado de una medida: frente a su consigna o, si no hay lectura, «sin datos». */
export type EstadoMedida = FrenteConsigna | "sin datos";

/**
 * La forma que acompaña a cada estado, para que se lea sin color: un círculo lleno en
 * consigna, un triángulo hacia donde se ha ido y un círculo hueco sin lectura.
 */
export const FORMA_ESTADO_MEDIDA: Record<EstadoMedida, string> = {
  "en consigna": "●",
  "por debajo": "▼",
  "por encima": "▲",
  "sin datos": "○",
};

/**
 * El estado de una medida: `null` si no hay con qué compararla (sin consignas leídas o la
 * caja fuera de servicio) y hay lectura; «sin datos» si falta la lectura, haya o no consignas.
 */
export function estadoMedida(magnitud: Magnitud, valor: number | null, consignas: Consignas | null | undefined): EstadoMedida | null {
  if (valor === null || !Number.isFinite(valor)) return "sin datos";
  return frenteConsigna(magnitud, valor, consignas);
}

/**
 * La banda de una magnitud: HR y temperatura van de objetivo − banda a objetivo + banda; el
 * CO₂ solo tiene máximo (`desde` es `null`: por debajo del máximo, todo está en consigna), y
 * también la HR y la temperatura con su lazo apagado y un máximo que ventila.
 */
export interface Banda {
  desde: number | null;
  hasta: number;
  objetivo: number | null;
}

export function bandaDe(magnitud: Magnitud, consignas: Consignas | null | undefined): Banda | null {
  if (!consignas) return null;
  if (!regula(consignas, magnitud)) {
    const maximo = magnitud === "co2" ? null : maximoDe(consignas, magnitud);
    return maximo === null ? null : { desde: null, hasta: maximo, objetivo: null };
  }
  if (magnitud === "co2") return { desde: null, hasta: consignas.co2.maximo_ppm, objetivo: null };
  const { objetivo, banda } =
    magnitud === "humedad"
      ? { objetivo: consignas.humedad.objetivo_pct, banda: consignas.humedad.banda_pct }
      : { objetivo: consignas.temperatura.objetivo_c, banda: consignas.temperatura.banda_c };
  return { desde: objetivo - banda, hasta: objetivo + banda, objetivo };
}

/** El máximo que ventila cuando va aparte de la banda (HR y temperatura reguladas), o `null`. */
function maximoAparte(magnitud: Magnitud, consignas: Consignas | null | undefined): number | null {
  return magnitud === "co2" || !regula(consignas, magnitud) ? null : maximoDe(consignas, magnitud);
}

/** Lo que dibuja el indicador: posiciones de 0 a 100 dentro de su escala. */
export interface IndicadorFranja {
  /** Dónde empieza y acaba la banda. */
  desde: number;
  hasta: number;
  /** El objetivo (HR y temperatura); `null` en el CO₂. */
  objetivo: number | null;
  /** El máximo que ventila, por encima de la banda; `null` si no lo hay. */
  maximo: number | null;
  /** El valor; `null` sin lectura. Fuera de la escala, pegado al borde (`fueraDeEscala`). */
  valor: number | null;
  fueraDeEscala: "abajo" | "arriba" | null;
  /** Los límites de la banda, ya con su texto («87», «93»; en el CO₂ solo el máximo). */
  limiteBajo: string | null;
  limiteAlto: string;
  /** El texto alternativo del dibujo entero. */
  texto: string;
}

/** La anchura mínima de media escala, para que una banda de 0 no se vuelva un punto. */
const MEDIA_ESCALA_MINIMA: Record<Magnitud, number> = { humedad: 4, co2: 200, temperatura: 2 };

/** El CO₂ del aire de fuera, en ppm: menos no se lee en una caja que respira. */
const CO2_AIRE_EXTERIOR_PPM = 400;

function num(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

function redondo(v: number): number {
  return Math.round(v * 10) / 10;
}

/** La escala de un indicador de franja: de dónde a dónde va su pista, en la unidad de la medida. */
export interface EscalaFranja {
  min: number;
  max: number;
}

/**
 * La escala propia de una magnitud con estas consignas, o `null` sin banda. Va de tres bandas
 * por debajo del objetivo a tres por encima (HR dentro de 0–100 %). Con solo un máximo, del 40 %
 * de ese máximo a una vez y media; la del CO₂ empieza como tarde en el aire de fuera, que con un
 * máximo alto (5000 ppm al incubar) quedaría por debajo de la escala siendo una lectura normal.
 * Con un máximo que ventila, se alarga por arriba para que quepa.
 */
export function escalaFranja(magnitud: Magnitud, consignas: Consignas | null | undefined): EscalaFranja | null {
  const banda = bandaDe(magnitud, consignas);
  if (!banda) return null;
  if (banda.desde === null) {
    const min = banda.hasta * 0.4;
    return { min: magnitud === "co2" ? Math.min(min, CO2_AIRE_EXTERIOR_PPM) : min, max: magnitud === "humedad" ? 100 : banda.hasta * 1.5 };
  }
  const media = Math.max((banda.hasta - banda.desde) * 1.5, MEDIA_ESCALA_MINIMA[magnitud]);
  const centro = banda.objetivo ?? (banda.desde + banda.hasta) / 2;
  let min = centro - media;
  const maximo = maximoAparte(magnitud, consignas);
  // Un poco más allá del máximo, para que se vea pasarlo.
  let max = maximo === null ? centro + media : Math.max(centro + media, maximo + media * 0.2);
  if (magnitud === "humedad") {
    // La HR no sale de 0–100: se corre la ventana en vez de recortarla.
    if (max > 100) [min, max] = [min - (max - 100), 100];
    if (min < 0) [min, max] = [0, max - min];
  }
  return { min, max };
}

/**
 * Una escala que abarca las de varias cajas (la comparación de /estaciones): la menor de sus
 * mínimas y la mayor de sus máximas, para que la misma cifra caiga en el mismo sitio en todas.
 * `null` si ninguna tiene banda.
 */
export function escalaFranjaComun(magnitud: Magnitud, lista: readonly (Consignas | null | undefined)[]): EscalaFranja | null {
  const escalas = lista.flatMap((c) => {
    const e = escalaFranja(magnitud, c);
    return e ? [e] : [];
  });
  if (escalas.length === 0) return null;
  return { min: Math.min(...escalas.map((e) => e.min)), max: Math.max(...escalas.map((e) => e.max)) };
}

/**
 * El indicador de franja de una medida, o `null` sin banda (sin consignas o fuera de
 * servicio). La escala es la suya (`escalaFranja`) o, si se pasa `escala`, esa (la común de
 * varias cajas). Un valor fuera de la escala se pinta en el borde, con `fueraDeEscala`, y su
 * texto lo dice igual.
 */
export function indicadorFranja(
  magnitud: Magnitud,
  titulo: string,
  valor: number | null,
  unidad: string,
  decimales: number,
  consignas: Consignas | null | undefined,
  escala?: EscalaFranja | null,
): IndicadorFranja | null {
  const banda = bandaDe(magnitud, consignas);
  const propia = escalaFranja(magnitud, consignas);
  if (!banda || !propia) return null;
  const { min, max } = escala ?? propia;
  const pos = (v: number) => redondo(Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100)));
  const leido = valor !== null && Number.isFinite(valor) ? valor : null;
  const estado = estadoMedida(magnitud, leido, consignas);
  const cifra = leido === null ? null : leido.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
  const maximo = maximoAparte(magnitud, consignas);
  const franja =
    banda.desde === null
      ? `máximo ${num(banda.hasta)} ${unidad}`
      : `franja de ${num(banda.desde)} a ${num(banda.hasta)} ${unidad}, objetivo ${num(banda.objetivo!)} ${unidad}` +
        (maximo === null ? "" : `, ventila por encima de ${num(maximo)} ${unidad}`);
  return {
    desde: banda.desde === null ? 0 : pos(banda.desde),
    hasta: pos(banda.hasta),
    objetivo: banda.objetivo === null ? null : pos(banda.objetivo),
    maximo: maximo === null ? null : pos(maximo),
    valor: leido === null ? null : pos(leido),
    fueraDeEscala: leido === null ? null : leido < min ? "abajo" : leido > max ? "arriba" : null,
    limiteBajo: banda.desde === null ? null : num(banda.desde),
    limiteAlto: num(banda.hasta),
    texto: `${titulo}: ${cifra === null ? "sin datos" : `${cifra} ${unidad}, ${estado}`} (${franja})`,
  };
}

/** Hacia dónde va una medida: comparada con media hora antes. */
export type SentidoTendencia = "sube" | "baja" | "estable";

export interface Tendencia {
  sentido: SentidoTendencia;
  /** La diferencia entre las dos medias, pasada a «por hora» (en la unidad de la medida). */
  porHora: number;
}

/** La forma de cada sentido, para que se lea sin color: una flecha hacia donde va. */
export const FORMA_TENDENCIA: Record<SentidoTendencia, string> = {
  sube: "↗",
  baja: "↘",
  estable: "→",
};

/** Lo que dura cada ventana que se promedia. */
export const VENTANA_TENDENCIA_S = 600;
/** Cuánto antes empieza la ventana con la que se compara la última. */
export const SEPARACION_TENDENCIA_S = 1_800;
/** Puntos que necesita cada ventana (la serie es por minuto): con menos, no se dice nada. */
export const PUNTOS_MINIMOS_TENDENCIA = 4;

/**
 * Cuánto tiene que moverse la media en media hora para decir «sube» o «baja»: por debajo, es
 * ruido del sensor o el vaivén normal del control, y la flecha parpadearía. Propuesta inicial,
 * a revisar con datos de cajas reales.
 */
export const UMBRAL_TENDENCIA_TEMPERATURA_C = 0.3;
export const UMBRAL_TENDENCIA_HUMEDAD_PCT = 2;
export const UMBRAL_TENDENCIA_CO2_PPM = 30;

export const UMBRAL_TENDENCIA: Record<Magnitud, number> = {
  temperatura: UMBRAL_TENDENCIA_TEMPERATURA_C,
  humedad: UMBRAL_TENDENCIA_HUMEDAD_PCT,
  co2: UMBRAL_TENDENCIA_CO2_PPM,
};

function mediaEntre(serie: readonly { t: number; v: number | null }[], desde_s: number, hasta_s: number): number | null {
  let suma = 0;
  let n = 0;
  for (const p of serie) {
    if (p.t <= desde_s || p.t > hasta_s || p.v === null || !Number.isFinite(p.v)) continue;
    suma += p.v;
    n++;
  }
  return n >= PUNTOS_MINIMOS_TENDENCIA ? suma / n : null;
}

/**
 * La tendencia de una medida: la media de los últimos 10 minutos frente a la de los 10
 * minutos de media hora antes. «sube» o «baja» si se ha movido al menos su umbral
 * (`UMBRAL_TENDENCIA`), «estable» si no; con la diferencia pasada a «por hora». `null` si a
 * alguna de las dos ventanas le faltan puntos (poco histórico, un hueco, la sonda caída).
 * `serie` en segundos Unix (`t`, inicio del cubo de un minuto).
 */
export function tendencia(
  serie: readonly { t: number; v: number | null }[],
  ahora_s: number,
  magnitud: Magnitud,
): Tendencia | null {
  const reciente = mediaEntre(serie, ahora_s - VENTANA_TENDENCIA_S, ahora_s);
  const desde = ahora_s - SEPARACION_TENDENCIA_S;
  const anterior = mediaEntre(serie, desde - VENTANA_TENDENCIA_S, desde);
  if (reciente === null || anterior === null) return null;
  const diferencia = reciente - anterior;
  const porHora = (diferencia * 3_600) / SEPARACION_TENDENCIA_S;
  const sentido: SentidoTendencia =
    Math.abs(diferencia) < UMBRAL_TENDENCIA[magnitud] ? "estable" : diferencia > 0 ? "sube" : "baja";
  return { sentido, porHora };
}

// La diferencia del tiempo en consigna de un periodo («Histórico», `MedidaPeriodo`) con el
// anterior de la misma duración. Es contexto, no aviso: forma y texto, sin color.

export type SentidoDiferencia = "sube" | "baja" | "igual";

/** La forma de cada sentido, para que se lea sin color. */
export const FORMA_DIFERENCIA: Record<SentidoDiferencia, string> = {
  sube: "▲",
  baja: "▼",
  igual: "=",
};

export interface DiferenciaConsigna {
  sentido: SentidoDiferencia;
  /** Puntos de diferencia, sin signo y enteros (los de las cifras que se ven). */
  puntos: number;
}

/**
 * La diferencia entre el tiempo en consigna de ahora y el del periodo anterior, con las
 * cifras redondeadas como se pintan (así «98 %» frente a «95 %» dice 3 puntos). `null` si
 * falta alguno de los dos.
 */
export function diferenciaConsigna(actual: number | null | undefined, anterior: number | null | undefined): DiferenciaConsigna | null {
  if (actual == null || anterior == null || !Number.isFinite(actual) || !Number.isFinite(anterior)) return null;
  const d = Math.round(actual) - Math.round(anterior);
  return { sentido: d > 0 ? "sube" : d < 0 ? "baja" : "igual", puntos: Math.abs(d) };
}

/** «3 puntos más que las 24 h anteriores», «1 punto menos que…» o «igual que…» (sin la forma). */
export function textoDiferenciaConsigna(dif: DiferenciaConsigna, periodoAnterior: string): string {
  if (dif.sentido === "igual") return `igual que ${periodoAnterior}`;
  return `${dif.puntos} ${dif.puntos === 1 ? "punto" : "puntos"} ${dif.sentido === "sube" ? "más" : "menos"} que ${periodoAnterior}`;
}
