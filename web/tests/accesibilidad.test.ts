// Accesibilidad del panel: resumen en texto y tabla de las gráficas, anuncios de avisos
// y alertas solo cuando aparecen, y contraste de los colores de los estilos (todas las hojas
// de src/app/estilos/, en el orden de globals.css: tests/hojas.ts).

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { leerTema } from "@/lib/tema";
import { valorEn } from "@/lib/paleta";
import { leerEstilos } from "./hojas";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Grafica } from "@/app/componentes/grafica";
import { AlertasActivas } from "@/app/componentes/alertas";
import { Avisos } from "@/app/componentes/avisos";
import type { Alerta } from "@/lib/alertas";
import { anunciablesDeAlertas, anunciablesDeAvisos, nuevosDesde } from "@/lib/anuncios";
import { resumenSerie, valoresPorHora } from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { serieVpd } from "@/lib/psicrometria";
import { soloAncha } from "./variante-ancha";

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
    sustrato_c: null,
    luz_lux: null,
    suelo_1_pct: null,
    suelo_2_pct: null,
    ph: null,
    ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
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
      ' id="resumen-humedad_pct">En el periodo: mínimo 86,0 %, máximo 92,4 %, media 88,8 %, último 86,0 %.</p>',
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

  it("una serie calculada sin consigna (VPD) lleva su resumen, su tabla y ninguna banda", () => {
    const salida = renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Déficit de presión de vapor",
        unidad: "kPa",
        decimales: 2,
        minimoRango: 0.2,
        id: "vpd",
        serie: [
          { t: 0, v: 0.25 },
          { t: 60, v: null },
          { t: 3600, v: 0.31 },
        ],
        consigna: { tipo: "ninguna" },
        tono: "vpd",
        nota: "Qué es el VPD.",
        puntos: [punto(0, 90), punto(60, null), punto(3600, 88)],
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 60,
        zona: "UTC",
      }),
    );
    expect(salida).toContain('aria-label="Déficit de presión de vapor: histórico"');
    expect(salida).toContain('aria-describedby="resumen-vpd"');
    expect(salida).toContain(
      ' id="resumen-vpd">En el periodo: mínimo 0,25 kPa, máximo 0,31 kPa, media 0,28 kPa, último 0,31 kPa.</p>',
    );
    expect(salida).toMatch(/<p[^>]*>Qué es el VPD\.<\/p>/);
    expect(salida).toMatch(/<th scope="row">1 ene, 01:00<\/th><td>0,31<\/td>/);
    expect(salida).not.toContain("data-consigna=");
    // Las marcas del eje con decimales finos no se redondean a uno.
    expect(soloAncha(salida)).not.toMatch(/>0,3<\/text>[\s\S]*>0,3<\/text>/);
  });
});

describe("las cuatro gráficas del panel", () => {
  const puntos: PuntoHistorico[] = [0, 60, 3600].map((t, i) => ({
    t,
    temperatura_c: 20 + i * 0.3,
    humedad_pct: 88 + i,
    co2_ppm: 700 + i * 20,
    sustrato_c: null,
    luz_lux: null,
    suelo_1_pct: null,
    suelo_2_pct: null,
    ph: null,
    ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
    hr_objetivo_pct: 90,
    hr_banda_pct: 3,
    co2_maximo_ppm: 800,
    t_objetivo_c: 20,
    t_banda_c: 1,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on: null,
    calentador_on: null,
  }));
  const comun = { puntos, desde_s: 0, hasta_s: 7200, cubo_s: 60, zona: "UTC" };
  const graficas = [
    createElement(Grafica, {
      titulo: "Humedad relativa",
      unidad: "%",
      decimales: 1,
      minimoRango: 10,
      campo: "humedad_pct",
      consigna: { tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" },
      tono: "hr",
      ...comun,
    }),
    createElement(Grafica, {
      titulo: "CO₂",
      unidad: "ppm",
      decimales: 0,
      minimoRango: 200,
      campo: "co2_ppm",
      consigna: { tipo: "maximo", maximo: "co2_maximo_ppm" },
      tono: "co2",
      ...comun,
    }),
    createElement(Grafica, {
      titulo: "Temperatura",
      unidad: "°C",
      decimales: 1,
      minimoRango: 4,
      campo: "temperatura_c",
      consigna: { tipo: "banda", objetivo: "t_objetivo_c", banda: "t_banda_c" },
      tono: "temp",
      ...comun,
    }),
    createElement(Grafica, {
      titulo: "Déficit de presión de vapor",
      unidad: "kPa",
      decimales: 2,
      minimoRango: 0.2,
      id: "vpd",
      serie: serieVpd(puntos),
      consigna: { tipo: "ninguna" },
      tono: "vpd",
      ...comun,
    }),
  ];
  const html = renderToStaticMarkup(createElement("div", null, ...graficas));

  it("son cuatro, cada una con su resumen y su tabla, y los id no se repiten", () => {
    expect(html.match(/<figure[^>]* data-grafica-lineas=/g)).toHaveLength(4);
    const ids = [...html.matchAll(/id="(resumen-[^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(["resumen-humedad_pct", "resumen-co2_ppm", "resumen-temperatura_c", "resumen-vpd"]);
    expect(html.match(/<details[^>]*><summary>Ver los datos en una tabla/g)).toHaveLength(4);
  });

  it("las tres antiguas conservan su consigna en la etiqueta y en el dibujo", () => {
    expect(html).toContain('aria-label="Humedad relativa: histórico con banda de consigna"');
    expect(html).toContain('aria-label="CO₂: histórico con máximo de consigna"');
    expect(html).toContain('aria-label="Temperatura: histórico con banda de consigna"');
    const figuras = html.split("<figure").slice(1);
    expect(figuras.map((f) => f.includes('data-consigna="banda"'))).toEqual([true, false, true, false]);
    expect(figuras.map((f) => f.includes('data-consigna="maximo"'))).toEqual([false, true, false, false]);
    expect(html).toContain(
      ' id="resumen-co2_ppm">En el periodo: mínimo 700 ppm, máximo 740 ppm, media 720 ppm, último 740 ppm.</p>',
    );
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
      expect(salida).toMatch(/<p role="status"[^>]*><\/p>/);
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

const css = leerEstilos();
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");

type NombreTema = "claro" | "oscuro";

/**
 * Valor claro y oscuro de cada variable de color: el claro sale del `:root` de respaldo
 * (`--x: #hex;`) y el oscuro del segundo argumento de `light-dark()` en el bloque @supports.
 */
function leerVariables(fuente: string): Record<NombreTema, Map<string, string>> {
  const claro = new Map<string, string>();
  const oscuro = new Map<string, string>();
  const parClaro = new Map<string, string>();
  for (const m of fuente.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)) claro.set(m[1], m[2]);
  for (const m of fuente.matchAll(
    /--([\w-]+):\s*light-dark\(\s*(#[0-9a-fA-F]{3,6})\s*,\s*(#[0-9a-fA-F]{3,6})\s*\)\s*;/g,
  )) {
    parClaro.set(m[1], m[2]);
    oscuro.set(m[1], m[3]);
  }
  // Sin par oscuro, la variable vale lo mismo en los dos temas.
  for (const [nombre, valor] of claro) if (!oscuro.has(nombre)) oscuro.set(nombre, valor);
  for (const [nombre, valor] of parClaro) {
    if (claro.get(nombre)?.toLowerCase() !== valor.toLowerCase()) {
      throw new Error(`--${nombre}: el valor claro de light-dark() no coincide con el de :root`);
    }
  }
  return { claro, oscuro };
}

const variables = leerVariables(sinComentarios);
/** Los alias de la capa semántica (`--enlace: var(--vinculo)`), del primer :root. */
const alias = new Map(
  [...(/:root\s*\{([^}]*)\}/.exec(sinComentarios)?.[1] ?? "").matchAll(/--([\w-]+):\s*var\(--([\w-]+)\)\s*;/g)].map(
    (m) => [m[1], m[2]],
  ),
);
const color = (nombre: string, tema: NombreTema): string => {
  if (nombre.startsWith("#")) return nombre;
  const v = variables[tema].get(nombre);
  if (v) return v;
  const a = alias.get(nombre);
  if (a) return color(a, tema);
  throw new Error(`Los estilos no definen --${nombre}`);
};

/** Mezcla un color con opacidad sobre su fondo (lo que se ve). */
function mezcla(arriba: string, fondo: string, opacidad: number): string {
  const canales = (hex: string) => {
    const c = hex.replace("#", "");
    const largo = c.length === 3 ? c.split("").map((x) => x + x).join("") : c;
    return [0, 2, 4].map((i) => parseInt(largo.slice(i, i + 2), 16));
  };
  const [a, f] = [canales(arriba), canales(fondo)];
  return "#" + a.map((v, i) => Math.round(v * opacidad + f[i] * (1 - opacidad)).toString(16).padStart(2, "0")).join("");
}

const TEMAS_CSS: NombreTema[] = ["claro", "oscuro"];

/** Texto sobre fondo, tal como aparecen en los estilos (capa semántica). Mínimo 4,5:1. */
const PARES_TEXTO: [texto: string, fondo: string, donde: string][] = [
  ["texto", "superficie-fondo", "texto general"],
  ["texto", "superficie-papel", "tarjetas, gráficas, campos"],
  ["texto", "superficie-hundida", "una celda, una tesela de medida"],
  ["texto", "superficie-elevada", "diálogos, menús, avisos temporales"],
  ["texto", "acento-fondo", "lo elegido, actuador encendido"],
  ["texto", "exito-fondo", ".aviso-exito"],
  ["texto", "aviso-fondo", "campo cambiado, .aviso (tono aviso)"],
  ["texto", "peligro-fondo", "campo inválido, .aviso-peligro"],
  ["texto", "peligro-fondo", "elemento grave de «Qué toca ahora» (.que-toca[data-gravedad=grave])"],
  ["texto-secundario", "peligro-fondo", ".meta de un elemento grave de «Qué toca ahora»"],
  ["enlace", "peligro-fondo", "enlaces de un elemento grave de «Qué toca ahora»"],
  ["texto", "info-fondo", ".aviso-info"],
  ["texto", "superficie-fondo", "título de lo nuevo en /actividad (.nuevo-actividad > h2), sin el color de los enlaces"],
  ["texto", "superficie-papel", "título de lo nuevo en /actividad dentro de una tarjeta"],
  ["texto-secundario", "superficie-fondo", ".meta, .ayuda, .vacio sobre el fondo"],
  ["texto-secundario", "superficie-papel", ".meta en tarjetas, ejes de las gráficas"],
  ["texto-secundario", "superficie-hundida", "rótulo de una medida (.medida dt)"],
  // Con la caja sin responder, la cifra de cada tesela baja a la tinta secundaria (medidas.css).
  ["texto-secundario", "superficie-hundida", "cifra atenuada de una tesela caducada (.tarjeta-caducada .medida)"],
  ["texto-secundario", "superficie-elevada", "meta en un diálogo"],
  ["texto-secundario", "acento-fondo", ".estado-actuador .detalle encendido"],
  ["texto-secundario", "aviso-fondo", ".estado-actuador.tono-alerta .detalle"],
  ["texto-tenue", "superficie-papel", "lo desactivado"],
  ["texto-invertido", "superficie-invertida", "la franja de la demo"],
  ["acento", "superficie-papel", "botón secundario, lo elegido"],
  ["acento", "superficie-fondo", "lo elegido fuera de tarjeta"],
  ["acento", "acento-fondo", "lo elegido sobre su fondo"],
  ["sobre-acento", "acento", "botón principal, rango activo, «Saltar al contenido»"],
  ["enlace", "superficie-papel", "enlaces en tarjetas"],
  ["enlace", "superficie-fondo", "enlaces fuera de tarjeta"],
  ["enlace", "superficie-hundida", "enlaces en lo hundido"],
  ["exito", "exito-fondo", ".chip-exito"],
  ["exito", "superficie-papel", "texto «bien» en tarjetas"],
  ["aviso", "aviso-fondo", ".chip-aviso, icono de .aviso"],
  ["aviso", "superficie-papel", "texto ámbar en tarjetas"],
  ["aviso", "superficie-fondo", "texto ámbar fuera de tarjeta"],
  ["aviso", "superficie-hundida", "«fuera de consigna» en una tesela"],
  ["peligro", "peligro-fondo", ".chip-peligro, icono de .aviso-peligro"],
  ["peligro", "superficie-papel", ".error, .evento-grave .mensaje"],
  ["peligro", "superficie-fondo", ".error fuera de tarjeta"],
  ["info", "info-fondo", ".chip-info, icono de .aviso-info"],
  ["info", "superficie-papel", "texto de información"],
];

/** Elementos gráficos y bordes de controles sobre su fondo. Mínimo 3:1 (WCAG 1.4.11). */
const PARES_GRAFICOS: [color: string, fondo: string, donde: string][] = [
  ["borde-control", "superficie-papel", "borde de campos y selects"],
  ["borde-control", "superficie-fondo", "borde de un campo fuera de tarjeta"],
  ["borde-control", "aviso-fondo", "borde de un campo cambiado (ámbar encima)"],
  ["foco", "superficie-papel", "anillo de foco"],
  ["foco", "superficie-fondo", "anillo de foco"],
  ["foco", "superficie-hundida", "anillo de foco en lo hundido"],
  ["consigna", "superficie-papel", "objetivo de las gráficas"],
  ["acento", "superficie-fondo", "marca lateral de lo nuevo en /actividad (.nuevo-actividad > h2)"],
  ["acento", "superficie-papel", "marca lateral de lo nuevo en /actividad dentro de una tarjeta"],
  ["peligro-borde", "superficie-papel", "borde de .tarjeta-peligro (la tesela de una caja con algo grave)"],
  // BarraProgreso (barra-progreso.css): el relleno de cada tono contra su pista hundida y contra
  // el papel de la tarjeta, y el borde de la pista contra el papel.
  ...(["acento", "aviso", "peligro"] as const).flatMap((t): [string, string, string][] => [
    [t, "superficie-hundida", "relleno de una barra de progreso sobre su pista"],
    [t, "superficie-papel", "relleno de una barra de progreso sobre la tarjeta"],
  ]),
  ["borde-control", "superficie-hundida", "borde de la pista de una barra de progreso"],
  ...(["serie-hr", "serie-co2", "serie-temp", "serie-vpd"] as const).flatMap((s): [string, string, string][] => [
    [s, "superficie-papel", "serie de su magnitud"],
    // La cifra de una tesela (32 px, seminegra: texto grande) va del color de su magnitud.
    [s, "superficie-hundida", "cifra de una tesela"],
  ]),
  ...(["luz-azul", "luz-roja", "luz-calida", "luz-fria"] as const).flatMap((l): [string, string, string][] => [
    [l, "superficie-papel", "una luz en el esquema de la caja y su uso"],
    [l, "superficie-hundida", "el icono de una luz en su lista"],
    [l, "exito-fondo", "el icono de una luz encendida en su lista"],
  ]),
  ...(["categoria-1", "categoria-2", "categoria-3", "categoria-4"] as const).map((c): [string, string, string] => [
    c,
    "superficie-papel",
    "una caja, un cultivo, una especie, un tipo de evento",
  ]),
];

const COMBINACIONES_TEXTO = TEMAS_CSS.flatMap((tema) => PARES_TEXTO.map((p) => [tema, ...p] as const));
const COMBINACIONES_GRAFICOS = TEMAS_CSS.flatMap((tema) => PARES_GRAFICOS.map((p) => [tema, ...p] as const));

describe("contraste de los estilos", () => {
  it("hay valor claro y oscuro para cada variable de color", () => {
    expect([...variables.claro.keys()].sort()).toEqual([...variables.oscuro.keys()].sort());
    expect(variables.oscuro.get("fondo")).not.toBe(variables.claro.get("fondo"));
  });

  it.each(COMBINACIONES_TEXTO)("tema %s: texto %s sobre %s (%s) llega a 4,5:1", (tema, texto, fondo) => {
    expect(contraste(color(texto, tema), color(fondo, tema))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(COMBINACIONES_GRAFICOS)("tema %s: %s sobre %s (%s) llega a 3:1", (tema, c, fondo) => {
    expect(contraste(color(c, tema), color(fondo, tema))).toBeGreaterThanOrEqual(3);
  });

  it.each(TEMAS_CSS)("tema %s: la actividad de los actuadores (75 %% de opacidad) llega a 3:1 sobre papel", (tema) => {
    const papel = color("superficie-papel", tema);
    for (const serie of ["serie-hr", "serie-co2", "serie-temp", "serie-vpd"]) {
      expect(contraste(mezcla(color(serie, tema), papel, 0.75), papel)).toBeGreaterThanOrEqual(3);
    }
  });

  it("la banda de consigna se distingue del papel en oscuro al menos tanto como en claro", () => {
    const visible = (tema: NombreTema) =>
      contraste(mezcla(color("consigna-fondo", tema), color("superficie-papel", tema), 0.8), color("superficie-papel", tema));
    expect(visible("oscuro")).toBeGreaterThanOrEqual(visible("claro"));
  });

  it("el título de lo nuevo en /actividad va en la tinta del texto, con su marca lateral, no en el color de los enlaces", () => {
    const regla = /\.nuevo-actividad > h2\s*\{([^}]*)\}/.exec(sinComentarios)?.[1] ?? "";
    expect(regla).toContain("color: var(--texto)");
    expect(regla).toMatch(/border-left:[^;]*var\(--acento\)/);
    expect(regla).not.toMatch(/color: var\(--(acento|enlace)\)/);
  });

  it("las gráficas usan la variable de serie de cada magnitud", () => {
    for (const magnitud of ["hr", "co2", "temp", "vpd"]) expect(sinComentarios, magnitud).toContain(`var(--serie-${magnitud})`);
  });

  it("no hay colores fijos fuera de las definiciones de variables de :root", () => {
    const COLOR_FIJO = new RegExp(
      String.raw`#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|\b(?:${NOMBRES_DE_COLOR.join("|")})\b`,
      "i",
    );
    const fijos: string[] = [];
    // Bloques más internos: selector { declaraciones }.
    for (const bloque of sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = bloque[1].trim();
      for (const d of bloque[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) {
        const [propiedad, valor] = [d[1], d[2].replace(/"[^"]*"/g, '""')];
        if (selector === ":root" && propiedad.startsWith("--")) continue;
        if (COLOR_FIJO.test(valor)) fijos.push(`${selector} { ${propiedad}: ${valor.trim()} }`);
      }
    }
    expect(fijos).toEqual([]);
  });

  it("la barra del navegador (themeColor) usa los --fondo de los dos temas", () => {
    // Los toma de la paleta, la misma de la que sale variables.css (tests/paleta.test.ts).
    const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
    expect(layout).toContain('color: valorEn("fondo", "claro")');
    expect(layout).toContain('color: valorEn("fondo", "oscuro")');
    expect(valorEn("fondo", "claro")).toBe(variables.claro.get("fondo"));
    expect(valorEn("fondo", "oscuro")).toBe(variables.oscuro.get("fondo"));
  });
});

describe("leerTema", () => {
  it("acepta claro y oscuro", () => {
    expect(leerTema("claro")).toBe("claro");
    expect(leerTema("oscuro")).toBe("oscuro");
  });

  it("cualquier otra cosa es auto", () => {
    for (const v of ["auto", undefined, null, "", "OSCURO", "dark", " claro", 1]) expect(leerTema(v)).toBe("auto");
  });
});

/** Nombres de color de CSS (CSS Color 4) y los de sistema más comunes. */
const NOMBRES_DE_COLOR = (
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
  "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
  "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred " +
  "darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink " +
  "deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold " +
  "goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush " +
  "lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey " +
  "lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime " +
  "limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
  "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin " +
  "navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise " +
  "palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue " +
  "saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow " +
  "springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen " +
  "canvas canvastext buttonface buttontext field fieldtext highlight highlighttext linktext graytext"
).split(" ");
