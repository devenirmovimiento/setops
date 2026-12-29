// Una tarea vencida lleva el mismo tono en toda la web, el de aviso: el de peligro es para las
// alertas graves (README.md, «Tareas»).

import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const HOJAS = globSync("src/app/estilos/**/*.css");
const css = HOJAS.map((h) => readFileSync(h, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
/** Las reglas sin anidar cuyo selector cumple `que`: su selector y lo que declaran. */
const reglas = (que: RegExp) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((r) => que.test(r[1])).map((r) => ({ selector: r[1].trim(), cuerpo: r[2] }));

describe("el tono de las tareas vencidas", () => {
  it.each([
    ["Panel, Tareas, cultivo y acciones rápidas", '.tarea-vence[data-vence="vencida"]'],
    ["calendario", '.cal-evento[data-estado="vencida"] a'],
    ["línea de vida del cultivo", '.lv-tarea[data-momento="vencida"]'],
    ["pared", '.pared-pie li[data-tarea="vencida"]'],
    ["contador de la barra", ".insignia-nav"],
  ])("%s: aviso", (_, selector) => {
    const suyas = reglas(/./).filter((r) => r.selector === selector);
    expect(suyas.some((r) => /(^|[\s;])color: var\(--aviso\)/.test(r.cuerpo))).toBe(true);
  });

  it("ninguna regla de lo vencido usa el peligro", () => {
    const vencidas = reglas(/="vencida"/);
    expect(vencidas.length).toBeGreaterThan(3);
    for (const r of vencidas) expect(r.cuerpo, r.selector).not.toContain("--peligro");
  });
});
