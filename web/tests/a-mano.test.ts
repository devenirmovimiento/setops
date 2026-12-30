// Lo que tiene su componente no se escribe a mano: una tabla de datos es `Tabla` o
// `TablaDatos` (tabla.tsx, el `Table` de @bardioc/ui), una tecla es `Tecla` (tecla.tsx, su
// `Kbd`), una lista de datos es `ListaDatos` (lista-datos.tsx, su `DescriptionList`), un
// estado vacío es `EstadoVacio` (compartidos.tsx, el `Empty` de shadcn) y una casilla con su
// etiqueta es `CampoCasilla` (campo.tsx, que enlaza etiqueta, ayuda y error) y una barra de avance
// es `BarraProgreso` (barra-progreso.tsx: `<progress>` sale con los colores del navegador). Como la guarda de
// `<button>` (tests/primitivas-boton-campo.test.ts), se lee el JSX de cada `.tsx` de `src/`.
//
// Las excepciones van en una lista blanca, archivo a archivo y con su porqué. Un archivo de la
// lista que deja de escribirlo a mano sale de ella (la última prueba lo comprueba): la lista
// no envejece.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

type Pieza = "table" | "kbd" | "dl" | "vacio" | "casilla" | "progress";

/** El componente de cada pieza: el único archivo que la escribe. */
const COMPONENTE: Record<Pieza, string> = {
  table: "app/componentes/tabla.tsx",
  kbd: "app/componentes/tecla.tsx",
  dl: "app/componentes/lista-datos.tsx",
  vacio: "app/componentes/compartidos.tsx",
  casilla: "app/componentes/campo.tsx",
  progress: "app/componentes/barra-progreso.tsx",
};

/** Las clases de un estado vacío: solo las pone `EstadoVacio`. */
const CLASES_VACIO = new Set(["vacio", "vacio-completo"]);

/** La clase de una casilla con su etiqueta al lado: solo la ponen `CampoCasilla` y `Opcion`. */
const CLASE_CASILLA = "casilla";

/**
 * Las excepciones justificadas. `Tabla` es para listas de filas (ordenar, paginar, una fila por
 * cosa); estas tablas son otra cosa: una rejilla fija de pocas celdas, la tabla que acompaña a
 * una gráfica (su versión en texto), un formulario en filas o una hoja para imprimir.
 */
const LISTA_BLANCA: Record<Pieza, Record<string, string>> = {
  table: {
    "mdx-components.tsx": "las tablas del Markdown de la guía de construcción: las escribe el MDX, no la web",
    "app/componentes/atajos-teclado.tsx": "la chuleta de atajos: dos columnas fijas (tecla y qué hace)",
    "app/componentes/clima-cultivo.tsx": "la versión en texto de la gráfica de clima del cultivo",
    "app/componentes/comparar-cultivos.tsx": "una rejilla de comparación: cultivos en columnas, no filas",
    "app/componentes/estres-cultivo.tsx": "las horas fuera de rango de un cultivo: una rejilla fija, un renglón por medida y límite, y se imprime en su informe",
    "app/componentes/formularios-inventario.tsx": "un formulario en filas (la compra sugerida, con un campo por fila)",
    "app/componentes/linea-de-vida.tsx": "la versión en texto de la línea de vida (un renglón por día)",
    "app/componentes/mapa-calor.tsx": "el mapa de calor es una rejilla de celdas coloreadas, y su versión en texto",
    "app/componentes/primitivas-grafica.tsx": "la tabla de datos que acompaña a cada gráfica (su versión en texto)",
    "app/componentes/rendimiento-cultivo.tsx": "las oleadas de un cultivo: una rejilla fija con totales",
    "app/cultivos/[id]/informe/page.tsx": "el informe del cultivo, una hoja para imprimir",
    "app/cultivos/[id]/receta/page.tsx": "consignas y clima medido de una fase al crear una receta: una rejilla fija de tres filas",
    "app/graficas/patrones.tsx": "la versión en texto de la gráfica de patrones",
    "app/placas/correccion.tsx": "la comparación de lecturas de la corrección: dos columnas fijas",
    "app/placas/esquema.tsx": "la versión en texto del esquema de la placa (sus conexiones)",
    "app/placas/piezas.tsx": "pines, sensores y salidas de una placa: rejillas fijas de la ficha",
    "app/placas/salud.tsx": "la salud de la placa: rejillas fijas de pocas filas",
    "app/recetas/ficha-especie.tsx": "la ficha de una especie: consignas por fase, una rejilla fija",
    "app/referencia/cableado/armado.tsx": "la hoja de armado de una estación, que se imprime",
    "app/referencia/componentes/piezas/clima-cultivo.tsx": "el ejemplo del catálogo de la tabla de clima",
    "app/referencia/componentes/piezas/tabla.tsx": "el catálogo enseña la tabla sin clase, la base de todas",
    "app/referencia/construir/piezas.tsx": "materiales, pines y conexiones de la guía de construcción, que se imprime",
    "app/reglas/piezas.tsx": "los disparos de una regla: una rejilla fija de pocas filas",
  },
  kbd: {},
  dl: {
    "app/componentes/medida.tsx": "`GrupoMedidas`: las teselas de medida, una rejilla con su propio dibujo",
    "app/pared/page.tsx": "las tres medidas de una tesela del mosaico de la pared, con la letra de la pared",
    "app/recetas/ficha-especie.tsx": "la ficha de una especie, con términos largos que llevan su ayuda",
    "app/referencia/ayuda/page.tsx": "el glosario: términos con párrafos de definición, no datos",
    "app/referencia/componentes/piezas/fundamentos.tsx": "el catálogo de los fundamentos (muestras de color y letra)",
    "app/rendimiento/page.tsx": "los indicadores de rendimiento: teselas grandes con su cifra",
  },
  vacio: {},
  casilla: {},
  progress: {},
};

/** Las piezas que una fuente TSX escribe a mano, con su línea. */
export function piezasAMano(fuente: string, archivo = "x.tsx"): { pieza: Pieza; linea: number }[] {
  const sf = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const usos: { pieza: Pieza; linea: number }[] = [];
  const linea = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const textos = (n: ts.Node, fuera: string[] = []): string[] => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) fuera.push(n.text);
    else if (ts.isTemplateExpression(n)) {
      fuera.push(n.head.text);
      for (const s of n.templateSpans) fuera.push(s.literal.text);
    }
    ts.forEachChild(n, (c) => void textos(c, fuera));
    return fuera;
  };
  const visitar = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const etiqueta = n.tagName.getText(sf);
      if (etiqueta === "table" || etiqueta === "kbd" || etiqueta === "dl" || etiqueta === "progress") usos.push({ pieza: etiqueta, linea: linea(n) });
      for (const a of n.attributes.properties) {
        if (!ts.isJsxAttribute(a) || !/^class(Name)?$/.test(a.name.getText(sf)) || !a.initializer) continue;
        const palabras = textos(a.initializer).flatMap((t) => t.split(/\s+/));
        if (palabras.some((p) => CLASES_VACIO.has(p))) usos.push({ pieza: "vacio", linea: linea(n) });
        if (palabras.includes(CLASE_CASILLA)) usos.push({ pieza: "casilla", linea: linea(n) });
      }
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return usos;
}

function fuentes(): string[] {
  return (readdirSync(SRC, { recursive: true, encoding: "utf8" }) as string[])
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => f.endsWith(".tsx"))
    .sort();
}

/** Cómo se nombra en el fallo lo que no es una etiqueta HTML. */
const NOMBRE_PIEZA: Partial<Record<Pieza, string>> = { vacio: "estado vacío", casilla: "casilla a mano (usa CampoCasilla)" };

const usosPorArchivo = () =>
  fuentes().map((f) => ({ archivo: f, usos: piezasAMano(readFileSync(path.join(SRC, f), "utf8"), f) }));

describe("tablas, teclas, listas de datos, estados vacíos, casillas y barras de avance, con su componente", () => {
  it("ningún .tsx las escribe a mano fuera de su componente y de la lista blanca", () => {
    const archivos = usosPorArchivo();
    expect(archivos.length).toBeGreaterThan(100);
    const fuera = archivos.flatMap(({ archivo, usos }) =>
      usos
        .filter(({ pieza }) => archivo !== COMPONENTE[pieza] && !(archivo in LISTA_BLANCA[pieza]))
        .map(({ pieza, linea }) => `${archivo}, línea ${linea}: ${NOMBRE_PIEZA[pieza] ?? `<${pieza}>`}`),
    );
    expect(fuera).toEqual([]);
  });

  it("cada archivo de la lista blanca sigue escribiéndolo a mano (si no, sale de la lista)", () => {
    const usos = new Map(usosPorArchivo().map(({ archivo, usos }) => [archivo, new Set(usos.map((u) => u.pieza))]));
    const sobran = (Object.keys(LISTA_BLANCA) as Pieza[]).flatMap((pieza) =>
      Object.keys(LISTA_BLANCA[pieza])
        .filter((archivo) => !usos.get(archivo)?.has(pieza))
        .map((archivo) => `${pieza}: ${archivo}`),
    );
    expect(sobran).toEqual([]);
  });

  it("cada componente escribe su pieza", () => {
    for (const [pieza, archivo] of Object.entries(COMPONENTE) as [Pieza, string][]) {
      // BarraProgreso pinta el `role="progressbar"`, no un `<progress>`. Tabla, Tecla y ListaDatos pintan la pieza con el componente de Bardioc: basta con que lo
      // nombren. CampoCasilla pone la clase con `clases`, como los demás campos.
      const fuente = readFileSync(path.join(SRC, archivo), "utf8");
      const marca = {
        table: "<TablaShadcn",
        kbd: "<TeclaBardioc",
        dl: "<ListaDescripcionBardioc",
        vacio: "<VacioShadcn",
        casilla: 'clases("casilla"',
        progress: 'role="progressbar"',
      }[pieza];
      expect(fuente, archivo).toContain(marca);
    }
  });

  it("detecta cada forma de escribirlas a mano y deja pasar lo demás", () => {
    const cl = "class" + "Name";
    expect(piezasAMano(`<progress max={100} value={4} />`)).toEqual([{ pieza: "progress", linea: 1 }]);
    expect(piezasAMano(`<table><tbody /></table>`)).toEqual([{ pieza: "table", linea: 1 }]);
    expect(piezasAMano(`<kbd>G</kbd>`)).toEqual([{ pieza: "kbd", linea: 1 }]);
    expect(piezasAMano(`<dl ${cl}="datos-cultivo" />`)).toEqual([{ pieza: "dl", linea: 1 }]);
    expect(piezasAMano(`<p ${cl}="vacio">Nada todavía.</p>`)).toEqual([{ pieza: "vacio", linea: 1 }]);
    expect(piezasAMano(`<div ${cl}={\`vacio-completo \${x}\`} />`)).toEqual([{ pieza: "vacio", linea: 1 }]);
    expect(piezasAMano(`<div ${cl}="casilla"><input type="checkbox" /></div>`)).toEqual([{ pieza: "casilla", linea: 1 }]);
    expect(piezasAMano(`<label ${cl}="casilla aviso-negativo"><input type="checkbox" /> Sí</label>`)).toEqual([
      { pieza: "casilla", linea: 1 },
    ]);
    expect(piezasAMano(`<div ${cl}={\`casilla\${x ? " cambiado" : ""}\`} />`)).toEqual([{ pieza: "casilla", linea: 1 }]);

    expect(piezasAMano(`<Tabla filas={[]} columnas={[]} />`)).toEqual([]);
    expect(piezasAMano(`<Tecla>G</Tecla>`)).toEqual([]);
    expect(piezasAMano(`<BarraProgreso porcentaje={4} etiqueta="Avance" />`)).toEqual([]);
    expect(piezasAMano(`<ListaDatos><Dato termino="Especie">Ostra</Dato></ListaDatos>`)).toEqual([]);
    expect(piezasAMano(`<div ${cl}="pared-vacia" data-vacio="si" />`)).toEqual([]);
    expect(piezasAMano(`<CampoCasilla etiqueta="Activa"><input type="checkbox" /></CampoCasilla>`)).toEqual([]);
    expect(piezasAMano(`<label ${cl}="casilla-comparar"><input type="checkbox" /></label>`)).toEqual([]);
    expect(piezasAMano(`<p>Una <code>&lt;table&gt;</code> no se escribe a mano.</p>`)).toEqual([]);
  });
});
