// Borrado blando y papelera (src/lib/papelera.ts): lo borrado no sale en ninguna lista,
// total, búsqueda ni exportación; se recupera; a los 30 días se purga (con sus fotos); y el
// aviso temporal con «Deshacer» que dejan las acciones (src/lib/aviso-temporal.ts).

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COOKIE_AVISO,
  DURACION_AVISO_MS,
  DURACION_COOKIE_AVISO_S,
  LARGO_AVISO,
  codificarAviso,
  leerAviso,
} from "@/lib/aviso-temporal";
import { buscar } from "@/lib/busqueda";
import { diasHastaPrimeraCosecha } from "@/lib/comparar";
import {
  anotar,
  cerrarCultivo,
  crearCultivo,
  eliminarAnotacion,
  eliminarCultivo,
  listarAnotaciones,
  listarCultivos,
  marcasCultivo,
  rendimiento,
  ultimaOleada,
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { csvAnotaciones, csvCultivos } from "@/lib/exportar-cultivos";
import { anotarConFotos, fotosDeCultivo, leerFoto } from "@/lib/fotos";
import { informeSemanal, semanaDe } from "@/lib/informes";
import { mantenerHistorico } from "@/lib/mantenimiento-historico";
import { proximosPasos } from "@/lib/panel-cultivos";
import {
  DIAS_PAPELERA,
  PapeleraInvalida,
  borrarDelTodo,
  contarPapelera,
  diasQueQuedan,
  listarPapelera,
  purgarPapelera,
  recuperar,
} from "@/lib/papelera";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import {
  MARGEN_REINTENTO_S,
  Planificador,
  buscarProgramacion,
  cancelarProgramacion,
  listarProgramaciones,
  programar,
} from "@/lib/programaciones";
import { faseDelCultivo } from "@/lib/recetas";
import {
  buscarTarea,
  completarTarea,
  crearTarea,
  eliminarTarea,
  posponerTarea,
  reabrirTarea,
  resumenTareas,
  tareasHechas,
  tareasPendientes,
} from "@/lib/tareas";

// Las acciones usan la base compartida y las cookies de Next: aquí, una base en memoria y
// un almacén de cookies que cada test ve y cambia.
const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  cookies: new Map<string, string>(),
  opciones: new Map<string, Record<string, unknown>>(),
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (compartida.cookies.has(nombre) ? { name: nombre, value: compartida.cookies.get(nombre)! } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
      compartida.cookies.set(nombre, valor);
      compartida.opciones.set(nombre, opciones);
    },
    delete: (nombre: string) => void compartida.cookies.delete(nombre),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/sistema/papelera",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// Mediodía del 10 de junio de 2026 en Madrid.
const AHORA = Date.UTC(2026, 5, 10, 10, 0) / 1000;
const INICIO = AHORA - 20 * DIA;
const SHIITAKE = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!;
// Un JPEG de verdad de 3 × 2 píxeles.
const JPEG = new Uint8Array(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCeiiivkD6o/9k=",
    "base64",
  ),
);

let db: DatabaseSync;
let caja: number;
let cultivo: number;
beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  compartida.cookies.clear();
  compartida.opciones.clear();
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja = Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')")
      .run().lastInsertRowid,
  );
  cultivo = crearCultivo(caja, { nombre: "Bloque A", inicio: INICIO, sustrato_g: 1000 }, db).id;
});
afterEach(() => {
  delete process.env.SETOPS_CLAVE;
  vi.useRealTimers();
  db.close();
  compartida.db = null;
});

const cuenta = (tabla: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n);
const formulario = (campos: Record<string, string | number>) => {
  const datos = new FormData();
  for (const [k, v] of Object.entries(campos)) datos.set(k, String(v));
  return datos;
};
const fuente = (ruta: string) => readFileSync(new URL(`../src/${ruta}`, import.meta.url), "utf8");

describe("migración de la papelera", () => {
  it("se aplica sobre una base con datos y no borra ni marca nada", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 25));
    vieja.exec(`
      INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'vieja', 'x', 'manual');
      INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (1, 'Lote', 1);
      INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (1, 2, 'nota', 'hola');
      INSERT INTO tareas (tipo, titulo, creada_en) VALUES ('general', 'Barrer', 3);
    `);
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 25).map((m) => m.id));
    expect(tareasPendientes({}, vieja).map((t) => [t.titulo, t.borrada_en])).toEqual([["Barrer", null]]);
    expect(listarAnotaciones(1, vieja).map((a) => [a.texto, a.borrada_en])).toEqual([["hola", null]]);
    expect(listarPapelera(AHORA, vieja).total).toBe(0);
    vieja.close();
  });
});

describe("tareas borradas", () => {
  it("no salen en las pendientes, las hechas, el resumen ni la búsqueda, y no se pueden tocar", () => {
    const pendiente = crearTarea({ tipo: "general", titulo: "Limpiar la caja", vence: AHORA - DIA }, ZONA, AHORA, db);
    const hecha = crearTarea({ tipo: "compra", titulo: "Comprar paja", cultivo_id: cultivo }, ZONA, AHORA, db);
    const otra = crearTarea({ tipo: "general", titulo: "Limpiar el filtro" }, ZONA, AHORA, db);
    completarTarea(hecha.id, ZONA, AHORA, db);
    expect(resumenTareas(AHORA, ZONA, db)).toEqual({ vencidas: 1, hoy: 0, pendientes: 2 });

    expect(eliminarTarea(pendiente.id, db, AHORA)).toBe(true);
    expect(eliminarTarea(hecha.id, db, AHORA)).toBe(true);
    // Dos veces no: ya estaba en la papelera.
    expect(eliminarTarea(pendiente.id, db, AHORA)).toBe(false);
    // La fila sigue en la base.
    expect(cuenta("tareas")).toBe(3);

    expect(tareasPendientes({}, db).map((t) => t.id)).toEqual([otra.id]);
    expect(tareasPendientes({ cultivoId: cultivo }, db)).toEqual([]);
    expect(tareasHechas({}, 20, db)).toEqual([]);
    expect(resumenTareas(AHORA, ZONA, db)).toEqual({ vencidas: 0, hoy: 0, pendientes: 1 });
    expect(buscarTarea(pendiente.id, db)).toBeNull();
    const encontradas = buscar("limpiar", { zona: ZONA }, db).grupos.find((g) => g.tipo === "tarea");
    expect(encontradas?.total).toBe(1);
    expect(encontradas?.resultados.map((r) => r.titulo)).toEqual(["Limpiar el filtro"]);
    expect(buscar("paja", { zona: ZONA }, db).grupos.find((g) => g.tipo === "tarea")).toBeUndefined();

    // Ni marcarla hecha, ni posponerla, ni reabrirla.
    expect(completarTarea(pendiente.id, ZONA, AHORA, db)).toBeNull();
    expect(posponerTarea(pendiente.id, 1, ZONA, AHORA, db)).toBeNull();
    expect(reabrirTarea(hecha.id, db)).toBeNull();
    expect((db.prepare("SELECT hecha_en FROM tareas WHERE id = ?").get(hecha.id) as { hecha_en: number | null }).hecha_en).toBe(AHORA);
  });

  it("se recuperan como estaban", () => {
    const t = crearTarea({ tipo: "cultivo", titulo: "Cosechar", cultivo_id: cultivo, vence: AHORA + DIA, repetir_dias: 7 }, ZONA, AHORA, db);
    eliminarTarea(t.id, db, AHORA);
    expect(listarPapelera(AHORA + 60, db).tareas).toMatchObject([
      { id: t.id, titulo: "Cosechar", borrada_en: AHORA, cultivo_nombre: "Bloque A", estacion_nombre: "caja1" },
    ]);
    expect(recuperar("tarea", t.id, AHORA + 60, db)).toEqual({ tipo: "tarea", id: t.id, cultivo_id: cultivo, estacion_id: caja });
    expect(tareasPendientes({ cultivoId: cultivo }, db)).toEqual([t]);
    expect(listarPapelera(AHORA + 60, db).total).toBe(0);
    // Lo que no está en la papelera no se «recupera».
    expect(recuperar("tarea", t.id, AHORA + 60, db)).toBeNull();
    expect(recuperar("tarea", 999, AHORA, db)).toBeNull();
    expect(recuperar("tarea", NaN, AHORA, db)).toBeNull();
  });
});

describe("anotaciones borradas", () => {
  it("no cuentan en el diario, los totales, el rendimiento, las marcas, la fase, el informe, la búsqueda ni las exportaciones", () => {
    const fase = anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: INICIO + 5 * DIA }, db);
    const primera = anotar(cultivo, { tipo: "cosecha", texto: "primera tanda", peso_g: 300, ts: INICIO + 10 * DIA }, db);
    const segunda = anotar(cultivo, { tipo: "cosecha", texto: "segunda tanda", peso_g: 200, oleada: 2, ts: INICIO + 18 * DIA }, db);
    const nota = anotar(cultivo, { tipo: "nota", texto: "huele a anís", ts: INICIO + 2 * DIA }, db);
    const semana = semanaDe(INICIO + 18 * DIA, ZONA);
    const cosechaDeLaSemana = () => informeSemanal(caja, semana, { db, zona: ZONA, ahora_s: AHORA + 30 * DIA })?.cultivo;
    expect(listarCultivos(undefined, db)[0]).toMatchObject({ cosechado_g: 500, cosechas: 2, eficiencia_pct: 50 });
    expect(cosechaDeLaSemana()).toMatchObject({ cosechado_g: 200, cosechas: 1 });

    expect(eliminarAnotacion(segunda.id, db, AHORA)).toBe(cultivo);
    expect(eliminarAnotacion(fase.id, db, AHORA)).toBe(cultivo);
    expect(eliminarAnotacion(nota.id, db, AHORA)).toBe(cultivo);
    expect(eliminarAnotacion(nota.id, db, AHORA)).toBeNull();
    expect(cuenta("anotaciones")).toBe(4);

    expect(listarAnotaciones(cultivo, db).map((a) => a.id)).toEqual([primera.id]);
    expect(listarCultivos(undefined, db)[0]).toMatchObject({ cosechado_g: 300, cosechas: 1, eficiencia_pct: 30 });
    const r = rendimiento(cultivo, ZONA, db, AHORA)!;
    expect(r).toMatchObject({ cosechas: 1, total_g: 300, ultima_oleada: 1, fase_previa: null });
    expect(r.oleadas.map((o) => o.oleada)).toEqual([1]);
    expect(ultimaOleada(cultivo, db)).toBe(1);
    expect(marcasCultivo(caja, INICIO, AHORA, db).map((m) => m.etiqueta)).toEqual(["Cosecha: 300 g (primera tanda)"]);
    expect(faseDelCultivo({ id: cultivo, inicio: INICIO }, AHORA, ZONA, db).nombre).toBe("Inicio");
    expect(cosechaDeLaSemana()).toMatchObject({ cosechado_g: 0, cosechas: 0 });
    expect(buscar("anís", { zona: ZONA }, db).grupos.find((g) => g.tipo === "anotacion")).toBeUndefined();
    expect(buscar("tanda", { zona: ZONA }, db).grupos.find((g) => g.tipo === "anotacion")?.total).toBe(1);

    const anotaciones = csvAnotaciones(ZONA, undefined, db);
    expect(anotaciones.trim().split("\n")).toHaveLength(2);
    expect(anotaciones).toContain("primera tanda");
    expect(anotaciones).not.toMatch(/segunda tanda|Fructificación|anís/);
    expect(csvAnotaciones(ZONA, caja, db)).toBe(anotaciones);
    const cultivos = csvCultivos(ZONA, undefined, db).trim().split("\n");
    expect(cultivos).toHaveLength(2);
    expect(cultivos[1]).toMatch(/,300,1,30(\.0)?$|,300,/);
    expect(cultivos[1]).not.toContain("500");

    // Si se borra la primera cosecha, la primera pasa a ser la que queda.
    expect(diasHastaPrimeraCosecha({ id: cultivo, inicio: INICIO }, ZONA, db)).toBe(10);
    eliminarAnotacion(primera.id, db, AHORA);
    expect(diasHastaPrimeraCosecha({ id: cultivo, inicio: INICIO }, ZONA, db)).toBeNull();
    expect(listarCultivos(undefined, db)[0]).toMatchObject({ cosechado_g: 0, cosechas: 0 });
  });

  it("se recuperan con sus fotos, que mientras tanto ni se listan ni se sirven", () => {
    const a = anotarConFotos(cultivo, { tipo: "cosecha", texto: "con foto", peso_g: 120, ts: AHORA - DIA }, [
      { nombre: "a.jpg", bytes: JPEG },
      { nombre: "b.jpg", bytes: JPEG },
    ], db);
    const fotos = fotosDeCultivo(cultivo, db).get(a.id)!;
    expect(fotos).toHaveLength(2);

    eliminarAnotacion(a.id, db, AHORA);
    expect(cuenta("fotos")).toBe(2);
    expect(fotosDeCultivo(cultivo, db).size).toBe(0);
    expect(leerFoto(fotos[0].id, db)).toBeNull();
    expect(listarPapelera(AHORA, db).anotaciones).toMatchObject([
      { id: a.id, texto: "con foto", peso_g: 120, fotos: 2, cultivo_nombre: "Bloque A", borrada_en: AHORA },
    ]);

    expect(recuperar("anotacion", a.id, AHORA + 5, db)).toEqual({ tipo: "anotacion", id: a.id, cultivo_id: cultivo, estacion_id: caja });
    expect(listarAnotaciones(cultivo, db)).toEqual([a]);
    expect(fotosDeCultivo(cultivo, db).get(a.id)).toEqual(fotos);
    expect(leerFoto(fotos[0].id, db)).not.toBeNull();
    expect(listarCultivos(undefined, db)[0]).toMatchObject({ cosechado_g: 120, cosechas: 1 });
  });
});

describe("cambios de fase cancelados", () => {
  it("cancelar uno pendiente lo saca de la lista y de los próximos pasos, y el planificador no lo aplica", async () => {
    const p = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + DIA }, AHORA, db);
    const q = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + 2 * DIA }, AHORA, db);
    expect(proximosPasos(6, db).map((x) => x.programacion)).toEqual([p.id, q.id]);

    expect(cancelarProgramacion(p.id, AHORA + 10, db)).toMatchObject({ estado: "cancelada", borrada_en: AHORA + 10 });
    expect(listarProgramaciones(cultivo, db).map((x) => x.id)).toEqual([q.id]);
    expect(proximosPasos(6, db).map((x) => x.programacion)).toEqual([q.id]);
    expect(listarPapelera(AHORA + 10, db).fases).toMatchObject([
      { id: p.id, perfil_nombre: SHIITAKE.nombre, cultivo_nombre: "Bloque A", cultivo_cerrado: false },
    ]);
    // Llega su hora: no se aplica (ni se intenta hablar con la caja).
    const pide = vi.fn();
    const planificador = new Planificador({ db, ahora: () => AHORA + DIA + 60, fetch: pide as unknown as typeof fetch });
    expect(await planificador.vuelta()).toEqual({ aplicadas: [], fallidas: [], reintentos: [], canceladas: [] });
    expect(pide).not.toHaveBeenCalled();
    expect(listarAnotaciones(cultivo, db)).toEqual([]);
  });

  it("recuperarlo lo deja pendiente otra vez; no se puede con el cultivo cerrado ni pasadas 24 h de su hora", () => {
    const p = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + DIA }, AHORA, db);
    cancelarProgramacion(p.id, AHORA + 10, db);
    expect(recuperar("fase", p.id, AHORA + 20, db)).toEqual({ tipo: "fase", id: p.id, cultivo_id: cultivo, estacion_id: caja });
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "pendiente", detalle: "", borrada_en: null, actualizada_en: AHORA + 20 });
    expect(listarProgramaciones(cultivo, db).map((x) => x.id)).toEqual([p.id]);
    expect(listarPapelera(AHORA + 20, db).total).toBe(0);

    // Dentro del margen del planificador aún se recupera (lo aplicará en su próxima vuelta)…
    cancelarProgramacion(p.id, AHORA + 30, db);
    expect(recuperar("fase", p.id, AHORA + DIA + MARGEN_REINTENTO_S, db)).not.toBeNull();
    // …y pasado ese margen, no: quedaría fallido nada más recuperarlo.
    cancelarProgramacion(p.id, AHORA + 40, db);
    expect(() => recuperar("fase", p.id, AHORA + DIA + MARGEN_REINTENTO_S + 1, db)).toThrow(PapeleraInvalida);
    expect(() => recuperar("fase", p.id, AHORA + DIA + MARGEN_REINTENTO_S + 1, db)).toThrow(/más de 24 h/);
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "cancelada", borrada_en: AHORA + 40 });

    cerrarCultivo(cultivo, AHORA + 50, db);
    expect(() => recuperar("fase", p.id, AHORA + 60, db)).toThrow(/cerrado/);
    expect(listarPapelera(AHORA + 60, db).fases[0].cultivo_cerrado).toBe(true);
  });

  it("lo que cancela la web por su cuenta (cierre del cultivo) no va a la papelera, y cancelar algo ya resuelto no lo cambia", async () => {
    const p = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + 60 }, AHORA, db);
    cerrarCultivo(cultivo, AHORA + 30, db);
    const planificador = new Planificador({ db, ahora: () => AHORA + 120 });
    expect((await planificador.vuelta()).canceladas).toEqual([p.id]);
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "cancelada", borrada_en: null });
    expect(cancelarProgramacion(p.id, AHORA + 200, db)).toMatchObject({ estado: "cancelada", borrada_en: null });
    expect(listarProgramaciones(cultivo, db).map((x) => x.id)).toEqual([p.id]);
    expect(listarPapelera(AHORA + 200, db).total).toBe(0);
  });
});

describe("la papelera", () => {
  it("enseña lo de los últimos 30 días, de lo más reciente a lo más antiguo, y dice cuánto le queda", () => {
    const vieja = crearTarea({ tipo: "general", titulo: "Vieja" }, ZONA, AHORA, db);
    const media = crearTarea({ tipo: "general", titulo: "Media" }, ZONA, AHORA, db);
    const nueva = crearTarea({ tipo: "general", titulo: "Nueva" }, ZONA, AHORA, db);
    eliminarTarea(vieja.id, db, AHORA - DIAS_PAPELERA * DIA);
    eliminarTarea(media.id, db, AHORA - 29 * DIA - 3600);
    eliminarTarea(nueva.id, db, AHORA - 60);
    const papelera = listarPapelera(AHORA, db);
    expect(papelera.tareas.map((t) => t.titulo)).toEqual(["Nueva", "Media"]);
    expect(papelera.total).toBe(2);
    expect(contarPapelera(AHORA, db)).toBe(2);
    expect(diasQueQuedan(AHORA - 60, AHORA)).toBe(30);
    expect(diasQueQuedan(AHORA - 29 * DIA - 3600, AHORA)).toBe(1);
    expect(diasQueQuedan(AHORA - 15 * DIA, AHORA)).toBe(15);
  });

  it("borrar del todo solo actúa sobre lo que está en la papelera", () => {
    const t = crearTarea({ tipo: "general", titulo: "Sigue" }, ZONA, AHORA, db);
    const a = anotar(cultivo, { tipo: "nota", texto: "sigue" }, db);
    const p = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + DIA }, AHORA, db);
    expect(borrarDelTodo("tarea", t.id, db)).toBe(false);
    expect(borrarDelTodo("anotacion", a.id, db)).toBe(false);
    expect(borrarDelTodo("fase", p.id, db)).toBe(false);
    expect([cuenta("tareas"), cuenta("anotaciones"), cuenta("programaciones")]).toEqual([1, 1, 1]);
    eliminarTarea(t.id, db, AHORA);
    eliminarAnotacion(a.id, db, AHORA);
    cancelarProgramacion(p.id, AHORA, db);
    expect(borrarDelTodo("tarea", t.id, db)).toBe(true);
    expect(borrarDelTodo("anotacion", a.id, db)).toBe(true);
    expect(borrarDelTodo("fase", p.id, db)).toBe(true);
    expect([cuenta("tareas"), cuenta("anotaciones"), cuenta("programaciones")]).toEqual([0, 0, 0]);
    expect(recuperar("tarea", t.id, AHORA, db)).toBeNull();
  });

  it("se purga sola a los 30 días: lo borrado antes desaparece con sus fotos; lo demás, no", async () => {
    const conFotos = (texto: string) =>
      anotarConFotos(cultivo, { tipo: "nota", texto }, [{ nombre: "a.jpg", bytes: JPEG }, { nombre: "b.jpg", bytes: JPEG }], db);
    const antigua = conFotos("antigua");
    const reciente = conFotos("reciente");
    const viva = conFotos("viva");
    const tAntigua = crearTarea({ tipo: "general", titulo: "Antigua" }, ZONA, AHORA, db);
    const tReciente = crearTarea({ tipo: "general", titulo: "Reciente" }, ZONA, AHORA, db);
    const tViva = crearTarea({ tipo: "general", titulo: "Viva" }, ZONA, AHORA, db);
    const pAntigua = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + 40 * DIA }, AHORA, db);
    const pViva = programar(cultivo, { perfil: SHIITAKE.id, cuando: AHORA + 41 * DIA }, AHORA, db);
    const borrado = AHORA;
    eliminarAnotacion(antigua.id, db, borrado);
    eliminarTarea(tAntigua.id, db, borrado);
    cancelarProgramacion(pAntigua.id, borrado, db);
    eliminarAnotacion(reciente.id, db, borrado + DIA);
    eliminarTarea(tReciente.id, db, borrado + DIA);

    // A los 29 días y pico no se toca nada.
    expect(purgarPapelera(borrado + DIAS_PAPELERA * DIA - 1, db)).toEqual({ tareas: 0, anotaciones: 0, fotos: 0, fases: 0, especies: 0 });
    expect([cuenta("tareas"), cuenta("anotaciones"), cuenta("fotos"), cuenta("programaciones")]).toEqual([3, 3, 6, 2]);
    // Las fotos siguen en la base mientras la anotación está en la papelera.
    expect(recuperar("anotacion", antigua.id, borrado + 29 * DIA, db)).not.toBeNull();
    expect(fotosDeCultivo(cultivo, db).get(antigua.id)).toHaveLength(2);
    eliminarAnotacion(antigua.id, db, borrado);

    // A los 30 días justos, sí; y la purga va en la pasada diaria de mantenimiento.
    const r = await mantenerHistorico(null, { db, ahora: () => (borrado + DIAS_PAPELERA * DIA) * 1000, pausa: async () => {} });
    expect(r.papelera).toEqual({ tareas: 1, anotaciones: 1, fotos: 2, fases: 1, especies: 0 });
    expect(tareasPendientes({}, db).map((t) => t.id)).toEqual([tViva.id]);
    expect(listarAnotaciones(cultivo, db).map((a) => a.id)).toEqual([viva.id]);
    expect(listarProgramaciones(cultivo, db).map((p) => p.id)).toEqual([pViva.id]);
    expect([cuenta("tareas"), cuenta("anotaciones"), cuenta("fotos"), cuenta("programaciones")]).toEqual([2, 2, 4, 1]);
    expect(db.prepare("SELECT 1 FROM fotos WHERE anotacion_id = ?").get(antigua.id)).toBeUndefined();
    // Lo borrado un día después sigue en la papelera, y se va al día siguiente.
    expect(listarPapelera(borrado + DIAS_PAPELERA * DIA, db).total).toBe(2);
    expect(purgarPapelera(borrado + (DIAS_PAPELERA + 1) * DIA, db)).toEqual({ tareas: 1, anotaciones: 1, fotos: 2, fases: 0, especies: 0 });
    expect(cuenta("fotos")).toBe(2);
    // Purgar dos veces no hace nada más.
    expect(purgarPapelera(borrado + (DIAS_PAPELERA + 1) * DIA, db)).toEqual({ tareas: 0, anotaciones: 0, fotos: 0, fases: 0, especies: 0 });
  });

  it("borrar el cultivo se lleva también lo suyo de la papelera", () => {
    const t = crearTarea({ tipo: "cultivo", titulo: "Del cultivo", cultivo_id: cultivo }, ZONA, AHORA, db);
    const a = anotar(cultivo, { tipo: "nota", texto: "del cultivo" }, db);
    eliminarTarea(t.id, db, AHORA);
    eliminarAnotacion(a.id, db, AHORA);
    expect(listarPapelera(AHORA, db).total).toBe(2);
    eliminarCultivo(cultivo, db);
    expect(listarPapelera(AHORA, db).total).toBe(0);
    expect([cuenta("tareas"), cuenta("anotaciones")]).toEqual([0, 0]);
  });
});

describe("aviso temporal", () => {
  it("va y vuelve de la cookie; lo que no vale no se pinta", () => {
    const aviso = { texto: "Tarea borrada.", marca: 1_750_000_000_000, deshacer: { tipo: "tarea" as const, id: 7 } };
    expect(leerAviso(codificarAviso(aviso))).toEqual(aviso);
    expect(leerAviso(codificarAviso({ texto: "No se ha recuperado.", marca: 5, error: true }))).toEqual({
      texto: "No se ha recuperado.",
      marca: 5,
      error: true,
    });
    for (const malo of [undefined, null, "", "x", "[]", "null", '{"t":"","m":1}', '{"t":"hola"}', '{"t":7,"m":1}', `{"t":"${"a".repeat(LARGO_AVISO + 1)}","m":1}`]) {
      expect(leerAviso(malo), String(malo)).toBeNull();
    }
    // Un «deshacer» que no vale se ignora, pero el aviso sale.
    expect(leerAviso('{"t":"hola","m":1,"d":["cultivo",3]}')).toEqual({ texto: "hola", marca: 1 });
    expect(leerAviso('{"t":"hola","m":1,"d":["tarea","3"]}')).toEqual({ texto: "hola", marca: 1 });
    // El de una tarea recién hecha lleva también la siguiente que se creó (0 si ninguna).
    const hecha = { texto: "Hecha: «Regar».", marca: 2, deshacer: { tipo: "tarea_hecha" as const, id: 7, siguiente: 8 } };
    expect(leerAviso(codificarAviso(hecha))).toEqual(hecha);
    const sola = { texto: "Hecha.", marca: 2, deshacer: { tipo: "tarea_hecha" as const, id: 7, siguiente: null } };
    expect(leerAviso(codificarAviso(sola))).toEqual(sola);
    for (const d of ['["tarea_hecha",7]', '["tarea_hecha",7,-1]', '["tarea_hecha",0,0]', '["tarea_hecha",7,"8"]', '["tarea",7,8]']) {
      expect(leerAviso(`{"t":"hola","m":1,"d":${d}}`), d).toEqual({ texto: "hola", marca: 1 });
    }
    expect(codificarAviso({ texto: "a".repeat(500), marca: 1 }).length).toBeLessThan(LARGO_AVISO + 30);
    // Dura «unos 8 segundos» y la cookie, poco más.
    expect(DURACION_AVISO_MS).toBe(8000);
    expect(DURACION_COOKIE_AVISO_S * 1000).toBeGreaterThanOrEqual(DURACION_AVISO_MS);
    expect(DURACION_COOKIE_AVISO_S).toBeLessThanOrEqual(30);
  });

  it("el layout lo pinta en una región status que está siempre, con «Deshacer» y «Cerrar» como formularios", async () => {
    const { AvisoDeLaAccion } = await import("@/app/componentes/aviso-de-la-accion");
    const vacio = renderToStaticMarkup(await AvisoDeLaAccion());
    expect(vacio).toMatch(/^<div [^>]*role="status" aria-live="polite" data-avisos-temporales="true"><\/div>$/);

    compartida.cookies.set(COOKIE_AVISO, codificarAviso({ texto: "Tarea borrada.", marca: 42, deshacer: { tipo: "tarea", id: 7 } }));
    const html = renderToStaticMarkup(await AvisoDeLaAccion());
    expect(html).toMatch(/^<div [^>]*role="status"[^>]*data-avisos-temporales="true">/);
    expect(html).toMatch(/<div [^>]*data-aviso-temporal="42"><svg.*?<\/svg><p[^>]*>Tarea borrada\.<\/p>/);
    expect(html).not.toContain("data-error");
    expect(html).toMatch(/<form[^>]*><input type="hidden" name="tipo" value="tarea"\/><input type="hidden" name="id" value="7"\/><button (?=[^>]*type="submit")[^>]*>Deshacer<\/button><\/form>/);
    expect(html).toMatch(/<form[^>]*><button (?=[^>]*type="submit")[^>]*aria-label="Cerrar el aviso"/);

    // El de una tarea hecha: «Deshacer» la reabre, con la siguiente que hay que quitar.
    compartida.cookies.set(COOKIE_AVISO, codificarAviso({ texto: "Hecha: «Regar».", marca: 44, deshacer: { tipo: "tarea_hecha", id: 7, siguiente: 8 } }));
    expect(renderToStaticMarkup(await AvisoDeLaAccion())).toMatch(
      /<form[^>]*><input type="hidden" name="siguiente" value="8"\/><input type="hidden" name="id" value="7"\/><button (?=[^>]*type="submit")[^>]*>Deshacer<\/button><\/form>/,
    );

    compartida.cookies.set(COOKIE_AVISO, codificarAviso({ texto: "No se ha recuperado.", marca: 43, error: true }));
    const error = renderToStaticMarkup(await AvisoDeLaAccion());
    expect(error).toMatch(/<div [^>]*data-aviso-temporal="43" data-error="true">/);
    expect(error).not.toContain("Deshacer");
    // El layout lo lleva, y solo con sesión.
    expect(fuente("app/layout.tsx")).toContain("{dentro ? <AvisoDeLaAccion /> : null}");
  });
});

describe("acciones", () => {
  const avisoPuesto = () => leerAviso(compartida.cookies.get(COOKIE_AVISO));

  it("borrar una tarea no pregunta: va a la papelera y deja el aviso con «Deshacer», que la recupera", async () => {
    const { borrar } = await import("@/app/tareas/acciones");
    const { deshacer, cerrarAviso } = await import("@/app/sistema/papelera/acciones");
    const t = crearTarea({ tipo: "general", titulo: "Regar" }, ZONA, AHORA, db);
    await borrar(formulario({ id: t.id }));
    expect(tareasPendientes({}, db)).toEqual([]);
    expect(avisoPuesto()).toMatchObject({ texto: "Tarea borrada.", deshacer: { tipo: "tarea", id: t.id } });
    expect(compartida.opciones.get(COOKIE_AVISO)).toMatchObject({ path: "/", httpOnly: true, maxAge: DURACION_COOKIE_AVISO_S });

    await deshacer(formulario({ tipo: "tarea", id: t.id }));
    expect(tareasPendientes({}, db).map((x) => x.id)).toEqual([t.id]);
    expect(avisoPuesto()).toMatchObject({ texto: "Tarea recuperada." });
    expect(avisoPuesto()!.deshacer).toBeUndefined();

    await cerrarAviso();
    expect(avisoPuesto()).toBeNull();
    // Borrar algo que no existe no deja aviso.
    await borrar(formulario({ id: 999 }));
    expect(avisoPuesto()).toBeNull();
  });

  it("borrar una anotación y cancelar un cambio de fase, lo mismo", async () => {
    const { borrarAnotacion, cancelarFase } = await import("@/app/cultivos/acciones");
    const { recuperar: accionRecuperar } = await import("@/app/sistema/papelera/acciones");
    const a = anotar(cultivo, { tipo: "cosecha", texto: "tanda", peso_g: 90 }, db);
    await borrarAnotacion(formulario({ id: a.id }));
    expect(listarAnotaciones(cultivo, db)).toEqual([]);
    expect(avisoPuesto()).toMatchObject({ texto: "Anotación borrada.", deshacer: { tipo: "anotacion", id: a.id } });
    await accionRecuperar(formulario({ tipo: "anotacion", id: a.id }));
    expect(listarAnotaciones(cultivo, db).map((x) => x.id)).toEqual([a.id]);
    expect(avisoPuesto()).toMatchObject({ texto: "Anotación recuperada." });

    const ahora = Math.floor(Date.now() / 1000);
    const p = programar(cultivo, { perfil: SHIITAKE.id, cuando: ahora + DIA }, ahora, db);
    await cancelarFase(formulario({ id: p.id }));
    expect(listarProgramaciones(cultivo, db)).toEqual([]);
    expect(avisoPuesto()).toMatchObject({ texto: "Cambio de fase cancelado.", deshacer: { tipo: "fase", id: p.id } });
    await accionRecuperar(formulario({ tipo: "fase", id: p.id }));
    expect(listarProgramaciones(cultivo, db)).toMatchObject([{ id: p.id, estado: "pendiente" }]);

    // Lo que no se puede recuperar lo dice, como error y sin «Deshacer».
    await cancelarFase(formulario({ id: p.id }));
    cerrarCultivo(cultivo, ahora, db);
    await accionRecuperar(formulario({ tipo: "fase", id: p.id }));
    expect(avisoPuesto()).toMatchObject({ error: true });
    expect(avisoPuesto()!.texto).toMatch(/No se ha recuperado.*cerrado/);
    await accionRecuperar(formulario({ tipo: "tarea", id: 999 }));
    expect(avisoPuesto()).toMatchObject({ texto: "Eso ya no está en la papelera.", error: true });
    // Un formulario que no vale no hace nada.
    compartida.cookies.clear();
    await accionRecuperar(formulario({ tipo: "cultivo", id: cultivo }));
    await accionRecuperar(formulario({ tipo: "tarea", id: "1 OR 1=1" }));
    expect(avisoPuesto()).toBeNull();
  });

  it("borrar del todo desde la papelera", async () => {
    const { borrarDefinitivamente } = await import("@/app/sistema/papelera/acciones");
    const t = crearTarea({ tipo: "general", titulo: "Fuera" }, ZONA, AHORA, db);
    // Lo que no está en la papelera no se borra por aquí.
    await borrarDefinitivamente(formulario({ tipo: "tarea", id: t.id }));
    expect(cuenta("tareas")).toBe(1);
    expect(avisoPuesto()).toBeNull();
    eliminarTarea(t.id, db);
    await borrarDefinitivamente(formulario({ tipo: "tarea", id: t.id }));
    expect(cuenta("tareas")).toBe(0);
    expect(avisoPuesto()).toMatchObject({ texto: "Borrado del todo." });
    expect(avisoPuesto()!.deshacer).toBeUndefined();
  });

  it("con SETOPS_CLAVE y sin sesión no hacen nada", async () => {
    const acciones = await import("@/app/sistema/papelera/acciones");
    const t = crearTarea({ tipo: "general", titulo: "Protegida" }, ZONA, AHORA, db);
    eliminarTarea(t.id, db);
    process.env.SETOPS_CLAVE = "secreta";
    const datos = formulario({ tipo: "tarea", id: t.id });
    await expect(acciones.recuperar(datos)).rejects.toThrow(/iniciar sesión/);
    await expect(acciones.deshacer(datos)).rejects.toThrow(/iniciar sesión/);
    await expect(acciones.borrarDefinitivamente(datos)).rejects.toThrow(/iniciar sesión/);
    await expect(acciones.cerrarAviso()).rejects.toThrow(/iniciar sesión/);
    expect(listarPapelera(Math.floor(Date.now() / 1000), db).total).toBe(1);
  });
});

describe("en pantalla", () => {
  it("/sistema/papelera lista lo borrado por tipo, con «Recuperar» y «Borrar del todo» con confirmación", async () => {
    const { default: Papelera, metadata } = await import("@/app/sistema/papelera/page");
    expect(metadata.title).toBe("Papelera · Sistema");
    expect(renderToStaticMarkup(await Papelera())).toContain("La papelera está vacía.");

    const ahora = Math.floor(Date.now() / 1000);
    const t = crearTarea({ tipo: "compra", titulo: "Comprar paja" }, ZONA, ahora, db);
    const a = anotarConFotos(cultivo, { tipo: "cosecha", texto: "tanda", peso_g: 250 }, [{ nombre: "a.jpg", bytes: JPEG }], db);
    const p = programar(cultivo, { perfil: SHIITAKE.id, cuando: ahora + DIA }, ahora, db);
    eliminarTarea(t.id, db, ahora - 3600);
    eliminarAnotacion(a.id, db, ahora - 2 * DIA);
    cancelarProgramacion(p.id, ahora - 60, db);

    const html = renderToStaticMarkup(await Papelera());
    expect(html).not.toContain("La papelera está vacía.");
    expect([...html.matchAll(/data-papelera-grupo="([^"]+)"><h2>([^<]+)/g)].map((m) => [m[1], m[2].trim()])).toEqual([
      ["tarea", "Tareas"],
      ["anotacion", "Anotaciones del diario"],
      ["fase", "Cambios de fase cancelados"],
    ]);
    expect(html).toContain(`data-papelera="tarea-${t.id}"`);
    expect(html).toContain("Comprar paja");
    expect(html).toContain("250 g · tanda");
    expect(html).toContain("con 1 foto");
    expect(html).toContain("se borra del todo en 28 días");
    expect(html).toContain("se borra del todo en 30 días");
    // Recuperar: un formulario por fila, sin preguntar. Borrar del todo: con su confirmación.
    expect(html.match(/<button (?=[^>]*type="submit")[^>]*aria-label="Recuperar [^"]+"[^>]*>Recuperar<\/button>/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Recuperar la tarea «Comprar paja»"');
    expect(html.match(/<details[^>]*data-boton-confirmar[^>]*><summary aria-label="Borrar del todo [^"]+">Borrar del todo…<\/summary>/g)).toHaveLength(3);
    expect(html).toContain("La anotación se borra de verdad, con su foto. No se puede deshacer.");
    expect(html.match(/Sí, borrar del todo<\/button>/g)).toHaveLength(3);

    // Un cambio de fase que ya no se puede recuperar lo dice y no ofrece el botón.
    cerrarCultivo(cultivo, ahora, db);
    const cerrado = renderToStaticMarkup(await Papelera());
    expect(cerrado).toContain("no se puede recuperar: el cultivo está cerrado");
    expect(cerrado.match(/>Recuperar<\/button>/g)).toHaveLength(2);
  });

  it("lo reversible ya no pregunta y lo irreversible sigue con su confirmación", () => {
    // Las secciones de la página de un cultivo, cada una en su archivo de secciones/.
    const cultivoTsx = ["diario", "fases", "ajustes"].map((f) => fuente(`app/cultivos/[id]/secciones/${f}.tsx`)).join("\n");
    // Borrar una anotación y cancelar un cambio de fase: formularios directos (BotonBorrar).
    expect(cultivoTsx).toMatch(/<BotonBorrar\s+accion=\{borrarAnotacion\}/);
    expect(cultivoTsx).toMatch(/<BotonBorrar\s+accion=\{cancelarFase\}/);
    expect(cultivoTsx).not.toMatch(/<BotonConfirmar\s+accion=\{(borrarAnotacion|cancelarFase)\}/);
    // Borrar una foto suelta y borrar el cultivo: con el modal.
    expect(cultivoTsx).toMatch(/<BotonConfirmar\s+accion=\{borrarFoto\}/);
    expect(cultivoTsx).toMatch(/<BotonConfirmar\s+accion=\{borrar\}/);
    // Borrar una tarea: un formulario directo, como antes (BotonBorrar).
    expect(fuente("app/componentes/tareas.tsx")).toMatch(/<BotonBorrar accion=\{borrar\}/);
    // Quitar una estación: su página de confirmación.
    expect(fuente("app/acciones.ts")).toContain('if (datos.get("confirmar") !== CONFIRMACION_QUITAR) return;');
    // Borrar del todo: con el modal.
    expect(fuente("app/sistema/papelera/page.tsx")).toMatch(/<BotonConfirmar\s+accion=\{borrarDefinitivamente\}/);
  });

  it("el aviso temporal está en el catálogo de componentes", async () => {
    const { SECCIONES_CATALOGO } = await import("@/app/referencia/componentes/secciones");
    expect(SECCIONES_CATALOGO.map((s) => s.id)).toContain("aviso-temporal");
    expect(fuente("app/referencia/componentes/piezas/aviso-temporal.tsx")).toContain("<EjemploAvisoTemporal />");
  });
});
