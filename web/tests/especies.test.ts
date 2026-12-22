// Catálogo de especies: que cada ficha apunte a perfiles y recetas que existen y son
// válidos, la búsqueda por nombre, el reparto de las recetas por especie, la página «Especies y
// recetas» (/recetas, a la que redirige /especies) y el campo «especie» del alta de un cultivo
// (texto libre con sugerencias).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// «Especies y recetas» es una subsección de Cultivos: su cabecera lleva las flechas entre pestañas, que usan el router.
const redirecciones = vi.hoisted(() => [] as string[]);
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/recetas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  permanentRedirect: (ruta: string) => {
    redirecciones.push(ruta);
    throw new Error("NEXT_REDIRECT");
  },
}));

const { ESPECIES, TEMPERATURA_HABITACION_FRESCA_C, buscarEspecie, especieDeReceta, necesitaHabitacionFresca, recetasPorEspecie, textoRango } =
  await import("@/lib/especies");
const { PERFILES_PREDEFINIDOS, validarPerfil } = await import("@/lib/perfiles");
const { RECETAS_PREDEFINIDAS, guardarReceta, validarReceta } = await import("@/lib/recetas");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { crearCultivo } = await import("@/lib/cultivos");
const { default: Especies } = await import("@/app/especies/page");
const { default: Recetas, metadata } = await import("@/app/recetas/page");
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

describe("recetas de cada especie", () => {
  it("cada predefinida va con su especie; la de oleadas, con la gírgola; y todas las especies tienen la suya", () => {
    const { porEspecie, sinEspecie } = recetasPorEspecie(RECETAS_PREDEFINIDAS);
    expect(sinEspecie).toEqual([]);
    for (const e of ESPECIES) expect(porEspecie.get(e.clave)!.map((r) => r.id)[0], e.clave).toBe(e.receta);
    expect(porEspecie.get("girgola")!.map((r) => r.id)).toEqual(["predefinida:girgola", "predefinida:girgola-oleadas"]);
  });

  it("una propia es de la especie cuyo perfil de fructificación usa; con perfiles propios, de ninguna", () => {
    const fases = (perfil: string) => [
      { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14 },
      { nombre: "Fructificación", perfil, dias: null },
    ];
    expect(especieDeReceta({ id: "propia:1", fases: fases("predefinido:shiitake") })?.clave).toBe("shiitake");
    expect(especieDeReceta({ id: "propia:2", fases: fases("propio:3") })).toBeNull();
    // La incubación es común a todas: no basta para ser de una.
    expect(especieDeReceta({ id: "propia:3", fases: [{ perfil: "predefinido:incubacion" }] })).toBeNull();
  });
});

describe("página «Especies y recetas» (/recetas)", () => {
  const pintar = async (parametros: Record<string, string> = {}) =>
    renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve(parametros) }));
  /** La sección de una especie, con su ficha y sus recetas. */
  const seccion = (html: string, clave: string) => new RegExp(`<section id="${clave}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";

  it("/especies (y sus anclas, que el navegador conserva) lleva a /recetas", () => {
    expect(() => Especies()).toThrow("NEXT_REDIRECT");
    expect(redirecciones).toEqual(["/recetas"]);
  });

  it("una sección plegada por especie, con su ficha (aviso de valores de partida) y debajo sus recetas", async () => {
    const html = await pintar();
    expect(metadata.title).toBe("Especies y recetas · Cultivos");
    const plegadas = [...html.matchAll(/<details [^>]*data-plegable="([^"]+)"( open="")?>/g)];
    expect(plegadas.map((p) => p[1])).toEqual(ESPECIES.map((e) => e.clave));
    // Sin recetas propias, todas plegadas: la página no es interminable.
    expect(plegadas.every((p) => p[2] === undefined)).toBe(true);
    // Todas dentro de la rejilla de fichas, y cada una dice plegada su dato clave.
    const rejilla = html.slice(html.indexOf("data-rejilla-especies"), html.indexOf('id="propias"'));
    expect([...rejilla.matchAll(/<details [^>]*data-plegable="/g)]).toHaveLength(ESPECIES.length);
    for (const e of ESPECIES) {
      const resumen = new RegExp(`data-plegable="${e.clave}"[^>]*><summary>([\\s\\S]*?)</summary>`).exec(html)?.[1].replace(/<[^>]+>|<!-- -->/g, "");
      expect(resumen, e.clave).toContain(`dificultad ${e.notas.dificultad} · fructifica a ${textoRango(e.temperatura.fructificacion)} °C`);
    }
    for (const e of ESPECIES) {
      const s = seccion(html, e.clave);
      expect(s, e.clave).toContain(`data-ficha-especie="${e.clave}"`);
      expect(s, e.clave).toContain("Valores de partida a ajustar");
      expect(s, e.clave).not.toMatch(/perfil que no existe|perfil borrado/);
      expect(s.includes("Solo en una habitación fresca"), e.clave).toBe(necesitaHabitacionFresca(e));
      // La ficha va antes que las recetas, y la receta de partida está entre ellas.
      expect(s.indexOf("data-ficha-especie"), e.clave).toBeLessThan(s.indexOf("data-receta="));
      expect(s, e.clave).toContain(`id="receta-${e.receta.replace(":", "-")}"`);
      expect(s, e.clave).toContain(">Empezar un cultivo</a>");
      expect(s, e.clave).toContain("Crear una receta a partir de esta");
    }
    expect(html).toContain("<strong>Valores de partida a ajustar.</strong>");
  });

  it("lleva la cabecera con «Especies y recetas» marcada, sin pestaña «Especies», y un índice de las especies", async () => {
    const html = await pintar();
    expect(html).toMatch(/<header [^>]*data-cabecera-seccion[^>]*>[\s\S]*?<h1>Cultivos<[\s\S]*?<\/header>/);
    expect(html).toMatch(/<nav [^>]*aria-label="Subsecciones de Cultivos"/);
    expect(html).toMatch(/<li data-pestana="recetas"><a aria-current="page" href="\/recetas">Especies y recetas<\/a>/);
    expect(html).not.toContain('data-pestana="especies"');
    for (const e of ESPECIES) expect(html).toContain(`href="#${e.clave}"`);
    expect(html).toContain('href="#propias"');
  });

  it("las propias van con su especie (que se pinta abierta) o, con perfiles propios, en «Recetas sin especie»", async () => {
    const shiitake = guardarReceta({
      nombre: "Shiitake corto",
      descripcion: "",
      fases: [
        { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 40 },
        { nombre: "Fructificación", perfil: "predefinido:shiitake", dias: null },
      ],
    });
    const html = await pintar();
    expect(html).toMatch(/<details(?=[^>]*data-plegable="shiitake")[^>]*open=""/);
    expect(html).toMatch(/<details [^>]*data-plegable="girgola">/);
    expect(seccion(html, "shiitake")).toContain('data-receta="Shiitake corto"');
    expect(seccion(html, "shiitake")).toContain(`href="/cultivos/nuevo?especie=Shiitake&amp;receta=${encodeURIComponent(shiitake.id)}"`);
    const sin = seccion(html, "propias");
    expect(sin).toContain("Recetas sin especie");
    expect(sin).not.toContain("data-receta=");
    expect(sin).toContain("Todas tus recetas usan el perfil de una especie");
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
