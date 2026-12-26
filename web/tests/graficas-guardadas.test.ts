// Gráficas guardadas del explorador (src/lib/graficas-guardadas.ts, src/app/graficas/acciones.ts;
// web/README.md, «Explorador de gráficas»): guardar, abrir, renombrar y borrar; el nombre
// repetido; que lo guardado pasa por `leerEstado` (una consulta vieja o rota no rompe), que el
// rango rápido queda relativo y el libre con sus fechas; las acciones (sesión y demo), y la
// página: sin ninguna guardada queda como siempre, con alguna sale la fila «Guardadas».

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const peticion = vi.hoisted(() => ({ sesion: true, avisos: [] as { texto: string; error?: boolean }[] }));

class Redireccion extends Error {
  constructor(public destino: string) {
    super(`redirect ${destino}`);
  }
}
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/graficas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (destino: string) => {
    throw new Redireccion(destino);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/aviso-servidor", () => ({
  ponerAviso: async (a: { texto: string; error?: boolean }) => {
    peticion.avisos.push(a);
  },
}));
vi.mock("@/lib/sesion-servidor", async (original) => {
  const real = await original<typeof import("@/lib/sesion-servidor")>();
  return {
    ...real,
    exigirSesion: async () => {
      real.rechazarEnDemo();
      if (!peticion.sesion) throw new Error("sin sesión");
    },
  };
});

import { db } from "@/lib/db";
import { MIGRACIONES } from "@/lib/db/migraciones";
import {
  ErrorGraficaGuardada,
  LARGO_NOMBRE_GRAFICA,
  MAX_GRAFICAS_GUARDADAS,
  borrarGrafica,
  buscarGraficaGuardada,
  guardarGrafica,
  listarGraficasGuardadas,
  normalizarConsulta,
  parametrosDeConsulta,
  renombrarGrafica,
} from "@/lib/graficas-guardadas";
import { borrarGraficaGuardada, guardarGraficaActual, renombrarGraficaGuardada } from "@/app/graficas/acciones";
import { instanteLocal } from "@/lib/zona-horaria";

const MADRID = "Europe/Madrid";
const AHORA = instanteLocal(2026, 12, 4, 12, MADRID);

const formulario = (campos: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, String(v));
  return f;
};

beforeEach(() => {
  const base = db();
  for (const tabla of ["graficas_guardadas", "alertas", "anotaciones", "estancias", "cultivos", "lecturas_hora", "lecturas", "estaciones"]) {
    base.exec(`DELETE FROM ${tabla}`);
  }
  peticion.sesion = true;
  peticion.avisos = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("migración", () => {
  it("la 47 crea la tabla vacía, con el nombre único sin mirar mayúsculas", () => {
    expect(MIGRACIONES.find((m) => m.id === 47)?.nombre).toBe("gráficas guardadas");
    const columnas = (db().prepare("PRAGMA table_info(graficas_guardadas)").all() as { name: string }[]).map((c) => c.name);
    expect(columnas).toEqual(["id", "nombre", "consulta", "creada_en"]);
    expect(listarGraficasGuardadas()).toEqual([]);
    db().prepare("INSERT INTO graficas_guardadas (nombre, consulta, creada_en) VALUES ('Uno', '', 0)").run();
    expect(() => db().prepare("INSERT INTO graficas_guardadas (nombre, consulta, creada_en) VALUES ('UNO', '', 0)").run()).toThrow(/UNIQUE/);
  });
});

describe("el módulo", () => {
  it("guarda, lista por nombre, abre, renombra y borra", () => {
    const b = guardarGrafica("  Humedad   de las dos ", "e=1,2&m=humedad&r=7d", db(), AHORA);
    const a = guardarGrafica("Actividad", "tipo=actividad&e=1&r=30d", db(), AHORA);
    expect(b).toMatchObject({ nombre: "Humedad de las dos", consulta: "e=1,2&m=humedad&r=7d", href: "/graficas?e=1,2&m=humedad&r=7d", creada_en: AHORA });
    expect(listarGraficasGuardadas().map((g) => g.nombre)).toEqual(["Actividad", "Humedad de las dos"]);
    expect(buscarGraficaGuardada(a.id)?.href).toBe("/graficas?tipo=actividad&e=1&m=humedad,temperatura,co2&r=30d");

    expect(renombrarGrafica(b.id, "Humedad").nombre).toBe("Humedad");
    // Renombrar no cambia lo que abre; volver a ponerle su nombre (o en otras mayúsculas) vale.
    expect(buscarGraficaGuardada(b.id)?.consulta).toBe("e=1,2&m=humedad&r=7d");
    expect(renombrarGrafica(b.id, "HUMEDAD").nombre).toBe("HUMEDAD");

    expect(borrarGrafica(a.id).nombre).toBe("Actividad");
    expect(listarGraficasGuardadas().map((g) => g.id)).toEqual([b.id]);
    expect(() => borrarGrafica(a.id)).toThrow(ErrorGraficaGuardada);
    expect(() => renombrarGrafica(a.id, "Otra")).toThrow("Esa gráfica guardada ya no existe.");
  });

  it("un nombre repetido (sin mirar mayúsculas), vacío o largo da un error claro", () => {
    const g = guardarGrafica("Sótano", "e=1");
    guardarGrafica("Desván", "e=2");
    expect(() => guardarGrafica("sótano", "e=2")).toThrow("Ya hay una gráfica guardada que se llama «sótano»: elige otro nombre.");
    expect(() => renombrarGrafica(g.id, "DESVÁN")).toThrow(/Ya hay una gráfica guardada que se llama «DESVÁN»/);
    expect(() => guardarGrafica("   ", "e=1")).toThrow(`entre 1 y ${LARGO_NOMBRE_GRAFICA} caracteres`);
    expect(() => guardarGrafica("x".repeat(LARGO_NOMBRE_GRAFICA + 1), "e=1")).toThrow(ErrorGraficaGuardada);
    expect(() => guardarGrafica(null, "e=1")).toThrow(ErrorGraficaGuardada);
    expect(listarGraficasGuardadas()).toHaveLength(2);
  });

  it("el rango rápido queda relativo, el libre con sus fechas, y el acercamiento no se guarda", () => {
    expect(guardarGrafica("Rápido", "e=1&r=7d&z=100-200").consulta).toBe("e=1&m=humedad,temperatura,co2&r=7d");
    expect(guardarGrafica("Libre", "?c=4&m=co2&r=libre&desde=2026-11-01&hasta=2026-11-15&z=1-2").consulta).toBe(
      "c=4&m=co2&r=libre&desde=2026-11-01&hasta=2026-11-15",
    );
    // Lo que no es de la gráfica (el panel abierto, los campos de partida del formulario) tampoco.
    expect(normalizarConsulta("e=2&panel=configurar&r0=24h&desde0=&hasta0=&modo=separadas")).toBe("e=2&m=humedad,temperatura,co2&modo=separadas");
  });

  it("una consulta guardada vieja o rota se lee con leerEstado y abre algo", () => {
    db()
      .prepare("INSERT INTO graficas_guardadas (nombre, consulta, creada_en) VALUES (?, ?, 0), (?, ?, 0)")
      .run("Vieja", "e=1&m=magnitud_que_ya_no_existe&r=3siglos&tipo=radar", "Rota", "%%%&&&=");
    const [rota, vieja] = listarGraficasGuardadas();
    expect(vieja.href).toBe("/graficas?e=1&m=humedad,temperatura,co2");
    expect(rota.href).toBe("/graficas?m=humedad,temperatura,co2");
    expect(normalizarConsulta(undefined)).toBe("m=humedad,temperatura,co2");
  });

  it("parametrosDeConsulta junta los repetidos como Next", () => {
    expect(parametrosDeConsulta("e=1&e=2&e=3&m=co2")).toEqual({ e: ["1", "2", "3"], m: "co2" });
  });

  it(`como mucho ${MAX_GRAFICAS_GUARDADAS}`, () => {
    for (let i = 0; i < MAX_GRAFICAS_GUARDADAS; i++) guardarGrafica(`G${i}`, "e=1");
    expect(() => guardarGrafica("Una más", "e=1")).toThrow(/borra alguna/);
  });
});

describe("las acciones", () => {
  it("guardar lleva a lo guardado con el panel cerrado y avisa; un nombre repetido avisa del error y no guarda", async () => {
    await expect(guardarGraficaActual(formulario({ nombre: "Sótano", consulta: "e=1&r=7d&z=1-2" }))).rejects.toMatchObject({
      destino: "/graficas?e=1&m=humedad,temperatura,co2&r=7d",
    });
    expect(peticion.avisos.at(-1)?.texto).toContain("Gráfica «Sótano» guardada");
    await guardarGraficaActual(formulario({ nombre: "SÓTANO", consulta: "e=2" }));
    expect(peticion.avisos.at(-1)).toEqual({ texto: "Ya hay una gráfica guardada que se llama «SÓTANO»: elige otro nombre.", error: true });
    expect(listarGraficasGuardadas()).toHaveLength(1);
  });

  it("renombrar y borrar", async () => {
    const g = guardarGrafica("Sótano", "e=1");
    await renombrarGraficaGuardada(formulario({ grafica: g.id, nombre: "Bodega" }));
    expect(peticion.avisos.at(-1)?.texto).toBe("Gráfica renombrada: «Bodega».");
    await borrarGraficaGuardada(formulario({ grafica: g.id }));
    expect(peticion.avisos.at(-1)?.texto).toBe("Gráfica «Bodega» borrada.");
    expect(listarGraficasGuardadas()).toEqual([]);
    await borrarGraficaGuardada(formulario({ grafica: "x" }));
    expect(peticion.avisos.at(-1)).toMatchObject({ error: true });
  });

  it("sin sesión o en la demo no escriben nada", async () => {
    const g = guardarGrafica("Sótano", "e=1");
    peticion.sesion = false;
    await expect(guardarGraficaActual(formulario({ nombre: "Otra", consulta: "e=1" }))).rejects.toThrow("sin sesión");
    peticion.sesion = true;
    vi.stubEnv("SETOPS_DEMO", "1");
    await expect(guardarGraficaActual(formulario({ nombre: "Otra", consulta: "e=1" }))).rejects.toThrow();
    await expect(renombrarGraficaGuardada(formulario({ grafica: g.id, nombre: "Otra" }))).rejects.toThrow();
    await expect(borrarGraficaGuardada(formulario({ grafica: g.id }))).rejects.toThrow();
    expect(listarGraficasGuardadas().map((x) => x.nombre)).toEqual(["Sótano"]);
  });
});

describe("la página", () => {
  async function pagina(parametros: Record<string, string> = {}): Promise<string> {
    const { default: Graficas } = await import("@/app/graficas/page");
    const nodo = (await Graficas({ searchParams: Promise.resolve(parametros) })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }
  let caja: number;
  beforeEach(() => {
    vi.stubEnv("SETOPS_TZ", MADRID);
    caja = Number(db().prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run().lastInsertRowid);
  });

  it("sin ninguna guardada no sale la fila, y en «Configurar» se ofrece guardar lo que se ve", async () => {
    const html = await pagina({ r: "7d" });
    expect(html).not.toContain("data-graficas-guardadas");
    expect(html).not.toContain("<form");
    const panel = await pagina({ r: "7d", z: "100-200", panel: "configurar" });
    const guardar = panel.slice(panel.indexOf("data-guardar-grafica"));
    expect(guardar).toContain('name="consulta" value="m=humedad,temperatura,co2&amp;r=7d"');
    expect(guardar).toContain("Guardar esta gráfica");
    expect(panel).not.toContain("data-guardada-fila");
  });

  it("con guardadas, la fila «Guardadas» enlaza a cada una y marca la que se ve; en «Configurar», renombrar y borrar", async () => {
    guardarGrafica("Semana", "m=humedad,temperatura,co2&r=7d");
    guardarGrafica("Mes", `e=${caja}&m=co2&r=30d`);
    const html = await pagina({ r: "7d" });
    const fila = html.slice(html.indexOf("data-graficas-guardadas"), html.indexOf("data-ajustes-rapidos"));
    expect(fila).toContain('aria-label="Gráficas guardadas"');
    expect(fila).toMatch(/<a (?=[^>]*aria-current="page")[^>]*data-opcion="\d+" data-guardada="Semana"[^>]*href="\/graficas\?m=humedad,temperatura,co2&amp;r=7d">/);
    expect(fila).toMatch(new RegExp(`<a (?![^>]*aria-current)[^>]*data-opcion="\\d+" data-guardada="Mes"[^>]*href="/graficas\\?e=${caja}&amp;m=co2&amp;r=30d">`));
    const panel = await pagina({ r: "7d", panel: "configurar" });
    expect(panel.match(/data-guardada-fila="[^"]+"/g)).toEqual(['data-guardada-fila="Mes"', 'data-guardada-fila="Semana"']);
    expect(panel).toContain("Renombrar");
    expect(panel).toContain('aria-label="Borrar la gráfica «Mes»"');
  });
});
