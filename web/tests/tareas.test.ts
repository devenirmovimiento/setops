// Tareas (src/lib/tareas.ts): apuntarlas, marcarlas hechas (y que se repitan), posponerlas,
// sus listas y resúmenes, y cómo se ven en /tareas, en un cultivo y en el panel.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearCultivo, eliminarCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  completarTarea,
  crearTarea,
  crearTareaDeMantenimiento,
  deshacerTareaHecha,
  editarTarea,
  eliminarTarea,
  fechaParaCampo,
  inicioDelDia,
  posponerTarea,
  reabrirTarea,
  resumenTareas,
  sumarDias,
  tareasHechas,
  tareasPendientes,
  textoResumenTareas,
  textoVence,
  urgencia,
} from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/tareas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (compartida.cookies.has(k) ? { value: compartida.cookies.get(k)! } : undefined),
    set: (k: string, v: string) => void compartida.cookies.set(k, v),
    delete: (k: string) => void compartida.cookies.delete(k),
  }),
  headers: async () => new Headers(),
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// Mediodía del 10 de junio de 2026 en Madrid.
const AHORA = Date.UTC(2026, 5, 10, 10, 0) / 1000;
const HOY = inicioDelDia(AHORA, ZONA);

let db: DatabaseSync;
let cultivo: number;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  cultivo = crearCultivo(1, { nombre: "Bloque A", inicio: AHORA - 3 * DIA }, db).id;
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const nueva = (titulo: string, extra: Partial<Parameters<typeof crearTarea>[0]> = {}) =>
  crearTarea({ tipo: "general", titulo, ...extra }, ZONA, AHORA, db);

describe("fechas de las tareas", () => {
  it("el día es el de la zona de la web, también en el cambio de hora", () => {
    expect(fechaParaCampo(HOY, ZONA)).toBe("2026-06-10");
    // Las 23:30 de Madrid siguen siendo el día 10 (en UTC ya son las 21:30).
    expect(inicioDelDia(Date.UTC(2026, 5, 10, 21, 30) / 1000, ZONA)).toBe(HOY);
    // Del 24 al 26 de octubre de 2026 hay un día de 25 horas.
    const antes = inicioDelDia(Date.UTC(2026, 9, 24, 10) / 1000, ZONA);
    expect(fechaParaCampo(sumarDias(antes, 2, ZONA), ZONA)).toBe("2026-10-26");
    expect(sumarDias(antes, 2, ZONA) - antes).toBe(2 * DIA + 3600);
  });

  it("urgencia y texto de cuándo toca", () => {
    const casos: [number | null, string, string][] = [
      [null, "sin_fecha", "sin fecha"],
      [HOY, "hoy", "hoy"],
      [sumarDias(HOY, 1, ZONA), "proxima", "mañana"],
      [sumarDias(HOY, 3, ZONA), "proxima", "en 3 días"],
      [sumarDias(HOY, 12, ZONA), "proxima", "el 22 jun"],
      [sumarDias(HOY, -1, ZONA), "vencida", "vencida ayer"],
      [sumarDias(HOY, -4, ZONA), "vencida", "vencida hace 4 días"],
    ];
    for (const [vence, u, texto] of casos) {
      expect(urgencia({ vence }, AHORA, ZONA)).toBe(u);
      expect(textoVence({ vence }, AHORA, ZONA)).toBe(texto);
    }
  });
});

describe("tareas", () => {
  it("apunta una tarea: la de un cultivo es también de su caja, y la fecha se guarda como día", () => {
    const t = nueva("  Revisar   contaminación ", { tipo: "cultivo", cultivo_id: cultivo, vence: AHORA + DIA });
    expect(t).toMatchObject({
      tipo: "cultivo",
      titulo: "Revisar contaminación",
      cultivo_id: cultivo,
      cultivo_nombre: "Bloque A",
      estacion_id: 1,
      estacion_nombre: "caja1",
      vence: sumarDias(HOY, 1, ZONA),
      repetir_dias: null,
      hecha_en: null,
      creada_en: AHORA,
    });
    expect(nueva("Comprar paja", { tipo: "compra", detalle: " 2 pacas " })).toMatchObject({ detalle: "2 pacas", cultivo_id: null, estacion_id: null, vence: null });
  });

  it("rechaza lo que no vale", () => {
    expect(() => nueva("   ")).toThrow(/qué hay que hacer/);
    expect(() => nueva("x".repeat(121))).toThrow(/120/);
    expect(() => crearTarea({ tipo: "otra" as never, titulo: "x" }, ZONA, AHORA, db)).toThrow(/Tipo/);
    expect(() => nueva("x", { cultivo_id: 99 })).toThrow(/cultivo no existe/);
    expect(() => nueva("x", { estacion_id: 99 })).toThrow(/estación no existe/);
    expect(() => nueva("x", { repetir_dias: 7 })).toThrow(/necesita una fecha/);
    for (const n of [0, 366, 1.5]) expect(() => nueva("x", { vence: AHORA, repetir_dias: n })).toThrow(/1 a 365/);
    expect(tareasPendientes({}, db)).toEqual([]);
  });

  it("las pendientes salen por fecha, y las sin fecha al final; se filtran por tipo, cultivo y estación", () => {
    const sin = nueva("Sin fecha");
    const lejos = nueva("Lejos", { vence: AHORA + 9 * DIA, tipo: "compra" });
    const vencida = nueva("Vencida", { vence: AHORA - 2 * DIA, estacion_id: 1, tipo: "mantenimiento" });
    const hoy = nueva("Hoy", { vence: AHORA, cultivo_id: cultivo, tipo: "cultivo" });
    expect(tareasPendientes({}, db).map((t) => t.id)).toEqual([vencida.id, hoy.id, lejos.id, sin.id]);
    expect(tareasPendientes({ tipo: "compra" }, db).map((t) => t.id)).toEqual([lejos.id]);
    expect(tareasPendientes({ cultivoId: cultivo }, db).map((t) => t.id)).toEqual([hoy.id]);
    expect(tareasPendientes({ estacionId: 1 }, db).map((t) => t.id)).toEqual([vencida.id, hoy.id]);
    const r = resumenTareas(AHORA, ZONA, db);
    expect(r).toEqual({ vencidas: 1, hoy: 1, pendientes: 4 });
    expect(textoResumenTareas(r)).toBe("4 tareas pendientes: 1 vencida y 1 para hoy");
    expect(textoResumenTareas({ vencidas: 0, hoy: 0, pendientes: 1 })).toBe("1 tarea pendiente");
    expect(textoResumenTareas({ vencidas: 2, hoy: 0, pendientes: 3 })).toBe("3 tareas pendientes: 2 vencidas");
    expect(textoResumenTareas({ vencidas: 0, hoy: 0, pendientes: 0 })).toBe("No hay tareas pendientes");
  });

  it("marcar hecha, reabrir y borrar", () => {
    const t = nueva("Limpiar la caja", { tipo: "mantenimiento", estacion_id: 1 });
    const r = completarTarea(t.id, ZONA, AHORA + 60, db)!;
    expect(r.hecha.hecha_en).toBe(AHORA + 60);
    expect(r.siguiente).toBeNull();
    expect(tareasPendientes({}, db)).toEqual([]);
    expect(tareasHechas({}, 20, db).map((x) => x.id)).toEqual([t.id]);
    // Dos veces no: ya estaba hecha.
    expect(completarTarea(t.id, ZONA, AHORA + 90, db)).toBeNull();
    expect(completarTarea(999, ZONA, AHORA, db)).toBeNull();
    expect(reabrirTarea(t.id, db)!.hecha_en).toBeNull();
    expect(tareasPendientes({}, db).map((x) => x.id)).toEqual([t.id]);
    expect(eliminarTarea(t.id, db)).toBe(true);
    expect(eliminarTarea(t.id, db)).toBe(false);
  });

  it("una que se repite: al hacerla se crea la siguiente, contando desde hoy aunque fuera con retraso", () => {
    const t = nueva("Rellenar el depósito", { tipo: "mantenimiento", estacion_id: 1, detalle: "agua destilada", vence: AHORA - 5 * DIA, repetir_dias: 7 });
    const r = completarTarea(t.id, ZONA, AHORA, db)!;
    expect(r.siguiente).toMatchObject({
      titulo: "Rellenar el depósito",
      detalle: "agua destilada",
      tipo: "mantenimiento",
      estacion_id: 1,
      repetir_dias: 7,
      hecha_en: null,
      vence: sumarDias(HOY, 7, ZONA),
    });
    expect(tareasPendientes({}, db).map((x) => x.id)).toEqual([r.siguiente!.id]);
    expect(tareasHechas({}, 20, db).map((x) => x.id)).toEqual([t.id]);
  });

  describe("deshacerTareaHecha («Deshacer» del aviso de una tarea hecha)", () => {
    const quedan = () => db.prepare("SELECT id FROM tareas ORDER BY id").all().map((f) => Number((f as { id: number }).id));

    it("una que no se repite: la reabre", () => {
      const t = nueva("Limpiar la caja");
      completarTarea(t.id, ZONA, AHORA, db);
      const r = deshacerTareaHecha(t.id, null, ZONA, db);
      expect(r.reabierta).toMatchObject({ id: t.id, hecha_en: null });
      expect(r.siguiente).toBe("ninguna");
      expect(tareasPendientes({}, db).map((x) => x.id)).toEqual([t.id]);
    });

    it("una que se repite: la reabre y quita la siguiente que no ha tocado nadie", () => {
      const t = nueva("Rellenar el depósito", { tipo: "mantenimiento", estacion_id: 1, vence: AHORA - 2 * DIA, repetir_dias: 7 });
      const { siguiente } = completarTarea(t.id, ZONA, AHORA, db)!;
      const r = deshacerTareaHecha(t.id, siguiente!.id, ZONA, db);
      expect(r.siguiente).toBe("quitada");
      expect(r.reabierta).toMatchObject({ id: t.id, hecha_en: null, vence: t.vence });
      // Borrada del todo: ni pendiente ni en la papelera.
      expect(quedan()).toEqual([t.id]);
      // Y al volver a hacerla se crea otra vez.
      expect(completarTarea(t.id, ZONA, AHORA + 60, db)!.siguiente).not.toBeNull();
    });

    it("si la siguiente se cambió, la reabre sin quitarla y lo dice", () => {
      const cambios: [string, (id: number) => void][] = [
        ["otra fecha", (id) => posponerTarea(id, 3, ZONA, AHORA, db)],
        ["otro título", (id) => editarTarea(id, { tipo: "general", titulo: "Regar mucho", vence: sumarDias(HOY, 2, ZONA), repetir_dias: 2 }, ZONA, db)],
        ["ya hecha", (id) => completarTarea(id, ZONA, AHORA + 30, db)],
      ];
      for (const [que, cambiar] of cambios) {
        const t = nueva("Regar", { vence: HOY, repetir_dias: 2 });
        const { siguiente } = completarTarea(t.id, ZONA, AHORA, db)!;
        cambiar(siguiente!.id);
        const r = deshacerTareaHecha(t.id, siguiente!.id, ZONA, db);
        expect(r.siguiente, que).toBe("tocada");
        expect(r.reabierta?.hecha_en, que).toBeNull();
        expect(quedan(), que).toContain(siguiente!.id);
      }
    });

    it("si la siguiente ya está en la papelera, la deja allí y solo reabre", () => {
      const t = nueva("Regar", { vence: HOY, repetir_dias: 2 });
      const { siguiente } = completarTarea(t.id, ZONA, AHORA, db)!;
      eliminarTarea(siguiente!.id, db, AHORA);
      const r = deshacerTareaHecha(t.id, siguiente!.id, ZONA, db);
      expect(r.siguiente).toBe("ninguna");
      expect(r.reabierta?.hecha_en).toBeNull();
      expect(quedan()).toContain(siguiente!.id);
    });

    it("no toca nada si la tarea ya no está hecha, si no existe o si el id de la siguiente es de otra", () => {
      const t = nueva("Regar", { vence: HOY, repetir_dias: 2 });
      const { siguiente } = completarTarea(t.id, ZONA, AHORA, db)!;
      reabrirTarea(t.id, db);
      expect(deshacerTareaHecha(t.id, siguiente!.id, ZONA, db)).toEqual({ reabierta: null, siguiente: "ninguna" });
      expect(deshacerTareaHecha(999, null, ZONA, db)).toEqual({ reabierta: null, siguiente: "ninguna" });
      expect(quedan()).toContain(siguiente!.id);
      // Un id de siguiente que es de otra tarea cualquiera: no la borra.
      const otra = nueva("Comprar grano");
      const u = nueva("Girar", { vence: HOY, repetir_dias: 3 });
      completarTarea(u.id, ZONA, AHORA, db);
      expect(deshacerTareaHecha(u.id, otra.id, ZONA, db).siguiente).toBe("tocada");
      expect(quedan()).toContain(otra.id);
    });
  });

  it("posponer: desde hoy si estaba vencida o sin fecha; desde su fecha si era futura", () => {
    const vencida = nueva("Vencida", { vence: AHORA - 4 * DIA });
    const futura = nueva("Futura", { vence: AHORA + 3 * DIA });
    const sin = nueva("Sin fecha");
    expect(posponerTarea(vencida.id, 1, ZONA, AHORA, db)!.vence).toBe(sumarDias(HOY, 1, ZONA));
    expect(posponerTarea(futura.id, 7, ZONA, AHORA, db)!.vence).toBe(sumarDias(HOY, 10, ZONA));
    expect(posponerTarea(sin.id, 7, ZONA, AHORA, db)!.vence).toBe(sumarDias(HOY, 7, ZONA));
    expect(() => posponerTarea(sin.id, 0, ZONA, AHORA, db)).toThrow(/1 a 365/);
    completarTarea(sin.id, ZONA, AHORA, db);
    expect(posponerTarea(sin.id, 1, ZONA, AHORA, db)).toBeNull();
  });

  describe("editarTarea", () => {
    const editar = (id: number, cambios: Partial<Parameters<typeof editarTarea>[1]> = {}) =>
      editarTarea(id, { tipo: "general", titulo: "x", ...cambios }, ZONA, db);

    it("cambia título, tipo, detalle, fecha, repetición, cultivo y estación, con la validación de apuntarla", () => {
      const t = nueva("Regar", { detalle: "poco" });
      const e = editar(t.id, {
        tipo: "cultivo",
        titulo: "  Rehidratar   el bloque ",
        detalle: " 12 h en agua ",
        vence: AHORA + 2 * DIA,
        repetir_dias: 5,
        cultivo_id: cultivo,
      })!;
      expect(e).toMatchObject({
        id: t.id,
        tipo: "cultivo",
        titulo: "Rehidratar el bloque",
        detalle: "12 h en agua",
        vence: sumarDias(HOY, 2, ZONA),
        repetir_dias: 5,
        cultivo_id: cultivo,
        // La de un cultivo es también de su caja, como al apuntarla.
        estacion_id: 1,
        creada_en: AHORA,
        hecha_en: null,
      });
      // Y se quita lo que sobra: sin fecha, sin repetición y sin vínculo.
      expect(editar(t.id, { titulo: "Regar" })).toMatchObject({ tipo: "general", vence: null, repetir_dias: null, cultivo_id: null, estacion_id: null, detalle: "" });
      expect(tareasPendientes({}, db).map((x) => x.id)).toEqual([t.id]);
    });

    it("rechaza lo que no vale y deja la tarea como estaba", () => {
      const t = nueva("Regar", { vence: AHORA });
      expect(() => editar(t.id, { titulo: "  " })).toThrow(/qué hay que hacer/);
      expect(() => editar(t.id, { titulo: "x".repeat(121) })).toThrow(/120/);
      expect(() => editar(t.id, { tipo: "otra" as never })).toThrow(/Tipo/);
      expect(() => editar(t.id, { cultivo_id: 99 })).toThrow(/cultivo no existe/);
      expect(() => editar(t.id, { repetir_dias: 7 })).toThrow(/necesita una fecha/);
      expect(() => editar(t.id, { vence: AHORA, repetir_dias: 0 })).toThrow(/1 a 365/);
      expect(tareasPendientes({}, db)[0]).toMatchObject({ titulo: "Regar", tipo: "general", vence: HOY, repetir_dias: null });
    });

    it("no edita una hecha, una borrada ni una que no existe", () => {
      const hecha = nueva("Hecha");
      completarTarea(hecha.id, ZONA, AHORA, db);
      expect(editar(hecha.id, { titulo: "Otra" })).toBeNull();
      expect(tareasHechas({}, 20, db)[0].titulo).toBe("Hecha");
      const borrada = nueva("Borrada");
      eliminarTarea(borrada.id, db);
      expect(editar(borrada.id, { titulo: "Otra" })).toBeNull();
      expect(db.prepare("SELECT titulo FROM tareas WHERE id = ?").get(borrada.id)).toEqual({ titulo: "Borrada" });
      expect(editar(999, { titulo: "Otra" })).toBeNull();
    });

    it("la de una receta o de un mantenimiento solo cambia título, detalle y fecha, y no pierde su vínculo", () => {
      const receta = nueva("Abrir la bolsa", {
        tipo: "cultivo",
        cultivo_id: cultivo,
        vence: AHORA,
        repetir_dias: 3,
        fase: "Fructificación",
        programacion_id: 42,
      });
      const e = editar(receta.id, { tipo: "compra", titulo: "Abrir la bolsa por arriba", detalle: "con tijera", vence: AHORA + DIA, repetir_dias: null, cultivo_id: null })!;
      expect(e).toMatchObject({
        titulo: "Abrir la bolsa por arriba",
        detalle: "con tijera",
        vence: sumarDias(HOY, 1, ZONA),
        tipo: "cultivo",
        cultivo_id: cultivo,
        estacion_id: 1,
        repetir_dias: 3,
        fase: "Fructificación",
        programacion_id: 42,
      });
      const { tarea: aviso } = crearTareaDeMantenimiento(1, "filtro", "Cambiar el filtro HEPA", "", ZONA, AHORA, db)!;
      const m = editar(aviso.id, { tipo: "general", titulo: "Cambiar el filtro (el de repuesto)", estacion_id: null })!;
      expect(m).toMatchObject({ titulo: "Cambiar el filtro (el de repuesto)", tipo: "mantenimiento", estacion_id: 1, mantenimiento: "filtro" });
      // Sigue siendo la tarea de su aviso: no se crea otra.
      expect(crearTareaDeMantenimiento(1, "filtro", "Cambiar el filtro HEPA", "", ZONA, AHORA, db)).toMatchObject({ creada: false, tarea: { id: aviso.id } });
    });
  });

  it("al borrar un cultivo se van sus tareas; las demás siguen", () => {
    nueva("Del cultivo", { cultivo_id: cultivo });
    const otra = nueva("De la caja", { estacion_id: 1 });
    eliminarCultivo(cultivo, db);
    expect(tareasPendientes({}, db).map((t) => t.id)).toEqual([otra.id]);
  });
});

describe("las tareas en pantalla", () => {
  const ahora = () => Math.floor(Date.now() / 1000);
  // La página usa la zona de la web (SETOPS_TZ o la del sistema): las tareas, la misma, o
  // «hoy» sería otro día según dónde corra el test.
  const zona = zonaHoraria();
  const pagina = async (tipo?: string) => {
    const { default: Tareas } = await import("@/app/tareas/page");
    return renderToStaticMarkup(createElement("div", null, (await Tareas({ searchParams: Promise.resolve({ tipo }) })) as ReactNode));
  };

  it("/tareas agrupa por cuándo tocan, filtra por tipo y enseña las hechas plegadas", async () => {
    const vencida = crearTarea({ tipo: "compra", titulo: "Comprar <paja>", vence: ahora() - 3 * DIA, detalle: "2 pacas" }, zona, ahora(), db);
    crearTarea({ tipo: "cultivo", titulo: "Cosechar", cultivo_id: cultivo, vence: ahora(), repetir_dias: 3 }, zona, ahora(), db);
    crearTarea({ tipo: "general", titulo: "Ordenar" }, zona, ahora(), db);
    const hecha = crearTarea({ tipo: "general", titulo: "Ya hecha" }, zona, ahora(), db);
    completarTarea(hecha.id, zona, ahora(), db);

    const html = await pagina();
    expect(html).toContain("<h1>Tareas</h1>");
    expect(html).toContain("3 tareas pendientes: 1 vencida y 1 para hoy");
    expect([...html.matchAll(/data-grupo-tareas="([a-z_]+)"/g)].map((m) => m[1])).toEqual(["vencida", "hoy", "sin_fecha"]);
    // El título va escapado; la vencida lleva su urgencia y su detalle.
    expect(html).toContain("Comprar &lt;paja&gt;");
    expect(html).toMatch(new RegExp(`data-tarea="${vencida.id}" data-urgencia="vencida" data-tipo="compra"`));
    expect(html).toContain("vencida hace 3 días");
    expect(html).toContain("2 pacas");
    // La del cultivo enlaza a él y dice que se repite.
    expect(html).toMatch(new RegExp(`href="/cultivos/${cultivo}"[\\s\\S]{0,200}cada 3 días`));
    expect(html).toContain('aria-label="Marcar como hecha: Cosechar"');
    // Filtros con su cuenta, y las hechas, plegadas.
    expect(html).toContain('href="/tareas?tipo=compra">Compra (1)</a>');
    expect(html).toMatch(/<details id="hechas"[^>]*><summary>Hechas \(1\)/);
    expect(html).toMatch(new RegExp(`<tr[^>]*data-tarea="${hecha.id}" data-urgencia="hecha" data-tipo="general"`));
    expect(html).toContain('aria-label="Volver a dejar pendiente: Ya hecha"');
    expect(html).toContain('data-formulario="tarea"');

    const compras = await pagina("compra");
    expect([...compras.matchAll(/data-tarea="(\d+)" data-urgencia="(?!hecha)/g)].map((m) => Number(m[1]))).toEqual([vencida.id]);
    expect(compras).toMatch(/aria-current="page"[^>]*data-filtro="compra"|data-filtro="compra"[^>]*aria-current="page"/);
    // Un tipo que no existe es «todas».
    expect(await pagina("nada")).toContain("3 tareas pendientes");
  });

  it("«Editar» del menú abre el panel derecho con el formulario relleno; el de una de receta no deja cambiar el tipo", async () => {
    const t = crearTarea({ tipo: "compra", titulo: "Comprar paja", detalle: "2 pacas", vence: ahora() + 2 * DIA, repetir_dias: 14 }, zona, ahora(), db);
    const receta = crearTarea({ tipo: "cultivo", titulo: "Abrir la bolsa", cultivo_id: cultivo, fase: "Fructificación", programacion_id: 7 }, zona, ahora(), db);
    const { default: Tareas } = await import("@/app/tareas/page");
    const conPanel = async (panel: string) =>
      renderToStaticMarkup(createElement("div", null, (await Tareas({ searchParams: Promise.resolve({ panel }) })) as ReactNode));

    const sinPanel = await pagina();
    expect(sinPanel).toContain(`href="/tareas?panel=editar-tarea-${t.id}"`);
    expect(sinPanel).toContain('aria-label="Editar la tarea: Comprar paja"');
    expect(sinPanel).not.toContain('data-formulario="editar-tarea"');

    const html = await conPanel(`editar-tarea-${t.id}`);
    expect(html).toContain(`data-panel="editar-tarea-${t.id}"`);
    const form = /<form[^>]*data-formulario="editar-tarea"[\s\S]*?<\/form>/.exec(html)![0];
    expect(form).toContain(`name="id" value="${t.id}"`);
    expect(form).toContain('name="volver" value="/tareas"');
    expect(form).toMatch(/name="titulo"[^>]*value="Comprar paja"/);
    expect(form).toMatch(/<option value="compra" selected="">/);
    expect(form).toContain(`name="vence" value="${fechaParaCampo(t.vence!, zona)}"`);
    expect(form).toMatch(/name="repetir_dias"[^>]*value="14"/);
    expect(form).toContain(">2 pacas</textarea>");
    expect(form).toContain("Guardar los cambios");

    const vinculada = /<form[^>]*data-formulario="editar-tarea"[\s\S]*?<\/form>/.exec(await conPanel(`editar-tarea-${receta.id}`))![0];
    expect(vinculada).toContain("data-tarea-vinculada");
    expect(vinculada).toContain("de la fase «Fructificación» de su receta");
    expect(vinculada).toContain('type="hidden" name="tipo" value="cultivo"');
    expect(vinculada).not.toContain("<select");
    expect(vinculada).not.toContain("repetir_dias");

    // Una hecha no se edita: no hay panel.
    completarTarea(t.id, zona, ahora(), db);
    expect(await conPanel(`editar-tarea-${t.id}`)).not.toContain("data-panel=");
  });

  it("sin tareas lo dice", async () => {
    const html = await pagina();
    expect(html).toContain("No hay tareas pendientes.");
    expect(html).not.toContain("tareas-hechas");
  });
});

describe("la acción «Posponer» (src/app/tareas/acciones.ts)", () => {
  const datos = (campos: Record<string, string>) => {
    const d = new FormData();
    for (const [k, v] of Object.entries(campos)) d.set(k, v);
    return d;
  };
  const aviso = async () => {
    const { leerAviso, COOKIE_AVISO } = await import("@/lib/aviso-temporal");
    return leerAviso(compartida.cookies.get(COOKIE_AVISO));
  };

  it("con unos días que no valen no pospone y deja un aviso de error", async () => {
    const { posponer } = await import("@/app/tareas/acciones");
    const t = nueva("Regar", { vence: HOY });
    for (const dias of ["0", "366", "1.5", "abc", ""]) {
      compartida.cookies.clear();
      await posponer(datos({ id: String(t.id), dias }));
      expect(await aviso(), `días «${dias}»`).toMatchObject({ texto: "No se ha pospuesto: Se puede posponer de 1 a 365 días.", error: true });
    }
    expect(tareasPendientes({}, db).find((x) => x.id === t.id)!.vence).toBe(HOY);
  });

  it("con unos días que valen pospone y no deja ningún aviso", async () => {
    const { posponer } = await import("@/app/tareas/acciones");
    const t = nueva("Regar", { vence: HOY });
    await posponer(datos({ id: String(t.id), dias: "1" }));
    expect(await aviso()).toBeNull();
    expect(tareasPendientes({}, db).find((x) => x.id === t.id)!.vence).toBeGreaterThan(HOY);
  });
});

describe("las acciones «Hecha» y «Deshacer» (src/app/tareas/acciones.ts)", () => {
  const datos = (campos: Record<string, string>) => {
    const d = new FormData();
    for (const [k, v] of Object.entries(campos)) d.set(k, v);
    return d;
  };
  const aviso = async () => {
    const { leerAviso, COOKIE_AVISO } = await import("@/lib/aviso-temporal");
    return leerAviso(compartida.cookies.get(COOKIE_AVISO));
  };
  const crearAhora = (titulo: string, extra: Partial<Parameters<typeof crearTarea>[0]> = {}) =>
    crearTarea({ tipo: "general", titulo, ...extra }, zonaHoraria(), Math.floor(Date.now() / 1000), db);

  it("marcarla hecha deja el aviso con «Deshacer», y deshacer la reabre y quita la siguiente", async () => {
    const { completar, deshacerHecha } = await import("@/app/tareas/acciones");
    const t = crearAhora("Regar", { repetir_dias: 2, vence: Math.floor(Date.now() / 1000) });
    await completar(datos({ id: String(t.id) }));
    const hecho = await aviso();
    const siguiente = tareasPendientes({}, db)[0];
    expect(siguiente.id).not.toBe(t.id);
    expect(hecho).toMatchObject({ texto: "Hecha: «Regar».", deshacer: { tipo: "tarea_hecha", id: t.id, siguiente: siguiente.id } });
    await deshacerHecha(datos({ id: String(t.id), siguiente: String(siguiente.id) }));
    expect(await aviso()).toMatchObject({ texto: "Reabierta: «Regar». Se ha quitado la siguiente repetición." });
    expect(tareasPendientes({}, db).map((x) => x.id)).toEqual([t.id]);
  });

  it("si la siguiente se cambió, reabre sin quitarla y lo dice; dos veces, avisa de que ya no está hecha", async () => {
    const { completar, deshacerHecha } = await import("@/app/tareas/acciones");
    const t = crearAhora("Regar", { repetir_dias: 2, vence: Math.floor(Date.now() / 1000) });
    await completar(datos({ id: String(t.id) }));
    const siguiente = (await aviso())!.deshacer as { siguiente: number };
    posponerTarea(siguiente.siguiente, 1, zonaHoraria(), Math.floor(Date.now() / 1000), db);
    const pedido = datos({ id: String(t.id), siguiente: String(siguiente.siguiente) });
    await deshacerHecha(pedido);
    expect((await aviso())!.texto).toBe("Reabierta: «Regar». La siguiente repetición ya se había cambiado y se queda: bórrala si sobra.");
    expect(tareasPendientes({}, db)).toHaveLength(2);
    await deshacerHecha(pedido);
    expect(await aviso()).toMatchObject({ texto: "No se ha reabierto: esa tarea ya no está hecha.", error: true });
  });

  it("la de un aviso de mantenimiento sale sin «Deshacer»: reabrirla no quitaría el mantenimiento apuntado", async () => {
    const { completarConMantenimiento } = await import("@/app/tareas/acciones");
    const t = crearAhora("Rellenar el depósito", { tipo: "mantenimiento", estacion_id: 1, mantenimiento: "deposito" });
    await completarConMantenimiento(datos({ id: String(t.id) }));
    const a = await aviso();
    expect(a?.texto).toBe("Hecha: «Rellenar el depósito». Mantenimiento apuntado.");
    expect(a?.deshacer).toBeUndefined();
  });
});
