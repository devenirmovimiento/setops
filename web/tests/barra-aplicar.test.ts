// La barra de «Aplicar a la estación» (src/app/componentes/barra-aplicar.tsx): el estado en
// palabras, que sin JavaScript (el HTML del servidor) el botón no se desactiva salvo por una
// confirmación propia, su nombre accesible y su `role="status"`, y que los formularios que
// cambian algo en la placa la usan en vez de una fila a mano.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarraAplicar, textoEstadoAplicar } from "@/app/componentes/barra-aplicar";

const nada = () => {};
const html = (props: Partial<Parameters<typeof BarraAplicar>[0]> = {}) =>
  renderToStaticMarkup(createElement(BarraAplicar, { enviando: false, modificado: false, deshacer: nada, ...props }));

describe("textoEstadoAplicar", () => {
  it("dice lo que tiene la estación, cuántos cambios hay o que hay errores", () => {
    expect(textoEstadoAplicar({ modificado: false })).toBe("Lo que tiene la estación.");
    expect(textoEstadoAplicar({ modificado: true })).toBe("Hay cambios sin aplicar.");
    expect(textoEstadoAplicar({ modificado: true, cambios: 1 })).toBe("Un cambio sin aplicar.");
    expect(textoEstadoAplicar({ modificado: true, cambios: 3 })).toBe("3 cambios sin aplicar.");
    expect(textoEstadoAplicar({ modificado: true, cambios: 3, errores: true })).toBe("Corrige lo marcado antes de aplicar.");
  });
});

describe("BarraAplicar", () => {
  it("tiene nombre accesible y el estado en un role=status", () => {
    const h = html();
    expect(h).toMatch(/<div (?=[^>]*role="group")(?=[^>]*aria-label="Aplicar los cambios")[^>]*data-barra-aplicar/);
    expect(h).toMatch(/<span (?=[^>]*role="status")[^>]*data-estado-aplicar[^>]*>Lo que tiene la estación\.<\/span>/);
  });

  it("sin JavaScript, el botón principal se puede pulsar aunque no haya cambios", () => {
    expect(html()).toMatch(/<button (?=[^>]*type="submit")(?![^>]*\sdisabled="")[^>]*>Aplicar a la estación<\/button>/);
    // «Deshacer» sin cambios no tiene nada que deshacer.
    expect(html()).toMatch(/<button (?=[^>]*\sdisabled="")[^>]*>Deshacer cambios<\/button>/);
  });

  it("una confirmación propia sin marcar lo desactiva también sin JavaScript", () => {
    expect(html({ bloqueado: true, texto: "Guardar y reiniciar la estación" })).toMatch(
      /<button (?=[^>]*type="submit")(?=[^>]*\sdisabled="")[^>]*>Guardar y reiniciar la estación<\/button>/,
    );
  });

  it("con cambios, se marca para pegarse abajo y dice el motivo; ocupada, con su texto", () => {
    const h = html({ modificado: true, cambios: 2, motivo: "Marca la casilla." });
    expect(h).toContain("data-pendiente");
    expect(h).toContain("2 cambios sin aplicar. Marca la casilla.");
    expect(html()).not.toContain("data-pendiente");
    expect(html({ enviando: true, textoOcupado: "Guardando…" })).toMatch(/disabled=""[^>]*>Guardando…<\/button>/);
  });
});

describe("los formularios que cambian algo en la placa usan BarraAplicar", () => {
  const archivos = ["formulario-consignas.tsx", "formularios-funciones.tsx", "formularios-instalacion.tsx", "formulario-composicion.tsx"];
  for (const archivo of archivos) {
    it(archivo, () => {
      const fuente = readFileSync(join(__dirname, "../src/app/componentes", archivo), "utf8");
      expect(fuente).toContain("<BarraAplicar");
      expect(fuente).not.toContain("Deshacer cambios");
      expect(fuente).not.toContain("Aplicar a la estación</");
    });
  }
});
