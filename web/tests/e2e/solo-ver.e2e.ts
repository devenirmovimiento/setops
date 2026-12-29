// Un usuario de Home Assistant que solo puede ver (src/lib/acceso.ts), de extremo a extremo: con
// la cabecera que pone el proxy de ingress, la web se recorre, dice que solo se puede ver, no
// enseña Sistema y no deja escribir ni con JavaScript ni sin él.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Browser } from "playwright-core";
import { CABECERA_ACCESO, TEXTO_SOLO_VER } from "../../src/lib/acceso";
import { sembrar } from "../../scripts/sembrar";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const VER = { [CABECERA_ACCESO]: "ver" };
let e: EntornoE2E;
let id = 0;

beforeAll(async () => {
  e = await arrancarEntorno([], (db) => {
    id = sembrar(db, { dias: 1, direcciones: { caja1: "127.0.0.1:1", caja2: "127.0.0.1:2", caja3: "127.0.0.1:3", caja4: "127.0.0.1:4" } }).estaciones[0].id;
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

describe("usuario que solo puede ver", () => {
  it("recorre la web con el aviso y sin Sistema en la barra; un administrador, como siempre", async () => {
    for (const ruta of ["/", "/estaciones", `/estaciones/${id}`, `/estaciones/${id}/configuracion`, "/cultivos", "/tareas", "/actividad", "/graficas"]) {
      const r = await e.pedir(ruta, { headers: VER });
      expect(r.status, ruta).toBe(200);
      const html = await r.text();
      expect(html, ruta).toContain("data-solo-ver-aviso");
    }
    expect(await (await e.pedir("/")).text()).not.toContain("data-solo-ver");
  });

  it("Sistema, la copia y cualquier escritura dan 403", async () => {
    for (const ruta of ["/sistema", "/sistema/restablecer", "/api/copia"]) expect((await e.pedir(ruta, { headers: VER })).status, ruta).toBe(403);
    expect((await e.pedir("/tareas", { method: "POST", headers: VER })).status).toBe(403);
    expect((await e.pedir("/sistema")).status).toBe(200);
  });

  it.skipIf(!navegador)("al guardar sale el aviso y no se manda nada", async () => {
    const contexto = await navegador!.newContext({ extraHTTPHeaders: VER });
    const pagina = await contexto.newPage();
    const escrituras: string[] = [];
    pagina.on("request", (p) => {
      if (p.method() !== "GET") escrituras.push(p.url());
    });
    await pagina.goto(`${e.url}/tareas`, { waitUntil: "load" });
    // Con la página ya viva: el aviso lo saca la guarda, no el servidor.
    await pagina.waitForFunction(() => Object.keys(document.querySelector("[data-barra-lateral] button[name=barra]") ?? {}).some((k) => k.startsWith("__react")));
    expect(await pagina.locator("[data-barra-lateral] a[href='/sistema']").count()).toBe(0);
    await pagina.locator("[data-barra-lateral] button[name=barra]").click();
    await pagina.locator("[data-aviso-demo]").waitFor();
    expect(await pagina.locator("[data-aviso-demo]").textContent()).toContain(TEXTO_SOLO_VER);
    expect(escrituras).toEqual([]);
    await contexto.close();
  });
});
