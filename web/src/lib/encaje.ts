// ¿Puede esta caja con esta especie? Cruza lo que la caja ha conseguido (sus horas resumidas, leídas en
// src/lib/encaje-cajas.ts) con el rango ideal y el límite crítico de cada fase de la especie
// (src/lib/limites-especie.ts) y da un veredicto por variable, con su motivo:
//
// - «llega»: lo ha tenido casi todo el tiempo, se lo pidieran o no;
// - «justo»: se le ha pedido y lo roza, o lo tiene solo parte del tiempo;
// - «no llega»: se le ha pedido y no ha podido, o no puede por construcción (el aparato de frío para a
//   8 °C, no se le puede pedir más del 98 % de humedad, y sin frío no baja de la habitación);
// - «no se sabe»: nunca se le ha pedido, o hay pocos datos. Lo que no se ha intentado no es un «no llega».
//
// «Pedir» es que la consigna (o el máximo) de esa hora cayera dentro del rango. El tiempo dentro y fuera
// lo cuenta src/lib/tiempo-en-rango.ts, y los topes son los de src/lib/api-estacion/. Solo informa:
// nunca impide elegir una caja. Sin base de datos ni React.

import { RANGOS } from "./api-estacion/consignas";
import { FRIO_SUELO_C } from "./api-estacion/frio";
import { TEMPERATURA_HABITACION_FRESCA_C, type FaseEspecie } from "./especies";
import { MAGNITUDES_LIMITE, idealesDe, type MagnitudLimite } from "./limites-especie";
import { REGISTRO_MAGNITUDES, sufijoUnidad } from "./magnitudes";
import { tiempoEnRango, type LimitesRango, type TiempoEnRango } from "./tiempo-en-rango";

export type VeredictoEncaje = "llega" | "justo" | "no" | "sin-datos";

export const NOMBRE_VEREDICTO: Record<VeredictoEncaje, string> = { llega: "llega", justo: "justo", no: "no llega", "sin-datos": "no se sabe" };

/** Los últimos días que se miran (y el mismo mes de otros años). */
export const DIAS_ENCAJE = 30;

/** Con menos días de datos (o de haberlo pedido) que estos no se juzga. */
export const DIAS_MINIMOS_ENCAJE = 3;
/** Y con menos horas pedidas que estas, tampoco. */
const HORAS_PEDIDAS_MINIMAS = 12;
/** Las primeras horas tras pedir otra cosa no cuentan: la caja está de camino. */
const HORAS_DE_CAMINO = 2;
/** Un día cuenta como «sin calentar» si tiene al menos estas horas medidas. */
const HORAS_DE_UN_DIA = 12;

/** Una hora medida de una variable, con lo que se le pedía a la caja. */
export interface HoraMedida {
  /** Segundos Unix. */
  hora: number;
  /** Día del calendario local, como número. */
  dia: number;
  noche: boolean;
  valor: number;
  min: number;
  max: number;
  dura_s: number;
  /** La consigna y su banda; `null`, esa hora no se regulaba. */
  objetivo: number | null;
  banda: number | null;
  /** El valor a partir del cual la caja ventila, seca o enfría; en el VPD, el que da la humedad máxima. */
  maxima: number | null;
}

export type HorasCaja = Record<MagnitudLimite, readonly HoraMedida[]>;

/** Qué lleva la caja para mover el clima; `null`, no se sabe. */
export interface EquipoClima {
  calor: boolean | null;
  frio: boolean | null;
  humedad: boolean | null;
  secado: boolean | null;
  extraccion: boolean | null;
  sensorCo2: boolean | null;
}

export type PiezaQueAyuda = "calentador" | "frio" | "atomizadores" | "deshumidificador" | "ventilador" | "sensor_co2";

/** Lo que ayudaría y dónde lo explica la guía de construcción. */
export const AYUDAS: Record<PiezaQueAyuda, { texto: string; href: string }> = {
  calentador: { texto: "un calentador, o uno más potente", href: "/referencia/construir#sensores-y-calentador" },
  frio: { texto: "un aparato de frío", href: "/referencia/construir#sensores-y-calentador" },
  atomizadores: { texto: "atomizadores", href: "/referencia/construir#deposito-y-atomizadores" },
  deshumidificador: { texto: "un deshumidificador", href: "/referencia/construir#sensores-y-calentador" },
  ventilador: { texto: "un ventilador de extracción", href: "/referencia/construir#entrada-de-aire-con-el-filtro-hepa-y-salida" },
  sensor_co2: { texto: "un sensor de CO₂", href: "/referencia/construir#sensores-y-calentador" },
};

export interface EncajeVariable {
  magnitud: MagnitudLimite;
  veredicto: VeredictoEncaje;
  /** La fase (y el tramo del día) que peor le va, con lo que pide: «Reposo, de noche (10-14 °C)». */
  pide: string;
  /** Frase, sin punto final. */
  motivo: string;
  ayuda: PiezaQueAyuda | null;
}

/** Lo que una caja ha conseguido de una variable. */
export interface Conseguido {
  magnitud: MagnitudLimite;
  dias: number;
  /** Percentiles 5 y 95 de las medias por hora. */
  p5: number;
  p95: number;
  /** Media de día menos media de noche; `null` si falta uno de los dos. */
  dia_noche: number | null;
  /** Cuánto se aleja de la consigna en una hora corriente (mediana), hacia cualquier lado; `null` sin consigna. */
  oscila: number | null;
}

export interface EncajeCaja {
  veredicto: VeredictoEncaje;
  /** Una por variable de la que la especie dice algo. */
  variables: EncajeVariable[];
  conseguido: Conseguido[];
}

// ------------------------------------------------------------ cuentas

/** El percentil `p` (0-1) de unos valores ya ordenados. */
function percentil(orden: readonly number[], p: number): number {
  const i = (orden.length - 1) * p;
  const [a, b] = [orden[Math.floor(i)], orden[Math.ceil(i)]];
  return a + (b - a) * (i - Math.floor(i));
}

const ordenados = (v: readonly number[]): number[] => [...v].sort((a, b) => a - b);
const media = (v: readonly number[]): number | null => (v.length === 0 ? null : v.reduce((s, x) => s + x, 0) / v.length);
/** Cuántos días distintos hay en unas horas, que van por orden. */
function diasDe(horas: readonly HoraMedida[]): number {
  let n = 0;
  for (let i = 0; i < horas.length; i++) if (i === 0 || horas[i].dia !== horas[i - 1].dia) n++;
  return n;
}

/** Lo que se saca una sola vez de unas horas, que no cambian: muchas especies preguntan por las mismas. */
interface Cuentas {
  dias: number;
  /** Lo más bajo y lo más alto que se ha medido. */
  minimo: number;
  maximo: number;
  conseguido?: Conseguido | null;
  juicios: Map<string, Juicio>;
  porTramo: Partial<Record<"dia" | "noche", readonly HoraMedida[]>>;
}
const cuentas = new WeakMap<readonly HoraMedida[], Cuentas>();
function cuentasDe(horas: readonly HoraMedida[]): Cuentas {
  let c = cuentas.get(horas);
  if (!c) cuentas.set(horas, (c = {
      dias: diasDe(horas),
      minimo: horas.reduce((a, h) => Math.min(a, h.min), Infinity),
      maximo: horas.reduce((a, h) => Math.max(a, h.max), -Infinity),
      juicios: new Map(),
      porTramo: {},
    }));
  return c;
}

/** Percentiles, diferencia entre día y noche y oscilación de una variable; `null` sin datos. */
export function conseguidoDe(magnitud: MagnitudLimite, horas: readonly HoraMedida[]): Conseguido | null {
  const c = cuentasDe(horas);
  if (c.conseguido === undefined) c.conseguido = calcularConseguido(magnitud, horas);
  return c.conseguido;
}

function calcularConseguido(magnitud: MagnitudLimite, horas: readonly HoraMedida[]): Conseguido | null {
  if (horas.length === 0) return null;
  const valores = ordenados(horas.map((h) => h.valor));
  const [dia, noche] = [false, true].map((n) => media(horas.filter((h) => h.noche === n).map((h) => h.valor)));
  // Un CO₂ «máximo» no es un valor al que ir: no hay de qué oscilar.
  const alejado = magnitud === "co2" ? [] : horas.flatMap((h) => (h.objetivo === null ? [] : [Math.max(Math.abs(h.max - h.objetivo), Math.abs(h.min - h.objetivo))]));
  return {
    magnitud,
    dias: diasDe(horas),
    p5: percentil(valores, 0.05),
    p95: percentil(valores, 0.95),
    dia_noche: dia === null || noche === null ? null : dia - noche,
    oscila: alejado.length === 0 ? null : percentil(ordenados(alejado), 0.5),
  };
}

// ------------------------------------------------------------ lo que pide la especie

interface Exigencia {
  magnitud: MagnitudLimite;
  /** El rango ideal o, si la ficha no lo dice, el que deja el límite crítico (`nivel`). */
  meta: LimitesRango;
  nivel: "ideal" | "critico";
  /** El límite crítico, si `meta` es el ideal. */
  critico: LimitesRango | null;
  tramo: "dia" | "noche" | null;
  fase: string;
}

function exigenciasDe(fases: readonly FaseEspecie[]): Exigencia[] {
  return fases.flatMap((f) =>
    MAGNITUDES_LIMITE.flatMap((magnitud): Exigencia[] => {
      const c = f.criticos?.[magnitud];
      const critico = c && (c.min !== null || c.max !== null) ? { min: c.min, max: c.max } : null;
      const ideales = idealesDe(f, magnitud);
      if (ideales.length > 0) return ideales.map((i) => ({ magnitud, meta: i.rango, nivel: "ideal", critico, tramo: i.tramo, fase: f.nombre }));
      return critico ? [{ magnitud, meta: critico, nivel: "critico", critico: null, tramo: null, fase: f.nombre }] : [];
    }),
  );
}

const dentroDe = (v: number | null, r: LimitesRango): boolean => v !== null && (r.min === null || v >= r.min) && (r.max === null || v <= r.max);

// ------------------------------------------------------------ para leerlo

function cifra(v: number, m: MagnitudLimite): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: REGISTRO_MAGNITUDES[m].decimales, useGrouping: false });
}
const conUnidad = (v: number, m: MagnitudLimite): string => `${cifra(v, m)}${sufijoUnidad(REGISTRO_MAGNITUDES[m].unidad)}`;

function textoRangoDe(r: LimitesRango, m: MagnitudLimite): string {
  if (r.min === null) return `como mucho ${conUnidad(r.max!, m)}`;
  if (r.max === null) return `como poco ${conUnidad(r.min, m)}`;
  return r.min === r.max ? conUnidad(r.min, m) : `${cifra(r.min, m)}-${conUnidad(r.max, m)}`;
}

const TEXTO_TRAMO = { dia: ", de día", noche: ", de noche" } as const;
const textoPide = (e: Exigencia): string => `${e.fase}${e.tramo ? TEXTO_TRAMO[e.tramo] : ""} (${textoRangoDe(e.meta, e.magnitud)})`;

/** «Temperatura: de 20,8 a 23,1 °C casi siempre; 1,2 °C menos de noche; se aleja 0,8 °C de la consigna». */
export function textoConseguido(c: Conseguido): string {
  const m = c.magnitud;
  // Lo que se redondea a cero no es una diferencia.
  const visible = (v: number) => Number(Math.abs(v).toFixed(REGISTRO_MAGNITUDES[m].decimales)) > 0;
  const u = REGISTRO_MAGNITUDES[m].unidad === "%" ? " puntos" : sufijoUnidad(REGISTRO_MAGNITUDES[m].unidad);
  return [
    `${REGISTRO_MAGNITUDES[m].corto}: ${cifra(c.p5, m) === cifra(c.p95, m) ? "" : `de ${cifra(c.p5, m)} a `}${conUnidad(c.p95, m)} casi siempre`,
    c.dia_noche !== null && visible(c.dia_noche) ? `${cifra(Math.abs(c.dia_noche), m)}${u} ${c.dia_noche > 0 ? "menos" : "más"} de noche` : null,
    c.oscila !== null ? `se aleja ${cifra(c.oscila, m)}${u} de la consigna` : null,
  ]
    .filter(Boolean)
    .join("; ");
}

// ------------------------------------------------------------ el veredicto

type Juicio = Pick<EncajeVariable, "veredicto" | "motivo" | "ayuda">;

const tiempoDe = (horas: readonly HoraMedida[], r: LimitesRango): TiempoEnRango => tiempoEnRango(horas, r, 0);
const parteDentro = (t: TiempoEnRango): number => (t.total_s > 0 ? t.dentro_s / t.total_s : 0);

interface Medido {
  resultado: "llega" | "justo" | "no";
  parte: number;
  lado: "debajo" | "encima";
}

/** Cómo quedan unas horas frente a lo que se pide. */
function medir(horas: readonly HoraMedida[], e: Exigencia): Medido {
  const t = tiempoDe(horas, e.meta);
  const parte = parteDentro(t);
  const lado = t.encima.s > t.debajo.s ? "encima" : "debajo";
  const con = (resultado: Medido["resultado"]) => ({ resultado, parte, lado }) as const;
  // Sin ideal, `meta` es el crítico: ahí dentro hay que estar casi siempre.
  if (e.nivel === "critico") return con(parte >= 0.95 ? "llega" : parte >= 0.8 ? "justo" : "no");
  const aguanta = e.critico ? parteDentro(tiempoDe(horas, e.critico)) : null;
  if (parte >= 0.8) return con(aguanta === null || aguanta >= 0.95 ? "llega" : "justo");
  // Un ideal más estrecho que el vaivén de la caja: la media cae dentro aunque entre y salga.
  if (parte >= 0.5 || dentroDe(media(horas.map((h) => h.valor)), e.meta)) return con(aguanta === null || aguanta >= 0.8 ? "justo" : "no");
  return con(parte >= 0.2 && aguanta !== null && aguanta >= 0.95 ? "justo" : "no");
}

const PEDIR: Record<MagnitudLimite, string> = { temperatura: "esa temperatura", humedad: "esa humedad", vpd: "ese VPD", co2: "ese CO₂" };

/** Las horas en las que se le pedía estar dentro, sin las primeras de cada vez. */
function horasPedidas(horas: readonly HoraMedida[], meta: LimitesRango): HoraMedida[] {
  let seguidas = 0;
  let previa = -Infinity;
  return horas.filter((h) => {
    const pedida = dentroDe(h.objetivo, meta) || dentroDe(h.maxima, meta);
    seguidas = !pedida ? 0 : h.hora - previa <= 3_600 ? seguidas + 1 : 1;
    previa = h.hora;
    return seguidas > HORAS_DE_CAMINO;
  });
}

/** Los días en que el calentador no tuvo por qué encender: lo más frío que midió es lo que da la habitación. */
function horasSinCalentar(horas: readonly HoraMedida[], calor: boolean | null): HoraMedida[] {
  const porDia = new Map<number, HoraMedida[]>();
  for (const h of horas) {
    const suyas = porDia.get(h.dia);
    if (suyas) suyas.push(h);
    else porDia.set(h.dia, [h]);
  }
  return [...porDia.values()]
    .filter((d) => d.length >= HORAS_DE_UN_DIA && (calor === false || d.every((h) => h.objetivo === null || h.min > h.objetivo - (h.banda ?? 0))))
    .flat();
}

/** Lo que la caja no puede por construcción, o `null`. `visto`: lo que dicen sus datos, detrás del motivo. */
function porConstruccion(e: Exigencia, equipo: EquipoClima, visto: string): Juicio | null {
  const { max, min } = e.meta;
  if (e.magnitud === "temperatura" && max !== null) {
    if (max <= FRIO_SUELO_C) return { veredicto: "no", motivo: `ni con aparato de frío: la caja deja de enfriar a ${FRIO_SUELO_C} °C${visto}`, ayuda: null };
    if (equipo.frio === false && max < TEMPERATURA_HABITACION_FRESCA_C) {
      return { veredicto: "no", motivo: `sin aparato de frío no baja de la temperatura de la habitación${visto}`, ayuda: "frio" };
    }
  }
  const tope = RANGOS.humedad.objetivo_pct.max;
  if (e.magnitud === "humedad" && min !== null && min > tope) {
    return { veredicto: "no", motivo: `a la caja no se le puede pedir más del ${tope} % de humedad${visto}`, ayuda: null };
  }
  return null;
}

/** Lo que se le ha pedido y no ha conseguido: por qué lado falla, con qué lo intentaba y qué ayudaría. */
function noConseguido(e: Exigencia, medido: Medido, pedidas: readonly HoraMedida[], equipo: EquipoClima): Juicio {
  const m = e.magnitud;
  const valores = ordenados(pedidas.map((h) => h.valor));
  const base = `se le ha pedido y solo ha estado dentro el ${Math.round(medido.parte * 100)} % del tiempo: de ${cifra(percentil(valores, 0.05), m)} a ${conUnidad(percentil(valores, 0.95), m)}`;
  const no = (ayuda: PiezaQueAyuda | null, porque = ""): Juicio => ({ veredicto: "no", motivo: `${base}${porque}`, ayuda });
  // Bajar la temperatura o la humedad solo se intenta a partir del máximo; sin él, la caja no hace nada.
  const conMaximo = pedidas.some((h) => dentroDe(h.maxima, e.meta));
  const sinIntentar = (que: "temperatura" | "humedad"): Juicio => ({
    veredicto: "sin-datos",
    motivo: `le sobra ${que}, pero nunca se le ha pedido bajarla: sus consignas no llevaban una ${que} máxima en ese rango`,
    ayuda: null,
  });
  if (m === "temperatura") {
    if (medido.lado === "debajo") return no("calentador", equipo.calor === false ? ", sin calentador" : "");
    if (equipo.frio === false) return no("frio", ", y sin aparato de frío no baja de la habitación");
    return conMaximo ? no(null) : sinIntentar("temperatura");
  }
  if (m === "co2") {
    if (medido.lado === "debajo") return { veredicto: "sin-datos", motivo: "se queda por debajo: depende de lo que respire el cultivo", ayuda: null };
    return no(equipo.extraccion === false ? "ventilador" : null, equipo.extraccion === false ? ", sin ventilador" : "");
  }
  // Un VPD por debajo es demasiada humedad, y al revés.
  const sobraHumedad = (m === "humedad") === (medido.lado === "encima");
  if (!sobraHumedad) return no(equipo.humedad === false ? "atomizadores" : null, equipo.humedad === false ? ", sin atomizadores" : "");
  if (!conMaximo && !(equipo.secado === false && equipo.extraccion === false)) return sinIntentar("humedad");
  return no(equipo.secado === false ? "deshumidificador" : null, equipo.secado === false ? ", y sin deshumidificador no baja de la de la habitación" : "");
}

function juzgar(e: Exigencia, horas: readonly HoraMedida[], equipo: EquipoClima): Juicio {
  const m = e.magnitud;
  if (m === "co2" && equipo.sensorCo2 === false) return { veredicto: "sin-datos", motivo: "la caja no lleva sensor de CO₂", ayuda: "sensor_co2" };
  const { dias, minimo, maximo, porTramo } = cuentasDe(horas);
  const bastan = dias >= DIAS_MINIMOS_ENCAJE;
  const delTramo = e.tramo === null ? horas : (porTramo[e.tramo] ??= horas.filter((h) => h.noche === (e.tramo === "noche")));
  const general = bastan && delTramo.length > 0 ? medir(delTramo, e) : null;
  const porcentaje = (p: number) => `${Math.round(p * 100)} % del tiempo`;
  if (general?.resultado === "llega") return { veredicto: "llega", motivo: `ha estado dentro el ${porcentaje(general.parte)}`, ayuda: null };

  const pedidas = horasPedidas(horas, e.meta);
  const intento = diasDe(pedidas) >= DIAS_MINIMOS_ENCAJE && pedidas.length >= HORAS_PEDIDAS_MINIMAS ? medir(pedidas, e) : null;
  if (intento && intento.resultado !== "no") {
    const motivo = `cuando se le ha pedido, ha estado dentro el ${porcentaje(intento.parte)}`;
    return { veredicto: intento.resultado, motivo, ayuda: null };
  }

  // Una caja que ya ha estado ahí (una bodega fría) puede, diga lo que diga su composición.
  const haEstado = general !== null && general.parte >= 0.05;
  const visto = !bastan ? "" : m === "temperatura" ? `: lo más frío que ha medido es ${conUnidad(minimo, m)}` : `: lo más alto que ha medido es ${conUnidad(maximo, m)}`;
  const construccion = haEstado ? null : porConstruccion(e, equipo, visto);
  if (construccion) return construccion;
  if (intento) return noConseguido(e, intento, pedidas, equipo);

  if (!bastan) {
    const cuantos = dias === 0 ? "todavía no hay datos de esta caja" : `solo hay ${dias === 1 ? "un día" : `${dias} días`} de datos`;
    return { veredicto: "sin-datos", motivo: `${cuantos}, y hacen falta ${DIAS_MINIMOS_ENCAJE}`, ayuda: null };
  }
  const valores = ordenados(delTramo.map((h) => h.valor));
  if (valores.length === 0) return { veredicto: "sin-datos", motivo: "no hay medidas de esas horas", ayuda: null };
  // Sin la pieza que lo mueve, lo medido es lo que da la habitación.
  if (m === "temperatura" && equipo.frio === false && e.meta.max !== null) {
    const libres = horasSinCalentar(horas, equipo.calor);
    const suelo = diasDe(libres) >= DIAS_MINIMOS_ENCAJE ? percentil(ordenados(libres.map((h) => h.valor)), 0.05) : null;
    if (suelo !== null && suelo > e.meta.max) {
      return { veredicto: "no", motivo: `sin aparato de frío no baja de la habitación: sin calentar se ha quedado en ${conUnidad(suelo, m)}`, ayuda: "frio" };
    }
  }
  const [bajo, alto] = [percentil(valores, 0.05), percentil(valores, 0.95)];
  if (m === "temperatura" && equipo.calor === false && e.meta.min !== null && alto < e.meta.min) {
    return { veredicto: "no", motivo: `sin calentador no ha pasado de ${conUnidad(alto, m)}`, ayuda: "calentador" };
  }
  if (equipo.humedad === false && ((m === "humedad" && e.meta.min !== null && alto < e.meta.min) || (m === "vpd" && e.meta.max !== null && bajo > e.meta.max))) {
    return { veredicto: "no", motivo: `sin atomizadores ${m === "humedad" ? `no ha pasado de ${conUnidad(alto, m)}` : `no ha bajado de ${conUnidad(bajo, m)}`}`, ayuda: "atomizadores" };
  }
  return { veredicto: "sin-datos", motivo: `nunca se le ha pedido ${PEDIR[m]} el tiempo suficiente; ha ido de ${cifra(bajo, m)} a ${conUnidad(alto, m)}`, ayuda: null };
}

/** De mejor a peor: no saberlo es peor que ir justo, y mejor que saber que no llega. */
const PEOR: Record<VeredictoEncaje, number> = { llega: 0, justo: 1, "sin-datos": 2, no: 3 };

/** El veredicto de una caja para las fases de una especie que se pasan en ella; `null` si la especie no dice ningún límite. */
export function encajar(fases: readonly FaseEspecie[], horas: HorasCaja, equipo: EquipoClima): EncajeCaja | null {
  const exigencias = exigenciasDe(fases);
  if (exigencias.length === 0) return null;
  const variables = MAGNITUDES_LIMITE.flatMap((magnitud): EncajeVariable[] => {
    let peor: EncajeVariable | null = null;
    for (const e of exigencias) {
      if (e.magnitud !== magnitud) continue;
      const { juicios } = cuentasDe(horas[magnitud]);
      const clave = JSON.stringify([e.meta, e.nivel, e.critico, e.tramo, equipo]);
      let j = juicios.get(clave);
      if (!j) juicios.set(clave, (j = juzgar(e, horas[magnitud], equipo)));
      if (!peor || PEOR[j.veredicto] > PEOR[peor.veredicto]) peor = { magnitud, pide: textoPide(e), ...j };
    }
    return peor ? [peor] : [];
  });
  return {
    veredicto: variables.reduce<VeredictoEncaje>((a, v) => (PEOR[v.veredicto] > PEOR[a] ? v.veredicto : a), "llega"),
    variables,
    conseguido: variables.flatMap((v) => conseguidoDe(v.magnitud, horas[v.magnitud]) ?? []),
  };
}

/** Las que mejor encajan, primero: menos variables que no llegan, luego menos sin saber, luego menos justas. Estable. */
export function compararEncajes(a: EncajeCaja | null | undefined, b: EncajeCaja | null | undefined): number {
  const cuantas = (e: EncajeCaja | null | undefined, v: VeredictoEncaje) => e?.variables.filter((x) => x.veredicto === v).length ?? 0;
  return cuantas(a, "no") - cuantas(b, "no") || cuantas(a, "sin-datos") - cuantas(b, "sin-datos") || cuantas(a, "justo") - cuantas(b, "justo");
}
