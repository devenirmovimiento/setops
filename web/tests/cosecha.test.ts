// Cosechas por unidades y lo que «Vegetal 4» abre a las plantas: orígenes, cierres, categorías de
// insumos y rendimiento por planta o bandeja. Y la migración 57, sobre una base sembrada.

import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sembrar } from "../scripts/sembrar";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { TablaRendimiento } from "@/app/componentes/rendimiento-cultivo";
import { listaCultivos } from "@/lib/api-v1";
import { leerAsistente } from "@/lib/asistente-cultivo";
import { motivoCorto, motivosOfrecidos } from "@/lib/cierre-cultivo";
import { sumarUnidades, textoMedida, textoReparto, textoTotales } from "@/lib/cosecha";
import {
  anotar,
  buscarCultivo,
  cerrarCultivo,
  crearCultivo,
  cultivoConTotales,
  rendimiento,
  type MotivoCierre,
  type RelacionOrigen,
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { etiquetaCultivo } from "@/lib/etiquetas";
import { csvAnotaciones, csvCultivos } from "@/lib/exportar-cultivos";
import { ascendencia } from "@/lib/genealogia";
import { crearInsumo, listaDeCompra, type CategoriaInsumo } from "@/lib/inventario";
import { TIPOS_CULTIVO, relacionDeTipo, vocabulario } from "@/lib/tipo-cultivo";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  db: () => compartida.db,
}));
const { anotarEnDiario, editar } = await import("@/app/cultivos/acciones");

const DIA = 86_400;
const FECHA = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "UTC" });
const DIA1 = Date.UTC(2026, 9, 1) / 1000;
let db: DatabaseSync;
let caja: number;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:AA:AA:AA:AA:01', 'caja1', '192.0.2.1', 'manual')").run();
  caja = 1;
});
afterEach(() => db.close());

describe("textos y sumas de una cosecha", () => {
  it("el peso, lo contado o las dos cosas; con la unidad en singular", () => {
    expect(textoMedida({ peso_g: 350, cantidad: 3, unidad: "manojos" })).toBe("350 g, 3 manojos");
    expect(textoMedida({ peso_g: null, cantidad: 1, unidad: "unidades" })).toBe("1 unidad");
    expect(textoMedida({ peso_g: null, cantidad: null, unidad: null })).toBeNull();
  });

  it("suma cada unidad por su lado y reparte", () => {
    const suma = sumarUnidades([
      { cantidad: 2, unidad: "manojos" },
      { cantidad: 12, unidad: "unidades" },
      { cantidad: 1.5, unidad: "manojos" },
      { cantidad: null, unidad: null },
    ]);
    expect(suma).toEqual([
      { unidad: "unidades", cantidad: 12 },
      { unidad: "manojos", cantidad: 3.5 },
    ]);
    expect(textoTotales(1200, suma)).toBe("1,2 kg, 12 unidades y 3,5 manojos");
    expect(textoTotales(0, suma)).toBe("12 unidades y 3,5 manojos");
    expect(textoTotales(0, [])).toBe("0 g");
    expect(textoReparto(1200, [{ unidad: "unidades", cantidad: 12 }], 6)).toBe("200 g y 2 unidades");
    expect(textoReparto(0, [], 6)).toBeNull();
    expect(textoReparto(100, [], null)).toBeNull();
  });
});

describe("cosechas contadas", () => {
  const planta = () => crearCultivo(caja, { nombre: "Albahaca", tipo: "planta", sustrato_g: 1000, ejemplares: 6, inicio: DIA1 }, db);

  it("se anota en gramos, unidades, manojos o bandejas; al menos una de las dos cosas y la cantidad con su unidad", () => {
    const { id } = planta();
    expect(anotar(id, { tipo: "cosecha", peso_g: 100, ts: DIA1 + DIA }, db)).toMatchObject({ peso_g: 100, cantidad: null, unidad: null });
    for (const unidad of ["unidades", "manojos", "bandejas"] as const) {
      expect(anotar(id, { tipo: "cosecha", cantidad: 2, unidad, ts: DIA1 + DIA }, db)).toMatchObject({ peso_g: null, cantidad: 2, unidad });
    }
    expect(() => anotar(id, { tipo: "cosecha" }, db)).toThrow(/el peso, la cantidad/);
    expect(() => anotar(id, { tipo: "cosecha", cantidad: 2 }, db)).toThrow(/unidades, manojos o bandejas/);
    expect(() => anotar(id, { tipo: "cosecha", cantidad: 0, unidad: "manojos" }, db)).toThrow(/mayor que 0/);
    expect(() => anotar(id, { tipo: "nota", texto: "x", cantidad: 1, unidad: "manojos" }, db)).toThrow(/solo .* cosechas/);
  });

  it("el rendimiento suma por unidad, por día y por planta, sin eficiencia", () => {
    const { id } = planta();
    anotar(id, { tipo: "cosecha", peso_g: 600, cantidad: 12, unidad: "unidades", oleada: 1, ts: DIA1 + 10 * DIA }, db);
    anotar(id, { tipo: "cosecha", cantidad: 3, unidad: "manojos", oleada: 2, ts: DIA1 + 20 * DIA }, db);
    const r = rendimiento(id, "UTC", db, DIA1 + 30 * DIA)!;
    expect(r).toMatchObject({ total_g: 600, eficiencia_pct: null, ejemplares: 6, dias_cultivo: 30 });
    expect(r.por_unidad).toEqual([{ unidad: "unidades", cantidad: 12 }, { unidad: "manojos", cantidad: 3 }]);
    expect(r.oleadas.map((o) => [o.gramos, o.por_unidad])).toEqual([
      [600, [{ unidad: "unidades", cantidad: 12 }]],
      [0, [{ unidad: "manojos", cantidad: 3 }]],
    ]);
    const html = renderToStaticMarkup(createElement(TablaRendimiento, { rendimiento: r, nombre: "Albahaca", fecha: FECHA }));
    expect(html).not.toMatch(/eficiencia/i);
    expect(html).toContain("data-por-ejemplar");
    expect(html).toContain("100 g, 2 unidades y 0,5 manojos");
    // En setas, ni plantas ni bandejas: la eficiencia.
    const seta = crearCultivo(caja, { nombre: "Gírgola", sustrato_g: 1000, inicio: DIA1 }, db);
    anotar(seta.id, { tipo: "cosecha", peso_g: 200, ts: DIA1 + DIA }, db);
    const deSeta = renderToStaticMarkup(createElement(TablaRendimiento, { nombre: "Gírgola", fecha: FECHA, rendimiento: rendimiento(seta.id, "UTC", db, DIA1 + 30 * DIA)! }));
    expect(deSeta).toMatch(/eficiencia/i);
    expect(deSeta).not.toContain("data-por-ejemplar");
  });

  it("los formularios: se anota solo con la cantidad; la unidad sin cantidad no cuenta; las plantas se editan", async () => {
    const { id } = planta();
    const form = (campos: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(campos)) f.set(k, v);
      return f;
    };
    expect(await anotarEnDiario(null, form({ cultivo: String(id), tipo: "cosecha", peso_g: "", cantidad: "2,5", unidad: "manojos" }))).toMatchObject({ ok: true });
    expect(await anotarEnDiario(null, form({ cultivo: String(id), tipo: "cosecha", peso_g: "80", cantidad: "", unidad: "manojos" }))).toMatchObject({ ok: true });
    expect(await anotarEnDiario(null, form({ cultivo: String(id), tipo: "cosecha", peso_g: "", cantidad: "", unidad: "manojos" }))).toMatchObject({ ok: false });
    expect(cultivoConTotales(id, db)).toMatchObject({ cosechado_g: 80, cosechado_por_unidad: [{ unidad: "manojos", cantidad: 2.5 }] });

    const ficha = { id: String(id), nombre: "Albahaca", tipo: "planta", inicio: "2026-10-01" };
    expect(await editar(null, form({ ...ficha, ejemplares: "8" }))).toMatchObject({ ok: true });
    expect(buscarCultivo(id, db)!.ejemplares).toBe(8);
    // Un formulario sin el campo no lo borra; vacío, sí; y tiene que ser un entero.
    await editar(null, form(ficha));
    expect(buscarCultivo(id, db)!.ejemplares).toBe(8);
    expect(await editar(null, form({ ...ficha, ejemplares: "2,5" }))).toMatchObject({ ok: false });
    await editar(null, form({ ...ficha, ejemplares: "" }));
    expect(buscarCultivo(id, db)!.ejemplares).toBeNull();
    // Al corregir el tipo a seta, que no cuenta plantas, el número se quita.
    await editar(null, form({ ...ficha, ejemplares: "4" }));
    await editar(null, form({ ...ficha, tipo: "seta" }));
    expect(buscarCultivo(id, db)).toMatchObject({ tipo: "seta", ejemplares: null });
  });

  it("la API añade lo contado sin quitar nada, y los CSV lo llevan en columnas propias", () => {
    const { id } = planta();
    anotar(id, { tipo: "cosecha", peso_g: 50, cantidad: 2, unidad: "bandejas", ts: DIA1 + DIA }, db);
    const [c] = listaCultivos((DIA1 + 2 * DIA) * 1000, db, "UTC").cultivos;
    expect(c).toMatchObject({ cosechado_g: 50, cosechado_por_unidad: [{ unidad: "bandejas", cantidad: 2 }], ejemplares: 6 });
    expect(Object.keys(c)).toEqual(
      expect.arrayContaining(["id", "nombre", "tipo", "especie", "receta", "inicio", "dia", "cosechado_g", "manda", "fase", "siguiente_fase", "estacion"]),
    );
    expect(csvCultivos("UTC", undefined, db).trim()).toMatch(/,planta,6,0,0,2,$/);
    expect(csvAnotaciones("UTC", undefined, db).trim()).toMatch(/,cosecha,,50,1,2,bandejas,,,,$/);
  });
});

describe("origen, cierre e insumos de plantas", () => {
  it("semilla, esqueje y trasplante se guardan y la etiqueta los dice", () => {
    const madre = crearCultivo(caja, { nombre: "Madre", tipo: "planta", inicio: DIA1 }, db);
    const textos: Record<string, string> = { semilla: "Semilla de «Madre»", esqueje: "Esqueje de «Madre»", trasplante: "Trasplante de «Madre»" };
    for (const relacion of Object.keys(textos) as RelacionOrigen[]) {
      const hija = crearCultivo(caja, { nombre: relacion, tipo: "planta", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: madre.id, relacion } }, db);
      const c = buscarCultivo(hija.id, db)!;
      expect(c.origen_relacion).toBe(relacion);
      expect(JSON.stringify(etiquetaCultivo(c, ascendencia(c.id, db), "http://setops.local", "UTC"))).toContain(textos[relacion]);
      cerrarCultivo(hija.id, DIA1 + DIA, db); // Deja libre su plaza.
    }
  });

  it("cada tipo ofrece sus relaciones, y la que no ofrece pasa a su equivalente", () => {
    expect(vocabulario("seta").relacionesOfrecidas).toEqual(["inoculo", "division"]);
    expect(relacionDeTipo("planta", "inoculo")).toBe("semilla");
    expect(relacionDeTipo("propagacion", "inoculo")).toBe("esqueje");
    expect(relacionDeTipo("seta", "semilla")).toBe("inoculo");
    // La división ya se podía guardar en todos: ninguno la cambia al editar.
    for (const t of TIPOS_CULTIVO) expect(relacionDeTipo(t, "division")).toBe("division");
  });

  it("cierra con plaga, espigado o trasplantado, y los comunes se nombran según el tipo", () => {
    for (const motivo of ["plaga", "espigado", "trasplantado"] as MotivoCierre[]) {
      const { id } = crearCultivo(caja, { nombre: motivo, tipo: "planta", inicio: DIA1 }, db);
      cerrarCultivo(id, DIA1 + DIA, db, { motivo, valoracion: "" });
      expect(buscarCultivo(id, db)!.cierre_motivo).toBe(motivo);
    }
    expect(motivosOfrecidos("seta").map((m) => m.motivo)).toEqual(["terminado", "agotado", "contaminado", "otro"]);
    expect(motivosOfrecidos("planta").map((m) => m.motivo)).toEqual(expect.arrayContaining(["plaga", "espigado", "trasplantado"]));
    // El que ya tenía se sigue pudiendo dejar aunque su tipo no lo ofrezca.
    expect(motivosOfrecidos("seta", "plaga").map((m) => m.motivo)).toContain("plaga");
    expect([motivoCorto("contaminado", "seta"), motivoCorto("contaminado", "planta")]).toEqual(["contaminado", "enfermo"]);
  });

  it("los insumos de semillas, nutrientes y macetas entran en la lista de la compra", () => {
    for (const categoria of ["semillas", "nutrientes", "macetas"] as CategoriaInsumo[]) {
      crearInsumo({ nombre: categoria, categoria, unidad: "unidades", minimo: 5 }, { existenciasIniciales: 1, zona: "UTC" }, db);
    }
    expect(JSON.stringify(listaDeCompra(db))).toMatch(/macetas.*nutrientes.*semillas|semillas.*nutrientes.*macetas/);
  });

  it("el asistente lleva el número de plantas y la relación del tipo; en setas no hay plantas que contar", () => {
    const leer = (p: Record<string, string>) => leerAsistente(p, "2026-10-01");
    expect(leer({ tipo: "planta", ejemplares: "6", origen_relacion: "esqueje" })).toMatchObject({ ejemplares: "6", origen: { relacion: "esqueje" } });
    expect(leer({ tipo: "seta", ejemplares: "6", origen_relacion: "esqueje" })).toMatchObject({ ejemplares: "", origen: { relacion: "inoculo" } });
  });
});

describe("migración 57 sobre una base sembrada", () => {
  type Fila = Record<string, unknown>;
  const tablas = (b: DatabaseSync) =>
    (b.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'migraciones' ORDER BY name").all() as { name: string }[]).map(
      (t) => t.name,
    );
  const columnas = (b: DatabaseSync, tabla: string) =>
    (b.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all() as { name: string }[]).map((c) => c.name);
  const objetos = (b: DatabaseSync, tipo: "index" | "trigger") =>
    b.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = ? ORDER BY name").all(tipo);
  const secuencia = (b: DatabaseSync) => b.prepare("SELECT name, seq FROM sqlite_sequence ORDER BY name").all();

  it("no pierde ninguna fila, id, índice, disparador ni contador", () => {
    // La siembra habla el esquema de hoy: se siembra en él y se pasan sus filas a una base de la 56.
    db.exec("DELETE FROM estaciones");
    // Un día y sin física: casi todo lo que tardaba era simular segundo a segundo el clima de cuatro
    // cajas, y la migración no mira las lecturas. Cultivos, diario, insumos, fotos y tareas son los mismos.
    const paso = vi.spyOn(EstacionSimulada.prototype, "paso").mockImplementation(() => {});
    try {
      sembrar(db, { dias: 1, zona: "Europe/Madrid", ahora_s: Date.UTC(2026, 11, 1, 12) / 1000 });
    } finally {
      paso.mockRestore();
    }
    // Lo que solo existe desde la 57 o después (la siembra lo usa en las cajas de plantas) no cabe en la vieja.
    db.exec("UPDATE cultivos SET ejemplares = NULL, semilla_g = NULL; UPDATE anotaciones SET cantidad = NULL, unidad = NULL; DELETE FROM anotaciones WHERE tipo = 'medida'; DELETE FROM mantenimientos WHERE tipo = 'limpieza_deposito'");
    const vieja = new DatabaseSync(":memory:");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 57));
    vieja.exec("PRAGMA foreign_keys = OFF");
    for (const t of tablas(vieja)) {
      const cols = columnas(vieja, t);
      vieja.exec(`DELETE FROM "${t}"`);
      const meter = vieja.prepare(`INSERT INTO "${t}" (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
      vieja.exec("BEGIN");
      for (const f of db.prepare(`SELECT ${cols.join(", ")} FROM "${t}"`).all() as Fila[]) meter.run(...(cols.map((c) => f[c]) as never[]));
      vieja.exec("COMMIT");
    }
    // Un cultivo y un insumo borrados después: su id no se vuelve a dar.
    vieja.exec("UPDATE sqlite_sequence SET seq = seq + 7 WHERE name IN ('cultivos', 'insumos')");
    vieja.exec("PRAGMA foreign_keys = ON");

    const foto = () => new Map(tablas(vieja).map((t) => [t, vieja.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all() as Fila[]]));
    const antes = foto();
    const indices = objetos(vieja, "index");
    const disparadores = objetos(vieja, "trigger");
    const contadores = secuencia(vieja);
    for (const t of ["cultivos", "anotaciones", "insumos", "movimientos_insumo", "fotos", "tareas"]) {
      expect(antes.get(t)?.length, t).toBeGreaterThan(0);
    }

    expect(aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id <= 57))).toEqual([57]);

    const nuevas: Record<string, Fila> = { anotaciones: { cantidad: null, unidad: null }, cultivos: { ejemplares: null } };
    const despues = foto();
    expect([...despues.keys()]).toEqual([...antes.keys()]);
    for (const [t, filas] of antes) {
      expect(despues.get(t), t).toEqual(filas.map((f) => ({ ...f, ...nuevas[t] })));
    }
    expect(objetos(vieja, "index")).toEqual(indices);
    expect(objetos(vieja, "trigger")).toEqual(disparadores);
    expect(secuencia(vieja)).toEqual(contadores);
    expect(vieja.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(vieja.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    aplicarMigraciones(vieja);
    // Y las cifras de cada cultivo son las mismas que en la base sembrada.
    for (const { id } of antes.get("cultivos") as { id: number }[]) {
      expect(cultivoConTotales(id, vieja)).toEqual(cultivoConTotales(id, db));
    }
    vieja.close();
  }, 60_000);
});
