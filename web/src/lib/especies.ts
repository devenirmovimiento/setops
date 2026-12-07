// Catálogo de especies: la ficha de cada una con sus perfiles (src/lib/perfiles.ts), su
// receta de partida (src/lib/recetas.ts), los días orientativos de cada fase y notas de
// cultivo. Solo datos y funciones puras, sin base de datos: lo usan la página
// «Especies y recetas» (`/recetas`, que junta cada ficha con sus recetas), el formulario de
// alta de un cultivo (componente cliente) y los tests.
//
// Los rangos de temperatura y de días son los de la bibliografía que citan los perfiles
// (Stamets, *Growing Gourmet and Medicinal Mushrooms*, y guías de productores): son
// valores de partida a ajustar con cada cepa, sustrato y caja, y la persona que cultiva
// tiene que revisarlos antes de fiarse de ellos. No hay cifras de rendimiento: sin una
// fuente para cada una, mejor no ponerlas.

/** Por debajo de esta temperatura la caja no llega sola: calienta, pero no enfría. */
export const TEMPERATURA_HABITACION_FRESCA_C = 15;

export type Dificultad = "fácil" | "media" | "difícil";

/** Un rango orientativo (mínimo y máximo). */
export interface Rango {
  min: number;
  max: number;
}

/** Fases que distingue la bibliografía: colonización, formación de primordios y crecimiento. */
export interface FasesEspecie<T> {
  incubacion: T;
  primordios: T;
  fructificacion: T;
}

export interface Especie {
  /** Clave estable: ancla de la especie en `/recetas` (`/recetas#girgola`; `/especies#girgola` lleva ahí). */
  clave: string;
  nombre: string;
  cientifico: string;
  /** Ids de perfil: `predefinido:<clave>`. */
  perfiles: { incubacion: string; fructificacion: string };
  /** Id de la receta de partida: `predefinida:<clave>`. */
  receta: string;
  /** Días orientativos de cada fase. */
  dias: FasesEspecie<Rango>;
  /** Temperaturas de la bibliografía en cada fase, en °C. */
  temperatura: FasesEspecie<Rango>;
  notas: {
    /** Cómo se nota que falta aire fresco (CO₂ alto). */
    co2Alto: string;
    luz: string;
    dificultad: Dificultad;
    /** Lo demás que conviene saber. */
    otras?: string;
  };
}

export const ESPECIES: Especie[] = [
  {
    clave: "girgola",
    nombre: "Gírgola",
    cientifico: "Pleurotus ostreatus",
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:girgola" },
    receta: "predefinida:girgola",
    dias: { incubacion: { min: 12, max: 21 }, primordios: { min: 3, max: 5 }, fructificacion: { min: 4, max: 7 } },
    temperatura: {
      incubacion: { min: 24, max: 24 },
      primordios: { min: 10, max: 16 },
      fructificacion: { min: 10, max: 21 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:girgola-verano" },
    receta: "predefinida:girgola-verano",
    dias: { incubacion: { min: 10, max: 14 }, primordios: { min: 3, max: 5 }, fructificacion: { min: 3, max: 5 } },
    temperatura: {
      incubacion: { min: 24, max: 29 },
      primordios: { min: 18, max: 24 },
      fructificacion: { min: 18, max: 27 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:cardo" },
    receta: "predefinida:cardo",
    dias: { incubacion: { min: 12, max: 16 }, primordios: { min: 4, max: 5 }, fructificacion: { min: 4, max: 8 } },
    temperatura: {
      incubacion: { min: 24, max: 27 },
      primordios: { min: 10, max: 16 },
      fructificacion: { min: 15, max: 21 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:girgola-rosa" },
    receta: "predefinida:girgola-rosa",
    dias: { incubacion: { min: 10, max: 15 }, primordios: { min: 3, max: 5 }, fructificacion: { min: 3, max: 5 } },
    temperatura: {
      incubacion: { min: 24, max: 29 },
      primordios: { min: 20, max: 27 },
      fructificacion: { min: 20, max: 29 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:girgola-amarilla" },
    receta: "predefinida:girgola-amarilla",
    dias: { incubacion: { min: 10, max: 14 }, primordios: { min: 3, max: 5 }, fructificacion: { min: 3, max: 5 } },
    temperatura: {
      incubacion: { min: 24, max: 29 },
      primordios: { min: 21, max: 27 },
      fructificacion: { min: 21, max: 29 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:shiitake" },
    receta: "predefinida:shiitake",
    dias: { incubacion: { min: 35, max: 70 }, primordios: { min: 5, max: 7 }, fructificacion: { min: 5, max: 8 } },
    temperatura: {
      incubacion: { min: 21, max: 27 },
      primordios: { min: 10, max: 16 },
      fructificacion: { min: 16, max: 21 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:melena" },
    receta: "predefinida:melena",
    dias: { incubacion: { min: 14, max: 21 }, primordios: { min: 3, max: 5 }, fructificacion: { min: 4, max: 5 } },
    temperatura: {
      incubacion: { min: 21, max: 24 },
      primordios: { min: 10, max: 16 },
      fructificacion: { min: 18, max: 24 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:reishi" },
    receta: "predefinida:reishi",
    dias: { incubacion: { min: 14, max: 28 }, primordios: { min: 14, max: 28 }, fructificacion: { min: 45, max: 60 } },
    temperatura: {
      incubacion: { min: 21, max: 27 },
      primordios: { min: 18, max: 29 },
      fructificacion: { min: 21, max: 27 },
    },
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
    perfiles: { incubacion: "predefinido:incubacion", fructificacion: "predefinido:chopo" },
    receta: "predefinida:chopo",
    dias: { incubacion: { min: 20, max: 30 }, primordios: { min: 7, max: 10 }, fructificacion: { min: 5, max: 8 } },
    temperatura: {
      incubacion: { min: 21, max: 27 },
      primordios: { min: 10, max: 16 },
      fructificacion: { min: 13, max: 18 },
    },
    notas: {
      co2Alto: "Pies largos y finos, sombreros pequeños.",
      luz: "Luz difusa moderada.",
      dificultad: "media",
      otras: "También se la conoce como pioppino o Agrocybe aegerita.",
    },
  },
];

/** `true` si la bibliografía le pide menos de 15 °C en alguna fase: la caja no enfría. */
export function necesitaHabitacionFresca(especie: Pick<Especie, "temperatura">): boolean {
  const t = especie.temperatura;
  return Math.min(t.incubacion.min, t.primordios.min, t.fructificacion.min) < TEMPERATURA_HABITACION_FRESCA_C;
}

/** Minúsculas, sin tildes y con los espacios recogidos, para comparar nombres. */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * La especie del catálogo que corresponde a lo escrito en el campo «especie» de un
 * cultivo: por nombre común, por nombre científico o como «común (científico)», sin
 * distinguir mayúsculas ni tildes. `null` si no es ninguna: el campo es texto libre.
 */
export function buscarEspecie(texto: string | null | undefined): Especie | null {
  const t = normalizar(texto ?? "");
  if (!t) return null;
  return (
    ESPECIES.find((e) =>
      [e.nombre, e.cientifico, `${e.nombre} (${e.cientifico})`].some((n) => normalizar(n) === t),
    ) ?? null
  );
}

/** «10-14», o «24» si los dos extremos coinciden. */
export function textoRango(r: Rango): string {
  return r.min === r.max ? `${r.min}` : `${r.min}-${r.max}`;
}

/** Lo que hace falta de una receta para saber de qué especie es. */
interface RecetaConPerfiles {
  id: string;
  fases: readonly { perfil: string }[];
}

/**
 * La especie de una receta: aquella de la que es la receta de partida o, si no, la primera
 * del catálogo cuyo perfil de fructificación usa alguna de sus fases (una copia de «Gírgola»
 * sigue siendo de la gírgola). `null` si no usa el de ninguna: una receta con perfiles propios.
 * Es el mismo criterio con el que el asistente de alta recomienda recetas para una especie.
 */
export function especieDeReceta(receta: RecetaConPerfiles): Especie | null {
  return (
    ESPECIES.find((e) => e.receta === receta.id) ??
    ESPECIES.find((e) => receta.fases.some((f) => f.perfil === e.perfiles.fructificacion)) ??
    null
  );
}

/**
 * Las recetas repartidas por especie, en el orden en que llegan (las predefinidas primero),
 * y las que no son de ninguna. Cada receta va con una sola especie.
 */
export function recetasPorEspecie<R extends RecetaConPerfiles>(
  recetas: readonly R[],
): { porEspecie: Map<string, R[]>; sinEspecie: R[] } {
  const porEspecie = new Map<string, R[]>(ESPECIES.map((e) => [e.clave, []]));
  const sinEspecie: R[] = [];
  for (const r of recetas) {
    const e = especieDeReceta(r);
    if (e) porEspecie.get(e.clave)!.push(r);
    else sinEspecie.push(r);
  }
  return { porEspecie, sinEspecie };
}
