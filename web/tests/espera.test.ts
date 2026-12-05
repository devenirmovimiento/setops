// Estados de espera: el esqueleto de navegación, el `<Link>` propio que lo dispara y los
// conmutadores que marcan que se están enviando.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leerEstilos } from "./hojas";

const envio = vi.hoisted(() => ({ estado: { pending: false, data: null as FormData | null } }));
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  useFormStatus: () => envio.estado,
}));

const { BotonConmutador } = await import("@/app/componentes/boton-conmutador");
const { default: Enlace } = await import("@/app/componentes/enlace");
const { Esqueleto, TEXTO_CARGANDO } = await import("@/app/componentes/esqueleto");
const { EsperaNavegacion } = await import("@/app/componentes/espera-navegacion");

const src = fileURLToPath(new URL("../src", import.meta.url));
const leer = (ruta: string) => readFileSync(path.join(src, ruta), "utf8");

afterEach(() => {
  envio.estado = { pending: false, data: null };
});

describe("esqueleto de navegación", () => {
  const html = renderToStaticMarkup(createElement(Esqueleto));

  it("es un título y bloques que el lector de pantalla se salta", () => {
    expect(html).toMatch(/^<div class="esqueleto" aria-hidden="true"><div class="esqueleto-titulo">/);
    expect(html.match(/class="esqueleto-bloque"/g)).toHaveLength(3);
  });

  it("no lleva colores fijos ni estilos en línea, y su CSS usa solo variables sin animación", () => {
    expect(html).not.toMatch(/style=|#[0-9a-f]{3,8}\b|rgba?\(/i);
    const reglas = [...leerEstilos().matchAll(/([^{}]*\.esqueleto[^{}]*)\{([^}]*)\}/g)];
    expect(reglas.length).toBeGreaterThan(0);
    for (const [, , cuerpo] of reglas) {
      expect(cuerpo).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|animation|transition|opacity/i);
    }
  });

  it("la región del texto para lectores de pantalla está siempre y vacía al cargar", () => {
    expect(renderToStaticMarkup(createElement(EsperaNavegacion))).toBe(
      '<p role="status" class="solo-lector anuncio-navegacion"></p>',
    );
    expect(TEXTO_CARGANDO).toMatch(/Cargando/);
  });

  it("no hay loading.tsx: rompería los 404, las redirecciones y el uso sin JavaScript", () => {
    const archivos = readdirSync(path.join(src, "app"), { recursive: true }) as string[];
    expect(archivos.filter((a) => /(^|[\\/])loading\.[jt]sx?$/.test(a))).toEqual([]);
  });
});

describe("enlaces", () => {
  it("el enlace propio pinta un <a> normal", () => {
    expect(renderToStaticMarkup(createElement(Enlace, { href: "/sistema", className: "boton" }, "Sistema"))).toBe(
      '<a class="boton" href="/sistema">Sistema</a>',
    );
  });

  it("nadie usa next/link por su cuenta: sin él no habría señal de navegación", () => {
    const archivos = (readdirSync(src, { recursive: true }) as string[]).filter((a) => /\.tsx?$/.test(a));
    const directos = archivos.filter((a) => /from "next\/link"/.test(leer(a))).map((a) => path.basename(a));
    expect(directos.sort()).toEqual(["enlace.tsx", "espera-navegacion.tsx"]);
  });
});

describe("botón de conmutador", () => {
  const pintar = (value: string) => renderToStaticMarkup(createElement(BotonConmutador, { name: "tema", value }, value));

  it("en reposo es un botón de envío sin aria-busy", () => {
    expect(pintar("claro")).toContain('type="submit"');
    expect(pintar("claro")).not.toContain("aria-busy");
  });

  it("mientras se envía, solo el pulsado lleva aria-busy y ninguno se desactiva", () => {
    const data = new FormData();
    data.set("tema", "oscuro");
    envio.estado = { pending: true, data };
    expect(pintar("oscuro")).toContain('aria-busy="true"');
    expect(pintar("claro")).not.toContain("aria-busy");
    expect(pintar("oscuro")).not.toContain("disabled");
  });
});
