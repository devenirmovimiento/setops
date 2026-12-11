// globalSetup de vitest.e2e.config.ts y vitest.visual.config.ts: prepara el registro en el que
// `abrirNavegador` (navegador.ts) apunta los archivos que saltaron sus pruebas por no tener
// Chromium y, al terminar la ejecución, imprime cuántos fueron y por qué.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";

export const INSTALAR = "npx playwright install chromium";

/** Lee el registro de saltados y da el texto del resumen, o null si no se saltó ninguno. */
export function resumirSaltados(registro: string): string | null {
  let lineas: string[];
  try {
    lineas = readFileSync(registro, "utf8").split("\n").filter(Boolean);
  } catch {
    return null;
  }
  const saltados = lineas.map((l) => JSON.parse(l) as { nombre: string; porque: string });
  if (saltados.length === 0) return null;
  const nombres = [...new Set(saltados.map((s) => s.nombre))].sort();
  const motivos = [...new Set(saltados.map((s) => s.porque))];
  const archivos = nombres.length === 1 ? "1 archivo" : `${nombres.length} archivos`;
  return [
    `Sin Chromium: ${archivos} ha${nombres.length === 1 ? "" : "n"} saltado sus pruebas con navegador (${nombres.join(", ")}).`,
    `Motivo: ${motivos.join("; ")}`,
    `Instálalo con \`${INSTALAR}\`, o corre con SETOPS_E2E_NAVEGADOR=obligatorio para que falle en vez de saltarse.`,
  ].join("\n");
}

export default function prepararRegistro(project: TestProject) {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-navegador-"));
  const registro = path.join(carpeta, "saltados.jsonl");
  project.provide("navegadorSaltados", registro);
  return () => {
    const resumen = resumirSaltados(registro);
    if (resumen) console.warn(`\n${resumen}\n`);
    rmSync(carpeta, { recursive: true, force: true });
  };
}
