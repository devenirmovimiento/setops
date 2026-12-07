// Navegación: la barra lateral (grupos, entradas y cuál se marca), migas, subnavegación de
// Cultivos, la página de estaciones sin administración, el panel de inicio de los cultivos
// en marcha, la página «Sistema» y los títulos de cada página.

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

const { GRUPOS_NAV, entradaActiva, entradasNav, grupoActivo, insigniaActividad, leerBarra, siglas, textoContadorAlertas } = await import(
  "@/lib/navegacion"
);
const { iconoDe } = await import("@/app/componentes/icono-nav");
const { progresoFase, proximosPasos, resumenPanel } = await import("@/lib/panel-cultivos");
const { programar } = await import("@/lib/programaciones");
const { Migas } = await import("@/app/componentes/migas");
const { Navegacion } = await import("@/app/componentes/navegacion");
const { SubnavegacionCultivos } = await import("@/app/componentes/subnavegacion-cultivos");
const { default: Panel } = await import("@/app/page");
const { default: Inicio, metadata: metaEstaciones } = await import("@/app/estaciones/page");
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

const CAJAS = [
  { id: 3, nombre: "caja1" },
  { id: 4, nombre: "caja2" },
];

describe("entradaActiva", () => {
  it.each([
    ["/", "panel"],
    ["/?panel=consignas-3", "panel"],
    ["/actividad", "actividad"],
    ["/actividad?tipo=alerta&antes=1733500000_ev000000000012", "actividad"],
    ["/cultivos", "cultivos"],
    ["/cultivos/", "cultivos"],
    ["/cultivos/12", "cultivos"],
    ["/cultivos/comparar?ids=1,2", "cultivos"],
    ["/cultivos#nuevo", "cultivos"],
    ["/recetas", "recetas"],
    ["/especies#shiitake", "especies"],
    ["/rendimiento?agrupar=caja", "rendimiento"],
    ["/calendario?ver=semana&fecha=2026-12-01", "calendario"],
    ["/estaciones", "todas"],
    // De una estación, cómo está y su histórico son «Estaciones»…
    ["/estaciones/3", "estacion-3"],
    ["/estaciones/3?panel=consignas", "estacion-3"],
    ["/estaciones/3/historico?rango=7d", "estacion-3"],
    // …y lo demás, «Mantenimiento y configuración».
    ["/estaciones/3/mantenimiento", "mantenimiento-3"],
    ["/estaciones/3/configuracion#consignas", "mantenimiento-3"],
    ["/estaciones/3/registro", "mantenimiento-3"],
    ["/estaciones/3/eventos", "mantenimiento-3"],
    ["/estaciones/3/quitar?x=1", "mantenimiento-3"],
    ["/informes?semana=2026-W48", "informes"],
    ["/placas", "placas"],
    ["/inventario", "inventario"],
    ["/inventario/4?mov-orden=fecha", "inventario"],
    ["/reglas", "reglas"],
    ["/reglas/3?probar=1", "reglas"],
    ["/graficas?c=2", "graficas"],
    ["/placas/3?vista=profundo", "placas"],
    ["/sistema#alertas", "sistema"],
    ["/cableado?variante=con-calentador", "sistema"],
  ])("%s es %s", (ruta, entrada) => {
    expect(entradaActiva(ruta)).toBe(entrada);
  });

  it("las que no son de ninguna entrada no marcan nada", () => {
    for (const ruta of ["/entrar", "/cultivosx", "/recetario", "/especiesx", "/rendimientos", "/sistemas", "/no-existe", "", null, undefined]) {
      expect(entradaActiva(ruta), String(ruta)).toBeNull();
      expect(grupoActivo(ruta), String(ruta)).toBeNull();
    }
  });

  it("cada ruta cae en su grupo: cultivo, estaciones o mantenimiento y configuración", () => {
    expect(grupoActivo("/")).toBe("cultivo");
    expect(grupoActivo("/recetas")).toBe("cultivo");
    expect(grupoActivo("/estaciones")).toBe("estaciones");
    expect(grupoActivo("/estaciones/3/historico")).toBe("estaciones");
    expect(grupoActivo("/estaciones/3/configuracion")).toBe("mantenimiento");
    expect(grupoActivo("/sistema")).toBe("mantenimiento");
  });
});

describe("barra lateral", () => {
  const actuales = (html: string) =>
    [...html.matchAll(/<a[^>]*aria-current="page"[^>]*>[\s\S]*?<span class="texto-nav">([^<]*)<\/span><\/a>/g)].map((m) => m[1]);
  const barra = (ruta: string, cajas = CAJAS) => {
    navegacion.ruta = ruta;
    return renderToStaticMarkup(createElement(Navegacion, { entradas: entradasNav(cajas) }));
  };
  const grupo = (html: string, id: string) =>
    [
      ...(new RegExp(`data-grupo-nav="${id}">([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "").matchAll(
        /<a[^>]*href="([^"]*)"[^>]*>[\s\S]*?<span class="texto-nav">([^<]*)<\/span><\/a>/g,
      ),
    ].map((m) => [m[2], m[1]]);

  it("tres grupos: el cultivo, las estaciones y, aparte, el mantenimiento y la configuración", () => {
    const html = barra("/");
    expect([...html.matchAll(/<p class="titulo-nav"[^>]*>([^<]*)<\/p>/g)].map((m) => m[1])).toEqual(GRUPOS_NAV.map((g) => g.titulo));
    expect(GRUPOS_NAV.map((g) => g.titulo)).toEqual(["Cultivo", "Estaciones", "Mantenimiento y configuración"]);
    expect(grupo(html, "cultivo")).toEqual([
      ["Panel", "/"],
      ["Actividad", "/actividad"],
      ["Flujo de fases", "/flujo"],
      ["Tareas", "/tareas"],
      ["Calendario", "/calendario"],
      ["Cultivos", "/cultivos"],
      ["Recetas", "/recetas"],
      ["Especies", "/especies"],
      ["Rendimiento", "/rendimiento"],
    ]);
    // Cada estación sale dos veces: su control, y su mantenimiento y configuración.
    expect(grupo(html, "estaciones")).toEqual([
      ["Todas", "/estaciones"],
      ["Gráficas", "/graficas"],
      ["caja1", "/estaciones/3"],
      ["caja2", "/estaciones/4"],
    ]);
    expect(grupo(html, "mantenimiento")).toEqual([
      ["caja1", "/estaciones/3/mantenimiento"],
      ["caja2", "/estaciones/4/mantenimiento"],
      ["Inventario", "/inventario"],
      ["Reglas", "/reglas"],
      ["Placas", "/placas"],
      ["Informes", "/informes"],
      ["Sistema", "/sistema"],
    ]);
    // Sin estaciones siguen los tres grupos, con lo fijo.
    expect(grupo(barra("/", []), "estaciones")).toEqual([
      ["Todas", "/estaciones"],
      ["Gráficas", "/graficas"],
    ]);
  });

  it("marca una sola entrada, la de la página, con aria-current", () => {
    expect(actuales(barra("/"))).toEqual(["Panel"]);
    expect(actuales(barra("/recetas"))).toEqual(["Recetas"]);
    expect(actuales(barra("/rendimiento"))).toEqual(["Rendimiento"]);
    // El rendimiento de un cultivo es de «Cultivos», no del tablero.
    expect(actuales(barra("/cultivos/3/rendimiento"))).toEqual(["Cultivos"]);
    expect(actuales(barra("/cableado"))).toEqual(["Sistema"]);
    expect(actuales(barra("/placas"))).toEqual(["Placas"]);
    expect(actuales(barra("/placas/4"))).toEqual(["Placas"]);
    expect(actuales(barra("/graficas?e=3,4&r=7d"))).toEqual(["Gráficas"]);
    expect(barra("/estaciones/4/historico")).toMatch(/aria-current="page"[^>]*data-entrada="estacion-4"|data-entrada="estacion-4"[^>]*aria-current="page"/);
    expect(barra("/estaciones/4/registro")).toMatch(/aria-current="page"[^>]*data-entrada="mantenimiento-4"|data-entrada="mantenimiento-4"[^>]*aria-current="page"/);
    expect(actuales(barra("/estaciones/4"))).toEqual(["caja2"]);
    expect(actuales(barra("/entrar"))).toEqual([]);
  });

  it("cada entrada lleva su icono; las estaciones, sus siglas, y su nombre en el title para la barra plegada", () => {
    const html = barra("/", [
      { id: 3, nombre: "Caja 1 · Gírgola" },
      { id: 4, nombre: "primula" },
    ]);
    const iconos = [...html.matchAll(/data-entrada="([^"]+)"[^>]*>\s*<(?:svg[^>]*data-icono="([^"]+)"|span[^>]*data-siglas="true">([^<]*))/g)].map(
      (m) => [m[1], m[2] ?? m[3]],
    );
    expect(iconos).toEqual([
      ["panel", "panel"],
      ["actividad", "actividad"],
      ["flujo", "flujo"],
      ["tareas", "tareas"],
      ["calendario", "calendario"],
      ["cultivos", "cultivos"],
      ["recetas", "recetas"],
      ["especies", "especies"],
      ["rendimiento", "rendimiento"],
      ["todas", "todas"],
      ["graficas", "graficas"],
      ["estacion-3", "C1"],
      ["estacion-4", "PR"],
      ["mantenimiento-3", "C1"],
      ["mantenimiento-4", "PR"],
      ["inventario", "inventario"],
      ["reglas", "reglas"],
      ["placas", "placas"],
      ["informes", "informes"],
      ["sistema", "sistema"],
    ]);
    expect(html).toMatch(/data-entrada="estacion-3"[^>]*title="Caja 1 · Gírgola"|title="Caja 1 · Gírgola"[^>]*data-entrada="estacion-3"/);
    // Los iconos son decorativos.
    expect(html).not.toMatch(/<svg(?![^>]*aria-hidden="true")/);
    expect([iconoDe("estacion-12"), iconoDe("mantenimiento-3"), iconoDe("sistema"), iconoDe("otra-cosa")]).toEqual([
      "estacion",
      "mantenimiento",
      "sistema",
      "estacion",
    ]);
  });

  it("«Actividad» señala lo importante nuevo, y lo oculta al abrirla hasta que llegue otra cosa", () => {
    expect(insigniaActividad({ n: 0, ultima: null })).toBeUndefined();
    expect(insigniaActividad({ n: 1, ultima: 100 })).toEqual({
      texto: "1",
      etiqueta: "1 novedad importante desde tu última visita",
      urgente: true,
      clave: "100",
    });
    expect(insigniaActividad({ n: 250, ultima: 100 })?.texto).toBe("99+");
    const conInsignia = (n: number, ultima: number) =>
      entradasNav(CAJAS).map((e) => (e.id === "actividad" ? { ...e, insignia: insigniaActividad({ n, ultima }) } : e));
    const marca = (html: string) => /data-entrada="actividad"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0].includes("insignia-nav") ?? false;
    navegacion.ruta = "/";
    expect(marca(renderToStaticMarkup(createElement(Navegacion, { entradas: conInsignia(2, 100) })))).toBe(true);
    navegacion.ruta = "/actividad";
    expect(marca(renderToStaticMarkup(createElement(Navegacion, { entradas: conInsignia(2, 100) })))).toBe(false);
    // Es otra cosa que el contador de alertas activas: no se mezclan.
    expect(textoContadorAlertas(2)).toBe("2 alertas activas");
  });

  it("con menos de cinco cultivos en curso, cada uno tiene su entrada bajo «Cultivos» y se marca en sus páginas", () => {
    const cuatro = [1, 2, 3, 4].map((id) => ({ id, nombre: `Lote ${id}` }));
    const entradas = entradasNav(CAJAS, cuatro);
    expect(entradas.filter((e) => e.grupo === "cultivo").map((e) => e.id)).toEqual([
      "panel",
      "actividad",
      "flujo",
      "tareas",
      "calendario",
      "cultivos",
      "cultivo-1",
      "cultivo-2",
      "cultivo-3",
      "cultivo-4",
      "recetas",
      "especies",
      "rendimiento",
    ]);
    expect(entradas.find((e) => e.id === "cultivo-3")).toMatchObject({ texto: "Lote 3", href: "/cultivos/3" });
    // Su página y sus subpáginas marcan su entrada; la de uno que no está en la barra, «Cultivos».
    expect(entradaActiva("/cultivos/3", entradas)).toBe("cultivo-3");
    expect(entradaActiva("/cultivos/3/diario?vista=profundo", entradas)).toBe("cultivo-3");
    expect(entradaActiva("/cultivos/9/fases", entradas)).toBe("cultivos");
    expect(entradaActiva("/cultivos/comparar", entradas)).toBe("cultivos");
    expect(entradaActiva("/cultivos", entradas)).toBe("cultivos");
    expect(entradaActiva("/flujo", entradas)).toBe("flujo");
    expect(entradaActiva("/tareas?tipo=compra", entradas)).toBe("tareas");
    // Con cinco o más no salen: la barra no se llena.
    const cinco = [...cuatro, { id: 5, nombre: "Lote 5" }];
    expect(entradasNav(CAJAS, cinco).some((e) => e.id.startsWith("cultivo-"))).toBe(false);
    expect(entradaActiva("/cultivos/3", entradasNav(CAJAS, cinco))).toBe("cultivos");
    // En la barra llevan sus siglas, como las estaciones.
    navegacion.ruta = "/cultivos/2/diario";
    const html = renderToStaticMarkup(createElement(Navegacion, { entradas }));
    expect(html).toMatch(/aria-current="page"[^>]*data-entrada="cultivo-2"|data-entrada="cultivo-2"[^>]*aria-current="page"/);
    expect(html).toMatch(/data-entrada="cultivo-2"[^>]*>\s*<span[^>]*data-siglas="true">L2</);
  });

  it("las siglas salen de las dos primeras palabras, o de las dos primeras letras", () => {
    expect([siglas("Caja 1 · Gírgola"), siglas("primula"), siglas("estacion2"), siglas("Ñu"), siglas("a"), siglas("·· !!"), siglas("Sala   norte")]).toEqual([
      "C1",
      "PR",
      "ES",
      "ÑU",
      "A",
      "?",
      "SN",
    ]);
  });

  it("la barra se pliega con una cookie; cualquier otro valor la deja abierta", () => {
    expect(leerBarra("plegada")).toBe("plegada");
    for (const v of ["abierta", "", "PLEGADA", undefined, null, 1]) expect(leerBarra(v)).toBe("abierta");
  });

  it("en el móvil se pliega tras una casilla (sin JavaScript), cuya etiqueta es «Más» en la navegación de abajo", () => {
    const html = barra("/");
    expect(html).toContain('<input type="checkbox" id="menu-abierto"');
    // Ya no hay «Menú» arriba: un solo botón para lo demás (componentes/navegacion-inferior.tsx).
    expect(html).not.toContain(">Menú<");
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
  it("Cultivos | Diario | Recetas | Especies | Comparar | Etiquetas, con la actual marcada", () => {
    for (const [actual, texto] of [
      ["cultivos", "Cultivos"],
      ["diario", "Diario"],
      ["recetas", "Recetas"],
      ["especies", "Especies"],
      ["comparar", "Comparar"],
      ["etiquetas", "Etiquetas"],
    ] as const) {
      const html = renderToStaticMarkup(createElement(SubnavegacionCultivos, { actual }));
      expect(html).toMatch(/^<nav class="subnavegacion" aria-label="Páginas de Cultivos">/);
      expect([...html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual([
        ["/cultivos", "Cultivos"],
        ["/cultivos/diario", "Diario"],
        ["/recetas", "Recetas"],
        ["/especies", "Especies"],
        ["/cultivos/comparar", "Comparar"],
        ["/cultivos/etiquetas", "Etiquetas"],
      ]);
      expect([...html.matchAll(/<a[^>]*aria-current="page"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual([texto]);
    }
  });
});

describe("estaciones, panel de cultivos y Sistema", () => {
  beforeEach(() => {
    for (const e of listarEstaciones()) eliminarEstacion(e.id);
  });

  const VARIABLES = /SETOPS_[A-Z_]+/;

  it("sin estaciones, la página de estaciones ofrece el alta", async () => {
    const html = pintar(await Inicio({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Añadir una estación");
    expect(html).toContain('id="direccion"');
    expect(html).toContain("Buscar en la red");
  });

  it("con estaciones, su página no lleva alta, copia de seguridad ni variables de entorno", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar(await Inicio({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('data-estacion="caja1"');
    expect(html).not.toContain("Añadir una estación");
    expect(html).not.toContain('id="direccion"');
    expect(html).not.toContain("Copia de seguridad");
    expect(html).not.toContain("/api/copia");
    expect(html).not.toMatch(VARIABLES);
  });

  it("el panel de inicio es el de los cultivos en marcha: un bloque por caja con cultivo, lo siguiente y las cajas con sitio", async () => {
    // Sin estaciones manda a darlas de alta; con ellas y sin cultivos, a empezar uno.
    let html = pintar(await Panel({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("<h1>Cultivos en marcha</h1>");
    expect(html).toContain("data-sin-estaciones");
    const caja1 = guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual").estacion;
    const caja2 = guardarEstacion(new EstacionSimulada({ nombre: "caja2" }).info(), "10.0.0.10", "manual").estacion;
    html = pintar(await Panel({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("data-sin-cultivos");
    expect(html).toContain("Ningún cultivo en marcha · sin alertas activas · 4 plazas libres");
    expect(html).not.toContain('class="bloque-caja');

    const ahora = Math.floor(Date.now() / 1000);
    const a = crearCultivo(caja1.id, { nombre: "Bloque A", inicio: ahora - 3 * 86_400 });
    const b = crearCultivo(caja1.id, { nombre: "Bloque B", inicio: ahora - 86_400 });
    programar(a.id, { perfil: "predefinido:girgola", cuando: ahora + 5 * 86_400, fase: { nombre: "Fructificación", dias: null } }, ahora);
    html = pintar(await Panel({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("2 cultivos en marcha en 1 caja · sin alertas activas · 2 plazas libres");
    // Solo la caja con cultivo tiene bloque, con sus dos cultivos y el que manda señalado.
    expect([...html.matchAll(/<section class="bloque-caja[^"]*" data-caja="([^"]+)"/g)].map((m) => m[1])).toEqual(["caja1"]);
    expect([...html.matchAll(/<li class="cultivo-en-marcha" data-cultivo="([^"]+)"/g)].map((m) => m[1])).toEqual(["Bloque A", "Bloque B"]);
    expect((html.match(/data-manda/g) ?? []).length).toBe(1);
    expect(html).toContain(`href="/cultivos/${a.id}#anotar"`);
    expect(html).toContain(`href="/cultivos/${b.id}"`);
    // Lo siguiente y las cajas con sitio.
    const proximos = /<section id="proximos"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(proximos).toContain("Bloque A");
    expect(proximos).toContain("<strong>Fructificación</strong>");
    const sitio = /<section id="sitio"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(sitio).toContain("caja2");
    expect(sitio).toContain("2 plazas libres, vacía");
    expect(sitio).not.toContain(">caja1<");
    // Cada cultivo se puede arrastrar, y las cajas con sitio lo reciben (la que está llena, no).
    const tarjetas = [...html.matchAll(/<li class="cultivo-en-marcha"[^>]*>/g)].map((m) => m[0]);
    expect(tarjetas).toHaveLength(2);
    for (const t of tarjetas) {
      expect(t).toContain('draggable="true"');
      expect(t).toContain(`data-caja-id="${caja1.id}"`);
    }
    expect(tarjetas[0]).toContain(`data-cultivo-id="${a.id}"`);
    expect(html).toMatch(new RegExp(`<section[^>]*data-soltar-caja="${caja1.id}"[^>]*data-plazas-libres="0"`));
    expect(html).toMatch(new RegExp(`<li[^>]*data-soltar-caja="${caja2.id}"[^>]*data-caja-nombre="caja2"[^>]*data-plazas-libres="2"`));
    expect(html).toContain("data-ayuda-arrastre");
    // No es la página de estaciones: ni alta ni identidad de las placas.
    expect(html).not.toContain('id="direccion"');
    expect(html).not.toContain(caja2.mac);

    // El panel derecho con las consignas de la caja se abre con ?panel=consignas-<id>.
    expect(html).toContain(`href="/?panel=consignas-${caja1.id}"`);
    expect(html).not.toContain('class="panel-derecho"');
    const conPanel = pintar(await Panel({ searchParams: Promise.resolve({ panel: `consignas-${caja1.id}` }) }));
    expect(conPanel).toMatch(new RegExp(`<aside class="panel-derecho"[^>]*data-panel="consignas-${caja1.id}"`));
    expect(conPanel).toMatch(/<a[^>]*href="\/"[^>]*data-cierra-panel="true"[^>]*>Cerrar<\/a>|<a[^>]*data-cierra-panel="true"[^>]*href="\/"[^>]*>Cerrar<\/a>/);
    // De una caja sin cultivo (o que no existe) no se abre nada.
    for (const panel of [`consignas-${caja2.id}`, "consignas-999", "otra-cosa"]) {
      expect(pintar(await Panel({ searchParams: Promise.resolve({ panel }) }))).not.toContain('class="panel-derecho"');
    }
  });

  it("los cálculos del panel: resumen, próximos pasos y avance de la fase", () => {
    expect(resumenPanel({ cultivos: 1, cajas: 1, alertas: 1, plazasLibres: 1 })).toBe("1 cultivo en marcha en 1 caja · 1 alerta activa · 1 plaza libre");
    expect(resumenPanel({ cultivos: 3, cajas: 2, alertas: 2, plazasLibres: 0 })).toBe("3 cultivos en marcha en 2 cajas · 2 alertas activas · sin plazas libres");
    expect([progresoFase(7, 14), progresoFase(20, 14), progresoFase(0, 14), progresoFase(3, null)]).toEqual([50, 100, 0, null]);

    const caja = guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual").estacion;
    const ahora = Math.floor(Date.now() / 1000);
    const manda = crearCultivo(caja.id, { nombre: "Manda", inicio: ahora - 86_400 });
    const comparte = crearCultivo(caja.id, { nombre: "Comparte", inicio: ahora - 86_400 });
    programar(comparte.id, { perfil: "predefinido:girgola", cuando: ahora + 86_400 }, ahora);
    programar(manda.id, { perfil: "predefinido:shiitake", cuando: ahora + 2 * 86_400, fase: { nombre: "Fructificación", dias: null } }, ahora);
    const pasos = proximosPasos();
    // Por fecha; sin fase de receta, el nombre del perfil; y solo aplica el del que manda.
    expect(pasos.map((p) => [p.cultivo, p.aplica])).toEqual([
      ["Comparte", false],
      ["Manda", true],
    ]);
    expect(pasos[1].fase).toBe("Fructificación");
    expect(pasos[0].fase).not.toBe("");
    expect(proximosPasos(1)).toHaveLength(1);
  });

  it("Sistema tiene sus catorce secciones, con el alta, los canales, el informe, el precio del kWh, la copia, la contraseña, el calendario, las integraciones, las etiquetas, la papelera, los enlaces a la ayuda, los atajos de teclado, Cableado y el catálogo", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar(await Sistema());
    const titulos = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(titulos).toEqual(["Estaciones", "Alertas", "Informe semanal", "Agua y energía", "Copia de seguridad", "Contraseña de acceso", "Calendario en otras aplicaciones", "Integraciones", "Etiquetas con QR", "Papelera", "Ayuda y novedades", "Atajos de teclado", "Montaje", "Para tocar el código"]);
    expect(html).toContain('href="/sistema/ayuda"');
    expect(html).toContain('href="/sistema/novedades"');
    expect(html).toContain('data-clave="sin-definir"');
    expect(html).toContain('href="/sistema/papelera"');
    expect(html).toContain('href="/sistema/integraciones"');
    expect(html).toContain('href="/sistema/componentes"');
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
    const titulos = [metaCultivos.title, metaRecetas.title, metaSistema.title, metaCableado.title, metaEstaciones.title, deCultivo.title];
    expect(titulos).toEqual(["Cultivos", "Recetas de cultivo", "Sistema", "Cableado", "Estaciones", "Gírgola otoño · Cultivos"]);
    expect(new Set(titulos).size).toBe(titulos.length);
    expect((await metaCultivo({ params: Promise.resolve({ id: "999999" }) })).title).toBe("Cultivo no encontrado");
  });
});
