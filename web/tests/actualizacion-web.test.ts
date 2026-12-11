// La parte de la web de la actualización con un botón (src/lib/actualizacion-web.ts) y la
// sección «Versión» de /sistema: sin actualizador no hay botón ni peticiones (la instancia
// que sigue `main`), con uno falso la copia, el firmware y la petición; y /api/salud dice la
// versión.

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  PATRON_COPIA_ACTUALIZACION,
  estadoActualizador,
  hacerCopiaPrevia,
  nombreCopiaActualizacion,
  pedirActualizacion,
  pedirVuelta,
  urlActualizador,
} from "@/lib/actualizacion-web";
import { PATRON_COPIA } from "../../actualizador/logica.mjs";
import type { VersionDisponible } from "@/lib/version-disponible";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/sistema",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TOKEN = "k".repeat(40);
const CON = { SETOPS_ACTUALIZADOR_URL: "http://actualizador:8080/", SETOPS_ACTUALIZADOR_TOKEN: TOKEN };
const DISPONIBLE: VersionDisponible = {
  web: { version: "0.3.0", url: "https://github.com/x/y/releases/tag/web-v0.3.0", notas: "- **Nuevo** botón", publicada: null },
  firmware: { version: "0.22.0", url: "u", archivos: [], publicada: null },
  comprobado_en: 1000,
  error: null,
  etag: null,
};

const carpetas: string[] = [];
function carpeta(): string {
  const d = mkdtempSync(path.join(tmpdir(), "setops-act-"));
  carpetas.push(d);
  return d;
}

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'Caja 1', 'x', 'manual')").run();
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function actualizadorFalso(respuesta: { status: number; cuerpo: unknown } = { status: 202, cuerpo: { aceptada: true } }) {
  const peticiones: { url: string; metodo: string; token: string | null; cuerpo: unknown }[] = [];
  const pedir = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const cabeceras = new Headers(init?.headers);
    peticiones.push({
      url: String(url),
      metodo: init?.method ?? "GET",
      token: cabeceras.get("authorization"),
      cuerpo: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return Response.json(respuesta.cuerpo, { status: respuesta.status });
  });
  return { pedir: pedir as unknown as typeof fetch, peticiones };
}

describe("sin actualizador (la instancia de atlas)", () => {
  it("no hay URL, no se pregunta nada y las acciones lo dicen", async () => {
    const pedir = vi.fn();
    vi.stubGlobal("fetch", pedir);
    expect(urlActualizador({})).toBeNull();
    expect(urlActualizador({ SETOPS_ACTUALIZADOR_URL: "  " })).toBeNull();
    expect(await estadoActualizador({ env: {} })).toEqual({ configurado: false });
    const r = await pedirActualizacion({ env: {}, db, disponible: DISPONIBLE, instalada: "0.2.0", carpetaCopias: carpeta() });
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/no tiene actualizador/);
    expect((await pedirVuelta(true, { env: {} })).mensaje).toMatch(/no tiene actualizador/);
    expect(pedir).not.toHaveBeenCalled();
  });

  it("la sección «Versión» con la búsqueda apagada solo informa, sin peticiones", async () => {
    const pedir = vi.fn();
    vi.stubGlobal("fetch", pedir);
    const antes = { ...process.env };
    process.env.SETOPS_BUSCAR_VERSIONES = "no";
    delete process.env.SETOPS_ACTUALIZADOR_URL;
    try {
      const { SeccionVersion } = await import("@/app/sistema/seccion-version");
      const html = renderToStaticMarkup(createElement(SeccionVersion, { actualizador: await estadoActualizador() }));
      expect(html).toContain('<section id="version" data-seccion-sistema="version">');
      expect(html).toContain('data-busqueda-versiones="apagada"');
      expect(html).toContain("SETOPS_BUSCAR_VERSIONES=no");
      expect(html).not.toContain("data-formulario-version");
      expect(html).not.toContain("data-actualizador");
      expect(pedir).not.toHaveBeenCalled();
    } finally {
      process.env = antes;
    }
  });

  it("encendida y con una versión nueva guardada: novedades y cómo actualizar a mano; con actualizador, el botón", async () => {
    const antes = { ...process.env };
    delete process.env.SETOPS_BUSCAR_VERSIONES;
    delete process.env.SETOPS_ACTUALIZADOR_URL;
    try {
      const { db: compartida } = await import("@/lib/db");
      compartida()
        .prepare("INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES ('version_disponible', ?, 0) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor")
        .run(JSON.stringify({ ...DISPONIBLE, web: { ...DISPONIBLE.web, version: "99.0.0" } }));
      const { SeccionVersion } = await import("@/app/sistema/seccion-version");
      const html = renderToStaticMarkup(createElement(SeccionVersion, { actualizador: await estadoActualizador() }));
      expect(html).toContain('data-busqueda-versiones="encendida"');
      expect(html).toContain("sin enviar ningún dato tuyo");
      expect(html).toContain('data-version-nueva="99.0.0"');
      expect(html).toContain("<strong>Nuevo</strong> botón");
      expect(html).toMatch(/data-instrucciones-actualizar="(docker|codigo)"/);
      expect(html).not.toContain('data-formulario-version="actualizar"');

      Object.assign(process.env, CON);
      const { pedir } = actualizadorFalso({ status: 200, cuerpo: { version: "0.2.0", anterior: null, en_curso: false, ultima: null, actualizador: "0.2.0" } });
      vi.stubGlobal("fetch", pedir);
      const conBoton = renderToStaticMarkup(createElement(SeccionVersion, { actualizador: await estadoActualizador() }));
      expect(conBoton).toContain('data-formulario-version="actualizar"');
      expect(conBoton).toContain("Actualizar a 99.0.0");
    } finally {
      process.env = antes;
    }
  });
});

describe("con actualizador", () => {
  it("copia la base, baja el firmware nuevo y pide la versión de la comprobación (no otra)", async () => {
    const copias = carpeta();
    const firmware = carpeta();
    const { pedir, peticiones } = actualizadorFalso();
    const descargar = vi.fn(async () => ({ ok: true, mensaje: "Firmware 0.22.0 descargado." }));
    const r = await pedirActualizacion({
      env: { ...CON, SETOPS_FIRMWARE_DIR: firmware },
      db,
      fetch: pedir,
      disponible: DISPONIBLE,
      instalada: "0.2.0",
      carpetaCopias: copias,
      descargar,
    });
    expect(r).toMatchObject({ ok: true, version: "0.3.0" });
    expect(r.mensaje).toContain("Firmware 0.22.0 descargado.");
    expect(descargar).toHaveBeenCalledWith("0.22.0", expect.anything());
    const [copia] = readdirSync(copias);
    expect(copia).toMatch(PATRON_COPIA_ACTUALIZACION);
    // El mismo patrón que acepta el actualizador.
    expect(copia).toMatch(PATRON_COPIA);
    expect(peticiones).toEqual([{ url: "http://actualizador:8080/actualizar", metodo: "POST", token: `Bearer ${TOKEN}`, cuerpo: { version: "0.3.0", copia } }]);
  });

  it("sin versión más nueva, en demo o si la copia falla, no pide nada", async () => {
    const { pedir, peticiones } = actualizadorFalso();
    expect((await pedirActualizacion({ env: CON, db, fetch: pedir, disponible: DISPONIBLE, instalada: "0.3.0", carpetaCopias: carpeta() })).ok).toBe(false);
    expect((await pedirActualizacion({ env: { ...CON, SETOPS_DEMO: "si" }, db, fetch: pedir, disponible: DISPONIBLE, instalada: "0.2.0", carpetaCopias: carpeta() })).ok).toBe(false);
    const ocupada = path.join(carpeta(), "archivo");
    writeFileSync(ocupada, "no es una carpeta");
    const r = await pedirActualizacion({ env: CON, db, fetch: pedir, disponible: DISPONIBLE, instalada: "0.2.0", carpetaCopias: ocupada });
    expect(r.mensaje).toMatch(/No se actualiza sin copia/);
    expect(peticiones).toEqual([]);
  });

  it("explica un token malo o un actualizador que no contesta", async () => {
    const malo = actualizadorFalso({ status: 401, cuerpo: { error: "token" } });
    const r = await pedirActualizacion({ env: CON, db, fetch: malo.pedir, disponible: DISPONIBLE, instalada: "0.2.0", carpetaCopias: carpeta() });
    expect(r.mensaje).toMatch(/no acepta el token/);
    const caido = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await estadoActualizador({ env: CON, fetch: caido })).toMatchObject({ configurado: true, ok: false });
    expect((await pedirVuelta(false, { env: CON, fetch: caido })).ok).toBe(false);
  });

  it("volver: pide la anterior con o sin restaurar", async () => {
    const { pedir, peticiones } = actualizadorFalso({ status: 202, cuerpo: { aceptada: true, version: "0.2.0" } });
    expect(await pedirVuelta(true, { env: CON, fetch: pedir })).toMatchObject({ ok: true, version: "0.2.0" });
    expect(peticiones[0]).toMatchObject({ url: "http://actualizador:8080/volver", cuerpo: { restaurar: true } });
  });

  it("guarda las tres últimas copias", () => {
    const copias = carpeta();
    for (let i = 0; i < 5; i += 1) hacerCopiaPrevia("0.3.0", { db, carpeta: copias, ahora_ms: Date.UTC(2026, 11, 7, 10, 0, i) });
    expect(readdirSync(copias).sort()).toEqual([2, 3, 4].map((i) => nombreCopiaActualizacion("0.3.0", Date.UTC(2026, 11, 7, 10, 0, i))));
    expect(nombreCopiaActualizacion("0.3.0", Date.UTC(2026, 11, 7, 10, 15, 0))).toBe("setops-antes-de-0.3.0-20261207-101500.db");
  });
});

describe("/api/salud", () => {
  it("dice la versión de la web", async () => {
    const { GET } = await import("@/app/api/salud/route");
    const { VERSION_WEB } = await import("@/lib/novedades");
    const datos = await (await GET()).json();
    expect(datos).toMatchObject({ ok: true, version: VERSION_WEB });
  });
});
