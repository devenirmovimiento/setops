// La imagen se compila sin tests/ (.dockerignore) y `next build` comprueba los tipos de todo lo
// que incluye tsconfig.json. Un archivo que entra en la imagen e importa de tests/ pasa el CI
// (que sí tiene tests/) y rompe el despliegue: así cayeron dos en atlas el 2026-12-08.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB = path.resolve(__dirname, "..");
const IGNORADOS = readFileSync(path.join(WEB, ".dockerignore"), "utf8")
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));

function ignorado(rel: string): boolean {
  return IGNORADOS.some((p) => rel === p || rel.startsWith(`${p}/`));
}

function codigo(dir: string, fuera: string[] = []): string[] {
  for (const e of readdirSync(path.join(WEB, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (ignorado(rel)) continue;
    if (e.isDirectory()) codigo(rel, fuera);
    else if (/\.(ts|tsx|mts)$/.test(e.name)) fuera.push(rel);
  }
  return fuera;
}

describe("contexto de la imagen Docker", () => {
  it("nada de lo que entra en la imagen importa de tests/", () => {
    const culpables = [...codigo("src"), ...codigo("scripts")].filter((rel) =>
      /from\s+["'](\.\.\/)+tests\//.test(readFileSync(path.join(WEB, rel), "utf8")),
    );
    expect(culpables).toEqual([]);
  });
});
