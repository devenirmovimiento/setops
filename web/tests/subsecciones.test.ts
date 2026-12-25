// Secciones y subsecciones (web/README.md): sin conmutador «Día a día / En profundidad»;
// cada sección enseña primero lo del día a día y lleva lo demás a sus subsecciones. La
// cabecera reutilizable con sus pestañas, el constructor de enlaces y la portada de
// estaciones (lo del día a día) frente a la subsección «Diagnóstico» de una estación.

import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const peticion = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  cabeceras: new Headers(),
  puestas: [] as { nombre: string; valor: string; opciones: Record<string, unknown> }[],
  revalidadas: [] as unknown[][],
  redirecciones: [] as string[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
      peticion.puestas.push({ nombre, valor, opciones });
      peticion.cookies.set(nombre, valor);
    },
    delete: (nombre: string) => peticion.cookies.delete(nombre),
  }),
  headers: async () => peticion.cabeceras,
}));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => peticion.revalidadas.push(args) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (destino: string) => {
    peticion.redirecciones.push(destino);
    throw new Error(`NEXT_REDIRECT ${destino}`);
  },
}));
// La portada no sondea nada: cada estación sale conectada con un estado del simulador.
vi.mock("@/lib/recolector", async (original) => {
  const { EstacionSimulada } = await import("../simulador/estacion-simulada");
  const { comprobarEstado } = await import("@/lib/api-estacion/cliente");
  const { CONSIGNAS_DE_FABRICA } = await import("@/lib/api-estacion/consignas");
  return {
    ...(await original<typeof import("@/lib/recolector")>()),
    recolector: () => ({
      vivo: () => undefined,
      instantanea: async (estacion: { id: number; nombre: string }) => {
        const sim = new EstacionSimulada({ nombre: estacion.nombre, aleatorio: () => 0.5 });
        sim.paso(10);
        return {
          vivo: {
            estacionId: estacion.id,
            estado: comprobarEstado(structuredClone(sim.estado())),
            consignas: structuredClone(CONSIGNAS_DE_FABRICA),
            ultimaRespuesta: Date.now(),
            consignasLeidas: Date.now(),
            ultimoIntento: Date.now(),
            error: null,
          },
          conexion: "conectada",
          avisos: [],
          ahora: Date.now(),
        };
      },
    }),
  };
});

const { enlaceCon } = await import("@/lib/vista");
const { CabeceraSeccion } = await import("@/app/componentes/cabecera-seccion");
const { default: Layout } = await import("@/app/layout");
const { default: Inicio } = await import("@/app/estaciones/page");
const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
const { eliminarEstacion, guardarEstacion, listarEstaciones } = await import("@/lib/estaciones");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  peticion.cookies.clear();
  peticion.cabeceras = new Headers();
  peticion.puestas = [];
  peticion.revalidadas = [];
  peticion.redirecciones = [];
});

const pintar = (nodo: ReactNode) => renderToStaticMarkup(createElement("div", null, nodo));

describe("enlaceCon", () => {
  it("pone los parámetros y el ancla", () => {
    expect(enlaceCon("/estaciones/3/historico", { rango: "7d" }, "actividad")).toBe("/estaciones/3/historico?rango=7d#actividad");
    expect(enlaceCon("/")).toBe("/");
  });

  it("omite vacíos y repite las listas", () => {
    expect(enlaceCon("/cultivos/todos", { ids: ["1", "2"], estacion: "", otro: undefined, nada: null })).toBe(
      "/cultivos/todos?ids=1&ids=2",
    );
  });
});

describe("sin modo de vista", () => {
  it("el layout no pone data-vista en <html>, aunque quede la cookie vieja", async () => {
    peticion.cookies.set("setops_vista", "profundo");
    const raiz = await Layout({ children: null });
    if (!isValidElement(raiz)) throw new Error("el layout no devuelve un elemento");
    expect((raiz.props as Record<string, unknown>)["data-vista"]).toBeUndefined();
  });
});

describe("cabecera de sección", () => {
  const PESTANAS = [
    { id: "a", titulo: "Ahora", href: "/x" },
    { id: "b", titulo: "Histórico", href: "/x/b" },
    { id: "c", titulo: "Registro", href: "/x/c" },
  ];

  it("un <header> pegado con el h1, lo de junto, las acciones y las pestañas con la actual marcada", () => {
    const html = pintar(
      createElement(CabeceraSeccion, {
        titulo: "caja1",
        junto: createElement("span", { "data-junto": "" }, "Conectada"),
        acciones: createElement("a", { href: "?panel=consignas" }, "Consignas"),
        pestanas: PESTANAS,
        actual: "b",
        etiqueta: "Subsecciones de la estación",
      }),
    );
    expect(html).toMatch(/^<div><header [^>]*data-cabecera-seccion="true">/);
    expect(html).toContain("<h1>caja1</h1><span data-junto=\"\">Conectada</span>");
    expect(html).toMatch(/<div [^>]*data-cabecera-acciones="true"><a href="\?panel=consignas">Consignas<\/a><\/div>/);
    expect(html).toMatch(/<nav [^>]*aria-label="Subsecciones de la estación" data-pestanas="true">/);
    // La anterior y la siguiente llevan su flecha; la actual, aria-current.
    expect(html).toContain('<a data-pestana-anterior="" aria-keyshortcuts="ArrowLeft" href="/x">Ahora</a>');
    expect(html).toContain('<a aria-current="page" href="/x/b">Histórico</a>');
    expect(html).toContain('<a data-pestana-siguiente="" aria-keyshortcuts="ArrowRight" href="/x/c">Registro</a>');
  });

  it("en la primera no hay anterior ni en la última siguiente; con una sola pestaña no hay pestañas", () => {
    const primera = pintar(createElement(CabeceraSeccion, { titulo: "T", pestanas: PESTANAS, actual: "a" }));
    expect(primera).not.toContain("data-pestana-anterior");
    expect(primera).toContain("data-pestana-siguiente");
    const ultima = pintar(createElement(CabeceraSeccion, { titulo: "T", pestanas: PESTANAS, actual: "c" }));
    expect(ultima).toContain("data-pestana-anterior");
    expect(ultima).not.toContain("data-pestana-siguiente");
    expect(pintar(createElement(CabeceraSeccion, { titulo: "T", pestanas: PESTANAS.slice(0, 1), actual: "a" }))).not.toContain("<nav");
    expect(pintar(createElement(CabeceraSeccion, { titulo: "T" }))).not.toContain("<nav");
  });

  it("dentro de otra página (el catálogo) va con h2, sin flechas y sin pegarse", () => {
    const html = pintar(createElement(CabeceraSeccion, { titulo: "T", pestanas: PESTANAS, actual: "b", nivel: 2, pegada: false }));
    expect(html).toContain('data-pegada="no"');
    expect(html).toContain("<h2>T</h2>");
    expect(html).not.toContain("aria-keyshortcuts");
  });
});

describe("lo del día a día primero; lo demás, en las subsecciones", () => {
  const MAC = new EstacionSimulada({ nombre: "caja1" }).info().mac;

  beforeEach(() => {
    for (const e of listarEstaciones()) eliminarEstacion(e.id);
  });

  it("la portada de estaciones: medidas, salidas y enlace al panel, sin MAC, VPD ni CSV", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar((await Inicio({ searchParams: Promise.resolve({}) })) as ReactNode);
    expect(html).toContain('data-estacion="caja1"');
    expect(html).not.toContain(MAC);
    expect(html).not.toContain("<dt>VPD<");
    expect(html).not.toContain("<dt>Punto de rocío<");
    expect(html).not.toContain("exportar.csv");
    const medidas = html.indexOf("data-medidas");
    const salidas = html.indexOf("data-actuadores");
    const panel = html.indexOf("Panel e histórico");
    expect(medidas).toBeGreaterThan(-1);
    expect(salidas).toBeGreaterThan(medidas);
    expect(panel).toBeGreaterThan(salidas);
    // Y dice dónde está lo demás.
    expect(html).toContain("data-mas-en-estacion");
  });

  it("la subsección «Diagnóstico» de la estación lleva la MAC, el VPD, el punto de rocío y el pie de diagnóstico", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const e = listarEstaciones()[0];
    const html = pintar(
      (await PanelEstacion({
        params: Promise.resolve({ id: String(e.id) }),
        searchParams: Promise.resolve({}),
        pagina: "diagnostico",
      })) as ReactNode,
    );
    expect(html).toContain(MAC);
    expect(html).toContain("10.0.0.9 · ");
    expect(html).toContain("<dt>VPD<");
    expect(html).toContain("<dt>Punto de rocío<");
    expect(html).toContain("En marcha desde hace");
    expect(html).toContain(`<a aria-current="page" href="/estaciones/${e.id}/diagnostico">Diagnóstico</a>`);
  });

  it("sin estaciones, la portada ofrece el alta", async () => {
    const html = pintar((await Inicio({ searchParams: Promise.resolve({}) })) as ReactNode);
    expect(html).toContain("Añadir una estación");
  });
});
