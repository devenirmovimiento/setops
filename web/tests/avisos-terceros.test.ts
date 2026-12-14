// La imagen Docker lleva LICENSE y los avisos de terceros (Dockerfile): web/LICENSE tiene
// que ser la de la raíz, y los avisos, cubrir los paquetes de producción y no los de
// desarrollo.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error: script de Node en JavaScript, sin tipos.
import { generarAvisos, paquetesDeProduccion } from "../scripts/avisos-terceros.mjs";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("licencia y avisos de terceros de la imagen", () => {
  it("web/LICENSE es igual que la LICENSE de la raíz", () => {
    expect(readFileSync(path.join(WEB, "LICENSE"), "utf8")).toBe(readFileSync(path.join(WEB, "../LICENSE"), "utf8"));
  });

  it("el Dockerfile copia LICENSE y los avisos a la imagen", () => {
    const dockerfile = readFileSync(path.join(WEB, "Dockerfile"), "utf8");
    expect(dockerfile).toMatch(/node scripts\/avisos-terceros\.mjs \/app\/AVISOS-DE-TERCEROS\.txt/);
    expect(dockerfile).toMatch(/^COPY LICENSE \.\/LICENSE$/m);
    expect(dockerfile).toMatch(/^COPY --from=build \/app\/AVISOS-DE-TERCEROS\.txt /m);
  });

  it("lista las dependencias de producción y deja fuera las de desarrollo", () => {
    const nombres = (paquetesDeProduccion(WEB) as { nombre: string }[]).map((p) => p.nombre);
    const propio = JSON.parse(readFileSync(path.join(WEB, "package.json"), "utf8"));
    for (const dep of Object.keys(propio.dependencies)) expect(nombres).toContain(dep);
    // Fuera, las que solo son de desarrollo: las que el lockfile marca `dev`. Una dependencia
    // de desarrollo que también cuelga de una de producción (`@types/react`, que piden Radix y
    // Base UI, de @bardioc/ui) va en la imagen y lleva su aviso.
    const lock = JSON.parse(readFileSync(path.join(WEB, "package-lock.json"), "utf8"));
    const soloDesarrollo = Object.keys(propio.devDependencies).filter((dep) => lock.packages[`node_modules/${dep}`]?.dev);
    expect(soloDesarrollo).toContain("vitest");
    for (const dep of soloDesarrollo) expect(nombres).not.toContain(dep);
  });

  it("incluye la versión, la licencia y el texto de la licencia de cada paquete", () => {
    const texto: string = generarAvisos(WEB);
    const next = JSON.parse(readFileSync(path.join(WEB, "node_modules/next/package.json"), "utf8"));
    expect(texto).toMatch(new RegExp(`^next@${next.version.replace(/\./g, "\\.")} +MIT$`, "m"));
    expect(texto).toContain(`--- next@${next.version} (MIT) ---`);
    expect(texto).toContain(readFileSync(path.join(WEB, "node_modules/react/LICENSE"), "utf8").trim());
    expect(texto).not.toMatch(/^vitest@/m);
  });
});
