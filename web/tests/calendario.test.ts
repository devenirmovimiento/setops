// Calendario (src/lib/calendario.ts, /calendario y GET /api/v1/calendario.ics): qué cae en
// cada día (también con el cambio de hora), las repeticiones previstas de las tareas, los
// filtros, mover una tarea de día, el archivo iCal (formato, escapes, UID estables y que
// sin token no responde) y la página.

import type { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accesoCalendario, traeTokenEnUrl } from "@/lib/api-v1-acceso";
import {
  barrasDeFila,
  carrilesDe,
  diaDeLaSemana,
  diaPrevistoMantenimiento,
  diasEntre,
  eventosCalendario,
  eventosDelDia,
  fechaVecina,
  inicioDeSemana,
  leerDia,
  leerPeticionCalendario,
  periodoCalendario,
  periodoEnCurso,
  repeticionesPrevistas,
  textoDiasAnteriores,
  tituloPeriodo,
  type EventoCalendario,
} from "@/lib/calendario";
import { respuestaCalendarioIcal } from "@/lib/calendario-ics";
import { anotar, cerrarCultivo, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { calendarioIcal, escaparTexto, plegar } from "@/lib/ical";
import type { EstadoMantenimiento } from "@/lib/mantenimiento";
import { COOKIE_SESION, crearValorSesion } from "@/lib/sesion";
import { crearTarea, fechaParaCampo, inicioDelDia, moverTarea, completarTarea, buscarTarea, sumarDias } from "@/lib/tareas";
import { proxy } from "@/proxy";

const prueba = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>(), cabeceras: new Headers() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => prueba.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (prueba.cookies.has(nombre) ? { name: nombre, value: prueba.cookies.get(nombre)! } : undefined),
  }),
  headers: async () => prueba.cabeceras,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/calendario",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (url: string) => {
    throw Object.assign(new Error("redirect"), { url });
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// Miércoles 21 de octubre de 2026, mediodía en Madrid. El domingo 25 se atrasa la hora.
const AHORA = Date.UTC(2026, 9, 21, 10, 0) / 1000;
const HOY = inicioDelDia(AHORA, ZONA);
const dia = (texto: string) => leerDia(texto, ZONA)!;
const TOKEN = "token-del-calendario-0123456789abcdef";

let db: DatabaseSync;
let cultivo: number;
let cerrado: number;

/** Estado de mantenimiento inventado: limpieza por días y filtro por horas. */
const mantenimientoFalso = (): EstadoMantenimiento[] => [
  {
    tipo: "limpieza",
    nombre: "Limpieza de la caja",
    accion: "limpiar la caja",
    unidad: "dias",
    ultimo: null,
    desde: dia("2026-10-01"),
    uso: 20,
    umbral: 30,
    falta: 10,
    vencido: false,
  },
  {
    tipo: "filtro",
    nombre: "Filtro HEPA",
    accion: "cambiar el filtro HEPA",
    unidad: "h_ventilador",
    ultimo: null,
    // 10 días con 100 h: 10 h al día; faltan 50 h, 5 días.
    desde: AHORA - 10 * DIA,
    uso: 100,
    umbral: 150,
    falta: 50,
    vencido: false,
  },
];

function programar(cultivoId: number, cuando: number, fase: string | null, dias: number | null, estado = "pendiente") {
  return Number(
    db
      .prepare(
        `INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, estado, creada_en, actualizada_en, fase, fase_dias)
         VALUES (?, 'predefinido:incubacion', 'Incubación', ?, ?, ?, ?, ?, ?)`,
      )
      .run(cultivoId, cuando, estado, AHORA, AHORA, fase, dias).lastInsertRowid,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA * 1000, toFake: ["Date"] });
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_API_TOKEN;
  process.env.SETOPS_TZ = ZONA;
  prueba.cookies.clear();
  prueba.cabeceras = new Headers();
  db = abrirBaseDeDatos(":memory:");
  prueba.db = db;
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
  cultivo = crearCultivo(1, { nombre: "Bloque A", inicio: dia("2026-10-05") + 9 * 3600 }, db).id;
  cerrado = crearCultivo(2, { nombre: "Bloque viejo", inicio: dia("2026-09-01") }, db).id;
  cerrarCultivo(cerrado, dia("2026-10-20") + 10 * 3600, db);
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
  prueba.db = null;
  delete process.env.SETOPS_API_TOKEN;
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_TZ;
});

const eventos = (desde: string, hasta: string, filtro = {}) =>
  eventosCalendario(dia(desde), dia(hasta), { zona: ZONA, ahora_s: AHORA, db, filtro, mantenimiento: mantenimientoFalso });
const uids = (lista: EventoCalendario[]) => lista.map((e) => e.uid);

describe("barras de las fases", () => {
  // La semana del cambio de hora (19–25 oct): siete medianoches que no distan todas 24 h.
  const semana = diasEntre(dia("2026-10-19"), dia("2026-10-26"), ZONA);
  const tramo = (desde: string, hasta: string) => ({ dia_s: dia(desde), hasta_dia_s: dia(hasta) });

  it("cada tramo ocupa sus días de la fila y los que se solapan van en otro carril", () => {
    const barras = barrasDeFila(
      [tramo("2026-10-12", "2026-10-21"), tramo("2026-10-20", "2026-11-03"), tramo("2026-10-22", "2026-10-23"), tramo("2026-10-24", "2026-10-24")],
      semana,
    );
    expect(barras.map(({ desde, hasta, carril, sigueAntes, sigueDespues }) => ({ desde, hasta, carril, sigueAntes, sigueDespues }))).toEqual([
      // Viene de la semana anterior y acaba el miércoles.
      { desde: 0, hasta: 2, carril: 0, sigueAntes: true, sigueDespues: false },
      // Empieza el martes, solapada con la anterior, y sigue en la semana siguiente.
      { desde: 1, hasta: 6, carril: 1, sigueAntes: false, sigueDespues: true },
      // El carril 0 ya está libre el jueves; el sábado, también.
      { desde: 3, hasta: 4, carril: 0, sigueAntes: false, sigueDespues: false },
      { desde: 5, hasta: 5, carril: 0, sigueAntes: false, sigueDespues: false },
    ]);
    expect(carrilesDe(barras)).toBe(2);
  });

  it("lo que no cae en la fila no sale, y sin días no hay barras", () => {
    expect(barrasDeFila([tramo("2026-10-01", "2026-10-18"), tramo("2026-10-26", "2026-10-30")], semana)).toEqual([]);
    expect(barrasDeFila([tramo("2026-10-19", "2026-10-19")], [])).toEqual([]);
    expect(carrilesDe([])).toBe(0);
  });
});

describe("días del calendario", () => {
  it("la semana empieza en lunes y el mes se ve de lunes a domingo", () => {
    expect(diaDeLaSemana(HOY, ZONA)).toBe(2);
    expect(fechaParaCampo(inicioDeSemana(HOY, ZONA), ZONA)).toBe("2026-10-19");
    // Diciembre de 2026 empieza en martes y acaba en jueves.
    const mes = periodoCalendario("mes", dia("2026-12-15"), ZONA);
    expect(fechaParaCampo(mes.desde_s, ZONA)).toBe("2026-11-30");
    expect(fechaParaCampo(mes.hasta_s, ZONA)).toBe("2027-01-04");
    expect(diasEntre(mes.desde_s, mes.hasta_s, ZONA)).toHaveLength(35);
    const agenda = periodoCalendario("agenda", dia("2026-12-15"), ZONA);
    expect([fechaParaCampo(agenda.desde_s, ZONA), fechaParaCampo(agenda.hasta_s, ZONA)]).toEqual(["2026-12-01", "2027-01-01"]);
    expect(fechaParaCampo(fechaVecina("mes", dia("2026-01-31"), 1, ZONA), ZONA)).toBe("2026-02-01");
    expect(fechaParaCampo(fechaVecina("semana", HOY, -1, ZONA), ZONA)).toBe("2026-10-14");
    expect(tituloPeriodo("mes", HOY, ZONA)).toBe("octubre de 2026");
    expect(tituloPeriodo("semana", HOY, ZONA)).toBe("Semana del 19 oct al 25 oct de 2026");
  });

  it("la semana del cambio de hora tiene siete días, y el domingo dura 25 horas", () => {
    const semana = periodoCalendario("semana", HOY, ZONA);
    const dias = diasEntre(semana.desde_s, semana.hasta_s, ZONA);
    expect(dias.map((d) => fechaParaCampo(d, ZONA))).toEqual([
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-24",
      "2026-10-25",
    ]);
    expect(semana.hasta_s - dias[6]).toBe(DIA + 3600);
    // Una tarea a las 23:30 del domingo sigue siendo del domingo, y la del lunes, del lunes.
    const domingo = crearTarea({ tipo: "general", titulo: "Domingo", vence: dia("2026-10-25") + 23.5 * 3600 }, ZONA, AHORA, db);
    const lunes = crearTarea({ tipo: "general", titulo: "Lunes", vence: dia("2026-10-26") }, ZONA, AHORA, db);
    const lista = eventos("2026-10-19", "2026-10-27", { tipos: ["tarea"] });
    expect(eventosDelDia(lista, dia("2026-10-25")).map((e) => e.titulo)).toEqual(["Domingo"]);
    expect(eventosDelDia(lista, dia("2026-10-26")).map((e) => e.titulo)).toEqual(["Lunes"]);
    expect(domingo.vence).toBe(dia("2026-10-25"));
    expect(lunes.vence! - domingo.vence!).toBe(DIA + 3600);
  });

  it("lee las fechas de la URL y rechaza las que no existen", () => {
    expect(leerDia("2026-02-29", ZONA)).toBeNull();
    expect(leerDia("2028-02-29", ZONA)).not.toBeNull();
    expect(leerDia("2026-13-01", ZONA)).toBeNull();
    expect(leerDia("ayer", ZONA)).toBeNull();
    const p = leerPeticionCalendario({ ver: "semana", fecha: "2026-12-01", tipo: ["tarea", "nada"], caja: "2", cultivo: "x" }, ZONA, AHORA);
    expect(p).toMatchObject({ modo: "semana", fechaPedida: true, filtro: { tipos: ["tarea"], estacionId: 2, cultivoId: undefined } });
    expect(leerPeticionCalendario({ ver: "otra", tipo: "fase,cosecha" }, ZONA, AHORA)).toMatchObject({
      modo: "mes",
      fecha_s: HOY,
      fechaPedida: false,
      filtro: { tipos: ["fase", "cosecha"] },
    });
  });
});

describe("qué sale en cada día", () => {
  it("cambios de fase, tramos de fase, tareas, cosechas, mantenimiento e inicio y cierre", () => {
    const incubacion = programar(cultivo, dia("2026-10-05") + 9 * 3600, "Incubación", 14, "aplicada");
    const fructificacion = programar(cultivo, dia("2026-10-19") + 9 * 3600, "Fructificación", null, "aplicada");
    const perfil = programar(cultivo, dia("2026-10-23") + 18 * 3600, null, null);
    const cancelada = programar(cultivo, dia("2026-10-24") + 18 * 3600, "Otra", 3, "cancelada");
    const vencida = crearTarea({ tipo: "cultivo", titulo: "Revisar", cultivo_id: cultivo, vence: dia("2026-10-20") }, ZONA, AHORA, db);
    const futura = crearTarea({ tipo: "compra", titulo: "Comprar paja", vence: dia("2026-10-22") }, ZONA, AHORA, db);
    const hecha = crearTarea({ tipo: "general", titulo: "Hecha", vence: dia("2026-10-21") }, ZONA, AHORA, db);
    completarTarea(hecha.id, ZONA, AHORA, db);
    crearTarea({ tipo: "general", titulo: "Sin fecha" }, ZONA, AHORA, db);
    const cosecha = anotar(cultivo, { tipo: "cosecha", peso_g: 350, ts: dia("2026-10-20") + 11 * 3600 }, db);

    const lista = eventos("2026-10-19", "2026-10-27");
    const de = (d: string) => uids(eventosDelDia(lista, dia(d)));
    expect(de("2026-10-19")).toEqual([`tramo-fase-${fructificacion}`, `fase-${fructificacion}`]);
    expect(de("2026-10-20")).toEqual([`tramo-fase-${fructificacion}`, `tarea-${vencida.id}`, `cosecha-${cosecha.id}`, `cierre-${cerrado}`]);
    expect(de("2026-10-21")).toEqual([`tramo-fase-${fructificacion}`, `tarea-${hecha.id}`]);
    expect(de("2026-10-22")).toEqual([`tarea-${futura.id}`]);
    expect(de("2026-10-23")).toEqual([`fase-${perfil}`]);
    // Por días: el 31 (desde el 1 con 30 días); por horas, a 10 h al día faltan 5 días.
    expect(de("2026-10-26")).toEqual([`mantenimiento-1-filtro`, `mantenimiento-2-filtro`]);
    expect(uids(lista)).not.toContain(`fase-${cancelada}`);
    // La fase de incubación (14 días desde el 5) no llega a esta semana.
    expect(uids(lista)).not.toContain(`tramo-fase-${incubacion}`);
    // La fase sin duración y sin siguiente dura hasta hoy.
    const tramo = lista.find((e) => e.uid === `tramo-fase-${fructificacion}`)!;
    expect([fechaParaCampo(tramo.dia_s, ZONA), fechaParaCampo(tramo.hasta_dia_s, ZONA)]).toEqual(["2026-10-19", "2026-10-21"]);
    const v = lista.find((e) => e.uid === `tarea-${vencida.id}`)!;
    expect(v).toMatchObject({ estado: "vencida", tarea_movible: vencida.id, href: `/tareas?tarea=${vencida.id}#tarea-${vencida.id}`, estacion_id: 1, cultivo_id: cultivo });
    expect(lista.find((e) => e.uid === `tarea-${hecha.id}`)).toMatchObject({ estado: "hecha", tarea_movible: null });
    expect(lista.find((e) => e.uid === `fase-${perfil}`)).toMatchObject({ estado: "prevision", hora_s: dia("2026-10-23") + 18 * 3600, href: `/cultivos/${cultivo}/fases` });
    expect(lista.find((e) => e.uid === `cosecha-${cosecha.id}`)).toMatchObject({ titulo: "Cosecha de Bloque A, 350 g", href: `/cultivos/${cultivo}/diario?anotacion=${cosecha.id}#anotacion-${cosecha.id}` });

    const octubre = eventos("2026-09-28", "2026-11-09");
    expect(uids(eventosDelDia(octubre, dia("2026-10-05")))).toEqual([`tramo-fase-${incubacion}`, `inicio-${cultivo}`, `fase-${incubacion}`]);
    // 30 días desde el 1 de octubre es el 31, aunque por medio se atrase la hora.
    expect(uids(eventosDelDia(octubre, dia("2026-10-31")))).toContain("mantenimiento-1-limpieza");
    // La incubación va del 5 al 18, que es el día antes de la fructificación.
    const inc = octubre.find((e) => e.uid === `tramo-fase-${incubacion}`)!;
    expect(fechaParaCampo(inc.hasta_dia_s, ZONA)).toBe("2026-10-18");
  });

  it("filtra por tipo, por caja y por cultivo", () => {
    crearTarea({ tipo: "cultivo", titulo: "De la caja 1", cultivo_id: cultivo, vence: dia("2026-10-22") }, ZONA, AHORA, db);
    crearTarea({ tipo: "general", titulo: "De la caja 2", estacion_id: 2, vence: dia("2026-10-22") }, ZONA, AHORA, db);
    const caja2 = eventos("2026-10-19", "2026-10-27", { estacionId: 2 });
    expect(caja2.map((e) => e.titulo)).toEqual(["Se cierra Bloque viejo", "De la caja 2", "Filtro HEPA: caja2"]);
    const delCultivo = eventos("2026-10-19", "2026-10-27", { cultivoId: cultivo });
    expect(delCultivo.map((e) => e.titulo)).toEqual(["De la caja 1"]);
    const soloMantenimiento = eventos("2026-10-19", "2026-10-27", { tipos: ["mantenimiento"] });
    expect(new Set(soloMantenimiento.map((e) => e.tipo))).toEqual(new Set(["mantenimiento"]));
  });

  it("un mantenimiento con su tarea pendiente no sale dos veces, y uno vencido toca hoy", () => {
    expect(diaPrevistoMantenimiento({ ...mantenimientoFalso()[0], vencido: true, falta: -1 }, AHORA, ZONA)).toEqual({ dia_s: HOY, estimado: false });
    expect(diaPrevistoMantenimiento({ ...mantenimientoFalso()[1], uso: 0 }, AHORA, ZONA)).toBeNull();
    expect(diaPrevistoMantenimiento({ ...mantenimientoFalso()[1], umbral: null, falta: null }, AHORA, ZONA)).toBeNull();
    crearTarea({ tipo: "mantenimiento", titulo: "Cambiar el filtro", estacion_id: 1, vence: HOY, mantenimiento: "filtro" }, ZONA, AHORA, db);
    expect(uids(eventos("2026-10-19", "2026-11-09"))).not.toContain("mantenimiento-1-filtro");
    expect(uids(eventos("2026-10-19", "2026-11-09"))).toContain("mantenimiento-2-filtro");
  });

  it("la próxima oleada estimada sale como previsión de varios días", () => {
    // Un cultivo cerrado de la misma especie con oleadas cada 10 días, y el nuestro con una.
    const viejo = crearCultivo(1, { nombre: "Viejo", especie: "Gírgola", inicio: dia("2026-06-01") }, db).id;
    anotar(viejo, { tipo: "cosecha", peso_g: 100, oleada: 1, ts: dia("2026-07-01") + 3600 }, db);
    anotar(viejo, { tipo: "cosecha", peso_g: 100, oleada: 2, ts: dia("2026-07-11") + 3600 }, db);
    cerrarCultivo(viejo, dia("2026-07-20"), db);
    db.prepare("UPDATE cultivos SET especie = 'Gírgola' WHERE id = ?").run(cultivo);
    anotar(cultivo, { tipo: "cosecha", peso_g: 200, oleada: 1, ts: dia("2026-10-18") + 3600 }, db);
    const lista = eventos("2026-10-26", "2026-11-02", { tipos: ["cosecha"] });
    const oleada = lista.find((e) => e.clase === "oleada")!;
    expect(oleada).toMatchObject({ uid: `oleada-${cultivo}-2`, estado: "prevision", href: `/cultivos/${cultivo}/rendimiento` });
    expect(fechaParaCampo(oleada.dia_s, ZONA)).toBe("2026-10-28");
  });
});

describe("repeticiones previstas", () => {
  it("desde su fecha, o desde hoy si ya venció, hasta el final del periodo", () => {
    const futura = { id: 1, vence: dia("2026-10-23"), repetir_dias: 7, hecha_en: null };
    expect(repeticionesPrevistas(futura, dia("2026-11-14"), AHORA, ZONA).map((r) => fechaParaCampo(r.dia_s, ZONA))).toEqual([
      "2026-10-30",
      "2026-11-06",
      "2026-11-13",
    ]);
    const vencida = { ...futura, vence: dia("2026-10-10") };
    expect(repeticionesPrevistas(vencida, dia("2026-11-05"), AHORA, ZONA).map((r) => fechaParaCampo(r.dia_s, ZONA))).toEqual([
      "2026-10-28",
      "2026-11-04",
    ]);
    expect(repeticionesPrevistas({ ...futura, repetir_dias: null }, dia("2026-12-01"), AHORA, ZONA)).toEqual([]);
    expect(repeticionesPrevistas({ ...futura, hecha_en: AHORA }, dia("2026-12-01"), AHORA, ZONA)).toEqual([]);
  });

  it("salen en el calendario como previsión, con su UID estable, y no se pueden mover", () => {
    const t = crearTarea({ tipo: "general", titulo: "Regar", vence: dia("2026-10-22"), repetir_dias: 3 }, ZONA, AHORA, db);
    const lista = eventos("2026-10-19", "2026-10-30", { tipos: ["tarea"] });
    expect(lista.map((e) => [e.uid, fechaParaCampo(e.dia_s, ZONA), e.estado])).toEqual([
      [`tarea-${t.id}`, "2026-10-22", "normal"],
      [`repeticion-${t.id}-1`, "2026-10-25", "prevision"],
      [`repeticion-${t.id}-2`, "2026-10-28", "prevision"],
    ]);
    expect(lista.filter((e) => e.clase === "repeticion").every((e) => e.tarea_movible === null)).toBe(true);
    // Mirando más adelante, las mismas repeticiones conservan su UID.
    expect(uids(eventos("2026-10-27", "2026-10-30", { tipos: ["tarea"] }))).toEqual([`repeticion-${t.id}-2`]);
  });
});

describe("mover una tarea de día", () => {
  it("solo las pendientes, a la medianoche del día pedido", () => {
    const t = crearTarea({ tipo: "general", titulo: "Mover", vence: dia("2026-10-22") }, ZONA, AHORA, db);
    expect(moverTarea(t.id, dia("2026-10-26") + 15 * 3600, ZONA, db)?.vence).toBe(dia("2026-10-26"));
    completarTarea(t.id, ZONA, AHORA, db);
    expect(moverTarea(t.id, dia("2026-10-27"), ZONA, db)).toBeNull();
    expect(buscarTarea(t.id, db)?.vence).toBe(dia("2026-10-26"));
    expect(() => moverTarea(t.id, Number.NaN, ZONA, db)).toThrow("La fecha no es válida.");
  });

  it("las acciones piden sesión y validan la fecha; «Mover a» vuelve al calendario en el día nuevo", async () => {
    const { moverTareaA, moverDesdePanel } = await import("@/app/calendario/acciones");
    const t = crearTarea({ tipo: "general", titulo: "Mover", vence: dia("2026-10-22") }, ZONA, AHORA, db);
    expect(await moverTareaA(t.id, "2026-10-29")).toEqual({ ok: true, mensaje: "«Mover» pasa al jueves, 29 de octubre." });
    expect(await moverTareaA(t.id, "2026-02-30")).toEqual({ ok: false, mensaje: "La fecha no es válida." });
    expect((await moverTareaA(9999, "2026-10-29")).ok).toBe(false);
    const datos = new FormData();
    datos.set("id", String(t.id));
    datos.set("fecha", "2026-11-03");
    datos.set("volver", `/calendario?ver=semana&panel=tarea-${t.id}`);
    await expect(moverDesdePanel(datos)).rejects.toMatchObject({ url: `/calendario?ver=semana&panel=tarea-${t.id}&fecha=2026-11-03` });
    expect(buscarTarea(t.id, db)?.vence).toBe(dia("2026-11-03"));
    // No se vuelve a otra página que no sea el calendario.
    datos.set("volver", "https://otro.sitio/calendario");
    await expect(moverDesdePanel(datos)).rejects.toMatchObject({ url: "/calendario" });
    process.env.SETOPS_CLAVE = "una clave de prueba";
    await expect(moverTareaA(t.id, "2026-10-29")).rejects.toThrow();
    expect(buscarTarea(t.id, db)?.vence).toBe(dia("2026-11-03"));
  });
});

describe("iCal", () => {
  it("escapa el texto y pliega las líneas largas sin partir caracteres", () => {
    expect(escaparTexto("a;b,c\\d\nnueva")).toBe("a\\;b\\,c\\\\d\\nnueva");
    const larga = `SUMMARY:${"ñ".repeat(60)}`;
    const plegada = plegar(larga);
    const lineas = plegada.split("\r\n");
    expect(lineas.length).toBeGreaterThan(1);
    for (const l of lineas) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(lineas.slice(1).every((l) => l.startsWith(" "))).toBe(true);
    expect(lineas.map((l, i) => (i === 0 ? l : l.slice(1))).join("")).toBe(larga);
  });

  it("archivo válido: días enteros en la zona de la web, horas en UTC, UID estables y CRLF", () => {
    const t = crearTarea({ tipo: "general", titulo: "Revisar; humedad, y más", vence: dia("2026-10-25") }, ZONA, AHORA, db);
    const p = programar(cultivo, dia("2026-10-23") + 18 * 3600, "Fructificación", 7);
    const lista = eventos("2026-10-19", "2026-11-02");
    const ics = calendarioIcal(lista, { zona: ZONA, ahora_s: AHORA, origen: "http://setops.lan:3000" });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n|\r/);
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(lista.length);
    expect(ics.match(/END:VEVENT/g)?.length).toBe(lista.length);
    const bloque = (uid: string) => ics.split("BEGIN:VEVENT").find((b) => b.includes(`UID:${uid}@setops\r\n`))!;
    const tarea = bloque(`tarea-${t.id}`);
    expect(tarea).toContain("DTSTART;VALUE=DATE:20261025\r\n");
    expect(tarea).toContain("DTEND;VALUE=DATE:20261026\r\n");
    expect(tarea).toContain("SUMMARY:Tarea: Revisar\\; humedad\\, y más\r\n");
    expect(tarea).toContain(`URL:http://setops.lan:3000/tareas?tarea=${t.id}#tarea-${t.id}\r\n`);
    // 18:00 en Madrid el 23 de octubre (verano, UTC+2) son las 16:00 UTC.
    const fase = bloque(`fase-${p}`);
    expect(fase).toContain("DTSTART:20261023T160000Z\r\n");
    expect(fase).toContain("STATUS:TENTATIVE\r\n");
    // El tramo de 7 días, del 23 al 29: DTEND es el día siguiente al último.
    const tramo = bloque(`tramo-fase-${p}`);
    expect(tramo).toContain("DTSTART;VALUE=DATE:20261023\r\n");
    expect(tramo).toContain("DTEND;VALUE=DATE:20261030\r\n");
    expect(tramo).toContain("TRANSP:TRANSPARENT\r\n");
    // Otra consulta da los mismos UID.
    const otra = calendarioIcal(eventos("2026-10-19", "2026-11-02"), { zona: ZONA, ahora_s: AHORA + 60 });
    const uidsDe = (texto: string) => [...texto.matchAll(/^UID:(.*)$/gm)].map((m) => m[1]);
    expect(uidsDe(otra)).toEqual(uidsDe(ics));
    expect(new Set(uidsDe(ics)).size).toBe(uidsDe(ics).length);
  });

  it("sin token no responde: ni sin configurar, ni sin token en la petición, ni con otro", async () => {
    const pedir = (ruta: string, cabeceras: Record<string, string> = {}) => new Request(`http://setops.lan:3000${ruta}`, { headers: cabeceras });
    const opciones = { db, ahora_s: AHORA, zona: ZONA, mantenimiento: mantenimientoFalso };
    let r = respuestaCalendarioIcal(pedir(`/api/v1/calendario.ics?token=${TOKEN}`), { ...opciones, entorno: {} });
    expect(r.status).toBe(401);
    expect((await r.json()).mensaje).toContain("SETOPS_API_TOKEN");
    const entorno = { SETOPS_API_TOKEN: TOKEN };
    r = respuestaCalendarioIcal(pedir("/api/v1/calendario.ics"), { ...opciones, entorno });
    expect(r.status).toBe(401);
    expect(r.headers.get("WWW-Authenticate")).toBe('Bearer realm="setops"');
    expect(await r.text()).not.toContain(TOKEN);
    expect(respuestaCalendarioIcal(pedir("/api/v1/calendario.ics?token=otro"), { ...opciones, entorno }).status).toBe(401);
    expect(respuestaCalendarioIcal(pedir("/api/v1/calendario.ics", { authorization: "Bearer otro" }), { ...opciones, entorno }).status).toBe(401);

    crearTarea({ tipo: "general", titulo: "En el iCal", vence: dia("2026-10-22") }, ZONA, AHORA, db);
    crearTarea({ tipo: "general", titulo: "De la caja 2", estacion_id: 2, vence: dia("2026-10-22") }, ZONA, AHORA, db);
    r = respuestaCalendarioIcal(pedir(`/api/v1/calendario.ics?token=${TOKEN}`), { ...opciones, entorno });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    const cuerpo = await r.text();
    expect(cuerpo).toContain("SUMMARY:Tarea: En el iCal");
    expect(cuerpo).not.toContain(TOKEN);
    // Con Bearer también, y con los filtros de la página.
    r = respuestaCalendarioIcal(pedir("/api/v1/calendario.ics?caja=2&tipo=tarea", { authorization: `Bearer ${TOKEN}` }), { ...opciones, entorno });
    const filtrado = await r.text();
    expect(filtrado).toContain("SUMMARY:Tarea: De la caja 2");
    expect(filtrado).not.toContain("En el iCal");
    expect(filtrado.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  });

  it("la ruta y el proxy: el token en la URL solo vale en el calendario", async () => {
    process.env.SETOPS_API_TOKEN = TOKEN;
    process.env.SETOPS_CLAVE = "una clave de prueba";
    const peticion = (ruta: string, cookie?: string) =>
      new NextRequest(new URL(ruta, "http://setops.lan:3000"), { headers: cookie ? { cookie } : {} });
    expect(proxy(peticion(`/api/v1/calendario.ics?token=${TOKEN}`)).headers.get("x-middleware-next")).toBe("1");
    expect(proxy(peticion(`/api/v1/tareas?token=${TOKEN}`)).status).toBe(401);
    expect(proxy(peticion(`/calendario?token=${TOKEN}`)).status).toBe(307);
    // El 401 del proxy es el mismo que el de la ruta: con WWW-Authenticate y lo que falta.
    const cortada = proxy(peticion("/api/v1/calendario.ics"));
    expect(cortada.status).toBe(401);
    expect(cortada.headers.get("www-authenticate")).toBe('Bearer realm="setops"');
    expect(await cortada.json()).toEqual({ error: "no_autorizado", mensaje: "Hace falta el token de la API (Authorization: Bearer o ?token=)." });
    expect(traeTokenEnUrl("/api/v1/calendario.ics", new URLSearchParams({ token: "x" }), {})).toBe(false);
    // Con sesión pasa el proxy, pero la ruta sigue pidiendo el token.
    const sesion = crearValorSesion("una clave de prueba");
    expect(proxy(peticion("/api/v1/calendario.ics", `${COOKIE_SESION}=${sesion}`)).headers.get("x-middleware-next")).toBe("1");
    const { GET, POST } = await import("@/app/api/v1/calendario.ics/route");
    expect((await GET(new Request("http://setops.lan:3000/api/v1/calendario.ics"))).status).toBe(401);
    expect((await GET(new Request(`http://setops.lan:3000/api/v1/calendario.ics?token=${TOKEN}`))).status).toBe(200);
    expect(POST().status).toBe(405);
    const directa = await GET(new Request("http://setops.lan:3000/api/v1/calendario.ics"));
    expect(directa.headers.get("www-authenticate")).toBe('Bearer realm="setops"');
    expect((await directa.json()).mensaje).toBe("Hace falta el token de la API (Authorization: Bearer o ?token=).");
    expect(accesoCalendario(new Headers(), new URLSearchParams(), { SETOPS_API_TOKEN: TOKEN })).toBe("sin_token");
  });
});

describe("página /calendario", () => {
  const pagina = async (parametros: Record<string, string | string[]> = {}) => {
    const { default: Calendario } = await import("@/app/calendario/page");
    return renderToStaticMarkup(createElement("div", null, await Calendario({ searchParams: Promise.resolve(parametros) })));
  };

  it("el mes: días de lunes a domingo, hoy marcado, eventos con su icono y nombre, y la agenda para el móvil", async () => {
    const t = crearTarea({ tipo: "cultivo", titulo: "Revisar bloques", cultivo_id: cultivo, vence: dia("2026-10-20") }, ZONA, AHORA, db);
    programar(cultivo, dia("2026-10-23") + 18 * 3600, "Fructificación", 7);
    const html = await pagina();
    expect(html).toContain("<h1>Calendario</h1>");
    expect(html).toContain('data-periodo="2026-10"');
    expect(html).toContain("Octubre de 2026");
    const dias = [...html.matchAll(/<li[^>]* data-dia="([^"]+)" data-soltar-dia=/g)].map((m) => m[1]);
    expect(dias).toHaveLength(35);
    expect(dias[0]).toBe("2026-09-28");
    expect(html).toMatch(/data-dia="2026-10-21"[^>]*data-hoy="si"/);
    expect(html).toMatch(/data-dia="2026-09-28"[^>]*data-fuera="si"/);
    // La tarea vencida: arrastrable, con su panel y «vencida» en el texto.
    expect(html).toMatch(new RegExp(`data-estado="vencida"[^>]*draggable="true" data-tarea-mover="${t.id}"`));
    expect(html).toContain(`href="/calendario?panel=tarea-${t.id}"`);
    expect(html).toMatch(/<span[^>]*>Tarea: <\/span>/);
    expect(html).toMatch(/<span[^>]*> \(vencida\)<\/span>/);
    // El cambio de fase lleva a su cultivo, con su hora.
    expect(html).toContain(`href="/cultivos/${cultivo}/fases"`);
    expect(html).toMatch(/<time[^>]*>18:00<\/time>/);
    // Es un hito (rombo), y su fase, una barra continua que empieza el viernes 23 y cruza
    // hasta el domingo (7 días: sigue en la semana siguiente), con el carril reservado.
    expect(html).toMatch(/data-clase="cambio_fase"[^>]*data-hito="si"/);
    const barras = [...html.matchAll(/<li [^>]*data-barra-fase="[^"]+"[^>]*>/g)].map((m) => m[0]);
    expect(barras).toHaveLength(2);
    expect(barras[0]).toContain('data-sigue-despues="si"');
    expect(barras[0]).toContain("--desde:5;--dias:3;--carril:1");
    expect(barras[1]).toContain('data-sigue-antes="si"');
    expect(barras[1]).toContain("--desde:1;--dias:4;--carril:1");
    expect(html).toContain('data-carriles="1" style="--carriles:1"');
    // En la agenda, el mismo tramo sobre la pista del periodo (35 días del mes a la vista).
    expect(html).toMatch(/data-tramo-fase="[^"]+"[^>]*style="--desde:25;--hasta:32;--total:35"/);
    // La leyenda: cada tipo con su icono y su nombre.
    for (const nombre of ["Cambios de fase", "Tareas", "Cosechas", "Mantenimiento", "Inicio y cierre de cultivos"]) expect(html).toContain(nombre);
    expect([...html.matchAll(/<div[^>]* data-tipo="([a-z]+)"><input[^>]*\/><div><label[^>]*><svg[^>]*data-icono="([a-z]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["fase", "fase"],
      ["tarea", "tarea"],
      ["cosecha", "cosecha"],
      ["mantenimiento", "mantenimiento"],
      ["cultivo", "cultivo"],
    ]);
    // «+» en cada día para apuntar una tarea en él.
    expect(html).toContain('href="/calendario?panel=nueva-tarea&amp;dia=2026-10-24"');
    expect(html).toContain('aria-label="Apuntar una tarea el sábado, 24 de octubre"');
    // Navegación y vistas.
    expect(html).toContain('href="/calendario?fecha=2026-09-01"');
    expect(html).toContain('href="/calendario?fecha=2026-11-01"');
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*data-modo="mes"/);
    expect(html).toContain('href="/calendario?ver=semana"');
    // Además de la rejilla, la agenda (la que se ve en el móvil).
    expect(html).toMatch(/aria-label="Calendario: [^"]+"/);
    expect(html).toContain("data-agenda");
    expect(html).toContain('href="/sistema#calendario"');
  });

  it("la semana del cambio de hora y la agenda, con los filtros en los enlaces", async () => {
    crearTarea({ tipo: "general", titulo: "Domingo", vence: dia("2026-10-25") }, ZONA, AHORA, db);
    const semana = await pagina({ ver: "semana", tipo: "tarea" });
    expect([...semana.matchAll(/<li[^>]* data-dia="([^"]+)" data-soltar-dia=/g)].map((m) => m[1])).toEqual([
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
      "2026-10-24",
      "2026-10-25",
    ]);
    expect(semana).toContain("Semana del 19 oct al 25 oct de 2026");
    expect(semana).toContain('href="/calendario?ver=semana&amp;fecha=2026-10-28&amp;tipo=tarea"');
    expect(semana).not.toContain("Se cierra Bloque viejo");
    expect(semana).toContain("Quitar los filtros");
    const agenda = await pagina({ ver: "agenda" });
    expect(agenda).not.toContain('aria-label="Calendario: ');
    expect(agenda).toContain("data-agenda");
    expect(agenda).toMatch(/<li data-dia="2026-10-25"><h3>domingo, 25 de octubre<\/h3>/);
    expect(agenda).toMatch(/<span[^>]*>Tarea: <\/span>/);
    expect(agenda).toMatch(/<span[^>]*>Cultivo: <\/span>/);
    const vacia = await pagina({ ver: "agenda", fecha: "2030-01-01" });
    expect(vacia).toContain("Nada con fecha en este periodo.");
  });

  it("la agenda del mes en curso empieza en hoy, con lo pasado plegado y lo vencido a la vista", async () => {
    crearTarea({ tipo: "general", titulo: "Sin hacer", vence: dia("2026-10-19") }, ZONA, AHORA, db);
    const hecha = crearTarea({ tipo: "general", titulo: "Ya hecha", vence: dia("2026-10-18") }, ZONA, AHORA, db);
    completarTarea(hecha.id, ZONA, AHORA, db);
    crearTarea({ tipo: "general", titulo: "Más adelante", vence: dia("2026-10-28") }, ZONA, AHORA, db);
    programar(cultivo, dia("2026-10-05"), "Incubación", 7, "aplicada");
    programar(cultivo, dia("2026-10-20"), "Fructificación", 7, "aplicada");
    const agendaDe = (html: string) => html.slice(html.indexOf("data-agenda"));
    const diasDe = (html: string) => [...html.matchAll(/<li data-dia="([^"]+)"/g)].map((m) => m[1]);
    const html = agendaDe(await pagina());
    const plegado = /<details[^>]*data-dias-anteriores[^>]*>.*?<\/details>/.exec(html)![0];
    expect(plegado).not.toMatch(/<details[^>]* open/);
    expect(plegado).toContain("23 días anteriores · 1 hecha, 1 vencida</summary>");
    expect(diasDe(plegado).every((d) => d < "2026-10-21")).toBe(true);
    expect(diasDe(plegado)).toContain("2026-10-18");
    // Fuera de lo plegado: lo vencido con su fecha, y los días desde hoy (que sale aunque no tenga nada).
    const fuera = html.replace(plegado, "");
    expect(diasDe(fuera)[0]).toBe("2026-10-21");
    expect(diasDe(fuera)).toContain("2026-10-28");
    expect(fuera).toContain("Nada para hoy.");
    expect(fuera).toMatch(/Vencidas sin hacer<\/h3>.*Sin hacer.*\(vencida, 19 oct\)/);
    expect(fuera).not.toContain("Ya hecha");
    // La fase terminada, plegada; la que sigue, a la vista.
    const fases = /<details[^>]*data-fases-terminadas="1"[^>]*>.*?<\/details>/.exec(html)![0];
    expect(fases).toContain("1 fase terminada</summary>");
    expect(fases).toContain("Incubación");
    expect(fases).not.toContain("Fructificación");
    // Un mes pasado o futuro no pliega nada, aunque enseñe días de este.
    for (const fecha of ["2026-09-01", "2026-11-01"]) {
      const otro = agendaDe(await pagina({ fecha }));
      expect(otro).not.toContain("data-dias-anteriores");
      expect(otro).not.toContain("data-fases-terminadas");
      expect(otro).not.toContain("data-vencidas-agenda");
    }
  });

  it("el periodo en curso y el resumen de los días anteriores", () => {
    expect(periodoEnCurso("mes", dia("2026-10-01"), AHORA, ZONA)).toBe(true);
    expect(periodoEnCurso("mes", dia("2026-11-01"), AHORA, ZONA)).toBe(false);
    expect(periodoEnCurso("agenda", dia("2026-09-30"), AHORA, ZONA)).toBe(false);
    expect(periodoEnCurso("semana", dia("2026-10-25"), AHORA, ZONA)).toBe(true);
    expect(periodoEnCurso("semana", dia("2026-10-26"), AHORA, ZONA)).toBe(false);
    const de = (hechas: number, vencidas: number) => [
      ...Array.from({ length: hechas }, () => ({ estado: "hecha" as const })),
      ...Array.from({ length: vencidas }, () => ({ estado: "vencida" as const })),
      { estado: "normal" as const },
    ];
    expect(textoDiasAnteriores(29, de(24, 4))).toBe("29 días anteriores · 24 hechas, 4 vencidas");
    expect(textoDiasAnteriores(1, de(1, 0))).toBe("1 día anterior · 1 hecha, ninguna vencida");
    expect(textoDiasAnteriores(3, de(0, 1))).toBe("3 días anteriores · 1 vencida");
    expect(textoDiasAnteriores(3, de(0, 0))).toBe("3 días anteriores · sin tareas");
    expect(textoDiasAnteriores(3, de(0, 0), false)).toBe("3 días anteriores");
  });

  it("los paneles: apuntar una tarea en el día pulsado y «Mover a» de una tarea", async () => {
    const nueva = await pagina({ panel: "nueva-tarea", dia: "2026-10-24" });
    expect(nueva).toContain('data-panel="nueva-tarea"');
    expect(nueva).toContain("Para el sábado, 24 de octubre");
    expect(nueva).toMatch(/<input (?=[^>]*id="vence-tarea-c-e")(?=[^>]*value="2026-10-24")/);
    // Cerrar el panel no deja el día en la URL.
    expect(nueva).toMatch(/<a (?=[^>]*data-cierra-panel="true")(?=[^>]*href="\/calendario")[^>]*>/);
    const t = crearTarea({ tipo: "compra", titulo: "Comprar grano", vence: dia("2026-10-22") }, ZONA, AHORA, db);
    const panel = await pagina({ ver: "semana", panel: `tarea-${t.id}` });
    expect(panel).toContain(`data-panel-tarea="${t.id}"`);
    expect(panel).toContain('data-formulario="mover-tarea"');
    expect(panel).toMatch(/<input (?=[^>]*id="mover-tarea-\d+")(?=[^>]*name="fecha")(?=[^>]*value="2026-10-22")/);
    expect(panel).toContain(`name="volver" value="/calendario?ver=semana&amp;panel=tarea-${t.id}"`);
    expect(panel).toContain(`href="/tareas?tarea=${t.id}#tarea-${t.id}"`);
    // Una hecha no se mueve.
    completarTarea(t.id, ZONA, AHORA, db);
    expect(await pagina({ panel: `tarea-${t.id}` })).not.toContain('data-formulario="mover-tarea"');
  });
});

describe("/sistema: la dirección del calendario", () => {
  const sistema = async (parametros: Record<string, string> = {}) => {
    const { default: Sistema } = await import("@/app/sistema/page");
    return renderToStaticMarkup(createElement("div", null, await Sistema({ searchParams: Promise.resolve(parametros) })));
  };

  it("sin token, dice cómo definirlo; con él, la oculta hasta que se pide", async () => {
    expect(await sistema()).toContain('data-calendario-ics="sin-token"');
    process.env.SETOPS_API_TOKEN = TOKEN;
    prueba.cabeceras = new Headers({ host: "setops.lan:3000" });
    const oculta = await sistema();
    expect(oculta).toContain('data-calendario-ics="oculto"');
    expect(oculta).toContain("http://setops.lan:3000/api/v1/calendario.ics?token=••••••••");
    expect(oculta).not.toContain(TOKEN);
    expect(oculta).toContain('href="/sistema?calendario=ver#calendario"');
    const visible = await sistema({ calendario: "ver" });
    expect(visible).toContain(`value="http://setops.lan:3000/api/v1/calendario.ics?token=${TOKEN}"`);
    prueba.cabeceras = new Headers({ host: "setops.ejemplo.es", "x-forwarded-proto": "https" });
    expect(await sistema({ calendario: "ver" })).toContain(`value="https://setops.ejemplo.es/api/v1/calendario.ics?token=${TOKEN}"`);
  });
});

it("sumarDias y fechaParaCampo cuadran con el calendario en el cambio de hora de marzo", () => {
  const sabado = dia("2027-03-27");
  expect(fechaParaCampo(sumarDias(sabado, 1, ZONA), ZONA)).toBe("2027-03-28");
  expect(diasEntre(sabado, sumarDias(sabado, 3, ZONA), ZONA).map((d) => fechaParaCampo(d, ZONA))).toEqual(["2027-03-27", "2027-03-28", "2027-03-29"]);
  expect(inicioDeSemana(dia("2027-03-28"), ZONA)).toBe(dia("2027-03-22"));
});
