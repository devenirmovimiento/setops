// Guía de construcción (/referencia/construir, src/app/referencia/construir/): que cubre de la
// caja vacía a la estación en marcha, que sus pines son los de la tabla de docs/hardware.md y
// que /construir lleva a ella.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Guia from "@/app/referencia/construir/guia.mdx";
import { CopiarOrdenes } from "@/app/componentes/copiar-ordenes";
import { ConexionesCableado, EsquemaCableado, MaterialesElectronica, PasosCableado, PlanoCaja, TablaPines, VarianteCaja } from "@/app/referencia/construir/piezas";
import { VARIANTES_PLANTAS } from "@/lib/cableado/datos";
import { REDIRECCIONES_REFERENCIA, SUBSECCIONES_REFERENCIA } from "@/lib/secciones-web";
import { entradaActiva } from "@/lib/navegacion";
import { anclaDeTitulo } from "@/mdx-components";

const RAIZ = path.resolve(__dirname, "..", "..");
const PIEZAS = { ConexionesCableado, CopiarOrdenes, EsquemaCableado, MaterialesElectronica, PasosCableado, PlanoCaja, TablaPines, VarianteCaja };
const html = renderToStaticMarkup(createElement(Guia, { components: PIEZAS }));

/** «| Atomizador A | 25 |» de la tabla «Asignación de pines» de docs/hardware.md, por señal. */
function pinesDeHardware(): Map<string, number> {
  const doc = readFileSync(path.join(RAIZ, "docs/hardware.md"), "utf8");
  // La sección, hasta la siguiente de su nivel: su única tabla con números de GPIO es la de pines.
  const tabla = doc.split("## Asignación de pines")[1].split("\n## ")[0];
  const pines = new Map<string, number>();
  for (const fila of tabla.split("\n")) {
    const m = /^\| (.+?) \| (\d+) \|$/.exec(fila);
    if (m) pines.set(m[1], Number(m[2]));
  }
  return pines;
}

describe("guía de construcción", () => {
  it("va de la caja vacía a la estación en marcha, en nueve pasos con su ancla, y la cámara aparte", () => {
    const pasos = [...html.matchAll(/<h2 id="([^"]+)">([^<]+)<\/h2>/g)].map((m) => [m[1], m[2]]);
    expect(pasos.map(([, t]) => t)).toEqual([
      "1. Reunir el material",
      "2. Herramientas",
      "3. Perforar la caja",
      "4. Entrada de aire con el filtro HEPA y salida",
      "5. Depósito y atomizadores",
      "6. Sensores y calentador",
      "7. Cableado",
      "8. Flashear el firmware",
      "9. Puesta en marcha",
      "Cámara (opcional)",
    ]);
    // A donde enlaza Configuración › Cámara de una estación.
    expect(anclaDeTitulo("Cámara (opcional)")).toBe("camara-opcional");
    // El índice de arriba enlaza a cada paso por su ancla.
    for (const [id] of pasos) expect(html).toContain(`href="#${id}"`);
    expect(anclaDeTitulo("5. Depósito y atomizadores")).toBe("deposito-y-atomizadores");
  });

  it("tiene las cuatro cajas, cada una con su lista de piezas y su esquema", () => {
    for (const ancla of ["caja-de-setas", "propagador-con-cupula", "bandejas-de-microgreens", "armario-de-plantas"]) {
      expect(html).toContain(`<h3 id="${ancla}">`);
      expect(html).toContain(`href="#${ancla}"`);
    }
    for (const v of VARIANTES_PLANTAS) {
      expect(html).toContain(`data-materiales-guia="${v}"`);
      expect(html).toMatch(new RegExp(`<figure[^>]*data-esquema-variante="${v}"[^>]*>\\s*<svg`));
      expect(html).toContain(`href="/referencia/cableado?preajuste=${v}"`);
    }
    // Ningún `id` repetido entre los cuatro esquemas.
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
  });

  it("tiene la caja hidropónica, con sus sondas aisladas y sin dosificación", () => {
    expect(html).toContain('<h3 id="caja-hidroponica">');
    expect(html).toContain('href="#caja-hidroponica"');
    expect(html).toContain("Placa portadora con aislamiento para circuito EZO");
    expect(html).toContain("no hay ninguna bomba que dosifique");
  });

  it("dice que el ventilador mete aire por el HEPA y que la salida es pasiva", () => {
    expect(html).toContain("Filtro HEPA en la entrada");
    expect(html).toContain("salida pasiva");
    expect(html).not.toMatch(/de extracción/i);
  });

  it("lleva el plano de perforado, el esquema, las tablas y los pasos de cableado", () => {
    expect(html).toContain("data-plano-caja");
    expect(html).toContain("data-esquema-guia");
    expect(html).toMatch(/<figure[^>]*data-esquema-guia[^>]*>\s*<svg/);
    expect(html).toContain("data-materiales-guia");
    expect(html).toContain("data-conexiones-guia");
    expect(html).toContain('data-paso="alimentacion"');
    expect(html).toContain('data-paso="protecciones"');
    // Flashear, probar y cerrar son pasos de la guía, no del bloque de cableado.
    expect(html).not.toContain('data-paso="prueba"');
    // Las tablas de Markdown (remark-gfm) salen como tablas.
    expect(html).toMatch(/<table><thead><tr><th>Pieza<\/th>/);
  });

  it("sus pines son los de la tabla de docs/hardware.md", () => {
    const hardware = pinesDeHardware();
    const guia = new Map<string, number>(
      [...html.matchAll(/<tr data-pin="(\d+)"><th scope="row">([^<]+)<\/th>/g)].map((m) => [m[2], Number(m[1])]),
    );
    const pares: [string, string][] = [
      ["I²C SDA (SHT45 y SCD40)", "I²C SDA"],
      ["I²C SCL (SHT45 y SCD40)", "I²C SCL"],
      ["Atomizador A", "Atomizador A"],
      ["Atomizador B", "Atomizador B"],
      ["Ventilador", "Ventilador"],
      ["Calentador", "Calentador"],
    ];
    for (const [enGuia, enDoc] of pares) {
      expect(guia.get(enGuia), enGuia).toBeDefined();
      expect(guia.get(enGuia), enGuia).toBe(hardware.get(enDoc));
    }
    const porPrefijo = (prefijo: string) => [...hardware].find(([k]) => k.startsWith(prefijo))?.[1];
    expect(guia.get("Sensor de nivel del depósito (opcional)")).toBe(porPrefijo("Sensor de nivel del depósito"));
    expect(guia.get("Sonda del sustrato DS18B20 (opcional)")).toBe(porPrefijo("Sonda de temperatura del sustrato"));
    expect(guia.get("Botón BOOT de la placa (portal de configuración)")).toBe(porPrefijo("Botón BOOT"));
  });

  it("es una pestaña de Referencia, y /construir lleva a ella", () => {
    expect(SUBSECCIONES_REFERENCIA.map((s) => s.id)).toContain("construir");
    expect(REDIRECCIONES_REFERENCIA).toContainEqual({ source: "/construir", destination: "/referencia/construir" });
    expect(entradaActiva("/construir")).toBe("referencia");
    expect(entradaActiva("/referencia/construir#cableado")).toBe("referencia");
  });
});
