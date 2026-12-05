// Las listas de secciones de las pantallas con modo (src/lib/secciones-estacion.ts y
// src/lib/secciones-cultivo.ts): cada sección declara su nivel, lo de profundidad sale en
// el pie, y ninguna sección del día a día depende de datos que solo se cargan en
// profundidad. Para esto último se pintan el panel y la página de un cultivo con los
// cargadores de profundidad vigilados: en día a día no se llama a ninguno, y en
// profundidad se llama a todos (así la tabla de abajo no se queda vieja).

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anotar, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { programar } from "@/lib/programaciones";
import { SECCIONES_CULTIVO } from "@/lib/secciones-cultivo";
import { SECCIONES_ESTACION, PAGINAS_ESTACION } from "@/lib/secciones-estacion";
import { VISTAS, type Vista } from "@/lib/vista";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  /** Los cargadores de profundidad a los que se ha llamado desde el último `limpiar`. */
  llamadas: [] as string[],
}));

/** Envuelve `f` para apuntar su nombre en cada llamada. */
const vigilar = vi.hoisted(
  () =>
    <A extends unknown[], R>(nombre: string, f: (...a: A) => R) =>
    (...a: A): R => {
      compartida.llamadas.push(nombre);
      return f(...a);
    },
);

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/ajustes-en-cache", async (original) => {
  const o = await original<typeof import("@/lib/ajustes-en-cache")>();
  return { ...o, ajustesDelPanel: vigilar("ajustesDelPanel", o.ajustesDelPanel) };
});
vi.mock("@/lib/alertas", async (original) => {
  const o = await original<typeof import("@/lib/alertas")>();
  return { ...o, alertasResueltas: vigilar("alertasResueltas", o.alertasResueltas) };
});
vi.mock("@/lib/perfiles", async (original) => {
  const o = await original<typeof import("@/lib/perfiles")>();
  return { ...o, listarPerfiles: vigilar("listarPerfiles", o.listarPerfiles) };
});
vi.mock("@/lib/mantenimiento-historico", async (original) => {
  const o = await original<typeof import("@/lib/mantenimiento-historico")>();
  return { ...o, leerRetencion: vigilar("leerRetencion", o.leerRetencion) };
});
vi.mock("@/lib/mantenimiento", async (original) => {
  const o = await original<typeof import("@/lib/mantenimiento")>();
  return { ...o, duracionDeposito: vigilar("duracionDeposito", o.duracionDeposito) };
});
vi.mock("@/lib/estadisticas", async (original) => {
  const o = await original<typeof import("@/lib/estadisticas")>();
  return { ...o, climaCultivoEnCache: vigilar("climaCultivoEnCache", o.climaCultivoEnCache) };
});
vi.mock("@/lib/recolector", async (original) => {
  const o = await original<typeof import("@/lib/recolector")>();
  return {
    ...o,
    recolector: () => {
      const r = o.recolector() as ReturnType<typeof o.recolector> & { __vigilado?: true };
      if (!r.__vigilado) {
        r.registroArranques = vigilar("registroArranques", r.registroArranques.bind(r));
        r.__vigilado = true;
      }
      return r;
    },
  };
});

type Pagina = "estacion" | "cultivo";

/**
 * Lo que solo se carga en profundidad y la sección que lo usa. Una sección de nivel
 * `diario` puede usarlo solo para lo que gana en profundidad (y entonces lo declara en
 * `enProfundidad`); el pintado de abajo comprueba que en día a día no se llama.
 */
const CARGAS_DE_PROFUNDIDAD: readonly { pagina: Pagina; carga: string; seccion: string }[] = [
  { pagina: "estacion", carga: "ajustesDelPanel", seccion: "instalacion" },
  { pagina: "estacion", carga: "listarPerfiles", seccion: "consignas" },
  { pagina: "estacion", carga: "duracionDeposito", seccion: "mantenimiento" },
  { pagina: "estacion", carga: "registroArranques", seccion: "arranques" },
  { pagina: "estacion", carga: "alertasResueltas", seccion: "alertas" },
  { pagina: "estacion", carga: "leerRetencion", seccion: "historico" },
  { pagina: "cultivo", carga: "climaCultivoEnCache", seccion: "clima" },
  { pagina: "cultivo", carga: "listarPerfiles", seccion: "programadas" },
];

interface SeccionDeLista {
  id: string;
  titulo: string;
  nivel: Vista;
  enProfundidad?: string;
}

const LISTAS: Record<Pagina, readonly SeccionDeLista[]> = {
  estacion: SECCIONES_ESTACION,
  cultivo: SECCIONES_CULTIVO,
};

describe.each(Object.entries(LISTAS) as [Pagina, readonly SeccionDeLista[]][])("lista de secciones de %s", (pagina, lista) => {
  it("cada sección declara un nivel válido, un id único y un título", () => {
    expect(lista.length).toBeGreaterThan(0);
    expect(new Set(lista.map((s) => s.id)).size).toBe(lista.length);
    for (const s of lista) {
      expect(VISTAS, `${s.id}: nivel`).toContain(s.nivel);
      expect(s.titulo.trim(), `${s.id}: título`).not.toBe("");
    }
  });

  it("toda sección de profundidad dice en el pie lo que añade", () => {
    for (const s of lista.filter((s) => s.nivel === "profundo")) {
      expect(s.enProfundidad?.trim(), `${s.id}: enProfundidad`).toBeTruthy();
    }
  });

  it("ninguna sección del día a día depende de datos que solo se cargan en profundidad", () => {
    for (const c of CARGAS_DE_PROFUNDIDAD.filter((c) => c.pagina === pagina)) {
      const s = lista.find((s) => s.id === c.seccion);
      expect(s, `${c.carga}: la sección ${c.seccion} no está en la lista`).toBeDefined();
      // Una del día a día solo lo usa para lo que añade en profundidad, y lo anuncia en el pie.
      if (s!.nivel === "diario") expect(s!.enProfundidad, `${c.seccion} usa ${c.carga}`).toBeTruthy();
    }
  });
});

describe("pintado en los dos modos", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
  };

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    sim.estacion.conHistorial = false;
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    limpiarGlobales();
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    // Un cultivo en curso con una cosecha y un cambio de fase pendiente: así salen en día a
    // día todas las secciones que pueden salir (anotar, rendimiento, programadas).
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola de prueba", inicio: ahora - 86_400 }, db);
    cultivoId = cultivo.id;
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 3600 }, db);
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora + 86_400 }, ahora, db);
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  async function pintar(pagina: Pagina, vista: Vista): Promise<{ html: string; llamadas: string[] }> {
    compartida.llamadas = [];
    let html: string;
    if (pagina === "estacion") {
      // El panel de una estación son varias subpáginas: se pintan todas, una detrás de otra.
      const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
      const nodos: ReactNode[] = [];
      for (const p of PAGINAS_ESTACION) {
        nodos.push(
          (await PanelEstacion({
            params: Promise.resolve({ id: String(estacion.id) }),
            searchParams: Promise.resolve({ vista }),
            pagina: p.id,
          })) as ReactNode,
        );
      }
      html = nodos.map((n) => renderToStaticMarkup(createElement("div", null, n))).join("");
    } else {
      const { default: Pagina } = await import("@/app/cultivos/[id]/page");
      const nodo = (await Pagina({
        params: Promise.resolve({ id: String(cultivoId) }),
        searchParams: Promise.resolve({ vista }),
      })) as ReactNode;
      html = renderToStaticMarkup(createElement("div", null, nodo));
    }
    return { html, llamadas: [...new Set(compartida.llamadas)] };
  }

  const secciones = (html: string) => [...html.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);

  it.each(["estacion", "cultivo"] as const)("%s: día a día no llama a ningún cargador de profundidad", async (pagina) => {
    const { html, llamadas } = await pintar(pagina, "diario");
    expect(llamadas).toEqual([]);
    // Y pinta todas sus secciones del día a día.
    const diarias = LISTAS[pagina].filter((s) => s.nivel === "diario").map((s) => s.id);
    expect(secciones(html)).toEqual(expect.arrayContaining(diarias));
  });

  it.each(["estacion", "cultivo"] as const)("%s: en profundidad llama a todos los de la tabla", async (pagina) => {
    const { html, llamadas } = await pintar(pagina, "profundo");
    const esperadas = CARGAS_DE_PROFUNDIDAD.filter((c) => c.pagina === pagina).map((c) => c.carga);
    expect([...llamadas].sort()).toEqual(expect.arrayContaining(esperadas));
    // Todas menos el token, que solo sale si la estación lo pide o hay uno guardado.
    const todas = LISTAS[pagina].map((s) => s.id).filter((id) => id !== "token");
    expect(secciones(html)).toEqual(expect.arrayContaining(todas));
  });
});
