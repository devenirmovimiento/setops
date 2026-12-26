// Catálogo de especies: la ficha de cada una con su tipo de cultivo, sus fases (las que haga
// falta, con días y rangos orientativos y el perfil sugerido, src/lib/perfiles.ts), su receta
// de partida (src/lib/recetas.ts) y notas de cultivo. Aquí están las de serie; las propias
// tienen la misma forma y viven en la base (src/lib/especies-propias.ts). Solo datos y
// funciones puras, sin base de datos: lo usan la página «Especies y recetas» (`/recetas`, que
// junta cada ficha con sus recetas), el formulario de alta de un cultivo (componente cliente)
// y los tests.
//
// Los rangos de temperatura y de días son los de la bibliografía que citan los perfiles
// (Stamets, *Growing Gourmet and Medicinal Mushrooms*, y guías de productores): son
// valores de partida a ajustar con cada cepa, sustrato y caja, y la persona que cultiva
// tiene que revisarlos antes de fiarse de ellos. No hay cifras de rendimiento: sin una
// fuente para cada una, mejor no ponerlas.

import type { TipoCultivo } from "./tipo-cultivo";

/** Por debajo de esta temperatura la caja no llega sola: calienta, pero no enfría. */
export const TEMPERATURA_HABITACION_FRESCA_C = 15;

export type Dificultad = "fácil" | "media" | "difícil";
export const DIFICULTADES: readonly Dificultad[] = ["fácil", "media", "difícil"];

/** Un rango orientativo (mínimo y máximo). */
export interface Rango {
  min: number;
  max: number;
}

/** Una fase de la especie: las que haga falta, con lo que se sepa de cada una (lo demás, `null`). */
export interface FaseEspecie {
  nombre: string;
  /** Días orientativos. */
  dias: Rango | null;
  /** Temperatura orientativa, en °C. */
  temperatura: Rango | null;
  /** Humedad relativa orientativa, en %. */
  humedad: Rango | null;
  /** Perfil sugerido: `predefinido:<clave>` o `propio:<id>`. */
  perfil: string | null;
}

export interface NotasEspecie {
  /** Cómo se nota que falta aire fresco (CO₂ alto). */
  co2Alto?: string;
  luz?: string;
  dificultad: Dificultad | null;
  /** Lo demás que conviene saber. */
  otras?: string;
}

export interface Especie {
  /**
   * Clave estable, la que guarda cada receta (`recetas.especie`) y el ancla en `/recetas`
   * (`/recetas#girgola`; `/especies#girgola` lleva ahí). Las propias, `propia-<id>`.
   */
  clave: string;
  propia: boolean;
  nombre: string;
  /** Vacío si no se sabe (solo en las propias). */
  cientifico: string;
  tipo: TipoCultivo;
  /** Id de la receta de partida (`predefinida:<clave>`); las propias no la fijan (ver `recetaDePartida`). */
  receta: string | null;
  fases: FaseEspecie[];
  notas: NotasEspecie;
}

/** Fases de una especie propia, como mucho: un tope de cordura, no un límite de cultivo. */
export const MAXIMO_FASES_ESPECIE = 20;
export const LONGITUD_ESPECIE = { nombre: 80, cientifico: 80, fase: 40, nota: 500 } as const;
/** Lo que se admite en los rangos orientativos de una fase propia. */
export const RANGOS_ESPECIE = {
  dias: { min: 1, max: 730, entero: true, nombre: "Los días" },
  temperatura: { min: 0, max: 50, entero: false, nombre: "La temperatura" },
  humedad: { min: 0, max: 100, entero: false, nombre: "La humedad" },
} as const;

/** Las de serie: no se editan, se duplican como propias. */
export const ESPECIES: Especie[] = [
  {
    clave: "girgola",
    nombre: "Gírgola",
    cientifico: "Pleurotus ostreatus",
    tipo: "seta",
    propia: false,
    receta: "predefinida:girgola",
    fases: [
      { nombre: "Incubación", dias: { min: 12, max: 21 }, temperatura: { min: 24, max: 24 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 3, max: 5 }, temperatura: { min: 10, max: 16 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 4, max: 7 }, temperatura: { min: 10, max: 21 }, humedad: null, perfil: "predefinido:girgola" },
    ],
    notas: {
      co2Alto: "Pies largos y sombreros pequeños, en forma de trompeta.",
      luz: "Necesita luz para formar bien el sombrero: luz difusa unas 12 h al día.",
      dificultad: "fácil",
      otras: "Muchas cepas comerciales fructifican sin el frío de la cepa silvestre: prueba primero a 18-21 °C.",
    },
  },
  {
    clave: "girgola-verano",
    nombre: "Gírgola de verano",
    cientifico: "Pleurotus pulmonarius",
    tipo: "seta",
    propia: false,
    receta: "predefinida:girgola-verano",
    fases: [
      { nombre: "Incubación", dias: { min: 10, max: 14 }, temperatura: { min: 24, max: 29 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 3, max: 5 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 3, max: 5 }, temperatura: { min: 18, max: 27 }, humedad: null, perfil: "predefinido:girgola-verano" },
    ],
    notas: {
      co2Alto: "Pies largos y sombreros pequeños.",
      luz: "Luz difusa unas 12 h al día.",
      dificultad: "fácil",
      otras: "La gírgola de las estaciones templadas: no necesita frío para fructificar.",
    },
  },
  {
    clave: "cardo",
    nombre: "Seta de cardo",
    cientifico: "Pleurotus eryngii",
    tipo: "seta",
    propia: false,
    receta: "predefinida:cardo",
    fases: [
      { nombre: "Incubación", dias: { min: 12, max: 16 }, temperatura: { min: 24, max: 27 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 4, max: 5 }, temperatura: { min: 10, max: 16 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 4, max: 8 }, temperatura: { min: 15, max: 21 }, humedad: null, perfil: "predefinido:cardo" },
    ],
    notas: {
      co2Alto: "Tolera más CO₂ que otras gírgolas y alarga el pie, que es lo que se busca; demasiado lo deforma.",
      luz: "Luz difusa moderada.",
      dificultad: "media",
      otras: "Fructifica mejor en serrín enriquecido que en paja.",
    },
  },
  {
    clave: "girgola-rosa",
    nombre: "Gírgola rosa",
    cientifico: "Pleurotus djamor",
    tipo: "seta",
    propia: false,
    receta: "predefinida:girgola-rosa",
    fases: [
      { nombre: "Incubación", dias: { min: 10, max: 15 }, temperatura: { min: 24, max: 29 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 3, max: 5 }, temperatura: { min: 20, max: 27 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 3, max: 5 }, temperatura: { min: 20, max: 29 }, humedad: null, perfil: "predefinido:girgola-rosa" },
    ],
    notas: {
      co2Alto: "Pies largos y sombreros pequeños.",
      luz: "Luz difusa unas 12 h al día; con poca luz pierde el color rosa.",
      dificultad: "fácil",
      otras: "Tropical: el frío daña el micelio, así que nada de nevera. Se estropea pronto después de cosechar.",
    },
  },
  {
    clave: "girgola-amarilla",
    nombre: "Gírgola amarilla",
    cientifico: "Pleurotus citrinopileatus",
    tipo: "seta",
    propia: false,
    receta: "predefinida:girgola-amarilla",
    fases: [
      { nombre: "Incubación", dias: { min: 10, max: 14 }, temperatura: { min: 24, max: 29 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 3, max: 5 }, temperatura: { min: 21, max: 27 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 3, max: 5 }, temperatura: { min: 21, max: 29 }, humedad: null, perfil: "predefinido:girgola-amarilla" },
    ],
    notas: {
      co2Alto: "Racimos con pies largos y sombreros pequeños.",
      luz: "Luz difusa unas 12 h al día; con poca luz el amarillo sale pálido.",
      dificultad: "fácil",
      otras: "Frágil: se cosecha joven y se estropea pronto.",
    },
  },
  {
    clave: "shiitake",
    nombre: "Shiitake",
    cientifico: "Lentinula edodes",
    tipo: "seta",
    propia: false,
    receta: "predefinida:shiitake",
    fases: [
      { nombre: "Incubación", dias: { min: 35, max: 70 }, temperatura: { min: 21, max: 27 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 5, max: 7 }, temperatura: { min: 10, max: 16 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 5, max: 8 }, temperatura: { min: 16, max: 21 }, humedad: null, perfil: "predefinido:shiitake" },
    ],
    notas: {
      co2Alto: "Pies largos y sombreros pequeños; tolera algo más de CO₂ que la gírgola.",
      luz: "Necesita luz durante el pardeado y para fructificar: luz difusa unas 12 h al día.",
      dificultad: "media",
      otras:
        "La incubación incluye el pardeado del bloque. Suele hacer falta un choque (remojo en agua fría o frío) para que salgan los primordios; las cepas de clima cálido fructifican a más temperatura.",
    },
  },
  {
    clave: "melena",
    nombre: "Melena de león",
    cientifico: "Hericium erinaceus",
    tipo: "seta",
    propia: false,
    receta: "predefinida:melena",
    fases: [
      { nombre: "Incubación", dias: { min: 14, max: 21 }, temperatura: { min: 21, max: 24 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 3, max: 5 }, temperatura: { min: 10, max: 16 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 4, max: 5 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: "predefinido:melena" },
    ],
    notas: {
      co2Alto: "Espinas cortas o ramificadas en forma de coral.",
      luz: "Poca luz basta.",
      dificultad: "media",
      otras: "Si el aire está seco, las espinas se ponen amarillas o marrones: mucha humedad.",
    },
  },
  {
    clave: "reishi",
    nombre: "Reishi",
    cientifico: "Ganoderma lucidum",
    tipo: "seta",
    propia: false,
    receta: "predefinida:reishi",
    fases: [
      { nombre: "Incubación", dias: { min: 14, max: 28 }, temperatura: { min: 21, max: 27 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 14, max: 28 }, temperatura: { min: 18, max: 29 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 45, max: 60 }, temperatura: { min: 21, max: 27 }, humedad: null, perfil: "predefinido:reishi" },
    ],
    notas: {
      co2Alto: "Crece en cuernos (antlers) sin sombrero; si se quiere el abanico, mucho aire fresco.",
      luz: "Necesita luz para formar el sombrero y orientarlo.",
      dificultad: "difícil",
      otras: "Fructificación lenta: tantas semanas en la caja dan tiempo a que aparezcan mohos.",
    },
  },
  {
    clave: "chopo",
    nombre: "Seta de chopo",
    cientifico: "Cyclocybe aegerita",
    tipo: "seta",
    propia: false,
    receta: "predefinida:chopo",
    fases: [
      { nombre: "Incubación", dias: { min: 20, max: 30 }, temperatura: { min: 21, max: 27 }, humedad: null, perfil: "predefinido:incubacion" },
      { nombre: "Primordios", dias: { min: 7, max: 10 }, temperatura: { min: 10, max: 16 }, humedad: null, perfil: null },
      { nombre: "Fructificación", dias: { min: 5, max: 8 }, temperatura: { min: 13, max: 18 }, humedad: null, perfil: "predefinido:chopo" },
    ],
    notas: {
      co2Alto: "Pies largos y finos, sombreros pequeños.",
      luz: "Luz difusa moderada.",
      dificultad: "media",
      otras: "También se la conoce como pioppino o Agrocybe aegerita.",
    },
  },
];

/** Las fases que piden menos temperatura de la que la caja consigue sola. */
export function fasesFrescas(especie: Pick<Especie, "fases">): FaseEspecie[] {
  return especie.fases.filter((f) => f.temperatura !== null && f.temperatura.min < TEMPERATURA_HABITACION_FRESCA_C);
}

/** `true` si pide menos de 15 °C en alguna fase: la caja no enfría. */
export function necesitaHabitacionFresca(especie: Pick<Especie, "fases">): boolean {
  return fasesFrescas(especie).length > 0;
}

/** Minúsculas, sin tildes y con los espacios recogidos, para comparar nombres. */
export function normalizarEspecie(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * La especie del catálogo que corresponde a lo escrito en el campo «especie» de un
 * cultivo: por nombre común, como «común (científico)» o por nombre científico, sin
 * distinguir mayúsculas ni tildes. `null` si no es ninguna: el campo es texto libre. El nombre
 * común va primero: una propia puede compartir el científico con una de serie (una copia).
 * Sin `catalogo`, solo las de serie; con las propias, `catalogoEspecies` (especies-propias.ts).
 */
export function buscarEspecie(texto: string | null | undefined, catalogo: readonly Especie[] = ESPECIES): Especie | null {
  const t = normalizarEspecie(texto ?? "");
  if (!t) return null;
  return (
    catalogo.find((e) => normalizarEspecie(e.nombre) === t) ??
    catalogo.find((e) => e.cientifico !== "" && normalizarEspecie(`${e.nombre} (${e.cientifico})`) === t) ??
    catalogo.find((e) => e.cientifico !== "" && normalizarEspecie(e.cientifico) === t) ??
    null
  );
}

/** Lo que se guarda en el campo «especie» de un cultivo al elegirla: las propias, por su nombre, que no se repite. */
export function textoDeEspecie(e: Pick<Especie, "propia" | "nombre" | "cientifico">): string {
  return e.propia ? e.nombre : e.cientifico;
}

export function especiesDeTipo(tipo: TipoCultivo, catalogo: readonly Especie[]): Especie[] {
  return catalogo.filter((e) => e.tipo === tipo);
}

/** «10-14», o «24» si los dos extremos coinciden. */
export function textoRango(r: Rango): string {
  const n = (v: number) => String(v).replace(".", ",");
  return r.min === r.max ? n(r.min) : `${n(r.min)}-${n(r.max)}`;
}

/** «fructifica a 10-21 °C» (o «cosecha a 18-24 °C»): la temperatura de su última fase; `null` si no la dice. */
export function textoUltimaFase(especie: Pick<Especie, "fases">): string | null {
  const f = especie.fases.at(-1);
  if (!f?.temperatura) return null;
  const nombre = normalizarEspecie(f.nombre) === "fructificacion" ? "fructifica" : f.nombre.toLowerCase();
  return `${nombre} a ${textoRango(f.temperatura)} °C`;
}

/** La especie que dice una receta, o `null` si no dice ninguna o la suya ya no está en el catálogo. */
export function especieDeReceta(receta: { especie: string | null }, catalogo: readonly Especie[]): Especie | null {
  return receta.especie === null ? null : (catalogo.find((e) => e.clave === receta.especie) ?? null);
}

/** La receta con la que empezar una especie: la suya de serie o, en una propia, la primera que la lleva. */
export function recetaDePartida<R extends { id: string; especie?: string | null }>(
  especie: Pick<Especie, "clave" | "receta"> | null,
  recetas: readonly R[],
): R | null {
  if (!especie) return null;
  return recetas.find((r) => r.id === especie.receta) ?? recetas.find((r) => r.especie === especie.clave) ?? null;
}

/**
 * Las recetas repartidas por especie, en el orden en que llegan (las predefinidas primero),
 * y las que no son de ninguna. Cada receta va con una sola especie, la que guarda.
 */
export function recetasPorEspecie<R extends { especie: string | null }>(
  recetas: readonly R[],
  catalogo: readonly Especie[],
): { porEspecie: Map<string, R[]>; sinEspecie: R[] } {
  const porEspecie = new Map<string, R[]>(catalogo.map((e) => [e.clave, []]));
  const sinEspecie: R[] = [];
  for (const r of recetas) ((r.especie !== null && porEspecie.get(r.especie)) || sinEspecie).push(r);
  return { porEspecie, sinEspecie };
}
