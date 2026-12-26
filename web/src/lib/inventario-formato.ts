// Lo del inventario que también usa el navegador (los formularios): categorías, unidades,
// tipos de movimiento y cómo se escriben y se leen las cantidades. Sin base de datos ni nada
// de Node. Lo demás está en inventario.ts.

export const CATEGORIAS_INSUMO = {
  sustrato: "Sustrato",
  grano: "Grano e inóculo",
  semillas: "Semillas",
  nutrientes: "Nutrientes",
  macetas: "Macetas y bandejas",
  envases: "Bolsas y envases",
  filtros: "Filtros",
  atomizadores: "Atomizadores",
  limpieza: "Limpieza",
  // Lo que monta cada caja (placa, sensores, piezas de la composición): no se gasta. Sus
  // filas las lleva la web sola (src/lib/equipo.ts); sus existencias son los repuestos.
  equipo: "Equipo",
  otros: "Otros",
} as const;

export type CategoriaInsumo = keyof typeof CATEGORIAS_INSUMO;

export const UNIDADES_INSUMO = {
  g: "gramos",
  kg: "kilos",
  ml: "mililitros",
  l: "litros",
  unidades: "unidades",
} as const;

export type UnidadInsumo = keyof typeof UNIDADES_INSUMO;

/** La unidad junto a un campo, corta: «kg», «l», «ud.». */
export function abreviaturaUnidad(unidad: string | null | undefined): string {
  return unidad === "unidades" ? "ud." : (unidad ?? "");
}

/** Categorías que se gastan al empezar un cultivo (los filtros y los discos van por el mantenimiento). */
export const CATEGORIAS_DEL_CULTIVO: readonly CategoriaInsumo[] = [
  "sustrato",
  "grano",
  "semillas",
  "nutrientes",
  "macetas",
  "envases",
  "limpieza",
  "otros",
];

export type TipoMovimiento = "entrada" | "salida" | "ajuste";

export const TIPOS_MOVIMIENTO: Record<TipoMovimiento, string> = {
  entrada: "Entrada",
  salida: "Salida",
  ajuste: "Ajuste",
};

export const LONGITUD_INSUMO = { nombre: 80, notas: 500, motivo: 200 } as const;

/** Lo más que se apunta de una vez: más es casi seguro un error al escribir. */
export const CANTIDAD_MAXIMA = 1_000_000;

export function esCategoriaInsumo(v: unknown): v is CategoriaInsumo {
  return typeof v === "string" && Object.hasOwn(CATEGORIAS_INSUMO, v);
}

export function esUnidadInsumo(v: unknown): v is UnidadInsumo {
  return typeof v === "string" && Object.hasOwn(UNIDADES_INSUMO, v);
}

export function esTipoMovimiento(v: unknown): v is TipoMovimiento {
  return typeof v === "string" && Object.hasOwn(TIPOS_MOVIMIENTO, v);
}

const numero = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 3 });

/** «1,5 kg», «250 g», «1 unidad», «3 unidades». */
export function textoCantidad(cantidad: number, unidad: UnidadInsumo): string {
  if (unidad === "unidades") return Math.abs(cantidad) === 1 ? `${numero(cantidad)} unidad` : `${numero(cantidad)} unidades`;
  return `${numero(cantidad)} ${unidad}`;
}

/** «3,20» (sin moneda: el precio se pone en la que se use, como el de la energía). */
export function textoCoste(coste: number): string {
  return coste.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Lee una cantidad escrita a mano («1,5», «250», «0.5»): `null` si viene vacía y `NaN` si
 * no es un número no negativo.
 */
export function leerCantidad(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const t = String(v).trim().replace(/\s+/g, "");
  if (t === "") return null;
  if (!/^\d+([.,]\d+)?$/.test(t)) return NaN;
  return Number(t.replace(",", "."));
}


/** Insumos que sirven de repuesto para un mantenimiento: el filtro y los discos. */
export const REPUESTO_DE_MANTENIMIENTO: Partial<Record<string, CategoriaInsumo>> = {
  filtro: "filtros",
  discos: "atomizadores",
};

/**
 * Lo que propone gastar de cada insumo: la receta, para el sustrato el peso que se ha escrito y,
 * si solo hay un insumo de semillas que se pese, la semilla de todas las bandejas.
 */
export function propuestaDeGasto(
  insumos: { id: number; nombre: string; categoria: string; unidad: string }[],
  consumoReceta: { insumo_id: number; cantidad: number }[] | undefined,
  sustrato: string,
  sustratoG: string,
  semillaTotalG = 0,
): Record<number, number> {
  const propuesta: Record<number, number> = {};
  for (const g of consumoReceta ?? []) propuesta[g.insumo_id] = g.cantidad;
  const gramos = leerCantidad(sustratoG);
  if (gramos !== null && !Number.isNaN(gramos) && gramos > 0) {
    // El insumo del sustrato: el único de esa categoría que se pesa o el que comparte una
    // palabra con lo escrito en «Sustrato» («Paja pasteurizada» → «Paja picada»).
    const pesables = insumos.filter((i) => i.categoria === "sustrato" && (i.unidad === "g" || i.unidad === "kg"));
    const palabras = sustrato
      .toLocaleLowerCase("es")
      .split(/[^\p{L}]+/u)
      .filter((p) => p.length >= 4);
    const suyo =
      pesables.length === 1
        ? pesables[0]
        : pesables.find((i) => palabras.some((p) => i.nombre.toLocaleLowerCase("es").includes(p)));
    if (suyo) propuesta[suyo.id] = suyo.unidad === "kg" ? gramos / 1000 : gramos;
  }
  const semillas = insumos.filter((i) => i.categoria === "semillas" && (i.unidad === "g" || i.unidad === "kg"));
  if (semillaTotalG > 0 && semillas.length === 1) propuesta[semillas[0].id] = semillas[0].unidad === "kg" ? semillaTotalG / 1000 : semillaTotalG;
  return propuesta;
}

/** Los gramos de semilla de todas las bandejas, con lo escrito en los dos campos (sin número de bandejas, una). 0 si no vale. */
export function semillaTotal(semillaG: string, bandejas: string): number {
  const g = leerCantidad(semillaG);
  const n = /^[1-9]\d*$/.test(bandejas.trim()) ? Number(bandejas) : 1;
  return g !== null && g > 0 ? Math.round(g * n * 10) / 10 : 0;
}
