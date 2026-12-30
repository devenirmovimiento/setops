// Tipo de cultivo (src/lib/tipo-cultivo.ts): el módulo que decide vocabulario y módulos, la
// migración que lo añade a cultivos y recetas, y lo que cambia en las pantallas: un cultivo
// de plantas no enseña micelio, ni eficiencia biológica, ni la palabra «oleada»; con solo
// setas, nada de esto se ve.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
// Nada sondea a una caja de verdad: cada estación sale conectada con un estado del simulador.
vi.mock("@/lib/recolector", async (original) => {
  const { EstacionSimulada } = await import("../simulador/estacion-simulada");
  const { comprobarEstado } = await import("@/lib/api-estacion/cliente");
  const { CONSIGNAS_DE_FABRICA } = await import("@/lib/api-estacion/consignas");
  const vivo = (estacion: { id: number; nombre: string }) => {
    const sim = new EstacionSimulada({ nombre: estacion.nombre, aleatorio: () => 0.5 });
    sim.paso(10);
    return {
      estacionId: estacion.id,
      estado: comprobarEstado(structuredClone(sim.estado())),
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
      ultimaRespuesta: Date.now(),
      consignasLeidas: Date.now(),
      ultimoIntento: Date.now(),
      error: null,
    };
  };
  return {
    ...(await original<typeof import("@/lib/recolector")>()),
    recolector: () => ({
      vivo: () => undefined,
      instantanea: async (estacion: { id: number; nombre: string }) => ({ vivo: vivo(estacion), conexion: "conectada", avisos: [], ahora: Date.now() }),
    }),
  };
});

const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { abrirBaseDeDatos, db: dbCompartida } = await import("@/lib/db");
const cultivos = await import("@/lib/cultivos");
const { anotar, buscarCultivo, crearCultivo, cultivoConTotales, editarCultivo, hayVariosTipos, listarCultivos, rendimiento } = cultivos;
const tipos = await import("@/lib/tipo-cultivo");
const { NOMBRES_TIPO, TIPOS_CULTIVO, VOCABULARIO, aplicaModulo, esTipoCultivo, leerTipoCultivo, nombreTanda, vocabulario, vocabularioComun } = tipos;
const { RECETAS_PREDEFINIDAS, crearCultivoConReceta, guardarReceta, listarRecetasPropias } = await import("@/lib/recetas");
const { listaCultivos } = await import("@/lib/api-v1");
const { csvCultivos } = await import("@/lib/exportar-cultivos");
const { camposAsistente, leerAsistente, rutaAsistente } = await import("@/lib/asistente-cultivo");
const { TERMINOS } = await import("@/lib/glosario");
const { textoResumenManana } = await import("@/lib/resumen-tareas");

const DIA = 86_400;
const ahora = () => Math.floor(Date.now() / 1000);

function conCaja(db: DatabaseSync, nombre = "caja1", mac = "AA:BB:CC:DD:EE:01"): number {
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES (?, ?, 'x', 'manual', 8)").run(mac, nombre).lastInsertRowid,
  );
}

describe("el módulo de tipos", () => {
  it("define los cinco tipos con su nombre visible, y lo que no vale se lee como seta", () => {
    expect(TIPOS_CULTIVO).toEqual(["seta", "planta", "brotes", "propagacion", "coleccion"]);
    expect(TIPOS_CULTIVO.map((t) => NOMBRES_TIPO[t].nombre)).toEqual(["Seta", "Planta", "Brotes", "Propagación", "Colección"]);
    for (const t of TIPOS_CULTIVO) expect(NOMBRES_TIPO[t].descripcion.length).toBeGreaterThan(10);
    expect(esTipoCultivo("planta")).toBe(true);
    expect(esTipoCultivo("liquen")).toBe(false);
    expect(leerTipoCultivo("brotes")).toBe("brotes");
    expect(leerTipoCultivo(undefined)).toBe("seta");
    expect(leerTipoCultivo("PLANTA")).toBe("seta");
  });

  it("da el vocabulario de cada tipo: la tanda, en qué crece y de qué sale", () => {
    expect(vocabulario("seta")).toMatchObject({
      tanda: { singular: "oleada", plural: "oleadas", femenino: true },
      sustrato: { singular: "sustrato" },
      inoculo: { singular: "inóculo" },
      relaciones: { inoculo: "Inoculado con", division: "División de" },
    });
    expect(vocabulario("planta").tanda.singular).toBe("corte");
    expect(vocabulario("brotes").tanda.singular).toBe("corte");
    expect(vocabulario("planta").sustrato.singular).toBe("medio de cultivo");
    expect(vocabulario("planta").inoculo.singular).toBe("semilla");
    expect(vocabulario("propagacion").inoculo.singular).toBe("planta madre");
    // Solo las setas hablan de oleadas, de inóculo y de sustrato a secas.
    for (const t of TIPOS_CULTIVO.filter((x) => x !== "seta")) {
      const palabras = JSON.stringify(VOCABULARIO[t], (clave, valor) => (clave === "relaciones" ? Object.values(valor) : valor));
      expect(palabras.toLowerCase().replace(/"inoculo":/g, ""), t).not.toMatch(/oleada|inócul|inocul|micelio/);
    }
    expect(nombreTanda(vocabulario("seta").tanda, 2)).toBe("Oleada 2");
    expect(nombreTanda(vocabulario("seta").tanda, null)).toBe("Sin oleada");
    expect(nombreTanda(vocabulario("planta").tanda, 3)).toBe("Corte 3");
  });

  it("los ejemplos y los errores de lo que no es una seta no llevan palabras de setas", () => {
    for (const t of TIPOS_CULTIVO.filter((t) => t !== "seta")) {
      const v = VOCABULARIO[t];
      const e = tipos.erroresTanda(v.tanda);
      const todo = JSON.stringify([v.ejemplos, e.soloCosechas, e.noEntera, e.saltada(2)]);
      expect(todo, t).not.toMatch(/seta|oleada|micelio|fructifica|inóculo|gírgola|bloque/i);
    }
  });

  it("dice qué módulos aplican: el micelio y la eficiencia biológica, solo en setas", () => {
    for (const t of TIPOS_CULTIVO) {
      expect(aplicaModulo(t, "micelio"), t).toBe(t === "seta");
      expect(aplicaModulo(t, "eficiencia"), t).toBe(t === "seta");
    }
  });

  it("con varios cultivos a la vez, las palabras de su tipo si coinciden y unas neutras si no", () => {
    expect(vocabularioComun([]).tanda.singular).toBe("oleada");
    expect(vocabularioComun(["seta", "seta"]).tanda.singular).toBe("oleada");
    expect(vocabularioComun(["planta", "brotes"]).tanda.singular).toBe("corte");
    expect(vocabularioComun(["seta", "planta"]).tanda.singular).toBe("tanda");
    expect(vocabularioComun(["seta", "planta"]).sustrato.singular).toBe("medio de cultivo");
  });

  it("el glosario explica el tipo y saca sus frases del módulo", () => {
    const tipo = TERMINOS.find((t) => t.clave === "tipo-cultivo")!;
    expect(tipo.breve.length).toBeLessThanOrEqual(200);
    for (const t of TIPOS_CULTIVO) expect(tipo.explicacion.toLowerCase()).toContain(NOMBRES_TIPO[t].nombre.toLowerCase());
    expect(TERMINOS.find((t) => t.clave === "oleada")!.explicacion).toContain("En plantas y brotes se llama «corte»; en propagación, «tanda».");
    expect(TERMINOS.find((t) => t.clave === "eficiencia-biologica")!.explicacion).toContain("Solo en los cultivos de setas");
    expect(TERMINOS.find((t) => t.clave === "actividad-micelio")!.explicacion).toContain("Solo en los cultivos de setas");
  });
});

describe("la migración del tipo de cultivo", () => {
  const ID = MIGRACIONES.find((m) => m.nombre === "tipo de cultivo")!.id;

  it("sobre una base anterior con cultivos y recetas: los deja todos como seta", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < ID));
    const caja = conCaja(db);
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio) VALUES (?, 'Gírgola vieja', 'Pleurotus ostreatus', 1000)").run(caja);
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, fin) VALUES (?, 'Cerrado', 500, 900)").run(caja);
    db.prepare("INSERT INTO recetas (nombre, descripcion) VALUES ('Mi receta', '')").run();
    expect(db.prepare("SELECT 1 FROM pragma_table_info('cultivos') WHERE name = 'tipo'").get()).toBeUndefined();

    expect(aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id <= ID))).toEqual([ID]);
    expect(db.prepare("SELECT nombre, tipo FROM cultivos ORDER BY id").all()).toEqual([
      { nombre: "Gírgola vieja", tipo: "seta" },
      { nombre: "Cerrado", tipo: "seta" },
    ]);
    expect(db.prepare("SELECT nombre, tipo FROM recetas").all()).toEqual([{ nombre: "Mi receta", tipo: "seta" }]);
    // Lo que se inserte sin decir el tipo también es seta.
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (?, 'Sin tipo', 2000)").run(caja);
    expect(db.prepare("SELECT tipo FROM cultivos WHERE nombre = 'Sin tipo'").get()).toEqual({ tipo: "seta" });
    // Las lecturas de la web, ya con todas las migraciones.
    aplicarMigraciones(db);
    expect(buscarCultivo(1, db)!.tipo).toBe("seta");
    aplicarMigraciones(db);
    expect(listarRecetasPropias(db)[0].tipo).toBe("seta");
    db.close();
  });

  it("no toca las tablas de cosecha ni sus CHECK", () => {
    const sql = MIGRACIONES.find((m) => m.id === ID)!.sql;
    expect(sql).not.toMatch(/anotaciones|CHECK\s*\(/);
    expect(sql.match(/ALTER TABLE (\w+) ADD COLUMN tipo/g)).toEqual(["ALTER TABLE cultivos ADD COLUMN tipo", "ALTER TABLE recetas ADD COLUMN tipo"]);
  });
});

describe("el tipo en cultivos y recetas", () => {
  let db: DatabaseSync;
  let caja: number;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    caja = conCaja(db);
  });

  it("un cultivo nace como seta si no se dice, guarda el que se elige y se puede corregir", () => {
    const seta = crearCultivo(caja, { nombre: "Gírgola", inicio: 1000 }, db);
    expect(seta.tipo).toBe("seta");
    expect(hayVariosTipos(db)).toBe(false);
    const planta = crearCultivo(caja, { nombre: "Albahaca", tipo: "planta", inicio: 1000 }, db);
    expect(planta.tipo).toBe("planta");
    expect(hayVariosTipos(db)).toBe(true);
    // Editar sin decir el tipo no lo toca; diciéndolo, lo cambia.
    expect(editarCultivo(planta.id, { nombre: "Albahaca genovesa", inicio: 1000 }, db).tipo).toBe("planta");
    expect(editarCultivo(planta.id, { nombre: "Albahaca genovesa", tipo: "brotes", inicio: 1000 }, db).tipo).toBe("brotes");
    expect(() => crearCultivo(caja, { nombre: "Raro", tipo: "liquen" as never, inicio: 1000 }, db)).toThrow(/tipo de cultivo/);
    expect(() => editarCultivo(seta.id, { nombre: "Gírgola", tipo: "" as never, inicio: 1000 }, db)).toThrow(/tipo de cultivo/);
  });

  it("la eficiencia biológica solo se calcula en setas", () => {
    const seta = crearCultivo(caja, { nombre: "Gírgola", sustrato_g: 1000, inicio: 1000 }, db);
    const planta = crearCultivo(caja, { nombre: "Albahaca", tipo: "planta", sustrato_g: 1000, inicio: 1000 }, db);
    for (const c of [seta, planta]) anotar(c.id, { tipo: "cosecha", peso_g: 400, ts: 5000 }, db);
    expect(cultivoConTotales(seta.id, db)!.eficiencia_pct).toBe(40);
    expect(cultivoConTotales(planta.id, db)!.eficiencia_pct).toBeNull();
    const r = rendimiento(planta.id, "UTC", db, 9000)!;
    expect(r).toMatchObject({ tipo: "planta", eficiencia_pct: null, total_g: 400 });
    expect(r.oleadas[0].eficiencia_pct).toBeNull();
    expect(rendimiento(seta.id, "UTC", db, 9000)).toMatchObject({ tipo: "seta", eficiencia_pct: 40 });
  });

  it("hay recetas predefinidas de todos los tipos con especies de serie y una propia guarda el suyo; empezar con receta respeta el del cultivo", () => {
    // Las plantas de colección aún no tienen especies ni recetas de serie: las suyas son propias.
    expect(new Set(RECETAS_PREDEFINIDAS.map((r) => r.tipo))).toEqual(new Set(tipos.TIPOS_CULTIVO.filter((t) => t !== "coleccion")));
    const propia = guardarReceta({ nombre: "Albahaca en coco", tipo: "planta", fases: [{ nombre: "Germinación", perfil: "predefinido:incubacion", dias: null }] }, null, db);
    expect(propia.tipo).toBe("planta");
    expect(db.prepare("SELECT tipo FROM recetas").get()).toEqual({ tipo: "planta" });
    const { cultivo } = crearCultivoConReceta(caja, { nombre: "Albahaca", tipo: "planta", inicio: ahora() }, propia.id, "UTC", ahora(), db);
    expect(buscarCultivo(cultivo.id, db)).toMatchObject({ tipo: "planta", receta: "Albahaca en coco" });
  });

  it("/api/v1/cultivos y cultivos.csv llevan el tipo", () => {
    crearCultivo(caja, { nombre: "Gírgola", inicio: ahora() - DIA }, db);
    crearCultivo(caja, { nombre: "Rabanito", tipo: "brotes", inicio: ahora() - DIA }, db);
    expect(listaCultivos(Date.now(), db, "UTC").cultivos.map((c) => [c.nombre, c.tipo])).toEqual([
      ["Gírgola", "seta"],
      ["Rabanito", "brotes"],
    ]);
    const [cabecera, ...lineas] = csvCultivos("UTC", undefined, db).trim().split("\n");
    const i = cabecera.split(",").indexOf("tipo");
    expect(lineas.map((l) => l.split(",")[i]).sort()).toEqual(["brotes", "seta"]);
  });

  it("el resumen de la mañana nombra la tanda de cada cultivo con la palabra de su tipo", () => {
    const cuenta = { tipo: "estimacion", siguiente: 2, desde_dias: -1, hasta_dias: 2, tipico_dias: 0, estado: "en-rango", intervalos: 3, desde_s: 0, hasta_s: 0 } as const;
    const base = { tareas: [], fases: [], fuera: [], depositos: [], alertas: 0 };
    const mixto = textoResumenManana({ ...base, oleadas: [{ cultivo_id: 1, cultivo: "Gírgola", cuenta }, { cultivo_id: 2, cultivo: "Albahaca", cuenta, tipo: "planta" }] }, 0, "UTC");
    expect(mixto!.mensaje).toContain("- Gírgola, oleada 2:");
    expect(mixto!.mensaje).toContain("- Albahaca, corte 2:");
    expect(mixto!.mensaje).toContain("Tandas\n");
    const plantas = textoResumenManana({ ...base, oleadas: [{ cultivo_id: 2, cultivo: "Albahaca", cuenta, tipo: "planta" }] }, 0, "UTC");
    expect(`${plantas!.titulo}\n${plantas!.mensaje}`).not.toMatch(/oleada/i);
    expect(plantas!.mensaje).toContain("Cortes\n");
  });
});

describe("el asistente para empezar un cultivo", () => {
  it("lleva el tipo en la dirección solo si no es seta, y lo lee de vuelta", () => {
    const seta = leerAsistente({ especie: "Pleurotus ostreatus" }, "2026-12-01");
    expect(seta.tipo).toBe("seta");
    expect(camposAsistente(seta).some(([c]) => c === "tipo")).toBe(false);
    const planta = leerAsistente({ tipo: "planta", especie: "Ocimum basilicum" }, "2026-12-01");
    expect(planta.tipo).toBe("planta");
    expect(camposAsistente(planta)).toContainEqual(["tipo", "planta"]);
    // El paso «Tipo» lo enseña: no lo lleva además oculto.
    expect(camposAsistente(planta, "tipo").some(([c]) => c === "tipo")).toBe(false);
    expect(rutaAsistente(planta, "como")).toContain("tipo=planta");
    expect(leerAsistente({ tipo: "liquen" }, "2026-12-01").tipo).toBe("seta");
  });
});

describe("las pantallas", () => {
  /** La página de un cultivo: todas sus subsecciones juntas, en texto. */
  async function paginaCultivo(id: number): Promise<{ html: string; texto: string }> {
    const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
    const { PAGINAS_CULTIVO } = await import("@/lib/secciones-cultivo");
    let html = "";
    for (const p of PAGINAS_CULTIVO) {
      const nodo = (await DetalleCultivo({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({ panel: "anotar" }), pagina: p.id })) as ReactNode;
      html += renderToStaticMarkup(createElement("div", null, nodo));
    }
    return { html, texto: html.replace(/<[^>]+>/g, " ") };
  }

  function sembrar(tipo: "seta" | "planta") {
    const db = dbCompartida();
    const caja = conCaja(db, `caja-${tipo}`, tipo === "seta" ? "AA:BB:CC:DD:EE:11" : "AA:BB:CC:DD:EE:12");
    const t = ahora();
    const c = crearCultivo(caja, { nombre: tipo === "seta" ? "Gírgola de prueba" : "Albahaca de prueba", tipo, sustrato: "x", sustrato_g: 1000, inicio: t - 20 * DIA }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 120, oleada: 1, ts: t - 8 * DIA }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 80, oleada: 2, ts: t - 2 * DIA }, db);
    return c;
  }

  it("con solo cultivos de setas no se pinta el tipo, y su página sigue hablando de oleadas, micelio y eficiencia", async () => {
    const seta = sembrar("seta");
    expect(hayVariosTipos()).toBe(false);
    const { html, texto } = await paginaCultivo(seta.id);
    expect(html).not.toContain("data-tipo-cultivo");
    expect(html).toContain('id="micelio"');
    expect(texto).toContain("Eficiencia biológica");
    expect(texto).toContain("Oleada 2");
    expect(texto).toContain("Entre oleadas");
    expect(texto).not.toMatch(/\bcorte\b/i);
  });

  it("un cultivo de plantas no enseña micelio, ni eficiencia biológica, ni la palabra «oleada»", async () => {
    const planta = sembrar("planta");
    const { html, texto } = await paginaCultivo(planta.id);
    expect(html).toContain('data-tipo-cultivo="planta"');
    expect(html).not.toContain('id="micelio"');
    expect(texto).not.toMatch(/micelio/i);
    expect(texto).not.toMatch(/eficiencia/i);
    expect(texto).not.toMatch(/oleada/i);
    expect(texto).toContain("Corte 2");
    expect(texto).toContain("Entre cortes");
    expect(texto).toContain("último corte");
    // Su formulario de edición habla de su medio, no del sustrato a secas.
    expect(texto).toContain("Medio de cultivo");
    // Ni en lo que no es texto: ejemplos de los campos, ayudas y etiquetas.
    expect(html).not.toMatch(/(?:placeholder|title|aria-label)="[^"]*(?:oleada|micelio|fructifica|inóculo|gírgola)/i);

    // Su informe tampoco.
    const { default: Informe } = await import("@/app/cultivos/[id]/informe/page");
    const informe = renderToStaticMarkup(createElement("div", null, (await Informe({ params: Promise.resolve({ id: String(planta.id) }) } as never)) as ReactNode)).replace(/<[^>]+>/g, " ");
    expect(informe).not.toMatch(/oleada|micelio|eficiencia/i);
    expect(informe).toContain("Corte 1");
  });

  it("en cuanto hay un cultivo que no es de setas, las listas enseñan el tipo de todos", async () => {
    const { ListaCultivos } = await import("@/app/componentes/lista-cultivos");
    const todos = listarCultivos();
    expect(new Set(todos.map((c) => c.tipo))).toEqual(new Set(["seta", "planta"]));
    const lista = renderToStaticMarkup(createElement(ListaCultivos, { cultivos: todos, ahora_s: ahora(), zona: "UTC" }));
    expect(lista).toContain('data-tipo-cultivo="seta"');
    expect(lista).toContain('data-tipo-cultivo="planta"');
    // Con alguna seta, la columna de eficiencia sigue; solo con plantas, no está.
    expect(lista).toContain("Eficiencia");
    const soloPlantas = renderToStaticMarkup(createElement(ListaCultivos, { cultivos: todos.filter((c) => c.tipo === "planta"), ahora_s: ahora(), zona: "UTC" }));
    expect(soloPlantas).not.toMatch(/Eficiencia|oleada/i);
  });
});
