// Las fases como flujo (src/lib/flujo.ts): en qué paso de su receta está cada cultivo, el
// cambio de fase a mano (mover el cultivo a otro paso), el tablero de /flujo y el ancho del
// panel derecho.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANCHO_PANEL, anchoPermitido } from "@/app/componentes/panel-derecho-cliente";
import { cerrarCultivo, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { cambiarFase, flujoDeCultivos, flujoDelCultivo } from "@/lib/flujo";
import { listarProgramaciones } from "@/lib/programaciones";
import { HORA_CAMBIO_DE_FASE, buscarReceta, crearCultivoConReceta, lineaDeTiempo } from "@/lib/recetas";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/flujo",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));

const ZONA = "UTC";
const DIA = 86_400;
const GIRGOLA = "predefinida:girgola";
const SHIITAKE = "predefinida:shiitake";

let db: DatabaseSync;
let ahora: number;
const caja1 = 1;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual', 8)").run();
  ahora = Math.floor(Date.now() / 1000);
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const fase = (id: number) => lineaDeTiempo(listarProgramaciones(id, db), ahora, ZONA)?.actual?.nombre ?? null;
const pendientes = (id: number) => listarProgramaciones(id, db).filter((p) => p.estado === "pendiente");

describe("flujo de los cultivos", () => {
  it("coloca cada cultivo en curso en la fase de su receta en la que está", () => {
    const girgola = buscarReceta(GIRGOLA, db)!;
    const a = crearCultivoConReceta(caja1, { nombre: "A", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    // Empezado hace 20 días: la incubación (14) ya pasó, está en la segunda fase.
    const b = crearCultivoConReceta(caja1, { nombre: "B", inicio: ahora - 20 * DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    const sinReceta = crearCultivo(caja1, { nombre: "Suelto", inicio: ahora - DIA }, db);
    const cerrado = crearCultivoConReceta(caja1, { nombre: "Cerrado", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    cerrarCultivo(cerrado.id, ahora, db);

    const flujo = flujoDeCultivos(ahora, ZONA, db);
    // Primero los carriles con cultivos.
    expect(flujo.carriles[0].receta.id).toBe(GIRGOLA);
    expect(flujo.carriles[0].cultivos).toBe(2);
    expect(flujo.carriles.slice(1).every((c) => c.cultivos === 0)).toBe(true);
    const nodos = flujo.carriles[0].nodos;
    expect(nodos.map((n) => n.nombre)).toEqual(girgola.fases.map((f) => f.nombre));
    expect(nodos.map((n) => n.cultivos.map((c) => c.id))).toEqual([[a.id], [b.id]]);
    expect(nodos[0].cultivos[0]).toMatchObject({ nombre: "A", estacion_nombre: "caja1", manda: true, fase: { dia: 2, de: 14 } });
    expect(nodos[0]).toMatchObject({ indice: 0, dias: 14 });
    expect(nodos[0].perfil_nombre).not.toBe("");
    expect(flujo.sinReceta.map((c) => c.id)).toEqual([sinReceta.id]);
    // El cerrado no sale en ningún sitio.
    expect(JSON.stringify(flujo)).not.toContain('"Cerrado"');

    expect(flujoDelCultivo({ id: b.id, receta: girgola.nombre }, ahora, ZONA, db)).toMatchObject({ receta: { id: GIRGOLA }, actual: 1 });
    expect(flujoDelCultivo({ id: sinReceta.id, receta: null }, ahora, ZONA, db)).toBeNull();
    expect(flujoDelCultivo({ id: a.id, receta: "Una que ya no existe" }, ahora, ZONA, db)).toBeNull();
  });
});

describe("cambiar de fase", () => {
  it("adelantar: la fase nueva empieza ahora y se cancela lo pendiente", () => {
    const a = crearCultivoConReceta(caja1, { nombre: "A", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    expect(fase(a.id)).toBe("Incubación");
    expect(pendientes(a.id)).toHaveLength(2);

    const cambio = cambiarFase(a.id, GIRGOLA, 1, ZONA, ahora, db);
    expect(cambio).toMatchObject({ fase: "Fructificación", canceladas: 2, cambiaDeReceta: false });
    expect(cambio.programadas).toHaveLength(1);
    expect(cambio.programadas[0]).toMatchObject({ estado: "pendiente", cuando: ahora, fase: "Fructificación" });
    expect(fase(a.id)).toBe("Fructificación");
    expect(pendientes(a.id).map((p) => p.fase)).toEqual(["Fructificación"]);
    expect(listarProgramaciones(a.id, db).filter((p) => p.estado === "cancelada")).toHaveLength(2);
  });

  it("volver atrás: reprograma desde esa fase, la siguiente a las 9:00 del día que toca", () => {
    const b = crearCultivoConReceta(caja1, { nombre: "B", inicio: ahora - 20 * DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    expect(fase(b.id)).toBe("Fructificación");
    const cambio = cambiarFase(b.id, GIRGOLA, 0, ZONA, ahora, db);
    expect(cambio.programadas.map((p) => p.fase)).toEqual(["Incubación", "Fructificación"]);
    expect(fase(b.id)).toBe("Incubación");
    // La incubación dura 14 días contando desde hoy.
    const siguiente = new Date(cambio.programadas[1].cuando * 1000);
    const hoy = new Date(ahora * 1000);
    expect(siguiente.getUTCHours()).toBe(HORA_CAMBIO_DE_FASE);
    expect(Math.round((Date.UTC(siguiente.getUTCFullYear(), siguiente.getUTCMonth(), siguiente.getUTCDate()) - Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate())) / 86_400_000)).toBe(14);
  });

  it("a un paso de otra receta, o desde ninguna: el cultivo pasa a seguir esa receta", () => {
    const suelto = crearCultivo(caja1, { nombre: "Suelto", inicio: ahora - DIA }, db);
    const cambio = cambiarFase(suelto.id, SHIITAKE, 0, ZONA, ahora, db);
    expect(cambio).toMatchObject({ cambiaDeReceta: true, canceladas: 0 });
    const shiitake = buscarReceta(SHIITAKE, db)!;
    expect(flujoDelCultivo({ id: suelto.id, receta: shiitake.nombre }, ahora, ZONA, db)).toMatchObject({ actual: 0 });
    const flujo = flujoDeCultivos(ahora, ZONA, db);
    expect(flujo.sinReceta).toEqual([]);
    expect(flujo.carriles[0].receta.id).toBe(SHIITAKE);
    // Y de una receta a otra.
    expect(cambiarFase(suelto.id, GIRGOLA, 1, ZONA, ahora, db)).toMatchObject({ cambiaDeReceta: true, fase: "Fructificación" });
    expect(flujoDeCultivos(ahora, ZONA, db).carriles[0].nodos[1].cultivos.map((c) => c.id)).toEqual([suelto.id]);
  });

  it("rechaza lo que no puede ser, sin tocar las programaciones", () => {
    const a = crearCultivoConReceta(caja1, { nombre: "A", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    const antes = JSON.stringify(listarProgramaciones(a.id, db));
    expect(() => cambiarFase(999, GIRGOLA, 0, ZONA, ahora, db)).toThrow(/no existe/);
    expect(() => cambiarFase(a.id, "predefinida:no-hay", 0, ZONA, ahora, db)).toThrow(/receta ya no existe/);
    for (const indice of [-1, 2, 1.5, NaN]) expect(() => cambiarFase(a.id, GIRGOLA, indice, ZONA, ahora, db)).toThrow(/no es de la receta/);
    expect(JSON.stringify(listarProgramaciones(a.id, db))).toBe(antes);
    cerrarCultivo(a.id, ahora, db);
    expect(() => cambiarFase(a.id, GIRGOLA, 1, ZONA, ahora, db)).toThrow(/cerrado/);
  });
});

describe("página /flujo", () => {
  // La vista «Por receta» (`?vista=receta`); el tablero, que es la de por defecto, más abajo.
  const pagina = async (vista: string | undefined = "receta") => {
    const { default: Flujo } = await import("@/app/flujo/page");
    return renderToStaticMarkup(createElement("div", null, (await Flujo({ searchParams: Promise.resolve({ vista }) })) as ReactNode));
  };

  it("un carril por receta con cultivos, cada cultivo arrastrable en su paso, y las demás recetas plegadas", async () => {
    const a = crearCultivoConReceta(caja1, { nombre: "Bloque A", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    const suelto = crearCultivo(caja1, { nombre: "Suelto", inicio: ahora - DIA }, db);
    const html = await pagina();
    expect(html).toMatch(/<h1>Cultivos<\/h1><span [^>]*data-ayuda-termino=/);
    const carril = /<section [^>]*data-carril="Gírgola">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    // Los pasos, en orden, son destinos del arrastre.
    expect([...carril.matchAll(/<li [^>]*data-fase="([^"]+)"[^>]*data-soltar-fase="(\d)"[^>]*data-receta-id="([^"]+)"/g)].map((m) => [m[1], m[2], m[3]])).toEqual([
      ["Incubación", "0", GIRGOLA],
      ["Fructificación", "1", GIRGOLA],
    ]);
    const tarjeta = /<li [^>]*data-cultivo="[^"]*"[^>]*>/.exec(carril)?.[0] ?? "";
    expect(tarjeta).toContain('draggable="true"');
    expect(tarjeta).toContain(`data-cultivo-fase-id="${a.id}"`);
    expect(tarjeta).toContain(`data-receta-actual="${GIRGOLA}"`);
    expect(tarjeta).toContain('data-fase-actual="0"');
    // El que no tiene receta, aparte y también arrastrable.
    const sinReceta = /<section [^>]*data-carril-sin-receta="true">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(sinReceta).toContain(`data-cultivo-fase-id="${suelto.id}"`);
    expect(sinReceta).toContain('data-receta-actual=""');
    // Las recetas sin cultivos, plegadas.
    expect(html).toMatch(/<details [^>]*data-otras-recetas="true">/);
    expect(html).toContain('data-carril="Shiitake"');
  });

  it("con ramas: cada cultivo sabe a qué fases lleva la suya, y sus salidas a mano son botones", async () => {
    const OLEADAS = "predefinida:girgola-oleadas";
    // Hace 20 días: pasó la incubación (14) y espera en Fructificación a una cosecha o a una decisión.
    const b = crearCultivoConReceta(caja1, { nombre: "Bloque", inicio: ahora - 20 * DIA }, OLEADAS, ZONA, ahora, db).cultivo;
    const html = await pagina();
    const carril = /<section [^>]*data-carril="Gírgola por oleadas">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(carril).toContain('data-vueltas="si"');
    const tarjeta = /<li [^>]*data-cultivo="[^"]*"[^>]*>/.exec(carril)?.[0] ?? "";
    expect(tarjeta).toContain(`data-cultivo-fase-id="${b.id}"`);
    expect(tarjeta).toContain('data-fase-actual="1"');
    // Reposo (2) y Bloque agotado (3): los que se destacan al arrastrarlo.
    expect(tarjeta).toContain('data-destinos="2 3"');
    expect(tarjeta).toContain('data-fase-nombre="Fructificación"');
    // La salida a mano («Terminar ya», la transición 3), como botón; las de hito no.
    const salidas = /<form[^>]*data-formulario="salidas"[\s\S]*?<\/form>/.exec(carril)?.[0] ?? "";
    expect(salidas).toContain(`<input type="hidden" name="cultivo" value="${b.id}"/>`);
    expect([...salidas.matchAll(/<button[^>]*value="(\d+)"[^>]*>([^<]*)<\/button>/g)].map((m) => [m[1], m[2]])).toEqual([["3", "Terminar ya"]]);
    // Las fases colocadas por niveles: la rama tras la fructificación, en dos filas.
    expect([...carril.matchAll(/data-fase="([^"]+)"[^>]*style="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["Incubación", "--col:1;--fil:1;--ord:1"],
      ["Fructificación", "--col:2;--fil:1;--ord:2"],
      ["Reposo", "--col:3;--fil:1;--ord:3"],
      ["Bloque agotado", "--col:3;--fil:2;--ord:4"],
    ]);
  });

  it("soltar sigue el flujo solo en una fase a la que lleva la suya, en su misma receta", async () => {
    const { sigueElFlujo } = await import("@/app/componentes/arrastrar-fases");
    const cultivo = { receta: "predefinida:girgola-oleadas", fase: "1", destinos: ["2", "3"] };
    expect(sigueElFlujo(cultivo, { recetaId: "predefinida:girgola-oleadas", soltarFase: "2" })).toBe(true);
    expect(sigueElFlujo(cultivo, { recetaId: "predefinida:girgola-oleadas", soltarFase: "0" })).toBe(false);
    expect(sigueElFlujo(cultivo, { recetaId: "predefinida:girgola", soltarFase: "2" })).toBe(false);
    // Sin fase (aún en ninguna, o sin receta), nada sigue el flujo.
    expect(sigueElFlujo({ ...cultivo, fase: "" }, { recetaId: "predefinida:girgola-oleadas", soltarFase: "2" })).toBe(false);
  });

  it("sin cultivos lo dice y enseña todas las recetas", async () => {
    const html = await pagina();
    expect(html).toContain("data-sin-cultivos");
    expect(html).toMatch(/<details(?=[^>]*data-otras-recetas="true")[^>]*open=""/);
  });
});

describe("tablero de cultivos por fase", () => {
  const OLEADAS = "predefinida:girgola-oleadas";
  const pagina = async () => {
    const { default: Flujo } = await import("@/app/flujo/page");
    return renderToStaticMarkup(createElement("div", null, (await Flujo({ searchParams: Promise.resolve({}) })) as ReactNode));
  };

  it("cada fase cae en su columna: por su nombre y, si no dice nada, por su perfil y su sitio", async () => {
    const { columnaDeFase } = await import("@/lib/tablero-fases");
    const oleadas = buscarReceta(OLEADAS, db)!;
    expect(oleadas.fases.map((f, i) => columnaDeFase(f, i))).toEqual(["incubacion", "fructificacion", "reposo", "cosechado"]);
    expect(columnaDeFase({ nombre: "Colonización", perfil: "propio:1" }, 0)).toBe("incubacion");
    expect(columnaDeFase({ nombre: "Inducción", perfil: "propio:1" }, 1)).toBe("fructificacion");
    expect(columnaDeFase({ nombre: "Descanso", perfil: "propio:1" }, 2)).toBe("reposo");
    expect(columnaDeFase({ nombre: "Cosecha terminada", perfil: "propio:1" }, 3)).toBe("cosechado");
    // Sin pistas en el nombre: el perfil de incubación fuera de la primera fase es un reposo.
    expect(columnaDeFase({ nombre: "Paso A", perfil: "predefinido:incubacion" }, 0)).toBe("incubacion");
    expect(columnaDeFase({ nombre: "Paso C", perfil: "predefinido:incubacion" }, 2)).toBe("reposo");
    expect(columnaDeFase({ nombre: "Paso B", perfil: "predefinido:shiitake" }, 1)).toBe("fructificacion");
    expect(columnaDeFase({ nombre: "Paso A", perfil: "predefinido:shiitake" }, 0)).toBe("incubacion");
  });

  it("enseña todos los cultivos en curso por columna, y sabe a qué fase va cada uno al soltarlo en otra", async () => {
    const { tableroDeFlujo } = await import("@/lib/tablero-fases");
    const a = crearCultivoConReceta(caja1, { nombre: "A", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    // Hace 20 días: pasó la incubación (14) y está en Fructificación, que sale a Reposo o a Bloque agotado.
    const b = crearCultivoConReceta(caja1, { nombre: "B", inicio: ahora - 20 * DIA }, OLEADAS, ZONA, ahora, db).cultivo;
    const suelto = crearCultivo(caja1, { nombre: "Suelto", inicio: ahora - DIA }, db);
    const cerrado = crearCultivoConReceta(caja1, { nombre: "Cerrado", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    cerrarCultivo(cerrado.id, ahora, db);

    const tablero = tableroDeFlujo(flujoDeCultivos(ahora, ZONA, db));
    expect(tablero.total).toBe(3);
    expect(Object.fromEntries(tablero.columnas.map((c) => [c.id, c.tarjetas.map((t) => t.cultivo.nombre)]))).toEqual({
      incubacion: ["A"],
      fructificacion: ["B"],
      reposo: [],
      cosechado: [],
    });
    expect(tablero.sinFase.map((t) => t.cultivo.id)).toEqual([suelto.id]);

    const ta = tablero.columnas[0].tarjetas[0];
    expect(ta.cultivo.id).toBe(a.id);
    expect(ta.fase).toEqual({ indice: 0, nombre: "Incubación" });
    // La gírgola solo tiene incubación y fructificación: en reposo y cosechado no se puede soltar.
    expect(Object.keys(ta.destinos)).toEqual(["fructificacion"]);
    expect(ta.destinos.fructificacion).toMatchObject({ recetaId: GIRGOLA, indice: 1, sigue: true });

    const tb = tablero.columnas[1].tarjetas[0];
    expect(tb.cultivo.id).toBe(b.id);
    expect(tb.siguientes).toEqual([2, 3]);
    expect(tb.destinos.incubacion).toMatchObject({ indice: 0, sigue: false });
    expect(tb.destinos.reposo).toMatchObject({ indice: 2, fase: "Reposo", sigue: true });
    expect(tb.destinos.cosechado).toMatchObject({ indice: 3, fase: "Bloque agotado", sigue: true });
    expect(tb.destinos.fructificacion).toBeUndefined();
    // «Pasar a…»: las fases de su receta menos la suya.
    expect(tb.opciones.map((o) => o.indice)).toEqual([0, 2, 3]);
    // Sin receta: puede pasar a cualquier fase de cualquier receta, y ninguna columna lo admite al soltar.
    const ts = tablero.sinFase[0];
    expect(ts.destinos).toEqual({});
    expect(new Set(ts.opciones.map((o) => o.recetaId))).toContain(GIRGOLA);
    expect(ts.opciones.find((o) => o.recetaId === OLEADAS && o.indice === 2)?.columna).toBe("reposo");
  });

  it("elegir destino: la fase que sigue el flujo, si no la primera por delante, si no la primera", async () => {
    const { elegirDestino } = await import("@/lib/tablero-fases");
    const d = (indice: number, sigue = false) => ({ recetaId: "r", recetaNombre: "R", indice, fase: `F${indice}`, columna: "fructificacion" as const, sigue });
    expect(elegirDestino([d(1), d(3, true)], 2)?.indice).toBe(3);
    expect(elegirDestino([d(1), d(3)], 2)?.indice).toBe(3);
    expect(elegirDestino([d(0), d(1)], 2)?.indice).toBe(0);
    expect(elegirDestino([d(2)], 2)).toBeUndefined();
    expect(elegirDestino([d(1), d(2)], null)?.indice).toBe(1);
  });

  it("la página: columnas que admiten el arrastre y tarjetas ilustradas con su fase, su avance y «Pasar a…»", async () => {
    const a = crearCultivoConReceta(caja1, { nombre: "Bloque A", especie: "Shiitake", inicio: ahora - DIA }, GIRGOLA, ZONA, ahora, db).cultivo;
    const suelto = crearCultivo(caja1, { nombre: "Suelto", inicio: ahora - DIA }, db);
    const html = await pagina();
    expect(html).toMatch(/<nav [^>]*data-vista-flujo="tablero"/);
    expect([...html.matchAll(/<section [^>]*data-columna="([^"]+)" data-soltar-columna="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["incubacion", "incubacion"],
      ["fructificacion", "fructificacion"],
      ["reposo", "reposo"],
      ["cosechado", "cosechado"],
    ]);
    const columna = /<section [^>]*data-columna="incubacion"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    const tarjeta = /<li [^>]*data-cultivo="Bloque A"[^>]*>/.exec(columna)?.[0] ?? "";
    expect(tarjeta).toContain('draggable="true"');
    expect(tarjeta).toContain(`data-cultivo-fase-id="${a.id}"`);
    expect(tarjeta).toContain(`data-receta-actual="${GIRGOLA}"`);
    expect(tarjeta).toContain('data-fase-actual="0"');
    expect(tarjeta).toContain('data-columna-actual="incubacion"');
    const porColumna = JSON.parse((/data-destinos-columna="([^"]*)"/.exec(tarjeta)?.[1] ?? "{}").replaceAll("&quot;", '"'));
    expect(porColumna).toEqual({ fructificacion: { recetaId: GIRGOLA, recetaNombre: "Gírgola", indice: 1, fase: "Fructificación" } });
    // Ilustrada con su especie, con su avance y su «Pasar a…» (un formulario que va sin JavaScript).
    expect(columna).toContain('data-ilustracion="shiitake"');
    expect(columna).toContain("data-progreso-fase=");
    const pasar = /<form[^>]*data-formulario="pasar-a-fase"[\s\S]*?<\/form>/.exec(columna)?.[0] ?? "";
    expect(pasar).toContain(`<input type="hidden" name="cultivo" value="${a.id}"/>`);
    expect([...pasar.matchAll(/<option value="([^"]+)">([^<]*)<\/option>/g)].map((m) => [m[1], m[2]])).toEqual([
      [`${GIRGOLA}#1`, "Fructificación (Fructificación), sigue la receta"],
    ]);
    // El que no está en ninguna fase va aparte, con las fases de todas las recetas por receta.
    const sinFase = /<section [^>]*data-sin-fase-tablero="true">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(sinFase).toContain(`data-cultivo-fase-id="${suelto.id}"`);
    expect(sinFase).toContain('data-columna-actual=""');
    expect(sinFase).toMatch(/<optgroup label="Gírgola por oleadas">/);
    // Las columnas vacías lo dicen.
    expect(html.match(/columna-tablero-vacia/g)).toHaveLength(3);
  });

  it("sin cultivos lo dice, con el botón para empezar uno", async () => {
    const html = await pagina();
    expect(html).toContain("data-sin-cultivos");
    expect(html).not.toContain("data-soltar-columna");
  });

  it("«Pasar a…» (destino) hace exactamente lo mismo que el arrastre (receta y fase)", async () => {
    const { cambiarDeFase } = await import("@/app/cultivos/acciones");
    // Cada uno en su caja, para que los dos manden en sus consignas.
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual', 8)").run();
    const uno = crearCultivoConReceta(caja1, { nombre: "Uno", inicio: ahora - 20 * DIA }, OLEADAS, ZONA, ahora, db).cultivo;
    const dos = crearCultivoConReceta(2, { nombre: "Dos", inicio: ahora - 20 * DIA }, OLEADAS, ZONA, ahora, db).cultivo;
    const arrastre = new FormData();
    arrastre.set("cultivo", String(uno.id));
    arrastre.set("receta", OLEADAS);
    arrastre.set("fase", "2");
    const pasarA = new FormData();
    pasarA.set("cultivo", String(dos.id));
    pasarA.set("destino", `${OLEADAS}#2`);
    const r1 = await cambiarDeFase(null, arrastre);
    const r2 = await cambiarDeFase(null, pasarA);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r2.mensaje).toBe(r1.mensaje);
    // Las mismas programaciones (fase, perfil, hora, estado), salvo el cultivo y los ids.
    const resumen = (id: number) =>
      listarProgramaciones(id, db).map((p) => ({ perfil: p.perfil, perfil_nombre: p.perfil_nombre, cuando: p.cuando, estado: p.estado, detalle: p.detalle }));
    expect(resumen(dos.id)).toEqual(resumen(uno.id));
    expect(fase(dos.id)).toBe(fase(uno.id));

    // Un destino mal formado no cambia nada.
    const malo = new FormData();
    malo.set("cultivo", String(dos.id));
    malo.set("destino", "sin-fase");
    const antes = resumen(dos.id);
    expect((await cambiarDeFase(null, malo)).ok).toBe(false);
    expect(resumen(dos.id)).toEqual(antes);
  });

  it("la confirmación es la misma al arrastrar que con «Pasar a…»", async () => {
    const { confirmacionCambioFase } = await import("@/app/componentes/arrastrar-fases");
    const cultivo = { nombre: "B", receta: OLEADAS, fase: "1", faseNombre: "Fructificación", destinos: ["2", "3"] };
    expect(confirmacionCambioFase(cultivo, { recetaId: OLEADAS, recetaNombre: "Gírgola por oleadas", soltarFase: "2", fase: "Reposo" })).toMatchObject({
      confirmar: "Cambiar de fase",
    });
    expect(confirmacionCambioFase(cultivo, { recetaId: OLEADAS, recetaNombre: "Gírgola por oleadas", soltarFase: "0", fase: "Incubación" })).toMatchObject({
      confirmar: "Saltarse el flujo",
      peligro: true,
    });
    expect(confirmacionCambioFase(cultivo, { recetaId: GIRGOLA, recetaNombre: "Gírgola", soltarFase: "1", fase: "Fructificación" })).toMatchObject({
      confirmar: "Cambiar de receta",
    });
  });

  it("valorDestino y partirDestino van y vuelven, también con «:» en el id de la receta", async () => {
    const { partirDestino, valorDestino } = await import("@/lib/tablero-fases");
    expect(partirDestino(valorDestino({ recetaId: "propia:7", indice: 3 }))).toEqual({ receta: "propia:7", fase: 3 });
    expect(partirDestino("propia:7")).toBeNull();
    expect(partirDestino("#1")).toBeNull();
    expect(partirDestino("propia:7#-1")).toBeNull();
    expect(partirDestino("propia:7#x")).toBeNull();
  });
});

describe("ancho del panel derecho", () => {
  it("se queda entre el mínimo y el 95 % de la ventana (o el máximo)", () => {
    expect(anchoPermitido(600, 1920)).toBe(600);
    expect(anchoPermitido(10, 1920)).toBe(ANCHO_PANEL.minimo);
    expect(anchoPermitido(5000, 1920)).toBe(ANCHO_PANEL.maximo);
    expect(anchoPermitido(5000, 1000)).toBe(950);
    // En una pantalla más estrecha que el mínimo, el mínimo.
    expect(anchoPermitido(400, 300)).toBe(ANCHO_PANEL.minimo);
    expect(anchoPermitido(612.6, 1920)).toBe(613);
  });
});
