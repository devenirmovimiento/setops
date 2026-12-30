// Cultivos y diario: altas, edición, cierre, anotaciones, totales, un solo cultivo en
// curso por estación, la migración sobre una base existente, las marcas de las gráficas y
// las páginas `/cultivos`, `/cultivos/todos` y `/cultivos/<id>` con sus subsecciones y sus paneles derechos.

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
  cultivosEnCursoBarra,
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
import { LARGO_NOMBRE_FASE } from "@/lib/nombre-fase";
import { elegirPortada, fotosDeCultivo, guardarFotos, validarFotos } from "@/lib/fotos";
import {
  SECCIONES_CULTIVO,
  enlaceAnotar,
  enlaceNuevoCultivo,
  nivelDePaginaCultivo,
  pestanasCultivo,
  seccionesCultivo,
  PAGINAS_CULTIVO,
  rutaPaginaCultivo,
  rutaSeccionCultivo,
  type PaginaCultivo,
} from "@/lib/secciones-cultivo";

// Las páginas leen la base compartida y alguna cookie: aquí, la base del test y un mapa.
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
// Las páginas usan la zona de la web (`SETOPS_TZ`): la misma que los datos de estos tests, o
// entre las 23:00 y las 24:00 UTC, con el proceso en UTC, el día de una fase sale distinto.
process.env.SETOPS_TZ = ZONA;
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
    anotar(c.id, { tipo: "cosecha", texto: "sin pesar", cantidad: 2, unidad: "bandejas", ts: DIA1 + 31 * 86_400 }, db);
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

  it("la barra lateral recibe los mismos cultivos en curso que daba listarCultivos, sin los totales", () => {
    const viejo = crearCultivo(caja1, { nombre: "viejo", inicio: DIA1 - 60 * 86_400 }, db);
    cerrarCultivo(viejo.id, DIA1 - 10 * 86_400, db);
    const actual = crearCultivo(caja1, { nombre: "actual", especie: "Pleurotus ostreatus", inicio: DIA1 }, db);
    anotar(actual.id, { tipo: "cosecha", peso_g: 200, texto: "", ts: DIA1 + 86_400 }, db);
    crearCultivo(caja2, { nombre: "otro", inicio: DIA1 - 86_400 }, db);
    crearCultivo(caja2, { nombre: "mismo día", inicio: DIA1 - 86_400 }, db);
    const antes = listarCultivos({}, db)
      .filter((c) => c.fin === null)
      .map((c) => ({ id: c.id, nombre: c.nombre, especie: c.especie }));
    expect(cultivosEnCursoBarra(db)).toEqual(antes);
    expect(antes.map((c) => c.nombre)).toEqual(["actual", "mismo día", "otro"]);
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
    expect(html).toMatch(/<g[^>]*data-marca="fase"[^>]*><title>Fase: Fructificación, 1 dic, 12:00<\/title><line [^>]*x1="380.0" x2="380.0"/);
    expect(html).not.toContain("fuera de rango");
    expect(html).toContain("Diario: Fase: Fructificación, 1 dic, 12:00");
  });
});

describe("secciones y subsecciones de un cultivo", () => {
  const ids = (secciones: readonly { id: string }[]) => secciones.map((s) => s.id);

  it("todas las secciones en su orden, sin «anotar»; las que este cultivo no tiene no salen", () => {
    expect(ids(seccionesCultivo())).toEqual([
      "resumen",
      "estado",
      "tareas",
      "estres",
      "ficha",
      "caja",
      "diario",
      "galeria",
      "timelapse",
      "programadas",
      "vida",
      "micelio",
      "rendimiento",
      "medidas",
      "clima",
      "traslado",
      "cerrar",
      "editar",
      "borrar",
    ]);
    expect(ids(seccionesCultivo())).toEqual(ids(SECCIONES_CULTIVO));
    // Anotar ya no es una sección: es el panel derecho.
    expect(ids(SECCIONES_CULTIVO)).not.toContain("anotar");
    const sin = ids(seccionesCultivo({ cerrar: false, programadas: false, traslado: false }));
    expect(sin).not.toContain("cerrar");
    expect(sin).not.toContain("programadas");
    expect(sin).not.toContain("traslado");
  });

  it("las subpáginas reparten todas las secciones; Resumen es la del día a día y las demás, la profundidad", () => {
    expect(PAGINAS_CULTIVO.map((p) => p.id)).toEqual(["resumen", "diario", "fotos", "fases", "rendimiento", "ajustes"]);
    expect(PAGINAS_CULTIVO.flatMap((p) => ids(seccionesCultivo({}, p.id)))).toEqual(ids(SECCIONES_CULTIVO));
    expect(Object.fromEntries(PAGINAS_CULTIVO.map((p) => [p.id, ids(seccionesCultivo({}, p.id))]))).toEqual({
      resumen: ["resumen", "estado", "tareas", "estres", "ficha", "caja"],
      diario: ["diario"],
      fotos: ["galeria", "timelapse"],
      fases: ["programadas"],
      rendimiento: ["vida", "micelio", "rendimiento", "medidas", "clima"],
      ajustes: ["traslado", "cerrar", "editar", "borrar"],
    });
    expect(PAGINAS_CULTIVO.map((p) => [p.id, nivelDePaginaCultivo(p.id)])).toEqual([
      ["resumen", "diario"],
      ["diario", "profundo"],
      ["fotos", "profundo"],
      ["fases", "profundo"],
      ["rendimiento", "profundo"],
      ["ajustes", "profundo"],
    ]);
    expect(rutaPaginaCultivo(7, "resumen")).toBe("/cultivos/7");
    expect(rutaSeccionCultivo(7, "programadas")).toBe("/cultivos/7/fases");
    expect(rutaSeccionCultivo(7, "traslado")).toBe("/cultivos/7/ajustes");
    expect(rutaSeccionCultivo(7, "borrar")).toBe("/cultivos/7/ajustes");
  });

  it("las pestañas enlazan cada subpágina, sin las que se quedarían vacías", () => {
    expect(pestanasCultivo(7).map((p) => [p.titulo, p.href])).toEqual([
      ["Resumen", "/cultivos/7"],
      ["Diario", "/cultivos/7/diario"],
      ["Fotos", "/cultivos/7/fotos"],
      ["Fases", "/cultivos/7/fases"],
      ["Rendimiento y clima", "/cultivos/7/rendimiento"],
      ["Ajustes", "/cultivos/7/ajustes"],
    ]);
    // Cerrado y sin cambios de fase, no hay nada en Fases.
    expect(pestanasCultivo(7, { programadas: false, cerrar: false, traslado: false }).map((p) => p.id)).toEqual([
      "resumen",
      "diario",
      "fotos",
      "rendimiento",
      "ajustes",
    ]);
  });

  it("anotar abre el panel derecho del cultivo, y empezar uno, el de /cultivos, con la caja y el origen si se dan", () => {
    expect(enlaceAnotar(7)).toBe("/cultivos/7?panel=anotar");
    expect(enlaceAnotar(7, "cosecha")).toBe("/cultivos/7?panel=anotar&anotar=cosecha");
    expect(enlaceNuevoCultivo()).toBe("/cultivos?panel=nuevo");
    expect(enlaceNuevoCultivo(3)).toBe("/cultivos?panel=nuevo&estacion=3");
    expect(enlaceNuevoCultivo(3, 5)).toBe("/cultivos?panel=nuevo&estacion=3&origen=5");
    expect(enlaceNuevoCultivo(undefined, 5)).toBe("/cultivos?panel=nuevo&origen=5");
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
    expect(nombre).toHaveLength(LARGO_NOMBRE_FASE);
    expect(nombre.endsWith("…")).toBe(true);
  });

  it("de una fase anotada por el planificador, solo el nombre, sin el perfil ni por qué no cambió las consignas", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    anotar(
      c.id,
      { tipo: "fase", texto: "Fructificación: Fructificación de gírgola (programado, sin cambiar las consignas: en la caja manda «B»)", ts: DIA1 },
      db,
    );
    expect(faseDelCultivo(c, DIA1 + 3600, ZONA, db).nombre).toBe("Fructificación");
  });
});

describe("páginas de un cultivo, de /cultivos y de /cultivos/todos", () => {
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

  async function todosLosCultivos(busqueda: Busqueda = {}): Promise<string> {
    const { default: Todos } = await import("@/app/cultivos/todos/page");
    const nodo = (await Todos({ searchParams: Promise.resolve(busqueda) })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  const secciones = (html: string) => [...html.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const anotacionesPintadas = (html: string) =>
    (/<section id="diario">([\s\S]*?)<\/section>/.exec(html)?.[1].match(/<li[^>]*\sid="anotacion-\d+"/g) ?? []).length;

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
    expect(seccion).toMatch(/<h2>Actividad del micelio<span[^>]*data-ayuda-termino="actividad-micelio">/);
    expect(seccion).toContain("data-explicacion-micelio");
    expect(seccion).toContain("<figure");
    expect(seccion).toContain("Fructificación");
    expect(seccion).toContain("250 g");
    // Comparte la caja con «Vecino»: el CO₂ es de los dos.
    expect(seccion).toContain("data-micelio-compartida");
    expect(seccion).toContain("«Vecino»");

    const resumen = await paginaCultivo(c.id, {}, "resumen");
    const comoVa = /<section id="estado"[^>]*>([\s\S]*?)<\/section>/.exec(resumen)?.[1] ?? "";
    expect(comoVa).toMatch(/<h3>Actividad del micelio<span[^>]*data-ayuda-termino="actividad-micelio">/);
    expect(comoVa).toContain('data-micelio-tendencia="aumento"');
    expect(comoVa).toContain("Actividad en aumento");
    expect(comoVa).toContain("es la actividad de la caja entera");
    expect(comoVa).toContain(`href="/cultivos/${c.id}/rendimiento#micelio"`);
  });

  it("la cabecera del resumen enseña la especie, la fase con su avance, lo siguiente y la foto de portada", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const { cultivo: c } = crearCultivoConReceta(
      caja1,
      { nombre: "Con foco", especie: "Pleurotus ostreatus", inicio: ahora - 3 * 86_400 },
      "predefinida:girgola",
      ZONA,
      ahora,
      db,
    );
    const PNG = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC"),
      (ch) => ch.charCodeAt(0),
    );
    const vieja = anotar(c.id, { tipo: "nota", texto: "primera foto", ts: ahora - 7200 }, db);
    guardarFotos(vieja.id, validarFotos([{ nombre: "a.png", bytes: PNG }]), db);
    const nueva = anotar(c.id, { tipo: "nota", texto: "primordios", ts: ahora - 3600 }, db);
    guardarFotos(nueva.id, validarFotos([{ nombre: "b.png", bytes: PNG }]), db);
    anotar(c.id, { tipo: "nota", texto: "sin foto", ts: ahora - 600 }, db);
    const ultima = fotosDeCultivo(c.id, db).get(nueva.id)![0].id;

    const resumen = await paginaCultivo(c.id, {}, "resumen");
    const foco = /<div [^>]*data-foco-cultivo="true">([\s\S]*?)<\/figure>/.exec(resumen)?.[1] ?? "";
    expect(foco).toContain("Pleurotus ostreatus");
    expect(foco).toContain('data-ilustracion="girgola"');
    // La fase con su anillo de avance (día 4 de 14).
    expect(foco).toMatch(/data-fase="Incubación"[\s\S]*data-progreso-fase="29"[\s\S]*<strong>Incubación<\/strong><span> · día 4 de 14<\/span>/);
    expect(foco).toMatch(/Lo siguiente<\/span>Pasa a <strong>Fructificación<\/strong> el/);
    // Sin portada elegida, la última foto: la de la anotación más reciente que lleva alguna,
    // y lleva a las fotos del cultivo.
    expect(foco).toContain(`src="/cultivos/fotos/${ultima}?tam=miniatura"`);
    expect(foco).toContain(`href="/cultivos/${c.id}/fotos#galeria"`);
    expect(foco).toContain('data-foco-portada="reciente">Última foto');
    // Con la vieja elegida como portada, sale esa.
    const primera = fotosDeCultivo(c.id, db).get(vieja.id)![0].id;
    elegirPortada(c.id, primera, db);
    const conPortada = await paginaCultivo(c.id, {}, "resumen");
    expect(conPortada).toContain(`src="/cultivos/fotos/${primera}?tam=miniatura"`);
    expect(conPortada).toContain('data-foco-portada="elegida">Portada');

    // Sin fotos, el enlace para anotar una.
    const { cultivo: sinFotos } = crearCultivoConReceta(caja2, { nombre: "Sin fotos", inicio: ahora - 86_400 }, "predefinida:girgola", ZONA, ahora, db);
    expect(await paginaCultivo(sinFotos.id, {}, "resumen")).toMatch(/data-foco-foto="ninguna">Sin fotos todavía\. <a [^>]*href="\/cultivos\/\d+\?panel=anotar"/);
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
    expect(comoVa).toMatch(/role="progressbar" aria-label="Avance de la fase"[^>]*aria-valuenow="29"/);
    expect(comoVa).toContain("Siguiente: <strong>Fructificación</strong>");
    // Lo último anotado, lo más nuevo primero, con el peso de la cosecha.
    const ultimas = /<ul[^>]*data-ultimas-anotaciones[^>]*>([\s\S]*?)<\/ul>/.exec(comoVa)?.[1] ?? "";
    expect((ultimas.match(/<li>/g) ?? []).length).toBe(2);
    expect(ultimas.indexOf("80 g")).toBeGreaterThan(-1);
    expect(ultimas.indexOf("80 g")).toBeLessThan(ultimas.indexOf("primordios a la vista"));
    // El bloque de su caja (aquí no hay sondeo: sin datos de ahora) y el del último día.
    expect(comoVa).toContain('data-bloque="caja"');
    expect(comoVa).toContain(`href="/estaciones/${caja1}"`);
    expect(comoVa).toContain("Últimas 24 horas");

    // En Fases, la receta como flujo, con su paso resaltado, el cultivo arrastrable y el desplegable.
    const fases = await paginaCultivo(c.id, {}, "fases");
    const flujo = /<ol[^>]*aria-label="Fases de la receta[^"]*"[^>]*>([\s\S]*?)<\/ol>/.exec(fases)?.[1] ?? "";
    expect([...flujo.matchAll(/<li[^>]*?\sdata-fase="([^"]+)"([^>]*)>/g)].map((m) => [m[1], m[2].includes('aria-current="step"')])).toEqual([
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
    expect(sinFlujo).not.toContain('aria-label="Fases de la receta');
    // Cerrado, «Cómo va» remite al rendimiento y al clima.
    cerrarCultivo(c.id, ahora, db);
    expect(await paginaCultivo(c.id, {}, "resumen")).toContain("Cultivo cerrado.");
  });

  it("la sección Caja del resumen dice con quién comparte la caja y quién manda; mandar y trasladar, en Ajustes", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const a = crearCultivo(caja1, { nombre: "Bloque A", inicio: ahora - 5 * 86_400 }, db);
    const b = crearCultivo(caja1, { nombre: "Bloque B", inicio: ahora - 4 * 86_400 }, db);
    const caja = (html: string) => /<section id="caja"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    const traslado = (html: string) => /<section id="traslado"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";

    const delQueManda = caja(await paginaCultivo(a.id, {}, "resumen"));
    expect(delQueManda).toContain(`href="/cultivos/${b.id}"`);
    expect(delQueManda).toContain('data-manda="si"');
    expect(delQueManda).not.toContain('data-formulario="traslado"');
    expect(delQueManda).not.toContain('data-formulario="mandar"');
    // Remite a Ajustes para mandar o trasladar.
    expect(delQueManda).toContain(`href="/cultivos/${a.id}/ajustes#traslado"`);

    const delOtro = caja(await paginaCultivo(b.id, {}, "resumen"));
    expect(delOtro).toContain('data-manda="no"');
    expect(delOtro).toContain("En las consignas manda «Bloque A»");

    // En Ajustes, «Caja y traslado»: mandar (si no manda ya) y trasladar.
    const ajustesOtro = traslado(await paginaCultivo(b.id, {}, "ajustes"));
    expect(ajustesOtro).toContain("<h2>Caja y traslado</h2>");
    expect(ajustesOtro).toContain('data-formulario="mandar"');
    expect(ajustesOtro).toContain('data-formulario="traslado"');
    // caja2 tiene plazas libres: se puede elegir como destino.
    expect(ajustesOtro).toMatch(/<option value="\d+">caja2<\/option>/);
    // El que manda no tiene el botón de mandar, pero sí el traslado.
    const ajustesDelQueManda = traslado(await paginaCultivo(a.id, {}, "ajustes"));
    expect(ajustesDelQueManda).not.toContain('data-formulario="mandar"');
    expect(ajustesDelQueManda).toContain('data-formulario="traslado"');

    // Trasladado: lista las cajas por las que ha pasado, también ya cerrado.
    moverCultivo(b.id, caja2, ahora - 86_400, db);
    const trasladado = caja(await paginaCultivo(b.id, {}, "resumen"));
    expect(trasladado).toContain("sin compartirla");
    expect((/<ol[^>]*data-estancias[^>]*>([\s\S]*?)<\/ol>/.exec(trasladado)?.[1].match(/<li>/g) ?? []).length).toBe(2);
    cerrarCultivo(b.id, ahora, db);
    const cerrado = await paginaCultivo(b.id);
    expect(caja(cerrado)).toContain("data-estancias");
    expect(caja(cerrado)).not.toContain("#traslado");
    // Cerrado ya no se traslada: Ajustes no tiene la sección.
    expect(secciones(cerrado)).not.toContain("traslado");
    expect(cerrado).not.toContain('data-formulario="traslado"');
    // Uno cerrado que no se movió nunca no tiene la sección Caja.
    cerrarCultivo(a.id, ahora, db);
    expect(secciones(await paginaCultivo(a.id))).not.toContain("caja");
  });

  it("la ficha: sin gastos ni notas solo lleva el linaje; con notas, su plegable «Notas», que sigue en el HTML", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const sin = crearCultivo(caja1, { nombre: "Sin notas", inicio: ahora - 86_400 }, db);
    const htmlSin = await paginaCultivo(sin.id, {}, "resumen");
    expect([...htmlSin.matchAll(/data-plegable="(\w+)"/g)].map((m) => m[1])).toEqual(["linaje"]);
    expect(htmlSin).toContain('data-resumen-plegable="true">sin origen apuntado<');
    const con = crearCultivo(caja1, { nombre: "Con notas", inicio: ahora - 86_400, notas: "Bolsa de prueba" }, db);
    const html = await paginaCultivo(con.id, {}, "resumen");
    expect([...html.matchAll(/data-plegable="(\w+)"/g)].map((m) => m[1])).toEqual(["coste", "linaje"]);
    expect(html).toMatch(/<summary><h3[^>]*>Notas<\/h3><\/summary><div id="coste"[^>]*><h3>Notas<\/h3><p[^>]*>Bolsa de prueba<\/p>/);
    // Las notas ya no van en el resumen, sino detrás de «Tareas».
    expect(html.indexOf("Bolsa de prueba")).toBeGreaterThan(html.indexOf('id="tareas"'));
  });

  it("Resumen, el día a día: sus datos, cómo va, sus tareas y su caja; el botón «Anotar» y las pestañas en la cabecera", async () => {
    const c = sembrar();
    const html = await paginaCultivo(c.id, {}, "resumen");
    expect(secciones(html)).toEqual(["resumen", "estado", "tareas", "ficha", "caja"]);
    expect(html).toMatch(/<header[^>]*data-cabecera-seccion[\s\S]*?<h1>Gírgola de prueba<\/h1>/);
    expect(html).toMatch(/<dt[^>]*>Día<\/dt>/);
    expect(html).toMatch(/<dt[^>]*>Cosechado<\/dt>/);
    expect(html).toMatch(/<dt[^>]*>Eficiencia biológica<span[^>]*data-ayuda-termino="eficiencia-biologica">/);
    // «Anotar» abre el panel derecho; el formulario no se pinta hasta abrirlo.
    expect(html).toMatch(new RegExp(`<a[^>]*data-abre-panel="anotar"[^>]* href="/cultivos/${c.id}\\?panel=anotar">Anotar</a>`));
    expect(html).not.toContain("data-tipo-anotacion");
    expect(html).not.toMatch(/<aside[^>]*data-panel=/);
    // Ni el diario, ni los cambios de fase, ni el rendimiento, ni el clima, ni los ajustes.
    expect(html).not.toContain('id="anotacion-');
    expect(html).not.toContain('name="perfil"');
    expect(html).not.toContain("data-tabla-oleadas");
    expect(html).not.toContain("Clima del cultivo</h2>");
    expect(html).not.toContain("Cerrar el cultivo");
    expect(html).not.toContain("Editar los datos del cultivo");
    // Las pestañas: las seis subsecciones, con Resumen marcada.
    const pestanas = [...(/<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "").matchAll(/<li data-pestana="([^"]+)"><a([^>]*)>([^<]+)</g)];
    expect(pestanas.map((m) => [m[3], /href="([^"]+)"/.exec(m[2])?.[1]])).toEqual([
      ["Resumen", `/cultivos/${c.id}`],
      ["Diario", `/cultivos/${c.id}/diario`],
      ["Fotos", `/cultivos/${c.id}/fotos`],
      ["Fases", `/cultivos/${c.id}/fases`],
      ["Rendimiento y clima", `/cultivos/${c.id}/rendimiento`],
      ["Ajustes", `/cultivos/${c.id}/ajustes`],
    ]);
    expect(pestanas.filter((m) => m[2].includes('aria-current="page"')).map((m) => m[1])).toEqual(["resumen"]);
    // Ni rastro del modo «día a día / en profundidad».
    expect(html).not.toContain("vista=");
    expect(html).not.toContain("pie-profundidad");
    expect(html).not.toContain("data-vista-forzada");
  });

  it("las demás subsecciones llevan la profundidad: el diario entero, todos los cambios de fase, el rendimiento con el clima y los ajustes", async () => {
    const c = sembrar();
    const diario = await paginaCultivo(c.id, {}, "diario");
    expect(secciones(diario)).toEqual(["diario"]);
    expect(secciones(await paginaCultivo(c.id, {}, "fotos"))).toEqual(["galeria"]);
    // Todas las anotaciones, sin recortar.
    expect(anotacionesPintadas(diario)).toBe(16);
    expect(diario).not.toContain("data-diario-recortado");
    expect(diario).not.toContain("Ver todas las anotaciones");

    const fases = await paginaCultivo(c.id, {}, "fases");
    expect(secciones(fases)).toEqual(["programadas"]);
    expect(fases).toContain("Cambios de fase programados");
    // El aplicado y el pendiente, y el formulario para programar otro.
    expect(fases.match(/data-estado="/g)).toHaveLength(2);
    expect(fases).toContain('data-estado="aplicada"');
    expect(fases).toContain('data-estado="pendiente"');
    expect(fases).toContain('name="perfil"');

    const rendimiento = await paginaCultivo(c.id, {}, "rendimiento");
    expect(secciones(rendimiento)).toEqual(["vida", "micelio", "rendimiento", "clima"]);
    expect(rendimiento).toMatch(/data-rendimiento-resumen="true">Cosechado: <strong>120 g<\/strong> en 1 cosecha · última oleada: <strong>la 1<\/strong>/);
    expect(rendimiento).toContain("data-tabla-oleadas");
    expect(rendimiento).toMatch(/<figure[^>]*data-barras-oleadas[^>]*><figcaption id="barras-oleadas-\d+">Gramos por oleada\. <span data-resumen-lista="">Oleada 1: 120 g\.<\/span><\/figcaption><div[^>]* data-variante="ancha"><div[^>]*><svg[^>]*role="img"/);
    expect(rendimiento).toContain("Clima del cultivo</h2>");

    const ajustes = await paginaCultivo(c.id, {}, "ajustes");
    expect(secciones(ajustes)).toEqual(["traslado", "cerrar", "editar", "borrar"]);
    expect(ajustes).toContain("Cerrar el cultivo");
    expect(ajustes).toContain("Editar los datos del cultivo");
    expect(ajustes).toContain("Sí, borrar el cultivo");
    expect(ajustes).toMatch(/<li data-pestana="ajustes"><a aria-current="page" href="\/cultivos\/\d+\/ajustes">Ajustes<\/a>/);
    // Sin migas: dónde estás lo dicen la cabecera (el nombre del cultivo) y su pestaña marcada.
    expect(ajustes).not.toContain('aria-label="Migas de pan"');
    expect(ajustes).toMatch(/<h1>Gírgola de prueba<\/h1>/);

    for (const html of [diario, fases, rendimiento, ajustes]) {
      expect(html).not.toContain("vista=");
      expect(html).not.toContain("pie-profundidad");
      expect(html).not.toContain("data-solo-profundo");
    }
  });

  it("el formulario de anotar solo sale en el panel derecho (?panel=anotar), desde cualquier subsección, y en «Cosecha» con &anotar=cosecha", async () => {
    const c = sembrar();
    for (const p of PAGINAS_CULTIVO) {
      const cerrado = await paginaCultivo(c.id, {}, p.id);
      expect(cerrado, p.id).not.toContain("data-tipo-anotacion");
      // El botón de la cabecera abre el panel sin salir de la subsección.
      expect(cerrado, p.id).toMatch(new RegExp(`data-abre-panel="anotar"[^>]* href="${rutaPaginaCultivo(c.id, p.id)}\\?panel=anotar"`));
      const abierto = await paginaCultivo(c.id, { panel: "anotar" }, p.id);
      expect(abierto, p.id).toMatch(/<aside[^>]*data-panel="anotar"/);
      expect(abierto.match(/data-tipo-anotacion=/g), p.id).toHaveLength(1);
      expect(abierto, p.id).toContain('data-tipo-anotacion="nota"');
    }
    const cosecha = await paginaCultivo(c.id, { panel: "anotar", anotar: "cosecha" }, "resumen");
    expect(cosecha).toContain('data-tipo-anotacion="cosecha"');
    expect(cosecha).toContain('id="peso-anotacion"');
    // `anotar` sin el panel no pinta nada.
    expect(await paginaCultivo(c.id, { anotar: "cosecha" }, "resumen")).not.toContain("data-tipo-anotacion");
  });

  it("un cultivo cerrado sin cambios de fase no tiene la pestaña Fases, ni cerrar ni trasladar", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const c = crearCultivo(caja1, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    anotar(c.id, { tipo: "nota", texto: "única", ts: ahora - 20 * 86_400 }, db);
    cerrarCultivo(c.id, ahora - 10 * 86_400, db);
    const html = await paginaCultivo(c.id);
    expect(secciones(html)).toEqual(["resumen", "estado", "tareas", "ficha", "diario", "galeria", "vida", "micelio", "clima", "editar", "borrar"]);
    expect(html).toContain(`data-linea-de-vida="${c.id}"`);
    const resumen = await paginaCultivo(c.id, {}, "resumen");
    expect([...resumen.matchAll(/<li data-pestana="([^"]+)"/g)].map((m) => m[1])).toEqual(["resumen", "diario", "fotos", "rendimiento", "ajustes"]);
  });

  it("/cultivos sin cultivos en curso: el estado vacío abre el alta en el panel derecho y no enseña los cerrados", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const viejo = crearCultivo(caja1, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    cerrarCultivo(viejo.id, ahora - 10 * 86_400, db);
    const html = await listaCultivos();
    expect(html).toContain("Ninguna estación tiene un cultivo en curso.");
    expect(html).toContain('href="/cultivos?panel=nuevo"');
    expect(html).not.toContain('data-cultivo="Viejo"');
    expect(html).not.toContain('<select');
    expect(html).not.toMatch(/<aside[^>]*data-panel=/);
    // Las pestañas de Cultivos, con «En curso» marcada.
    expect([...html.matchAll(/<li data-pestana="([^"]+)"/g)].map((m) => m[1])).toEqual(["cultivos", "todos", "diario", "flujo", "recetas", "perfiles", "etiquetas"]);
    expect(html).toMatch(/<li data-pestana="cultivos"><a aria-current="page"/);
  });

  it("/cultivos con uno en curso: la tabla con su fase y el botón de alta; ni cerrados, ni comparar, ni CSV", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const c = crearCultivo(caja1, { nombre: "Gírgola", inicio: ahora - 3 * 86_400 }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: ahora - 86_400 }, db);
    const viejo = crearCultivo(caja2, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    cerrarCultivo(viejo.id, ahora - 10 * 86_400, db);

    const html = await listaCultivos({ estacion: String(caja2) });
    expect(html).toMatch(/<tr[^>]*data-cultivo="Gírgola"[\s\S]*?<span data-fase="true">Fase: <strong>Fructificación<\/strong>, día 2\.<\/span>/);
    // El botón de la cabecera abre el panel y conserva la caja elegida.
    expect(html).toMatch(new RegExp(`data-abre-panel="nuevo"[^>]* href="/cultivos\\?estacion=${caja2}&amp;panel=nuevo">Empezar un cultivo</a>`));
    expect(html).toContain("data-empezar-cultivo");
    expect(html).not.toMatch(/<aside[^>]*data-panel=/);
    expect(html).not.toContain('data-cultivo="Viejo"');
    expect(html).not.toContain('name="ids"');
    expect(html).not.toContain("cultivos.csv");
    expect(html).toContain('href="/cultivos/todos"');
  });

  it("/cultivos?panel=nuevo abre el formulario de alta, con la estación y el origen pedidos ya elegidos", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const origen = crearCultivo(caja1, { nombre: "Madre", inicio: ahora - 3 * 86_400 }, db);

    const html = await listaCultivos({ panel: "nuevo" });
    expect(html).toMatch(/<aside[^>]*data-panel="nuevo"/);
    // Sin pedir caja, con dos libres, no elige ninguna; tampoco origen.
    expect(html).toMatch(/<select[^>]*name="estacion"[^>]*><option value="" disabled="" selected="">Elige una<\/option>/);
    expect(html).toContain('data-origen="sin"');

    const conOrigen = await listaCultivos({ panel: "nuevo", estacion: String(caja2), origen: String(origen.id) });
    expect(conOrigen).toMatch(new RegExp(`<select[^>]*name="estacion"[\\s\\S]*?<option value="${caja2}"[^>]*selected=""[^>]*>caja2</option>`));
    expect(conOrigen).toContain('data-origen="cultivo"');
    expect(conOrigen).toMatch(new RegExp(`<select[^>]*name="origen_cultivo"[\\s\\S]*?<option value="${origen.id}"[^>]*selected=""[^>]*>Madre`));

    // Un origen que no existe se ignora.
    expect(await listaCultivos({ panel: "nuevo", origen: "999" })).toContain('data-origen="sin"');
  });

  it("/cultivos/todos: en curso y cerrados, las casillas y el formulario para comparar y los CSV", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    crearCultivo(caja1, { nombre: "Gírgola", inicio: ahora - 3 * 86_400 }, db);
    const viejo = crearCultivo(caja2, { nombre: "Viejo", inicio: ahora - 30 * 86_400 }, db);
    cerrarCultivo(viejo.id, ahora - 10 * 86_400, db);

    const html = await todosLosCultivos();
    expect(secciones(html)).toEqual(expect.arrayContaining(["en-curso", "cerrados", "comparar", "exportar"]));
    expect(/<section[^>]*id="cerrados"[\s\S]*?<\/section>/.exec(html)![0]).toContain('data-cultivo="Viejo"');
    expect(/<section[^>]*id="en-curso"[\s\S]*?<\/section>/.exec(html)![0]).toContain('data-cultivo="Gírgola"');
    expect((html.match(/<input type="checkbox"[^>]*form="comparar-cultivos" name="ids"/g) ?? []).length).toBe(2);
    // La comparación se pinta en esta misma página (#comparacion), no en otra.
    expect(html).toMatch(/<form id="comparar-cultivos"[^>]*action="\/cultivos\/todos#comparacion" method="get"/);
    expect(html).not.toContain('id="comparacion"');
    expect(html).toContain('href="/cultivos/cultivos.csv"');
    expect(html).toContain('href="/cultivos/anotaciones.csv"');
    expect(html).toContain("Cada cultivo es un lote");
    expect(html).toMatch(/<li data-pestana="todos"><a aria-current="page" href="\/cultivos\/todos">Todos<\/a>/);
    // El alta no vive aquí.
    expect(html).not.toMatch(/<aside[^>]*data-panel=/);

    // Con uno solo no hay nada que comparar.
    db.prepare("DELETE FROM cultivos WHERE id = ?").run(viejo.id);
    const solo = await todosLosCultivos();
    expect(secciones(solo)).not.toContain("comparar");
    expect(solo).not.toContain('name="ids"');
    expect(secciones(solo)).toContain("exportar");
  });
});
