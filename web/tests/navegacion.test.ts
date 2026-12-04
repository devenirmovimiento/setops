// Navegación: sección activa de la cabecera, migas, subnavegación de Cultivos, portada
// sin administración, página «Sistema» y títulos de cada página.

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navegacion = vi.hoisted(() => ({ ruta: "/" }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => navegacion.ruta,
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// La portada no sondea nada en los tests: toda estación sale «comprobando», sin datos.
vi.mock("@/lib/recolector", () => ({
  recolector: () => ({
    instantanea: async (estacion: { id: number }) => ({
      vivo: {
        estacionId: estacion.id,
        estado: null,
        consignas: null,
        ultimaRespuesta: null,
        consignasLeidas: null,
        ultimoIntento: null,
        error: null,
      },
      conexion: "comprobando",
      avisos: [],
      ahora: Date.now(),
    }),
  }),
}));

const { seccionActiva, textoContadorAlertas } = await import("@/lib/navegacion");
const { Migas } = await import("@/app/componentes/migas");
const { Navegacion } = await import("@/app/componentes/navegacion");
const { SubnavegacionCultivos } = await import("@/app/componentes/subnavegacion-cultivos");
const { default: Inicio } = await import("@/app/page");
const { default: Sistema, metadata: metaSistema } = await import("@/app/sistema/page");
const { metadata: metaCultivos } = await import("@/app/cultivos/page");
const { metadata: metaRecetas } = await import("@/app/recetas/page");
const { metadata: metaCableado } = await import("@/app/cableado/page");
const { generateMetadata: metaCultivo } = await import("@/app/cultivos/[id]/page");
const { metadata: metaLayout } = await import("@/app/layout");
const { guardarEstacion, listarEstaciones, eliminarEstacion } = await import("@/lib/estaciones");
const { crearCultivo } = await import("@/lib/cultivos");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

const pintar = (nodo: ReactNode) => renderToStaticMarkup(createElement("div", null, nodo));

describe("seccionActiva", () => {
  it.each([
    ["/", "estaciones"],
    ["/estaciones/3", "estaciones"],
    ["/estaciones/3/eventos", "estaciones"],
    ["/estaciones/3/quitar?x=1", "estaciones"],
    ["/cultivos", "cultivos"],
    ["/cultivos/", "cultivos"],
    ["/cultivos/12", "cultivos"],
    ["/cultivos#nuevo", "cultivos"],
    ["/recetas", "cultivos"],
    ["/especies", "cultivos"],
    ["/especies#shiitake", "cultivos"],
    ["/sistema", "sistema"],
    ["/sistema#alertas", "sistema"],
    ["/cableado", "sistema"],
    ["/informes?semana=2026-W48", "sistema"],
    ["/cableado?variante=con-calentador", "sistema"],
  ])("%s es %s", (ruta, seccion) => {
    expect(seccionActiva(ruta)).toBe(seccion);
  });

  it("las que no son de ninguna sección no marcan nada", () => {
    for (const ruta of ["/entrar", "/cultivosx", "/recetario", "/especiesx", "/sistemas", "/no-existe", "", null, undefined]) {
      expect(seccionActiva(ruta), String(ruta)).toBeNull();
    }
  });
});

describe("navegación de la cabecera", () => {
  const actuales = (html: string) => [...html.matchAll(/<a[^>]*aria-current="page"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);

  it("tres secciones, con la actual marcada con aria-current", () => {
    navegacion.ruta = "/recetas";
    const html = renderToStaticMarkup(createElement(Navegacion));
    expect([...html.matchAll(/<a[^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(["Estaciones", "Cultivos", "Sistema"]);
    expect(actuales(html)).toEqual(["Cultivos"]);
    expect(html).toContain('href="/sistema"');

    navegacion.ruta = "/cableado";
    expect(actuales(renderToStaticMarkup(createElement(Navegacion)))).toEqual(["Sistema"]);
    navegacion.ruta = "/estaciones/4";
    expect(actuales(renderToStaticMarkup(createElement(Navegacion)))).toEqual(["Estaciones"]);
    navegacion.ruta = "/entrar";
    expect(actuales(renderToStaticMarkup(createElement(Navegacion)))).toEqual([]);
  });

  it("el contador de alertas dice cuántas hay, y nada si no hay ninguna", () => {
    expect(textoContadorAlertas(0)).toBe("");
    expect(textoContadorAlertas(1)).toBe("1 alerta activa");
    expect(textoContadorAlertas(3)).toBe("3 alertas activas");
  });
});

describe("Migas", () => {
  it("pinta todos los niveles en orden; el último sin enlace y con aria-current", () => {
    const html = renderToStaticMarkup(
      createElement(Migas, { niveles: [{ texto: "Cultivos", href: "/cultivos" }, { texto: "Gírgola otoño" }] }),
    );
    expect(html).toBe(
      '<nav class="migas" aria-label="Migas de pan"><ol>' +
        '<li><a href="/cultivos">Cultivos</a></li>' +
        '<li><span aria-current="page">Gírgola otoño</span></li>' +
        "</ol></nav>",
    );
  });

  it("con tres niveles enlaza los dos primeros", () => {
    const html = renderToStaticMarkup(
      createElement(Migas, {
        niveles: [{ texto: "Sistema", href: "/sistema" }, { texto: "Montaje", href: "/sistema#montaje" }, { texto: "Cableado" }],
      }),
    );
    expect([...html.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual([
      ["/sistema", "Sistema"],
      ["/sistema#montaje", "Montaje"],
    ]);
    expect(html).toContain('<span aria-current="page">Cableado</span>');
  });

  it("sin niveles no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(Migas, { niveles: [] }))).toBe("");
  });
});

describe("subnavegación de Cultivos", () => {
  it("Cultivos | Recetas | Especies | Comparar, con la actual marcada", () => {
    for (const [actual, texto] of [
      ["cultivos", "Cultivos"],
      ["recetas", "Recetas"],
      ["especies", "Especies"],
      ["comparar", "Comparar"],
    ] as const) {
      const html = renderToStaticMarkup(createElement(SubnavegacionCultivos, { actual }));
      expect(html).toMatch(/^<nav class="subnavegacion" aria-label="Páginas de Cultivos">/);
      expect([...html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual([
        ["/cultivos", "Cultivos"],
        ["/recetas", "Recetas"],
        ["/especies", "Especies"],
        ["/cultivos/comparar", "Comparar"],
      ]);
      expect([...html.matchAll(/<a[^>]*aria-current="page"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual([texto]);
    }
  });
});

describe("portada y Sistema", () => {
  beforeEach(() => {
    for (const e of listarEstaciones()) eliminarEstacion(e.id);
  });

  const VARIABLES = /SETOPS_[A-Z_]+/;

  it("sin estaciones, la portada ofrece el alta", async () => {
    const html = pintar(await Inicio({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Añadir una estación");
    expect(html).toContain('id="direccion"');
    expect(html).toContain("Buscar en la red");
  });

  it("con estaciones, la portada no lleva alta, copia de seguridad ni variables de entorno", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar(await Inicio({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('data-estacion="caja1"');
    expect(html).not.toContain("Añadir una estación");
    expect(html).not.toContain('id="direccion"');
    expect(html).not.toContain("Copia de seguridad");
    expect(html).not.toContain("/api/copia");
    expect(html).not.toMatch(VARIABLES);
  });

  it("Sistema tiene sus cinco secciones, con el alta, los canales, el informe, la copia y el enlace a Cableado", () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar(Sistema());
    const titulos = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(titulos).toEqual(["Estaciones", "Alertas", "Informe semanal", "Copia de seguridad", "Montaje"]);
    expect(html).toContain("Hay 1 estación dada de alta.");
    expect(html).toContain('id="direccion"');
    expect(html).toContain("Enviar notificación de prueba");
    expect(html).toContain("SETOPS_NTFY_URL");
    expect(html).toContain('href="/informes"');
    expect(html).toContain('href="/api/copia"');
    expect(html).toContain('href="/cableado"');
  });
});

describe("títulos", () => {
  it("el layout lleva la plantilla «%s · setops»", () => {
    expect(metaLayout.title).toEqual({ default: "setops", template: "%s · setops" });
  });

  it("Cultivos, Recetas, Sistema, Cableado y un cultivo tienen títulos distintos", async () => {
    const estacion = guardarEstacion(new EstacionSimulada({ nombre: "caja9" }).info(), "10.0.0.10", "manual").estacion;
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola otoño", inicio: 1_780_000_000 });
    const deCultivo = await metaCultivo({ params: Promise.resolve({ id: String(cultivo.id) }) });
    const titulos = [metaCultivos.title, metaRecetas.title, metaSistema.title, metaCableado.title, deCultivo.title];
    expect(titulos).toEqual(["Cultivos", "Recetas de cultivo", "Sistema", "Cableado", "Gírgola otoño · Cultivos"]);
    expect(new Set(titulos).size).toBe(titulos.length);
    expect((await metaCultivo({ params: Promise.resolve({ id: "999999" }) })).title).toBe("Cultivo no encontrado");
  });
});
