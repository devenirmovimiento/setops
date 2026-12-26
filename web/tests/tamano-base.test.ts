// El tamaño previsto de la base y la retención que se recomienda (src/lib/tamano-base.ts).

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers({ host: "setops.lan" }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/sistema",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { sembrarMuchasCajas } from "../scripts/sembrar-muchas-cajas";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  BYTES_POR_HORA,
  BYTES_POR_LECTURA,
  bytesDeLecturas,
  crecimientoAnual,
  recomendarRetencion,
  tamanoDeLaBase,
  TAMANO_COMODO,
} from "@/lib/tamano-base";

describe("la retención recomendada", () => {
  it("no se recomienda con pocas cajas ni con una ya puesta", () => {
    expect(recomendarRetencion(2, null)).toBeNull();
    expect(recomendarRetencion(8, null)).toBeNull();
    expect(recomendarRetencion(30, 365)).toBeNull();
  });

  it("es la más larga con la que el histórico por minuto cabe en 1 GB, y 90 días como poco", () => {
    expect(recomendarRetencion(9, null)?.dias).toBe(365);
    expect(recomendarRetencion(12, null)?.dias).toBe(180);
    const treinta = recomendarRetencion(30, null)!;
    expect(treinta.dias).toBe(90);
    expect(treinta.conRetencion).toBeLessThanOrEqual(TAMANO_COMODO);
    expect(treinta.porAnio).toBeGreaterThan(2.5 * 1024 ** 3);
    expect(recomendarRetencion(200, null)?.dias).toBe(90);
  });
});

it("lo previsto se parece a lo que ocupan de verdad las lecturas", { timeout: 120_000 }, () => {
  const db = abrirBaseDeDatos(":memory:");
  sembrarMuchasCajas(db, { horas: 12 });
  const antes = tamanoDeLaBase(db);
  expect(antes).toBeGreaterThan(0);
  const cuantas = (tabla: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n);
  const minutos = cuantas("lecturas");
  const horas = cuantas("lecturas_hora");
  // Lo que se libera al vaciar cada tabla es lo que ocupaba, con sus índices.
  const libera = (tabla: string) => {
    db.exec("VACUUM");
    const con = tamanoDeLaBase(db);
    db.exec(`DELETE FROM ${tabla}`);
    db.exec("VACUUM");
    return con - tamanoDeLaBase(db);
  };
  const porHora = libera("lecturas_hora") / horas;
  const porLectura = libera("lecturas") / minutos;
  expect(porLectura / BYTES_POR_LECTURA).toBeGreaterThan(0.8);
  expect(porLectura / BYTES_POR_LECTURA).toBeLessThan(1.2);
  expect(porHora / BYTES_POR_HORA).toBeGreaterThan(0.6);
  expect(porHora / BYTES_POR_HORA).toBeLessThan(1.6);
  expect(crecimientoAnual(1)).toBeGreaterThan(bytesDeLecturas(1, 365));
  db.close();
});

describe("el aviso en «Sistema»", () => {
  afterEach(() => vi.unstubAllEnvs());
  const sistema = async (cajas: number, dias: string) => {
    vi.stubEnv("SETOPS_RETENCION_DIAS", dias);
    compartida.db = abrirBaseDeDatos(":memory:");
    const alta = compartida.db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')");
    for (let i = 0; i < cajas; i++) alta.run(`aa:aa:aa:aa:aa:${String(i).padStart(2, "0")}`, `caja${i}`, `caja${i}.local`);
    const { default: Sistema } = await import("@/app/sistema/page");
    const html = renderToStaticMarkup(createElement("div", null, await Sistema({ searchParams: Promise.resolve({}) })));
    return html.replace(/<!-- -->/g, "").replace(/\u00a0/g, " ");
  };

  it("con muchas cajas y sin retención, dice cuánto crecerá y qué poner; nada se borra solo", async () => {
    const html = await sistema(30, "");
    expect(html).toContain('data-recomendar-retencion="90"');
    expect(html).toContain("SETOPS_RETENCION_DIAS=90");
    expect(html).toMatch(/2,6 GB al año/);
    expect(html).toContain("la web no borra nada");
  });

  it("con la retención puesta o pocas cajas, no", async () => {
    expect(await sistema(30, "365")).not.toContain("data-recomendar-retencion");
    expect(await sistema(3, "")).not.toContain("data-recomendar-retencion");
  });
});
