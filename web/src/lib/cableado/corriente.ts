// Presupuesto de corriente de una caja: lo que gasta cada carga (los valores típicos del
// catálogo, src/lib/componentes/catalogo.ts, que salen de docs/hardware.md, «Presupuesto de
// corriente»), la suma por fuente y la fuente y el fusible que se recomiendan. Son valores
// típicos A MEDIR con las piezas compradas. Lo usan el esquema (el rótulo de la fuente),
// la lista de materiales y los pasos.

import { piezaConmutador } from "@/lib/componentes/catalogo";
import type { Configuracion, SalidaDeCaja } from "./datos";
import { cargaDe, montajeDe, salidasInstaladas } from "./datos";

/** De dónde sale la corriente de una línea del presupuesto. */
export type OrigenCorriente = "cargas_5v" | "cargas_12v" | "esp32";

export interface LineaConsumo {
  /** La salida o el elemento (`esp32`, `rele_<salida>`). */
  clave: string;
  nombre: string;
  origen: OrigenCorriente;
  /** Corriente típica encendida, en mA: mínimo y máximo. */
  min_ma: number;
  max_ma: number;
  nota?: string;
}

export interface Fuente {
  /** Lo que suman los valores típicos (entre el mínimo y el máximo de cada carga), redondeado a décimas de amperio por arriba. */
  minimo_a: number;
  /** Una de las fuentes habituales con margen (un 25 % sobre los máximos). */
  recomendada_a: number;
}

export interface Presupuesto {
  lineas: LineaConsumo[];
  total5: [min_ma: number, max_ma: number];
  total12: [min_ma: number, max_ma: number];
  esp32: [min_ma: number, max_ma: number];
  fuente5: Fuente;
  /** Solo con alguna carga de 12 V. */
  fuente12: Fuente | null;
}

/** Almohadillas de un calentador de la caja: dos en paralelo (docs/hardware.md). */
export const ALMOHADILLAS_POR_CALENTADOR = 2;

/** Fuentes habituales, en amperios. */
const FUENTES_A = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20] as const;

/**
 * Lo mínimo para la fuente de 5 V de las cargas y lo recomendado: como poco 3 A y mejor 4 A,
 * lo de docs/hardware.md para una caja con todo, o más si la caja gasta más.
 */
const MINIMO_5V_A = 3;
const RECOMENDADA_5V_A = 4;

/** Lo que gastan el ESP32 y los sensores, por su USB (picos del SCD40 incluidos). */
const ESP32_MA: [number, number] = [100, 500];

function fuentePara([min_ma, max_ma]: readonly [number, number], minimo: number, recomendada: number): Fuente {
  const minimo_a = Math.max(minimo, Math.ceil((min_ma + max_ma) / 2 / 100) / 10);
  const conMargen = (max_ma * 1.25) / 1000;
  const recomendada_a = Math.max(recomendada, FUENTES_A.find((a) => a >= conMargen) ?? Math.ceil(conMargen));
  return { minimo_a, recomendada_a: Math.max(recomendada_a, Math.ceil(minimo_a)) };
}

/** Cuántas unidades de su carga lleva una salida: el calentador, dos almohadillas. */
export function unidadesDeCarga(s: Pick<SalidaDeCaja, "carga" | "funcion">): number {
  return cargaDe(s).id === "almohadilla-calefactora" ? ALMOHADILLAS_POR_CALENTADOR : 1;
}

export function presupuestoDe(c: Pick<Configuracion, "salidas">): Presupuesto {
  const lineas: LineaConsumo[] = [];
  for (const s of salidasInstaladas(c)) {
    const carga = cargaDe(s);
    const n = unidadesDeCarga(s);
    lineas.push({
      clave: s.id,
      nombre: n > 1 ? `${carga.nombre} (${n} en paralelo)` : carga.nombre,
      origen: carga.tension_v === 12 ? "cargas_12v" : "cargas_5v",
      min_ma: carga.corriente_ma[0] * n,
      max_ma: carga.corriente_ma[1] * n,
    });
  }
  lineas.push({
    clave: "esp32",
    nombre: "ESP32 y sensores",
    origen: "esp32",
    min_ma: ESP32_MA[0],
    max_ma: ESP32_MA[1],
    nota: "Picos de unos 0,5 A, por su USB y su cargador.",
  });
  for (const s of salidasInstaladas(c)) {
    if (montajeDe(s) !== "rele") continue;
    lineas.push({
      clave: `rele_${s.id}`,
      nombre: `Bobina del relé (${s.id})`,
      origen: "esp32",
      min_ma: 60,
      max_ma: 80,
      nota: `${piezaConmutador(s.modulo ?? "")?.nombre ?? "Módulo de relé"}: se alimenta del 5V de la placa.`,
    });
  }
  const suma = (origen: OrigenCorriente): [number, number] => {
    const de = lineas.filter((l) => l.origen === origen);
    return [de.reduce((t, l) => t + l.min_ma, 0), de.reduce((t, l) => t + l.max_ma, 0)];
  };
  const total5 = suma("cargas_5v");
  const total12 = suma("cargas_12v");
  return {
    lineas,
    total5,
    total12,
    esp32: suma("esp32"),
    fuente5: fuentePara(total5, MINIMO_5V_A, RECOMENDADA_5V_A),
    fuente12: total12[1] > 0 ? fuentePara(total12, 1, 1) : null,
  };
}

/** «3,2» con coma decimal. */
export const amperios = (a: number) => String(Math.round(a * 10) / 10).replace(".", ",");

/** «≥ 3 A, mejor 4 A». */
export function textoFuente(f: Fuente): string {
  return `≥ ${amperios(f.minimo_a)} A, mejor ${amperios(f.recomendada_a)} A`;
}

/** El fusible: el de la fuente recomendada (docs/hardware.md: 4 A con la fuente de 4 A). */
export function textoFusible(f: Fuente): string {
  return `${amperios(f.recomendada_a)} A`;
}

/** «1,2–3,2 A» o «300–500 mA». */
export function textoCorriente([min, max]: readonly [number, number]): string {
  if (max >= 1000) return `${amperios(min / 1000)}–${amperios(max / 1000)} A`;
  return `${min}–${max} mA`;
}
