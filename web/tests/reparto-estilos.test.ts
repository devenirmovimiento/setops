// Cómo se reparten los estilos entre las hojas (web/README.md, «Estilos»).
//
// Una clase, una hoja: todo lo que pinta una clase está en la hoja de su componente o de su
// página, también lo que cambia en un hueco estrecho o al imprimir. Si otra pieza necesita
// retocarla, el retoque va en esa misma hoja, no en la de la pieza que la contiene: tocar
// `.meta` o `.grafica` es abrir un solo archivo. Se mira el sujeto de cada selector (el último
// compuesto: en `.tarjeta .meta`, `.meta`):
// - una clase que es el único sujeto de alguna regla (`.meta`, `.tarjeta .meta`, `.meta:hover`)
//   tiene esas reglas en una sola hoja, la suya;
// - un sujeto con varias clases (`.boton.marcar-tarea`, `.grafica.hr`) va en la hoja de alguna
//   de ellas. Las clases dentro de `:not()`, `:has()`, `:is()` y `:where()` no cuentan.
//
// Cortes con nombre: las anchuras de @media y @container son las de variables.css («Cortes de
// anchura»), y lo que se adapta a su hueco pregunta al contenedor `contenido`.

import { describe, expect, it } from "vitest";
import { leerHojas } from "./hojas";

/**
 * Las clases que sí tienen reglas en otra hoja además de la suya, cada una con esa hoja y su
 * porqué.
 */
const CAJA_DE_PAPEL =
  "comparte la caja de papel (fondo, borde y radio), que se declara una sola vez en componentes/tarjetas.css para todos los marcos que no son una tarjeta";
const EXCEPCIONES: { clase: string; hoja: string; porque: string }[] = [
  ...["grafica", "tabla-caja", "eventos", "lv-desplazable", "galeria-foto", "barras-oleadas", "nodo-flujo", "opcion-asistente"].map(
    (clase) => ({ clase, hoja: "componentes/tarjetas.css", porque: CAJA_DE_PAPEL }),
  ),
  ...["contador-alertas", "paso-inactivo"].map((clase) => ({
    clase,
    hoja: "componentes/botones.css",
    porque:
      "comparte la zona táctil de lo que se toca y no es un botón (44 px de alto en pantallas estrechas), que es una sola regla en componentes/botones.css",
  })),
  {
    clase: "rejilla",
    hoja: "componentes/graficas.css",
    porque: "homónimas: en utilidades.css es la rejilla de maquetación; en una gráfica, las líneas de fondo del SVG",
  },
  {
    clase: "resumen-actividad",
    hoja: "paginas/actividad.css",
    porque: "homónimas: en tablas.css es la lista bajo una fila de tabla; en /actividad, la tarjeta del resumen del día",
  },
];

type Selector = { hoja: string; selector: string; sujeto: string[] };

/** Los selectores de una hoja (también los de dentro de @media, @container y @supports). */
function selectoresDe(ruta: string, css: string): Selector[] {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const res: Selector[] = [];
  const pila: string[] = [];
  let inicio = 0;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (c === "{") {
      pila.push(limpio.slice(inicio, i).trim().replace(/\s+/g, " "));
      inicio = i + 1;
    } else if (c === "}") {
      const cabeza = pila.pop() ?? "";
      const dentroDeKeyframes = pila.some((p) => p.startsWith("@keyframes"));
      if (!cabeza.startsWith("@") && !dentroDeKeyframes) {
        for (const selector of partirLista(cabeza)) res.push({ hoja: ruta, selector, sujeto: clasesDelSujeto(selector) });
      }
      inicio = i + 1;
    } else if (c === ";" && limpio.slice(inicio, i).trim().startsWith("@")) inicio = i + 1;
  }
  return res;
}

/** Parte una lista de selectores por las comas que no van entre paréntesis. */
function partirLista(lista: string): string[] {
  const res: string[] = [];
  let nivel = 0;
  let actual = "";
  for (const c of lista) {
    if (c === "(" || c === "[") nivel++;
    if (c === ")" || c === "]") nivel--;
    if (c === "," && nivel === 0) {
      res.push(actual.trim());
      actual = "";
    } else actual += c;
  }
  if (actual.trim()) res.push(actual.trim());
  return res;
}

/** Las clases del último compuesto de un selector, sin las de dentro de paréntesis o corchetes. */
function clasesDelSujeto(selector: string): string[] {
  let nivel = 0;
  let plano = "";
  for (const c of selector) {
    if (c === "(" || c === "[") nivel++;
    if (nivel === 0) plano += c;
    if (c === ")" || c === "]") nivel--;
  }
  const compuestos = plano.split(/\s*[\s>+~]\s*/).filter(Boolean);
  const ultimo = compuestos[compuestos.length - 1] ?? "";
  return [...new Set([...ultimo.matchAll(/\.([\w-]+)/g)].map((m) => m[1]))];
}

const selectores = leerHojas().flatMap((h) => selectoresDe(h.ruta, h.css));

/**
 * La hoja de cada clase: donde es el único sujeto de alguna regla o, si nunca lo es, donde va
 * en un sujeto compuesto (`.marcar-tarea` en `.boton.marcar-tarea`).
 */
function hojasDeCadaClase(lista: Selector[]): Map<string, Set<string>> {
  const res = new Map<string, Set<string>>();
  const anotar = (clase: string, hoja: string) => res.set(clase, (res.get(clase) ?? new Set<string>()).add(hoja));
  for (const s of lista) if (s.sujeto.length === 1) anotar(s.sujeto[0], s.hoja);
  const solas = new Set(res.keys());
  for (const s of lista) for (const c of s.sujeto) if (s.sujeto.length > 1 && !solas.has(c)) anotar(c, s.hoja);
  return res;
}

/** Lo que incumple la regla: clases en varias hojas y sujetos compuestos fuera de la hoja de sus clases. */
function incumplimientos(lista: Selector[]): string[] {
  const hojas = hojasDeCadaClase(lista);
  const solas = new Set(lista.filter((s) => s.sujeto.length === 1).map((s) => s.sujeto[0]));
  const fallos: string[] = [];
  for (const clase of solas) {
    const donde = [...hojas.get(clase)!].filter((h) => !EXCEPCIONES.some((e) => e.clase === clase && e.hoja === h));
    if (donde.length > 1) fallos.push(`.${clase} en ${donde.sort().join(", ")}`);
  }
  for (const s of lista) {
    if (s.sujeto.length < 2) continue;
    if (!s.sujeto.some((c) => hojas.get(c)!.has(s.hoja)))
      fallos.push(`${s.selector} en ${s.hoja}, fuera de la hoja de ${s.sujeto.map((c) => `.${c}`).join(" o ")}`);
  }
  return fallos;
}

/** Los cortes de anchura con nombre (variables.css, «Cortes de anchura»). */
const CORTES: Record<string, string> = { estrecho: "30rem", movil: "40rem", barra: "56rem" };

/** Las condiciones de anchura de cada @media y @container: `width <= 40rem`, `min-width: 56rem`… */
function condicionesDeAnchura(css: string): { regla: string; anchura: string; contenedor: string | null }[] {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const res: { regla: string; anchura: string; contenedor: string | null }[] = [];
  for (const m of limpio.matchAll(/@(media|container)\s+([^{]+)\{/g)) {
    const regla = `@${m[1]} ${m[2].trim()}`;
    const contenedor = m[1] === "container" ? (/^([\w-]+)\s*\(/.exec(m[2].trim())?.[1] ?? "") : null;
    for (const a of m[2].matchAll(/(?:width|height)\s*(?:[<>]=?|:)\s*([\d.]+\w+)/g)) res.push({ regla, anchura: a[1], contenedor });
  }
  return res;
}

describe("cortes con nombre", () => {
  const condiciones = leerHojas().flatMap((h) => condicionesDeAnchura(h.css).map((c) => ({ ...c, hoja: h.ruta })));

  it("cada @media y cada @container de anchura usa uno de los cortes con nombre", () => {
    expect(condiciones.length).toBeGreaterThan(20);
    const otras = condiciones.filter((c) => !Object.values(CORTES).includes(c.anchura)).map((c) => `${c.hoja}: ${c.regla}`);
    expect(otras).toEqual([]);
  });

  it("los @container preguntan al contenedor `contenido`, el de `main` y el del panel derecho", () => {
    const otros = condiciones.filter((c) => c.contenedor !== null && c.contenedor !== "contenido").map((c) => `${c.hoja}: ${c.regla}`);
    expect(otros).toEqual([]);
    const declaran = leerHojas()
      .filter((h) => /container:\s*contenido\s*\/\s*inline-size/.test(h.css))
      .map((h) => h.ruta)
      .sort();
    expect(declaran).toEqual(["estructura/pagina.css", "estructura/panel-derecho.css"]);
  });

  it("los cortes de variables.css son los del test", () => {
    const variables = leerHojas().find((h) => h.ruta === "variables.css")!.css;
    for (const [nombre, valor] of Object.entries(CORTES)) expect(variables).toMatch(new RegExp(`- ${nombre === "movil" ? "móvil" : nombre}, ${valor}:`));
  });

  it("el lector encuentra las anchuras de las dos formas de escribirlas", () => {
    expect(condicionesDeAnchura("@media (width <= 40rem) {} @container contenido (width > 30rem) {} @media (min-width: 56rem) and (hover: none) {}")).toEqual([
      { regla: "@media (width <= 40rem)", anchura: "40rem", contenedor: null },
      { regla: "@container contenido (width > 30rem)", anchura: "30rem", contenedor: "contenido" },
      { regla: "@media (min-width: 56rem) and (hover: none)", anchura: "56rem", contenedor: null },
    ]);
  });
});

describe("una clase, una hoja", () => {
  it("cada clase tiene sus reglas en una sola hoja, salvo las excepciones justificadas", () => {
    expect(selectores.length).toBeGreaterThan(1000);
    expect(incumplimientos(selectores)).toEqual([]);
  });

  it("cada excepción sigue haciendo falta y dice por qué", () => {
    const hojas = hojasDeCadaClase(selectores);
    for (const e of EXCEPCIONES) {
      expect(e.porque.length, e.clase).toBeGreaterThan(30);
      expect(hojas.get(e.clase)?.has(e.hoja), `.${e.clase} en ${e.hoja}`).toBe(true);
      expect(hojas.get(e.clase)!.size, `.${e.clase}`).toBeGreaterThan(1);
    }
  });

  it("el lector encuentra el sujeto de cada selector", () => {
    expect(clasesDelSujeto(".tarjeta .meta")).toEqual(["meta"]);
    expect(clasesDelSujeto(".boton.marcar-tarea:hover")).toEqual(["boton", "marcar-tarea"]);
    expect(clasesDelSujeto(".boton:where(.pequeno)")).toEqual(["boton"]);
    expect(clasesDelSujeto('.tabla-fichas tbody td[data-titulo="a.b"]::before')).toEqual([]);
    expect(clasesDelSujeto(".lista > li + .x:not(.y .z)")).toEqual(["x"]);
    const css = "@media (width <= 1px) { .a .b, .c { color: red } } @keyframes k { from { opacity: 0 } }";
    expect(selectoresDe("x.css", css).map((s) => s.selector)).toEqual([".a .b", ".c"]);
  });

  it("detecta una clase en dos hojas y un compuesto fuera de su hoja", () => {
    const lista = [
      ...selectoresDe("a.css", ".meta { color: red } .boton { color: red }"),
      ...selectoresDe("b.css", ".tarjeta .meta { color: red } .boton.grande { color: red } .x.y { color: red }"),
      ...selectoresDe("c.css", ".grande { color: red }"),
    ];
    expect(incumplimientos(lista)).toEqual([".meta en a.css, b.css", ".boton.grande en b.css, fuera de la hoja de .boton o .grande"]);
  });
});
