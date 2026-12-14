// Icono y manifiesto para instalar la web (web/README.md, «Como aplicación»): el manifiesto es
// JSON válido con los campos que piden los navegadores, los archivos del icono coinciden con
// src/lib/icono.ts, sus colores son los de globals.css y el único service worker es el de la
// página sin conexión (tests/aplicacion.test.ts).

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import manifest, { COLOR_FONDO } from "@/app/manifest";
import { COLORES_ICONO, archivosIconos, iconoPng, iconoSvg } from "@/lib/icono";
import { rutaLibre } from "@/lib/sesion";
import { leerEstilos } from "./hojas";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS = leerEstilos();

/**
 * Un PNG con sus datos de imagen descomprimidos, para comparar por contenido y no por
 * bytes: deflate no da los mismos bytes con la zlib que trae Node que con la zlib-ng de
 * algunas distribuciones (Fedora), aunque la imagen sea idéntica. Lo que no es PNG se
 * devuelve tal cual.
 */
function normalizarPng(archivo: Buffer): Buffer {
  const firma = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (archivo.length < 8 || !archivo.subarray(0, 8).equals(firma)) return archivo;
  const partes: Buffer[] = [firma];
  const idat: Buffer[] = [];
  let i = 8;
  while (i + 8 <= archivo.length) {
    const largo = archivo.readUInt32BE(i);
    const tipo = archivo.subarray(i + 4, i + 8);
    const datos = archivo.subarray(i + 8, i + 8 + largo);
    if (tipo.toString("latin1") === "IDAT") idat.push(datos);
    else partes.push(tipo, datos);
    i += 12 + largo;
  }
  partes.push(Buffer.from("IDAT"), inflateSync(Buffer.concat(idat)));
  return Buffer.concat(partes);
}

/** Ancho, alto y tipo de color de un PNG, de su cabecera IHDR. */
function cabeceraPng(png: Buffer) {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(png.toString("ascii", 12, 16)).toBe("IHDR");
  return { ancho: png.readUInt32BE(16), alto: png.readUInt32BE(20), bits: png[24], tipo: png[25] };
}

/**
 * Píxeles de un PNG de los nuestros (un solo IDAT, sin filtros), RGB o RGBA: su color y su
 * opacidad (255 en los RGB).
 */
function pixeles(png: Buffer): { lado: number; en: (x: number, y: number) => string; alfa: (x: number, y: number) => number } {
  const { ancho, tipo } = cabeceraPng(png);
  const canales = tipo === 6 ? 4 : 3;
  const largo = png.readUInt32BE(33);
  expect(png.toString("ascii", 37, 41)).toBe("IDAT");
  const crudo = inflateSync(png.subarray(41, 41 + largo));
  const fila = 1 + ancho * canales;
  return {
    lado: ancho,
    en: (x, y) => {
      const i = y * fila + 1 + x * canales;
      return "#" + [crudo[i], crudo[i + 1], crudo[i + 2]].map((c) => c.toString(16).padStart(2, "0")).join("");
    },
    alfa: (x, y) => (canales === 4 ? crudo[y * fila + 1 + x * canales + 3] : 255),
  };
}

describe("manifiesto", () => {
  const m = JSON.parse(JSON.stringify(manifest())) as Record<string, unknown>;

  it("es JSON válido con nombre, idioma, modo, inicio y colores", () => {
    expect(m).toMatchObject({
      name: expect.stringContaining("setops"),
      short_name: "setops",
      lang: "es",
      display: "standalone",
      start_url: "/abrir",
      background_color: COLOR_FONDO,
      theme_color: COLOR_FONDO,
    });
    expect((m.short_name as string).length).toBeLessThanOrEqual(12);
  });

  it("trae iconos PNG de 192 y 512 px, normales y enmascarables, que existen en public/ y responden sin sesión", () => {
    const iconos = m.icons as { src: string; sizes: string; type: string; purpose: string }[];
    for (const lado of [192, 512]) {
      expect(iconos).toContainEqual({ src: `/icono-${lado}.png`, sizes: `${lado}x${lado}`, type: "image/png", purpose: "any" });
      expect(iconos).toContainEqual({ src: `/icono-mascara-${lado}.png`, sizes: `${lado}x${lado}`, type: "image/png", purpose: "maskable" });
    }
    for (const { src, sizes } of iconos.filter((i) => i.type === "image/png")) {
      const png = readFileSync(path.join(WEB, "public", src));
      const { ancho, alto } = cabeceraPng(png);
      expect(`${ancho}x${alto}`, src).toBe(sizes);
      expect(rutaLibre(src), src).toBe(true);
    }
    expect(rutaLibre("/manifest.webmanifest")).toBe(true);
    expect(rutaLibre("/icon.svg")).toBe(true);
    expect(rutaLibre("/apple-icon.png")).toBe(true);
  });

  it("los normales llevan las esquinas transparentes; los enmascarables, a sangre", () => {
    const normal = pixeles(readFileSync(path.join(WEB, "public/icono-192.png")));
    expect(normal.alfa(0, 0)).toBe(0);
    expect(normal.alfa(96, 3)).toBe(255);
    expect(normal.en(96, 3)).toBe(COLORES_ICONO.fondo);
    expect(normal.en(96, 75)).toBe(COLORES_ICONO.sombrero);
    const mascara = pixeles(readFileSync(path.join(WEB, "public/icono-mascara-192.png")));
    expect(mascara.alfa(0, 0)).toBe(255);
    expect(mascara.en(0, 0)).toBe(COLORES_ICONO.fondo);
  });

  it("las letras de la web salen de public/fuentes/, empaquetadas por Next, y existen", () => {
    // Con ruta relativa (src/app/estilos/variables.css): Next las sirve desde /_next/static/, con
    // la ruta base delante y sin pasar por la sesión (src/proxy.ts no mira /_next/static).
    const caras = [...CSS.matchAll(/url\("\.\.\/\.\.\/\.\.\/public(\/fuentes\/[^"]+)"\)/g)].map((m) => m[1]);
    expect(caras.length).toBeGreaterThanOrEqual(4);
    expect(CSS).not.toMatch(/url\("\/fuentes\//);
    for (const ruta of caras) {
      expect(readFileSync(path.join(WEB, "public", ruta)).subarray(0, 4).toString("latin1"), ruta).toBe("wOF2");
    }
    // Cada familia lleva su licencia al lado.
    for (const familia of new Set(caras.map((r) => r.split("/")[2]))) {
      expect(readFileSync(path.join(WEB, "public/fuentes", familia, "OFL.txt"), "utf8")).toContain("SIL OPEN FONT LICENSE");
    }
    // Las de public/fuentes/ siguen libres de sesión (un enlace viejo); nada más queda libre por parecerse.
    expect(rutaLibre("/fuentes/ibm-plex-sans/ibm-plex-sans-latin-400-normal.woff2")).toBe(true);
    expect(rutaLibre("/fuentes/../api/estado.woff2")).toBe(false);
    expect(rutaLibre("/fuentes/ibm-plex-sans/OFL.txt")).toBe(false);
  });

  it("el color de fondo es --fondo del tema claro, el mismo que la barra del navegador", () => {
    expect(CSS).toMatch(new RegExp(`--fondo: ${COLOR_FONDO};`));
    // La barra del navegador toma el mismo valor de la paleta (tests/paleta.test.ts).
    const layout = readFileSync(path.join(WEB, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain('color: valorEn("fondo", "claro")');
  });
});

describe("icono", () => {
  it("los archivos versionados coinciden con src/lib/icono.ts (si no, `npm run iconos`)", () => {
    for (const { ruta, contenido } of archivosIconos()) {
      const versionado = readFileSync(path.join(WEB, ruta));
      expect(normalizarPng(versionado).equals(normalizarPng(Buffer.from(contenido))), ruta).toBe(true);
    }
  });

  it("sus colores son valores de las variables de globals.css", () => {
    expect(CSS).toContain(`--icono-fondo: light-dark(${COLORES_ICONO.fondo},`);
    expect(CSS).toMatch(new RegExp(`--icono-sombrero: light-dark\\(#[0-9a-f]+, ${COLORES_ICONO.sombrero}\\)`));
    expect(CSS).toContain(`--icono-pie: light-dark(${COLORES_ICONO.pie},`);
  });

  it("el SVG es una seta: fondo, pie, sombrero y motas, solo con esos colores", () => {
    const svg = iconoSvg();
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 512 512">/);
    const colores = new Set([...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((r) => r[1]));
    expect(colores).toEqual(new Set(Object.values(COLORES_ICONO)));
    expect(svg).not.toMatch(/<script|href=/);
  });

  it("el PNG va a sangre (fondo en las esquinas) y con la seta en la zona segura de «maskable»", () => {
    const { lado, en } = pixeles(iconoPng(192));
    expect(lado).toBe(192);
    for (const [x, y] of [[0, 0], [191, 0], [0, 191], [191, 191]]) expect(en(x, y)).toBe(COLORES_ICONO.fondo);
    expect(en(96, 75)).toBe(COLORES_ICONO.sombrero); // Sombrero.
    expect(en(96, 130)).toBe(COLORES_ICONO.pie); // Pie.
    // Fuera del círculo de radio 0,4 x lado (la zona que no recorta ninguna máscara) solo hay fondo.
    const centro = lado / 2;
    for (let y = 0; y < lado; y++) {
      for (let x = 0; x < lado; x++) {
        if (Math.hypot(x + 0.5 - centro, y + 0.5 - centro) > 0.4 * lado) expect(en(x, y)).toBe(COLORES_ICONO.fondo);
      }
    }
  });

  it("apple-icon.png es de 180 px", () => {
    expect(cabeceraPng(readFileSync(path.join(WEB, "src/app/apple-icon.png")))).toMatchObject({ ancho: 180, alto: 180 });
  });
});

describe("un solo service worker", () => {
  function archivos(carpeta: string): string[] {
    return readdirSync(carpeta).flatMap((e) => {
      const ruta = path.join(carpeta, e);
      return statSync(ruta).isDirectory() ? archivos(ruta) : [ruta];
    });
  }

  it("el de la página sin conexión (src/app/sw.js), registrado en un solo componente", () => {
    const todos = [...archivos(path.join(WEB, "src")), ...(existsSync(path.join(WEB, "public")) ? archivos(path.join(WEB, "public")) : [])];
    // Ni un service worker suelto en public/ ni otro en src/.
    expect(todos.filter((a) => /(^|[/\\])(sw|service-?worker)\.[a-z]+$/i.test(a))).toEqual([]);
    expect(todos.filter((a) => /[/\\]sw\.js[/\\]/.test(a)).map((a) => path.relative(WEB, a))).toEqual([path.join("src", "app", "sw.js", "route.ts")]);
    const registran = todos.filter((a) => /\.(ts|tsx|js|mjs)$/.test(a) && /serviceWorker\s*\.\s*register/.test(readFileSync(a, "utf8")));
    expect(registran.map((a) => path.relative(WEB, a))).toEqual([path.join("src", "app", "componentes", "registro-service-worker.tsx")]);
  });
});
