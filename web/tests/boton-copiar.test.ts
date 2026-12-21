// @vitest-environment jsdom
// El botón «Copiar» (src/app/componentes/boton-copiar.tsx): copia, anuncia el resultado en un
// role=status, lo borra a los pocos segundos y es el único sitio que toca el portapapeles.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotonCopiar, MS_RESULTADO_COPIAR } from "@/app/componentes/boton-copiar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let caja: HTMLElement;
const escribir = vi.fn();

function pintar(props: Partial<Parameters<typeof BotonCopiar>[0]> = {}) {
  act(() => raiz.render(createElement(BotonCopiar, { texto: "hola", "data-copiar": "", ...props } as Parameters<typeof BotonCopiar>[0])));
}
const estado = () => caja.querySelector('[role="status"]')!.textContent;
const pulsar = async () => {
  await act(async () => {
    caja.querySelector("button")!.click();
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  escribir.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText: escribir }, configurable: true });
  caja = document.createElement("div");
  document.body.append(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.useRealTimers();
});

describe("BotonCopiar", () => {
  it("copia el texto, anuncia «Copiado.» y a los pocos segundos lo borra", async () => {
    escribir.mockResolvedValue(undefined);
    pintar();
    expect(estado()).toBe("");
    await pulsar();
    expect(escribir).toHaveBeenCalledWith("hola");
    expect(estado()).toBe("Copiado.");
    await act(async () => void vi.advanceTimersByTime(MS_RESULTADO_COPIAR));
    expect(estado()).toBe("");
  });

  it("si el portapapeles falla, anuncia el texto de fallo", async () => {
    escribir.mockRejectedValue(new Error("denegado"));
    pintar();
    await pulsar();
    expect(estado()).toBe("No se pudo copiar: selecciónalo a mano.");
  });

  it("usa los textos que se le dan, llama a la función al pulsar y deja los data-* en el botón", async () => {
    escribir.mockResolvedValue(undefined);
    const dar = vi.fn(() => "calculado");
    pintar({ texto: dar, etiqueta: "Copiar la lista", copiado: "Copiada.", "data-copiar-lista": "" } as never);
    expect(dar).not.toHaveBeenCalled();
    expect(caja.querySelector("button")!.textContent).toBe("Copiar la lista");
    expect(caja.querySelector("button")!.hasAttribute("data-copiar-lista")).toBe(true);
    await pulsar();
    expect(escribir).toHaveBeenCalledWith("calculado");
    expect(estado()).toBe("Copiada.");
  });

  it("sin JavaScript (el HTML del servidor) es un botón sin enviar nada y un role=status vacío", () => {
    const h = renderToStaticMarkup(createElement(BotonCopiar, { texto: "x" }));
    expect(h).toMatch(/<button (?=[^>]*type="button")[^>]*>Copiar<\/button>/);
    expect(h).toMatch(/<span (?=[^>]*role="status")[^>]*><\/span>/);
  });
});

describe("el portapapeles", () => {
  it("solo lo toca boton-copiar.tsx", () => {
    const tocan: string[] = [];
    const recorrer = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) recorrer(p);
        else if (/\.tsx?$/.test(f) && readFileSync(p, "utf8").includes("navigator.clipboard")) tocan.push(path.basename(p));
      }
    };
    recorrer(path.join(process.cwd(), "src"));
    expect(tocan).toEqual(["boton-copiar.tsx"]);
  });
});
