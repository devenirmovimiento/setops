// Atajos de teclado (src/lib/atajos.ts): la lista, cuándo actúan y cuándo no, las secuencias, y
// la hoja de ayuda y la tabla que salen de la misma lista (componentes/atajos-teclado.tsx).
import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HojaAtajos, TablaAtajos } from "@/app/componentes/atajos-teclado";
import {
  ATAJOS,
  ESPERA_SECUENCIA_MS,
  GRUPOS_ATAJOS,
  TECLA_IR,
  atajosActivos,
  esCampo,
  nombreTecla,
  resolverAtajo,
  teclaDeAtajo,
  textoTeclas,
} from "@/lib/atajos";

const fuente = (ruta: string) => readFileSync(new URL(`../src/app/${ruta}`, import.meta.url), "utf8");
const tecla = (key: string, extra: Partial<Parameters<typeof teclaDeAtajo>[0]> = {}) =>
  teclaDeAtajo({ key, ctrlKey: false, metaKey: false, altKey: false, ...extra });

const SOLO_EN_LA_AYUDA = ["subseccion-anterior", "subseccion-siguiente", "ordenar-barra"];

describe("la lista de atajos", () => {
  it("no repite combinaciones ni ids", () => {
    const combinaciones = ATAJOS.map((a) => a.teclas.join(" "));
    expect(new Set(combinaciones).size).toBe(combinaciones.length);
    expect(new Set(ATAJOS.map((a) => a.id)).size).toBe(ATAJOS.length);
  });

  it("ningún atajo suelto es la tecla que empieza las secuencias", () => {
    expect(ATAJOS.some((a) => a.teclas.length === 1 && a.teclas[0] === TECLA_IR)).toBe(false);
  });

  it("no usa las teclas de la búsqueda rápida de Firefox ni modificadores", () => {
    for (const a of ATAJOS) {
      // Las flechas y el orden de la barra no pasan por `resolverAtajo`: los atienden la
      // cabecera de sección y la barra lateral, y solo están para la hoja de ayuda.
      if (SOLO_EN_LA_AYUDA.includes(a.id)) continue;
      for (const t of a.teclas) {
        expect(t, a.id).toHaveLength(1);
        expect(["/", "'", " "]).not.toContain(t);
      }
    }
  });

  it("tiene ir a las secciones principales, buscar, anotar, apuntar una tarea, cambiar de subsección, ordenar y plegar la barra y la ayuda", () => {
    const tipos = new Set<string>(ATAJOS.map((a) => a.accion.tipo));
    for (const t of ["ir", "buscar", "anotar", "tarea", "subseccion", "ordenar-barra", "barra", "ayuda"]) expect(tipos).toContain(t);
    expect(tipos).not.toContain("modo");
    expect(ATAJOS.some((a) => a.teclas.join(" ") === "m")).toBe(false);
    const destinos = ATAJOS.flatMap((a) => (a.accion.tipo === "ir" ? [a.accion.href] : []));
    for (const d of ["/", "/cultivos", "/estaciones", "/tareas", "/sistema"]) expect(destinos).toContain(d);
    expect(ATAJOS.find((a) => a.accion.tipo === "ayuda")?.teclas).toEqual(["?"]);
  });

  it("cada destino de «Ir a» es una página que existe", () => {
    for (const a of ATAJOS) {
      if (a.accion.tipo !== "ir") continue;
      const pagina = a.accion.href === "/" ? "page.tsx" : `${a.accion.href.slice(1)}/page.tsx`;
      expect(existsSync(new URL(`../src/app/${pagina}`, import.meta.url)), a.accion.href).toBe(true);
    }
  });

  it("cada atajo es de un grupo con título", () => {
    for (const a of ATAJOS) expect(GRUPOS_ATAJOS.map((g) => g.id)).toContain(a.grupo);
  });
});

describe("cuándo actúan", () => {
  it("no actúan con Ctrl, Alt (AltGr) ni ⌘, repetidas, a media composición o ya usadas", () => {
    expect(tecla("g")).toBe("g");
    expect(tecla("G")).toBe("g");
    expect(tecla("?")).toBe("?");
    expect(tecla("k", { ctrlKey: true })).toBeNull();
    expect(tecla("k", { metaKey: true })).toBeNull();
    expect(tecla("[", { ctrlKey: true, altKey: true })).toBeNull();
    expect(tecla("g", { repeat: true })).toBeNull();
    expect(tecla("e", { isComposing: true })).toBeNull();
    expect(tecla("g", { defaultPrevented: true })).toBeNull();
    expect(tecla("Escape")).toBeNull();
    expect(tecla("ArrowDown")).toBeNull();
  });

  it("no actúan mientras se escribe en un campo", () => {
    for (const tipo of ["text", "search", "number", "email", "password", "date", "time", "datetime-local", "url"]) {
      expect(esCampo({ tagName: "INPUT", type: tipo }), tipo).toBe(true);
    }
    expect(esCampo({ tagName: "textarea" })).toBe(true);
    expect(esCampo({ tagName: "SELECT" })).toBe(true);
    expect(esCampo({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(esCampo({ tagName: "DIV", getAttribute: (n) => (n === "role" ? "combobox" : null) })).toBe(true);
  });

  it("sí actúan con el foco en un botón, un enlace, una casilla o en ninguna parte", () => {
    for (const tipo of ["checkbox", "radio", "button", "submit", "range"]) expect(esCampo({ tagName: "INPUT", type: tipo }), tipo).toBe(false);
    expect(esCampo({ tagName: "BUTTON" })).toBe(false);
    expect(esCampo({ tagName: "A", getAttribute: () => null })).toBe(false);
    expect(esCampo({ tagName: "BODY" })).toBe(false);
    expect(esCampo(null)).toBe(false);
  });

  it("se apagan con la cookie a «no»; sin ella, encendidos", () => {
    expect(atajosActivos(undefined)).toBe(true);
    expect(atajosActivos("si")).toBe(true);
    expect(atajosActivos("no")).toBe(false);
  });
});

describe("secuencias", () => {
  it("G espera la segunda tecla y G T va a Tareas, no a apuntar una tarea", () => {
    const primera = resolverAtajo("g", null, 1000);
    expect(primera.atajo).toBeNull();
    expect(primera.secuencia).toEqual({ tecla: "g", t_ms: 1000 });
    const segunda = resolverAtajo("t", primera.secuencia, 1500);
    expect(segunda.atajo?.id).toBe("ir-tareas");
    expect(segunda.secuencia).toBeNull();
  });

  it("la secuencia caduca y la tecla vuelve a valer suelta", () => {
    const { secuencia } = resolverAtajo("g", null, 0);
    expect(resolverAtajo("t", secuencia, ESPERA_SECUENCIA_MS + 1).atajo?.id).toBe("tarea");
  });

  it("G seguida de una tecla sin atajo no hace nada", () => {
    const { secuencia } = resolverAtajo("g", null, 0);
    expect(resolverAtajo("z", secuencia, 10)).toEqual({ atajo: null, secuencia: null });
  });

  it("una tecla suelta sin atajo no hace nada", () => {
    expect(resolverAtajo("z", null, 0)).toEqual({ atajo: null, secuencia: null });
    expect(resolverAtajo("?", null, 0).atajo?.id).toBe("ayuda");
  });

  it("las flechas y el orden de la barra no se disparan como letras sueltas", () => {
    // `teclaDeAtajo` las descarta antes de llegar a `resolverAtajo`.
    expect(tecla("ArrowLeft")).toBeNull();
    expect(tecla("ArrowRight")).toBeNull();
    expect(tecla("ArrowUp", { altKey: true })).toBeNull();
  });

  it("en la hoja de ayuda las flechas se pintan como ←, → y «Alt+Mayús+↑»", () => {
    expect(nombreTecla("ArrowLeft")).toBe("←");
    expect(nombreTecla("ArrowRight")).toBe("→");
    expect(nombreTecla("Alt+Shift+ArrowUp")).toBe("Alt+Mayús+↑");
    expect(nombreTecla("g")).toBe("G");
    expect(textoTeclas({ teclas: ["ArrowLeft"] })).toBe("flecha izquierda");
  });

  it("se leen como «G y luego T»", () => {
    expect(textoTeclas({ teclas: ["g", "t"] })).toBe("G y luego T");
    expect(textoTeclas({ teclas: ["?"] })).toBe("?");
  });
});

describe("hoja de ayuda y tabla", () => {
  it("la tabla lista todos los atajos, por grupos y con cabeceras", () => {
    const html = renderToStaticMarkup(createElement(TablaAtajos));
    for (const a of ATAJOS) {
      expect(html).toContain(`data-atajo="${a.id}"`);
      expect(html).toContain(textoTeclas(a));
    }
    for (const g of GRUPOS_ATAJOS) expect(html).toContain(`>${g.titulo}</h3>`);
    expect(html.match(/<th scope="col">/g)?.length).toBe(2 * GRUPOS_ATAJOS.length);
  });

  it("la hoja es un modal con título, la tabla, el enlace a Sistema y el botón de cerrar", () => {
    const html = renderToStaticMarkup(createElement(HojaAtajos, { alCerrar: () => {} }));
    expect(html).toMatch(/<dialog[^>]*aria-labelledby="([^"]+)"[^>]*data-hoja-atajos/);
    expect(html).toContain(">Atajos de teclado</h2>");
    expect(html).toContain("data-tablas-atajos");
    expect(html).toContain('href="/sistema#atajos"');
    expect(html).toContain("data-cerrar-atajos");
  });

  it("el layout solo los monta con sesión y encendidos; /sistema los apaga y la ayuda los lista", () => {
    expect(fuente("layout.tsx")).toContain("dentro && atajosActivos(almacen.get(COOKIE_ATAJOS)?.value) ? <AtajosTeclado /> : null");
    expect(fuente("sistema/page.tsx")).toContain("<form action={cambiarAtajos}");
    expect(fuente("referencia/ayuda/page.tsx")).toContain("<TablaAtajos />");
  });
});
