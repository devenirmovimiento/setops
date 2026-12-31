// Las cajas de plantas del simulador: transpiran, gastan CO₂ con luz y lo producen a oscuras, y
// crecen con los días; sus tres escenarios, y su siembra. Todo cualitativo: los números de la
// física son órdenes de magnitud. Las de setas, en simulador-escenarios.test.ts.

import { describe, expect, it } from "vitest";
import { opcionesSimuladorDemostracion } from "../scripts/sembrar";
import { BaseOcupada } from "../scripts/sembrar-muchas-cajas";
import { sembrarPlantas } from "../scripts/sembrar-plantas";
import { NOMBRES_ESCENARIO_PLANTAS, opcionesDeCultivo, opcionesDePlantas, perfilPorDias } from "../simulador/escenarios-plantas";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";
import { AMBIENTE_CONSTANTE, TIPOS_FISICA, flujosPlantas, pasoRealista, tamanoPlantas } from "../simulador/fisica";
import { abrirBaseDeDatos } from "../src/lib/db";

const HORA_S = 3600;
/** Una medianoche UTC. */
const MEDIANOCHE_S = Date.UTC(2026, 11, 10) / 1000;

/** Una estación cuya hora de pared empieza a las `hora`, como el reloj de la simulación. */
function estacion(opciones: Partial<OpcionesSimulador>, hora = 0): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, ...opciones });
  e.reloj_s = hora * HORA_S;
  e.reloj.poner({ epoch_s: MEDIANOCHE_S + hora * HORA_S, desfase_min: 0, cambio: null }, e.uptime_s);
  return e;
}

function avanzar(e: EstacionSimulada, segundos: number): void {
  for (let s = 0; s < segundos; s++) e.paso(1);
}

/** Una caja de plantas cerrada (sin ventilador ni niebla) con luz de 8:00 a 20:00. */
const CERRADA: Partial<OpcionesSimulador> = {
  carga: "plantas",
  sinAtomizadores: true,
  sinVentilador: true,
  conCalentador: false,
  salidasExtra: [{ id: "luz", funcion: "luz", pin: 13 }],
};

describe("lo que hacen las plantas", () => {
  const aire = { temperatura_c: 22, humedad_pct: 60, co2_ppm: 450 };

  it("transpiran más con luz, con calor y con más hoja, y nada con el aire saturado", () => {
    const vapor = (a: Partial<typeof aire>, luz: number, tamano = 0.5) => flujosPlantas({ ...aire, ...a }, { tamano, luz }).vapor_g_m3_s;
    expect(vapor({}, 1)).toBeGreaterThan(vapor({}, 0));
    expect(vapor({ temperatura_c: 28 }, 1)).toBeGreaterThan(vapor({}, 1));
    expect(vapor({}, 1, 1)).toBeGreaterThan(vapor({}, 1, 0.1));
    expect(vapor({}, 0)).toBeGreaterThan(0);
    expect(vapor({ humedad_pct: 100 }, 1)).toBeCloseTo(0, 6);
  });

  it("gastan CO₂ con luz y lo producen a oscuras, y sin CO₂ dejan de gastarlo", () => {
    const co2 = (luz: number, ppm = 450) => flujosPlantas({ ...aire, co2_ppm: ppm }, { tamano: 0.5, luz }).co2_ppm_s;
    expect(co2(1)).toBeLessThan(0);
    expect(co2(1)).toBeLessThan(co2(0.5));
    expect(co2(0)).toBeGreaterThan(0);
    expect(co2(1, 50)).toBeGreaterThan(0);
  });

  it("crecen en S: poco al nacer, la mitad a su tiempo y casi nada más al final", () => {
    const c = { dias: 0, dias_mitad: 20, masa: 0.8 };
    expect(tamanoPlantas(c)).toBeLessThan(0.05);
    expect(tamanoPlantas(c, 20)).toBeCloseTo(0.4, 6);
    expect(tamanoPlantas(c, 60)).toBeCloseTo(0.8, 2);
  });

  it("con la cúpula la caja pierde menos aire", () => {
    const entradas = { atomizando: 0, ventilador: false, calentador: false, puertaAbierta: false, produccionCo2_ppm_s: 0, ambiente: AMBIENTE_CONSTANTE };
    const humeda = { temperatura_c: 17, humedad_pct: 90, co2_ppm: 1000 };
    const sin = pasoRealista(humeda, entradas, 600);
    const con = pasoRealista(humeda, { ...entradas, fuga: 0.1 }, 600);
    expect(con.humedad_pct).toBeGreaterThan(sin.humedad_pct + 5);
    expect(con.co2_ppm).toBeGreaterThan(sin.co2_ppm + 100);
  });
});

describe.each(TIPOS_FISICA)("una caja de plantas con la física %s", (fisica) => {
  it("con luz el CO₂ baja por debajo del de fuera y sube la humedad; a oscuras el CO₂ vuelve a subir", () => {
    const e = estacion({ ...CERRADA, fisica }, 8);
    e.co2_ppm = AMBIENTE_CONSTANTE.co2_ppm;
    e.humedad_pct = AMBIENTE_CONSTANTE.humedad_pct;
    avanzar(e, 2 * HORA_S);
    const conLuz = { co2: e.co2_ppm, humedad: e.humedad_pct };
    expect(conLuz.co2).toBeLessThan(AMBIENTE_CONSTANTE.co2_ppm - 50);
    expect(conLuz.humedad).toBeGreaterThan(AMBIENTE_CONSTANTE.humedad_pct + 5);
    expect(e.estado().control.co2_ppm).toBeLessThan(AMBIENTE_CONSTANTE.co2_ppm - 40);

    // Apagada desde las 20:00: respiran, y el CO₂ pasa del de fuera.
    avanzar(e, 13 * HORA_S);
    expect(e.co2_ppm).toBeGreaterThan(AMBIENTE_CONSTANTE.co2_ppm + 10);
  });

  it("sin luz (el foco fundido) no gastan CO₂ y transpiran menos", () => {
    const [bien, fundida] = [false, true].map((focoFundido) => {
      const e = estacion({ ...CERRADA, fisica }, 8);
      e.focoFundido = focoFundido;
      e.humedad_pct = 60;
      e.co2_ppm = AMBIENTE_CONSTANTE.co2_ppm;
      avanzar(e, 600);
      return e;
    });
    expect(fundida.co2_ppm).toBeGreaterThan(AMBIENTE_CONSTANTE.co2_ppm);
    expect(bien.co2_ppm).toBeLessThan(fundida.co2_ppm);
    expect(bien.humedad_pct).toBeGreaterThan(fundida.humedad_pct);
  });

  it("cuanto más crecidas, más se nota", () => {
    const [plantula, adulta] = [5, 60].map((dias) => {
      const e = estacion({ ...CERRADA, fisica, crecimiento: { dias } }, 8);
      e.co2_ppm = AMBIENTE_CONSTANTE.co2_ppm;
      avanzar(e, HORA_S);
      return e;
    });
    expect(adulta.co2_ppm).toBeLessThan(plantula.co2_ppm - 30);
    expect(adulta.humedad_pct).toBeGreaterThan(plantula.humedad_pct);
    expect(adulta.diasPlantas).toBeCloseTo(60 + 1 / 24, 6);
  });
});

describe("los escenarios de plantas", () => {
  /** Un día entero, tras uno de rodaje: las medias con la luz encendida y apagada. */
  function unDia(opciones: Partial<OpcionesSimulador>) {
    const e = estacion(opciones);
    avanzar(e, 24 * HORA_S);
    const nueva = () => ({ n: 0, ventilando: 0, temperatura_c: 0, humedad_pct: 0, co2_ppm: 0 });
    const luz = nueva();
    const oscuro = nueva();
    for (let s = 0; s < 24 * HORA_S; s++) {
      e.paso(1);
      const m = e.actuadorDe(opciones.salidasExtra![0].id)!.encendido ? luz : oscuro;
      m.n++;
      m.ventilando += Number(e.actuadores.ventilador.encendido);
      for (const k of ["temperatura_c", "humedad_pct", "co2_ppm"] as const) m[k] += e[k];
    }
    const media = (m: typeof luz) => ({ horas: m.n / HORA_S, t: m.temperatura_c / m.n, hr: m.humedad_pct / m.n, co2: m.co2_ppm / m.n, ventilando: m.ventilando / m.n });
    expect(e.estado().fallos).toEqual([]);
    return { e, dia: media(luz), noche: media(oscuro) };
  }

  it("armario-plantas: con el foco sube el calor y hay más agua en el aire, y el CO₂ baja del de fuera", () => {
    const { dia, noche } = unDia(opcionesDePlantas("armario-plantas"));
    expect(dia.horas).toBeCloseTo(16, 1);
    expect(dia.t).toBeGreaterThan(noche.t + 3);

    expect(dia.hr).toBeGreaterThan(noche.hr);
    expect(dia.co2).toBeLessThan(AMBIENTE_CONSTANTE.co2_ppm);
    expect(noche.co2).toBeGreaterThan(AMBIENTE_CONSTANTE.co2_ppm);
  });

  it("propagador: sin niebla ni ventilador, la cúpula guarda la humedad", () => {
    const con = unDia(opcionesDePlantas("propagador"));
    const sin = unDia({ ...opcionesDePlantas("propagador"), cupula: false });
    expect(con.dia.hr).toBeGreaterThan(80);
    expect(con.noche.hr).toBeGreaterThan(80);
    expect(con.dia.hr).toBeGreaterThan(sin.dia.hr + 10);
    const { actuadores, conScd40 } = con.e;
    expect([actuadores.atomizador_a.instalado, actuadores.ventilador.instalado, conScd40]).toEqual([false, false, false]);
  });

  it("terrario: el culantrillo, con niebla y doce horas de luz suave, se queda cerca de su humedad y su temperatura", () => {
    const opciones = opcionesDePlantas("terrario");
    expect(perfilPorDias("predefinida:culantrillo", 120)).toBe("predefinido:adiantum");
    expect(opciones.consignasDeArranque).toMatchObject({ humedad: { objetivo_pct: 65 }, temperatura: { objetivo_c: 20 } });
    expect(opciones.consignasDeArranque!.humedad!.regular).not.toBe(false);
    const { e, dia, noche } = unDia(opciones);
    expect(dia.horas).toBeCloseTo(12, 1);
    expect(e.actuadores.atomizador_a.instalado).toBe(true);
    for (const m of [dia, noche]) {
      expect(m.hr).toBeGreaterThan(55);
      expect(m.hr).toBeLessThan(80);
      expect(m.t).toBeGreaterThan(17);
      expect(m.t).toBeLessThan(25);
    }
    // Una especie de colección, sin decir escenario, va en esa caja.
    expect(opcionesDeCultivo({ especie: "culantrillo", dias: 10 })).toMatchObject({ luzDeArranque: { brillo_pct: 40 } });
  });

  it("microgreens: a oscuras los tres primeros días y luego con luz, y al crecer transpiran más y hay que ventilar más", () => {
    const opciones = (dias: number) => opcionesDePlantas("microgreens", { especie: "microgreens", dias });
    expect(perfilPorDias("predefinida:microgreens", 1)).toBe("predefinido:brotes-oscuridad");
    const tapadas = estacion(opciones(1), 13);
    avanzar(tapadas, HORA_S);
    expect(tapadas.actuadorDe("luz")!.encendido).toBe(false);
    const recientes = unDia(opciones(3)).dia;
    const hechas = unDia(opciones(10)).dia;
    // El máximo de humedad del perfil las tiene a raya, a costa de más ventilador (que repone el CO₂).
    expect(hechas.ventilando).toBeGreaterThan(recientes.ventilando * 1.2);
  });

  it("la caja la decide la especie, y con setas no cambia nada", () => {
    expect(opcionesDeCultivo({ especie: "lechuga", dias: 20 })).toMatchObject({ carga: "plantas", salidasExtra: [{ id: "foco", calienta: true }] });
    expect(opcionesDeCultivo({ especie: "esquejes", dias: 2 })).toMatchObject({ cupula: true });
    expect(opcionesDeCultivo({ especie: "rabano", dias: 5 })).toMatchObject({ carga: "plantas", crecimiento: { dias: 5 } });
    expect(opcionesDeCultivo({ especie: "girgola", dias: 5 })).toEqual({});
    const demo = { nombre: "caja3", direccion: "127.0.0.1:8083", conCalentador: false, semilla: 3 };
    expect(opcionesSimuladorDemostracion(demo).carga).toBeUndefined();
    expect(opcionesSimuladorDemostracion({ ...demo, cultivo: { especie: "albahaca", dias: 30 } })).toMatchObject({
      nombre: "caja3",
      carga: "plantas",
      crecimiento: { dias: 30 },
    });
  });

  it("un firmware anterior arranca con las mismas consignas, sin lo que no conoce", () => {
    const e = estacion({ ...opcionesDePlantas("armario-plantas"), sinLazosApagables: true });
    expect(e.consignas.humedad).not.toHaveProperty("regular");
    expect(e.consignas.humedad).not.toHaveProperty("maxima_pct");
    expect(e.funciones.luz).toEqual({ encender_min: 360, apagar_min: 1320 });
  });
});

describe("la siembra de una caja de plantas", () => {
  const ahora_s = Date.UTC(2026, 11, 10, 12) / 1000;

  it.each(NOMBRES_ESCENARIO_PLANTAS)("%s: la caja, su cultivo en su fase y sus lecturas", (escenario) => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      const r = sembrarPlantas(db, escenario, { horas: 3, ahora_s, zona: "Europe/Madrid" });
      expect(r.lecturas).toBe(3 * 60);
      const cultivo = db.prepare("SELECT tipo, receta, fin FROM cultivos WHERE id = ?").get(r.cultivo) as { tipo: string; receta: string; fin: number | null };
      expect(cultivo.tipo).not.toBe("seta");
      expect(cultivo.fin).toBeNull();
      expect(() => sembrarPlantas(db, escenario, { horas: 3, ahora_s })).toThrow(BaseOcupada);
    } finally {
      db.close();
    }
  });

  it("el terrario trae dos especies de clima delicado: el culantrillo dentro y la Venus atrapamoscas en su reposo invernal, fuera de la caja", () => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      const r = sembrarPlantas(db, "terrario", { horas: 3, ahora_s, zona: "Europe/Madrid" });
      type Fila = { nombre: string; tipo: string; especie: string; receta: string; manda: number; fuera_desde: number | null; fin: number | null };
      const leer = (id: number) => db.prepare("SELECT nombre, tipo, especie, receta, manda, fuera_desde, fin FROM cultivos WHERE id = ?").get(id) as unknown as Fila;
      expect(leer(r.cultivo)).toMatchObject({ tipo: "coleccion", especie: "Adiantum", manda: 1, fuera_desde: null, fin: null });
      expect(r.fuera).not.toBeNull();
      const venus = leer(r.fuera!);
      expect(venus).toMatchObject({ tipo: "coleccion", especie: "Dionaea muscipula", manda: 0, fin: null });
      expect(venus.fuera_desde).toBe(ahora_s - 30 * 86_400);
      const fases = db.prepare("SELECT fase, estado, fuera FROM programaciones WHERE cultivo_id = ? ORDER BY cuando, id").all(r.fuera!) as { fase: string; estado: string; fuera: number }[];
      expect(fases[0]).toMatchObject({ fase: "Reposo invernal, fuera de la caja", estado: "aplicada", fuera: 1 });
      // La vuelta a la caja ya está programada: el 1 de marzo.
      expect(fases[1]).toMatchObject({ fase: "Crecimiento", estado: "pendiente", fuera: 0 });
      // Los demás escenarios no llevan a nadie fuera.
      expect(sembrarPlantas(abrirBaseDeDatos(":memory:"), "propagador", { horas: 1, ahora_s, zona: "Europe/Madrid" }).fuera).toBeNull();
    } finally {
      db.close();
    }
  });

  it("el histórico pasa por el cambio de fase: los microgreens, a oscuras y luego con luz", () => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      // Llevan 4 días: hace dos seguían tapados.
      sembrarPlantas(db, "microgreens", { horas: 48, ahora_s, zona: "Europe/Madrid" });
      const media = (desde: number) =>
        (db.prepare("SELECT AVG(luz_lux) AS lux FROM lecturas WHERE ts > ? AND ts <= ?").get(desde, desde + HORA_S) as { lux: number }).lux;
      // La misma hora del día (las 10:00 en Madrid), ayer y hoy.
      expect(media(ahora_s - 27 * HORA_S)).toBeLessThan(100);
      expect(media(ahora_s - 3 * HORA_S)).toBeGreaterThan(5000);
    } finally {
      db.close();
    }
  });
});
