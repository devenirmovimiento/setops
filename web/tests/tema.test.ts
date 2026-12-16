// Tema claro/oscuro: data-tema en <html> según la cookie, conmutador sin JavaScript y la
// acción de servidor que guarda la preferencia (src/lib/tema.ts, src/app/acciones.ts). Y que la
// densidad ya no es una opción: la web es siempre la que era la «compacta».

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloneElement, createElement, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const peticion = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  puestas: [] as { nombre: string; valor: string; opciones: Record<string, unknown> }[],
  borradas: [] as string[],
  revalidadas: [] as unknown[][],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
      peticion.puestas.push({ nombre, valor, opciones });
      peticion.cookies.set(nombre, valor);
    },
    delete: (nombre: string) => {
      peticion.borradas.push(nombre);
      peticion.cookies.delete(nombre);
    },
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => peticion.revalidadas.push(args) }));

const { default: Layout } = await import("@/app/layout");
const { ConmutadorTema } = await import("@/app/componentes/conmutador-tema");
const acciones = await import("@/app/acciones");
const { cambiarTema } = acciones;
const { COOKIE_TEMA } = await import("@/lib/tema");

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  peticion.cookies.clear();
  peticion.puestas = [];
  peticion.borradas = [];
  peticion.revalidadas = [];
});

/**
 * Pinta la etiqueta <html> del layout (sin su contenido, que lleva componentes asíncronos). Sin
 * `data-explicaciones`, que depende de la vista (tests/vistas.test.ts), no del tema.
 */
async function etiquetaHtml(): Promise<string> {
  return renderToStaticMarkup(cloneElement(await html(), {}, null))
    .replace(/<head><\/head>/, "")
    .replace(/ data-explicaciones="[^"]*"/, "");
}

async function html(): Promise<ReactElement<Record<string, unknown>>> {
  const raiz = await Layout({ children: null });
  if (!isValidElement(raiz)) throw new Error("el layout no devuelve un elemento");
  expect(raiz.type).toBe("html");
  return raiz as ReactElement<Record<string, unknown>>;
}

describe("layout y cookie del tema", () => {
  it("con setops_tema=oscuro, <html> lleva data-tema=\"oscuro\"", async () => {
    peticion.cookies.set(COOKIE_TEMA, "oscuro");
    expect((await html()).props["data-tema"]).toBe("oscuro");
    expect(await etiquetaHtml()).toBe('<html lang="es" data-tema="oscuro"></html>');
  });

  it("con setops_tema=claro, data-tema=\"claro\"", async () => {
    peticion.cookies.set(COOKIE_TEMA, "claro");
    expect((await html()).props["data-tema"]).toBe("claro");
  });

  it("sin cookie, o con un valor desconocido, no hay data-tema y manda el sistema", async () => {
    expect(await etiquetaHtml()).toBe('<html lang="es"></html>');
    peticion.cookies.set(COOKIE_TEMA, "morado");
    expect(await etiquetaHtml()).toBe('<html lang="es"></html>');
  });
});

describe("conmutador de tema", () => {
  it("es un formulario con tres botones de envío solo con icono (sol, luna, pantalla), cada uno con su nombre, el activo con aria-pressed, sin onClick", () => {
    const salida = renderToStaticMarkup(createElement(ConmutadorTema, { tema: "oscuro" }));
    expect(salida).toMatch(/^<form[^>]*aria-label="Tema"/);
    expect(salida).not.toMatch(/onclick/i);
    const botones = [...salida.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)];
    expect(botones.map((b) => /aria-label="([^"]*)"/.exec(b[1])?.[1])).toEqual(["Tema claro", "Tema oscuro", "Tema del sistema"]);
    for (const [, atributos, contenido] of botones) {
      expect(atributos).toContain('type="submit"');
      expect(atributos).toContain('name="tema"');
      // El mismo nombre al pasar el ratón; dentro, solo el icono, decorativo.
      expect(/title="([^"]*)"/.exec(atributos)?.[1]).toBe(/aria-label="([^"]*)"/.exec(atributos)?.[1]);
      expect(contenido).toMatch(/<svg[^>]*aria-hidden="true"/);
      expect(contenido.replace(/<[^>]*>/g, "").trim()).toBe("");
    }
    expect(botones.map((b) => /value="([^"]*)"/.exec(b[1])?.[1])).toEqual(["claro", "oscuro", "auto"]);
    expect(botones.map((b) => /icono-nav[^>]*data-icono="([^"]*)"/.exec(b[2])?.[1])).toEqual(["tema-claro", "tema-oscuro", "tema-auto"]);
    expect(botones.map((b) => /aria-pressed="true"/.test(b[1]))).toEqual([false, true, false]);
  });

  it("el elemento form no lleva manejadores de eventos", () => {
    const form = ConmutadorTema({ tema: "auto" }) as ReactElement<Record<string, unknown>>;
    expect(form.type).toBe("form");
    expect(Object.keys(form.props).filter((p) => /^on[A-Z]/.test(p))).toEqual([]);
    expect(typeof form.props.action).toBe("function");
  });
});

describe("acción cambiarTema", () => {
  const datos = (tema?: string) => {
    const f = new FormData();
    if (tema !== undefined) f.set("tema", tema);
    return f;
  };

  it("guarda claro u oscuro un año en todo el sitio, con sameSite lax, y revalida el layout", async () => {
    await cambiarTema(datos("oscuro"));
    expect(peticion.puestas).toEqual([
      {
        nombre: COOKIE_TEMA,
        valor: "oscuro",
        opciones: expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 365 * 24 * 60 * 60 }),
      },
    ]);
    expect(peticion.revalidadas).toEqual([["/", "layout"]]);
  });

  it("con auto borra la cookie", async () => {
    peticion.cookies.set(COOKIE_TEMA, "claro");
    await cambiarTema(datos("auto"));
    expect(peticion.borradas).toEqual([COOKIE_TEMA]);
    expect(peticion.cookies.has(COOKIE_TEMA)).toBe(false);
  });

  it("un valor que no es de los tres no toca nada", async () => {
    peticion.cookies.set(COOKIE_TEMA, "claro");
    for (const v of [undefined, "", "dark", "OSCURO"]) await cambiarTema(datos(v));
    expect(peticion.puestas).toEqual([]);
    expect(peticion.borradas).toEqual([]);
    expect(peticion.cookies.get(COOKIE_TEMA)).toBe("claro");
  });

  it("no exige sesión aunque la web tenga contraseña (funciona en /entrar)", async () => {
    process.env.SETOPS_CLAVE = "una clave larga de prueba";
    await cambiarTema(datos("claro"));
    expect(peticion.cookies.get(COOKIE_TEMA)).toBe("claro");
  });
});

describe("una sola densidad", () => {
  it("una cookie setops_densidad que quedara de antes no cambia nada: <html> no lleva data-densidad", async () => {
    peticion.cookies.set("setops_densidad", "compacta");
    expect(await etiquetaHtml()).toBe('<html lang="es"></html>');
    peticion.cookies.set("setops_densidad", "comoda");
    expect(await etiquetaHtml()).toBe('<html lang="es"></html>');
  });

  it("no queda acción para elegirla", () => {
    expect("cambiarDensidad" in acciones).toBe(false);
  });

  it("la vista «Por defecto» de fábrica pliega las explicaciones de los bloques: data-explicaciones en <html>", async () => {
    expect((await html()).props["data-explicaciones"]).toBe("plegadas");
  });

  it("ninguna hoja pregunta por una densidad: la escala de espaciado es una sola, la de :root", () => {
    const hojas = readdirSync(path.join(process.cwd(), "src/app/estilos"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css"));
    for (const h of hojas) {
      expect(readFileSync(path.join(process.cwd(), "src/app/estilos", h), "utf8"), h).not.toContain("data-densidad");
    }
  });
});
