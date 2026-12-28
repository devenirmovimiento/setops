// Navegación: la barra lateral (grupos, entradas, cuál se marca y el orden propio de cada
// dispositivo), las subsecciones de Cultivos, la página de estaciones sin administración, el panel de inicio de los cultivos
// en marcha, la página «Sistema» y los títulos de cada página.

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ESTACIONES_SIN_TODAS } from "@/lib/umbrales-cajas";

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
    vivo: () => undefined,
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

const {
  GRUPOS_NAV,
  desplazarEnNav,
  desplazarGrupoEnNav,
  entradaActiva,
  entradasNav,
  escribirOrdenNav,
  esOrdenDeFabrica,
  grupoActivo,
  insigniaActividad,
  insigniaEstacion,
  hrefEstacionEn,
  leerBarra,
  leerOrdenNav,
  moverEnNav,
  ordenDe,
  ordenarNav,
  numerosCajas,
  textoContadorAlertas,
  textoEstadoAlertas,
  titulosPestana,
} = await import("@/lib/navegacion");
const { iconoDe } = await import("@/app/componentes/icono-nav");
const { progresoFase, proximosPasos, resumenPanel } = await import("@/lib/panel-cultivos");
const { programar } = await import("@/lib/programaciones");
const { Navegacion } = await import("@/app/componentes/navegacion");
const { SUBSECCIONES_CULTIVOS } = await import("@/lib/secciones-web");
const { default: Panel } = await import("@/app/page");
const { default: Inicio, metadata: metaEstaciones } = await import("@/app/estaciones/page");
const { default: Sistema, metadata: metaSistema } = await import("@/app/sistema/page");
const { metadata: metaCultivos } = await import("@/app/cultivos/page");
const { metadata: metaRecetas } = await import("@/app/recetas/page");
const { metadata: metaCableado } = await import("@/app/referencia/cableado/page");
const { generateMetadata: metaCultivo } = await import("@/app/cultivos/[id]/page");
const { guardarEstacion, listarEstaciones, eliminarEstacion } = await import("@/lib/estaciones");
const { crearCultivo } = await import("@/lib/cultivos");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

/** La barra con el orden de fábrica. */
const nav = (entradas: ReturnType<typeof entradasNav>) => createElement(Navegacion, { entradas, grupos: ordenarNav(entradas) });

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
    // Flujo de fases y «Especies y recetas» son subsecciones de Cultivos (con sus rutas de siempre; /especies redirige).
    ["/flujo", "cultivos"],
    ["/recetas", "cultivos"],
    ["/recetas?panel=nueva-receta", "cultivos"],
    ["/especies#shiitake", "cultivos"],
    ["/perfiles?panel=nuevo-perfil", "cultivos"],
    ["/cultivos/todos?ids=1,2#comparacion", "cultivos"],
    ["/rendimiento?agrupar=caja", "rendimiento"],
    ["/calendario?ver=semana&fecha=2026-12-01", "calendario"],
    ["/estaciones", "todas"],
    // Todo lo de una estación marca su única entrada, también la ficha de su placa.
    ["/estaciones/3", "estacion-3"],
    ["/estaciones/3?panel=consignas", "estacion-3"],
    ["/estaciones/3/historico?rango=7d", "estacion-3"],
    ["/estaciones/3/diagnostico", "estacion-3"],
    ["/estaciones/3/mantenimiento", "estacion-3"],
    ["/estaciones/3/configuracion#consignas", "estacion-3"],
    ["/estaciones/3/registro", "estacion-3"],
    ["/estaciones/3/eventos", "estacion-3"],
    ["/estaciones/3/quitar?x=1", "estacion-3"],
    ["/placas/3", "estacion-3"],
    ["/informes?semana=2026-W48", "informes"],
    ["/inventario", "inventario"],
    ["/inventario/4?mov-orden=fecha", "inventario"],
    ["/reglas", "reglas"],
    ["/reglas/3?probar=1", "reglas"],
    ["/graficas?c=2", "graficas"],
    ["/sistema#alertas", "sistema"],
    ["/sistema/version", "sistema"],
    ["/referencia/cableado?variante=con-calentador", "referencia"],
    ["/referencia/ayuda#vpd", "referencia"],
    ["/referencia/componentes/botones", "referencia"],
    // Las direcciones de antes, que redirigen a Referencia, marcan ya su destino.
    ["/cableado", "referencia"],
    ["/sistema/ayuda", "referencia"],
    ["/sistema/componentes/botones", "referencia"],
  ])("%s es %s", (ruta, entrada) => {
    expect(entradaActiva(ruta)).toBe(entrada);
  });

  it("las que no son de ninguna entrada no marcan nada", () => {
    for (const ruta of ["/entrar", "/placas", "/flujos", "/cultivosx", "/recetario", "/especiesx", "/rendimientos", "/sistemas", "/no-existe", "", null, undefined]) {
      expect(entradaActiva(ruta), String(ruta)).toBeNull();
      expect(grupoActivo(ruta), String(ruta)).toBeNull();
    }
  });

  it("cada ruta cae en su grupo de fábrica: día a día, cultivos, estaciones o gestión", () => {
    expect(grupoActivo("/")).toBe("dia");
    expect(grupoActivo("/tareas")).toBe("dia");
    expect(grupoActivo("/recetas")).toBe("cultivo");
    expect(grupoActivo("/estaciones")).toBe("estaciones");
    expect(grupoActivo("/estaciones/3/historico")).toBe("estaciones");
    expect(grupoActivo("/estaciones/3/configuracion")).toBe("estaciones");
    expect(grupoActivo("/reglas")).toBe("estaciones");
    expect(grupoActivo("/sistema")).toBe("gestion");
  });
});

describe("barra lateral", () => {
  const actuales = (html: string) =>
    [...html.matchAll(/<a[^>]*aria-current="page"[^>]*>[\s\S]*?<span[^>]*data-texto-nav="true">([^<]*)<\/span><\/a>/g)].map((m) => m[1]);
  const barra = (ruta: string, cajas = CAJAS) => {
    navegacion.ruta = ruta;
    return renderToStaticMarkup(nav(entradasNav(cajas)));
  };
  const grupo = (html: string, id: string) =>
    [
      ...(new RegExp(`data-grupo-nav="${id}">([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "").matchAll(
        /<a[^>]*href="([^"]*)"[^>]*>[\s\S]*?<span[^>]*data-texto-nav="true">([^<]*)<\/span><\/a>/g,
      ),
    ].map((m) => [m[2], m[1]]);

  it("la estructura propuesta: día a día, cultivos, estaciones (cada una una sola vez) y gestión", () => {
    const html = barra("/");
    expect([...html.matchAll(/<p[^>]*\sid="nav-[\w-]+"[^>]*>([^<]*)<\/p>/g)].map((m) => m[1])).toEqual(GRUPOS_NAV.map((g) => g.titulo));
    expect(GRUPOS_NAV.map((g) => g.titulo)).toEqual(["Día a día", "Cultivos", "Estaciones", "Gestión"]);
    expect(grupo(html, "dia")).toEqual([
      ["Panel", "/"],
      ["Actividad", "/actividad"],
      ["Tareas", "/tareas"],
      ["Calendario", "/calendario"],
    ]);
    // Flujo de fases, Recetas y Especies ya no tienen entrada: son pestañas de Cultivos.
    expect(grupo(html, "cultivo")).toEqual([
      ["Cultivos", "/cultivos"],
      ["Rendimiento", "/rendimiento"],
    ]);
    // Con pocas estaciones, cada una tiene su entrada y «Todas» sobra; «Placas» ya no existe
    // (la placa es una subsección de su estación).
    expect(grupo(html, "estaciones")).toEqual([
      ["caja1", "/estaciones/3"],
      ["caja2", "/estaciones/4"],
      ["Gráficas", "/graficas"],
      ["Reglas", "/reglas"],
    ]);
    expect(grupo(html, "gestion")).toEqual([
      ["Inventario", "/inventario"],
      ["Informes", "/informes"],
      ["Sistema", "/sistema"],
      ["Referencia", "/referencia/ayuda"],
    ]);
    // Ninguna estación sale dos veces.
    expect(html.match(/href="\/estaciones\/3[^"]*"/g)).toHaveLength(1);
    // Sin estaciones sigue el grupo, con lo fijo y «Todas», que es donde se da de alta la primera.
    expect(grupo(barra("/", []), "estaciones")).toEqual([
      ["Todas", "/estaciones"],
      ["Gráficas", "/graficas"],
      ["Reglas", "/reglas"],
    ]);
  });

  it("marca una sola entrada, la de la página, con aria-current", () => {
    expect(actuales(barra("/"))).toEqual(["Panel"]);
    expect(actuales(barra("/recetas"))).toEqual(["Cultivos"]);
    expect(actuales(barra("/flujo"))).toEqual(["Cultivos"]);
    expect(actuales(barra("/especies"))).toEqual(["Cultivos"]);
    expect(actuales(barra("/rendimiento"))).toEqual(["Rendimiento"]);
    // El rendimiento de un cultivo es de «Cultivos», no del tablero.
    expect(actuales(barra("/cultivos/3/rendimiento"))).toEqual(["Cultivos"]);
    expect(actuales(barra("/referencia/cableado"))).toEqual(["Referencia"]);
    expect(actuales(barra("/sistema/version"))).toEqual(["Sistema"]);
    expect(actuales(barra("/placas"))).toEqual([]);
    // Sin «Todas» en la barra, /estaciones no marca nada.
    expect(actuales(barra("/estaciones"))).toEqual([]);
    expect(actuales(barra("/placas/4"))).toEqual(["caja2"]);
    expect(actuales(barra("/graficas?e=3,4&r=7d"))).toEqual(["Gráficas"]);
    expect(barra("/estaciones/4/historico")).toMatch(/aria-current="page"[^>]*data-entrada="estacion-4"|data-entrada="estacion-4"[^>]*aria-current="page"/);
    expect(barra("/estaciones/4/registro")).toMatch(/aria-current="page"[^>]*data-entrada="estacion-4"|data-entrada="estacion-4"[^>]*aria-current="page"/);
    expect(actuales(barra("/estaciones/4"))).toEqual(["caja2"]);
    expect(actuales(barra("/entrar"))).toEqual([]);
  });

  it("cada entrada lleva su icono; las estaciones, una cajita con su número, y su nombre en el title para la barra plegada", () => {
    const html = barra("/", [
      { id: 3, nombre: "Caja 1 · Gírgola" },
      { id: 4, nombre: "primula" },
    ]);
    const iconos = [...html.matchAll(/data-entrada="([^"]+)"[^>]*>\s*<(?:svg[^>]*data-icono="([^"]+)"|span[^>]*data-caja-nav="[^"]*">([^<]*))/g)].map(
      (m) => [m[1], m[2] ?? m[3]],
    );
    expect(iconos).toEqual([
      ["panel", "panel"],
      ["actividad", "actividad"],
      ["tareas", "tareas"],
      ["calendario", "calendario"],
      ["cultivos", "cultivos"],
      ["rendimiento", "rendimiento"],
      ["estacion-3", "1"],
      ["estacion-4", "2"],
      ["graficas", "graficas"],
      ["reglas", "reglas"],
      ["inventario", "inventario"],
      ["informes", "informes"],
      ["sistema", "sistema"],
      ["referencia", "referencia"],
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

  it("estando en una subsección de una estación, el enlace de otra lleva a esa misma subsección", () => {
    expect(hrefEstacionEn("/estaciones/4/historico", "/estaciones/5")).toBe("/estaciones/5/historico");
    expect(hrefEstacionEn("/estaciones/4/composicion", "/estaciones/5")).toBe("/estaciones/5/composicion");
    // En «Ahora», en la propia estación, en una ruta que no es una subsección y fuera de estaciones: tal cual.
    expect(hrefEstacionEn("/estaciones/4", "/estaciones/5")).toBe("/estaciones/5");
    expect(hrefEstacionEn("/estaciones/5/historico", "/estaciones/5")).toBe("/estaciones/5");
    expect(hrefEstacionEn("/estaciones/4/eventos", "/estaciones/5")).toBe("/estaciones/5");
    expect(hrefEstacionEn("/cultivos/3", "/estaciones/5")).toBe("/estaciones/5");
    expect(hrefEstacionEn(null, "/estaciones/5")).toBe("/estaciones/5");
  });

  it("la entrada de una estación lleva cuántas alertas pendientes tiene, urgente si alguna es grave", () => {
    expect(insigniaEstacion([])).toBeUndefined();
    expect(insigniaEstacion([{ gravedad: "aviso" }])).toEqual({ texto: "1", etiqueta: "1 alerta activa", urgente: false });
    expect(insigniaEstacion([{ gravedad: "aviso" }, { gravedad: "grave" }])).toEqual({ texto: "2", etiqueta: "2 alertas activas", urgente: true });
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
    expect(marca(renderToStaticMarkup(nav(conInsignia(2, 100))))).toBe(true);
    navegacion.ruta = "/actividad";
    expect(marca(renderToStaticMarkup(nav(conInsignia(2, 100))))).toBe(false);
    // Es otra cosa que el contador de alertas activas: no se mezclan.
    expect(textoContadorAlertas(2)).toBe("2 alertas activas");
    // «Sistema» cuenta como la barra y dice aparte las pospuestas.
    expect(textoEstadoAlertas(1, 1)).toBe("Hay 1 alerta activa y 1 pospuesta.");
    expect(textoEstadoAlertas(2, 0)).toBe("Hay 2 alertas activas.");
    expect(textoEstadoAlertas(0, 0)).toBe("Ahora no hay ninguna alerta activa.");
    expect(textoEstadoAlertas(0, 2)).toBe("Ahora no hay ninguna alerta activa; 2 pospuestas.");
  });

  it("con menos de cinco cultivos en curso, cada uno tiene su entrada bajo «Cultivos» y se marca en sus páginas", () => {
    const cuatro = [1, 2, 3, 4].map((id) => ({ id, nombre: `Lote ${id}`, especie: id === 2 ? "Lentinula edodes" : "" }));
    const entradas = entradasNav(CAJAS, cuatro);
    expect(entradas.filter((e) => e.grupo === "cultivo").map((e) => e.id)).toEqual([
      "cultivos",
      "cultivo-1",
      "cultivo-2",
      "cultivo-3",
      "cultivo-4",
      "rendimiento",
    ]);
    expect(entradas.find((e) => e.id === "cultivo-3")).toMatchObject({ texto: "Lote 3", href: "/cultivos/3" });
    // Su página y sus subpáginas marcan su entrada; la de uno que no está en la barra, «Cultivos».
    expect(entradaActiva("/cultivos/3", entradas)).toBe("cultivo-3");
    expect(entradaActiva("/cultivos/3/diario?q=pie", entradas)).toBe("cultivo-3");
    expect(entradaActiva("/cultivos/9/fases", entradas)).toBe("cultivos");
    expect(entradaActiva("/cultivos/comparar", entradas)).toBe("cultivos");
    expect(entradaActiva("/cultivos", entradas)).toBe("cultivos");
    expect(entradaActiva("/flujo", entradas)).toBe("cultivos");
    expect(entradaActiva("/tareas?tipo=compra", entradas)).toBe("tareas");
    // Con cinco o más no salen: la barra no se llena.
    const cinco = [...cuatro, { id: 5, nombre: "Lote 5" }];
    expect(entradasNav(CAJAS, cinco).some((e) => e.id.startsWith("cultivo-"))).toBe(false);
    expect(entradaActiva("/cultivos/3", entradasNav(CAJAS, cinco))).toBe("cultivos");
    // En la barra llevan el dibujo de su especie (la genérica si no es del catálogo).
    navegacion.ruta = "/cultivos/2/diario";
    const html = renderToStaticMarkup(nav(entradas));
    expect(html).toMatch(/aria-current="page"[^>]*data-entrada="cultivo-2"|data-entrada="cultivo-2"[^>]*aria-current="page"/);
    expect(html).toMatch(/data-entrada="cultivo-2"[^>]*>\s*<svg[^>]*data-ilustracion="shiitake"/);
    expect(html).toMatch(/data-entrada="cultivo-3"[^>]*>\s*<svg[^>]*data-ilustracion="generica"/);
  });

  it("el orden propio se guarda compacto y se lee con tolerancia: lo raro es el de fábrica", () => {
    const grupos = ordenarNav(entradasNav(CAJAS));
    const valor = escribirOrdenNav(ordenDe(grupos));
    expect(valor.startsWith("dia:panel,actividad,tareas,calendario|cultivo:cultivos,")).toBe(true);
    expect(leerOrdenNav(valor)).toEqual(ordenDe(grupos));
    for (const raro of ["", "x", "otro:panel", 3, null, "a".repeat(4000)]) expect(leerOrdenNav(raro)).toBeNull();
    // Un id repetido o con caracteres raros se descarta; un grupo repetido, también.
    expect(leerOrdenNav("dia:panel,panel,<b>|dia:tareas|gestion:sistema")).toEqual([
      { grupo: "dia", entradas: ["panel"] },
      { grupo: "gestion", entradas: ["sistema"] },
    ]);
  });

  it("mover entradas y grupos (también de un grupo a otro) y aplicar el orden guardado", () => {
    const entradas = entradasNav(CAJAS);
    let grupos = ordenarNav(entradas);
    expect(esOrdenDeFabrica(grupos, entradas)).toBe(true);
    // «Sistema» al principio de «Día a día» y «Gestión» antes que todo.
    grupos = moverEnNav(grupos, { tipo: "entrada", id: "sistema", grupo: "dia", antesDe: "panel" });
    grupos = moverEnNav(grupos, { tipo: "grupo", id: "gestion", antesDe: "dia" });
    expect(grupos.map((g) => g.id)).toEqual(["gestion", "dia", "cultivo", "estaciones"]);
    expect(grupos[1].entradas.map((e) => e.id)).toEqual(["sistema", "panel", "actividad", "tareas", "calendario"]);
    expect(grupos[1].entradas[0].grupo).toBe("dia");
    expect(esOrdenDeFabrica(grupos, entradas)).toBe(false);
    // Guardado y vuelto a aplicar, sale igual; con una caja nueva, cae tras su vecina de fábrica.
    const orden = leerOrdenNav(escribirOrdenNav(ordenDe(grupos)));
    expect(ordenDe(ordenarNav(entradas, orden))).toEqual(ordenDe(grupos));
    const conOtra = ordenarNav(entradasNav([...CAJAS, { id: 9, nombre: "caja9" }]), orden);
    expect(conOtra.find((g) => g.id === "estaciones")!.entradas.map((e) => e.id)).toEqual([
      "estacion-3",
      "estacion-4",
      "estacion-9",
      "graficas",
      "reglas",
    ]);
    // Una caja que ya no existe desaparece sin más.
    expect(ordenarNav(entradasNav([CAJAS[0]]), orden).flatMap((g) => g.entradas).some((e) => e.id === "estacion-4")).toBe(false);
  });

  it("un orden guardado con entradas que ya no existen (flujo, recetas, especies, placas, todas) las descarta", () => {
    // Un orden de antes de diciembre de 2026, con «Recetas» movida a «Día a día».
    const viejo = leerOrdenNav(
      "dia:panel,recetas,actividad,tareas,calendario|cultivo:cultivos,flujo,especies,rendimiento|estaciones:todas,estacion-3,estacion-4,graficas,placas,reglas|gestion:inventario,informes,sistema",
    );
    const grupos = ordenarNav(entradasNav(CAJAS), viejo);
    const ids = grupos.flatMap((g) => g.entradas.map((e) => e.id));
    for (const quitada of ["flujo", "recetas", "especies", "placas", "todas"]) expect(ids).not.toContain(quitada);
    expect(grupos.find((g) => g.id === "dia")!.entradas.map((e) => e.id)).toEqual(["panel", "actividad", "tareas", "calendario"]);
    expect(grupos.find((g) => g.id === "cultivo")!.entradas.map((e) => e.id)).toEqual(["cultivos", "rendimiento"]);
    expect(grupos.find((g) => g.id === "estaciones")!.entradas.map((e) => e.id)).toEqual(["estacion-3", "estacion-4", "graficas", "reglas"]);
    // Lo que quedaba es el orden de fábrica: no hace falta «Restablecer».
    expect(esOrdenDeFabrica(grupos, entradasNav(CAJAS))).toBe(true);
  });

  it("«Todas» las estaciones solo sale sin ninguna o con cinco o más; la página sigue marcándola si está", () => {
    const cajas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, nombre: `caja${i + 1}` }));
    const conTodas = (n: number) => entradasNav(cajas(n)).some((e) => e.id === "todas");
    expect(ESTACIONES_SIN_TODAS).toBe(5);
    expect([0, 1, 4, 5, 8].map(conTodas)).toEqual([true, false, false, true, true]);
    // Al pasar a tener una caja, el orden guardado con «Todas» la pierde; al llegar a cinco, vuelve tras su vecina de fábrica.
    const orden = leerOrdenNav(escribirOrdenNav(ordenDe(ordenarNav(entradasNav([])))));
    expect(ordenarNav(entradasNav(cajas(1)), orden).find((g) => g.id === "estaciones")!.entradas.map((e) => e.id)).toEqual([
      "estacion-1",
      "graficas",
      "reglas",
    ]);
    expect(ordenarNav(entradasNav(cajas(5)), orden).find((g) => g.id === "estaciones")!.entradas[0].id).toBe("todas");
    navegacion.ruta = "/estaciones";
    expect(actuales(renderToStaticMarkup(nav(entradasNav(cajas(5)))))).toEqual(["Todas"]);
  });

  it("con el teclado, una entrada sube y baja, y al pasar del borde entra en el grupo de al lado", () => {
    const grupos = ordenarNav(entradasNav(CAJAS));
    const ids = (g: ReturnType<typeof ordenarNav>, grupo: string) => g.find((x) => x.id === grupo)!.entradas.map((e) => e.id);
    const abajo = desplazarEnNav(grupos, "actividad", 1)!;
    expect(ids(abajo, "dia")).toEqual(["panel", "tareas", "actividad", "calendario"]);
    const fuera = desplazarEnNav(grupos, "calendario", 1)!;
    expect(ids(fuera, "dia")).toEqual(["panel", "actividad", "tareas"]);
    expect(ids(fuera, "cultivo")[0]).toBe("calendario");
    const arriba = desplazarEnNav(grupos, "cultivos", -1)!;
    expect(ids(arriba, "dia").at(-1)).toBe("cultivos");
    expect(desplazarEnNav(grupos, "panel", -1)).toBeNull();
    expect(desplazarEnNav(grupos, "referencia", 1)).toBeNull();
  });

  it("con el dedo, un grupo sube y baja un puesto con sus botones; en el borde no se mueve", () => {
    const grupos = ordenarNav(entradasNav(CAJAS));
    const orden = (g: ReturnType<typeof ordenarNav> | null) => g?.map((x) => x.id);
    expect(orden(desplazarGrupoEnNav(grupos, "cultivo", -1))).toEqual(["cultivo", "dia", "estaciones", "gestion"]);
    expect(orden(desplazarGrupoEnNav(grupos, "cultivo", 1))).toEqual(["dia", "estaciones", "cultivo", "gestion"]);
    expect(orden(desplazarGrupoEnNav(grupos, "estaciones", 1))).toEqual(["dia", "cultivo", "gestion", "estaciones"]);
    expect(desplazarGrupoEnNav(grupos, "dia", -1)).toBeNull();
    expect(desplazarGrupoEnNav(grupos, "gestion", 1)).toBeNull();
    // Las entradas siguen en su grupo.
    expect(desplazarGrupoEnNav(grupos, "gestion", -1)!.find((g) => g.id === "gestion")!.entradas).toEqual(grupos.find((g) => g.id === "gestion")!.entradas);
  });

  it("la barra trae «Ordenar» para el dedo; sin pulsarlo, ningún botón «Subir» ni «Bajar»", () => {
    navegacion.ruta = "/";
    const html = renderToStaticMarkup(nav(entradasNav(CAJAS)));
    expect(html).toMatch(/<button[^>]*data-ordenar-nav="true"[^>]*>Ordenar<\/button>/);
    expect(html).not.toContain("data-mover-nav");
  });

  it("la barra pinta el orden que le llega, con las entradas arrastrables y sin «Restablecer» si es el de fábrica", () => {
    navegacion.ruta = "/";
    const entradas = entradasNav(CAJAS);
    const fabrica = renderToStaticMarkup(nav(entradas));
    expect(fabrica).toMatch(/<li draggable="true"/);
    expect(fabrica).toMatch(/<p[^>]*\sid="nav-dia" draggable="true"/);
    expect(fabrica).not.toContain("data-restablecer-nav");
    const propio = moverEnNav(ordenarNav(entradas), { tipo: "grupo", id: "gestion", antesDe: "dia" });
    const html = renderToStaticMarkup(createElement(Navegacion, { entradas, grupos: propio }));
    expect([...html.matchAll(/data-grupo-nav="([^"]+)"/g)].map((m) => m[1])).toEqual(["gestion", "dia", "cultivo", "estaciones"]);
    expect(html).toContain("Restablecer el orden");
  });

  it("dos cajas nunca comparten número en la barra: el de su nombre si es único, si no el menor libre", () => {
    const n = (nombres: string[]) => {
      const numeros = numerosCajas(nombres.map((nombre, i) => ({ id: i + 10, nombre })));
      return nombres.map((_, i) => numeros.get(i + 10));
    };
    // «Caja A» y «Caja B» daban las dos «CA».
    expect(n(["Caja A", "Caja B"])).toEqual(["1", "2"]);
    expect(n(["Caja 2 · Shiitake", "Caja 1 · Gírgola"])).toEqual(["2", "1"]);
    // El número del nombre manda, y los que no lo tienen toman los libres.
    expect(n(["Sala norte", "Caja 1", "Sala sur"])).toEqual(["2", "1", "3"]);
    // Repetido en dos nombres, no vale para ninguna.
    expect(n(["Caja 1 arriba", "Caja 1 abajo", "Caja 03"])).toEqual(["1", "2", "3"]);
    expect(new Set(n(["Caja 1", "Caja 1", "Caja 2", "x", "y"])).size).toBe(5);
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

  it("el título de la pestaña empieza por «(N)» con alertas pendientes y queda igual sin ninguna", () => {
    expect(titulosPestana(0)).toEqual({ default: "setops", template: "%s · setops" });
    expect(titulosPestana(1)).toEqual({ default: "(1) setops", template: "(1) %s · setops" });
    expect(titulosPestana(12).template).toBe("(12) %s · setops");
  });

  it("el contador de alertas dice cuántas hay, y nada si no hay ninguna", () => {
    expect(textoContadorAlertas(0)).toBe("");
    expect(textoContadorAlertas(1)).toBe("1 alerta activa");
    expect(textoContadorAlertas(3)).toBe("3 alertas activas");
  });
});

describe("subsecciones de Cultivos", () => {
  it("En curso (el día a día) | Todos | Diario | Flujo de fases | Especies y recetas | Perfiles | Etiquetas", () => {
    // Comparar está dentro de Todos; Flujo y «Especies y recetas» conservan sus rutas (/especies redirige a /recetas).
    expect(SUBSECCIONES_CULTIVOS.map((p) => [p.titulo, p.href])).toEqual([
      ["En curso", "/cultivos"],
      ["Todos", "/cultivos/todos"],
      ["Diario", "/cultivos/diario"],
      ["Flujo de fases", "/flujo"],
      ["Especies y recetas", "/recetas"],
      ["Perfiles", "/perfiles"],
      ["Etiquetas", "/cultivos/etiquetas"],
    ]);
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

  it("con estaciones, su página enlaza al alta de Sistema y no lleva el formulario, copia de seguridad ni variables de entorno", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar(await Inicio({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('data-estacion="caja1"');
    expect(html).toMatch(/<a[^>]*href="\/sistema#estaciones"[^>]*data-anadir-estacion|<a[^>]*data-anadir-estacion[^>]*href="\/sistema#estaciones"/);
    expect(html).not.toContain('id="direccion"');
    expect(html).not.toContain('id="direccion"');
    expect(html).not.toContain("Copia de seguridad");
    expect(html).not.toContain("/api/copia");
    expect(html).not.toMatch(VARIABLES);
  });

  it("el panel de inicio es un cuadro de mandos: una tesela por caja, con sus cultivos y sus plazas libres, y lo próximo", async () => {
    // Sin estaciones manda a darlas de alta; con ellas y sin cultivos, a empezar uno.
    let html = pintar(await Panel({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("<h1>Cultivos en marcha</h1>");
    expect(html).toContain("data-sin-estaciones");
    expect(html).not.toContain('id="que-toca"');
    const caja1 = guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual").estacion;
    const caja2 = guardarEstacion(new EstacionSimulada({ nombre: "caja2" }).info(), "10.0.0.10", "manual").estacion;
    html = pintar(await Panel({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("data-sin-cultivos");
    expect(html).toContain("Ningún cultivo en marcha · sin alertas activas · 4 plazas libres");
    // Las cajas vacías también tienen su tesela, con sus plazas libres.
    expect([...html.matchAll(/<section[^>]*\sdata-caja="([^"]+)"/g)].map((m) => m[1])).toEqual(["caja1", "caja2"]);
    expect(html).toContain("Vacía, 2 plazas libres");
    // Y la cola, vacía.
    expect(html).toContain("data-nada-que-toca");

    const ahora = Math.floor(Date.now() / 1000);
    const a = crearCultivo(caja1.id, { nombre: "Bloque A", inicio: ahora - 3 * 86_400 });
    const b = crearCultivo(caja1.id, { nombre: "Bloque B", inicio: ahora - 86_400 });
    programar(a.id, { perfil: "predefinido:girgola", cuando: ahora + 5 * 86_400, fase: { nombre: "Fructificación", dias: null } }, ahora);
    html = pintar(await Panel({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("2 cultivos en marcha en 1 caja · sin alertas activas · 2 plazas libres");
    // Una tesela por caja; la de caja1 con sus dos cultivos y el que manda señalado.
    expect([...html.matchAll(/<section[^>]*\sdata-caja="([^"]+)"/g)].map((m) => m[1])).toEqual(["caja1", "caja2"]);
    expect([...html.matchAll(/<li[^>]*?\sdata-cultivo="([^"]+)"/g)].map((m) => m[1])).toEqual(["Bloque A", "Bloque B"]);
    expect((html.match(/data-manda/g) ?? []).length).toBe(1);
    expect(html).toContain(`href="/cultivos/${a.id}?panel=anotar"`);
    expect(html).toContain(`href="/cultivos/${b.id}"`);
    const tesela1 = new RegExp(`<section[^>]*data-tesela="${caja1.id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
    expect(tesela1).toContain("Sin plazas libres");
    // Lo próximo.
    const proximos = /<section id="proximos"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(proximos).toContain("Bloque A");
    expect(proximos).toContain("<strong>Fructificación</strong>");
    // Cada cultivo se puede arrastrar, y las cajas con sitio lo reciben (la que está llena, no).
    const tarjetas = [...html.matchAll(/<li[^>]*\sdata-cultivo="[^>]*>/g)].map((m) => m[0]);
    expect(tarjetas).toHaveLength(2);
    for (const t of tarjetas) {
      expect(t).toContain('draggable="true"');
      expect(t).toContain(`data-caja-id="${caja1.id}"`);
    }
    expect(tarjetas[0]).toContain(`data-cultivo-id="${a.id}"`);
    expect(html).toMatch(new RegExp(`<section[^>]*data-soltar-caja="${caja1.id}"[^>]*data-plazas-libres="0"`));
    expect(html).toMatch(new RegExp(`<section[^>]*data-soltar-caja="${caja2.id}"[^>]*data-caja-nombre="caja2"[^>]*data-plazas-libres="2"`));
    expect(html).toContain("data-trasladar");
    // No es la página de estaciones: ni alta ni identidad de las placas.
    expect(html).not.toContain('id="direccion"');
    expect(html).not.toContain(caja2.mac);

    // El panel derecho con las consignas de cada caja se abre con ?panel=consignas-<id>.
    expect(html).toContain(`href="/?panel=consignas-${caja1.id}"`);
    expect(html).toContain(`href="/?panel=consignas-${caja2.id}"`);
    expect(html).not.toMatch(/<aside[^>]*data-panel=/);
    const conPanel = pintar(await Panel({ searchParams: Promise.resolve({ panel: `consignas-${caja1.id}` }) }));
    expect(conPanel).toMatch(new RegExp(`<aside[^>]*data-panel="consignas-${caja1.id}"`));
    expect(conPanel).toMatch(/<a[^>]*href="\/"[^>]*data-cierra-panel="true"[^>]*>Cerrar<\/a>|<a[^>]*data-cierra-panel="true"[^>]*href="\/"[^>]*>Cerrar<\/a>/);
    // También de una caja sin cultivo; de una que no existe, nada.
    expect(pintar(await Panel({ searchParams: Promise.resolve({ panel: `consignas-${caja2.id}` }) }))).toMatch(new RegExp(`<aside[^>]*data-panel="consignas-${caja2.id}"`));
    for (const panel of ["consignas-999", "otra-cosa"]) {
      expect(pintar(await Panel({ searchParams: Promise.resolve({ panel }) }))).not.toMatch(/<aside[^>]*data-panel=/);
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

  it("Sistema › Ajustes son sus grupos con su índice, cada uno con su estado y sus controles, y lo del despliegue en una tabla plegada", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = pintar(await Sistema());
    const titulos = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    const grupos = ["Estaciones", "Alertas e informe", "Agua y energía", "Etiquetas con QR", "Calendario en otras aplicaciones", "Copia de seguridad", "Atajos de teclado", "Como aplicación", "Acceso", "Restablecer", "Solo desde el despliegue"];
    expect(titulos).toEqual(grupos);
    // El índice lateral, con un enlace al ancla de cada grupo, en su orden.
    const indice = /<nav[^>]*aria-label="Grupos de ajustes"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
    expect([...indice.matchAll(/<a href="#([^"]+)"[^>]*>([^<]*)<\/a>/g)].map((m) => m[2])).toEqual(grupos);
    // Cada grupo es un acordeón en el móvil: el primero, abierto.
    expect([...html.matchAll(/<details\b([^>]*)data-plegable="([^"]+)"/g)].map((m) => [m[2], m[1].includes('open=""')])).toEqual([
      ["estaciones", true],
      ["alertas", false],
      ["consumo", false],
      ["etiquetas", false],
      ["calendario", false],
      ["copia", false],
      ["atajos", false],
      ["aplicacion", false],
      ["acceso", false],
      ["restablecer", false],
      ["despliegue", false],
    ]);
    // Lo que tiene pestaña propia o está en Referencia ya no está aquí: sus anclas de antes llevan allí.
    expect(html).not.toContain('id="version"');
    expect(html).not.toContain('id="papelera"');
    expect(html).toContain('data-clave="sin-definir"');
    expect(html).toContain("Hay 1 estación dada de alta.");
    expect(html).toContain('id="direccion"');
    expect(html).toContain("Enviar notificación de prueba");
    // Sin canales configurados no hay estado de entrega que enseñar: el apartado queda como era.
    expect(html).toContain("<strong>Sin canal de notificación</strong>: solo se ven en la web.");
    expect(html).not.toContain("data-estado-canal");
    expect(html).toContain('href="/informes"');
    expect(html).toContain('href="/api/copia"');
    // Las variables de entorno, solo en la tabla plegada, con su estado.
    const despliegue = /<details[^>]*data-variables-despliegue[^>]*>([\s\S]*?)<\/details>/.exec(html)?.[1] ?? "";
    expect(despliegue).toContain("SETOPS_NTFY_URL");
    expect(despliegue).toContain("SETOPS_RETENCION_DIAS");
    expect(html.replace(despliegue, "")).not.toMatch(/SETOPS_/);
  });
});

describe("títulos", () => {
  it("sin alertas la plantilla es «%s · setops»", () => {
    expect(titulosPestana(0)).toEqual({ default: "setops", template: "%s · setops" });
  });

  it("Cultivos, Recetas, Sistema, Cableado y un cultivo tienen títulos distintos", async () => {
    const estacion = guardarEstacion(new EstacionSimulada({ nombre: "caja9" }).info(), "10.0.0.10", "manual").estacion;
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola otoño", inicio: 1_780_000_000 });
    const deCultivo = await metaCultivo({ params: Promise.resolve({ id: String(cultivo.id) }) });
    const titulos = [metaCultivos.title, metaRecetas.title, metaSistema.title, metaCableado.title, metaEstaciones.title, deCultivo.title];
    expect(titulos).toEqual(["Cultivos", "Especies y recetas · Cultivos", "Sistema", "Cableado · Referencia", "Estaciones", "Gírgola otoño · Cultivos"]);
    expect(new Set(titulos).size).toBe(titulos.length);
    expect((await metaCultivo({ params: Promise.resolve({ id: "999999" }) })).title).toBe("Cultivo no encontrado");
  });
});
