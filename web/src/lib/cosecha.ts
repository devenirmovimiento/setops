// Cuánto se ha cosechado: el peso, una cantidad con su unidad o las dos cosas. Los gramos van
// siempre en `anotaciones.peso_g`; lo que se cuenta («12 unidades», «3 manojos», «2 bandejas»),
// en `cantidad` y `unidad` (migración 57). Al sumar no se mezclan: los gramos por su lado y cada
// unidad por el suyo.
//
// Sin dependencias de la base ni de React: lo usan el servidor, los formularios y los tests.

import { textoMedidaCultivo, type CamposMedida } from "./medidas-cultivo";

/** En qué se cuenta una cosecha, además de en gramos. */
export type UnidadCosecha = "unidades" | "manojos" | "bandejas";

export const UNIDADES_COSECHA: Record<UnidadCosecha, { singular: string; plural: string }> = {
  unidades: { singular: "unidad", plural: "unidades" },
  manojos: { singular: "manojo", plural: "manojos" },
  bandejas: { singular: "bandeja", plural: "bandejas" },
};

/** Las unidades, en el orden en que se ofrecen y se enseñan sus totales. */
export const LISTA_UNIDADES_COSECHA = Object.keys(UNIDADES_COSECHA) as UnidadCosecha[];

export function esUnidadCosecha(v: unknown): v is UnidadCosecha {
  return typeof v === "string" && Object.hasOwn(UNIDADES_COSECHA, v);
}

/** Lo que dice una cosecha de cuánto fue. Las antiguas pueden no decir nada. */
export interface MedidaCosecha {
  peso_g: number | null;
  cantidad: number | null;
  unidad: UnidadCosecha | null;
}

/** Suma de lo contado en una unidad. */
export interface TotalUnidad {
  unidad: UnidadCosecha;
  cantidad: number;
}

/** «350 g» o «1,25 kg». */
export function gramos(g: number): string {
  return g >= 1000
    ? `${(g / 1000).toLocaleString("es-ES", { maximumFractionDigits: 2 })} kg`
    : `${g.toLocaleString("es-ES", { maximumFractionDigits: 1 })} g`;
}

/** «12 unidades», «1 manojo», «2,5 bandejas». */
export function textoCantidadCosecha(cantidad: number, unidad: UnidadCosecha): string {
  const nombre = UNIDADES_COSECHA[unidad];
  return `${cantidad.toLocaleString("es-ES", { maximumFractionDigits: 2 })} ${cantidad === 1 ? nombre.singular : nombre.plural}`;
}

/**
 * Lo que fue una cosecha, «350 g», «12 unidades» o «350 g, 3 manojos»; de una medida del cultivo
 * (src/lib/medidas-cultivo.ts), «Altura: 12,5 cm». `null` si no se midió.
 */
export function textoMedida(m: MedidaCosecha & CamposMedida, peso: (g: number) => string = gramos): string | null {
  const delCultivo = textoMedidaCultivo(m);
  if (delCultivo) return delCultivo;
  const partes = [
    m.peso_g === null ? null : peso(Number(m.peso_g)),
    m.cantidad === null || m.unidad === null ? null : textoCantidadCosecha(Number(m.cantidad), m.unidad),
  ].filter((p) => p !== null);
  return partes.length > 0 ? partes.join(", ") : null;
}

/** Suma por unidad, en el orden de siempre y solo las que tienen algo. */
export function sumarUnidades(medidas: Iterable<Pick<MedidaCosecha, "cantidad" | "unidad">>): TotalUnidad[] {
  const sumas = new Map<UnidadCosecha, number>();
  for (const m of medidas) {
    if (m.cantidad === null || m.unidad === null) continue;
    sumas.set(m.unidad, (sumas.get(m.unidad) ?? 0) + Number(m.cantidad));
  }
  return LISTA_UNIDADES_COSECHA.flatMap((unidad) => {
    const cantidad = sumas.get(unidad);
    return cantidad === undefined ? [] : [{ unidad, cantidad: Math.round(cantidad * 100) / 100 }];
  });
}

/** Lo sumado en una unidad (0 si nada), para las columnas de los CSV. */
export function totalDe(totales: readonly TotalUnidad[], unidad: UnidadCosecha): number {
  return totales.find((t) => t.unidad === unidad)?.cantidad ?? 0;
}

/** «1,2 kg y 12 unidades»: los totales de varias cosechas. Sin nada contado, los gramos («0 g»). */
export function textoTotales(total_g: number, porUnidad: readonly TotalUnidad[], peso: (g: number) => string = gramos): string {
  const partes = [
    ...(total_g > 0 || porUnidad.length === 0 ? [peso(total_g)] : []),
    ...porUnidad.map((t) => textoCantidadCosecha(t.cantidad, t.unidad)),
  ];
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/**
 * Lo mismo repartido entre los días de cultivo o entre sus plantas o bandejas; `null` si no hay
 * nada medido o entre qué repartir.
 */
export function textoReparto(total_g: number, porUnidad: readonly TotalUnidad[], entre: number | null): string | null {
  if (!entre || (total_g <= 0 && porUnidad.length === 0)) return null;
  return textoTotales(
    total_g / entre,
    porUnidad.map((t) => ({ unidad: t.unidad, cantidad: t.cantidad / entre })),
  );
}
