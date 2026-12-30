// Las listas de secciones de una estación y de un cultivo (src/lib/secciones-estacion.ts y
// src/lib/secciones-cultivo.ts): cada sección está en una subsección, y la del día a día
// (la primera) no depende de datos caros que solo usan las demás. Para esto se pintan
// todas las subsecciones de una estación y de un cultivo con esos cargadores vigilados: en
// la primera no se llama a ninguno, y cada uno se llama en la suya (así la tabla de abajo
// no se queda vieja).

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anotar, crearCultivo } from "@/lib/cultivos";
import { guardarCamara } from "@/lib/camara";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { programar } from "@/lib/programaciones";
import { SECCIONES_CULTIVO, PAGINAS_CULTIVO } from "@/lib/secciones-cultivo";
import { SECCIONES_ESTACION, PAGINAS_ESTACION } from "@/lib/secciones-estacion";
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
vi.mock("@/lib/placa-en-cache", async (original) => {
  const o = await original<typeof import("@/lib/placa-en-cache")>();
  return { ...o, placaDeLaEstacion: vigilar("placaDeLaEstacion", o.placaDeLaEstacion) };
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
vi.mock("@/lib/estadisticas", async (original) => {
  const o = await original<typeof import("@/lib/estadisticas")>();
  return { ...o, climaCultivoEnCache: vigilar("climaCultivoEnCache", o.climaCultivoEnCache) };
});
vi.mock("@/lib/consigna-anterior", async (original) => {
  const o = await original<typeof import("@/lib/consigna-anterior")>();
  return { ...o, consignaAnteriorEnCache: vigilar("consignaAnteriorEnCache", o.consignaAnteriorEnCache) };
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

/** Lo que es caro de cargar, la sección que lo usa y la subsección en la que está. */
const CARGAS: readonly { pagina: Pagina; carga: string; seccion: string; subpagina: string }[] = [
  // La ráfaga y el reposo de la caja (`rafagas_caja`), que citan las frases de los atomizadores.
  { pagina: "estacion", carga: "ajustesDelPanel", seccion: "ahora", subpagina: "ahora" },
  { pagina: "estacion", carga: "ajustesDelPanel", seccion: "diagnostico", subpagina: "diagnostico" },
  { pagina: "estacion", carga: "ajustesDelPanel", seccion: "instalacion", subpagina: "configuracion" },
  { pagina: "estacion", carga: "listarPerfiles", seccion: "consignas", subpagina: "configuracion" },
  { pagina: "estacion", carga: "ajustesDelPanel", seccion: "piezas", subpagina: "composicion" },
  { pagina: "estacion", carga: "placaDeLaEstacion", seccion: "piezas", subpagina: "composicion" },
  { pagina: "estacion", carga: "placaDeLaEstacion", seccion: "placa", subpagina: "diagnostico" },
  { pagina: "estacion", carga: "placaDeLaEstacion", seccion: "salud", subpagina: "registro" },
  { pagina: "estacion", carga: "registroArranques", seccion: "arranques", subpagina: "registro" },
  { pagina: "estacion", carga: "alertasResueltas", seccion: "alertas", subpagina: "registro" },
  { pagina: "estacion", carga: "leerRetencion", seccion: "historico", subpagina: "historico" },
  { pagina: "estacion", carga: "consignaAnteriorEnCache", seccion: "historico", subpagina: "historico" },
  { pagina: "cultivo", carga: "climaCultivoEnCache", seccion: "clima", subpagina: "rendimiento" },
  { pagina: "cultivo", carga: "listarPerfiles", seccion: "programadas", subpagina: "fases" },
];

interface SeccionDeLista {
  id: string;
  titulo: string;
}

const LISTAS: Record<Pagina, readonly SeccionDeLista[]> = {
  estacion: SECCIONES_ESTACION,
  cultivo: SECCIONES_CULTIVO,
};

describe.each(Object.entries(LISTAS) as [Pagina, readonly SeccionDeLista[]][])("lista de secciones de %s", (pagina, lista) => {
  it("cada sección tiene un id único y un título", () => {
    expect(lista.length).toBeGreaterThan(0);
    expect(new Set(lista.map((s) => s.id)).size).toBe(lista.length);
    for (const s of lista) expect(s.titulo.trim(), `${s.id}: título`).not.toBe("");
  });

  it("las cargas caras son de secciones que existen", () => {
    for (const c of CARGAS.filter((c) => c.pagina === pagina)) {
      expect(lista.find((s) => s.id === c.seccion), `${c.carga}: la sección ${c.seccion} no está en la lista`).toBeDefined();
    }
  });
});

describe("pintado de las subsecciones", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
  };

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, sondasSuelo: { suelo_1: 34 } });
    sim.estacion.conHistorial = false;
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    limpiarGlobales();
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    // Con cámara salen también la suya y el timelapse del cultivo.
    guardarCamara(estacion.id, { url: "http://127.0.0.1:9/foto", periodo_min: null, desde_min: 720, hasta_min: null }, db);
    // Un cultivo en curso con una cosecha, una medida y un cambio de fase pendiente: así salen todas
    // las secciones que pueden salir (rendimiento, programadas, traslado).
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola de prueba", inicio: ahora - 86_400 }, db);
    cultivoId = cultivo.id;
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 3600 }, db);
    anotar(cultivo.id, { tipo: "medida", medida: "peso", valor: 900, ts: ahora - 3600 }, db);
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora + 86_400 }, ahora, db);
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  /** Pinta una subsección y dice lo que ha cargado. */
  async function pintar(pagina: Pagina, subpagina: string): Promise<{ html: string; llamadas: string[] }> {
    compartida.llamadas = [];
    let nodo: ReactNode;
    if (pagina === "estacion") {
      const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
      nodo = (await PanelEstacion({
        params: Promise.resolve({ id: String(estacion.id) }),
        searchParams: Promise.resolve({}),
        pagina: subpagina as (typeof PAGINAS_ESTACION)[number]["id"],
      })) as ReactNode;
    } else {
      const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
      nodo = (await DetalleCultivo({
        params: Promise.resolve({ id: String(cultivoId) }),
        searchParams: Promise.resolve({}),
        pagina: subpagina as (typeof PAGINAS_CULTIVO)[number]["id"],
      })) as ReactNode;
    }
    return { html: renderToStaticMarkup(createElement("div", null, nodo)), llamadas: [...new Set(compartida.llamadas)] };
  }

  const secciones = (html: string) => [...html.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const SUBPAGINAS: Record<Pagina, readonly string[]> = {
    estacion: PAGINAS_ESTACION.map((p) => p.id),
    cultivo: PAGINAS_CULTIVO.map((p) => p.id),
  };

  it.each(["estacion", "cultivo"] as const)("%s: la subsección del día a día no carga nada caro", async (pagina) => {
    const { llamadas } = await pintar(pagina, SUBPAGINAS[pagina][0]);
    // Los ajustes, de su caché de un minuto, solo con la ráfaga en la caja (`rafagas_caja`).
    expect(llamadas).toEqual(pagina === "estacion" ? ["ajustesDelPanel"] : []);
  });

  it.each(["estacion", "cultivo"] as const)("%s: cada carga cara solo en su subsección, y entre todas salen todas las secciones", async (pagina) => {
    const pintadas: string[] = [];
    for (const sub of SUBPAGINAS[pagina]) {
      const { html, llamadas } = await pintar(pagina, sub);
      pintadas.push(...secciones(html));
      const suyas = CARGAS.filter((c) => c.pagina === pagina && c.subpagina === sub).map((c) => c.carga);
      expect([...llamadas].sort(), sub).toEqual([...new Set(suyas)].sort());
    }
    // Todas menos el token, que solo sale si la estación lo pide o hay uno guardado, y el riego, el CO₂, el agua y las lámparas, con su bomba, su válvula, sus sondas y sus luces; y las horas fuera de rango, que piden una especie que diga sus rangos.
    const todas = LISTAS[pagina].map((s) => s.id).filter((id) => id !== "token" && id !== "riego" && id !== "co2" && id !== "agua" && id !== "lamparas" && id !== "estres");
    expect(pintadas).toEqual(expect.arrayContaining(todas));
  });
});
