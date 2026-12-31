// Los límites de una especie en cada fase: lo que prefiere (rango ideal) y lo que la daña (límite
// crítico), que no son lo mismo que lo que la caja intenta (la consigna del perfil). Por fase y por
// magnitud: temperatura (con un ideal de noche aparte), humedad, VPD y CO₂; cada una con su ideal,
// su crítico mínimo y máximo y los minutos que aguanta fuera del crítico. Y, solo con su rango ideal,
// la luz diaria (DLI, src/lib/dli.ts) y las horas de luz. Todo opcional: lo que no
// se sabe se deja vacío (docs/especies-delicadas.md, «Cómo leer las cifras»).
//
// Aparte va el agua (`MAGNITUDES_AGUA`: pH y conductividad), con su ideal, su crítico y su aguante
// como las demás, pero que no es clima: lo mide una sonda en el depósito, no en la maceta, la caja
// no lo corrige y ningún perfil lo regula. Por eso no entra en `MAGNITUDES_LIMITE` (lo que miran el
// encaje, los compañeros de caja, las horas fuera de rango y el aviso del perfil) y su aviso es otro
// (`agua_critica`, src/lib/alertas.ts).
//
// La temperatura y la humedad ideales son las de siempre de la ficha (`FaseEspecie.temperatura` y
// `.humedad`); aquí está lo que se añade, cómo se guarda (una columna por cifra en `especie_fases`,
// con el mismo nombre que su campo del formulario), cómo se escribe para leerlo y el aviso de un
// perfil cuya consigna ± banda se sale del crítico. Las magnitudes, con su nombre, su unidad y lo
// que pueden valer, salen del registro (src/lib/magnitudes.ts).
//
// Solo datos y funciones puras: vale en el servidor y en el navegador. Nada de esto cambia lo que
// hace una caja; pasar del crítico en un cultivo en curso avisa (src/lib/limites-caja.ts).

import { regula } from "./api-estacion/consignas";
import type { ConsignasPerfil } from "./consignas-formulario";
import { RANGOS_ESPECIE, type Especie, type FaseEspecie, type Rango } from "./especies";
import { REGISTRO_MAGNITUDES, definicion, sufijoUnidad, type ClaveMagnitud } from "./magnitudes";
import { vpd_kPa } from "./psicrometria";
import { deTramo, idDeExtra } from "./tramos";

/** Las magnitudes que llevan límites de especie, en el orden en que se enseñan. */
export const MAGNITUDES_LIMITE = ["temperatura", "humedad", "vpd", "co2"] as const satisfies readonly ClaveMagnitud[];
export type MagnitudLimite = (typeof MAGNITUDES_LIMITE)[number];

/** Las del agua del depósito: con ideal y crítico, pero fuera de todo lo que es clima. */
export const MAGNITUDES_AGUA = ["ph", "ec"] as const satisfies readonly ClaveMagnitud[];
export type MagnitudAgua = (typeof MAGNITUDES_AGUA)[number];

/** Todas las que pueden llevar un límite crítico: las de clima y, detrás, las del agua. */
export const MAGNITUDES_CRITICAS = [...MAGNITUDES_LIMITE, ...MAGNITUDES_AGUA] as const;
export type MagnitudCritica = (typeof MAGNITUDES_CRITICAS)[number];

export function esMagnitudAgua(m: string): m is MagnitudAgua {
  return (MAGNITUDES_AGUA as readonly string[]).includes(m);
}

/** Entre qué valores puede estar un límite de esa magnitud: lo que el registro da por plausible. */
export function topesDe(m: MagnitudCritica | "dli"): { min: number; max: number } {
  const { minimo, maximo } = REGISTRO_MAGNITUDES[m].plausible;
  return { min: minimo, max: maximo };
}

/** Lo que daña a la especie: por debajo de `min` o por encima de `max`. Lo que no se sabe, `null`. */
export interface Critico {
  min: number | null;
  max: number | null;
  /** Minutos que aguanta fuera del límite; `null`, no se sabe. */
  aguante_min: number | null;
}

/** Lo que una fase lleva además de sus días y de su temperatura y humedad ideales. */
export type LimitesFase = Pick<FaseEspecie, "temperatura_noche" | "vpd" | "co2" | "dli" | "horas_luz" | "ph" | "ec" | "criticos" | "fuente">;

/** Como mucho, 30 días: más allá no es un límite crítico. */
export const AGUANTE_MAXIMO_MIN = 30 * 24 * 60;
export const LONGITUD_FUENTE = 300;

/** El prefijo de las columnas de cada magnitud en `especie_fases` (`t_min`, `hr_crit_max`…). */
export const PREFIJO_LIMITE: Record<MagnitudCritica, string> = { temperatura: "t", humedad: "hr", vpd: "vpd", co2: "co2", ph: "ph", ec: "ec" };

/** Los rangos ideales que se añaden a los de siempre, con el prefijo de sus dos columnas. */
export const IDEALES_DE_LIMITES = [
  { campo: "temperatura_noche", columna: "t_noche", magnitud: "temperatura", nombre: "Temperatura de noche" },
  { campo: "vpd", columna: "vpd", magnitud: "vpd", nombre: "VPD" },
  { campo: "co2", columna: "co2", magnitud: "co2", nombre: "CO₂" },
  { campo: "dli", columna: "dli", magnitud: "dli", nombre: REGISTRO_MAGNITUDES.dli.corto },
  // Las horas de luz no son una magnitud de la caja: `magnitud` es `null` y sus topes van en `topesDeIdeal`.
  { campo: "horas_luz", columna: "horas_luz", magnitud: null, nombre: "Horas de luz" },
  // El agua del depósito (migración 77); la conductividad, en µS/cm.
  { campo: "ph", columna: "ph", magnitud: "ph", nombre: REGISTRO_MAGNITUDES.ph.titulo },
  { campo: "ec", columna: "ec", magnitud: "ec", nombre: "Conductividad del agua" },
] as const;
export type IdealDeLimites = (typeof IDEALES_DE_LIMITES)[number];

/** La unidad de un rango ideal y entre qué valores puede estar. */
export function topesDeIdeal(i: IdealDeLimites): { min: number; max: number; unidad: string } {
  if (i.magnitud === null) return { min: 0, max: 24, unidad: "h" };
  const { unidad } = REGISTRO_MAGNITUDES[i.magnitud];
  // La temperatura de noche, como la de día.
  if (i.magnitud === "temperatura") return { min: RANGOS_ESPECIE.temperatura.min, max: RANGOS_ESPECIE.temperatura.max, unidad };
  return { ...topesDe(i.magnitud), unidad };
}

const PARTES_CRITICO = [
  { parte: "min", sufijo: "crit_min" },
  { parte: "max", sufijo: "crit_max" },
  { parte: "aguante_min", sufijo: "aguante_min" },
] as const;

/** Las columnas numéricas de los límites, que son también los campos del formulario. */
export const COLUMNAS_LIMITES: readonly string[] = [
  ...IDEALES_DE_LIMITES.flatMap((i) => [`${i.columna}_min`, `${i.columna}_max`]),
  ...MAGNITUDES_CRITICAS.flatMap((m) => PARTES_CRITICO.map((p) => `${PREFIJO_LIMITE[m]}_${p.sufijo}`)),
];

export const columnaCritico = (m: MagnitudCritica, parte: keyof Critico): string =>
  `${PREFIJO_LIMITE[m]}_${PARTES_CRITICO.find((p) => p.parte === parte)!.sufijo}`;

/** Los límites de una fase como una cifra por columna; lo que no hay, `null`. */
export function limitesAColumnas(f: LimitesFase): Record<string, number | null> {
  const fila: Record<string, number | null> = {};
  for (const i of IDEALES_DE_LIMITES) {
    fila[`${i.columna}_min`] = f[i.campo]?.min ?? null;
    fila[`${i.columna}_max`] = f[i.campo]?.max ?? null;
  }
  for (const m of MAGNITUDES_CRITICAS) for (const p of PARTES_CRITICO) fila[columnaCritico(m, p.parte)] = f.criticos?.[m]?.[p.parte] ?? null;
  return fila;
}

/**
 * Al revés: de una cifra por columna (lo que no sea un número, nada) a los límites de la fase, sin
 * las claves de lo que no hay. Un ideal con un solo extremo vale por los dos.
 */
export function limitesDeColumnas(fila: Record<string, unknown>, fuente: unknown = ""): LimitesFase {
  const n = (columna: string): number | null => (typeof fila[columna] === "number" ? (fila[columna] as number) : null);
  const limites: LimitesFase = {};
  for (const i of IDEALES_DE_LIMITES) {
    const [min, max] = [n(`${i.columna}_min`), n(`${i.columna}_max`)];
    if (min !== null || max !== null) limites[i.campo] = { min: (min ?? max)!, max: (max ?? min)! };
  }
  const criticos: Partial<Record<MagnitudCritica, Critico>> = {};
  for (const m of MAGNITUDES_CRITICAS) {
    const c: Critico = { min: n(columnaCritico(m, "min")), max: n(columnaCritico(m, "max")), aguante_min: n(columnaCritico(m, "aguante_min")) };
    if (c.min !== null || c.max !== null || c.aguante_min !== null) criticos[m] = c;
  }
  if (Object.keys(criticos).length > 0) limites.criticos = criticos;
  if (typeof fuente === "string" && fuente.trim() !== "") limites.fuente = fuente.trim();
  return limites;
}

/** `true` si la fase dice algo más que sus días y su temperatura y humedad ideales. */
export function tieneLimites(f: LimitesFase): boolean {
  return Object.keys(limitesDeColumnas(limitesAColumnas(f), f.fuente)).length > 0;
}

/** Los rangos ideales de una magnitud en una fase: el de día y, en la temperatura, el de noche. */
export function idealesDe(f: FaseEspecie, m: MagnitudCritica): { rango: Rango; tramo: "dia" | "noche" | null }[] {
  if (m === "temperatura") {
    const noche = f.temperatura_noche ?? null;
    return [
      ...(f.temperatura ? [{ rango: f.temperatura, tramo: noche ? ("dia" as const) : null }] : []),
      ...(noche ? [{ rango: noche, tramo: "noche" as const }] : []),
    ];
  }
  const rango = f[m] ?? null;
  return rango ? [{ rango, tramo: null }] : [];
}

// ------------------------------------------------------------ para leerlo

const cifra = (v: number): string => String(Math.round(v * 1000) / 1000).replace(".", ",");
const intervalo = (r: Rango): string => (r.min === r.max ? cifra(r.min) : `${cifra(r.min)}-${cifra(r.max)}`);

/** «45 min», «2 h», «1 h 30 min», «3 días», «1 día 12 h». */
export function textoAguante(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  if (minutos < 24 * 60) {
    const [h, m] = [Math.floor(minutos / 60), minutos % 60];
    return m === 0 ? `${h} h` : `${h} h ${m} min`;
  }
  const [d, h] = [Math.floor(minutos / 1440), Math.round((minutos % 1440) / 60)];
  const dias = d === 1 ? "1 día" : `${d} días`;
  return h === 0 ? dias : `${dias} ${h} h`;
}

/** «menos de 10 °C o más de 32 °C»; vacío si no dice ninguno de los dos. */
export function textoCritico(m: MagnitudCritica, c: Pick<Critico, "min" | "max">): string {
  const u = sufijoUnidad(definicion(m).unidad);
  return [c.min === null ? null : `menos de ${cifra(c.min)}${u}`, c.max === null ? null : `más de ${cifra(c.max)}${u}`].filter(Boolean).join(" o ");
}

/** Cómo se llama cada magnitud del agua en la ficha y en el formulario. */
export const NOMBRE_AGUA: Record<MagnitudAgua, string> = { ph: "pH del agua", ec: "Conductividad del agua" };

export interface FilaLimites {
  magnitud: MagnitudCritica | "dli" | "horas_luz";
  /** «Temperatura», «VPD», «pH del agua»… */
  nombre: string;
  /** «24-29 °C de día, 16-18 °C de noche»; vacío si no se sabe. */
  ideal: string;
  /** «menos de 10 °C»; vacío si no se sabe. */
  critico: string;
  /** «2 h»; vacío si no se sabe. */
  aguante: string;
}

/** Lo que la ficha enseña de una fase con límites: una fila por magnitud de la que se sabe algo. */
export function filasDeLimites(f: FaseEspecie): FilaLimites[] {
  if (!tieneLimites(f)) return [];
  const deLuz = IDEALES_DE_LIMITES.flatMap((i): FilaLimites[] => {
    const rango = i.campo === "dli" || i.campo === "horas_luz" ? f[i.campo] : null;
    return rango ? [{ magnitud: i.campo as "dli" | "horas_luz", nombre: i.nombre, ideal: `${intervalo(rango)}${sufijoUnidad(topesDeIdeal(i).unidad)}`, critico: "", aguante: "" }] : [];
  });
  const conCritico = MAGNITUDES_CRITICAS.flatMap((m): FilaLimites[] => {
    const { unidad } = definicion(m);
    const corto = esMagnitudAgua(m) ? NOMBRE_AGUA[m] : definicion(m).corto;
    const ideales = idealesDe(f, m);
    const c = f.criticos?.[m];
    if (ideales.length === 0 && !c) return [];
    return [
      {
        magnitud: m,
        nombre: corto,
        ideal: ideales.map((i) => `${intervalo(i.rango)}${sufijoUnidad(unidad)}${i.tramo ? ` de ${i.tramo === "dia" ? "día" : "noche"}` : ""}`).join(", "),
        critico: c ? textoCritico(m, c) : "",
        aguante: c?.aguante_min ? textoAguante(c.aguante_min) : "",
      },
    ];
  });
  // El agua, detrás de la luz: es lo último que se añadió y no es clima.
  return [...conCritico.filter((f) => !esMagnitudAgua(f.magnitud)), ...deLuz, ...conCritico.filter((f) => esMagnitudAgua(f.magnitud))];
}

/** `true` si la fase dice algo del agua: su ideal o su crítico de pH o de conductividad. */
export function pideAgua(f: FaseEspecie): boolean {
  return MAGNITUDES_AGUA.some((m) => Boolean(f[m]) || f.criticos?.[m]?.min != null || f.criticos?.[m]?.max != null);
}

// ------------------------------------------------------------ el perfil frente a la especie

export interface AvisoLimite {
  especie: string;
  fase: string;
  magnitud: MagnitudLimite;
  /** Frase entera, para la persona. */
  texto: string;
}

/** Hasta dónde deja llegar una consigna a cada magnitud: `objetivo ± banda`; `null`, no la regula. */
function alcanceDe(consignas: ConsignasPerfil): Record<MagnitudLimite, { min: number | null; max: number | null; como: string } | null> {
  const banda = (objetivo: number, b: number, m: MagnitudLimite) => ({
    min: objetivo - b,
    max: objetivo + b,
    como: `consigna ${cifra(objetivo)} ± ${cifra(b)}${sufijoUnidad(definicion(m).unidad)}`,
  });
  const t = regula(consignas, "temperatura") ? banda(consignas.temperatura.objetivo_c, consignas.temperatura.banda_c, "temperatura") : null;
  const hr = regula(consignas, "humedad") ? banda(consignas.humedad.objetivo_pct, consignas.humedad.banda_pct, "humedad") : null;
  // El VPD no tiene consigna: es el que sale de la temperatura y la humedad en los extremos de sus bandas.
  const vpd = t && hr ? { min: vpd_kPa(t.min, Math.min(100, hr.max)), max: vpd_kPa(t.max, Math.max(0, hr.min)), como: "con esa temperatura y esa humedad" } : null;
  // El CO₂ solo tiene un máximo: la caja lo deja subir hasta ahí antes de ventilar.
  const co2 = regula(consignas, "co2") ? { min: null, max: consignas.co2.maximo_ppm, como: "es el máximo al que ventila" } : null;
  return { temperatura: t, humedad: hr, vpd, co2 };
}

const CON_ARTICULO: Record<MagnitudLimite, string> = { temperatura: "la temperatura", humedad: "la humedad", vpd: "el VPD", co2: "el CO₂" };

const fuera = (a: number, b: number): boolean => Math.round((a - b) * 1000) > 0;

function avisosDeConsignas(consignas: ConsignasPerfil, f: FaseEspecie, especie: string, tramo: string): AvisoLimite[] {
  const alcance = alcanceDe(consignas);
  return MAGNITUDES_LIMITE.flatMap((m): AvisoLimite[] => {
    const [c, a] = [f.criticos?.[m], alcance[m]];
    if (!c || !a) return [];
    const { unidad, decimales } = definicion(m);
    const u = sufijoUnidad(unidad);
    const redondo = (v: number) => cifra(Number(v.toFixed(Math.max(decimales, 1))));
    const quien = `«${especie}», fase «${f.nombre}»`;
    const frase = (verbo: string, llega: number, limite: number, lado: string) =>
      `${quien}: ${CON_ARTICULO[m]}${tramo} puede ${verbo} ${redondo(llega)}${u} (${a.como}) y su límite crítico ${lado} es ${cifra(limite)}${u}.`;
    return [
      ...(c.min !== null && a.min !== null && fuera(c.min, a.min) ? [{ especie, fase: f.nombre, magnitud: m, texto: frase("bajar a", a.min, c.min, "mínimo") }] : []),
      ...(c.max !== null && a.max !== null && fuera(a.max, c.max) ? [{ especie, fase: f.nombre, magnitud: m, texto: frase("subir a", a.max, c.max, "máximo") }] : []),
    ];
  });
}

/** La noche de un perfil, en lo que cuenta para los límites: sus consignas y las de sus tramos de más. */
type NocheConLimites = { activa: boolean; consignas: ConsignasPerfil; tramos?: readonly { desde_min: number; consignas: ConsignasPerfil }[] };

/**
 * Lo que un perfil deja fuera del límite crítico de una fase, de día y, si tiene noche, de noche y
 * en cada tramo de más («del tramo de las 12:00»). `especie`, a quién se nombra.
 */
export function avisosDePerfilEnFase(
  perfil: { consignas: ConsignasPerfil; noche?: NocheConLimites | null },
  fase: FaseEspecie,
  especie: string,
): AvisoLimite[] {
  const noche = perfil.noche?.activa ? perfil.noche : null;
  return [
    ...avisosDeConsignas(perfil.consignas, fase, especie, noche ? " de día" : ""),
    ...(noche ? avisosDeConsignas(noche.consignas, fase, especie, " de noche") : []),
    ...(noche?.tramos ?? []).flatMap((t) => avisosDeConsignas(t.consignas, fase, especie, ` ${deTramo(idDeExtra(t.desde_min))}`)),
  ];
}

/**
 * Lo que hay que decirle a quien edita un perfil: las fases de las especies que lo sugieren cuyo
 * límite crítico queda dentro de lo que la consigna ± banda deja pasar, de día y, si el perfil
 * tiene noche, de noche y en sus tramos de más. Avisa; no impide guardar.
 */
export function avisosDePerfil(
  perfil: { id: string; consignas: ConsignasPerfil; noche?: NocheConLimites | null },
  catalogo: readonly Pick<Especie, "nombre" | "fases">[],
): AvisoLimite[] {
  return catalogo.flatMap((e) => e.fases.filter((f) => f.perfil === perfil.id && f.criticos).flatMap((f) => avisosDePerfilEnFase(perfil, f, e.nombre)));
}
