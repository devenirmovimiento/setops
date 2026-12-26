// Las cajas de la barra lateral cuando son muchas (src/lib/navegacion.ts, «Las cajas de la
// barra»): grupos por zona plegables, fijadas, filtro por nombre y el tope de
// `UMBRAL_CAJAS_BARRA`; el orden propio dentro de cada zona, la cookie del dispositivo y los
// grupos del selector de caja del móvil. Con N grande (30, 200) y con pocas cajas.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ESTACIONES_SIN_TODAS, UMBRAL_CAJAS_BARRA } from "@/lib/umbrales-cajas";

const navegacion = vi.hoisted(() => ({ ruta: "/" }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => navegacion.ruta,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const {
  CLAVE_SIN_ZONA,
  alternarCajasNav,
  cajasDeLaBarra,
  desplazarEntreHermanos,
  entradasNav,
  esCajaNav,
  escribirCajasNav,
  escribirOrdenNav,
  gruposSelectorCaja,
  idCajaNav,
  insigniaEstacion,
  insigniaGrupoCajas,
  leerCajasNav,
  leerOrdenNav,
  ordenDe,
  ordenarNav,
} = await import("@/lib/navegacion");
const { Navegacion } = await import("@/app/componentes/navegacion");
const { NOMBRE_SIN_ZONA, VALOR_SIN_ZONA } = await import("@/lib/zonas");

type Entrada = ReturnType<typeof entradasNav>[number];

const ZONAS = [
  { id: 1, nombre: "Sala de incubación" },
  { id: 2, nombre: "Fructificación A" },
  { id: 3, nombre: "Laboratorio" },
];

/** `n` cajas `caja-01`…, repartidas entre las zonas 1, 2 y 3 por turnos; cada décima, sin zona. */
const estaciones = (n: number, conZona = true) =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    nombre: `caja-${String(i + 1).padStart(2, "0")}`,
    zona_id: conZona && (i + 1) % 10 !== 0 ? (i % 3) + 1 : null,
  }));

/** Las entradas de las cajas, con alertas en las de `conAlerta` (id de estación → cuántas, graves si > 1). */
const cajas = (n: number, zonas: typeof ZONAS | [] = ZONAS, conAlerta: Record<number, number> = {}): Entrada[] =>
  entradasNav(estaciones(n, zonas.length > 0), [], zonas)
    .filter(esCajaNav)
    .map((e) => {
      const alertas = conAlerta[idCajaNav(e)!];
      return alertas ? { ...e, insignia: insigniaEstacion(Array.from({ length: alertas }, () => ({ gravedad: alertas > 1 ? "grave" : "aviso" }))) } : e;
    });

const nombres = (g: { entradas: Entrada[] }) => g.entradas.map((e) => e.texto);

describe("entradasNav con muchas cajas", () => {
  it("«Todas» pasa a llamarse «Todas las cajas (N)» por encima del umbral, y solo entonces", () => {
    expect(UMBRAL_CAJAS_BARRA).toBe(8);
    const todas = (n: number) => entradasNav(estaciones(n, false)).find((e) => e.id === "todas")?.texto;
    expect(todas(ESTACIONES_SIN_TODAS)).toBe("Todas");
    expect(todas(8)).toBe("Todas");
    expect(todas(9)).toBe("Todas las cajas (9)");
    expect(todas(30)).toBe("Todas las cajas (30)");
    expect(todas(200)).toBe("Todas las cajas (200)");
  });

  it("sin zonas, las cajas quedan en el orden en que llegan y sin zona; con zonas, por zona y las sin zona al final", () => {
    const sin = entradasNav(estaciones(30, false)).filter(esCajaNav);
    expect(sin.map((e) => e.texto)).toEqual(estaciones(30).map((e) => e.nombre));
    expect(sin.every((e) => e.zona === undefined)).toBe(true);

    const con = entradasNav(estaciones(30), [], ZONAS).filter(esCajaNav);
    expect(con).toHaveLength(30);
    expect(con.map((e) => e.zona ?? 0)).toEqual([...Array(9).fill(1), ...Array(9).fill(2), ...Array(9).fill(3), 0, 0, 0]);
    // Dentro de cada zona, como llegan.
    expect(con.filter((e) => e.zona === 1).map((e) => e.texto).slice(0, 3)).toEqual(["caja-01", "caja-04", "caja-07"]);
    // Una entrada por caja, con su número distinto, por muchas que haya.
    const doscientas = entradasNav(estaciones(200), [], ZONAS).filter(esCajaNav);
    expect(new Set(doscientas.map((e) => e.id)).size).toBe(200);
    expect(new Set(doscientas.map((e) => (e.distintivo?.tipo === "caja" ? e.distintivo.numero : ""))).size).toBe(200);
  });

  it("el orden propio guardado cabe en la cookie y se recupera con 30 cajas", () => {
    const entradas = entradasNav(estaciones(30), [], ZONAS);
    const valor = escribirOrdenNav(ordenDe(ordenarNav(entradas)));
    expect(valor.length).toBeLessThan(3000);
    expect(ordenarNav(entradas, leerOrdenNav(valor))).toEqual(ordenarNav(entradas));
  });
});

describe("cajasDeLaBarra", () => {
  it("con pocas cajas y sin zonas no hay bloque: la barra queda como siempre", () => {
    for (const n of [0, 1, 2, 5, UMBRAL_CAJAS_BARRA]) expect(cajasDeLaBarra(cajas(n, []), []), `${n} cajas`).toBeNull();
    expect(cajasDeLaBarra(cajas(UMBRAL_CAJAS_BARRA + 1, []), [])).not.toBeNull();
  });

  it("con zonas y pocas cajas, un grupo por zona con todas sus cajas, y «Sin zona» al final", () => {
    const lista = estaciones(6).map((e, i) => ({ ...e, zona_id: i === 5 ? null : e.zona_id }));
    const b = cajasDeLaBarra(entradasNav(lista, [], ZONAS).filter(esCajaNav), ZONAS)!;
    expect(b.recortada).toBe(false);
    expect(b.grupos.map((g) => [g.titulo, g.clave, g.total, nombres(g)])).toEqual([
      ["Sala de incubación", 1, 2, ["caja-01", "caja-04"]],
      ["Fructificación A", 2, 2, ["caja-02", "caja-05"]],
      ["Laboratorio", 3, 1, ["caja-03"]],
      ["Sin zona", CLAVE_SIN_ZONA, 1, ["caja-06"]],
    ]);
    expect(b.ocultas).toBe(0);
    // «Sin zona» se llama igual, y vale lo mismo, que en el filtro de /estaciones.
    expect(NOMBRE_SIN_ZONA).toBe("Sin zona");
    expect(VALOR_SIN_ZONA).toBe(String(CLAVE_SIN_ZONA));
  });

  it("una zona sin cajas no sale, y una caja con una zona que ya no existe va a «Sin zona»", () => {
    const b = cajasDeLaBarra(
      [
        { ...cajas(1)[0], zona: 2 },
        { ...cajas(2)[1], zona: 99 },
      ],
      ZONAS,
    )!;
    expect(b.grupos.map((g) => g.titulo)).toEqual(["Fructificación A", "Sin zona"]);
  });

  it("con 30 cajas solo salen las que tienen alertas, las fijadas y la abierta; el resto se cuenta", () => {
    const todas = cajas(30, ZONAS, { 4: 1, 5: 3, 20: 1 });
    const b = cajasDeLaBarra(todas, ZONAS, { fijadas: [9], actual: "estacion-12" })!;
    expect(b.recortada).toBe(true);
    expect(b.filtrando).toBe(false);
    expect(b.grupos.map((g) => [g.titulo, g.total, nombres(g)])).toEqual([
      ["Sala de incubación", 9, ["caja-04"]],
      ["Fructificación A", 9, ["caja-05"]],
      ["Laboratorio", 9, ["caja-09", "caja-12"]],
      ["Sin zona", 3, ["caja-20"]],
    ]);
    expect(b.visibles).toBe(5);
    expect(b.ocultas).toBe(25);
    // Sin alertas, fijadas ni caja abierta, no sale ninguna: todas tras «Todas las cajas».
    const vacia = cajasDeLaBarra(cajas(30), ZONAS)!;
    expect(vacia.grupos).toEqual([]);
    expect(vacia.ocultas).toBe(30);
  });

  it("sin zonas y con muchas cajas, una sola lista sin cabecera, también recortada", () => {
    const b = cajasDeLaBarra(cajas(30, [], { 7: 2 }), [], { fijadas: [3] })!;
    expect(b.grupos).toHaveLength(1);
    expect(b.grupos[0].titulo).toBeNull();
    expect(nombres(b.grupos[0])).toEqual(["caja-03", "caja-07"]);
    // Aunque el dispositivo tenga plegado «sin zona» de cuando había zonas, sin cabecera no se pliega.
    expect(cajasDeLaBarra(cajas(30, [], { 7: 2 }), [], { plegadas: [CLAVE_SIN_ZONA] })!.grupos[0].plegado).toBe(false);
  });

  it("un grupo plegado no enseña sus cajas, pero sí la suma de sus alertas", () => {
    const todas = cajas(30, ZONAS, { 1: 1, 4: 3, 5: 1 });
    const b = cajasDeLaBarra(todas, ZONAS, { plegadas: [1] })!;
    const [sala, fruct] = b.grupos;
    expect(sala.plegado).toBe(true);
    expect(sala.entradas).toEqual([]);
    expect(sala.insignia).toEqual({ texto: "4", etiqueta: "4 alertas activas en «Sala de incubación»", urgente: true });
    expect(fruct.plegado).toBe(false);
    expect(nombres(fruct)).toEqual(["caja-05"]);
    expect(fruct.insignia).toEqual({ texto: "1", etiqueta: "1 alerta activa en «Fructificación A»", urgente: false });
    // Plegadas o no, las suyas no cuentan como escondidas tras «Todas las cajas».
    expect(b.visibles).toBe(3);
    expect(insigniaGrupoCajas(cajas(5), "Laboratorio")).toBeUndefined();
  });

  it("el filtro busca entre todas, sin mayúsculas ni tildes, y despliega los grupos", () => {
    const todas = cajas(30, ZONAS, { 4: 1 }).map((e) => (e.id === "estacion-2" ? { ...e, texto: "Fructificación norte" } : e));
    const b = cajasDeLaBarra(todas, ZONAS, { filtro: "  FRUCTIFICACION ", plegadas: [1, 2, 3] })!;
    expect(b.filtrando).toBe(true);
    expect(b.grupos.map((g) => [g.titulo, g.plegado, nombres(g)])).toEqual([["Fructificación A", false, ["Fructificación norte"]]]);
    const varias = cajasDeLaBarra(todas, ZONAS, { filtro: "caja-1" })!;
    // caja-10 … caja-19 (caja-01 no lleva «caja-1»).
    expect(varias.visibles).toBe(10);
    expect(varias.grupos.flatMap(nombres).sort()).toEqual(Array.from({ length: 10 }, (_, k) => `caja-1${k}`));
    const ninguna = cajasDeLaBarra(todas, ZONAS, { filtro: "no existe" })!;
    expect(ninguna.grupos).toEqual([]);
    expect(ninguna.visibles).toBe(0);
  });

  it("al editar una vista (`todo`) salen todas y desplegadas, para poder ocultar cualquiera", () => {
    const b = cajasDeLaBarra(cajas(30), ZONAS, { todo: true, plegadas: [1], filtro: "nada" })!;
    expect(b.visibles).toBe(30);
    expect(b.filtrando).toBe(false);
    expect(b.grupos.every((g) => !g.plegado && g.entradas.length === g.total)).toBe(true);
  });

  it("`total` decide el recorte cuando las cajas van repartidas en varios grupos de la barra", () => {
    const unas = cajas(4, [], { 2: 1 });
    expect(cajasDeLaBarra(unas, [])).toBeNull();
    expect(nombres(cajasDeLaBarra(unas, [], { total: 30 })!.grupos[0])).toEqual(["caja-02"]);
  });

  it("con 200 cajas sigue siendo una lista corta, y rápida", () => {
    const conAlerta = Object.fromEntries([3, 50, 120, 199].map((id) => [id, 1]));
    const todas = cajas(200, ZONAS, conAlerta);
    const t0 = performance.now();
    const b = cajasDeLaBarra(todas, ZONAS, { fijadas: [77], actual: "estacion-150" })!;
    expect(performance.now() - t0).toBeLessThan(200);
    expect(b.visibles).toBe(6);
    expect(b.ocultas).toBe(194);
    expect(b.grupos.reduce((n, g) => n + g.total, 0)).toBe(200);
  });
});

describe("orden propio dentro de cada zona", () => {
  it("una caja sube y baja entre las de su zona aunque en el orden guardado haya otras en medio", () => {
    // Orden propio con las zonas mezcladas: 1, 2, 3, 4… (zonas 1, 2, 3, 1…).
    const entradas = entradasNav(estaciones(6), [], ZONAS);
    const mezclado = leerOrdenNav("estaciones:estacion-1,estacion-2,estacion-3,estacion-4,estacion-5,estacion-6,graficas,reglas");
    const grupos = ordenarNav(entradas, mezclado);
    const sala = (gs: typeof grupos) => nombres(cajasDeLaBarra(gs.find((g) => g.id === "estaciones")!.entradas.filter(esCajaNav), ZONAS)!.grupos[0]);
    expect(sala(grupos)).toEqual(["caja-01", "caja-04"]);
    const hermanos = ["estacion-1", "estacion-4"];
    const bajada = desplazarEntreHermanos(grupos, "estacion-1", 1, hermanos)!;
    expect(sala(bajada)).toEqual(["caja-04", "caja-01"]);
    // Las de las otras zonas no se han movido entre sí.
    const otras = (gs: typeof grupos) => gs.find((g) => g.id === "estaciones")!.entradas.map((e) => e.id).filter((id) => /estacion-[2356]/.test(id));
    expect(otras(bajada)).toEqual(otras(grupos));
    expect(sala(desplazarEntreHermanos(bajada, "estacion-1", -1, ["estacion-4", "estacion-1"])!)).toEqual(["caja-01", "caja-04"]);
    // En el borde, o con una que no es de las hermanas, no se puede.
    expect(desplazarEntreHermanos(grupos, "estacion-1", -1, hermanos)).toBeNull();
    expect(desplazarEntreHermanos(grupos, "estacion-4", 1, hermanos)).toBeNull();
    expect(desplazarEntreHermanos(grupos, "estacion-2", 1, hermanos)).toBeNull();
  });
});

describe("la cookie de las cajas fijadas y las zonas plegadas", () => {
  it("se escribe, se lee y descarta lo que no entiende", () => {
    expect(leerCajasNav(undefined)).toEqual({ fijadas: [], plegadas: [] });
    expect(leerCajasNav("f:3,7|p:0,2")).toEqual({ fijadas: [3, 7], plegadas: [0, 2] });
    expect(leerCajasNav("p:2|x:9|f:3,3,a,-1,7.5,")).toEqual({ fijadas: [3], plegadas: [2] });
    expect(leerCajasNav("f:" + "1,".repeat(2000))).toEqual({ fijadas: [], plegadas: [] });
    expect(escribirCajasNav({ fijadas: [], plegadas: [] })).toBe("");
    expect(escribirCajasNav({ fijadas: [3, 7], plegadas: [] })).toBe("f:3,7");
    const c = { fijadas: [3, 7], plegadas: [0, 2] };
    expect(leerCajasNav(escribirCajasNav(c))).toEqual(c);
  });

  it("alternar fija y deja de fijar, pliega y despliega, sin tocar lo otro", () => {
    const c = alternarCajasNav({ fijadas: [3], plegadas: [] }, "fijadas", 9);
    expect(c).toEqual({ fijadas: [3, 9], plegadas: [] });
    expect(alternarCajasNav(c, "fijadas", 3)).toEqual({ fijadas: [9], plegadas: [] });
    expect(alternarCajasNav(c, "plegadas", CLAVE_SIN_ZONA)).toEqual({ fijadas: [3, 9], plegadas: [0] });
  });
});

describe("la barra pintada", () => {
  const pintar = (entradas: Entrada[], extra: Partial<Parameters<typeof Navegacion>[0]> = {}) =>
    renderToStaticMarkup(createElement(Navegacion, { entradas, grupos: ordenarNav(entradas), ...extra }));
  const conAlertas = (entradas: Entrada[], ids: number[]) =>
    entradas.map((e) => (ids.includes(idCajaNav(e) ?? -1) ? { ...e, insignia: insigniaEstacion([{ gravedad: "grave" }]) } : e));

  it("con cinco cajas o menos y sin zonas es la de siempre: ni bloque, ni filtro, ni chinchetas, ni grupos", () => {
    navegacion.ruta = "/";
    for (const n of [1, 5]) {
      const html = pintar(entradasNav(estaciones(n, false)));
      for (const nuevo of ["data-cajas-nav", "data-filtro-cajas", "data-fijar-caja", "data-zona-nav", "aria-expanded", 'data-cajas="recortadas"']) {
        expect(html, `${n} cajas: ${nuevo}`).not.toContain(nuevo);
      }
      expect(html.match(/data-caja-nav=/g)).toHaveLength(n);
    }
    // Aunque el dispositivo traiga algo fijado o plegado de cuando había más.
    expect(pintar(entradasNav(estaciones(5, false)), { cajas: { fijadas: [1], plegadas: [0] } })).not.toContain("data-cajas-nav");
  });

  it("con zonas, cada grupo es un botón con aria-expanded que controla su lista", () => {
    navegacion.ruta = "/";
    const html = pintar(entradasNav(estaciones(6), [], ZONAS), { zonas: ZONAS, cajas: { fijadas: [], plegadas: [2] } });
    expect(html.match(/data-zona-nav=/g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*aria-controls="cajas-nav-estaciones-1"/);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="cajas-nav-estaciones-2"/);
    expect(html).toMatch(/<ul id="cajas-nav-estaciones-2"[^>]*hidden=""/);
    // Pocas cajas: ni filtro ni chinchetas, y todas las de las zonas desplegadas.
    expect(html).not.toContain("data-filtro-cajas");
    expect(html).not.toContain("data-fijar-caja");
    expect(html.match(/data-caja-nav=/g)).toHaveLength(4);
  });

  it("con 30 cajas salen el filtro, las que tienen alertas, las fijadas y la abierta, cada una con su chincheta", () => {
    navegacion.ruta = "/estaciones/12/historico";
    const entradas = conAlertas(entradasNav(estaciones(30), [], ZONAS), [4, 5]);
    const html = pintar(entradas, { zonas: ZONAS, cajas: { fijadas: [9], plegadas: [1] } });
    expect(html).toContain('data-cajas="recortadas"');
    expect(html).toContain("Todas las cajas (30)");
    expect(html).toMatch(/<input[^>]*type="search"[^>]*aria-label="Filtrar las 30 cajas por nombre"/);
    // La sala (plegada) no enseña su caja con alerta, pero sí cuántas alertas tiene.
    expect([...html.matchAll(/data-entrada="estacion-(\d+)"/g)].map((m) => m[1])).toEqual(["5", "9", "12"]);
    expect(html).toContain("1 alerta activa en «Sala de incubación»");
    expect(html).toMatch(/aria-current="page"[^>]*data-entrada="estacion-12"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Dejar de fijar «caja-09» en la barra"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*aria-label="Fijar «caja-05» en la barra"/);
    // Lo que no son cajas sigue en su sitio.
    for (const id of ["todas", "graficas", "reglas", "sistema", "referencia"]) expect(html).toContain(`data-entrada="${id}"`);
  });
});

describe("gruposSelectorCaja (el selector de caja del móvil)", () => {
  const lista = (n: number, conAlerta: Record<number, "grave" | "aviso"> = {}, conZona = true) =>
    estaciones(n, conZona).map((e) => ({
      id: e.id,
      nombre: e.nombre,
      zona: e.zona_id,
      insignia: conAlerta[e.id] ? insigniaEstacion([{ gravedad: conAlerta[e.id] }]) : undefined,
    }));

  it("sin zonas, un grupo sin título con las que tienen alertas primero (las graves, antes)", () => {
    const g = gruposSelectorCaja(lista(6, { 4: "aviso", 5: "grave" }, false));
    expect(g).toHaveLength(1);
    expect(g[0].titulo).toBeNull();
    expect(g[0].cajas.map((c) => c.nombre)).toEqual(["caja-05", "caja-04", "caja-01", "caja-02", "caja-03", "caja-06"]);
  });

  it("con zonas, un grupo por zona en su orden y «Sin zona» al final, cada uno con sus alertas primero", () => {
    const g = gruposSelectorCaja(lista(30, { 7: "aviso", 20: "grave" }), ZONAS);
    expect(g.map((x) => [x.titulo, x.cajas.length])).toEqual([
      ["Sala de incubación", 9],
      ["Fructificación A", 9],
      ["Laboratorio", 9],
      ["Sin zona", 3],
    ]);
    expect(g[0].cajas[0].nombre).toBe("caja-07");
    expect(g[3].cajas.map((c) => c.nombre)).toEqual(["caja-20", "caja-10", "caja-30"]);
  });

  it("el buscador deja las que llevan el texto y quita los grupos que se quedan vacíos", () => {
    const g = gruposSelectorCaja(lista(30), ZONAS, "CAJA-2");
    expect(g.flatMap((x) => x.cajas.map((c) => c.nombre)).sort()).toEqual(["caja-20", "caja-21", "caja-22", "caja-23", "caja-24", "caja-25", "caja-26", "caja-27", "caja-28", "caja-29"]);
    expect(gruposSelectorCaja(lista(30), ZONAS, "caja-20").map((x) => x.titulo)).toEqual(["Sin zona"]);
    expect(gruposSelectorCaja(lista(30), ZONAS, "nada")).toEqual([]);
  });
});
