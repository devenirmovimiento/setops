// Ciclo día y noche de consignas (src/lib/ciclo.ts): el tramo en vigor con la zona horaria
// (también los días de cambio de hora) y el planificador con una estación simulada de verdad:
// cambio de tramo, cambio de fase a media noche, reinicio de la web, cambio a mano, caja fuera
// de servicio, varios cultivos y traslado. Y las estadísticas con dos tramos de consigna.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import {
  AVISO_LIMITE_CICLO,
  cicloDe,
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
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import {
  PERFILES_PREDEFINIDOS,
  buscarPerfil,
  guardarPerfil,
  leerHora,
  validarVarianteNoche,
  type Perfil,
} from "@/lib/perfiles";
import { Planificador, programar } from "@/lib/programaciones";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const HORA = 3600;
/** Instante de una hora de reloj de Madrid en invierno (UTC+1). */
const madridInvierno = (anio: number, mes: number, dia: number, h: number, min = 0) =>
  Date.UTC(anio, mes - 1, dia, h - 1, min) / 1000;

const DIA_C = { humedad: { objetivo_pct: 90, banda_pct: 4 }, co2: { maximo_ppm: 900 }, temperatura: { objetivo_c: 20, banda_c: 1.5 }, renovacion: { periodo_s: 900, duracion_s: 60 } };
const NOCHE_C = { humedad: { objetivo_pct: 92, banda_pct: 4 }, co2: { maximo_ppm: 1200 }, temperatura: { objetivo_c: 16, banda_c: 1.5 }, renovacion: { periodo_s: 1800, duracion_s: 60 } };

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

  it("los predefinidos de fructificación traen una noche prudente desactivada; la incubación, ninguna", () => {
    for (const p of PERFILES_PREDEFINIDOS) {
      if (p.id === "predefinido:incubacion") {
        expect(p.noche).toBeNull();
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

describe("planificador con ciclo día y noche", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
  let perfil: Perfil;
  let ahora: number;
  let planificador: Planificador;

  const cliente = () => new ClienteEstacion(estacion.direccion, { versionApi: 1 });
  const temperatura = async () => (await cliente().consignas()).temperatura.objetivo_c;
  const eventos = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo);
  const nuevoPlanificador = () => new Planificador({ db, ahora: () => ahora, timeoutMs: 1000, zona: ZONA });

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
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
    expect(planificador.ultimosCiclos?.aplicados).toEqual([estacion.id]);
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
    expect(await temperatura()).toBe(20);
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
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto });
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
    ahora = madridInvierno(2026, 12, 1, 21);
    await planificador.vuelta();
    expect(await temperatura()).toBe(20);
    expect(eventos("ciclo_parado")).toHaveLength(1);
  });

  it("al trasladar el cultivo, el ciclo de la caja de origen se para y la de destino no lo hereda", async () => {
    await aplicarFase();
    const sim2 = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, puerto: 0 });
    try {
      const destino = guardarEstacion(sim2.estacion.info(), `127.0.0.1:${sim2.puerto}`, "manual", db).estacion;
      moverCultivo(cultivoId, destino.id, ahora, db, ahora);
      ahora = madridInvierno(2026, 12, 1, 20, 1);
      await planificador.vuelta();
      expect(cicloDe(estacion.id, db)).toBeNull();
      expect(cicloDe(destino.id, db)).toBeNull();
      expect(eventos("ciclo_parado")[0].mensaje).toContain("trasladado");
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
