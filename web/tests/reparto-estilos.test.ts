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
  ...["grafica", "tabla-caja", "eventos", "lv-desplazable", "galeria-foto", "barras-oleadas", "nodo-flujo", "tarjeta-tablero", "opcion-asistente"].map(
    (clase) => ({ clase, hoja: "componentes/tarjetas.css", porque: CAJA_DE_PAPEL }),
  ),
  ...["contador-alertas"].map((clase) => ({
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
const CORTES: Record<string, string> = { salida: "26rem", estrecho: "30rem", movil: "40rem", barra: "56rem", amplio: "80rem", tope: "160rem" };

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

  it("los @container preguntan al contenedor `contenido`, el de `main`, el del panel derecho, el lateral del panel de inicio, el de /actividad, la gráfica sola y el ejemplo de móvil del catálogo; solo la lista de salidas pregunta, además, a sí misma", () => {
    // `salidas` es la propia lista (`.actuadores`): si cada salida cabe en una línea lo decide su
    // hueco (una tarjeta estrecha de una página ancha), no el de `main`.
    const deLaLista = (c: { contenedor: string | null; anchura: string; hoja: string }) =>
      c.contenedor === "salidas" && c.anchura === CORTES.salida && c.hoja === "componentes/actuadores.css";
    const otros = condiciones.filter((c) => c.contenedor !== null && c.contenedor !== "contenido" && !deLaLista(c)).map((c) => `${c.hoja}: ${c.regla}`);
    expect(otros).toEqual([]);
    const declaran = leerHojas()
      .filter((h) => /container:\s*contenido\s*\/\s*inline-size/.test(h.css))
      .map((h) => h.ruta)
      .sort();
    // La gráfica que va sola lo es de sí misma: su dibujo panorámico depende de lo que mide ella.
    // El catálogo declara uno en `.ejemplo-movil`: un hueco de móvil donde se ve lo que solo
    // pasa en estrecho (el dibujo de la caja y la lista de salidas de «Ahora»).
    expect(declaran).toEqual(["componentes/graficas.css", "estructura/pagina.css", "estructura/panel-derecho.css", "paginas/actividad.css", "paginas/catalogo.css", "paginas/inicio.css"]);
  });

  it("el corte de la salida solo se pregunta a la lista de salidas, y es el mínimo de sus columnas", () => {
    const fuera = condiciones.filter((c) => c.anchura === CORTES.salida && c.contenedor !== "salidas").map((c) => `${c.hoja}: ${c.regla}`);
    expect(fuera).toEqual([]);
    const hoja = leerHojas().find((h) => h.ruta === "componentes/actuadores.css")!.css;
    expect(hoja).toContain(`repeat(auto-fill, minmax(min(100%, ${CORTES.salida}), 1fr))`);
  });

  it("el corte amplio solo se pregunta al contenedor: es el de una página de datos que usa el lateral", () => {
    const enVentana = condiciones.filter((c) => c.anchura === CORTES.amplio && c.contenedor === null).map((c) => `${c.hoja}: ${c.regla}`);
    expect(enVentana).toEqual([]);
  });

  it("el corte del tope solo se pregunta a la ventana y solo en la estructura: es donde la página reparte lo que sobra", () => {
    const fuera = condiciones
      .filter((c) => c.anchura === CORTES.tope && (c.contenedor !== null || !c.hoja.startsWith("estructura/")))
      .map((c) => `${c.hoja}: ${c.regla}`);
    expect(fuera).toEqual([]);
    const variables = leerHojas().find((h) => h.ruta === "variables.css")!.css;
    expect(variables).toMatch(new RegExp(`--ancho-datos:\\s*${CORTES.tope};`));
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

/**
 * Los `max-width` con medida propia que hay en las hojas de página y de estructura: son de una
 * pieza dentro de la página, no de la página, cada uno con su porqué.
 */
const TOPES_DE_PIEZA: { hoja: string; selector: string; porque: string }[] = [
  { hoja: "paginas/entrar.css", selector: ".formulario-entrar", porque: "un solo campo de contraseña y su botón, no el ancho de la página" },
  { hoja: "paginas/rendimiento.css", selector: ".barras-rendimiento .grafica svg, .nubes-clima .grafica svg", porque: "las gráficas pequeñas de rendimiento, que escalarían con su tarjeta" },
  { hoja: "paginas/vistas.css", selector: ".formulario-vista", porque: "el formulario corto de una vista (nombre y poco más) dentro de su página" },
];

/** Los `max-width` de una hoja, con el selector de la regla en la que van. */
function topesDe(css: string): { selector: string; valor: string }[] {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...limpio.matchAll(/([^{};]+)\{[^{}]*?max-width:\s*([^;]+);/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, " "), valor: m[2].trim() }));
}

describe("dos anchos de página", () => {
  it("la columna de `main` es la de uno de los dos anchos con nombre", () => {
    const pagina = leerHojas().find((h) => h.ruta === "estructura/pagina.css")!.css;
    expect(pagina).toMatch(/--ancho-pagina:\s*var\(--ancho-datos\)/);
    expect(pagina).toMatch(/grid-template-columns:\s*minmax\(0, var\(--ancho-pagina\)\)/);
    expect(pagina).toMatch(/main:has\(\[data-ancho-pagina="lectura"\]\)\s*\{\s*--ancho-pagina:\s*var\(--ancho-lectura\)/);
  });

  it("ninguna hoja de página ni de estructura pone su propio ancho de página", () => {
    const sueltos = leerHojas()
      .filter((h) => h.ruta.startsWith("paginas/") || h.ruta.startsWith("estructura/"))
      .flatMap((h) => topesDe(h.css).map((t) => ({ ...t, hoja: h.ruta })))
      .filter((t) => !/^(none|100%|100vw|var\(--ancho-[\w-]+\))$/.test(t.valor))
      .filter((t) => !TOPES_DE_PIEZA.some((e) => e.hoja === t.hoja && e.selector === t.selector))
      .map((t) => `${t.hoja}: ${t.selector} { max-width: ${t.valor} }`);
    expect(sueltos).toEqual([]);
  });

  it("cada tope de pieza sigue existiendo y dice por qué", () => {
    for (const e of TOPES_DE_PIEZA) {
      expect(e.porque.length, e.selector).toBeGreaterThan(30);
      const hoja = leerHojas().find((h) => h.ruta === e.hoja)!;
      expect(topesDe(hoja.css).map((t) => t.selector), e.hoja).toContain(e.selector);
    }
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
