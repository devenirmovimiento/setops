// Cultivos y diario: altas, edición, cierre, anotaciones, totales, un solo cultivo en
// curso por estación, la migración sobre una base existente, las marcas de las gráficas y
// las páginas `/cultivos` y `/cultivos/<id>` en los dos modos de vista.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Grafica } from "@/app/componentes/grafica";
import {
  CultivoInvalido,
  anotar,
  cerrarCultivo,
  contarCultivos,
  crearCultivo,
  cultivoConTotales,
  cultivoEnCurso,
  diasTranscurridos,
  editarCultivo,
  eficiencia,
  eliminarAnotacion,
  fechaHoraFormulario,
  leerFecha,
  leerFechaHora,
  leerGramos,
  listarAnotaciones,
  listarCultivos,
  marcasCultivo,
  cambiarPlazas,
  moverCultivo,
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { eliminarEstacion } from "@/lib/estaciones";
import { posicionarMarcas } from "@/lib/grafica";
import { crearCultivoConReceta } from "@/lib/recetas";
import { programar } from "@/lib/programaciones";
import { faseDelCultivo } from "@/lib/recetas";
import {
  ANOTACIONES_EN_DIARIO,
  SECCIONES_CULTIVO,
  altaEnDiario,
  enlaceNuevoCultivo,
  omitidoCultivo,
  seccionesCultivo,
  PAGINAS_CULTIVO,
  paginasCultivo,
  rutaPaginaCultivo,
  rutaSeccionCultivo,
  type PaginaCultivo,
} from "@/lib/secciones-cultivo";
import { COOKIE_VISTA } from "@/lib/vista";

// Las páginas leen la base compartida y la cookie del modo: aquí, la del test y un mapa.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) =>
      compartida.cookies.has(nombre) ? { name: nombre, value: compartida.cookies.get(nombre)! } : undefined,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
// 2026-12-01 00:00 en Madrid.
const DIA1 = Date.UTC(2026, 10, 30, 23, 0) / 1000;

let db: DatabaseSync;
let caja1: number;
let caja2: number;

function estacion(mac: string, nombre: string): number {
  return Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')")
      .run(mac, nombre).lastInsertRowid,
  );
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  caja1 = estacion("AA:AA:AA:AA:AA:01", "caja1");
  caja2 = estacion("AA:AA:AA:AA:AA:02", "caja2");
});
afterEach(() => db.close());

describe("cultivos", () => {
  it("crea un cultivo en curso con sus datos limpios", () => {
    const c = crearCultivo(
      caja1,
      { nombre: "  Gírgola   lote 1 ", especie: "Pleurotus ostreatus", sustrato: "Paja", sustrato_g: 2000, inicio: DIA1 },
      db,
    );
    expect(c).toMatchObject({
      estacion_id: caja1,
      nombre: "Gírgola lote 1",
      especie: "Pleurotus ostreatus",
      sustrato: "Paja",
      sustrato_g: 2000,
      inicio: DIA1,
      fin: null,
      notas: "",
    });
    expect(cultivoEnCurso(caja1, db)?.id).toBe(c.id);
    expect(cultivoEnCurso(caja2, db)).toBeNull();
  });

  it("valida nombre, peso y fecha, y que la estación exista", () => {
    expect(() => crearCultivo(caja1, { nombre: "  ", inicio: DIA1 }, db)).toThrow(/nombre/);
    expect(() => crearCultivo(caja1, { nombre: "a", inicio: DIA1, sustrato_g: 0 }, db)).toThrow(CultivoInvalido);
    expect(() => crearCultivo(caja1, { nombre: "a", inicio: NaN }, db)).toThrow(/inicio/);
    expect(() => crearCultivo(999, { nombre: "a", inicio: DIA1 }, db)).toThrow(/no existe/);
    expect(() => crearCultivo(caja1, { nombre: "x".repeat(81), inicio: DIA1 }, db)).toThrow(/80/);
  });

  it("una estación con una sola plaza solo puede tener un cultivo en curso; al cerrarlo puede empezar otro", () => {
    cambiarPlazas(caja1, 1, db);
    const a = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(() => crearCultivo(caja1, { nombre: "B", inicio: DIA1 }, db)).toThrow(/ya tiene un cultivo en curso/);
    // Otra estación sí puede.
    crearCultivo(caja2, { nombre: "C", inicio: DIA1 }, db);
    // La base impide que manden dos a la vez, aunque alguien se salte el módulo.
    expect(() =>
      db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, manda) VALUES (?, 'D', ?, 1)").run(caja1, DIA1),
    ).toThrow(/UNIQUE/);

    cerrarCultivo(a.id, DIA1 + 30 * 86_400, db);
    const b = crearCultivo(caja1, { nombre: "B", inicio: DIA1 + 31 * 86_400 }, db);
    expect(cultivoEnCurso(caja1, db)?.id).toBe(b.id);
    expect(contarCultivos(caja1, db)).toBe(2);
  });

  it("edita los datos sin tocar la estación ni el cierre", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    const e = editarCultivo(
      c.id,
      { nombre: "A bis", especie: "Hericium", sustrato: "Serrín", sustrato_g: 1500, inicio: DIA1 + 86_400, notas: "línea 1\nlínea 2" },
      db,
    );
    expect(e).toMatchObject({ id: c.id, estacion_id: caja1, nombre: "A bis", sustrato_g: 1500, inicio: DIA1 + 86_400, fin: null });
    expect(e.notas).toBe("línea 1\nlínea 2");
    expect(() => editarCultivo(999, { nombre: "x", inicio: DIA1 }, db)).toThrow(/no existe/);
  });

  it("cierra un cultivo: no antes del inicio ni dos veces, y el inicio no puede pasar del cierre", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(() => cerrarCultivo(c.id, DIA1 - 1, db)).toThrow(/anterior al inicio/);
    const cerrado = cerrarCultivo(c.id, DIA1 + 20 * 86_400, db);
    expect(cerrado.fin).toBe(DIA1 + 20 * 86_400);
    expect(cultivoEnCurso(caja1, db)).toBeNull();
    expect(() => cerrarCultivo(c.id, DIA1 + 21 * 86_400, db)).toThrow(/ya está cerrado/);
    expect(() => editarCultivo(c.id, { nombre: "A", inicio: DIA1 + 25 * 86_400 }, db)).toThrow(/posterior al cierre/);
  });

  it("anota en el diario y suma las cosechas con su eficiencia", () => {
    const c = crearCultivo(caja1, { nombre: "A", sustrato_g: 2000, inicio: DIA1 }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: DIA1 + 14 * 86_400 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 450, ts: DIA1 + 20 * 86_400 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 350.25, texto: "segunda oleada", ts: DIA1 + 30 * 86_400 }, db);
    anotar(c.id, { tipo: "cosecha", texto: "sin pesar", ts: DIA1 + 31 * 86_400 }, db);
    anotar(c.id, { tipo: "incidencia", texto: "Moho verde en una bolsa", ts: DIA1 + 5 * 86_400 }, db);

    const diario = listarAnotaciones(c.id, db);
    expect(diario.map((a) => a.tipo)).toEqual(["cosecha", "cosecha", "cosecha", "fase", "incidencia"]);
    expect(diario[1]).toMatchObject({ peso_g: 350.3, texto: "segunda oleada" });

    const t = cultivoConTotales(c.id, db)!;
    expect(t.cosechas).toBe(3);
    expect(t.cosechado_g).toBeCloseTo(800.3);
    expect(t.eficiencia_pct).toBeCloseTo(40.015);
    expect(t.estacion_nombre).toBe("caja1");

    // Sin peso de sustrato no hay eficiencia; sin cosechas, 0 g.
    const d = crearCultivo(caja2, { nombre: "D", inicio: DIA1 }, db);
    expect(cultivoConTotales(d.id, db)).toMatchObject({ cosechas: 0, cosechado_g: 0, eficiencia_pct: null });
    expect(eficiencia(500, null)).toBeNull();
    expect(eficiencia(500, 1000)).toBe(50);
  });

  it("valida las anotaciones", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(() => anotar(c.id, { tipo: "nota", texto: "  " }, db)).toThrow(/Escribe/);
    expect(() => anotar(c.id, { tipo: "fase", texto: "" }, db)).toThrow();
    expect(() => anotar(c.id, { tipo: "nota", texto: "x", peso_g: 10 }, db)).toThrow(/solo .* cosechas/);
    expect(() => anotar(c.id, { tipo: "cosecha", peso_g: -5 }, db)).toThrow(/mayor que 0/);
    expect(() => anotar(c.id, { tipo: "otra" as never, texto: "x" }, db)).toThrow(/Tipo/);
    expect(() => anotar(999, { tipo: "nota", texto: "x" }, db)).toThrow(/no existe/);
    const a = anotar(c.id, { tipo: "nota", texto: "riego" }, db);
    expect(Math.abs(a.ts - Date.now() / 1000)).toBeLessThan(5);
    expect(eliminarAnotacion(a.id, db)).toBe(c.id);
    expect(eliminarAnotacion(a.id, db)).toBeNull();
    expect(listarAnotaciones(c.id, db)).toEqual([]);
  });

  it("lista los en curso primero y filtra por estación", () => {
    const viejo = crearCultivo(caja1, { nombre: "viejo", inicio: DIA1 - 60 * 86_400 }, db);
    cerrarCultivo(viejo.id, DIA1 - 10 * 86_400, db);
    crearCultivo(caja1, { nombre: "actual", inicio: DIA1 }, db);
    crearCultivo(caja2, { nombre: "otro", inicio: DIA1 - 86_400 }, db);
    expect(listarCultivos({}, db).map((c) => c.nombre)).toEqual(["actual", "otro", "viejo"]);
    expect(listarCultivos({ estacionId: caja1 }, db).map((c) => c.nombre)).toEqual(["actual", "viejo"]);
  });

  it("se borran con la estación, con su diario", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    anotar(c.id, { tipo: "nota", texto: "x", ts: DIA1 }, db);
    expect(contarCultivos(caja1, db)).toBe(1);
    eliminarEstacion(caja1, db);
    expect(contarCultivos(caja1, db)).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM anotaciones").get()).toEqual({ n: 0 });
  });
});

describe("fechas y números de los formularios", () => {
  it("lee fechas en la zona configurada", () => {
    expect(leerFecha("2026-12-01", ZONA)).toBe(DIA1);
    expect(leerFecha("2026-13-01", ZONA)).toBeNaN();
    expect(leerFecha("", ZONA)).toBeNaN();
    expect(leerFechaHora("2026-12-01T14:30", ZONA)).toBe(DIA1 + 14.5 * 3600);
    expect(fechaHoraFormulario(DIA1 + 14.5 * 3600, ZONA)).toBe("2026-12-01T14:30");
    expect(leerFechaHora("ayer", ZONA)).toBeNaN();
  });

  it("cuenta los días de calendario en la zona", () => {
    expect(diasTranscurridos(DIA1, DIA1 + 3600, ZONA)).toBe(0);
    expect(diasTranscurridos(DIA1, DIA1 + 86_400 * 12 + 3600 * 23, ZONA)).toBe(12);
    // A las 23:30 del día 1 en Madrid ya es día 2 en UTC, pero sigue siendo el día 0.
    expect(diasTranscurridos(DIA1, DIA1 + 23.5 * 3600, ZONA)).toBe(0);
  });

  it("lee gramos con coma o punto", () => {
    expect(leerGramos("")).toBeNull();
    expect(leerGramos("1500")).toBe(1500);
    expect(leerGramos("12,5")).toBe(12.5);
    expect(leerGramos("doce")).toBeNaN();
  });
});

describe("migración de cultivos", () => {
  it("se aplica sola sobre una base existente con datos y no los toca", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 8));
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    vieja.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct) VALUES (1, 1000, 90)").run();

    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 8).map((m) => m.id));
    expect(vieja.prepare("SELECT humedad_pct FROM lecturas").get()).toEqual({ humedad_pct: 90 });
    const c = crearCultivo(1, { nombre: "A", inicio: 1000 }, vieja);
    anotar(c.id, { tipo: "cosecha", peso_g: 100, ts: 2000 }, vieja);
    expect(cultivoConTotales(c.id, vieja)?.cosechado_g).toBe(100);
    expect(aplicarMigraciones(vieja)).toEqual([]);
    vieja.close();
  });
});

describe("marcas de fase y cosecha en las gráficas", () => {
  it("solo salen las fases y cosechas de la estación dentro del rango", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: DIA1 + 100 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 1250, ts: DIA1 + 200 }, db);
    anotar(c.id, { tipo: "nota", texto: "no sale", ts: DIA1 + 150 }, db);
    anotar(c.id, { tipo: "fase", texto: "fuera", ts: DIA1 + 10_000 }, db);
    const otro = crearCultivo(caja2, { nombre: "B", inicio: DIA1 }, db);
    anotar(otro.id, { tipo: "fase", texto: "de otra estación", ts: DIA1 + 120 }, db);

    expect(marcasCultivo(caja1, DIA1, DIA1 + 1000, db)).toEqual([
      { t: DIA1 + 100, tipo: "fase", etiqueta: "Fase: Fructificación" },
      { t: DIA1 + 200, tipo: "cosecha", etiqueta: "Cosecha: 1,25 kg" },
    ]);
  });

  it("posiciona cada marca en proporción al rango y descarta las de fuera", () => {
    const marcas = [{ t: 150 }, { t: 100 }, { t: 200 }, { t: 99 }, { t: 201 }];
    expect(posicionarMarcas(marcas, 100, 200, 52, 656)).toEqual([
      { t: 100, x: 52 },
      { t: 150, x: 380 },
      { t: 200, x: 708 },
    ]);
    expect(posicionarMarcas(marcas, 200, 200, 0, 100)).toEqual([]);
  });

  it("la gráfica dibuja una línea vertical por marca del rango y las lista en texto", () => {
    const hasta = DIA1 + 86_400;
    const html = renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Humedad relativa",
        unidad: "%",
        decimales: 1,
        minimoRango: 10,
        campo: "humedad_pct",
        consigna: { tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" },
        tono: "hr",
        puntos: [],
        desde_s: DIA1,
        hasta_s: hasta,
        cubo_s: 60,
        zona: ZONA,
        marcas: [
          { t: DIA1 + 43_200, tipo: "fase", etiqueta: "Fase: Fructificación" },
          { t: DIA1 - 10, tipo: "cosecha", etiqueta: "Cosecha: fuera de rango" },
        ],
      }),
    );
    // Mitad del rango: x = 52 + 656 / 2 = 380.
    expect(html).toMatch(/<g class="marca-cultivo marca-fase"[^>]*><title>Fase: Fructificación, 1 dic, 12:00<\/title><line x1="380.0" x2="380.0"/);
    expect(html).not.toContain("fuera de rango");
    expect(html).toContain("Diario: Fase: Fructificación, 1 dic, 12:00");
  });
});

describe("secciones de un cultivo por modo", () => {
  const ids = (secciones: readonly { id: string }[]) => secciones.map((s) => s.id);

  it("día a día: resumen, anotar, cambios de fase y diario; en profundidad, todas y en el mismo orden", () => {
    expect(ids(seccionesCultivo("diario"))).toEqual(["resumen", "estado", "anotar", "tareas", "caja", "galeria", "diario", "programadas", "vida", "micelio", "rendimiento"]);
    expect(ids(seccionesCultivo("profundo"))).toEqual(ids(SECCIONES_CULTIVO));
    const profundo = ids(seccionesCultivo("profundo"));
    expect(profundo.filter((id) => ids(seccionesCultivo("diario")).includes(id))).toEqual(ids(seccionesCultivo("diario")));
    expect(ids(seccionesCultivo("profundo", { cerrar: false, programadas: false }))).not.toContain("cerrar");
  });

  it("el pie nombra lo de profundidad y no lo que este cultivo ya enseña entero", () => {
    expect(omitidoCultivo().map((o) => o.ancla)).toEqual(["caja", "diario", "programadas", "rendimiento", "clima", "cerrar", "editar", "borrar"]);
    expect(omitidoCultivo({ cerrar: false, rendimiento: false }, { diario: true }).map((o) => o.ancla)).toEqual([
      "caja",
      "programadas",
      "clima",
      "editar",
      "borrar",
    ]);
    // El pie de cada subpágina solo nombra lo suyo.
    expect(omitidoCultivo({}, {}, "ajustes").map((o) => o.ancla)).toEqual(["cerrar", "editar", "borrar"]);
    expect(omitidoCultivo({}, {}, "resumen").map((o) => o.ancla)).toEqual(["caja"]);
  });

  it("las subpáginas reparten todas las secciones; en día a día, Ajustes solo existe en profundidad", () => {
    expect(PAGINAS_CULTIVO.map((p) => p.id)).toEqual(["resumen", "diario", "fases", "rendimiento", "ajustes"]);
    for (const vista of ["diario", "profundo"] as const) {
      expect(PAGINAS_CULTIVO.flatMap((p) => ids(seccionesCultivo(vista, {}, p.id)))).toEqual(ids(seccionesCultivo(vista)));
    }
    expect(paginasCultivo("diario").map((p) => [p.id, p.soloProfundo])).toEqual([
      ["resumen", false],
      ["diario", false],
      ["fases", false],
      ["rendimiento", false],
      ["ajustes", true],
    ]);
    // Sin cosechas, a Rendimiento y clima le queda en día a día la línea de vida.
    expect(paginasCultivo("diario", { rendimiento: false }).find((p) => p.id === "rendimiento")?.secciones.map((x) => x.id)).toEqual(["vida", "micelio"]);
    expect(rutaPaginaCultivo(7, "resumen")).toBe("/cultivos/7");
    expect(rutaSeccionCultivo(7, "programadas")).toBe("/cultivos/7/fases");
    expect(rutaSeccionCultivo(7, "borrar")).toBe("/cultivos/7/ajustes");
  });

  it("el alta sale en día a día solo sin cultivos en curso, y su enlace fuerza el modo si hace falta", () => {
    expect(altaEnDiario(0)).toBe(true);
    expect(altaEnDiario(1)).toBe(false);
    expect(enlaceNuevoCultivo()).toBe("/cultivos?vista=profundo#nuevo");
    expect(enlaceNuevoCultivo(3)).toBe("/cultivos?estacion=3&vista=profundo#nuevo");
    expect(enlaceNuevoCultivo(3, true)).toBe("/cultivos?estacion=3#nuevo");
  });
});

describe("fase de un cultivo en curso", () => {
  it("la de su receta; si no, el último cambio de fase anotado; y si tampoco, «Inicio»", () => {
    const ahora = DIA1 + 10 * 86_400;
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(faseDelCultivo(c, ahora, ZONA, db)).toEqual({ nombre: "Inicio", dia: null, de: null });
    anotar(c.id, { tipo: "fase", texto: "Fructificación.", ts: DIA1 + 7 * 86_400 }, db);
    // Una anotada en el futuro no cuenta todavía.
    anotar(c.id, { tipo: "fase", texto: "Reposo", ts: ahora + 86_400 }, db);
    expect(faseDelCultivo(c, ahora, ZONA, db)).toEqual({ nombre: "Fructificación", dia: 4, de: null });
    programar(c.id, { perfil: "predefinido:girgola", cuando: ahora - 86_400, fase: { nombre: "Incubación", dias: 5 } }, ahora - 90_000, db);
    expect(faseDelCultivo(c, ahora, ZONA, db)).toMatchObject({ nombre: "Incubación", de: 5 });
  });

  it("recorta una fase anotada con un texto largo", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    anotar(c.id, { tipo: "fase", texto: "x".repeat(200), ts: DIA1 }, db);
    const { nombre } = faseDelCultivo(c, DIA1 + 3600, ZONA, db);
    expect(nombre).toHaveLength(60);
    expect(nombre.endsWith("…")).toBe(true);
  });
});

describe("páginas de cultivos en los dos modos", () => {
  type Busqueda = Record<string, string | string[] | undefined>;

  /** Un cultivo: una de sus subpáginas o, sin decir cuál, todas una detrás de otra. */
  async function paginaCultivo(id: number, busqueda: Busqueda = {}, pagina?: PaginaCultivo): Promise<string> {
    const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
    let html = "";
    for (const p of PAGINAS_CULTIVO) {
      if (pagina !== undefined && p.id !== pagina) continue;
      const nodo = (await DetalleCultivo({
        params: Promise.resolve({ id: String(id) }),
        searchParams: Promise.resolve(busqueda),
        pagina: p.id,
      })) as ReactNode;
      html += renderToStaticMarkup(createElement("div", null, nodo));
    }
    return html;
  }

  async function listaCultivos(busqueda: Busqueda = {}): Promise<string> {
    const { default: Lista } = await import("@/app/cultivos/page");
    const nodo = (await Lista({ searchParams: Promise.resolve(busqueda) })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  const secciones = (html: string) => [...html.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const anotacionesPintadas = (html: string) =>
    (/<section id="diario">([\s\S]*?)<\/section>/.exec(html)?.[1].match(/<li class="evento anotacion-/g) ?? []).length;

  /** Un cultivo en curso con 15 anotaciones, un cambio de fase ya aplicado y otro pendiente. */
  function sembrar() {
    const ahora = Math.floor(Date.now() / 1000);
    const c = crearCultivo(caja1, { nombre: "Gírgola de prueba", inicio: ahora - 5 * 86_400 }, db);
    for (let i = 0; i < 15; i++) anotar(c.id, { tipo: "nota", texto: `nota ${i}`, ts: ahora - 3600 - i * 60 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 60 }, db);
    const aplicada = programar(c.id, { perfil: "predefinido:girgola", cuando: ahora + 3600 }, ahora, db);
    db.prepare("UPDATE programaciones SET estado = 'aplicada', cuando = ? WHERE id = ?").run(ahora - 86_400, aplicada.id);
    programar(c.id, { perfil: "predefinido:shiitake", cuando: ahora + 86_400 }, ahora, db);
    return c;
  }

  it("la actividad del micelio: su serie en Rendimiento y clima, con sus fases y cosechas, y la tendencia en «Cómo va»", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const c = crearCultivo(caja1, { nombre: "Con micelio", inicio: ahora - 12 * 86_400 }, db);
    crearCultivo(caja1, { nombre: "Vecino", inicio: ahora - 2 * 86_400 }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: ahora - 6 * 86_400 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 250, texto: "primera", ts: ahora - 2 * 86_400 }, db);
    // Una hora de cada tres con tramos: subiendo los últimos días.
    const guardar = db.prepare("INSERT INTO micelio_hora (estacion_id, hora, pendiente_ppm_min, tramos, descartados) VALUES (?, ?, ?, 3, 0)");
    for (let h = Math.floor((ahora - 12 * 86_400) / 3600) * 3600; h < ahora - 3600; h += 3 * 3600) {
      guardar.run(caja1, h, h > ahora - 3 * 86_400 ? 5 : 2);
    }

    const rendimiento = await paginaCultivo(c.id, {}, "rendimiento");
    const seccion = /<section id="micelio"[^>]*>([\s\S]*?)<\/section>/.exec(rendimiento)?.[1] ?? "";
    expect(seccion).toMatch(/<h2>Actividad del micelio<span class="termino-ayuda" data-ayuda-termino="actividad-micelio">/);
    expect(seccion).toContain("data-explicacion-micelio");
    expect(seccion).toContain("<figure");
    expect(seccion).toContain("Fructificación");
    expect(seccion).toContain("250 g");
    // Comparte la caja con «Vecino»: el CO₂ es de los dos.
    expect(seccion).toContain("data-micelio-compartida");
    expect(seccion).toContain("«Vecino»");

    const resumen = await paginaCultivo(c.id, {}, "resumen");
    const comoVa = /<section id="estado"[^>]*>([\s\S]*?)<\/section>/.exec(resumen)?.[1] ?? "";
    expect(comoVa).toMatch(/<h3>Actividad del micelio<span class="termino-ayuda" data-ayuda-termino="actividad-micelio">/);
    expect(comoVa).toContain('data-micelio-tendencia="aumento"');
    expect(comoVa).toContain("Actividad en aumento");
    expect(comoVa).toContain("es la actividad de la caja entera");
    expect(comoVa).toContain(`href="/cultivos/${c.id}/rendimiento#micelio"`);
  });

  it("el resumen lleva «Cómo va»: su fase con el avance, lo último anotado y el estado de su caja; y Fases, su receta como flujo", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const { cultivo: c } = crearCultivoConReceta(caja1, { nombre: "Con receta", inicio: ahora - 3 * 86_400 }, "predefinida:girgola", ZONA, ahora, db);
    anotar(c.id, { tipo: "nota", texto: "primordios a la vista", ts: ahora - 3600 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 80, texto: "primera", ts: ahora - 600 }, db);

    const resumen = await paginaCultivo(c.id, {}, "resumen");
    const comoVa = /<section id="estado"[^>]*>([\s\S]*?)<\/section>/.exec(resumen)?.[1] ?? "";
    expect(comoVa).toContain("<h2>Cómo va</h2>");
    // Su fase, con el avance (día 4 de 14).
    expect(comoVa).toMatch(/data-fase="Incubación"[\s\S]*<strong>Incubación<\/strong>, día 4 de 14/);
    expect(comoVa).toMatch(/<progress[^>]*value="29"/);
    expect(comoVa).toContain("Siguiente: <strong>Fructificación</strong>");
    // Lo último anotado, lo más nuevo primero, con el peso de la cosecha.
    const ultimas = /<ul class="ultimas-anotaciones"[^>]*>([\s\S]*?)<\/ul>/.exec(comoVa)?.[1] ?? "";
    expect((ultimas.match(/<li>/g) ?? []).length).toBe(2);
    expect(ultimas.indexOf("80 g")).toBeGreaterThan(-1);
    expect(ultimas.indexOf("80 g")).toBeLessThan(ultimas.indexOf("primordios a la vista"));
    // El bloque de su caja (aquí no hay sondeo: sin datos de ahora) y el del último día.
    expect(comoVa).toContain('data-bloque="caja"');
    expect(comoVa).toContain(`href="/estaciones/${caja1}"`);
    expect(comoVa).toContain("Últimas 24 horas");

    // En Fases, la receta como flujo, con su paso resaltado, el cultivo arrastrable y el desplegable.
    const fases = await paginaCultivo(c.id, {}, "fases");
    const flujo = /<ol class="flujo"[^>]*>([\s\S]*?)<\/ol>/.exec(fases)?.[1] ?? "";
    expect([...flujo.matchAll(/<li class="nodo-flujo" data-fase="([^"]+)"([^>]*)>/g)].map((m) => [m[1], m[2].includes('aria-current="step"')])).toEqual([
      ["Incubación", true],
      ["Fructificación", false],
    ]);
    expect(flujo).toContain(`data-cultivo-fase-id="${c.id}"`);
    expect(fases).toContain('data-formulario="cambio-fase"');
    expect(fases).toMatch(/<option value="0" disabled="">1\. Incubación \(en la que está\)<\/option>/);
    // Uno sin receta no tiene flujo: se le dice dónde dársela.
    const suelto = crearCultivo(caja2, { nombre: "Suelto", inicio: ahora - 86_400 }, db);
    const sinFlujo = await paginaCultivo(suelto.id, {}, "fases");
    expect(sinFlujo).toContain("data-sin-flujo");
    expect(sinFlujo).not.toContain('class="flujo"');
    // Cerrado, «Cómo va» remite al rendimiento y al clima.
    cerrarCultivo(c.id, ahora, db);
    expect(await paginaCultivo(c.id, {}, "resumen")).toContain("Cultivo cerrado.");
  });

  it("la sección Caja dice con quién comparte la caja y quién manda; en profundidad ofrece mandar y trasladar", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const a = crearCultivo(caja1, { nombre: "Bloque A", inicio: ahora - 5 * 86_400 }, db);
    const b = crearCultivo(caja1, { nombre: "Bloque B", inicio: ahora - 4 * 86_400 }, db);
    const caja = (html: string) => /<section id="caja"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";

    const delQueManda = caja(await paginaCultivo(a.id));
    expect(delQueManda).toContain(`href="/cultivos/${b.id}"`);
    expect(delQueManda).toContain('data-manda="si"');
    expect(delQueManda).not.toContain('data-formulario="traslado"');

    const delOtro = caja(await paginaCultivo(b.id, { vista: "profundo" }));
    expect(delOtro).toContain('data-manda="no"');
    expect(delOtro).toContain("En las consignas manda «Bloque A»");
    expect(delOtro).toContain('data-formulario="mandar"');
    expect(delOtro).toContain('data-formulario="traslado"');
    // caja2 tiene plazas libres: se puede elegir como destino.
    expect(delOtro).toMatch(/<option value="\d+">caja2<\/option>/);
    // El que manda no tiene el botón de mandar.
    expect(caja(await paginaCultivo(a.id, { vista: "profundo" }))).not.toContain('data-formulario="mandar"');

    // Trasladado: lista las cajas por las que ha pasado, también ya cerrado.
    moverCultivo(b.id, caja2, ahora - 86_400, db);
    const trasladado = caja(await paginaCultivo(b.id));
    expect(trasladado).toContain("sin compartirla");
    expect((/<ol class="estancias"[^>]*>([\s\S]*?)<\/ol>/.exec(trasladado)?.[1].match(/<li>/g) ?? []).length).toBe(2);
    cerrarCultivo(b.id, ahora, db);
    const cerrado = await paginaCultivo(b.id, { vista: "profundo" });
    expect(caja(cerrado)).toContain("data-estancias");
    expect(caja(cerrado)).not.toContain('data-formulario="traslado"');
    // Uno cerrado que no se movió nunca no tiene la sección.
    cerrarCultivo(a.id, ahora, db);
    expect(secciones(await paginaCultivo(a.id, { vista: "profundo" }))).not.toContain("caja");
  });

  it("un cultivo sin cookie va en día a día: anotar, pendientes y las 10 últimas; ni clima, ni cerrar, ni editar", async () => {
    const c = sembrar();
    const html = await paginaCultivo(c.id);
    expect(secciones(html)).toEqual(["resumen", "estado", "anotar", "tareas", "caja", "galeria", "diario", "programadas", "vida", "micelio", "rendimiento"]);
    // Cada cosa en su subpágina, con sus pestañas.
    expect(secciones(await paginaCultivo(c.id, {}, "resumen"))).toEqual(["resumen", "estado", "anotar", "tareas", "caja"]);
    expect(secciones(await paginaCultivo(c.id, {}, "diario"))).toEqual(["galeria", "diario"]);
    expect(secciones(await paginaCultivo(c.id, {}, "fases"))).toEqual(["programadas"]);
    const ajustes = await paginaCultivo(c.id, {}, "ajustes");
    expect(secciones(ajustes)).toEqual([]);
    expect(ajustes).toContain("data-solo-profundo");
    const pestanas = [...(/<nav class="nav-lateral"[^>]*>([\s\S]*?)<\/nav>/.exec(ajustes)?.[1] ?? "").matchAll(/<li data-pagina="([^"]+)"><a([^>]*)>([^<]+)</g)];
    expect(pestanas.map((m) => [m[3], /href="([^"]+)"/.exec(m[2])?.[1]])).toEqual([
      ["Resumen", `/cultivos/${c.id}`],
      ["Diario", `/cultivos/${c.id}/diario`],
      ["Fases", `/cultivos/${c.id}/fases`],
      ["Rendimiento y clima", `/cultivos/${c.id}/rendimiento`],
      ["Ajustes", `/cultivos/${c.id}/ajustes?vista=profundo`],
    ]);
    expect(pestanas.filter((m) => m[2].includes('aria-current="page"')).map((m) => m[1])).toEqual(["ajustes"]);
    expect(ajustes).toMatch(/<li><a href="\/cultivos\/\d+">Gírgola de prueba<\/a><\/li><li><span aria-current="page">Ajustes<\/span>/);
    // Rendimiento en día a día: el total y la última oleada, sin la tabla ni el gráfico.
    expect(html).toMatch(/data-rendimiento-resumen="true">Cosechado: <strong>120 g<\/strong> en 1 cosecha · última oleada: <strong>la 1<\/strong>/);
    expect(html).not.toContain("data-tabla-oleadas");
    expect(html).not.toContain("data-barras-oleadas");
    expect(html).toContain(`href="/cultivos/${c.id}/rendimiento?vista=profundo#rendimiento"`);
    expect(html).toContain('data-oleada="1"');
    expect(html).toContain("<h1>Gírgola de prueba</h1>");
    expect(html).toContain("<dt>Día</dt>");
    expect(html).toContain("<dt>Cosechado</dt>");
    expect(html).toMatch(/<dt>Eficiencia biológica<span class="termino-ayuda" data-ayuda-termino="eficiencia-biologica">/);
    // El formulario de anotar, sin el id de su sección (un solo id="anotar").
    expect(html.match(/id="anotar"/g)).toHaveLength(1);
    expect(html).toContain('name="tipo"');
    // Solo el cambio de fase pendiente, sin el formulario de programar.
    expect(html).toContain("Cambios de fase pendientes");
    expect(html.match(/data-estado="/g)).toHaveLength(1);
    expect(html).toContain('data-estado="pendiente"');
    expect(html).not.toContain('name="perfil"');
    expect(anotacionesPintadas(html)).toBe(ANOTACIONES_EN_DIARIO);
    expect(html).toContain(`href="/cultivos/${c.id}/diario?vista=profundo#diario"`);
    expect(html).not.toContain("Clima del cultivo</h2>");
    expect(html).not.toContain("Cerrar el cultivo");
    expect(html).not.toContain("Editar los datos del cultivo");
    expect(html).not.toContain("data-indice");
    // El pie enlaza a lo que falta, en profundidad.
    expect(html).toMatch(/<p class="pie-profundidad"[^>]*>En profundidad hay además:/);
    expect(html).toContain(`href="/cultivos/${c.id}/rendimiento?vista=profundo#clima"`);
    expect(html).toContain(`href="/cultivos/${c.id}/ajustes?vista=profundo#cerrar"`);
  });

  it("con ?vista=profundo tiene todo: programaciones con su formulario, clima, diario entero, cerrar y editar", async () => {
    const c = sembrar();
    const html = await paginaCultivo(c.id, { vista: "profundo" });
    expect(secciones(html)).toEqual(SECCIONES_CULTIVO.map((s) => s.id));
    expect(html).toContain("Cambios de fase programados");
    expect(html.match(/data-estado="/g)).toHaveLength(2);
    expect(html).toContain('name="perfil"');
    expect(html).toContain("Clima del cultivo</h2>");
    expect(html).toContain("data-tabla-oleadas");
    expect(html).toMatch(/<figure class="barras-oleadas"[^>]*><figcaption id="barras-oleadas-\d+">Gramos por oleada\. Oleada 1: 120 g\.<\/figcaption><svg[^>]*role="img"/);
    expect(anotacionesPintadas(html)).toBe(16);
    expect(html).not.toContain("data-diario-recortado");
    expect(html).toContain("Cerrar el cultivo");
    expect(html).toContain("Editar los datos del cultivo");
    expect(html).toContain("Sí, borrar el cultivo");
    expect(html).not.toContain("pie-profundidad");
    // La URL manda sobre la preferencia: la franja ofrece volver al día a día.
    expect(html).toContain('data-vista-forzada="profundo"');
    // Con la cookie, lo mismo sin franja.
    compartida.cookies.set(COOKIE_VISTA, "profundo");
    const conCookie = await paginaCultivo(c.id);
    expect(secciones(conCookie)).toEqual(SECCIONES_CULTIVO.map((s) => s.id));
    expect(conCookie).not.toContain("data-vista-forzada");
  });

  it("un cultivo cerrado y con poco diario no anuncia en el pie lo que ya se ve", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const c = crearCultivo(caja1, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    anotar(c.id, { tipo: "nota", texto: "única", ts: ahora - 20 * 86_400 }, db);
    cerrarCultivo(c.id, ahora - 10 * 86_400, db);
    const html = await paginaCultivo(c.id);
    expect(secciones(html)).toEqual(["resumen", "estado", "anotar", "tareas", "galeria", "diario", "vida", "micelio"]);
    expect(html).toContain(`data-linea-de-vida="${c.id}"`);
    expect(html).not.toContain("?vista=profundo#diario");
    expect(html).not.toContain("?vista=profundo#cerrar");
    expect(html).toContain("?vista=profundo#clima");
    expect(secciones(await paginaCultivo(c.id, { vista: "profundo" }))).toEqual(["resumen", "estado", "anotar", "tareas", "galeria", "diario", "vida", "micelio", "clima", "editar", "borrar"]);
  });

  it("/cultivos sin cultivos en curso tiene el formulario de alta en los dos modos", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const viejo = crearCultivo(caja1, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    cerrarCultivo(viejo.id, ahora - 10 * 86_400, db);
    for (const busqueda of [{}, { vista: "profundo" }]) {
      const html = await listaCultivos(busqueda);
      expect(html, JSON.stringify(busqueda)).toContain('<section id="nuevo">');
      expect(html).toMatch(/<select[^>]*name="estacion"/);
      expect(html).not.toContain("data-empezar-cultivo");
    }
    // Los cerrados, solo en profundidad.
    expect(await listaCultivos()).not.toContain('data-cultivo="Viejo"');
    expect(await listaCultivos({ vista: "profundo" })).toContain('data-cultivo="Viejo"');
  });

  it("/cultivos con uno en curso: en día a día la tarjeta con su fase y un botón al alta en profundidad", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const c = crearCultivo(caja1, { nombre: "Gírgola", inicio: ahora - 3 * 86_400 }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: ahora - 86_400 }, db);
    const viejo = crearCultivo(caja2, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    cerrarCultivo(viejo.id, ahora - 10 * 86_400, db);

    const diario = await listaCultivos({ estacion: String(caja2) });
    expect(secciones(diario)).not.toContain("nuevo");
    expect(diario).toMatch(/<tr[^>]*data-cultivo="Gírgola"[\s\S]*?<span data-fase="true">Fase: <strong>Fructificación<\/strong>, día 2\.<\/span>/);
    expect(diario).toContain(`href="/cultivos?estacion=${caja2}&amp;vista=profundo#nuevo"`);
    expect(diario).not.toContain('data-cultivo="Viejo"');
    expect(diario).not.toContain('name="ids"');
    expect(diario).not.toContain("cultivos.csv");
    expect(diario).not.toContain("Cada cultivo es un lote");
    expect(diario).toContain("pie-profundidad");

    const profundo = await listaCultivos({ vista: "profundo" });
    expect(secciones(profundo)).toEqual(expect.arrayContaining(["nuevo", "cerrados", "comparar", "exportar"]));
    expect(profundo).toContain("data-fase");
    expect(profundo).toContain('data-cultivo="Viejo"');
    expect(profundo).toContain('name="ids"');
    expect(profundo).toContain("Cada cultivo es un lote");
    expect(profundo).not.toContain("data-empezar-cultivo");
  });
});
