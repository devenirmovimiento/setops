// Fases por época del año (src/lib/recetas.ts, src/lib/grafo-receta.ts) y fases que se pasan
// fuera de la caja (src/lib/cultivos.ts, src/lib/programaciones.ts): una receta con
// crecimiento y reposo por fecha da la vuelta cada año, el 29 de febrero y el cambio de hora
// no la descolocan, un cultivo empezado a mitad de temporada entra en la fase que toca, y con
// la web parada el día del cambio se aplica una sola vez al volver. En la fase de fuera el
// cultivo sigue en curso, sin estancia en la caja ni perfil que aplicar. Con reloj simulado y
// una estación simulada de verdad (HTTP en 127.0.0.1).

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buscarCultivo, crearCultivo, estanciasDe, hacerMandar, listarAnotaciones, moverCultivo, plazasDe } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { guardarEstacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { cambiarFase } from "@/lib/flujo";
import { anteriorFecha, desfasarFecha, previsualizar, problemasReceta, proximaFecha } from "@/lib/grafo-receta";
import { Planificador, listarProgramaciones, type Programacion } from "@/lib/programaciones";
import {
  RecetaInvalida,
  buscarReceta,
  crearCultivoConReceta,
  desfasarReceta,
  esLineal,
  faseDelCultivo,
  faseQueToca,
  guardarReceta,
  hastaCuando,
  lineaDeTiempo,
  resumenReceta,
  textoCondicion,
  textoFuera,
  validarTransiciones,
  type DatosReceta,
  type Receta,
} from "@/lib/recetas";
import { archivoDeReceta, importarReceta, leerArchivoReceta } from "@/lib/recetas-archivo";
import { instanteLocal, partesLocales } from "@/lib/zona-horaria";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const PERFIL = "predefinido:lechuga";
const FRIO = "predefinido:incubacion";

/** Las 09:00 de Madrid de ese día. */
const el = (anio: number, mes: number, dia: number, hora = 9) => instanteLocal(anio, mes, dia, hora, ZONA);

/** Crecimiento en la caja hasta el 1 de noviembre, reposo fuera hasta el 1 de marzo, y vuelta. */
const CARNIVORA: DatosReceta = {
  nombre: "Dionaea con reposo",
  tipo: "planta",
  fases: [
    { nombre: "Crecimiento", clase: "crecimiento", perfil: PERFIL, dias: null },
    { nombre: "Reposo", clase: "reposo", perfil: FRIO, dias: null, fuera: true },
  ],
  transiciones: [
    { desde: 0, a: 1, condicion: "fecha", fecha: { dia: 1, mes: 11 }, hito: null, max_vueltas: null, nombre: "" },
    { desde: 1, a: 0, condicion: "fecha", fecha: { dia: 1, mes: 3 }, hito: null, max_vueltas: null, nombre: "" },
  ],
};

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let estacionId: number;
let ahora: number;
let planificador: Planificador;
let receta: Receta;

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
  db = abrirBaseDeDatos(":memory:");
  estacionId = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion.id;
  ahora = el(2027, 5, 10);
  planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA });
  receta = guardarReceta(CARNIVORA, null, db);
});

afterEach(async () => {
  await sim.parar();
  db.close();
});

const porFecha = (ps: Programacion[]) => [...ps].sort((a, b) => a.cuando - b.cuando || a.id - b.id);
const vivas = (id: number) => porFecha(listarProgramaciones(id, db).filter((p) => p.estado !== "cancelada"));
const resumen = (id: number) => vivas(id).map((p) => [p.fase, p.vuelta, p.cuando, p.estado, p.fuera]);
const linea = (id: number) => lineaDeTiempo(listarProgramaciones(id, db), ahora, ZONA, receta);
const eventos = () => listarEventos(estacionId, {}, db).eventos;
const fases = (id: number) => listarAnotaciones(id, db).filter((a) => a.tipo === "fase").map((a) => a.texto);

async function hasta(t: number) {
  ahora = t;
  await planificador.vuelta();
}

describe("fechas del año", () => {
  it("la próxima fecha es este año o el que viene, a las 09:00 de la zona aunque cambie la hora", () => {
    const marzo = { dia: 1, mes: 3 };
    expect(proximaFecha(marzo, el(2027, 1, 15), ZONA)).toBe(el(2027, 3, 1));
    expect(proximaFecha(marzo, el(2027, 3, 1), ZONA)).toBe(el(2028, 3, 1));
    expect(proximaFecha(marzo, el(2027, 3, 1) - 1, ZONA)).toBe(el(2027, 3, 1));
    expect(anteriorFecha(marzo, el(2027, 3, 1), ZONA)).toBe(el(2027, 3, 1));
    expect(anteriorFecha(marzo, el(2027, 2, 28), ZONA)).toBe(el(2026, 3, 1));
    // El 1 de noviembre ya es hora de invierno y el 1 de abril, de verano: siguen siendo las 09:00.
    for (const f of [{ dia: 1, mes: 11 }, { dia: 1, mes: 4 }, { dia: 28, mes: 3 }, { dia: 31, mes: 10 }]) {
      const t = proximaFecha(f, el(2027, 1, 1), ZONA);
      expect(partesLocales(t, ZONA)).toMatchObject({ anio: 2027, mes: f.mes, dia: f.dia, hora: 9, minuto: 0 });
    }
  });

  it("el 29 de febrero es el 28 los años que no son bisiestos", () => {
    const bisiesto = { dia: 29, mes: 2 };
    expect(partesLocales(proximaFecha(bisiesto, el(2027, 1, 1), ZONA), ZONA)).toMatchObject({ anio: 2027, mes: 2, dia: 28, hora: 9 });
    expect(partesLocales(proximaFecha(bisiesto, el(2028, 1, 1), ZONA), ZONA)).toMatchObject({ anio: 2028, mes: 2, dia: 29, hora: 9 });
    // Y de un año al siguiente no se repite ni se salta.
    expect(partesLocales(proximaFecha(bisiesto, el(2028, 2, 29), ZONA), ZONA)).toMatchObject({ anio: 2029, mes: 2, dia: 28 });
    expect(partesLocales(proximaFecha(bisiesto, el(2027, 2, 28), ZONA), ZONA)).toMatchObject({ anio: 2028, mes: 2, dia: 29 });
  });

  it("valida el día y el mes, y una receta de antes sigue siendo una lista", () => {
    const fases = [
      { nombre: "A", dias: null },
      { nombre: "B", dias: null },
    ];
    const tr = (fecha: unknown) => [{ desde: 0, a: 1, condicion: "fecha" as const, fecha: fecha as never, hito: null, max_vueltas: null, nombre: "" }];
    for (const mala of [null, undefined, { dia: 31, mes: 4 }, { dia: 30, mes: 2 }, { dia: 0, mes: 1 }, { dia: 1, mes: 13 }, { dia: 1.5, mes: 3 }]) {
      expect(() => validarTransiciones(tr(mala), fases)).toThrow(RecetaInvalida);
    }
    expect(validarTransiciones(tr({ dia: 29, mes: 2 }), fases)[0].fecha).toEqual({ dia: 29, mes: 2 });
    expect(problemasReceta(fases, tr(null)).map((p) => p.tipo)).toContain("fecha-vacia");
    // El año de una planta que no se acaba no es un «bucle sin salida».
    expect(problemasReceta(receta.fases, receta.transiciones)).toEqual([]);
    const girgola = buscarReceta("predefinida:girgola", db)!;
    expect(esLineal(girgola)).toBe(true);
    expect(girgola.transiciones[0]).not.toHaveProperty("fecha");
    expect(girgola.fases[0]).not.toHaveProperty("fuera");
  });

  it("se lee de la base como se guardó y se dice con palabras", () => {
    expect(receta.fases.map((f) => f.fuera ?? false)).toEqual([false, true]);
    expect(receta.transiciones.map((t) => [t.condicion, t.fecha])).toEqual([
      ["fecha", { dia: 1, mes: 11 }],
      ["fecha", { dia: 1, mes: 3 }],
    ]);
    expect(textoCondicion(receta.transiciones[0], receta.fases)).toBe("el 1 de noviembre");
    expect(hastaCuando(receta, 1)).toBe("hasta el 1 de marzo");
    expect(resumenReceta(receta)).toBe("Crecimiento (hasta el 1 de noviembre) → Reposo (fuera de la caja, hasta el 1 de marzo), con vueltas");
  });

  it("mueve el calendario unos meses: el hemisferio sur", () => {
    expect(desfasarFecha({ dia: 31, mes: 1 }, 1)).toEqual({ dia: 29, mes: 2 });
    expect(desfasarFecha({ dia: 1, mes: 11 }, 6)).toEqual({ dia: 1, mes: 5 });
    const sur = desfasarReceta(receta.id, 6, db);
    expect(sur.id).toBe(receta.id);
    expect(sur.transiciones.map((t) => t.fecha)).toEqual([
      { dia: 1, mes: 5 },
      { dia: 1, mes: 9 },
    ]);
    expect(() => desfasarReceta(receta.id, 0, db)).toThrow(RecetaInvalida);
    expect(() => desfasarReceta(receta.id, 12, db)).toThrow(RecetaInvalida);
    expect(() => desfasarReceta("predefinida:girgola", 6, db)).toThrow(/no tiene ninguna salida por fecha/);
  });
});

describe("un ciclo anual", () => {
  it("da la vuelta dos años seguidos, con el reloj simulado", async () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Dionaea", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db);
    expect(resumen(cultivo.id)).toEqual([
      ["Crecimiento", 1, ahora, "pendiente", 0],
      ["Reposo", 1, el(2027, 11, 1), "pendiente", 1],
      ["Crecimiento", 2, el(2028, 3, 1), "pendiente", 0],
    ]);
    const cambios: [number, string, boolean][] = [
      [el(2027, 5, 10), "Crecimiento", false],
      [el(2027, 11, 1), "Reposo", true],
      [el(2028, 3, 1), "Crecimiento, 2.ª vuelta", false],
      [el(2028, 11, 1), "Reposo, 2.ª vuelta", true],
      [el(2029, 3, 1), "Crecimiento, 3.ª vuelta", false],
      [el(2029, 11, 1), "Reposo, 3.ª vuelta", true],
    ];
    for (const [cuando, fase, fuera] of cambios) {
      // El día de antes sigue en la fase anterior; un minuto después del cambio, en la nueva.
      if (cuando > cambios[0][0]) {
        await hasta(cuando - 86_400);
        expect(linea(cultivo.id)!.actual!.nombre).not.toBe(fase);
      }
      await hasta(cuando + 60);
      expect(linea(cultivo.id)!.actual).toMatchObject({ nombre: fase, fuera, estado: "aplicada" });
      expect(buscarCultivo(cultivo.id, db)!.fuera_desde !== null).toBe(fuera);
    }
    // Seis cambios, cada uno una vez, y el siguiente ya programado.
    expect(vivas(cultivo.id).filter((p) => p.estado === "aplicada")).toHaveLength(6);
    expect(vivas(cultivo.id).filter((p) => p.estado === "pendiente").map((p) => [p.fase, p.vuelta, p.cuando])).toEqual([
      ["Crecimiento", 4, el(2030, 3, 1)],
    ]);
    expect(fases(cultivo.id)).toHaveLength(6);
    // En la caja estuvo de mayo a noviembre y de marzo a noviembre, dos veces: lo de fuera no es su clima.
    expect(estanciasDe(cultivo.id, db).map((e) => [e.desde, e.hasta])).toEqual([
      [el(2027, 5, 10), el(2027, 11, 1)],
      [el(2028, 3, 1), el(2028, 11, 1)],
      [el(2029, 3, 1), el(2029, 11, 1)],
    ]);
  });

  it("empezado en enero, le toca el reposo; en junio, el crecimiento", () => {
    expect(faseQueToca(receta, el(2027, 1, 15), ZONA)).toBe(1);
    expect(faseQueToca(receta, el(2027, 6, 15), ZONA)).toBe(0);
    expect(faseQueToca(receta, el(2027, 11, 1), ZONA)).toBe(1);
    expect(faseQueToca(receta, el(2027, 3, 1) - 1, ZONA)).toBe(1);
    expect(faseQueToca(receta, el(2027, 3, 1), ZONA)).toBe(0);
    // Una receta que no sigue el año, o que arranca con una fase por días, empieza por la primera.
    expect(faseQueToca(buscarReceta("predefinida:girgola", db)!, el(2027, 1, 15), ZONA)).toBe(0);
    const conSiembra = guardarReceta(
      {
        nombre: "Con siembra",
        tipo: "planta",
        fases: [{ nombre: "Germinación", perfil: PERFIL, dias: 14 }, ...CARNIVORA.fases],
        transiciones: [
          { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
          { desde: 1, a: 2, condicion: "fecha", fecha: { dia: 1, mes: 11 }, hito: null, max_vueltas: null, nombre: "" },
          { desde: 2, a: 1, condicion: "fecha", fecha: { dia: 1, mes: 3 }, hito: null, max_vueltas: null, nombre: "" },
        ],
      },
      null,
      db,
    );
    expect(faseQueToca(conSiembra, el(2027, 1, 15), ZONA)).toBe(0);

    ahora = el(2027, 1, 15);
    const nodo = faseQueToca(receta, ahora, ZONA);
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "De enero", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db, nodo);
    expect(resumen(cultivo.id)).toEqual([
      ["Reposo", 1, ahora, "pendiente", 1],
      ["Crecimiento", 1, el(2027, 3, 1), "pendiente", 0],
      ["Reposo", 2, el(2027, 11, 1), "pendiente", 1],
    ]);
    expect(linea(cultivo.id)).toMatchObject({
      actual: { nombre: "Reposo", fuera: true, hasta: "hasta el 1 de marzo" },
      siguiente: { nombre: "Crecimiento", cuando: el(2027, 3, 1), fuera: false },
    });
    expect(() => crearCultivoConReceta(estacionId, { nombre: "Mal", inicio: ahora }, receta.id, ZONA, ahora, db, 7)).toThrow(RecetaInvalida);
    // La vista previa del asistente, desde esa fase.
    expect(previsualizar(receta, ahora, ZONA, 3, nodo).pasos.map((p) => [p.fase, p.empieza, p.fuera])).toEqual([
      ["Reposo", ahora, true],
      ["Crecimiento", el(2027, 3, 1), false],
      ["Reposo", el(2027, 11, 1), true],
    ]);
  });

  it("con la web parada el día del cambio, al volver se aplica una sola vez", async () => {
    ahora = el(2027, 1, 15);
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Dionaea", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db, 1);
    await hasta(ahora + 60);
    const antes = sim.estacion.consignasEnVigor();
    // La web se para el 28 de febrero y vuelve el 1 de marzo a las 19:00.
    await hasta(el(2027, 3, 1, 19));
    await planificador.vuelta();
    await hasta(el(2027, 3, 1, 19) + 120);
    const crecimiento = vivas(cultivo.id).filter((p) => p.fase === "Crecimiento");
    expect(crecimiento.map((p) => [p.cuando, p.estado])).toEqual([[el(2027, 3, 1), "aplicada"]]);
    expect(fases(cultivo.id).filter((t) => t.startsWith("Crecimiento"))).toHaveLength(1);
    expect(sim.estacion.consignasEnVigor()).not.toEqual(antes);
    // El siguiente cuenta desde la hora programada, no desde que volvió: el 1 de noviembre.
    expect(vivas(cultivo.id).filter((p) => p.estado === "pendiente").map((p) => [p.fase, p.cuando])).toEqual([["Reposo", el(2027, 11, 1)]]);
    expect(estanciasDe(cultivo.id, db).at(-1)).toMatchObject({ desde: el(2027, 3, 1), hasta: null });
  });

  it("con la web parada más de un año, vuelve a la fase que toca sin repetir las de en medio", async () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Dionaea", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db);
    await hasta(ahora + 60);
    // Vuelve en diciembre de 2028: se ha saltado un reposo, un crecimiento y la entrada en otro reposo.
    for (let i = 0; i < 6; i++) await hasta(el(2028, 12, 10) + i * 60);
    expect(linea(cultivo.id)).toMatchObject({
      actual: { fase: "Reposo", fuera: true },
      siguiente: { nombre: "Crecimiento, 3.ª vuelta", cuando: el(2029, 3, 1) },
    });
    expect(buscarCultivo(cultivo.id, db)!.fuera_desde).not.toBeNull();
    expect(vivas(cultivo.id).filter((p) => p.estado === "pendiente")).toHaveLength(1);
  });
});

describe("una fase fuera de la caja", () => {
  it("el cultivo sigue en curso, dice hasta cuándo y no aplica perfil ni toca la caja", async () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Dionaea", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db);
    await hasta(ahora + 60);
    expect(buscarCultivo(cultivo.id, db)).toMatchObject({ manda: 1, fuera_desde: null });
    const enCrecimiento = sim.estacion.consignasEnVigor();

    await hasta(el(2027, 11, 1) + 60);
    const fuera = buscarCultivo(cultivo.id, db)!;
    expect(fuera).toMatchObject({ fin: null, manda: 0, fuera_desde: el(2027, 11, 1), estacion_id: estacionId });
    // La caja sigue con lo que tenía: sacar la planta no cambia nada por sí solo.
    expect(sim.estacion.consignasEnVigor()).toEqual(enCrecimiento);
    expect(vivas(cultivo.id).find((p) => p.fase === "Reposo")).toMatchObject({
      estado: "aplicada",
      detalle: "Fase fuera de la caja: no se aplica ningún perfil.",
    });
    expect(fases(cultivo.id).at(0)).toBe("Reposo: fuera de la caja (programado)");
    const fase = faseDelCultivo(fuera, ahora, ZONA, db);
    expect(fase).toMatchObject({ nombre: "Reposo", fuera: true, hasta: "hasta el 1 de marzo" });
    expect(textoFuera(fase)).toBe("fuera de la caja hasta el 1 de marzo");
    // Sin estancia abierta: las lecturas de la caja de este invierno no son su clima.
    expect(estanciasDe(cultivo.id, db).at(-1)).toMatchObject({ hasta: el(2027, 11, 1) });
    // La caja se queda vacía: se dice, y lo que haga con ella lo decide la persona.
    const evento = eventos().find((e) => /fuera de la caja/.test(e.mensaje))!;
    expect(evento.gravedad).toBe("aviso");
    expect(evento.mensaje).toMatch(/toca sacarlo\. La caja se queda vacía y sigue con las consignas que tenía/);
    // Conserva su plaza, pero no manda ni se traslada mientras está fuera.
    expect(plazasDe(estacionId, db)!.ocupadas).toBe(1);
    expect(() => hacerMandar(cultivo.id, db)).toThrow(/fuera de la caja/);
    expect(() => moverCultivo(cultivo.id, estacionId + 1, ahora, db, ahora)).toThrow();

    // El día de sacarla y el de volver a meterla, una tarea cada uno.
    const tareas = () => (db.prepare("SELECT titulo, vence FROM tareas WHERE cultivo_id = ? ORDER BY id").all(cultivo.id) as { titulo: string; vence: number }[]).map((t) => t.titulo);
    expect(tareas()).toEqual(["Sacar de la caja: empieza «Reposo»"]);
    await hasta(el(2028, 3, 1) + 60);
    expect(tareas()).toEqual(["Sacar de la caja: empieza «Reposo»", "Volver a meter en la caja: empieza «Crecimiento»"]);
    expect(buscarCultivo(cultivo.id, db)).toMatchObject({ manda: 1, fuera_desde: null });
    expect(eventos().some((e) => /vuelve a la caja: toca meterlo/.test(e.mensaje))).toBe(true);
  });

  it("si comparte caja, hereda el mando el que se queda y al volver no se lo quita", async () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Dionaea", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db);
    const otro = crearCultivo(estacionId, { nombre: "Lechuga", inicio: ahora }, db);
    await hasta(el(2027, 11, 1) + 60);
    expect(buscarCultivo(cultivo.id, db)!.manda).toBe(0);
    expect(buscarCultivo(otro.id, db)!.manda).toBe(1);
    const evento = eventos().find((e) => /fuera de la caja/.test(e.mensaje))!;
    expect(evento.gravedad).toBe("info");
    expect(evento.mensaje).toMatch(/pasa a mandar «Lechuga»/);
    const consignas = sim.estacion.consignasEnVigor();
    await hasta(el(2028, 3, 1) + 60);
    expect(buscarCultivo(cultivo.id, db)).toMatchObject({ manda: 0, fuera_desde: null });
    expect(buscarCultivo(otro.id, db)!.manda).toBe(1);
    // Solo se anota: en la caja manda el otro.
    expect(sim.estacion.consignasEnVigor()).toEqual(consignas);
  });

  it("a mano también: pasarlo a la fase de fuera lo saca, y devolverlo lo mete", async () => {
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Dionaea", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db);
    await hasta(ahora + 60);
    ahora = el(2027, 10, 20);
    cambiarFase(cultivo.id, receta.id, 1, ZONA, ahora, db);
    await hasta(ahora + 60);
    expect(buscarCultivo(cultivo.id, db)!.fuera_desde).toBe(el(2027, 10, 20));
    expect(linea(cultivo.id)!.siguiente).toMatchObject({ cuando: el(2028, 3, 1) });
    ahora = el(2028, 2, 10);
    cambiarFase(cultivo.id, receta.id, 0, ZONA, ahora, db);
    await hasta(ahora + 60);
    expect(buscarCultivo(cultivo.id, db)).toMatchObject({ fuera_desde: null, manda: 1 });
    expect(linea(cultivo.id)).toMatchObject({ actual: { fuera: false }, siguiente: { fuera: true, cuando: el(2028, 11, 1) } });
  });
});

describe("exportar e importar", () => {
  it("una receta con salidas por fecha y una fase fuera se importa igual", () => {
    const archivo = archivoDeReceta(receta, db);
    expect(archivo.version).toBe(5);
    const texto = JSON.stringify(archivo);
    const otra = abrirBaseDeDatos(":memory:");
    const { receta: importada } = importarReceta(texto, otra);
    expect(importada.fases).toEqual(receta.fases);
    expect(importada.transiciones).toEqual(receta.transiciones);
    expect(JSON.stringify(archivoDeReceta(importada, otra))).toBe(texto);
    otra.close();
  });

  it("las antiguas siguen valiendo, y una fecha que no existe se rechaza", () => {
    const oleadas = archivoDeReceta(buscarReceta("predefinida:girgola-oleadas", db)!, db);
    const vieja = JSON.stringify({ ...oleadas, version: 4, nombre: "Oleadas de antes" });
    const leida = leerArchivoReceta(vieja, db);
    expect(leida.datos.transiciones!.every((t) => t.fecha == null)).toBe(true);
    expect(leida.datos.fases.every((f) => !f.fuera)).toBe(true);
    expect(importarReceta(vieja, db).receta.transiciones).toEqual(buscarReceta("predefinida:girgola-oleadas", db)!.transiciones);
    const mala = archivoDeReceta(receta, db);
    mala.nombre = "Mala";
    mala.transiciones[0].fecha = { dia: 31, mes: 2 };
    expect(() => importarReceta(JSON.stringify(mala), db)).toThrow(/día y el mes/);
  });
});

describe("migración 72", () => {
  it("las recetas y los cultivos que había siguen igual, y ya admiten la fecha", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 72));
    vieja.exec(`
      INSERT INTO recetas (id, nombre) VALUES (1, 'Mía');
      INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (1, 0, 'A', 'predefinido:incubacion', 10), (1, 1, 'B', 'predefinido:girgola', NULL);
      INSERT INTO receta_transiciones (id, receta_id, desde, orden, a, condicion, hito_tipo, nombre) VALUES (7, 1, 0, 0, 1, 'dias', NULL, ''), (9, 1, 1, 0, 0, 'hito', 'cosecha', 'Otra');
    `);
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 72).map((m) => m.id));
    const mia = buscarReceta("propia:1", vieja)!;
    expect(mia.transiciones).toEqual([
      { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
      { desde: 1, a: 0, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: null, nombre: "Otra" },
    ]);
    expect(vieja.prepare("SELECT id FROM receta_transiciones ORDER BY id").all()).toEqual([{ id: 7 }, { id: 9 }]);
    // El contador sigue donde iba, y la condición nueva entra.
    vieja.exec("INSERT INTO receta_transiciones (receta_id, desde, orden, a, condicion, fecha_dia, fecha_mes) VALUES (1, 1, 1, 0, 'fecha', 1, 3)");
    expect(vieja.prepare("SELECT MAX(id) AS id FROM receta_transiciones").get()).toEqual({ id: 10 });
    expect(() => vieja.exec("INSERT INTO receta_transiciones (receta_id, desde, orden, a, condicion) VALUES (1, 1, 2, 0, 'fecha')")).toThrow();
    vieja.close();
  });
});
