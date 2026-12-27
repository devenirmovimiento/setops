// Tipo de cultivo: qué se cultiva en términos de cómo se habla de ello y de qué módulos de la
// web le aplican. Es el único sitio que lo decide: los nombres visibles de cada tipo, su
// vocabulario (cómo se llama cada tanda de cosecha y cada clase de fase, en qué crece y de dónde sale) y los
// módulos que solo tienen sentido para algunos (la actividad del micelio y la eficiencia
// biológica son de setas). La interfaz pregunta aquí en vez de llevar los textos fijos; lo que
// no aplica a un tipo no se enseña (no «sin datos»: ausente).
//
// El tipo se guarda en `cultivos.tipo` y en `recetas.tipo` (migración 52); todo lo anterior
// es `seta`. Sin dependencias de la base ni de React: lo usan el servidor, los formularios
// del navegador y los tests.

import { CLASES_FASE, type ClaseFase } from "./clase-fase";
import type { UnidadCosecha } from "./cosecha";

export type TipoCultivo = "seta" | "planta" | "brotes" | "propagacion";

/** Los tipos, en el orden en que se ofrecen. */
export const TIPOS_CULTIVO: readonly TipoCultivo[] = ["seta", "planta", "brotes", "propagacion"];

/** El de todo lo que había antes de que hubiera tipos, y el que se supone si no se dice. */
export const TIPO_POR_DEFECTO: TipoCultivo = "seta";

export interface NombreTipo {
  /** «Planta», para el chip y los selectores. */
  nombre: string;
  /** «Plantas», para los filtros y los títulos. */
  plural: string;
  /** Qué entra en el tipo, para quien lo elige. */
  descripcion: string;
}

/** Los nombres visibles de cada tipo: solo se escriben aquí. */
export const NOMBRES_TIPO: Record<TipoCultivo, NombreTipo> = {
  seta: { nombre: "Seta", plural: "Setas", descripcion: "Hongos sobre sustrato: gírgola, shiitake, melena de león…" },
  planta: { nombre: "Planta", plural: "Plantas", descripcion: "Hortalizas y aromáticas, de la siembra o el trasplante a la cosecha." },
  brotes: { nombre: "Brotes", plural: "Brotes", descripcion: "Microgreens y germinados: ciclos cortos de una sola siega." },
  propagacion: { nombre: "Propagación", plural: "Propagación", descripcion: "Esquejes y plantel: enraizar y sacar plantones." },
};

export function esTipoCultivo(v: unknown): v is TipoCultivo {
  return typeof v === "string" && (TIPOS_CULTIVO as readonly string[]).includes(v);
}

/** El tipo que dice un valor cualquiera (un campo de formulario, una fila antigua); si no vale, el de por defecto. */
export function leerTipoCultivo(v: unknown): TipoCultivo {
  return esTipoCultivo(v) ? v : TIPO_POR_DEFECTO;
}

export function nombreTipo(tipo: TipoCultivo): string {
  return NOMBRES_TIPO[tipo].nombre;
}

/** Una palabra del vocabulario con lo que hace falta para concordarla. */
export interface Termino {
  singular: string;
  plural: string;
  femenino: boolean;
}

/** De qué manera procede un cultivo de otro (`RelacionOrigen` de src/lib/cultivos.ts). */
export type RelacionVocabulario = "inoculo" | "division" | "semilla" | "esqueje" | "trasplante";

export interface Vocabulario {
  /** Cada tanda de cosecha del mismo cultivo: «oleada» en setas, «corte» en plantas y brotes. */
  tanda: Termino;
  /** En qué crece: «sustrato» o «medio de cultivo». */
  sustrato: Termino;
  /** De qué sale: «inóculo», «semilla» o «planta madre». */
  inoculo: Termino;
  /** Cómo se dice que procede de otro cultivo de la web. */
  relaciones: Record<RelacionVocabulario, string>;
  /** Lo mismo en una palabra, delante de un cultivo en el árbol de su linaje («Inoculado: X»). */
  relacionesCortas: Record<RelacionVocabulario, string>;
  /** Las que se ofrecen en los formularios de este tipo, la más corriente primero. */
  relacionesOfrecidas: readonly RelacionVocabulario[];
  /** Lo que se cuenta de un cultivo para repartir su rendimiento («planta», «bandeja»); `null`: no se pregunta. */
  ejemplar: Termino | null;
  /** La unidad que se propone al contar una cosecha. */
  unidadCosecha: UnidadCosecha;
  /** Si se pregunta cuánta semilla lleva cada ejemplar (los gramos por bandeja de unos brotes). */
  pideSemilla: boolean;
  /** Cómo se pregunta de dónde sale: el título, las dos procedencias y para qué sirve decirlo. */
  origen: TextosOrigen;
  /**
   * Clases de fase en las que hay que darle luz si el perfil de la fase no lleva horario, que es el
   * que manda (src/lib/necesidades-receta.ts). En setas ninguna: les basta la luz difusa de la habitación.
   */
  clasesConLuz: readonly ClaseFase[];
  /** Qué es una tanda, en una frase, para la ayuda del rendimiento. */
  explicacionTanda: string;
  /** Cómo se llama cada clase de fase. */
  fases: Record<ClaseFase, NombreClase>;
  /** Ejemplos para los campos vacíos de los formularios. */
  ejemplos: {
    nombre: string;
    especie: string;
    sustrato: string;
    proveedor: string;
    lote: string;
    valoracion: string;
    /** Nombre de una receta propia. */
    receta: string;
    /** Etiquetas del diario, separadas por comas. */
    etiquetas: string;
    /** Qué se escribe en cada tipo de anotación del diario. */
    diario: { nota: string; fase: string; cosecha: string; incidencia: string };
  };
}

/** Los textos del campo «Origen» en un tipo de cultivo. */
export interface TextosOrigen {
  /** «Inóculo», «Semilla, esqueje o trasplante», «Planta madre». */
  titulo: string;
  /** Viene de otro cultivo de la web. */
  cultivo: string;
  /** Viene de fuera, descrito a mano. */
  lote: string;
  /** Qué enfermedad o fallo se sigue por el linaje. */
  aviso: string;
}

/** Cómo se llama en la interfaz una clase de fase (src/lib/clase-fase.ts) y qué fases son. */
export interface NombreClase {
  /** «Incubación», «Germinación»: el título de su columna en el tablero. */
  titulo: string;
  explicacion: string;
}

const SUSTRATO: Termino = { singular: "sustrato", plural: "sustratos", femenino: false };
const MEDIO: Termino = { singular: "medio de cultivo", plural: "medios de cultivo", femenino: false };
const CORTE: Termino = { singular: "corte", plural: "cortes", femenino: false };
const PLANTA: Termino = { singular: "planta", plural: "plantas", femenino: true };
const ESQUEJE: Termino = { singular: "esqueje o alvéolo", plural: "esquejes o alvéolos", femenino: false };
const BANDEJA: Termino = { singular: "bandeja", plural: "bandejas", femenino: true };

/** Las relaciones que se dicen igual en todos los tipos; `inoculo` depende de cada uno. */
const RELACIONES = { division: "División de", semilla: "Semilla de", esqueje: "Esqueje de", trasplante: "Trasplante de" } as const;
const RELACIONES_CORTAS = { division: "División", semilla: "De semilla", esqueje: "Esqueje", trasplante: "Trasplante" } as const;

/** El vocabulario de cada tipo: solo se escribe aquí. */
export const VOCABULARIO: Record<TipoCultivo, Vocabulario> = {
  seta: {
    tanda: { singular: "oleada", plural: "oleadas", femenino: true },
    sustrato: SUSTRATO,
    inoculo: { singular: "inóculo", plural: "inóculos", femenino: false },
    relaciones: { ...RELACIONES, inoculo: "Inoculado con" },
    relacionesCortas: { ...RELACIONES_CORTAS, inoculo: "Inoculado" },
    relacionesOfrecidas: ["inoculo", "division"],
    ejemplar: null,
    unidadCosecha: "unidades",
    pideSemilla: false,
    origen: { titulo: "Inóculo", cultivo: "Otro cultivo", lote: "Lote externo", aviso: "si uno se contamina, avisar de los que vienen del mismo" },
    clasesConLuz: [],
    explicacionTanda: "Una oleada es una tanda de setas: tras cosecharla, el sustrato descansa y vuelve a fructificar.",
    fases: {
      arranque: { titulo: "Incubación", explicacion: "El micelio coloniza el sustrato." },
      crecimiento: { titulo: "Crecimiento", explicacion: "Colonizado, antes de producir." },
      produccion: { titulo: "Fructificación", explicacion: "Inducción, primordios y oleadas." },
      reposo: { titulo: "Reposo", explicacion: "Entre oleadas: el bloque descansa y se rehidrata." },
      final: { titulo: "Cosechado", explicacion: "Bloque agotado o cosecha terminada, a la espera de cerrar el cultivo." },
    },
    ejemplos: {
      nombre: "Gírgola, lote 3", especie: "Pleurotus ostreatus", sustrato: "Paja pasteurizada", proveedor: "Micelios del Norte", lote: "Grano PO-2211, cepa HK35", valoracion: "Más renovación en la fructificación; el sustrato, algo más húmedo",
      receta: "Gírgola de invierno",
      etiquetas: "primordios, riego",
      diario: { nota: "Primordios en la cara norte del bloque", fase: "Fructificación", cosecha: "Racimos grandes, algo secos", incidencia: "Moho verde en una esquina; retirado" },
    },
  },
  planta: {
    tanda: CORTE,
    sustrato: MEDIO,
    inoculo: { singular: "semilla", plural: "semillas", femenino: true },
    relaciones: { ...RELACIONES, inoculo: "Semilla de" },
    relacionesCortas: { ...RELACIONES_CORTAS, inoculo: "De semilla" },
    relacionesOfrecidas: ["semilla", "esqueje", "trasplante", "division"],
    ejemplar: PLANTA,
    unidadCosecha: "unidades",
    pideSemilla: false,
    origen: { titulo: "Semilla, esqueje o trasplante", cultivo: "Otro cultivo", lote: "Comprado o de fuera", aviso: "si uno enferma, avisar de los que vienen del mismo" },
    clasesConLuz: ["crecimiento", "produccion"],
    explicacionTanda: "Un corte es una pasada de recolección: tras él, la planta rebrota o sigue madurando fruto.",
    fases: {
      arranque: { titulo: "Germinación", explicacion: "De la siembra a las primeras hojas." },
      crecimiento: { titulo: "Vegetativo", explicacion: "Crece en hoja y raíz." },
      produccion: { titulo: "Producción", explicacion: "Floración, fruto y cortes." },
      reposo: { titulo: "Reposo", explicacion: "Entre cortes: la planta rebrota." },
      final: { titulo: "Terminado", explicacion: "Último corte hecho, a la espera de cerrar el cultivo." },
    },
    ejemplos: {
      nombre: "Albahaca, lote 3", especie: "Ocimum basilicum", sustrato: "Fibra de coco y perlita", proveedor: "Semillas del Valle", lote: "Sobre 2026-04, genovesa", valoracion: "Trasplantar antes; más luz en el vegetativo",
      receta: "Albahaca de invierno",
      etiquetas: "riego, poda",
      diario: { nota: "Tercer par de hojas; despuntadas", fase: "Vegetativo", cosecha: "Hojas grandes, dos plantas sin tocar", incidencia: "Pulgón en el envés de dos hojas; retiradas" },
    },
  },
  brotes: {
    tanda: CORTE,
    sustrato: MEDIO,
    inoculo: { singular: "semilla", plural: "semillas", femenino: true },
    relaciones: { ...RELACIONES, inoculo: "Semilla de" },
    relacionesCortas: { ...RELACIONES_CORTAS, inoculo: "De semilla" },
    relacionesOfrecidas: ["semilla", "trasplante", "division"],
    ejemplar: BANDEJA,
    unidadCosecha: "bandejas",
    pideSemilla: true,
    origen: { titulo: "Semilla", cultivo: "Otro cultivo", lote: "Lote de semilla", aviso: "si uno enferma, avisar de los que vienen del mismo" },
    clasesConLuz: ["crecimiento", "produccion"],
    explicacionTanda: "Un corte es cada siega de la bandeja; lo normal en brotes es que haya uno solo.",
    fases: {
      arranque: { titulo: "Germinación", explicacion: "La semilla germina, normalmente a oscuras." },
      crecimiento: { titulo: "Crecimiento", explicacion: "Con luz, hasta la altura de siega." },
      produccion: { titulo: "Cosecha", explicacion: "Lista para segar." },
      reposo: { titulo: "Reposo", explicacion: "Entre cortes: la bandeja rebrota." },
      final: { titulo: "Terminado", explicacion: "Bandeja segada, a la espera de cerrar el cultivo." },
    },
    ejemplos: {
      nombre: "Rabanito, bandeja 3", especie: "Raphanus sativus", sustrato: "Manta de cáñamo", proveedor: "Semillas del Valle", lote: "Saco 2026-04, rabanito rosa", valoracion: "Menos semilla por bandeja; un día más a oscuras",
      receta: "Rabanito, un día más a oscuras",
      etiquetas: "riego, destapado",
      diario: { nota: "Destapada: cotiledones amarillos, aún sin verdear", fase: "Luz", cosecha: "Tallo tieso, siega pareja", incidencia: "Moho en una esquina de la bandeja; retirada" },
    },
  },
  propagacion: {
    tanda: { singular: "tanda", plural: "tandas", femenino: true },
    sustrato: MEDIO,
    inoculo: { singular: "planta madre", plural: "plantas madre", femenino: true },
    relaciones: { ...RELACIONES, inoculo: "Esqueje de" },
    relacionesCortas: { ...RELACIONES_CORTAS, inoculo: "Esqueje" },
    relacionesOfrecidas: ["esqueje", "semilla", "trasplante", "division"],
    ejemplar: ESQUEJE,
    unidadCosecha: "unidades",
    pideSemilla: false,
    origen: { titulo: "Planta madre", cultivo: "Un cultivo de la web", lote: "Una planta de fuera", aviso: "si uno enferma, avisar de los que vienen del mismo" },
    clasesConLuz: ["arranque", "crecimiento", "produccion"],
    explicacionTanda: "Una tanda es cada grupo de esquejes o plantones que se saca ya enraizado.",
    fases: {
      arranque: { titulo: "Enraizado", explicacion: "El esqueje echa raíz o la semilla germina." },
      crecimiento: { titulo: "Crecimiento", explicacion: "El plantón coge fuerza." },
      produccion: { titulo: "Listos para sacar", explicacion: "Plantones que ya se pueden trasplantar." },
      reposo: { titulo: "Reposo", explicacion: "Entre tandas." },
      final: { titulo: "Terminado", explicacion: "Plantones fuera, a la espera de cerrar el cultivo." },
    },
    ejemplos: {
      nombre: "Romero, esquejes 3", especie: "Salvia rosmarinus", sustrato: "Turba y perlita", proveedor: "Vivero del Valle", lote: "Madre del invernadero, bancal 2", valoracion: "Esquejes más cortos; más humedad en el enraizado",
      receta: "Esquejes de otoño",
      etiquetas: "enraizado, riego",
      diario: { nota: "Los primeros con raíz por debajo del alvéolo", fase: "Cúpula entreabierta", cosecha: "Enraizados, los más grandes", incidencia: "Tres esquejes mustios; retirados" },
    },
  },
};

/** Las clases de fase cuando se habla de tipos que no las llaman igual. */
const CLASES_COMUNES: Record<ClaseFase, NombreClase> = {
  arranque: { titulo: "Arranque", explicacion: "Incubación, germinación o enraizado." },
  crecimiento: { titulo: "Crecimiento", explicacion: "Desarrollo antes de producir." },
  produccion: { titulo: "Producción", explicacion: "Fructificación, floración o cosecha." },
  reposo: { titulo: "Reposo", explicacion: "Entre una cosecha y la siguiente." },
  final: { titulo: "Final", explicacion: "Agotado o terminado, a la espera de cerrar el cultivo." },
};

/**
 * Las clases de fase por las que pasa normalmente un cultivo de cada tipo: sus columnas del
 * tablero están siempre, aunque no haya ninguno en ellas. Las demás, solo si hacen falta.
 */
export const CLASES_HABITUALES: Record<TipoCultivo, readonly ClaseFase[]> = {
  seta: ["arranque", "produccion", "reposo", "final"],
  planta: ["arranque", "crecimiento", "produccion", "final"],
  brotes: ["arranque", "crecimiento", "produccion", "final"],
  propagacion: ["arranque", "crecimiento", "final"],
};

export function vocabulario(tipo: TipoCultivo): Vocabulario {
  return VOCABULARIO[tipo];
}

/** «Incubación» en setas, «Germinación» en plantas: una clase de fase en palabras de un tipo. */
export function nombreClase(tipo: TipoCultivo, clase: ClaseFase): string {
  return VOCABULARIO[tipo].fases[clase].titulo;
}

/**
 * El vocabulario para hablar de varios cultivos a la vez (una comparación, un tablero): el de
 * su tipo si todos son del mismo; con tipos mezclados, el de la mayoría de tandas que coinciden
 * o, si no coinciden, uno neutro («tanda», «medio de cultivo»; cada clase de fase, por su
 * nombre si todos la llaman igual y, si no, por el genérico: «Arranque»). Sin cultivos, el de setas.
 */
export function vocabularioComun(tipos: Iterable<TipoCultivo>): Vocabulario {
  const distintos = [...new Set(tipos)];
  if (distintos.length === 0) return VOCABULARIO[TIPO_POR_DEFECTO];
  if (distintos.length === 1) return VOCABULARIO[distintos[0]];
  const primero = VOCABULARIO[distintos[0]];
  const mismaTanda = distintos.every((t) => VOCABULARIO[t].tanda.singular === primero.tanda.singular);
  const mismoSustrato = distintos.every((t) => VOCABULARIO[t].sustrato.singular === primero.sustrato.singular);
  const mismoInoculo = distintos.every((t) => VOCABULARIO[t].inoculo.singular === primero.inoculo.singular);
  return {
    tanda: mismaTanda ? primero.tanda : { singular: "tanda", plural: "tandas", femenino: true },
    sustrato: mismoSustrato ? primero.sustrato : MEDIO,
    inoculo: mismoInoculo ? primero.inoculo : { singular: "origen", plural: "orígenes", femenino: false },
    relaciones: mismoInoculo ? primero.relaciones : { ...RELACIONES, inoculo: "Sale de" },
    relacionesCortas: mismoInoculo ? primero.relacionesCortas : { ...RELACIONES_CORTAS, inoculo: "Sale de" },
    relacionesOfrecidas: primero.relacionesOfrecidas,
    ejemplar: distintos.every((t) => VOCABULARIO[t].ejemplar === primero.ejemplar) ? primero.ejemplar : null,
    unidadCosecha: primero.unidadCosecha,
    pideSemilla: distintos.every((t) => VOCABULARIO[t].pideSemilla),
    origen: { ...primero.origen, titulo: "Origen" },
    clasesConLuz: primero.clasesConLuz,
    explicacionTanda: mismaTanda ? primero.explicacionTanda : "Una tanda es cada vez que el mismo cultivo vuelve a dar cosecha.",
    fases: Object.fromEntries(
      CLASES_FASE.map((c) => {
        const { titulo } = primero.fases[c];
        const igual = distintos.every((t) => VOCABULARIO[t].fases[c].titulo === titulo);
        return [c, igual ? { ...CLASES_COMUNES[c], titulo } : CLASES_COMUNES[c]];
      }),
    ) as Record<ClaseFase, NombreClase>,
    ejemplos: primero.ejemplos,
  };
}

/**
 * Una relación con las que ofrece un tipo: la misma si la ofrece; si no, su equivalente. Antes de
 * que hubiera `semilla` y `esqueje`, plantas y propagación los guardaban como `inoculo`, que ya
 * se leía «Semilla de» o «Esqueje de»: su equivalente es la primera de la lista.
 */
export function relacionDeTipo(tipo: TipoCultivo, relacion: RelacionVocabulario): RelacionVocabulario {
  const { relacionesOfrecidas } = VOCABULARIO[tipo];
  return relacionesOfrecidas.includes(relacion) ? relacion : relacionesOfrecidas[0];
}

/** «Oleada» con la primera en mayúscula. */
export function mayuscula(texto: string): string {
  return texto.charAt(0).toLocaleUpperCase("es-ES") + texto.slice(1);
}

/** «Oleada 2» / «Corte 2», o «Sin oleada» para las cosechas que no la llevan. */
export function nombreTanda(t: Termino, numero: number | null): string {
  return numero === null ? `Sin ${t.singular}` : `${mayuscula(t.singular)} ${numero}`;
}

/** «última oleada» / «último corte». */
export function ultimaTanda(t: Termino): string {
  return `${t.femenino ? "última" : "último"} ${t.singular}`;
}

/** «la 2» / «el 2»: una tanda por su número, ya nombrada antes. */
export function laTanda(t: Termino, numero: number): string {
  return `${t.femenino ? "la" : "el"} ${numero}`;
}

/** «una segunda oleada» / «un segundo corte». */
export function segundaTanda(t: Termino): string {
  return t.femenino ? `una segunda ${t.singular}` : `un segundo ${t.singular}`;
}

/** «Otra oleada» / «Otro corte»: el nombre de la rama que vuelve a producir. */
export function otraTanda(t: Termino): string {
  return `${t.femenino ? "Otra" : "Otro"} ${t.singular}`;
}

/** «la oleada» / «el corte» / «la semilla». */
export function conArticulo(t: Termino): string {
  return `${t.femenino ? "la" : "el"} ${t.singular}`;
}

/** Los errores al apuntar la tanda de una cosecha, con el nombre que tiene en cada tipo. */
export function erroresTanda(t: Termino): { soloCosechas: string; noEntera: string; saltada: (siguiente: number) => string } {
  const tanda = mayuscula(conArticulo(t));
  return {
    soloCosechas: `${tanda} solo se apunta en las cosechas.`,
    noEntera: `${tanda} tiene que ser un número entero desde 1.`,
    saltada: (siguiente) => `${tanda} no puede saltarse números: ${t.femenino ? "la" : "el"} siguiente es ${laTanda(t, siguiente)}.`,
  };
}

/** «del sustrato» / «de la semilla». */
export function deTermino(t: Termino): string {
  return t.femenino ? `de la ${t.singular}` : `del ${t.singular}`;
}

/** Módulos de la web que no valen para todos los tipos. */
export type ModuloCultivo =
  /** Actividad del micelio: la subida del CO₂ con el ventilador parado (src/lib/micelio.ts). */
  | "micelio"
  /** Eficiencia biológica: gramos cosechados por cada 100 g de sustrato seco. */
  | "eficiencia";

/** Qué módulos aplican a cada tipo: solo se escribe aquí. */
export const MODULOS_TIPO: Record<TipoCultivo, Record<ModuloCultivo, boolean>> = {
  seta: { micelio: true, eficiencia: true },
  planta: { micelio: false, eficiencia: false },
  brotes: { micelio: false, eficiencia: false },
  propagacion: { micelio: false, eficiencia: false },
};

/** Si un módulo aplica a un cultivo de ese tipo. Lo que no aplica no se enseña. */
export function aplicaModulo(tipo: TipoCultivo, modulo: ModuloCultivo): boolean {
  return MODULOS_TIPO[tipo][modulo];
}

/** Si un módulo aplica a alguno de varios cultivos (una columna de una tabla que los mezcla). */
export function aplicaModuloAAlguno(tipos: Iterable<TipoCultivo>, modulo: ModuloCultivo): boolean {
  for (const t of tipos) if (MODULOS_TIPO[t][modulo]) return true;
  return false;
}

// --- Textos de ayuda (el glosario, src/lib/glosario.ts) ---------------------------------------

/** «plantas y brotes»: los tipos que comparten algo, en una lista para una frase. */
function listaDeTipos(tipos: readonly TipoCultivo[]): string {
  const nombres = tipos.map((t) => NOMBRES_TIPO[t].plural.toLowerCase());
  return nombres.length <= 1 ? nombres.join("") : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

/** Los tipos agrupados por cómo llaman a un término: `[["corte", ["planta", "brotes"]], …]`, sin el de setas. */
function otrosNombres(termino: "tanda" | "sustrato" | "inoculo"): [string, TipoCultivo[]][] {
  const propio = VOCABULARIO[TIPO_POR_DEFECTO][termino].singular;
  const grupos = new Map<string, TipoCultivo[]>();
  for (const t of TIPOS_CULTIVO) {
    const nombre = VOCABULARIO[t][termino].singular;
    if (nombre === propio) continue;
    grupos.set(nombre, [...(grupos.get(nombre) ?? []), t]);
  }
  return [...grupos];
}

/** «En plantas y brotes se llama «corte»; en propagación, «tanda».» */
export function fraseOtrosNombres(termino: "tanda" | "sustrato" | "inoculo"): string {
  const grupos = otrosNombres(termino);
  if (grupos.length === 0) return "";
  return `${grupos.map(([nombre, tipos], i) => (i === 0 ? `En ${listaDeTipos(tipos)} se llama «${nombre}»` : `en ${listaDeTipos(tipos)}, «${nombre}»`)).join("; ")}.`;
}

/** «Solo en los cultivos de setas.»: a qué tipos aplica un módulo. */
export function fraseSoloEn(modulo: ModuloCultivo): string {
  const con = TIPOS_CULTIVO.filter((t) => MODULOS_TIPO[t][modulo]);
  return con.length === TIPOS_CULTIVO.length ? "" : `Solo en los cultivos de ${listaDeTipos(con)}: en los demás tipos no se enseña.`;
}

/** Qué cambia con el tipo, para la entrada «Tipo de cultivo» del glosario. */
export function explicacionTipos(): string {
  const tipos = TIPOS_CULTIVO.map((t) => `${NOMBRES_TIPO[t].nombre.toLowerCase()} (${NOMBRES_TIPO[t].descripcion.replace(/\.$/, "").toLowerCase()})`).join("; ");
  const setas = VOCABULARIO[TIPO_POR_DEFECTO];
  return [
    `Hay ${TIPOS_CULTIVO.length}: ${tipos}.`,
    "Con el tipo cambian las palabras respecto a las de las setas.",
    ...(["tanda", "sustrato", "inoculo"] as const).map((t) => `${mayuscula(conArticulo(setas[t]))}: ${fraseOtrosNombres(t).replace(/^E/, "e")}`),
    "La actividad del micelio y la eficiencia biológica solo salen en los cultivos de setas. El tipo se puede corregir en los ajustes del cultivo sin perder nada de lo anotado.",
  ].join(" ");
}
