// Catálogo de especies: que cada ficha apunte a perfiles y recetas que existen y son
// válidos, la búsqueda por nombre, la página /especies y el campo «especie» del alta de un
// cultivo (texto libre con sugerencias).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Especies es una subsección de Cultivos: su cabecera lleva las flechas entre pestañas, que usan el router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/especies",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const { ESPECIES, TEMPERATURA_HABITACION_FRESCA_C, buscarEspecie, necesitaHabitacionFresca, textoRango } =
  await import("@/lib/especies");
const { PERFILES_PREDEFINIDOS, validarPerfil } = await import("@/lib/perfiles");
const { RECETAS_PREDEFINIDAS, validarReceta } = await import("@/lib/recetas");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { crearCultivo } = await import("@/lib/cultivos");
const { default: Especies, metadata } = await import("@/app/especies/page");
const { FormularioCultivo } = await import("@/app/componentes/formularios-cultivo");

describe("catálogo de especies", () => {
  it("tiene las nueve especies, con claves y nombres sin repetir", () => {
    expect(ESPECIES.map((e) => e.cientifico)).toEqual([
      "Pleurotus ostreatus",
      "Pleurotus pulmonarius",
      "Pleurotus eryngii",
      "Pleurotus djamor",
      "Pleurotus citrinopileatus",
      "Lentinula edodes",
      "Hericium erinaceus",
      "Ganoderma lucidum",
      "Cyclocybe aegerita",
    ]);
    for (const campo of ["clave", "nombre", "cientifico", "receta"] as const) {
      expect(new Set(ESPECIES.map((e) => e[campo])).size, campo).toBe(ESPECIES.length);
    }
    for (const e of ESPECIES) expect(e.clave).toMatch(/^[a-z0-9-]+$/);
  });

  it("todos los perfiles referenciados existen y pasan validarPerfil", () => {
    const perfiles = new Map(PERFILES_PREDEFINIDOS.map((p) => [p.id, p]));
    for (const e of ESPECIES) {
      for (const id of [e.perfiles.incubacion, e.perfiles.fructificacion]) {
        const p = perfiles.get(id);
        expect(p, `${e.nombre}: ${id}`).toBeDefined();
        expect(validarPerfil(p!.consignas), `${e.nombre}: ${id}`).toEqual({ ok: true, consignas: p!.consignas });
      }
    }
  });

  it("cada especie tiene su receta predefinida, válida, que usa sus perfiles", () => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      for (const e of ESPECIES) {
        const r = RECETAS_PREDEFINIDAS.find((x) => x.id === e.receta);
        expect(r, `${e.nombre}: ${e.receta}`).toBeDefined();
        expect(() => validarReceta(r!, db), e.nombre).not.toThrow();
        expect(r!.fases[0].perfil).toBe(e.perfiles.incubacion);
        expect(r!.fases.at(-1)!.perfil).toBe(e.perfiles.fructificacion);
        // La incubación de la receta cae dentro de los días orientativos de la ficha.
        const dias = r!.fases[0].dias!;
        expect(dias, e.nombre).toBeGreaterThanOrEqual(e.dias.incubacion.min);
        expect(dias, e.nombre).toBeLessThanOrEqual(e.dias.incubacion.max);
      }
      // Y todas las predefinidas, también las que no son de una especie, son válidas.
      for (const r of RECETAS_PREDEFINIDAS) expect(() => validarReceta(r, db), r.nombre).not.toThrow();
    } finally {
      db.close();
    }
  });

  it("rangos coherentes, notas completas y la consigna de fructificación dentro de su rango", () => {
    for (const e of ESPECIES) {
      for (const fase of ["incubacion", "primordios", "fructificacion"] as const) {
        expect(e.dias[fase].min, `${e.nombre} ${fase}`).toBeGreaterThan(0);
        expect(e.dias[fase].min).toBeLessThanOrEqual(e.dias[fase].max);
        expect(e.temperatura[fase].min).toBeLessThanOrEqual(e.temperatura[fase].max);
      }
      expect(e.notas.co2Alto.length).toBeGreaterThan(0);
      expect(e.notas.luz.length).toBeGreaterThan(0);
      const fructificacion = PERFILES_PREDEFINIDOS.find((p) => p.id === e.perfiles.fructificacion)!;
      const t = fructificacion.consignas.temperatura.objetivo_c;
      expect(t, e.nombre).toBeGreaterThanOrEqual(e.temperatura.fructificacion.min);
      expect(t, e.nombre).toBeLessThanOrEqual(e.temperatura.fructificacion.max);
    }
  });

  it("habitación fresca: las que piden menos de 15 °C en alguna fase", () => {
    expect(TEMPERATURA_HABITACION_FRESCA_C).toBe(15);
    expect(ESPECIES.filter(necesitaHabitacionFresca).map((e) => e.clave)).toEqual([
      "girgola",
      "cardo",
      "shiitake",
      "melena",
      "chopo",
    ]);
  });

  it("buscarEspecie: por nombre común o científico, sin mayúsculas ni tildes; si no, null", () => {
    expect(buscarEspecie("Pleurotus eryngii")?.clave).toBe("cardo");
    expect(buscarEspecie("  pleurotus   ERYNGII ")?.clave).toBe("cardo");
    expect(buscarEspecie("girgola rosa")?.clave).toBe("girgola-rosa");
    expect(buscarEspecie("Melena de león (Hericium erinaceus)")?.clave).toBe("melena");
    expect(buscarEspecie("Pleurotus")).toBeNull();
    expect(buscarEspecie("Agaricus bisporus")).toBeNull();
    expect(buscarEspecie("")).toBeNull();
    expect(buscarEspecie(null)).toBeNull();
  });

  it("textoRango", () => {
    expect(textoRango({ min: 10, max: 14 })).toBe("10-14");
    expect(textoRango({ min: 24, max: 24 })).toBe("24");
  });
});

describe("página /especies", () => {
  const html = renderToStaticMarkup(createElement(Especies));

  it("pinta las nueve fichas, cada una con su aviso de valores de partida", () => {
    expect(metadata.title).toBe("Especies");
    const fichas = [...html.matchAll(/<li class="tarjeta" id="([^"]+)" data-especie="([^"]+)">([\s\S]*?)<\/li>/g)];
    expect(fichas.map((f) => f[1])).toEqual(ESPECIES.map((e) => e.clave));
    for (const [, clave, , cuerpo] of fichas) {
      expect(cuerpo, clave).toContain("Valores de partida a ajustar");
      expect(cuerpo, clave).not.toContain('class="error"');
    }
    expect(html).toContain("<strong>Valores de partida a ajustar.</strong>");
  });

  it("las que piden frío llevan «Solo en una habitación fresca» y las demás no", () => {
    for (const e of ESPECIES) {
      const ficha = new RegExp(`<li class="tarjeta" id="${e.clave}"[\\s\\S]*?</li>`).exec(html)![0];
      expect(ficha.includes("Solo en una habitación fresca"), e.clave).toBe(necesitaHabitacionFresca(e));
    }
  });

  it("lleva la cabecera de sección con las pestañas de Cultivos («Especies» marcada) y un índice de las fichas", () => {
    expect(html).toMatch(/<header class="cabecera-seccion[^"]*"[^>]*data-cabecera-seccion[^>]*>[\s\S]*?<h1>Especies<\/h1>[\s\S]*?<\/header>/);
    // Es una subsección de Cultivos (con su ruta de siempre): lleva sus pestañas, sin la subnavegación de antes.
    expect(html).toMatch(/<nav class="pestanas" aria-label="Subsecciones de Cultivos"/);
    expect(html).toMatch(/<li data-pestana="especies"><a aria-current="page" href="\/especies">Especies<\/a>/);
    expect(html).not.toContain('class="subnavegacion"');
    for (const e of ESPECIES) expect(html).toContain(`href="#${e.clave}"`);
  });
});

describe("campo «especie» del alta de un cultivo", () => {
  const valores = { nombre: "", especie: "", sustrato: "", sustrato_g: null, inicio: "2026-12-04", notas: "" };
  const recetas = RECETAS_PREDEFINIDAS.map((r) => ({ id: r.id, nombre: r.nombre, resumen: "" }));

  it("ofrece el catálogo con un datalist y sigue siendo texto libre", () => {
    const html = renderToStaticMarkup(createElement(FormularioCultivo, { valores, recetas, estaciones: [] }));
    const campo = /<input[^>]*name="especie"[^>]*>/.exec(html)![0];
    expect(campo).toContain('list="especies-alta"');
    expect(campo).not.toMatch(/\b(pattern|required)\b/);
    const lista = /<datalist id="especies-alta">([\s\S]*?)<\/datalist>/.exec(html)![1];
    expect([...lista.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1])).toEqual(
      ESPECIES.map((e) => e.cientifico),
    );
  });

  it("la base guarda cualquier especie, esté o no en el catálogo", () => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      const estacion = Number(
        db
          .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja', '127.0.0.1:9', 'manual')")
          .run().lastInsertRowid,
      );
      const c = crearCultivo(
        estacion,
        { nombre: "Champiñón", especie: "Agaricus bisporus (cepa de prueba)", inicio: Date.UTC(2026, 11, 1) / 1000 },
        db,
      );
      expect(c.especie).toBe("Agaricus bisporus (cepa de prueba)");
    } finally {
      db.close();
    }
  });
});
