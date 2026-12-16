// Asistente para empezar un cultivo (src/lib/asistente-cultivo.ts, /cultivos/nuevo): el estado
// en la dirección, cada paso con su validación, ir atrás sin perder nada, la caja llena, sin
// receta, el nombre y la receta propuestos, si casan las consignas con las del cultivo que
// manda, el resumen de lo que se va a crear, la página de cada paso (sin JavaScript) y el
// alta desde el resumen.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PASOS_ASISTENTE,
  cajasAsistente,
  camposAsistente,
  compararConsignas,
  completarAsistente,
  erroresPaso,
  leerAsistente,
  nombrePropuesto,
  ordenarRecetas,
  recetaPropuesta,
  resolverPaso,
  resumenAsistente,
  rutaAsistente,
  type ContextoAsistente,
  type EstadoAsistente,
} from "@/lib/asistente-cultivo";
import { cambiarPlazas, crearCultivo, listarCultivos } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEspecie } from "@/lib/especies";
import { crearInsumo, existencias } from "@/lib/inventario";
import { listarPerfiles } from "@/lib/perfiles";
import { listarProgramaciones } from "@/lib/programaciones";
import { buscarReceta, crearCultivoConReceta, listarRecetas } from "@/lib/recetas";
import { tareasPendientes } from "@/lib/tareas";
import { enlaceAsistente } from "@/lib/secciones-cultivo";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirige a ${url}`);
  },
  usePathname: () => "/cultivos/nuevo",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// 1 de diciembre de 2026 a las 12:00 en Madrid.
const AHORA = Date.UTC(2026, 11, 1, 11, 0) / 1000;

let db: DatabaseSync;
let caja1: number;
let caja2: number;

function estacion(mac: string, nombre: string): number {
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(mac, nombre).lastInsertRowid,
  );
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja1 = estacion("AA:AA:AA:AA:AA:01", "caja1");
  caja2 = estacion("AA:AA:AA:AA:AA:02", "caja2");
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const VACIO = leerAsistente({}, "2026-12-01");

function contexto(extra: Partial<ContextoAsistente> = {}): ContextoAsistente {
  const cajas = cajasAsistente(null, AHORA, ZONA, () => null, db);
  return { zona: ZONA, recetas: listarRecetas(db), cajas, origenes: [], insumos: [], ...extra };
}

describe("estado en la dirección", () => {
  it("lee lo escrito y lo vuelve a escribir con los nombres del alta rápida", () => {
    const e = leerAsistente(
      {
        especie: "Pleurotus ostreatus",
        nombre: "Gírgola, lote 1",
        inicio: "2026-11-30",
        receta: "predefinida:girgola",
        estacion: String(caja1),
        sustrato: "Paja",
        sustrato_g: "2000",
        origen_tipo: "lote",
        lote_proveedor: "Micelios del Norte",
        "gasto-4": "2,5",
        forzar_gasto: "1",
      },
      "2026-12-01",
    );
    expect(e).toMatchObject({ receta: "predefinida:girgola", estacion: caja1, sustrato_g: "2000", gastos: { 4: "2,5" }, forzar_gasto: true });
    const pares = camposAsistente(e);
    expect(pares).toContainEqual(["lote_proveedor", "Micelios del Norte"]);
    expect(pares).toContainEqual(["gasto-4", "2,5"]);
    expect(pares).toContainEqual(["forzar_gasto", "1"]);
    // Lo leído y lo escrito son lo mismo: ir y volver no pierde nada.
    expect(leerAsistente(Object.fromEntries(pares), "2000-01-01")).toEqual(e);
    // Los campos del paso que se enseña no van ocultos (los pone su formulario).
    const sinQue = camposAsistente(e, "que").map(([c]) => c);
    expect(sinQue).not.toContain("nombre");
    expect(sinQue).toContain("receta");
    expect(camposAsistente(e, "con-que").map(([c]) => c)).not.toContain("gasto-4");
  });

  it("distingue «sin receta» de «aún no elegida», y lo vacío no se escribe", () => {
    expect(VACIO.receta).toBeNull();
    expect(VACIO.gastos).toBeNull();
    expect(camposAsistente(VACIO)).toEqual([["inicio", "2026-12-01"]]);
    const sin = leerAsistente({ receta: "" }, "2026-12-01");
    expect(sin.receta).toBe("");
    expect(camposAsistente(sin)).toContainEqual(["receta", ""]);
    expect(rutaAsistente(sin, "donde")).toBe("/cultivos/nuevo?inicio=2026-12-01&receta=&paso=donde");
    expect(enlaceAsistente(3)).toBe("/cultivos/nuevo?estacion=3");
  });
});

describe("propuestas", () => {
  it("propone el nombre con la especie y el siguiente lote", () => {
    expect(nombrePropuesto("Pleurotus ostreatus", [])).toBe("Gírgola, lote 1");
    expect(nombrePropuesto("girgola", ["Gírgola, lote 1", "Gírgola de otoño", "Shiitake, lote 1"])).toBe("Gírgola, lote 3");
    // Si el número que toca ya existe, el siguiente libre.
    expect(nombrePropuesto("Pleurotus ostreatus", ["Gírgola, lote 2"])).toBe("Gírgola, lote 3");
    expect(nombrePropuesto("Coprinus comatus", [])).toBe("Coprinus comatus, lote 1");
    expect(nombrePropuesto("", [])).toBe("Cultivo, lote 1");
  });

  it("pone primero la receta de la especie y las que usan su perfil de fructificación", () => {
    const recetas = listarRecetas(db);
    const orden = ordenarRecetas(buscarEspecie("Pleurotus ostreatus"), recetas);
    expect(orden[0]).toMatchObject({ receta: { id: "predefinida:girgola" }, recomendada: true });
    expect(orden.filter((o) => o.recomendada).map((o) => o.receta.id)).toEqual(["predefinida:girgola", "predefinida:girgola-oleadas"]);
    expect(orden).toHaveLength(recetas.length);
    // Sin especie del catálogo, el orden de siempre y ninguna recomendada.
    expect(ordenarRecetas(null, recetas).map((o) => o.receta.id)).toEqual(recetas.map((r) => r.id));
    expect(recetaPropuesta("Pleurotus ostreatus", recetas)).toBe("predefinida:girgola");
    expect(recetaPropuesta("algo raro", recetas)).toBe("");
    // Sin recetas no se propone ninguna.
    expect(recetaPropuesta("Pleurotus ostreatus", [])).toBe("");
  });
});

describe("cada paso", () => {
  it("«Qué»: el nombre vacío se completa al salir con el propuesto; la fecha tiene que valer", () => {
    const e = leerAsistente({ especie: "Pleurotus ostreatus", inicio: "2026-13-40" }, "2026-12-01");
    expect(erroresPaso("que", e, contexto())).toEqual(["Pon la fecha de inicio."]);
    // Con la fecha mala, «Siguiente» se queda en «Qué».
    expect(resolverPaso("como", e, contexto())).toEqual({ paso: "que", errores: ["Pon la fecha de inicio."] });
    const bien = completarAsistente({ ...e, inicio: "2026-12-01" }, "como", { nombre: "Gírgola, lote 1", receta: "predefinida:girgola", cajaUnica: null });
    expect(bien).toMatchObject({ nombre: "Gírgola, lote 1", receta: "predefinida:girgola", estacion: null });
    expect(resolverPaso("como", bien, contexto()).paso).toBe("como");
    // Lo escrito a mano no se toca.
    expect(completarAsistente({ ...bien, nombre: "Mío" }, "resumen", { nombre: "x", receta: "y", cajaUnica: caja2 })).toMatchObject({
      nombre: "Mío",
      receta: "predefinida:girgola",
      estacion: caja2,
    });
  });

  it("«Cómo»: hay que elegir una receta que exista, o «Sin receta»", () => {
    const e = { ...VACIO, nombre: "A" };
    expect(erroresPaso("como", e, contexto())).toEqual(["Elige una receta, o «Sin receta»."]);
    expect(erroresPaso("como", { ...e, receta: "propia:999" }, contexto())[0]).toMatch(/ya no existe/);
    expect(erroresPaso("como", { ...e, receta: "" }, contexto())).toEqual([]);
    // Sin ninguna receta guardada, «Sin receta» sigue valiendo.
    expect(erroresPaso("como", { ...e, receta: "" }, contexto({ recetas: [] }))).toEqual([]);
  });

  it("«Dónde»: hay que elegir caja y que tenga sitio", () => {
    const e: EstadoAsistente = { ...VACIO, nombre: "A", receta: "" };
    expect(erroresPaso("donde", e, contexto())).toEqual(["Elige la caja."]);
    expect(erroresPaso("donde", { ...e, estacion: caja1 }, contexto())).toEqual([]);
    // Caja llena: una plaza y ya un cultivo.
    cambiarPlazas(caja1, 1, db);
    crearCultivo(caja1, { nombre: "Ya estaba", inicio: AHORA - DIA }, db);
    const ctx = contexto();
    expect(ctx.cajas.find((c) => c.id === caja1)).toMatchObject({ libre: false, ocupadas: 1, plazas: 1 });
    expect(erroresPaso("donde", { ...e, estacion: caja1 }, ctx)[0]).toMatch(/«caja1» no tiene plazas libres/);
    expect(resolverPaso("resumen", { ...e, estacion: caja1 }, ctx).paso).toBe("donde");
    // Sin cajas no hay a dónde ir.
    expect(erroresPaso("donde", e, contexto({ cajas: [] }))[0]).toMatch(/No hay ninguna caja/);
  });

  it("«Con qué»: el peso, el origen y que haya bastante de lo que gasta (o que se fuerce)", () => {
    const e: EstadoAsistente = { ...VACIO, nombre: "A", receta: "", estacion: caja1, gastos: {} };
    expect(erroresPaso("con-que", { ...e, sustrato_g: "mucho" }, contexto())[0]).toMatch(/peso del sustrato/);
    expect(erroresPaso("con-que", { ...e, origen: { ...e.origen, tipo: "lote" } }, contexto())[0]).toMatch(/proveedor o la referencia/);
    expect(erroresPaso("con-que", { ...e, origen: { ...e.origen, tipo: "cultivo", cultivo: 7 } }, contexto())[0]).toMatch(/cultivo de origen/);
    expect(erroresPaso("con-que", { ...e, origen: { ...e.origen, tipo: "cultivo", cultivo: 7 } }, contexto({ origenes: [7] }))).toEqual([]);
    const insumos = [{ id: 1, nombre: "Bolsas", unidad: "unidades" as const, existencias: 0 }];
    expect(erroresPaso("con-que", { ...e, gastos: { 1: "1" } }, contexto({ insumos }))[0]).toMatch(/No hay bastante de «Bolsas»/);
    expect(erroresPaso("con-que", { ...e, gastos: { 1: "1" }, forzar_gasto: true }, contexto({ insumos }))).toEqual([]);
    expect(erroresPaso("con-que", { ...e, gastos: { 1: "x" } }, contexto({ insumos }))[0]).toMatch(/«Bolsas» tiene que ser un número/);
  });

  it("ir atrás siempre llega y no valida lo de después", () => {
    // Un estado con todo mal: desde el resumen se puede volver a cualquier paso anterior que esté bien.
    const e: EstadoAsistente = { ...VACIO, nombre: "A", receta: null, estacion: 999 };
    expect(resolverPaso("que", e, contexto())).toEqual({ paso: "que", errores: [] });
    expect(resolverPaso("como", e, contexto())).toEqual({ paso: "como", errores: [] });
    expect(resolverPaso("resumen", e, contexto()).paso).toBe("como");
    expect(PASOS_ASISTENTE.map((p) => p.id)).toEqual(["que", "como", "donde", "con-que", "resumen"]);
  });
});

describe("cajas y consignas", () => {
  it("dice qué hay en cada caja, si queda sitio y si las consignas casan con las del que manda", () => {
    const girgola = buscarReceta("predefinida:girgola", db)!;
    // Vacía: el nuevo manda.
    expect(cajasAsistente(girgola, AHORA, ZONA, () => null, db).map((c) => c.compatibilidad.tipo)).toEqual(["manda", "manda"]);
    // En caja1, uno de gírgola en incubación: la primera fase de la receta (incubación) casa.
    crearCultivoConReceta(caja1, { nombre: "Gírgola vieja", inicio: AHORA - 2 * DIA }, "predefinida:girgola", ZONA, AHORA - 2 * DIA, db);
    const [c1] = cajasAsistente(girgola, AHORA, ZONA, () => null, db);
    expect(c1).toMatchObject({ ocupadas: 1, plazas: 2, libre: true, compatibilidad: { tipo: "compatible", con: "Gírgola vieja", origen: "perfil" } });
    expect(c1.cultivos).toEqual([{ id: expect.any(Number), nombre: "Gírgola vieja", manda: true, fase: "Incubación, día 3 de 14" }]);
    // Otra receta que empieza en fructificación de shiitake: no casa (humedad, temperatura y CO₂).
    const shiitake = { ...buscarReceta("predefinida:shiitake", db)!, fases: [buscarReceta("predefinida:shiitake", db)!.fases[1]], transiciones: [] };
    const distinta = cajasAsistente(shiitake, AHORA, ZONA, () => null, db)[0].compatibilidad;
    expect(distinta.tipo).toBe("distinta");
    expect(distinta.tipo === "distinta" && distinta.diferencias.map((d) => d.variable)).toEqual(["humedad", "temperatura", "co2"]);
    // Un cultivo sin receta manda en caja2: se miran las consignas que la web leyó de la caja, si las hay.
    crearCultivo(caja2, { nombre: "Suelto", inicio: AHORA - DIA }, db);
    expect(cajasAsistente(girgola, AHORA, ZONA, () => null, db)[1].compatibilidad).toEqual({ tipo: "sin-datos", con: "Suelto" });
    const leidas = { humedad: { objetivo_pct: 80 }, temperatura: { objetivo_c: 24 }, co2: { maximo_ppm: 5000 } };
    expect(cajasAsistente(girgola, AHORA, ZONA, (id) => (id === caja2 ? leidas : null), db)[1].compatibilidad).toEqual({
      tipo: "compatible",
      con: "Suelto",
      origen: "caja",
    });
    // Sin receta no se puede comparar.
    expect(cajasAsistente(null, AHORA, ZONA, () => leidas, db)[0].compatibilidad.tipo).toBe("sin-datos");
  });

  it("compara con tolerancia", () => {
    const c = (hr: number, t: number, co2: number) => ({ humedad: { objetivo_pct: hr }, temperatura: { objetivo_c: t }, co2: { maximo_ppm: co2 } });
    expect(compararConsignas(c(90, 20, 900), c(87, 19, 1000))).toEqual([]);
    expect(compararConsignas(c(92, 19, 700), c(80, 24, 5000)).map((d) => d.texto)).toEqual([
      "humedad 92 % frente a 80 %",
      "temperatura 19 °C frente a 24 °C",
      "CO₂ máximo 700 ppm frente a 5000 ppm",
    ]);
  });
});

describe("resumen", () => {
  it("con receta y mandando: sus fases con fecha, las tareas de la primera y las consignas que se aplican", () => {
    const girgola = buscarReceta("predefinida:girgola", db)!;
    const r = resumenAsistente(girgola, AHORA, true, AHORA, ZONA, listarPerfiles(db));
    expect(r.fases.map((f) => [f.nombre, f.dias, f.perfil])).toEqual([
      ["Incubación", 14, "Incubación (colonización)"],
      ["Fructificación", null, expect.any(String)],
    ]);
    // La fructificación empieza a las 09:00 del día 14.
    expect(r.fases[1].empieza).toBe(Date.UTC(2026, 11, 15, 8, 0) / 1000);
    expect(r.tareas.map((t) => [t.titulo, (t.vence - Date.UTC(2026, 10, 30, 23, 0) / 1000) / DIA])).toEqual([
      ["Revisar si hay contaminación", 3],
      ["Revisar si hay contaminación", 7],
    ]);
    expect(r.consignas).toEqual([
      { perfil: "Incubación (colonización)", cuando: AHORA, ahora: true },
      { perfil: r.fases[1].perfil, cuando: r.fases[1].empieza, ahora: false },
    ]);
    // Si no manda, ninguna consigna cambia.
    expect(resumenAsistente(girgola, AHORA, false, AHORA, ZONA, listarPerfiles(db)).consignas).toEqual([]);
    // Empezado hace 20 días: la incubación ya habría terminado y no se programa.
    const tarde = resumenAsistente(girgola, AHORA - 20 * DIA, true, AHORA, ZONA, listarPerfiles(db));
    expect(tarde.saltadas).toBe(1);
    expect(tarde.consignas).toHaveLength(1);
    expect(tarde.tareas.map((t) => t.titulo)).toEqual(["Abrir la bolsa", "Revisar si salen primordios"]);
  });

  it("sin receta: solo el cultivo", () => {
    expect(resumenAsistente(null, AHORA, true, AHORA, ZONA, [])).toEqual({ fases: [], cortada: false, tareas: [], manda: true, consignas: [], saltadas: 0 });
  });
});

describe("páginas y alta", () => {
  type Busqueda = Record<string, string | string[] | undefined>;
  async function pagina(busqueda: Busqueda = {}): Promise<string> {
    const { default: Pagina } = await import("@/app/cultivos/nuevo/page");
    return renderToStaticMarkup(createElement("div", null, (await Pagina({ searchParams: Promise.resolve(busqueda) })) as ReactNode));
  }
  const ocultos = (html: string) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"\/>/g)].map((m) => [m[1], m[2]]));

  it("cada paso es un formulario GET a sí mismo, con lo demás oculto y «Siguiente» delante de «Atrás»", async () => {
    const que = await pagina();
    expect(que).toContain('data-asistente="que"');
    expect(que).toMatch(/<form [^>]*data-formulario="asistente-que" action="\/cultivos\/nuevo" method="get"/);
    expect(que).toContain('aria-current="step"');
    expect(que).toContain('placeholder="Cultivo, lote 1"');
    expect(que).toContain("data-alta-rapida");
    expect(que).not.toContain("data-anterior");

    const datos = { especie: "Pleurotus ostreatus", nombre: "", inicio: "2026-12-01", paso: "como" };
    const como = await pagina(datos);
    expect(como).toContain('data-asistente="como"');
    // El nombre vacío ya es el propuesto, y viaja oculto.
    expect(ocultos(como)).toMatchObject({ nombre: "Gírgola, lote 1", especie: "Pleurotus ostreatus" });
    // La de la especie va primero, marcada y con su calendario.
    expect(como).toMatch(/data-receta="predefinida:girgola"><input type="radio" name="receta" checked="" value="predefinida:girgola"/);
    expect(como).toContain("data-recomendada");
    expect(como).toContain('data-vista-previa-asistente="predefinida:girgola"');
    expect(como.indexOf('data-siguiente="donde"')).toBeLessThan(como.indexOf('data-anterior="que"'));
    // Los pasos ya hechos son enlaces con el estado.
    expect(como).toMatch(/<a href="\/cultivos\/nuevo\?especie=Pleurotus\+ostreatus&amp;nombre=G%C3%ADrgola%2C\+lote\+1&amp;inicio=2026-12-01&amp;receta=predefinida%3Agirgola&amp;paso=que"/);
  });

  it("«Dónde» enseña las cajas: la llena, sin poder elegirla; la libre con su compatibilidad", async () => {
    cambiarPlazas(caja1, 1, db);
    crearCultivo(caja1, { nombre: "Ya estaba", inicio: AHORA - DIA }, db);
    const html = await pagina({ nombre: "A", receta: "", inicio: "2026-12-01", paso: "donde" });
    expect(html).toContain('data-asistente="donde"');
    expect(html).toMatch(/data-caja="caja1" data-libre="false"><input type="radio" disabled="" name="estacion"/);
    expect(html).toContain("data-llena");
    expect(html).toContain("«Ya estaba» (Inicio, manda)");
    // caja2 es la única libre: sale elegida.
    expect(html).toMatch(/data-caja="caja2" data-libre="true"><input type="radio" name="estacion" checked=""/);
    // Pedir el resumen con la caja llena devuelve a «Dónde» con el porqué.
    const llena = await pagina({ nombre: "A", receta: "", inicio: "2026-12-01", estacion: String(caja1), paso: "resumen" });
    expect(llena).toContain('data-asistente="donde"');
    expect(llena).toContain("«caja1» no tiene plazas libres");
    // Con todas llenas lo dice.
    cambiarPlazas(caja2, 1, db);
    crearCultivo(caja2, { nombre: "Otro", inicio: AHORA - DIA }, db);
    expect(await pagina({ nombre: "A", receta: "", paso: "donde" })).toContain("data-cajas-llenas");
  });

  it("«Con qué» propone el gasto de la receta y el sustrato; el resumen lo enseña todo", async () => {
    const paja = crearInsumo({ nombre: "Paja picada", categoria: "sustrato", unidad: "kg" }, { existenciasIniciales: 5, zona: ZONA }, db);
    // Inicio hoy: la página mira la hora real, y con un inicio fijo la incubación acaba quedando
    // en el pasado («ya habría terminado») y sus tareas no salen en el resumen.
    const hoy = new Date().toISOString().slice(0, 10);
    const base = { especie: "Pleurotus ostreatus", nombre: "Lote A", inicio: hoy, receta: "predefinida:girgola", estacion: String(caja1) };
    const conQue = await pagina({ ...base, sustrato: "Paja", sustrato_g: "2000", paso: "con-que" });
    expect(conQue).toContain('data-asistente="con-que"');
    expect(conQue).toMatch(new RegExp(`name="gasto-${paja.id}"[^>]*value="2"`));
    expect(conQue).toContain('name="marca_gastos" value="1"');

    const resumen = await pagina({ ...base, sustrato: "Paja", sustrato_g: "2000", [`gasto-${paja.id}`]: "2", marca_gastos: "1", paso: "resumen" });
    expect(resumen).toContain('data-asistente="resumen"');
    expect(resumen).toContain("«Lote A» · Pleurotus ostreatus");
    expect(resumen).toContain("caja1, plaza 1 de 2");
    expect(resumen).toMatch(/data-resumen="fases"[\s\S]*Incubación[\s\S]*Fructificación/);
    expect(resumen).toContain("«Revisar si hay contaminación»");
    expect(resumen).toContain("al empezar, en menos de un minuto");
    expect(resumen).toContain("2 kg de Paja picada");
    // El alta va por POST a la acción, con todo oculto; «Atrás» vuelve a «Con qué» con lo mismo.
    expect(resumen).toContain('data-formulario="asistente-alta"');
    expect(resumen).toMatch(/data-anterior="con-que"/);
  });

  it("sin receta, el resumen dice que no cambia nada de la caja", async () => {
    const html = await pagina({ nombre: "Suelto", inicio: "2026-12-01", receta: "", estacion: String(caja1), marca_gastos: "1", paso: "resumen" });
    expect(html).toContain('data-resumen="receta">sin receta');
    expect(html).toContain('data-resumen="sin-fases"');
    expect(html).toContain("No cambian: sin receta");
  });

  it("el alta desde el resumen crea el cultivo con sus fases, sus tareas y su gasto", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg" }, { existenciasIniciales: 5, zona: ZONA }, db);
    const { crearConAsistente } = await import("@/app/cultivos/acciones");
    const f = new FormData();
    const e = leerAsistente(
      { especie: "Pleurotus ostreatus", nombre: "Gírgola, lote 1", receta: "predefinida:girgola", estacion: String(caja2), sustrato_g: "2000", [`gasto-${paja.id}`]: "2" },
      new Date().toISOString().slice(0, 10),
    );
    for (const [c, v] of camposAsistente(e)) f.append(c, v);
    await expect(crearConAsistente(f)).rejects.toThrow(/redirige a \/cultivos\/1$/);
    const [c] = listarCultivos({}, db);
    expect(c).toMatchObject({ nombre: "Gírgola, lote 1", estacion_id: caja2, receta: "Gírgola", sustrato_g: 2000, manda: 1 });
    expect(listarProgramaciones(c.id, db).map((p) => p.fase)).toEqual(["Incubación", "Fructificación"]);
    expect(tareasPendientes({ cultivoId: c.id }, db).map((t) => t.titulo)).toContain("Revisar si hay contaminación");
    expect(existencias(paja.id, db)).toBe(3);
  });

  it("si el alta falla, vuelve al resumen con lo escrito y el motivo", async () => {
    cambiarPlazas(caja1, 1, db);
    crearCultivo(caja1, { nombre: "Ya estaba", inicio: AHORA }, db);
    const { crearConAsistente } = await import("@/app/cultivos/acciones");
    const f = new FormData();
    for (const [c, v] of Object.entries({ nombre: "Nuevo", inicio: "2026-12-01", receta: "", estacion: String(caja1) })) f.append(c, v);
    f.append("$ACTION_ID_abc", "");
    const error = await crearConAsistente(f).catch((e: Error) => e.message);
    const url = new URL(String(error).replace("redirige a ", ""), "http://x");
    expect(url.pathname).toBe("/cultivos/nuevo");
    expect(url.searchParams.get("nombre")).toBe("Nuevo");
    expect(url.searchParams.get("paso")).toBe("resumen");
    expect(url.searchParams.get("error")).toMatch(/plaza/);
    expect([...url.searchParams.keys()].some((k) => k.startsWith("$"))).toBe(false);
    expect(listarCultivos({}, db)).toHaveLength(1);
  });
});
