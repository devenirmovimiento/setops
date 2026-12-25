// Zonas (web/README.md, «Zonas»; src/lib/zonas.ts): la migración 51, crear, renombrar, ordenar
// y borrar zonas, la zona de cada caja, la agrupación que usan las listas, el filtro común
// `?zona=<id>` con su selector, que sin zonas la web no cambia, la zona en /api/v1 y en Home
// Assistant, y que la copia de seguridad las conserva.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const peticion = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (peticion.cookies.has(n) ? { name: n, value: peticion.cookies.get(n)! } : undefined),
    set: (n: string, v: string) => void peticion.cookies.set(n, v),
    delete: (n: string) => void peticion.cookies.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }),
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

const { abrirBaseDeDatos, db: dbCompartida } = await import("@/lib/db");
const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { buscarEstacion, guardarEstacion, listarEstaciones } = await import("@/lib/estaciones");
const zonas = await import("@/lib/zonas");
const { listaEstaciones, detalleEstacion } = await import("@/lib/api-v1");
const { equiposDeEstaciones } = await import("@/lib/integraciones");
const { gruposDeEntidades, paqueteHomeAssistant } = await import("@/lib/home-assistant");
const { configDeEntidad } = await import("@/lib/mqtt-home-assistant");
const { volcarBase } = await import("@/lib/copia");
const { SelectorZona } = await import("@/app/componentes/selector-zona");
const { SeccionNombre } = await import("@/app/componentes/seccion-nombre");
const { GestionZonas } = await import("@/app/sistema/zonas");
const { default: Estaciones } = await import("@/app/estaciones/page");
const acciones = await import("@/app/acciones-zonas");
const { leerAviso, COOKIE_AVISO } = await import("@/lib/aviso-temporal");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

const pintar = (nodo: ReactNode) => renderToStaticMarkup(createElement("div", null, nodo));

/** Da de alta una caja simulada en la base (la compartida del archivo, o la que se pase). */
function alta(nombre: string, db: DatabaseSync = dbCompartida()) {
  const sim = new EstacionSimulada({ nombre, aleatorio: () => 0.5 });
  return guardarEstacion(sim.info(), `${nombre}.local`, "manual", db).estacion;
}

const sinVivo = { vivo: () => undefined };

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_DEMO;
  peticion.cookies.clear();
  dbCompartida().exec("DELETE FROM estaciones; DELETE FROM zonas;");
});

describe("la migración 51", () => {
  it("sobre una base de la 50 con cajas: crea las zonas y deja cada caja sin zona", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    aplicarMigraciones(
      db,
      MIGRACIONES.filter((m) => m.id <= 50),
    );
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
    // Solo hasta la 51: las que vengan detrás no son de este test.
    expect(
      aplicarMigraciones(
        db,
        MIGRACIONES.filter((m) => m.id <= 51),
      ),
    ).toEqual([51]);
    expect(MIGRACIONES.find((m) => m.id === 51)!.nombre).toBe("zonas de las estaciones");
    expect(db.prepare("SELECT nombre, zona_id FROM estaciones").all()).toEqual([{ nombre: "caja1", zona_id: null }]);
    expect(zonas.listarZonas(db)).toEqual([]);
    expect(listarEstaciones(db)[0]).toMatchObject({ nombre: "caja1", zona_id: null });

    // La clave foránea: una zona que no existe no vale, y borrar la zona a pelo deja la caja sin ella.
    expect(() => db.prepare("UPDATE estaciones SET zona_id = 99").run()).toThrow(/FOREIGN KEY/);
    const z = zonas.crearZona("Sala", db);
    db.prepare("UPDATE estaciones SET zona_id = ?").run(z.id);
    db.prepare("DELETE FROM zonas WHERE id = ?").run(z.id);
    expect(db.prepare("SELECT zona_id FROM estaciones").get()).toEqual({ zona_id: null });
    // El nombre no se repite, tampoco con otras mayúsculas.
    db.prepare("INSERT INTO zonas (nombre) VALUES ('Sala')").run();
    expect(() => db.prepare("INSERT INTO zonas (nombre) VALUES ('SALA')").run()).toThrow(/UNIQUE/);
    db.close();
  });
});

describe("crear, renombrar, ordenar y borrar", () => {
  it("las zonas nuevas van al final, con el nombre limpio; ni vacías, ni largas, ni repetidas", () => {
    const a = zonas.crearZona("  Sala   de incubación ");
    const b = zonas.crearZona("Fructificación");
    expect(a).toMatchObject({ nombre: "Sala de incubación", orden: 1 });
    expect(b.orden).toBe(2);
    expect(zonas.listarZonas().map((z) => z.nombre)).toEqual(["Sala de incubación", "Fructificación"]);
    expect(() => zonas.crearZona("   ")).toThrow(zonas.ErrorZona);
    expect(() => zonas.crearZona(null)).toThrow(zonas.ErrorZona);
    expect(() => zonas.crearZona("x".repeat(zonas.LARGO_NOMBRE_ZONA + 1))).toThrow(/entre 1 y 40/);
    expect(() => zonas.crearZona("fructificación")).toThrow(/Ya hay una zona que se llama «fructificación»/);
    expect(zonas.crearZona("x".repeat(zonas.LARGO_NOMBRE_ZONA)).orden).toBe(3);
  });

  it("renombrar: a otro nombre libre o al suyo con otras mayúsculas, no al de otra", () => {
    const a = zonas.crearZona("Sala");
    zonas.crearZona("Laboratorio");
    expect(zonas.renombrarZona(a.id, "SALA").nombre).toBe("SALA");
    expect(zonas.renombrarZona(a.id, "Incubación").nombre).toBe("Incubación");
    expect(() => zonas.renombrarZona(a.id, "laboratorio")).toThrow(/Ya hay una zona/);
    expect(() => zonas.renombrarZona(999, "Otra")).toThrow(/ya no existe/);
    expect(zonas.buscarZona(a.id)!.nombre).toBe("Incubación");
  });

  it("subir y bajar cambian el orden de uno en uno y no pasan de los extremos", () => {
    const [a, b, c] = ["A", "B", "C"].map((n) => zonas.crearZona(n));
    const orden = () => zonas.listarZonas().map((z) => z.nombre).join("");
    expect(zonas.moverZona(c.id, "subir")).toBe(true);
    expect(orden()).toBe("ACB");
    expect(zonas.moverZona(a.id, "bajar")).toBe(true);
    expect(orden()).toBe("CAB");
    expect(zonas.moverZona(c.id, "subir")).toBe(false);
    expect(zonas.moverZona(b.id, "bajar")).toBe(false);
    expect(orden()).toBe("CAB");
    expect(zonas.listarZonas().map((z) => z.orden)).toEqual([1, 2, 3]);
    expect(() => zonas.moverZona(999, "subir")).toThrow(zonas.ErrorZona);
    // Una nueva sigue yendo al final.
    zonas.crearZona("D");
    expect(orden()).toBe("CABD");
  });

  it("poner la zona de una caja y borrar la zona, que deja sus cajas sin zona y no borra ninguna", () => {
    const c1 = alta("caja1");
    const c2 = alta("caja2");
    const sala = zonas.crearZona("Sala");
    expect(zonas.ponerZonaDeEstacion(c1.id, sala.id)).toBe(true);
    expect(zonas.ponerZonaDeEstacion(c1.id, sala.id)).toBe(false);
    expect(zonas.ponerZonaDeEstacion(c2.id, sala.id)).toBe(true);
    expect(buscarEstacion(c1.id)!.zona_id).toBe(sala.id);
    expect(zonas.cajasPorZona()).toEqual(new Map([[sala.id, 2]]));
    expect(() => zonas.ponerZonaDeEstacion(c1.id, 999)).toThrow(/zona ya no existe/);
    expect(() => zonas.ponerZonaDeEstacion(999, sala.id)).toThrow(/estación ya no está/);
    expect(zonas.ponerZonaDeEstacion(c2.id, null)).toBe(true);
    expect(buscarEstacion(c2.id)!.zona_id).toBeNull();

    expect(zonas.borrarZona(sala.id)).toEqual({ zona: sala, cajas: 1 });
    expect(zonas.listarZonas()).toEqual([]);
    expect(listarEstaciones().map((e) => [e.nombre, e.zona_id])).toEqual([
      ["caja1", null],
      ["caja2", null],
    ]);
    expect(() => zonas.borrarZona(sala.id)).toThrow(/ya no existe/);
  });

  it("volver a ver una caja (su /api/info) no le quita la zona", () => {
    const c1 = alta("caja1");
    const sala = zonas.crearZona("Sala");
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    expect(alta("caja1").zona_id).toBe(sala.id);
  });
});

describe("la agrupación", () => {
  const Z = [
    { id: 2, nombre: "Fructificación", orden: 1 },
    { id: 1, nombre: "Incubación", orden: 2 },
    { id: 3, nombre: "Laboratorio", orden: 3 },
  ];
  const E = [
    { nombre: "a", zona_id: 1 },
    { nombre: "b", zona_id: null },
    { nombre: "c", zona_id: 2 },
    { nombre: "d", zona_id: 1 },
    { nombre: "e", zona_id: 77 },
  ];
  const nombres = (g: { zona: { nombre: string } | null; estaciones: { nombre: string }[] }[]) =>
    g.map((x) => `${x.zona?.nombre ?? "-"}:${x.estaciones.map((e) => e.nombre).join("")}`);

  it("las zonas en su orden, las cajas en el suyo y las que no tienen zona (o es una que no existe) al final", () => {
    expect(nombres(zonas.agruparPorZona(E, Z))).toEqual(["Fructificación:c", "Incubación:ad", "-:be"]);
    expect(nombres(zonas.agruparPorZona(E, Z, { vacias: true }))).toEqual(["Fructificación:c", "Incubación:ad", "Laboratorio:", "-:be"]);
  });

  it("sin zonas creadas es un solo grupo sin zona con todas; sin cajas, ninguno", () => {
    expect(nombres(zonas.agruparPorZona(E, []))).toEqual(["-:abcde"]);
    expect(zonas.agruparPorZona([], [])).toEqual([]);
    expect(zonas.agruparPorZona([], Z)).toEqual([]);
    expect(nombres(zonas.agruparPorZona([{ nombre: "a", zona_id: 1 }], Z))).toEqual(["Incubación:a"]);
  });

  it("estacionesPorZona lee la base: zonas por su orden y cajas por nombre", () => {
    const [c1, c2, c3] = ["caja1", "caja2", "caja3"].map((n) => alta(n));
    expect(nombres(zonas.estacionesPorZona())).toEqual(["-:caja1caja2caja3"]);
    const lab = zonas.crearZona("Laboratorio");
    const sala = zonas.crearZona("Sala");
    zonas.ponerZonaDeEstacion(c3.id, lab.id);
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    zonas.ponerZonaDeEstacion(c2.id, sala.id);
    expect(nombres(zonas.estacionesPorZona())).toEqual(["Laboratorio:caja3", "Sala:caja1caja2"]);
    zonas.moverZona(sala.id, "subir");
    zonas.ponerZonaDeEstacion(c2.id, null);
    expect(nombres(zonas.estacionesPorZona())).toEqual(["Sala:caja1", "Laboratorio:caja3", "-:caja2"]);
  });
});

describe("el filtro ?zona=", () => {
  const Z = [
    { id: 4, nombre: "Sala", orden: 1 },
    { id: 9, nombre: "Laboratorio", orden: 2 },
  ];
  const E = [
    { id: 1, zona_id: 4 },
    { id: 2, zona_id: null },
    { id: 3, zona_id: 9 },
    { id: 4, zona_id: 4 },
  ];

  it("lee una zona, «sin zona» (0) o todas; lo que no vale son todas", () => {
    expect(zonas.leerFiltroZona("4", Z)).toEqual({ tipo: "zona", zona: Z[0] });
    expect(zonas.leerFiltroZona(["9", "4"], Z)).toEqual({ tipo: "zona", zona: Z[1] });
    expect(zonas.leerFiltroZona("0", Z)).toEqual({ tipo: "sin" });
    for (const v of [undefined, null, "", "77", "x", "-1", "4.5", "4;DROP"]) expect(zonas.leerFiltroZona(v, Z), String(v)).toEqual({ tipo: "todas" });
    // Sin zonas creadas no hay filtro, se pida lo que se pida.
    expect(zonas.leerFiltroZona("0", [])).toEqual({ tipo: "todas" });
    expect(zonas.leerFiltroZona("4", [])).toEqual({ tipo: "todas" });
  });

  it("filtra las cajas y da el valor del parámetro", () => {
    const ids = (v: string | undefined) => zonas.filtrarPorZona(E, zonas.leerFiltroZona(v, Z)).map((e) => e.id);
    expect(ids(undefined)).toEqual([1, 2, 3, 4]);
    expect(ids("4")).toEqual([1, 4]);
    expect(ids("9")).toEqual([3]);
    expect(ids("0")).toEqual([2]);
    expect(zonas.valorFiltroZona(zonas.leerFiltroZona("4", Z))).toBe("4");
    expect(zonas.valorFiltroZona(zonas.leerFiltroZona("0", Z))).toBe("0");
    expect(zonas.valorFiltroZona(zonas.leerFiltroZona(undefined, Z))).toBeNull();
  });

  it("hrefConZona pone o quita la zona y conserva lo demás y el ancla", () => {
    expect(zonas.hrefConZona("/estaciones", "4")).toBe("/estaciones?zona=4");
    expect(zonas.hrefConZona("/estaciones?zona=4", null)).toBe("/estaciones");
    expect(zonas.hrefConZona("/estaciones?cajas=1%2C2&zona=4#comparar", "9")).toBe("/estaciones?cajas=1%2C2&zona=9#comparar");
    expect(zonas.hrefConZona("/tareas?tipo=cultivo#lista", null)).toBe("/tareas?tipo=cultivo#lista");
  });

  it("las opciones del selector: todas, cada zona (también la vacía) y «Sin zona» si hay alguna caja sin ella", () => {
    expect(zonas.opcionesZona(E, [])).toEqual([]);
    expect(zonas.opcionesZona(E, [...Z, { id: 12, nombre: "Vacía", orden: 3 }])).toEqual([
      { valor: "", texto: "Todas", cajas: 4 },
      { valor: "4", texto: "Sala", cajas: 2 },
      { valor: "9", texto: "Laboratorio", cajas: 1 },
      { valor: "12", texto: "Vacía", cajas: 0 },
      { valor: "0", texto: "Sin zona", cajas: 1 },
    ]);
    expect(zonas.opcionesZona([{ zona_id: 4 }], Z).map((o) => o.texto)).toEqual(["Todas", "Sala", "Laboratorio"]);
  });

  it("el selector: sin zonas no pinta nada; con ellas, un enlace por opción y la elegida marcada", () => {
    expect(pintar(SelectorZona({ ruta: "/estaciones", opciones: [], filtro: { tipo: "todas" } }))).toBe("<div></div>");
    const html = pintar(SelectorZona({ ruta: "/estaciones?cajas=1,2", opciones: zonas.opcionesZona(E, Z), filtro: zonas.leerFiltroZona("9", Z) }));
    expect(html).toMatch(/<nav[^>]*aria-label="Zona"[^>]*data-selector-zona/);
    const enlaces = [...html.matchAll(/<a([^>]*)>/g)].map((m) => m[1]);
    expect(enlaces.map((a) => /href="([^"]*)"/.exec(a)![1].replace(/&amp;/g, "&"))).toEqual([
      "/estaciones?cajas=1%2C2",
      "/estaciones?cajas=1%2C2&zona=4",
      "/estaciones?cajas=1%2C2&zona=9",
      "/estaciones?cajas=1%2C2&zona=0",
    ]);
    expect(enlaces.filter((a) => a.includes('aria-current="page"'))).toHaveLength(1);
    expect(enlaces[2]).toContain('aria-current="page"');
    expect(enlaces[2]).toContain('data-zona="9"');
    expect(enlaces[0]).toContain('data-zona="todas"');
    // Cada opción dice cuántas cajas tiene, también para el lector de pantalla.
    expect(html).toMatch(/Laboratorio <span[^>]*data-cajas-zona="1"[^>]*>1<\/span><span[^>]*> caja<\/span>/);
    expect(html).toMatch(/Sala <span[^>]*data-cajas-zona="2"[^>]*>2<\/span><span[^>]*> cajas<\/span>/);
  });
});

describe("/estaciones", () => {
  const pagina = async (parametros: Record<string, string> = {}) => pintar(await Estaciones({ searchParams: Promise.resolve(parametros) }));

  it("sin zonas creadas la página es la de siempre: ni selector ni filtro, se pida lo que se pida", async () => {
    alta("caja1");
    alta("caja2");
    const sin = await pagina();
    expect(sin).not.toContain("data-selector-zona");
    expect(sin).toContain("caja1");
    expect(sin).toContain("caja2");
    expect(sin).not.toMatch(/zona=/);
    // Con ?zona= y sin zonas, lo mismo: las dos cajas y ningún selector.
    const pedida = await pagina({ zona: "1" });
    expect(pedida).not.toContain("data-selector-zona");
    expect(pedida).toMatch(/data-resumen[^>]*>2 estaciones/);
    expect(pedida.split("<li").length).toBe(sin.split("<li").length);
  });

  it("con zonas sale el selector y ?zona= deja solo las cajas de esa zona, también en el resumen", async () => {
    const [c1, c2] = ["caja1", "caja2", "caja3"].map((n) => alta(n));
    const sala = zonas.crearZona("Sala");
    const lab = zonas.crearZona("Laboratorio");
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    zonas.ponerZonaDeEstacion(c2.id, sala.id);

    const todas = await pagina();
    expect(todas).toContain("data-selector-zona");
    expect(todas).toMatch(/data-resumen[^>]*>3 estaciones/);
    for (const n of ["caja1", "caja2", "caja3"]) expect(todas).toContain(`>${n}<`);
    expect(todas).toMatch(/<a[^>]*aria-current="page"[^>]*data-zona="todas"/);

    const deSala = await pagina({ zona: String(sala.id) });
    expect(deSala).toMatch(/data-resumen[^>]*>2 estaciones/);
    expect(deSala).toContain(">caja1<");
    expect(deSala).toContain(">caja2<");
    expect(deSala).not.toContain("caja3");
    expect(deSala).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*data-zona="${sala.id}"`));

    const sinZona = await pagina({ zona: "0" });
    expect(sinZona).toMatch(/data-resumen[^>]*>1 estación/);
    expect(sinZona).toContain(">caja3<");
    expect(sinZona).not.toContain("caja1");

    // Una zona sin cajas lo dice y ofrece volver; no es el «todavía no hay estaciones» ni el alta.
    const vacia = await pagina({ zona: String(lab.id) });
    expect(vacia).toContain("data-sin-cajas-en-zona");
    expect(vacia).toContain("No hay ninguna caja en «Laboratorio»");
    expect(vacia).not.toContain("data-sin-estaciones");
    expect(vacia).not.toContain('id="alta"');
    expect(vacia).toContain("data-selector-zona");

    // Una zona que ya no existe: todas.
    expect(await pagina({ zona: "999" })).toMatch(/data-resumen[^>]*>3 estaciones/);
  });

  it("al elegir qué cajas comparar dentro de una zona, el formulario conserva la zona", async () => {
    const cajas = ["caja1", "caja2", "caja3", "caja4"].map((n) => alta(n));
    const sala = zonas.crearZona("Sala");
    for (const c of cajas.slice(0, 3)) zonas.ponerZonaDeEstacion(c.id, sala.id);
    const html = await pagina({ zona: String(sala.id) });
    const formulario = /<form[^>]*data-elegir-cajas[^>]*>[\s\S]*?<\/form>/.exec(html)![0];
    expect(formulario).toContain(`<input type="hidden" name="zona" value="${sala.id}"/>`);
    expect(formulario).not.toContain("caja4");
    expect(/<form[^>]*data-elegir-cajas[^>]*>[\s\S]*?<\/form>/.exec(await pagina())![0]).not.toContain('name="zona"');
  });
});

describe("la gestión en Sistema y en la Configuración de la caja", () => {
  it("sin zonas solo ofrece crear la primera; con ellas, la lista con sus cajas y la zona de cada caja", () => {
    const c1 = alta("caja1");
    const vacio = pintar(GestionZonas({ zonas: [], estaciones: listarEstaciones(), cajas: new Map() }));
    expect(vacio).toContain('data-zonas="0"');
    expect(vacio).toContain("Crear la primera zona");
    expect(vacio).not.toContain("data-lista-zonas");
    expect(vacio).not.toContain("data-asignar-zonas");

    const sala = zonas.crearZona("Sala");
    const lab = zonas.crearZona("Laboratorio");
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    const html = pintar(GestionZonas({ zonas: zonas.listarZonas(), estaciones: listarEstaciones(), cajas: zonas.cajasPorZona() }));
    expect([...html.matchAll(/<li[^>]*data-zona="([^"]+)"/g)].map((m) => m[1])).toEqual(["Sala", "Laboratorio"]);
    expect(html).toContain(`href="/estaciones?zona=${sala.id}"`);
    expect(html).toContain("sin cajas");
    // La primera no sube y la última no baja.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Subir la zona «Sala»"|<button[^>]*aria-label="Subir la zona «Sala»"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Bajar la zona «Laboratorio»"|<button[^>]*aria-label="Bajar la zona «Laboratorio»"[^>]*disabled=""/);
    expect(html).toContain("Borrar la zona «Sala»");
    expect(html).toContain("su caja queda sin zona");
    const select = new RegExp(`<select[^>]*name="zona-${c1.id}"[^>]*>([\\s\\S]*?)</select>`).exec(html)![1];
    expect(select).toMatch(new RegExp(`<option value="${sala.id}" selected="">Sala</option>`));
    expect(select).toContain(`<option value="${lab.id}">Laboratorio</option>`);
    expect(select).toContain('<option value="">Sin zona</option>');
  });

  it("«Nombre» de la caja no enseña la zona sin zonas creadas, y con ellas la deja elegir", () => {
    const c1 = alta("caja1");
    const seccion = (z: import("@/lib/zonas").Zona[]) => pintar(createElement(SeccionNombre, { estacion: buscarEstacion(c1.id)!, otrosNombres: [], conexion: "conectada", zonas: z }));
    const sin = seccion([]);
    expect(sin).not.toContain('data-formulario="zona"');
    expect(sin).not.toMatch(/[Zz]ona/);
    const sala = zonas.crearZona("Sala");
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    const con = seccion(zonas.listarZonas());
    expect(con).toContain('data-formulario="zona"');
    expect(con).toMatch(new RegExp(`<option value="${sala.id}" selected="">Sala</option>`));
  });

  it("las acciones: crear, mover, asignar a varias cajas, cambiar la de una y borrar, cada una con su aviso", async () => {
    const aviso = () => leerAviso(peticion.cookies.get(COOKIE_AVISO))?.texto ?? "";
    const form = (campos: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(campos)) f.set(k, v);
      return f;
    };
    const [c1, c2] = ["caja1", "caja2"].map((n) => alta(n));
    await acciones.crearZonaNueva(form({ nombre: "Sala" }));
    await acciones.crearZonaNueva(form({ nombre: "Laboratorio" }));
    const [sala, lab] = zonas.listarZonas();
    expect(aviso()).toContain("Zona «Laboratorio» creada");
    await acciones.crearZonaNueva(form({ nombre: "sala" }));
    expect(aviso()).toContain("Ya hay una zona");

    await acciones.moverZonaGuardada(form({ zona: String(lab.id), sentido: "subir" }));
    expect(zonas.listarZonas().map((z) => z.nombre)).toEqual(["Laboratorio", "Sala"]);
    await acciones.renombrarZonaGuardada(form({ zona: String(lab.id), nombre: "Lab" }));
    expect(aviso()).toBe("Zona renombrada: «Lab».");

    await acciones.asignarZonas(form({ [`zona-${c1.id}`]: String(sala.id), [`zona-${c2.id}`]: "", otro: "x" }));
    expect(aviso()).toBe("1 caja cambiada de zona.");
    expect(buscarEstacion(c1.id)!.zona_id).toBe(sala.id);
    await acciones.asignarZonas(form({ [`zona-${c1.id}`]: String(sala.id), [`zona-${c2.id}`]: "" }));
    expect(aviso()).toBe("Las cajas ya estaban en esas zonas.");
    await acciones.asignarZonas(form({ [`zona-${c2.id}`]: "999" }));
    expect(aviso()).toBe("Esa zona ya no existe.");
    expect(buscarEstacion(c2.id)!.zona_id).toBeNull();

    await acciones.cambiarZonaDeEstacion(form({ estacion_id: String(c2.id), zona: String(sala.id) }));
    expect(aviso()).toBe("«caja2» está ahora en «Sala».");
    await acciones.cambiarZonaDeEstacion(form({ estacion_id: String(c2.id), zona: "" }));
    expect(aviso()).toBe("«caja2» queda sin zona.");
    zonas.ponerZonaDeEstacion(c2.id, sala.id);

    await acciones.borrarZonaGuardada(form({ zona: String(sala.id) }));
    expect(aviso()).toBe("Zona «Sala» borrada: sus 2 cajas quedan sin zona.");
    expect(listarEstaciones().map((e) => e.zona_id)).toEqual([null, null]);
  });

  it("en la demo las acciones no escriben nada", async () => {
    process.env.SETOPS_DEMO = "si";
    const f = new FormData();
    f.set("nombre", "Sala");
    await expect(acciones.crearZonaNueva(f)).rejects.toThrow();
    delete process.env.SETOPS_DEMO;
    expect(zonas.listarZonas()).toEqual([]);
  });
});

describe("la zona fuera de la web", () => {
  it("sale en /api/v1/estaciones y en el detalle: `zona` con su id, nombre y orden, o null", () => {
    const c1 = alta("caja1");
    const c2 = alta("caja2");
    expect(listaEstaciones(sinVivo).estaciones.map((e) => e.zona)).toEqual([null, null]);
    const sala = zonas.crearZona("Sala");
    zonas.ponerZonaDeEstacion(c2.id, sala.id);
    expect(listaEstaciones(sinVivo).estaciones.map((e) => [e.nombre, e.zona])).toEqual([
      ["caja1", null],
      ["caja2", { id: sala.id, nombre: "Sala", orden: 1 }],
    ]);
    expect(detalleEstacion(c2.id, sinVivo)!.zona).toEqual({ id: sala.id, nombre: "Sala", orden: 1 });
    expect(detalleEstacion(c1.id, sinVivo)!.zona).toBeNull();
  });

  it("en Home Assistant es el área sugerida del dispositivo (MQTT) y va en el comentario del paquete", () => {
    const c1 = alta("caja1");
    alta("caja2");
    const sala = zonas.crearZona("Sala de incubación");
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    const equipos = equiposDeEstaciones(sinVivo);
    expect(equipos.map((e) => e.zona)).toEqual(["Sala de incubación", undefined]);
    const grupos = gruposDeEntidades(equipos);
    const O = { prefijo: "homeassistant", version: "1.2.3" };
    const dispositivo = (i: number) => configDeEntidad(grupos[i].entidades[0], grupos[i], O).device as Record<string, unknown>;
    expect(dispositivo(0).suggested_area).toBe("Sala de incubación");
    expect(dispositivo(1)).not.toHaveProperty("suggested_area");
    // El dispositivo general no tiene zona.
    expect(configDeEntidad(grupos[2].entidades[0], grupos[2], O).device).not.toHaveProperty("suggested_area");
    const yaml = paqueteHomeAssistant(equipos, { base: "http://setops.lan:3000", conToken: false });
    expect(yaml).toMatch(/# Estación «caja1» \([0-9A-F:]+\), en «Sala de incubación»/);
    expect(yaml).toMatch(/# Estación «caja2» \([0-9A-F:]+\)\n/);
  });

  it("la copia de seguridad lleva las zonas y la de cada caja, y se abre como una base normal", () => {
    const c1 = alta("caja1");
    alta("caja2");
    zonas.crearZona("Laboratorio");
    const sala = zonas.crearZona("Sala");
    zonas.moverZona(sala.id, "subir");
    zonas.ponerZonaDeEstacion(c1.id, sala.id);
    const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-zonas-"));
    try {
      const ruta = path.join(dir, "copia.db");
      volcarBase(dbCompartida(), ruta);
      // Restaurar es abrir ese archivo como base de la web.
      const copia = abrirBaseDeDatos(ruta);
      expect(zonas.listarZonas(copia).map((z) => z.nombre)).toEqual(["Sala", "Laboratorio"]);
      expect(zonas.estacionesPorZona(copia).map((g) => [g.zona?.nombre ?? null, g.estaciones.map((e) => e.nombre)])).toEqual([
        ["Sala", ["caja1"]],
        [null, ["caja2"]],
      ]);
      copia.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
