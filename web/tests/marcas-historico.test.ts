// Marcas de las gráficas del «Histórico»: fases, cosechas, incidencias y alertas de la caja,
// sin las anotaciones de la papelera, solo de los cultivos que estaban en ella, y con tope.

import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Grafica } from "@/app/componentes/grafica";
import { anotar, crearCultivo, eliminarAnotacion, moverCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { juntarAlertas } from "@/lib/grafica";
import { MARCAS_MAXIMAS } from "@/lib/explorador";
import { marcasHistorico } from "@/lib/marcas-historico";

// 2026-12-03 12:00 UTC.
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;
const DIA = 86_400;
const INICIO = AHORA - 4 * DIA;

let db: DatabaseSync;
const caja1 = 1;
const caja2 = 2;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
});
afterEach(() => db.close());

/** Una alerta ya resuelta (solo puede haber una activa por regla y clave). */
function alerta(estacion: number, activada_en: number, titulo: string, gravedad: "aviso" | "grave" = "aviso") {
  db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
     VALUES (?, 'humedad', '', 'resuelta', ?, ?, 'm', ?, ?, ?)`,
  ).run(estacion, gravedad, titulo, activada_en - 300, activada_en, activada_en + 30);
}

describe("marcas del Histórico", () => {
  it("junta fases, cosechas, incidencias y alertas por orden, sin las notas", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: INICIO + 100 }, db);
    anotar(c.id, { tipo: "nota", texto: "no sale", ts: INICIO + 150 }, db);
    anotar(c.id, { tipo: "incidencia", texto: "Moho   verde\nen la bolsa", ts: INICIO + 300 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 350, ts: INICIO + 400 }, db);
    alerta(caja1, INICIO + 200, "Humedad baja", "grave");
    alerta(caja1, INICIO + 500, "CO₂ alto");

    expect(marcasHistorico(caja1, INICIO, AHORA, db)).toEqual({
      marcas: [
        { t: INICIO + 100, tipo: "fase", etiqueta: "Fase: Fructificación" },
        { t: INICIO + 200, tipo: "alerta", etiqueta: "Alerta grave: Humedad baja" },
        { t: INICIO + 300, tipo: "incidencia", etiqueta: "Incidencia: Moho verde en la bolsa" },
        { t: INICIO + 400, tipo: "cosecha", etiqueta: "Cosecha: 350 g" },
        { t: INICIO + 500, tipo: "alerta", etiqueta: "Alerta: CO₂ alto" },
      ],
      omitidas: 0,
    });
  });

  it("solo cuenta el periodo y las alertas de la propia caja", () => {
    alerta(caja1, INICIO - 1, "antes");
    alerta(caja1, INICIO, "en el borde");
    alerta(caja1, AHORA + 1, "después");
    alerta(caja2, INICIO + 10, "de otra caja");
    expect(marcasHistorico(caja1, INICIO, AHORA, db).marcas.map((m) => m.etiqueta)).toEqual(["Alerta: en el borde"]);
  });

  it("las anotaciones de la papelera no salen", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    const borrada = anotar(c.id, { tipo: "incidencia", texto: "borrada", ts: INICIO + 100 }, db);
    anotar(c.id, { tipo: "incidencia", texto: "viva", ts: INICIO + 200 }, db);
    eliminarAnotacion(borrada.id, db, AHORA);
    expect(marcasHistorico(caja1, INICIO, AHORA, db).marcas.map((m) => m.etiqueta)).toEqual(["Incidencia: viva"]);
  });

  it("las incidencias se quedan en la caja en la que estaba el cultivo", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    anotar(a.id, { tipo: "incidencia", texto: "en la caja 1", ts: INICIO + DIA }, db);
    moverCultivo(a.id, caja2, INICIO + 2 * DIA, db, AHORA);
    anotar(a.id, { tipo: "incidencia", texto: "en la caja 2", ts: INICIO + 3 * DIA }, db);
    expect(marcasHistorico(caja1, INICIO, AHORA, db).marcas.map((m) => m.etiqueta)).toEqual(["Incidencia: en la caja 1"]);
    expect(marcasHistorico(caja2, INICIO, AHORA, db).marcas.map((m) => m.etiqueta)).toEqual(["Incidencia: en la caja 2"]);
  });

  it("con demasiadas se aplica el tope: quedan fases antes que alertas, y lo dice", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    anotar(c.id, { tipo: "fase", texto: "Incubación", ts: INICIO + 10 }, db);
    for (let i = 0; i < MARCAS_MAXIMAS + 5; i++) alerta(caja1, INICIO + 100 + i * 60, `Alerta ${i}`);
    const { marcas, omitidas } = marcasHistorico(caja1, INICIO, AHORA, db);
    expect(marcas).toHaveLength(MARCAS_MAXIMAS);
    expect(omitidas).toBe(6);
    expect(marcas[0]).toMatchObject({ tipo: "fase" });
    // De las alertas, las más recientes.
    expect(marcas.at(-1)?.etiqueta).toBe(`Alerta: Alerta ${MARCAS_MAXIMAS + 4}`);
    expect(marcas.map((m) => m.t)).toEqual([...marcas.map((m) => m.t)].sort((a, b) => a - b));
  });

  it("la gráfica dibuja la alerta con su forma y su título, y la lista", () => {
    alerta(caja1, AHORA - 3600, "Humedad baja");
    const { marcas } = marcasHistorico(caja1, AHORA - DIA, AHORA, db);
    const html = renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Humedad relativa",
        unidad: "%",
        decimales: 1,
        minimoRango: 10,
        campo: "humedad_pct",
        consigna: { tipo: "ninguna" },
        tono: "hr",
        puntos: [],
        desde_s: AHORA - DIA,
        hasta_s: AHORA,
        cubo_s: 60,
        zona: "UTC",
        marcas,
      }),
    );
    expect(html).toContain('data-marca="alerta"');
    expect(html).toMatch(/<title>Alerta: Humedad baja, [^<]+<\/title>/);
    expect(html).toMatch(/<li[^>]*>Alerta: Humedad baja, /);
  });

  it("junta solo las alertas pegadas y las que se repiten las cuenta; lo demás queda como estaba", () => {
    const m = (x: number, tipo: string, texto: string) => ({ t: AHORA + x * 60, x, tipo, texto });
    const juntas = juntarAlertas(
      [m(0, "alerta", "Alerta: CO₂ alto"), m(3, "fase", "Fase: X"), m(5, "alerta", "Alerta grave: Sin agua"), m(6, "alerta", "Alerta: CO₂ alto"), m(40, "alerta", "Alerta: CO₂ alto")],
      "UTC",
    );
    expect(juntas.map((j) => [j.x, j.cuantas])).toEqual([[0, 3], [3, 1], [40, 1]]);
    expect(juntas[0].texto).toBe("3 alertas, 3 dic, de 12:00 a 12:06: CO₂ alto, 2 veces; grave, Sin agua, 3 dic, 12:05");
    expect(juntas[2].texto).toBe("Alerta: CO₂ alto");
  });
});
