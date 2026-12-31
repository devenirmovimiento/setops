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

const { ESPECIES, ESPECIES_DELICADAS, TEMPERATURA_HABITACION_FRESCA_C, buscarEspecie, especieDeReceta, necesitaHabitacionFresca, recetasPorEspecie, textoDeEspecie, textoRango, textoUltimaFase } =
  await import("@/lib/especies");
const { PERFILES_PREDEFINIDOS, PERFILES_VEGETALES, validarPerfil } = await import("@/lib/perfiles");
const { CONSIGNAS_DE_FABRICA, combinarYValidar } = await import("@/lib/api-estacion/consignas");
const { validarHorarioLuz } = await import("@/lib/horario-luz");
const { RECETAS_PREDEFINIDAS, guardarReceta, validarReceta } = await import("@/lib/recetas");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { crearCultivo } = await import("@/lib/cultivos");
const { default: Especies } = await import("@/app/especies/page");
const { default: Recetas, metadata } = await import("@/app/recetas/page");
const { FormularioCultivo } = await import("@/app/componentes/formularios-cultivo");

const SETAS = ESPECIES.filter((e) => e.tipo === "seta");
const VEGETALES = ESPECIES.filter((e) => e.tipo !== "seta");
// Las de clima delicado tienen fases propias (noche, reposo fuera de la caja, sin temperatura que
// regular): lo suyo se comprueba en tests/especies-delicadas.test.ts.
const DELICADAS = new Set(ESPECIES_DELICADAS.map((e) => e.clave));
const CLASICAS = ESPECIES.filter((e) => !DELICADAS.has(e.clave));
const VEGETALES_CLASICAS = VEGETALES.filter((e) => !DELICADAS.has(e.clave));

describe("catálogo de especies", () => {
  it("tiene diez setas y las de brotes, plantas, propagación y colección, con claves y nombres sin repetir", () => {
    expect(SETAS.map((e) => e.cientifico)).toEqual([
      "Pleurotus ostreatus",
      "Pleurotus pulmonarius",
      "Pleurotus eryngii",
      "Pleurotus djamor",
      "Pleurotus citrinopileatus",
      "Lentinula edodes",
      "Hericium erinaceus",
      "Ganoderma lucidum",
      "Cyclocybe aegerita",
      "Cordyceps militaris",
    ]);
    expect(VEGETALES.map((e) => `${e.tipo}: ${e.nombre}`)).toEqual([
      "brotes: Microgreens",
      "brotes: Microgreens de rábano",
      "brotes: Brotes de guisante",
      "brotes: Microgreens de girasol",
      "planta: Lechuga",
      "planta: Albahaca",
      "planta: Cilantro",
      "planta: Guindilla",
      "propagacion: Esquejes con cúpula",
      "propagacion: Plantel de semillero",
      "coleccion: Orquídea mariposa",
      "coleccion: Masdevallia",
      "coleccion: Nepenthes de altura",
      "coleccion: Culantrillo",
      "coleccion: Venus atrapamoscas",
      "propagacion: Cactus de semilla",
      "propagacion: Aclimatación de planta in vitro",
    ]);
    for (const campo of ["clave", "nombre", "receta"] as const) {
      expect(new Set(ESPECIES.map((e) => e[campo])).size, campo).toBe(ESPECIES.length);
    }
    // Las que valen para muchas especies no llevan científico: en el cultivo se guarda su nombre.
    expect(ESPECIES.filter((e) => !e.cientifico).map((e) => e.clave)).toEqual(["microgreens", "esquejes", "semillero", "cactus-semilla", "in-vitro"]);
    expect(new Set(ESPECIES.map(textoDeEspecie)).size).toBe(ESPECIES.length);
    for (const e of ESPECIES) expect(buscarEspecie(textoDeEspecie(e))?.clave).toBe(e.clave);
    for (const e of ESPECIES) expect(e.clave).toMatch(/^[a-z0-9-]+$/);
  });

  it("las setas de serie, con incubación, primordios y fructificación", () => {
    for (const e of SETAS) {
      expect([e.tipo, e.propia, e.fases.map((f) => f.nombre)], e.clave).toEqual(["seta", false, ["Incubación", "Primordios", "Fructificación"]]);
      // El Cordyceps incuba más fresco que las demás: lleva su perfil de incubación.
      const incubacion = e.clave === "cordyceps" ? "predefinido:cordyceps-incubacion" : "predefinido:incubacion";
      expect(e.fases.map((f) => f.perfil), e.clave).toEqual([incubacion, null, `predefinido:${e.clave}`]);
    }
  });

  it("todos los perfiles referenciados existen y pasan validarPerfil", () => {
    const perfiles = new Map(PERFILES_PREDEFINIDOS.map((p) => [p.id, p]));
    for (const e of ESPECIES) {
      for (const id of e.fases.flatMap((f) => f.perfil ?? [])) {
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
        expect([r!.especie, r!.tipo]).toEqual([e.clave, e.tipo]);
      }
      for (const e of CLASICAS) {
        const r = RECETAS_PREDEFINIDAS.find((x) => x.id === e.receta);
        expect(r!.fases[0].perfil).toBe(e.fases[0].perfil);
        expect(r!.fases.at(-1)!.perfil).toBe(e.fases.at(-1)!.perfil);
        // La primera fase de la receta cae dentro de los días orientativos de la ficha.
        const dias = r!.fases[0].dias!;
        expect(dias, e.nombre).toBeGreaterThanOrEqual(e.fases[0].dias!.min);
        expect(dias, e.nombre).toBeLessThanOrEqual(e.fases[0].dias!.max);
      }
      // Y todas las predefinidas, también las que no son de una especie, son válidas.
      for (const r of RECETAS_PREDEFINIDAS) expect(() => validarReceta(r, db), r.nombre).not.toThrow();
    } finally {
      db.close();
    }
  });

  it("rangos coherentes, notas completas y la consigna de la última fase dentro de su rango", () => {
    for (const e of CLASICAS) {
      for (const f of e.fases) {
        // Solo la última de un cultivo que no es de setas dura hasta el cierre.
        if (e.tipo !== "seta" && f === e.fases.at(-1)) expect(f.dias, e.nombre).toBeNull();
        else {
          expect(f.dias!.min, `${e.nombre} ${f.nombre}`).toBeGreaterThan(0);
          expect(f.dias!.min).toBeLessThanOrEqual(f.dias!.max);
        }
        expect(f.temperatura!.min).toBeLessThanOrEqual(f.temperatura!.max);
        if (f.humedad) expect(f.humedad.min).toBeLessThanOrEqual(f.humedad.max);
      }
      if (e.tipo === "seta") expect(e.notas.co2Alto).toBeTruthy();
      expect(e.notas.luz).toBeTruthy();
      expect(e.notas.dificultad).toBeTruthy();
      const ultima = e.fases.at(-1)!;
      const t = PERFILES_PREDEFINIDOS.find((p) => p.id === ultima.perfil)!.consignas.temperatura.objetivo_c;
      expect(t, e.nombre).toBeGreaterThanOrEqual(ultima.temperatura!.min);
      expect(t, e.nombre).toBeLessThanOrEqual(ultima.temperatura!.max);
    }
  });

  it("brotes, plantas y propagación: cada fase de la receta es la de la ficha, con su perfil, sus días y su clima", () => {
    for (const e of VEGETALES_CLASICAS) {
      const r = RECETAS_PREDEFINIDAS.find((x) => x.id === e.receta)!;
      expect(r.fases.map((f) => [f.nombre, f.perfil]), e.nombre).toEqual(e.fases.map((f) => [f.nombre, f.perfil]));
      expect([r.fases[0].clase, r.fases.at(-1)!.clase], e.nombre).toEqual(["arranque", "produccion"]);
      for (const [i, f] of r.fases.entries()) {
        const { dias, temperatura, humedad } = e.fases[i];
        const donde = `${e.nombre}, ${f.nombre}`;
        expect(f.tareas!.length, donde).toBeGreaterThan(0);
        if (dias === null) expect(f.dias, donde).toBeNull();
        else {
          expect(f.dias, donde).toBeGreaterThanOrEqual(dias.min);
          expect(f.dias, donde).toBeLessThanOrEqual(dias.max);
          for (const t of f.tareas!) expect(t.dia, `${donde}: ${t.titulo}`).toBeLessThan(f.dias!);
        }
        const { consignas } = PERFILES_PREDEFINIDOS.find((p) => p.id === f.perfil)!;
        expect(consignas.temperatura.objetivo_c, donde).toBeGreaterThanOrEqual(temperatura!.min);
        expect(consignas.temperatura.objetivo_c, donde).toBeLessThanOrEqual(temperatura!.max);
        if (humedad && consignas.humedad.regular !== false) {
          expect(consignas.humedad.objetivo_pct, donde).toBeGreaterThanOrEqual(humedad.min);
          expect(consignas.humedad.objetivo_pct, donde).toBeLessThanOrEqual(humedad.max);
        }
      }
    }
  });

  it("sus perfiles caben en los rangos del firmware, no regulan el CO₂ y llevan horario de luz", () => {
    const usados = new Set(RECETAS_PREDEFINIDAS.flatMap((r) => r.fases.map((f) => f.perfil)));
    for (const p of PERFILES_VEGETALES) {
      expect(usados.has(p.id), p.id).toBe(true);
      for (const c of [p.consignas, ...(p.noche ? [p.noche.consignas] : [])]) {
        expect(validarPerfil(c), p.id).toEqual({ ok: true, consignas: c });
        expect(combinarYValidar(CONSIGNAS_DE_FABRICA, c).ok, p.id).toBe(true);
        expect(c.co2.regular, p.id).toBe(false);
        // Sin atomizadores solo hay que apagar los dos primeros pasos de los esquejes.
        expect(c.humedad.regular !== false, p.id).toBe(["predefinido:esquejes-enraizado", "predefinido:esquejes-endurecer"].includes(p.id));
      }
      expect(p.luz, p.id).not.toBeNull();
      expect(validarHorarioLuz(p.luz), p.id).toEqual({ ok: true, luz: p.luz });
    }
    const luz = (clave: string) => PERFILES_VEGETALES.find((p) => p.id === `predefinido:${clave}`)!.luz;
    expect(luz("brotes-oscuridad")).toBe("apagada");
    // El vegetativo de la planta de fruto, con más horas que la floración.
    const horas = (clave: string) => {
      const l = luz(clave) as { encender_min: number; apagar_min: number };
      return ((l.apagar_min - l.encender_min + 1440) % 1440) / 60;
    };
    expect(["guindilla-vegetativo", "guindilla-floracion"].map(horas)).toEqual([16, 14]);
  });

  it("la humedad de los esquejes baja por etapas", () => {
    const hr = ["esquejes-enraizado", "esquejes-endurecer"].map((c) => PERFILES_VEGETALES.find((p) => p.id === `predefinido:${c}`)!.consignas.humedad.objetivo_pct);
    expect(hr).toEqual([92, 78]);
  });

  it("habitación fresca: las que piden menos de 15 °C en alguna fase", () => {
    expect(TEMPERATURA_HABITACION_FRESCA_C).toBe(15);
    expect(ESPECIES.filter(necesitaHabitacionFresca).map((e) => e.clave)).toEqual([
      "girgola",
      "cardo",
      "shiitake",
      "melena",
      "chopo",
      // De noche: 13-15,5 °C, que la caja sola no da.
      "masdevallia",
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
    const { porEspecie, sinEspecie } = recetasPorEspecie(RECETAS_PREDEFINIDAS, ESPECIES);
    expect(sinEspecie).toEqual([]);
    for (const e of ESPECIES) expect(porEspecie.get(e.clave)!.map((r) => r.id)[0], e.clave).toBe(e.receta);
    expect(porEspecie.get("girgola")!.map((r) => r.id)).toEqual(["predefinida:girgola", "predefinida:girgola-oleadas"]);
  });

  it("una receta es de la especie que guarda; sin ella, o si ya no está, de ninguna", () => {
    expect(especieDeReceta({ especie: "shiitake" }, ESPECIES)?.clave).toBe("shiitake");
    expect(especieDeReceta({ especie: null }, ESPECIES)).toBeNull();
    expect(especieDeReceta({ especie: "propia-3" }, ESPECIES)).toBeNull();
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
    expect(plegadas.map((p) => p[1]).sort()).toEqual(ESPECIES.map((e) => e.clave).sort());
    // Ninguna abierta de entrada.
    expect(plegadas.every((p) => p[2] === undefined)).toBe(true);
    // Agrupadas por tipo, en rejilla, y cada una dice plegada su dato clave.
    const grupos = html.split('data-grupo-especies="').slice(1);
    expect(grupos.map((g) => g.split('"')[0])).toEqual(["seta", "planta", "brotes", "propagacion", "coleccion"]);
    for (const g of grupos) {
      expect(g).toContain("data-rejilla-especies");
      const claves = [...g.matchAll(/<details [^>]*data-plegable="([^"]+)"/g)].map((m) => m[1]);
      expect(claves).toEqual(ESPECIES.filter((e) => e.tipo === g.split('"')[0]).map((e) => e.clave));
    }
    for (const e of ESPECIES) {
      const resumen = new RegExp(`data-plegable="${e.clave}"[^>]*><summary>([\\s\\S]*?)</summary>`).exec(html)?.[1].replace(/<[^>]+>|<!-- -->/g, "");
      expect(html, e.clave).toMatch(new RegExp(`data-plegable="${e.clave}"[^>]*><summary><h3[^>]*><span[^>]*><svg[^>]*data-ilustracion="${e.clave}"`));
      expect(resumen, e.clave).toMatch(/\d recetas?/);
      // La que pasa su última fase fuera de la caja no tiene temperatura que decir.
      const ultima = textoUltimaFase(e);
      expect(resumen, e.clave).toContain(`dificultad ${e.notas.dificultad}${ultima ? ` · ${ultima}` : ""}`);
    }
    for (const e of ESPECIES) {
      const s = seccion(html, e.clave);
      expect(s, e.clave).toContain(`data-ficha-especie="${e.clave}"`);
      expect(s, e.clave).toContain("Valores de partida a ajustar");
      expect(s, e.clave).not.toMatch(/perfil que no existe|perfil borrado/);
      expect(s.includes("Solo en una habitación fresca"), e.clave).toBe(necesitaHabitacionFresca(e));
      // La ficha va antes que las recetas, y la receta de partida está entre ellas.
      expect(s.indexOf("data-ficha-especie"), e.clave).toBeLessThan(s.indexOf("data-receta="));
      expect(s, e.clave).toContain(`id="receta-${e.receta!.replace(":", "-")}"`);
      expect(s, e.clave).toContain(">Empezar un cultivo</a>");
      expect(s, e.clave).toContain("Crear una receta a partir de esta");
    }
    expect(html).toContain("<strong>Valores de partida a ajustar.</strong>");
  });

  it("lleva la cabecera con «Especies y recetas» marcada y sin pestaña «Especies»; cada ficha, con su enlace propio", async () => {
    const html = await pintar();
    expect(html).toMatch(/<header [^>]*data-cabecera-seccion[^>]*>[\s\S]*?<h1>Cultivos<[\s\S]*?<\/header>/);
    expect(html).toMatch(/<nav [^>]*aria-label="Subsecciones de Cultivos"/);
    expect(html).toMatch(/<li data-pestana="recetas"><a aria-current="page" href="\/recetas">Especies y recetas<\/a>/);
    expect(html).not.toContain('data-pestana="especies"');
    for (const e of ESPECIES) expect(html).toContain(`href="#${e.clave}"`);
  });

  it("las propias van las primeras de su especie, con su insignia y un enlace arriba, o, sin ella, en «Recetas sin especie»", async () => {
    const shiitake = guardarReceta({
      nombre: "Shiitake corto",
      especie: "shiitake",
      descripcion: "",
      fases: [
        { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 40 },
        { nombre: "Fructificación", perfil: "predefinido:shiitake", dias: null },
      ],
    });
    const html = await pintar();
    expect(html).not.toMatch(/<details(?=[^>]*data-plegable=)[^>]*open=""/);
    expect([...seccion(html, "shiitake").matchAll(/data-receta="([^"]+)"/g)].map((m) => m[1])[0]).toBe("Shiitake corto");
    expect(seccion(html, "shiitake")).toMatch(/Shiitake corto<\/h4><span[^>]*>Propia</);
    expect(/<nav[^>]*data-tus-recetas[\s\S]*?<\/nav>/.exec(html)?.[0]).toMatch(/href="#receta-propia-\d+">Shiitake corto<\/a>/);
    expect(seccion(html, "shiitake")).toContain('data-receta="Shiitake corto"');
    expect(seccion(html, "shiitake")).toContain(`href="/cultivos/nuevo?especie=Shiitake&amp;receta=${encodeURIComponent(shiitake.id)}"`);
    const sin = seccion(html, "propias");
    expect(sin).toContain("Recetas sin especie");
    expect(sin).not.toContain("data-receta=");
    expect(sin).toContain("Todas tus recetas son de una especie");
  });
});

describe("buscar y filtrar las especies de /recetas", () => {
  const pintar = async (parametros: Record<string, string>) => renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve(parametros) }));
  const claves = (html: string) => [...html.matchAll(/<details [^>]*data-plegable="([^"]+)"/g)].map((m) => m[1]);

  it("por nombre común o científico, sin mirar mayúsculas ni tildes", async () => {
    for (const q of ["albahaca", "Ocimum", " ALBAHÁCA "]) {
      const html = await pintar({ q });
      expect(claves(html), q).toEqual(["albahaca"]);
      expect(html, q).toContain("data-quitar-filtro");
      expect(html, q).not.toContain('id="propias"');
    }
  });

  it("por tipo, y las dos cosas a la vez; un tipo que no existe no filtra", async () => {
    expect(claves(await pintar({ tipo: "planta" }))).toEqual(ESPECIES.filter((e) => e.tipo === "planta").map((e) => e.clave));
    expect(claves(await pintar({ tipo: "seta", q: "albahaca" }))).toEqual([]);
    expect(await pintar({ tipo: "seta", q: "albahaca" })).toContain('data-vacio="filtro"');
    expect(claves(await pintar({ tipo: "nada" }))).toHaveLength(ESPECIES.length);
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
    // Las del tipo del alta: sin decir otro, setas.
    expect([...lista.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1])).toEqual(SETAS.map((e) => e.cientifico));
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
