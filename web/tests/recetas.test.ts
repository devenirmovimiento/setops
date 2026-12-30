// Recetas de cultivo: validación, recetas propias, las programaciones que deja el alta de
// un cultivo (con reloj fijo y zona Europe/Madrid) y la línea de tiempo. Sin estación:
// el alta con receta no habla con ella.

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buscarCultivo, cerrarCultivo, crearCultivo, listarCultivos } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { PERFILES_PREDEFINIDOS, eliminarPerfil, guardarPerfil, listarPerfiles } from "@/lib/perfiles";
import { Planificador, cancelarProgramacion, listarProgramaciones, programar } from "@/lib/programaciones";
import {
  RECETAS_PREDEFINIDAS,
  RecetaInvalida,
  buscarReceta,
  calendarioDeReceta,
  crearCultivoConReceta,
  eliminarReceta,
  guardarReceta,
  idPropio,
  lineaDeTiempo,
  listarRecetas,
  listarRecetasPropias,
  resumenReceta,
  validarReceta,
  type FaseReceta,
} from "@/lib/recetas";

// Para la acción «Duplicar» (src/app/recetas/acciones.ts): la base compartida es la de la
// prueba, las cookies van a un mapa y `redirect` lanza el destino.
const compartida = vi.hoisted(() => ({ db: null as import("node:sqlite").DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (destino: string) => {
    throw new Error(`REDIRIGE ${destino}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (compartida.cookies.has(k) ? { value: compartida.cookies.get(k)! } : undefined),
    set: (k: string, v: string) => void compartida.cookies.set(k, v),
    delete: (k: string) => void compartida.cookies.delete(k),
  }),
  headers: async () => new Headers(),
}));

const ZONA = "Europe/Madrid";
/** Segundos Unix de una fecha y hora UTC. */
const utc = (anio: number, mes: number, dia: number, hora = 0, minuto = 0) =>
  Date.UTC(anio, mes - 1, dia, hora, minuto) / 1000;
// 1 de diciembre de 2026 a las 00:00 en Madrid (UTC+1) y las 10:30 de esa mañana.
const INICIO = utc(2026, 11, 30, 23);
const AHORA = utc(2026, 12, 1, 9, 30);
const INCUBACION = "predefinido:incubacion";
const GIRGOLA = "predefinido:girgola";

let db: DatabaseSync;
let estacionId: number;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  const r = db
    .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', '127.0.0.1:9', 'manual')")
    .run();
  estacionId = Number(r.lastInsertRowid);
});

afterEach(() => db.close());

const dosFases = () => ({
  nombre: "Gírgola rápida",
  fases: [
    { nombre: "Incubación", perfil: INCUBACION, dias: 14 },
    { nombre: "Fructificación", perfil: GIRGOLA, dias: null },
  ],
});

describe("recetas predefinidas", () => {
  it("son válidas y solo usan perfiles predefinidos", () => {
    expect(RECETAS_PREDEFINIDAS.length).toBeGreaterThanOrEqual(2);
    const perfiles = new Set(PERFILES_PREDEFINIDOS.map((p) => p.id));
    for (const r of RECETAS_PREDEFINIDAS) {
      expect(() => validarReceta(r, db)).not.toThrow();
      for (const f of r.fases) expect(perfiles.has(f.perfil)).toBe(true);
    }
    expect(new Set(RECETAS_PREDEFINIDAS.map((r) => r.id)).size).toBe(RECETAS_PREDEFINIDAS.length);
    expect(resumenReceta(buscarReceta("predefinida:girgola", db)!)).toBe("Incubación 14 días → Fructificación");
  });
});

describe("validarReceta", () => {
  it("rechaza un perfil que no existe, con mensaje", () => {
    const receta = dosFases();
    receta.fases[1].perfil = "propio:99";
    expect(() => validarReceta(receta, db)).toThrow(RecetaInvalida);
    expect(() => validarReceta(receta, db)).toThrow(/perfil de la fase 2 \(«Fructificación»\) no existe/);
    receta.fases[1].perfil = "predefinido:nada";
    expect(() => validarReceta(receta, db)).toThrow(/no existe/);
  });

  it("rechaza una duración fuera de 1 a 120 días o que no es un entero", () => {
    for (const dias of [0, 121, -3, 1.5, NaN]) {
      const receta = dosFases();
      receta.fases[0].dias = dias;
      expect(() => validarReceta(receta, db), String(dias)).toThrow(/número entero de 1 a 120 días/);
    }
    for (const dias of [1, 120]) {
      const receta = dosFases();
      receta.fases[0].dias = dias;
      expect(validarReceta(receta, db).fases[0].dias).toBe(dias);
    }
  });

  it("solo la última fase puede ir sin duración, y puede llevarla", () => {
    const sinDuracion = dosFases();
    (sinDuracion.fases[0] as { dias: number | null }).dias = null;
    expect(() => validarReceta(sinDuracion, db)).toThrow(/solo la última/);
    const conDuracion = dosFases();
    (conDuracion.fases[1] as { dias: number | null }).dias = 30;
    expect(validarReceta(conDuracion, db).fases[1].dias).toBe(30);
  });

  it("pide nombre, al menos una fase y no más de seis", () => {
    expect(() => validarReceta({ ...dosFases(), nombre: "  " }, db)).toThrow(/nombre a la receta/);
    expect(() => validarReceta({ nombre: "x", fases: [] }, db)).toThrow(/al menos una fase/);
    const muchas = Array.from({ length: 7 }, (_, i) => ({ nombre: `F${i}`, perfil: INCUBACION, dias: 2 }));
    expect(() => validarReceta({ nombre: "x", fases: muchas }, db)).toThrow(/como mucho 6 fases/);
    expect(() => validarReceta({ nombre: "x", fases: [{ nombre: " ", perfil: INCUBACION, dias: 2 }] }, db)).toThrow(
      /nombre a la fase 1/,
    );
  });
});

describe("recetas propias", () => {
  it("se guardan con sus fases en orden, se editan y se borran", () => {
    const { perfil } = guardarPerfil("Mi fructificación", PERFILES_PREDEFINIDOS[1].consignas, db);
    const r = guardarReceta(
      {
        nombre: "  Tres   fases ",
        descripcion: "prueba",
        fases: [
          { nombre: "Incubación", perfil: INCUBACION, dias: 10 },
          { nombre: "Primordios", perfil: perfil.id, dias: 5 },
          { nombre: "Fructificación", perfil: GIRGOLA, dias: null },
        ],
      },
      null,
      db,
    );
    expect(r).toMatchObject({ nombre: "Tres fases", propia: true, descripcion: "prueba" });
    expect(r.fases.map((f) => [f.nombre, f.perfil, f.dias])).toEqual([
      ["Incubación", INCUBACION, 10],
      ["Primordios", perfil.id, 5],
      ["Fructificación", GIRGOLA, null],
    ]);
    expect(listarRecetas(db)).toHaveLength(RECETAS_PREDEFINIDAS.length + 1);

    const id = idPropio(r.id)!;
    const editada = guardarReceta({ nombre: "Dos fases", fases: dosFases().fases }, id, db);
    expect(editada.id).toBe(r.id);
    expect(editada.fases).toHaveLength(2);
    expect(db.prepare("SELECT COUNT(*) AS n FROM receta_fases").get()).toEqual({ n: 2 });

    expect(eliminarReceta(id, db)).toBe(true);
    expect(listarRecetasPropias(db)).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM receta_fases").get()).toEqual({ n: 0 });
    expect(eliminarReceta(id, db)).toBe(false);
  });

  it("no deja repetir un nombre ni usar el de una predefinida, y una receta inválida no deja nada a medias", () => {
    guardarReceta(dosFases(), null, db);
    expect(() => guardarReceta({ ...dosFases(), nombre: "gírgola rápida" }, null, db)).toThrow(
      /Ya hay una receta/,
    );
    expect(() => guardarReceta({ ...dosFases(), nombre: "Shiitake" }, null, db)).toThrow(/predefinida/);
    const mala = dosFases();
    mala.nombre = "Otra";
    mala.fases[0].dias = 500;
    expect(() => guardarReceta(mala, null, db)).toThrow(RecetaInvalida);
    expect(listarRecetasPropias(db)).toHaveLength(1);
    expect(() => guardarReceta(dosFases(), 999, db)).toThrow(/ya no existe/);
  });
});

describe("la acción «Duplicar» (src/app/recetas/acciones.ts)", () => {
  const datos = (receta: string) => {
    const d = new FormData();
    d.set("receta", receta);
    return d;
  };
  const aviso = async () => {
    const { leerAviso, COOKIE_AVISO } = await import("@/lib/aviso-temporal");
    return leerAviso(compartida.cookies.get(COOKIE_AVISO));
  };

  it("una receta que ya no existe no se duplica: vuelve a las propias con un aviso de error", async () => {
    const { duplicar } = await import("@/app/recetas/acciones");
    await expect(duplicar(datos("propia:999"))).rejects.toThrow("REDIRIGE /recetas#propias");
    expect(await aviso()).toMatchObject({ texto: "No se ha duplicado la receta: Esa receta ya no existe.", error: true });
    expect(listarRecetasPropias(db)).toHaveLength(0);
  });

  it("una que existe se duplica y lleva a la copia con su editor, sin aviso", async () => {
    const { duplicar } = await import("@/app/recetas/acciones");
    await expect(duplicar(datos("predefinida:girgola"))).rejects.toThrow(/^REDIRIGE \/recetas\?editar=\d+#/);
    expect(await aviso()).toBeNull();
    expect(listarRecetasPropias(db)).toHaveLength(1);
  });
});

describe("calendarioDeReceta", () => {
  it("la primera fase empieza con el cultivo y las demás a las 09:00 de su día en la zona", () => {
    const fases: FaseReceta[] = [
      { nombre: "A", clase: "arranque", perfil: INCUBACION, dias: 14 },
      { nombre: "B", clase: "produccion", perfil: GIRGOLA, dias: 7 },
      { nombre: "C", clase: "produccion", perfil: GIRGOLA, dias: null },
    ];
    expect(calendarioDeReceta(fases, INICIO, ZONA).map((f) => f.empieza)).toEqual([
      INICIO,
      utc(2026, 12, 15, 8), // 15 de diciembre, 09:00 en Madrid (UTC+1)
      utc(2026, 12, 22, 8),
    ]);
  });

  it("cuenta días de calendario: el cambio de hora no mueve las 09:00", () => {
    // 20 de marzo de 2027 (UTC+1) + 14 días = 3 de abril (UTC+2): 09:00 en Madrid = 07:00 UTC.
    const inicio = utc(2027, 3, 19, 23);
    expect(calendarioDeReceta(guardarReceta(dosFases(), null, db).fases, inicio, ZONA)[1].empieza).toBe(utc(2027, 4, 3, 7));
  });
});

describe("empezar un cultivo con receta", () => {
  it("una receta de dos fases deja dos programaciones: la primera para ahora y la segunda a las 09:00 de su día", () => {
    const receta = guardarReceta(dosFases(), null, db);
    const { cultivo, programaciones } = crearCultivoConReceta(
      estacionId,
      { nombre: "Lote 1", inicio: INICIO },
      receta.id,
      ZONA,
      AHORA,
      db,
    );
    expect(cultivo.receta).toBe("Gírgola rápida");
    expect(buscarCultivo(cultivo.id, db)!.receta).toBe("Gírgola rápida");
    expect(programaciones).toHaveLength(2);
    const guardadas = listarProgramaciones(cultivo.id, db);
    expect(guardadas).toHaveLength(2);
    expect(guardadas[0]).toMatchObject({
      perfil: INCUBACION,
      cuando: AHORA,
      estado: "pendiente",
      fase: "Incubación",
      fase_dias: 14,
    });
    expect(guardadas[1]).toMatchObject({
      perfil: GIRGOLA,
      cuando: utc(2026, 12, 15, 8), // 15 de diciembre de 2026, 09:00 en Madrid
      estado: "pendiente",
      fase: "Fructificación",
      fase_dias: null,
    });
  });

  it("con una receta predefinida también, y cerrar el cultivo cancela lo pendiente", async () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Lote 2", inicio: INICIO }, "predefinida:shiitake", ZONA, AHORA, db);
    const [, segunda] = listarProgramaciones(cultivo.id, db);
    expect(segunda.cuando).toBe(utc(2027, 1, 30, 8)); // 60 días después, 09:00 en Madrid
    cerrarCultivo(cultivo.id, AHORA + 60, db);
    const planificador = new Planificador({ db, ahora: () => utc(2027, 1, 30, 9) });
    const vuelta = await planificador.vuelta();
    expect(vuelta.canceladas).toHaveLength(2);
    expect(listarProgramaciones(cultivo.id, db).map((p) => p.estado)).toEqual(["cancelada", "cancelada"]);
  });

  it("si el cultivo empezó hace días, programa para ahora la fase que toca y no las que ya pasaron", () => {
    const hace20 = INICIO - 20 * 86_400;
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Tardío", inicio: hace20 }, "predefinida:girgola", ZONA, AHORA, db);
    const guardadas = listarProgramaciones(cultivo.id, db);
    expect(guardadas.map((p) => [p.fase, p.cuando])).toEqual([["Fructificación", AHORA]]);
  });

  it("sin receta el alta no programa nada y la columna queda vacía", () => {
    const c = crearCultivo(estacionId, { nombre: "Sin receta", inicio: INICIO }, db);
    expect(c.receta).toBeNull();
    expect(listarProgramaciones(c.id, db)).toEqual([]);
    expect(listarCultivos({}, db)[0].receta).toBeNull();
    // Una programación hecha a mano no lleva fase.
    expect(programar(c.id, { perfil: GIRGOLA, cuando: AHORA + 3600 }, AHORA, db)).toMatchObject({ fase: null, fase_dias: null });
  });

  it("si la receta no existe o usa un perfil borrado, se rechaza y no queda el cultivo a medias", () => {
    expect(() =>
      crearCultivoConReceta(estacionId, { nombre: "x", inicio: INICIO }, "propia:99", ZONA, AHORA, db),
    ).toThrow(RecetaInvalida);

    const { perfil } = guardarPerfil("Efímero", PERFILES_PREDEFINIDOS[1].consignas, db);
    const receta = guardarReceta(
      { nombre: "Con perfil propio", fases: [{ nombre: "Única", perfil: perfil.id, dias: null }] },
      null,
      db,
    );
    eliminarPerfil(Number(perfil.id.split(":")[1]), db);
    expect(listarPerfiles(db).some((p) => p.id === perfil.id)).toBe(false);
    expect(() =>
      crearCultivoConReceta(estacionId, { nombre: "x", inicio: INICIO }, receta.id, ZONA, AHORA, db),
    ).toThrow(/perfil que ya no existe/);

    // Estación ocupada: falla el alta y no quedan programaciones sueltas.
    db.prepare("UPDATE estaciones SET plazas = 1 WHERE id = ?").run(estacionId);
    crearCultivo(estacionId, { nombre: "Ocupa", inicio: INICIO }, db);
    expect(() =>
      crearCultivoConReceta(estacionId, { nombre: "x", inicio: INICIO }, "predefinida:girgola", ZONA, AHORA, db),
    ).toThrow(/ya tiene un cultivo en curso/);
    expect(db.prepare("SELECT COUNT(*) AS n FROM cultivos").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM programaciones").get()).toEqual({ n: 0 });
  });
});

describe("lineaDeTiempo", () => {
  it("da la fase actual con su día, y la siguiente con su fecha", () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "L", inicio: INICIO }, "predefinida:girgola", ZONA, AHORA, db);
    const progs = () => listarProgramaciones(cultivo.id, db);
    const cambio = utc(2026, 12, 15, 8);

    expect(lineaDeTiempo(progs(), AHORA, ZONA)).toEqual({
      actual: { nombre: "Incubación", fase: "Incubación", nodo: null, clase: null, vuelta: 1, dia: 1, de: 14, estado: "pendiente", hasta: null, fuera: false },
      siguiente: { nombre: "Fructificación", cuando: cambio, fuera: false },
      enEspera: [],
    });
    // 6 de diciembre: día 6 de 14.
    expect(lineaDeTiempo(progs(), utc(2026, 12, 6, 12), ZONA)!.actual).toMatchObject({ nombre: "Incubación", dia: 6, de: 14 });
    // La mañana del cambio, antes de las 09:00, sigue en el último día de incubación.
    expect(lineaDeTiempo(progs(), cambio - 3600, ZONA)!.actual).toMatchObject({ nombre: "Incubación", dia: 14, de: 14 });
    // Después del cambio: fructificación, sin duración ni siguiente.
    expect(lineaDeTiempo(progs(), cambio + 2 * 86_400, ZONA)).toEqual({
      actual: { nombre: "Fructificación", fase: "Fructificación", nodo: null, clase: null, vuelta: 1, dia: 3, de: null, estado: "pendiente", hasta: null, fuera: false },
      siguiente: null,
      enEspera: [],
    });
  });

  it("un cultivo dado de alta a media fase cuenta los días desde donde toca", () => {
    const hace5 = INICIO - 5 * 86_400;
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "L", inicio: hace5 }, "predefinida:girgola", ZONA, AHORA, db);
    expect(lineaDeTiempo(listarProgramaciones(cultivo.id, db), AHORA, ZONA)!.actual).toMatchObject({ dia: 6, de: 14 });
  });

  it("no cuenta las canceladas ni las programadas a mano", () => {
    const { cultivo, programaciones } = crearCultivoConReceta(
      estacionId,
      { nombre: "L", inicio: INICIO },
      "predefinida:girgola",
      ZONA,
      AHORA,
      db,
    );
    programar(cultivo.id, { perfil: GIRGOLA, cuando: AHORA + 3600 }, AHORA, db);
    cancelarProgramacion(programaciones[1].id, AHORA, db);
    expect(lineaDeTiempo(listarProgramaciones(cultivo.id, db), AHORA + 7200, ZONA)).toEqual({
      actual: { nombre: "Incubación", fase: "Incubación", nodo: null, clase: null, vuelta: 1, dia: 1, de: 14, estado: "pendiente", hasta: null, fuera: false },
      siguiente: null,
      enEspera: [],
    });
    cancelarProgramacion(programaciones[0].id, AHORA, db);
    expect(lineaDeTiempo(listarProgramaciones(cultivo.id, db), AHORA + 7200, ZONA)).toBeNull();
  });
});

describe("migración de las recetas", () => {
  it("se aplica sobre una base con cultivos y programaciones y no los toca", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 13));
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'c', 'x', 'manual')").run();
    vieja.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (1, 'Viejo', ?)").run(INICIO);
    vieja
      .prepare(
        "INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, creada_en, actualizada_en) VALUES (1, ?, 'x', ?, ?, ?)",
      )
      .run(GIRGOLA, AHORA + 3600, AHORA, AHORA);

    // La 13 y las que hayan venido después.
    expect(aplicarMigraciones(vieja)[0]).toBe(13);
    expect(buscarCultivo(1, vieja)).toMatchObject({ nombre: "Viejo", inicio: INICIO, receta: null });
    expect(listarProgramaciones(1, vieja)[0]).toMatchObject({ perfil: GIRGOLA, estado: "pendiente", fase: null, fase_dias: null });
    expect(lineaDeTiempo(listarProgramaciones(1, vieja), AHORA, ZONA)).toBeNull();
    // Y lo nuevo funciona sobre ella.
    cerrarCultivo(1, AHORA, vieja);
    const receta = guardarReceta(dosFases(), null, vieja);
    expect(crearCultivoConReceta(1, { nombre: "Nuevo", inicio: INICIO }, receta.id, ZONA, AHORA, vieja).programaciones).toHaveLength(2);
    vieja.close();
  });
});
