// El navegador de las pruebas e2e y visuales (tests/e2e/navegador.ts): un solo sitio lo arranca,
// la variable que lo hace obligatorio y el resumen de los archivos que lo saltaron.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { motivo, navegadorObligatorio } from "./e2e/navegador";
import { resumirSaltados } from "./e2e/navegador-registro";

const TESTS = fileURLToPath(new URL(".", import.meta.url));

describe("navegador de las pruebas", () => {
  it("nadie arranca Chromium ni WebKit fuera de tests/e2e/navegador.ts", () => {
    const fuera = ["e2e", "visual"].flatMap((carpeta) =>
      readdirSync(path.join(TESTS, carpeta))
        .filter((f) => f.endsWith(".ts") && f !== "navegador.ts")
        .filter((f) => /(chromium|webkit)\.launch\(/.test(readFileSync(path.join(TESTS, carpeta, f), "utf8")))
        .map((f) => `${carpeta}/${f}`),
    );
    expect(fuera).toEqual([]);
  });

  it("solo SETOPS_E2E_NAVEGADOR=obligatorio lo hace obligatorio", () => {
    expect(navegadorObligatorio({ SETOPS_E2E_NAVEGADOR: "obligatorio" })).toBe(true);
    expect(navegadorObligatorio({ SETOPS_E2E_NAVEGADOR: " Obligatorio " })).toBe(true);
    expect(navegadorObligatorio({})).toBe(false);
    expect(navegadorObligatorio({ SETOPS_E2E_NAVEGADOR: "no" })).toBe(false);
  });

  it("el motivo es la primera línea que dice qué falta, sin el marco de Playwright", () => {
    expect(motivo(new Error("browserType.launch: Executable doesn't exist at /ruta\n=====\nmás"))).toBe(
      "browserType.launch: Executable doesn't exist at /ruta",
    );
    const sinBibliotecas = [
      "browserType.launch: ",
      "╔══════════════════════════════════════════════════════╗",
      "║ Host system is missing dependencies to run browsers. ║",
      "║     sudo npx playwright install-deps                 ║",
      "╚══════════════════════════════════════════════════════╝",
    ].join("\n");
    expect(motivo(new Error(sinBibliotecas))).toBe("Host system is missing dependencies to run browsers.");
    expect(motivo("")).toBe("error desconocido");
  });

  it("el resumen dice cuántos archivos se saltaron y por qué; sin ninguno, nada", () => {
    const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-navegador-"));
    try {
      const registro = path.join(carpeta, "saltados.jsonl");
      expect(resumirSaltados(registro)).toBeNull();
      writeFileSync(registro, "");
      expect(resumirSaltados(registro)).toBeNull();
      const porque = "browserType.launch: Executable doesn't exist";
      writeFileSync(
        registro,
        [{ nombre: "movil.e2e.ts", porque }, { nombre: "alertas.e2e.ts", porque }].map((s) => JSON.stringify(s)).join("\n") + "\n",
      );
      const resumen = resumirSaltados(registro) ?? "";
      expect(resumen).toContain("2 archivos han saltado sus pruebas con navegador (alertas.e2e.ts, movil.e2e.ts)");
      expect(resumen).toContain(porque);
      expect(resumen).toContain("SETOPS_E2E_NAVEGADOR=obligatorio");
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });
});
