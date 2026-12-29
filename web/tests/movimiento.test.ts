// @vitest-environment jsdom
// Movimiento de la web (web/README.md, «Movimiento»): las microinteracciones (el destello de
// una lectura en vivo, el latido de «conectada», la casilla de una tarea y su tarjeta que se
// pliega, el panel derecho y las pestañas con transiciones de vista, el esqueleto con la forma
// de las teselas) usan los tokens de duración y curva de variables.css, y con «reducir
// movimiento» no se anima nada, tampoco las transiciones de vista. Que de verdad no se mueva
// nada en un navegador lo mira tests/e2e/movimiento.e2e.ts.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ValorVivo } from "@/app/componentes/valor-vivo";
import { TIPO_PESTANA } from "@/app/componentes/transiciones-vista";
import { leerEstilos, leerHojas } from "./hojas";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const fuente = (ruta: string) => readFileSync(path.join(src, ruta), "utf8");

const hojas = leerHojas();
const hoja = (ruta: string) => hojas.find((h) => h.ruta === ruta)!.css;
const estilos = leerEstilos();
const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Las declaraciones `propiedad: valor` de las hojas (sin variables.css), con su hoja. */
function declaraciones(propiedades: RegExp): { hoja: string; texto: string }[] {
  return hojas
    .filter((h) => h.ruta !== "variables.css")
    .flatMap((h) =>
      [...sinComentarios(h.css).matchAll(/(?:^|[;{\s])([a-z-]+)\s*:\s*([^;{}]+);/g)]
        .filter((m) => propiedades.test(m[1]))
        .map((m) => ({ hoja: h.ruta, texto: `${m[1]}: ${m[2].trim().replace(/\s+/g, " ")}` })),
    );
}

/** El bloque `@media (prefers-reduced-motion: reduce) { … }` de base.css. */
function bloqueReducir(): string {
  const css = sinComentarios(hoja("base.css"));
  const inicio = css.indexOf("@media (prefers-reduced-motion: reduce)");
  expect(inicio).toBeGreaterThan(-1);
  let nivel = 0;
  for (let i = css.indexOf("{", inicio); i < css.length; i++) {
    if (css[i] === "{") nivel++;
    if (css[i] === "}" && --nivel === 0) return css.slice(inicio, i + 1);
  }
  throw new Error("bloque sin cerrar");
}

describe("tokens de movimiento", () => {
  it("variables.css declara las duraciones y las curvas", () => {
    const variables = hoja("variables.css");
    for (const token of ["--mov-rapido", "--mov", "--mov-destello", "--mov-pulso", "--mov-retenido", "--curva", "--curva-salida"]) {
      expect(variables, token).toMatch(new RegExp(`${token}:\\s*[^;]+;`));
    }
  });

  it("ninguna animación ni transición escribe una duración o una curva a mano", () => {
    const todas = declaraciones(/^(animation|animation-duration|animation-timing-function|animation-delay|transition|transition-duration|transition-timing-function)$/);
    expect(todas.length).toBeGreaterThan(10);
    // Fuera de «reducir movimiento» (que pone 0.01ms a propósito), nada de 200ms, 0.3s, ease-in…
    const reducir = bloqueReducir();
    const amano = todas.filter(
      (d) => (/\d(ms|s)\b|\bease(-in|-out|-in-out)?\b|\blinear\b|cubic-bezier|steps\(/.test(d.texto)) && !reducir.includes(d.texto),
    );
    expect(amano.map((d) => `${d.hoja}: ${d.texto}`)).toEqual([]);
  });

  it("cada animación usa unos fotogramas que existen", () => {
    const definidos = new Set([...estilos.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]));
    const usados = declaraciones(/^animation(-name)?$/)
      .map((d) => /^animation(?:-name)?: ([\w-]+)/.exec(d.texto)?.[1])
      .filter((n): n is string => !!n && n !== "none");
    expect(usados.length).toBeGreaterThan(5);
    expect(usados.filter((n) => !definidos.has(n))).toEqual([]);
  });
});

describe("con «reducir movimiento» no se anima nada", () => {
  const reducir = bloqueReducir();

  it("las animaciones y transiciones de todo, también de ::before y ::after, duran nada y no se repiten", () => {
    expect(reducir).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{[^}]*animation-duration: 0\.01ms !important;[^}]*animation-iteration-count: 1 !important;[^}]*transition-duration: 0\.01ms !important;/);
  });

  it("las transiciones de vista (que no son `*`) tampoco se animan", () => {
    for (const pseudo of ["::view-transition-group(*)", "::view-transition-image-pair(*)", "::view-transition-old(*)", "::view-transition-new(*)"]) {
      expect(reducir, pseudo).toContain(pseudo);
    }
    expect(reducir).toMatch(/::view-transition-new\(\*\)\s*\{\s*animation: none !important;\s*\}/);
  });

  it("el índice importa base.css antes que las hojas que animan: su !important manda", () => {
    const orden = hojas.map((h) => h.ruta);
    expect(orden.indexOf("base.css")).toBeLessThan(orden.indexOf("componentes/medidas.css"));
  });
});

describe("las microinteracciones", () => {
  it("una lectura en vivo destella al cambiar (con el token del destello)", () => {
    expect(hoja("componentes/medidas.css")).toMatch(/\.valor-vivo\[data-destello\]\s*\{[^}]*animation: destello var\(--mov-destello\) var\(--curva\);/);
    // La cifra de `Medida` es un `ValorVivo` cuando la lectura va en vivo (`vivo`): la tarjeta y la pared.
    expect(fuente("app/componentes/medida.tsx")).toContain("<ValorVivo valor=");
    for (const archivo of ["app/componentes/tarjeta-estado.tsx", "app/pared/page.tsx"]) {
      expect(fuente(archivo), archivo).toMatch(/<Medida\b[^>]*\bvivo\b/);
    }
  });

  it("el punto de «conectada» late (con el token del pulso)", () => {
    expect(hoja("componentes/mensajes.css")).toMatch(
      /\.chip\.conexion\[data-conexion="conectada"\] > \[data-slot="status-dot"\]\s*\{[^}]*animation: latido var\(--mov-pulso\) var\(--curva\) infinite;/,
    );
  });

  it("al marcar una tarea, la casilla se rellena y dibuja la marca, y la tarjeta se pliega al irse", () => {
    const tareas = hoja("componentes/tareas.css");
    expect(tareas).toMatch(/\.boton\.marcar-tarea\[data-hecha="no"\]\[aria-busy="true"\] path\s*\{[^}]*animation: trazar var\(--mov\)/);
    expect(tareas).toMatch(/::view-transition-old\(\.tarea-sale\)\s*\{[^}]*animation: plegar var\(--mov\) var\(--curva-salida\)/);
    // Solo cuando se acaba de pulsar la casilla: ni el refresco en vivo ni irse a otra página las pliegan.
    expect(fuente("app/componentes/tareas.tsx")).toContain("<TransicionTarea key={t.id}>");
    expect(fuente("app/componentes/transicion-tarea.tsx")).toContain('exit={plegar ? "tarea-sale" : "none"}');
    expect(fuente("app/componentes/formulario-tarea.tsx")).toContain("onClick={prepararPlegado}");
  });

  it("el panel derecho sale por donde entró antes de navegar", () => {
    const panel = hoja("estructura/panel-derecho.css");
    expect(panel).toMatch(/\.panel-derecho\[data-saliendo\]\s*\{\s*animation: salir-por-la-derecha var\(--mov\) var\(--curva-salida\) both;/);
    expect(panel).toMatch(/\.panel-derecho-fondo\[data-saliendo\]\s*\{\s*animation: apagar var\(--mov\) var\(--curva-salida\) both;/);
    // No es una transición de vista: esa se perdía si la navegación de cierre tardaba.
    expect(panel).not.toContain("::view-transition");
    expect(fuente("app/componentes/panel-derecho.tsx")).not.toContain("ViewTransition");
    expect(fuente("app/componentes/panel-derecho.tsx")).toContain("<SalidaPanel href={cerrar} />");
  });

  it("las pestañas se funden, con transiciones de vista", () => {
    // Solo las pestañas (enlace y flechas) piden la transición de la página; el refresco en vivo no.
    expect(TIPO_PESTANA).toBe("pestana");
    expect(fuente("app/layout.tsx")).toContain('<ViewTransition default="none" update={{ [TIPO_PESTANA]: "pestana", default: "none" }}>');
    expect(fuente("app/componentes/cabecera-seccion.tsx")).toContain("transitionTypes={[TIPO_PESTANA]}");
    expect(fuente("app/componentes/teclas-pestanas.tsx")).toContain("transitionTypes: [TIPO_PESTANA]");
    expect(hoja("estructura/cabecera-seccion.css")).toMatch(/::view-transition-new\(\.pestana\)\s*\{\s*animation: entrar var\(--mov\) var\(--curva\) both;/);
  });

  it("el esqueleto entra apagándose y luego se queda quieto", () => {
    const esqueleto = sinComentarios(hoja("componentes/esqueleto.css"));
    expect(esqueleto).toMatch(/\.esqueleto\s*\{[^}]*animation: aclarar var\(--mov\) var\(--curva\);/);
    expect(esqueleto.match(/animation:/g)).toHaveLength(1);
  });
});

describe("ValorVivo", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  it("sin JavaScript (en el servidor) pinta la cifra, sin destello", () => {
    // Lo mismo que antes de haber destello: la cifra sola, sin envoltorio.
    expect(renderToStaticMarkup(createElement(ValorVivo, { valor: "87" }))).toBe("87");
  });

  it("destella solo cuando la cifra cambia, y cada cambio vuelve a empezar la animación", async () => {
    const caja = document.createElement("div");
    const raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ValorVivo, { valor: "87" })));
    expect(caja.innerHTML).toBe("87");

    // La misma cifra (otro refresco con el mismo dato): nada.
    await act(async () => raiz.render(createElement(ValorVivo, { valor: "87" })));
    expect(caja.innerHTML).toBe("87");

    // Otra cifra: destella.
    await act(async () => raiz.render(createElement(ValorVivo, { valor: "88" })));
    const primero = caja.querySelector("[data-destello]")!;
    expect(primero.textContent).toBe("88");

    // Y la siguiente, en un elemento nuevo: la animación de CSS vuelve a empezar.
    await act(async () => raiz.render(createElement(ValorVivo, { valor: "87" })));
    const segundo = caja.querySelector("[data-destello]")!;
    expect(segundo.textContent).toBe("87");
    expect(segundo).not.toBe(primero);
    await act(async () => raiz.unmount());
  });
});
