// Formularios de consignas y de ajustes del panel: el orden (perfil, lo del cultivo,
// salvaguardas plegadas y aplicar), «guardar como perfil» en un formulario aparte, el
// resumen de cambios sin aplicar como función pura y los pasos de la calibración plegados.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FormularioConsignas } from "@/app/componentes/formulario-consignas";
import { FormularioAjustes, FormularioCalibracion } from "@/app/componentes/formularios-instalacion";
import { AJUSTES_DE_FABRICA } from "@/lib/api-estacion/ajustes";
import { CONSIGNAS_DE_FABRICA, sinRafagas } from "@/lib/api-estacion/consignas";
import type { Consignas } from "@/lib/api-estacion/tipos";
import { CAMPOS, camposDe, cambiosPendientes, valoresDesde } from "@/lib/consignas-formulario";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => {
    throw new Error("el render no debe tocar la base");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const perfiles = [
  ...PERFILES_PREDEFINIDOS,
  {
    id: "propio:1",
    nombre: "Mi gírgola",
    descripcion: "Propio",
    propio: true,
    consignas: PERFILES_PREDEFINIDOS[1].consignas,
  },
];

const html = (consignas: Consignas = CONSIGNAS_DE_FABRICA) =>
  renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas, perfiles }));

/** Trozo del HTML entre la apertura de un elemento que contiene `marca` y su cierre. */
function elemento(texto: string, etiqueta: string, marca: string): string {
  const i = texto.indexOf(marca);
  expect(i, `no está ${marca}`).toBeGreaterThanOrEqual(0);
  const inicio = texto.lastIndexOf(`<${etiqueta}`, i);
  // Con otros del mismo tipo dentro (un «?» es un <details>), el cierre que le corresponde.
  const marcas = new RegExp(`<${etiqueta}[\\s>]|</${etiqueta}>`, "g");
  marcas.lastIndex = inicio + 1;
  let abiertos = 1;
  for (let m = marcas.exec(texto); m; m = marcas.exec(texto)) {
    abiertos += m[0].startsWith("</") ? -1 : 1;
    if (abiertos === 0) return texto.slice(inicio, m.index + m[0].length);
  }
  return texto.slice(inicio);
}

describe("cambiosPendientes", () => {
  const base = valoresDesde(CONSIGNAS_DE_FABRICA);

  it("sin cambios no hay nada pendiente", () => {
    expect(cambiosPendientes(base, { ...base })).toEqual([]);
  });

  it("dice cada campo cambiado con su etiqueta, antes, después y unidad, en el orden del formulario", () => {
    const valores = { ...base, "tiempos_maximos.pausa_s": "60", "humedad.objetivo_pct": "88", "temperatura.banda_c": "2.5" };
    expect(cambiosPendientes(base, valores)).toEqual([
      { ruta: "humedad.objetivo_pct", grupo: "humedad", texto: "HR objetivo: 90 → 88 %" },
      { ruta: "temperatura.banda_c", grupo: "temperatura", texto: "Banda de temperatura: 1,5 → 2,5 °C" },
      { ruta: "tiempos_maximos.pausa_s", grupo: "tiempos_maximos", texto: "Pausa de seguridad: 300 → 60 s" },
    ]);
  });

  it("usa el mismo criterio que la marca de cada campo: los espacios de los extremos no cuentan", () => {
    expect(cambiosPendientes(base, { ...base, "humedad.objetivo_pct": " 90 " })).toEqual([]);
    // «90,0» es otro texto: el campo sale marcado y el resumen lo cuenta igual.
    expect(cambiosPendientes(base, { ...base, "humedad.objetivo_pct": "90,0" })).toHaveLength(1);
  });

  it("un campo vacío o que no es un número se enseña tal cual", () => {
    expect(cambiosPendientes(base, { ...base, "co2.maximo_ppm": "" })[0].texto).toBe("CO₂ máximo: 800 → vacío");
    expect(cambiosPendientes(base, { ...base, "co2.maximo_ppm": "mil" })[0].texto).toBe("CO₂ máximo: 800 → mil ppm");
  });

  it("solo mira los campos que tiene el formulario de la estación", () => {
    const sin = sinRafagas(CONSIGNAS_DE_FABRICA);
    const campos = camposDe(sin);
    expect(campos.length).toBeLessThan(CAMPOS.length);
    const valores = { ...valoresDesde(sin), "humedad.reposo_s": "45" };
    expect(cambiosPendientes(valoresDesde(sin), valores, campos)).toEqual([]);
  });
});

describe("formulario de consignas", () => {
  it("los tiempos máximos están dentro de un <details> plegado de salvaguardas", () => {
    const h = html();
    const detalles = elemento(h, "details", "data-salvaguardas");
    expect(detalles).not.toMatch(/^<details[^>]* open/);
    expect(detalles).toContain("Salvaguardas");
    for (const c of CAMPOS.filter((x) => x.grupo === "tiempos_maximos")) {
      expect(detalles).toContain(`name="${c.ruta}"`);
    }
    // Y nada del cultivo está dentro.
    expect(detalles).not.toContain('name="humedad.objetivo_pct"');
  });

  it("las salvaguardas se abren solas si alguna tiene un error", () => {
    const malas = structuredClone(CONSIGNAS_DE_FABRICA);
    malas.tiempos_maximos.pausa_s = 5;
    expect(elemento(html(malas), "details", "data-salvaguardas")).toMatch(/^<details[^>]* open/);
  });

  it("orden: perfil, humedad, CO₂, temperatura, renovación, salvaguardas y aplicar", () => {
    const h = html();
    const posiciones = [
      'id="perfil"',
      'data-grupo="humedad"',
      'data-grupo="co2"',
      'data-grupo="temperatura"',
      'data-grupo="renovacion"',
      "data-salvaguardas",
      "data-pendientes",
      "Aplicar a la estación",
    ].map((m) => h.indexOf(m));
    expect(posiciones.every((p) => p >= 0)).toBe(true);
    expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
  });

  it("guardar como perfil está en un formulario distinto del de aplicar, debajo, con la lista de propios", () => {
    const h = html();
    const aplicar = elemento(h, "form", 'data-formulario="aplicar"');
    const perfil = elemento(h, "form", 'data-formulario="perfil"');
    expect(aplicar).toContain("Aplicar a la estación");
    expect(aplicar).not.toContain('name="nombre_perfil"');
    expect(perfil).toContain('name="nombre_perfil"');
    expect(perfil).not.toContain("Aplicar a la estación");
    expect(perfil).toMatch(/<button (?=[^>]*type="submit")[^>]*>Guardar<\/button>/);
    // Lleva los valores del formulario de arriba que guarda un perfil, y nada de la caja.
    expect(perfil).toContain('type="hidden" name="humedad.objetivo_pct" value="90"');
    expect(perfil).not.toContain('name="humedad.rafaga_s"');
    expect(perfil).not.toContain('name="tiempos_maximos.');
    expect(h.indexOf('data-formulario="perfil"')).toBeGreaterThan(h.indexOf('data-formulario="aplicar"'));
    expect(h.indexOf("Mi gírgola: HR")).toBeGreaterThan(h.indexOf('data-formulario="perfil"'));
  });

  it("sin cambios, el resumen dice que muestra las consignas en uso", () => {
    expect(elemento(html(), "div", "data-pendientes")).toContain("El formulario muestra las consignas en uso.");
  });
});

describe("formularios de la instalación", () => {
  it("los ajustes se aplican a la estación", () => {
    const h = renderToStaticMarkup(
      createElement(FormularioAjustes, { estacionId: 1, ajustes: AJUSTES_DE_FABRICA, sensorConfigurable: true }),
    );
    expect(h).toMatch(/<button (?=[^>]*type="submit")[^>]*>Aplicar a la estación<\/button>/);
  });

  it("los pasos de la calibración van plegados", () => {
    const h = renderToStaticMarkup(createElement(FormularioCalibracion, { estacionId: 1 }));
    const pasos = elemento(h, "details", "data-pasos-calibracion");
    expect(pasos).not.toMatch(/^<details[^>]* open/);
    expect(pasos).toContain("Cómo calibrar, paso a paso");
    expect(pasos).toContain("<ol");
    // El campo de la referencia y la confirmación siguen a la vista.
    expect(h.indexOf('name="referencia_ppm"')).toBeGreaterThan(h.indexOf("</details>"));
  });
});
