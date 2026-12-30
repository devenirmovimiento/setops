// «Tus resultados» de la ficha de una especie (src/lib/resultados-especie.ts): sus cultivos
// cerrados, el mejor primero, con duración, clima por fase, cosecha o crecimiento y valoración;
// y la tabla de la ficha, que dice con qué orden y no saca conclusiones.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ResultadosDeEspecie } from "@/app/recetas/ficha-especie";
import { anotar, cerrarCultivo, crearCultivo, type DatosCultivo } from "@/lib/cultivos";
import type { DatosCierre } from "@/lib/cierre-cultivo";
import { abrirBaseDeDatos } from "@/lib/db";
import { ESPECIES } from "@/lib/especies";
import { CRITERIO_ORDEN, MAXIMO_RESULTADOS, avisoEstadistico, resultadosPorEspecie } from "@/lib/resultados-especie";

const DIA = 86_400;
const INICIO = Date.UTC(2026, 5, 1) / 1000;
const AHORA = INICIO + 200 * DIA;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
});
afterEach(() => db.close());

/** Un cultivo cerrado de `dias` días, con una cosecha de `gramos` si se dan. */
function cerrado(datos: Partial<DatosCultivo> & { nombre: string }, desde: number, dias: number, gramos: number | null, cierre: DatosCierre = {}): number {
  const c = crearCultivo(1, { especie: "Pleurotus ostreatus", inicio: INICIO + desde * DIA, ...datos }, db);
  if (gramos !== null) anotar(c.id, { tipo: "cosecha", peso_g: gramos, ts: INICIO + (desde + dias - 1) * DIA }, db);
  cerrarCultivo(c.id, INICIO + (desde + dias) * DIA, db, cierre);
  return c.id;
}

describe("resultadosPorEspecie", () => {
  it("lista los cultivos cerrados de cada especie, el mejor primero", () => {
    const flojo = cerrado({ nombre: "Flojo", sustrato_g: 2000 }, 0, 20, 300, { motivo: "terminado" });
    const bueno = cerrado({ nombre: "Bueno", sustrato_g: 2000 }, 20, 25, 900, { motivo: "agotado", valoracion: "El mejor." });
    const sinPeso = cerrado({ nombre: "Sin peso de sustrato" }, 45, 10, 5000);
    // Mucha cosecha, pero se contaminó: detrás de los que acabaron bien.
    const malo = cerrado({ nombre: "Contaminado", sustrato_g: 1000 }, 55, 10, 1000, { motivo: "contaminado" });
    crearCultivo(1, { nombre: "En curso", especie: "Pleurotus ostreatus", inicio: INICIO + 70 * DIA }, db);
    cerrado({ nombre: "De otra cosa", especie: "Algo que no está en el catálogo" }, 80, 5, 100);
    cerrado({ nombre: "Shiitake", especie: "shiitake" }, 90, 5, null);

    const r = resultadosPorEspecie(ESPECIES, AHORA, db, "UTC");
    expect([...r.keys()].sort()).toEqual(["girgola", "shiitake"]);
    const girgola = r.get("girgola")!;
    expect(girgola.total).toBe(4);
    expect(girgola.mostrados.map((x) => x.cultivo.id)).toEqual([bueno, flojo, sinPeso, malo]);
    expect(girgola.mostrados[0]).toMatchObject({ duracion_dias: 25, estropeado: false });
    expect(girgola.mostrados[0].cultivo.eficiencia_pct).toBeCloseTo(45, 5);
    expect(girgola.mostrados[3].estropeado).toBe(true);
    expect(r.get("shiitake")!.mostrados[0].cultivo.cosechas).toBe(0);
  });

  it("da el clima medio de cada fase y lo que creció lo medido", () => {
    const c = crearCultivo(1, { nombre: "Con fases", especie: "Gírgola", inicio: INICIO }, db);
    anotar(c.id, { tipo: "fase", texto: "Incubación", ts: INICIO }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: INICIO + 2 * DIA }, db);
    anotar(c.id, { tipo: "medida", medida: "altura", valor: 4, unidad_medida: "cm", ts: INICIO + DIA }, db);
    anotar(c.id, { tipo: "medida", medida: "altura", valor: 12, unidad_medida: "cm", ts: INICIO + 3 * DIA }, db);
    const insertar = db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct) VALUES (1, ?, ?, ?)");
    for (let ts = INICIO; ts < INICIO + 4 * DIA; ts += 3600) insertar.run(ts, ts < INICIO + 2 * DIA ? 24 : 17, ts < INICIO + 2 * DIA ? 80 : 92);
    cerrarCultivo(c.id, INICIO + 4 * DIA, db);

    const [uno] = resultadosPorEspecie(ESPECIES, AHORA, db, "UTC").get("girgola")!.mostrados;
    expect(uno.fases).toEqual([
      { nombre: "Incubación", segundos: 2 * DIA, temperatura_c: 24, humedad_pct: 80, co2_ppm: null },
      { nombre: "Fructificación", segundos: 2 * DIA, temperatura_c: 17, humedad_pct: 92, co2_ppm: null },
    ]);
    expect(uno.crecimiento).toEqual(["Altura: 4 → 12 cm"]);
  });

  it("enseña como mucho los mejores y dice cuántos hay", () => {
    for (let i = 0; i < MAXIMO_RESULTADOS + 2; i++) cerrado({ nombre: `Cultivo ${i}` }, i * 10, 9, 100 + i);
    const girgola = resultadosPorEspecie(ESPECIES, AHORA, db, "UTC").get("girgola")!;
    expect(girgola.total).toBe(MAXIMO_RESULTADOS + 2);
    expect(girgola.mostrados).toHaveLength(MAXIMO_RESULTADOS);
    expect(girgola.mostrados[0].cultivo.nombre).toBe(`Cultivo ${MAXIMO_RESULTADOS + 1}`);
  });
});

describe("la tabla de la ficha", () => {
  it("no afirma causas: dice el orden y que son pocos datos", () => {
    cerrado({ nombre: "Bueno", sustrato_g: 2000 }, 0, 25, 900, { motivo: "agotado", valoracion: "El mejor." });
    cerrado({ nombre: "Malo" }, 30, 10, null, { motivo: "contaminado" });
    const especie = ESPECIES.find((e) => e.clave === "girgola")!;
    const resultados = resultadosPorEspecie(ESPECIES, AHORA, db, "UTC").get("girgola")!;
    const html = renderToStaticMarkup(createElement(ResultadosDeEspecie, { especie, resultados }));
    expect(html).toContain("Tus resultados: 2 cultivos cerrados");
    expect(html).toContain("900 g en 1 cosecha · eficiencia 45 %");
    expect(html).toContain("El mejor.");
    expect(html).toContain("sin cosechas ni medidas");
    expect(html).toContain(CRITERIO_ORDEN);
    expect(html).toContain("muy pocos para decir que una temperatura o una humedad cause el resultado");
    expect(html).toMatch(/href="[^"]*\/cultivos\/1\/receta"/);
    expect(html.indexOf("Bueno")).toBeLessThan(html.indexOf("Malo"));
  });

  it("avisoEstadistico nunca dice que algo cause el resultado", () => {
    expect(avisoEstadistico(1)).toMatch(/^Es un solo cultivo: muy pocos/);
    expect(avisoEstadistico(4)).toMatch(/^Son 4 cultivos: muy pocos/);
    expect(avisoEstadistico(12)).toMatch(/no dice que una cause la otra/);
  });
});
