// Acciones rápidas del móvil (src/lib/acciones-rapidas.ts): qué acciones hay, sobre qué cultivo
// o caja se hacen (la del contexto, la única, o elegir con la última usada primero), el botón
// fijo y su hoja, la navegación de abajo con «Más», y la página /rapido con cada acción.

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ ruta: "/", cookie: undefined as string | undefined }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => estado.ruta,
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "setops_rapido" && estado.cookie ? { value: estado.cookie } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/recolector", async (original) => ({
  ...(await original<typeof import("@/lib/recolector")>()),
  recolector: () => ({
    vivo: () => undefined,
    instantanea: async (estacion: { id: number }) => ({
      vivo: {
        estacionId: estacion.id,
        estado: { pausa: { activa: false, restante_s: 0 } },
        consignas: null,
        ultimaRespuesta: Date.now(),
        consignasLeidas: null,
        ultimoIntento: Date.now(),
        error: null,
      },
      conexion: "conectada",
      avisos: [],
      ahora: Date.now(),
    }),
  }),
}));

const {
  ACCIONES_RAPIDAS,
  accionesDisponibles,
  codificarUltimos,
  contextoDeRuta,
  destinoInferior,
  elegir,
  enlaceRapido,
  leerId,
  leerUltimos,
  mantenimientosRapidos,
  mensajeHecho,
  ordenarPreferidos,
  enAccionesRapidas,
} = await import("@/lib/acciones-rapidas");
const { BotonAccionRapida } = await import("@/app/componentes/boton-accion-rapida");
const { NavegacionInferior } = await import("@/app/componentes/navegacion-inferior");
const { default: Rapido } = await import("@/app/rapido/page");
const { guardarEstacion } = await import("@/lib/estaciones");
const { crearCultivo } = await import("@/lib/cultivos");
const { crearTarea } = await import("@/lib/tareas");
const { guardarDuracionDeposito } = await import("@/lib/mantenimiento");
const { db } = await import("@/lib/db");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

const pintar = (nodo: ReactNode) => renderToStaticMarkup(createElement("div", null, nodo));
const pagina = async (p: Record<string, string> = {}) => pintar(await Rapido({ searchParams: Promise.resolve(p) }));

describe("acciones rápidas: lógica", () => {
  it("hay nueve acciones; «Rellené el depósito» y «Encender la luz», solo si alguna caja tiene con qué", () => {
    expect(ACCIONES_RAPIDAS.map((a) => a.id)).toEqual(["anotar", "foto", "cosecha", "medida", "tarea", "compra", "luz", "pausa", "deposito"]);
    expect(accionesDisponibles(false, false).map((a) => a.id)).toEqual(["anotar", "foto", "cosecha", "medida", "tarea", "compra", "pausa"]);
    expect(accionesDisponibles(false, true).map((a) => a.id)).toContain("luz");
    expect(accionesDisponibles(true, false).map((a) => a.id)).toContain("deposito");
  });

  it("los mantenimientos de un toque: la limpieza del depósito, solo con atomizadores, y con su relleno si se lleva la cuenta", () => {
    const de = (conDeposito: boolean, conAtomizadores: boolean) => mantenimientosRapidos({ conDeposito, conAtomizadores });
    expect(de(true, true)[0]).toEqual({ tipo: "deposito", texto: "Rellené el depósito" });
    expect(de(true, true).map((m) => m.tipo)).toEqual(["deposito", "limpieza_deposito", "filtro", "discos", "limpieza"]);
    expect(de(true, true).filter((m) => m.conRelleno).map((m) => m.tipo)).toEqual(["limpieza_deposito"]);
    expect(de(false, true)[0]).toEqual({ tipo: "limpieza_deposito", texto: "Vacié y limpié el depósito" });
    expect(de(false, false).map((m) => m.tipo)).toEqual(["filtro", "discos", "limpieza"]);
  });

  it("el contexto sale de la página: un cultivo (también desde su QR) o una caja", () => {
    expect(contextoDeRuta("/cultivos/3")).toEqual({ cultivo: 3 });
    expect(contextoDeRuta("/cultivos/3/diario")).toEqual({ cultivo: 3 });
    expect(contextoDeRuta("/cultivos/3?desde=qr")).toEqual({ cultivo: 3 });
    expect(contextoDeRuta("/estaciones/2/mantenimiento")).toEqual({ estacion: 2 });
    for (const r of ["/", "/cultivos", "/cultivos/nuevo", "/tareas", null, undefined]) expect(contextoDeRuta(r)).toEqual({});
    expect(enlaceRapido()).toBe("/rapido");
    expect(enlaceRapido("foto", { cultivo: 3 })).toBe("/rapido?accion=foto&cultivo=3");
    expect(enlaceRapido("pausa", { estacion: 2 })).toBe("/rapido?accion=pausa&estacion=2");
    expect([leerId("4"), leerId("0"), leerId("x"), leerId(undefined), leerId(["5", "6"])]).toEqual([4, undefined, undefined, undefined, 5]);
  });

  it("la cookie recuerda el último cultivo y la última caja, y lo nuevo pisa lo anterior", () => {
    expect(leerUltimos("c3-e1")).toEqual({ cultivo: 3, estacion: 1 });
    expect(leerUltimos("c3-")).toEqual({ cultivo: 3 });
    expect(leerUltimos("-e1")).toEqual({ estacion: 1 });
    for (const v of [undefined, "", "basura", "c-e", "e1-c3"]) expect(leerUltimos(v)).toEqual({});
    expect(codificarUltimos({ cultivo: 3, estacion: 1 }, { estacion: 2 })).toBe("c3-e2");
    expect(codificarUltimos({}, { cultivo: 7 })).toBe("c7-");
  });

  it("elegir: el pedido; si solo hay uno, ese; si hay varios, la lista con los preferidos delante", () => {
    const tres = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(elegir(tres, 2)).toEqual({ tipo: "elegido", opcion: { id: 2 } });
    expect(elegir([{ id: 9 }], undefined)).toEqual({ tipo: "elegido", opcion: { id: 9 } });
    expect(elegir([], 4)).toEqual({ tipo: "ninguno" });
    // Un pedido que ya no existe (un cultivo cerrado) no vale: se pregunta.
    expect(elegir(tres, 8, [3])).toEqual({ tipo: "elegir", opciones: [{ id: 3 }, { id: 1 }, { id: 2 }] });
    expect(ordenarPreferidos(tres, [undefined, 2, 3]).map((o) => o.id)).toEqual([2, 3, 1]);
  });

  it("la confirmación dice dónde, sin repetir lo que dice el servidor", () => {
    expect(mensajeHecho("anotar", "Bloque A", "Anotado en el diario.")).toBe("Anotado en Bloque A.");
    expect(mensajeHecho("foto", "Bloque A", "Anotado en el diario con 1 foto.")).toBe("Foto guardada en Bloque A.");
    expect(mensajeHecho("cosecha", "Bloque A", "Anotado en el diario. Pasa a «Reposo».")).toBe("Cosecha apuntada en Bloque A. Pasa a «Reposo».");
  });

  it("la navegación de abajo marca uno de sus cuatro destinos, o ninguno si es de «Más»", () => {
    expect(destinoInferior("/")).toBe("panel");
    expect(destinoInferior("/tareas")).toBe("tareas");
    expect(destinoInferior("/cultivos/3/diario")).toBe("cultivos");
    expect(destinoInferior("/estaciones/1/historico")).toBe("estaciones");
    expect(destinoInferior("/graficas")).toBe("estaciones");
    expect(destinoInferior("/recetas")).toBeNull();
    expect(enAccionesRapidas("/rapido")).toBe(true);
    expect(enAccionesRapidas("/rapidos")).toBe(false);
  });
});

describe("botón de acción y navegación de abajo", () => {
  it("el botón es un enlace a /rapido (sin JavaScript) con el cultivo de la página, y la hoja lleva las acciones", () => {
    estado.ruta = "/cultivos/5";
    const html = pintar(createElement(BotonAccionRapida, { hayDeposito: false, hayLuces: false }));
    expect(html).toMatch(/<a href="\/rapido\?cultivo=5"[^>]*data-boton-accion/);
    expect(html).toMatch(/<dialog [^>]*aria-labelledby="titulo-hoja-acciones"/);
    for (const a of ["anotar", "foto", "cosecha", "medida", "tarea", "compra", "pausa"]) {
      expect(html).toContain(`href="/rapido?accion=${a}&amp;cultivo=5"`);
    }
    expect(html).not.toContain('data-accion="deposito"');
    expect(html).not.toContain('data-accion="luz"');
    const completa = pintar(createElement(BotonAccionRapida, { hayDeposito: true, hayLuces: true }));
    expect(completa).toContain('data-accion="deposito"');
    expect(completa).toContain('href="/rapido?accion=luz&amp;cultivo=5"');
    estado.ruta = "/rapido";
    // Ahí la lista ya es la página: el botón es el enlace a ella, marcado, y no abre la hoja.
    const enRapido = pintar(createElement(BotonAccionRapida, { hayDeposito: true, hayLuces: true }));
    expect(enRapido).toMatch(/<a href="\/rapido"[^>]*aria-current="page"[^>]*data-boton-accion/);
    expect(enRapido).not.toContain("aria-haspopup");
  });

  it("cuatro destinos, el «+» en medio y «Más», que es la etiqueta de la casilla de la barra", () => {
    estado.ruta = "/tareas";
    const html = pintar(createElement(NavegacionInferior, { hayDeposito: false, hayLuces: false, insigniaTareas: { texto: "2", etiqueta: "2 tareas: 2 para hoy", urgente: false } }));
    expect([...html.matchAll(/data-destino="([^"]+)"/g)].map((m) => m[1])).toEqual(["panel", "tareas", "cultivos", "estaciones", "mas"]);
    // El «+» va dentro de la barra, entre Tareas y Cultivos.
    expect(html.indexOf("data-boton-accion")).toBeGreaterThan(html.indexOf('data-destino="tareas"'));
    expect(html.indexOf("data-boton-accion")).toBeLessThan(html.indexOf('data-destino="cultivos"'));
    expect(html).toMatch(/<a [^>]*href="\/tareas"[^>]*aria-current="page"[^>]*data-destino="tareas"|<a [^>]*aria-current="page"[^>]*href="\/tareas"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain("2 tareas: 2 para hoy");
    expect(html).toMatch(/<label for="menu-abierto"[^>]*data-destino="mas">[\s\S]*Más<\/span><\/label>/);
  });
});

describe("página /rapido", () => {
  let caja1: { id: number };
  let caja2: { id: number };
  let bloqueA: { id: number };
  let bloqueB: { id: number };

  beforeEach(() => {
    db().exec("DELETE FROM tareas; DELETE FROM anotaciones; DELETE FROM programaciones; DELETE FROM cultivos; DELETE FROM estaciones;");
    estado.cookie = undefined;
    caja1 = guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual").estacion;
    caja2 = guardarEstacion(new EstacionSimulada({ nombre: "caja2" }).info(), "10.0.0.10", "manual").estacion;
    const ayer = Math.floor(Date.now() / 1000) - 86_400;
    bloqueA = crearCultivo(caja1.id, { nombre: "Bloque A", inicio: ayer });
    bloqueB = crearCultivo(caja2.id, { nombre: "Bloque B", inicio: ayer });
  });

  it("sin acción, la lista de acciones (lo que abre el botón sin JavaScript), con el contexto en los enlaces", async () => {
    const html = await pagina({ cultivo: String(bloqueA.id) });
    expect(html).toContain("<h1>Acciones rápidas</h1>");
    expect([...html.matchAll(/data-accion="([^"]+)"/g)].map((m) => m[1])).toEqual(["anotar", "foto", "cosecha", "medida", "tarea", "compra", "pausa"]);
    expect(html).toContain(`href="/rapido?accion=cosecha&amp;cultivo=${bloqueA.id}"`);
    guardarDuracionDeposito(caja1.id, 40);
    expect(await pagina()).toContain('data-accion="deposito"');
  });

  it("con varios cultivos pregunta en cuál, con botones grandes y el último usado primero", async () => {
    let html = await pagina({ accion: "anotar" });
    expect(html).toContain("¿En qué cultivo?");
    const opciones = (h: string) => [...h.matchAll(/data-opcion="(\d+)"/g)].map((m) => Number(m[1]));
    expect(new Set(opciones(html))).toEqual(new Set([bloqueA.id, bloqueB.id]));
    estado.cookie = `c${bloqueB.id}-`;
    html = await pagina({ accion: "anotar" });
    expect(opciones(html)[0]).toBe(bloqueB.id);
    expect(html).toContain(`href="/rapido?accion=anotar&amp;cultivo=${bloqueA.id}"`);
    expect(html).not.toContain("<form");
  });

  it("desde un cultivo (o su caja con un solo cultivo) ya está elegido: la acción entera en una pantalla", async () => {
    for (const p of [{ cultivo: String(bloqueA.id) }, { estacion: String(caja1.id) }] as Record<string, string>[]) {
      const html = await pagina({ accion: "anotar", ...p });
      expect(html).toContain(`data-sobre-cultivo="${bloqueA.id}"`);
      expect(html).toContain('data-accion-rapida="anotar"');
      expect(html).toContain('value="incidencia"');
      expect(html).toContain("Otro cultivo");
    }
  });

  it("foto: la cámara directamente; cosecha: peso y oleada con teclado numérico", async () => {
    const foto = await pagina({ accion: "foto", cultivo: String(bloqueA.id) });
    expect(foto).toMatch(/<input id="fotos-anotacion"[^>]*capture="environment"[^>]*required[^>]*name="fotos"/);
    expect(foto).toContain("Hacer la foto");
    const cosecha = await pagina({ accion: "cosecha", cultivo: String(bloqueA.id) });
    expect(cosecha).toMatch(/<input (?=[^>]*id="peso-rapido")(?=[^>]*inputMode="decimal")(?=[^>]*\srequired)(?=[^>]*name="peso_g")/);
    const oleada = /<input [^>]*id="oleada-rapido"[^>]*>/.exec(cosecha)?.[0] ?? "";
    expect(oleada).toContain('inputMode="numeric"');
    expect(oleada).toContain('value="1"');
    expect(oleada).toContain('name="oleada"');
  });

  it("con un solo cultivo no pregunta", async () => {
    db().prepare("DELETE FROM cultivos WHERE id = ?").run(bloqueB.id);
    const html = await pagina({ accion: "cosecha" });
    expect(html).toContain(`data-sobre-cultivo="${bloqueA.id}"`);
    expect(html).not.toContain("Otro cultivo");
  });

  it("pausar la caja: elige caja (la del cultivo del que se viene ya va elegida) y usa la pausa de siempre", async () => {
    let html = await pagina({ accion: "pausa" });
    expect(html).toContain("¿Qué caja?");
    expect(html).toContain("Bloque A");
    html = await pagina({ accion: "pausa", cultivo: String(bloqueB.id) });
    expect(html).toContain(`data-sobre-estacion="${caja2.id}"`);
    expect(html).toMatch(/<form [^>]*data-pausa="(activa|no)"/);
    expect(html).toContain("Pausar 10 min");
  });

  it("rellené el depósito: el botón grande si la caja lo tiene apuntado, y los otros mantenimientos debajo", async () => {
    guardarDuracionDeposito(caja1.id, 40);
    const html = await pagina({ accion: "deposito", estacion: String(caja1.id) });
    expect(html).toMatch(/<button (?=[^>]*type="submit")(?=[^>]*value="deposito")[^>]*>Rellené el depósito<\/button>/);
    expect(html).toContain('value="filtro"');
    const sin = await pagina({ accion: "deposito", estacion: String(caja2.id) });
    expect(sin).not.toContain('value="deposito"');
    // Vaciarlo y limpiarlo, en las dos; apuntar también el relleno, solo donde se lleva la cuenta.
    expect(html).toMatch(/<button (?=[^>]*name="tipo")(?=[^>]*value="limpieza_deposito")[^>]*>Vacié y limpié el depósito<\/button>/);
    expect(html).toMatch(/<button (?=[^>]*form="mantenimiento-con-relleno")(?=[^>]*name="con_relleno")(?=[^>]*value="1")[^>]*>Lo vacié, lo limpié y lo rellené<\/button>/);
    const aparte = /<form [^>]*id="mantenimiento-con-relleno"[^>]*>([\s\S]*?)<\/form>/.exec(html)?.[1] ?? "";
    expect(aparte).toContain('name="tipo" value="limpieza_deposito"');
    expect(aparte).toContain(`name="estacion_id" value="${caja1.id}"`);
    expect(sin).toContain('value="limpieza_deposito"');
    expect(sin).not.toContain("con_relleno");
    // Sin ninguna caja con depósito, la acción no se ofrece: vuelve a la lista.
    guardarDuracionDeposito(caja1.id, null);
    expect(await pagina({ accion: "deposito" })).toContain("<h1>Acciones rápidas</h1>");
  });

  it("tarea hecha: las vencidas y las de hoy, cada una con su botón, y no las de otro día", async () => {
    const zona = "Europe/Madrid";
    const ahora = Math.floor(Date.now() / 1000);
    crearTarea({ tipo: "cultivo", titulo: "Regar el bloque", cultivo_id: bloqueA.id, vence: ahora - 3 * 86_400 }, zona, ahora);
    crearTarea({ tipo: "general", titulo: "Comprar sacos", vence: ahora + 5 * 86_400 }, zona, ahora);
    const html = await pagina({ accion: "tarea" });
    expect(html).toContain("Regar el bloque");
    expect(html).toContain('data-urgencia="vencida"');
    expect(html).toContain('aria-label="Marcar hecha: Regar el bloque"');
    expect(html).not.toContain("Comprar sacos");
    // La de limpiar el depósito ofrece apuntar el relleno, si la caja lleva su cuenta.
    crearTarea({ tipo: "mantenimiento", titulo: "Limpiar el depósito", estacion_id: caja1.id, mantenimiento: "limpieza_deposito", vence: ahora }, zona, ahora);
    expect(await pagina({ accion: "tarea" })).not.toContain("con_relleno");
    guardarDuracionDeposito(caja1.id, 40);
    expect((await pagina({ accion: "tarea" })).match(/name="con_relleno"/g)).toHaveLength(1);
  });
});
