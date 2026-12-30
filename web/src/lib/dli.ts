// Luz diaria (DLI): los moles de luz útil para la planta que recibe un metro cuadrado en un día,
// en mol·m⁻²·día⁻¹. Es la integral del PPFD (µmol·m⁻²·s⁻¹). Siempre es una estimación:
//
// - Del sensor: los lux del BH1750 (±20 %) por el factor de la lámpara encendida. Los lux miden la
//   luz como la ve el ojo, así que el factor depende del espectro de cada lámpara y lo declara la
//   persona: lo que da un medidor PAR a unos lux, o el de un tipo de lámpara con fuente citada
//   (`FACTORES_PUBLICADOS`). Para LED blanco no se ha encontrado ninguno, y no se propone.
// - Del horario: lo que cada luz ha estado encendida, a su brillo, por el PPFD que la persona dice
//   que da al 100 %. Sin ese PPFD no se sabe lo que da el foco, y no hay estimación.
//
// Varias lámparas y un solo sensor: los lux son la suma y no se sabe qué parte es de cada una. En
// cada momento vale el factor de las que están encendidas: si es el mismo, ese; si no, se reparte
// con el PPFD al 100 % de cada una; y si falta alguno, ese rato no se puede calcular. La luz que se
// mide con todas apagadas (la de fuera) tampoco: no tiene factor.
//
// Lo que se lee de la base, en src/lib/dli-datos.ts. Solo informa: no cambia ningún horario. Sin
// React, sin Node y sin base de datos: vale en el servidor y en el navegador.

import { LUZ_TRAMO_MAXIMO_MIN, duracionLuzMin } from "./api-estacion/funciones";
import type { FuncionesEstacion } from "./api-estacion/tipos";
import { duracion } from "./duracion";
import type { Rango } from "./especies";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import { tipoDeLuz } from "./tipos-luz";

const { decimales: DECIMALES_DLI, unidad: UNIDAD } = REGISTRO_MAGNITUDES.dli;
export const UNIDAD_DLI = UNIDAD;
export const UNIDAD_PPFD = "µmol·m⁻²·s⁻¹";

/** De dónde salen los factores publicados. */
export const FUENTE_FACTORES = {
  texto: "Apogee Instruments, «Conversion – PPFD to Lux» (de Thimijan y Heins, 1982)",
  href: "https://www.apogeeinstruments.com/conversion-ppfd-to-lux/",
} as const;

/** µmol·m⁻²·s⁻¹ por lux de los tipos de lámpara con un valor publicado. No hay ninguno para LED. */
export const FACTORES_PUBLICADOS = {
  fluorescente: { nombre: "Fluorescente blanco frío", factor: 0.0135 },
  "halogenuros-metalicos": { nombre: "Halogenuros metálicos", factor: 0.0141 },
  "cmh-4200": { nombre: "Halogenuros cerámicos (CMH) de 4200 K", factor: 0.0154 },
  "cmh-3100": { nombre: "Halogenuros cerámicos (CMH) de 3100 K", factor: 0.017 },
  sodio: { nombre: "Sodio de alta presión (HPS)", factor: 0.0122 },
} as const;
export type TipoLampara = keyof typeof FACTORES_PUBLICADOS;

export const esTipoLampara = (v: unknown): v is TipoLampara => typeof v === "string" && Object.hasOwn(FACTORES_PUBLICADOS, v);

/** Lo que la persona dice de una lámpara; lo que no se sabe, `null`. */
export interface Lampara {
  /** «A estos lux, estos µmol», con un medidor PAR junto al sensor. Manda sobre el tipo. */
  medida: { lux: number; ppfd: number } | null;
  tipo: TipoLampara | null;
  /** El PPFD que da a la altura de la planta al 100 % de brillo. */
  ppfd_100: number | null;
}

/** Las lámparas de una caja, por el id de su salida. */
export type Lamparas = Record<string, Lampara>;

/** Lo que admite cada campo del formulario. */
export const LIMITES_LAMPARA = {
  lux: { min: 1, max: 200_000 },
  ppfd: { min: 0.1, max: 3_000 },
} as const;
/** Fuera de esto no es una luz para plantas: los lux y los µmol están cambiados o mal medidos. */
export const FACTOR_PLAUSIBLE = { min: 0.005, max: 0.5 } as const;

export function factorDe(l: Lampara | undefined): number | null {
  if (!l) return null;
  return l.medida ? l.medida.ppfd / l.medida.lux : l.tipo ? FACTORES_PUBLICADOS[l.tipo].factor : null;
}

/** Con una luz roja o azul los lux engañan: solo vale el factor medido. */
export const pideMedida = (id: string): boolean => ["roja", "azul"].includes(tipoDeLuz(id) ?? "");

/** mol·m⁻² que suma un PPFD durante unos segundos. */
export const molDe = (ppfd: number, segundos: number): number => (ppfd * segundos) / 1e6;

/** Horas al día que hacen falta con ese PPFD para llegar a un DLI. */
export const horasPara = (mol: number, ppfd: number): number => (mol * 1e6) / (ppfd * 3600);

/** Una luz en un rato: qué parte de él ha estado encendida, por su brillo (0–1). */
export interface LuzEncendida {
  id: string;
  carga: number;
}

/** El PPFD que son esos lux con esas luces encendidas; `null` si con lo declarado no se sabe. */
export function ppfdDeLux(lux: number, encendidas: readonly LuzEncendida[], lamparas: Lamparas): number | null {
  const factores = encendidas.map((l) => factorDe(lamparas[l.id]));
  if (factores.length === 0 || factores.some((f) => f === null)) return null;
  const primero = factores[0]!;
  if (factores.every((f) => Math.abs(f! - primero) < 1e-9)) return lux * primero;
  // Distintos: cada una pone lux en proporción a su PPFD entre su factor.
  let ppfd = 0;
  let luxDeTodas = 0;
  for (const [i, l] of encendidas.entries()) {
    const al100 = lamparas[l.id].ppfd_100;
    if (al100 === null) return null;
    ppfd += al100 * l.carga;
    luxDeTodas += (al100 * l.carga) / factores[i]!;
  }
  return luxDeTodas > 0 ? lux * (ppfd / luxDeTodas) : null;
}

/** El PPFD de esas luces según lo que dan al 100 %; `null` si falta el de alguna. */
export function ppfdDeCarga(encendidas: readonly LuzEncendida[], lamparas: Lamparas): number | null {
  let ppfd = 0;
  for (const l of encendidas) {
    const al100 = lamparas[l.id]?.ppfd_100 ?? null;
    if (al100 === null) return null;
    ppfd += al100 * l.carga;
  }
  return ppfd;
}

// ------------------------------------------------------------ un día

/** Un rato con lo que se guardó de él: un minuto o, de lo antiguo, el resumen de una hora. */
export interface RatoDeLuz {
  /** Minutos con los lux guardados y su media; `null`, el sensor no los dio. */
  lux: number | null;
  minutosLux: number;
  /** Todas las luces de la caja, también las apagadas, y los minutos de los que se sabe. Vacía: no se guardó. */
  luces: readonly (LuzEncendida & { fraccion: number })[];
  minutosLuces: number;
}

export type OrigenDli = "sensor" | "horario";

export interface DiaDli {
  /** Medianoche local del día. */
  dia: number;
  mol: number;
  origen: OrigenDli;
  /** Faltan más de `HUECO_TOLERADO_MIN` minutos del día (o de lo que va de hoy). */
  incompleto: boolean;
  /** Es hoy: todavía suma. */
  enCurso: boolean;
  /** Segundos con alguna luz encendida. */
  con_luz_s: number;
  /** Segundos encendidas por su brillo, sumadas todas: `mol` entre esto es lo que dan al 100 %. */
  carga_s: number;
}

/** Minutos que pueden faltar en un día sin que cuente como incompleto (un reinicio, un corte corto). */
export const HUECO_TOLERADO_MIN = 30;

/**
 * El DLI de un día a partir de sus ratos: del sensor si se puede y, si no, del horario; si el del
 * sensor tiene huecos y el del horario no, el del horario. `null`: no se puede estimar nada.
 */
export function dliDelDia(
  ratos: Iterable<RatoDeLuz>,
  lamparas: Lamparas,
  { dia, esperados_min, enCurso, umbral_lux }: { dia: number; esperados_min: number; enCurso: boolean; umbral_lux: number },
): DiaDli | null {
  const suma = { sensor: { mol: 0, min: 0 }, horario: { mol: 0, min: 0 } };
  let con_luz_s = 0;
  let carga_s = 0;
  for (const r of ratos) {
    // Sin saber qué luces había encendidas no hay ni horario ni factor.
    if (r.luces.length === 0) continue;
    const encendidas = r.luces.filter((l) => l.carga > 0);
    const segundos = r.minutosLuces * 60;
    con_luz_s += Math.max(0, ...r.luces.map((l) => l.fraccion)) * segundos;
    carga_s += encendidas.reduce((s, l) => s + l.carga, 0) * segundos;
    const deHorario = ppfdDeCarga(encendidas, lamparas);
    if (deHorario !== null) {
      suma.horario.mol += molDe(deHorario, segundos);
      suma.horario.min += r.minutosLuces;
    }
    if (r.lux === null) continue;
    // Todo apagado: a oscuras, cero; si se mide luz es la de fuera, y no se sabe cuánta es.
    const deSensor = encendidas.length > 0 ? ppfdDeLux(r.lux, encendidas, lamparas) : r.lux < umbral_lux ? 0 : null;
    if (deSensor !== null) {
      suma.sensor.mol += molDe(deSensor, r.minutosLux * 60);
      suma.sensor.min += r.minutosLux;
    }
  }
  // Un día a oscuras no necesita saber nada de las lámparas; pero sin nada declarado no hay DLI.
  const sirve = {
    sensor: suma.sensor.min > 0 && Object.values(lamparas).some((l) => factorDe(l) !== null),
    horario: suma.horario.min > 0 && Object.values(lamparas).some((l) => l.ppfd_100 !== null),
  };
  const entero = (o: OrigenDli) => sirve[o] && esperados_min - suma[o].min <= HUECO_TOLERADO_MIN;
  const origen: OrigenDli | null = entero("sensor") ? "sensor" : entero("horario") ? "horario" : sirve.sensor ? "sensor" : sirve.horario ? "horario" : null;
  if (origen === null) return null;
  return { dia, mol: suma[origen].mol, origen, incompleto: !entero(origen), enCurso, con_luz_s, carga_s };
}

/** El DLI con los decimales que se enseñan: con un ±20 %, más no dicen nada, y así se compara. */
export const redondoDli = (mol: number): number => Number(mol.toFixed(DECIMALES_DLI));
export const textoDli = (mol: number): string => redondoDli(mol).toLocaleString("es-ES", { maximumFractionDigits: DECIMALES_DLI });
export const textoRangoDli = (r: Rango): string => (r.min === r.max ? textoDli(r.min) : `${textoDli(r.min)}-${textoDli(r.max)}`);

export const TEXTO_ORIGEN: Record<OrigenDli, string> = {
  sensor: "estimado con el sensor de luz",
  horario: "estimado con el horario y el brillo, sin medir",
};

// ------------------------------------------------------------ frente a lo que pide la especie

export type LadoDli = "min" | "max" | "dentro";

/**
 * Dónde queda un día frente al rango; `null` si no se sabe: hoy, o un día con huecos, que solo puede
 * haber recibido más de lo que se ha contado.
 */
export function ladoDelDia(d: DiaDli | null, rango: Rango): LadoDli | null {
  if (!d || d.enCurso) return null;
  const mol = redondoDli(d.mol);
  if (mol > rango.max) return "max";
  if (d.incompleto) return null;
  return mol < rango.min ? "min" : "dentro";
}

/** Días seguidos fuera del rango para avisar. */
export const DIAS_FUERA_AVISO = 3;

/**
 * Si los últimos `n` días cerrados están todos fuera del rango. `dias`, del más antiguo al último,
 * uno por día (`null`, sin dato). `sin_saber`: el último está fuera pero los de antes no llegan, o
 * no se sabe del último; no basta para avisar ni para dar por resuelto un aviso anterior.
 */
export function rachaFuera(dias: readonly (DiaDli | null)[], rango: Rango, n: number = DIAS_FUERA_AVISO): "fuera" | "dentro" | "sin_saber" {
  const lados = dias.slice(-n).map((d) => ladoDelDia(d, rango));
  if (lados.at(-1) === "dentro") return "dentro";
  return lados.length === n && lados.every((l) => l === "min" || l === "max") ? "fuera" : "sin_saber";
}

// ------------------------------------------------------------ la ayuda del horario

/** Una luz con lo que tiene programado. */
export interface LuzProgramada {
  id: string;
  /** Su horario (`luzDeSalida`). */
  programa: FuncionesEstacion["luz"];
  /** ¿Se regula por PWM? Sin saberlo, se supone que sí si tiene brillo. */
  regulada?: boolean;
}

const brilloDe = (l: LuzProgramada): number => (l.regulada === false ? 100 : (l.programa.brillo_pct ?? 100));

/**
 * El PPFD que dan ahora las luces programadas, a su brillo: del último día entero que midió el
 * sensor o, sin él, del PPFD al 100 % de cada una. `null` si no se sabe.
 */
export function ppfdProgramado(luces: readonly LuzProgramada[], lamparas: Lamparas, dias: readonly (DiaDli | null)[]): number | null {
  const encienden = luces.filter((l) => !l.programa.apagada);
  if (encienden.length === 0) return null;
  const cargas = encienden.map((l) => ({ id: l.id, carga: brilloDe(l) / 100 }));
  const ultimo = dias.findLast((d) => d !== null && !d.incompleto && !d.enCurso && d.carga_s > 0 && d.mol > 0);
  if (ultimo?.origen === "sensor") return ((ultimo.mol * 1e6) / ultimo.carga_s) * cargas.reduce((s, c) => s + c.carga, 0);
  const ppfd = ppfdDeCarga(cargas, lamparas);
  return ppfd !== null && ppfd > 0 ? ppfd : null;
}

const HORAS_MAXIMAS = LUZ_TRAMO_MAXIMO_MIN / 60;
const CUARTO = 0.25;
const EPS = 1e-6;
const horas = (h: number): string => duracion(Math.round(h * 3600));

/**
 * «Con esta luz al 60 % harían falta 14 h para llegar a 12 mol·m⁻²·día⁻¹»: cuántas horas de luz
 * dan lo que pide la fase con el PPFD de ahora, sin pasar de las 20 h que admite la caja. `lado`:
 * cómo quedó el último día entero. `null` si no se sabe lo que da la luz.
 */
export function ayudaDelHorario({
  rango,
  horas_luz,
  luces,
  lamparas,
  dias,
  lado,
}: {
  rango: Rango;
  /** Las horas de luz que pide la fase, si lo dice. */
  horas_luz?: Rango | null;
  luces: readonly LuzProgramada[];
  lamparas: Lamparas;
  dias: readonly (DiaDli | null)[];
  lado: LadoDli | null;
}): string | null {
  const ppfd = ppfdProgramado(luces, lamparas, dias);
  if (ppfd === null) return null;
  const encienden = luces.filter((l) => !l.programa.apagada);
  const brillos = [...new Set(encienden.map(brilloDe))];
  const quien = `Con ${encienden.length === 1 ? "esta luz" : "estas luces"}${brillos.length === 1 ? ` al ${brillos[0]} %` : " a su brillo de ahora"}`;
  // Al amanecer y al anochecer dan la mitad de media: la rampa entera se suma a las horas.
  const rampa_h = Math.max(...encienden.map((l) => (l.regulada === false ? 0 : (l.programa.rampa_min ?? 0)))) / 60;
  const minimas = Math.ceil((horasPara(rango.min, ppfd) + rampa_h) / CUARTO - EPS) * CUARTO;
  const maximas = Math.floor((horasPara(rango.max, ppfd) + rampa_h) / CUARTO + EPS) * CUARTO;
  const hasta = (mol: number) => `${textoDli(mol)} ${UNIDAD}`;

  let frase: string;
  let propuestas: number | null = null;
  if (minimas > HORAS_MAXIMAS) {
    const tope = molDe(ppfd, (HORAS_MAXIMAS - rampa_h) * 3600);
    const subir = brillos.some((b) => b < 100) ? "subir el brillo o acercar la luz" : "acercar la luz o poner una más potente";
    frase = `${quien} no se llega a ${hasta(rango.min)} ni con las ${HORAS_MAXIMAS} h al día que admite la caja: se quedaría en ${textoDli(tope)}. Haría falta ${subir}.`;
  } else if (lado === "max" || (lado !== "min" && minimas <= 0)) {
    frase =
      maximas >= CUARTO
        ? `${quien} bastan ${horas(Math.min(maximas, HORAS_MAXIMAS))} al día para no pasar de ${hasta(rango.max)}.`
        : `${quien} se pasa de ${hasta(rango.max)} en menos de un cuarto de hora: baja el brillo o aleja la luz.`;
    propuestas = maximas;
  } else if (lado === "dentro" && rango.max > rango.min && maximas > minimas) {
    frase = `${quien}, de ${horas(minimas)} a ${horas(Math.min(maximas, HORAS_MAXIMAS))} al día dan entre ${textoDli(rango.min)} y ${hasta(rango.max)}.`;
  } else {
    frase = `${quien} harían falta ${horas(minimas)} para llegar a ${hasta(rango.min)}.`;
    propuestas = minimas;
  }
  const puestas = [...new Set(encienden.map((l) => duracionLuzMin(l.programa)))];
  if (puestas.length === 1) frase += ` Ahora está${encienden.length === 1 ? "" : "n"} ${duracion(puestas[0] * 60)} al día.`;
  if (propuestas !== null && horas_luz) {
    if (propuestas > horas_luz.max) frase += ` Son más de las ${textoDli(horas_luz.max)} h de luz que pide la fase: mejor subir la intensidad que las horas.`;
    else if (propuestas < horas_luz.min) frase += ` Son menos de las ${textoDli(horas_luz.min)} h de luz que pide la fase: mejor bajar la intensidad que las horas.`;
  }
  return frase;
}
