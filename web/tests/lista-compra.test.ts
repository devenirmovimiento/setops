// La lista de la compra en el navegador (src/lib/lista-compra.ts): el texto para copiarla o
// compartirla y lo marcado «en el carro» que se guarda en el dispositivo.

import { describe, expect, it } from "vitest";
import { alternarEnCarro, costeEstimado, leerEnCarro, textoCompra, type ArticuloCompra } from "@/lib/lista-compra";

const articulo = (id: number, datos: Partial<ArticuloCompra> = {}): ArticuloCompra => ({
  id,
  nombre: `Insumo ${id}`,
  unidad: "unidades",
  cantidad: 2,
  quedan: 1,
  precio: null,
  notas: "",
  tarea_id: null,
  ...datos,
});

describe("texto de la lista", () => {
  it("una línea por insumo, con lo que queda, lo que costaría y sus notas; lo del carro, marcado", () => {
    const lista = [articulo(1, { nombre: "Bolsas", cantidad: 7, quedan: 3, precio: 0.5, notas: "Tienda X" }), articulo(2, { nombre: "Paja", unidad: "kg", cantidad: 2.5, quedan: 1.5 })];
    expect(textoCompra(lista)).toBe("Lista de la compra\n- Bolsas: 7 unidades (quedan 3 unidades; unos 3,50; Tienda X)\n- Paja: 2,5 kg (quedan 1,5 kg)");
    expect(textoCompra(lista, new Set([2]))).toContain("- Paja: 2,5 kg (quedan 1,5 kg) (en el carro)");
    expect(textoCompra([])).toBe("No falta nada.");
  });

  it("el coste estimado sale del precio por unidad, redondeado a céntimos", () => {
    expect(costeEstimado({ cantidad: 3, precio: 0.333 })).toBe(1);
    expect(costeEstimado({ cantidad: 3, precio: null })).toBeNull();
  });
});

describe("lo marcado en el carro", () => {
  it("lee lo guardado sin fiarse: lo que no es una lista de enteros positivos, nada", () => {
    expect(leerEnCarro("[3,7,3]")).toEqual([3, 7]);
    expect(leerEnCarro('[1,"2",-3,1.5,null]')).toEqual([1]);
    expect(leerEnCarro("{}")).toEqual([]);
    expect(leerEnCarro("no es json")).toEqual([]);
    expect(leerEnCarro(null)).toEqual([]);
  });

  it("marca y desmarca, y olvida los que ya no están en la lista", () => {
    expect(alternarEnCarro([], 1, [1, 2])).toEqual([1]);
    expect(alternarEnCarro([1, 2], 1, [1, 2])).toEqual([2]);
    // El 9 ya se compró y salió de la lista: no se guarda más.
    expect(alternarEnCarro([9, 2], 1, [1, 2])).toEqual([2, 1]);
  });
});
