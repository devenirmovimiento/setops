// La lista de la compra en el navegador (componentes/lista-compra.tsx): lo que se marca «en el
// carro» mientras se compra, guardado en el dispositivo, y la lista como texto para copiarla o
// compartirla. Sin base de datos ni nada de Node: lo que falta lo calcula inventario.ts
// (`listaDeCompra`) y «comprado» lo apunta su acción (inventario/acciones.ts, `comprar`).

import { textoCantidad, textoCoste, type UnidadInsumo } from "./inventario-formato";

/** Un insumo de la lista, con lo que el navegador necesita para pintarlo. */
export interface ArticuloCompra {
  id: number;
  nombre: string;
  unidad: UnidadInsumo;
  /** Lo que falta para volver al mínimo: lo que se propone comprar. */
  cantidad: number;
  /** Lo que queda ahora. */
  quedan: number;
  /** Precio orientativo por unidad; `null` sin precio. */
  precio: number | null;
  notas: string;
  /** Su tarea de compra pendiente, si la hay. */
  tarea_id: number | null;
}

/** Lo que costaría, más o menos, comprar lo que falta; `null` sin precio. */
export function costeEstimado(a: Pick<ArticuloCompra, "cantidad" | "precio">): number | null {
  return a.precio === null ? null : Math.round(a.precio * a.cantidad * 100) / 100;
}

/**
 * La lista como texto, una línea por insumo: «- Bolsas: 7 unidades (quedan 3 unidades; unos
 * 3,50; Tienda X)». Los que ya están en el carro llevan «(en el carro)» al final.
 */
export function textoCompra(articulos: readonly ArticuloCompra[], enCarro: ReadonlySet<number> = new Set()): string {
  if (articulos.length === 0) return "No falta nada.";
  return [
    "Lista de la compra",
    ...articulos.map((a) => {
      const coste = costeEstimado(a);
      const extra = [`quedan ${textoCantidad(a.quedan, a.unidad)}`, coste !== null ? `unos ${textoCoste(coste)}` : "", a.notas].filter(Boolean);
      return `- ${a.nombre}: ${textoCantidad(a.cantidad, a.unidad)} (${extra.join("; ")})${enCarro.has(a.id) ? " (en el carro)" : ""}`;
    }),
  ].join("\n");
}

/** Clave de `localStorage` con los insumos marcados «en el carro» en este dispositivo. */
export const CLAVE_EN_CARRO = "setops_lista_compra";

/** Los id marcados desde lo guardado («[3,7]»); lo que no se entienda, ninguno. */
export function leerEnCarro(guardado: string | null | undefined): number[] {
  if (!guardado) return [];
  try {
    const v: unknown = JSON.parse(guardado);
    if (!Array.isArray(v)) return [];
    return [...new Set(v.filter((n): n is number => Number.isInteger(n) && n > 0))];
  } catch {
    return [];
  }
}

/**
 * Marca o desmarca un insumo, y de paso olvida los que ya no están en la lista (los comprados
 * que volvieron a su mínimo): lo guardado no crece sin fin.
 */
export function alternarEnCarro(marcados: readonly number[], id: number, enLaLista: readonly number[]): number[] {
  const vigentes = marcados.filter((m) => enLaLista.includes(m));
  return vigentes.includes(id) ? vigentes.filter((m) => m !== id) : [...vigentes, id];
}
