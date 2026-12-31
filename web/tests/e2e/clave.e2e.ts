// Pruebas de extremo a extremo de la contraseña de acceso (`SETOPS_CLAVE`, src/proxy.ts):
// la web compilada con `next start` y la contraseña puesta, sin estaciones conectadas.
// La sesión se fabrica con `crearValorSesion`, como la firmaría la acción de entrar.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrar } from "../../scripts/sembrar";
import { COOKIE_SESION, crearValorSesion } from "../../src/lib/sesion";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const CLAVE = "clave-de-prueba-e2e";

let e: EntornoE2E;
let estacionId = 0;

beforeAll(async () => {
  e = await arrancarEntorno(
    [],
    (db) => {
      estacionId = sembrar(db, { dias: 1, direcciones: { caja1: "127.0.0.1:1", caja2: "127.0.0.1:2", caja3: "127.0.0.1:3", caja4: "127.0.0.1:4" } }).estaciones[0].id;
    },
    { SETOPS_CLAVE: CLAVE },
  );
});

afterAll(async () => {
  await e?.parar();
});

const sinSeguir: RequestInit = { redirect: "manual" };
const conSesion = (valor = crearValorSesion(CLAVE)): RequestInit => ({
  redirect: "manual",
  headers: { cookie: `${COOKIE_SESION}=${valor}` },
});

describe("web con SETOPS_CLAVE", () => {
  it("sin sesión, las páginas llevan a /entrar recordando a dónde se iba", async () => {
    const portada = await e.pedir("/", sinSeguir);
    expect([303, 307, 308]).toContain(portada.status);
    expect(new URL(portada.headers.get("location")!, e.url).pathname).toBe("/entrar");

    // Con subsección y parámetros: `desde` los conserva.
    const panel = await e.pedir(`/estaciones/${estacionId}/historico?rango=7d`, sinSeguir);
    expect([303, 307, 308]).toContain(panel.status);
    const destino = new URL(panel.headers.get("location")!, e.url);
    expect(destino.pathname).toBe("/entrar");
    expect(destino.searchParams.get("desde")).toBe(`/estaciones/${estacionId}/historico?rango=7d`);
  });

  it("la página de entrada pide la contraseña y no la enseña", async () => {
    const r = await e.pedir("/entrar", sinSeguir);
    expect(r.status).toBe(200);
    const pagina = await r.text();
    expect(pagina).toContain("<h1>Entrar</h1>");
    expect(pagina).toContain("<title>Entrar · setops</title>");
    expect(pagina).toMatch(/<input[^>]*type="password"/);
    expect(pagina).not.toContain(CLAVE);
  });

  it("sin sesión, la API, la copia y el CSV responden 401; la salud sigue libre", async () => {
    for (const ruta of ["/api/copia", "/api/v1/estaciones", "/api/buscar?q=caja", "/api/eventos", `/estaciones/${estacionId}/exportar.csv`, "/recetas/predefinida-girgola/receta.json", "/perfiles/perfiles.json", "/especies/especies.json", "/especies/especie.json?especie=1"]) {
      const r = await e.pedir(ruta, sinSeguir);
      expect(r.status, ruta).toBe(401);
      expect(((await r.json()) as { error: string }).error, ruta).toBe("no_autorizado");
    }
    expect((await e.pedir("/api/salud")).status).toBe(200);
  });

  it("una sesión mal firmada o caducada no vale", async () => {
    const otraClave = crearValorSesion("otra-clave");
    const caducada = crearValorSesion(CLAVE, Math.floor(Date.now() / 1000) - 31 * 86_400);
    for (const valor of [otraClave, caducada, "basura"]) {
      expect((await e.pedir("/api/copia", conSesion(valor))).status, valor).toBe(401);
    }
  });

  it("con sesión se ven las páginas y la copia, y /entrar lleva a la portada", async () => {
    const portada = await e.pedir("/estaciones", conSesion());
    expect(portada.status).toBe(200);
    expect(await portada.text()).toContain('data-estacion="caja1"');

    // La búsqueda global, solo con sesión: la página y la ruta de la paleta.
    const buscar = await e.pedir("/buscar?q=caja1", sinSeguir);
    expect([303, 307, 308]).toContain(buscar.status);
    expect(await (await e.pedir("/buscar?q=caja1", conSesion())).text()).toContain('data-grupo="estacion"');
    const paleta = await e.pedir("/api/buscar?q=caja1", conSesion());
    expect(paleta.status).toBe(200);
    expect(await paleta.text()).toContain('"tipo":"estacion"');

    // El flujo de la actualización en vivo, solo con sesión: abre y saluda.
    const control = new AbortController();
    const eventos = await e.pedir("/api/eventos", { ...conSesion(), signal: control.signal });
    expect(eventos.status).toBe(200);
    expect(eventos.headers.get("content-type")).toContain("text/event-stream");
    const primero = await eventos.body!.getReader().read();
    expect(new TextDecoder().decode(primero.value)).toContain("event: hola");
    control.abort();

    const copia = await e.pedir("/api/copia", conSesion());
    expect(copia.status).toBe(200);
    expect(new TextDecoder().decode(new Uint8Array(await copia.arrayBuffer()).subarray(0, 16))).toBe("SQLite format 3\0");

    const entrar = await e.pedir("/entrar", conSesion());
    expect([303, 307, 308]).toContain(entrar.status);
    expect(new URL(entrar.headers.get("location")!, e.url).pathname).toBe("/");
  });
});
