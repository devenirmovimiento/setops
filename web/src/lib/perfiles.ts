// Perfiles de cultivo: juegos de consignas (humedad, CO₂, temperatura y renovación) que
// rellenan el formulario de una estación. Los predefinidos están aquí; los propios se
// guardan en la tabla `perfiles` del SQLite. Un perfil no toca los tiempos máximos: son
// salvaguardas de cada caja, no del cultivo. Tampoco la ráfaga y el reposo de la niebla
// (`humedad.rafaga_s` y `humedad.reposo_s`): dependen de cómo reparte la niebla cada caja
// y de dónde está su sensor, y no todos los firmwares los tienen.
// Puede llevar un horario de luz (src/lib/horario-luz.ts); sin él, no toca la luz de la caja.
// Y el brillo de la luz común (src/lib/brillo-luz.ts); sin él, no toca el que tenga la caja.
// Y el brillo de cada tipo de luz (src/lib/luces-perfil.ts), en las cajas con luces de varios colores.
// Y el umbral de humedad del suelo con el que riega (src/lib/umbral-riego.ts); sin él, no toca el riego.
// Y la franja deseada de pH y de conductividad del agua (src/lib/franja-agua.ts), que solo avisa.

import type { DatabaseSync } from "node:sqlite";
import { CONSIGNAS_DE_FABRICA, LAZOS, RANGOS, combinarYValidar, regula, sinLazos, sinMinimoCo2, sinRafagas } from "./api-estacion/consignas";
import type { DetalleError } from "./api-estacion/tipos";
import { validarBrilloLuz } from "./brillo-luz";
import { GRUPOS_PERFIL, type ConsignasPerfil } from "./consignas-formulario";
import { db as dbCompartida } from "./db";
import { validarHorarioLuz, type HorarioLuz } from "./horario-luz";
import { validarLucesPerfil, type LucesPerfil } from "./luces-perfil";
import { validarFranjaAgua, type FranjaAgua } from "./franja-agua";
import { validarUmbralRiego } from "./umbral-riego";
import { LONGITUD_MAXIMA_DESCRIPCION, LONGITUD_MAXIMA_NOMBRE } from "./perfiles-limites";
import { MAX_TRAMOS_EXTRA, validarHorasTramos } from "./tramos";

export interface Perfil {
  /** `predefinido:<clave>` o `propio:<id>`. */
  id: string;
  nombre: string;
  /** En un propio, la que le puso la persona; vacía si no le puso ninguna. */
  descripcion: string;
  propio: boolean;
  consignas: ConsignasPerfil;
  /**
   * Variante de noche (src/lib/ciclo.ts), o `null` si el perfil no la trae. Con `activa`
   * en falso el perfil se comporta como uno sin variante: los valores solo se guardan.
   */
  noche: VarianteNoche | null;
  /** Horario de luz que se pone en la caja con las consignas (src/lib/luz-caja.ts); `null`: no la toca. */
  luz: HorarioLuz | null;
  /** El brillo de la luz común, en % (src/lib/brillo-luz.ts); `null` o sin decir, no lo toca. */
  luz_brillo_pct?: number | null;
  /** El brillo de cada tipo de luz (src/lib/luces-perfil.ts); `null` o sin decir, no las distingue. */
  luces?: LucesPerfil | null;
  /** Humedad del suelo por debajo de la que riega la caja (src/lib/riego-caja.ts); `null` o sin él: no toca el riego. */
  riego_umbral_pct?: number | null;
  /** Franja deseada de pH y EC del agua en esa fase (src/lib/franja-agua.ts): solo avisa. `null` o sin él, sin ella. */
  agua?: FranjaAgua | null;
}

/**
 * Consignas de noche de un perfil y las horas, en minutos desde la medianoche de
 * `SETOPS_TZ`, en que empiezan el día y la noche. Las aplica el planificador de la web
 * (src/lib/ciclo.ts) en la caja cuyo cultivo manda; con la web parada, la caja se queda
 * con las últimas que recibió.
 */
export interface VarianteNoche {
  activa: boolean;
  dia_desde_min: number;
  noche_desde_min: number;
  consignas: ConsignasPerfil;
  /**
   * Tramos de más del día (src/lib/tramos.ts), ordenados por su hora: además del día y la noche,
   * hasta 4, cada uno con sus consignas. Sin decir o vacío, el ciclo es el de día y noche de
   * siempre. Solo los aplica una caja con la capacidad `tramos`; las demás siguen el día y la noche.
   */
  tramos?: TramoPerfil[];
}

/** Un tramo de más de un perfil: desde qué hora rige (minutos desde la medianoche de `SETOPS_TZ`) y con qué consignas. */
export interface TramoPerfil {
  desde_min: number;
  consignas: ConsignasPerfil;
}

/** Horas por defecto de una variante de noche: de 8:00 a 20:00 es de día. */
export const DIA_DESDE_POR_DEFECTO_MIN = 8 * 60;
export const NOCHE_DESDE_POR_DEFECTO_MIN = 20 * 60;

/**
 * Noche prudente de un perfil predefinido: unos grados menos (sin bajar
 * del mínimo de la API) y lo demás igual. Va desactivada: se activa guardando el perfil
 * como propio con la casilla marcada.
 */
function nochePrudente(
  consignas: ConsignasPerfil,
  bajada_c: number,
  dia_desde_min = DIA_DESDE_POR_DEFECTO_MIN,
  noche_desde_min = NOCHE_DESDE_POR_DEFECTO_MIN,
): VarianteNoche {
  const noche = structuredClone(consignas);
  noche.temperatura.objetivo_c = Math.max(RANGOS.temperatura.objetivo_c.min, consignas.temperatura.objetivo_c - bajada_c);
  return {
    activa: false,
    dia_desde_min,
    noche_desde_min,
    consignas: noche,
  };
}

const minutos = (hora: number) => (hora % 24) * 60;

const reparto = ([azul, roja, calida, fria]: readonly [number, number, number, number], tramo: LucesPerfil["tramo"] = null): LucesPerfil => ({
  azul,
  roja,
  calida,
  fria,
  tramo,
});

/**
 * Un perfil de plantas, brotes o propagación, con su horario de luz. Solo regulan la humedad los
 * que la piden alta (los esquejes con cúpula): en los demás no se nebuliza, porque mojar la hoja
 * trae hongos, y si acaso se ventila al pasar de un máximo. Ninguno limita el CO₂, que las
 * plantas gastan. Así valen en una caja sin atomizadores ni sensor de CO₂. Los objetivos de los
 * lazos apagados son orientativos: se ven al encenderlos en una copia.
 */
function vegetal(p: {
  clave: string;
  nombre: string;
  descripcion: string;
  humedad: { objetivo: number; banda?: number; regular?: true; maxima?: number };
  temperatura: { objetivo: number; maxima: number };
  renovacion: { cada_min: number; duracion_s: number };
  /** Horas de encender y apagar, o siempre apagada. */
  luz: [number, number] | "apagada";
  /** Brillo de cada tipo de luz, en %: azul, roja, blanca cálida y blanca fría. */
  luces?: [number, number, number, number];
  /** Grados menos con la luz apagada, en la noche propuesta (desactivada). */
  bajada_c?: number;
  /** Franja de pH y de EC (µS/cm) en cultivo en agua. */
  agua?: { ph: [number, number]; ec: [number, number] };
}): Perfil {
  const { humedad: h, temperatura: t } = p;
  const consignas: ConsignasPerfil = {
    humedad: {
      objetivo_pct: h.objetivo,
      banda_pct: h.banda ?? 5,
      ...(h.maxima === undefined ? {} : { maxima_pct: h.maxima }),
      ...(h.regular ? {} : { regular: false }),
    },
    co2: { maximo_ppm: 1500, regular: false },
    temperatura: { objetivo_c: t.objetivo, banda_c: 1.5, maxima_c: t.maxima },
    renovacion: { periodo_s: p.renovacion.cada_min * 60, duracion_s: p.renovacion.duracion_s },
  };
  const luz: HorarioLuz = p.luz === "apagada" ? "apagada" : { encender_min: minutos(p.luz[0]), apagar_min: minutos(p.luz[1]) };
  const noche = p.bajada_c !== undefined && luz !== "apagada" ? nochePrudente(consignas, p.bajada_c, luz.encender_min, luz.apagar_min) : null;
  const franja = ([minimo, maximo]: [number, number]) => ({ minimo, maximo });
  const agua: FranjaAgua | null = p.agua ? { ph: franja(p.agua.ph), ec: franja(p.agua.ec) } : null;
  return { id: `predefinido:${p.clave}`, nombre: p.nombre, descripcion: p.descripcion, propio: false, consignas, noche, luz, luces: p.luces ? reparto(p.luces) : null, agua };
}

/** Los de fábrica como los guarda un perfil: sin `regular`, que solo se dice si es `false`. */
const DE_FABRICA = sinLazos(CONSIGNAS_DE_FABRICA);

/**
 * Valores de partida de la bibliografía de cultivo en sustrato (Stamets, *Growing Gourmet
 * and Medicinal Mushrooms*, y guías de productores). Son un punto de partida: cada cepa y
 * cada caja piden ajustes, y los propios sirven para guardar esos ajustes.
 */
const SETAS_SIN_NOCHE: (Omit<Perfil, "noche" | "luz"> & { noche?: null })[] = [
  {
    id: "predefinido:incubacion",
    nombre: "Incubación (colonización)",
    descripcion:
      "Micelio colonizando el sustrato: calor suave, el CO₂ alto no molesta y se renueva poco. Sin calentador, la temperatura la marca la habitación.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 80, banda_pct: 5 },
      co2: { maximo_ppm: 5000 },
      temperatura: { objetivo_c: 24, banda_c: 1.5 },
      renovacion: { periodo_s: 3600, duracion_s: 30 },
    },
    // La colonización no pide noche: sin variante.
    noche: null,
  },
  {
    id: "predefinido:girgola",
    nombre: "Fructificación de gírgola (Pleurotus)",
    descripcion:
      "Los valores de fábrica de la estación. Mucho aire fresco: con CO₂ alto salen pies largos y sombreros pequeños.",
    propio: false,
    consignas: {
      humedad: {
        objetivo_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct,
        banda_pct: CONSIGNAS_DE_FABRICA.humedad.banda_pct,
      },
      co2: structuredClone(DE_FABRICA.co2),
      temperatura: structuredClone(DE_FABRICA.temperatura),
      renovacion: structuredClone(DE_FABRICA.renovacion),
    },
  },
  {
    id: "predefinido:shiitake",
    nombre: "Fructificación de shiitake (Lentinula)",
    descripcion: "Algo menos de humedad y más fresco que la gírgola; tolera más CO₂.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 87, banda_pct: 4 },
      co2: { maximo_ppm: 1000 },
      temperatura: { objetivo_c: 18, banda_c: 2 },
      renovacion: { periodo_s: 1200, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:melena",
    nombre: "Fructificación de melena de león (Hericium)",
    descripcion:
      "Muy húmedo y con poco CO₂: si el aire se carga, las espinas salen cortas o en forma de coral.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 92, banda_pct: 3 },
      co2: { maximo_ppm: 700 },
      temperatura: { objetivo_c: 19, banda_c: 1.5 },
      renovacion: { periodo_s: 600, duracion_s: 60 },
    },
  },
  // Los que siguen salen del catálogo de especies (src/lib/especies.ts), que explica de
  // dónde viene cada valor. Las cajas calientan pero no enfrían: la temperatura objetivo
  // solo se cumple si la habitación está por debajo.
  {
    id: "predefinido:girgola-verano",
    nombre: "Fructificación de gírgola de verano (P. pulmonarius)",
    descripcion: "Como la gírgola, pero más templado: fructifica bien entre 18 y 27 °C. Mucho aire fresco.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 900 },
      temperatura: { objetivo_c: 22, banda_c: 1.5 },
      renovacion: { periodo_s: 900, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:cardo",
    nombre: "Fructificación de seta de cardo (P. eryngii)",
    descripcion:
      "Fresco y algo menos húmedo que otras gírgolas; tolera más CO₂, que alarga el pie carnoso por el que se cultiva.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 88, banda_pct: 4 },
      co2: { maximo_ppm: 1500 },
      temperatura: { objetivo_c: 16, banda_c: 1.5 },
      renovacion: { periodo_s: 1200, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:girgola-rosa",
    nombre: "Fructificación de gírgola rosa (P. djamor)",
    descripcion: "Tropical: calor (de 20 a 30 °C), mucha humedad y aire fresco. El frío la daña.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 900 },
      temperatura: { objetivo_c: 25, banda_c: 2 },
      renovacion: { periodo_s: 900, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:girgola-amarilla",
    nombre: "Fructificación de gírgola amarilla (P. citrinopileatus)",
    descripcion: "Templada a cálida (de 21 a 29 °C), mucha humedad y aire fresco.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 900 },
      temperatura: { objetivo_c: 24, banda_c: 2 },
      renovacion: { periodo_s: 900, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:reishi",
    nombre: "Fructificación de reishi (Ganoderma)",
    descripcion:
      "Cálido y muy húmedo. Con CO₂ bajo forma el sombrero en abanico; con CO₂ alto, cuernos (antlers) sin sombrero.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 92, banda_pct: 3 },
      co2: { maximo_ppm: 1500 },
      temperatura: { objetivo_c: 25, banda_c: 2 },
      renovacion: { periodo_s: 1800, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:chopo",
    nombre: "Fructificación de seta de chopo (Cyclocybe aegerita)",
    descripcion: "Fresco (de 13 a 18 °C) y húmedo; con CO₂ alto los pies se alargan.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 1000 },
      temperatura: { objetivo_c: 16, banda_c: 1.5 },
      renovacion: { periodo_s: 1200, duracion_s: 60 },
    },
  },
];

/**
 * Bajada de temperatura de la noche propuesta de cada predefinido de fructificación: tres
 * grados, y dos en los de clima cálido, a los que el frío daña o frena.
 */
const BAJADA_NOCHE_C: Record<string, number> = {
  "predefinido:girgola-rosa": 2,
  "predefinido:girgola-amarilla": 2,
  "predefinido:reishi": 2,
};

/**
 * Brillo de las luces azul y blanca fría en cada perfil de setas (12 h al día). El azul es lo que
 * les sirve: en la gírgola agranda el sombrero y da más cosecha que el rojo o la oscuridad (WANG-S,
 * PD-S), y en el shiitake dispara la costra parda y los primordios y sube la cosecha (SHI-S). El rojo
 * no ayuda o las frena, así que va apagado, y con él la blanca cálida. Los porcentajes son criterio
 * nuestro: poca luz, algo más para la rosa y la amarilla, que pierden color sin ella, y menos para la
 * melena, que amarillea con mucha. La incubación, a oscuras.
 */
const LUCES_SETAS: Record<string, [azul: number, fria: number]> = {
  "predefinido:incubacion": [0, 0],
  "predefinido:girgola": [30, 40],
  "predefinido:girgola-verano": [30, 40],
  "predefinido:cardo": [30, 40],
  "predefinido:chopo": [30, 40],
  "predefinido:reishi": [30, 40],
  "predefinido:shiitake": [40, 50],
  "predefinido:girgola-rosa": [40, 60],
  "predefinido:girgola-amarilla": [40, 60],
  "predefinido:melena": [15, 25],
};

/**
 * Los de setas, y los de fructificación con su noche prudente desactivada. No tocan el horario de la
 * luz de la caja; solo reparten el brillo de las luces de colores, si las lleva.
 */
export const PERFILES_SETAS: Perfil[] = SETAS_SIN_NOCHE.map((p) => ({
  ...p,
  noche: p.noche === null ? null : nochePrudente(p.consignas, BAJADA_NOCHE_C[p.id] ?? 3),
  luz: null,
  luces: reparto([LUCES_SETAS[p.id][0], 0, 0, LUCES_SETAS[p.id][1]], { encender_min: minutos(8), apagar_min: minutos(20) }),
}));

/**
 * Los de brotes, plantas y propagación. Cada comentario dice de dónde sale cada valor, con la
 * clave de su fuente (la lista, con sus enlaces, en `web/README.md`, «Fuentes de los valores
 * de plantas»); «sin fuente», que es un criterio nuestro. Las cajas calientan pero no enfrían:
 * por encima de `maxima_c` solo ventilan.
 *
 * `luces` reparte el brillo entre las luces azul, roja, blanca cálida y blanca fría de una caja que
 * las lleve. Los porcentajes son criterio nuestro (dependen de la potencia de cada luz); el sentido
 * sale de las fuentes: el azul acorta tallos y hojas y da plantas compactas, a costa de peso
 * (MSU-L), así que va alto en brotes, plantel y vegetativo; el rojo es el que más crece por vatio, y
 * manda en hojas y en flor, pero nunca solo: sin azul el pimiento crece menos (BSS-P), y con
 * demasiado azul cuaja menos fruto (WUR-P). Para enraizar, luz suave (MSU-E): las cuatro bajas.
 */
export const PERFILES_VEGETALES: Perfil[] = [
  // T: 23,3 °C al germinar (USU-M); 21-24 (UMD-M), 18-24 (AB-M). A oscuras y con peso: USU-M.
  // La humedad la guarda la propia bandeja tapada. Máximo de humedad y aire: sin fuente.
  vegetal({
    clave: "brotes-oscuridad",
    nombre: "Brotes a oscuras (germinación)",
    descripcion:
      "La semilla germina tapada y con peso encima, sin luz y con calor suave. No nebuliza: la humedad la guarda la bandeja tapada.",
    humedad: { objetivo: 70, maxima: 90 },
    temperatura: { objetivo: 22, maxima: 27 },
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: "apagada",
  }),
  // T: 22 °C con luz y 20 sin ella (USU-M); 18-24 (AB-M), 16-21 (VT-M). HR: 40-60 % (AB-M),
  // 50-70 % (VT-M). Luz: 16 h (UMD-M), 12-18 (AB-M), 18 (USU-M).
  vegetal({
    clave: "brotes-luz",
    nombre: "Brotes con luz",
    descripcion: "De destaparlos a la siega: 16 h de luz y aire en movimiento. No nebuliza y ventila si pasa del 70 % de humedad, por el moho.",
    humedad: { objetivo: 55, maxima: 70 },
    temperatura: { objetivo: 21, maxima: 26 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 22],
    luces: [60, 40, 40, 80],
    bajada_c: 2,
  }),
  // T: 20 °C la lechuga (UKY-L), 18-21 el cilantro (JS-C). La lechuga pide algo de luz para
  // germinar y más del 88 % de humedad, bajo una cúpula que se quita al asomar (UKY-L).
  // Luz: 12-16 h (CU-S), para lo que ya ha nacido.
  vegetal({
    clave: "germinacion-templada",
    nombre: "Germinación templada (lechuga, cilantro, plantel)",
    descripcion: "Unos 20 °C y luz para lo que va naciendo. No nebuliza: la humedad la guarda una cúpula o un plástico, que se quita al asomar.",
    humedad: { objetivo: 80 },
    temperatura: { objetivo: 20, maxima: 25 },
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: [6, 22],
    luces: [40, 20, 30, 60],
  }),
  // T: pimiento 25-26 °C (AB-P) y 21-27 (NMSU-I); la albahaca germina a 21 (SK-A) y crece mejor
  // con calor (GG-A). HR del pimiento 75-80 % (AB-P), con cúpula. Luz: 12-16 h (CU-S).
  vegetal({
    clave: "germinacion-calida",
    nombre: "Germinación cálida (albahaca, guindilla)",
    descripcion: "Unos 24 °C y luz para lo que va naciendo. No nebuliza: la humedad la guarda una cúpula o un plástico, que se quita al asomar.",
    humedad: { objetivo: 75 },
    temperatura: { objetivo: 24, maxima: 29 },
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: [6, 22],
    luces: [40, 20, 30, 60],
  }),
  // T: como mucho 24 °C de día y 18 de noche; aguanta 15 y 10 (UKY-L); 24 y 19 (RU-L).
  // HR 50-70 % (UKY-L, CU-L). Luz: 16 h (CU-L). Agua: pH 6-7 y EC 1,2-1,8 mS/cm (OSU-H).
  vegetal({
    clave: "lechuga",
    nombre: "Lechuga",
    descripcion: "Fresca y aireada: por encima de 24 °C se espiga y amarga, y con humedad alta se le queman los bordes. 16 h de luz.",
    humedad: { objetivo: 60, maxima: 70 },
    temperatura: { objetivo: 20, maxima: 24 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 22],
    luces: [60, 100, 60, 100],
    bajada_c: 3,
    agua: { ph: [6, 7], ec: [1200, 1800] },
  }),
  // T: crece más cuanto más calor, de 11 a 29 °C, y a 11 se daña (GG-A). HR: el mildiu no
  // esporula por debajo del 85 % y se ventila desde el 70 (RU-A). Luz: 12-16 h (ISU-H).
  // Agua: pH 5,5-6 y EC 1-1,6 mS/cm (OSU-H).
  vegetal({
    clave: "albahaca",
    nombre: "Albahaca",
    descripcion: "Calor y luz: el frío la ennegrece. Ventila si pasa del 75 % de humedad, por el mildiu. 16 h de luz.",
    humedad: { objetivo: 60, maxima: 75 },
    temperatura: { objetivo: 24, maxima: 29 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 22],
    luces: [60, 100, 80, 100],
    bajada_c: 2,
    agua: { ph: [5.5, 6], ec: [1000, 1600] },
  }),
  // T: aromáticas de interior, 18-21 °C de día y 13-16 de noche (PSU-H); el calor lo espiga
  // (OSU-C). Luz: 12-16 h (ISU-H, IL-H). HR: sin fuente propia, la de las otras hojas.
  vegetal({
    clave: "cilantro",
    nombre: "Cilantro",
    descripcion: "Fresco: con calor florece y deja de dar hoja. 14 h de luz.",
    humedad: { objetivo: 60, maxima: 75 },
    temperatura: { objetivo: 18, maxima: 23 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [7, 21],
    luces: [60, 70, 60, 90],
    bajada_c: 3,
  }),
  // T: 24 °C de día y 22 de noche tras nacer (AB-P); 18-29 y 16-21 (NMSU-H). HR: 65-70 % (AB-P).
  // Luz: 16-18 h el plantón (CL-S), 18 (AB-P). Agua: pH 5,5-6 y EC 0,8-1,8 mS/cm (OSU-H), sin
  // distinguir fases.
  vegetal({
    clave: "guindilla-vegetativo",
    nombre: "Guindilla, vegetativo",
    descripcion: "Hoja y tallo: unos 23 °C y 16 h de luz. Ventila si pasa del 75 % de humedad.",
    humedad: { objetivo: 65, maxima: 75 },
    temperatura: { objetivo: 23, maxima: 29 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 22],
    luces: [80, 60, 50, 100],
    bajada_c: 2,
    agua: { ph: [5.5, 6], ec: [800, 1800] },
  }),
  // T: cuaja mejor con 18-29 °C de día y 16-21 de noche; por debajo de 16 o por encima de 32 se
  // cae la flor (NMSU-H). Luz: al menos 10-12 h (HK-P), 14 al pasar a producción (AB-P): sin
  // consenso, 14. El máximo de humedad es criterio nuestro.
  vegetal({
    clave: "guindilla-floracion",
    nombre: "Guindilla, floración y fruto",
    descripcion:
      "Para que cuaje: unos 22 °C, nunca menos de 16 ni más de 32, y 14 h de luz. Ventila si pasa del 70 % de humedad.",
    humedad: { objetivo: 60, maxima: 70 },
    temperatura: { objetivo: 22, maxima: 29 },
    renovacion: { cada_min: 20, duracion_s: 60 },
    luz: [6, 20],
    luces: [40, 100, 100, 60],
    bajada_c: 3,
    agua: { ph: [5.5, 6], ec: [800, 1800] },
  }),
  // HR: 90-95 % (MSU-E), 90-100 (PU-E). T del aire 20-23 °C (MSU-E); el sustrato, 22-25.
  // Luz suave hasta que hay raíz (MSU-E, PU-E); las horas no las dicen: 14 es criterio nuestro.
  vegetal({
    clave: "esquejes-enraizado",
    nombre: "Esquejes, enraizado con cúpula",
    descripcion: "Sin raíz no reponen el agua que pierden: humedad muy alta, poco aire y luz suave, 14 h. En una caja sin atomizadores la guarda la cúpula.",
    humedad: { objetivo: 92, banda: 3, regular: true },
    temperatura: { objetivo: 22, maxima: 27 },
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: [7, 21],
    luces: [20, 50, 30, 30],
  }),
  // Con raíz se baja la humedad poco a poco y se da más aire y más luz (PU-E, MT-E). El 78 % es
  // un paso intermedio nuestro: las fuentes dicen que se baje, no hasta dónde.
  vegetal({
    clave: "esquejes-endurecer",
    nombre: "Esquejes, cúpula entreabierta",
    descripcion: "Ya con raíz: la humedad baja a un paso intermedio, con más aire y 16 h de luz.",
    humedad: { objetivo: 78, regular: true, maxima: 88 },
    temperatura: { objetivo: 21, maxima: 27 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 22],
    luces: [40, 60, 50, 60],
  }),
  // T: 22-24 °C al endurecer (PU-E), 20-23 de aire (MSU-E). HR: la de la habitación (MT-E).
  vegetal({
    clave: "esquejes-sin-cupula",
    nombre: "Esquejes, sin cúpula",
    descripcion: "Enraizados y al aire: deja de nebulizar y ventila si pasa del 70 % de humedad. 16 h de luz.",
    humedad: { objetivo: 60, maxima: 70 },
    temperatura: { objetivo: 21, maxima: 27 },
    renovacion: { cada_min: 20, duracion_s: 60 },
    luz: [6, 22],
    luces: [60, 70, 60, 80],
  }),
  // T: 18-21 °C de día y 13-16 de noche (UMD-S); noche de 16-18 y día unos 5 más (USU-S).
  // Luz: 12-16 h (CU-S), 14-16 (UMD-S), 16-18 (CL-S). HR: sin fuente, la de las hojas.
  vegetal({
    clave: "plantel",
    nombre: "Plantel, crecimiento",
    descripcion: "Plantones compactos: fresco y con 16 h de luz cerca. Con calor y poca luz se ahílan.",
    humedad: { objetivo: 60, maxima: 75 },
    temperatura: { objetivo: 19, maxima: 25 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 22],
    luces: [80, 40, 40, 100],
    bajada_c: 3,
  }),
  // Endurecer: más aire y más fresco, sin bajar de 7-10 °C los de clima cálido (USU-S). El
  // objetivo de 16 °C es prudente y vale para todos; las horas, las de antes.
  vegetal({
    clave: "plantel-endurecer",
    nombre: "Plantel, endurecimiento",
    descripcion: "Antes de salir fuera: más fresco y con mucho más aire. La caja no enfría: si la habitación está más caliente, sácalos unas horas al día.",
    humedad: { objetivo: 55, maxima: 70 },
    temperatura: { objetivo: 16, maxima: 21 },
    renovacion: { cada_min: 15, duracion_s: 60 },
    luz: [6, 22],
    luces: [80, 60, 60, 100],
  }),
];

/**
 * Lo que distingue a un perfil de especie delicada de los de `vegetal`: una noche de verdad (activa,
 * con su temperatura y su máximo, que es lo que pone en marcha el aparato de frío), la banda de
 * temperatura que haga falta y, si acaso, la humedad por VPD.
 */
function delicada(
  p: Parameters<typeof vegetal>[0] & {
    banda_c?: number;
    /** `false`: la caja solo da la luz y mide; la temperatura es la de la habitación. */
    regulaTemperatura?: false;
    /** VPD objetivo (kPa): la humedad se regula por VPD donde la caja sepa; donde no, por `humedad.objetivo`. */
    vpd?: number;
    /** La noche, que empieza al apagar la luz. Lo que no dice es como de día. */
    noche?: { objetivo: number; maxima: number; banda_c?: number; humedad?: number };
  },
): Perfil {
  const perfil = vegetal(p);
  const t = perfil.consignas.temperatura;
  if (p.banda_c !== undefined) t.banda_c = p.banda_c;
  if (p.regulaTemperatura === false) {
    // Sin cifra con fuente tampoco hay máximo que ventile.
    t.regular = false;
    delete t.maxima_c;
  }
  if (p.vpd !== undefined) Object.assign(perfil.consignas.humedad, modoVpd(p.vpd));
  if (p.noche && perfil.luz && perfil.luz !== "apagada") {
    const consignas = structuredClone(perfil.consignas);
    consignas.temperatura.objetivo_c = p.noche.objetivo;
    consignas.temperatura.maxima_c = p.noche.maxima;
    if (p.noche.banda_c !== undefined) consignas.temperatura.banda_c = p.noche.banda_c;
    if (p.noche.humedad !== undefined) consignas.humedad.objetivo_pct = p.noche.humedad;
    perfil.noche = { activa: true, dia_desde_min: perfil.luz.encender_min, noche_desde_min: perfil.luz.apagar_min, consignas };
  }
  return perfil;
}

/**
 * Los de especies de clima delicado (docs/especies-delicadas.md): orquídeas, carnívoras, un helecho,
 * cactus de semilla, planta que sale del frasco y una seta que pide luz. Cada cifra, con la sigla de su
 * fuente (`web/README.md`, «Fuentes de los valores de especies delicadas»), abierta y comprobada; lo
 * que ninguna dice va como «criterio nuestro» o con el lazo apagado, y entonces su objetivo es solo
 * orientativo. No amplían ningún rango: caben en los de `docs/api.md`.
 *
 * La caja, por sí sola, calienta pero no enfría: una noche más fría que la habitación solo se cumple
 * con un aparato de frío, que arranca al pasar de la temperatura máxima de la noche, o en una
 * habitación fresca. Las horas de luz que ninguna fuente fija son 12, criterio nuestro, y el brillo
 * de cada color, también: depende de la lámpara.
 */
export const PERFILES_DELICADAS: Perfil[] = [
  // T: 24-29 °C de día y más de 15,6 de noche (AOS-P); en su hábitat, noches de 20-24 (LRW-P). Aguanta
  // 32-35 unas horas al día (LRW-P): el máximo ventila antes. HR 50-80 % (AOS-P). Luz: al menos 6 h
  // de oscuridad (AOS-L).
  delicada({
    clave: "phalaenopsis-crecimiento",
    nombre: "Phalaenopsis, crecimiento",
    descripcion: "Hojas y raíces: cálido de día y templado de noche, 50-80 % de humedad y luz moderada, 12 h. Ventila si pasa de 30 °C.",
    humedad: { objetivo: 65, regular: true, maxima: 80 },
    temperatura: { objetivo: 26, maxima: 30 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [8, 20],
    luces: [40, 60, 60, 60],
    noche: { objetivo: 20, maxima: 26 },
  }),
  // La vara se induce por debajo de 26 °C, sobre todo de día; el régimen clásico es 25 de día y 20 de
  // noche, cuatro o cinco semanas (LRW-P). Con la banda de 1 °C el calentador para a 25.
  delicada({
    clave: "phalaenopsis-induccion",
    nombre: "Phalaenopsis, inducción de la vara",
    descripcion: "Para que saque vara: de día por debajo de 26 °C y 20 de noche, cuatro o cinco semanas. Ventila, o enfría si hay aparato, al pasar de 26 °C.",
    humedad: { objetivo: 65, regular: true, maxima: 80 },
    temperatura: { objetivo: 24, maxima: 26 },
    banda_c: 1,
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [8, 20],
    luces: [40, 60, 60, 60],
    noche: { objetivo: 20, maxima: 24 },
  }),
  // Tras la inducción, 17-26 °C; con 28 o más y la vara joven salen keikis o se abortan las yemas (LRW-P).
  delicada({
    clave: "phalaenopsis-floracion",
    nombre: "Phalaenopsis, vara y floración",
    descripcion: "De la vara a la flor: entre 17 y 26 °C. Con 28 °C o más la vara joven da keikis o pierde las yemas: ventila al pasar de 26.",
    humedad: { objetivo: 65, regular: true, maxima: 80 },
    temperatura: { objetivo: 22, maxima: 26 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [8, 20],
    luces: [40, 60, 60, 60],
    noche: { objetivo: 19, maxima: 24 },
  }),
  // T: 18-24 °C de día y 13-16 de noche; evitar más de 26,7 (AOS-M). HR 60-80 % (AOS-M). Luz como
  // la de Phalaenopsis (AOS-M).
  delicada({
    clave: "masdevallia",
    nombre: "Masdevallia",
    descripcion: "Bosque nuboso: fresca todo el año, con noches de 13 a 16 °C y 60-80 % de humedad. La noche pide un aparato de frío o una habitación fresca.",
    humedad: { objetivo: 70, regular: true, maxima: 80 },
    temperatura: { objetivo: 21, maxima: 25 },
    renovacion: { cada_min: 20, duracion_s: 60 },
    luz: [8, 20],
    luces: [40, 60, 60, 60],
    noche: { objetivo: 14, maxima: 16, banda_c: 1 },
  }),
  // T: 24-29 °C de día y unos 16-17 de noche (NCSU-N); 25-30 y unos 10 menos de noche (RICE-N).
  // HR: al menos 60 % y mejor cerca del 90 (RICE-N); días de 70 o más y noches de más de 80 (NECPS-N).
  delicada({
    clave: "nepenthes-altura",
    nombre: "Nepenthes de altura",
    descripcion: "Días cálidos y noches unos 10 °C más frescas, con mucha humedad, más aún de noche. La noche pide un aparato de frío o una habitación fresca.",
    humedad: { objetivo: 75, regular: true },
    temperatura: { objetivo: 26, maxima: 30 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [8, 20],
    luces: [60, 80, 80, 80],
    noche: { objetivo: 16, maxima: 18, banda_c: 1, humedad: 85 },
  }),
  // T: 15,6-24 °C (NCSU-A); nunca menos de 10 (NYBG-A). HR 50-70 % (NCSU-A), más del 60 (NYBG-A).
  // Luz indirecta (NCSU-A, RHS-A).
  delicada({
    clave: "adiantum",
    nombre: "Culantrillo (Adiantum)",
    descripcion: "Templado, entre 16 y 24 °C, con el aire por encima del 60 % de humedad y luz suave, sin sol.",
    humedad: { objetivo: 65, regular: true },
    temperatura: { objetivo: 20, maxima: 24 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [8, 20],
    luces: [20, 30, 30, 30],
  }),
  // Luz: 15 000-25 000 lux de LED blanco unas 14 h (ICPS-D). Temperatura de la planta adulta y cifra de
  // humedad: ninguna fuente las da, así que no se regulan (los 22 °C son los 20-25 de las plántulas, ICPS-D).
  delicada({
    clave: "dionaea-crecimiento",
    nombre: "Venus atrapamoscas, crecimiento",
    descripcion: "Lo que la caja le da es luz: mucha, 14 h al día. No regula la temperatura ni la humedad: no hay cifras con fuente para la planta adulta.",
    humedad: { objetivo: 70 },
    temperatura: { objetivo: 22, maxima: 27 },
    regulaTemperatura: false,
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [6, 20],
    luces: [80, 100, 100, 100],
  }),
  // T: óptimo de la mayoría entre 20 y 30 °C (BAR-C); noches de 18-21 (UA-C). Tapado con plástico, en
  // sitio luminoso y sin sol directo (UA-C): no se nebuliza. Las 14 h son criterio nuestro.
  delicada({
    clave: "cactus-germinacion",
    nombre: "Cactus de semilla, germinación tapada",
    descripcion: "Semilla en superficie y tapada con plástico: unos 25 °C de día y 20 de noche, con luz suave. No nebuliza: la humedad la guarda el plástico.",
    humedad: { objetivo: 80 },
    temperatura: { objetivo: 25, maxima: 30 },
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: [7, 21],
    luces: [30, 20, 30, 40],
    noche: { objetivo: 20, maxima: 26 },
  }),
  // Nacidas, se baja la humedad levantando el plástico unos días y se quita (UA-C); el exceso de agua
  // trae la podredumbre de las plántulas (UA-C, CU-D). Más aire y más luz, sin sol directo (UA-C).
  delicada({
    clave: "cactus-plantula",
    nombre: "Cactus de semilla, plántulas",
    descripcion: "Ya nacidas y sin plástico: la misma temperatura, más aire y algo más de luz. No nebuliza: el exceso de agua las pudre.",
    humedad: { objetivo: 60 },
    temperatura: { objetivo: 25, maxima: 30 },
    renovacion: { cada_min: 20, duracion_s: 60 },
    luz: [7, 21],
    luces: [50, 40, 50, 60],
    noche: { objetivo: 20, maxima: 26 },
  }),
  // 25 °C constantes y los 10 primeros días bien tapadas, a 0,2 kPa de VPD, que es un 94 % de humedad
  // (DAV-V). Por debajo de 0,3 kPa el sensor no distingue (docs/especies-delicadas.md): va por humedad relativa.
  delicada({
    clave: "in-vitro-tapada",
    nombre: "Planta in vitro, recién salida y tapada",
    descripcion: "Recién salida del frasco no cierra los estomas: 25 °C, el aire al 94 % y luz suave, los diez primeros días.",
    humedad: { objetivo: 94, banda: 3, regular: true },
    temperatura: { objetivo: 25, maxima: 29 },
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: [7, 21],
    luces: [20, 30, 30, 30],
  }),
  // De 0,2 a 1,0 kPa (del 94 al 69 % a 25 °C) poco a poco, en unos 10 días (DAV-V): la receta lo
  // aclimata en ese tiempo. Por humedad relativa, que es lo que la aclimatación sabe bajar por pasos.
  delicada({
    clave: "in-vitro-destete",
    nombre: "Planta in vitro, destete",
    descripcion: "Bajar la humedad del 94 al 69 % sin prisa. En una receta se aclimata en diez días; aplicado a mano, cambia de golpe.",
    humedad: { objetivo: 69, regular: true },
    temperatura: { objetivo: 25, maxima: 29 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [7, 21],
    luces: [30, 40, 40, 40],
  }),
  // 1,0 kPa de VPD, que a 25 °C es un 69 % de humedad (DAV-V). Por VPD donde la caja sepa (firmware
  // 0.47.0); en las demás, por ese 69 %.
  delicada({
    clave: "in-vitro-endurecida",
    nombre: "Planta in vitro, endurecida",
    descripcion: "Ya destetada: 1,0 kPa de VPD (un 69 % de humedad a 25 °C) hasta trasplantarla. Una caja que no regule por VPD usa ese 69 %.",
    humedad: { objetivo: 69, regular: true },
    vpd: 1,
    temperatura: { objetivo: 25, maxima: 29 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [7, 21],
    luces: [40, 50, 50, 50],
  }),
  // Micelio a oscuras, a 19-21 °C (PARK-C); 20 °C y 60 % de humedad en el frasco cerrado (CHAO-C). Se
  // frena a 27,5 °C y se para a 30 (PARK-C). No nebuliza: el frasco va cerrado.
  delicada({
    clave: "cordyceps-incubacion",
    nombre: "Cordyceps, incubación a oscuras",
    descripcion: "El micelio coloniza el frasco a oscuras y a 20 °C, de una a dos semanas. No nebuliza: el frasco va cerrado.",
    humedad: { objetivo: 60 },
    temperatura: { objetivo: 20, maxima: 24 },
    banda_c: 1,
    renovacion: { cada_min: 60, duracion_s: 30 },
    luz: "apagada",
  }),
  // Fructifica a 16-23 °C con 70-95 % de humedad y 500-1000 lux, 8-12 h al día (PARK-C); a 25 °C rinde
  // un 10,6 % menos y pierde color (SHAO-C): ventila al pasar de 24. Sin ciclos de luz no fructifica (PARK-C).
  delicada({
    clave: "cordyceps",
    nombre: "Fructificación de Cordyceps (C. militaris)",
    descripcion: "Necesita luz para fructificar: 12 h al día, poca, a unos 20 °C y con el aire húmedo. Con 25 °C rinde menos y pierde color.",
    humedad: { objetivo: 85, regular: true },
    temperatura: { objetivo: 20, maxima: 24 },
    renovacion: { cada_min: 30, duracion_s: 60 },
    luz: [8, 20],
    luces: [20, 20, 0, 30],
  }),
];

/** Todos los de serie: los de setas primero. */
export const PERFILES_PREDEFINIDOS: Perfil[] = [...PERFILES_SETAS, ...PERFILES_VEGETALES, ...PERFILES_DELICADAS];

export { LONGITUD_MAXIMA_DESCRIPCION, LONGITUD_MAXIMA_NOMBRE };

/**
 * Valida un perfil con los rangos y las reglas entre campos de docs/api.md. La regla que
 * depende de la caja (duración de la renovación frente al máximo del ventilador) se
 * comprueba al aplicarlo a una estación, no aquí.
 */
export function validarPerfil(
  consignas: unknown,
): { ok: true; consignas: ConsignasPerfil } | { ok: false; detalles: DetalleError[] } {
  // Un perfil no guarda la ráfaga ni el reposo de la niebla: si vienen (el formulario de
  // una estación que los tiene), se dejan fuera sin más. Tampoco el CO₂ mínimo: un perfil (o una
  // receta que llega de fuera) no puede hacer que una caja abra una botella.
  if (typeof consignas === "object" && consignas !== null && "humedad" in consignas) {
    const humedad = (consignas as { humedad: unknown }).humedad;
    if (typeof humedad === "object" && humedad !== null && !Array.isArray(humedad)) {
      const resto: Record<string, unknown> = { ...humedad };
      delete resto.rafaga_s;
      delete resto.reposo_s;
      consignas = { ...consignas, humedad: resto };
    }
  }
  if (typeof consignas === "object" && consignas !== null && "co2" in consignas) {
    const co2 = (consignas as { co2: unknown }).co2;
    if (typeof co2 === "object" && co2 !== null && !Array.isArray(co2)) {
      const resto: Record<string, unknown> = { ...co2 };
      delete resto.minimo_ppm;
      consignas = { ...consignas, co2: resto };
    }
  }
  const base = sinMinimoCo2(sinRafagas(CONSIGNAS_DE_FABRICA));
  base.tiempos_maximos.ventilador_s = RANGOS.tiempos_maximos.ventilador_s.max;
  const detalles: DetalleError[] = [];
  if (typeof consignas === "object" && consignas !== null) {
    for (const grupo of Object.keys(consignas)) {
      if (!(GRUPOS_PERFIL as readonly string[]).includes(grupo)) {
        detalles.push({ campo: grupo, motivo: "un perfil no guarda este grupo" });
      }
    }
  }
  const r = combinarYValidar(base, consignas);
  if (!r.ok) detalles.push(...r.detalles);
  if (detalles.length > 0 || !r.ok) return { ok: false, detalles };
  const { humedad, co2, temperatura, renovacion } = r.consignas;
  // Solo se guarda el lazo apagado; sin `regular`, el perfil regula.
  for (const grupo of [humedad, co2, temperatura, renovacion]) if (grupo.regular !== false) delete grupo.regular;
  // Y solo el máximo que hay; sin él, el perfil no pone ninguno.
  if (humedad.maxima_pct === null) delete humedad.maxima_pct;
  if (temperatura.maxima_c === null) delete temperatura.maxima_c;
  // Y el modo, solo si regula por VPD, con su objetivo; por humedad relativa no se guarda nada.
  if (humedad.modo !== "vpd") {
    delete humedad.modo;
    delete humedad.vpd_objetivo_kpa;
  }
  return { ok: true, consignas: { humedad, co2, temperatura, renovacion } };
}

/** «8:00» o «08:00» → minutos desde la medianoche; `null` si no es una hora válida. */
export function leerHora(texto: string): number | null {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(texto);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Minutos desde la medianoche → «8:00». */
export function textoHora(min: number): string {
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

/**
 * Lo que se añade al resumen de una noche que lleva tramos de más: «, y 2 tramos más (desde las
 * 4:00 y las 14:00)». Sin ellos, o con la noche desactivada, nada: el texto de siempre.
 */
export function textoTramosDeMas(noche: { activa: boolean; tramos?: readonly { desde_min: number }[] } | null | undefined): string {
  const tramos = noche?.activa ? (noche.tramos ?? []) : [];
  if (tramos.length === 0) return "";
  const horas = tramos.map((t) => `las ${textoHora(t.desde_min)}`);
  const lista = horas.length === 1 ? horas[0] : `${horas.slice(0, -1).join(", ")} y ${horas[horas.length - 1]}`;
  return `, y ${tramos.length === 1 ? "1 tramo más" : `${tramos.length} tramos más`} (desde ${lista})`;
}

/** «Con noche» o «Con noche y 2 tramos más»: la etiqueta corta de un perfil con la noche activada. */
export function etiquetaConNoche(noche: { activa: boolean; tramos?: readonly unknown[] } | null | undefined): string {
  const n = noche?.activa ? (noche.tramos?.length ?? 0) : 0;
  return n === 0 ? "Con noche" : `Con noche y ${n === 1 ? "1 tramo más" : `${n} tramos más`}`;
}

/** Lo que llega del formulario para la variante de noche de un perfil. */
export interface EntradaNoche {
  activa: boolean;
  /** «HH:MM» o minutos desde la medianoche. */
  dia_desde: string | number;
  noche_desde: string | number;
  consignas: unknown;
  /** Tramos de más del día (src/lib/tramos.ts): solo cuentan con la noche activa. */
  tramos?: EntradaTramo[];
}

/** Lo que llega del formulario para un tramo de más: su hora de inicio y sus consignas. */
export interface EntradaTramo {
  /** «HH:MM» o minutos desde la medianoche. */
  desde?: string | number;
  /** O ya en minutos, como en un `TramoPerfil`: así la noche de un perfil vale tal cual de entrada. */
  desde_min?: number;
  consignas: unknown;
}

function minutosDe(v: string | number): number | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v < 1440 ? v : null;
  return leerHora(v);
}

/**
 * Valida la variante de noche de un perfil: las consignas con las mismas reglas que las de
 * día y dos horas distintas. Los errores llevan el campo con el prefijo `noche.`.
 */
export function validarVarianteNoche(
  entrada: EntradaNoche,
): { ok: true; noche: VarianteNoche } | { ok: false; detalles: DetalleError[] } {
  const detalles: DetalleError[] = [];
  const dia = minutosDe(entrada.dia_desde);
  const noche = minutosDe(entrada.noche_desde);
  if (dia === null) detalles.push({ campo: "noche.dia_desde", motivo: "no es una hora válida" });
  if (noche === null) detalles.push({ campo: "noche.noche_desde", motivo: "no es una hora válida" });
  if (dia !== null && noche !== null && dia === noche) {
    detalles.push({ campo: "noche.noche_desde", motivo: "el día y la noche no pueden empezar a la misma hora" });
  }
  const r = validarPerfil(entrada.consignas);
  if (!r.ok) detalles.push(...r.detalles.map((d) => ({ ...d, campo: `noche.${d.campo}` })));
  // Los tramos de más solo existen con la noche activa: sin ella se descartan sin mirarlos.
  const tramos: TramoPerfil[] = [];
  if (entrada.activa && entrada.tramos && entrada.tramos.length > 0) {
    if (entrada.tramos.length > MAX_TRAMOS_EXTRA) {
      detalles.push({ campo: "noche.tramos", motivo: `como mucho ${MAX_TRAMOS_EXTRA} tramos además del día y la noche` });
    } else {
      const horas: number[] = [];
      entrada.tramos.forEach((t, i) => {
        const desde = minutosDe(t.desde ?? t.desde_min ?? "");
        if (desde === null) detalles.push({ campo: `noche.tramos.${i}.desde`, motivo: "no es una hora válida" });
        const rt = validarPerfil(t.consignas);
        if (!rt.ok) detalles.push(...rt.detalles.map((d) => ({ ...d, campo: `noche.tramos.${i}.${d.campo}` })));
        horas.push(desde ?? -1);
        if (desde !== null && rt.ok) tramos.push({ desde_min: desde, consignas: rt.consignas });
      });
      if (dia !== null && noche !== null && horas.every((h) => h >= 0)) {
        for (const e of validarHorasTramos({ dia_desde_min: dia, noche_desde_min: noche, tramos: horas.map((desde_min) => ({ desde_min })) })) {
          detalles.push({ campo: e.indice === null ? "noche.tramos" : `noche.tramos.${e.indice}.desde`, motivo: e.motivo });
        }
      }
    }
  }
  if (detalles.length > 0 || !r.ok || dia === null || noche === null) return { ok: false, detalles };
  tramos.sort((a, b) => a.desde_min - b.desde_min);
  return {
    ok: true,
    noche: { activa: entrada.activa, dia_desde_min: dia, noche_desde_min: noche, consignas: r.consignas, ...(tramos.length > 0 ? { tramos } : {}) },
  };
}

/** Los tramos de más de un perfil como entrada de `validarVarianteNoche` (copiar un perfil, guardarlo otra vez). */
export function entradaDeTramos(noche: Pick<VarianteNoche, "tramos"> | null | undefined): EntradaTramo[] {
  return (noche?.tramos ?? []).map((t) => ({ desde: t.desde_min, consignas: t.consignas }));
}

interface FilaPerfil {
  id: number;
  nombre: string;
  descripcion: string;
  hr_objetivo_pct: number;
  hr_banda_pct: number;
  hr_maxima_pct: number | null;
  /** El VPD objetivo (kPa) si el perfil regula la humedad por VPD; `NULL`, por humedad relativa. */
  hr_vpd_kpa: number | null;
  co2_maximo_ppm: number;
  t_objetivo_c: number;
  t_banda_c: number;
  t_maxima_c: number | null;
  renovacion_periodo_s: number;
  renovacion_duracion_s: number;
  regula_hr: number;
  regula_co2: number;
  regula_t: number;
  regula_renovacion: number;
  noche_activa: number;
  noche_dia_desde_min: number | null;
  noche_desde_min: number | null;
  noche_hr_objetivo_pct: number | null;
  noche_hr_banda_pct: number | null;
  noche_hr_maxima_pct: number | null;
  noche_hr_vpd_kpa: number | null;
  noche_co2_maximo_ppm: number | null;
  noche_t_objetivo_c: number | null;
  noche_t_banda_c: number | null;
  noche_t_maxima_c: number | null;
  noche_renovacion_periodo_s: number | null;
  noche_renovacion_duracion_s: number | null;
  noche_regula_hr: number;
  noche_regula_co2: number;
  noche_regula_t: number;
  noche_regula_renovacion: number;
  /** JSON de los tramos de más (`TramoPerfil[]`); `NULL`, sin ellos. */
  noche_tramos: string | null;
  luz_apagada: number;
  luz_encender_min: number | null;
  luz_apagar_min: number | null;
  luz_brillo_pct: number | null;
  riego_umbral_pct: number | null;
  /** JSON de `LucesPerfil`. */
  luces: string | null;
  ph_minimo: number | null;
  ph_maximo: number | null;
  ec_minima_us_cm: number | null;
  ec_maxima_us_cm: number | null;
}

/** `regular: false` si la columna dice que ese lazo no se regula; si no, nada. */
function lazo(columna: number): { regular?: false } {
  return columna === 0 ? { regular: false } : {};
}

/** El máximo que ventila, solo si el perfil lo tiene. */
export function maximaHumedad(maxima: number | null | undefined): { maxima_pct?: number } {
  return maxima == null ? {} : { maxima_pct: maxima };
}

export function maximaTemperatura(maxima: number | null | undefined): { maxima_c?: number } {
  return maxima == null ? {} : { maxima_c: maxima };
}

/** El modo `vpd` y su objetivo, solo si el perfil regula la humedad por VPD. */
export function modoVpd(vpd: number | null | undefined): { modo?: "vpd"; vpd_objetivo_kpa?: number } {
  return vpd == null ? {} : { modo: "vpd", vpd_objetivo_kpa: vpd };
}

/** El VPD objetivo de unas consignas de perfil que regulan por VPD, o `null`. */
export function vpdDePerfil(c: { humedad: { modo?: string; vpd_objetivo_kpa?: number | null } } | null | undefined): number | null {
  return c?.humedad.modo === "vpd" ? (c.humedad.vpd_objetivo_kpa ?? null) : null;
}

function nocheDeFila(f: FilaPerfil): VarianteNoche | null {
  if (
    f.noche_dia_desde_min === null ||
    f.noche_desde_min === null ||
    f.noche_hr_objetivo_pct === null ||
    f.noche_hr_banda_pct === null ||
    f.noche_co2_maximo_ppm === null ||
    f.noche_t_objetivo_c === null ||
    f.noche_t_banda_c === null ||
    f.noche_renovacion_periodo_s === null ||
    f.noche_renovacion_duracion_s === null
  ) {
    return null;
  }
  const noche: VarianteNoche = {
    activa: f.noche_activa === 1,
    dia_desde_min: f.noche_dia_desde_min,
    noche_desde_min: f.noche_desde_min,
    consignas: {
      humedad: {
        objetivo_pct: f.noche_hr_objetivo_pct,
        banda_pct: f.noche_hr_banda_pct,
        ...maximaHumedad(f.noche_hr_maxima_pct),
        ...modoVpd(f.noche_hr_vpd_kpa),
        ...lazo(f.noche_regula_hr),
      },
      co2: { maximo_ppm: f.noche_co2_maximo_ppm, ...lazo(f.noche_regula_co2) },
      temperatura: {
        objetivo_c: f.noche_t_objetivo_c,
        banda_c: f.noche_t_banda_c,
        ...maximaTemperatura(f.noche_t_maxima_c),
        ...lazo(f.noche_regula_t),
      },
      renovacion: { periodo_s: f.noche_renovacion_periodo_s, duracion_s: f.noche_renovacion_duracion_s, ...lazo(f.noche_regula_renovacion) },
    },
  };
  const tramos = tramosDeFila(f, noche);
  return tramos.length > 0 ? { ...noche, tramos } : noche;
}

/** Los tramos de más guardados; unos que no se entienden o ya no valen cuentan como si no los hubiera. */
function tramosDeFila(f: FilaPerfil, noche: VarianteNoche): TramoPerfil[] {
  if (!f.noche_tramos || !noche.activa) return [];
  try {
    const guardados: unknown = JSON.parse(f.noche_tramos);
    if (!Array.isArray(guardados)) return [];
    const r = validarVarianteNoche({
      activa: true,
      dia_desde: noche.dia_desde_min,
      noche_desde: noche.noche_desde_min,
      consignas: noche.consignas,
      tramos: guardados.map((t) => ({ desde_min: Number((t as { desde_min?: unknown } | null)?.desde_min), consignas: (t as { consignas?: unknown } | null)?.consignas })),
    });
    return r.ok ? (r.noche.tramos ?? []) : [];
  } catch {
    return [];
  }
}

function luzDeFila(f: FilaPerfil): HorarioLuz | null {
  if (f.luz_apagada === 1) return "apagada";
  if (f.luz_encender_min === null || f.luz_apagar_min === null) return null;
  return { encender_min: f.luz_encender_min, apagar_min: f.luz_apagar_min };
}

/** El reparto guardado; uno que no se entiende cuenta como si no lo hubiera. */
function lucesDeFila(f: FilaPerfil): LucesPerfil | null {
  if (f.luces === null) return null;
  try {
    const r = validarLucesPerfil(JSON.parse(f.luces), luzDeFila(f));
    return r.ok ? r.luces : null;
  } catch {
    return null;
  }
}

function aguaDeFila(f: FilaPerfil): FranjaAgua | null {
  const franja = (minimo: number | null, maximo: number | null) => (minimo === null || maximo === null ? null : { minimo, maximo });
  const ph = franja(f.ph_minimo, f.ph_maximo);
  const ec = franja(f.ec_minima_us_cm, f.ec_maxima_us_cm);
  return ph || ec ? { ph, ec } : null;
}

function deFila(f: FilaPerfil): Perfil {
  return {
    id: `propio:${f.id}`,
    nombre: f.nombre,
    descripcion: f.descripcion ?? "",
    propio: true,
    consignas: {
      humedad: {
        objetivo_pct: f.hr_objetivo_pct,
        banda_pct: f.hr_banda_pct,
        ...maximaHumedad(f.hr_maxima_pct),
        ...modoVpd(f.hr_vpd_kpa),
        ...lazo(f.regula_hr),
      },
      co2: { maximo_ppm: f.co2_maximo_ppm, ...lazo(f.regula_co2) },
      temperatura: {
        objetivo_c: f.t_objetivo_c,
        banda_c: f.t_banda_c,
        ...maximaTemperatura(f.t_maxima_c),
        ...lazo(f.regula_t),
      },
      renovacion: { periodo_s: f.renovacion_periodo_s, duracion_s: f.renovacion_duracion_s, ...lazo(f.regula_renovacion) },
    },
    noche: nocheDeFila(f),
    luz: luzDeFila(f),
    luz_brillo_pct: f.luz_apagada === 1 ? null : f.luz_brillo_pct,
    luces: lucesDeFila(f),
    riego_umbral_pct: f.riego_umbral_pct,
    agua: aguaDeFila(f),
  };
}

export function listarPerfilesPropios(db: DatabaseSync = dbCompartida()): Perfil[] {
  const filas = db.prepare("SELECT * FROM perfiles ORDER BY nombre COLLATE NOCASE, id").all() as unknown as FilaPerfil[];
  return filas.map(deFila);
}

/** Predefinidos primero y luego los propios. */
export function listarPerfiles(db: DatabaseSync = dbCompartida()): Perfil[] {
  return [...PERFILES_PREDEFINIDOS, ...listarPerfilesPropios(db)];
}

/** Un perfil por su id (`predefinido:<clave>` o `propio:<id>`), o `null` si ya no existe. */
export function buscarPerfil(id: string, db: DatabaseSync = dbCompartida()): Perfil | null {
  const predefinido = PERFILES_PREDEFINIDOS.find((p) => p.id === id);
  if (predefinido) return predefinido;
  const m = /^propio:(\d+)$/.exec(id);
  if (!m) return null;
  const fila = db.prepare("SELECT * FROM perfiles WHERE id = ?").get(Number(m[1])) as unknown as FilaPerfil | undefined;
  return fila ? deFila(fila) : null;
}

export class PerfilInvalido extends Error {
  constructor(
    mensaje: string,
    public readonly detalles: DetalleError[] = [],
  ) {
    super(mensaje);
    this.name = "PerfilInvalido";
  }
}

/** Número de un perfil propio (`propio:<id>` → id), o `null` si es un predefinido o no vale. */
export function idPropioDe(id: string): number | null {
  const m = /^propio:(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
}

/** El nombre limpio (sin espacios de más), o un error si está vacío, es largo o es de un predefinido. */
function nombreValido(nombreEntrada: string): string {
  const nombre = nombreEntrada.trim().replace(/\s+/g, " ");
  if (!nombre) throw new PerfilInvalido("Pon un nombre al perfil.");
  if (nombre.length > LONGITUD_MAXIMA_NOMBRE) {
    throw new PerfilInvalido(`El nombre del perfil no puede pasar de ${LONGITUD_MAXIMA_NOMBRE} caracteres.`);
  }
  if (PERFILES_PREDEFINIDOS.some((p) => p.nombre.toLowerCase() === nombre.toLowerCase())) {
    throw new PerfilInvalido(`«${nombre}» es un perfil predefinido; elige otro nombre.`);
  }
  return nombre;
}

/**
 * El propio que se llama así, sin distinguir mayúsculas (tampoco en las letras con tilde, que
 * el `COLLATE NOCASE` de SQLite sí distingue), o `undefined`.
 */
function propioLlamado(nombre: string, db: DatabaseSync): { id: number; nombre: string } | undefined {
  const buscado = nombre.toLocaleLowerCase("es");
  const filas = db.prepare("SELECT id, nombre FROM perfiles").all() as { id: number; nombre: string }[];
  return filas.find((f) => f.nombre.toLocaleLowerCase("es") === buscado);
}

/**
 * Valida las consignas de día, el horario de luz, su brillo, el de cada tipo, el umbral de riego, la franja
 * del agua y la variante de noche. La noche desactivada y con valores que no valen (el formulario sin rellenar) no es un error: se queda sin variante.
 */
function consignasValidas(
  consignas: unknown,
  noche: EntradaNoche | null | undefined,
  luz: HorarioLuz | null | undefined,
  riego: number | null | undefined,
  agua: FranjaAgua | null | undefined,
  luces: LucesPerfil | null | undefined,
  brillo: number | null | undefined,
): {
  consignas: ConsignasPerfil;
  noche: VarianteNoche | null;
  luz: HorarioLuz | null;
  brillo: number | null;
  luces: LucesPerfil | null;
  riego: number | null;
  agua: FranjaAgua | null;
} {
  const r = validarPerfil(consignas);
  const rn = noche ? validarVarianteNoche(noche) : null;
  const rl = validarHorarioLuz(luz);
  const rr = validarUmbralRiego(riego);
  const ra = validarFranjaAgua(agua);
  const rc = validarLucesPerfil(luces, rl.ok ? rl.luz : null);
  const rb = validarBrilloLuz(brillo, rl.ok ? rl.luz : null);
  if (!r.ok || (rn && !rn.ok && noche?.activa) || !rl.ok || !rr.ok || !ra.ok || !rc.ok || !rb.ok) {
    throw new PerfilInvalido("El perfil tiene valores fuera de rango; no se ha guardado.", [
      ...(r.ok ? [] : r.detalles),
      ...(rn && !rn.ok ? rn.detalles : []),
      ...(rl.ok ? [] : rl.detalles),
      ...(rb.ok ? [] : rb.detalles),
      ...(rc.ok ? [] : rc.detalles),
      ...(rr.ok ? [] : rr.detalles),
      ...(ra.ok ? [] : ra.detalles),
    ]);
  }
  return { consignas: r.consignas, noche: rn?.ok ? rn.noche : null, luz: rl.luz, brillo: rb.brillo, luces: rc.luces, riego: rr.umbral, agua: ra.franja };
}

function valoresDia(c: ConsignasPerfil): (number | null)[] {
  return [
    c.humedad.objetivo_pct,
    c.humedad.banda_pct,
    c.co2.maximo_ppm,
    c.temperatura.objetivo_c,
    c.temperatura.banda_c,
    c.renovacion.periodo_s,
    c.renovacion.duracion_s,
    c.humedad.maxima_pct ?? null,
    c.temperatura.maxima_c ?? null,
    vpdDePerfil(c),
  ];
}

/** Las cuatro columnas `regula_*`, en el orden de `LAZOS`: 1 si se regula. */
function valoresLazos(c: ConsignasPerfil | undefined): number[] {
  return LAZOS.map((l) => (regula(c, l) ? 1 : 0));
}

function escribirDia(id: number, nombre: string, c: ConsignasPerfil, db: DatabaseSync): void {
  db.prepare(
    `UPDATE perfiles
        SET nombre = ?, hr_objetivo_pct = ?, hr_banda_pct = ?, co2_maximo_ppm = ?, t_objetivo_c = ?,
            t_banda_c = ?, renovacion_periodo_s = ?, renovacion_duracion_s = ?,
            hr_maxima_pct = ?, t_maxima_c = ?, hr_vpd_kpa = ?,
            regula_hr = ?, regula_co2 = ?, regula_t = ?, regula_renovacion = ?,
            actualizado_en = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?`,
  ).run(nombre, ...valoresDia(c), ...valoresLazos(c), id);
}

function insertar(nombre: string, c: ConsignasPerfil, db: DatabaseSync): number {
  return Number(
    db
      .prepare(
        `INSERT INTO perfiles (nombre, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c,
                               renovacion_periodo_s, renovacion_duracion_s, hr_maxima_pct, t_maxima_c, hr_vpd_kpa,
                               regula_hr, regula_co2, regula_t, regula_renovacion)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(nombre, ...valoresDia(c), ...valoresLazos(c)).lastInsertRowid,
  );
}

function escribirNoche(id: number, v: VarianteNoche | null, db: DatabaseSync): void {
  db.prepare(
    `UPDATE perfiles
        SET noche_activa = ?, noche_dia_desde_min = ?, noche_desde_min = ?, noche_hr_objetivo_pct = ?,
            noche_hr_banda_pct = ?, noche_co2_maximo_ppm = ?, noche_t_objetivo_c = ?, noche_t_banda_c = ?,
            noche_renovacion_periodo_s = ?, noche_renovacion_duracion_s = ?,
            noche_hr_maxima_pct = ?, noche_t_maxima_c = ?, noche_hr_vpd_kpa = ?,
            noche_regula_hr = ?, noche_regula_co2 = ?, noche_regula_t = ?, noche_regula_renovacion = ?,
            noche_tramos = ?
      WHERE id = ?`,
  ).run(
    v?.activa ? 1 : 0,
    v?.dia_desde_min ?? null,
    v?.noche_desde_min ?? null,
    v?.consignas.humedad.objetivo_pct ?? null,
    v?.consignas.humedad.banda_pct ?? null,
    v?.consignas.co2.maximo_ppm ?? null,
    v?.consignas.temperatura.objetivo_c ?? null,
    v?.consignas.temperatura.banda_c ?? null,
    v?.consignas.renovacion.periodo_s ?? null,
    v?.consignas.renovacion.duracion_s ?? null,
    v?.consignas.humedad.maxima_pct ?? null,
    v?.consignas.temperatura.maxima_c ?? null,
    vpdDePerfil(v?.consignas),
    ...valoresLazos(v?.consignas),
    v?.activa && v.tramos && v.tramos.length > 0 ? JSON.stringify(v.tramos) : null,
    id,
  );
}

function escribirLuz(id: number, luz: HorarioLuz | null, db: DatabaseSync): void {
  const tramo = luz === "apagada" ? null : luz;
  db.prepare("UPDATE perfiles SET luz_apagada = ?, luz_encender_min = ?, luz_apagar_min = ? WHERE id = ?").run(
    luz === "apagada" ? 1 : 0,
    tramo?.encender_min ?? null,
    tramo?.apagar_min ?? null,
    id,
  );
}

function escribirBrillo(id: number, brillo: number | null, db: DatabaseSync): void {
  db.prepare("UPDATE perfiles SET luz_brillo_pct = ? WHERE id = ?").run(brillo, id);
}

function escribirLuces(id: number, luces: LucesPerfil | null, db: DatabaseSync): void {
  db.prepare("UPDATE perfiles SET luces = ? WHERE id = ?").run(luces ? JSON.stringify(luces) : null, id);
}

function escribirRiego(id: number, umbral: number | null, db: DatabaseSync): void {
  db.prepare("UPDATE perfiles SET riego_umbral_pct = ? WHERE id = ?").run(umbral, id);
}

function escribirAgua(id: number, agua: FranjaAgua | null, db: DatabaseSync): void {
  db.prepare("UPDATE perfiles SET ph_minimo = ?, ph_maximo = ?, ec_minima_us_cm = ?, ec_maxima_us_cm = ? WHERE id = ?").run(
    agua?.ph?.minimo ?? null,
    agua?.ph?.maximo ?? null,
    agua?.ec?.minimo ?? null,
    agua?.ec?.maximo ?? null,
    id,
  );
}

function leerPropio(id: number, db: DatabaseSync): Perfil {
  return deFila(db.prepare("SELECT * FROM perfiles WHERE id = ?").get(id) as unknown as FilaPerfil);
}

/**
 * Guarda un perfil propio por su nombre: lo que hace «Guardar como perfil propio» en el
 * formulario de consignas de una estación. Si ya hay uno con ese nombre (sin distinguir
 * mayúsculas), lo sustituye. No deja usar el nombre de un predefinido. La variante de noche:
 * `undefined` deja la que tuviera, `null` la quita; desactivada se guarda igual si sus valores
 * valen; sin decir sus tramos de más (`tramos` sin definir), el perfil que se sustituye conserva los
 * suyos si siguen valiendo. El horario de luz, su brillo, el de cada tipo, el umbral de riego y la franja del agua, igual: `undefined` deja el que tuviera. La descripción no se toca. Para crear o cambiar uno concreto (también su nombre), la
 * página «Perfiles» usa `crearPerfil` y `actualizarPerfil`.
 */
export function guardarPerfil(
  nombreEntrada: string,
  consignas: unknown,
  db: DatabaseSync = dbCompartida(),
  noche?: EntradaNoche | null,
  luz?: HorarioLuz | null,
  riego?: number | null,
  agua?: FranjaAgua | null,
  luces?: LucesPerfil | null,
  brillo?: number | null,
): { perfil: Perfil; nuevo: boolean } {
  const nombre = nombreValido(nombreEntrada);
  const existente = propioLlamado(nombre, db);
  // Quien guarda no dice nada de los tramos de más (el formulario de una caja no los tiene): el
  // perfil que se sustituye conserva los suyos si siguen valiendo con las horas nuevas.
  if (noche && noche.activa && noche.tramos === undefined && existente) {
    const suyos = entradaDeTramos(leerPropio(existente.id, db).noche);
    if (suyos.length > 0 && validarVarianteNoche({ ...noche, tramos: suyos }).ok) noche = { ...noche, tramos: suyos };
  }
  const v = consignasValidas(consignas, noche, luz, riego, agua, luces, brillo);
  let id: number;
  if (existente) {
    escribirDia(existente.id, nombre, v.consignas, db);
    id = existente.id;
  } else {
    id = insertar(nombre, v.consignas, db);
  }
  if (noche !== undefined) escribirNoche(id, v.noche, db);
  if (luz !== undefined) escribirLuz(id, v.luz, db);
  if (riego !== undefined) escribirRiego(id, v.riego, db);
  if (agua !== undefined) escribirAgua(id, v.agua, db);
  if (luces !== undefined) escribirLuces(id, v.luces, db);
  // Pasar a «siempre apagada» quita el que tuviera, aunque no se diga.
  if (brillo !== undefined || luz === "apagada") escribirBrillo(id, v.brillo, db);
  return { perfil: leerPropio(id, db), nuevo: !existente };
}

/** Lo que llega del formulario de la página «Perfiles» para crear o cambiar un perfil propio. */
export interface DatosPerfil {
  nombre: string;
  descripcion: string;
  consignas: unknown;
  /** `null`: sin variante de noche. */
  noche: EntradaNoche | null;
  /** Horario de luz; `null`, no toca la luz. Sin decirlo, un perfil que ya existe conserva el suyo. */
  luz?: HorarioLuz | null;
  /** Brillo de la luz común, en %; `null`, no lo toca. Sin decirlo, un perfil que ya existe conserva el suyo. */
  luz_brillo_pct?: number | null;
  /** Umbral de riego, en %; `null`, no toca el riego. Sin decirlo, un perfil que ya existe conserva el suyo. */
  riego_umbral_pct?: number | null;
  /** Franja de pH y EC; `null`, sin ella. Sin decirlo, un perfil que ya existe conserva la suya. */
  agua?: FranjaAgua | null;
  /** Brillo de cada tipo de luz; `null`, no las distingue. Sin decirlo, un perfil que ya existe conserva el suyo. */
  luces?: LucesPerfil | null;
}

function descripcionValida(texto: string): string {
  const d = texto.trim();
  if (d.length > LONGITUD_MAXIMA_DESCRIPCION) {
    throw new PerfilInvalido(`La descripción no puede pasar de ${LONGITUD_MAXIMA_DESCRIPCION} caracteres.`);
  }
  return d;
}

/**
 * Hace `tarea` entera o nada. Si ya hay una transacción abierta (la importación de un paquete
 * de perfiles, src/lib/perfiles-archivo.ts, que crea y cambia varios), se suma a ella: quien
 * la abrió es quien la cierra o la deshace.
 */
export function enTransaccion<T>(db: DatabaseSync, tarea: () => T): T {
  if (db.isTransaction) return tarea();
  db.exec("BEGIN IMMEDIATE");
  try {
    const resultado = tarea();
    db.exec("COMMIT");
    return resultado;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/**
 * Crea un perfil propio nuevo. Su nombre no puede ser el de otro propio (sin distinguir
 * mayúsculas) ni el de un predefinido: aquí no se sustituye nada por nombre.
 */
export function crearPerfil(datos: DatosPerfil, db: DatabaseSync = dbCompartida()): Perfil {
  const nombre = nombreValido(datos.nombre);
  const descripcion = descripcionValida(datos.descripcion);
  const v = consignasValidas(datos.consignas, datos.noche, datos.luz, datos.riego_umbral_pct, datos.agua, datos.luces, datos.luz_brillo_pct);
  if (propioLlamado(nombre, db)) throw new PerfilInvalido(`Ya tienes un perfil que se llama «${nombre}»; elige otro nombre.`);
  return enTransaccion(db, () => {
    const id = insertar(nombre, v.consignas, db);
    db.prepare("UPDATE perfiles SET descripcion = ? WHERE id = ?").run(descripcion, id);
    escribirNoche(id, v.noche, db);
    if (datos.luz !== undefined) escribirLuz(id, v.luz, db);
    if (datos.riego_umbral_pct !== undefined) escribirRiego(id, v.riego, db);
    if (datos.agua !== undefined) escribirAgua(id, v.agua, db);
    if (datos.luces !== undefined) escribirLuces(id, v.luces, db);
    if (datos.luz_brillo_pct !== undefined || datos.luz === "apagada") escribirBrillo(id, v.brillo, db);
    return leerPropio(id, db);
  });
}

/**
 * Cambia un perfil propio por su id: nombre, descripción, consignas y noche. Cambiarle el
 * nombre no crea otro; el nuevo no puede ser el de otro propio ni el de un predefinido. Las
 * recetas y los cultivos lo siguen por su id, así que lo siguen usando con el nombre nuevo.
 */
export function actualizarPerfil(id: number, datos: DatosPerfil, db: DatabaseSync = dbCompartida()): Perfil {
  if (!db.prepare("SELECT 1 FROM perfiles WHERE id = ?").get(id)) throw new PerfilInvalido("Ese perfil ya no existe.");
  const nombre = nombreValido(datos.nombre);
  const descripcion = descripcionValida(datos.descripcion);
  const v = consignasValidas(datos.consignas, datos.noche, datos.luz, datos.riego_umbral_pct, datos.agua, datos.luces, datos.luz_brillo_pct);
  const otro = propioLlamado(nombre, db);
  if (otro && otro.id !== id) throw new PerfilInvalido(`Ya tienes otro perfil que se llama «${otro.nombre}»; elige otro nombre.`);
  return enTransaccion(db, () => {
    escribirDia(id, nombre, v.consignas, db);
    db.prepare("UPDATE perfiles SET descripcion = ? WHERE id = ?").run(descripcion, id);
    escribirNoche(id, v.noche, db);
    if (datos.luz !== undefined) escribirLuz(id, v.luz, db);
    if (datos.riego_umbral_pct !== undefined) escribirRiego(id, v.riego, db);
    if (datos.agua !== undefined) escribirAgua(id, v.agua, db);
    if (datos.luces !== undefined) escribirLuces(id, v.luces, db);
    if (datos.luz_brillo_pct !== undefined || datos.luz === "apagada") escribirBrillo(id, v.brillo, db);
    return leerPropio(id, db);
  });
}

/**
 * Nombre libre para la copia de un perfil: «Gírgola (copia)», o «(copia 2)», «(copia 3)»…
 * si ya está cogido, recortando el original para no pasar del largo máximo.
 */
export function nombreDeCopiaPerfil(nombre: string, ocupados: string[]): string {
  const cogidos = new Set(ocupados.map((x) => x.toLocaleLowerCase("es")));
  for (let n = 1; ; n++) {
    const sufijo = n === 1 ? " (copia)" : ` (copia ${n})`;
    const candidato = `${nombre.slice(0, LONGITUD_MAXIMA_NOMBRE - sufijo.length).trimEnd()}${sufijo}`;
    if (!cogidos.has(candidato.toLocaleLowerCase("es"))) return candidato;
  }
}

export function eliminarPerfil(id: number, db: DatabaseSync = dbCompartida()): boolean {
  return Number(db.prepare("DELETE FROM perfiles WHERE id = ?").run(id).changes) > 0;
}
