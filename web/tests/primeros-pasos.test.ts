// Primeros pasos de la portada (src/lib/primeros-pasos.ts y componentes/primeros-pasos.tsx):
// el estado de cada paso con distintas situaciones de datos, sacado de la base y del entorno,
// el descarte, y la portada con la lista y sus estados vacíos.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// La portada no sondea nada en los tests.
vi.mock("@/lib/recolector", async (original) => ({
  ...(await original<typeof import("@/lib/recolector")>()),
  recolector: () => ({
    vivo: () => undefined,
    instantanea: async (estacion: { id: number }) => ({
      vivo: { estacionId: estacion.id, estado: null, consignas: null, ultimaRespuesta: null, consignasLeidas: null, ultimoIntento: null, error: null },
      conexion: "comprobando",
      avisos: [],
      ahora: Date.now(),
    }),
  }),
}));

import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotarEvento } from "@/lib/eventos";
import { registrarMantenimiento } from "@/lib/mantenimiento";
import {
  datosPrimerosPasos,
  descartarPrimerosPasos,
  mostrarPrimerosPasos,
  primerosPasos,
  primerosPasosDescartados,
  textoAvance,
  type DatosPrimerosPasos,
} from "@/lib/primeros-pasos";

let db: DatabaseSync;

function estacion(nombre: string, mac: string): number {
  const r = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(mac, nombre);
  return Number(r.lastInsertRowid);
}

function lectura(estacionId: number, humedad: number | null, co2: number | null): void {
  db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm) VALUES (?, ?, 20, ?, ?)").run(
    estacionId,
    Math.floor(Date.now() / 1000),
    humedad,
    co2,
  );
}

const NADA: DatosPrimerosPasos = { estaciones: [], cultivos: 0, canales: 0, copias: false, clave: false };
const estado = (pasos: ReturnType<typeof primerosPasos>) => Object.fromEntries(pasos.map((p) => [p.id, p.hecho]));

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

describe("primerosPasos", () => {
  it("con muchas cajas sin calibrar, nombra las primeras y cuenta las demás", () => {
    const estaciones = Array.from({ length: 30 }, (_, n) => ({ id: n + 1, nombre: `caja${n + 1}`, sensoresBien: true, calibrada: false }));
    const paso = primerosPasos({ estaciones, cultivos: 0, canales: 0, copias: false, clave: false }).find((p) => p.id === "calibracion")!;
    expect(paso.detalle).toContain("«caja1», «caja2», «caja3» y 27 más");
    expect(paso.detalle).not.toContain("caja30");
  });

  it("con la web recién instalada, los siete pendientes y en su orden; cada uno enlaza a donde se hace", () => {
    const pasos = primerosPasos(NADA);
    expect(pasos.map((p) => p.id)).toEqual(["estacion", "sensores", "calibracion", "cultivo", "alertas", "copias", "clave"]);
    expect(pasos.every((p) => !p.hecho)).toBe(true);
    expect(Object.fromEntries(pasos.map((p) => [p.id, p.enlace.href]))).toEqual({
      estacion: "/sistema#estaciones",
      sensores: "/estaciones",
      calibracion: "/estaciones",
      cultivo: "/cultivos/nuevo",
      alertas: "/sistema#alertas",
      copias: "/sistema#copia",
      clave: "/sistema#acceso",
    });
    expect(textoAvance(pasos)).toBe("0 de 7 hechos");
    expect(mostrarPrimerosPasos(pasos, false)).toBe(true);
  });

  it("con estaciones, los sensores y la calibración dicen cuáles faltan y enlazan a la primera", () => {
    const pasos = primerosPasos({
      ...NADA,
      estaciones: [
        { id: 3, nombre: "caja1", sensoresBien: true, calibrada: false },
        { id: 4, nombre: "caja2", sensoresBien: false, calibrada: false },
        { id: 5, nombre: "caja3", sensoresBien: false, calibrada: true },
      ],
    });
    expect(estado(pasos)).toMatchObject({ estacion: true, sensores: false, calibracion: false });
    const sensores = pasos.find((p) => p.id === "sensores")!;
    expect(sensores.detalle).toContain("«caja2» y «caja3»");
    expect(sensores.enlace.href).toBe("/estaciones/4/composicion");
    const calibracion = pasos.find((p) => p.id === "calibracion")!;
    expect(calibracion.detalle).toContain("«caja1» y «caja2»");
    expect(calibracion.enlace.href).toBe("/estaciones/3/configuracion#instalacion");
    expect(textoAvance(pasos)).toBe("1 de 7 hecho");
  });

  it("con todo hecho no se enseña; descartada tampoco, aunque falte algo", () => {
    const todo = primerosPasos({
      estaciones: [{ id: 1, nombre: "caja1", sensoresBien: true, calibrada: true }],
      cultivos: 2,
      canales: 1,
      copias: true,
      clave: true,
    });
    expect(todo.every((p) => p.hecho)).toBe(true);
    expect(textoAvance(todo)).toBe("7 de 7 hechos");
    expect(mostrarPrimerosPasos(todo, false)).toBe(false);
    expect(mostrarPrimerosPasos(primerosPasos(NADA), true)).toBe(false);
  });

  it("los cultivos, los canales, las copias y la contraseña cuentan cada uno por su lado", () => {
    expect(estado(primerosPasos({ ...NADA, cultivos: 1 }))).toMatchObject({ cultivo: true, alertas: false, copias: false, clave: false });
    expect(estado(primerosPasos({ ...NADA, canales: 2 }))).toMatchObject({ cultivo: false, alertas: true });
    expect(estado(primerosPasos({ ...NADA, copias: true }))).toMatchObject({ copias: true, clave: false });
    expect(estado(primerosPasos({ ...NADA, clave: true }))).toMatchObject({ copias: false, clave: true });
  });
});

describe("datosPrimerosPasos", () => {
  it("lee de la base las lecturas, las calibraciones y los cultivos, y del entorno las copias y la contraseña", () => {
    const a = estacion("caja1", "aa:aa:aa:aa:aa:01");
    const b = estacion("caja2", "aa:aa:aa:aa:aa:02");
    const c = estacion("caja3", "aa:aa:aa:aa:aa:03");
    const estaciones = [
      { id: a, nombre: "caja1" },
      { id: b, nombre: "caja2" },
      { id: c, nombre: "caja3" },
    ];
    // Sin nada: ni lecturas, ni calibración, ni cultivos.
    let d = datosPrimerosPasos(estaciones, { db, env: {}, canales: 0 });
    expect(d).toEqual({
      estaciones: [
        { id: a, nombre: "caja1", sensoresBien: false, calibrada: false },
        { id: b, nombre: "caja2", sensoresBien: false, calibrada: false },
        { id: c, nombre: "caja3", sensoresBien: false, calibrada: false },
      ],
      cultivos: 0,
      canales: 0,
      copias: false,
      clave: false,
    });
    // Una lectura con el CO₂ caído no cuenta; una con los dos, sí.
    lectura(a, 90, null);
    lectura(b, 88, 800);
    // Calibrada a mano (mantenimiento) o desde la web (evento «info»); la incierta no cuenta.
    registrarMantenimiento(a, "calibracion_co2", "", { db });
    anotarEvento(b, { tipo: "calibracion_co2", gravedad: "info", mensaje: "recalibrado", datos: null }, undefined, db);
    anotarEvento(c, { tipo: "calibracion_co2", gravedad: "aviso", mensaje: "sin respuesta clara", datos: null }, undefined, db);
    crearCultivo(a, { nombre: "Ostra", inicio: Math.floor(Date.now() / 1000) }, db);
    d = datosPrimerosPasos(estaciones, { db, env: { SETOPS_COPIAS_DIR: "/tmp/copias", SETOPS_CLAVE: "secreta" }, canales: 1 });
    expect(d.estaciones.map((e) => [e.nombre, e.sensoresBien, e.calibrada])).toEqual([
      ["caja1", false, true],
      ["caja2", true, true],
      ["caja3", false, false],
    ]);
    expect(d).toMatchObject({ cultivos: 1, canales: 1, copias: true, clave: true });
  });

  it("descartar se guarda en la base y se puede deshacer", () => {
    expect(primerosPasosDescartados(db)).toBe(false);
    descartarPrimerosPasos(true, db);
    expect(primerosPasosDescartados(db)).toBe(true);
    descartarPrimerosPasos(false, db);
    expect(primerosPasosDescartados(db)).toBe(false);
  });
});

describe("portada", () => {
  async function portada(): Promise<string> {
    const { default: Panel } = await import("@/app/page");
    return renderToStaticMarkup(await Panel({ searchParams: Promise.resolve({}) }));
  }

  it("recién instalada: los primeros pasos y el estado vacío con para qué sirve y su botón", async () => {
    const html = await portada();
    expect(html).toContain('id="primeros-pasos"');
    expect(html).toContain('data-primeros-pasos="0 de 7 hechos"');
    for (const paso of ["estacion", "sensores", "calibracion", "cultivo", "alertas", "copias", "clave"]) {
      expect(html).toContain(`data-paso="${paso}" data-hecho="no"`);
    }
    expect(html).toContain("Descartar los primeros pasos");
    const vacio = /<div[^>]*data-vacio="todavia" data-sin-estaciones[^>]*>([\s\S]*?)<\/div><\/div>/.exec(html)?.[1] ?? "";
    // Primero para qué sirve el panel, y luego la primera acción.
    expect(vacio).toMatch(/^<div[^>]*><svg[^>]*data-ilustracion="caja"[\s\S]*?<\/svg><\/div><div[^>]*><p[^>]*>Aquí se siguen los cultivos en marcha de cada caja/);
    expect(vacio).toMatch(/<a(?=[^>]*href="\/estaciones")[^>]*>Dar de alta una estación<\/a>/);
  });

  it("con una estación y sin cultivos: el alta, hecha; el estado vacío ofrece empezar un cultivo", async () => {
    estacion("caja1", "aa:aa:aa:aa:aa:01");
    const html = await portada();
    expect(html).toContain('data-paso="estacion" data-hecho="si"');
    expect(html).toContain('data-paso="cultivo" data-hecho="no"');
    expect(html).toMatch(/data-sin-cultivos[\s\S]*?Empezar un cultivo<\/a>/);
  });

  it("descartada, la lista no sale aunque falten pasos", async () => {
    descartarPrimerosPasos(true, db);
    expect(await portada()).not.toContain('id="primeros-pasos"');
  });
});
