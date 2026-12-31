// Ciclo día y noche de consignas (src/lib/ciclo.ts): el tramo en vigor con la zona horaria
// (también los días de cambio de hora) y el planificador con una estación simulada de verdad:
// cambio de tramo, cambio de fase a media noche, reinicio de la web, cambio a mano, caja fuera
// de servicio, varios cultivos y traslado. Todo ello dos veces: con el horario en la web (un
// firmware sin la capacidad `ciclo`, `--sin-ciclo` del simulador) y con el horario en la placa.
// Después, lo que solo pasa con el horario en la placa. Y las estadísticas con dos tramos de
// consigna.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, sinLazos, sinRafagas } from "@/lib/api-estacion/consignas";
import { CICLO_DE_FABRICA, combinarFunciones, tramoDeLaPlaca } from "@/lib/api-estacion/funciones";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import {
  AVISO_CICLO_EN_PLACA,
  AVISO_LIMITE_CICLO,
  cicloDe,
  cicloEnPlaca,
  coinciden,
  estadoCiclo,
  textoTramo,
  tramoEn,
  volverAlCiclo,
} from "@/lib/ciclo";
import { cerrarCultivo, crearCultivo, hacerMandar, moverCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { estadisticasIntervalo } from "@/lib/estadisticas";
import { caminoEscalones } from "@/lib/grafica";
import { buscarEstacion, clienteDe, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import {
  PERFILES_DELICADAS,
  PERFILES_PREDEFINIDOS,
  buscarPerfil,
  guardarPerfil,
  leerHora,
  validarVarianteNoche,
  type Perfil,
} from "@/lib/perfiles";
import { Planificador, programar } from "@/lib/programaciones";
import { Recolector } from "@/lib/recolector";
import { zonaHoraria } from "@/lib/zona-horaria";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const HORA = 3600;
/** Instante de una hora de reloj de Madrid en invierno (UTC+1). */
const madridInvierno = (anio: number, mes: number, dia: number, h: number, min = 0) =>
  Date.UTC(anio, mes - 1, dia, h - 1, min) / 1000;

/** Le pone a la estación simulada la hora de pared de ese instante, como hace la web al sondear. */
const ponerHoraDeMadrid = (s: SimuladorEnMarcha, t_s: number) => s.estacion.reloj.poner(horaDeLaWeb(t_s * 1000, ZONA), s.estacion.uptime_s);

const DIA_C = { humedad: { objetivo_pct: 90, banda_pct: 4 }, co2: { maximo_ppm: 900 }, temperatura: { objetivo_c: 20, banda_c: 1.5 }, renovacion: { periodo_s: 900, duracion_s: 60 } };
const NOCHE_C = { humedad: { objetivo_pct: 92, banda_pct: 4 }, co2: { maximo_ppm: 1200 }, temperatura: { objetivo_c: 16, banda_c: 1.5 }, renovacion: { periodo_s: 1800, duracion_s: 60 } };

/** El grupo `ciclo` de fábrica de hoy: sin la ráfaga (0.29.0), que va en los ajustes de la caja, y sin tramos de más (0.52.0). */
const CICLO_0_29 = { ...CICLO_DE_FABRICA, noche: sinRafagas(CICLO_DE_FABRICA.noche), tramos: [] };

describe("tramoEn", () => {
  const horas = { dia_desde_min: 8 * 60, noche_desde_min: 20 * 60 };

  it("de día y de noche, con el inicio y el fin de cada tramo", () => {
    const t = madridInvierno(2026, 12, 1, 21, 30);
    expect(tramoEn(horas, t, ZONA)).toEqual({
      tramo: "noche",
      inicio: madridInvierno(2026, 12, 1, 20),
      fin: madridInvierno(2026, 12, 2, 8),
    });
    expect(tramoEn(horas, madridInvierno(2026, 12, 2, 3), ZONA)).toMatchObject({
      tramo: "noche",
      inicio: madridInvierno(2026, 12, 1, 20),
    });
    expect(tramoEn(horas, madridInvierno(2026, 12, 2, 8), ZONA)).toEqual({
      tramo: "dia",
      inicio: madridInvierno(2026, 12, 2, 8),
      fin: madridInvierno(2026, 12, 2, 20),
    });
    expect(textoTramo(tramoEn(horas, t, ZONA), ZONA)).toBe("Noche, hasta las 8:00");
  });

  it("con la noche que no cruza la medianoche (día de 20:00 a 6:30)", () => {
    const inverso = { dia_desde_min: 20 * 60, noche_desde_min: 6 * 60 + 30 };
    expect(tramoEn(inverso, madridInvierno(2026, 12, 1, 12), ZONA)).toMatchObject({
      tramo: "noche",
      inicio: madridInvierno(2026, 12, 1, 6, 30),
      fin: madridInvierno(2026, 12, 1, 20),
    });
  });

  it("el día que se adelanta la hora la noche dura una hora menos", () => {
    // 28 de marzo de 2027: a las 2:00 pasan a ser las 3:00 en Madrid.
    const n = { dia_desde_min: 7 * 60, noche_desde_min: 22 * 60 };
    const t = Date.UTC(2027, 2, 28, 3, 0) / 1000; // 5:00 de verano
    const r = tramoEn(n, t, ZONA);
    expect(r.tramo).toBe("noche");
    expect(r.inicio).toBe(Date.UTC(2027, 2, 27, 21, 0) / 1000); // 22:00 de invierno
    expect(r.fin).toBe(Date.UTC(2027, 2, 28, 5, 0) / 1000); // 7:00 de verano
    expect(r.fin - r.inicio).toBe(8 * HORA);
    expect(textoTramo(r, ZONA)).toBe("Noche, hasta las 7:00");
  });

  it("el día que se retrasa la hora la noche dura una hora más", () => {
    // 25 de octubre de 2026: a las 3:00 vuelven a ser las 2:00.
    const n = { dia_desde_min: 7 * 60, noche_desde_min: 22 * 60 };
    const r = tramoEn(n, Date.UTC(2026, 9, 25, 1, 30) / 1000, ZONA);
    expect(r.tramo).toBe("noche");
    expect(r.fin - r.inicio).toBe(10 * HORA);
  });

  it("una hora que no existe por el cambio de hora cae justo después del salto", () => {
    // El día empieza a las 2:30, que el 28 de marzo de 2027 no existe en Madrid.
    const n = { dia_desde_min: 2 * 60 + 30, noche_desde_min: 22 * 60 };
    const salto = Date.UTC(2027, 2, 28, 1, 0) / 1000; // 2:00 de invierno = 3:00 de verano
    const antes = tramoEn(n, salto - 60, ZONA);
    expect(antes.tramo).toBe("noche");
    expect(antes.fin).toBeGreaterThanOrEqual(salto);
    const despues = tramoEn(n, antes.fin, ZONA);
    expect(despues.tramo).toBe("dia");
    expect(despues.fin).toBe(Date.UTC(2027, 2, 28, 20, 0) / 1000); // 22:00 de verano
  });
});

describe("variante de noche del perfil", () => {
  it("valida horas y consignas, con el prefijo noche. en los errores", () => {
    expect(leerHora("8:00")).toBe(480);
    expect(leerHora("20:30")).toBe(1230);
    expect(leerHora("24:00")).toBeNull();
    const malo = validarVarianteNoche({ activa: true, dia_desde: "8:00", noche_desde: "8:00", consignas: { ...NOCHE_C, temperatura: { objetivo_c: 50, banda_c: 1 } } });
    expect(malo.ok).toBe(false);
    if (!malo.ok) {
      expect(malo.detalles.map((d) => d.campo)).toEqual(expect.arrayContaining(["noche.noche_desde", "noche.temperatura.objetivo_c"]));
    }
  });

  it("se guarda con el perfil propio, y un perfil sin variante sigue sin ella", () => {
    const db = abrirBaseDeDatos(":memory:");
    const { perfil } = guardarPerfil("Con noche", DIA_C, db, { activa: true, dia_desde: "08:00", noche_desde: "20:00", consignas: NOCHE_C });
    expect(perfil.noche).toEqual({ activa: true, dia_desde_min: 480, noche_desde_min: 1200, consignas: NOCHE_C });
    expect(buscarPerfil(perfil.id, db)?.noche?.consignas.temperatura.objetivo_c).toBe(16);
    // Sin decir nada de la noche, la deja como estaba; con null, la quita.
    expect(guardarPerfil("Con noche", DIA_C, db).perfil.noche?.activa).toBe(true);
    expect(guardarPerfil("Con noche", DIA_C, db, null).perfil.noche).toBeNull();
    // Desactivada y con valores que no valen: no impide guardar el perfil.
    expect(guardarPerfil("Sin noche", DIA_C, db, { activa: false, dia_desde: "", noche_desde: "", consignas: {} }).perfil.noche).toBeNull();
    // Activada y con valores que no valen: no se guarda.
    expect(() => guardarPerfil("Mala", DIA_C, db, { activa: true, dia_desde: "", noche_desde: "20:00", consignas: NOCHE_C })).toThrow(/fuera de rango/);
    db.close();
  });

  it("los predefinidos traen una noche prudente desactivada, salvo los que no la quieren", () => {
    // A oscuras, germinando, enraizando o endureciendo, el mismo clima todo el día.
    const sinNoche = ["incubacion", "brotes-oscuridad", "germinacion-templada", "germinacion-calida", "esquejes-enraizado", "esquejes-endurecer", "esquejes-sin-cupula", "plantel-endurecer"];
    // Las de clima delicado traen la noche de su fuente, ya activa, o ninguna (tests/especies-delicadas.test.ts).
    const delicados = new Set(PERFILES_DELICADAS.map((p) => p.id));
    for (const p of PERFILES_PREDEFINIDOS.filter((x) => !delicados.has(x.id))) {
      if (sinNoche.includes(p.id.replace("predefinido:", ""))) {
        expect(p.noche, p.id).toBeNull();
        continue;
      }
      expect(p.noche).not.toBeNull();
      expect(p.noche!.activa).toBe(false);
      expect(p.noche!.consignas.temperatura.objetivo_c).toBeLessThan(p.consignas.temperatura.objetivo_c);
      expect(p.noche!.consignas.temperatura.objetivo_c).toBeGreaterThanOrEqual(10);
      expect(validarVarianteNoche({ ...p.noche!, dia_desde: p.noche!.dia_desde_min, noche_desde: p.noche!.noche_desde_min }).ok).toBe(true);
    }
  });

  it("coinciden compara solo lo que lleva un perfil", () => {
    const actuales = { ...structuredClone(DIA_C), tiempos_maximos: { atomizadores_s: 60, ventilador_s: 600, calentador_s: 600, pausa_s: 60 } };
    expect(coinciden(actuales as never, DIA_C)).toBe(true);
    expect(coinciden(actuales as never, NOCHE_C)).toBe(false);
  });
});

describe.each([
  ["con el horario en la web (firmware sin la capacidad ciclo)", true],
  ["con el horario en la placa", false],
])("planificador con ciclo día y noche, %s", (_titulo, sinCiclo) => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
  let perfil: Perfil;
  let ahora: number;
  let planificador: Planificador;

  // El cliente de la web: lee y cambia las consignas con las que regula la caja.
  const cliente = () => clienteDe(estacion, {}, db);
  /** La placa lleva la hora de la prueba (se la pone la web en cada sondeo). */
  const ponerHora = (s: SimuladorEnMarcha = sim) => ponerHoraDeMadrid(s, ahora);
  const temperatura = async () => {
    ponerHora();
    return (await cliente().consignas()).temperatura.objetivo_c;
  };
  const eventos = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo);
  /** Las peticiones que la web le hace a las estaciones: «PUT /api/consignas». */
  let peticiones: string[] = [];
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

  beforeEach(async () => {
    peticiones = [];
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, sinCiclo });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    ahora = madridInvierno(2026, 12, 1, 10);
    cultivoId = crearCultivo(estacion.id, { nombre: "Gírgola 1", inicio: ahora }, db).id;
    perfil = guardarPerfil("Gírgola con noche", DIA_C, db, {
      activa: true,
      dia_desde: "8:00",
      noche_desde: "20:00",
      consignas: NOCHE_C,
    }).perfil;
    planificador = nuevoPlanificador();
  });

  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  /** Programa el perfil para ahora y da una vuelta. */
  async function aplicarFase(p: Perfil = perfil, id = cultivoId) {
    programar(id, { perfil: p.id, cuando: ahora }, ahora, db);
    const r = await planificador.vuelta();
    expect(r.aplicadas).toHaveLength(1);
  }

  it("cambia de tramo a su hora, con un evento por cambio y sin repetir escrituras", async () => {
    await aplicarFase();
    expect(await temperatura()).toBe(20);
    expect(cicloDe(estacion.id, db)).toMatchObject({ tramo: "dia", tramo_inicio: madridInvierno(2026, 12, 1, 8) });
    expect(eventos("fase_programada")[0].datos).toMatchObject({ tramo: "dia" });

    ahora = madridInvierno(2026, 12, 1, 19, 59);
    await planificador.vuelta();
    expect(await temperatura()).toBe(20);

    ahora = madridInvierno(2026, 12, 1, 20, 0);
    await planificador.vuelta();
    // Con el horario en la web se escriben las consignas de la noche; con el horario en la
    // placa ya ha cambiado ella y la web solo lo apunta.
    expect(planificador.ultimosCiclos?.aplicados).toEqual(sinCiclo ? [estacion.id] : []);
    expect(planificador.ultimosCiclos?.confirmados).toEqual(sinCiclo ? [] : [estacion.id]);
    const c = await cliente().consignas();
    expect(c.temperatura.objetivo_c).toBe(16);
    expect(c.co2.maximo_ppm).toBe(1200);
    expect(c.renovacion.periodo_s).toBe(1800);
    expect(eventos("ciclo_tramo")).toHaveLength(1);
    expect(eventos("ciclo_tramo")[0].mensaje).toContain("empieza la noche");
    expect(eventos("ciclo_tramo")[0].datos).toMatchObject({ tramo: "noche", nuevo: { "temperatura.objetivo_c": 16 } });

    // Más vueltas en la misma noche: ni escrituras ni eventos.
    for (let i = 1; i <= 3; i++) {
      ahora += 60;
      await planificador.vuelta();
      expect(planificador.ultimosCiclos?.aplicados).toEqual([]);
    }
    expect(eventos("ciclo_tramo")).toHaveLength(1);

    ahora = madridInvierno(2026, 12, 2, 8);
    await planificador.vuelta();
    expect(await temperatura()).toBe(20);
    expect(eventos("ciclo_tramo")).toHaveLength(2);

    const estado = estadoCiclo(estacion.id, ahora, ZONA, db)!;
    expect(estado).toMatchObject({ aplicado: true, manual: false, fallo: null, cultivo_id: cultivoId });
    expect(textoTramo(estado.tramo, ZONA)).toBe("Día, hasta las 20:00");
    expect(AVISO_LIMITE_CICLO).toMatch(/web está parada/);
  });

  it("un cambio de fase a media noche aplica la variante de noche del perfil nuevo", async () => {
    ahora = madridInvierno(2026, 12, 2, 0, 30);
    await aplicarFase();
    expect(await temperatura()).toBe(16);
    expect(cicloDe(estacion.id, db)).toMatchObject({ tramo: "noche", tramo_inicio: madridInvierno(2026, 12, 1, 20) });
    expect(eventos("fase_programada")[0].mensaje).toContain("con las consignas de noche");
    // La misma vuelta del ciclo no vuelve a escribir ni anota un cambio de tramo.
    expect(planificador.ultimosCiclos?.aplicados).toEqual([]);
    expect(eventos("ciclo_tramo")).toHaveLength(0);
  });

  it("tras reiniciar la web a mitad de la noche no repite nada; si estuvo parada al cambiar, lo pone", async () => {
    await aplicarFase();
    ahora = madridInvierno(2026, 12, 1, 20, 1);
    await planificador.vuelta();
    expect(await temperatura()).toBe(16);

    // Web reiniciada a las 2:00: un planificador nuevo con la misma base.
    ahora = madridInvierno(2026, 12, 2, 2);
    planificador = nuevoPlanificador();
    await planificador.vuelta();
    expect(planificador.ultimosCiclos).toMatchObject({ aplicados: [], confirmados: [], manuales: [] });
    expect(eventos("ciclo_tramo")).toHaveLength(1);

    // La web estuvo parada de 2:00 a 9:30: al volver pone el día, una vez.
    ahora = madridInvierno(2026, 12, 2, 9, 30);
    planificador = nuevoPlanificador();
    await planificador.vuelta();
    expect(await temperatura()).toBe(20);
    expect(eventos("ciclo_tramo")).toHaveLength(2);
  });

  it("un cambio a mano no se pisa hasta el siguiente tramo, y se puede volver ya", async () => {
    await aplicarFase();
    await cliente().cambiarConsignas({ temperatura: { objetivo_c: 22 } });
    ahora += 60;
    await planificador.vuelta();
    expect(planificador.ultimosCiclos?.manuales).toEqual([estacion.id]);
    expect(await temperatura()).toBe(22);
    expect(eventos("ciclo_manual")).toHaveLength(1);
    expect(eventos("ciclo_manual")[0].mensaje).toContain("hasta las 20:00");
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: true });

    // Más vueltas: ni se pisa ni se repite el evento.
    ahora += 600;
    await planificador.vuelta();
    expect(await temperatura()).toBe(22);
    expect(eventos("ciclo_manual")).toHaveLength(1);

    // Volver ya: pone el día otra vez, sin anotar un cambio de tramo (sigue siendo de día).
    expect(volverAlCiclo(estacion.id, ahora, db)).toBe(true);
    await planificador.vuelta();
    expect(await temperatura()).toBe(20);
    expect(eventos("ciclo_tramo")).toHaveLength(0);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: false, aplicado: true });

    // Otro cambio a mano, que dura hasta la noche: a las 20:00 el ciclo vuelve.
    await cliente().cambiarConsignas({ temperatura: { objetivo_c: 23 } });
    ahora += 60;
    await planificador.vuelta();
    ahora = madridInvierno(2026, 12, 1, 20);
    await planificador.vuelta();
    expect(await temperatura()).toBe(16);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: false, aplicado: true });
  });

  it("con la caja fuera de servicio no escribe; al reactivarla pone lo que toque", async () => {
    await aplicarFase();
    sim.estacion.cambiarServicio(true);
    ahora = madridInvierno(2026, 12, 1, 20, 5);
    await planificador.vuelta();
    expect(planificador.ultimosCiclos?.esperando).toEqual([estacion.id]);
    // La web no ha escrito nada; con el horario en la placa, la placa ya está en su noche.
    expect(await temperatura()).toBe(sinCiclo ? 20 : 16);
    expect(peticiones.filter((p) => p.startsWith("PUT"))).toHaveLength(sinCiclo ? 1 : 2);
    sim.estacion.cambiarServicio(false);
    ahora += 60;
    await planificador.vuelta();
    expect(await temperatura()).toBe(16);
  });

  it("con la caja sin responder, reintenta en cada vuelta sin llenar el registro", async () => {
    await aplicarFase();
    const puerto = sim.puerto;
    await sim.parar();
    ahora = madridInvierno(2026, 12, 1, 20, 1);
    await planificador.vuelta();
    await planificador.vuelta();
    expect(planificador.ultimosCiclos?.esperando).toEqual([estacion.id]);
    expect(eventos("ciclo_tramo")).toHaveLength(0);
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto, sinCiclo });
    // La placa reiniciada guarda sus consignas: aquí, las de fábrica del simulador nuevo.
    ahora += 60;
    await planificador.vuelta();
    expect(await temperatura()).toBe(16);
    expect(eventos("ciclo_tramo")).toHaveLength(1);
  });

  it("un perfil sin variante activada se comporta como siempre", async () => {
    const shiitake = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!;
    await aplicarFase(shiitake);
    expect(cicloDe(estacion.id, db)).toMatchObject({ perfil: shiitake.id, tramo: null });
    ahora = madridInvierno(2026, 12, 1, 22);
    await planificador.vuelta();
    expect(await temperatura()).toBe(shiitake.consignas.temperatura.objetivo_c);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toBeNull();
  });

  it("con varios cultivos solo cuenta el que manda: si deja de mandar, el ciclo se para", async () => {
    await aplicarFase();
    const otro = crearCultivo(estacion.id, { nombre: "Segundo", inicio: ahora }, db);
    // La fase del que no manda se anota sin tocar ni el ciclo ni las consignas.
    await aplicarFase(PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!, otro.id);
    expect(cicloDe(estacion.id, db)).toMatchObject({ cultivo_id: cultivoId, perfil: perfil.id });
    expect(await temperatura()).toBe(20);

    hacerMandar(otro.id, db);
    ahora += 60;
    await planificador.vuelta();
    expect(planificador.ultimosCiclos?.parados).toEqual([estacion.id]);
    expect(cicloDe(estacion.id, db)).toBeNull();
    expect(eventos("ciclo_parado")).toHaveLength(1);
    expect(eventos("ciclo_parado")[0].mensaje).toContain("ya no manda");
    // Con el horario en la placa, la web le ha apagado el ciclo: no cambia sola a la noche.
    if (!sinCiclo) expect(sim.estacion.funciones.ciclo?.activo).toBe(false);
    ahora = madridInvierno(2026, 12, 1, 21);
    await planificador.vuelta();
    expect(await temperatura()).toBe(20);
    expect(eventos("ciclo_parado")).toHaveLength(1);
  });

  it("al trasladar el cultivo, el ciclo de la caja de origen se para y la de destino no lo hereda", async () => {
    await aplicarFase();
    const sim2 = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, puerto: 0, sinCiclo });
    try {
      const destino = guardarEstacion(sim2.estacion.info(), `127.0.0.1:${sim2.puerto}`, "manual", db).estacion;
      moverCultivo(cultivoId, destino.id, ahora, db, ahora);
      // La vuelta siguiente (un minuto después) para el ciclo de la caja de origen.
      ahora += 60;
      await planificador.vuelta();
      expect(cicloDe(estacion.id, db)).toBeNull();
      expect(cicloDe(destino.id, db)).toBeNull();
      expect(eventos("ciclo_parado")[0].mensaje).toContain("trasladado");
      ahora = madridInvierno(2026, 12, 1, 20, 1);
      ponerHora(sim2);
      await planificador.vuelta();
      expect(await temperatura()).toBe(20);
      const enDestino = await new ClienteEstacion(destino.direccion, { versionApi: 1 }).consignas();
      expect(enDestino.temperatura.objetivo_c).not.toBe(16);
      // El siguiente cambio de fase, ya en la caja de destino, arranca allí su ciclo.
      await aplicarFase();
      expect(cicloDe(destino.id, db)).toMatchObject({ tramo: "noche" });
    } finally {
      await sim2.parar();
    }
  });

  it("al cerrar el cultivo el ciclo se para", async () => {
    await aplicarFase();
    cerrarCultivo(cultivoId, ahora + 60, db);
    ahora += 120;
    await planificador.vuelta();
    expect(cicloDe(estacion.id, db)).toBeNull();
    expect(eventos("ciclo_parado")[0].mensaje).toContain("cerrado");
  });

  it("si se activa la noche de un perfil ya aplicado, el ciclo empieza en la vuelta siguiente", async () => {
    const sinNoche = guardarPerfil("Luego con noche", DIA_C, db, { activa: false, dia_desde: "8:00", noche_desde: "20:00", consignas: NOCHE_C }).perfil;
    ahora = madridInvierno(2026, 12, 1, 21);
    await aplicarFase(sinNoche);
    expect(await temperatura()).toBe(20);
    guardarPerfil("Luego con noche", DIA_C, db, { activa: true, dia_desde: "8:00", noche_desde: "20:00", consignas: NOCHE_C });
    ahora += 60;
    await planificador.vuelta();
    expect(await temperatura()).toBe(16);
    expect(eventos("ciclo_tramo")).toHaveLength(1);
  });
});

describe("ciclo día y noche con el horario en la placa", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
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
  /** Una vuelta del planificador a esa hora, con la placa en hora. */
  async function vuelta(t: number = ahora) {
    ahora = t;
    ponerHoraDeMadrid(sim, ahora);
    return planificador.vuelta();
  }
  /** La hora avanza en la placa sin que la web dé ninguna vuelta: la web está parada. */
  function soloLaPlaca(t: number) {
    ahora = t;
    ponerHoraDeMadrid(sim, ahora);
  }
  async function aplicarFase(p: Perfil = perfil, id = cultivoId) {
    programar(id, { perfil: p.id, cuando: ahora }, ahora, db);
    expect((await vuelta()).aplicadas).toHaveLength(1);
  }

  beforeEach(async () => {
    peticiones = [];
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    ahora = madridInvierno(2026, 12, 1, 10);
    cultivoId = crearCultivo(estacion.id, { nombre: "Gírgola 1", inicio: ahora }, db).id;
    perfil = guardarPerfil("Gírgola con noche", DIA_C, db, { activa: true, dia_desde: "8:00", noche_desde: "20:00", consignas: NOCHE_C }).perfil;
    planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA, fetch: fetchApuntado });
  });

  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  it("la estación anuncia la capacidad y el cambio de fase le deja las consignas de día y el ciclo del perfil", async () => {
    expect(cicloEnPlaca(estacion)).toBe(true);
    expect(sim.estacion.funciones.ciclo).toEqual(CICLO_0_29);
    await aplicarFase();
    expect(sim.estacion.consignas).toMatchObject(DIA_C);
    expect(sim.estacion.funciones.ciclo).toMatchObject({ activo: true, dia_desde_min: 480, noche_desde_min: 1200, noche: NOCHE_C });
    // Lo que no es de un perfil (los tiempos máximos) es lo mismo de día y de noche; la ráfaga va en los ajustes.
    expect(sim.estacion.funciones.ciclo!.noche.tiempos_maximos).toEqual(sim.estacion.consignas.tiempos_maximos);
    expect(sim.estacion.funciones.ciclo!.noche.humedad).not.toHaveProperty("rafaga_s");
    expect(escrituras()).toEqual(["PUT /api/consignas", "PUT /api/funciones"]);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ aplicado: true, en_placa: true });
    expect(AVISO_CICLO_EN_PLACA).toMatch(/aunque la web esté parada/);
  });

  it("con la web parada, la caja cambia de consignas a la hora del tramo", async () => {
    await aplicarFase();
    peticiones = [];
    // Nadie da vueltas: solo corre el reloj de la placa.
    soloLaPlaca(madridInvierno(2026, 12, 1, 19, 59));
    expect(sim.estacion.estado().ciclo).toEqual({ activo: true, tramo: "dia", sin_hora: false, extra: null });
    expect(sim.estacion.consignasEnVigor().temperatura.objetivo_c).toBe(20);
    soloLaPlaca(madridInvierno(2026, 12, 1, 20));
    expect(sim.estacion.estado().ciclo).toEqual({ activo: true, tramo: "noche", sin_hora: false, extra: null });
    expect(sim.estacion.consignasEnVigor()).toMatchObject(NOCHE_C);
    // El lazo regula con ellas: a 18 °C, por debajo de la banda de día y dentro de la de noche,
    // el calentador no enciende.
    sim.estacion.temperatura_c = 18;
    sim.estacion.paso(5);
    expect(sim.estacion.estado().actuadores.calentador.encendido).toBe(false);
    soloLaPlaca(madridInvierno(2026, 12, 2, 8));
    expect(sim.estacion.estado().ciclo?.tramo).toBe("dia");
    expect(sim.estacion.consignasEnVigor()).toMatchObject(DIA_C);
    sim.estacion.temperatura_c = 18;
    sim.estacion.paso(5);
    expect(sim.estacion.estado().actuadores.calentador.encendido).toBe(true);
    // La web no ha hecho nada en todo ese tiempo, y lo que lee su cliente es lo que está en vigor.
    expect(peticiones).toEqual([]);
    soloLaPlaca(madridInvierno(2026, 12, 2, 21));
    expect((await cliente().consignas()).temperatura.objetivo_c).toBe(16);
    expect((await cliente().consignasDeDia()).temperatura.objetivo_c).toBe(20);
  });

  it("sin hora de pared la placa regula con las consignas de día y lo dice", async () => {
    await aplicarFase();
    soloLaPlaca(madridInvierno(2026, 12, 1, 23));
    expect(sim.estacion.estado().ciclo?.tramo).toBe("noche");
    // Un corte de luz: la placa arranca sin hora hasta que la web se la vuelva a poner.
    sim.estacion.reloj.olvidar();
    expect(sim.estacion.estado().ciclo).toEqual({ activo: true, tramo: "dia", sin_hora: true, extra: null });
    expect(sim.estacion.consignasEnVigor()).toMatchObject(DIA_C);
    expect((await cliente().consignas()).temperatura.objetivo_c).toBe(20);
    sim.estacion.temperatura_c = 18;
    sim.estacion.paso(5);
    expect(sim.estacion.estado().actuadores.calentador.encendido).toBe(true);
    ponerHoraDeMadrid(sim, ahora);
    expect(sim.estacion.estado().ciclo).toEqual({ activo: true, tramo: "noche", sin_hora: false, extra: null });
  });

  it("en los cambios de tramo la web no escribe nada: solo comprueba y apunta", async () => {
    await aplicarFase();
    peticiones = [];
    for (const t of [madridInvierno(2026, 12, 1, 20), madridInvierno(2026, 12, 1, 20, 1), madridInvierno(2026, 12, 2, 8), madridInvierno(2026, 12, 2, 20)]) {
      await vuelta(t);
    }
    expect(escrituras()).toEqual([]);
    expect(eventos("ciclo_tramo").map((e) => e.mensaje)).toEqual([
      expect.stringContaining("empieza la noche"),
      expect.stringContaining("empieza el día"),
      expect.stringContaining("empieza la noche"),
    ]);
    expect(eventos("ciclo_tramo")[0].mensaje).toContain("lo ha cambiado la placa");
    expect(cicloDe(estacion.id, db)).toMatchObject({ tramo: "noche", tramo_inicio: madridInvierno(2026, 12, 2, 20) });
  });

  it("un cambio a mano de noche va a las consignas de noche, no se pisa hasta el día y entonces vuelve el perfil", async () => {
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 22));
    const nuevas = await cliente().cambiarConsignas({ temperatura: { objetivo_c: 14 } });
    expect(nuevas.temperatura.objetivo_c).toBe(14);
    // En vigor ya, y las de día sin tocar.
    expect(sim.estacion.consignasEnVigor().temperatura.objetivo_c).toBe(14);
    expect(sim.estacion.consignas.temperatura.objetivo_c).toBe(20);
    await vuelta(ahora + 60);
    expect(planificador.ultimosCiclos?.manuales).toEqual([estacion.id]);
    expect(eventos("ciclo_manual")[0].mensaje).toContain("hasta las 8:00");
    await vuelta(ahora + 600);
    expect(sim.estacion.funciones.ciclo!.noche.temperatura.objetivo_c).toBe(14);
    expect(eventos("ciclo_manual")).toHaveLength(1);
    // Con el día vuelve el perfil entero, también su noche.
    await vuelta(madridInvierno(2026, 12, 2, 8));
    expect(sim.estacion.funciones.ciclo!.noche).toMatchObject(NOCHE_C);
    expect(sim.estacion.consignas).toMatchObject(DIA_C);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: false, aplicado: true });
  });

  it("«Volver al ciclo ya» deshace el cambio a mano del tramo en vigor", async () => {
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 22));
    await cliente().cambiarConsignas({ co2: { maximo_ppm: 2000 } });
    await vuelta(ahora + 60);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: true });
    expect(volverAlCiclo(estacion.id, ahora, db)).toBe(true);
    await vuelta();
    expect(sim.estacion.consignasEnVigor().co2.maximo_ppm).toBe(1200);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ manual: false, aplicado: true });
    expect(eventos("ciclo_tramo")).toHaveLength(1);
  });

  it("los tiempos máximos y, con un firmware anterior al 0.29.0, las ráfagas cambiados a mano valen para los dos tramos y no se pierden", async () => {
    const puerto = sim.puerto;
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto, conRafagasCaja: false });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${puerto}`, "manual", db).estacion;
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 22));
    const nuevas = await cliente().cambiarConsignas({ tiempos_maximos: { calentador_s: 300 }, humedad: { reposo_s: 30, banda_pct: 3 } });
    expect(nuevas).toMatchObject({ tiempos_maximos: { calentador_s: 300 }, humedad: { reposo_s: 30, banda_pct: 3 } });
    // Lo de la caja, en los dos; la banda de humedad, solo en la noche.
    expect(sim.estacion.consignas).toMatchObject({ tiempos_maximos: { calentador_s: 300 }, humedad: { reposo_s: 30, banda_pct: 4 } });
    // Al día siguiente el perfil recupera su banda y lo de la caja sigue.
    await vuelta(ahora + 60);
    await vuelta(madridInvierno(2026, 12, 2, 8));
    await vuelta(madridInvierno(2026, 12, 2, 20));
    expect(sim.estacion.consignas.tiempos_maximos.calentador_s).toBe(300);
    expect(sim.estacion.funciones.ciclo!.noche).toMatchObject({ tiempos_maximos: { calentador_s: 300 }, humedad: { reposo_s: 30, banda_pct: 4 } });
    // De día, igual: va a las de día y, lo de la caja, también a las de noche.
    await vuelta(madridInvierno(2026, 12, 3, 10));
    await cliente().cambiarConsignas({ tiempos_maximos: { pausa_s: 120 } });
    expect(sim.estacion.consignas.tiempos_maximos.pausa_s).toBe(120);
    expect(sim.estacion.funciones.ciclo!.noche.tiempos_maximos.pausa_s).toBe(120);
  });

  it("un cambio a mano que el otro tramo no admite no cambia nada", async () => {
    // De noche la renovación dura 300 s; de día, 60 s.
    perfil = guardarPerfil("Gírgola con noche", DIA_C, db, {
      activa: true,
      dia_desde: "8:00",
      noche_desde: "20:00",
      consignas: { ...NOCHE_C, renovacion: { periodo_s: 1800, duracion_s: 300 } },
    }).perfil;
    await aplicarFase();
    const antes = structuredClone({ dia: sim.estacion.consignas, ciclo: sim.estacion.funciones.ciclo });
    // De día, bajar el máximo del ventilador a 120 s vale para el día pero no para la noche.
    await expect(cliente().cambiarConsignas({ tiempos_maximos: { ventilador_s: 120 } })).rejects.toMatchObject({
      codigo: "consigna_invalida",
      message: expect.stringContaining("noche"),
      detalles: [expect.objectContaining({ campo: "renovacion.duracion_s" })],
    });
    expect({ dia: sim.estacion.consignas, ciclo: sim.estacion.funciones.ciclo }).toEqual(antes);
    // De noche, lo que la propia noche no admite sale como un rechazo de consignas normal.
    soloLaPlaca(madridInvierno(2026, 12, 1, 22));
    await expect(cliente().cambiarConsignas({ temperatura: { objetivo_c: 40 } })).rejects.toMatchObject({
      codigo: "consigna_invalida",
      detalles: [expect.objectContaining({ campo: "temperatura.objetivo_c" })],
    });
    expect({ dia: sim.estacion.consignas, ciclo: sim.estacion.funciones.ciclo }).toEqual(antes);
  });

  it("un cambio de fase a un perfil sin noche apaga el ciclo de la placa, también a media noche", async () => {
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 23));
    expect(sim.estacion.consignasEnVigor()).toMatchObject(NOCHE_C);
    const shiitake = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!;
    await aplicarFase(shiitake);
    expect(sim.estacion.funciones.ciclo?.activo).toBe(false);
    expect(sim.estacion.consignasEnVigor()).toMatchObject(shiitake.consignas);
    expect(sim.estacion.estado().ciclo).toEqual({ activo: false, tramo: "dia", sin_hora: false, extra: null });
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toBeNull();
    // Y sigue así: nada lo vuelve a encender.
    await vuelta(madridInvierno(2026, 12, 2, 23));
    expect(sim.estacion.funciones.ciclo?.activo).toBe(false);
    expect(sim.estacion.consignasEnVigor()).toMatchObject(shiitake.consignas);
  });

  it("un cambio de fase a otro perfil con noche deja en la placa el ciclo nuevo", async () => {
    await aplicarFase();
    const otro = guardarPerfil("Otra noche", { ...DIA_C, co2: { maximo_ppm: 1000 } }, db, {
      activa: true,
      dia_desde: "7:00",
      noche_desde: "22:30",
      consignas: { ...NOCHE_C, temperatura: { objetivo_c: 15, banda_c: 1.5 } },
    }).perfil;
    ahora = madridInvierno(2026, 12, 1, 23);
    await aplicarFase(otro);
    expect(sim.estacion.consignas.co2.maximo_ppm).toBe(1000);
    expect(sim.estacion.funciones.ciclo).toMatchObject({ activo: true, dia_desde_min: 420, noche_desde_min: 1350, noche: { temperatura: { objetivo_c: 15 } } });
    expect(sim.estacion.consignasEnVigor().temperatura.objetivo_c).toBe(15);
    expect(eventos("fase_programada")[0].mensaje).toContain("con las consignas de noche");
    expect(cicloDe(estacion.id, db)).toMatchObject({ perfil: otro.id, tramo: "noche" });
  });

  it("al quitar la noche del perfil a media noche, la placa se queda con lo que tenía y su ciclo apagado", async () => {
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 23));
    guardarPerfil("Gírgola con noche", DIA_C, db, null);
    await vuelta(ahora + 60);
    expect(sim.estacion.funciones.ciclo?.activo).toBe(false);
    // Regulaba con las de noche: son las que se quedan en /api/consignas.
    expect(sim.estacion.consignas).toMatchObject(NOCHE_C);
    expect(sim.estacion.consignasEnVigor()).toMatchObject(NOCHE_C);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toBeNull();
    // Ya no hay nada que mirar en la placa en las vueltas siguientes.
    peticiones = [];
    await vuelta(madridInvierno(2026, 12, 2, 9));
    expect(peticiones).toEqual([]);
    expect(sim.estacion.consignas).toMatchObject(NOCHE_C);
    // Si se vuelve a activar, el ciclo empieza otra vez.
    guardarPerfil("Gírgola con noche", DIA_C, db, { activa: true, dia_desde: "8:00", noche_desde: "20:00", consignas: NOCHE_C });
    await vuelta(ahora + 60);
    expect(sim.estacion.funciones.ciclo?.activo).toBe(true);
    expect(sim.estacion.consignasEnVigor()).toMatchObject(DIA_C);
  });

  it("al cerrar el cultivo de noche el ciclo se para en la placa; si no responde, se reintenta", async () => {
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 23));
    cerrarCultivo(cultivoId, ahora + 30, db);
    // La placa no responde: el ciclo no se da por parado todavía.
    const puerto = sim.puerto;
    const guardado = structuredClone({ consignas: sim.estacion.consignas, funciones: sim.estacion.funciones });
    await sim.parar();
    ahora += 60;
    await planificador.vuelta();
    expect(planificador.ultimosCiclos).toMatchObject({ parados: [], esperando: [estacion.id] });
    expect(cicloDe(estacion.id, db)).not.toBeNull();
    expect(eventos("ciclo_parado")).toHaveLength(0);
    // Vuelve con lo que tenía guardado, como la NVS.
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto });
    sim.estacion.aplicarConsignas(guardado.consignas);
    sim.estacion.funciones = guardado.funciones;
    await vuelta(ahora + 60);
    expect(planificador.ultimosCiclos?.parados).toEqual([estacion.id]);
    expect(cicloDe(estacion.id, db)).toBeNull();
    expect(eventos("ciclo_parado")[0].mensaje).toContain("cerrado");
    expect(sim.estacion.funciones.ciclo?.activo).toBe(false);
    expect(sim.estacion.consignas).toMatchObject(NOCHE_C);
    // Sigue con las de noche también de día: ya no hay ciclo.
    soloLaPlaca(madridInvierno(2026, 12, 2, 12));
    expect(sim.estacion.consignasEnVigor()).toMatchObject(NOCHE_C);
  });

  it("si el perfil cambia a medio tramo, lo que no está en vigor se corrige sin más", async () => {
    await aplicarFase();
    // De día se cambian las horas y la noche del perfil: no es un cambio a mano.
    guardarPerfil("Gírgola con noche", DIA_C, db, {
      activa: true,
      dia_desde: "8:00",
      noche_desde: "21:00",
      consignas: { ...NOCHE_C, temperatura: { objetivo_c: 15, banda_c: 1.5 } },
    });
    await vuelta(ahora + 60);
    expect(planificador.ultimosCiclos).toMatchObject({ manuales: [], aplicados: [], confirmados: [] });
    expect(sim.estacion.funciones.ciclo).toMatchObject({ noche_desde_min: 1260, noche: { temperatura: { objetivo_c: 15 } } });
    expect(eventos("ciclo_manual")).toHaveLength(0);
    expect(eventos("ciclo_tramo")).toHaveLength(0);
  });

  it("si la estación no admite la noche del perfil, avisa una vez y no escribe nada", async () => {
    await aplicarFase();
    // La caja no deja ventilar más de 120 s seguidos y la noche del perfil pide 300 s.
    await cliente().cambiarConsignas({ tiempos_maximos: { ventilador_s: 120 } });
    guardarPerfil("Gírgola con noche", DIA_C, db, {
      activa: true,
      dia_desde: "8:00",
      noche_desde: "20:00",
      consignas: { ...NOCHE_C, renovacion: { periodo_s: 1800, duracion_s: 300 } },
    });
    peticiones = [];
    await vuelta(madridInvierno(2026, 12, 1, 20));
    await vuelta(ahora + 60);
    expect(escrituras()).toEqual([]);
    expect(eventos("ciclo_fallido")).toHaveLength(1);
    expect(eventos("ciclo_fallido")[0].mensaje).toContain("no admite las consignas de noche");
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)?.fallo).toContain("consignas de noche");
    // La placa sigue con la noche que tenía.
    expect(sim.estacion.consignasEnVigor()).toMatchObject(NOCHE_C);
  });

  it("al actualizar el firmware a media noche, la web le pasa el horario a la placa sin tomarlo por un cambio a mano", async () => {
    // Empieza con un firmware sin la capacidad: la web escribe las consignas de cada tramo.
    const puerto = sim.puerto;
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto, sinCiclo: true });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${puerto}`, "manual", db).estacion;
    expect(cicloEnPlaca(estacion)).toBe(false);
    await aplicarFase();
    await vuelta(madridInvierno(2026, 12, 1, 22));
    expect(sim.estacion.consignas).toMatchObject(NOCHE_C);
    expect(estadoCiclo(estacion.id, ahora, ZONA, db)).toMatchObject({ aplicado: true, en_placa: false });

    // Se actualiza: mismas consignas guardadas, el grupo `ciclo` de fábrica y la capacidad nueva.
    // La ráfaga y el reposo salen de las consignas al arrancar (`migrar_rafaga`).
    const guardadas = sinRafagas(sim.estacion.consignas);
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto });
    sim.estacion.aplicarConsignas(guardadas);
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${puerto}`, "manual", db).estacion;
    expect(buscarEstacion(estacion.id, db)!.capacidades).toContain(CAPACIDADES.ciclo);
    await vuelta(ahora + 60);
    expect(planificador.ultimosCiclos).toMatchObject({ manuales: [], aplicados: [estacion.id] });
    expect(eventos("ciclo_manual")).toHaveLength(0);
    expect(sim.estacion.consignas).toMatchObject(DIA_C);
    expect(sim.estacion.funciones.ciclo).toMatchObject({ activo: true, noche: NOCHE_C });
    // Sigue regulando con las de noche, y de día cambia sola.
    expect(sim.estacion.consignasEnVigor()).toMatchObject(NOCHE_C);
    soloLaPlaca(madridInvierno(2026, 12, 2, 9));
    expect(sim.estacion.consignasEnVigor()).toMatchObject(DIA_C);
  });
});

describe("grupo ciclo de /api/funciones en el simulador y en el cliente", () => {
  let sim: SimuladorEnMarcha;
  afterEach(async () => {
    await sim.parar();
  });

  it("con --sin-ciclo no hay capacidad, ni grupo, ni tramo en el estado, y un PUT con él se rechaza", async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, sinCiclo: true });
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 1 });
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.ciclo);
    expect((await cliente.funciones()).ciclo).toBeUndefined();
    expect((await cliente.estado()).ciclo).toBeUndefined();
    await expect(cliente.cambiarFunciones({ ciclo: { activo: true } })).rejects.toMatchObject({
      codigo: "funcion_invalida",
      detalles: [{ campo: "ciclo", motivo: "grupo desconocido" }],
    });
    // Sin la opción `ciclo`, el cliente lee y escribe /api/consignas, como siempre.
    expect(await cliente.consignas()).toEqual(sinLazos(CONSIGNAS_DE_FABRICA));
  });

  it("el grupo se lee, se cambia por partes y valida la noche entera", async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 1 });
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.ciclo);
    expect((await cliente.funciones()).ciclo).toEqual(CICLO_0_29);
    expect((await cliente.estado()).ciclo).toEqual({ activo: false, tramo: "dia", sin_hora: false, extra: null });
    const f = await cliente.cambiarFunciones({ ciclo: { activo: true, noche_desde_min: 1260, noche: { temperatura: { objetivo_c: 17 } } } });
    expect(f.ciclo).toMatchObject({ activo: true, dia_desde_min: 480, noche_desde_min: 1260, noche: { temperatura: { objetivo_c: 17, banda_c: 1.5 }, co2: { maximo_ppm: 800 } } });
    // Activo y sin hora: de día, y lo dice.
    expect((await cliente.estado()).ciclo).toEqual({ activo: true, tramo: "dia", sin_hora: true, extra: null });
    for (const [cambio, campo] of [
      [{ noche: { temperatura: { objetivo_c: 31 } } }, "ciclo.noche.temperatura.objetivo_c"],
      [{ noche: { humedad: { objetivo_pct: 96 } } }, "ciclo.noche.humedad"],
      [{ noche: { tiempos_maximos: { ventilador_s: 30 } } }, "ciclo.noche.renovacion.duracion_s"],
      [{ noche: { humedad: { reposo_s: 300 } } }, "ciclo.noche.humedad.reposo_s"],
      [{ noche: { luz: {} } }, "ciclo.noche.luz"],
      [{ noche: 3 }, "ciclo.noche"],
      [{ dia_desde_min: 1260 }, "ciclo.noche_desde_min"],
      [{ noche_desde_min: 1440 }, "ciclo.noche_desde_min"],
      [{ activo: "si" }, "ciclo.activo"],
      [{ tramo: "noche" }, "ciclo.tramo"],
    ] as const) {
      await expect(cliente.cambiarFunciones({ ciclo: cambio } as never)).rejects.toMatchObject({
        codigo: "funcion_invalida",
        detalles: expect.arrayContaining([expect.objectContaining({ campo })]),
      });
    }
    expect((await cliente.funciones()).ciclo).toEqual(f.ciclo);
  });

  it("el recolector guarda las consignas del tramo en vigor y las vuelve a leer en cuanto la placa cambia de tramo", async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
    const db = abrirBaseDeDatos(":memory:");
    try {
      const estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
      sim.estacion.funciones.ciclo = { ...structuredClone(CICLO_DE_FABRICA), activo: true };
      sim.estacion.funciones.ciclo.noche.temperatura.objetivo_c = 16;
      let reloj = Date.UTC(2026, 11, 1, 10);
      const recolector = new Recolector({ db, ahora: () => reloj });
      const vistos: Record<string, number> = {};
      // La placa ya tiene la hora de la web. Sin mover el reloj más que unos segundos (las
      // consignas se releen por tiempo cada minuto), se le cambian las horas del ciclo para que
      // pase al otro tramo: la web tiene que enterarse en el sondeo siguiente.
      sim.estacion.reloj.poner(horaDeLaWeb(reloj, zonaHoraria()), sim.estacion.uptime_s);
      for (let i = 0; i < 2; i++) {
        await recolector.vuelta();
        const tramo = sim.estacion.estado().ciclo!.tramo;
        const enWeb = recolector.vivo(estacion.id)!.consignas!;
        expect(enWeb).toEqual(sim.estacion.consignasEnVigor());
        vistos[tramo] = enWeb.temperatura.objetivo_c;
        reloj += 5_000;
        const c = sim.estacion.funciones.ciclo;
        [c.dia_desde_min, c.noche_desde_min] = [c.noche_desde_min, c.dia_desde_min];
      }
      expect(vistos).toEqual({ dia: 21, noche: 16 });
    } finally {
      db.close();
    }
  });

  it("combinarFunciones y tramoDeLaPlaca hacen lo mismo que el firmware", () => {
    const base = { luz: { encender_min: 480, apagar_min: 1200 }, recirculacion: { periodo_s: 1800, duracion_s: 120, con_niebla: true }, rellenado: { max_s: 30, pausa_s: 1800, rellenados_dia_max: 4 } };
    // Un firmware sin el grupo lo rechaza; con él, todo o nada.
    expect(combinarFunciones(base, { ciclo: { activo: true } }, 900)).toMatchObject({ ok: false, detalles: [{ campo: "ciclo", motivo: "grupo desconocido" }] });
    const con = { ...base, ciclo: structuredClone(CICLO_DE_FABRICA) };
    expect(combinarFunciones(con, { luz: { encender_min: 420 }, ciclo: { noche: { co2: { maximo_ppm: 399 } } } }, 900).ok).toBe(false);
    const r = combinarFunciones(con, { ciclo: { activo: true } }, 900);
    expect(r.ok && r.funciones.ciclo?.activo).toBe(true);
    expect(con.ciclo.activo).toBe(false);

    const ciclo = { ...CICLO_DE_FABRICA, activo: true };
    expect([479, 480, 1199, 1200, 1439, 0].map((m) => tramoDeLaPlaca(ciclo, m))).toEqual(["noche", "dia", "dia", "noche", "noche", "noche"]);
    const alReves = { ...ciclo, dia_desde_min: 1320, noche_desde_min: 360 };
    expect([0, 359, 360, 1319, 1320].map((m) => tramoDeLaPlaca(alReves, m))).toEqual(["dia", "dia", "noche", "noche", "dia"]);
    expect(tramoDeLaPlaca(ciclo, null)).toBe("dia");
    expect(tramoDeLaPlaca({ ...ciclo, activo: false }, 0)).toBe("dia");
    expect(tramoDeLaPlaca(undefined, 0)).toBe("dia");
  });
});

describe("estadísticas con dos tramos de consigna", () => {
  it("cada minuto se evalúa con la consigna que estaba vigente entonces", () => {
    const db = abrirBaseDeDatos(":memory:");
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
    const desde = madridInvierno(2026, 12, 1, 18);
    const insertar = db.prepare(
      `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c)
       VALUES (1, ?, ?, 90, 800, 90, 4, 900, ?, 1.5)`,
    );
    // Cuatro horas a 16 °C: de 18:00 a 20:00 con la consigna de día (20 °C, fuera) y de 20:00
    // a 22:00 con la de noche (16 °C, dentro). Con una sola consigna saldría 0 % o 100 %.
    for (let t = desde; t < desde + 4 * HORA; t += 60) {
      insertar.run(t, 16, t < desde + 2 * HORA ? 20 : 16);
    }
    const e = estadisticasIntervalo(1, desde, desde + 4 * HORA, db);
    expect(e.temperatura.minutos_evaluados).toBe(240);
    expect(e.temperatura.en_consigna_pct).toBe(50);
    expect(e.humedad.en_consigna_pct).toBe(100);
    db.close();
  });
});

describe("franja de consigna en escalones", () => {
  it("cada punto vale para todo su cubo: el cambio de tramo es un escalón, no una rampa", () => {
    const tr = [
      { t: 0, v: 20 },
      { t: 900, v: 20 },
      { t: 1800, v: 16 },
    ];
    const camino = caminoEscalones(tr, (p) => p.v, 900, 2400, (t) => t / 100, (v) => v);
    // Hasta 18 (t = 1800) a 20; ahí baja en vertical a 16, que dura hasta el final (24).
    expect(camino).toBe("M0.0,20.0L9.0,20.0L9.0,20.0L18.0,20.0L18.0,16.0L24.0,16.0");
    expect(caminoEscalones(tr, (p) => p.v, 900, 2400, (t) => t / 100, (v) => v, { inverso: true, continuar: true })).toMatch(/^L24\.0,16\.0/);
  });
});
