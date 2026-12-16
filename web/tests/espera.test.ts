// Estados de espera: el esqueleto de navegación, el `<Link>` propio que lo dispara y los
// conmutadores que marcan que se están enviando.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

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

  it("tiene la forma de la página (título, pestañas y tarjetas con sus teselas) y el lector de pantalla se lo salta", () => {
    expect(html).toMatch(/^<div [^>]*aria-hidden="true"><div [^>]*data-esqueleto="titulo"[^>]*><\/div>/);
    expect(html).toContain('data-esqueleto="pestanas"');
    expect(html.match(/data-esqueleto="tarjeta"/g)).toHaveLength(2);
    // Tres teselas de medida en cada tarjeta, como las de una caja.
    expect(html.match(/data-esqueleto="tesela"/g)).toHaveLength(6);
    // Solo dibujos: ningún texto que leer.
    expect(html.replace(/<[^>]+>/g, "")).toBe("");
    // Cada pieza gris es el `Skeleton` de Bardioc.
    expect(html.match(/data-slot="skeleton"/g)).toHaveLength(1 + 3 + 2 * (2 + 3));
  });

  it("no lleva colores fijos ni estilos en línea", () => {
    expect(html).not.toMatch(/style=|#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it("la región del texto para lectores de pantalla está siempre y vacía al cargar", () => {
    expect(renderToStaticMarkup(createElement(EsperaNavegacion))).toMatch(/^<p role="status"[^>]*><\/p>$/);
    expect(TEXTO_CARGANDO).toMatch(/Cargando/);
  });

  it("no hay loading.tsx: rompería los 404, las redirecciones y el uso sin JavaScript", () => {
    const archivos = readdirSync(path.join(src, "app"), { recursive: true }) as string[];
    expect(archivos.filter((a) => /(^|[\\/])loading\.[jt]sx?$/.test(a))).toEqual([]);
  });
});

describe("enlaces", () => {
  it("el enlace propio pinta un <a> normal", () => {
    expect(renderToStaticMarkup(createElement(Enlace, { href: "/sistema", title: "Ir a Sistema" }, "Sistema"))).toBe(
      '<a title="Ir a Sistema" href="/sistema">Sistema</a>',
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
    expect(pintar("oscuro")).not.toMatch(/\sdisabled=/);
  });
});
