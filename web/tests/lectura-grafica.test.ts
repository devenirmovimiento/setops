import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Grafica } from "@/app/componentes/grafica";
import { GraficaComparar } from "@/app/componentes/comparar-cultivos";
import { BarrasOleadas } from "@/app/componentes/rendimiento-cultivo";
import { CosechasApiladas, CurvasCosecha, NubeClima } from "@/app/componentes/tablero-rendimiento";
import {
  MARGENES,
  caminoLinea,
  cifraEje,
  escala,
  escalaVertical,
  escalaX,
  geometria,
  haceTanto,
  lecturaMasCercana,
  puntoMasCercano,
  textoLectura,
  type EjeLectura,
  type PuntoLectura,
} from "@/lib/grafica";
import { soloAncha } from "./variante-ancha";

// La capa de lectura es de cliente: en el servidor se pinta su contenedor, pero lo que lee
// (los puntos, la geometría y el nombre del deslizador) viaja en sus props. Se anotan aquí
// para comprobar la lectura de cada variante de una gráfica.
const capas = vi.hoisted(() => [] as unknown[]);
vi.mock("@/app/componentes/lectura-grafica", async (original) => {
  const m = await original<typeof import("@/app/componentes/lectura-grafica")>();
  const { createElement: crear } = await import("react");
  return {
    ...m,
    LecturaGrafica: (props: Parameters<typeof m.LecturaGrafica>[0]) => {
      capas.push(props);
      return crear(m.LecturaGrafica, props);
    },
  };
});

describe("puntoMasCercano", () => {
  const serie = [
    { t: 0, v: 10 },
    { t: 60, v: 11 },
    { t: 120, v: null },
    { t: 180, v: 13 },
    // Hueco: la web estuvo apagada una hora.
    { t: 3780, v: 20 },
  ];

  it("da el punto con dato más cercano", () => {
    expect(puntoMasCercano(serie, 50)).toEqual({ t: 60, v: 11 });
    expect(puntoMasCercano(serie, 3000)).toEqual({ t: 3780, v: 20 });
  });

  it("salta los nulos y a igual distancia se queda con el anterior", () => {
    expect(puntoMasCercano(serie, 120)).toEqual({ t: 60, v: 11 });
    expect(puntoMasCercano(serie, 130)).toEqual({ t: 180, v: 13 });
  });

  it("en un hueco más largo que la distancia máxima no da ningún valor", () => {
    expect(puntoMasCercano(serie, 2000, 60)).toBeNull();
    expect(puntoMasCercano(serie, 230, 60)).toEqual({ t: 180, v: 13 });
  });

  it("en los extremos da el primero y el último, y fuera de rango respeta la distancia", () => {
    expect(puntoMasCercano(serie, -500)).toEqual({ t: 0, v: 10 });
    expect(puntoMasCercano(serie, 99_999)).toEqual({ t: 3780, v: 20 });
    expect(puntoMasCercano(serie, -500, 60)).toBeNull();
  });

  it("no depende del orden de la serie", () => {
    expect(puntoMasCercano([...serie].reverse(), 50)).toEqual({ t: 60, v: 11 });
  });

  it("con la serie vacía o sin ningún dato devuelve null", () => {
    expect(puntoMasCercano([], 0)).toBeNull();
    expect(puntoMasCercano([{ t: 0, v: null }], 0)).toBeNull();
  });
});

describe("Capa de lectura de la gráfica", () => {
  const html = () =>
    renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Déficit de presión de vapor",
        unidad: "kPa",
        decimales: 2,
        minimoRango: 0.2,
        id: "vpd",
        serie: [
          { t: 0, v: 0.25 },
          { t: 3600, v: 0.31 },
        ],
        consigna: { tipo: "ninguna" },
        tono: "vpd",
        puntos: [],
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 60,
        zona: "UTC",
      }),
    );

  it("en el servidor solo añade un contenedor alrededor del SVG", () => {
    const salida = html();
    expect(salida).toMatch(/<\/figcaption><div[^>]* data-variante="ancha"><div[^>]*><svg viewBox="0 0 720 220" role="img"/);
    // Y el dibujo del móvil, más estrecho y más alto, que el CSS enseña en su lugar en pantallas estrechas.
    expect(salida).toMatch(/<div[^>]* data-variante="estrecha"><div[^>]*><svg viewBox="0 0 360 270" role="img"/);
    expect(soloAncha(salida)).not.toContain('data-variante="estrecha"');
    expect(salida).toContain("</svg></div>");
    // Sin interacción no hay capa, y nada de la capa es una región viva.
    expect(salida).not.toContain("capa-lectura");
    expect(salida).not.toContain("aria-live");
  });
});

describe("la variante panorámica (una gráfica sola en su sección)", () => {
  const wifi = (sola: boolean) => {
    capas.length = 0;
    const salida = renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Señal WiFi",
        unidad: "dBm",
        decimales: 0,
        minimoRango: 20,
        id: "wifi",
        serie: [
          { t: 0, v: -60 },
          { t: 3600, v: -64 },
        ],
        consigna: { tipo: "ninguna" },
        tono: "wifi",
        puntos: [],
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 3600,
        zona: "UTC",
        sola,
      }),
    );
    return { salida, capas: capas.slice() as unknown as { geometria: { ancho: number; x0: number; x1: number }; puntos: PuntoLectura[] }[] };
  };

  it("solo la lleva la que va sola: es otro dibujo entero en el HTML", () => {
    expect(wifi(false).salida).not.toContain("panoramica");
    const { salida } = wifi(true);
    expect(salida).toMatch(/<div[^>]* data-variante="panoramica"><div[^>]*><svg viewBox="0 0 1440 300" role="img"/);
    expect(soloAncha(salida)).toBe(soloAncha(wifi(false).salida));
  });

  it("lee los mismos puntos, colocados en su propia geometría", () => {
    const [ancha, , panoramica] = wifi(true).capas;
    expect(panoramica.geometria.ancho).toBe(1440);
    expect(panoramica.puntos.map(textoLectura)).toEqual(ancha.puntos.map(textoLectura));
    const fraccion = (c: typeof ancha) => c.puntos.map((p) => ((p.x - c.geometria.x0) / (c.geometria.x1 - c.geometria.x0)).toFixed(2));
    expect(fraccion(panoramica)).toEqual(fraccion(ancha));
  });
});

describe("lectura de las dos variantes (ancha y del móvil)", () => {
  type Capa = { geometria: { ancho: number; alto: number; x0: number; x1: number; y0: number; y1: number }; puntos: PuntoLectura[]; nombre: string; eje?: EjeLectura; distanciaMax?: number };
  /** Las capas de lectura que pinta un componente: la de la variante ancha y la del móvil. */
  const variantes = (el: ReturnType<typeof createElement>) => {
    capas.length = 0;
    const salida = renderToStaticMarkup(el);
    expect(salida).toContain('data-variante="estrecha"');
    expect(capas).toHaveLength(2);
    return capas.slice() as unknown as [Capa, Capa];
  };
  const DIA = 86_400;
  const casos: [string, ReturnType<typeof createElement>][] = [
    [
      "cosecha acumulada",
      createElement(CurvasCosecha, {
        curvas: [
          { id: 1, nombre: "A", especie: "Gírgola", en_curso: false, dias: 40, puntos: [{ dia: 0, g: 0 }, { dia: 18, g: 300 }, { dia: 30, g: 450 }] },
          { id: 2, nombre: "B", especie: "Shiitake", en_curso: true, dias: 25, puntos: [{ dia: 0, g: 0 }, { dia: 20, g: 120 }] },
        ],
      }),
    ],
    [
      "cosechas por semana",
      createElement(CosechasApiladas, {
        datos: {
          periodo: "semana",
          automatico: true,
          forzado: false,
          especies: ["Gírgola", "Shiitake"],
          cubos: Array.from({ length: 14 }, (_, i) => ({
            clave: `c${i}`,
            desde_s: i * 7 * DIA,
            etiqueta: `${i + 1} dic`,
            por_especie: [i * 10, i % 3 === 0 ? 50 : 0],
            total: i * 10 + (i % 3 === 0 ? 50 : 0),
          })),
        },
      }),
    ],
    [
      "nube de clima",
      createElement(NubeClima, {
        variable: "humedad",
        puntos: [10, 55, 90].map((c, i) => ({
          id: i + 1,
          nombre: `C${i}`,
          especie: "Gírgola",
          eficiencia_pct: 20 + i * 15,
          desde_s: 0,
          hasta_s: DIA,
          origen: "fase",
          en_consigna: { humedad: c, temperatura: null, co2: null },
          recortado: false,
        })) as unknown as Parameters<typeof NubeClima>[0]["puntos"],
      }),
    ],
    [
      "comparar cultivos",
      createElement(GraficaComparar, {
        variable: "humedad",
        titulo: "Humedad",
        unidad: "%",
        decimales: 1,
        minimoRango: 5,
        cultivos: [0, 1].map((k) => ({
          cultivo: { id: k + 1, nombre: `Cultivo ${k}` },
          duracion_dias: 30,
          medias: Array.from({ length: 30 }, (_, d) => ({ dia: d, humedad: 85 + k + (d % 5), temperatura: null, co2: null })),
        })) as unknown as Parameters<typeof GraficaComparar>[0]["cultivos"],
      }),
    ],
    [
      "barras por oleada",
      createElement(BarrasOleadas, {
        id: "o",
        oleadas: [
          { oleada: 1, cosechas: 2, gramos: 400, por_unidad: [], eficiencia_pct: null, primera: 0, ultima: DIA, dias_desde_anterior: null },
          { oleada: 2, cosechas: 1, gramos: 150, por_unidad: [], eficiencia_pct: null, primera: 9 * DIA, ultima: 9 * DIA, dias_desde_anterior: 9 },
        ],
      }),
    ],
  ];

  it.each(casos)("%s: el móvil lee los mismos puntos, cada uno en su dibujo, con el puntero y con el teclado", (_, el) => {
    const [ancha, estrecha] = variantes(el);
    // La del móvil: 360 de ancho y al menos 270 de alto.
    expect(estrecha.geometria.ancho).toBe(360);
    expect(estrecha.geometria.alto).toBeGreaterThanOrEqual(270);
    expect(estrecha.geometria.y1 - estrecha.geometria.y0).toBeGreaterThan(ancha.geometria.y1 - ancha.geometria.y0);
    // El teclado recorre la misma secuencia con el mismo nombre: los mismos títulos y valores.
    expect(estrecha.nombre).toBe(ancha.nombre);
    expect(estrecha.eje).toBe(ancha.eje);
    expect(estrecha.puntos.length).toBeGreaterThan(0);
    expect(estrecha.puntos.map(textoLectura)).toEqual(ancha.puntos.map(textoLectura));
    for (const { geometria: g, puntos, eje, distanciaMax } of [ancha, estrecha]) {
      for (const p of puntos) {
        // Cada punto cae dentro del área de su propio dibujo…
        expect(p.x).toBeGreaterThanOrEqual(g.x0);
        expect(p.x).toBeLessThanOrEqual(g.x1);
        for (const yy of [p.y, ...p.valores.map((v) => v.y)]) {
          if (yy === undefined) continue;
          expect(yy).toBeGreaterThanOrEqual(g.y0 - 0.1);
          expect(yy).toBeLessThanOrEqual(g.y1 + 0.1);
        }
        // …y el puntero encima de él lo lee.
        const elegido = lecturaMasCercana(puntos, p.x, p.y ?? g.y0, eje, distanciaMax);
        expect(elegido === null ? null : textoLectura(puntos[elegido])).toBe(textoLectura(p));
      }
    }
  });
});

describe("geometría común de las gráficas", () => {
  it("por defecto, 720 × 220 con los márgenes comunes; se puede cambiar uno solo", () => {
    const g = geometria();
    expect(g).toMatchObject({ ancho: 720, alto: 220, x0: 52, x1: 708, y0: 10, y1: 194, anchoArea: 656, altoArea: 184 });
    const h = geometria({ alto: 180, margenes: { arr: 14 } });
    expect(h).toMatchObject({ x0: MARGENES.izq, y0: 14, y1: 154, altoArea: 140 });
  });

  it("las escalas llevan el dominio al área: el tiempo a lo ancho y el valor de abajo arriba", () => {
    const g = geometria();
    const x = escalaX(g, 0, 100);
    const y = escalaVertical(g, 10, 20);
    expect(x(0)).toBe(52);
    expect(x(50)).toBe(380);
    expect(y(10)).toBe(194);
    expect(y(20)).toBe(10);
    // Con el dominio nulo, el inicio del rango en vez de dividir por cero.
    expect(escala([5, 5], [0, 10])(7)).toBe(0);
  });

  it("caminoLinea une los puntos con un decimal; cifraEje quita los decimales que sobran", () => {
    expect(caminoLinea([{ x: 1, y: 2 }, { x: 3.14159, y: 4 }])).toBe("M1.0,2.0L3.1,4.0");
    expect(caminoLinea([])).toBe("");
    expect(cifraEje(20)).toBe("20");
    expect(cifraEje(0.5)).toBe("0,5");
    expect(cifraEje(0.25)).toBe("0,25");
  });
});

describe("lecturaMasCercana", () => {
  const puntos = [
    { x: 10, y: 50, titulo: "a", valores: [] },
    { x: 20, y: 10, titulo: "b", valores: [] },
    { x: 40, y: 30, titulo: "c", valores: [] },
  ];

  it("en horizontal, el de x más cercana; a igual distancia, el primero", () => {
    expect(lecturaMasCercana(puntos, 12, 0)).toBe(0);
    expect(lecturaMasCercana(puntos, 15, 0)).toBe(0);
    expect(lecturaMasCercana(puntos, 33, 0)).toBe(2);
  });

  it("en vertical (barras horizontales) mira la y, y en el plano (la nube) las dos", () => {
    expect(lecturaMasCercana(puntos, 0, 12, "y")).toBe(1);
    expect(lecturaMasCercana(puntos, 38, 26, "xy")).toBe(2);
    expect(lecturaMasCercana(puntos, 22, 12, "xy")).toBe(1);
  });

  it("más lejos que la distancia máxima, o sin puntos, no hay lectura", () => {
    expect(lecturaMasCercana(puntos, 30, 0, "x", 5)).toBeNull();
    expect(lecturaMasCercana(puntos, 38, 0, "x", 5)).toBe(2);
    expect(lecturaMasCercana([], 0, 0)).toBeNull();
  });

  it("el texto de una lectura junta el título y los valores, que es lo que dice el lector de pantalla", () => {
    expect(textoLectura({ x: 0, titulo: "3 dic, 14:00", valores: [{ texto: "Aire 20,1 °C" }, { texto: "Sustrato 19,0 °C" }] })).toBe(
      "3 dic, 14:00: Aire 20,1 °C, Sustrato 19,0 °C",
    );
    expect(textoLectura({ x: 0, titulo: "Lunes", valores: [] })).toBe("Lunes");
  });

  it("haceTanto cuenta desde el final de la serie", () => {
    expect(haceTanto(30)).toBe("ahora");
    expect(haceTanto(25 * 60)).toBe("hace 25 min");
    expect(haceTanto(2 * 3_600 + 15 * 60)).toBe("hace 2 h 15 min");
    expect(haceTanto(20 * 3_600)).toBe("hace 20 h");
    expect(haceTanto(3 * 86_400)).toBe("hace 3 días");
  });
});

describe("todas las gráficas usan el marco común", () => {
  const COMPONENTES = new URL("../src/app/componentes/", import.meta.url);
  const GRAFICAS = [
    "grafica.tsx",
    "grafica-explorador.tsx",
    "grafica-distribucion.tsx",
    "actividad.tsx",
    "comparar-cultivos.tsx",
    "rendimiento-cultivo.tsx",
    "tablero-rendimiento.tsx",
    "minigrafica.tsx",
  ];

  it("cada archivo con gráficas pinta con MarcoGrafica y no declara su propio viewBox, márgenes ni camino de línea", () => {
    for (const archivo of GRAFICAS) {
      const fuente = readFileSync(new URL(archivo, COMPONENTES), "utf8");
      expect(fuente, archivo).toContain("<MarcoGrafica");
      expect(fuente, archivo).not.toMatch(/viewBox=\{`0 0 \$\{/);
      expect(fuente, archivo).not.toMatch(/const M = \{/);
      expect(fuente, archivo).not.toMatch(/const linea = \(ps/);
      // La tabla alternativa es la de `TablaGrafica`, no un desplegable copiado a mano.
      expect(fuente, archivo).not.toMatch(/<Plegable\b/);
    }
    // Las 12 gráficas: una en cada archivo salvo las barras (actividad), dos en comparar (líneas y barras por oleada) y cuatro en el tablero.
    const marcos = GRAFICAS.map((a) => readFileSync(new URL(a, COMPONENTES), "utf8").match(/<MarcoGrafica\b/g)?.length ?? 0);
    expect(marcos.reduce((a, b) => a + b, 0)).toBe(12);
  });

  it("la lectura del explorador es la común: ya no hay una segunda implementación", () => {
    expect(existsSync(new URL("lienzo-explorador.tsx", COMPONENTES))).toBe(false);
  });

  it("sin JavaScript no hay deslizador ni capa: la tabla y el resumen siguen ahí", () => {
    const salida = renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Humedad",
        unidad: "%",
        decimales: 1,
        minimoRango: 4,
        id: "hr",
        serie: [
          { t: 0, v: 90 },
          { t: 3600, v: 91 },
        ],
        consigna: { tipo: "ninguna" },
        tono: "hr",
        puntos: [],
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 3600,
        zona: "UTC",
      }),
    );
    expect(salida).not.toContain('role="slider"');
    expect(salida).toContain("<table");
    expect(salida).toContain('id="resumen-hr"');
  });
});

describe("cursor compartido entre gráficas apiladas", () => {
  it("lleva el instante de una gráfica a las demás del grupo, cada una en su eje", async () => {
    const { instanteDeX, leerCursor, publicarCursor, suscribirCursor, xDeInstante } = await import("@/app/componentes/cursor-compartido");
    const eje = { x0: 52, x1: 708, desde_s: 1_000, hasta_s: 1_000 + 86_400 };
    expect(instanteDeX(380, eje)).toBe(1_000 + 43_200);
    expect(xDeInstante(1_000 + 43_200, eje)).toBe(380);
    // Fuera del eje (otra gráfica con otro tramo), no se marca.
    expect(xDeInstante(500, eje)).toBeNull();

    let avisos = 0;
    const dejar = suscribirCursor("prueba", () => (avisos += 1));
    publicarCursor("prueba", { origen: "a", t: 5 });
    expect(leerCursor("prueba")).toEqual({ origen: "a", t: 5 });
    // El mismo instante otra vez no avisa; otro grupo, tampoco.
    publicarCursor("prueba", { origen: "a", t: 5 });
    publicarCursor("otro", { origen: "c", t: 9 });
    expect(avisos).toBe(1);
    // Solo quien lo puso lo quita: «b» soltando su lectura no borra la de «a».
    publicarCursor("prueba", null, "b");
    expect(leerCursor("prueba")).toEqual({ origen: "a", t: 5 });
    publicarCursor("prueba", null, "a");
    expect(leerCursor("prueba")).toBeNull();
    expect(avisos).toBe(2);
    dejar();
    publicarCursor("prueba", { origen: "a", t: 6 });
    expect(avisos).toBe(2);
  });
});
