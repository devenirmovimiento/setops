// El editor de recetas: las operaciones del editor visual sobre un borrador
// (src/lib/editor-receta.ts), lo que guarda (desde el editor y desde el formulario con
// transiciones), el duplicado de una receta para adaptarla y la página /recetas.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  anadirFase,
  cambiarFaseBorrador,
  cambiarTransicion,
  datosDeBorrador,
  moverFase,
  moverSalida,
  quitarFase,
  quitarTransicion,
  unirFases,
  type Borrador,
} from "@/lib/editor-receta";
import { RECETAS_PREDEFINIDAS, buscarReceta, duplicarReceta, guardarReceta, listarRecetasPropias, nombreDeCopia } from "@/lib/recetas";

const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  redirigido: null as string | null,
  aviso: null as { texto: string; error?: boolean } | null,
}));
vi.mock("@/lib/aviso-servidor", () => ({
  ponerAviso: async (aviso: { texto: string; error?: boolean }) => void (compartida.aviso = aviso),
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/recetas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (ruta: string) => {
    compartida.redirigido = ruta;
    throw new Error("NEXT_REDIRECT");
  },
}));

const { guardar, guardarDesdeEditor, duplicar } = await import("@/app/recetas/acciones");
const { default: Recetas } = await import("@/app/recetas/page");

const OLEADAS = RECETAS_PREDEFINIDAS.find((r) => r.id === "predefinida:girgola-oleadas")!;
const INCUBACION = "predefinido:incubacion";

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.redirigido = null;
  compartida.aviso = null;
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const base = (): Borrador => ({ nombre: "Prueba", descripcion: "", fases: [{ nombre: "Incubación", clase: "arranque", perfil: INCUBACION, dias: 14, tareas: [] }], transiciones: [] });
const oleadas = (): Borrador => ({ nombre: "Mis oleadas", descripcion: "", fases: OLEADAS.fases, transiciones: OLEADAS.transiciones });

describe("operaciones del editor", () => {
  it("añadir una fase después de otra la une por días; si ya sale por días, a mano", () => {
    const una = anadirFase(base(), INCUBACION, 0, 6, "seta");
    expect(una.fases.map((f) => [f.nombre, f.dias])).toEqual([
      ["Incubación", 14],
      ["Fase 2", 7],
    ]);
    expect(una.transiciones).toEqual([{ desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" }]);
    const dos = anadirFase(una, INCUBACION, 0, 6, "seta");
    expect(dos.fases[2].nombre).toBe("Fase 3");
    expect(dos.transiciones.map((t) => [t.desde, t.a, t.condicion])).toEqual([
      [0, 1, "dias"],
      [0, 2, "manual"],
    ]);
    // Sin fase de partida, suelta; con el máximo, nada.
    expect(anadirFase(base(), INCUBACION, null, 6, "seta").transiciones).toEqual([]);
    const lleno = base();
    expect(anadirFase(lleno, INCUBACION, 0, 1, "seta")).toBe(lleno);
  });

  it("una fase nueva propone su clase por su sitio y el tipo, y se puede cambiar", () => {
    const clases = (tipo: "seta" | "planta" | "propagacion") => {
      let b = base();
      for (let i = 0; i < 2; i++) b = anadirFase(b, INCUBACION, i, 6, tipo);
      return b.fases.map((f) => f.clase);
    };
    expect(clases("seta")).toEqual(["arranque", "produccion", "produccion"]);
    expect(clases("planta")).toEqual(["arranque", "crecimiento", "produccion"]);
    expect(clases("propagacion")).toEqual(["arranque", "crecimiento", "crecimiento"]);
    expect(cambiarFaseBorrador(base(), 0, { clase: "reposo" }).fases[0].clase).toBe("reposo");
    // Lo que manda el editor llega con su clase; sin ella, la pone la validación.
    expect(datosDeBorrador(cambiarFaseBorrador(base(), 0, { clase: "final" })).fases[0].clase).toBe("final");
    expect(datosDeBorrador({ fases: [{ nombre: "A" }] }).fases[0].clase).toBeUndefined();
  });

  it("quitar una fase se lleva sus transiciones y renumera las demás", () => {
    const sinReposo = quitarFase(oleadas(), 2);
    expect(sinReposo.fases.map((f) => f.nombre)).toEqual(["Incubación", "Fructificación", "Bloque agotado"]);
    expect(sinReposo.transiciones.map((t) => [t.desde, t.a, t.condicion, t.nombre])).toEqual([
      [0, 1, "dias", ""],
      [1, 2, "hito", "Terminar"],
      [1, 2, "manual", "Terminar ya"],
    ]);
    const una = base();
    expect(quitarFase(una, 0)).toBe(una);
  });

  it("mover una fase cambia su sitio, no sus uniones", () => {
    const movida = moverFase(oleadas(), 2, 1);
    expect(movida.fases.map((f) => f.nombre)).toEqual(["Incubación", "Fructificación", "Bloque agotado", "Reposo"]);
    expect(movida.transiciones.map((t) => `${movida.fases[t.desde].nombre}→${movida.fases[t.a].nombre}`)).toEqual(
      OLEADAS.transiciones.map((t) => `${OLEADAS.fases[t.desde].nombre}→${OLEADAS.fases[t.a].nombre}`),
    );
    const b = oleadas();
    expect(moverFase(b, 0, -1)).toBe(b);
  });

  it("unir dos fases: detrás de las otras salidas de la de origen, y nunca consigo misma ni repetida", () => {
    const b = oleadas();
    const unida = unirFases(b, 0, 3);
    expect(unida.transiciones[1]).toEqual({ desde: 0, a: 3, condicion: "manual", hito: null, max_vueltas: null, nombre: "" });
    expect(unirFases(b, 1, 1)).toBe(b);
    expect(unirFases(unida, 0, 3)).toBe(unida);
    expect(unirFases(b, 0, 9)).toBe(b);
  });

  it("cambiar una transición a hito propone una cosecha; dejar de serlo olvida el hito", () => {
    const b = unirFases(base(), 0, 0);
    const conDos = anadirFase(b, INCUBACION, 0, 6, "seta");
    const hito = cambiarTransicion(conDos, 0, { condicion: "hito" });
    expect(hito.transiciones[0].hito).toEqual({ tipo: "cosecha", marca: null });
    const conMarca = cambiarTransicion(hito, 0, { hito: { marca: "primordios" } });
    expect(conMarca.transiciones[0].hito).toEqual({ tipo: "cosecha", marca: "primordios" });
    expect(cambiarTransicion(conMarca, 0, { condicion: "manual" }).transiciones[0].hito).toBeNull();
    expect(cambiarTransicion(conMarca, 0, { max_vueltas: 3, nombre: "Otra" }).transiciones[0]).toMatchObject({ max_vueltas: 3, nombre: "Otra" });
    expect(quitarTransicion(conMarca, 0).transiciones).toEqual([]);
  });

  it("subir o bajar la prioridad de una salida solo la cambia entre las de su fase", () => {
    const b = oleadas();
    const subida = moverSalida(b, 3, -1);
    expect(subida.transiciones.map((t) => t.nombre)).toEqual(["", "Otra oleada", "Terminar ya", "Terminar", "Otra oleada"]);
    expect(moverSalida(b, 1, -1)).toBe(b);
    expect(moverSalida(b, 4, 1)).toBe(b);
    expect(cambiarFaseBorrador(b, 0, { nombre: "Colonización", dias: 12 }).fases[0]).toMatchObject({ nombre: "Colonización", dias: 12 });
  });

  it("lo que llega del navegador se queda en los campos que se conocen, con su tipo", () => {
    expect(datosDeBorrador({ nombre: 3, fases: [{ nombre: "A", dias: "7", extra: 1 }], transiciones: [{ desde: "0", a: 1, condicion: "dias" }] })).toEqual({
      nombre: "",
      descripcion: "",
      fases: [{ nombre: "A", perfil: "", dias: Number.NaN, tareas: [] }],
      transiciones: [{ desde: -1, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" }],
    });
    expect(datosDeBorrador(null)).toEqual({ nombre: "", descripcion: "", fases: [], transiciones: [] });
  });
});

const formulario = (campos: Record<string, string>) => {
  const datos = new FormData();
  for (const [k, v] of Object.entries(campos)) datos.set(k, v);
  return datos;
};

describe("guardar desde el editor", () => {
  it("guarda las fases y las transiciones tal cual; una lista se sigue viendo como lista", async () => {
    const r = await guardarDesdeEditor(null, formulario({ receta: JSON.stringify(oleadas()) }));
    expect(r).toMatchObject({ ok: true, mensaje: "Receta «Mis oleadas» guardada." });
    const [guardada] = listarRecetasPropias(db);
    expect(guardada.transiciones).toEqual(OLEADAS.transiciones);

    const lista = anadirFase(base(), "predefinido:girgola", 0, 6, "seta");
    lista.fases[1].dias = null;
    await guardarDesdeEditor(null, formulario({ receta: JSON.stringify({ ...lista, nombre: "Lista" }) }));
    expect(buscarReceta(`propia:2`, db)).toMatchObject({ nombre: "Lista", transiciones: [{ desde: 0, a: 1, condicion: "dias" }] });

    // Con id, edita esa.
    const editada = await guardarDesdeEditor(null, formulario({ id: "1", receta: JSON.stringify(quitarFase(oleadas(), 2)) }));
    expect(editada).toMatchObject({ ok: true, mensaje: "Cambios guardados." });
    expect(buscarReceta("propia:1", db)!.fases).toHaveLength(3);
  });

  it("devuelve el error de la validación, y no guarda nada", async () => {
    const suelta = anadirFase(base(), INCUBACION, null, 6, "seta");
    expect(await guardarDesdeEditor(null, formulario({ receta: JSON.stringify(suelta) }))).toMatchObject({
      ok: false,
      mensaje: "No se llega a la fase 2 («Fase 2») desde la primera fase: dale una entrada.",
    });
    expect(await guardarDesdeEditor(null, formulario({ receta: "{no es json" }))).toMatchObject({ ok: false, mensaje: /No ha llegado la receta/ });
    expect(listarRecetasPropias(db)).toEqual([]);
  });
});

describe("guardar con el formulario y sus transiciones", () => {
  const fases = {
    nombre: "Con rama",
    fase_nombre_0: "Incubación",
    fase_perfil_0: INCUBACION,
    fase_dias_0: "14",
    // La fila 1 en blanco no cuenta: la 2 es la segunda fase.
    fase_nombre_2: "Fructificación",
    fase_perfil_2: "predefinido:girgola",
    fase_nombre_3: "Fin",
    fase_perfil_3: INCUBACION,
  };

  it("cada fila une dos filas de fase; las de fase en blanco no cuentan", async () => {
    const r = await guardar(
      null,
      formulario({
        ...fases,
        tr_0_desde: "0",
        tr_0_a: "2",
        tr_0_condicion: "dias",
        tr_1_desde: "2",
        tr_1_a: "3",
        tr_1_condicion: "hito",
        tr_1_hito_tipo: "",
        tr_1_hito_marca: "agotado",
        tr_1_nombre: "Terminar",
        tr_2_desde: "2",
        tr_2_a: "0",
        tr_2_condicion: "manual",
        tr_2_vueltas: "2",
      }),
    );
    expect(r).toMatchObject({ ok: true });
    expect(listarRecetasPropias(db)[0].transiciones).toEqual([
      { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
      { desde: 1, a: 2, condicion: "hito", hito: { tipo: null, marca: "agotado" }, max_vueltas: null, nombre: "Terminar" },
      { desde: 1, a: 0, condicion: "manual", hito: null, max_vueltas: 2, nombre: "" },
    ]);
  });

  it("sin transiciones es una lista, y una que va a una fila en blanco se rechaza con lo escrito", async () => {
    expect(await guardar(null, formulario({ ...fases, fase_dias_2: "7" }))).toMatchObject({ ok: true });
    expect(listarRecetasPropias(db)[0].transiciones.map((t) => [t.desde, t.a])).toEqual([
      [0, 1],
      [1, 2],
    ]);
    const mal = await guardar(null, formulario({ ...fases, nombre: "Otra", tr_0_desde: "0", tr_0_a: "1", tr_0_condicion: "manual" }));
    expect(mal).toMatchObject({ ok: false, mensaje: "La transición 1 tiene que salir de una fase y llegar a otra, y las dos con nombre." });
    expect(mal.valores!.transiciones![0]).toMatchObject({ desde: "0", a: "1", condicion: "manual" });
  });

  it("una receta con ramas ya se puede editar con el formulario aunque cambie su número de fases", async () => {
    const propia = guardarReceta({ nombre: "Oleadas propias", fases: OLEADAS.fases, transiciones: OLEADAS.transiciones }, null, db);
    const r = await guardar(
      null,
      formulario({
        id: propia.id.split(":")[1],
        nombre: "Oleadas propias",
        fase_nombre_0: "Incubación",
        fase_perfil_0: INCUBACION,
        fase_dias_0: "14",
        fase_nombre_1: "Fructificación",
        fase_perfil_1: "predefinido:girgola",
        tr_0_desde: "0",
        tr_0_a: "1",
        tr_0_condicion: "dias",
      }),
    );
    expect(r).toMatchObject({ ok: true });
    expect(buscarReceta(propia.id, db)!.fases).toHaveLength(2);
  });
});

describe("duplicar una receta", () => {
  it("copia una predefinida con sus fases, tareas y ramas, con un nombre libre", () => {
    const copia = duplicarReceta(OLEADAS.id, db);
    expect(copia).toMatchObject({ nombre: "Gírgola por oleadas (copia)", propia: true, transiciones: OLEADAS.transiciones });
    expect(copia.fases).toEqual(OLEADAS.fases);
    expect(duplicarReceta(OLEADAS.id, db).nombre).toBe("Gírgola por oleadas (copia 2)");
    // Una lineal sigue siendo lineal.
    expect(duplicarReceta("predefinida:girgola", db).transiciones).toEqual(RECETAS_PREDEFINIDAS[0].transiciones);
    expect(() => duplicarReceta("propia:99", db)).toThrow(/ya no existe/);
  });

  it("el nombre de la copia no pasa del largo máximo", () => {
    expect(nombreDeCopia("x".repeat(60), [])).toBe(`${"x".repeat(52)} (copia)`);
    expect(nombreDeCopia("A", ["a (copia)", "A (copia 2)"])).toBe("A (copia 3)");
  });

  it("la acción lleva a la copia con su editor abierto", async () => {
    await expect(duplicar(formulario({ receta: OLEADAS.id }))).rejects.toThrow("NEXT_REDIRECT");
    expect(compartida.redirigido).toBe("/recetas?editar=1#receta-propia-1");
    expect(compartida.aviso).toBeNull();
    // Una que ya no existe: vuelve a las propias y lo dice.
    await expect(duplicar(formulario({ receta: "propia:99" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(compartida.redirigido).toBe("/recetas#propias");
    expect(compartida.aviso).toEqual({ texto: "No se ha duplicado la receta: Esa receta ya no existe.", error: true });
  });
});

describe("página /recetas", () => {
  const pintar = async (parametros: Record<string, string> = {}) => renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve(parametros) }));
  /** El HTML de la ficha de una receta: hasta la siguiente ficha o el final de su sección. */
  const tarjeta = (html: string, nombre: string) =>
    html
      .split(/<li id="[^"]+"[^>]*?\sdata-receta="/)
      .find((x) => x.startsWith(`${nombre}"`))
      ?.split("</section>")[0] ?? "";

  it("cada predefinida se puede duplicar, con su vista previa; la de oleadas, con su dibujo", async () => {
    const html = await pintar();
    expect(html.match(/<form[^>]*data-duplicar-receta/g)).toHaveLength(RECETAS_PREDEFINIDAS.length);
    const oleadas = tarjeta(html, "Gírgola por oleadas");
    expect(oleadas).toContain('data-flujo="predefinida:girgola-oleadas"');
    expect(oleadas).toContain('data-vueltas="si"');
    expect(oleadas).toContain("Crear una receta a partir de esta");
    // «Descargar», un enlace normal al archivo JSON de la receta (src/lib/recetas-archivo.ts).
    expect(oleadas).toMatch(/<a href="\/recetas\/predefinida-girgola-oleadas\/receta.json"[^>]*download="setops-receta-girgola-por-oleadas.json"/);
    expect(oleadas).toContain('href="/cultivos/nuevo?especie=G%C3%ADrgola&amp;receta=predefinida%3Agirgola-oleadas"');
    // Las lineales, sin dibujo (su lista se lee bien).
    expect(tarjeta(html, "Gírgola")).not.toContain("data-flujo=");
    expect(html.match(/<details[^>]*data-previa-de=/g)).toHaveLength(RECETAS_PREDEFINIDAS.length);
  });

  it("la vista previa pedida se abre con su fecha y marca dónde espera", async () => {
    const html = await pintar({ previa: OLEADAS.id, desde: "2026-12-07" });
    const oleadas = tarjeta(html, "Gírgola por oleadas");
    expect(oleadas).toMatch(/<details[^>]*open="" data-previa-de="Gírgola por oleadas">/);
    expect(oleadas).toContain('value="2026-12-07"');
    expect(oleadas).toMatch(/7 dic 2026<\/span> <strong>Incubación<\/strong>/);
    expect(oleadas).toMatch(/21 dic 2026<\/span> <strong>Fructificación<\/strong>/);
    expect(oleadas).toContain("espera un hito o una decisión");
    expect(oleadas).toContain("hasta la cosecha o hasta pasarla a mano");
    // Las demás, plegadas y con hoy.
    expect(tarjeta(html, "Gírgola")).toMatch(/<details(?![^>]*open)[^>]*data-previa-de="Gírgola">/);
  });

  it("una propia se edita con el editor visual o con el formulario, que trae sus transiciones", async () => {
    duplicarReceta(OLEADAS.id, db);
    const html = await pintar({ editar: "1" });
    // La copia usa el perfil de la gírgola: va con ella, cuya sección se pinta abierta.
    expect(html).toMatch(/<details(?=[^>]*data-plegable="girgola")[^>]*open=""/);
    expect(html).toMatch(/<section id="girgola" data-especie="Gírgola">[\s\S]*?data-receta="Gírgola por oleadas \(copia\)"/);
    const propia = tarjeta(html, "Gírgola por oleadas (copia)");
    expect(propia).toMatch(/<details[^>]*open="" data-editar-receta="1">/);
    // Sin JavaScript (como lo pinta el servidor), el editor visual solo avisa.
    expect(propia).toContain("data-editor-sin-js");
    expect(propia).toContain("Editar con el formulario (sin arrastrar)");
    expect(propia).toMatch(/<details[^>]*open="" data-transiciones-receta="true">/);
    expect(propia).toContain("Transiciones: ramas y vueltas (5)");
    expect(propia).toMatch(/name="tr_1_hito_tipo"[^>]*>[\s\S]*?<option value="cosecha" selected="">/);
    expect(await pintar()).not.toMatch(/data-editar-receta="1" open/);
  });

  it("una nueva, en el panel derecho: editor visual y, como alternativa, el formulario con las transiciones plegadas", async () => {
    // Cerrado, el alta no está en la página: la abre el botón de la cabecera (y el del estado vacío).
    const cerrada = await pintar();
    expect(cerrada).not.toMatch(/<aside[^>]*data-panel=/);
    expect(cerrada).not.toContain('id="nueva"');
    const acciones = /<div[^>]*data-cabecera-acciones="true">[\s\S]*?<\/div>/.exec(cerrada)?.[0] ?? "";
    const boton = /<a([^>]*)>Nueva receta<\/a>/.exec(acciones)?.[1] ?? "";
    expect(boton).toContain('href="/recetas?panel=nueva-receta"');
    expect(boton).toContain('data-abre-panel="nueva-receta"');
    expect(cerrada).toMatch(/<a[^>]*href="\/recetas\?panel=nueva-receta"[^>]*>Crear una receta<\/a>/);
    // Es una subsección de Cultivos: lleva sus pestañas con «Especies y recetas» marcada.
    expect(cerrada).toMatch(/<li data-pestana="recetas"><a aria-current="page" href="\/recetas">Especies y recetas<\/a>/);
    const html = await pintar({ panel: "nueva-receta" });
    expect(html).toMatch(/<aside[^>]*data-panel="nueva-receta"/);
    expect(html).toContain('<h2 id="panel-derecho-titulo">Nueva receta</h2>');
    // «Importar una receta», al lado: otro panel derecho con el formulario del archivo.
    expect(acciones).toMatch(/<a (?=[^>]*data-abre-panel="importar-receta")(?=[^>]*href="\/recetas\?panel=importar-receta")[^>]*>Importar una receta<\/a>/);
    const importar = await pintar({ panel: "importar-receta" });
    expect(importar).toMatch(/<aside[^>]*data-panel="importar-receta"/);
    expect(importar).toMatch(/<input id="importar-receta-archivo" type="file" accept=".json,application\/json" required="" name="archivo"\/>/);
    const nueva = /<aside[^>]*data-panel=[\s\S]*?<\/aside>/.exec(html)?.[0] ?? "";
    expect(nueva).toContain("data-editor-sin-js");
    expect(nueva).toContain("Crearla con el formulario (sin arrastrar)");
    expect(nueva).toMatch(/<details(?![^>]*open)[^>]*data-transiciones-receta="true">/);
    expect(nueva.match(/name="tr_\d+_desde"/g)).toHaveLength(8);
  });
});
