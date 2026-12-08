// Títulos de página iguales en todas las secciones con pestañas (src/lib/secciones-web.ts,
// `tituloSubseccion`): en cada pestaña de Cultivos y de Sistema el `<h1>` es el de la sección
// y no cambia al cambiar de pestaña, y el `<title>` es «Pestaña · Sección» (solo «Sección» en
// la primera). Una página que cuelga de una pestaña lleva su propio `<h1>`.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SUBSECCIONES_CULTIVOS,
  SUBSECCIONES_REFERENCIA,
  SUBSECCIONES_SISTEMA,
  TITULO_CULTIVOS,
  TITULO_REFERENCIA,
  TITULO_SISTEMA,
  tituloSubseccion,
} from "../src/lib/secciones-web";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "app");

/** La página de cada pestaña, por su `href`. */
const pagina = (href: string) => path.join(APP, ...href.split("/").filter(Boolean), "page.tsx");

describe("títulos de las secciones con pestañas", () => {
  it("«Pestaña · Sección», solo «Sección» en la primera, y con lo que cuelga de ella delante", () => {
    expect(tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "cultivos")).toBe("Cultivos");
    expect(tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "diario")).toBe("Diario · Cultivos");
    expect(tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "sistema")).toBe("Sistema");
    expect(tituloSubseccion(TITULO_SISTEMA, SUBSECCIONES_SISTEMA, "version")).toBe("Versión · Sistema");
    expect(tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "componentes", "Botones")).toBe("Botones · Componentes · Referencia");
  });

  for (const [seccion, lista, constante] of [
    ["Cultivos", SUBSECCIONES_CULTIVOS, "TITULO_CULTIVOS"],
    ["Sistema", SUBSECCIONES_SISTEMA, "TITULO_SISTEMA"],
    ["Referencia", SUBSECCIONES_REFERENCIA, "TITULO_REFERENCIA"],
  ] as const) {
    it(`cada pestaña de ${seccion}: el <h1> de la sección y el <title> de su pestaña`, async () => {
      for (const p of lista) {
        const fuente = readFileSync(pagina(p.href), "utf8");
        expect(fuente, p.href).toMatch(new RegExp(`<CabeceraSeccion[^>]*?titulo=\\{${constante}\\}`));
        const { metadata } = (await import(pagina(p.href))) as { metadata: { title: string } };
        expect(metadata.title, p.href).toBe(tituloSubseccion(seccion, lista, p.id));
      }
    });
  }
});
