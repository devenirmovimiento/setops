// Vistas (web/README.md, «Vistas»; src/lib/vistas.ts, vistas-claves.ts y vistas-estado.ts):
// los datos (las dos de fábrica, crear, renombrar, duplicar, borrar, «Todo» que no se edita),
// las claves por patrón de página, que lo oculto no se pinta (ni en `Seccion` ni en las
// pestañas), que borrar la vista en uso vuelve a «Por defecto», el cambio de vista por GET y
// que toda página con cabecera carga la vista.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { createElement, type ReactNode } from "react";
import { DatabaseSync as BaseSqlite } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `cache()` de React solo guarda en el servidor de Next; aquí, una vez por test (se vacía en
// `beforeEach`), como si fuera una petición.
const compartida = vi.hoisted(() => ({
  cacheadas: [] as Map<unknown, unknown>[],
  db: null as DatabaseSync | null,
  cookies: new Map<string, string>(),
  borradas: [] as string[],
  puestas: [] as string[],
}));
vi.mock("react", async (original) => {
  const r = await original<typeof import("react")>();
  return {
    ...r,
    cache: <A extends unknown[], R>(f: (...a: A) => R) => {
      const m = new Map<unknown, unknown>();
      compartida.cacheadas.push(m);
      return (...a: A): R => {
        if (!m.has("v")) m.set("v", f(...a));
        return m.get("v") as R;
      };
    },
  };
});
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (compartida.cookies.has(n) ? { name: n, value: compartida.cookies.get(n)! } : undefined),
    set: (n: string, v: string) => {
      compartida.cookies.set(n, v);
      compartida.puestas.push(n);
    },
    delete: (n: string) => {
      compartida.cookies.delete(n);
      compartida.borradas.push(n);
    },
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }),
}));

const { abrirBaseDeDatos } = await import("@/lib/db");
const migraciones = await import("@/lib/db/migraciones");
const vistas = await import("@/lib/vistas");
const claves = await import("@/lib/vistas-claves");
const estado = await import("@/lib/vistas-estado");
const { Seccion, Ayuda, Explicacion } = await import("@/app/componentes/compartidos");
const { CabeceraSeccion } = await import("@/app/componentes/cabecera-seccion");
const { SeccionPlegable } = await import("@/app/componentes/seccion-plegable");
const { Bloque, claveBloque } = await import("@/app/componentes/bloque");

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  compartida.borradas = [];
  compartida.puestas = [];
  for (const m of compartida.cacheadas) m.clear();
});
afterEach(() => db.close());

describe("datos", () => {
  it("la migración 41 deja «Todo» y «Por defecto», sin nada oculto", () => {
    expect(vistas.listarVistas(db).map((v) => [v.nombre, v.tipo])).toEqual([
      ["Todo", "todo"],
      ["Por defecto", "defecto"],
    ]);
    expect(vistas.ocultosDe(vistas.vistaFija("defecto", db), db).size).toBe(0);
  });

  it("en una instalación nueva, «Por defecto» pliega las explicaciones y «Todo» las enseña abiertas", () => {
    const todo = vistas.vistaFija("todo", db);
    const defecto = vistas.vistaFija("defecto", db);
    expect(defecto.explicaciones).toBe("plegadas");
    expect(claves.plegaExplicaciones(defecto)).toBe(true);
    // «Todo» nunca pliega, diga lo que diga su fila.
    db.prepare("UPDATE vistas SET explicaciones = 'plegadas' WHERE id = ?").run(todo.id);
    expect(claves.plegaExplicaciones(vistas.vistaFija("todo", db))).toBe(false);
    expect(() => vistas.ponerExplicaciones(todo.id, "abiertas", db)).toThrow(/no se edita/);
    // Si faltara «Por defecto» (una base tocada a mano), vuelve como de fábrica.
    db.prepare("DELETE FROM vistas WHERE tipo = 'defecto'").run();
    expect(vistas.vistaFija("defecto", db).explicaciones).toBe("plegadas");
  });

  it("la migración 44 no pisa una vista ya editada: la «Por defecto» que ocultaba algo sigue con las explicaciones abiertas", () => {
    const { aplicarMigraciones, MIGRACIONES } = migraciones;
    const crear = (ocultar: string[]) => {
      const vieja = new BaseSqlite(":memory:");
      aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 44));
      for (const clave of ocultar) vieja.prepare("INSERT INTO vistas_ocultos (vista_id, clave) VALUES (2, ?)").run(clave);
      vieja.prepare("INSERT INTO vistas (nombre, tipo, creada_en) VALUES ('Mía', 'propia', 0)").run();
      aplicarMigraciones(vieja);
      return vieja;
    };
    const editada = crear(["seccion:estacion/ahora/pausa#explicacion"]);
    expect(vistas.vistaFija("defecto", editada).explicaciones).toBe("abiertas");
    // Lo que ocultaba, intacto.
    expect([...vistas.ocultosDe(vistas.vistaFija("defecto", editada), editada)]).toEqual(["seccion:estacion/ahora/pausa#explicacion"]);
    expect(vistas.listarVistas(editada).find((v) => v.nombre === "Mía")?.explicaciones).toBe("abiertas");
    editada.close();
    const sinTocar = crear([]);
    expect(vistas.vistaFija("defecto", sinTocar).explicaciones).toBe("plegadas");
    sinTocar.close();
  });

  it("cambiar las explicaciones de una vista no toca lo que oculta; duplicar copia el modo, y una nueva sin origen nace plegada", () => {
    const defecto = vistas.vistaFija("defecto", db);
    vistas.ponerOculto(defecto.id, "nav:actividad", true, db);
    expect(vistas.ponerExplicaciones(defecto.id, "abiertas", db).explicaciones).toBe("abiertas");
    expect([...vistas.ocultosDe(defecto, db)]).toEqual(["nav:actividad"]);
    expect(vistas.crearVista("Copia", defecto.id, db).explicaciones).toBe("abiertas");
    expect(vistas.crearVista("De todo", vistas.vistaFija("todo", db).id, db).explicaciones).toBe("abiertas");
    expect(vistas.crearVista("Nueva", null, db).explicaciones).toBe("plegadas");
    expect(claves.leerModoExplicaciones("plegadas")).toBe("plegadas");
    for (const otro of ["", "abiertas", "PLEGADAS", null]) expect(claves.leerModoExplicaciones(otro)).toBe("abiertas");
  });

  it("crear, renombrar, duplicar (copia lo oculto) y borrar una vista propia", () => {
    const defecto = vistas.vistaFija("defecto", db);
    vistas.ponerOculto(defecto.id, "nav:actividad", true, db);
    const propia = vistas.crearVista("  Solo   lo diario ", defecto.id, db);
    expect(propia).toMatchObject({ nombre: "Solo lo diario", tipo: "propia" });
    expect([...vistas.ocultosDe(propia, db)]).toEqual(["nav:actividad"]);
    // La copia es independiente.
    vistas.ponerOculto(propia.id, "pestana:estacion/diagnostico", true, db);
    expect(vistas.ocultosDe(defecto, db).size).toBe(1);
    expect(vistas.renombrarVista(propia.id, "Diario", db).nombre).toBe("Diario");
    expect(() => vistas.crearVista("diario", null, db)).toThrow(/Ya hay una vista/);
    expect(() => vistas.crearVista("   ", null, db)).toThrow(vistas.ErrorVista);
    expect(() => vistas.crearVista("x".repeat(41), null, db)).toThrow(vistas.ErrorVista);
    vistas.borrarVista(propia.id, db);
    expect(vistas.buscarVista(propia.id, db)).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM vistas_ocultos WHERE vista_id = ?").get(propia.id)).toEqual({ n: 0 });
  });

  it("«Todo» no se edita, no se renombra ni se borra; «Por defecto» se edita pero no se renombra ni se borra", () => {
    const todo = vistas.vistaFija("todo", db);
    const defecto = vistas.vistaFija("defecto", db);
    expect(() => vistas.ponerOculto(todo.id, "nav:actividad", true, db)).toThrow(/no se edita/);
    expect(() => vistas.alternarOculto(todo.id, "nav:actividad", db)).toThrow(/no se edita/);
    expect(() => vistas.restablecerVista(todo.id, db)).toThrow(/no se edita/);
    for (const v of [todo, defecto]) {
      expect(() => vistas.renombrarVista(v.id, "Otra", db)).toThrow(/de fábrica/);
      expect(() => vistas.borrarVista(v.id, db)).toThrow(/de fábrica/);
    }
    expect(vistas.alternarOculto(defecto.id, "nav:actividad", db)).toBe(true);
    expect(vistas.alternarOculto(defecto.id, "nav:actividad", db)).toBe(false);
    // Aunque la tabla tuviera algo para «Todo», no oculta nada.
    db.prepare("INSERT INTO vistas_ocultos (vista_id, clave) VALUES (?, 'nav:actividad')").run(todo.id);
    expect(vistas.ocultosDe(todo, db).size).toBe(0);
    // Duplicar «Todo» empieza sin nada oculto.
    expect(vistas.ocultosDe(vistas.crearVista("Copia", todo.id, db), db).size).toBe(0);
  });

  it("solo guarda claves válidas", () => {
    const defecto = vistas.vistaFija("defecto", db);
    for (const mala of ["", "actividad", "nav:", "seccion:Estacion/x", "seccion:a/b#otra", "pestana:a b", "x:y"]) {
      expect(() => vistas.ponerOculto(defecto.id, mala, true, db), mala).toThrow(vistas.ErrorVista);
    }
  });

  it("la cookie del navegador: la vista que dice, o «Por defecto» si falta, está mal o se borró", () => {
    const propia = vistas.crearVista("Mía", null, db);
    expect(vistas.resolverVista(String(propia.id), db).nombre).toBe("Mía");
    for (const c of [undefined, "", "abc", "99999", "1; drop"]) expect(vistas.resolverVista(c, db).tipo, String(c)).toBe("defecto");
    vistas.borrarVista(propia.id, db);
    expect(vistas.resolverVista(String(propia.id), db).tipo).toBe("defecto");
  });
});

describe("claves", () => {
  it("la barra enseña el desplegable solo si hay vistas que elegir", () => {
    const defecto = { tipo: "defecto" } as const;
    const todo = { tipo: "todo" } as const;
    const propia = { tipo: "propia" } as const;
    expect(claves.hayVistasQueElegir([todo, defecto], defecto, 0)).toBe(false);
    // Con algo oculto, «Todo» lo enseña; y desde «Todo» hay que poder volver.
    expect(claves.hayVistasQueElegir([todo, defecto], defecto, 1)).toBe(true);
    expect(claves.hayVistasQueElegir([todo, defecto], todo, 0)).toBe(true);
    expect(claves.hayVistasQueElegir([todo, defecto, propia], defecto, 0)).toBe(true);
  });

  it("el ámbito de una página es su patrón, sin lo concreto", () => {
    const casos: Record<string, string> = {
      "/": "inicio",
      "/inicio": "inicio",
      "/estaciones/3": "estacion/ahora",
      "/estaciones/12/historico?rango=7d": "estacion/historico",
      "/estaciones/3/composicion/armado": "estacion/composicion/armado",
      "/cultivos/7": "cultivo/resumen",
      "/cultivos/7/diario#anotacion-3": "cultivo/diario",
      "/cultivos": "cultivos/en-curso",
      "/cultivos/todos": "cultivos/todos",
      "/flujo": "cultivos/flujo",
      "/recetas": "cultivos/recetas",
      "/perfiles": "cultivos/perfiles",
      "/sistema": "sistema/ajustes",
      "/sistema/vistas": "sistema/vistas",
      "/referencia/cableado": "sistema/cableado",
      "/inventario/4": "inventario/insumo",
      "/reglas/2": "reglas/regla",
      "/tareas": "tareas",
    };
    for (const [ruta, ambito] of Object.entries(casos)) expect(claves.ambitoDeRuta(ruta), ruta).toBe(ambito);
  });

  it("secciones, partes, pestañas y la barra", () => {
    const c = claves.claveSeccion("estacion/ahora", "pausa");
    expect(c).toBe("seccion:estacion/ahora/pausa");
    expect(claves.claveParte(c, "explicacion")).toBe("seccion:estacion/ahora/pausa#explicacion");
    expect(claves.clavePestana("/estaciones/5/diagnostico")).toBe("pestana:estacion/diagnostico");
    expect(claves.claveNav("actividad")).toBe("nav:actividad");
    expect(claves.claveGrupoNav("gestion")).toBe("nav:grupo-gestion");
    for (const v of [c, claves.claveParte(c, "datos"), "pestana:estacion/diagnostico", "nav:estacion-3", "nav:grupo-gestion"]) {
      expect(claves.esClaveValida(v), v).toBe(true);
    }
    const ocultos = new Set([claves.claveParte(c, "explicacion"), "nav:grupo-gestion"]);
    expect(claves.visibilidad(ocultos, c)).toEqual({ seccion: true, datos: true, explicacion: false });
    expect(claves.visibilidad(ocultos, null)).toEqual({ seccion: true, datos: true, explicacion: true });
    expect(claves.navOculta(ocultos, "sistema", "gestion")).toBe(true);
    expect(claves.navOculta(ocultos, "tareas", "dia")).toBe(false);
  });

  it("el enlace de «Editar vista» conserva los parámetros, y la vuelta tras cambiar de vista es de esta web", () => {
    expect(claves.enlaceEditarVista("/estaciones/3/historico?rango=7d", true)).toBe("/estaciones/3/historico?rango=7d&editar-vista=1");
    expect(claves.enlaceEditarVista("/x?editar-vista=1&panel=a", false)).toBe("/x?panel=a");
    expect(claves.editandoEn("editar-vista=1")).toBe(true);
    expect(claves.editandoEn("editar-vista=0")).toBe(false);
    expect(claves.rutaDeVuelta("/cultivos?x=1")).toBe("/cultivos?x=1");
    for (const malo of ["https://otra.web/", "//otra.web", "/\\otra", "javascript:alert(1)", null]) expect(claves.rutaDeVuelta(malo)).toBe("/");
  });
});

/** Deja la vista de la «petición» como la dejaría `cargarVista` en una página con ese ámbito. */
function conVista(ocultos: string[], opciones: { editando?: boolean; tipo?: "todo" | "defecto"; url?: string; plegar?: boolean } = {}) {
  const v = vistas.vistaFija(opciones.tipo ?? "defecto", db);
  const url = opciones.url ?? "/estaciones/3";
  estado.fijarEstadoVista({
    cargado: true,
    vista: v,
    vistas: vistas.listarVistas(db),
    ocultos: new Set(ocultos),
    editando: opciones.editando ?? false,
    editable: v.tipo !== "todo",
    plegarExplicaciones: opciones.plegar ?? false,
    ambito: claves.ambitoDeRuta(url),
    url,
  });
}

const pintar = (nodo: ReactNode) => renderToStaticMarkup(createElement("div", null, nodo));
const seccion = () =>
  pintar(
    createElement(
      Seccion,
      { id: "pausa", titulo: "Pausa", ayuda: createElement(Ayuda, null, "Cómo leerla") },
      createElement("p", { "data-datos": "" }, "Los datos"),
    ),
  );

describe("lo oculto no se pinta", () => {
  it("sin vista cargada (un test, el catálogo) se pinta todo, como siempre", () => {
    expect(seccion()).toContain("Cómo leerla");
    expect(seccion()).toContain("Los datos");
  });

  it("la explicación, los datos o la sección entera", () => {
    conVista(["seccion:estacion/ahora/pausa#explicacion"]);
    expect(seccion()).not.toContain("Cómo leerla");
    expect(seccion()).toContain("Los datos");
    conVista(["seccion:estacion/ahora/pausa#datos"]);
    expect(seccion()).toContain("Cómo leerla");
    expect(seccion()).not.toContain("Los datos");
    conVista(["seccion:estacion/ahora/pausa"]);
    expect(seccion()).toBe("<div></div>");
    // Otra página (otro ámbito) no se entera.
    conVista(["seccion:estacion/ahora/pausa"], { url: "/estaciones/3/configuracion" });
    expect(seccion()).toContain("Pausa");
    expect(estado.seccionOculta("pausa")).toBe(false);
    conVista(["seccion:estacion/ahora/pausa"]);
    expect(estado.seccionOculta("pausa")).toBe(true);
  });

  it("con las explicaciones plegadas, la ayuda va tras el «?» del título, en el HTML (sin JavaScript) y en su sitio", () => {
    conVista([], { plegar: true });
    const html = seccion();
    expect(html).toContain("data-ayuda-plegable");
    expect(html).toMatch(
      /<details[^>]* data-interruptor-ayuda=""><summary aria-controls="pausa-explicacion"><span[^>]* aria-hidden="true">\?<\/span><span[^>]*>Explicación de «Pausa»<\/span><\/summary><\/details>/,
    );
    // El «?» va en la fila del título; la explicación, entera, justo debajo y antes de los datos.
    expect(html).toMatch(/<h2>Pausa<\/h2><details[^>]* data-interruptor-ayuda/);
    expect(html).toMatch(/<div[^>]* id="pausa-explicacion" data-ayuda-plegable=""><p[^>]*>Cómo leerla<\/p><\/div><p data-datos="">/);
    // Oculta en la vista, ni «?»; sin ayuda, tampoco.
    conVista(["seccion:estacion/ahora/pausa#explicacion"], { plegar: true });
    expect(seccion()).not.toContain("data-interruptor-ayuda");
    expect(pintar(createElement(Seccion, { id: "pausa", titulo: "Pausa" }, "datos"))).not.toContain("data-interruptor-ayuda");
    // Sin plegar (la vista «Todo», o una que las tiene abiertas), como siempre.
    conVista([], { plegar: false });
    expect(seccion()).not.toContain("data-interruptor-ayuda");
    expect(seccion()).toContain("Cómo leerla");
    // Al editar la vista, abierta, para ver su casilla.
    conVista([], { plegar: true, editando: true });
    expect(seccion()).not.toContain("data-interruptor-ayuda");
    expect(seccion()).toContain("Cómo leerla");
  });

  it("una sección sin título a la vista lleva el «?» con texto", () => {
    conVista([], { plegar: true });
    const html = pintar(createElement(Seccion, { id: "intro", titulo: "Sobre esto", tituloSoloLector: true, ayuda: createElement(Ayuda, null, "Qué es") }));
    expect(html).toContain('aria-hidden="true">?</span><span>Cómo funciona</span>');
    expect(html).toContain("Qué es");
  });

  it("una explicación de un bloque (`Explicacion`) va siempre en el HTML, con su «?»: la vista del <html> decide si se pliega", () => {
    const html = pintar(createElement(Explicacion, { resumen: "Cómo se reparte" }, createElement("p", null, "El detalle")));
    expect(html).toMatch(/<div[^>]* data-explicacion=""><details[^>]* data-interruptor-ayuda="">/);
    expect(html).toContain("<span>Cómo se reparte</span>");
    expect(html).toMatch(/<\/details><div[^>]*><p>El detalle<\/p><\/div><\/div>/);
  });

  it("al editar, todo sale con sus casillas y lo oculto marcado", () => {
    conVista(["seccion:estacion/ahora/pausa#explicacion"], { editando: true });
    const html = seccion();
    expect(html).toContain('data-casilla-vista="seccion:estacion/ahora/pausa"');
    expect(html).toMatch(/aria-pressed="false"[^>]*data-casilla-vista="seccion:estacion\/ahora\/pausa#explicacion"/);
    expect(html).toContain('data-vista-oculto="explicacion"');
    expect(html).toContain("Cómo leerla");
  });

  it("«Todo» no se edita: sin casillas, con la franja que ofrece «Por defecto» o una vista nueva", () => {
    conVista([], { editando: true, tipo: "todo" });
    expect(seccion()).not.toContain("data-casilla-vista");
    const cabecera = pintar(createElement(CabeceraSeccion, { titulo: "caja1", pestanas: [], actual: undefined }));
    expect(cabecera).toContain('data-franja-vista="todo"');
    expect(cabecera).toContain("/vistas/usar?id=defecto");
  });

  it("las pestañas ocultas no salen (salvo la de la página), y «Editar vista» está en la cabecera", () => {
    const pestanas = [
      { id: "ahora", titulo: "Ahora", href: "/estaciones/3" },
      { id: "historico", titulo: "Histórico", href: "/estaciones/3/historico" },
      { id: "diagnostico", titulo: "Diagnóstico", href: "/estaciones/3/diagnostico" },
    ];
    conVista(["pestana:estacion/diagnostico", "pestana:estacion/ahora"]);
    const html = pintar(createElement(CabeceraSeccion, { titulo: "caja1", pestanas, actual: "ahora" }));
    expect(html).toContain('data-pestana="ahora"');
    expect(html).toContain('data-pestana="historico"');
    expect(html).not.toContain('data-pestana="diagnostico"');
    // Va en el menú del «⋯», un `popover` que se abre sin JavaScript.
    const menu = /<div[^>]*id="menu-cabecera"[^>]*popover="auto"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "";
    expect(menu).toContain('href="/estaciones/3?editar-vista=1"');
    expect(html).toMatch(/<button[^>]*popovertarget="menu-cabecera"/i);
    // Un ejemplo del catálogo (nivel 2) no obedece a la vista.
    expect(pintar(createElement(CabeceraSeccion, { titulo: "x", pestanas, actual: "ahora", nivel: 2 }))).toContain('data-pestana="diagnostico"');
  });

  it("un bloque repetido con título se oculta por su clave, y sin vista se pinta como una <section> con su título", () => {
    expect(claveBloque("version", "0.4.1")).toBe("version-0-4-1");
    expect(claveBloque("grupo", "Anotaciones del día")).toBe("grupo-anotaciones-del-dia");
    expect(claveBloque("dia", "2026-12-08")).toBe("dia-2026-12-08");
    const bloque = (clave: string) =>
      pintar(
        createElement(
          Bloque,
          { clave, titulo: "Gírgola", nivel: 3, idTitulo: "t-1", "data-carril": "Gírgola" },
          createElement("p", null, "Sus fases"),
        ),
      );
    expect(bloque("carril-3")).toBe(
      '<div><section aria-labelledby="t-1" data-carril="Gírgola"><h3 id="t-1">Gírgola</h3><p>Sus fases</p></section></div>',
    );
    conVista(["seccion:cultivos/flujo/carril-3"], { url: "/flujo" });
    expect(bloque("carril-3")).toBe("<div></div>");
    expect(bloque("carril-4")).toContain("Sus fases");
    conVista(["seccion:cultivos/flujo/carril-3"], { url: "/flujo", editando: true });
    expect(bloque("carril-3")).toContain('data-casilla-vista="seccion:cultivos/flujo/carril-3"');
  });

  it("una sección plegada oculta no pinta ni su <details>", () => {
    conVista(["seccion:estacion/ahora/esquema"]);
    expect(pintar(SeccionPlegable({ id: "esquema", titulo: "Esquema", children: "dentro" }))).toBe("<div></div>");
    conVista(["seccion:estacion/ahora/esquema"], { editando: true });
    expect(pintar(SeccionPlegable({ id: "esquema", titulo: "Esquema", children: "dentro" }))).toContain("<details");
  });
});

describe("acciones y cambio de vista", () => {
  it("borrar la vista en uso vuelve a «Por defecto» (y quita la cookie)", async () => {
    const { borrarVistaGuardada } = await import("@/app/acciones-vistas");
    const propia = vistas.crearVista("Mía", null, db);
    compartida.cookies.set(claves.COOKIE_VISTA, String(propia.id));
    const datos = new FormData();
    datos.set("vista", String(propia.id));
    await borrarVistaGuardada(datos);
    expect(compartida.borradas).toContain(claves.COOKIE_VISTA);
    expect(vistas.resolverVista(compartida.cookies.get(claves.COOKIE_VISTA), db).tipo).toBe("defecto");
  });

  it("crear una vista con «volver» la pone en uso y vuelve a la página en «Editar vista»", async () => {
    const { crearVistaNueva } = await import("@/app/acciones-vistas");
    const datos = new FormData();
    datos.set("nombre", "Nueva");
    datos.set("desde", "1");
    datos.set("volver", "/estaciones/3");
    await expect(crearVistaNueva(datos)).rejects.toThrow(/NEXT_REDIRECT/);
    const nueva = vistas.listarVistas(db).find((v) => v.nombre === "Nueva")!;
    expect(compartida.cookies.get(claves.COOKIE_VISTA)).toBe(String(nueva.id));
  });

  it("GET /vistas/usar deja la cookie y vuelve a la página (solo a esta web)", async () => {
    const { GET } = await import("@/app/vistas/usar/route");
    const propia = vistas.crearVista("Mía", null, db);
    const r = GET(new NextRequest(`http://setops.local/vistas/usar?id=${propia.id}&volver=${encodeURIComponent("/cultivos?x=1")}`));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/cultivos?x=1");
    expect(r.cookies.get(claves.COOKIE_VISTA)?.value).toBe(String(propia.id));
    const todo = GET(new NextRequest("http://setops.local/vistas/usar?id=todo&volver=//malo.web"));
    expect(todo.headers.get("location")).toBe("/");
    expect(todo.cookies.get(claves.COOKIE_VISTA)?.value).toBe(String(vistas.vistaFija("todo", db).id));
    // «Por defecto» (o una que no existe) es no llevar cookie.
    const defecto = GET(new NextRequest("http://setops.local/vistas/usar?id=99999"));
    expect(defecto.headers.get("set-cookie")).toMatch(new RegExp(`${claves.COOKIE_VISTA}=;`));
  });
});

describe("las secciones con título usan Seccion o Bloque", () => {
  const APP = path.join(__dirname, "..", "src", "app");
  const todos = (carpeta: string): string[] =>
    readdirSync(carpeta).flatMap((n) => {
      const r = path.join(carpeta, n);
      return statSync(r).isDirectory() ? todos(r) : n.endsWith(".tsx") ? [r] : [];
    });
  /**
   * Lo que sigue con su <section> a mano porque no es una sección que se oculte (web/README.md,
   * «Vistas»): las páginas sin barra o para imprimir, el calendario, el asistente, la confirmación
   * de quitar una estación, los grupos de fotos dentro de «Fotos», la portada, las maquetas y el catálogo.
   */
  const A_MANO = new Set(
    [
      "componentes/compartidos.tsx",
      "componentes/galeria-diario.tsx",
      "componentes/promocion.tsx",
      "calendario/page.tsx",
      "cultivos/[id]/etiqueta/page.tsx",
      "cultivos/etiquetas/page.tsx",
      "cultivos/nuevo/page.tsx",
      "entrar/page.tsx",
      "error.tsx",
      "global-error.tsx",
      "not-found.tsx",
      "estaciones/[id]/composicion/armado/page.tsx",
      "estaciones/[id]/etiqueta/page.tsx",
      "estaciones/[id]/quitar/page.tsx",
      "pared/page.tsx",
      "referencia/componentes/page.tsx",
      "referencia/componentes/direcciones/page.tsx",
      "referencia/componentes/direcciones/cuadro-mandos.tsx",
    ].map((r) => path.normalize(r)),
  );

  it.each(todos(APP).map((r) => [path.relative(APP, r)]))("%s", (ruta) => {
    if (A_MANO.has(ruta)) return;
    expect(readFileSync(path.join(APP, ruta), "utf8")).not.toMatch(/<section\b/);
  });
});

describe("toda página con cabecera carga la vista", () => {
  const APP = path.join(__dirname, "..", "src", "app");
  const archivos = (carpeta: string): string[] =>
    readdirSync(carpeta).flatMap((n) => {
      const r = path.join(carpeta, n);
      return statSync(r).isDirectory() ? archivos(r) : n === "page.tsx" ? [r] : [];
    });

  it.each(archivos(APP).map((r) => [path.relative(APP, r)]))("%s", (ruta) => {
    const fuente = readFileSync(path.join(APP, ruta), "utf8");
    // Las que delegan en el panel de una estación, de un cultivo o de inicio: lo cargan ellos.
    if (/PanelEstacion|DetalleCultivo|PanelInicio/.test(fuente)) return;
    if (!fuente.includes("CabeceraSeccion")) return;
    expect(fuente).toMatch(/await cargarVista\(\)/);
  });

  it("y los paneles que pintan secciones de una lista no calculan lo oculto", () => {
    for (const f of ["estaciones/[id]/panel.tsx", "cultivos/[id]/cultivo.tsx", "panel-inicio.tsx"]) {
      expect(readFileSync(path.join(APP, f), "utf8"), f).toMatch(/await cargarVista\(\)/);
    }
    for (const f of ["estaciones/[id]/panel.tsx", "cultivos/[id]/cultivo.tsx"]) {
      expect(readFileSync(path.join(APP, f), "utf8"), f).toContain("seccionOculta(");
    }
  });
});
