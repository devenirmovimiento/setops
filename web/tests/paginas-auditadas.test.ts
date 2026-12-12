// Ninguna página se queda fuera de la auditoría de accesibilidad (tests/e2e/accesibilidad.e2e.ts)
// ni de la medida a 390 px (tests/e2e/movil.e2e.ts) sin decirlo: cada `page.tsx` de src/app está
// en las dos listas de tests/e2e/paginas.ts o en la exclusión de esa lista, con su motivo. Igual
// que `SIN_SESION` en acciones-protegidas.test.ts: una página nueva hace fallar `npm test` hasta
// que se añade (o se excluye explicando por qué).

import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXCLUIDAS_ACCESIBILIDAD,
  EXCLUIDAS_MOVIL,
  PANTALLAS_SIN_SESION,
  SIN_TOPE_DE_ALTO,
  paginaDe,
  pantallasAccesibilidad,
  paginasMovil,
  type IdsPaginas,
} from "./e2e/paginas";

const APP = path.join(__dirname, "..", "src", "app");

/** Las rutas de las páginas bajo `carpeta`, como `/cultivos/[id]/diario`. */
export function rutasDePaginas(carpeta: string, base = ""): string[] {
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = path.join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) {
      // Carpetas privadas (`_x`) no son rutas; los grupos (`(x)`) no añaden segmento.
      if (nombre.startsWith("_")) return [];
      return rutasDePaginas(ruta, /^\(.*\)$/.test(nombre) ? base : `${base}/${nombre}`);
    }
    return /^page\.(tsx|ts|jsx|js|mdx)$/.test(nombre) ? [base || "/"] : [];
  });
}

const IDS: IdsPaginas = { estacion: 7, cultivo: 8, insumo: 9, regla: 10 };
const PAGINAS = rutasDePaginas(APP);

const LISTAS = [
  { nombre: "accesibilidad", direcciones: [...pantallasAccesibilidad(IDS), ...PANTALLAS_SIN_SESION], excluidas: EXCLUIDAS_ACCESIBILIDAD },
  { nombre: "móvil", direcciones: paginasMovil(IDS), excluidas: EXCLUIDAS_MOVIL },
];

describe("las rutas de las páginas", () => {
  it("encuentra las páginas de src/app, con sus segmentos dinámicos", () => {
    expect(PAGINAS).toContain("/");
    expect(PAGINAS).toContain("/cultivos/[id]/diario");
    expect(PAGINAS).toContain("/referencia/componentes/[seccion]");
  });

  it("una dirección va a la página más concreta", () => {
    const paginas = ["/cultivos/[id]", "/cultivos/nuevo", "/"];
    expect(paginaDe("/cultivos/nuevo", paginas)).toBe("/cultivos/nuevo");
    expect(paginaDe("/cultivos/12?panel=anotar", paginas)).toBe("/cultivos/[id]");
    expect(paginaDe("/?x=1", paginas)).toBe("/");
    expect(paginaDe("/cultivos/12/diario", paginas)).toBeNull();
  });
});

describe.each(LISTAS)("las páginas de la lista de $nombre", ({ direcciones, excluidas }) => {
  const cubiertas = new Set(direcciones.map((d) => paginaDe(d, PAGINAS)));

  it("cada page.tsx está en la lista o excluido con su motivo", () => {
    const fuera = PAGINAS.filter((p) => !cubiertas.has(p) && !(p in excluidas));
    expect(fuera, "páginas sin auditar: añádelas a tests/e2e/paginas.ts o exclúyelas con su motivo").toEqual([]);
  });

  it("cada dirección de la lista es de una página que existe", () => {
    expect(direcciones.filter((d) => paginaDe(d, PAGINAS) === null)).toEqual([]);
  });

  it("cada exclusión es de una página que existe, no está también en la lista y dice por qué", () => {
    for (const [pagina, motivo] of Object.entries(excluidas)) {
      expect(PAGINAS, pagina).toContain(pagina);
      expect(cubiertas.has(pagina), `${pagina} está en la lista y en las exclusiones`).toBe(false);
      expect(motivo.trim().length, `${pagina}: sin motivo`).toBeGreaterThan(10);
    }
  });
});

describe("las páginas del móvil sin tope de alto", () => {
  it("cada una es una página que se mide en el móvil y dice por qué", () => {
    const medidas = new Set(paginasMovil(IDS).map((d) => paginaDe(d, PAGINAS)));
    for (const [pagina, motivo] of Object.entries(SIN_TOPE_DE_ALTO)) {
      expect(medidas.has(pagina), `${pagina} no se mide en el móvil`).toBe(true);
      expect(motivo.trim().length, `${pagina}: sin motivo`).toBeGreaterThan(10);
    }
  });
});
