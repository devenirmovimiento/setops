// Novedades de la web (src/lib/novedades.ts y /referencia/novedades): las entradas de la web del
// CHANGELOG hasta la versión instalada, el aviso solo tras una actualización y la página.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Fragment, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/referencia/novedades",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { partesEnLinea } from "@/app/componentes/en-linea";
import { abrirBaseDeDatos } from "@/lib/db";
import { compararVersiones } from "@/lib/firmware-disponible";
import {
  AJUSTE_NOVEDADES,
  VERSION_WEB,
  entradasWeb,
  hayNovedadesSinVer,
  leerNovedades,
  marcarNovedadesVistas,
  olvidarNovedades,
  rutasChangelog,
} from "@/lib/novedades";

const CHANGELOG = `# Cambios

Texto de cabecera.

## Sin publicar

### Web

- Glosario en \`/referencia/ayuda\`, con **todos** los términos
  y su explicación.
- Novedades tras actualizar.

### Firmware

- Algo de la placa.

## Firmware 0.4.0 — 2026-12-03

- Cambio del firmware.

## Web 0.3.0 — 2026-12-10

- De una versión futura.

## Web 0.1.0 — 2026-12-01

- Alta de estaciones.
- Gráficas.

## Web 0.0.9 — 2026-11-20

- La primera.
`;

let db: DatabaseSync;
let carpeta: string;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  carpeta = mkdtempSync(path.join(tmpdir(), "setops-novedades-"));
  olvidarNovedades();
});
afterEach(() => {
  db.close();
  compartida.db = null;
  rmSync(carpeta, { recursive: true, force: true });
  olvidarNovedades();
});

describe("entradasWeb", () => {
  it("lo «Sin publicar» de la web y cada «Web X.Y.Z» hasta la instalada; nada del firmware", () => {
    const e = entradasWeb(CHANGELOG, "0.1.0");
    expect(e.map((x) => x.version)).toEqual([null, "0.1.0", "0.0.9"]);
    expect(e[0].cambios).toEqual(["Glosario en `/referencia/ayuda`, con **todos** los términos y su explicación.", "Novedades tras actualizar."]);
    expect(e[1]).toEqual({ version: "0.1.0", nota: "2026-12-01", cambios: ["Alta de estaciones.", "Gráficas."] });
    expect(JSON.stringify(e)).not.toContain("firmware");
    expect(JSON.stringify(e)).not.toContain("placa");
  });

  it("sin nada de la web en «Sin publicar», empieza por la última versión", () => {
    const e = entradasWeb(CHANGELOG.replace("### Web\n\n- Glosario en `/referencia/ayuda`, con **todos** los términos\n  y su explicación.\n- Novedades tras actualizar.\n\n", ""), "0.3.0");
    expect(e.map((x) => x.version)).toEqual(["0.3.0", "0.1.0", "0.0.9"]);
  });

  it("lee el CHANGELOG del repositorio con la versión de web/package.json", () => {
    const novedades = leerNovedades({}, path.join(__dirname, ".."));
    expect(novedades.huella).toMatch(/^[0-9a-f]{16}$/);
    expect(novedades.entradas.length).toBeGreaterThan(0);
    expect(novedades.entradas.every((e) => e.version === null || (compararVersiones(e.version, VERSION_WEB) ?? 1) <= 0)).toBe(true);
  });
});

describe("dónde se busca", () => {
  it("primero SETOPS_CHANGELOG, luego la carpeta de la web y la de arriba; sin ninguno, sin huella", () => {
    expect(rutasChangelog({ SETOPS_CHANGELOG: "/x/CAMBIOS.md" }, "/app")).toEqual(["/x/CAMBIOS.md", "/app/CHANGELOG.md", "/CHANGELOG.md"]);
    expect(leerNovedades({}, path.join(carpeta, "a", "b"))).toEqual({ entradas: [], huella: null });
  });

  it("con un CHANGELOG en la carpeta de la web, lo usa", () => {
    writeFileSync(path.join(carpeta, "CHANGELOG.md"), CHANGELOG);
    const n = leerNovedades({}, carpeta);
    expect(n.entradas[0].version).toBeNull();
    expect(n.huella).not.toBeNull();
  });
});

describe("aviso tras una actualización", () => {
  it("la primera vez solo apunta la huella; después avisa si cambia, hasta que se ven", () => {
    expect(hayNovedadesSinVer("aaaa", db)).toBe(false);
    expect(db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_NOVEDADES)).toEqual({ valor: "aaaa" });
    expect(hayNovedadesSinVer("aaaa", db)).toBe(false);
    // Se ha actualizado la web: otra huella.
    expect(hayNovedadesSinVer("bbbb", db)).toBe(true);
    marcarNovedadesVistas("bbbb", db);
    expect(hayNovedadesSinVer("bbbb", db)).toBe(false);
    // Sin CHANGELOG no hay nada que avisar.
    expect(hayNovedadesSinVer(null, db)).toBe(false);
  });
});

describe("/referencia/novedades", () => {
  it("enseña la versión instalada y sus cambios, y las da por vistas", async () => {
    const { default: Novedades } = await import("@/app/referencia/novedades/page");
    const html = renderToStaticMarkup(await Novedades());
    expect(html).toContain(`<strong data-version-web="true">${VERSION_WEB}</strong>`);
    expect(html).toMatch(/data-novedades="/);
    expect(hayNovedadesSinVer(leerNovedades().huella, db)).toBe(false);
  });

  it("el markdown en línea: código, negrita y enlaces de fuera; los relativos se quedan en texto", () => {
    const html = renderToStaticMarkup(
      createElement(Fragment, null, ...partesEnLinea("Ver `npm start`, **ojo** y [docs](https://example.org/a) o [AGENTS.md](AGENTS.md).")),
    );
    expect(html).toBe(
      'Ver <code>npm start</code>, <strong>ojo</strong> y <a href="https://example.org/a" rel="noreferrer">docs</a> o AGENTS.md.',
    );
  });
});
