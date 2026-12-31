// Más de dos tramos al día en el ciclo de las consignas, del lado de la web (src/lib/ciclo.ts,
// programaciones.ts y aclimatacion*.ts): el tramo en vigor con cuatro tramos (la medianoche y los
// días de cambio de hora), las consignas de cada uno, lo que se le manda a una placa con la
// capacidad `tramos` (firmware 0.51.0) y a una sin ella, que sigue solo el día y la noche, y los
// pasos de una aclimatación a un perfil con tramos de más.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { origenDelTramo, perfilDelPaso, type OrigenAclimatacion } from "@/lib/aclimatacion-pasos";
import {
  avisoSinTramos,
  cicloDe,
  congelarCicloDePlaca,
  consignasDelTramo,
  conTramosEnPlaca,
  deTramo,
  empiezaTramo,
  estadoCiclo,
  nombreTramo,
  perfilParaCaja,
  prepararPerfilEnPlaca,
  textoTramo,
  tramoEn,
  tramosSinAplicar,
} from "@/lib/ciclo";
import type { ConsignasPerfil } from "@/lib/consignas-formulario";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { clienteDe, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { guardarPerfil, type Perfil } from "@/lib/perfiles";
import { Planificador, programar } from "@/lib/programaciones";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const HORA = 3600;
/** Instante de una hora de reloj de Madrid en invierno (UTC+1). */
const madridInvierno = (anio: number, mes: number, dia: number, h: number, min = 0) => Date.UTC(anio, mes - 1, dia, h - 1, min) / 1000;

const consignas = (hr: number, t = 20): ConsignasPerfil => ({
  humedad: { objetivo_pct: hr, banda_pct: 4 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: t, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
});
const DIA_C = consignas(90);
const NOCHE_C = consignas(92, 16);
const MEDIODIA_C = consignas(70, 24);
const TARDE_C = consignas(80, 22);

/** Día 8:00, mediodía 12:00, tarde 16:00 y noche 20:00. */
const NOCHE_CON_TRAMOS = {
  activa: true,
  dia_desde: "8:00",
  noche_desde: "20:00",
  consignas: NOCHE_C,
  tramos: [
    { desde: "12:00", consignas: MEDIODIA_C },
    { desde: "16:00", consignas: TARDE_C },
  ],
};

describe("tramoEn con cuatro tramos", () => {
  const horas = { dia_desde_min: 8 * 60, noche_desde_min: 20 * 60, tramos: [{ desde_min: 12 * 60 }, { desde_min: 16 * 60 }] };

  it("rige el que empezó el último, con su inicio y su fin", () => {
    const en = (h: number, min = 0) => tramoEn(horas, madridInvierno(2026, 12, 1, h, min), ZONA);
    expect(en(10)).toEqual({ tramo: "dia", inicio: madridInvierno(2026, 12, 1, 8), fin: madridInvierno(2026, 12, 1, 12) });
    expect(en(12)).toEqual({ tramo: "t720", inicio: madridInvierno(2026, 12, 1, 12), fin: madridInvierno(2026, 12, 1, 16) });
    expect(en(15, 59)).toMatchObject({ tramo: "t720" });
    expect(en(16)).toEqual({ tramo: "t960", inicio: madridInvierno(2026, 12, 1, 16), fin: madridInvierno(2026, 12, 1, 20) });
    expect(en(23)).toEqual({ tramo: "noche", inicio: madridInvierno(2026, 12, 1, 20), fin: madridInvierno(2026, 12, 2, 8) });
    expect(en(3)).toEqual({ tramo: "noche", inicio: madridInvierno(2026, 11, 30, 20), fin: madridInvierno(2026, 12, 1, 8) });
  });

  it("los nombres: el día y la noche como siempre, los de más por su hora", () => {
    expect([nombreTramo("dia"), nombreTramo("noche")]).toEqual(["Día", "Noche"]);
    expect([deTramo("dia"), deTramo("noche")]).toEqual(["de día", "de noche"]);
    expect([empiezaTramo("dia"), empiezaTramo("noche")]).toEqual(["empieza el día", "empieza la noche"]);
    expect(nombreTramo("t720")).toContain("12:00");
    expect(deTramo("t960")).toContain("16:00");
    expect(empiezaTramo("t720")).toContain("12:00");
    const t = tramoEn(horas, madridInvierno(2026, 12, 1, 13), ZONA);
    expect(textoTramo(t, ZONA)).toBe(`${nombreTramo("t720")}, hasta las 16:00`);
  });

  // Noche a las 22:00, un tramo a la 1:00 de la madrugada, día a las 7:00 y otro tramo a las 12:00.
  const madrugada = { dia_desde_min: 7 * 60, noche_desde_min: 22 * 60, tramos: [{ desde_min: 60 }, { desde_min: 12 * 60 }] };

  it("un tramo que empieza de madrugada: la noche cruza la medianoche y acaba en él", () => {
    expect(tramoEn(madrugada, madridInvierno(2026, 12, 2, 0, 30), ZONA)).toEqual({
      tramo: "noche",
      inicio: madridInvierno(2026, 12, 1, 22),
      fin: madridInvierno(2026, 12, 2, 1),
    });
    expect(tramoEn(madrugada, madridInvierno(2026, 12, 2, 1), ZONA)).toEqual({
      tramo: "t60",
      inicio: madridInvierno(2026, 12, 2, 1),
      fin: madridInvierno(2026, 12, 2, 7),
    });
    expect(tramoEn(madrugada, madridInvierno(2026, 12, 2, 23, 59), ZONA)).toMatchObject({ tramo: "noche", fin: madridInvierno(2026, 12, 3, 1) });
  });

  it("el día que se adelanta la hora el tramo de la madrugada dura una hora menos", () => {
    // 29 de marzo de 2026: a las 2:00 pasan a ser las 3:00 en Madrid.
    const r = tramoEn(madrugada, Date.UTC(2026, 2, 29, 3, 0) / 1000, ZONA); // 5:00 de verano
    expect(r.tramo).toBe("t60");
    expect(r.inicio).toBe(Date.UTC(2026, 2, 29, 0, 0) / 1000); // 1:00 de invierno
    expect(r.fin).toBe(Date.UTC(2026, 2, 29, 5, 0) / 1000); // 7:00 de verano
    expect(r.fin - r.inicio).toBe(5 * HORA);
    // Y los tramos de ese día siguen a su hora de reloj.
    expect(tramoEn(madrugada, Date.UTC(2026, 2, 29, 10, 0) / 1000, ZONA)).toMatchObject({ tramo: "t720", fin: Date.UTC(2026, 2, 29, 20, 0) / 1000 });
  });

  it("el día que se retrasa la hora dura una hora más", () => {
    // 25 de octubre de 2026: a las 3:00 vuelven a ser las 2:00.
    const r = tramoEn(madrugada, Date.UTC(2026, 9, 25, 1, 30) / 1000, ZONA);
    expect(r.tramo).toBe("t60");
    expect(r.inicio).toBe(Date.UTC(2026, 9, 24, 23, 0) / 1000); // 1:00 de verano
    expect(r.fin).toBe(Date.UTC(2026, 9, 25, 6, 0) / 1000); // 7:00 de invierno
    expect(r.fin - r.inicio).toBe(7 * HORA);
  });
});

/** Un perfil propio con el día, la noche y los dos tramos de más. */
function perfilConTramos(db: DatabaseSync): Perfil {
  return guardarPerfil("Orquídea con cuatro tramos", DIA_C, db, NOCHE_CON_TRAMOS).perfil;
}

describe("las consignas de cada tramo y la caja que no los distingue", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
  });
  afterEach(() => db.close());

  it("consignasDelTramo da las del día, las de la noche y las de cada tramo de más", () => {
    const p = perfilConTramos(db);
    expect(p.noche?.tramos?.map((t) => t.desde_min)).toEqual([720, 960]);
    expect(consignasDelTramo(p, "dia")).toMatchObject(DIA_C);
    expect(consignasDelTramo(p, "noche")).toMatchObject(NOCHE_C);
    expect(consignasDelTramo(p, "t720")).toMatchObject(MEDIODIA_C);
    expect(consignasDelTramo(p, "t960")).toMatchObject(TARDE_C);
    // Un tramo que el perfil no tiene: las de día.
    expect(consignasDelTramo(p, "t600")).toMatchObject(DIA_C);
  });

  it("a una caja sin la capacidad `tramos` le toca solo el día y la noche del perfil, y se dice", () => {
    const p = perfilConTramos(db);
    const con = { capacidades: [CAPACIDADES.ciclo, CAPACIDADES.tramos] };
    const sin = { capacidades: [CAPACIDADES.ciclo] };
    expect(conTramosEnPlaca(con)).toBe(true);
    expect(conTramosEnPlaca(sin)).toBe(false);
    expect(perfilParaCaja(con, p)).toBe(p);
    expect(tramosSinAplicar(con, p)).toBe(0);
    const recortado = perfilParaCaja(sin, p);
    expect(recortado.noche).toMatchObject({ activa: true, dia_desde_min: 480, noche_desde_min: 1200, consignas: NOCHE_C });
    expect(recortado.noche?.tramos ?? []).toEqual([]);
    expect(p.noche?.tramos).toHaveLength(2);
    expect(tramosSinAplicar(sin, p)).toBe(2);
    expect(tramosSinAplicar(sin, null)).toBe(0);
    // A las 13:00 el perfil entero va por el tramo de las 12:00; en esa caja, por el día.
    const t = madridInvierno(2026, 12, 1, 13);
    expect(tramoEn(p.noche!, t, ZONA).tramo).toBe("t720");
    expect(tramoEn(recortado.noche!, t, ZONA)).toMatchObject({ tramo: "dia", fin: madridInvierno(2026, 12, 1, 20) });
    expect(avisoSinTramos(2)).toBe(
      "Esta caja solo distingue día y noche: sigue el día y la noche del perfil y no aplica sus 2 tramos de más. Actualiza su firmware (0.51.0 o posterior) para usarlos.",
    );
    expect(avisoSinTramos(1)).toContain("no aplica su tramo de más");
  });
});

describe.each([
  ["con la capacidad `tramos`", false],
  ["con un firmware anterior al 0.51.0", true],
])("el planificador y un perfil con tramos de más, %s", (_titulo, sinTramos) => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let perfil: Perfil;
  let ahora: number;
  let planificador: Planificador;
  let peticiones: string[] = [];

  const cliente = () => clienteDe(estacion, {}, db);
  const eventos = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo);
  const escrituras = () => peticiones.filter((p) => !p.startsWith("GET"));
  const fetchApuntado: typeof fetch = (entrada, opciones) => {
    peticiones.push(`${opciones?.method ?? "GET"} ${new URL(String(entrada)).pathname}`);
    return fetch(entrada, opciones);
  };
  async function vuelta(t: number = ahora) {
    ahora = t;
    sim.estacion.reloj.poner(horaDeLaWeb(ahora * 1000, ZONA), sim.estacion.uptime_s);
    return planificador.vuelta();
  }
  const enVigor = () => sim.estacion.consignasEnVigor();

  beforeEach(async () => {
    peticiones = [];
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, sinTramos });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    ahora = madridInvierno(2026, 12, 1, 10);
    const cultivoId = crearCultivo(estacion.id, { nombre: "Orquídeas", inicio: ahora }, db).id;
    perfil = perfilConTramos(db);
    planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA, fetch: fetchApuntado });
    programar(cultivoId, { perfil: perfil.id, cuando: ahora }, ahora, db);
    expect((await vuelta()).aplicadas).toHaveLength(1);
  });

  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  it("el cambio de fase le deja a la placa lo que sabe llevar", () => {
    expect(conTramosEnPlaca(estacion)).toBe(!sinTramos);
    expect(sim.estacion.consignas).toMatchObject(DIA_C);
    const ciclo = sim.estacion.funciones.ciclo!;
    expect(ciclo).toMatchObject({ activo: true, dia_desde_min: 480, noche_desde_min: 1200, noche: NOCHE_C });
    if (sinTramos) {
      expect(ciclo.tramos).toBeUndefined();
    } else {
      expect(ciclo.tramos!.map((t) => t.desde_min)).toEqual([720, 960]);
      expect(ciclo.tramos![0].consignas).toMatchObject(MEDIODIA_C);
      expect(ciclo.tramos![1].consignas).toMatchObject(TARDE_C);
      // Consignas enteras: lo que no es de un perfil (los tiempos máximos), de las de día.
      expect(ciclo.tramos![0].consignas.tiempos_maximos).toEqual(sim.estacion.consignas.tiempos_maximos);
    }
    expect(escrituras()).toEqual(["PUT /api/consignas", "PUT /api/funciones"]);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({
      aplicado: true,
      en_placa: true,
      tramo: { tramo: "dia", fin: madridInvierno(2026, 12, 1, sinTramos ? 20 : 12) },
      tramos_sin_aplicar: sinTramos ? 2 : 0,
    });
  });

  it("a la hora de cada tramo de más la caja con la capacidad cambia sola, y la otra sigue de día hasta la noche", async () => {
    peticiones = [];
    await vuelta(madridInvierno(2026, 12, 1, 12));
    expect(enVigor()).toMatchObject(sinTramos ? DIA_C : MEDIODIA_C);
    await vuelta(ahora + 60);
    await vuelta(madridInvierno(2026, 12, 1, 16));
    expect(enVigor()).toMatchObject(sinTramos ? DIA_C : TARDE_C);
    expect(cicloDe(estacion.id, db)?.tramo).toBe(sinTramos ? "dia" : "t960");
    await vuelta(madridInvierno(2026, 12, 1, 20));
    expect(enVigor()).toMatchObject(NOCHE_C);
    await vuelta(madridInvierno(2026, 12, 2, 8));
    expect(enVigor()).toMatchObject(DIA_C);
    // La web no escribe nada: solo comprueba y apunta un evento por cambio de tramo.
    expect(escrituras()).toEqual([]);
    expect(eventos("ciclo_manual")).toHaveLength(0);
    expect(eventos("ciclo_fallido")).toHaveLength(0);
    const mensajes = eventos("ciclo_tramo").map((e) => e.mensaje);
    expect(mensajes).toHaveLength(sinTramos ? 2 : 4);
    expect(mensajes.some((m) => m.includes(empiezaTramo("t720")))).toBe(!sinTramos);
    expect(mensajes.some((m) => m.includes("empieza la noche"))).toBe(true);
  });

  it("prepararPerfilEnPlaca manda los tramos solo a la placa que los lleva, y da las consignas de cada uno", async () => {
    const plan = await prepararPerfilEnPlaca(cliente(), perfilParaCaja(estacion, perfil));
    if (!("delTramo" in plan)) throw new Error("la placa debía admitir el perfil");
    // Ya lo tiene puesto: no hay nada que cambiar.
    expect(plan.pendiente).toBe(false);
    expect(plan.tramos.map((t) => t.desde_min)).toEqual(sinTramos ? [] : [720, 960]);
    expect(plan.delTramo("dia")).toMatchObject(DIA_C);
    expect(plan.delTramo("noche")).toMatchObject(NOCHE_C);
    expect(plan.delTramo("t720")).toMatchObject(sinTramos ? DIA_C : MEDIODIA_C);
    // Un perfil sin tramos de más: a la placa que tiene dos se le quitan; a la otra no hay nada que mandarle.
    const sinMas = guardarPerfil("Solo día y noche", DIA_C, db, { activa: true, dia_desde: "8:00", noche_desde: "20:00", consignas: NOCHE_C }).perfil;
    const otro = await prepararPerfilEnPlaca(cliente(), sinMas);
    if (!("delTramo" in otro)) throw new Error("la placa debía admitir el perfil");
    expect(otro.pendiente).toBe(!sinTramos);
    await otro.aplicar();
    expect(sim.estacion.funciones.ciclo!.tramos).toEqual(sinTramos ? undefined : []);
  });

  it("si la placa no admite un tramo de más, dice cuál", async () => {
    // La caja no deja ventilar más de 120 s seguidos y el tramo de las 16:00 pide 300 s.
    await cliente().cambiarConsignas({ tiempos_maximos: { ventilador_s: 120 } });
    const r = guardarPerfil("Orquídea con cuatro tramos", DIA_C, db, {
      ...NOCHE_CON_TRAMOS,
      tramos: [NOCHE_CON_TRAMOS.tramos[0], { desde: "16:00", consignas: { ...TARDE_C, renovacion: { periodo_s: 1800, duracion_s: 300 } } }],
    });
    const plan = await prepararPerfilEnPlaca(cliente(), perfilParaCaja(estacion, r.perfil));
    if (sinTramos) {
      expect("delTramo" in plan).toBe(true);
    } else {
      expect(plan).toMatchObject({ ok: false, tramo: "t960" });
    }
  });

  it("al congelar el ciclo a media tarde, la caja se queda con lo que tenía en vigor", async () => {
    await vuelta(madridInvierno(2026, 12, 1, 17));
    const antes = structuredClone(enVigor());
    expect(antes).toMatchObject(sinTramos ? DIA_C : TARDE_C);
    expect(await congelarCicloDePlaca(cliente())).toBe(true);
    expect(sim.estacion.funciones.ciclo!.activo).toBe(false);
    expect(sim.estacion.consignas).toMatchObject(sinTramos ? DIA_C : TARDE_C);
    expect(enVigor()).toEqual(antes);
    // Los tramos de más se van con el ciclo: ya no son de ningún perfil.
    expect(sim.estacion.funciones.ciclo!.tramos).toEqual(sinTramos ? undefined : []);
  });

  it("un perfil sin ciclo apaga el de la placa y le quita los tramos de más que tuviera", async () => {
    await vuelta(madridInvierno(2026, 12, 1, 13));
    const sinCiclo: Perfil = { id: "propio:9", nombre: "Sin ciclo", descripcion: "", propio: true, consignas: DIA_C, noche: null, luz: null };
    const plan = await prepararPerfilEnPlaca(cliente(), sinCiclo);
    expect(plan.ok && plan.pendiente).toBe(true);
    if (plan.ok) await plan.aplicar();
    expect(sim.estacion.funciones.ciclo!.activo).toBe(false);
    expect(sim.estacion.funciones.ciclo!.tramos).toEqual(sinTramos ? undefined : []);
    // Y ya no queda nada que escribir.
    const otra = await prepararPerfilEnPlaca(cliente(), sinCiclo);
    expect(otra.ok && otra.pendiente).toBe(false);
  });
});

describe("aclimatar a un perfil con tramos de más", () => {
  const perfilDe = (c: ConsignasPerfil, mas: Partial<Perfil> = {}): Perfil => ({ id: "propio:1", nombre: "Destino", descripcion: "", propio: true, consignas: c, noche: null, luz: null, ...mas });
  const destino = perfilDe(consignas(60), {
    noche: {
      activa: true,
      dia_desde_min: 480,
      noche_desde_min: 1200,
      consignas: consignas(70),
      tramos: [
        { desde_min: 720, consignas: consignas(50) },
        { desde_min: 1320, consignas: consignas(80) },
      ],
    },
  });
  const hr = (p: Perfil) => [p.consignas.humedad.objetivo_pct, p.noche!.consignas.humedad.objetivo_pct, ...p.noche!.tramos!.map((t) => t.consignas.humedad.objetivo_pct)];

  it("cada tramo parte del mismo tramo del origen, o de lo que regía a esa hora", () => {
    // El origen tenía día (8:00), noche (20:00) y un tramo a las 12:00.
    const origen: OrigenAclimatacion = {
      dia: consignas(90),
      noche: consignas(94),
      luces: null,
      horas: { dia_desde_min: 480, noche_desde_min: 1200 },
      tramos: [{ desde_min: 720, consignas: consignas(86) }],
    };
    expect(origenDelTramo(origen, 720).humedad.objetivo_pct).toBe(86);
    // A las 22:00 el origen estaba de noche; a las 10:00, de día.
    expect(origenDelTramo(origen, 1320).humedad.objetivo_pct).toBe(94);
    expect(origenDelTramo(origen, 600).humedad.objetivo_pct).toBe(90);
    // Paso 1 de 2: a mitad de camino en cada tramo. Paso 2: el perfil entero.
    expect(hr(perfilDelPaso(origen, destino, 1, 2))).toEqual([75, 82, 68, 87]);
    expect(hr(perfilDelPaso(origen, destino, 2, 2))).toEqual([60, 70, 50, 80]);
    expect(perfilDelPaso(origen, destino, 1, 2).noche!.tramos!.map((t) => t.desde_min)).toEqual([720, 1320]);
  });

  it("un origen sin ciclo, o guardado antes de los tramos, parte de sus consignas de día (o de noche)", () => {
    const sinCiclo: OrigenAclimatacion = { dia: consignas(90), noche: null, luces: null };
    expect(origenDelTramo(sinCiclo, 720).humedad.objetivo_pct).toBe(90);
    expect(hr(perfilDelPaso(sinCiclo, destino, 1, 2))).toEqual([75, 80, 70, 85]);
  });
});
