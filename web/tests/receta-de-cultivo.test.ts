// «Crear receta de este cultivo» (src/lib/receta-de-cultivo.ts): de un cultivo con tres fases
// sale una receta con sus duraciones reales y perfiles propios que pasan la validación; lo
// medido que se aparta de la consigna se puede elegir; las diferencias con la receta de origen
// se calculan antes de guardar, y ni la receta ni los perfiles de origen cambian.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anotar, buscarCultivo, cerrarCultivo, crearCultivo, type Cultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { crearPerfil, listarPerfilesPropios, validarPerfil, PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import {
  claveEleccion,
  consignasDeFase,
  crearRecetaDeCultivo,
  diferenciasConOrigen,
  leerElecciones,
  nombreLibre,
  ofreceCrearReceta,
  parametrosDeElecciones,
  planDeReceta,
  propuestaDeCultivo,
  valorDeMedida,
} from "@/lib/receta-de-cultivo";
import { RECETAS_PREDEFINIDAS, RecetaInvalida, guardarReceta, listarRecetasPropias, validarReceta } from "@/lib/recetas";

const DIA = 86_400;
// 2026-06-01 00:00 UTC.
const INICIO = Date.UTC(2026, 5, 1) / 1000;
const ZONA = "UTC";

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
});
afterEach(() => db.close());

type Fila = Record<string, number | null>;
/** Una lectura cada `paso` minutos en `[desde, hasta)`. */
function sembrar(desde: number, hasta: number, fila: (ts: number) => Fila, paso = 1) {
  db.exec("BEGIN");
  for (let ts = desde; ts < hasta; ts += paso * 60) {
    const valores = fila(ts);
    const columnas = ["estacion_id", "ts", ...Object.keys(valores)];
    db.prepare(`INSERT INTO lecturas (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(1, ts, ...Object.values(valores));
  }
  db.exec("COMMIT");
}

const consignas = (hr: number, t: number, co2: number): Fila => ({
  hr_objetivo_pct: hr,
  hr_banda_pct: 5,
  t_objetivo_c: t,
  t_banda_c: 1.5,
  co2_maximo_ppm: co2,
});

/** Una receta propia de tres fases y un cultivo cerrado que la siguió: 10, 5 y 12 días. */
function cultivoDeTresFases(): { cultivo: Cultivo; receta: ReturnType<typeof guardarReceta> } {
  const receta = guardarReceta(
    {
      nombre: "Tres fases",
      fases: [
        { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14, tareas: [{ titulo: "Mirar el bloque", tipo: "cultivo", dia: 12, repetir_dias: null }] },
        { nombre: "Primordios", perfil: "predefinido:girgola", dias: 4 },
        { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null },
      ],
    },
    null,
    db,
  );
  const cultivo = crearCultivo(1, { nombre: "Gírgola de junio", especie: "Pleurotus ostreatus", inicio: INICIO }, db);
  db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(receta.nombre, cultivo.id);
  anotar(cultivo.id, { tipo: "fase", texto: "Incubación: Incubación (programado)", ts: INICIO }, db);
  anotar(cultivo.id, { tipo: "fase", texto: "Primordios: Gírgola (programado)", ts: INICIO + 10 * DIA }, db);
  anotar(cultivo.id, { tipo: "fase", texto: "Fructificación: Gírgola (programado)", ts: INICIO + 15 * DIA }, db);
  // Incubación: en consigna. Primordios: la consigna de humedad cambió a mitad (3 días a 92, 2 a 88)
  // y la temperatura se quedó 3 °C por debajo. Fructificación: el CO₂ medio pasó del máximo.
  sembrar(INICIO, INICIO + 10 * DIA, () => ({ ...consignas(80, 24, 5000), humedad_pct: 81, temperatura_c: 24.2, co2_ppm: 2000 }));
  sembrar(INICIO + 10 * DIA, INICIO + 13 * DIA, () => ({ ...consignas(92, 18, 800), humedad_pct: 91, temperatura_c: 15, co2_ppm: 700 }));
  sembrar(INICIO + 13 * DIA, INICIO + 15 * DIA, () => ({ ...consignas(88, 18, 800), humedad_pct: 91, temperatura_c: 15, co2_ppm: 700 }));
  sembrar(INICIO + 15 * DIA, INICIO + 27 * DIA, () => ({ ...consignas(90, 17, 800), humedad_pct: 89, temperatura_c: 17.3, co2_ppm: 1130 }));
  cerrarCultivo(cultivo.id, INICIO + 27 * DIA, db, { motivo: "terminado", valoracion: "El mejor hasta ahora." });
  return { cultivo: buscarCultivo(cultivo.id, db)!, receta };
}

describe("propuestaDeCultivo", () => {
  it("propone por fase la duración real y las consignas que más tiempo estuvieron, con lo medido", () => {
    const { cultivo, receta } = cultivoDeTresFases();
    const p = propuestaDeCultivo(cultivo, INICIO + 40 * DIA, db, ZONA);
    expect(p.impedimento).toBeNull();
    expect(p.origen?.id).toBe(receta.id);
    expect(p.conservaForma).toBe(true);
    expect(p.fases.map((f) => [f.nombre, f.dias_reales, f.dias, f.visitas])).toEqual([
      ["Incubación", 10, 10, 1],
      ["Primordios", 5, 5, 1],
      ["Fructificación", 12, 12, 1],
    ]);
    const [, primordios, fructificacion] = p.fases;
    const hr = primordios.variables.find((v) => v.variable === "humedad")!;
    // 92 % estuvo 3 de los 5 días.
    expect(hr).toMatchObject({ consigna: 92, banda: 5, origen: "lecturas", seAparta: false });
    expect(hr.vigente_pct).toBeCloseTo(60, 5);
    expect(hr.medido).toBeCloseTo(91, 5);
    const t = primordios.variables.find((v) => v.variable === "temperatura")!;
    expect(t).toMatchObject({ consigna: 18, banda: 1.5, seAparta: true, valorMedido: 15 });
    const co2 = fructificacion.variables.find((v) => v.variable === "co2")!;
    expect(co2).toMatchObject({ consigna: 800, seAparta: true, valorMedido: 1150 });
    expect(p.fases.every((f) => f.pocosDatos === null)).toBe(true);
    expect(p.fases[0].perfilBase?.id).toBe("predefinido:incubacion");
  });

  it("de fábrica guarda la consigna; lo medido, solo si se elige y se apartó", () => {
    const { cultivo } = cultivoDeTresFases();
    const p = propuestaDeCultivo(cultivo, INICIO + 40 * DIA, db, ZONA);
    const primordios = p.fases[1];
    expect(consignasDeFase(primordios, {}).temperatura.objetivo_c).toBe(18);
    const elegidas = { variables: { [claveEleccion(1, "temperatura")]: "medido" as const, [claveEleccion(1, "humedad")]: "medido" as const } };
    const c = consignasDeFase(primordios, elegidas);
    expect(c.temperatura).toMatchObject({ objetivo_c: 15, banda_c: 1.5 });
    // La humedad no se apartó: aunque se pida lo medido, se queda la consigna.
    expect(c.humedad.objetivo_pct).toBe(92);
    expect(validarPerfil(c).ok).toBe(true);
    // Lo que las lecturas no guardan sale del perfil de la fase.
    expect(c.renovacion).toEqual(PERFILES_PREDEFINIDOS.find((x) => x.id === "predefinido:girgola")!.consignas.renovacion);
  });

  it("dice cuándo una fase tiene pocos datos o no guardó consignas", () => {
    const cultivo = crearCultivo(1, { nombre: "Sin datos", inicio: INICIO }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Fructificación", ts: INICIO + 5 * DIA }, db);
    // Tres horas de lecturas recuperadas de la placa: sin consignas.
    sembrar(INICIO + 5 * DIA, INICIO + 5 * DIA + 3 * 3600, () => ({ humedad_pct: 90, temperatura_c: 18 }));
    cerrarCultivo(cultivo.id, INICIO + 9 * DIA, db);
    const p = propuestaDeCultivo(buscarCultivo(cultivo.id, db)!, INICIO + 40 * DIA, db, ZONA);
    expect(p.origen).toBeNull();
    expect(p.conservaForma).toBe(false);
    expect(p.fases.map((f) => f.nombre)).toEqual(["Inicio", "Fructificación"]);
    expect(p.fases[0].pocosDatos).toMatch(/No hay lecturas/);
    expect(p.fases[1].pocosDatos).toMatch(/Pocos datos: solo hay 3 h de lecturas, y sus lecturas no guardan qué consignas había/);
    expect(p.fases[1].variables[0]).toMatchObject({ origen: "perfil", consigna: 90, vigente_pct: null });
    // Aun así, sale una receta válida, con las consignas de fábrica.
    const plan = planDeReceta(p, {}, db);
    expect(plan.errores).toEqual([]);
  });

  it("con noche activa en el perfil, mira solo las horas de día y copia la noche", () => {
    const base = crearPerfil(
      {
        nombre: "Con noche",
        descripcion: "",
        consignas: { humedad: { objetivo_pct: 70, banda_pct: 5 }, temperatura: { objetivo_c: 24, banda_c: 1.5 } },
        noche: { activa: true, dia_desde: 8 * 60, noche_desde: 20 * 60, consignas: { humedad: { objetivo_pct: 75, banda_pct: 5 }, temperatura: { objetivo_c: 18, banda_c: 1.5 } } },
      },
      db,
    );
    const receta = guardarReceta({ nombre: "Día y noche", fases: [{ nombre: "Crecimiento", perfil: base.id, dias: null }] }, null, db);
    const cultivo = crearCultivo(1, { nombre: "Albahaca", inicio: INICIO }, db);
    db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(receta.nombre, cultivo.id);
    anotar(cultivo.id, { tipo: "fase", texto: "Crecimiento", ts: INICIO }, db);
    const deDia = (ts: number) => ((ts % DIA) + DIA) % DIA >= 8 * 3600 && ts % DIA < 20 * 3600;
    // La noche lleva el doble de lecturas (dos por minuto): aun así, lo que se copia es lo de día.
    sembrar(INICIO, INICIO + 6 * DIA, (ts) => (deDia(ts) ? { ...consignas(70, 24, 800), humedad_pct: 71, temperatura_c: 24 } : { ...consignas(75, 18, 800), humedad_pct: 76, temperatura_c: 18 }));
    sembrar(INICIO + 5, INICIO + 6 * DIA, (ts) => (deDia(ts) ? {} : { ...consignas(75, 18, 800), humedad_pct: 76, temperatura_c: 18 }));
    cerrarCultivo(cultivo.id, INICIO + 6 * DIA, db);
    const p = propuestaDeCultivo(buscarCultivo(cultivo.id, db)!, INICIO + 40 * DIA, db, ZONA);
    const [fase] = p.fases;
    expect(fase.soloDia).toBe(true);
    const t = fase.variables.find((v) => v.variable === "temperatura")!;
    expect(t.consigna).toBe(24);
    expect(t.medido).toBeCloseTo(24, 5);
    expect(t.seAparta).toBe(false);
    const { perfiles } = crearRecetaDeCultivo(buscarCultivo(cultivo.id, db)!, {}, INICIO + 40 * DIA, db, ZONA);
    expect(perfiles[0].noche).toEqual(base.noche);
  });

  it("junta las vueltas por una misma fase y da su duración media", () => {
    const cultivo = crearCultivo(1, { nombre: "Oleadas", inicio: INICIO }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Fructificación", ts: INICIO }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Reposo", ts: INICIO + 6 * DIA }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Fructificación, 2.ª vuelta", ts: INICIO + 10 * DIA }, db);
    cerrarCultivo(cultivo.id, INICIO + 18 * DIA, db);
    const p = propuestaDeCultivo(buscarCultivo(cultivo.id, db)!, INICIO + 40 * DIA, db, ZONA);
    expect(p.fases.map((f) => [f.nombre, f.visitas, f.dias])).toEqual([
      ["Fructificación", 2, 7],
      ["Reposo", 1, 4],
    ]);
  });

  it("en un cultivo en curso, la fase en la que sigue no tiene duración real y las que faltan se copian", () => {
    const { receta } = cultivoDeTresFases();
    db.prepare("DELETE FROM lecturas").run();
    const cultivo = crearCultivo(1, { nombre: "En curso", inicio: INICIO + 30 * DIA }, db);
    db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(receta.nombre, cultivo.id);
    anotar(cultivo.id, { tipo: "fase", texto: "Incubación", ts: INICIO + 30 * DIA }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Primordios", ts: INICIO + 41 * DIA }, db);
    const p = propuestaDeCultivo(buscarCultivo(cultivo.id, db)!, INICIO + 43 * DIA, db, ZONA);
    expect(p.conservaForma).toBe(true);
    expect(p.fases.map((f) => [f.nombre, f.visitas, f.enCurso, f.dias_reales, f.dias])).toEqual([
      ["Incubación", 1, false, 11, 11],
      ["Primordios", 1, true, null, 4],
      ["Fructificación", 0, false, null, null],
    ]);
    const plan = planDeReceta(p, {}, db);
    expect(plan.errores).toEqual([]);
    expect(plan.fases[2].perfil).toBeNull();
  });

  it("no propone nada de un cultivo que no ha empezado ni de uno con más fases de las que caben", () => {
    const futuro = crearCultivo(1, { nombre: "Futuro", inicio: INICIO + 100 * DIA }, db);
    expect(propuestaDeCultivo(futuro, INICIO, db, ZONA).impedimento).toMatch(/no ha empezado/);
    const largo = crearCultivo(1, { nombre: "Largo", inicio: INICIO }, db);
    for (let i = 0; i < 7; i++) anotar(largo.id, { tipo: "fase", texto: `Fase ${i}`, ts: INICIO + i * DIA }, db);
    const p = propuestaDeCultivo(largo, INICIO + 20 * DIA, db, ZONA);
    expect(p.impedimento).toMatch(/7 fases distintas/);
    expect(planDeReceta(p, {}, db).errores).toHaveLength(1);
  });
});

describe("planDeReceta y diferenciasConOrigen", () => {
  it("la receta y sus perfiles pasan la validación, y las diferencias con la de origen dicen qué cambia y cuánto", () => {
    const { cultivo } = cultivoDeTresFases();
    const p = propuestaDeCultivo(cultivo, INICIO + 40 * DIA, db, ZONA);
    const elecciones = { variables: { [claveEleccion(1, "temperatura")]: "medido" as const } };
    const plan = planDeReceta(p, elecciones, db);
    expect(plan.errores).toEqual([]);
    expect(plan.nombre).toBe("Como «Gírgola de junio»");
    expect(() => validarReceta(plan.datos!, db)).not.toThrow();
    for (const f of plan.fases) expect(validarPerfil(f.perfil!.consignas).ok).toBe(true);
    expect(plan.fases[1].elegido).toEqual({ humedad: "consigna", temperatura: "medido", co2: "consigna" });

    const d = diferenciasConOrigen(p, plan, db);
    expect(d.map((x) => [x.nombre, x.situacion])).toEqual([
      ["Incubación", "igual"],
      ["Primordios", "igual"],
      ["Fructificación", "igual"],
    ]);
    const de = (i: number, que: string) => d[i].cambios.find((c) => c.que === que);
    expect(de(0, "Duración")).toEqual({ que: "Duración", antes: "14 días", despues: "10 días", cuanto: "−4 días" });
    expect(de(1, "Duración")).toMatchObject({ antes: "4 días", despues: "5 días", cuanto: "+1 día" });
    expect(de(2, "Duración")).toMatchObject({ antes: "sin duración", despues: "12 días", cuanto: null });
    expect(de(1, "Temperatura")).toMatchObject({ despues: "15 °C" });
    expect(de(1, "Temperatura")!.cuanto).toMatch(/^−/);
    expect(de(0, "Perfil")!.despues).toBe("Como «Gírgola de junio» · Incubación (propio, nuevo, con lo mismo que el de origen)");
    expect(de(1, "Perfil")).toMatchObject({ antes: "Fructificación de gírgola (Pleurotus)", despues: "Como «Gírgola de junio» · Primordios (propio, nuevo)" });
    // La tarea del día 12 de una incubación que duró 10 no se copia, y se dice.
    expect(de(0, "Tareas")).toMatchObject({ antes: "1" });
    expect(plan.datos!.fases[0].tareas).toEqual([]);
  });

  it("sin receta de origen, todas las fases son nuevas; con otra forma, se casan por nombre", () => {
    const { cultivo } = cultivoDeTresFases();
    anotar(cultivo.id, { tipo: "fase", texto: "Reposo", ts: INICIO + 20 * DIA }, db);
    const p = propuestaDeCultivo(buscarCultivo(cultivo.id, db)!, INICIO + 40 * DIA, db, ZONA);
    expect(p.conservaForma).toBe(false);
    const d = diferenciasConOrigen(p, planDeReceta(p, {}, db), db);
    expect(d.map((x) => [x.nombre, x.situacion])).toEqual([
      ["Incubación", "igual"],
      ["Primordios", "igual"],
      ["Fructificación", "igual"],
      ["Reposo", "nueva"],
    ]);
    db.prepare("UPDATE cultivos SET receta = NULL WHERE id = ?").run(cultivo.id);
    const sin = propuestaDeCultivo(buscarCultivo(cultivo.id, db)!, INICIO + 40 * DIA, db, ZONA);
    expect(diferenciasConOrigen(sin, planDeReceta(sin, {}, db), db).every((x) => x.situacion === "nueva")).toBe(true);
  });

  it("rechaza un nombre cogido y unos días que no valen", () => {
    const { cultivo } = cultivoDeTresFases();
    const p = propuestaDeCultivo(cultivo, INICIO + 40 * DIA, db, ZONA);
    expect(planDeReceta(p, { nombre: "tres fases" }, db).errores).toEqual(["Ya hay una receta que se llama «tres fases»: ponle otro nombre."]);
    expect(planDeReceta(p, { dias: { 0: 300 } }, db).errores[0]).toMatch(/duración de la fase 1/);
    expect(planDeReceta(p, { dias: { 0: null } }, db).errores[0]).toMatch(/Falta la duración de la fase 1/);
  });
});

describe("crearRecetaDeCultivo", () => {
  it("guarda una receta y perfiles propios nuevos y no toca los de origen", () => {
    const { cultivo, receta } = cultivoDeTresFases();
    const origenAntes = JSON.stringify(listarRecetasPropias(db).find((r) => r.id === receta.id));
    const perfilesAntes = JSON.stringify(db.prepare("SELECT * FROM perfiles ORDER BY id").all());
    const predefinidos = JSON.stringify([PERFILES_PREDEFINIDOS, RECETAS_PREDEFINIDAS]);

    const { receta: nueva, perfiles } = crearRecetaDeCultivo(cultivo, { variables: { [claveEleccion(2, "co2")]: "medido" } }, INICIO + 40 * DIA, db, ZONA);
    expect(nueva.propia).toBe(true);
    expect(nueva.id).not.toBe(receta.id);
    expect(nueva.especie).toBe("girgola");
    expect(nueva.fases.map((f) => [f.nombre, f.dias])).toEqual([
      ["Incubación", 10],
      ["Primordios", 5],
      ["Fructificación", 12],
    ]);
    expect(perfiles).toHaveLength(3);
    expect(nueva.fases.map((f) => f.perfil)).toEqual(perfiles.map((x) => x.id));
    expect(perfiles.every((x) => x.propio && validarPerfil(x.consignas).ok)).toBe(true);
    expect(perfiles[2].consignas.co2.maximo_ppm).toBe(1150);
    expect(perfiles[0].consignas.humedad).toMatchObject({ objetivo_pct: 80, banda_pct: 5 });

    expect(JSON.stringify(listarRecetasPropias(db).find((r) => r.id === receta.id))).toBe(origenAntes);
    expect(JSON.stringify(db.prepare("SELECT * FROM perfiles WHERE id NOT IN (?, ?, ?) ORDER BY id").all(...perfiles.map((x) => Number(x.id.split(":")[1]))))).toBe(perfilesAntes);
    expect(JSON.stringify([PERFILES_PREDEFINIDOS, RECETAS_PREDEFINIDAS])).toBe(predefinidos);

    // Otra vez del mismo cultivo: otra receta, con otro nombre, sin pisar la primera.
    const otra = crearRecetaDeCultivo(cultivo, {}, INICIO + 40 * DIA, db, ZONA);
    expect(otra.receta.nombre).toBe("Como «Gírgola de junio» 2");
    expect(listarRecetasPropias(db)).toHaveLength(3);
  });

  it("si algo falla no deja perfiles a medias", () => {
    const { cultivo } = cultivoDeTresFases();
    expect(() => crearRecetaDeCultivo(cultivo, { nombre: "Tres fases" }, INICIO + 40 * DIA, db, ZONA)).toThrow(RecetaInvalida);
    expect(listarPerfilesPropios(db)).toHaveLength(0);
    // Un fallo ya dentro de la transacción (la receta no entra) deshace también los perfiles.
    db.exec("CREATE TRIGGER sin_recetas BEFORE INSERT ON recetas BEGIN SELECT RAISE(ABORT, 'no'); END");
    expect(() => crearRecetaDeCultivo(cultivo, {}, INICIO + 40 * DIA, db, ZONA)).toThrow();
    expect(listarPerfilesPropios(db)).toHaveLength(0);
    expect(db.isTransaction).toBe(false);
  });
});

describe("piezas sueltas", () => {
  it("valorDeMedida redondea al paso del campo y respeta rangos y bandas", () => {
    expect(valorDeMedida("humedad", 86.26, 5)).toBe(86.5);
    expect(valorDeMedida("humedad", 99, 5)).toBe(94);
    expect(valorDeMedida("humedad", 10, 5)).toBe(30);
    expect(valorDeMedida("temperatura", 17.34, 1.5)).toBe(17.3);
    expect(valorDeMedida("temperatura", 40, 5)).toBe(27);
    expect(valorDeMedida("co2", 1130, null)).toBe(1150);
    expect(valorDeMedida("co2", 120, null)).toBe(400);
  });

  it("las elecciones van y vuelven por los parámetros de la página", () => {
    const e = { nombre: "Mi receta", dias: { 0: 10, 2: null }, variables: { "1.temperatura": "medido" as const } };
    const p = parametrosDeElecciones(e);
    expect(p).toEqual({ nombre: "Mi receta", dias_0: "10", dias_2: "", v_1_temperatura: "medido" });
    expect(leerElecciones((k) => p[k])).toEqual(e);
    expect(leerElecciones(() => null)).toEqual({ dias: {}, variables: {} });
  });

  it("nombreLibre y ofreceCrearReceta", () => {
    expect(nombreLibre("Receta", ["otra"], 60)).toBe("Receta");
    expect(nombreLibre("Receta", ["receta", "Receta 2"], 60)).toBe("Receta 3");
    expect(nombreLibre("Receta larga", ["receta lar"], 10)).toBe("Receta l 2");
    expect(ofreceCrearReceta({ fin: 5 }, 1)).toBe(true);
    expect(ofreceCrearReceta({ fin: null }, 1)).toBe(false);
    expect(ofreceCrearReceta({ fin: null }, 2)).toBe(true);
  });
});
