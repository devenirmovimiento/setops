// Búsqueda global (src/lib/busqueda.ts): qué encuentra, sin mirar acentos ni mayúsculas, sus
// límites, que no da nada sin sesión (la ruta de la paleta y la página `/buscar`), y la
// paleta (paleta.tsx) y la página pintadas en estático.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const peticion = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  db: null as DatabaseSync | null,
  dbTocada: false,
  ruta: "/",
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
  }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => {
    peticion.dbTocada = true;
    return peticion.db!;
  },
}));
class Redireccion extends Error {
  constructor(public destino: string) {
    super(`redirect ${destino}`);
  }
}
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => peticion.ruta,
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (destino: string) => {
    throw new Redireccion(destino);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { abrirBaseDeDatos } = await import("@/lib/db");
const { anotar, cerrarCultivo, crearCultivo } = await import("@/lib/cultivos");
const { guardarReceta } = await import("@/lib/recetas");
const { guardarGrafica } = await import("@/lib/graficas-guardadas");
const { completarTarea, crearTarea } = await import("@/lib/tareas");
const { COOKIE_SESION, crearValorSesion } = await import("@/lib/sesion");
const {
  GRUPOS_BUSQUEDA,
  LIMITE_PALETA,
  LONGITUD_CONSULTA,
  MAXIMO_TERMINOS,
  buscar,
  extracto,
  limpiarConsulta,
  normalizar,
  terminosDe,
  textoTotal,
  trozos,
} = await import("@/lib/busqueda");
const { AJUSTES_ESTACION, AJUSTES_SISTEMA } = await import("@/lib/busqueda-ajustes");
const { SECCIONES_ESTACION } = await import("@/lib/secciones-estacion");
const { GRUPOS_AJUSTES } = await import("@/lib/secciones-web");
const { GET } = await import("@/app/api/buscar/route");
const { default: PaginaBuscar, metadata } = await import("@/app/buscar/page");
const { DialogoPaleta, Paleta, esAtajoPaleta, moverActiva, rutaBuscar } = await import("@/app/componentes/paleta");
const { Navegacion } = await import("@/app/componentes/navegacion");
const { Resaltado } = await import("@/app/componentes/resaltado");
const { entradasNav, ordenarNav } = await import("@/lib/navegacion");
const { iconoDe } = await import("@/app/componentes/icono-nav");

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// Mediodía del 10 de junio de 2026 en Madrid.
const AHORA = Date.UTC(2026, 5, 10, 10, 0) / 1000;
const CLAVE = "una clave larga de prueba";

let db: DatabaseSync;
let girgola: number;
let shiitake: number;
let cerrado: number;

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  peticion.cookies.clear();
  db = abrirBaseDeDatos(":memory:");
  peticion.db = db;
  const alta = db.prepare("INSERT INTO estaciones (mac, nombre, nombre_red, direccion, origen) VALUES (?, ?, ?, ?, 'manual')");
  alta.run("AA:BB:CC:DD:EE:01", "Caja del sótano", "caja1", "192.168.1.61");
  alta.run("AA:BB:CC:DD:EE:02", "caja2", "caja2", "setops-caja2.local");
  girgola = crearCultivo(1, { nombre: "Gírgola de otoño", especie: "Gírgola", sustrato: "Paja de trigo", inicio: AHORA - 9 * DIA }, db).id;
  shiitake = crearCultivo(2, { nombre: "SHIITAKE en serrín", notas: "El bloque vino de un intercambio con Íñigo.", inicio: AHORA - 5 * DIA }, db).id;
  cerrado = crearCultivo(2, { nombre: "Melena de león", inicio: AHORA - 60 * DIA }, db).id;
  cerrarCultivo(cerrado, AHORA - 20 * DIA, db);
  anotar(girgola, { ts: AHORA - 2 * DIA, tipo: "incidencia", texto: "Aparece moho verde en una esquina del bloque; lo retiro con una cuchara." }, db);
  anotar(shiitake, { ts: AHORA - DIA, tipo: "nota", texto: "Primordios a la vista." }, db);
  crearTarea({ tipo: "mantenimiento", titulo: "Cambiar el filtro HEPA", detalle: "El repuesto está en el cajón.", estacion_id: 1 }, ZONA, AHORA, db);
  const hecha = crearTarea({ tipo: "compra", titulo: "Comprar serrín de haya" }, ZONA, AHORA, db);
  completarTarea(hecha.id, ZONA, AHORA, db);
  guardarReceta(
    { nombre: "Gírgola rápida", descripcion: "Para el verano", fases: [{ nombre: "Colonización", perfil: "predefinido:incubacion", dias: null }] },
    null,
    db,
  );
  peticion.dbTocada = false;
});
afterEach(() => {
  delete process.env.SETOPS_CLAVE;
  db.close();
  peticion.db = null;
});

const pintar = (nodo: ReactNode) => renderToStaticMarkup(createElement("div", null, nodo));
const busca = (consulta: unknown, limite?: number) => buscar(consulta, { limite, zona: ZONA }, db);
/** Los títulos de un grupo de una búsqueda. */
const titulos = (consulta: string, tipo: string, limite?: number) =>
  busca(consulta, limite)
    .grupos.find((g) => g.tipo === tipo)
    ?.resultados.map((r) => r.titulo) ?? [];
const grupo = (consulta: string, tipo: string, limite?: number) => busca(consulta, limite).grupos.find((g) => g.tipo === tipo);

describe("normalizar, términos y resaltado", () => {
  it("quita tildes, diéresis y mayúsculas, también las tildes combinadas", () => {
    expect(normalizar("Gírgola")).toBe("girgola");
    expect(normalizar("PINGÜINO Íñigo")).toBe("pinguino inigo");
    expect(normalizar("gírgola")).toBe("girgola");
  });

  it("la consulta se recorta y se parte en palabras sin repetir, con un máximo", () => {
    expect(limpiarConsulta("  moho  ")).toBe("moho");
    expect(limpiarConsulta(undefined)).toBe("");
    expect(limpiarConsulta(["moho"])).toBe("");
    expect(limpiarConsulta("x".repeat(500))).toHaveLength(LONGITUD_CONSULTA);
    expect(terminosDe("  Moho   VERDE moho ")).toEqual(["moho", "verde"]);
    expect(terminosDe("a b c d e f g h i")).toHaveLength(MAXIMO_TERMINOS);
    expect(terminosDe("   ")).toEqual([]);
  });

  it("resalta el término donde está, aunque el texto lleve tilde o mayúsculas y la consulta no", () => {
    expect(trozos("Gírgola de otoño", ["girgola"])).toEqual([
      { texto: "Gírgola", marca: true },
      { texto: " de otoño", marca: false },
    ]);
    expect(trozos("SHIITAKE en serrín", ["serrin", "shii"]).filter((t) => t.marca).map((t) => t.texto)).toEqual(["SHII", "serrín"]);
    // Con la tilde como carácter combinado, el tramo se la lleva entera.
    expect(trozos("gírgola", ["gi"])[0]).toEqual({ texto: "gí", marca: true });
    // Dos términos que se pisan dan un solo tramo; sin coincidencia, el texto entero sin marcar.
    expect(trozos("primordios", ["primor", "mordios"])).toEqual([{ texto: "primordios", marca: true }]);
    expect(trozos("nada", ["xyz"])).toEqual([{ texto: "nada", marca: false }]);
    expect(trozos("", ["a"])).toEqual([]);
  });

  it("Resaltado pinta lo buscado con <mark> y escapa el resto", () => {
    expect(renderToStaticMarkup(createElement(Resaltado, { texto: "Gírgola <b>", terminos: ["girgola"] }))).toMatch(
      /^<mark[^>]*>Gírgola<\/mark> &lt;b&gt;$/,
    );
  });

  it("un texto largo se recorta alrededor de la coincidencia", () => {
    const largo = `${"lorem ipsum ".repeat(20)}aparece moho verde ${"dolor sit amet ".repeat(20)}`;
    const corto = extracto(largo, ["moho"], 60);
    expect(corto.length).toBeLessThanOrEqual(62);
    expect(corto).toMatch(/^….*moho.*…$/);
    expect(extracto("corto\ny en dos líneas", ["x"])).toBe("corto y en dos líneas");
    // Sin coincidencia, el principio.
    expect(extracto(largo, ["nada"], 30)).toMatch(/^lorem ipsum/);
  });

  it("textoTotal cuenta los resultados", () => {
    expect(textoTotal([])).toBe("Sin resultados");
    expect(textoTotal(busca("historico sotano").grupos)).toBe("1 resultado");
    expect(textoTotal(busca("caja2").grupos)).toMatch(/^\d+ resultados$/);
  });
});

describe("buscar", () => {
  it("encuentra cultivos en curso y cerrados, sin distinguir acentos ni mayúsculas", () => {
    for (const consulta of ["girgola", "GÍRGOLA", "gírgola", "Girgola de OTONO"]) {
      expect(titulos(consulta, "cultivo"), consulta).toEqual(["Gírgola de otoño"]);
    }
    expect(titulos("shiitake serrin", "cultivo")).toEqual(["SHIITAKE en serrín"]);
    const melena = grupo("melena", "cultivo")!.resultados[0];
    expect(melena).toMatchObject({ id: `cultivo-${cerrado}`, href: `/cultivos/${cerrado}`, detalle: "caja2 · cerrado" });
    expect(grupo("otoño", "cultivo")!.resultados[0].detalle).toBe("Gírgola · Caja del sótano · en curso");
  });

  it("un cultivo sale también por su sustrato, sus notas o su caja, y dice por qué", () => {
    expect(grupo("trigo", "cultivo")!.resultados[0]).toMatchObject({ titulo: "Gírgola de otoño", detalle: expect.stringContaining("Paja de trigo") });
    expect(grupo("inigo", "cultivo")!.resultados[0].detalle).toContain("intercambio con Íñigo");
    // Los de una caja: primero los que están en curso.
    expect(titulos("caja2", "cultivo")).toEqual(["SHIITAKE en serrín", "Melena de león"]);
  });

  it("todas las palabras tienen que estar", () => {
    expect(titulos("girgola otoño", "cultivo")).toEqual(["Gírgola de otoño"]);
    expect(busca("girgola primavera").grupos.find((g) => g.tipo === "cultivo")).toBeUndefined();
  });

  it("encuentra estaciones por su nombre en la web, el de la placa, la dirección o la MAC", () => {
    expect(grupo("sotano", "estacion")!.resultados[0]).toMatchObject({ titulo: "Caja del sótano", href: "/estaciones/1", detalle: "caja1 · 192.168.1.61" });
    expect(titulos("caja1", "estacion")).toEqual(["Caja del sótano"]);
    expect(titulos("192.168.1.61", "estacion")).toEqual(["Caja del sótano"]);
    expect(titulos("dd:ee:02", "estacion")).toEqual(["caja2"]);
  });

  it("encuentra tareas pendientes y hechas, por el título o el detalle", () => {
    expect(grupo("hepa", "tarea")!.resultados[0]).toMatchObject({
      titulo: "Cambiar el filtro HEPA",
      detalle: "Mantenimiento · pendiente · Caja del sótano",
      href: "/tareas?tarea=1#tarea-1",
    });
    expect(grupo("cajon", "tarea")!.resultados[0].detalle).toContain("El repuesto está en el cajón.");
    expect(grupo("serrin haya", "tarea")!.resultados[0]).toMatchObject({ detalle: "Compra · hecha", href: "/tareas#hechas" });
  });

  it("encuentra recetas predefinidas y propias, y especies por su nombre común o científico", () => {
    const recetas = grupo("girgola", "receta")!;
    // Las propias, primero.
    expect(recetas.resultados[0]).toMatchObject({
      titulo: "Gírgola rápida",
      href: "/recetas#receta-propia-1",
      detalle: "Propia · Para el verano",
    });
    expect(recetas.resultados.some((r) => r.href.startsWith("/recetas#receta-predefinida-"))).toBe(true);
    // Por el nombre de una fase.
    expect(titulos("colonizacion", "receta")).toContain("Gírgola rápida");
    expect(grupo("pleurotus ostreatus", "especie")!.resultados[0]).toMatchObject({ titulo: "Gírgola", href: "/recetas#girgola" });
    expect(titulos("GIRGOLA", "especie")).toContain("Gírgola");
  });

  it("encuentra anotaciones del diario por su texto y lleva a ellas", () => {
    const moho = grupo("MOHO verde", "anotacion")!.resultados[0];
    expect(moho.titulo).toContain("moho verde");
    expect(moho.detalle).toBe("Incidencia · Gírgola de otoño · 8 jun 2026");
    expect(moho.href).toBe(`/cultivos/${girgola}/diario?anotacion=1#anotacion-1`);
    expect(titulos("primordios", "anotacion")).toEqual(["Primordios a la vista."]);
  });

  it("encuentra las páginas por su nombre, las de cada estación incluidas", () => {
    expect(grupo("flujo", "pagina")!.resultados[0]).toMatchObject({ titulo: "Flujo de fases", href: "/flujo" });
    expect(grupo("informes", "pagina")!.resultados[0]).toMatchObject({ titulo: "Informes", href: "/informes" });
    expect(titulos("copia de seguridad", "pagina")).toEqual(["Sistema"]);
    expect(grupo("historico sotano", "pagina")!.resultados[0]).toMatchObject({
      titulo: "Histórico de Caja del sótano",
      href: "/estaciones/1/historico",
    });
  });

  it("ofrece las acciones frecuentes: empezar un cultivo, apuntar una tarea, anotar en uno en curso y las consignas de una caja", () => {
    expect(grupo("empezar", "accion")!.resultados[0]).toMatchObject({ titulo: "Empezar un cultivo", href: "/cultivos?panel=nuevo" });
    expect(grupo("apuntar", "accion")!.resultados[0]).toMatchObject({ titulo: "Apuntar una tarea", href: "/tareas#nueva" });
    // Anotar: solo en los que están en curso.
    expect(titulos("anotar", "accion")).toEqual(["Anotar en SHIITAKE en serrín", "Anotar en Gírgola de otoño"]);
    expect(grupo("anotar girgola", "accion")!.resultados[0].href).toBe(`/cultivos/${girgola}?panel=anotar`);
    expect(titulos("anotar melena", "accion")).toEqual([]);
    expect(grupo("consignas sotano", "accion")!.resultados[0]).toMatchObject({
      titulo: "Abrir las consignas de Caja del sótano",
      href: "/estaciones/1/configuracion#consignas",
    });
  });

  it("ofrece abrir cada gráfica guardada del explorador", () => {
    guardarGrafica("Humedad del sótano", "e=1&m=humedad&r=7d", db);
    expect(grupo("grafica sotano", "accion")!.resultados).toEqual([
      expect.objectContaining({ titulo: "Abrir la gráfica «Humedad del sótano»", detalle: "Gráficas guardadas", href: "/graficas?e=1&m=humedad&r=7d" }),
    ]);
  });

  describe("ajustes", () => {
    /** La caja 1 con firmware moderno: ajustes, corrección del SHT45, luz y pide token; la 2, sin leer aún. */
    const conCapacidades = () => {
      db.prepare("UPDATE estaciones SET capacidades = ?, auth = 'token' WHERE id = 1").run(
        JSON.stringify(["consignas", "ajustes", "calibracion_co2", "correccion_sht45", "luz", "pausa"]),
      );
    };
    const hrefs = (consulta: string) => grupo(consulta, "ajuste", 50)?.resultados.map((r) => r.href) ?? [];

    it("«sonda» y «sustrato» llevan a «Instalación» de cada caja con capacidad `ajustes`, con su ancla", () => {
      conCapacidades();
      db.prepare("INSERT INTO estaciones (mac, nombre, nombre_red, direccion, origen, capacidades) VALUES (?, ?, ?, ?, 'manual', ?)").run(
        "AA:BB:CC:DD:EE:03",
        "caja3",
        "caja3",
        "setops-caja3.local",
        JSON.stringify(["consignas", "ajustes"]),
      );
      for (const consulta of ["sonda", "sustrato", "SONDA del sustrato"]) {
        expect(hrefs(consulta), consulta).toEqual(["/estaciones/1/configuracion#instalacion", "/estaciones/3/configuracion#instalacion"]);
      }
      expect(grupo("sonda", "ajuste")!.resultados[0]).toMatchObject({
        id: "ajuste-1-instalacion",
        titulo: "Instalación de Caja del sótano",
        detalle: expect.stringMatching(/^Configuración · sonda del sustrato/),
      });
      // La caja 2 aún no ha dicho qué sabe hacer: no se le ofrece.
      expect(hrefs("sonda caja2")).toEqual([]);
      // Por encima de «Páginas».
      const tipos = busca("instalacion").grupos.map((g) => g.tipo);
      expect(tipos.indexOf("ajuste")).toBeLessThan(tipos.indexOf("pagina") === -1 ? Infinity : tipos.indexOf("pagina"));
      expect(GRUPOS_BUSQUEDA.map((g) => g.tipo).slice(0, 3)).toEqual(["accion", "ajuste", "pagina"]);
    });

    it("«calibrar» da la instalación y la corrección del SHT45", () => {
      conCapacidades();
      expect(titulos("calibrar", "ajuste", 50)).toEqual(["Instalación de Caja del sótano", "Corrección de temperatura y humedad de Caja del sótano"]);
      expect(grupo("calibrar sht45", "ajuste")!.resultados[0].href).toBe("/estaciones/1/composicion#correccion");
    });

    it("«token» y «luz» solo en las cajas que tienen la sección", () => {
      expect(hrefs("token")).toEqual([]);
      expect(hrefs("horario luz")).toEqual([]);
      conCapacidades();
      expect(hrefs("token")).toEqual(["/estaciones/1/configuracion#token"]);
      expect(hrefs("horario luz")).toEqual(["/estaciones/1/configuracion#funciones"]);
      // Sin pedirlo, pero con uno guardado, también.
      db.prepare("UPDATE estaciones SET token = 'secreto' WHERE id = 2").run();
      expect(hrefs("token")).toEqual(["/estaciones/1/configuracion#token", "/estaciones/2/configuracion#token"]);
      // Ningún valor de la estación entra en lo que se busca ni en lo que se ve.
      expect(busca("secreto").grupos).toEqual([]);
      expect(JSON.stringify(busca("token"))).not.toContain("secreto");
      expect(busca("192.168.1.61").grupos.map((g) => g.tipo)).toEqual(["estacion"]);
    });

    it("«copia» da el grupo de copias de seguridad de Sistema", () => {
      expect(grupo("copia", "ajuste")!.resultados).toEqual([
        { id: "ajuste-sistema-copia", tipo: "ajuste", titulo: "Copia de seguridad", detalle: "Sistema · copias de seguridad, descargar y restaurar", href: "/sistema#copia" },
      ]);
      expect(hrefs("atajos teclado")).toEqual(["/sistema#atajos"]);
    });

    it("sin consulta no hay ajustes, y buscar no pregunta a ninguna placa", () => {
      const pedidas = vi.spyOn(globalThis, "fetch");
      conCapacidades();
      expect(busca("").grupos.map((g) => g.tipo)).toEqual(["accion", "pagina"]);
      busca("sonda");
      busca("calibrar");
      expect(pedidas).not.toHaveBeenCalled();
      pedidas.mockRestore();
    });

    it("todo `id` de busqueda-ajustes.ts existe en SECCIONES_ESTACION o en GRUPOS_AJUSTES, sin repetirse", () => {
      const secciones = new Set<string>(SECCIONES_ESTACION.map((s) => s.id));
      const grupos = new Set<string>(GRUPOS_AJUSTES.map((g) => g.id));
      for (const a of AJUSTES_ESTACION) expect(secciones.has(a.seccion), a.seccion).toBe(true);
      for (const a of AJUSTES_SISTEMA) expect(grupos.has(a.grupo), a.grupo).toBe(true);
      expect(new Set(AJUSTES_ESTACION.map((a) => a.seccion)).size).toBe(AJUSTES_ESTACION.length);
      expect(new Set(AJUSTES_SISTEMA.map((a) => a.grupo)).size).toBe(AJUSTES_SISTEMA.length);
      // Todos los grupos de Sistema se encuentran.
      expect([...grupos].sort()).toEqual(AJUSTES_SISTEMA.map((a) => a.grupo).sort());
      // Las secciones que pide la tarea, como mínimo.
      for (const id of ["consignas", "funciones", "plazas", "instalacion", "conectar-camara", "alertas-caja", "nombre", "token", "mantenimiento", "firmware", "piezas", "correccion", "pausa", "servicio", "quitar"]) {
        expect(AJUSTES_ESTACION.some((a) => a.seccion === id), id).toBe(true);
      }
    });
  });

  it("sin consulta da solo los atajos: acciones y páginas", () => {
    for (const consulta of ["", "   ", undefined, null, 7]) {
      const { consulta: leida, grupos } = busca(consulta);
      expect(leida).toBe("");
      expect(grupos.map((g) => g.tipo)).toEqual(["accion", "pagina"]);
      expect(grupos[1].resultados.map((r) => r.titulo)).toEqual(expect.arrayContaining(["Panel", "Flujo de fases", "Informes", "Sistema"]));
    }
  });

  it("sin resultados no devuelve ningún grupo", () => {
    expect(busca("zzzz no existe")).toEqual({ consulta: "zzzz no existe", grupos: [] });
  });

  it("los comodines de LIKE y las comillas se buscan como letras", () => {
    expect(busca("%").grupos).toEqual([]);
    expect(busca("_").grupos).toEqual([]);
    expect(busca("'; DROP TABLE cultivos; --").grupos).toEqual([]);
    expect(busca("\\").grupos).toEqual([]);
    crearCultivo(1, { nombre: "Lote 100% paja_fina", inicio: AHORA }, db);
    expect(titulos("100%", "cultivo")).toEqual(["Lote 100% paja_fina"]);
    expect(titulos("paja_f", "cultivo")).toEqual(["Lote 100% paja_fina"]);
    expect(titulos("pajaXf", "cultivo")).toEqual([]);
    expect(Number((db.prepare("SELECT COUNT(*) AS n FROM cultivos").get() as { n: number }).n)).toBe(4);
  });

  it("cada grupo tiene su límite y dice cuántos hay en total", () => {
    for (let i = 1; i <= 12; i++) {
      anotar(girgola, { ts: AHORA - i * 60, tipo: "nota", texto: `Riego número ${i}` }, db);
      crearTarea({ tipo: "general", titulo: `Riego de la bandeja ${i}` }, ZONA, AHORA, db);
    }
    const porDefecto = busca("riego");
    for (const tipo of ["anotacion", "tarea"]) {
      const g = porDefecto.grupos.find((x) => x.tipo === tipo)!;
      expect(g.resultados).toHaveLength(LIMITE_PALETA);
      expect(g.total).toBe(12);
    }
    // Las anotaciones, de la más reciente a la más antigua.
    expect(titulos("riego", "anotacion")[0]).toBe("Riego número 1");
    expect(grupo("riego", "tarea", 3)!.resultados).toHaveLength(3);
    expect(grupo("riego", "tarea", 50)).toMatchObject({ total: 12, resultados: { length: 12 } });
    // Un límite que no vale no deja el grupo vacío.
    expect(grupo("riego", "tarea", 0)!.resultados).toHaveLength(1);
  });

  it("los grupos salen en su orden y los id no se repiten", () => {
    const { grupos } = busca("a", 50);
    const orden = GRUPOS_BUSQUEDA.map((g) => g.tipo);
    expect(grupos.map((g) => g.tipo)).toEqual(orden.filter((t) => grupos.some((g) => g.tipo === t)));
    expect(grupos.length).toBeGreaterThanOrEqual(6);
    const ids = grupos.flatMap((g) => g.resultados.map((r) => r.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of grupos) for (const r of g.resultados) expect(r.href, r.id).toMatch(/^\/(?!\/)/);
  });
});

describe("sin sesión no se busca", () => {
  const pedir = (q: string) => GET(new Request(`http://setops.local/api/buscar?q=${encodeURIComponent(q)}`));

  it("la ruta de la paleta responde 401 sin tocar la base; con sesión, los resultados", async () => {
    process.env.SETOPS_CLAVE = CLAVE;
    const sin = await pedir("girgola");
    expect(sin.status).toBe(401);
    expect(await sin.json()).toMatchObject({ error: "no_autorizado" });
    expect(JSON.stringify(await (await pedir("girgola")).json())).not.toContain("Gírgola");
    expect(peticion.dbTocada).toBe(false);

    // Con una cookie manipulada, tampoco.
    const [caduca, firma] = crearValorSesion(CLAVE).split(".");
    peticion.cookies.set(COOKIE_SESION, `${Number(caduca) + 60}.${firma}`);
    expect((await pedir("girgola")).status).toBe(401);
    expect(peticion.dbTocada).toBe(false);

    peticion.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    const con = await pedir("girgola");
    expect(con.status).toBe(200);
    expect(con.headers.get("Cache-Control")).toBe("no-store");
    const cuerpo = await con.json();
    expect(cuerpo.consulta).toBe("girgola");
    expect(cuerpo.grupos.find((g: { tipo: string }) => g.tipo === "cultivo").resultados[0].titulo).toBe("Gírgola de otoño");
  });

  it("sin contraseña configurada la web es abierta y la ruta responde", async () => {
    const r = await pedir("");
    expect(r.status).toBe(200);
    expect((await r.json()).grupos.map((g: { tipo: string }) => g.tipo)).toEqual(["accion", "pagina"]);
  });

  it("la página /buscar manda a entrar sin sesión, sin tocar la base", async () => {
    process.env.SETOPS_CLAVE = CLAVE;
    await expect(PaginaBuscar({ searchParams: Promise.resolve({ q: "girgola" }) })).rejects.toMatchObject({ destino: "/entrar" });
    expect(peticion.dbTocada).toBe(false);
  });
});

describe("página /buscar", () => {
  const pagina = async (parametros: Record<string, string | string[]>) =>
    renderToStaticMarkup(await PaginaBuscar({ searchParams: Promise.resolve(parametros) }));

  it("es un formulario GET que funciona sin JavaScript, con los resultados por grupo y el término resaltado", async () => {
    expect(metadata.title).toBe("Buscar");
    const html = await pagina({ q: "girgola" });
    expect(html).toMatch(/<form[^>]* role="search" action="\/buscar" method="get">/);
    expect(html).toMatch(/<input id="buscar-q" type="search"[^>]*name="q" value="girgola"/);
    expect(html).toMatch(/<section[^>]* data-grupo="cultivo"><h2>Cultivos<\/h2>/);
    expect(html).toMatch(new RegExp(`<a href="/cultivos/${girgola}"><span><mark[^>]*>Gírgola</mark> de otoño`));
    expect(html).toMatch(/data-buscar-total="true">\d+ resultados para «girgola»\./);
    const grupos = [...html.matchAll(/data-grupo="([^"]+)"/g)].map((m) => m[1]);
    expect(grupos).toEqual(expect.arrayContaining(["accion", "cultivo", "receta", "especie"]));
  });

  it("sin consulta enseña los atajos; sin resultados, lo dice", async () => {
    const vacia = await pagina({});
    expect(vacia).not.toContain("data-buscar-total");
    expect([...vacia.matchAll(/data-grupo="([^"]+)"/g)].map((m) => m[1])).toEqual(["accion", "pagina"]);
    const nada = await pagina({ q: "zzzz" });
    expect(nada).toContain("Sin resultados para «zzzz».");
    expect(nada).not.toContain("data-grupo");
    // Un parámetro repetido no rompe: vale el primero.
    expect(await pagina({ q: ["melena", "otra"] })).toContain("Melena");
  });
});

describe("paleta", () => {
  const nada = () => {};

  it("«Buscar» va en la barra lateral: un enlace a /buscar (sin JavaScript) que anuncia su atajo", () => {
    const entradas = entradasNav([{ id: 1, nombre: "caja1" }]);
    const html = renderToStaticMarkup(createElement(Navegacion, { entradas, grupos: ordenarNav(entradas) }));
    const enlace = /<a[^>]*data-buscar="true"[^>]*>[\s\S]*?<\/a>/.exec(html)?.[0] ?? "";
    expect(enlace).toContain('href="/buscar"');
    expect(enlace).toContain('aria-keyshortcuts="Control+K Meta+K"');
    expect(enlace).toContain('aria-haspopup="dialog"');
    expect(enlace).toContain('title="Buscar (Ctrl+K)"');
    expect(enlace).toMatch(/<span[^>]*>Buscar<\/span>/);
    expect(enlace).toContain('data-icono="buscar"');
    expect(iconoDe("buscar")).toBe("buscar");
    // Dentro de la navegación, antes de los grupos; cerrada, no hay modal.
    expect(html.indexOf("data-buscar")).toBeGreaterThan(html.indexOf('aria-label="Secciones"'));
    expect(html.indexOf("data-buscar")).toBeLessThan(html.indexOf("data-grupo-nav"));
    expect(html).not.toContain("<dialog");
    expect(pintar(createElement(Paleta))).not.toContain("<dialog");
  });

  it("el modal es un combobox con su lista: grupos, opciones, la primera activa y el término resaltado", () => {
    const inicial = busca("girgola");
    const html = renderToStaticMarkup(createElement(DialogoPaleta, { alCerrar: nada, inicial }));
    expect(html).toMatch(/^<dialog[^>]* aria-label="Buscar"/);
    const campo = /<input[^>]*>/.exec(html)?.[0] ?? "";
    const idLista = /aria-controls="([^"]+)"/.exec(campo)?.[1];
    const idActiva = /aria-activedescendant="([^"]+)"/.exec(campo)?.[1];
    expect(campo).toContain('role="combobox"');
    expect(campo).toContain('aria-expanded="true"');
    expect(campo).toContain('aria-autocomplete="list"');
    expect(campo).toContain('type="search"');
    expect(campo).toContain('name="q"');
    expect(campo).toContain('value="girgola"');
    expect(campo).toContain("autofocus");
    expect(html).toMatch(new RegExp(`<div id="${idLista}" role="listbox" aria-label="Resultados"[^>]*>`));
    // El campo tiene etiqueta, y su estado se anuncia.
    const idCampo = /id="([^"]+)"/.exec(campo)?.[1];
    expect(html).toMatch(new RegExp(`<label for="${idCampo}"[^>]*>`));
    const idEstado = /aria-describedby="([^"]+)"/.exec(campo)?.[1];
    expect(html).toMatch(new RegExp(`<p id="${idEstado}" role="status"[^>]*>\\d+ resultados\\.</p>`));

    const opciones = [...html.matchAll(/<a[^>]*role="option"[^>]*>/g)].map((m) => m[0]);
    const total = inicial.grupos.reduce((n, g) => n + g.resultados.length, 0);
    expect(opciones).toHaveLength(total);
    expect(opciones.filter((o) => o.includes('aria-selected="true"'))).toHaveLength(1);
    expect(opciones[0]).toContain(`id="${idActiva}"`);
    expect(opciones[0]).toContain('aria-selected="true"');
    // El foco no entra en la lista: se recorre con las flechas.
    for (const o of opciones) expect(o).toContain('tabindex="-1"');
    expect(new Set(opciones.map((o) => /id="([^"]+)"/.exec(o)?.[1])).size).toBe(total);

    // Cada grupo, con su título ligado.
    const grupos = [...html.matchAll(/<div role="group" aria-labelledby="([^"]+)"[^>]* data-grupo="([^"]+)"><div id="([^"]+)" role="presentation"[^>]*>([^<]*)/g)];
    expect(grupos.map((m) => m[2])).toEqual(inicial.grupos.map((g) => g.tipo));
    for (const m of grupos) expect(m[1]).toBe(m[3]);
    expect(grupos.map((m) => m[4])).toEqual(inicial.grupos.map((g) => g.titulo));
    expect(html).toMatch(/<mark[^>]*>Gírgola<\/mark> de otoño/);
    // Sin JavaScript de por medio, Intro en el campo lleva a la página.
    expect(html).toMatch(/<form[^>]* role="search" action="\/buscar" method="get">/);
    expect(html).toContain('href="/buscar?q=girgola"');
  });

  it("sin resultados lo dice, no hay opción activa y la lista está plegada; mientras busca, también lo dice", () => {
    const html = renderToStaticMarkup(createElement(DialogoPaleta, { alCerrar: nada, inicial: busca("zzzz") }));
    const campo = /<input[^>]*>/.exec(html)?.[0] ?? "";
    expect(campo).toContain('aria-expanded="false"');
    expect(campo).not.toContain("aria-activedescendant");
    expect(html).toContain("Sin resultados para «zzzz».");
    expect(html).not.toContain('role="option"');
    const buscando = renderToStaticMarkup(createElement(DialogoPaleta, { alCerrar: nada }));
    expect(buscando).toContain("Buscando…");
    expect(buscando).toContain('aria-busy="true"');
  });

  it("un grupo recortado dice cuántos hay", () => {
    for (let i = 1; i <= 8; i++) crearTarea({ tipo: "general", titulo: `Riego ${i}` }, ZONA, AHORA, db);
    const html = renderToStaticMarkup(createElement(DialogoPaleta, { alCerrar: nada, inicial: busca("riego") }));
    expect(html).toMatch(/Tareas<span[^>]*> · 5 de 8<\/span>/);
  });

  it("Ctrl+K o ⌘K la abren; con Alt o Mayúsculas, u otra tecla, no", () => {
    const tecla = (e: Partial<KeyboardEvent>) => esAtajoPaleta({ key: "k", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...e });
    expect(tecla({ ctrlKey: true })).toBe(true);
    expect(tecla({ metaKey: true })).toBe(true);
    expect(tecla({ ctrlKey: true, key: "K" })).toBe(true);
    expect(tecla({})).toBe(false);
    expect(tecla({ ctrlKey: true, shiftKey: true })).toBe(false);
    expect(tecla({ ctrlKey: true, altKey: true })).toBe(false);
    expect(tecla({ ctrlKey: true, key: "j" })).toBe(false);
  });

  it("las flechas recorren las opciones y dan la vuelta; lo demás no mueve nada", () => {
    expect(moverActiva("ArrowDown", 0, 3)).toBe(1);
    expect(moverActiva("ArrowDown", 2, 3)).toBe(0);
    expect(moverActiva("ArrowUp", 0, 3)).toBe(2);
    expect(moverActiva("ArrowUp", 2, 3)).toBe(1);
    expect(moverActiva("ArrowDown", -1, 3)).toBe(0);
    expect(moverActiva("PageDown", 1, 20)).toBe(6);
    expect(moverActiva("PageDown", 18, 20)).toBe(19);
    expect(moverActiva("PageUp", 3, 20)).toBe(0);
    expect(moverActiva("ArrowDown", 0, 0)).toBeNull();
    for (const t of ["Enter", "Escape", "a", "Home", "ArrowLeft"]) expect(moverActiva(t, 0, 3)).toBeNull();
  });

  it("rutaBuscar lleva la consulta codificada", () => {
    expect(rutaBuscar("")).toBe("/buscar");
    expect(rutaBuscar("  ")).toBe("/buscar");
    expect(rutaBuscar(" moho verde & más ")).toBe("/buscar?q=moho%20verde%20%26%20m%C3%A1s");
  });

  it("los resultados llevan a anclas que existen: la tarea, la receta y la anotación tienen su id", async () => {
    const { ListaTareas } = await import("@/app/componentes/tareas");
    const { tareasPendientes } = await import("@/lib/tareas");
    const lista = renderToStaticMarkup(createElement(ListaTareas, { tareas: tareasPendientes({}, db), ahora_s: AHORA, zona: ZONA, conAncla: true }));
    expect(lista).toMatch(/<li id="tarea-1"[^>]* data-tarea="1"/);
    // Sin pedirlo no hay ancla: la misma lista puede salir dos veces en una página.
    expect(renderToStaticMarkup(createElement(ListaTareas, { tareas: tareasPendientes({}, db), ahora_s: AHORA, zona: ZONA }))).not.toContain('id="tarea-');
    const { default: Recetas } = await import("@/app/recetas/page");
    const recetas = renderToStaticMarkup(await Recetas());
    for (const r of grupo("girgola", "receta")!.resultados) expect(recetas, r.href).toContain(`id="${r.href.split("#")[1]}"`);
  });
});
