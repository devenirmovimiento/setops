// Modo demo (src/lib/demo.ts, web/README.md, «Modo demo»): la variable y sus parámetros, la
// base propia que ignora SETOPS_DB y DATABASE_URL, sin contraseña, el proxy que rechaza toda
// escritura y la copia, la segunda capa en exigirSesion, lo que se apaga al arrancar, el
// arranque con siembra y estaciones simuladas, y el reinicio diario. Y lo más importante:
// **sin `SETOPS_DEMO`, todo igual que antes** (portada = panel, contraseña, base real).

import { CABECERA_ACCESO } from "../src/lib/acceso";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canalesDesdeEntorno } from "@/lib/canales-alerta";
import { rutaBaseDeDatos, rutaBaseDemo } from "@/lib/db";
import {
  RUTA_PANEL_DEMO,
  diasDemo,
  metodoQueEscribe,
  modoDemo,
  demoCongelada,
  puertoDemo,
  reinicioDemo,
  rutaInicio,
  rutaVetadaEnDemo,
} from "@/lib/demo";
import { borrarBaseDemo, msHastaReinicio } from "@/lib/demo-arranque";
import { entradaActiva, entradasNav } from "@/lib/navegacion";
import { COOKIE_SESION, claveConfigurada, crearValorSesion } from "@/lib/sesion";
import { proxy } from "@/proxy";

const cookiesPeticion = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (cookiesPeticion.has(nombre) ? { name: nombre, value: cookiesPeticion.get(nombre)! } : undefined),
  }),
  headers: async () => new Headers(),
}));

const BASE = "http://setops.local";
const entornoOriginal = { ...process.env };

afterEach(() => {
  process.env = { ...entornoOriginal };
  cookiesPeticion.clear();
});

function pedir(ruta: string, metodo = "GET", cabeceras: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(ruta, BASE), { method: metodo, headers: cabeceras });
}

const sigue = (r: Response) => r.headers.get("x-middleware-next") === "1";

describe("la variable y sus parámetros", () => {
  it("SETOPS_DEMO solo se enciende con si, sí, 1 o true", () => {
    for (const v of ["si", "SI", " sí ", "1", "true", "True"]) expect(modoDemo({ SETOPS_DEMO: v }), v).toBe(true);
    for (const v of [undefined, "", "no", "0", "false", "demo", "yes"]) expect(modoDemo({ SETOPS_DEMO: v }), String(v)).toBe(false);
  });

  it("SETOPS_DEMO_CONGELADA congela las cajas simuladas solo si vale si, 1 o true", () => {
    for (const v of ["si", "Sí", "1", "true"]) expect(demoCongelada({ SETOPS_DEMO_CONGELADA: v }), v).toBe(true);
    for (const v of [undefined, "", "no", "0"]) expect(demoCongelada({ SETOPS_DEMO_CONGELADA: v }), String(v)).toBe(false);
  });

  it("días, puerto y hora del reinicio, con sus valores por defecto y sus errores", () => {
    expect(diasDemo({})).toBe(60);
    expect(diasDemo({ SETOPS_DEMO_DIAS: "7" })).toBe(7);
    expect(() => diasDemo({ SETOPS_DEMO_DIAS: "0" })).toThrow(/SETOPS_DEMO_DIAS/);
    expect(() => diasDemo({ SETOPS_DEMO_DIAS: "1e2" })).toThrow(/SETOPS_DEMO_DIAS/);
    expect(puertoDemo({})).toBe(8081);
    expect(puertoDemo({ SETOPS_DEMO_PUERTO: "0" })).toBe(0);
    expect(() => puertoDemo({ SETOPS_DEMO_PUERTO: "70000" })).toThrow(/SETOPS_DEMO_PUERTO/);
    expect(reinicioDemo({})).toEqual({ hora: 4, minuto: 30 });
    expect(reinicioDemo({ SETOPS_DEMO_REINICIO: "23:05" })).toEqual({ hora: 23, minuto: 5 });
    expect(reinicioDemo({ SETOPS_DEMO_REINICIO: "no" })).toBeNull();
    expect(() => reinicioDemo({ SETOPS_DEMO_REINICIO: "25:00" })).toThrow(/SETOPS_DEMO_REINICIO/);
  });

  it("escribe todo lo que no es GET ni HEAD; la copia está vetada", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "post"]) expect(metodoQueEscribe(m), m).toBe(true);
    for (const m of ["GET", "HEAD", "get"]) expect(metodoQueEscribe(m), m).toBe(false);
    expect(rutaVetadaEnDemo("/api/copia")).toBe(true);
    expect(rutaVetadaEnDemo("/api/copias")).toBe(false);
    expect(rutaVetadaEnDemo("/api/salud")).toBe(false);
  });
});

describe("base de datos", () => {
  it("en demo, siempre la suya: ni SETOPS_DB ni DATABASE_URL", () => {
    const real = { SETOPS_DB: "/data/real.db", DATABASE_URL: "file:/data/setops.db" };
    expect(rutaBaseDeDatos({ ...real, SETOPS_DEMO: "si" })).toBe(path.join(os.tmpdir(), "setops-demo.db"));
    expect(rutaBaseDeDatos({ ...real, SETOPS_DEMO: "si", SETOPS_DEMO_DB: "/tmp/x/demo.db" })).toBe("/tmp/x/demo.db");
    expect(rutaBaseDemo({ SETOPS_DEMO_DB: "  " })).toBe(path.join(os.tmpdir(), "setops-demo.db"));
  });

  it("sin demo, la de siempre (aunque haya SETOPS_DEMO_DB)", () => {
    expect(rutaBaseDeDatos({ SETOPS_DB: "/data/real.db", SETOPS_DEMO_DB: "/tmp/demo.db" })).toBe("/data/real.db");
    expect(rutaBaseDeDatos({ DATABASE_URL: "file:/data/setops.db", SETOPS_DEMO: "no" })).toBe("/data/setops.db");
  });

  it("borrarBaseDemo quita la base y su WAL, y no falla si no están", () => {
    const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-demo-test-"));
    const ruta = path.join(carpeta, "demo.db");
    for (const s of ["", "-wal", "-shm"]) writeFileSync(ruta + s, "x");
    borrarBaseDemo(ruta);
    for (const s of ["", "-wal", "-shm"]) expect(existsSync(ruta + s)).toBe(false);
    expect(() => borrarBaseDemo(ruta)).not.toThrow();
    rmSync(carpeta, { recursive: true, force: true });
  });
});

describe("contraseña", () => {
  it("en demo se entra sin contraseña aunque SETOPS_CLAVE esté puesta", () => {
    expect(claveConfigurada({ SETOPS_CLAVE: "secreta", SETOPS_DEMO: "si" })).toBeNull();
  });

  it("sin demo, SETOPS_CLAVE se respeta", () => {
    expect(claveConfigurada({ SETOPS_CLAVE: "secreta" })).toBe("secreta");
    expect(claveConfigurada({ SETOPS_CLAVE: "secreta", SETOPS_DEMO: "no" })).toBe("secreta");
  });
});

describe("proxy en demo", () => {
  beforeEach(() => {
    process.env.SETOPS_DEMO = "si";
    process.env.SETOPS_CLAVE = "una-clave-que-no-cuenta";
  });

  it("deja pasar los GET y HEAD sin sesión, también con SETOPS_CLAVE", () => {
    for (const ruta of ["/", "/inicio", "/estaciones/1", "/api/v1/estaciones", "/sistema", "/cultivos.csv"]) {
      expect(sigue(proxy(pedir(ruta))), ruta).toBe(true);
    }
    expect(sigue(proxy(pedir("/", "HEAD")))).toBe(true);
  });

  it("rechaza con 403 todo lo que no es GET ni HEAD, en cualquier ruta", async () => {
    for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) {
      for (const ruta of ["/", "/estaciones/1", "/api/v1/estaciones", "/entrar", "/api/salud"]) {
        const r = proxy(pedir(ruta, metodo));
        expect(r.status, `${metodo} ${ruta}`).toBe(403);
        expect(sigue(r)).toBe(false);
      }
    }
  });

  it("una acción de servidor recibe JSON; un formulario sin JavaScript, una página con «Volver»", async () => {
    const accion = proxy(pedir("/estaciones/1", "POST", { "next-action": "abc123", accept: "text/x-component" }));
    expect(accion.status).toBe(403);
    expect(await accion.json()).toMatchObject({ error: "demo" });
    const formulario = proxy(pedir("/estaciones/1", "POST", { accept: "text/html", "content-type": "application/x-www-form-urlencoded" }));
    expect(formulario.status).toBe(403);
    expect(formulario.headers.get("content-type")).toContain("text/html");
    const html = await formulario.text();
    expect(html).toContain("Instancia de demostración");
    expect(html).toContain('<a href="/">Volver</a>');
    // «Volver» lleva a la página de la que venía, si es de esta web.
    const conOrigen = proxy(pedir("/tareas", "POST", { accept: "text/html", referer: `${BASE}/tareas?vista=hoy` }));
    expect(await conOrigen.text()).toContain('<a href="/tareas?vista=hoy">Volver</a>');
    const deFuera = proxy(pedir("/tareas", "POST", { accept: "text/html", referer: 'https://otra.web/"><script>' }));
    expect(await deFuera.text()).toContain('<a href="/">Volver</a>');
  });

  it("GET /api/copia da 403", async () => {
    const r = proxy(pedir("/api/copia"));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ error: "demo" });
  });
});

describe("quien solo puede ver (src/lib/acceso.ts)", () => {
  const ver = { [CABECERA_ACCESO]: "ver" };

  it("ve la web, pero no escribe en ninguna ruta", async () => {
    for (const ruta of ["/", "/estaciones/1", "/tareas", "/api/v1/estaciones", "/sistemas"]) {
      expect(sigue(proxy(pedir(ruta, "GET", ver))), ruta).toBe(true);
      const r = proxy(pedir(ruta, "POST", ver));
      expect(r.status, ruta).toBe(403);
    }
    const accion = proxy(pedir("/estaciones/1", "POST", { ...ver, "next-action": "abc" }));
    expect(await accion.json()).toMatchObject({ error: "solo_ver" });
  });

  it("no abre Sistema ni la copia, tampoco escritas de otra forma", async () => {
    for (const ruta of ["/sistema", "/sistema?calendario=ver", "/sistema/errores/descargar", "/%73istema", "/Sistema", "/api/copia", "/api/copia/x.db", "/%E0%A4%A"]) {
      expect(proxy(pedir(ruta, "GET", ver)).status, ruta).toBe(403);
    }
    const pagina = proxy(pedir("/sistema", "GET", { ...ver, accept: "text/html" }));
    expect(await pagina.text()).toContain("Solo para administradores");
  });

  it("la cabecera solo quita permisos: con otro valor, o sin ella, todo igual", () => {
    expect(sigue(proxy(pedir("/sistema", "POST", { [CABECERA_ACCESO]: "todo" })))).toBe(true);
    process.env.SETOPS_CLAVE = "secreta";
    expect(proxy(pedir("/tareas", "POST", { [CABECERA_ACCESO]: "todo" })).status).toBe(401);
    expect(sigue(proxy(pedir("/tareas", "GET", ver)))).toBe(false);
  });
});

describe("sin demo, el proxy hace lo de siempre", () => {
  it("sin contraseña deja pasar todo, POST incluido, y la copia", () => {
    delete process.env.SETOPS_DEMO;
    delete process.env.SETOPS_CLAVE;
    expect(sigue(proxy(pedir("/estaciones/1", "POST", { "next-action": "abc" })))).toBe(true);
    expect(sigue(proxy(pedir("/api/copia")))).toBe(true);
  });

  it("con contraseña, sin sesión redirige o da 401, y con sesión pasa", () => {
    delete process.env.SETOPS_DEMO;
    process.env.SETOPS_CLAVE = "secreta";
    const portada = proxy(pedir("/"));
    expect([303, 307, 308]).toContain(portada.status);
    expect(new URL(portada.headers.get("location")!).pathname).toBe("/entrar");
    expect(proxy(pedir("/estaciones/1", "POST", { "next-action": "abc" })).status).toBe(401);
    const conSesion = pedir("/api/copia", "GET", { cookie: `${COOKIE_SESION}=${crearValorSesion("secreta")}` });
    expect(sigue(proxy(conSesion))).toBe(true);
  });
});

describe("segunda capa: exigirSesion y la copia", () => {
  it("en demo, exigirSesion lanza SoloLectura y rechazarEnDemo también", async () => {
    process.env.SETOPS_DEMO = "si";
    const { exigirSesion, rechazarEnDemo, SoloLectura } = await import("@/lib/sesion-servidor");
    await expect(exigirSesion()).rejects.toBeInstanceOf(SoloLectura);
    await expect(exigirSesion()).rejects.toThrow("En la demo no se puede modificar nada.");
    expect(() => rechazarEnDemo()).toThrow(SoloLectura);
  });

  it("sin demo, exigirSesion deja pasar sin contraseña y rechazarEnDemo no hace nada", async () => {
    delete process.env.SETOPS_DEMO;
    delete process.env.SETOPS_CLAVE;
    const { exigirSesion, rechazarEnDemo } = await import("@/lib/sesion-servidor");
    await expect(exigirSesion()).resolves.toBeUndefined();
    expect(() => rechazarEnDemo()).not.toThrow();
  });

  it("una acción real (cambiar el tema) no escribe ni su cookie en la demo", async () => {
    process.env.SETOPS_DEMO = "si";
    const { cambiarTema } = await import("@/app/acciones");
    const datos = new FormData();
    datos.set("tema", "oscuro");
    await expect(cambiarTema(datos)).rejects.toThrow("En la demo no se puede modificar nada.");
  });

  it("en demo, la copia responde 403 sin hacer VACUUM", async () => {
    process.env.SETOPS_DEMO = "si";
    const { respuestaCopia } = await import("@/lib/copia");
    const db = { prepare: () => { throw new Error("no debería tocar la base"); } } as unknown as DatabaseSync;
    const r = await respuestaCopia({ db });
    expect(r.status).toBe(403);
  });
});

describe("lo que se apaga y lo que cambia de sitio", () => {
  it("en demo no hay canales de notificación aunque haya variables", () => {
    const env = { SETOPS_NTFY_URL: "https://ntfy.sh/x", SETOPS_TELEGRAM_TOKEN: "1:a", SETOPS_TELEGRAM_CHAT: "2" };
    expect(canalesDesdeEntorno({ ...env, SETOPS_DEMO: "si" }).canales).toEqual([]);
    expect(canalesDesdeEntorno(env).canales).toHaveLength(2);
  });

  it("el panel: en / sin demo, en /inicio en demo; los dos marcan «Panel»", () => {
    delete process.env.SETOPS_DEMO;
    expect(rutaInicio()).toBe("/");
    expect(entradasNav()[0]).toMatchObject({ id: "panel", href: "/" });
    process.env.SETOPS_DEMO = "si";
    expect(rutaInicio()).toBe(RUTA_PANEL_DEMO);
    expect(entradaActiva("/inicio")).toBe("panel");
    expect(entradaActiva("/")).toBe("panel");
  });
});

describe("reinicio diario", () => {
  const zona = "Europe/Madrid";
  const ms = (iso: string) => Date.parse(iso);

  it("toca salir a la hora pedida de hoy o, si ya pasó, de mañana", () => {
    // 2026-12-07 03:00 en Madrid (UTC+1) → 04:30 es dentro de hora y media.
    expect(msHastaReinicio(4, 30, zona, ms("2026-12-07T02:00:00Z"))).toBe(90 * 60_000);
    // 05:00 → mañana a las 04:30: 23 h 30 min.
    expect(msHastaReinicio(4, 30, zona, ms("2026-12-07T04:00:00Z"))).toBe((23 * 60 + 30) * 60_000);
    // Justo a la hora: mañana, no ahora (si no, saldría en bucle al volver a arrancar).
    expect(msHastaReinicio(4, 30, zona, ms("2026-12-07T03:30:00Z"))).toBe(24 * 3600_000);
    // Fin de mes y de año.
    expect(new Date(ms("2026-12-31T22:00:00Z") + msHastaReinicio(4, 30, zona, ms("2026-12-31T22:00:00Z"))).toISOString()).toBe(
      "2027-01-01T03:30:00.000Z",
    );
  });

  it("con el cambio de hora sigue saliendo a las 04:30 de la hora local", () => {
    // 2027-03-28: en Madrid las 02:00 pasan a 03:00 (UTC+2 desde entonces).
    const antes = ms("2027-03-27T23:00:00Z"); // 00:00 locales
    expect(new Date(antes + msHastaReinicio(4, 30, zona, antes)).toISOString()).toBe("2027-03-28T02:30:00.000Z");
  });
});

describe("arranque", () => {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-demo-arranque-"));
  afterAll(() => rmSync(carpeta, { recursive: true, force: true }));

  it("siembra su base, arranca las cuatro cajas en 127.0.0.1 y no abre la base real", async () => {
    const real = path.join(carpeta, "real.db");
    const conexionReal = new DatabaseSync(real);
    conexionReal.exec("CREATE TABLE marca (x)");
    conexionReal.close();
    const antes = statSync(real).mtimeMs;
    const demo = path.join(carpeta, "demo.db");
    writeFileSync(demo, "restos de ayer");
    process.env = {
      ...process.env,
      SETOPS_DEMO: "si",
      SETOPS_DB: real,
      DATABASE_URL: `file:${real}`,
      SETOPS_DEMO_DB: demo,
      SETOPS_DEMO_DIAS: "1",
      SETOPS_DEMO_PUERTO: "0",
    };
    const g = globalThis as unknown as { __setopsDb?: DatabaseSync };
    const cerrarCompartida = () => {
      g.__setopsDb?.close();
      g.__setopsDb = undefined;
    };
    cerrarCompartida();
    const { prepararDemo, pararDemo } = await import("@/lib/demo-arranque");
    const salir = vi.fn();
    try {
      const r = await prepararDemo(process.env, { salir });
      expect(r.ruta).toBe(demo);
      expect(r.dias).toBe(1);
      // Las cajas imitan el firmware de hoy: la ráfaga y el reposo, en los ajustes de la instalación.
      const ajustes = await (await fetch(`http://${r.direcciones.caja1}/api/ajustes`)).json();
      expect(ajustes).toMatchObject({ atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90 });
      expect(Object.keys(r.direcciones)).toEqual(["caja1", "caja2", "caja3", "caja4"]);
      for (const d of Object.values(r.direcciones)) {
        expect(d).toMatch(/^127\.0\.0\.1:\d+$/);
        const info = (await (await fetch(`http://${d}/api/info`)).json()) as { nombre: string };
        expect(Object.keys(r.direcciones)).toContain(info.nombre);
      }
      const base = new DatabaseSync(demo, { readOnly: true });
      const estaciones = base.prepare("SELECT id, nombre, direccion FROM estaciones ORDER BY id").all();
      base.close();
      expect(estaciones).toEqual([
        { id: 1, nombre: "caja1", direccion: r.direcciones.caja1 },
        { id: 2, nombre: "caja2", direccion: r.direcciones.caja2 },
        { id: 3, nombre: "caja3", direccion: r.direcciones.caja3 },
        { id: 4, nombre: "caja4", direccion: r.direcciones.caja4 },
      ]);
      expect(r.reinicio_ms).toBeGreaterThan(0);
      expect(salir).not.toHaveBeenCalled();
      // La base real, ni abierta (no tiene las migraciones) ni tocada.
      const comprobar = new DatabaseSync(real, { readOnly: true });
      expect(comprobar.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([{ name: "marca" }]);
      comprobar.close();
      expect(statSync(real).mtimeMs).toBe(antes);
    } finally {
      await pararDemo();
      cerrarCompartida();
    }
  }, 90_000);
});
