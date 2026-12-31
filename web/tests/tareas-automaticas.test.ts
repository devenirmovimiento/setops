// Tareas que se crean solas y que avisan: las plantillas de tarea de las fases de una receta
// (src/lib/tareas-receta.ts) al empezar un cultivo, al cambiarlo de fase a mano y cuando el
// planificador llega a un cambio de fase, sin duplicarse; la tarea de un aviso de
// mantenimiento (una por aviso); el resumen diario por los canales de alerta
// (src/lib/resumen-tareas.ts); `GET /api/v1/tareas` y el contador de la barra lateral.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Navegacion } from "@/app/componentes/navegacion";
import { AvisosMantenimiento, SeccionMantenimiento } from "@/app/componentes/seccion-mantenimiento";
import { ListaTareas } from "@/app/componentes/tareas";
import { guardar as guardarRecetaDesdeFormulario } from "@/app/recetas/acciones";
import { completarConMantenimiento } from "@/app/tareas/acciones";
import { listaTareas } from "@/lib/api-v1";
import type { Canal, Notificacion } from "@/lib/canales-alerta";
import { listarActividad } from "@/lib/centro-actividad";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { cambiarFase } from "@/lib/flujo";
import { UMBRALES_POR_DEFECTO, estadoMantenimiento, guardarDuracionDeposito, listarMantenimientos, registrarMantenimiento } from "@/lib/mantenimiento";
import { entradasNav, insigniaTareas, ordenarNav } from "@/lib/navegacion";
import { Planificador, listarProgramaciones } from "@/lib/programaciones";
import {
  RECETAS_PREDEFINIDAS,
  RecetaInvalida,
  buscarReceta,
  crearCultivoConReceta,
  guardarReceta,
  listarRecetasPropias,
  validarReceta,
} from "@/lib/recetas";
import {
  AJUSTE_RESUMEN_PENDIENTE,
  AJUSTE_ULTIMO_RESUMEN,
  PlanificadorResumenTareas,
  guardarHoraResumen,
  leerHoraResumen,
  textoResumenDiario,
} from "@/lib/resumen-tareas";
import {
  completarTarea,
  crearTarea,
  crearTareaDeMantenimiento,
  inicioDelDia,
  sumarDias,
  tareaDeMantenimiento,
  tareasPendientes,
  type TareaConNombres,
} from "@/lib/tareas";
import { crearTareasDeFase } from "@/lib/tareas-receta";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/tareas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
// La zona de la web, la misma que usan las acciones (zonaHoraria()).
vi.mock("@/lib/zona-horaria", async (original) => ({
  ...(await original<typeof import("@/lib/zona-horaria")>()),
  zonaHoraria: () => "Europe/Madrid",
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// 1 de diciembre de 2026, 10:00 en Madrid.
const INICIO = Date.UTC(2026, 11, 1, 9, 0) / 1000;
const HOY = inicioDelDia(INICIO, ZONA);
const dia = (n: number) => sumarDias(HOY, n, ZONA);
const GIRGOLA = "predefinida:girgola";

let db: DatabaseSync;
let estacion: Estacion;
let sim: SimuladorEnMarcha | null = null;

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
});

afterEach(async () => {
  if (sim) await sim.parar();
  sim = null;
  db.close();
  compartida.db = null;
});

/** Las tareas de un cultivo que no están en la papelera (pendientes y hechas). */
function delCultivo(cultivoId: number): TareaConNombres[] {
  return db
    .prepare("SELECT * FROM tareas WHERE cultivo_id = ? AND borrada_en IS NULL ORDER BY vence, id")
    .all(cultivoId) as unknown as TareaConNombres[];
}

const resumen = (ts: TareaConNombres[]) => ts.map((t) => [t.titulo, t.vence, t.fase]);

describe("plantillas de tarea en las recetas", () => {
  it("las recetas predefinidas traen plantillas válidas: revisar la contaminación al incubar y abrir al fructificar", () => {
    for (const r of RECETAS_PREDEFINIDAS) {
      expect(() => validarReceta({ nombre: r.nombre, fases: r.fases, transiciones: r.transiciones }, db), r.nombre).not.toThrow();
      if (r.tipo !== "seta") continue;
      const [incubacion, fructificacion] = r.fases;
      expect(incubacion.tareas!.filter((t) => t.titulo === "Revisar si hay contaminación").map((t) => t.dia)).toEqual([3, 7]);
      expect(fructificacion.tareas!.some((t) => t.dia === 0)).toBe(true);
    }
    expect(buscarReceta(GIRGOLA, db)!.fases[1].tareas![0]).toMatchObject({ titulo: "Abrir la bolsa", dia: 0 });
  });

  it("una receta propia guarda sus plantillas por fase y las sustituye al editarla", () => {
    const fases = [
      {
        nombre: "Incubación",
        perfil: "predefinido:incubacion",
        dias: 10,
        tareas: [
          { titulo: "  Mirar   el grano ", tipo: "cultivo" as const, dia: 2, repetir_dias: null },
          { titulo: "Agitar el frasco", tipo: "preparacion" as const, dia: 0, repetir_dias: 3 },
        ],
      },
      { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null },
    ];
    const r = guardarReceta({ nombre: "Grano", fases }, null, db);
    expect(r.fases[0].tareas).toEqual([
      { titulo: "Mirar el grano", tipo: "cultivo", dia: 2, repetir_dias: null },
      { titulo: "Agitar el frasco", tipo: "preparacion", dia: 0, repetir_dias: 3 },
    ]);
    expect(r.fases[1].tareas).toEqual([]);
    const id = Number(r.id.split(":")[1]);
    guardarReceta({ nombre: "Grano", fases: [{ ...fases[0], tareas: [fases[0].tareas![1]] }, fases[1]] }, id, db);
    expect(listarRecetasPropias(db)[0].fases[0].tareas!.map((t) => t.titulo)).toEqual(["Agitar el frasco"]);
  });

  it("rechaza una plantilla fuera de la fase, sin título, de un tipo que no existe o que se repite mal", () => {
    const con = (tarea: object, dias: number | null = 10) =>
      () =>
        validarReceta(
          { nombre: "X", fases: [{ nombre: "Única", perfil: "predefinido:incubacion", dias, tareas: [tarea as never] }] },
          db,
        );
    const base = { titulo: "Mirar", tipo: "cultivo", dia: 1, repetir_dias: null };
    expect(con({ ...base, dia: 10 })).toThrow(/de 0 a 9: la fase dura 10 días/);
    expect(con({ ...base, dia: -1 })).toThrow(RecetaInvalida);
    expect(con({ ...base, dia: 1.5 })).toThrow(RecetaInvalida);
    expect(con({ ...base, dia: 119 }, null)).not.toThrow();
    expect(con({ ...base, titulo: "  " })).toThrow(/Pon un título/);
    expect(con({ ...base, tipo: "fiesta" })).toThrow(/tipo/);
    expect(con({ ...base, repetir_dias: 0 })).toThrow(/repetir/);
    expect(() =>
      validarReceta(
        {
          nombre: "X",
          fases: [{ nombre: "Única", perfil: "predefinido:incubacion", dias: 10, tareas: Array.from({ length: 6 }, () => base as never) }],
        },
        db,
      ),
    ).toThrow(/como mucho 5 tareas/);
  });

  it("el formulario de recetas lee las plantillas de cada fase y se salta las filas sin título", async () => {
    const datos = new FormData();
    datos.set("nombre", "Desde el formulario");
    datos.set("fase_nombre_0", "Incubación");
    datos.set("fase_perfil_0", "predefinido:incubacion");
    datos.set("fase_dias_0", "12");
    datos.set("fase_0_tarea_0_titulo", "Revisar el bloque");
    datos.set("fase_0_tarea_0_tipo", "cultivo");
    datos.set("fase_0_tarea_0_dia", "");
    datos.set("fase_0_tarea_0_repetir", "4");
    datos.set("fase_0_tarea_1_titulo", "");
    datos.set("fase_0_tarea_1_dia", "3");
    const r = await guardarRecetaDesdeFormulario(null, datos);
    expect(r).toMatchObject({ ok: true });
    expect(listarRecetasPropias(db)[0].fases[0].tareas).toEqual([
      { titulo: "Revisar el bloque", tipo: "cultivo", dia: 0, repetir_dias: 4 },
    ]);

    datos.set("fase_0_tarea_0_dia", "30");
    const mal = await guardarRecetaDesdeFormulario(null, datos);
    expect(mal.ok).toBe(false);
    expect(mal.mensaje).toMatch(/la fase dura 12 días/);
    // Lo escrito vuelve al formulario.
    expect(mal.valores!.fases[0].tareas![0]).toMatchObject({ titulo: "Revisar el bloque", dia: "30", repetir: "4" });
  });
});

describe("al entrar un cultivo en una fase", () => {
  it("empezar un cultivo con receta crea las tareas de la primera fase, ligadas al cultivo y a su cambio de fase", () => {
    const { cultivo, programaciones } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    const tareas = delCultivo(cultivo.id);
    expect(resumen(tareas)).toEqual([
      ["Revisar si hay contaminación", dia(3), "Incubación"],
      ["Revisar si hay contaminación", dia(7), "Incubación"],
    ]);
    for (const t of tareas) {
      expect(t).toMatchObject({ tipo: "cultivo", cultivo_id: cultivo.id, estacion_id: estacion.id, programacion_id: programaciones[0].id });
      expect(t.detalle).toBe("De la receta «Gírgola», fase «Incubación».");
    }
  });

  it("con la fase ya empezada no crea las que ya habrían pasado; las que se repiten empiezan desde hoy", () => {
    // Melena: 21 días de incubación; revisar la colonización el día 14 y cada 7.
    const inicio = INICIO - 20 * DIA;
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Melena", inicio }, "predefinida:melena", ZONA, INICIO, db);
    expect(resumen(delCultivo(cultivo.id))).toEqual([["Revisar cómo va la colonización", dia(1), "Incubación"]]);
  });

  it("cambiar de fase a mano crea las de la fase nueva y manda a la papelera las de la anterior que aún no tocaban", () => {
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    const ahora = INICIO + 5 * DIA;
    cambiarFase(cultivo.id, GIRGOLA, 1, ZONA, ahora, db);
    // La del día 3 (vencida, sin hacer) se queda; la del día 7 ya no es de la fase.
    expect(resumen(delCultivo(cultivo.id))).toEqual([
      ["Revisar si hay contaminación", dia(3), "Incubación"],
      ["Abrir la bolsa", dia(5), "Fructificación"],
      ["Revisar si salen primordios", dia(9), "Fructificación"],
    ]);
    const enPapelera = db.prepare("SELECT titulo, vence FROM tareas WHERE cultivo_id = ? AND borrada_en IS NOT NULL").all(cultivo.id);
    expect(enPapelera).toEqual([{ titulo: "Revisar si hay contaminación", vence: dia(7) }]);
  });

  it("volver a la misma fase el mismo día no duplica sus tareas, tampoco pasando por otra", () => {
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    const ahora = INICIO + 5 * DIA;
    cambiarFase(cultivo.id, GIRGOLA, 1, ZONA, ahora, db);
    cambiarFase(cultivo.id, GIRGOLA, 1, ZONA, ahora + 600, db);
    cambiarFase(cultivo.id, GIRGOLA, 0, ZONA, ahora + 1200, db);
    cambiarFase(cultivo.id, GIRGOLA, 1, ZONA, ahora + 1800, db);
    const fructificacion = delCultivo(cultivo.id).filter((t) => t.fase === "Fructificación");
    expect(resumen(fructificacion)).toEqual([
      ["Abrir la bolsa", dia(5), "Fructificación"],
      ["Revisar si salen primordios", dia(9), "Fructificación"],
    ]);
    // Hecha ya hoy: tampoco vuelve a salir.
    completarTarea(fructificacion[0].id, ZONA, ahora + 1900, db);
    cambiarFase(cultivo.id, GIRGOLA, 1, ZONA, ahora + 2000, db);
    expect(delCultivo(cultivo.id).filter((t) => t.titulo === "Abrir la bolsa")).toHaveLength(1);
  });

  it("otro día, volver a empezar la fase crea sus tareas de nuevo, contando desde ese día", () => {
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    cambiarFase(cultivo.id, GIRGOLA, 0, ZONA, INICIO + 2 * DIA, db);
    expect(resumen(tareasPendientes({ cultivoId: cultivo.id }, db))).toEqual([
      ["Revisar si hay contaminación", dia(5), "Incubación"],
      ["Revisar si hay contaminación", dia(9), "Incubación"],
    ]);
  });

  it("una tarea de receta que se repite sigue siendo de su fase y se retira al cambiar de fase", () => {
    const r = guardarReceta(
      {
        nombre: "Con riego",
        fases: [
          { nombre: "Fructificar", perfil: "predefinido:girgola", dias: 20, tareas: [{ titulo: "Pulverizar", tipo: "cultivo", dia: 0, repetir_dias: 2 }] },
          { nombre: "Descanso", perfil: "predefinido:incubacion", dias: null },
        ],
      },
      null,
      db,
    );
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "C", inicio: INICIO }, r.id, ZONA, INICIO, db);
    const [primera] = tareasPendientes({ cultivoId: cultivo.id }, db);
    const siguiente = completarTarea(primera.id, ZONA, INICIO + 60, db)!.siguiente!;
    expect(siguiente).toMatchObject({ fase: "Fructificar", vence: dia(2), repetir_dias: 2 });
    cambiarFase(cultivo.id, r.id, 1, ZONA, INICIO + DIA, db);
    expect(tareasPendientes({ cultivoId: cultivo.id }, db)).toEqual([]);
  });

  it("el planificador crea las de la fase a la que llega y no repite las que ya creó el cambio a mano", async () => {
    const { cultivo, programaciones } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    let ahora = INICIO;
    const planificador = new Planificador({ db, ahora: () => ahora, timeoutMs: 2000, zona: ZONA });
    // Aplica la primera fase: sus tareas ya estaban.
    expect((await planificador.vuelta()).aplicadas).toEqual([programaciones[0].id]);
    expect(delCultivo(cultivo.id)).toHaveLength(2);

    // A las 09:00 del día 14 pasa a fructificar.
    ahora = programaciones[1].cuando + 60;
    expect((await planificador.vuelta()).aplicadas).toEqual([programaciones[1].id]);
    const nuevas = delCultivo(cultivo.id).filter((t) => t.fase === "Fructificación");
    expect(resumen(nuevas)).toEqual([
      ["Abrir la bolsa", dia(14), "Fructificación"],
      ["Revisar si salen primordios", dia(18), "Fructificación"],
    ]);
    expect(nuevas.every((t) => t.programacion_id === programaciones[1].id)).toBe(true);
    // Una segunda vuelta no hace nada.
    await planificador.vuelta();
    expect(delCultivo(cultivo.id)).toHaveLength(4);

    // Cambio a mano: crea al momento; el planificador, al aplicar ese cambio, no repite.
    ahora += 3600;
    const cambio = cambiarFase(cultivo.id, GIRGOLA, 0, ZONA, ahora, db);
    const antes = delCultivo(cultivo.id).length;
    expect((await planificador.vuelta()).aplicadas).toEqual([cambio.programadas[0].id]);
    expect(delCultivo(cultivo.id)).toHaveLength(antes);
    expect(listarProgramaciones(cultivo.id, db).find((p) => p.id === cambio.programadas[0].id)?.estado).toBe("aplicada");
  });

  it("un cambio de fase ya tratado no vuelve a crear sus tareas aunque se hayan borrado", () => {
    const { cultivo, programaciones } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    db.prepare("UPDATE tareas SET borrada_en = ? WHERE cultivo_id = ?").run(INICIO, cultivo.id);
    const fase = buscarReceta(GIRGOLA, db)!.fases[0];
    expect(crearTareasDeFase(cultivo.id, fase, INICIO, programaciones[0].id, ZONA, INICIO + 60, db).creadas).toEqual([]);
  });

  it("sin plantillas o con el cultivo cerrado no crea nada", () => {
    const sinNada = crearCultivo(estacion.id, { nombre: "A mano", inicio: INICIO }, db);
    expect(crearTareasDeFase(sinNada.id, { nombre: "Libre" }, INICIO, null, ZONA, INICIO, db)).toEqual({ creadas: [], retiradas: 0 });
    db.prepare("UPDATE cultivos SET fin = ? WHERE id = ?").run(INICIO, sinNada.id);
    expect(
      crearTareasDeFase(sinNada.id, { nombre: "Libre", tareas: [{ titulo: "X", tipo: "cultivo", dia: 0, repetir_dias: null }] }, INICIO, null, ZONA, INICIO, db)
        .creadas,
    ).toEqual([]);
  });

  it("en la lista, la tarea dice de qué fase viene, una sola vez", () => {
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    const html = renderToStaticMarkup(createElement(ListaTareas, { tareas: delCultivo(cultivo.id), ahora_s: INICIO, zona: ZONA }));
    // Cada tarea, una vez: la nombra su detalle y la línea de datos no la repite.
    const tareas = html.split("<li ").slice(1);
    expect(tareas.length).toBeGreaterThan(0);
    for (const tarea of tareas) expect(tarea.match(/«Incubación»/g)).toHaveLength(1);
  });

  it("si el detalle ya no nombra la fase, la dice la línea de datos", () => {
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, GIRGOLA, ZONA, INICIO, db);
    const [tarea] = delCultivo(cultivo.id);
    const html = renderToStaticMarkup(createElement(ListaTareas, { tareas: [{ ...tarea, detalle: "" }], ahora_s: INICIO, zona: ZONA }));
    expect(html).toContain("de la fase «Incubación»");
  });
});

describe("del mantenimiento a las tareas", () => {
  const ahoraMs = () => Date.now() + 40 * DIA * 1000;

  it("una tarea por aviso: crearla dos veces devuelve la misma, y «Hecho hoy» la da por hecha", () => {
    const a = crearTareaDeMantenimiento(estacion.id, "limpieza", "Limpiar la caja", "", ZONA, INICIO, db)!;
    const b = crearTareaDeMantenimiento(estacion.id, "limpieza", "Limpiar la caja", "", ZONA, INICIO + 60, db)!;
    expect(a.creada).toBe(true);
    expect(b).toEqual({ tarea: a.tarea, creada: false });
    expect(a.tarea).toMatchObject({ tipo: "mantenimiento", estacion_id: estacion.id, mantenimiento: "limpieza", vence: HOY });
    // Otro tipo es otro aviso.
    expect(crearTareaDeMantenimiento(estacion.id, "filtro", "Cambiar el filtro HEPA", "", ZONA, INICIO, db)!.creada).toBe(true);

    registrarMantenimiento(estacion.id, "limpieza", "", { db, ahora: (INICIO + 120) * 1000 });
    expect(tareaDeMantenimiento(estacion.id, "limpieza", db)).toBeNull();
    expect(db.prepare("SELECT hecha_en FROM tareas WHERE id = ?").get(a.tarea.id)).toEqual({ hecha_en: INICIO + 120 });
    // Hecha la anterior, el siguiente aviso puede tener la suya.
    expect(crearTareaDeMantenimiento(estacion.id, "limpieza", "Limpiar la caja", "", ZONA, INICIO + 180, db)!.creada).toBe(true);
    expect(crearTareaDeMantenimiento(999, "limpieza", "Limpiar la caja", "", ZONA, INICIO, db)).toBeNull();
  });

  it("hacer la tarea ofrece apuntar el mantenimiento: «Hecha y apuntar el mantenimiento» hace las dos cosas", async () => {
    const { tarea } = crearTareaDeMantenimiento(estacion.id, "filtro", "Cambiar el filtro HEPA", "", ZONA, INICIO, db)!;
    const html = renderToStaticMarkup(createElement(ListaTareas, { tareas: [tarea], ahora_s: INICIO, zona: ZONA }));
    expect(html).toContain("Hecha y apuntar el mantenimiento");

    const datos = new FormData();
    datos.set("id", String(tarea.id));
    await completarConMantenimiento(datos);
    expect(listarMantenimientos(estacion.id, 10, db).map((m) => [m.tipo, m.nota])).toEqual([["filtro", "Desde su tarea."]]);
    expect(tareaDeMantenimiento(estacion.id, "filtro", db)).toBeNull();
    // Una tarea normal no lo ofrece.
    const normal = crearTarea({ tipo: "general", titulo: "Otra" }, ZONA, INICIO, db);
    expect(renderToStaticMarkup(createElement(ListaTareas, { tareas: [normal], ahora_s: INICIO, zona: ZONA }))).not.toContain(
      "apuntar el mantenimiento",
    );
  });

  it("la de limpiar el depósito ofrece apuntar también el relleno, solo si la caja lleva su cuenta", async () => {
    const crear = () => crearTareaDeMantenimiento(estacion.id, "limpieza_deposito", "Vaciar y limpiar el depósito", "", ZONA, INICIO, db)!.tarea;
    const lista = (t: TareaConNombres) => renderToStaticMarkup(createElement(ListaTareas, { tareas: [t], ahora_s: INICIO, zona: ZONA }));
    const hacer = async (t: TareaConNombres, conRelleno: boolean) => {
      db.exec("DELETE FROM mantenimientos");
      const datos = new FormData();
      datos.set("id", String(t.id));
      if (conRelleno) datos.set("con_relleno", "1");
      await completarConMantenimiento(datos);
      expect(tareaDeMantenimiento(estacion.id, "limpieza_deposito", db)).toBeNull();
      return listarMantenimientos(estacion.id, 10, db).map((m) => m.tipo).sort();
    };
    let t = crear();
    expect(lista(t)).not.toContain("con_relleno");
    // Sin la cuenta del depósito, aunque se pida no se apunta.
    expect(await hacer(t, true)).toEqual(["limpieza_deposito"]);

    guardarDuracionDeposito(estacion.id, 36, db);
    t = crear();
    expect(lista(t)).toMatch(/<button (?=[^>]*name="con_relleno")(?=[^>]*value="1")[^>]*>Hecha, y rellenado</);
    expect(await hacer(t, false)).toEqual(["limpieza_deposito"]);
    expect(await hacer(crear(), true)).toEqual(["deposito", "limpieza_deposito"]);
    // La de otro mantenimiento no lo ofrece.
    expect(lista(crearTareaDeMantenimiento(estacion.id, "limpieza", "Limpiar la caja", "", ZONA, INICIO, db)!.tarea)).not.toContain("con_relleno");
  });

  it("el aviso de un mantenimiento vencido ofrece «Crear tarea» y, si ya la tiene, enlaza con ella", () => {
    // Solo la limpieza de la caja vencida: la del depósito, con su plazo de tres días, lo estaría también.
    const estado = estadoMantenimiento(estacion.id, { db, ahora: ahoraMs(), umbrales: { ...UMBRALES_POR_DEFECTO, limpieza_deposito_dias: null } });
    expect(estado.find((e) => e.tipo === "limpieza")!.vencido).toBe(true);
    const aviso = () =>
      renderToStaticMarkup(createElement(AvisosMantenimiento, { estado, enlace: "/x", estacionId: estacion.id }));
    expect(aviso()).toContain('data-crear-tarea="limpieza"');
    expect(aviso()).toContain("Crear tarea");
    const { tarea } = crearTareaDeMantenimiento(estacion.id, "limpieza", "Limpiar la caja", "", ZONA, INICIO, db)!;
    expect(aviso()).toContain(`href="/tareas?tarea=${tarea.id}#tarea-${tarea.id}"`);
    expect(aviso()).not.toContain('data-crear-tarea="limpieza"');
    // Sin estación (como antes), solo el enlace para apuntarlo.
    expect(renderToStaticMarkup(createElement(AvisosMantenimiento, { estado, enlace: "/x" }))).not.toContain("Crear tarea");
    // En la sección, la tarjeta de lo vencido también.
    const seccion = renderToStaticMarkup(
      createElement(SeccionMantenimiento, { estacionId: estacion.id, estado, deposito_h: null, zona: ZONA }),
    );
    expect(seccion).toContain(`href="/tareas?tarea=${tarea.id}#tarea-${tarea.id}"`);
    // Lo que no ha vencido no lo ofrece.
    expect(seccion).not.toContain("data-crear-tarea");
    db.prepare("UPDATE tareas SET borrada_en = 1 WHERE id = ?").run(tarea.id);
    expect(
      renderToStaticMarkup(createElement(SeccionMantenimiento, { estacionId: estacion.id, estado, deposito_h: null, zona: ZONA })),
    ).toContain('data-crear-tarea="limpieza"');
  });
});

describe("resumen diario de tareas", () => {
  /** 08:00 en Madrid del día `n` desde INICIO, más `min` minutos. */
  const a_las = (n: number, hora: number, min = 0) => (dia(n) + hora * 3600 + min * 60) * 1000;
  let enviadas: Notificacion[];
  let canal: Canal;
  beforeEach(() => {
    enviadas = [];
    canal = { nombre: "prueba", enviar: async (n) => void enviadas.push(n) };
  });
  const planificador = (ahora: () => number, canales: Canal[] = [canal]) =>
    new PlanificadorResumenTareas({ db, ahora, canales, zona: ZONA, esperar: async () => {} });

  it("está apagado hasta elegir una hora y sale una vez al día, a esa hora, con las vencidas y las de hoy", async () => {
    crearTarea({ tipo: "general", titulo: "Vencida", vence: dia(-2) }, ZONA, INICIO, db);
    crearTarea({ tipo: "compra", titulo: "Comprar paja", vence: dia(0) }, ZONA, INICIO, db);
    crearTarea({ tipo: "general", titulo: "Más adelante", vence: dia(3) }, ZONA, INICIO, db);
    crearTarea({ tipo: "general", titulo: "Sin fecha" }, ZONA, INICIO, db);
    let ahora = a_las(0, 7, 30);
    const p = planificador(() => ahora);
    expect(await p.vuelta()).toEqual({ estado: "apagado" });

    guardarHoraResumen(8, ZONA, ahora / 1000, db);
    expect(leerHoraResumen(db)).toBe(8);
    expect(await p.vuelta()).toEqual({ estado: "fuera_de_hora" });
    ahora = a_las(0, 8, 1);
    expect(await p.vuelta()).toMatchObject({ estado: "enviado", dia: "2026-12-01", tareas: 2, fallos: [] });
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0]).toMatchObject({
      tipo: "tareas",
      titulo: "Tareas: 1 vencida y 1 para hoy",
      alerta: null,
      estacion: null,
      tareas: { dia: "2026-12-01", vencidas: 1, hoy: 1, ruta: "/tareas" },
    });
    expect(enviadas[0].mensaje).toBe("- Vencida (vencida hace 2 días)\n- Comprar paja (hoy)");

    // Una vez al día, aunque haya otro proceso o se reinicie la web.
    ahora = a_las(0, 20);
    expect(await p.vuelta()).toEqual({ estado: "ya_enviado", dia: "2026-12-01" });
    expect(await planificador(() => ahora).vuelta()).toEqual({ estado: "ya_enviado", dia: "2026-12-01" });
    expect(enviadas).toHaveLength(1);

    // Al día siguiente, otra vez.
    ahora = a_las(1, 9);
    expect(await p.vuelta()).toMatchObject({ estado: "enviado", dia: "2026-12-02" });
    expect(enviadas).toHaveLength(2);
  });

  it("solo si hay algo que decir: sin vencidas ni para hoy no manda nada y no vuelve a mirar ese día", async () => {
    guardarHoraResumen(8, ZONA, a_las(0, 7) / 1000, db);
    crearTarea({ tipo: "general", titulo: "Mañana", vence: dia(1) }, ZONA, INICIO, db);
    let ahora = a_las(0, 8, 5);
    const p = planificador(() => ahora);
    expect(await p.vuelta()).toEqual({ estado: "nada_que_decir", dia: "2026-12-01" });
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    ahora = a_las(0, 9);
    expect(await p.vuelta()).toEqual({ estado: "ya_enviado", dia: "2026-12-01" });
    expect(enviadas).toEqual([]);
  });

  it("elegir una hora que hoy ya ha pasado deja el primero para mañana; sin canales no hace nada", async () => {
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    guardarHoraResumen(8, ZONA, a_las(0, 15) / 1000, db);
    expect(db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_ULTIMO_RESUMEN)).toEqual({ valor: "2026-12-01" });
    expect(await planificador(() => a_las(0, 15, 1)).vuelta()).toEqual({ estado: "ya_enviado", dia: "2026-12-01" });
    expect(await planificador(() => a_las(1, 8), []).vuelta()).toEqual({ estado: "sin_canales" });
    guardarHoraResumen(null, ZONA, a_las(1, 8) / 1000, db);
    expect(leerHoraResumen(db)).toBeNull();
    expect(() => guardarHoraResumen(24, ZONA, INICIO, db)).toThrow(RangeError);
  });

  it("dos procesos a la vez: solo uno lo manda", async () => {
    guardarHoraResumen(8, ZONA, a_las(0, 7) / 1000, db);
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    const ahora = () => a_las(0, 8, 30);
    const r = await Promise.all([planificador(ahora).vuelta(), planificador(ahora).vuelta()]);
    expect(r.filter((x) => x.estado === "enviado")).toHaveLength(1);
    expect(enviadas).toHaveLength(1);
  });

  it("un canal que falla se reintenta y queda en el resultado sin cortar los demás", async () => {
    guardarHoraResumen(8, ZONA, a_las(0, 7) / 1000, db);
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    let intentos = 0;
    const roto: Canal = {
      nombre: "roto",
      enviar: async () => {
        intentos++;
        throw new Error("sin red");
      },
    };
    const r = await planificador(() => a_las(0, 8, 30), [roto, canal]).vuelta();
    expect(r).toMatchObject({ estado: "enviado", fallos: [{ canal: "roto" }] });
    expect(intentos).toBe(3);
    expect(enviadas).toHaveLength(1);
  });

  /** Canal que falla mientras el reloj no llega a `vuelve` (ms) y apunta lo que recibe. */
  const caidoHasta = (nombre: string, reloj: { ms: number }, vuelve: number) => {
    const c = { nombre, intentos: 0, recibidas: [] as Notificacion[] } as Canal & { intentos: number; recibidas: Notificacion[] };
    c.enviar = async (n) => {
      c.intentos++;
      if (reloj.ms < vuelve) throw new Error("HTTP 503");
      c.recibidas.push(n);
    };
    return c;
  };
  /** Planificador cuya espera entre intentos avanza el reloj falso. */
  const conReloj = (reloj: { ms: number }, canales: Canal[], instancia?: string) =>
    new PlanificadorResumenTareas({
      db,
      ahora: () => reloj.ms,
      canales,
      zona: ZONA,
      instancia,
      esperar: async (ms) => {
        reloj.ms += ms;
      },
    });

  it("con un canal caído dos minutos a la hora del envío, llega cuando vuelve, una sola vez por canal", async () => {
    guardarHoraResumen(8, ZONA, a_las(0, 7) / 1000, db);
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    const reloj = { ms: a_las(0, 8) };
    const ntfy = caidoHasta("ntfy", reloj, a_las(0, 8, 2));
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = conReloj(reloj, [ntfy, canal]);
    // Los tres intentos (08:00, 08:00:30, 08:01:30) fallan; el otro canal sale a la primera.
    expect(await p.vuelta()).toMatchObject({ estado: "enviado", fallos: [{ canal: "ntfy", error: "no se pudo conectar" }] });
    expect(ntfy.intentos).toBe(3);
    expect(enviadas).toHaveLength(1);
    // Al minuto siguiente aún no toca: la espera es creciente.
    reloj.ms = a_las(0, 8, 2);
    expect(await p.vuelta()).toEqual({ estado: "ya_enviado", dia: "2026-12-01" });
    expect(ntfy.intentos).toBe(3);
    // Después, dos procesos a la vez sobre la misma base: solo uno lo reintenta.
    reloj.ms = a_las(0, 8, 3);
    const otro = conReloj(reloj, [ntfy, canal], "otro");
    const r = await Promise.all([p.vuelta(), otro.vuelta()]);
    expect(r.filter((x) => x.estado === "reintentado")).toEqual([
      { estado: "reintentado", dia: "2026-12-01", entregados: ["ntfy"], quedan: [] },
    ]);
    // Y ya no se manda más, ni por el canal que falló ni por el que no.
    for (let m = 4; m < 60; m++) {
      reloj.ms = a_las(0, 8, m);
      await p.vuelta();
    }
    errores.mockRestore();
    expect(ntfy.recibidas).toHaveLength(1);
    expect(ntfy.recibidas[0]).toMatchObject({ tipo: "tareas", titulo: "Tareas: 1 para hoy" });
    expect(enviadas).toHaveLength(1);
    expect(db.prepare("SELECT 1 FROM ajustes_web WHERE clave = ?").get(AJUSTE_RESUMEN_PENDIENTE)).toBeUndefined();
  });

  it("si el canal no vuelve en el día, queda un suceso en la actividad y no se reintenta más", async () => {
    guardarHoraResumen(8, ZONA, a_las(0, 7) / 1000, db);
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    const reloj = { ms: a_las(0, 8) };
    const ntfy = caidoHasta("ntfy", reloj, Infinity);
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = conReloj(reloj, [ntfy, canal]);
    await p.vuelta();
    // Una vuelta por minuto hasta las 23:59: la espera crece hasta media hora.
    for (reloj.ms = a_las(0, 8, 2); reloj.ms < a_las(1, 0); reloj.ms += 60_000) {
      expect((await p.vuelta()).estado).toMatch(/^(ya_enviado|reintentado)$/);
    }
    const intentos = ntfy.intentos;
    expect(intentos).toBeGreaterThan(10);
    expect(intentos).toBeLessThan(40);
    reloj.ms = a_las(1, 0, 1);
    expect(await p.vuelta()).toEqual({ estado: "abandonado", dia: "2026-12-01", canales: ["ntfy"] });
    for (reloj.ms = a_las(1, 0, 2); reloj.ms < a_las(1, 7); reloj.ms += 60_000) await p.vuelta();
    errores.mockRestore();
    expect(ntfy.intentos).toBe(intentos);
    const sucesos = db.prepare("SELECT tipo, gravedad, mensaje FROM sucesos_web").all();
    expect(sucesos).toEqual([
      {
        tipo: "envio_abandonado",
        gravedad: "aviso",
        mensaje: expect.stringMatching(/^No se ha entregado el resumen de tareas del 2026-12-01 por ntfy \(no se pudo conectar\): se acabó su plazo tras \d+ reintentos$/),
      },
    ]);
    expect(listarActividad({ tipos: ["canal"] }, { limite: 10 }, db).entradas[0]).toMatchObject({ nombre: "Envío abandonado" });
  });

  it("apagar el resumen olvida lo que quedara por reintentar", async () => {
    guardarHoraResumen(8, ZONA, a_las(0, 7) / 1000, db);
    crearTarea({ tipo: "general", titulo: "Para hoy", vence: dia(0) }, ZONA, INICIO, db);
    const reloj = { ms: a_las(0, 8) };
    const ntfy = caidoHasta("ntfy", reloj, Infinity);
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    await conReloj(reloj, [ntfy]).vuelta();
    errores.mockRestore();
    expect(db.prepare("SELECT 1 FROM ajustes_web WHERE clave = ?").get(AJUSTE_RESUMEN_PENDIENTE)).toBeDefined();
    guardarHoraResumen(null, ZONA, reloj.ms / 1000, db);
    expect(db.prepare("SELECT 1 FROM ajustes_web WHERE clave = ?").get(AJUSTE_RESUMEN_PENDIENTE)).toBeUndefined();
  });

  it("el texto nombra cada tarea con su cultivo o su estación y resume las que no caben", () => {
    const cultivo = crearCultivo(estacion.id, { nombre: "Bloque A", inicio: INICIO }, db);
    crearTarea({ tipo: "cultivo", titulo: "Rehidratar", vence: dia(0), cultivo_id: cultivo.id }, ZONA, INICIO, db);
    for (let i = 0; i < 16; i++) crearTarea({ tipo: "general", titulo: `T${i}`, vence: dia(-1) }, ZONA, INICIO, db);
    const texto = textoResumenDiario(tareasPendientes({}, db), INICIO, ZONA)!;
    expect(texto.titulo).toBe("Tareas: 16 vencidas y 1 para hoy");
    expect(texto.mensaje.split("\n")).toHaveLength(16);
    expect(texto.mensaje).toContain("- y 2 más");
    expect(textoResumenDiario(tareasPendientes({ cultivoId: cultivo.id }, db), INICIO, ZONA)!.mensaje).toBe("- Rehidratar (hoy) · Bloque A");
    expect(textoResumenDiario([], INICIO, ZONA)).toBeNull();
  });
});

describe("API y barra lateral", () => {
  it("GET /api/v1/tareas: las pendientes con su urgencia, su origen y el resumen", () => {
    const { cultivo } = crearCultivoConReceta(estacion.id, { nombre: "Gírgola 1", inicio: INICIO - 4 * DIA }, GIRGOLA, ZONA, INICIO - 4 * DIA, db);
    crearTareaDeMantenimiento(estacion.id, "filtro", "Cambiar el filtro HEPA", "", ZONA, INICIO, db);
    crearTarea({ tipo: "compra", titulo: "Comprar paja" }, ZONA, INICIO, db);
    const hecha = crearTarea({ tipo: "general", titulo: "Hecha" }, ZONA, INICIO, db);
    completarTarea(hecha.id, ZONA, INICIO, db);
    const r = listaTareas(INICIO * 1000, db, ZONA);
    expect(r.resumen).toEqual({ vencidas: 1, hoy: 1, pendientes: 4 });
    expect(r.zona).toBe(ZONA);
    expect(r.tareas.map((t) => [t.titulo, t.urgencia, t.vence, t.origen])).toEqual([
      ["Revisar si hay contaminación", "vencida", "2026-11-30", "receta"],
      ["Cambiar el filtro HEPA", "hoy", "2026-12-01", "mantenimiento"],
      ["Revisar si hay contaminación", "proxima", "2026-12-04", "receta"],
      ["Comprar paja", "sin_fecha", null, "manual"],
    ]);
    expect(r.tareas[0]).toMatchObject({
      cultivo: { id: cultivo.id, nombre: "Gírgola 1" },
      estacion: { id: estacion.id, nombre: estacion.nombre },
      fase: "Incubación",
      mantenimiento: null,
    });
    expect(r.tareas[1]).toMatchObject({ cultivo: null, mantenimiento: "filtro", fase: null });
  });

  it("junto a «Tareas», cuántas hay vencidas o para hoy; nada si no hay ninguna", () => {
    expect(insigniaTareas({ vencidas: 0, hoy: 0 })).toBeUndefined();
    expect(insigniaTareas({ vencidas: 0, hoy: 2 })).toEqual({ texto: "2", etiqueta: "2 tareas: 2 para hoy", urgente: false });
    expect(insigniaTareas({ vencidas: 1, hoy: 1 })).toEqual({ texto: "2", etiqueta: "2 tareas: 1 vencida y 1 para hoy", urgente: false });
    const entradas = entradasNav();
    entradas.find((e) => e.id === "tareas")!.insignia = insigniaTareas({ vencidas: 1, hoy: 0 });
    const html = renderToStaticMarkup(createElement(Navegacion, { entradas, grupos: ordenarNav(entradas) }));
    expect(html).toMatch(/data-entrada="tareas"[^>]*title="Tareas \(1 tarea: 1 vencida\)"/);
    expect(html).toMatch(/<span[^>]*data-insignia="aviso"><span aria-hidden="true">1<\/span><span[^>]*>1 tarea: 1 vencida<\/span><\/span>/);
    expect(html.match(/data-insignia=/g)).toHaveLength(1);
  });
});
