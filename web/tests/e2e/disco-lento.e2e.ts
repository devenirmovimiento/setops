// Con un disco que tarda segundos en guardar (tests/e2e/contar-escrituras.c retrasa cada
// sincronización), la web sigue respondiendo mientras se escribe de fondo y «Sistema» lo dice.
// Sin compilador de C no se puede simular y se salta.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compilarContador } from "./contador-escrituras";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const RETARDO_MS = 4_000;
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-disco-lento-"));
const biblioteca = compilarContador(carpeta);
const retardo = path.join(carpeta, "retardo");
let entorno: EntornoE2E;

describe.skipIf(biblioteca === null)("disco muy lento", () => {
  beforeAll(async () => {
    const cuentas = path.join(carpeta, "cuentas");
    writeFileSync(cuentas, Buffer.alloc(9 * 8));
    entorno = await arrancarEntorno([{ nombre: "caja-disco" }], undefined, {
      LD_PRELOAD: biblioteca!,
      SETOPS_CONTAR_CARPETA: os.tmpdir(),
      SETOPS_CONTAR_ARCHIVO: cuentas,
      SETOPS_CONTAR_RETARDO: retardo,
      SETOPS_BUSCAR_VERSIONES: "no",
    });
  }, 300_000);
  afterAll(async () => {
    await entorno?.parar();
    rmSync(carpeta, { recursive: true, force: true });
  });

  it("«Sistema» avisa y las páginas no esperan al disco", async () => {
    // Los primeros sondeos ya han pasado; la primera medida del disco va a los 10 s de arrancar.
    await new Promise((ok) => setTimeout(ok, 5_000));
    expect(await (await entorno.pedir("/sistema")).text()).not.toContain("data-disco-lento");
    writeFileSync(retardo, String(RETARDO_MS));
    let peor = 0;
    let avisa = false;
    const fin = Date.now() + 25_000;
    while (Date.now() < fin && !avisa) {
      const inicio = performance.now();
      avisa = (await (await entorno.pedir("/sistema")).text()).includes("data-disco-lento");
      peor = Math.max(peor, performance.now() - inicio);
      await new Promise((ok) => setTimeout(ok, 200));
    }
    expect(avisa).toBe(true);
    expect(peor).toBeLessThan(RETARDO_MS / 2);
  }, 60_000);
});
