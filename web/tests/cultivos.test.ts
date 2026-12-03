// Cultivos y diario: altas, edición, cierre, anotaciones, totales, un solo cultivo en
// curso por estación, la migración sobre una base existente y las marcas de las gráficas.

import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { eliminarEstacion } from "@/lib/estaciones";
import { posicionarMarcas } from "@/lib/grafica";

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

  it("una estación solo puede tener un cultivo en curso; al cerrarlo puede empezar otro", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(() => crearCultivo(caja1, { nombre: "B", inicio: DIA1 }, db)).toThrow(/ya tiene un cultivo en curso/);
    // Otra estación sí puede.
    crearCultivo(caja2, { nombre: "C", inicio: DIA1 }, db);
    // La base lo impide también, aunque alguien se salte el módulo.
    expect(() =>
      db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (?, 'D', ?)").run(caja1, DIA1),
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
