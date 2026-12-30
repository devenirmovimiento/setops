// Recetas con ramas, bucles y condiciones de paso (src/lib/recetas.ts y
// src/lib/transiciones.ts): una receta lineal se comporta como antes; con ramas, el
// planificador programa solo el camino por días, las cosechas y las anotaciones con marca
// hacen pasar de fase, las salidas a mano se pulsan, los bucles respetan su límite de
// vueltas y el cambio de fase a mano sigue llevando a cualquier fase. Y la migración 31,
// sobre una base con recetas propias y cultivos en marcha. Con reloj simulado y una
// estación simulada de verdad (HTTP en 127.0.0.1).

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anotar, crearCultivo, listarAnotaciones } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { guardarEstacion } from "@/lib/estaciones";
import { cambiarFase, flujoDeCultivos, flujoDelCultivo } from "@/lib/flujo";
import { proximosPasos } from "@/lib/panel-cultivos";
import { Planificador, listarProgramaciones, type Programacion } from "@/lib/programaciones";
import {
  RECETAS_PREDEFINIDAS,
  RecetaInvalida,
  buscarReceta,
  cadenaPorDias,
  crearCultivoConReceta,
  esLineal,
  guardarReceta,
  hastaCuando,
  lineaDeTiempo,
  resumenReceta,
  transicionesLineales,
  validarTransiciones,
  type Receta,
  type TransicionReceta,
} from "@/lib/recetas";
import { cumpleHito, pasarPorHito, posicionActual, seguirTransicion } from "@/lib/transiciones";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const ZONA = "UTC";
const DIA = 86_400;
const INICIO = Date.UTC(2026, 11, 1, 9, 0) / 1000;
const OLEADAS = "predefinida:girgola-oleadas";
const GIRGOLA = "predefinida:girgola";
const INCUBACION = "predefinido:incubacion";
const P_GIRGOLA = "predefinido:girgola";

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let estacionId: number;
let ahora: number;
let planificador: Planificador;

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
  db = abrirBaseDeDatos(":memory:");
  estacionId = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion.id;
  ahora = INICIO;
  planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA });
});

afterEach(async () => {
  await sim.parar();
  db.close();
});

/** 09:00 UTC del día `n` contado desde el inicio. */
const dia = (n: number) => INICIO + n * DIA;
/** Por fecha (listarProgramaciones pone primero las pendientes). */
const porFecha = (ps: Programacion[]) => [...ps].sort((a, b) => a.cuando - b.cuando || a.id - b.id);
const vivas = (id: number) => porFecha(listarProgramaciones(id, db).filter((p) => p.estado !== "cancelada"));
const resumen = (ps: Programacion[]) => ps.map((p) => [p.fase, p.nodo, p.vuelta, p.cuando, p.estado]);
const linea = (id: number, receta: Receta | null = null) => lineaDeTiempo(listarProgramaciones(id, db), ahora, ZONA, receta);

/** Avanza el reloj y deja que el planificador aplique lo que toque. */
async function hasta(t: number) {
  ahora = t;
  await planificador.vuelta();
}

function cosecha(id: number, gramos = 300) {
  const a = anotar(id, { tipo: "cosecha", peso_g: gramos, ts: ahora }, db);
  return pasarPorHito(id, a, ZONA, ahora, db);
}

describe("receta lineal", () => {
  it("se convierte en un grafo lineal por días y programa lo mismo que antes", async () => {
    const girgola = buscarReceta(GIRGOLA, db)!;
    expect(girgola.transiciones).toEqual([{ desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" }]);
    expect(esLineal(girgola)).toBe(true);
    expect(resumenReceta(girgola)).toBe("Incubación 14 días → Fructificación");
    // Las predefinidas siguen siendo una lista, menos las oleadas y las dos que vuelven cada año por fecha.
    expect(RECETAS_PREDEFINIDAS.filter((r) => !esLineal(r)).map((r) => r.id)).toEqual([OLEADAS, "predefinida:phalaenopsis", "predefinida:dionaea"]);

    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Lineal", inicio: INICIO }, GIRGOLA, ZONA, ahora, db);
    expect(resumen(vivas(cultivo.id))).toEqual([
      ["Incubación", 0, 1, INICIO, "pendiente"],
      ["Fructificación", 1, 1, dia(14), "pendiente"],
    ]);
    // El planificador aplica las dos y no programa nada más: la última no tiene fin.
    await hasta(INICIO + 60);
    await hasta(dia(14) + 60);
    expect(resumen(vivas(cultivo.id))).toEqual([
      ["Incubación", 0, 1, INICIO, "aplicada"],
      ["Fructificación", 1, 1, dia(14), "aplicada"],
    ]);
    expect(linea(cultivo.id, girgola)!).toMatchObject({
      actual: { nombre: "Fructificación", nodo: 1, vuelta: 1, de: null, hasta: null },
      siguiente: null,
      enEspera: [],
    });
    // Ni las cosechas ni las notas la mueven: no tiene salidas por hito.
    expect(cosecha(cultivo.id)).toBeNull();
  });

  it("las propias sin transiciones son una lista, y con días en medio validan como siempre", () => {
    const r = guardarReceta(
      {
        nombre: "Tres pasos",
        fases: [
          { nombre: "A", perfil: INCUBACION, dias: 10 },
          { nombre: "B", clase: "produccion", perfil: INCUBACION, dias: 3 },
          { nombre: "C", perfil: P_GIRGOLA, dias: null },
        ],
      },
      null,
      db,
    );
    expect(r.transiciones).toEqual(transicionesLineales(r.fases));
    expect(esLineal(r)).toBe(true);
    expect(() =>
      guardarReceta({ nombre: "Mal", fases: [{ nombre: "A", perfil: INCUBACION, dias: null }, { nombre: "B", perfil: INCUBACION, dias: 2 }] }, null, db),
    ).toThrow(/solo la última puede no tenerla/);
  });
});

describe("receta con ramas y bucle (Gírgola por oleadas)", () => {
  it("tras cada cosecha, reposo y otra oleada hasta tres; la tercera cosecha la da por agotada", async () => {
    const receta = buscarReceta(OLEADAS, db)!;
    expect(resumenReceta(receta)).toBe(
      "Incubación 14 días → Fructificación (hasta la cosecha o hasta pasarla a mano) → Reposo 7 días → Bloque agotado (hasta el cierre), con vueltas",
    );
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Bloque", inicio: INICIO }, OLEADAS, ZONA, ahora, db);
    const id = cultivo.id;
    // Se programa el camino por días: incubación y la primera fructificación.
    expect(resumen(vivas(id))).toEqual([
      ["Incubación", 0, 1, INICIO, "pendiente"],
      ["Fructificación", 1, 1, dia(14), "pendiente"],
    ]);
    await hasta(INICIO + 60);
    // Una cosecha durante la incubación no cuenta: no es una salida de esa fase.
    expect(cosecha(id)).toBeNull();
    await hasta(dia(14) + 60);
    expect(vivas(id).map((p) => p.estado)).toEqual(["aplicada", "aplicada"]);
    // Espera a la cosecha: sin siguiente programado y con sus tres salidas.
    expect(linea(id, receta)).toMatchObject({
      actual: { nombre: "Fructificación", nodo: 1, vuelta: 1, de: null, hasta: "hasta la cosecha o hasta pasarla a mano" },
      siguiente: null,
    });
    expect(linea(id, receta)!.enEspera.map((s) => [s.fase, s.condicion, s.rama])).toEqual([
      ["Reposo", "hito", "Otra oleada"],
      ["Bloque agotado", "hito", "Terminar"],
      ["Bloque agotado", "manual", "Terminar ya"],
    ]);

    // Primera cosecha: reposo ya y la segunda fructificación a los 7 días.
    ahora = dia(20) + 3600;
    const primera = cosecha(id)!;
    expect(primera).toMatchObject({ fase: "Reposo", nodo: 2, vuelta: 1, canceladas: 0, cambiaDeReceta: false });
    expect(resumen(primera.programadas)).toEqual([
      ["Reposo", 2, 1, dia(20) + 3600, "pendiente"],
      ["Fructificación", 1, 2, dia(27), "pendiente"],
    ]);
    expect(proximosPasos(6, db).map((p) => p.fase)).toEqual(["Reposo", "Fructificación, 2.ª vuelta"]);
    await hasta(dia(20) + 3660);
    expect(linea(id, receta)).toMatchObject({
      actual: { nombre: "Reposo", dia: 1, de: 7 },
      siguiente: { nombre: "Fructificación, 2.ª vuelta", cuando: dia(27) },
    });
    // Una cosecha tardía, anotada en el reposo, no lo mueve.
    expect(cosecha(id)).toBeNull();
    await hasta(dia(27) + 60);
    expect(linea(id, receta)!.actual).toMatchObject({ nombre: "Fructificación, 2.ª vuelta", nodo: 1, vuelta: 2 });
    expect(flujoDelCultivo({ id, receta: receta.nombre }, ahora, ZONA, db)).toMatchObject({ actual: 1, vuelta: 2 });
    // En el tablero, en su fase y con la vuelta.
    const carril = flujoDeCultivos(ahora, ZONA, db).carriles.find((c) => c.receta.id === OLEADAS)!;
    expect(carril.nodos[1].cultivos.map((c) => [c.nombre, c.fase?.vuelta, c.fase?.hasta])).toEqual([
      ["Bloque", 2, "hasta la cosecha o hasta pasarla a mano"],
    ]);
    expect(carril.nodos[1].salidas.map((s) => [s.fase, s.condicion, s.max_vueltas])).toEqual([
      ["Reposo", "al anotar una cosecha", 2],
      ["Bloque agotado", "al anotar una cosecha", null],
      ["Bloque agotado", "a mano", null],
    ]);

    // Segunda cosecha: segundo reposo y tercera fructificación.
    ahora = dia(33);
    expect(cosecha(id)).toMatchObject({ fase: "Reposo, 2.ª vuelta", nodo: 2, vuelta: 2 });
    await hasta(dia(33) + 60);
    await hasta(dia(40) + 60);
    expect(linea(id, receta)!.actual).toMatchObject({ nombre: "Fructificación, 3.ª vuelta", vuelta: 3 });
    // Ya no hay «otra oleada»: el reposo llegó a su límite de dos vueltas.
    expect(linea(id, receta)!.enEspera.map((s) => s.rama)).toEqual(["Terminar", "Terminar ya"]);

    // Tercera cosecha: al no poder volver al reposo, sigue la siguiente salida, «Terminar».
    ahora = dia(46);
    expect(cosecha(id)).toMatchObject({ fase: "Bloque agotado", nodo: 3, vuelta: 1 });
    await hasta(dia(46) + 60);
    expect(linea(id, receta)).toMatchObject({
      actual: { nombre: "Bloque agotado", hasta: null, de: null },
      siguiente: null,
      enEspera: [],
    });
    // El diario cuenta las vueltas, y las tareas plantilla se crearon en cada entrada.
    const fases = listarAnotaciones(id, db)
      .filter((a) => a.tipo === "fase")
      .map((a) => a.texto.split(":")[0])
      .reverse();
    expect(fases).toEqual([
      "Incubación",
      "Fructificación",
      "Reposo",
      "Fructificación, 2.ª vuelta",
      "Reposo, 2.ª vuelta",
      "Fructificación, 3.ª vuelta",
      "Bloque agotado",
    ]);
    const rehidratar = db.prepare("SELECT COUNT(*) AS n FROM tareas WHERE cultivo_id = ? AND titulo LIKE 'Rehidratar%'").get(id) as { n: number };
    expect(rehidratar.n).toBe(2);
  });

  it("la salida a mano se pulsa, y solo si es de la fase en la que está", async () => {
    const receta = buscarReceta(OLEADAS, db)!;
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Bloque", inicio: INICIO - 15 * DIA }, OLEADAS, ZONA, ahora, db);
    const id = cultivo.id;
    await hasta(INICIO + 60);
    expect(posicionActual(id, ahora, db)).toMatchObject({ nodo: 1, vuelta: 1 });
    const manual = receta.transiciones.findIndex((t) => t.condicion === "manual");
    const porDias = receta.transiciones.findIndex((t) => t.desde === 2 && t.condicion === "dias");
    expect(() => seguirTransicion(id, porDias, ZONA, ahora, db)).toThrow(/no es de la fase en la que está/);
    expect(() => seguirTransicion(id, 0, ZONA, ahora, db)).toThrow(/no es de la fase/);
    expect(() => seguirTransicion(id, 99, ZONA, ahora, db)).toThrow(RecetaInvalida);
    expect(seguirTransicion(id, manual, ZONA, ahora, db)).toMatchObject({ fase: "Bloque agotado", nodo: 3 });
    // Una de hito también se puede seguir sin esperar a anotarla.
    cambiarFase(id, OLEADAS, 1, ZONA, ahora + 60, db);
    expect(seguirTransicion(id, 1, ZONA, ahora + 120, db)).toMatchObject({ fase: "Reposo", vuelta: 1 });
  });

  it("el cambio de fase a mano a mitad del bucle cuenta la vuelta y cancela lo que había programado", async () => {
    const receta = buscarReceta(OLEADAS, db)!;
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Bloque", inicio: INICIO - 15 * DIA }, OLEADAS, ZONA, ahora, db);
    const id = cultivo.id;
    await hasta(INICIO + 60);
    ahora = INICIO + 3600;
    cosecha(id); // Reposo (1.ª) y Fructificación (2.ª) programada.
    await hasta(INICIO + 3660);
    // En pleno reposo se lleva a mano a fructificar: se cancela la que venía y entra la 2.ª vuelta ya.
    ahora = dia(3);
    const cambio = cambiarFase(id, OLEADAS, 1, ZONA, ahora, db);
    expect(cambio).toMatchObject({ fase: "Fructificación, 2.ª vuelta", vuelta: 2, canceladas: 1 });
    expect(resumen(cambio.programadas)).toEqual([["Fructificación", 1, 2, dia(3), "pendiente"]]);
    await hasta(dia(3) + 60);
    // Otra vez a mano al reposo: es su segunda vuelta y programa la tercera fructificación.
    ahora = dia(4);
    expect(resumen(cambiarFase(id, OLEADAS, 2, ZONA, ahora, db).programadas)).toEqual([
      ["Reposo", 2, 2, dia(4), "pendiente"],
      ["Fructificación", 1, 3, dia(11), "pendiente"],
    ]);
    await hasta(dia(11) + 60);
    // El reposo ya va por dos vueltas: la cosecha lleva a terminar.
    ahora = dia(12);
    expect(cosecha(id)).toMatchObject({ fase: "Bloque agotado" });
    expect(linea(id, receta)!.actual).toMatchObject({ nodo: 3 });
  });
});

describe("hitos con marca y receta propia con ramas", () => {
  const fases = [
    { nombre: "Incubación", perfil: INCUBACION, dias: 10 },
    { nombre: "Inducción", perfil: INCUBACION, dias: 5 },
    { nombre: "Fructificación", perfil: P_GIRGOLA, dias: null },
  ];
  const transiciones: TransicionReceta[] = [
    { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
    // Sale de la inducción al ver primordios o, si no, a los 5 días.
    { desde: 1, a: 2, condicion: "hito", hito: { tipo: "nota", marca: "Primordios" }, max_vueltas: null, nombre: "Primordios" },
    { desde: 1, a: 2, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
  ];

  it("se guarda con sus transiciones, y una nota con la marca la hace pasar antes de tiempo", async () => {
    const r = guardarReceta({ nombre: "Con primordios", fases, transiciones }, null, db);
    expect(r.transiciones).toEqual(transiciones);
    expect(esLineal(r)).toBe(false);
    expect(hastaCuando(r, 2)).toBe("hasta el cierre");
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "P", inicio: INICIO }, r.id, ZONA, ahora, db);
    // El camino por días llega hasta la fructificación.
    expect(resumen(vivas(cultivo.id)).map((x) => [x[0], x[3]])).toEqual([
      ["Incubación", INICIO],
      ["Inducción", dia(10)],
      ["Fructificación", dia(15)],
    ]);
    await hasta(INICIO + 60);
    await hasta(dia(10) + 60);
    ahora = dia(12);
    // Una nota sin la marca no cuenta; una incidencia con ella, tampoco (pide nota).
    expect(pasarPorHito(cultivo.id, anotar(cultivo.id, { tipo: "nota", texto: "Todo bien", ts: ahora }, db), ZONA, ahora, db)).toBeNull();
    expect(
      pasarPorHito(cultivo.id, anotar(cultivo.id, { tipo: "incidencia", texto: "primordios secos", ts: ahora }, db), ZONA, ahora, db),
    ).toBeNull();
    // Una anterior a entrar en la fase, tampoco.
    expect(pasarPorHito(cultivo.id, { tipo: "nota", texto: "primordios", ts: dia(9) }, ZONA, ahora, db)).toBeNull();
    const cambio = pasarPorHito(
      cultivo.id,
      anotar(cultivo.id, { tipo: "nota", texto: "Ya salen los PRIMÓRDIOS", ts: ahora }, db),
      ZONA,
      ahora,
      db,
    );
    expect(cambio).toMatchObject({ fase: "Fructificación", canceladas: 1 });
    expect(resumen(vivas(cultivo.id)).map((x) => [x[0], x[3], x[4]])).toEqual([
      ["Incubación", INICIO, "aplicada"],
      ["Inducción", dia(10), "aplicada"],
      ["Fructificación", dia(12), "pendiente"],
    ]);
  });

  it("cumpleHito compara sin mayúsculas ni tildes y nunca con un cambio de fase", () => {
    expect(cumpleHito({ tipo: "cosecha", marca: null }, { tipo: "cosecha", texto: "" })).toBe(true);
    expect(cumpleHito({ tipo: "cosecha", marca: null }, { tipo: "nota", texto: "cosecha" })).toBe(false);
    expect(cumpleHito({ tipo: null, marca: "pinning" }, { tipo: "incidencia", texto: "Mucho  PINNING hoy" })).toBe(true);
    expect(cumpleHito({ tipo: null, marca: "primordios" }, { tipo: "fase", texto: "primordios" })).toBe(false);
  });

  it("valida las transiciones", () => {
    const f = fases.map(({ nombre, dias }) => ({ nombre, dias }));
    const t = (x: Partial<TransicionReceta>): TransicionReceta => ({ desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "", ...x });
    expect(() => validarTransiciones([t({ a: 0 })], f)).toThrow(/tiene que ir a otra fase/);
    expect(() => validarTransiciones([t({ a: 7 })], f)).toThrow(/no son de la receta/);
    expect(() => validarTransiciones([t({}), t({ desde: 2, a: 1 })], f)).toThrow(/no tiene duración/);
    expect(() => validarTransiciones([t({}), t({ desde: 1, a: 2, condicion: "hito", hito: { tipo: null, marca: " " } })], f)).toThrow(
      /Di qué hay que anotar/,
    );
    expect(() => validarTransiciones([t({}), t({ desde: 1, a: 2, max_vueltas: 0 })], f)).toThrow(/límite de vueltas/);
    expect(() => validarTransiciones([t({}), t({}), t({ desde: 1, a: 2 })], f)).toThrow(/repite otra salida/);
    expect(() => validarTransiciones([t({})], f)).toThrow(/No se llega a la fase 3/);
    // Un bucle, con su límite, vale.
    expect(
      validarTransiciones(
        [t({}), t({ desde: 1, a: 2, condicion: "manual" }), t({ desde: 2, a: 1, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: 3 })],
        f,
      ),
    ).toHaveLength(3);
  });

  it("el camino por días se para al volver a una fase que ya está en él", () => {
    const bucle: Pick<Receta, "fases" | "transiciones"> = {
      fases: [
        { nombre: "A", clase: "arranque", perfil: INCUBACION, dias: 2 },
        { nombre: "B", clase: "produccion", perfil: INCUBACION, dias: 3 },
      ],
      transiciones: [
        { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
        { desde: 1, a: 0, condicion: "dias", hito: null, max_vueltas: 2, nombre: "" },
      ],
    };
    expect(cadenaPorDias(bucle, 0, INICIO, ZONA).map((p) => [p.nodo, p.vuelta, p.empieza])).toEqual([
      [0, 1, INICIO],
      [1, 1, dia(2)],
      [0, 2, dia(5)],
    ]);
    // Con A ya en su segunda vuelta, B no puede volver a ella (límite 2): ahí se para.
    expect(cadenaPorDias(bucle, 1, INICIO, ZONA, (n) => (n === 0 ? 2 : 0)).map((p) => p.nodo)).toEqual([1]);
  });
});

describe("migración 31", () => {
  it("convierte las recetas propias en grafos lineales y los cultivos en marcha siguen igual", async () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 31));
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'c', ?, 'manual')").run(`127.0.0.1:${sim.puerto}`);
    vieja.exec(`
      INSERT INTO recetas (id, nombre, descripcion) VALUES (1, 'Mía', ''), (2, 'Una sola', '');
      INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES
        (1, 0, 'Incubación', '${INCUBACION}', 10),
        (1, 1, 'Choque', '${INCUBACION}', 2),
        (1, 2, 'Fructificación', '${P_GIRGOLA}', NULL),
        (2, 0, 'Todo', '${P_GIRGOLA}', NULL);
      INSERT INTO cultivos (id, estacion_id, nombre, inicio, receta) VALUES (1, 1, 'En marcha', ${INICIO}, 'Mía');
      INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, estado, creada_en, actualizada_en, fase, fase_dias) VALUES
        (1, '${INCUBACION}', 'Incubación', ${INICIO}, 'aplicada', ${INICIO}, ${INICIO}, 'Incubación', 10),
        (1, '${INCUBACION}', 'Incubación', ${dia(10)}, 'pendiente', ${INICIO}, ${INICIO}, 'Choque', 2),
        (1, '${P_GIRGOLA}', 'Gírgola', ${dia(12)}, 'pendiente', ${INICIO}, ${INICIO}, 'Fructificación', NULL),
        (1, '${P_GIRGOLA}', 'Gírgola', ${dia(5)}, 'pendiente', ${INICIO}, ${INICIO}, NULL, NULL);
    `);
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 31).map((m) => m.id));

    const mia = buscarReceta("propia:1", vieja)!;
    expect(mia.transiciones).toEqual(transicionesLineales(mia.fases));
    expect(esLineal(mia)).toBe(true);
    expect(buscarReceta("propia:2", vieja)!.transiciones).toEqual([]);
    // Las programaciones de fase quedan en la primera vuelta y con su receta; la hecha a mano, sin nada.
    expect(porFecha(listarProgramaciones(1, vieja)).map((p) => [p.fase, p.nodo, p.vuelta, p.receta])).toEqual([
      ["Incubación", null, 1, "Mía"],
      [null, null, null, null],
      ["Choque", null, 1, "Mía"],
      ["Fructificación", null, 1, "Mía"],
    ]);
    // Sigue en su fase (por el nombre) y el resto de su calendario no cambia.
    ahora = dia(3);
    expect(lineaDeTiempo(listarProgramaciones(1, vieja), ahora, ZONA, mia)).toMatchObject({
      actual: { nombre: "Incubación", nodo: 0, vuelta: 1, dia: 4, de: 10 },
      siguiente: { nombre: "Choque", cuando: dia(10) },
      enEspera: [],
    });
    const plan = new Planificador({ db: vieja, ahora: () => ahora, zona: ZONA });
    for (const t of [dia(5) + 60, dia(10) + 60, dia(12) + 60]) {
      ahora = t;
      await plan.vuelta();
    }
    expect(listarProgramaciones(1, vieja).map((p) => p.estado)).toEqual(["aplicada", "aplicada", "aplicada", "aplicada"]);
    expect(lineaDeTiempo(listarProgramaciones(1, vieja), ahora, ZONA, mia)!.actual).toMatchObject({ nombre: "Fructificación", nodo: 2 });
    // Y se puede editar y mover de fase como siempre.
    expect(cambiarFase(1, "propia:1", 1, ZONA, ahora, vieja)).toMatchObject({ fase: "Choque, 2.ª vuelta", vuelta: 2 });
    expect(guardarReceta({ nombre: "Mía", fases: mia.fases }, 1, vieja).transiciones).toEqual(mia.transiciones);
    vieja.close();
  });

  it("sobre una base vacía crea la tabla y añade las columnas", () => {
    const columnas = (db.prepare("PRAGMA table_info(programaciones)").all() as { name: string }[]).map((c) => c.name);
    expect(columnas).toEqual(expect.arrayContaining(["nodo", "vuelta", "receta"]));
    expect(db.prepare("SELECT COUNT(*) AS n FROM receta_transiciones").get()).toEqual({ n: 0 });
    // Un cultivo sin receta no se mueve con hitos.
    const suelto = crearCultivo(estacionId, { nombre: "Suelto", inicio: INICIO }, db);
    expect(pasarPorHito(suelto.id, { tipo: "cosecha", texto: "", ts: ahora }, ZONA, ahora, db)).toBeNull();
  });
});
