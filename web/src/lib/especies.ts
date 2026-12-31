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
// tiene que revisarlos antes de fiarse de ellos. Los de brotes, plantas y propagación salen de
// guías de extensión agraria: las siglas de los comentarios (USU-M, UKY-L…) son las de
// `web/README.md`, «Fuentes de los valores de plantas». No hay cifras de rendimiento: sin una
// fuente para cada una, mejor no ponerlas.

import type { Critico, MagnitudLimite } from "./limites-especie";
import type { TipoCultivo } from "./tipo-cultivo";

/** Por debajo de esta temperatura la caja no llega sola: calienta, pero sin un aparato de frío no enfría. */
export const TEMPERATURA_HABITACION_FRESCA_C = 15;

export type Dificultad = "fácil" | "media" | "difícil";
export const DIFICULTADES: readonly Dificultad[] = ["fácil", "media", "difícil"];

/** Un rango (mínimo y máximo): unos días orientativos, o el rango ideal de una magnitud. */
export interface Rango {
  min: number;
  max: number;
}

/**
 * Una fase de la especie: las que haga falta, con lo que se sepa de cada una (lo demás, `null`).
 * `temperatura` y `humedad` son su rango ideal. Lo demás de los límites (src/lib/limites-especie.ts)
 * es opcional y, si no se sabe, la clave no está: en las de serie solo va lo que tenga fuente citada.
 */
export interface FaseEspecie {
  nombre: string;
  /** Días orientativos. */
  dias: Rango | null;
  /** Temperatura ideal, en °C; la de día, si la de noche es otra (`temperatura_noche`). */
  temperatura: Rango | null;
  /** Humedad relativa ideal, en %. */
  humedad: Rango | null;
  /** Perfil sugerido: `predefinido:<clave>` o `propio:<id>`. */
  perfil: string | null;
  /** Temperatura ideal de noche, en °C, si es distinta de la de día. */
  temperatura_noche?: Rango | null;
  /** VPD ideal, en kPa. */
  vpd?: Rango | null;
  /** CO₂ ideal, en ppm. */
  co2?: Rango | null;
  /** Luz diaria (DLI) que pide, en mol·m⁻²·día⁻¹. */
  dli?: Rango | null;
  /** Horas de luz al día que pide. */
  horas_luz?: Rango | null;
  /** Lo que la daña, por magnitud: el mínimo, el máximo y los minutos que aguanta fuera. */
  criticos?: Partial<Record<MagnitudLimite, Critico>>;
  /** De dónde salen esas cifras. */
  fuente?: string;
}

export interface NotasEspecie {
  /** Cómo se nota que falta aire fresco (CO₂ alto). */
  co2Alto?: string;
  luz?: string;
  dificultad: Dificultad | null;
  /** Lo demás que conviene saber. */
  otras?: string;
  /**
   * Pide agua de pocas sales (destilada, de ósmosis o de lluvia): la niebla deja en sus hojas las
   * sales del agua. Si no la pide o no se sabe, la clave no está. Al ponerla en una caja que no
   * la declara se avisa, sin impedirlo (src/lib/agua-pocas-sales.ts).
   */
  aguaPocasSales?: boolean;
}

export interface Especie {
  /**
   * Clave estable, la que guarda cada receta (`recetas.especie`) y el ancla en `/recetas`
   * (`/recetas#girgola`; `/especies#girgola` lleva ahí). Las propias, `propia-<id>`.
   */
  clave: string;
  propia: boolean;
  nombre: string;
  /** Vacío si no se sabe (en las propias) o si la ficha vale para muchas especies (microgreens, esquejes…). */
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
/** Lo que se admite en los días y en la temperatura y la humedad ideales de una fase propia. */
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
  // --- Brotes: días tapados y hasta la siega, USU-M; temperatura, AB-M, UMD-M y USU-M; humedad,
  // AB-M y VT-M (40-70 %). A oscuras no se da: la guarda la bandeja tapada. ---
  {
    // Tapados 1-5 días (USU-M, VT-M) y siega a los 7-21 de sembrar (UMD-M, PSU-M).
    clave: "microgreens",
    nombre: "Microgreens",
    cientifico: "",
    tipo: "brotes",
    propia: false,
    receta: "predefinida:microgreens",
    fases: [
      { nombre: "A oscuras, con peso", dias: { min: 1, max: 5 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: "predefinido:brotes-oscuridad" },
      { nombre: "Luz", dias: { min: 5, max: 16 }, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
      { nombre: "Corte", dias: null, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
    ],
    notas: {
      luz: "Ninguna hasta que empujan la tapa; después, 12-18 h al día.",
      dificultad: "fácil",
      otras:
        "Vale para casi cualquier semilla de hoja (brócoli, kale, mostaza…): las lentas, como la albahaca o el cilantro, piden más días tapadas y tardan de dos a cuatro semanas. Usa semilla sin tratar, vendida para brotes, y riega por debajo.",
    },
  },
  {
    // Tapado 1-2 días y siega a los 8-12 (USU-M); 6-10 (VT-M).
    clave: "rabano",
    nombre: "Microgreens de rábano",
    cientifico: "Raphanus sativus",
    tipo: "brotes",
    propia: false,
    receta: "predefinida:rabano",
    fases: [
      { nombre: "A oscuras, con peso", dias: { min: 1, max: 2 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: "predefinido:brotes-oscuridad" },
      { nombre: "Luz", dias: { min: 5, max: 10 }, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
      { nombre: "Corte", dias: null, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
    ],
    notas: {
      luz: "12-18 h al día desde que se destapa.",
      dificultad: "fácil",
      otras: "El más rápido y el mejor para empezar. No hace falta remojar la semilla. La pelusa blanca de las raíces los primeros días no es moho.",
    },
  },
  {
    // Remojo de 6 h, tapado 3 días y siega a los 8-10 (USU-M); 7-10 (MSS-M).
    clave: "guisante",
    nombre: "Brotes de guisante",
    cientifico: "Pisum sativum",
    tipo: "brotes",
    propia: false,
    receta: "predefinida:guisante",
    fases: [
      { nombre: "A oscuras, con peso", dias: { min: 2, max: 4 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: "predefinido:brotes-oscuridad" },
      { nombre: "Luz", dias: { min: 4, max: 8 }, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
      { nombre: "Corte", dias: null, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
    ],
    notas: {
      luz: "12-18 h al día desde que se destapa.",
      dificultad: "fácil",
      otras: "Remoja la semilla de 6 a 12 h antes de sembrar. Si se deja crecer más, con dos pares de hojas, se corta como brote largo.",
    },
  },
  {
    // Remojo de 12 h, tapado 3 días y siega a los 9-10 (USU-M); 9-12 (VT-M).
    clave: "girasol",
    nombre: "Microgreens de girasol",
    cientifico: "Helianthus annuus",
    tipo: "brotes",
    propia: false,
    receta: "predefinida:girasol",
    fases: [
      { nombre: "A oscuras, con peso", dias: { min: 2, max: 4 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: "predefinido:brotes-oscuridad" },
      { nombre: "Luz", dias: { min: 5, max: 9 }, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
      { nombre: "Corte", dias: null, temperatura: { min: 18, max: 24 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:brotes-luz" },
    ],
    notas: {
      luz: "12-18 h al día desde que se destapa.",
      dificultad: "media",
      otras: "Remoja la semilla con cáscara de 6 a 12 h. El peso ayuda a que suelte la cáscara. Córtalo antes de que salgan las hojas verdaderas.",
    },
  },
  // --- Plantas. La fase sin días dura hasta el cierre. ---
  {
    // Germina en 3 días a 20 °C con más del 88 % de humedad, plántula 10 días, trasplante a los
    // 14-21 y cosecha 21-35 (30-40) después; 15-24 °C y 50-70 % (UKY-L).
    clave: "lechuga",
    nombre: "Lechuga",
    cientifico: "Lactuca sativa",
    tipo: "planta",
    propia: false,
    receta: "predefinida:lechuga",
    fases: [
      { nombre: "Germinación", dias: { min: 2, max: 4 }, temperatura: { min: 18, max: 22 }, humedad: { min: 80, max: 95 }, perfil: "predefinido:germinacion-templada" },
      { nombre: "Plántula", dias: { min: 10, max: 17 }, temperatura: { min: 15, max: 24 }, humedad: { min: 50, max: 70 }, perfil: "predefinido:lechuga" },
      { nombre: "Hoja", dias: { min: 21, max: 40 }, temperatura: { min: 15, max: 24 }, humedad: { min: 50, max: 70 }, perfil: "predefinido:lechuga" },
      { nombre: "Cosecha", dias: null, temperatura: { min: 15, max: 24 }, humedad: { min: 50, max: 70 }, perfil: "predefinido:lechuga" },
    ],
    notas: {
      luz: "Unas 16 h al día. La semilla también pide algo de luz: apenas se cubre.",
      dificultad: "fácil",
      otras: "Con más de 24 °C se espiga y amarga: la caja, sin un aparato de frío, no enfría, así que en verano cuesta. Los bordes quemados son falta de aire en movimiento, no de riego.",
    },
  },
  {
    // Germina en unos 6 días a 21 °C y tarda 6-8 semanas en ser un plantón hecho (SK-A). Crece
    // más cuanto más calor, hasta 29 °C (GG-A). Humedad: por debajo del 85 %, por el mildiu (RU-A).
    clave: "albahaca",
    nombre: "Albahaca",
    cientifico: "Ocimum basilicum",
    tipo: "planta",
    propia: false,
    receta: "predefinida:albahaca",
    fases: [
      { nombre: "Germinación", dias: { min: 5, max: 10 }, temperatura: { min: 21, max: 26 }, humedad: null, perfil: "predefinido:germinacion-calida" },
      { nombre: "Vegetativo", dias: { min: 35, max: 50 }, temperatura: { min: 20, max: 29 }, humedad: { min: 40, max: 75 }, perfil: "predefinido:albahaca" },
      { nombre: "Cortes", dias: null, temperatura: { min: 20, max: 29 }, humedad: { min: 40, max: 75 }, perfil: "predefinido:albahaca" },
    ],
    notas: {
      luz: "12-16 h al día.",
      dificultad: "fácil",
      otras: "El frío la ennegrece. Corta por encima de un par de hojas y quita los botones florales: así sigue dando hoja. Con la humedad por encima del 85 % le entra mildiu.",
    },
  },
  {
    // Germina en 7-10 días a 18-21 °C; primer corte a las 6-8 semanas y el segundo 10-14 días
    // después (JS-C). Temperatura: 13-21 °C (PSU-H); por encima de 24 se espiga.
    clave: "cilantro",
    nombre: "Cilantro",
    cientifico: "Coriandrum sativum",
    tipo: "planta",
    propia: false,
    receta: "predefinida:cilantro",
    fases: [
      { nombre: "Germinación", dias: { min: 7, max: 10 }, temperatura: { min: 18, max: 21 }, humedad: null, perfil: "predefinido:germinacion-templada" },
      { nombre: "Vegetativo", dias: { min: 42, max: 56 }, temperatura: { min: 15, max: 21 }, humedad: { min: 40, max: 75 }, perfil: "predefinido:cilantro" },
      { nombre: "Cortes", dias: null, temperatura: { min: 15, max: 21 }, humedad: { min: 40, max: 75 }, perfil: "predefinido:cilantro" },
    ],
    notas: {
      luz: "12-16 h al día.",
      dificultad: "media",
      otras: "Con calor florece y deja de dar hoja: elige una variedad lenta en espigarse y vuelve a sembrar cada 2-3 semanas. Se siembra donde va a quedarse: lleva mal el trasplante.",
    },
  },
  {
    // Nace en 8 días a 25 °C y en 12 a 20 (OSU-G); a 21-27 °C nace más semilla (NMSU-I). Trasplante
    // a las 6-8 semanas (NMSU-H), 8-10 (CL-S). Cuaje entre 16 y 32 °C; el fruto verde, a los
    // 45-55 días de la polinización (NMSU-H). Humedad: 75-80 % al germinar y 65-70 después (AB-P).
    clave: "guindilla",
    nombre: "Guindilla",
    cientifico: "Capsicum annuum",
    tipo: "planta",
    propia: false,
    receta: "predefinida:guindilla",
    fases: [
      { nombre: "Germinación", dias: { min: 8, max: 14 }, temperatura: { min: 21, max: 27 }, humedad: { min: 75, max: 80 }, perfil: "predefinido:germinacion-calida" },
      { nombre: "Vegetativo", dias: { min: 35, max: 60 }, temperatura: { min: 18, max: 29 }, humedad: { min: 50, max: 75 }, perfil: "predefinido:guindilla-vegetativo" },
      { nombre: "Floración y fruto", dias: null, temperatura: { min: 18, max: 29 }, humedad: { min: 50, max: 70 }, perfil: "predefinido:guindilla-floracion" },
    ],
    notas: {
      luz: "16-18 h de plantón; en floración no hay acuerdo: al menos 12 h.",
      dificultad: "difícil",
      otras:
        "Elige una variedad enana: tiene que caber bajo la luz. Por debajo de 16 °C o por encima de 32 se le cae la flor. Dentro de casa hay que mover las flores para que cuajen. El fruto verde tarda 45-55 días desde la flor.",
    },
  },
  // --- Propagación ---
  {
    // Raíz a los 10-14 días y fuera de la cama a los 21-28 en flor de Pascua (PU-E); de dos a
    // cuatro semanas según la especie. Endurecer, 7-10 días (MT-E). Humedad 90-95 % (MSU-E).
    clave: "esquejes",
    nombre: "Esquejes con cúpula",
    cientifico: "",
    tipo: "propagacion",
    propia: false,
    receta: "predefinida:esquejes",
    fases: [
      { nombre: "Enraizado con cúpula", dias: { min: 10, max: 28 }, temperatura: { min: 20, max: 25 }, humedad: { min: 90, max: 95 }, perfil: "predefinido:esquejes-enraizado" },
      { nombre: "Cúpula entreabierta", dias: { min: 3, max: 5 }, temperatura: { min: 20, max: 24 }, humedad: { min: 70, max: 85 }, perfil: "predefinido:esquejes-endurecer" },
      { nombre: "Sin cúpula", dias: { min: 4, max: 5 }, temperatura: { min: 20, max: 24 }, humedad: { min: 50, max: 70 }, perfil: "predefinido:esquejes-sin-cupula" },
      { nombre: "Listos para sacar", dias: null, temperatura: { min: 20, max: 24 }, humedad: { min: 50, max: 70 }, perfil: "predefinido:esquejes-sin-cupula" },
    ],
    notas: {
      luz: "Suave hasta que hay raíz; después, más cada pocos días.",
      dificultad: "media",
      otras:
        "Para esquejes tiernos de tallo (albahaca, menta, salvia…). Pasa de fase al ver raíz, no por el calendario: las leñosas, como el romero, tardan más. La temperatura es la del aire; el sustrato agradece un par de grados más.",
    },
  },
  {
    // De la siembra al trasplante, 3-10 semanas según la especie (CL-S). Endurecer, 1-3 semanas
    // (CU-S, USU-S, CL-S).
    clave: "semillero",
    nombre: "Plantel de semillero",
    cientifico: "",
    tipo: "propagacion",
    propia: false,
    receta: "predefinida:semillero",
    fases: [
      { nombre: "Germinación", dias: { min: 3, max: 14 }, temperatura: { min: 18, max: 24 }, humedad: null, perfil: "predefinido:germinacion-templada" },
      { nombre: "Plantón", dias: { min: 14, max: 56 }, temperatura: { min: 16, max: 21 }, humedad: { min: 40, max: 75 }, perfil: "predefinido:plantel" },
      { nombre: "Endurecimiento", dias: { min: 7, max: 21 }, temperatura: { min: 15, max: 20 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:plantel-endurecer" },
      { nombre: "Listos para trasplantar", dias: null, temperatura: { min: 15, max: 20 }, humedad: { min: 40, max: 70 }, perfil: "predefinido:plantel-endurecer" },
    ],
    notas: {
      luz: "12-18 h al día y cerca de las hojas: con poca, los plantones se ahílan.",
      dificultad: "fácil",
      otras:
        "Quita la tapa cuando haya nacido la mitad. De la siembra al trasplante, 3-5 semanas el calabacín, 5-7 la lechuga o la col, 6-8 el tomate y 8-10 el pimiento. Los de clima cálido germinan mejor con el perfil de germinación cálida.",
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
 * común va primero: una propia puede compartir el científico con una de serie (una copia). Con
 * el mismo nombre gana la propia: ya estaba cuando llegó la de serie, y sus cultivos la nombran.
 * Sin `catalogo`, solo las de serie; con las propias, `catalogoEspecies` (especies-propias.ts).
 */
export function buscarEspecie(texto: string | null | undefined, catalogo: readonly Especie[] = ESPECIES): Especie | null {
  const t = normalizarEspecie(texto ?? "");
  if (!t) return null;
  return (
    catalogo.find((e) => e.propia && normalizarEspecie(e.nombre) === t) ??
    catalogo.find((e) => normalizarEspecie(e.nombre) === t) ??
    catalogo.find((e) => e.cientifico !== "" && normalizarEspecie(`${e.nombre} (${e.cientifico})`) === t) ??
    catalogo.find((e) => e.cientifico !== "" && normalizarEspecie(e.cientifico) === t) ??
    null
  );
}

/** Lo que se guarda en el campo «especie» de un cultivo al elegirla: las propias y las que no tienen científico, por su nombre. */
export function textoDeEspecie(e: Pick<Especie, "propia" | "nombre" | "cientifico">): string {
  return e.propia || !e.cientifico ? e.nombre : e.cientifico;
}

/** Lo que se busca en «Especies y recetas»: un trozo del nombre común o del científico, y un tipo. */
export interface FiltroEspecies {
  texto: string;
  tipo: TipoCultivo | null;
}

/** Las especies que pasan el filtro, sin distinguir mayúsculas ni tildes; sin filtro, todas. */
export function filtrarEspecies(catalogo: readonly Especie[], { texto, tipo }: FiltroEspecies): Especie[] {
  const t = normalizarEspecie(texto);
  return catalogo.filter(
    (e) => (tipo === null || e.tipo === tipo) && (!t || [e.nombre, e.cientifico, `${e.nombre} (${e.cientifico})`].some((n) => normalizarEspecie(n).includes(t))),
  );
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
