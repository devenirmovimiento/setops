// Aclimatación (src/lib/aclimatacion.ts): pasar de un perfil a otro poco a poco. Los escalones
// (lógica pura) y el planificador con una estación simulada de verdad: el valor de cada día, la
// web parada dos días, el cambio a mano, saltar al final, parar, la pausa y la variante de noche.
// Lo del planificador, dos veces: con el horario en la web y con el horario en la placa.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA, cambioParaCaja, combinarYValidar } from "@/lib/api-estacion/consignas";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import {
  aclimatacionDe,
  aclimatacionesEntre,
  estadoAclimatacion,
  pararAclimatacion,
  revisarAclimataciones,
  saltarAlFinal,
  volverALaAclimatacion,
} from "@/lib/aclimatacion";
import {
  consignasIntermedias,
  diaDelPaso,
  leerPlan,
  brilloComunIntermedio,
  lucesIntermedias,
  pasoEn,
  pasosDe,
  pasosDeAclimatacion,
  textoPaso,
  type OrigenAclimatacion,
} from "@/lib/aclimatacion-pasos";
import { eventosCalendario } from "@/lib/calendario";
import { cicloDe, estadoCiclo } from "@/lib/ciclo";
import type { ConsignasPerfil } from "@/lib/consignas-formulario";
import { cerrarCultivo, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { clienteDe, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { guardarPerfil, type Perfil } from "@/lib/perfiles";
import { Planificador, listarProgramaciones, programar } from "@/lib/programaciones";
import { RecetaInvalida, crearCultivoConReceta, guardarReceta, buscarReceta } from "@/lib/recetas";
import { archivoDeReceta, importarReceta } from "@/lib/recetas-archivo";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const DIA = 86_400;
const madridInvierno = (anio: number, mes: number, dia: number, h: number, min = 0) => Date.UTC(anio, mes - 1, dia, h - 1, min) / 1000;

const consignas = (hr: number, extra: Partial<ConsignasPerfil> = {}): ConsignasPerfil => ({
  humedad: { objetivo_pct: hr, banda_pct: 5 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: 22, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  ...extra,
});
const ALTA = consignas(90);
const BAJA = consignas(60);

/** Un perfil de prueba sin base de datos. */
const perfilDe = (c: ConsignasPerfil, mas: Partial<Perfil> = {}): Perfil => ({ id: "propio:1", nombre: "Destino", descripcion: "", propio: true, consignas: c, noche: null, luz: null, ...mas });
const origenDe = (dia: ConsignasPerfil, mas: Partial<OrigenAclimatacion> = {}): OrigenAclimatacion => ({ dia, noche: null, luces: null, ...mas });

/** ¿Admitiría una caja de fábrica esas consignas? */
const valido = (c: ConsignasPerfil) => combinarYValidar(CONSIGNAS_DE_FABRICA, cambioParaCaja(CONSIGNAS_DE_FABRICA, c));

describe("los escalones", () => {
  it("de 90 a 60 % en 6 días: el valor de cada día, y todos los pasos son válidos", () => {
    const pasos = pasosDeAclimatacion(origenDe(ALTA), perfilDe(BAJA), { dias: 6, cada_h: 24 });
    expect(pasos.map((p) => p.dia)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pasos.map((p) => p.perfil.consignas.humedad.objetivo_pct)).toEqual([85, 80, 75, 70, 65, 60]);
    for (const p of pasos) expect(valido(p.perfil.consignas), `día ${p.dia}`).toMatchObject({ ok: true });
    // El último es el perfil, tal cual.
    expect(pasos.at(-1)!.perfil.consignas).toEqual(BAJA);
  });

  it("interpola también la banda, la máxima, la temperatura y el CO₂, redondeados a su paso", () => {
    const origen = consignas(92, { humedad: { objetivo_pct: 92, banda_pct: 4, maxima_pct: 99 }, co2: { maximo_ppm: 1500 }, temperatura: { objetivo_c: 25, banda_c: 1, maxima_c: 30 } });
    const destino = consignas(65, { humedad: { objetivo_pct: 65, banda_pct: 6, maxima_pct: 75 }, co2: { maximo_ppm: 800 }, temperatura: { objetivo_c: 21.5, banda_c: 2, maxima_c: 26 } });
    const pasos = pasosDeAclimatacion(origenDe(origen), perfilDe(destino), { dias: 7, cada_h: 24 });
    let anterior = origen;
    for (const { perfil, dia } of pasos) {
      const c = perfil.consignas;
      expect(valido(c), `día ${dia}: ${JSON.stringify(c)}`).toMatchObject({ ok: true });
      // Siempre hacia el destino, nunca más allá ni de vuelta.
      expect(c.humedad.objetivo_pct).toBeLessThanOrEqual(anterior.humedad.objetivo_pct);
      expect(c.humedad.objetivo_pct).toBeGreaterThanOrEqual(65);
      expect(c.co2.maximo_ppm).toBeLessThanOrEqual(anterior.co2.maximo_ppm);
      expect(c.temperatura.objetivo_c).toBeLessThanOrEqual(anterior.temperatura.objetivo_c);
      // A su paso: medio punto de humedad, una décima de grado, ppm enteras.
      expect((c.humedad.objetivo_pct * 2) % 1).toBe(0);
      expect((c.humedad.maxima_pct! * 2) % 1).toBe(0);
      expect(Number((c.temperatura.objetivo_c * 10).toFixed(6)) % 1).toBe(0);
      expect(Number.isInteger(c.co2.maximo_ppm)).toBe(true);
      anterior = c;
    }
    expect(pasos[0].perfil.consignas.humedad).toEqual({ objetivo_pct: 88, banda_pct: 4.5, maxima_pct: 95.5 });
    expect(pasos[0].perfil.consignas.co2.maximo_ppm).toBe(1400);
    expect(pasos[0].perfil.consignas.temperatura).toEqual({ objetivo_c: 24.5, banda_c: 1.1, maxima_c: 29.4 });
  });

  it("lo que es sí o no y la renovación son del perfil nuevo desde el primer paso", () => {
    const origen = consignas(90, { temperatura: { objetivo_c: 24, banda_c: 1, regular: false }, renovacion: { periodo_s: 600, duracion_s: 30 } });
    const destino = consignas(60, { humedad: { objetivo_pct: 60, banda_pct: 5, maxima_pct: 70 }, co2: { maximo_ppm: 900, regular: false } });
    const c = consignasIntermedias(origen, destino, 1 / 4);
    expect(c.renovacion).toEqual(destino.renovacion);
    // La temperatura no regulaba: no hay de dónde partir, va la del perfil nuevo.
    expect(c.temperatura).toEqual(destino.temperatura);
    expect(c.co2).toEqual(destino.co2);
    // Un máximo que no había: el del perfil nuevo, pero no por debajo de donde aún nebuliza.
    expect(c.humedad).toEqual({ objetivo_pct: 82.5, banda_pct: 5, maxima_pct: 89.5 });
    expect(valido(c)).toMatchObject({ ok: true });
    // Y al revés: si el perfil nuevo no tiene máximo, se quita al empezar.
    expect(consignasIntermedias(destino, ALTA, 0.5).humedad.maxima_pct).toBeUndefined();
  });

  it("el brillo de cada luz sube o baja por pasos, sin quedarse por debajo de lo que regula la placa", () => {
    const destino = { azul: 100, roja: 0, calida: 60, fria: 3 > 5 ? 0 : 5, tramo: null };
    const origen = { azul: 20, roja: 40, calida: 60, fria: 0 };
    expect(lucesIntermedias(origen, destino, 0.25)).toEqual({ azul: 40, roja: 30, calida: 60, fria: 5, tramo: null });
    expect(lucesIntermedias(origen, destino, 0.95)).toMatchObject({ azul: 96, roja: 0 });
    expect(lucesIntermedias(origen, destino, 1)).toEqual(destino);
    expect(lucesIntermedias(null, destino, 0.5)).toEqual(destino);
    expect(lucesIntermedias(origen, null, 0.5)).toBeNull();
    const pasos = pasosDeAclimatacion(origenDe(ALTA, { luces: origen }), perfilDe(BAJA, { luces: destino }), { dias: 4, cada_h: 24 });
    expect(pasos.map((p) => p.perfil.luces!.azul)).toEqual([40, 60, 80, 100]);
  });

  it("el brillo de la luz común va por los mismos pasos, sin apagarla nunca", () => {
    expect(brilloComunIntermedio(20, 100, 0.25)).toBe(40);
    expect(brilloComunIntermedio(20, 100, 1)).toBe(100);
    // Desde apagada empieza en el mínimo que regula la placa.
    expect(brilloComunIntermedio(0, 40, 0.01)).toBe(5);
    expect(brilloComunIntermedio(null, 60, 0.5)).toBe(60);
    expect(brilloComunIntermedio(undefined, 60, 0.5)).toBe(60);
    expect(brilloComunIntermedio(20, null, 0.5)).toBeNull();
    const pasos = (mas: Partial<OrigenAclimatacion>, destino: Partial<Perfil>) =>
      pasosDeAclimatacion(origenDe(ALTA, mas), perfilDe(BAJA, destino), { dias: 4, cada_h: 24 }).map((p) => p.perfil.luz_brillo_pct);
    expect(pasos({ luz_brillo_pct: 20 }, { luz_brillo_pct: 100 })).toEqual([40, 60, 80, 100]);
    expect(pasos({ luz_brillo_pct: 90 }, { luz_brillo_pct: 10 })).toEqual([70, 50, 30, 10]);
    // Una aclimatación empezada antes de que los perfiles lo llevaran, y un perfil que no lo toca.
    expect(pasos({}, { luz_brillo_pct: 60 })).toEqual([60, 60, 60, 60]);
    expect(pasos({ luz_brillo_pct: 20 }, {})).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("de noche parte de las consignas de noche que tenía, o de las de día si no tenía", () => {
    const noche = { activa: true, dia_desde_min: 480, noche_desde_min: 1200, consignas: consignas(70) };
    const destino = perfilDe(BAJA, { noche });
    const [uno] = pasosDeAclimatacion(origenDe(ALTA, { noche: consignas(96) }), destino, { dias: 2, cada_h: 24 });
    expect(uno.perfil.noche!.consignas.humedad.objetivo_pct).toBe(83);
    expect(uno.perfil.noche).toMatchObject({ activa: true, dia_desde_min: 480 });
    const [sinNoche] = pasosDeAclimatacion(origenDe(ALTA), destino, { dias: 2, cada_h: 24 });
    expect(sinNoche.perfil.noche!.consignas.humedad.objetivo_pct).toBe(80);
  });

  it("el plan: de 0 a 21 días, con un paso al día o cada pocas horas", () => {
    expect(leerPlan(0)).toBeNull();
    expect(leerPlan("")).toBeNull();
    expect(leerPlan(undefined)).toBeNull();
    expect(leerPlan(7)).toEqual({ dias: 7, cada_h: 24 });
    expect(leerPlan("21", "6")).toEqual({ dias: 21, cada_h: 6 });
    expect(leerPlan(22)).toBeUndefined();
    expect(leerPlan(-1)).toBeUndefined();
    expect(leerPlan(1.5)).toBeUndefined();
    expect(leerPlan(3, 5)).toBeUndefined();
    const plan = { dias: 2, cada_h: 6 };
    expect(pasosDe(plan)).toBe(8);
    expect(pasoEn(plan, 1000, 1000)).toBe(1);
    expect(pasoEn(plan, 1000, 1000 + 6 * 3600 - 1)).toBe(1);
    expect(pasoEn(plan, 1000, 1000 + 6 * 3600)).toBe(2);
    expect(pasoEn(plan, 1000, 1000 + 30 * DIA)).toBe(8);
    expect(diaDelPaso(plan, 4)).toBe(1);
    expect(diaDelPaso(plan, 5)).toBe(2);
    expect(textoPaso(plan, 5)).toBe("día 2 de 2, paso 5 de 8");
    expect(textoPaso({ dias: 7, cada_h: 24 }, 3)).toBe("día 3 de 7");
  });
});

describe.each([
  ["con el horario en la web (firmware sin la capacidad ciclo)", true],
  ["con el horario en la placa", false],
])("planificador con aclimatación, %s", (_titulo, sinCiclo) => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
  let alta: Perfil;
  let baja: Perfil;
  let ahora: number;
  let planificador: Planificador;
  let peticiones: string[] = [];

  const cliente = () => clienteDe(estacion, {}, db);
  const ponerHora = () => sim.estacion.reloj.poner(horaDeLaWeb(ahora * 1000, ZONA), sim.estacion.uptime_s);
  const humedad = async () => {
    ponerHora();
    return (await cliente().consignas()).humedad.objetivo_pct;
  };
  const eventos = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo);
  const escrituras = () => peticiones.filter((p) => p.startsWith("PUT /api/consignas")).length;
  const fetchApuntado: typeof fetch = (entrada, opciones) => {
    peticiones.push(`${opciones?.method ?? "GET"} ${new URL(String(entrada)).pathname}`);
    return fetch(entrada, opciones);
  };
  const nuevoPlanificador = () => {
    const p = new Planificador({ db, ahora: () => ahora, zona: ZONA, fetch: fetchApuntado });
    const vuelta = p.vuelta.bind(p);
    p.vuelta = () => {
      ponerHora();
      return vuelta();
    };
    return p;
  };
  const revisar = () => {
    ponerHora();
    return revisarAclimataciones({ db, ahora, zona: ZONA, estacionId: estacion.id });
  };

  beforeEach(async () => {
    peticiones = [];
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, sinCiclo });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    ahora = madridInvierno(2026, 12, 1, 10);
    cultivoId = crearCultivo(estacion.id, { nombre: "Esquejes", inicio: ahora }, db).id;
    alta = guardarPerfil("Enraizado", ALTA, db).perfil;
    baja = guardarPerfil("Endurecimiento", BAJA, db).perfil;
    planificador = nuevoPlanificador();
    // La caja viene del perfil de enraizado, puesto de golpe por un cambio de fase.
    programar(cultivoId, { perfil: alta.id, cuando: ahora }, ahora, db);
    expect((await planificador.vuelta()).aplicadas).toHaveLength(1);
    expect(await humedad()).toBe(90);
    ahora += 3600;
  });

  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  /** Programa el perfil de endurecimiento para ahora, poco a poco, y da una vuelta. */
  async function empezar(dias = 6, cada_h = 24, perfil: Perfil = baja) {
    programar(cultivoId, { perfil: perfil.id, cuando: ahora, aclimatar: { dias, cada_h } }, ahora, db);
    expect((await planificador.vuelta()).aplicadas).toHaveLength(1);
    return ahora;
  }

  it("de 90 a 60 % en 6 días: pone el valor de cada día, con un evento por paso y sin repetir escrituras", async () => {
    const inicio = await empezar();
    expect(await humedad()).toBe(85);
    expect(eventos("fase_programada")[0].mensaje).toContain("poco a poco: en 6 días, un paso al día (día 1 de 6: HR 85 ± 5 %");
    expect(eventos("fase_programada")[0].datos).toMatchObject({ aclimatar_dias: 6, paso: 1, pasos: 6, nuevo: { "humedad.objetivo_pct": 85 } });
    expect(aclimatacionDe(estacion.id, db)).toMatchObject({ perfil: baja.id, origen_nombre: "Enraizado", paso: 1, dias: 6, estado: "activa" });
    const estado = estadoAclimatacion(estacion.id, ahora, ZONA, db)!;
    expect(estado).toMatchObject({ paso: 1, dia: 1, pasos: 6, aplicado: true, manual: false, fallo: null, siguiente_s: inicio + DIA, final_s: inicio + 5 * DIA });
    expect(estado.hoy.consignas.humedad.objetivo_pct).toBe(85);
    expect(estado.perfil.consignas.humedad.objetivo_pct).toBe(60);

    const vistos: number[] = [85];
    for (let dia = 2; dia <= 6; dia++) {
      // Un minuto antes del paso, nada.
      ahora = inicio + (dia - 1) * DIA - 60;
      const antes = escrituras();
      await planificador.vuelta();
      expect(escrituras()).toBe(antes);
      ahora = inicio + (dia - 1) * DIA;
      await planificador.vuelta();
      vistos.push(await humedad());
      // Más vueltas en el mismo día: ni escrituras ni eventos.
      const puestas = escrituras();
      ahora += 600;
      await planificador.vuelta();
      expect(escrituras()).toBe(puestas);
      expect(eventos("aclimatacion_paso")).toHaveLength(dia - 1);
    }
    expect(vistos).toEqual([85, 80, 75, 70, 65, 60]);
    expect(eventos("aclimatacion_paso")[0].mensaje).toContain("Aclimatación terminada");
    expect(eventos("aclimatacion_paso").at(-1)!.mensaje).toContain("día 2 de 6: HR 80 ± 5 %");
    expect(eventos("aclimatacion_paso").at(-1)!.datos).toMatchObject({ paso: 2, pasos: 6, nuevo: { "humedad.objetivo_pct": 80 } });
    // Terminada: ya no hay nada en curso y manda el perfil entero.
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(estadoAclimatacion(estacion.id, ahora, ZONA, db)).toBeNull();
    expect(aclimatacionesEntre(0, ahora + DIA, db)).toMatchObject([{ estado: "terminada", paso: 6 }]);
    expect(cicloDe(estacion.id, db)).toMatchObject({ perfil: baja.id });
    ahora += 3 * DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(60);
  });

  it("los eventos de un perfil por VPD dicen el VPD, y en una caja que no lo hace, la humedad que se le pone", async () => {
    const porVpd = consignas(60);
    porVpd.humedad = { ...porVpd.humedad, modo: "vpd", vpd_objetivo_kpa: 1 };
    const perfil = guardarPerfil("Endurecida por VPD", porVpd, db).perfil;
    const inicio = await empezar(6, 24, perfil);
    // Este bloque corre con las dos cajas: la del firmware anterior al ciclo tampoco regula por VPD.
    const texto = (hr: number) => (sim.estacion.conHumedadVpd ? `VPD 1 kPa (HR ${hr} % de reserva)` : `HR ${hr} ± 5 %`);
    expect(eventos("fase_programada")[0].mensaje).toContain(`día 1 de 6: ${texto(85)}`);
    ahora = inicio + DIA;
    await planificador.vuelta();
    expect(eventos("aclimatacion_paso")[0].mensaje).toContain(`día 2 de 6: ${texto(80)}`);
  });

  it("tras dos días con la web parada se pone directamente el paso de hoy", async () => {
    const inicio = await empezar();
    // La web se para y vuelve dos días y medio después: toca el paso 3.
    ahora = inicio + 2 * DIA + DIA / 2;
    planificador = nuevoPlanificador();
    const antes = escrituras();
    await planificador.vuelta();
    expect(await humedad()).toBe(75);
    expect(escrituras()).toBe(antes + 1);
    expect(eventos("aclimatacion_paso")).toHaveLength(1);
    expect(eventos("aclimatacion_paso")[0].mensaje).toContain("día 3 de 6 (un paso anterior no se llegó a poner): HR 75 ± 5 %");
    expect(aclimatacionDe(estacion.id, db)).toMatchObject({ paso: 3 });
    // Y parada hasta después del final: se pone el perfil entero y se termina.
    ahora = inicio + 30 * DIA;
    planificador = nuevoPlanificador();
    await planificador.vuelta();
    expect(await humedad()).toBe(60);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
  });

  it("un cambio a mano se respeta hasta el paso siguiente, y se avisa", async () => {
    const inicio = await empezar();
    await cliente().cambiarConsignas({ humedad: { objetivo_pct: 88 } });
    ahora += 60;
    await planificador.vuelta();
    expect(planificador.ultimasAclimataciones?.manuales).toEqual([estacion.id]);
    expect(await humedad()).toBe(88);
    expect(eventos("aclimatacion_manual")).toHaveLength(1);
    expect(eventos("aclimatacion_manual")[0].mensaje).toContain("Consignas cambiadas a mano");
    expect(eventos("aclimatacion_manual")[0].mensaje).toContain("el paso siguiente (mañana a las 11:00)");
    expect(estadoAclimatacion(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: true, paso: 1 });
    // El resto del día: ni se pisa ni se repite el aviso.
    ahora = inicio + DIA - 60;
    await planificador.vuelta();
    expect(await humedad()).toBe(88);
    expect(eventos("aclimatacion_manual")).toHaveLength(1);
    // El paso siguiente sí se pone.
    ahora = inicio + DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(80);
    expect(estadoAclimatacion(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: false, paso: 2, aplicado: true });

    // Otro cambio a mano, y esta vez se vuelve sin esperar.
    await cliente().cambiarConsignas({ humedad: { objetivo_pct: 70 } });
    ahora += 60;
    await planificador.vuelta();
    expect(await humedad()).toBe(70);
    expect(volverALaAclimatacion(estacion.id, ahora, db)).toBe(true);
    await revisar();
    expect(await humedad()).toBe(80);
  });

  it("se puede saltar al final desde la web", async () => {
    await empezar();
    ahora += 3600;
    expect(saltarAlFinal(estacion.id, ahora, db)).toBe(true);
    expect(estadoAclimatacion(estacion.id, ahora, ZONA, db)).toMatchObject({ saltando: true, paso: 6 });
    const r = await revisar();
    expect(r.terminados).toEqual([estacion.id]);
    expect(await humedad()).toBe(60);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(eventos("aclimatacion_paso")[0].mensaje).toContain("Aclimatación terminada (se salta al final desde la web)");
    expect(saltarAlFinal(estacion.id, ahora, db)).toBe(false);
  });

  it("se puede parar: la caja se queda con lo que tiene y nadie la lleva al final", async () => {
    const inicio = await empezar();
    ahora = inicio + DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(80);
    expect(pararAclimatacion(estacion.id, ahora, db)).toMatchObject({ perfil: baja.id });
    expect(eventos("aclimatacion_parada")[0].mensaje).toContain("parada desde la web en el día 2 de 6");
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(cicloDe(estacion.id, db)).toBeNull();
    const antes = escrituras();
    for (const d of [2, 3, 10]) {
      ahora = inicio + d * DIA;
      await planificador.vuelta();
    }
    expect(escrituras()).toBe(antes);
    expect(await humedad()).toBe(80);
    expect(pararAclimatacion(estacion.id, ahora, db)).toBeNull();
  });

  it("una fase sin aclimatación se aplica como hoy: entera y de golpe", async () => {
    programar(cultivoId, { perfil: baja.id, cuando: ahora }, ahora, db);
    expect((await planificador.vuelta()).aplicadas).toHaveLength(1);
    expect(await humedad()).toBe(60);
    expect(aclimatacionesEntre(0, ahora + DIA, db)).toEqual([]);
    expect(eventos("fase_programada")[0].mensaje).not.toContain("poco a poco");
    expect(eventos("fase_programada")[0].datos).not.toHaveProperty("aclimatar_dias");
    expect(listarProgramaciones(cultivoId, db).at(-1)).toMatchObject({ aclimatar_dias: 0, estado: "aplicada" });
    // Y «aclimatar en 1 día» con un paso al día es un solo paso: lo mismo.
    programar(cultivoId, { perfil: alta.id, cuando: ahora, aclimatar: { dias: 1, cada_h: 24 } }, ahora, db);
    await planificador.vuelta();
    expect(await humedad()).toBe(90);
    expect(aclimatacionesEntre(0, ahora + DIA, db)).toEqual([]);
  });

  it("un cambio de fase sin aclimatación a mitad de una la cierra", async () => {
    await empezar();
    ahora += DIA;
    programar(cultivoId, { perfil: alta.id, cuando: ahora }, ahora, db);
    await planificador.vuelta();
    expect(await humedad()).toBe(90);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    ahora += DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(90);
  });

  it("otra aclimatación a mitad de una parte del paso por el que iba", async () => {
    const inicio = await empezar();
    ahora = inicio + 2 * DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(75);
    // De vuelta al 90 %, en 3 días: de 75 a 90.
    programar(cultivoId, { perfil: alta.id, cuando: ahora, aclimatar: { dias: 3, cada_h: 24 } }, ahora, db);
    await planificador.vuelta();
    expect(await humedad()).toBe(80);
    expect(aclimatacionDe(estacion.id, db)).toMatchObject({ perfil: alta.id, origen_nombre: "Endurecimiento (a medio aclimatar)" });
  });

  it("con un paso cada 6 horas", async () => {
    const inicio = await empezar(1, 6);
    expect(await humedad()).toBe(82.5);
    ahora = inicio + 6 * 3600;
    await planificador.vuelta();
    expect(await humedad()).toBe(75);
    expect(eventos("aclimatacion_paso")[0].mensaje).toContain("día 1 de 1, paso 2 de 4");
    ahora = inicio + 18 * 3600;
    await planificador.vuelta();
    expect(await humedad()).toBe(60);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
  });

  it("en pausa de mantenimiento no se escribe; al volver pone el paso que toque", async () => {
    const inicio = await empezar();
    await cliente().pausar(1800);
    ahora = inicio + DIA;
    const antes = escrituras();
    await planificador.vuelta();
    expect(planificador.ultimasAclimataciones?.esperando).toEqual([estacion.id]);
    expect(escrituras()).toBe(antes);
    expect(eventos("aclimatacion_paso")).toHaveLength(0);
    await cliente().reanudar();
    ahora += 60;
    await planificador.vuelta();
    expect(await humedad()).toBe(80);
  });

  it("si el cultivo se cierra, la aclimatación se para y la caja se queda como está", async () => {
    const inicio = await empezar();
    cerrarCultivo(cultivoId, ahora + 60, db);
    ahora = inicio + DIA;
    await planificador.vuelta();
    expect(planificador.ultimasAclimataciones?.parados).toEqual([estacion.id]);
    expect(eventos("aclimatacion_parada")[0].mensaje).toContain("se ha cerrado");
    expect(await humedad()).toBe(85);
  });

  it("con variante de noche, cada paso tiene su día y su noche, y el ciclo no pisa nada", async () => {
    const conNoche = guardarPerfil("Endurecimiento con noche", BAJA, db, { activa: true, dia_desde: "8:00", noche_desde: "20:00", consignas: consignas(70) }).perfil;
    const inicio = await empezar(3, 24, conNoche);
    // Día 1 de 3: de día 90 → 60 da 80; de noche (parte de las de día, 90) → 70 da 83,5.
    expect(await humedad()).toBe(80);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toBeNull();
    ahora = madridInvierno(2026, 12, 1, 20, 0);
    await planificador.vuelta();
    expect(await humedad()).toBe(83.5);
    expect(planificador.ultimosCiclos?.aplicados).toEqual([]);
    expect(eventos("aclimatacion_paso")).toHaveLength(0);
    // Día 2, que empieza a las 11:00: de día, 70.
    ahora = inicio + DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(70);
    ahora = madridInvierno(2026, 12, 2, 20, 0);
    await planificador.vuelta();
    expect(await humedad()).toBe(76.5);
    // Día 3: el perfil entero, y desde ahí lo lleva el ciclo día y noche.
    ahora = inicio + 2 * DIA;
    await planificador.vuelta();
    expect(await humedad()).toBe(60);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ aplicado: true, manual: false });
    ahora = madridInvierno(2026, 12, 3, 20, 0);
    await planificador.vuelta();
    expect(await humedad()).toBe(70);
  });

  it("el calendario marca los días de la aclimatación y dice que el cambio va poco a poco", async () => {
    const inicio = await empezar();
    const ev = eventosCalendario(inicio - 2 * DIA, inicio + 10 * DIA, { zona: ZONA, ahora_s: inicio + DIA, db, filtro: { tipos: ["fase"] } });
    const marca = ev.find((e) => e.clase === "aclimatacion")!;
    expect(marca).toMatchObject({ titulo: "Aclimatación al perfil «Endurecimiento»: Esquejes", cultivo_id: cultivoId });
    expect(marca.detalle).toContain("de «Enraizado» al perfil «Endurecimiento», en 6 días, un paso al día. Hoy, día 2 de 6.");
    expect((marca.hasta_dia_s - marca.dia_s) / DIA).toBe(5);
    expect(ev.find((e) => e.clase === "cambio_fase" && e.titulo.includes("Endurecimiento"))!.detalle).toContain("poco a poco: en 6 días");
  });
});

describe("el brillo de las luces, con una caja de cuatro colores", () => {
  const CUATRO = [
    { id: "luz_azul", funcion: "luz" as const, pin: 13 },
    { id: "luz_roja", funcion: "luz" as const, pin: 16 },
    { id: "luz_calida", funcion: "luz" as const, pin: 17 },
    { id: "luz_fria", funcion: "luz" as const, pin: 18 },
  ];
  const HORAS = { encender_min: 360, apagar_min: 1320 };
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
  let ahora: number;
  let planificador: Planificador;
  const brillos = async () => {
    const f = await clienteDe(estacion, {}, db).funciones();
    return CUATRO.map((l) => (f.luces![l.id]!.apagada ? 0 : f.luces![l.id]!.brillo_pct));
  };

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, salidasExtra: CUATRO });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    ahora = madridInvierno(2026, 12, 1, 10);
    cultivoId = crearCultivo(estacion.id, { nombre: "In vitro", inicio: ahora }, db).id;
    planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA });
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  it("sube por pasos del brillo del perfil anterior al del nuevo, y el horario cambia al empezar", async () => {
    const tenue = guardarPerfil("In vitro", ALTA, db, undefined, { encender_min: 480, apagar_min: 1200 }, undefined, undefined, { azul: 20, roja: 20, calida: 40, fria: 0, tramo: null }).perfil;
    const fuerte = guardarPerfil("Aclimatada", BAJA, db, undefined, HORAS, undefined, undefined, { azul: 100, roja: 60, calida: 0, fria: 80, tramo: null }).perfil;
    programar(cultivoId, { perfil: tenue.id, cuando: ahora }, ahora, db);
    await planificador.vuelta();
    expect(await brillos()).toEqual([20, 20, 40, 0]);
    ahora += 3600;
    const inicio = ahora;
    programar(cultivoId, { perfil: fuerte.id, cuando: ahora, aclimatar: { dias: 4, cada_h: 24 } }, ahora, db);
    await planificador.vuelta();
    // Paso 1 de 4: un cuarto del camino. El horario, el del perfil nuevo desde ya.
    expect(await brillos()).toEqual([40, 30, 30, 20]);
    const f = await clienteDe(estacion, {}, db).funciones();
    expect(f.luces!.luz_azul).toMatchObject(HORAS);
    const vistos = [];
    for (let dia = 2; dia <= 4; dia++) {
      ahora = inicio + (dia - 1) * DIA;
      await planificador.vuelta();
      vistos.push(await brillos());
    }
    expect(vistos).toEqual([
      [60, 40, 20, 40],
      [80, 50, 10, 60],
      [100, 60, 0, 80],
    ]);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
  });

  it("sin perfil anterior, parte de lo que tiene la caja: sus consignas y el brillo de sus luces", async () => {
    await clienteDe(estacion, {}, db).cambiarFunciones({ luces: { luz_azul: { ...HORAS, brillo_pct: 10 }, luz_roja: { ...HORAS, apagada: true } } });
    const fuerte = guardarPerfil("Aclimatada", BAJA, db, undefined, HORAS, undefined, undefined, { azul: 100, roja: 60, calida: 100, fria: 100, tramo: null }).perfil;
    programar(cultivoId, { perfil: fuerte.id, cuando: ahora, aclimatar: { dias: 2, cada_h: 24 } }, ahora, db);
    await planificador.vuelta();
    // Las que iban con la luz común estaban al 100 %.
    expect(await brillos()).toEqual([55, 30, 100, 100]);
    // La humedad, de la de fábrica de la caja (90 %) a 60 %.
    expect((await clienteDe(estacion, {}, db).consignas()).humedad.objetivo_pct).toBe(75);
    expect(aclimatacionDe(estacion.id, db)).toMatchObject({ origen_nombre: "" });
  });
});

describe("el brillo de la luz común, con una caja de una sola luz sin tipo", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
  let ahora: number;
  let planificador: Planificador;
  const luz = () => sim.estacion.funciones.luz;

  async function montar(opciones: { sinLuzRegulable?: boolean } = {}) {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, salidasExtra: [{ id: "luz_1", funcion: "luz" as const, pin: 13 }], ...opciones });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    ahora = madridInvierno(2026, 12, 1, 10);
    cultivoId = crearCultivo(estacion.id, { nombre: "In vitro", inicio: ahora }, db).id;
    planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA });
  }
  afterEach(async () => {
    await sim.parar();
    db.close();
  });
  const conBrillo = (nombre: string, c: ConsignasPerfil, brillo: number) => guardarPerfil(nombre, c, db, undefined, undefined, undefined, undefined, undefined, brillo).perfil;

  it("sube por pasos del brillo del perfil anterior al del nuevo, sin tocar el horario", async () => {
    await montar();
    const horas = { encender_min: luz().encender_min, apagar_min: luz().apagar_min };
    programar(cultivoId, { perfil: conBrillo("In vitro", ALTA, 20).id, cuando: ahora }, ahora, db);
    await planificador.vuelta();
    expect(luz().brillo_pct).toBe(20);
    ahora += 3600;
    const inicio = ahora;
    programar(cultivoId, { perfil: conBrillo("Aclimatada", BAJA, 100).id, cuando: ahora, aclimatar: { dias: 4, cada_h: 24 } }, ahora, db);
    const vistos = [];
    for (let dia = 1; dia <= 4; dia++) {
      ahora = inicio + (dia - 1) * DIA;
      await planificador.vuelta();
      vistos.push(luz().brillo_pct);
    }
    expect(vistos).toEqual([40, 60, 80, 100]);
    expect(luz()).toMatchObject(horas);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(listarEventos(estacion.id, {}, db).eventos.find((e) => e.tipo === "funciones")!.mensaje).toBe(
      "Las luces del perfil «Aclimatada»: luz al 100 % de brillo (antes, luz al 80 % de brillo)",
    );
  });

  it("sin perfil anterior, parte del brillo que tiene la caja, y lo cambiado a mano se respeta hasta el paso siguiente", async () => {
    await montar();
    await clienteDe(estacion, {}, db).cambiarFunciones({ luz: { brillo_pct: 10 } });
    const inicio = ahora;
    programar(cultivoId, { perfil: conBrillo("Aclimatada", BAJA, 90).id, cuando: ahora, aclimatar: { dias: 2, cada_h: 24 } }, ahora, db);
    await planificador.vuelta();
    expect(luz().brillo_pct).toBe(50);
    await clienteDe(estacion, {}, db).cambiarFunciones({ luz: { brillo_pct: 30 } });
    ahora = inicio + 3600;
    await planificador.vuelta();
    expect(luz().brillo_pct).toBe(30);
    ahora = inicio + DIA;
    await planificador.vuelta();
    expect(luz().brillo_pct).toBe(90);
  });

  it("con un firmware que no regula la luz, la humedad se aclimata igual y a la luz no se le manda nada", async () => {
    await montar({ sinLuzRegulable: true });
    const antes = structuredClone(luz());
    programar(cultivoId, { perfil: conBrillo("Aclimatada", BAJA, 90).id, cuando: ahora, aclimatar: { dias: 2, cada_h: 24 } }, ahora, db);
    expect((await planificador.vuelta()).aplicadas).toHaveLength(1);
    expect(luz()).toEqual(antes);
    expect((await clienteDe(estacion, {}, db).consignas()).humedad.objetivo_pct).toBe(75);
  });
});

describe("aclimatar en una fase de receta", () => {
  let db: DatabaseSync;
  let alta: Perfil;
  let baja: Perfil;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    alta = guardarPerfil("Enraizado", ALTA, db).perfil;
    baja = guardarPerfil("Endurecimiento", BAJA, db).perfil;
  });
  afterEach(() => db.close());

  const datos = (aclimatar: object) => ({
    nombre: "Esquejes",
    fases: [
      { nombre: "Enraizado", perfil: alta.id, dias: 10 },
      { nombre: "Endurecimiento", perfil: baja.id, dias: null, ...aclimatar },
    ],
  });

  it("se guarda con la fase, llega al cambio de fase programado y viaja en el archivo", async () => {
    const receta = guardarReceta(datos({ aclimatar_dias: 7, aclimatar_cada_h: 6 }), null, db);
    expect(buscarReceta(receta.id, db)!.fases.map((f) => [f.aclimatar_dias, f.aclimatar_cada_h])).toEqual([
      [undefined, undefined],
      [7, 6],
    ]);
    const ahora = madridInvierno(2026, 12, 1, 10);
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
    const caja = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    await sim.parar();
    const { programaciones } = crearCultivoConReceta(caja.id, { nombre: "Lote", inicio: ahora }, receta.id, ZONA, ahora, db);
    expect(programaciones.map((p) => [p.fase, p.aclimatar_dias, p.aclimatar_cada_h])).toEqual([
      ["Enraizado", 0, 24],
      ["Endurecimiento", 7, 6],
    ]);
    const archivo = archivoDeReceta(buscarReceta(receta.id, db)!, db);
    expect(archivo.fases[1]).toMatchObject({ aclimatar_dias: 7, aclimatar_cada_h: 6 });
    expect(archivo.fases[0]).not.toHaveProperty("aclimatar_dias");
    const otra = abrirBaseDeDatos(":memory:");
    guardarPerfil("Enraizado", ALTA, otra);
    guardarPerfil("Endurecimiento", BAJA, otra);
    const importada = importarReceta(JSON.stringify(archivo), otra);
    expect(importada.receta.fases[1]).toMatchObject({ aclimatar_dias: 7, aclimatar_cada_h: 6 });
    otra.close();
  });

  it("uno al día no se escribe, 0 es sin ella, y lo que no vale se rechaza", () => {
    expect(guardarReceta(datos({ aclimatar_dias: 5 }), null, db).fases[1]).toMatchObject({ aclimatar_dias: 5 });
    expect(guardarReceta({ ...datos({ aclimatar_dias: 0 }), nombre: "Sin" }, null, db).fases[1]).not.toHaveProperty("aclimatar_dias");
    expect(() => guardarReceta({ ...datos({ aclimatar_dias: 22 }), nombre: "Larga" }, null, db)).toThrow(RecetaInvalida);
    expect(() => guardarReceta({ ...datos({ aclimatar_dias: 3, aclimatar_cada_h: 5 }), nombre: "Rara" }, null, db)).toThrow(/un paso cada/);
    expect(() => guardarReceta({ ...datos({ aclimatar_dias: 3, fuera: true }), nombre: "Fuera" }, null, db)).toThrow(/no hay nada que aclimatar/);
  });
});
