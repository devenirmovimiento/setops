// «Estaciones» en tarjetas o en tabla (src/lib/lista-estaciones.ts): la forma de partida según
// cuántas cajas hay, lo que se recuerda, los límites y los enlaces de la barra de selección, y
// la tabla (componentes/tabla-estaciones.tsx): orden, búsqueda, filtro y páginas.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

import { TablaEstaciones, type FilaEstacion } from "@/app/componentes/tabla-estaciones";
import { CONSIGNAS, ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";
import { ACCIONES_SELECCION, leerForma, motivoAccion, textoSeleccion } from "@/lib/lista-estaciones";
import { UMBRAL_TABLA } from "@/lib/umbrales-cajas";

const accion = (id: string) => ACCIONES_SELECCION.find((a) => a.id === id)!;

describe("leerForma", () => {
  it("con pocas cajas parte en tarjetas y con más de ocho en tabla", () => {
    expect(UMBRAL_TABLA).toBe(8);
    expect(leerForma(undefined, undefined, 8)).toEqual({ forma: "tarjetas", elegida: false });
    expect(leerForma(undefined, undefined, 9)).toEqual({ forma: "tabla", elegida: false });
  });

  it("manda la dirección, después lo recordado; lo que no entiende se ignora", () => {
    expect(leerForma("tabla", "tarjetas", 2)).toEqual({ forma: "tabla", elegida: true });
    expect(leerForma(undefined, "tarjetas", 30)).toEqual({ forma: "tarjetas", elegida: false });
    expect(leerForma("mosaico", "x", 30)).toEqual({ forma: "tabla", elegida: false });
  });
});

describe("la barra de selección", () => {
  it("compara de dos a cuatro y lleva a las gráficas de una a cuarenta", () => {
    const puede = (id: string) => [0, 1, 2, 4, 5, 6, 7, 40, 41].filter((n) => motivoAccion(accion(id), n) === null);
    expect(puede("comparar")).toEqual([2, 4]);
    expect(puede("graficas")).toEqual([1, 2, 4, 5, 6, 7, 40]);
    expect(motivoAccion(accion("comparar"), 5)).toBe("Para comparar, como mucho 4.");
    expect(motivoAccion(accion("comparar"), 1)).toBe("Para comparar hacen falta al menos 2.");
  });

  it("comparar conserva la tabla, y la zona solo si están todas en ella", () => {
    const donde = { parametros: { orden: "co2", zona: "3" }, aLaVista: [1, 2] };
    expect(accion("comparar").href([1, 2], donde)).toBe("/estaciones?orden=co2&zona=3&cajas=1%2C2#comparar");
    expect(accion("comparar").href([1, 9], donde)).toBe("/estaciones?orden=co2&cajas=1%2C9#comparar");
    expect(accion("graficas").href([1, 9], donde)).toBe("/graficas?e=1%2C9");
  });

  it("dice cuántas hay y cuántas no se ven", () => {
    expect(textoSeleccion(1)).toBe("1 caja elegida");
    expect(textoSeleccion(3, 2)).toBe("3 cajas elegidas (2 fuera de esta página)");
  });
});

describe("TablaEstaciones", () => {
  const fila = (id: number, nombre: string, mas: Partial<FilaEstacion> = {}): FilaEstacion => ({
    id,
    nombre,
    zona: null,
    ordenZona: null,
    conexion: "conectada",
    general: { nivel: "bien", texto: "En orden", motivos: [], detalles: [] },
    resumen: "bien",
    estado: ESTADO,
    consignas: CONSIGNAS,
    cultivos: [],
    alertas: 0,
    firmware: "0.32.0",
    ultimaLectura: 1000,
    ...mas,
  });
  const FILAS = [
    fila(1, "caja1", { firmware: "0.9.0", zona: "Sala", ordenZona: 1 }),
    fila(2, "caja2", { resumen: "sin-conexion", conexion: "desconectada", alertas: 1, ultimaLectura: 400 }),
    fila(3, "caja3", { resumen: "incidencia", alertas: 3, zona: "Laboratorio", ordenZona: 0 }),
    fila(4, "caja10", { firmware: null, ultimaLectura: null }),
  ];
  const pintar = (parametros: Record<string, string> = {}, mas: { conZonas?: boolean; elegidas?: number[] } = {}) =>
    renderToStaticMarkup(
      createElement(TablaEstaciones, { filas: FILAS, todas: [1, 2, 3, 4], conZonas: true, ruta: "/estaciones", parametros, ahora_s: 1000, zonaHoraria: "Europe/Madrid", ...mas }),
    );
  const orden = (html: string) => [...html.matchAll(/data-fila-caja="(\d+)"/g)].map((m) => Number(m[1]));

  it("de partida, por gravedad; y se ordena por cualquier columna, con lo que no tiene valor al final", () => {
    expect(orden(pintar())).toEqual([3, 2, 1, 4]);
    expect(orden(pintar({ orden: "caja" }))).toEqual([1, 2, 3, 4]);
    expect(orden(pintar({ orden: "zona" }))).toEqual([3, 1, 2, 4]);
    // Las versiones, por sus números: la 0.9.0 es anterior a la 0.32.0.
    expect(orden(pintar({ orden: "firmware" }))).toEqual([1, 2, 3, 4]);
    expect(orden(pintar({ orden: "alertas" }))).toEqual([3, 2, 1, 4]);
    expect(orden(pintar({ orden: "lectura.asc" }))).toEqual([2, 1, 3, 4]);
    // La que no responde no enseña su última cifra ni ordena por ella.
    expect(orden(pintar({ orden: "humedad" })).at(-1)).toBe(2);
    const ordenables = [...pintar().matchAll(/<th[^>]*data-columna="(\w+)"[^>]*><a /g)].map((m) => m[1]);
    expect(ordenables).toEqual(["estado", "caja", "zona", "humedad", "co2", "temperatura", "cultivos", "alertas", "firmware", "lectura"]);
  });

  it("busca por nombre, filtra por estado y pagina", () => {
    expect(orden(pintar({ buscar: "CAJA1" }))).toEqual([1, 4]);
    expect(orden(pintar({ "filtro-estado": "sin-conexion" }))).toEqual([2]);
    expect(pintar({ buscar: "nada" })).toContain('data-tabla-vacia="filtro"');
    expect(pintar({ por: "10" })).toContain("Del 1 al 4 de 4");
  });

  it("sin zonas creadas no hay columna de zona", () => {
    expect(pintar({}, { conZonas: false })).not.toContain('data-columna="zona"');
  });

  it("las cajas de la dirección vienen marcadas, y las que no se ven cuentan", () => {
    const html = pintar({ buscar: "caja2" }, { elegidas: [1, 2] });
    expect(html).toMatch(/<input(?=[^>]*checked="")[^>]*data-elegir-caja="2"/);
    expect(html).toContain('data-barra-seleccion="2"');
    expect(html).toContain("2 cajas elegidas (1 fuera de esta página)");
  });
});
