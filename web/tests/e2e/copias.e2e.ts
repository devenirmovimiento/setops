// Las copias de seguridad programadas de extremo a extremo: la web arranca con la carpeta de
// copias sin permisos de escritura (y una copia de hace tres días dentro) y un webhook de
// mentira (un servidor HTTP de este test). Llega un solo aviso del fallo, el inicio lo dice en
// «Qué toca ahora», /sistema lista la copia con su tamaño y la descarga funciona; un nombre que
// no es de copia da 404 y /api/salud no lleva la ruta. Al devolver los permisos, la siguiente
// vuelta copia, llega la recuperación y el inicio deja de decirlo.

import { chmodSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const VIEJA = "setops-copia-2026-01-01-0330.db";

let e: EntornoE2E;
let gancho: Server;
let carpeta: string;
const avisos: { tipo: string; copia?: { estado: string } }[] = [];

beforeAll(async () => {
  gancho = createServer((peticion, respuesta) => {
    let cuerpo = "";
    peticion.on("data", (d) => (cuerpo += d));
    peticion.on("end", () => {
      avisos.push(JSON.parse(cuerpo));
      respuesta.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((listo) => gancho.listen(0, "127.0.0.1", listo));
  const puerto = (gancho.address() as AddressInfo).port;
  carpeta = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-e2e-copias-"));
  writeFileSync(path.join(carpeta, VIEJA), "copia vieja");
  const hace3Dias = Date.now() / 1000 - 3 * 86_400;
  utimesSync(path.join(carpeta, VIEJA), hace3Dias, hace3Dias);
  chmodSync(carpeta, 0o555);
  e = await arrancarEntorno(
    [],
    // Sin ninguna caja, el inicio no enseña la cola: una que no responde basta.
    (db) => {
      db.prepare(
        "INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES ('AA:BB:CC:DD:EE:61', 'caja1', '127.0.0.1:1', 'manual', ?)",
      ).run(new Date().toISOString());
    },
    {
    SETOPS_COPIAS_DIR: carpeta,
      SETOPS_WEBHOOK_URL: `http://127.0.0.1:${puerto}/gancho`,
    },
  );
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await new Promise((listo) => gancho?.close(listo));
  if (carpeta) {
    chmodSync(carpeta, 0o755);
    rmSync(carpeta, { recursive: true, force: true });
  }
});

/** El HTML de `ruta` cuando cumple `condicion`, esperando a las vueltas del planificador. */
async function esperar(ruta: string, condicion: (html: string) => boolean, plazoMs = 150_000): Promise<string> {
  const hasta = Date.now() + plazoMs;
  let html = "";
  while (Date.now() < hasta) {
    html = (await (await e.pedir(ruta)).text()).replaceAll("<!-- -->", "");
    if (condicion(html)) return html;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(`${ruta} no llega al estado esperado:\n${html.slice(0, 2_000)}`);
}

describe("copias de seguridad programadas", () => {
  it("avisa del fallo una vez, lo dice el inicio y /sistema, y de la recuperación al arreglarlo", { timeout: 400_000 }, async () => {
    const inicio = await esperar("/", (h) => h.includes('data-que-toca="copia"'));
    expect(inicio).toMatch(/data-que-toca="copia" data-gravedad="grave"/);
    expect(inicio).toContain("La copia de seguridad falla");

    const sistema = await esperar("/sistema", (h) => h.includes('data-copias="fallo"'));
    expect(sistema).toContain("La última copia automática falló");
    expect(sistema).toContain(`data-copia="${VIEJA}"`);
    expect(sistema).toContain(`href="/api/copia/${VIEJA}"`);
    expect(sistema).toContain("11 B");

    const descarga = await e.pedir(`/api/copia/${VIEJA}`);
    expect(descarga.status).toBe(200);
    expect(await descarga.text()).toBe("copia vieja");
    for (const nombre of ["setops.db", "..%2Fsetops.db", `${VIEJA}.bak`]) {
      expect((await e.pedir(`/api/copia/${nombre}`)).status, nombre).toBe(404);
    }

    const salud = await (await e.pedir("/api/salud")).text();
    expect(JSON.parse(salud)).toMatchObject({ ok: true, copia: { configuradas: true, ok: false } });
    expect(salud).not.toContain(carpeta);

    // Un solo aviso aunque se reintente cada minuto.
    expect(avisos.filter((a) => a.tipo === "copia")).toEqual([expect.objectContaining({ copia: expect.objectContaining({ estado: "fallida" }) })]);

    chmodSync(carpeta, 0o755);
    const arreglado = await esperar("/", (h) => !h.includes('data-que-toca="copia"'));
    expect(arreglado).not.toContain("La copia de seguridad falla");
    const deNuevo = await esperar("/sistema", (h) => h.includes('data-copias="ok"'));
    expect(deNuevo).not.toContain("La última copia automática falló");
    // Solo los de copia: el lunes llega también el informe semanal de la caja, y la caja
    // que no responde manda además su propia alerta.
    const deCopia = () => avisos.filter((a) => a.tipo === "copia");
    const hasta = Date.now() + 30_000;
    while (deCopia().length < 2 && Date.now() < hasta) await new Promise((r) => setTimeout(r, 500));
    expect(deCopia().map((a) => a.copia?.estado)).toEqual(["fallida", "recuperada"]);
  });
});
