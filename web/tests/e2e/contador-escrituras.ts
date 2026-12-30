// Compila tests/e2e/contar-escrituras.c, que se carga con LD_PRELOAD en el proceso de la web.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** La biblioteca, compilada en `carpeta`; `null` si no es Linux o no hay compilador de C. */
export function compilarContador(carpeta: string): string | null {
  if (process.platform !== "linux") return null;
  const salida = path.join(carpeta, "contar.so");
  const fuente = fileURLToPath(new URL("contar-escrituras.c", import.meta.url));
  const r = spawnSync("cc", ["-shared", "-fPIC", "-O2", "-o", salida, fuente, "-ldl"], { encoding: "utf8" });
  if (r.error) return null;
  if (r.status !== 0) throw new Error(`cc no ha podido compilar ${fuente}:\n${r.stderr}`);
  return salida;
}
