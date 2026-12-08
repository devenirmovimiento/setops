// Fechas: todas salen de `src/lib/fechas.ts` (auditoría visual, «Inconsistencias entre
// páginas»: había seis formatos para lo mismo). Prueba sus estilos y que fuera de él nadie
// crea un `Intl.DateTimeFormat` ni formatea con `toLocaleDateString`/`toLocaleTimeString`.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { ESTILOS_FECHA, fechaIso, fechaRelativa, formatearDia, formatearFecha, formatoFecha } from "../src/lib/fechas";
import { Fecha } from "../src/app/componentes/fecha";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const ZONA = "Europe/Madrid";
// Lunes 7 de diciembre de 2026, 23:12:05 en Madrid.
const T = Date.UTC(2026, 11, 7, 22, 12, 5) / 1000;

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = path.join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.tsx?$/.test(n) ? [ruta] : [];
  });
}

describe("formato de fechas", () => {
  it("escribe cada estilo siempre igual", () => {
    expect(formatearFecha(T, "fecha", ZONA)).toBe("7 dic 2026");
    expect(formatearFecha(T, "fechaHora", ZONA)).toBe("7 dic 2026, 23:12");
    expect(formatearFecha(T, "fechaHoraSegundos", ZONA)).toBe("7 dic 2026, 23:12:05");
    expect(formatearFecha(T, "corta", ZONA)).toBe("7 dic");
    expect(formatearFecha(T, "cortaHora", ZONA)).toBe("7 dic, 23:12");
    expect(formatearFecha(T, "hora", ZONA)).toBe("23:12");
    expect(formatearFecha(T, "diaLargo", ZONA)).toBe("lunes, 7 de diciembre");
    expect(formatearFecha(T, "mes", ZONA)).toBe("diciembre de 2026");
    expect(formatearDia("2026-12-07", "diaSemanaCorta")).toBe("lun, 7 dic");
    expect(formatearDia("2026-12-07", "fecha")).toBe("7 dic 2026");
  });

  it("acepta un Date y guarda un formateador por estilo y zona", () => {
    expect(formatearFecha(new Date(T * 1000), "fecha", ZONA)).toBe("7 dic 2026");
    expect(formatoFecha("fecha", ZONA)).toBe(formatoFecha("fecha", ZONA));
    expect(formatoFecha("fecha", ZONA)).not.toBe(formatoFecha("fecha", "UTC"));
    expect(fechaIso(T)).toBe("2026-12-07T22:12:05.000Z");
  });

  it("dice lo cercano en relativo y lo demás con fecha y hora", () => {
    expect(fechaRelativa(T - 20, T, ZONA)).toBe("ahora mismo");
    expect(fechaRelativa(T - 5 * 60, T, ZONA)).toBe("hace 5 min");
    expect(fechaRelativa(T - 3 * 3600, T, ZONA)).toBe("hace 3 h");
    expect(fechaRelativa(T - 13 * 3600, T, ZONA)).toBe("hoy, 10:12");
    expect(fechaRelativa(T - 30 * 3600, T, ZONA)).toBe("ayer, 17:12");
    expect(fechaRelativa(T - 5 * 86_400, T, ZONA)).toBe("2 dic 2026, 23:12");
    expect(fechaRelativa(T + 3600, T, ZONA)).toBe("8 dic 2026, 00:12");
  });

  it("<Fecha> pinta un <time> con el instante completo y, si abrevia, la fecha entera al pasar", () => {
    const html = renderToStaticMarkup(createElement(Fecha, { t: T, estilo: "corta", zona: ZONA }));
    expect(html).toBe('<time dateTime="2026-12-07T22:12:05.000Z" title="7 dic 2026">7 dic</time>');
    const relativa = renderToStaticMarkup(createElement(Fecha, { t: T - 3 * 3600, ahora: T, zona: ZONA }));
    expect(relativa).toContain('title="7 dic 2026, 20:12"');
    expect(relativa).toContain(">hace 3 h</time>");
    const completa = renderToStaticMarkup(createElement(Fecha, { t: T, estilo: "fechaHora", zona: ZONA }));
    expect(completa).not.toContain("title=");
  });

  it("los estilos son un conjunto cerrado y en español", () => {
    expect(Object.keys(ESTILOS_FECHA)).toContain("fechaHora");
    for (const estilo of Object.keys(ESTILOS_FECHA) as (keyof typeof ESTILOS_FECHA)[]) {
      expect(formatearFecha(T, estilo, ZONA)).not.toMatch(/\d{4}-\d{2}-\d{2}|\d+\/\d+\/\d+/);
    }
  });

  it("ninguna fecha se formatea fuera de src/lib/fechas.ts", () => {
    const permitidos = new Set([
      path.join(SRC, "lib", "fechas.ts"),
      // Solo descompone un instante en sus partes numéricas (año, mes, día…), no escribe fechas.
      path.join(SRC, "lib", "zona-horaria.ts"),
    ]);
    const fuera = archivos(SRC).flatMap((f) => {
      if (permitidos.has(f)) return [];
      const texto = readFileSync(f, "utf8");
      return /new Intl\.DateTimeFormat\(|\.toLocale(?:Date|Time)String\(|\b(?:dateStyle|timeStyle)\s*:/.test(texto) ? [path.relative(SRC, f)] : [];
    });
    expect(fuera).toEqual([]);
  });
});
