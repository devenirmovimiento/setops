// El inventario en la web: descontar lo que gasta un cultivo al darlo de alta, «Hecha y
// apuntar la compra» de una tarea de compra, «Comprado» desde la lista de la compra (también
// en la acción rápida), el repuesto del mantenimiento y cómo se ven
// /inventario y la tarea de compra.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListaTareas } from "@/app/componentes/tareas";
import { propuestaDeGasto } from "@/app/componentes/formularios-inventario";
import { abrirBaseDeDatos } from "@/lib/db";
import { consumosDeRecetas, crearInsumo, existencias, listarMovimientos, registrarMovimiento, tareaDeCompra } from "@/lib/inventario";
import { buscarTarea, tareasPendientes } from "@/lib/tareas";
import { COOKIE_AVISO, leerAviso } from "@/lib/aviso-temporal";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (compartida.cookies.has(k) ? { value: compartida.cookies.get(k) } : undefined),
    set: (k: string, v: string) => compartida.cookies.set(k, v),
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirige a ${url}`);
  },
  usePathname: () => "/inventario",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

function formulario(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

const html = (nodo: ReactNode) => renderToStaticMarkup(nodo);

describe("alta de un cultivo con lo que gasta", () => {
  const altaCultivo = (extra: Record<string, string>) => ({
    estacion: "1",
    nombre: "Bloque A",
    inicio: "2026-06-10",
    ...extra,
  });

  it("descuenta lo que gasta, ligado al cultivo, y recuerda el consumo de la receta si se pide", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 1 }, { existenciasIniciales: 5, zona: ZONA }, db);
    const bolsas = crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades" }, { existenciasIniciales: 3, zona: ZONA }, db);
    const { crear } = await import("@/app/cultivos/acciones");
    await expect(
      crear(
        null,
        formulario(
          altaCultivo({ receta: "predefinida:girgola", [`gasto-${paja.id}`]: "2,5", [`gasto-${bolsas.id}`]: "1", recordar_consumo: "1" }),
        ),
      ),
    ).rejects.toThrow(/redirige a \/cultivos\/1/);
    expect(existencias(paja.id, db)).toBe(2.5);
    expect(existencias(bolsas.id, db)).toBe(2);
    expect(listarMovimientos({ cultivoId: 1 }, 50, db).map((m) => [m.insumo_nombre, m.cantidad, m.motivo])).toEqual([
      ["Bolsas", -1, "Al empezar el cultivo"],
      ["Paja", -2.5, "Al empezar el cultivo"],
    ]);
    expect(consumosDeRecetas(db)["predefinida:girgola"]).toEqual([
      { insumo_id: paja.id, cantidad: 2.5 },
      { insumo_id: bolsas.id, cantidad: 1 },
    ]);
  });

  it("si no hay bastante, avisa y no da de alta nada; marcando que siga, lo deja en negativo", async () => {
    const bolsas = crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades" }, { existenciasIniciales: 0, zona: ZONA }, db);
    const { crear } = await import("@/app/cultivos/acciones");
    const r = await crear(null, formulario(altaCultivo({ [`gasto-${bolsas.id}`]: "1" })));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/No hay bastante: de Bolsas quedan 0 unidades/);
    expect(db.prepare("SELECT COUNT(*) AS n FROM cultivos").get()).toEqual({ n: 0 });
    await expect(crear(null, formulario(altaCultivo({ [`gasto-${bolsas.id}`]: "1", forzar_gasto: "1" })))).rejects.toThrow(/redirige/);
    expect(existencias(bolsas.id, db)).toBe(-1);
    // Al bajar de su mínimo (0) queda su tarea de compra.
    expect(tareaDeCompra(bolsas.id, db)).not.toBeNull();
  });

  it("una cantidad que no es un número no da de alta nada", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg" }, { existenciasIniciales: 5, zona: ZONA }, db);
    const { crear } = await import("@/app/cultivos/acciones");
    const r = await crear(null, formulario(altaCultivo({ [`gasto-${paja.id}`]: "mucho" })));
    expect(r).toMatchObject({ ok: false });
    expect(db.prepare("SELECT COUNT(*) AS n FROM cultivos").get()).toEqual({ n: 0 });
  });

  it("propone el gasto de la receta y el peso del sustrato en su insumo", () => {
    const insumos = [
      { id: 1, nombre: "Paja picada", categoria: "sustrato" as const, unidad: "kg" as const, existencias: 5 },
      { id: 2, nombre: "Serrín de haya", categoria: "sustrato" as const, unidad: "g" as const, existencias: 5000 },
      { id: 3, nombre: "Bolsas", categoria: "envases" as const, unidad: "unidades" as const, existencias: 5 },
    ];
    expect(propuestaDeGasto(insumos, [{ insumo_id: 3, cantidad: 1 }], "Paja pasteurizada", "2500")).toEqual({ 1: 2.5, 3: 1 });
    expect(propuestaDeGasto(insumos, undefined, "serrín", "800")).toEqual({ 2: 800 });
    // Con dos sustratos y nada que los distinga, no adivina.
    expect(propuestaDeGasto(insumos, undefined, "", "800")).toEqual({});
    expect(propuestaDeGasto(insumos.slice(0, 1), undefined, "", "800")).toEqual({ 1: 0.8 });
  });
});

describe("tarea de compra", () => {
  it("«Hecha y apuntar la compra» la marca hecha y apunta la entrada", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const tareaId = tareaDeCompra(paja.id, db)!;
    const lista = html(createElement(ListaTareas, { tareas: tareasPendientes({}, db), ahora_s: Math.floor(Date.now() / 1000), zona: ZONA }));
    expect(lista).toContain(`data-compra-insumo="${paja.id}"`);
    expect(lista).toContain("Hecha y apuntar la compra");
    expect(lista).toContain(">kg<");
    const { completarConEntrada } = await import("@/app/inventario/acciones");
    await completarConEntrada(formulario({ id: String(tareaId), cantidad: "5" }));
    expect(buscarTarea(tareaId, db)!.hecha_en).not.toBeNull();
    expect(existencias(paja.id, db)).toBe(6);
    expect(tareaDeCompra(paja.id, db)).toBeNull();
  });

  it("si lo comprado no llega al mínimo, queda otra tarea de compra", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const primera = tareaDeCompra(paja.id, db)!;
    const { completarConEntrada } = await import("@/app/inventario/acciones");
    await completarConEntrada(formulario({ id: String(primera), cantidad: "1" }));
    const otra = tareaDeCompra(paja.id, db);
    expect(otra).not.toBeNull();
    expect(otra).not.toBe(primera);
    expect(tareasPendientes({ tipo: "compra" }, db)).toHaveLength(1);
  });
});

describe("«Comprado» desde la lista de la compra", () => {
  const aviso = () => leerAviso(compartida.cookies.get(COOKIE_AVISO));

  it("apunta la entrada con lo pagado, pone al día el precio y, si vuelve a su mínimo, sale de la lista", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4, precio: 0.5 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const tareaId = tareaDeCompra(paja.id, db)!;
    const { comprar } = await import("@/app/inventario/acciones");
    await comprar(formulario({ id: String(paja.id), cantidad: "5", precio: "3,5" }));
    expect(existencias(paja.id, db)).toBe(6);
    const [entrada] = listarMovimientos({ insumoId: paja.id }, 1, db);
    expect(entrada).toMatchObject({ tipo: "entrada", cantidad: 5, coste: 3.5, motivo: "Compra (desde la lista de la compra)" });
    expect((db.prepare("SELECT precio FROM insumos WHERE id = ?").get(paja.id) as { precio: number }).precio).toBe(0.7);
    expect(buscarTarea(tareaId, db)!.hecha_en).not.toBeNull();
    expect(aviso()?.texto).toBe("Apuntada la compra de Paja: quedan 6 kg. Ya llega a su mínimo: sale de la lista.");
    expect(aviso()?.error).toBeFalsy();
  });

  it("sin precio no lo toca; si no llega a su mínimo, sigue en la lista con su tarea", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4, precio: 0.5 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const tareaId = tareaDeCompra(paja.id, db)!;
    const { comprar } = await import("@/app/inventario/acciones");
    await comprar(formulario({ id: String(paja.id), cantidad: "1", precio: "" }));
    expect(existencias(paja.id, db)).toBe(2);
    expect(listarMovimientos({ insumoId: paja.id }, 1, db)[0].coste).toBeNull();
    expect((db.prepare("SELECT precio FROM insumos WHERE id = ?").get(paja.id) as { precio: number }).precio).toBe(0.5);
    expect(tareaDeCompra(paja.id, db)).toBe(tareaId);
    expect(aviso()?.texto).toContain("Aún no llega a su mínimo: sigue en la lista.");
  });

  it("una cantidad o un precio que no valen no apuntan nada y lo dicen", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const { comprar } = await import("@/app/inventario/acciones");
    const malos: Record<string, string>[] = [{ cantidad: "" }, { cantidad: "0" }, { cantidad: "dos" }, { cantidad: "2", precio: "-1" }];
    for (const campos of malos) {
      await comprar(formulario({ id: String(paja.id), ...campos }));
      expect(aviso()).toMatchObject({ error: true });
      expect(aviso()?.texto).toMatch(/^No se apuntó la compra: /);
    }
    await comprar(formulario({ id: "999", cantidad: "1" }));
    expect(aviso()?.texto).toBe("No se apuntó la compra: Ese insumo ya no existe.");
    expect(existencias(paja.id, db)).toBe(1);
  });

  it("la acción rápida «Lista de la compra» la enseña marcable, con «Comprado»", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const { default: Rapido } = await import("@/app/rapido/page");
    const pagina = html(await Rapido({ searchParams: Promise.resolve({ accion: "compra" }) }));
    expect(pagina).toContain('data-pantalla-rapida="compra"');
    expect(pagina).toContain(`data-compra="${paja.id}"`);
    expect(pagina).toMatch(new RegExp(`<input type="checkbox"[^>]*data-marcar-compra="${paja.id}"`));
    expect(pagina).toContain(`data-comprado="${paja.id}"`);
    expect(pagina).toMatch(/name="cantidad"[^>]*value="3"/);
    // En el móvil no se enlaza la tarea: se apunta ahí mismo.
    expect(pagina).not.toContain("/tareas?tarea=");
    // Sin nada que comprar, lo dice.
    registrarMovimiento(paja.id, { tipo: "entrada", cantidad: 5 }, ZONA, undefined, db);
    const vacia = html(await Rapido({ searchParams: Promise.resolve({ accion: "compra" }) }));
    expect(vacia).toContain("No falta nada.");
  });
});

describe("acciones del inventario", () => {
  it("una salida sin bastante pide marcar que se apunte igualmente", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg" }, { existenciasIniciales: 1, zona: ZONA }, db);
    const { mover } = await import("@/app/inventario/acciones");
    const r = await mover(null, formulario({ id: String(paja.id), tipo: "salida", cantidad: "2" }));
    expect(r).toMatchObject({ ok: false, negativo: true });
    expect(existencias(paja.id, db)).toBe(1);
    expect(await mover(null, formulario({ id: String(paja.id), tipo: "salida", cantidad: "2", forzar: "1" }))).toMatchObject({ ok: true });
    expect(existencias(paja.id, db)).toBe(-1);
    expect(await mover(null, formulario({ id: String(paja.id), tipo: "ajuste", cantidad: "3" }))).toMatchObject({ ok: true });
    expect(existencias(paja.id, db)).toBe(3);
  });

  it("da de alta los sugeridos marcados con lo contado", async () => {
    const { crearSugeridos } = await import("@/app/inventario/acciones");
    const r = await crearSugeridos(null, formulario({ "sugerido-0": "1", "sugerido-0-existencias": "10", "sugerido-0-minimo": "5", "sugerido-1-existencias": "3" }));
    expect(r).toMatchObject({ ok: true, mensaje: "Dado de alta 1 insumo." });
    expect(db.prepare("SELECT nombre FROM insumos").all()).toEqual([{ nombre: "Paja picada" }]);
  });

  it("«Hecho hoy» del filtro descuenta el repuesto, y si no queda lo dice sin dejarlo en negativo", async () => {
    const filtro = crearInsumo({ nombre: "Filtro HEPA", categoria: "filtros", unidad: "unidades" }, { existenciasIniciales: 1, zona: ZONA }, db);
    const { marcarMantenimiento } = await import("@/app/estaciones/[id]/acciones-mantenimiento");
    const r = await marcarMantenimiento(null, formulario({ estacion_id: "1", tipo: "filtro", nota: "", repuesto: String(filtro.id) }));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toContain("Descontado 1 de Filtro HEPA: quedan 0 unidades.");
    expect(listarMovimientos({ insumoId: filtro.id }, 10, db)[0]).toMatchObject({ estacion_id: 1, cantidad: -1 });
    const otra = await marcarMantenimiento(null, formulario({ estacion_id: "1", tipo: "filtro", nota: "", repuesto: String(filtro.id) }));
    expect(otra.ok).toBe(true);
    expect(otra.mensaje).toContain("No se ha descontado el repuesto");
    expect(existencias(filtro.id, db)).toBe(0);
    // Sin repuesto elegido, nada.
    await marcarMantenimiento(null, formulario({ estacion_id: "1", tipo: "filtro", nota: "", repuesto: "" }));
    expect(listarMovimientos({ insumoId: filtro.id }, 10, db)).toHaveLength(2);
  });
});

describe("/inventario", () => {
  it("enseña arriba lo que falta, con su tarea, y los insumos con sus existencias", async () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4, precio: 0.5 }, { existenciasIniciales: 1, zona: ZONA }, db);
    crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades", minimo: 1 }, { existenciasIniciales: 5, zona: ZONA }, db);
    registrarMovimiento(paja.id, { tipo: "entrada", cantidad: 0.5, motivo: "Tienda" }, ZONA, undefined, db);
    const { default: Inventario } = await import("@/app/inventario/page");
    const pagina = html(await Inventario({ searchParams: Promise.resolve({}) }));
    expect(pagina).toContain('data-lista-compra="1"');
    expect(pagina).toMatch(/<strong>Paja<\/strong>: 2,5 kg/);
    expect(pagina).toContain("unos 1,25");
    expect(pagina).toContain(`/tareas?tarea=${tareaDeCompra(paja.id, db)}#tarea-${tareaDeCompra(paja.id, db)}`);
    expect(pagina).toMatch(/data-insumo="\d+" data-falta="si"/);
    expect(pagina).toContain("Copiar la lista");
    // Marcable: una casilla por insumo y «Comprado» con lo que falta de partida.
    expect(pagina).toMatch(new RegExp(`<input type="checkbox"[^>]*data-marcar-compra="${paja.id}"`));
    expect(pagina).toContain(`data-comprado="${paja.id}"`);
    expect(pagina).toMatch(/name="cantidad"[^>]*value="2,5"/);
    expect(pagina).toContain('href="/inventario/insumos.csv"');
  });

  it("el equipo de las cajas sale solo, aparte, con lo que hay en uso y sus repuestos", async () => {
    const { guardarPieza } = await import("@/lib/composicion");
    guardarPieza(1, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb" }, undefined, db);
    const { default: Inventario } = await import("@/app/inventario/page");
    const pagina = html(await Inventario({ searchParams: Promise.resolve({}) }));
    // La caja de beforeEach se dio de alta sin pasar por la web: la página pone su equipo al día.
    const seccion = /<section id="equipo"[\s\S]*?<\/section>/.exec(pagina)?.[0] ?? "";
    expect([...seccion.matchAll(/data-equipo="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual(
      ["pieza:scd40", "pieza:sht45", "pieza:ventilador-usb", "placa:esp32"],
    );
    expect(seccion).toMatch(/<span data-en-uso="1">1<span[^>]*><span><a [^>]*href="\/estaciones\/1\/composicion">caja1<\/a>/);
    expect(seccion).toContain(">Repuestos<");
    // Sin mínimo, el equipo no se compra; y no se mezcla con los insumos.
    expect(pagina).toContain('data-lista-compra="0"');
    expect(pagina).toContain("Aún no hay insumos.");
    // Volver a pintar no duplica nada.
    await Inventario({ searchParams: Promise.resolve({}) });
    expect((db.prepare("SELECT COUNT(*) AS n FROM insumos WHERE categoria = 'equipo'").get() as { n: number }).n).toBe(4);

    // Su ficha dice en qué cajas está, llama repuestos a sus existencias y no deja retirarlo.
    const id = (db.prepare("SELECT id FROM insumos WHERE equipo = 'placa:esp32'").get() as { id: number }).id;
    const { default: Ficha } = await import("@/app/inventario/[id]/page");
    const ficha = html(await Ficha({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({}) }));
    expect(ficha).toMatch(/data-en-uso="1"><dt[^>]*>En uso<\/dt><dd[^>]*><span>1: <a href="\/estaciones\/1\/composicion">caja1<\/a>/);
    expect(ficha).toMatch(/<dt[^>]*>Repuestos<\/dt>/);
    expect(ficha).toContain("data-equipo-auto");
    expect(ficha).not.toContain('id="retirar"');
  });

  it("sin insumos, abre la lista sugerida", async () => {
    const { default: Inventario } = await import("@/app/inventario/page");
    const pagina = html(await Inventario({ searchParams: Promise.resolve({}) }));
    expect(pagina).toContain("Empezar con la lista sugerida");
    expect(pagina).toMatch(/<details id="sugeridos"[^>]*open/);
    expect(pagina).toContain('data-lista-compra="0"');
  });
});
