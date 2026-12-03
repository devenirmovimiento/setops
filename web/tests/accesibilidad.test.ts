// Accesibilidad del panel: resumen en texto y tabla de las gráficas, anuncios de avisos
// y alertas solo cuando aparecen, y contraste de los colores de globals.css.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Grafica } from "@/app/componentes/grafica";
import { AlertasActivas } from "@/app/componentes/alertas";
import { Avisos } from "@/app/componentes/avisos";
import type { Alerta } from "@/lib/alertas";
import { anunciablesDeAlertas, anunciablesDeAvisos, nuevosDesde } from "@/lib/anuncios";
import { resumenSerie, valoresPorHora } from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";

describe("resumenSerie", () => {
  it("da mínimo, máximo, media y último valor sin contar los nulos", () => {
    const r = resumenSerie([
      { t: 0, v: 88 },
      { t: 60, v: null },
      { t: 120, v: 92 },
      { t: 180, v: 86 },
      { t: 240, v: null },
    ]);
    expect(r).toEqual({ minimo: 86, maximo: 92, media: 88.66666666666667, ultimo: 86, puntos: 3 });
  });

  it("el último es el de mayor tiempo aunque la serie llegue desordenada", () => {
    expect(
      resumenSerie([
        { t: 120, v: 5 },
        { t: 0, v: 1 },
      ])?.ultimo,
    ).toBe(5);
  });

  it("sin ningún dato devuelve null", () => {
    expect(resumenSerie([])).toBeNull();
    expect(resumenSerie([{ t: 0, v: null }])).toBeNull();
  });
});

describe("valoresPorHora", () => {
  // 2026-12-03 10:00 UTC = 11:00 en Madrid (invierno).
  const t0 = Date.UTC(2026, 11, 3, 10, 0) / 1000;

  it("agrupa por hora de reloj de la zona y deja sin dato las horas con solo nulos", () => {
    const serie = [
      { t: t0 - 1800, v: 10 }, // 10:30 en Madrid
      { t: t0, v: 20 },
      { t: t0 + 1800, v: 30 },
      { t: t0 + 3600, v: null },
    ];
    expect(valoresPorHora(serie, "Europe/Madrid")).toEqual([
      { t: t0 - 3600, media: 10 },
      { t: t0, media: 25 },
      { t: t0 + 3600, media: null },
    ]);
  });

  it("respeta las zonas con desfase de media hora", () => {
    // En Kolkata (UTC+5:30) las 10:00 UTC son las 15:30: la hora empieza 30 min antes.
    expect(valoresPorHora([{ t: t0, v: 1 }], "Asia/Kolkata")).toEqual([{ t: t0 - 1800, media: 1 }]);
  });

  it("en el cambio de hora de octubre las dos «02:00» son filas distintas", () => {
    // 2026-10-25: en Madrid las 03:00 CEST vuelven a ser las 02:00 CET (01:00 UTC).
    const a = Date.UTC(2026, 9, 25, 0, 30) / 1000; // 02:30 CEST
    const b = Date.UTC(2026, 9, 25, 1, 30) / 1000; // 02:30 CET
    expect(valoresPorHora([{ t: a, v: 1 }, { t: b, v: 2 }], "Europe/Madrid")).toEqual([
      { t: a - 1800, media: 1 },
      { t: b - 1800, media: 2 },
    ]);
  });
});

describe("Grafica accesible", () => {
  const punto = (t: number, humedad_pct: number | null): PuntoHistorico => ({
    t,
    temperatura_c: 20,
    humedad_pct,
    co2_ppm: 700,
    hr_objetivo_pct: 90,
    hr_banda_pct: 3,
    co2_maximo_ppm: 800,
    t_objetivo_c: 20,
    t_banda_c: 1,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on: null,
    calentador_on: null,
  });
  const html = (puntos: PuntoHistorico[]) =>
    renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Humedad relativa",
        unidad: "%",
        decimales: 1,
        minimoRango: 10,
        campo: "humedad_pct",
        consigna: { tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" },
        tono: "hr",
        puntos,
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 60,
        zona: "UTC",
      }),
    );

  it("lleva resumen en texto ligado al SVG y tabla por horas desplegable", () => {
    const salida = html([punto(0, 88), punto(60, 92.4), punto(3600, 86)]);
    expect(salida).toContain('aria-describedby="resumen-humedad_pct"');
    expect(salida).toContain(
      '<p class="resumen-serie" id="resumen-humedad_pct">En el periodo: mínimo 86,0 %, máximo 92,4 %, media 88,8 %, último 86,0 %.</p>',
    );
    expect(salida).toContain("<details");
    expect(salida).toMatch(/<th scope="row">1 ene, 00:00<\/th><td>90,2<\/td>/);
    expect(salida).toMatch(/<th scope="row">1 ene, 01:00<\/th><td>86,0<\/td>/);
  });

  it("sin datos lo dice en texto y no pone tabla", () => {
    const salida = html([]);
    expect(salida).toContain("Sin datos en este periodo.</p>");
    expect(salida).not.toContain("<details");
  });
});

describe("anuncios de avisos y alertas", () => {
  it("solo anuncia lo que no estaba, una vez por clave", () => {
    const actuales = [
      { clave: "a", texto: "A" },
      { clave: "b", texto: "B" },
      { clave: "b", texto: "B otra vez" },
    ];
    expect(nuevosDesde(new Set(["a"]), actuales)).toEqual([{ clave: "b", texto: "B" }]);
    expect(nuevosDesde(new Set(["a", "b"]), actuales)).toEqual([]);
  });

  it("un fallo de sensor sigue siendo el mismo aunque cambie su «desde hace»", () => {
    const antes = anunciablesDeAvisos([
      { tipo: "fallo_sensor", clave: "fallo_sensor:sht45:crc", mensaje: "SHT45: CRC (desde hace 5 s)" },
    ]);
    const despues = anunciablesDeAvisos([
      { tipo: "fallo_sensor", clave: "fallo_sensor:sht45:crc", mensaje: "SHT45: CRC (desde hace 10 s)" },
      { tipo: "sin_lectura", mensaje: "SCD40: sin lectura válida" },
    ]);
    expect(nuevosDesde(new Set(antes.map((e) => e.clave)), despues).map((e) => e.texto)).toEqual([
      "Aviso: SCD40: sin lectura válida",
    ]);
  });

  it("las alertas se identifican por su id", () => {
    expect(anunciablesDeAlertas([{ id: 7, titulo: "sin conexión", mensaje: "La estación no responde" }])).toEqual([
      { clave: "alerta:7", texto: "Alerta: sin conexión. La estación no responde" },
    ]);
  });

  it("ni avisos ni alertas son regiones vivas que se repintan; la región de anuncios está siempre", () => {
    const alerta = {
      id: 1,
      titulo: "sin conexión",
      mensaje: "La estación no responde",
      gravedad: "grave",
      regla: "conexion",
      desde: 0,
    } as unknown as Alerta;
    for (const salida of [
      renderToStaticMarkup(createElement(Avisos, { avisos: [{ tipo: "sin_lectura", mensaje: "SCD40: sin lectura" }] })),
      renderToStaticMarkup(createElement(Avisos, { avisos: [] })),
      renderToStaticMarkup(createElement(AlertasActivas, { alertas: [alerta], ahora: 60_000 })),
      renderToStaticMarkup(createElement(AlertasActivas, { alertas: [], ahora: 0 })),
    ]) {
      expect(salida).not.toContain("aria-live");
      expect(salida).not.toContain('role="alert"');
      // Vacía al cargar: lo que ya está se lee con la página.
      expect(salida).toContain('<p role="status" class="solo-lector"></p>');
    }
  });
});

// --- Contraste (WCAG 2.2 AA) --------------------------------------------------------

function luminancia(hex: string): number {
  const c = hex.replace("#", "");
  const largo = c.length === 3 ? c.split("").map((x) => x + x).join("") : c;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(largo.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const variables = new Map([...css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)].map((m) => [m[1], m[2]]));
const color = (nombre: string) => {
  if (nombre.startsWith("#")) return nombre;
  const v = variables.get(nombre);
  if (!v) throw new Error(`globals.css no define --${nombre}`);
  return v;
};

/** Texto sobre fondo, tal como aparecen en globals.css. Mínimo 4,5:1. */
const PARES_TEXTO: [texto: string, fondo: string, donde: string][] = [
  ["tinta", "fondo", "texto general"],
  ["tinta", "papel", "tarjetas, gráficas, campos"],
  ["tinta", "musgo-claro", "actuador encendido, resultado ok"],
  ["tinta", "ambar-claro", "campo cambiado"],
  ["tinta", "rojo-claro", "campo inválido, resultado con error"],
  ["suave", "fondo", ".meta, .ayuda, .refresco sobre el fondo; .medidas dt"],
  ["suave", "papel", ".meta en tarjetas, ejes de las gráficas, resumen y tabla"],
  ["suave", "musgo-claro", ".actuador .detalle encendido"],
  ["suave", "ambar-claro", ".actuador.alerta .detalle"],
  ["musgo", "papel", "enlaces, marca, botones secundarios"],
  ["musgo", "fondo", "enlaces fuera de tarjeta, .aviso"],
  ["musgo", "musgo-claro", ".actuador.encendido .estado"],
  ["#fff", "musgo", "botón principal, rango activo, «Saltar al contenido»"],
  ["ambar", "ambar-claro", ".avisos li, .alertas li, .fallos li"],
  ["ambar", "papel", ".evento-aviso .gravedad"],
  ["ambar", "fondo", "texto ámbar fuera de tarjeta"],
  ["rojo", "rojo-claro", ".avisos li.grave, .alertas li.grave, .resultado ul"],
  ["rojo", "papel", ".error, .evento-grave"],
  ["rojo", "fondo", ".error fuera de tarjeta"],
];

/** Elementos gráficos y bordes de controles sobre su fondo. Mínimo 3:1 (WCAG 1.4.11). */
const PARES_GRAFICOS: [color: string, fondo: string, donde: string][] = [
  ["borde-campo", "papel", "borde de campos y selects"],
  ["borde-campo", "ambar-claro", "borde de un campo cambiado (ámbar encima)"],
  ["musgo", "papel", "anillo de foco"],
  ["musgo", "fondo", "anillo de foco"],
  ["#2f6f8f", "papel", "serie de humedad"],
  ["#6b5a3c", "papel", "serie de CO₂"],
  ["#a3452a", "papel", "serie de temperatura"],
];

describe("contraste de globals.css", () => {
  it.each(PARES_TEXTO)("texto %s sobre %s (%s) llega a 4,5:1", (texto, fondo) => {
    expect(contraste(color(texto), color(fondo))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(PARES_GRAFICOS)("%s sobre %s (%s) llega a 3:1", (c, fondo) => {
    expect(contraste(color(c), color(fondo))).toBeGreaterThanOrEqual(3);
  });

  it("los colores de las series son los de globals.css", () => {
    for (const c of ["#2f6f8f", "#6b5a3c", "#a3452a"]) expect(css).toContain(c);
  });

  it("no hay opacidad sobre texto salvo en botones desactivados", () => {
    const reglas = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => /(^|;|\s)opacity:/.test(m[2]));
    const selectores = reglas.map((m) => m[1].trim());
    expect(selectores).toEqual(["button:disabled", ".grafica .banda", ".grafica .actividad"]);
  });
});
