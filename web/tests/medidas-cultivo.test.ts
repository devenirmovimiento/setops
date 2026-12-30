// Medidas del cultivo (altura, hojas, diámetro, peso u otra): las cuentas de
// src/lib/medidas-cultivo.ts, cómo se apuntan, corrigen, borran y recuperan, la migración que
// les hace sitio en el diario, y las páginas que las enseñan.

import { DatabaseSync } from "node:sqlite";
import { Fragment, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db as DatabaseSync,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => [], set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

import { anotarEnDiario, borrarAnotacion, editarAnotacionDiario } from "@/app/cultivos/acciones";
import Rapido from "@/app/rapido/page";
import { GraficaMedida } from "@/app/componentes/grafica-medida";
import CultivosTodos from "@/app/cultivos/todos/page";
import { enlaceComparar } from "@/lib/comparar";
import { anotar, crearCultivo, editarAnotacion, listarAnotaciones } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { aplicarMigraciones, MIGRACIONES } from "@/lib/db/migraciones";
import { csvAnotaciones } from "@/lib/exportar-cultivos";
import {
  convertir,
  medidasComparadas,
  normalizarMedida,
  normalizarUnidad,
  normalizarValor,
  resumenLinea,
  ritmoDiario,
  seriesDeMedidas,
  textoMedidaCultivo,
  textoRitmo,
  type MedidaApuntada,
} from "@/lib/medidas-cultivo";
import { medidasDeCultivo, medidasPropias, mismaEspecieConMedidas, seriesDeCultivo, ultimasMedidas } from "@/lib/medidas-cultivo-datos";
import { listarPapelera, recuperar } from "@/lib/papelera";

const DIA = 86_400;
const T0 = Date.UTC(2026, 10, 1, 9) / 1000;

const apuntada = (id: number, dia: number, medida: string, valor: number, unidad_medida: string | null, ejemplar: string | null = null): MedidaApuntada => ({
  id, ts: T0 + dia * DIA, medida, valor, unidad_medida, ejemplar,
});

describe("cuentas", () => {
  it("nombres y unidades: las fijas por su nombre o su alias, y solo en sus unidades", () => {
    expect(normalizarMedida("  Número de hojas ")).toBe("hojas");
    expect(normalizarMedida("DIÁMETRO")).toBe("diametro");
    expect(normalizarMedida("Grosor  del tallo")).toBe("Grosor del tallo");
    expect(() => normalizarMedida(" ")).toThrow("Di qué se mide");
    expect(normalizarUnidad("altura", "")).toBe("cm");
    expect(normalizarUnidad("peso", "Gramos")).toBe("g");
    expect(normalizarUnidad("hojas", "")).toBeNull();
    expect(() => normalizarUnidad("peso", "cm")).toThrow("Peso se apunta en g o kg");
    expect(normalizarUnidad("Dulzor", "°Bx")).toBe("°Bx");
  });

  it("valores: números de 0 en adelante; las hojas, enteras", () => {
    expect(normalizarValor("altura", 12.34567)).toBe(12.346);
    for (const v of [null, Number.NaN, -1, 1e9]) expect(() => normalizarValor("altura", v)).toThrow();
    expect(() => normalizarValor("hojas", 2.5)).toThrow("entero");
  });

  it("convierte entre unidades de lo mismo, y no entre cosas distintas", () => {
    expect(convertir(1.2, "kg", "g")).toBe(1200);
    expect(convertir(15, "mm", "cm")).toBe(1.5);
    expect(convertir(15, "mm", "g")).toBeNull();
    expect(convertir(8, null, null)).toBe(8);
  });

  it("una serie por medida, en la unidad de la última, con una línea por ejemplar", () => {
    const s = seriesDeMedidas([
      apuntada(1, 1, "peso", 1.2, "kg"),
      apuntada(2, 3, "peso", 900, "g"),
      apuntada(3, 2, "altura", 5, "cm", "Planta 10"),
      apuntada(4, 2, "altura", 6, "cm", "Planta 2"),
      apuntada(5, 4, "altura", 8, "cm", "planta 2"),
    ]);
    expect(s.map((x) => [x.nombre, x.unidad])).toEqual([["Altura", "cm"], ["Peso", "g"]]);
    expect(s[0].lineas.map((l) => [l.ejemplar, l.puntos.map((p) => p.valor)])).toEqual([["Planta 2", [6, 8]], ["Planta 10", [5]]]);
    expect(s[1].lineas[0].puntos.map((p) => p.valor)).toEqual([1200, 900]);
  });

  it("el ritmo, por día o por semana, y ninguno entre medidas casi seguidas", () => {
    const p = (id: number, dia: number, valor: number) => ({ id, ts: T0 + dia * DIA, valor });
    expect(ritmoDiario(p(1, 0, 10), p(2, 0.1, 11))).toBeNull();
    expect(textoRitmo(ritmoDiario(p(1, 0, 10), p(2, 7, 11.5)), "cm")).toBe("+1,5 cm a la semana");
    expect(textoRitmo(ritmoDiario(p(1, 0, 900), p(2, 2, 800)), "g")).toBe("−50 g al día");
    expect(textoRitmo(0, "g")).toBe("sin cambios");
    // Medido dos veces el último día: se compara con la del día anterior.
    const r = resumenLinea({ ejemplar: null, puntos: [p(1, 0, 10), p(2, 7, 12), p(3, 7.1, 12.1)] });
    expect(r.anterior?.id).toBe(1);
  });

  it("comparar: por día de cultivo, en una unidad, con la media de los ejemplares; solo lo que tienen dos", () => {
    const dia = (ts: number) => Math.floor((ts - T0) / DIA);
    const a = seriesDeMedidas([apuntada(1, 5, "altura", 10, "cm", "1"), apuntada(2, 5, "altura", 20, "cm", "2"), apuntada(3, 5, "hojas", 4, null)]);
    const b = seriesDeMedidas([apuntada(4, 5, "altura", 120, "mm"), apuntada(5, 9, "altura", 200, "mm")]);
    expect(medidasComparadas([{ series: a, dia }, { series: b, dia }])).toEqual([
      { clave: "altura|longitud", nombre: "Altura", unidad: "cm", porCultivo: [[{ dia: 5, valor: 15 }], [{ dia: 5, valor: 12 }, { dia: 9, valor: 20 }]] },
    ]);
  });
});

describe("en el diario", () => {
  let db: DatabaseSync;
  let caja: number;
  const nuevo = (nombre: string, especie = "Ocimum basilicum", inicio = T0) => crearCultivo(caja, { nombre, especie, inicio }, db).id;
  const formulario = (campos: Record<string, string | number>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) f.set(k, String(v));
    return f;
  };
  const pintar = async (nodo: ReactNode | Promise<ReactNode>) => renderToStaticMarkup(createElement(Fragment, null, await nodo));

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    caja = Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual', 4)").run().lastInsertRowid);
  });
  afterEach(() => {
    db.close();
    compartida.db = null;
  });

  it("se apunta, con su unidad de fábrica, y el nombre propio conserva su primera grafía", () => {
    const id = nuevo("Albahaca");
    const a = anotar(id, { tipo: "medida", medida: "Altura", valor: 12.5, ejemplar: " Planta 2 ", ts: T0 + DIA }, db);
    expect(a).toMatchObject({ medida: "altura", valor: 12.5, unidad_medida: "cm", ejemplar: "Planta 2", texto: "" });
    expect(textoMedidaCultivo(a)).toBe("Altura: 12,5 cm (Planta 2)");
    anotar(id, { tipo: "medida", medida: "Grosor del tallo", valor: 4, unidad_medida: "mm", ts: T0 + DIA }, db);
    expect(anotar(id, { tipo: "medida", medida: "grosor del TALLO", valor: 5, unidad_medida: "mm", ts: T0 + 2 * DIA }, db).medida).toBe("Grosor del tallo");
    expect(medidasPropias(db)).toEqual(["Grosor del tallo"]);
    expect(() => anotar(id, { tipo: "medida", medida: "altura" }, db)).toThrow("Pon cuánto mide");
    expect(() => anotar(id, { tipo: "nota", texto: "x", medida: "altura", valor: 3 }, db)).toThrow("solo se apunta en las medidas");
  });

  it("se corrige, y sale en el CSV", () => {
    const id = nuevo("Albahaca");
    const a = anotar(id, { tipo: "medida", medida: "altura", valor: 125, ts: T0 + DIA }, db);
    editarAnotacion(a.id, { texto: "Mal leída", ts: T0 + DIA, medida: "altura", valor: 12.5, unidad_medida: "cm", ejemplar: "Planta 1" }, db);
    expect(medidasDeCultivo(id, db)).toMatchObject([{ valor: 12.5, ejemplar: "Planta 1" }]);
    expect(csvAnotaciones("UTC", undefined, db).trim()).toMatch(/,medida,Mal leída,,,,,altura,12\.5,cm,Planta 1$/);
  });

  it("desde el móvil: con una anterior, basta el número; borrarla la manda a la papelera y se recupera", async () => {
    const id = nuevo("Albahaca");
    anotar(id, { tipo: "medida", medida: "peso", valor: 1.2, unidad_medida: "kg", ejemplar: "Maceta 1", ts: T0 + DIA }, db);
    const html = await pintar(Rapido({ searchParams: Promise.resolve({ accion: "medida", cultivo: String(id) }) }));
    // Lo que manda el formulario tal como sale, sin tocar nada más que el valor.
    const campos: Record<string, string> = {};
    const form = /<form[^>]*data-accion-rapida="medida"[\s\S]*?<\/form>/.exec(html)![0];
    for (const [entrada] of form.matchAll(/<input[^>]*>/g)) {
      const nombre = /\sname="([^"$]+)"/.exec(entrada)?.[1];
      if (nombre) campos[nombre] = /\svalue="([^"]*)"/.exec(entrada)?.[1] ?? "";
    }
    campos.medida = /<option value="([^"]*)" selected=""/.exec(form)![1];
    expect(campos).toMatchObject({ cultivo: String(id), tipo: "medida", medida: "peso", unidad_medida: "kg", ejemplar: "Maceta 1", valor: "" });
    expect(form).toContain("La última: 1,2 kg");
    // Lo demás va plegado: a la vista, solo el número.
    expect(form.indexOf('name="valor"')).toBeLessThan(form.indexOf("<details"));
    expect(form.indexOf("<details")).toBeLessThan(form.indexOf('name="unidad_medida"'));

    // Van a un componente de cliente: React no pasa objetos sin prototipo, como las filas de SQLite.
    expect(Object.getPrototypeOf(ultimasMedidas(id, db)[0])).toBe(Object.prototype);

    const r = await anotarEnDiario(null, formulario({ ...campos, valor: "1,05" }));
    expect(r.ok).toBe(true);
    const [ultima] = ultimasMedidas(id, db);
    expect(ultima).toMatchObject({ medida: "peso", valor: 1.05, unidad_medida: "kg", ejemplar: "Maceta 1" });

    await borrarAnotacion(formulario({ id: ultima.id }));
    expect(medidasDeCultivo(id, db)).toHaveLength(1);
    expect(seriesDeCultivo(id, db)[0].lineas[0].puntos).toHaveLength(1);
    expect(csvAnotaciones("UTC", undefined, db)).not.toContain("1.05");
    expect(listarPapelera(undefined, db).anotaciones).toMatchObject([{ id: ultima.id }]);
    recuperar("anotacion", ultima.id, undefined, db);
    expect(ultimasMedidas(id, db)[0]).toMatchObject({ id: ultima.id, valor: 1.05, ejemplar: "Maceta 1" });
  });

  it("desde el móvil: lo demás que se mide, a un toque", async () => {
    const id = nuevo("Albahaca");
    const peso = anotar(id, { tipo: "medida", medida: "peso", valor: 900, ts: T0 + DIA }, db);
    const altura = anotar(id, { tipo: "medida", medida: "altura", valor: 12, ts: T0 + 2 * DIA }, db);
    const pagina = (p: Record<string, string>) => pintar(Rapido({ searchParams: Promise.resolve({ accion: "medida", cultivo: String(id), ...p }) }));
    const atajos = (html: string) => [...html.matchAll(/como=(\d+)"/g)].map((m) => Number(m[1]));
    const html = await pagina({});
    expect(html).toContain("La última: 12 cm");
    expect(atajos(html)).toEqual([peso.id]);
    const otra = await pagina({ como: String(peso.id) });
    expect(otra).toContain("La última: 900 g");
    expect(atajos(otra)).toEqual([altura.id]);
  });

  it("los formularios: «Otra…» lleva su nombre, y un valor que no es un número se dice", async () => {
    const id = nuevo("Albahaca");
    const otra = { cultivo: id, tipo: "medida", medida: "_otra", medida_nombre: "Grosor del tallo", unidad_medida: "mm", ejemplar: "", valor: "4" };
    expect((await anotarEnDiario(null, formulario(otra))).ok).toBe(true);
    const [a] = listarAnotaciones(id, db);
    expect(a).toMatchObject({ medida: "Grosor del tallo", valor: 4, unidad_medida: "mm", ejemplar: null });
    expect(await anotarEnDiario(null, formulario({ ...otra, valor: "mucho" }))).toMatchObject({ ok: false, mensaje: expect.stringContaining("número") });
    expect(await anotarEnDiario(null, formulario({ ...otra, medida: "peso", unidad_medida: "cm" }))).toMatchObject({ ok: false });
    expect(await editarAnotacionDiario(null, formulario({ id: a.id, medida: "Grosor del tallo", unidad_medida: "mm", valor: "4,5", texto: "" }))).toMatchObject({ ok: true });
    expect(medidasDeCultivo(id, db)).toMatchObject([{ valor: 4.5 }]);
  });

  it("la gráfica enseña la evolución sobre las fases y el ritmo", () => {
    const id = nuevo("Albahaca");
    for (const [dia, valor] of [[7, 5], [14, 8], [21, 11.5]]) anotar(id, { tipo: "medida", medida: "altura", valor, ts: T0 + dia * DIA }, db);
    const fases = [
      { nombre: "Germinación", desde_s: T0, hasta_s: T0 + 10 * DIA },
      { nombre: "Crecimiento", desde_s: T0 + 10 * DIA, hasta_s: T0 + 25 * DIA },
    ];
    const html = renderToStaticMarkup(
      createElement(GraficaMedida, { id: "g", serie: seriesDeCultivo(id, db)[0], fases, visible: { desde_s: T0, hasta_s: T0 + 25 * DIA }, zona: "UTC" }),
    );
    expect(html).toContain('data-fase="Germinación"');
    expect(html).toContain('data-fase="Crecimiento"');
    expect(html).toContain("+3,5 cm a la semana");
    expect(html).toContain("+3,3 cm a la semana desde la primera");
  });

  it("dos cultivos de la misma especie se comparan por día de cultivo", async () => {
    const a = nuevo("Albahaca de otoño");
    const b = nuevo("Albahaca de invierno", "ocimum basilicum", T0 + 30 * DIA);
    const otra = nuevo("Melena", "Hericium erinaceus");
    for (const [id, inicio] of [[a, T0], [b, T0 + 30 * DIA], [otra, T0]]) {
      for (const dia of [7, 14]) anotar(id, { tipo: "medida", medida: "altura", valor: dia, ts: inicio + dia * DIA }, db);
    }
    const clave = seriesDeCultivo(a, db)[0].clave;
    expect(mismaEspecieConMedidas({ id: a, especie: "Ocimum basilicum" }, [clave], 3, db)).toEqual([b]);
    const parametros = Object.fromEntries(new URL(enlaceComparar([a, b]), "http://x").searchParams);
    const html = await pintar(CultivosTodos({ searchParams: Promise.resolve(parametros) }));
    expect(html).toContain("Medidas por día de cultivo");
    expect(html).toContain("«Albahaca de invierno» (línea discontinua): 14 cm el día 14; +1 cm al día desde el día 7.");
  });
});

describe("migración 70", () => {
  it("conserva el diario con sus fotos y etiquetas, los ids y los índices", () => {
    const db = new DatabaseSync(":memory:");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < 70));
    db.exec(`
      INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual');
      INSERT INTO cultivos (estacion_id, nombre, inicio, manda) VALUES (1, 'Albahaca', ${T0}, 1);
      INSERT INTO anotaciones (id, cultivo_id, ts, tipo, texto, peso_g, oleada, cantidad, unidad, borrada_en) VALUES
        (3, 1, ${T0}, 'nota', 'Una nota', NULL, NULL, NULL, NULL, NULL),
        (5, 1, ${T0 + DIA}, 'cosecha', '', 85, 1, 3, 'manojos', NULL),
        (8, 1, ${T0 + DIA}, 'fase', 'Crecimiento', NULL, NULL, NULL, NULL, ${T0 + 2 * DIA});
      INSERT INTO anotacion_etiquetas (anotacion_id, etiqueta) VALUES (3, 'siembra');
      UPDATE sqlite_sequence SET seq = 12 WHERE name = 'anotaciones';
    `);
    const columnas = (db.prepare("SELECT name FROM pragma_table_info('fotos') WHERE \"notnull\" = 1 AND dflt_value IS NULL AND pk = 0").all() as { name: string }[]).map((c) => c.name);
    db.prepare(`INSERT INTO fotos (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(
      ...columnas.map((c) => (c === "anotacion_id" ? 3 : c === "mime" ? "image/jpeg" : c === "datos" || c === "miniatura" ? new Uint8Array([1]) : 1)),
    );
    const indices = () => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'anotaciones' AND sql IS NOT NULL ORDER BY name").all() as { name: string }[]).map((i) => i.name);
    const leer = () => db.prepare("SELECT id, cultivo_id, ts, tipo, texto, peso_g, oleada, cantidad, unidad, borrada_en FROM anotaciones ORDER BY id").all();
    const [antes, indicesAntes] = [leer(), indices()];

    expect(aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id <= 70))).toEqual([70]);
    expect(leer()).toEqual(antes);
    expect(indices()).toEqual([...indicesAntes, "anotaciones_medida"].sort());
    expect(db.prepare("SELECT anotacion_id FROM fotos").all()).toEqual([{ anotacion_id: 3 }]);
    expect(db.prepare("SELECT anotacion_id, etiqueta FROM anotacion_etiquetas").all()).toEqual([{ anotacion_id: 3, etiqueta: "siembra" }]);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    const meter = (tipo: string, medida: string | null, valor: number | null) =>
      db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto, medida, valor) VALUES (1, ?, ?, 'x', ?, ?)").run(T0, tipo, medida, valor).lastInsertRowid;
    expect(Number(meter("medida", "altura", 3))).toBe(13);
    expect(() => meter("medida", null, 3)).toThrow(/CHECK/);
    expect(() => meter("nota", "altura", 3)).toThrow(/CHECK/);
    db.close();
  });
});
