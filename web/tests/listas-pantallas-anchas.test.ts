// Listas y tarjetas en pantallas anchas (web/README.md, «Estilos», «Dos anchos de página»): a
// partir del corte amplio, las páginas de datos reparten sus listas en columnas y las tablas
// miden lo que piden sus datos. Aquí se fija lo que no se ve en el HTML: que cada reparto tiene
// su regla en la hoja de su página, dentro del corte amplio, y que por debajo no cambia nada.

import { describe, expect, it } from "vitest";
import { leerHojas } from "./hojas";

const hojas = new Map(leerHojas().map((h) => [h.ruta, h.css.replace(/\/\*[\s\S]*?\*\//g, "")]));

/** Lo de dentro de los `@container contenido (<condición>)` de una hoja, junto. */
function dentroDe(ruta: string, condicion: string): string {
  const css = hojas.get(ruta) ?? "";
  const cabeza = `@container contenido (${condicion})`;
  let res = "";
  for (let i = css.indexOf(cabeza); i !== -1; i = css.indexOf(cabeza, i + 1)) {
    let nivel = 0;
    for (let j = css.indexOf("{", i); j < css.length; j++) {
      if (css[j] === "{") nivel++;
      if (css[j] === "}" && --nivel === 0) {
        res += css.slice(css.indexOf("{", i) + 1, j);
        break;
      }
    }
  }
  return res;
}

/** La hoja sin sus bloques `@container` ni `@media`: lo que vale en cualquier ancho. */
function fuera(ruta: string): string {
  let css = hojas.get(ruta) ?? "";
  for (;;) {
    const i = css.search(/@(container|media)\b/);
    if (i === -1) return css;
    let nivel = 0;
    let j = css.indexOf("{", i);
    for (; j < css.length; j++) {
      if (css[j] === "{") nivel++;
      if (css[j] === "}" && --nivel === 0) break;
    }
    css = css.slice(0, i) + css.slice(j + 1);
  }
}

describe("listas y tarjetas en pantallas anchas", () => {
  it("/recetas: las especies en rejilla desde el corte de la barra, y la abierta ocupa la fila", () => {
    const ancho = dentroDe("paginas/recetas.css", "width > 56rem");
    expect(ancho).toMatch(/\.rejilla-especies\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill/);
    expect(ancho).toMatch(/\.seccion-plegable\.especie-plegable\[open\]\s*\{[^}]*grid-column:\s*1 \/ -1/);
    // En estrecho, una columna: la lista de siempre.
    expect(fuera("paginas/recetas.css")).toMatch(/\.rejilla-especies\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
    expect(dentroDe("paginas/recetas.css", "width > 80rem")).toMatch(/\.especie-abierta\s*\{[^}]*grid-template-columns/);
  });

  it("/actividad: la hora delante de lo que pasó, y el resumen y los filtros en un lateral", () => {
    const linea = "componentes/linea-actividad.css";
    expect(fuera(linea)).toMatch(/\.entrada-actividad time\s*\{[^}]*order:\s*-1/);
    // «Lo último» del panel y el móvil la conservan al final de su fila.
    expect(fuera(linea)).toMatch(/\.lista-actividad\.compacta \.entrada-actividad time\s*\{[^}]*order:\s*0/);
    expect(dentroDe(linea, "width <= 40rem")).toMatch(/\.entrada-actividad time\s*\{[^}]*order:\s*0/);
    const ancho = dentroDe("paginas/actividad.css", "width >= 80rem");
    expect(ancho).toMatch(/\.reparto-actividad\s*\{[^}]*grid-template-columns:[^;}]*26rem/);
    // El resumen y los filtros se apilan por el hueco del lateral, pero el lateral no es el contenedor:
    // daría por estrecho el plegado de los filtros (`plegarEnEstrecho`) y en un monitor ancho se esconderían.
    expect(ancho).toMatch(/\.lateral-actividad > \.resumen-actividad,\s*\.filtros-actividad\s*\{[^}]*container:\s*contenido \/ inline-size/);
    expect(ancho).not.toMatch(/\.lateral-actividad\s*\{[^}]*container:/);
    expect(fuera("paginas/actividad.css")).not.toMatch(/container:/);
  });

  it("perfiles, panel y «Placa y composición» solo reparten en columnas desde el corte amplio", () => {
    expect(dentroDe("paginas/perfiles.css", "width >= 80rem")).toMatch(/\.reparto-perfiles\[data-pocos-propios\]:has\(> :nth-child\(2\)\)\s*\{[^}]*grid-template-columns/);
    expect(fuera("paginas/perfiles.css")).toMatch(/\.reparto-perfiles\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
    const inicio = dentroDe("paginas/inicio.css", "width >= 80rem");
    expect(inicio).toMatch(/\.grupos-que-toca\s*\{[^}]*columns:\s*2 /);
    // El resumen del día pone sus dos grupos uno al lado del otro bastante antes, desde el corte de la barra.
    expect(dentroDe("paginas/inicio.css", "width >= 56rem")).toMatch(/\.resumen-dia:has\(> :nth-child\(2\)\)\s*\{[^}]*grid-template-columns:\s*repeat\(2,/);
    expect(fuera("paginas/inicio.css")).not.toMatch(/(?<![-\w])columns:/);
    expect(dentroDe("paginas/placas.css", "width >= 80rem")).toMatch(/\.salidas-placa:has\(> \.esquema-caja\)\s*\{[^}]*display:\s*flex/);
    expect(fuera("paginas/placas.css")).toMatch(/\.salidas-placa,\s*\.salidas-placa-tabla\s*\{[^}]*display:\s*contents/);
    expect(fuera("componentes/composicion.css")).toMatch(/\.avisos-composicion\s*\{[^}]*display:\s*contents/);
  });

  it("las tablas miden lo que piden sus datos desde el corte amplio, y hasta ahí llenan su hueco", () => {
    expect(dentroDe("componentes/tablas.css", "width >= 80rem")).toMatch(/\.tabla-datos,\s*\.tabla-caja\s*\{[^}]*width:\s*fit-content[^}]*max-width:\s*100%/);
    expect(dentroDe("paginas/placas.css", "width >= 80rem")).toMatch(/\.tabla-placa table\s*\{[^}]*min-width:\s*0/);
    expect(fuera("componentes/tablas.css")).toMatch(/\.tabla-caja table\s*\{[^}]*width:\s*100%/);
    expect(fuera("paginas/placas.css")).toMatch(/\.tabla-placa table\s*\{[^}]*min-width:\s*100%/);
  });
});
