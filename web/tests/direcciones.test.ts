// Direcciones visuales de prueba (src/lib/direcciones.ts y /sistema/componentes/direcciones):
// cada una cumple el contraste AA en claro y en oscuro, sus letras se sirven desde el
// repositorio con su licencia al lado, y la página las enseña sin cambiar el resto de la web.

import { existsSync, readFileSync, statSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// La tabla y el panel derecho usan el router de Next: aquí no hay router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const { DIRECCIONES, FUENTES, TOKENS_COLOR, TOKENS_MEDIDA, cssDireccion, cssDirecciones, leerDireccion } = await import("@/lib/direcciones");
const { default: Direcciones } = await import("@/app/sistema/componentes/direcciones/page");

const PUBLICO = new URL("../public/", import.meta.url);

function luminancia(hex: string): number {
  const c = hex.replace("#", "");
  const largo = c.length === 3 ? c.split("").map((x) => x + x).join("") : c;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(largo.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Un color con opacidad sobre su fondo (lo que se ve). */
function mezcla(arriba: string, fondo: string, opacidad: number): string {
  const canales = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, f] = [canales(arriba), canales(fondo)];
  return "#" + a.map((v, i) => Math.round(v * opacidad + f[i] * (1 - opacidad)).toString(16).padStart(2, "0")).join("");
}

/** Texto sobre fondo, como aparecen en las hojas. Mínimo 4,5:1 (WCAG 1.4.3). */
const PARES_TEXTO: [texto: string, fondo: string][] = [
  ["texto", "superficie-fondo"],
  ["texto", "superficie-papel"],
  ["texto", "superficie-hundida"],
  ["texto", "superficie-elevada"],
  ["texto", "acento-fondo"],
  ["texto", "exito-fondo"],
  ["texto", "aviso-fondo"],
  ["texto", "peligro-fondo"],
  ["texto", "info-fondo"],
  ["texto-secundario", "superficie-fondo"],
  ["texto-secundario", "superficie-papel"],
  ["texto-secundario", "superficie-hundida"],
  ["texto-secundario", "acento-fondo"],
  ["texto-secundario", "aviso-fondo"],
  ["texto-tenue", "superficie-papel"],
  ["texto-invertido", "superficie-invertida"],
  ["acento", "superficie-papel"],
  ["acento", "superficie-fondo"],
  ["acento", "acento-fondo"],
  ["sobre-acento", "acento"],
  ["enlace", "superficie-papel"],
  ["enlace", "superficie-fondo"],
  ["exito", "exito-fondo"],
  ["exito", "superficie-papel"],
  ["aviso", "aviso-fondo"],
  ["aviso", "superficie-papel"],
  ["aviso", "superficie-fondo"],
  ["peligro", "peligro-fondo"],
  ["peligro", "superficie-papel"],
  ["peligro", "superficie-fondo"],
  ["info", "info-fondo"],
  ["info", "superficie-papel"],
];

/** Bordes de controles, foco y series sobre su fondo. Mínimo 3:1 (WCAG 1.4.11). */
const PARES_GRAFICOS: [color: string, fondo: string][] = [
  ["borde-control", "superficie-papel"],
  ["borde-control", "superficie-fondo"],
  ["borde-control", "aviso-fondo"],
  ["foco", "superficie-papel"],
  ["foco", "superficie-fondo"],
  ["serie-hr", "superficie-papel"],
  ["serie-co2", "superficie-papel"],
  ["serie-temp", "superficie-papel"],
  ["serie-vpd", "superficie-papel"],
];

const TEMAS = [
  ["claro", 0],
  ["oscuro", 1],
] as const;

const casos = <T extends readonly unknown[]>(pares: T[]) =>
  DIRECCIONES.flatMap((d) => TEMAS.flatMap(([tema, i]) => pares.map((p) => [d.id, tema, ...p, d, i] as const)));

describe("direcciones: contraste AA en claro y en oscuro", () => {
  it.each(casos(PARES_TEXTO))("%s, %s: %s sobre %s llega a 4,5:1", (_id, _tema, texto, fondo, d, i) => {
    const c = d.colores as Record<string, readonly [string, string]>;
    expect(contraste(c[texto][i], c[fondo][i])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(casos(PARES_GRAFICOS))("%s, %s: %s sobre %s llega a 3:1", (_id, _tema, color, fondo, d, i) => {
    const c = d.colores as Record<string, readonly [string, string]>;
    expect(contraste(c[color][i], c[fondo][i])).toBeGreaterThanOrEqual(3);
  });

  it("la actividad de los actuadores (series al 75 %) sigue llegando a 3:1 sobre papel", () => {
    for (const d of DIRECCIONES) {
      for (const [, i] of TEMAS) {
        const papel = d.colores["superficie-papel"][i];
        for (const s of ["serie-hr", "serie-co2", "serie-temp", "serie-vpd"] as const) {
          expect(contraste(mezcla(d.colores[s][i], papel, 0.75), papel), `${d.id} ${s} ${i}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});

describe("direcciones: tokens", () => {
  it("son tres, con id distinto, y cada una define todos los tokens en los dos temas", () => {
    expect(DIRECCIONES.map((d) => d.id)).toEqual(["cuaderno", "laboratorio", "editorial"]);
    for (const d of DIRECCIONES) {
      expect(Object.keys(d.colores).sort(), d.id).toEqual([...TOKENS_COLOR].sort());
      expect(Object.keys(d.medidas).sort(), d.id).toEqual([...TOKENS_MEDIDA].sort());
      for (const [claro, oscuro] of Object.values(d.colores)) {
        expect(claro).toMatch(/^#[0-9a-f]{6}$/);
        expect(oscuro).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(d.colores["superficie-fondo"][0], d.id).not.toBe(d.colores["superficie-fondo"][1]);
    }
  });

  it("las escalas de letra y espaciado van de menor a mayor, en rem, como las de variables.css", () => {
    // También con lo que cambia en el móvil encima.
    for (const [nombre, medidas] of DIRECCIONES.flatMap((d) => [[d.id, d.medidas], [`${d.id} (móvil)`, { ...d.medidas, ...d.movil }]] as const)) {
      const d = { id: nombre, medidas };
      for (const prefijo of ["letra-", "espacio-"]) {
        const valores = TOKENS_MEDIDA.filter((t) => t.startsWith(prefijo)).map((t) => d.medidas[t]);
        for (const v of valores) expect(v, `${d.id} ${prefijo}`).toMatch(/^[\d.]+rem$/);
        const rem = valores.map((v) => parseFloat(v));
        expect(rem, `${d.id} ${prefijo}`).toEqual([...rem].sort((a, b) => a - b));
      }
    }
  });

  it("son bien distintas: ninguna comparte familias, acento ni fondo con otra", () => {
    const distintos = (f: (d: (typeof DIRECCIONES)[number]) => string) => new Set(DIRECCIONES.map(f)).size === DIRECCIONES.length;
    expect(distintos((d) => d.familias.titulos)).toBe(true);
    expect(distintos((d) => d.colores.acento.join())).toBe(true);
    expect(distintos((d) => d.colores["superficie-fondo"].join())).toBe(true);
    expect(distintos((d) => d.medidas.radio)).toBe(true);
  });

  it("la hoja de cada una solo vale bajo su atributo, y no toca los tonos crudos de la paleta", () => {
    for (const d of DIRECCIONES) {
      const css = cssDireccion(d);
      const sinCaras = css.replace(/@font-face \{[^}]*\}/g, "");
      for (const bloque of sinCaras.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
        expect(bloque[1], d.id).toContain(`[data-direccion="${d.id}"]`);
      }
      expect(css).not.toMatch(/--(?:musgo|papel|tinta|fondo|suave|borde|ambar|rojo)\s*:/);
      expect(css).toContain(`--acento: light-dark(${d.colores.acento[0]}, ${d.colores.acento[1]});`);
    }
    expect(cssDirecciones()).not.toMatch(/(^|\})\s*:root\s*\{/);
  });

  it("leerDireccion acepta solo las tres", () => {
    expect(leerDireccion("cuaderno")).toBe("cuaderno");
    for (const v of [undefined, "", "CUADERNO", "otra", ["cuaderno"]]) expect(leerDireccion(v)).toBeNull();
  });
});

describe("direcciones: letras servidas desde el repositorio", () => {
  it("cada archivo existe en public/, es woff2 y la hoja lo pide por ruta local, sin red", () => {
    const css = cssDirecciones();
    for (const f of Object.values(FUENTES)) {
      for (const a of f.archivos) {
        const ruta = new URL(a.archivo, PUBLICO);
        expect(existsSync(ruta), a.archivo).toBe(true);
        expect(readFileSync(ruta).subarray(0, 4).toString("latin1"), a.archivo).toBe("wOF2");
        expect(statSync(ruta).size, a.archivo).toBeLessThan(120_000);
        expect(css).toContain(`url("/${a.archivo}")`);
      }
    }
    expect(css).not.toMatch(/url\("?https?:/);
  });

  it("cada familia lleva su licencia libre al lado, con el nombre de la familia", () => {
    for (const f of Object.values(FUENTES)) {
      const licencia = readFileSync(new URL(f.licencia.archivo, PUBLICO), "utf8");
      expect(licencia, f.nombre).toContain("SIL Open Font License, Version 1.1");
      expect(f.archivos.every((a) => a.archivo.startsWith(f.licencia.archivo.replace(/OFL\.txt$/, ""))), f.nombre).toBe(true);
    }
  });
});

describe("/sistema/componentes/direcciones", () => {
  /** La etiqueta de apertura del contenedor de la muestra. */
  const muestra = (html: string) => /<div[^>]*data-muestra="direccion"[^>]*>/.exec(html)?.[0] ?? "";
  const pintar = async (parametros: Record<string, string> = {}) =>
    renderToStaticMarkup(await Direcciones({ searchParams: Promise.resolve(parametros) }));

  it("sin dirección enseña la web de hoy: la muestra no lleva atributo", async () => {
    const html = await pintar();
    expect(muestra(html)).not.toContain("data-direccion");
    expect(/<a[^>]*>La de hoy</.exec(html)?.[0]).toContain('aria-current="page"');
  });

  it("con ?direccion= la aplica a la muestra y marca la elegida en el selector", async () => {
    for (const d of DIRECCIONES) {
      const html = await pintar({ direccion: d.id });
      expect(muestra(html)).toContain(`data-direccion="${d.id}"`);
      const enlace = new RegExp(`<a[^>]*href="/sistema/componentes/direcciones\\?direccion=${d.id}"[^>]*>`).exec(html)?.[0];
      expect(enlace, d.id).toContain('aria-current="page"');
      expect(html).toContain(d.nombre);
      for (const f of d.fuentes) expect(html).toContain(`href="/${f.licencia.archivo}"`);
    }
  });

  it("enseña el cuadro de mandos y las seis pantallas de muestra", async () => {
    const html = await pintar({ direccion: "cuaderno" });
    expect(html).toContain('data-maqueta="cuadro-de-mandos"');
    for (const id of ["muestra-inicio", "muestra-ahora", "muestra-cultivo", "muestra-grafica", "muestra-formulario", "muestra-tabla"]) {
      expect(html, id).toContain(`id="${id}"`);
    }
    // Las medidas de la maqueta llevan el color de su magnitud.
    for (const m of ["hr", "co2", "temp"]) expect(html).toContain(`data-magnitud="${m}"`);
  });

  it("una dirección desconocida es la web de hoy", async () => {
    const html = await pintar({ direccion: "otra" });
    expect(muestra(html)).not.toContain("data-direccion");
  });
});
