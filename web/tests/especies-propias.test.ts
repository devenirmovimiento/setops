// Especies propias (src/lib/especies-propias.ts): alta, edición, copia y papelera; la especie
// explícita de cada receta y la migración que la rellena; el archivo JSON; la copia de
// seguridad; y el asistente de alta, que filtra por tipo y crea la especie al vuelo.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as unknown[] }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async (a: unknown) => void compartida.avisos.push(a) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/recetas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (ruta: string) => {
    throw new Error(`REDIRECT ${ruta}`);
  },
}));

const { ESPECIES, buscarEspecie, recetaDePartida, recetasPorEspecie, textoUltimaFase } = await import("@/lib/especies");
const { EspecieInvalida, catalogoEspecies, duplicarEspecie, eliminarEspecie, guardarEspecie, idDeEspecie, listarEspeciesPropias } = await import(
  "@/lib/especies-propias"
);
const { archivoDeEspecies, importarEspecies, respuestaArchivoEspecies } = await import("@/lib/especies-archivo");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { PERFILES_PREDEFINIDOS, crearPerfil, eliminarPerfil } = await import("@/lib/perfiles");
const { archivoDeReceta, importarReceta } = await import("@/lib/recetas-archivo");
const { buscarReceta, duplicarReceta, guardarReceta, idPropio, listarRecetas } = await import("@/lib/recetas");
const { PapeleraInvalida, borrarDelTodo, listarPapelera, purgarPapelera, recuperar } = await import("@/lib/papelera");
const { volcarBase } = await import("@/lib/copia");
const { buscar } = await import("@/lib/busqueda");
const { listarCultivos } = await import("@/lib/cultivos");
const acciones = await import("@/app/especies/acciones");
const { crearConAsistente, crear } = await import("@/app/cultivos/acciones");
const { default: NuevoCultivo } = await import("@/app/cultivos/nuevo/page");
const { default: Recetas } = await import("@/app/recetas/page");

let db: DatabaseSync;
beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.avisos = [];
});
afterEach(() => db.close());

const fase = (nombre: string, mas: Partial<(typeof ESPECIES)[number]["fases"][number]> = {}) => ({
  nombre,
  dias: null,
  temperatura: null,
  humedad: null,
  perfil: null,
  ...mas,
});
const HIERBABUENA = {
  nombre: "Hierbabuena",
  cientifico: "Mentha spicata",
  tipo: "planta" as const,
  notas: { dificultad: "fácil" as const, luz: "14-16 h al día." },
  fases: [
    fase("Germinación", { dias: { min: 5, max: 10 }, temperatura: { min: 20.5, max: 25 }, humedad: { min: 70, max: 80 }, perfil: "predefinido:incubacion" }),
    fase("Plantón", { dias: { min: 14, max: 21 } }),
    fase("Crecimiento"),
    fase("Cosecha", { temperatura: { min: 18, max: 24 } }),
  ],
};
const receta = (nombre: string, mas: object = {}) => ({
  nombre,
  fases: [{ nombre: "Única", perfil: "predefinido:incubacion", dias: null }],
  ...mas,
});
const formulario = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

describe("alta, edición y copia", () => {
  it("guarda todo, con fases libres, y la lee igual", () => {
    const e = guardarEspecie(HIERBABUENA, null, db);
    expect(e).toEqual({ ...HIERBABUENA, clave: "propia-1", propia: true, receta: null });
    expect(catalogoEspecies(db).map((x) => x.clave)).toEqual([...ESPECIES.map((x) => x.clave), "propia-1"]);
    expect(textoUltimaFase(e)).toBe("cosecha a 18-24 °C");
    const editada = guardarEspecie({ ...HIERBABUENA, nombre: "Hierbabuena genovesa", fases: HIERBABUENA.fases.slice(1) }, 1, db);
    expect([editada.clave, editada.nombre, editada.fases.length]).toEqual(["propia-1", "Hierbabuena genovesa", 3]);
  });

  it("solo el nombre y el tipo hacen falta", () => {
    expect(guardarEspecie({ nombre: "  Champiñón  ", tipo: "seta" }, null, db)).toMatchObject({ nombre: "Champiñón", cientifico: "", fases: [] });
  });

  it("rechaza lo que no vale, y no guarda nada", () => {
    const mal = (cambios: object, texto: RegExp) => expect(() => guardarEspecie({ ...HIERBABUENA, ...cambios }, null, db)).toThrow(texto);
    mal({ nombre: " " }, /Pon un nombre/);
    mal({ nombre: "x".repeat(81) }, /80 caracteres/);
    mal({ nombre: "girgola" }, /especie de serie/);
    mal({ nombre: "Pleurotus ostreatus" }, /especie de serie/);
    mal({ tipo: "liquen" }, /tipo de cultivo/);
    mal({ fases: [fase("")] }, /nombre a la fase 1/);
    mal({ fases: [fase("A", { dias: { min: 1.5, max: 2 } })] }, /días de la fase «A»/);
    mal({ fases: [fase("A", { temperatura: { min: 30, max: 20 } })] }, /mínimo pasa del máximo/);
    mal({ fases: [fase("A", { humedad: { min: NaN, max: 20 } })] }, /humedad/);
    mal({ fases: [fase("A", { perfil: "propio:9" })] }, /perfil de la fase 1/);
    mal({ fases: Array.from({ length: 21 }, () => fase("A")) }, /20 fases/);
    expect(listarEspeciesPropias(db)).toEqual([]);
    guardarEspecie(HIERBABUENA, null, db);
    mal({ nombre: "HIERBABUENA" }, /Ya hay una especie/);
    expect(() => guardarEspecie(HIERBABUENA, 9, db)).toThrow(EspecieInvalida);
  });

  it("duplicar una de serie la copia entera como propia, y otra vez con otro nombre", () => {
    const { clave, propia, receta: suya, nombre, ...resto } = duplicarEspecie("shiitake", db);
    const serie = ESPECIES.find((e) => e.clave === "shiitake")!;
    expect([clave, propia, suya, nombre]).toEqual(["propia-1", true, null, "Shiitake (copia)"]);
    expect(resto).toEqual({ cientifico: serie.cientifico, tipo: serie.tipo, fases: serie.fases, notas: serie.notas });
    expect(duplicarEspecie("shiitake", db).nombre).toBe("Shiitake (copia 2)");
    // El científico compartido sigue siendo de la de serie.
    expect(buscarEspecie("Lentinula edodes", catalogoEspecies(db))?.clave).toBe("shiitake");
    expect(buscarEspecie("shiitake (COPIA)", catalogoEspecies(db))?.clave).toBe("propia-1");
  });

  it("una propia de antes con el nombre de una de serie manda sobre ella, y se sigue pudiendo editar", () => {
    db.exec("INSERT INTO especies (nombre, cientifico, tipo, notas) VALUES ('Albahaca', 'Ocimum basilicum', 'planta', '{}')");
    expect(buscarEspecie("albahaca", catalogoEspecies(db))?.clave).toBe("propia-1");
    expect(guardarEspecie({ nombre: "Albahaca", tipo: "planta", cientifico: "Ocimum" }, 1, db)).toMatchObject({ clave: "propia-1", cientifico: "Ocimum" });
    // Otra nueva con ese nombre, o cambiarla al de otra de serie, no.
    expect(() => guardarEspecie({ nombre: "Albahaca", tipo: "planta" }, null, db)).toThrow(EspecieInvalida);
    expect(() => guardarEspecie({ nombre: "Lechuga", tipo: "planta" }, 1, db)).toThrow(/especie de serie/);
  });

  it("borrar del todo un perfil propio lo quita de las especies que lo sugerían", () => {
    const p = crearPerfil({ nombre: "Mío", descripcion: "", consignas: PERFILES_PREDEFINIDOS[0].consignas, noche: null }, db);
    guardarEspecie({ ...HIERBABUENA, fases: [fase("A", { perfil: p.id })] }, null, db);
    eliminarPerfil(Number(p.id.split(":")[1]), db);
    expect(listarEspeciesPropias(db)[0].fases[0].perfil).toBeNull();
  });
});

describe("la especie de cada receta", () => {
  it("es explícita: no sale del perfil, se conserva al editar y al duplicar, y se puede quitar", () => {
    const e = guardarEspecie(HIERBABUENA, null, db);
    const r = guardarReceta(receta("De hierbabuena", { especie: e.clave }), null, db);
    // Sin tipo, el de su especie.
    expect([r.especie, r.tipo]).toEqual(["propia-1", "planta"]);
    const id = idPropio(r.id)!;
    expect(guardarReceta(receta("De hierbabuena 2"), id, db).especie).toBe("propia-1");
    expect(duplicarReceta(r.id, db)).toMatchObject({ especie: "propia-1", tipo: "planta" });
    expect(guardarReceta(receta("De hierbabuena", { especie: null }), id, db).especie).toBeNull();
    expect(guardarReceta({ nombre: "X", fases: [{ nombre: "F", perfil: "predefinido:girgola", dias: null }] }, null, db).especie).toBeNull();
    expect(duplicarReceta("predefinida:girgola", db).especie).toBe("girgola");
  });

  it("tiene que existir y ser del mismo tipo", () => {
    guardarEspecie(HIERBABUENA, null, db);
    expect(() => guardarReceta(receta("A", { especie: "propia-9" }), null, db)).toThrow(/no existe/);
    expect(() => guardarReceta(receta("A", { especie: "propia-1", tipo: "seta" }), null, db)).toThrow(/de tipo planta/);
    const r = guardarReceta(receta("A", { especie: "propia-1" }), null, db);
    expect(() => guardarEspecie({ ...HIERBABUENA, tipo: "brotes" }, 1, db)).toThrow(/tiene una receta/);
    expect(() => guardarReceta(receta("A", { tipo: "seta" }), idPropio(r.id), db)).toThrow(/de tipo planta/);
  });

  it("de partida, la de serie o la primera que la lleva", () => {
    const e = guardarEspecie(HIERBABUENA, null, db);
    expect(recetaDePartida(e, listarRecetas(db))).toBeNull();
    guardarReceta(receta("Zeta", { especie: e.clave }), null, db);
    guardarReceta(receta("Alfa", { especie: e.clave }), null, db);
    expect(recetaDePartida(e, listarRecetas(db))?.nombre).toBe("Alfa");
    expect(recetaDePartida(ESPECIES[0], listarRecetas(db))?.id).toBe("predefinida:girgola");
  });

  it("la migración rellena la que se deducía del perfil de fructificación", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 55));
    const poner = (nombre: string, tipo: string, ...perfiles: string[]) => {
      const id = vieja.prepare("INSERT INTO recetas (nombre, descripcion, tipo) VALUES (?, '', ?)").run(nombre, tipo).lastInsertRowid;
      perfiles.forEach((p, i) => vieja.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (?, ?, 'F', ?, NULL)").run(id, i, p));
    };
    // Las setas que había cuando se escribió la migración: el Cordyceps llegó después, con su receta ya marcada.
    const setas = ESPECIES.filter((e) => e.tipo === "seta" && e.clave !== "cordyceps");
    for (const e of setas) poner(`De ${e.clave}`, "seta", "predefinido:incubacion", e.fases.at(-1)!.perfil!);
    // Con dos, la primera del catálogo, aunque vaya después en la receta.
    poner("Mezcla", "seta", "predefinido:shiitake", "predefinido:cardo");
    poner("Solo incubación", "seta", "predefinido:incubacion");
    poner("Perfil propio", "seta", "propio:1");
    poner("De plantas", "planta", "predefinido:girgola");
    expect(aplicarMigraciones(vieja)).toContain(55);
    const filas = vieja.prepare("SELECT nombre, especie FROM recetas").all() as { nombre: string; especie: string | null }[];
    expect(Object.fromEntries(filas.map((f) => [f.nombre, f.especie]))).toEqual({
      ...Object.fromEntries(setas.map((e) => [`De ${e.clave}`, e.clave])),
      Mezcla: "cardo",
      "Solo incubación": null,
      "Perfil propio": null,
      "De plantas": null,
    });
    vieja.close();
  });
});

describe("papelera", () => {
  const AHORA = 1_800_000_000;
  const DIA = 86_400;

  it("borrada no sale en ningún sitio, sus recetas quedan sin especie a la vista y vuelven con ella", () => {
    const e = guardarEspecie(HIERBABUENA, null, db);
    const r = guardarReceta(receta("De hierbabuena", { especie: e.clave }), null, db);
    expect(buscar("hierbabuena", {}, db).grupos.find((g) => g.tipo === "especie")?.total).toBe(1);
    expect(eliminarEspecie(1, db, AHORA)).toBe(true);
    expect(eliminarEspecie(1, db, AHORA)).toBe(false);
    expect(listarEspeciesPropias(db)).toEqual([]);
    expect(buscar("hierbabuena", {}, db).grupos.find((g) => g.tipo === "especie")).toBeUndefined();
    expect(recetasPorEspecie([buscarReceta(r.id, db)!], catalogoEspecies(db)).sinEspecie).toHaveLength(1);
    // Editar la receta mientras tanto no se la quita.
    expect(guardarReceta(receta("De hierbabuena", { especie: e.clave }), idPropio(r.id), db).especie).toBe(e.clave);
    expect(listarPapelera(AHORA, db)).toMatchObject({ total: 1, especies: [{ id: 1, nombre: "Hierbabuena", tipo: "planta", recetas: 1 }] });
    expect(recuperar("especie", 1, AHORA, db)).toMatchObject({ tipo: "especie", id: 1 });
    expect(recetasPorEspecie([buscarReceta(r.id, db)!], catalogoEspecies(db)).sinEspecie).toHaveLength(0);
  });

  it("no se recupera si otra ha cogido el nombre", () => {
    guardarEspecie(HIERBABUENA, null, db);
    eliminarEspecie(1, db, AHORA);
    guardarEspecie(HIERBABUENA, null, db);
    expect(() => recuperar("especie", 1, AHORA, db)).toThrow(PapeleraInvalida);
  });

  it("al borrarla del todo, o al purgarla, sus recetas se quedan sin especie", () => {
    const suya = (n: number) => {
      const e = guardarEspecie({ ...HIERBABUENA, nombre: `Hierbabuena ${n}` }, null, db);
      const r = guardarReceta(receta(`Receta ${n}`, { especie: e.clave }), null, db);
      eliminarEspecie(idDeEspecie(e.clave)!, db, AHORA);
      return r.id;
    };
    const [a, b] = [suya(1), suya(2)];
    expect(borrarDelTodo("especie", 1, db)).toBe(true);
    expect([buscarReceta(a, db)!.especie, buscarReceta(b, db)!.especie]).toEqual([null, "propia-2"]);
    expect(purgarPapelera(AHORA + 31 * DIA, db)).toMatchObject({ especies: 1 });
    expect(buscarReceta(b, db)!.especie).toBeNull();
    expect((db.prepare("SELECT COUNT(*) AS n FROM especie_fases").get() as { n: number }).n).toBe(0);
  });
});

describe("archivo JSON y copia de seguridad", () => {
  it("exportar e importar en otra base deja la misma especie; repetirlo no la duplica", async () => {
    const perfil = (b: DatabaseSync) => crearPerfil({ nombre: "Mío", descripcion: "", consignas: PERFILES_PREDEFINIDOS[0].consignas, noche: null }, b);
    crearPerfil({ nombre: "Otro", descripcion: "", consignas: PERFILES_PREDEFINIDOS[0].consignas, noche: null }, db);
    const datos = { ...HIERBABUENA, fases: [...HIERBABUENA.fases, fase("Final", { perfil: perfil(db).id })] };
    guardarEspecie(datos, null, db);
    const respuesta = respuestaArchivoEspecies([], db);
    expect(respuesta.headers.get("content-disposition")).toBe('attachment; filename="especies.json"');
    const texto = await respuesta.text();
    const otra = abrirBaseDeDatos(":memory:");
    try {
      // Sin el perfil propio, entra igual, sin él y diciéndolo.
      expect(importarEspecies(texto, otra)).toMatchObject({ creadas: [{ de: null }], omitidas: [], sinPerfil: ["Mío"] });
      otra.exec("DELETE FROM especies");
      const suyo = perfil(otra);
      importarEspecies(texto, otra);
      const [llegada] = listarEspeciesPropias(otra);
      expect({ ...llegada, clave: "" }).toEqual({
        ...listarEspeciesPropias(db)[0],
        clave: "",
        fases: [...HIERBABUENA.fases, fase("Final", { perfil: suyo.id })],
      });
      expect(importarEspecies(texto, otra)).toMatchObject({ creadas: [], omitidas: ["Hierbabuena"] });
      guardarEspecie({ ...datos, cientifico: "Otra", fases: [] }, idDeEspecie(llegada.clave), otra);
      expect(importarEspecies(texto, otra).creadas).toMatchObject([{ de: "Hierbabuena", especie: { nombre: "Hierbabuena (copia)" } }]);
    } finally {
      otra.close();
    }
  });

  it("solo las pedidas, y 404 si alguna no existe o no hay", () => {
    expect(respuestaArchivoEspecies([], db).status).toBe(404);
    guardarEspecie(HIERBABUENA, null, db);
    expect(respuestaArchivoEspecies(["1"], db).status).toBe(200);
    expect(respuestaArchivoEspecies(["1", "2"], db).status).toBe(404);
  });

  it("un archivo que no vale no guarda nada, ni las especies buenas que traiga", () => {
    const bueno = archivoDeEspecies([ESPECIES[0]], db);
    const mal = (o: unknown, texto: RegExp) => expect(() => importarEspecies(typeof o === "string" ? o : JSON.stringify(o), db)).toThrow(texto);
    mal("{", /JSON válido/);
    mal({ formato: "setops-receta" }, /no es de especies/);
    mal({ ...bueno, version: 9 }, /otra versión/);
    mal({ ...bueno, especies: [] }, /ninguna especie/);
    mal({ ...bueno, especies: [{ nombre: "Buena", tipo: "seta" }, { nombre: "Mala", tipo: "alga" }] }, /«tipo» de «Mala»/);
    mal({ ...bueno, especies: [{ nombre: "Buena", tipo: "seta" }, { nombre: "Mala", tipo: "seta", fases: [{ nombre: "A", dias: { min: 9, max: 1 } }] }] }, /mínimo/);
    mal({ ...bueno, especies: [{ nombre: "Mala", tipo: "seta", fases: [{ nombre: "A", dias: 3 }] }] }, /mínimo y un máximo/);
    mal("x".repeat(600 * 1024), /demasiado grande/);
    expect(listarEspeciesPropias(db)).toEqual([]);
    // Una de serie entra como copia.
    expect(importarEspecies(JSON.stringify(bueno), db).creadas[0].especie.nombre).toBe("Gírgola (copia)");
  });

  it("una receta exportada lleva su especie por el nombre; si aquí no está, entra sin ella y se dice", () => {
    const e = guardarEspecie(HIERBABUENA, null, db);
    const r = guardarReceta(receta("De hierbabuena", { especie: e.clave }), null, db);
    const texto = JSON.stringify(archivoDeReceta(r, db));
    expect(importarReceta(texto, db)).toMatchObject({ sinEspecie: null, receta: { especie: e.clave } });
    eliminarEspecie(1, db);
    expect(importarReceta(texto, db)).toMatchObject({ sinEspecie: "Hierbabuena", receta: { especie: null, tipo: "planta" } });
    expect(importarReceta(JSON.stringify(archivoDeReceta(buscarReceta("predefinida:melena", db)!, db)), db).receta.especie).toBe("melena");
  });

  it("la copia de seguridad las lleva", () => {
    guardarEspecie(HIERBABUENA, null, db);
    const carpeta = mkdtempSync(path.join(tmpdir(), "setops-especies-"));
    try {
      const ruta = path.join(carpeta, "copia.db");
      volcarBase(db, ruta);
      const copia = abrirBaseDeDatos(ruta);
      expect(listarEspeciesPropias(copia)).toEqual(listarEspeciesPropias(db));
      copia.close();
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });
});

describe("acciones y página", () => {
  const pintar = async (parametros: Record<string, string> = {}) => renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve(parametros) }));

  it("guardar lee las filas de fase, salta las que están en blanco y, si falla, devuelve lo escrito", async () => {
    const campos = { nombre: "Rabanito", tipo: "brotes", fase_0_nombre: "Remojo", fase_0_dias_min: "1", fase_2_nombre: "Luz", fase_2_t_min: "18,5", fase_2_t_max: "22" };
    const r = await acciones.guardar(null, formulario(campos));
    expect(r).toMatchObject({ ok: true, ancla: "propia-1" });
    expect(listarEspeciesPropias(db)[0].fases).toEqual([
      fase("Remojo", { dias: { min: 1, max: 1 } }),
      fase("Luz", { temperatura: { min: 18.5, max: 22 } }),
    ]);
    const mal = await acciones.guardar(null, formulario({ ...campos, nombre: "Otro", fase_0_dias_min: "uno" }));
    expect(mal).toMatchObject({ ok: false, valores: { nombre: "Otro", fases: [{ dias_min: "uno" }, {}, { t_min: "18,5" }] } });
  });

  it("duplicar lleva a la copia con su formulario abierto; borrar ofrece deshacerlo", async () => {
    await expect(acciones.duplicar(formulario({ especie: "reishi" }))).rejects.toThrow("REDIRECT /recetas?editar-especie=1#propia-1");
    const html = await pintar({ "editar-especie": "1" });
    expect(html).toMatch(/<details(?=[^>]*data-plegable="propia-1")[^>]*open=""/);
    expect(html).toMatch(/<details(?=[^>]*data-editar-especie="1")[^>]*open=""/);
    expect(html).toContain('value="Reishi (copia)"');
    await acciones.borrar(formulario({ id: "1" }));
    expect(compartida.avisos).toEqual([{ texto: "Especie borrada.", deshacer: { tipo: "especie", id: 1 } }]);
  });

  it("solo las propias se editan, se descargan y se borran; todas se duplican", async () => {
    guardarEspecie(HIERBABUENA, null, db);
    const html = await pintar();
    expect(html.match(/data-duplicar-especie=/g)).toHaveLength(ESPECIES.length + 1);
    expect(html.match(/data-editar-especie=/g)).toHaveLength(1);
    expect(html).toContain('href="/especies/especies.json?especie=1"');
    expect(html).toContain("Crear una receta para esta especie");
    // El alta de receta para ella trae su especie elegida.
    const alta = await pintar({ panel: "nueva-receta", especie: "propia-1" });
    expect(alta).toMatch(/<option value="propia-1" selected="">Hierbabuena<\/option>/);
  });

  it("los paneles de alta y de importación se abren por la URL", async () => {
    expect(await pintar({ panel: "nueva-especie" })).toContain('data-formulario-especie="alta"');
    expect(await pintar({ panel: "importar-especies" })).toContain("data-importar-especies");
  });
});

describe("empezar un cultivo", () => {
  const paso = async (parametros: Record<string, string>) => renderToStaticMarkup(await NuevoCultivo({ searchParams: Promise.resolve(parametros) }));
  const opciones = (html: string) => [...html.matchAll(/data-especie-opcion="([^"]+)"/g)].map((m) => m[1]);
  const caja = () =>
    Number(
      db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:09', 'caja', 'x', 'manual')").run().lastInsertRowid,
    );

  it("enseña las especies del tipo elegido, y «Otra»", async () => {
    guardarEspecie(HIERBABUENA, null, db);
    const deSerie = (tipo: string) => ESPECIES.filter((e) => e.tipo === tipo).map((e) => e.clave);
    expect(opciones(await paso({ paso: "que" }))).toEqual([...deSerie("seta"), "otra"]);
    expect(opciones(await paso({ tipo: "planta" }))).toEqual([...deSerie("planta"), "propia-1", "otra"]);
    expect(opciones(await paso({ tipo: "brotes" }))).toEqual([...deSerie("brotes"), "otra"]);
    // Al cambiar de tipo, la que estaba elegida del otro no se queda escrita en «Otra».
    expect(await paso({ tipo: "planta", especie: "Pleurotus ostreatus" })).not.toContain("Pleurotus ostreatus");
  });

  it("propone la receta de una especie propia", async () => {
    const e = guardarEspecie(HIERBABUENA, null, db);
    const r = guardarReceta(receta("De hierbabuena", { especie: e.clave }), null, db);
    const html = await paso({ tipo: "planta", especie: "Hierbabuena", inicio: "2026-12-01", paso: "como" });
    expect(html).toMatch(new RegExp(`name="receta" checked="" value="${r.id}"|name="receta" value="${r.id}" checked=""`));
    expect(html).toContain("la de esta especie");
  });

  it("«Otra» se guarda como especie propia, del tipo del cultivo, salvo que se desmarque", async () => {
    const id = caja();
    const base = { estacion: String(id), nombre: "Lote", tipo: "planta", inicio: "2026-12-01", receta: "" };
    const resumen = { ...base, especie: "Menta", marca_gastos: "1", paso: "resumen" };
    expect(await paso(resumen)).toContain('data-resumen="especie-nueva"');
    expect(await paso({ ...resumen, marca_especie: "1" })).not.toContain('data-resumen="especie-nueva"');
    await expect(crearConAsistente(formulario({ ...base, especie: "Menta" }))).rejects.toThrow("REDIRECT /cultivos/1");
    expect(listarEspeciesPropias(db)).toMatchObject([{ nombre: "Menta", tipo: "planta" }]);
    // Desmarcada, o ya en el catálogo, no crea nada.
    await expect(crearConAsistente(formulario({ ...base, especie: "Tomillo", marca_especie: "1" }))).rejects.toThrow("REDIRECT /cultivos/2");
    expect(listarEspeciesPropias(db)).toHaveLength(1);
    db.exec("UPDATE estaciones SET plazas = 8");
    await expect(crearConAsistente(formulario({ ...base, especie: "menta" }))).rejects.toThrow("REDIRECT /cultivos/3");
    // El alta rápida, solo si se pide.
    await expect(crear(null, formulario({ ...base, especie: "Romero" }))).rejects.toThrow("REDIRECT /cultivos/4");
    expect(listarEspeciesPropias(db)).toHaveLength(1);
    await expect(crear(null, formulario({ ...base, especie: "Salvia", guardar_especie: "1" }))).rejects.toThrow("REDIRECT /cultivos/5");
    expect(listarEspeciesPropias(db).map((e) => e.nombre)).toEqual(["Menta", "Salvia"]);
    expect(listarCultivos({}, db).map((c) => c.especie).sort()).toEqual(["Menta", "Romero", "Salvia", "Tomillo", "menta"]);
  });
});
