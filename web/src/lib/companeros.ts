// Compañeros de caja: si varias especies pueden compartir el clima de una caja, y con qué consignas.
// Cruza lo que se sabe de la fase en la que está cada una (rango ideal y límite crítico,
// src/lib/limites-especie.ts), variable a variable:
//
// - si los ideales coinciden (sin salir del crítico de nadie), en esa variable conviven;
// - si no, se busca dónde aguantan todas: hasta su límite crítico y, de quien no se sabe el suyo,
//   sin sacarla de su ideal. Conviven forzando esa variable;
// - si los límites críticos no dejan sitio (o menos del que cabe en la banda más estrecha que
//   admite la caja), no conviven;
// - si los ideales no coinciden y falta algún límite crítico, no se sabe, y se dice.
//
// El VPD no se puede pedir por separado: sale de la temperatura y la humedad, así que se mira si
// alguna pareja de las que coinciden lo deja dentro de lo que todas aguantan.
//
// `proponerConsignas` saca de ese cruce unas consignas para guardarlas como un perfil propio. Es solo una
// propuesta: aquí no se escribe nada, ni en la base ni en una caja. Sin base de datos ni React;
// lo que lee los cultivos de cada caja está en src/lib/companeros-caja.ts.

import { HOLGURA_MAXIMO_HUMEDAD_PCT, HOLGURA_MAXIMO_TEMPERATURA_C, RANGOS, regula } from "./api-estacion/consignas";
import { mensajeDeDetalle, type ConsignasPerfil } from "./consignas-formulario";
import type { FaseEspecie, Rango } from "./especies";
import { MAGNITUDES_LIMITE, avisosDePerfilEnFase, idealesDe, type MagnitudLimite } from "./limites-especie";
import { definicion, sufijoUnidad } from "./magnitudes";
import { DIA_DESDE_POR_DEFECTO_MIN, NOCHE_DESDE_POR_DEFECTO_MIN, validarPerfil, type VarianteNoche } from "./perfiles";
import { LONGITUD_MAXIMA_DESCRIPCION, LONGITUD_MAXIMA_NOMBRE } from "./perfiles-limites";
import { vpd_kPa } from "./psicrometria";

/** Un cultivo de la caja (o el que se quiere meter en ella) con los rangos de su fase. */
export interface Companero {
  nombre: string;
  /** El nombre de su especie en el catálogo, y la fase de la especie en la que está. */
  especie: string;
  fase: FaseEspecie | null;
  /** Por qué no se sabe nada de él; `null` si hay rangos con los que cruzar. */
  falta: string | null;
}

/** `ideal`: coinciden sin forzar a nadie; `forzando`: solo dentro de lo que aguantan; `no`: no hay dónde; `desconocido`: faltan límites. */
export type EstadoVariable = "ideal" | "forzando" | "no" | "desconocido";

/** Un intervalo con algún extremo sin límite. */
interface Tramo {
  min: number | null;
  max: number | null;
}

export interface VariableConvivencia {
  magnitud: MagnitudLimite;
  /** La temperatura de noche, si alguna especie la pide distinta de la de día. */
  noche: boolean;
  estado: EstadoVariable;
  /** Dónde coinciden, con `ideal` y `forzando`. */
  cruce: Tramo | null;
  /** La frase con las cifras. */
  texto: string;
}

export type Veredicto = "conviven" | "forzando" | "no" | "sin-datos";

export interface Convivencia {
  veredicto: Veredicto;
  /** Las variables de las que dicen algo al menos dos. */
  variables: VariableConvivencia[];
  /** Lo que no se sabe, en frases: especies sin rangos o sin fase conocida. */
  faltan: string[];
  companeros: readonly Companero[];
}

/** Lo más estrecho en lo que la caja puede regular: dos veces la banda mínima. */
const BANDA_MINIMA = { temperatura: RANGOS.temperatura.banda_c.min, humedad: RANGOS.humedad.banda_pct.min } as const;
const anchoMinimo = (m: MagnitudLimite): number => (m === "temperatura" || m === "humedad" ? 2 * BANDA_MINIMA[m] : 0);

const NOMBRE: Record<MagnitudLimite, string> = { temperatura: "temperatura", humedad: "humedad", vpd: "VPD", co2: "CO₂" };
export const nombreVariable = (v: Pick<VariableConvivencia, "magnitud" | "noche">): string => `${NOMBRE[v.magnitud]}${v.noche ? " de noche" : ""}`;

const CON_ARTICULO: Record<MagnitudLimite, string> = { temperatura: "la temperatura", humedad: "la humedad", vpd: "el VPD", co2: "el CO₂" };

const cifra = (v: number): string => String(Math.round(v * 100) / 100).replace(".", ",");
const conUnidad = (m: MagnitudLimite, v: number): string => `${cifra(v)}${sufijoUnidad(definicion(m).unidad)}`;

/** «entre 18 y 24 °C», «desde 18 °C», «hasta 24 °C». */
function textoTramo(m: MagnitudLimite, t: Tramo): string {
  if (t.min !== null && t.max !== null) return t.min === t.max ? `en ${conUnidad(m, t.min)}` : `entre ${cifra(t.min)} y ${conUnidad(m, t.max)}`;
  if (t.min !== null) return `desde ${conUnidad(m, t.min)}`;
  return t.max !== null ? `hasta ${conUnidad(m, t.max)}` : "en cualquier valor";
}

const ancho = (t: Tramo): number => (t.min === null || t.max === null ? Infinity : t.max - t.min);
const EPSILON = 1e-9;

const SIN_LIMITE: Tramo = { min: null, max: null };

/** El trozo común de varios tramos (puede salir del revés: `min` mayor que `max`). */
function cruzar(tramos: readonly Tramo[]): Tramo {
  const minimos = tramos.flatMap((t) => (t.min === null ? [] : [t.min]));
  const maximos = tramos.flatMap((t) => (t.max === null ? [] : [t.max]));
  return { min: minimos.length > 0 ? Math.max(...minimos) : null, max: maximos.length > 0 ? Math.min(...maximos) : null };
}

/** Lo que un compañero dice de una variable. */
interface Dicho {
  nombre: string;
  ideal: Rango | null;
  critico: Tramo;
}

function dichoDe(c: Companero, m: MagnitudLimite, noche: boolean): Dicho | null {
  if (!c.fase) return null;
  const ideales = idealesDe(c.fase, m);
  const ideal = (noche ? ideales.find((i) => i.tramo === "noche") : undefined) ?? ideales.find((i) => i.tramo !== "noche");
  const critico = { min: c.fase.criticos?.[m]?.min ?? null, max: c.fase.criticos?.[m]?.max ?? null };
  return ideal || critico.min !== null || critico.max !== null ? { nombre: c.nombre, ideal: ideal?.rango ?? null, critico } : null;
}

const dichosDe = (companeros: readonly Companero[], m: MagnitudLimite, noche: boolean): Dicho[] =>
  companeros.flatMap((c) => dichoDe(c, m, noche) ?? []);

/** Hasta dónde se puede llevar a cada uno: su límite crítico y, si no se sabe, su ideal. */
const aguanta = (d: Dicho): Tramo => ({ min: d.critico.min ?? d.ideal?.min ?? null, max: d.critico.max ?? d.ideal?.max ?? null });

/** «A» prefiere 18-20 °C y «B» prefiere 24-27 °C. */
function textoIdeales(m: MagnitudLimite, dichos: readonly Dicho[]): string {
  return dichos
    .filter((d) => d.ideal)
    .map((d) => `«${d.nombre}» prefiere ${d.ideal!.min === d.ideal!.max ? "" : `${cifra(d.ideal!.min)}-`}${conUnidad(m, d.ideal!.max)}`)
    .join(" y ");
}

/** El cruce de una variable, con los que dicen algo de ella. Con uno solo, lo suyo. */
function cruzarVariable(m: MagnitudLimite, noche: boolean, dichos: readonly Dicho[]): VariableConvivencia {
  const v = (estado: EstadoVariable, cruce: Tramo | null, texto: string): VariableConvivencia => ({ magnitud: m, noche, estado, cruce, texto });
  const criticos = cruzar(dichos.map((d) => d.critico));
  if (ancho(criticos) < anchoMinimo(m) - EPSILON) {
    const deMinimo = dichos.find((d) => d.critico.min === criticos.min)!;
    const deMaximo = dichos.find((d) => d.critico.max === criticos.max)!;
    const cifras = `«${deMinimo.nombre}» no aguanta menos de ${conUnidad(m, criticos.min!)} y «${deMaximo.nombre}» no aguanta más de ${conUnidad(m, criticos.max!)}`;
    return v("no", null, ancho(criticos) < 0 ? cifras : `${cifras}: es menos de lo que la caja puede regular`);
  }
  const conIdeal = dichos.filter((d) => d.ideal);
  const ideal = cruzar([...conIdeal.map((d) => d.ideal!), criticos]);
  if (conIdeal.length > 0 && ancho(ideal) >= -EPSILON) {
    const sinIdeal = dichos.filter((d) => !d.ideal).map((d) => `«${d.nombre}»`);
    const donde = textoTramo(m, ideal);
    return v("ideal", ideal, sinIdeal.length === 0 ? `sus ideales coinciden ${donde}` : `${donde} es ideal y lo aguanta ${sinIdeal.join(" y ")}`);
  }
  const comun = cruzar(dichos.map(aguanta));
  if (ancho(comun) >= anchoMinimo(m) - EPSILON) {
    return v("forzando", comun, conIdeal.length === 0 ? `no se sabe su ideal; aguantan ${textoTramo(m, comun)}` : `${textoIdeales(m, dichos)}; aguantan ${textoTramo(m, comun)}`);
  }
  const sinLimite = dichos.filter((d) => d.critico.min === null || d.critico.max === null).map((d) => `«${d.nombre}»`);
  return v("desconocido", null, `${textoIdeales(m, dichos)}, y no se sabe hasta dónde ${sinLimite.length === 1 ? "aguanta" : "aguantan"} ${sinLimite.join(" y ")}`);
}

// ------------------------------------------------------------ temperatura y humedad a la vez

/** De qué valores se puede elegir una consigna, y cuál se prefiere. */
interface Eleccion {
  min: number;
  max: number;
  preferido: number;
}

const dentro = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/**
 * Entre qué valores puede ir el objetivo de temperatura o de humedad para que, con la banda más
 * estrecha, quede dentro de lo que todos aguantan y de lo que la caja admite. `null`: no llega.
 */
function eleccionDe(m: "temperatura" | "humedad", v: VariableConvivencia, dichos: readonly Dicho[]): Eleccion | null {
  const campo = m === "temperatura" ? RANGOS.temperatura.objetivo_c : RANGOS.humedad.objetivo_pct;
  const techo = m === "temperatura" ? 32 : 99;
  const b = BANDA_MINIMA[m];
  const limite = v.estado === "ideal" ? cruzar(dichos.map((d) => d.critico)) : v.cruce!;
  const duro = { min: Math.max(campo.min, (limite.min ?? -Infinity) + b), max: Math.min(campo.max, techo - b, (limite.max ?? Infinity) - b) };
  if (duro.min > duro.max + EPSILON) return null;
  if (v.estado === "ideal") {
    const ideal = { min: v.cruce!.min!, max: v.cruce!.max! };
    // El ideal que la caja no puede pedir (un 100 % de humedad): lo más cerca que llega.
    const [min, max] = [dentro(ideal.min, duro.min, duro.max), dentro(ideal.max, duro.min, duro.max)];
    return { min, max, preferido: (min + max) / 2 };
  }
  // Forzando: a medio camino entre lo que prefieren.
  const ideales = dichos.flatMap((d) => d.ideal ?? []);
  const centro =
    ideales.length > 0 ? (Math.min(...ideales.map((i) => i.max)) + Math.max(...ideales.map((i) => i.min))) / 2 : (duro.min + duro.max) / 2;
  return { ...duro, preferido: dentro(centro, duro.min, duro.max) };
}

/** Los valores de una elección, del preferido al más lejano, en pasos de la consigna. */
function candidatos(e: Eleccion, paso: number): number[] {
  const valores = new Set<number>();
  for (let v = Math.ceil(e.min / paso - EPSILON) * paso; v <= e.max + EPSILON; v += paso) valores.add(Number(v.toFixed(2)));
  // Entre dos pasos no cabe ninguno: el propio valor.
  if (valores.size === 0) valores.add(Number(e.preferido.toFixed(1)));
  return [...valores].sort((a, b) => Math.abs(a - e.preferido) - Math.abs(b - e.preferido) || a - b);
}

/** El VPD que sale en los extremos de las dos bandas. */
const extremosVpd = (t: number, hr: number, bt: number, bhr: number) => ({
  min: vpd_kPa(t - bt, Math.min(100, hr + bhr))!,
  max: vpd_kPa(t + bt, Math.max(0, hr - bhr))!,
});

const cabe = (v: { min: number; max: number }, t: Tramo): boolean => (t.min === null || v.min >= t.min - EPSILON) && (t.max === null || v.max <= t.max + EPSILON);

/** La pareja de temperatura y humedad más cerca de lo preferido que respeta ese VPD, o `null`. */
function elegirClima(t: Eleccion, hr: Eleccion, vpd: { critico: Tramo; ideal: Tramo | null }): { t: number; hr: number; enIdeal: boolean } | null {
  const lejos = (v: number, e: Eleccion) => Math.abs(v - e.preferido) / Math.max(1, e.max - e.min);
  let mejor: { t: number; hr: number; enIdeal: boolean; coste: number } | null = null;
  const humedades = candidatos(hr, 1);
  for (const ct of candidatos(t, 0.5)) {
    for (const ch of humedades) {
      const enIdeal = vpd.ideal === null || cabe({ min: vpd_kPa(ct, ch)!, max: vpd_kPa(ct, ch)! }, vpd.ideal);
      // Lo primero, el VPD ideal; después, la cercanía.
      const coste = lejos(ct, t) + lejos(ch, hr) + (enIdeal ? 0 : 100);
      if (mejor && coste >= mejor.coste) continue;
      if (cabe(extremosVpd(ct, ch, BANDA_MINIMA.temperatura, BANDA_MINIMA.humedad), vpd.critico)) mejor = { t: ct, hr: ch, enIdeal, coste };
    }
  }
  return mejor;
}

/** Lo que piden de VPD: el crítico común y, si coincide, el ideal. */
function vpdPedido(companeros: readonly Companero[]): { critico: Tramo; ideal: Tramo | null } {
  const dichos = dichosDe(companeros, "vpd", false);
  const critico = cruzar(dichos.map((d) => d.critico));
  const ideales = dichos.flatMap((d) => d.ideal ?? []);
  const ideal = ideales.length > 0 ? cruzar([...ideales, critico]) : null;
  return { critico, ideal: ideal && ancho(ideal) >= -EPSILON ? ideal : null };
}

/** Una variable con quién dice algo de ella. `porClima`: un VPD que se fuerza por la temperatura y la humedad, no por otra especie. */
type VariableConDichos = VariableConvivencia & { dichos: Dicho[]; porClima?: boolean };

const sirve = <V extends VariableConvivencia>(v: V | undefined): v is V => v !== undefined && (v.estado === "ideal" || v.estado === "forzando");

/** Todas las variables de las que alguien dice algo; de las que solo habla uno, lo suyo. */
function variablesDe(companeros: readonly Companero[]): VariableConDichos[] {
  const conNoche = companeros.some((c) => c.fase?.temperatura_noche);
  const variables: VariableConDichos[] = MAGNITUDES_LIMITE.flatMap((m) =>
    (m === "temperatura" && conNoche ? [false, true] : [false]).flatMap((noche) => {
      const dichos = dichosDe(companeros, m, noche);
      return dichos.length === 0 ? [] : [{ ...cruzarVariable(m, noche, dichos), dichos }];
    }),
  );
  // El VPD, con la temperatura (de día y de noche) y la humedad en las que coinciden.
  const vpd = variables.find((v) => v.magnitud === "vpd");
  const hr = variables.find((v) => v.magnitud === "humedad");
  if (!sirve(vpd) || !sirve(hr)) return variables;
  const eleccionHr = eleccionDe("humedad", hr, hr.dichos);
  const pedido = vpdPedido(companeros);
  for (const t of variables.filter((v) => v.magnitud === "temperatura")) {
    const eleccionT = sirve(t) ? eleccionDe("temperatura", t, t.dichos) : null;
    if (!eleccionT || !eleccionHr) continue;
    const elegido = elegirClima(eleccionT, eleccionHr, pedido);
    const cuando = t.noche ? " de noche" : "";
    if (!elegido) {
      const sale = {
        min: vpd_kPa(eleccionT.min, eleccionHr.max)!,
        max: vpd_kPa(eleccionT.max, eleccionHr.min)!,
      };
      const quienes = vpd.dichos.filter((d) => d.critico.min !== null || d.critico.max !== null).map((d) => `«${d.nombre}»`);
      Object.assign(vpd, {
        porClima: true,
        estado: "no",
        cruce: null,
        texto: `con la temperatura${cuando} y la humedad en las que coinciden sale ${textoTramo("vpd", sale)}, y ${quienes.join(" y ")} solo ${quienes.length === 1 ? "aguanta" : "aguantan"} ${textoTramo("vpd", pedido.critico)}`,
      });
      return variables;
    }
    if (!elegido.enIdeal && vpd.estado === "ideal") {
      Object.assign(vpd, {
        porClima: true,
        estado: "forzando",
        texto: `su ideal está ${textoTramo("vpd", vpd.cruce!)}, pero con la temperatura${cuando} y la humedad en las que coinciden lo más cerca es ${conUnidad("vpd", vpd_kPa(elegido.t, elegido.hr)!)}`,
      });
    }
  }
  return variables;
}

// ------------------------------------------------------------ el veredicto

/** Si esos cultivos pueden compartir una caja. Con menos de dos no hay nada que decir: `sin-datos`. */
export function convivencia(companeros: readonly Companero[]): Convivencia {
  const faltan = companeros.flatMap((c) => (c.falta ? [`«${c.nombre}»: ${c.falta}`] : []));
  const variables = variablesDe(companeros);
  // El VPD que no puede ser cuenta aunque solo lo diga uno: lo que falla es con la temperatura y la humedad de todos.
  const comparadas = variables
    .filter((v) => v.dichos.length > 1 || v.porClima)
    .map(({ dichos, magnitud, noche, estado, cruce, texto }): VariableConvivencia => {
      const v = { magnitud, noche, estado, cruce, texto };
      const callan = companeros.filter((c) => !c.falta && !dichos.some((d) => d.nombre === c.nombre)).map((c) => `«${c.nombre}»`);
      return callan.length === 0 || v.magnitud === "vpd" ? v : { ...v, texto: `${v.texto} (de ${callan.join(" y ")} no se sabe)` };
    });
  const hay = (estado: EstadoVariable) => comparadas.some((v) => v.estado === estado);
  const veredicto: Veredicto = hay("no")
    ? "no"
    : companeros.length < 2 || faltan.length > 0 || comparadas.length === 0 || hay("desconocido")
      ? "sin-datos"
      : hay("forzando")
        ? "forzando"
        : "conviven";
  if (companeros.length > 1 && faltan.length === 0 && comparadas.length === 0) faltan.push("Sus fichas no tienen ninguna variable en común");
  return { veredicto, variables: comparadas, faltan, companeros };
}

/** «Conviven», «Conviven forzando la humedad», «No conviven», «No se sabe si conviven». */
export function tituloConvivencia(c: Pick<Convivencia, "veredicto" | "variables">): string {
  if (c.veredicto === "conviven") return "Conviven";
  if (c.veredicto === "no") return "No conviven";
  if (c.veredicto === "sin-datos") return "No se sabe si conviven";
  const nombres = c.variables.filter((v) => v.estado === "forzando").map((v) => `${CON_ARTICULO[v.magnitud]}${v.noche ? " de noche" : ""}`);
  return `Conviven forzando ${nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}` : nombres[0]}`;
}

/** El porqué en una frase: las variables que deciden el veredicto con sus cifras, o lo que falta. */
export function detalleConvivencia(c: Convivencia): string {
  const deciden: Record<Veredicto, EstadoVariable> = { conviven: "ideal", forzando: "forzando", no: "no", "sin-datos": "desconocido" };
  const partes = c.variables.filter((v) => v.estado === deciden[c.veredicto]).map((v) => `${nombreVariable(v)}: ${v.texto}`);
  if (c.veredicto === "sin-datos") partes.unshift(...c.faltan);
  return partes.map((p) => `${p[0].toUpperCase()}${p.slice(1)}.`).join(" ");
}

// ------------------------------------------------------------ la propuesta

/** De dónde sale lo que el cruce no dice (la renovación, las bandas, si un lazo regula…). */
export interface BasePropuesta {
  consignas: ConsignasPerfil;
  noche: VarianteNoche | null;
}

export type Propuesta =
  | { ok: true; consignas: ConsignasPerfil; noche: VarianteNoche | null }
  /** `motivo`, la frase de por qué no hay propuesta. */
  | { ok: false; motivo: string };

/** La banda más ancha, hasta la de partida, con la que la consigna no sale del cruce; como poco, la mínima. */
function bandaEn(m: "temperatura" | "humedad", objetivo: number, deseada: number, limite: Tramo): number {
  const { min, max, paso } = m === "temperatura" ? RANGOS.temperatura.banda_c : RANGOS.humedad.banda_pct;
  const techo = m === "temperatura" ? 32 : 99;
  const suelo = m === "temperatura" ? -Infinity : 20;
  const cabeEn = Math.min(deseada, max, techo - objetivo, objetivo - suelo, objetivo - (limite.min ?? -Infinity), (limite.max ?? Infinity) - objetivo);
  return Number(Math.max(min, Math.floor(cabeEn / paso + EPSILON) * paso).toFixed(1));
}

/** El máximo que ventila de la base, llevado a donde no se pelea con la consigna ni pasa del crítico; sin sitio, ninguno. */
function maximoEn(actual: number | null | undefined, minimo: number, critico: number | null, rango: { min: number; max: number }): number | null {
  if (actual == null) return null;
  const [desde, hasta] = [Math.max(minimo, rango.min), Math.min(critico ?? rango.max, rango.max)];
  return desde > hasta + EPSILON ? null : Number(dentro(actual, desde, hasta).toFixed(1));
}

function consignasDelCruce(companeros: readonly Companero[], base: ConsignasPerfil, noche: boolean): ConsignasPerfil | string {
  const variables = variablesDe(companeros);
  const de = (m: MagnitudLimite) => {
    const deNoche = noche ? variables.find((v) => v.magnitud === m && v.noche) : undefined;
    const v = deNoche ?? variables.find((x) => x.magnitud === m && !x.noche);
    return sirve(v) ? v : null;
  };
  const [vt, vh, vc] = [de("temperatura"), de("humedad"), de("co2")];
  const c = structuredClone(base);
  // El cruce está en humedad relativa: la propuesta regula por ella, no por VPD.
  delete c.humedad.modo;
  delete c.humedad.vpd_objetivo_kpa;

  const fija = (v: number): Eleccion => ({ min: v, max: v, preferido: v });
  const t = vt ? eleccionDe("temperatura", vt, vt.dichos) : fija(c.temperatura.objetivo_c);
  const hr = vh ? eleccionDe("humedad", vh, vh.dichos) : fija(c.humedad.objetivo_pct);
  if (!t) return `la caja no puede regular la temperatura donde coinciden (${textoTramo("temperatura", vt!.cruce!)})`;
  if (!hr) return `la caja no puede regular la humedad donde coinciden (${textoTramo("humedad", vh!.cruce!)})`;
  // Sin regular una de las dos no se sabe qué VPD saldrá: no se puede exigir.
  const conVpd = regula(c, "temperatura") && regula(c, "humedad");
  const pedido = conVpd ? vpdPedido(companeros) : { critico: SIN_LIMITE, ideal: null };
  const clima = elegirClima(t, hr, pedido);
  if (!clima) return `ninguna temperatura y humedad de las que coinciden deja el VPD ${textoTramo("vpd", pedido.critico)}`;

  // Hasta dónde puede dejar subir el máximo que ventila.
  const tope = (v: typeof vt): number | null => (v ? cruzar(v.dichos.map(v.estado === "ideal" ? (d) => d.critico : aguanta)).max : null);
  c.temperatura.objetivo_c = clima.t;
  c.humedad.objetivo_pct = clima.hr;
  c.temperatura.banda_c = bandaEn("temperatura", clima.t, c.temperatura.banda_c, vt?.cruce ?? SIN_LIMITE);
  c.humedad.banda_pct = bandaEn("humedad", clima.hr, c.humedad.banda_pct, vh?.cruce ?? SIN_LIMITE);
  // Las bandas, hasta donde el VPD de sus extremos lo admite.
  while (!cabe(extremosVpd(clima.t, clima.hr, c.temperatura.banda_c, c.humedad.banda_pct), pedido.critico)) {
    const [bt, bh] = [c.temperatura.banda_c, c.humedad.banda_pct];
    c.temperatura.banda_c = Number(Math.max(BANDA_MINIMA.temperatura, bt - 0.1).toFixed(1));
    c.humedad.banda_pct = Number(Math.max(BANDA_MINIMA.humedad, bh - 0.5).toFixed(1));
    if (bt === c.temperatura.banda_c && bh === c.humedad.banda_pct) break;
  }
  c.temperatura.maxima_c = maximoEn(c.temperatura.maxima_c, clima.t + c.temperatura.banda_c + HOLGURA_MAXIMO_TEMPERATURA_C, tope(vt), RANGOS.temperatura.maxima_c);
  c.humedad.maxima_pct = maximoEn(c.humedad.maxima_pct, clima.hr + c.humedad.banda_pct + HOLGURA_MAXIMO_HUMEDAD_PCT, tope(vh), RANGOS.humedad.maxima_pct);
  // El CO₂ solo tiene un techo: el del ideal más exigente, si todos lo aguantan.
  if (vc && vc.cruce!.max !== null) {
    const ideales = vc.dichos.flatMap((d) => (d.ideal ? [d.ideal.max] : []));
    const techo = Math.min(vc.cruce!.max, Math.max(vc.cruce!.min ?? 0, ideales.length > 0 ? Math.min(...ideales) : vc.cruce!.max));
    c.co2.maximo_ppm = Math.round(dentro(techo, RANGOS.co2.maximo_ppm.min, RANGOS.co2.maximo_ppm.max));
  }
  return c;
}

/**
 * Unas consignas dentro del cruce, como las de un perfil: la temperatura y la humedad en el
 * centro de lo que coinciden, con la banda que cabe; la noche aparte, si alguna especie la pide; y lo
 * que el cruce no dice, de `base`. Un lazo que `base` no regula sigue sin regularse. Salen validadas
 * con las reglas de los perfiles y sin pasar del límite crítico de nadie; si no se puede, dice por qué.
 */
export function proponerConsignas(c: Convivencia, base: BasePropuesta): Propuesta {
  if (c.veredicto === "no") return { ok: false, motivo: "No conviven: no hay consignas que les valgan a todos." };
  if (c.veredicto === "sin-datos") return { ok: false, motivo: "Faltan rangos para proponer unas consignas." };
  const mal = (motivo: string): Propuesta => ({ ok: false, motivo: `No hay propuesta: ${motivo}.` });
  const dia = consignasDelCruce(c.companeros, base.consignas, false);
  if (typeof dia === "string") return mal(dia);
  const validadas = validarPerfil(dia);
  if (!validadas.ok) return mal(validadas.detalles.map(mensajeDeDetalle).join("; "));
  let noche: VarianteNoche | null = null;
  if (c.companeros.some((x) => x.fase?.temperatura_noche)) {
    const deNoche = consignasDelCruce(c.companeros, base.noche?.activa ? base.noche.consignas : base.consignas, true);
    if (typeof deNoche === "string") return mal(`de noche, ${deNoche}`);
    const v = validarPerfil(deNoche);
    if (!v.ok) return mal(`de noche, ${v.detalles.map(mensajeDeDetalle).join("; ")}`);
    noche = {
      activa: true,
      dia_desde_min: base.noche?.dia_desde_min ?? DIA_DESDE_POR_DEFECTO_MIN,
      noche_desde_min: base.noche?.noche_desde_min ?? NOCHE_DESDE_POR_DEFECTO_MIN,
      consignas: v.consignas,
    };
  }
  // La última comprobación, la misma que ve quien edita un perfil: nadie sale de su límite crítico.
  const perfil = { consignas: validadas.consignas, noche };
  const fuera = c.companeros.flatMap((x) => (x.fase ? avisosDePerfilEnFase(perfil, x.fase, x.nombre) : []));
  if (fuera.length > 0) return mal(fuera[0].texto.replace(/\.$/, ""));
  return { ok: true, ...perfil };
}

/** Nombre y descripción de partida del perfil de la propuesta, dentro de sus largos. */
export function textosDePropuesta(c: Convivencia, caja: string): { nombre: string; descripcion: string } {
  const quienes = c.companeros.map((x) => `«${x.nombre}»${x.fase ? ` (${x.fase.nombre})` : ""}`).join(", ");
  const descripcion = `Para que convivan ${quienes}.`;
  return {
    nombre: `Convivencia en ${caja}`.slice(0, LONGITUD_MAXIMA_NOMBRE).trim(),
    descripcion: descripcion.length > LONGITUD_MAXIMA_DESCRIPCION ? `${descripcion.slice(0, LONGITUD_MAXIMA_DESCRIPCION - 1)}…` : descripcion,
  };
}
