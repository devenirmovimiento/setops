// Panel de una estación en los dos modos (src/lib/secciones-estacion.ts): la lista única de
// secciones, lo que entra en día a día y en profundidad, el índice, los enlaces que
// conservan el modo y que en día a día no se pregunta nada a la placa.

import { readFileSync, readdirSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anotar, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, guardarToken, type Estacion } from "@/lib/estaciones";
import { anotarEvento } from "@/lib/eventos";
import { programar } from "@/lib/programaciones";
import { recolector } from "@/lib/recolector";
import {
  EVENTOS_EN_PANEL,
  GRUPOS_ESTACION,
  SECCIONES_ESTACION,
  gruposDe,
  omitidoEnDiario,
  seccionesDe,
} from "@/lib/secciones-estacion";
import { COOKIE_VISTA } from "@/lib/vista";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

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
  usePathname: () => "/estaciones/1",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ids = (secciones: readonly { id: string }[]) => secciones.map((s) => s.id);

describe("lista de secciones", () => {
  it("no repite ningún id y cada sección es de un grupo que existe", () => {
    expect(new Set(ids(SECCIONES_ESTACION)).size).toBe(SECCIONES_ESTACION.length);
    const grupos = GRUPOS_ESTACION.map((g) => g.id);
    for (const s of SECCIONES_ESTACION) expect(grupos, s.id).toContain(s.grupo);
  });

  it("las secciones de un grupo van seguidas y los grupos, en su orden", () => {
    const vistos = SECCIONES_ESTACION.map((s) => s.grupo).filter((g, i, todos) => g !== todos[i - 1]);
    expect(vistos).toEqual(GRUPOS_ESTACION.map((g) => g.id));
  });

  it("día a día: ahora, acciones, cultivo, histórico y eventos; en profundidad, todas", () => {
    expect(ids(seccionesDe("diario"))).toEqual(["ahora", "pausa", "servicio", "anotar", "cultivo", "historico", "eventos"]);
    expect(ids(seccionesDe("profundo"))).toEqual(ids(SECCIONES_ESTACION));
    expect(gruposDe("diario").map((g) => g.id)).toEqual(["ahora", "acciones", "cultivo", "historico", "registro"]);
    expect(gruposDe("profundo").map((g) => g.id)).toEqual(GRUPOS_ESTACION.map((g) => g.id));
  });

  it("el profundo añade y nunca sustituye: lo del día a día es un subconjunto en el mismo orden", () => {
    const profundo = ids(seccionesDe("profundo"));
    const diario = ids(seccionesDe("diario"));
    expect(profundo.filter((id) => diario.includes(id))).toEqual(diario);
  });

  it("las secciones que la estación no tiene salen de la lista, del índice y del pie", () => {
    const sin = { token: false, pausa: false, anotar: false };
    expect(ids(seccionesDe("profundo", sin))).not.toContain("token");
    expect(ids(seccionesDe("diario", sin))).toEqual(["ahora", "servicio", "cultivo", "historico", "eventos"]);
    expect(omitidoEnDiario(sin).map((o) => o.ancla)).not.toContain("token");
    expect(omitidoEnDiario().map((o) => o.ancla)).toContain("token");
    // Un grupo que se queda sin secciones no se pinta.
    expect(gruposDe("diario", { pausa: false, servicio: false, anotar: false }).map((g) => g.id)).not.toContain("acciones");
  });

  it("el pie nombra todo lo que solo hay en profundidad, con su ancla", () => {
    const anclas = omitidoEnDiario().map((o) => o.ancla);
    for (const s of SECCIONES_ESTACION) if (s.nivel === "profundo") expect(anclas, s.id).toContain(s.id);
    // Y lo que una sección del día a día gana en profundidad.
    expect(anclas).toEqual(expect.arrayContaining(["ahora", "historico", "eventos"]));
  });

  it("solo lleva título el grupo que no se llama como su única sección, en los dos modos", () => {
    const conTitulo = (vista: "diario" | "profundo") => gruposDe(vista).filter((g) => g.conTitulo).map((g) => g.id);
    expect(conTitulo("profundo")).toEqual(["acciones", "configuracion", "mantenimiento", "registro", "peligro"]);
    expect(conTitulo("diario")).toEqual(["acciones", "registro"]);
  });

  it("todo <section id> (o <Seccion id>) del panel y de sus bloques está en la lista, y toda la lista tiene su sección", () => {
    const raiz = new URL("../src/app/", import.meta.url);
    const archivos = [
      new URL("estaciones/[id]/page.tsx", raiz),
      ...readdirSync(new URL("componentes/", raiz))
        .filter((f) => /^seccion-.*\.tsx$/.test(f))
        .map((f) => new URL(`componentes/${f}`, raiz)),
    ];
    const enCodigo = archivos.flatMap((a) => [...readFileSync(a, "utf8").matchAll(/<(?:section|Seccion)\s+id="([^"]+)"/g)].map((m) => m[1]));
    expect(enCodigo.length).toBeGreaterThan(10);
    expect([...new Set(enCodigo)].sort()).toEqual(ids(SECCIONES_ESTACION).sort());
    // Ninguna sección sin id en la página: quedaría fuera del índice.
    expect(readFileSync(archivos[0], "utf8")).not.toMatch(/<(?:section|Seccion)\b(?![^>]*\bid=)/);
  });
});

describe("panel contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
  };

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    // Sin historial en la placa: el relleno de huecos pide /api/historial en segundo plano
    // (tiene sus tests en relleno-historial.test.ts) y aquí solo se cuentan las peticiones del panel.
    sim.estacion.conHistorial = false;
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    compartida.cookies.clear();
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    peticiones = [];
    sim.servidor.on("request", (req) => peticiones.push(`${req.method} ${req.url}`));
    limpiarGlobales();
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  async function panel(parametros: Record<string, string | string[]> = {}): Promise<string> {
    const { default: PanelEstacion } = await import("@/app/estaciones/[id]/page");
    const nodo = (await PanelEstacion({
      params: Promise.resolve({ id: String(estacion.id) }),
      searchParams: Promise.resolve(parametros),
    })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  const secciones = (html: string) => [...html.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const graficas = (html: string) => html.match(/<figure class="grafica [^"]*"/g) ?? [];
  const eventosPintados = (html: string) => html.match(/<li class="evento /g) ?? [];

  function sembrar() {
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola de prueba", inicio: ahora - 86_400 }, db);
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 3600 }, db);
    // Una receta en marcha: una fase empezada ayer, de 5 días, y la siguiente dentro de 4.
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora - 86_400, fase: { nombre: "Incubación", dias: 5 } }, ahora - 90_000, db);
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora + 4 * 86_400, fase: { nombre: "Fructificación", dias: null } }, ahora, db);
    for (let i = 0; i < 30; i++) {
      anotarEvento(estacion.id, { tipo: "reinicio", gravedad: "info", mensaje: `evento ${i}` }, ahora - 7200 - i * 60, db);
    }
    return cultivo;
  }

  it("día a día (sin cookie): pausa, cultivo, tres gráficas y 5 eventos; nada de configuración ni selector", async () => {
    const cultivo = sembrar();
    const html = await panel();
    expect(secciones(html)).toEqual(["ahora", "pausa", "servicio", "anotar", "cultivo", "historico", "eventos"]);
    expect(html).toContain("<h1>caja1</h1>");
    expect(html).toContain('<dl class="medidas">');
    expect(html).toContain('<ul class="actuadores">');
    // Acciones: pausar sin el párrafo que lo explica, el interruptor de servicio y «Anotar».
    expect(html).toContain(">Pausar 10 min</button>");
    expect(html).not.toContain("Para cosechar o limpiar");
    expect(html).toContain(">Poner fuera de servicio…</button>");
    expect(html).not.toContain("Si la caja está montada pero no la usas");
    expect(html).toContain(`<a class="boton" href="/cultivos/${cultivo.id}#anotar">Anotar</a>`);
    // Cultivo: nombre, día y cosecha.
    expect(html).toContain('data-cultivo="Gírgola de prueba"');
    expect(html).toMatch(/Día 1 · [^<]*120 g/);
    const fases = (/<p class="meta" data-linea-de-tiempo="true">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "").replace(/<[^>]+>/g, "");
    expect(fases).toMatch(/^Fase: Incubación, día \d de 5[^.]*\. Siguiente: Fructificación, el \d/);

    expect(graficas(html)).toHaveLength(3);
    expect(html).not.toContain("Déficit de presión de vapor");
    expect(html).not.toContain('class="rangos"');
    expect(html).not.toContain("exportar.csv");
    expect(eventosPintados(html)).toHaveLength(EVENTOS_EN_PANEL.diario);
    expect(html).not.toContain(`/estaciones/${estacion.id}/eventos`);
    for (const id of ["consignas", "instalacion", "firmware", "nombre", "prueba", "alertas", "quitar", "token"]) {
      expect(html, id).not.toContain(`id="${id}"`);
    }
    // Ni identidad, ni derivadas, ni diagnóstico, ni índice.
    expect(html).not.toContain(estacion.mac);
    expect(html).not.toContain("<dt>VPD</dt>");
    expect(html).not.toContain("En marcha desde hace");
    expect(html).not.toContain("indice-estacion");
    expect(html).not.toContain("franja-vista");
  });

  it("día a día: el pie enlaza a cada cosa de profundidad con ?vista=profundo#<id>", async () => {
    const html = await panel();
    const pie = /<p class="pie-profundidad"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "";
    const enlaces = [...pie.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    // Sin cultivo ni token, esas dos no cuentan.
    expect(enlaces).toEqual(
      omitidoEnDiario({ token: false }).map((o) => `/estaciones/${estacion.id}?vista=profundo#${o.ancla}`),
    );
    expect(enlaces).toContain(`/estaciones/${estacion.id}?vista=profundo#consignas`);
    expect(enlaces).not.toContain(`/estaciones/${estacion.id}?vista=profundo#token`);
    expect(secciones(html)).not.toContain("anotar");
  });

  it("en profundidad, los últimos arranques de la placa, del más nuevo al más viejo", async () => {
    sim.estacion.paso(7200);
    sim.estacion.reiniciar("perro_guardian");
    let html = await panel({ vista: "profundo" });
    expect(secciones(html)).toContain("arranques");
    await recolector().registrosLeidos();
    html = await panel({ vista: "profundo" });
    const tabla = /<table data-arranques[^>]*>([\s\S]*?)<\/table>/.exec(html)?.[1] ?? "";
    expect([...tabla.matchAll(/data-arranque="(\d+)"/g)].map((m) => m[1])).toEqual(["2", "1"]);
    expect(tabla).toContain("perro guardián (el firmware se colgó)");
    expect(tabla).toContain("en marcha");
    expect(tabla).toContain("2 h o más");
    // En día a día no sale.
    expect(secciones(await panel())).not.toContain("arranques");
  });

  it("con dos cultivos en la caja los lista los dos, dice cuál manda y, en profundidad, deja cambiar las plazas", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    crearCultivo(estacion.id, { nombre: "Bloque A", inicio: ahora - 3 * 86_400 }, db);
    const uno = await panel();
    const cultivo = (html: string) => /<section[^>]*\sid="cultivo"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(cultivo(uno)).toContain('data-cultivo="Bloque A"');
    expect(cultivo(uno)).not.toContain("data-manda");
    expect(cultivo(uno)).toContain("Queda una plaza libre");
    expect(cultivo(uno)).not.toContain('data-formulario="plazas"');

    crearCultivo(estacion.id, { nombre: "Bloque B", inicio: ahora - 86_400 }, db);
    const dos = cultivo(await panel({ vista: "profundo" }));
    expect(dos).toContain("data-comparten-caja");
    expect([...dos.matchAll(/data-cultivo="([^"]+)"/g)].map((m) => m[1])).toEqual(["Bloque A", "Bloque B"]);
    expect((dos.match(/data-manda/g) ?? []).length).toBe(1);
    expect(dos).toContain("sus 2 plazas ocupadas");
    expect(dos).toContain('data-formulario="plazas"');
  });

  it("día a día no hace ninguna petición a la placa; en profundidad, solo la lectura de ajustes", async () => {
    // El primer sondeo es del recolector (aquí no hay sondeo periódico en marcha), no del panel.
    await panel();
    // Ese primer sondeo lee además el registro de arranques, en segundo plano.
    await recolector().registrosLeidos();
    expect(peticiones.filter((p) => p.includes("/api/ajustes"))).toEqual([]);
    peticiones.length = 0;

    await panel();
    await panel({ rango: "7d" });
    expect(peticiones).toEqual([]);

    await panel({ vista: "profundo" });
    expect(peticiones).toEqual(["GET /api/ajustes"]);
  });

  it("día a día no consulta las alertas resueltas", async () => {
    const alertas = await import("@/lib/alertas");
    const espia = vi.spyOn(alertas, "alertasResueltas");
    try {
      await panel();
      expect(espia).not.toHaveBeenCalled();
    } finally {
      espia.mockRestore();
    }
  });

  it("en profundidad: todas las secciones en el orden de la lista, cuatro gráficas, 20 eventos y el índice", async () => {
    sembrar();
    guardarToken(estacion.id, "un-token-cualquiera", db);
    const html = await panel({ vista: "profundo" });
    expect(secciones(html)).toEqual(ids(SECCIONES_ESTACION));
    expect(graficas(html)).toHaveLength(4);
    expect(html).toContain('<nav class="rangos" aria-label="Periodo">');
    expect(html).toContain("exportar.csv");
    expect(html).toContain(`href="/informes#estacion-${estacion.id}"`);
    expect(html).toContain(`${estacion.direccion} · ${estacion.mac} · firmware`);
    expect(html).toContain("<dt>VPD</dt>");
    expect(html).toContain("En marcha desde hace");
    expect(html).toContain("Para cosechar o limpiar");
    expect(eventosPintados(html)).toHaveLength(EVENTOS_EN_PANEL.profundo);
    expect(html).toMatch(new RegExp(`<a href="/estaciones/${estacion.id}/eventos">Ver los 3\\d eventos</a>`));
    expect(html).toContain("Ahora no hay ninguna alerta activa en esta estación.");
    expect(html).not.toContain("pie-profundidad");
    expect(html).not.toContain("un-token-cualquiera");

    // El índice: un ancla por sección pintada, en su orden.
    const indice = /<nav class="indice-estacion"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
    expect([...indice.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])).toEqual(ids(SECCIONES_ESTACION));
    // Los grupos, con su título donde lo llevan.
    expect([...html.matchAll(/<div class="grupo-estacion" data-grupo="([^"]+)"/g)].map((m) => m[1])).toEqual(
      GRUPOS_ESTACION.map((g) => g.id),
    );
    expect([...html.matchAll(/<p class="titulo-grupo"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual([
      "Acciones",
      "Configuración",
      "Mantenimiento",
      "Registro",
      "Zona de peligro",
    ]);
    // «Quitar» está aquí, en la zona de peligro.
    const quitar = /<section id="quitar">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(quitar).toContain(`href="/estaciones/${estacion.id}/quitar"`);
  });

  it("sin token que pedir ni guardado, ni la sección ni su entrada en el índice", async () => {
    const html = await panel({ vista: "profundo" });
    expect(secciones(html)).toEqual(ids(seccionesDe("profundo", { token: false, anotar: false })));
    expect(html).not.toContain('href="#token"');
    expect(html).not.toContain('href="#anotar"');
  });

  it("los enlaces de rango conservan ?vista= y la franja conserva el rango", async () => {
    const html = await panel({ rango: "7d", vista: "profundo" });
    const rangos = /<nav class="rangos"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
    const enlaces = [...rangos.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    expect(enlaces).toHaveLength(5);
    for (const e of enlaces) expect(e).toMatch(new RegExp(`^/estaciones/${estacion.id}\\?rango=\\w+&vista=profundo$`));
    expect(rangos).toMatch(/<a[^>]*aria-current="page"[^>]*href="[^"]*rango=7d[^"]*"|<a[^>]*href="[^"]*rango=7d[^"]*"[^>]*aria-current="page"/);
    expect(html).toContain(`<a href="/estaciones/${estacion.id}?rango=7d">Volver a la vista día a día</a>`);

    // Con el modo guardado en la cookie no hay `?vista=` que conservar.
    compartida.cookies.set(COOKIE_VISTA, "profundo");
    const conCookie = await panel({ rango: "7d" });
    expect(conCookie).toContain(`href="/estaciones/${estacion.id}?rango=30d"`);
    expect(conCookie).not.toContain("franja-vista");
    // Y el día a día de la URL manda sobre la cookie: 24 h fijas, sin selector.
    const diario = await panel({ rango: "7d", vista: "diario" });
    expect(diario).not.toContain('class="rangos"');
    expect(graficas(diario)).toHaveLength(3);
  });

  it("el profundo añade sin quitar: las secciones del día a día siguen, en el mismo orden", async () => {
    sembrar();
    const diario = secciones(await panel());
    const profundo = secciones(await panel({ vista: "profundo" }));
    expect(profundo.filter((id) => diario.includes(id))).toEqual(diario);
  });

  it("migas «Estaciones › caja1» y título de pestaña con el nombre, también en eventos y quitar", async () => {
    const html = await panel();
    expect(html).toMatch(
      /<nav class="migas"[^>]*><ol><li><a href="\/">Estaciones<\/a><\/li><li><span aria-current="page">caja1<\/span><\/li><\/ol><\/nav>/,
    );
    const params = Promise.resolve({ id: String(estacion.id) });
    const { generateMetadata } = await import("@/app/estaciones/[id]/page");
    expect(await generateMetadata({ params })).toEqual({ title: "caja1 · Estaciones" });
    expect(await generateMetadata({ params: Promise.resolve({ id: "999" }) })).toEqual({ title: "Estación no encontrada" });

    const eventos = await import("@/app/estaciones/[id]/eventos/page");
    expect(await eventos.generateMetadata({ params })).toEqual({ title: "Eventos · caja1 · Estaciones" });
    const paginaEventos = renderToStaticMarkup(
      (await eventos.default({ params, searchParams: Promise.resolve({}) })) as ReactNode,
    ).replace(/<[^>]+>/g, "|");
    expect(paginaEventos).toMatch(/Estaciones\|+caja1\|+Eventos\|/);

    const quitar = await import("@/app/estaciones/[id]/quitar/page");
    expect(await quitar.generateMetadata({ params })).toEqual({ title: "Quitar · caja1 · Estaciones" });
  });
});
