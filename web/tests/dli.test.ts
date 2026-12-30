// Luz diaria (DLI, src/lib/dli.ts y dli-datos.ts): el cálculo, de dónde sale cada día, los huecos,
// varias lámparas con un solo sensor, lo que se enseña y lo que falta, la ayuda del horario, el
// aviso de los tres días y lo que pide cada fase de una especie.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BloqueDli } from "@/app/componentes/bloque-dli";
import { MotorAlertas, configuracionAlertas, type Alerta } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { FUNCIONES_DE_FABRICA } from "@/lib/api-estacion/funciones";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  FACTORES_PUBLICADOS,
  ayudaDelHorario,
  dliDelDia,
  factorDe,
  horasPara,
  ladoDelDia,
  molDe,
  pideMedida,
  ppfdDeLux,
  rachaFuera,
  type DiaDli,
  type Lampara,
  type RatoDeLuz,
} from "@/lib/dli";
import { anadirDli, faltaParaDli, guardarLamparas, leerLamparas, resumenDli, ultimosDiasDli } from "@/lib/dli-datos";
import type { FaseEspecie } from "@/lib/especies";
import { archivoDeEspecies, leerArchivoEspecies } from "@/lib/especies-archivo";
import { guardarEspecie, validarEspecie } from "@/lib/especies-propias";
import { guardarEstacion } from "@/lib/estaciones";
import { agregarHoras, guardarLectura } from "@/lib/historico";
import { filasDeLimites } from "@/lib/limites-especie";
import { inicioDelDia, sumarDias } from "@/lib/tareas";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const HOY = inicioDelDia(Date.UTC(2026, 11, 20, 12) / 1000, ZONA);
const H = 3600;
const lampara = (l: Partial<Lampara> = {}): Lampara => ({ medida: null, tipo: null, ppfd_100: null, ...l });
const MEDIDA = lampara({ medida: { lux: 10_000, ppfd: 200 } });
const dia = (mol: number, x: Partial<DiaDli> = {}): DiaDli => ({ dia: 0, mol, origen: "sensor", incompleto: false, enCurso: false, con_luz_s: 12 * H, carga_s: 12 * H, ...x });

describe("el cálculo", () => {
  it("200 µmol·m⁻²·s⁻¹ durante 12 h son 8,64 mol", () => {
    expect(molDe(200, 12 * H)).toBeCloseTo(8.64, 10);
    expect(horasPara(8.64, 200)).toBeCloseTo(12, 10);
  });

  it("el factor sale de lo medido y, sin medir, del tipo; con nada, no hay", () => {
    expect(factorDe(MEDIDA)).toBe(0.02);
    expect(factorDe(lampara({ medida: { lux: 10_000, ppfd: 200 }, tipo: "sodio" }))).toBe(0.02);
    expect(factorDe(lampara({ tipo: "sodio" }))).toBe(0.0122);
    expect(factorDe(lampara({ ppfd_100: 300 }))).toBeNull();
    expect(factorDe(undefined)).toBeNull();
    expect(Object.values(FACTORES_PUBLICADOS).some((t) => /led/i.test(t.nombre))).toBe(false);
    expect([pideMedida("luz_roja"), pideMedida("luz_azul_2"), pideMedida("luz_calida"), pideMedida("luz")]).toEqual([true, true, false, false]);
  });

  it("varias lámparas: el factor común o el reparto por su PPFD; si falta algo, nada", () => {
    const dos = [{ id: "a", carga: 1 }, { id: "b", carga: 0.5 }];
    expect(ppfdDeLux(10_000, dos, { a: MEDIDA, b: MEDIDA })).toBeCloseTo(200);
    const otra = lampara({ medida: { lux: 10_000, ppfd: 1000 } });
    expect(ppfdDeLux(10_000, dos, { a: MEDIDA, b: otra })).toBeNull();
    // a da 100 (5000 lx) y b, 200 a la mitad (1000 lx): 6000 lx son 200 µmol.
    expect(ppfdDeLux(6000, dos, { a: { ...MEDIDA, ppfd_100: 100 }, b: { ...otra, ppfd_100: 200 } })).toBeCloseTo(200);
    expect(ppfdDeLux(10_000, dos, { a: MEDIDA })).toBeNull();
    expect(ppfdDeLux(10_000, [dos[0]], { a: MEDIDA })).toBeCloseTo(200);
  });

  const ratos = (horasDeLuz: number, r: Partial<RatoDeLuz> = {}, minutos = 1440): RatoDeLuz[] =>
    Array.from({ length: minutos }, (_, m) => {
      const c = m < horasDeLuz * 60 ? 1 : 0;
      return { lux: c ? 10_000 : 0, minutosLux: 1, minutosLuces: 1, luces: [{ id: "luz", fraccion: c, carga: c }], ...r };
    });
  const opciones = { dia: 0, esperados_min: 1440, enCurso: false, umbral_lux: 100 };

  it("un día: del sensor; sin él, del horario; con huecos, incompleto", () => {
    const amb = { luz: { ...MEDIDA, ppfd_100: 200 } };
    expect(dliDelDia(ratos(12), amb, opciones)).toMatchObject({ origen: "sensor", incompleto: false, con_luz_s: 12 * H });
    expect(dliDelDia(ratos(12), amb, opciones)!.mol).toBeCloseTo(8.64);
    const sinSensor = dliDelDia(ratos(12, { lux: null }), amb, opciones)!;
    expect(sinSensor).toMatchObject({ origen: "horario", incompleto: false });
    expect(sinSensor.mol).toBeCloseTo(8.64);
    expect(dliDelDia(ratos(12, {}, 1000), amb, opciones)).toMatchObject({ origen: "sensor", incompleto: true });
    expect(dliDelDia(ratos(12, {}, 1410), amb, opciones)).toMatchObject({ incompleto: false });
    expect(dliDelDia(ratos(12, {}, 1409), amb, opciones)).toMatchObject({ incompleto: true });
  });

  it("sin factor ni PPFD no hay ninguno, ni siquiera cero", () => {
    expect(dliDelDia(ratos(12), {}, opciones)).toBeNull();
    expect(dliDelDia(ratos(0), {}, opciones)).toBeNull();
    // Con horario y brillo solos, tampoco; con el factor y sin sensor, tampoco.
    expect(dliDelDia(ratos(12, { lux: null }), { luz: MEDIDA }, opciones)).toBeNull();
  });

  it("la luz de fuera, con todo apagado, no se cuenta: el día queda incompleto", () => {
    const conSol = ratos(12).map((r, m) => (m >= 800 && m < 900 ? { ...r, lux: 5000 } : r));
    expect(dliDelDia(conSol, { luz: MEDIDA }, opciones)).toMatchObject({ origen: "sensor", incompleto: true });
    expect(dliDelDia(conSol, { luz: { ...MEDIDA, ppfd_100: 200 } }, opciones)).toMatchObject({ origen: "horario", incompleto: false });
  });
});

describe("frente al rango", () => {
  const R = { min: 12, max: 16 };
  it("hoy y un día con huecos no se juzgan, salvo que ya pase del máximo", () => {
    expect(ladoDelDia(dia(8), R)).toBe("min");
    expect(ladoDelDia(dia(20), R)).toBe("max");
    expect(ladoDelDia(dia(11.96), R)).toBe("dentro");
    expect(ladoDelDia(dia(8, { incompleto: true }), R)).toBeNull();
    expect(ladoDelDia(dia(20, { incompleto: true }), R)).toBe("max");
    expect(ladoDelDia(dia(20, { enCurso: true }), R)).toBeNull();
    expect(ladoDelDia(null, R)).toBeNull();
  });
  it("la racha pide los tres seguidos", () => {
    expect(rachaFuera([dia(8), dia(8), dia(8)], R)).toBe("fuera");
    expect(rachaFuera([null, dia(8), dia(8)], R)).toBe("sin_saber");
    expect(rachaFuera([dia(8), dia(14), dia(8)], R)).toBe("sin_saber");
    expect(rachaFuera([dia(8), dia(8), dia(14)], R)).toBe("dentro");
    expect(rachaFuera([dia(8), dia(8)], R)).toBe("sin_saber");
  });
});

describe("la ayuda del horario", () => {
  const luz = (x: object = {}) => [{ id: "luz", programa: { ...FUNCIONES_DE_FABRICA.luz, brillo_pct: 60, ...x } }];
  const frase = (ppfd_100: number, rango: { min: number; max: number }, x: object = {}, resto: object = {}) =>
    ayudaDelHorario({ rango, luces: luz(x), lamparas: { luz: lampara({ ppfd_100 }) }, dias: [], lado: "min", ...resto });

  it("dice las horas para llegar y las que tiene", () => {
    // 400 al 60 % son 240: 12 mol en 13,9 h.
    expect(frase(400, { min: 12, max: 16 })).toBe("Con esta luz al 60 % harían falta 14 h para llegar a 12 mol·m⁻²·día⁻¹. Ahora está 12 h al día.");
  });
  it("nunca propone más de 20 h", () => {
    const t = frase(100, { min: 12, max: 16 })!;
    expect(t).toContain("ni con las 20 h al día que admite la caja");
    expect(t).toContain("subir el brillo");
    for (let ppfd = 50; ppfd <= 2000; ppfd += 10) {
      for (const lado of ["min", "max", "dentro", null] as const) {
        const horas = [...(frase(ppfd, { min: 12, max: 40 }, { rampa_min: 30 }, { lado }) ?? "").matchAll(/(\d+) h/g)].map((m) => Number(m[1]));
        expect(Math.max(0, ...horas)).toBeLessThanOrEqual(20);
      }
    }
  });
  it("de más, cuántas bastan; y avisa si no cuadra con las horas de la fase", () => {
    expect(frase(1000, { min: 12, max: 16 }, {}, { lado: "max" })).toContain("bastan 7 h 15 min al día para no pasar de 16");
    expect(frase(400, { min: 12, max: 16 }, {}, { horas_luz: { min: 10, max: 12 } })).toContain("Son más de las 12 h de luz que pide la fase");
  });
  it("con el sensor usa lo medido; sin nada, no dice nada", () => {
    const dias = [dia(8.64)];
    expect(ayudaDelHorario({ rango: { min: 12, max: 16 }, luces: luz({ brillo_pct: 100 }), lamparas: { luz: MEDIDA }, dias, lado: "min" })).toContain("harían falta 16 h 45 min");
    expect(ayudaDelHorario({ rango: { min: 12, max: 16 }, luces: luz(), lamparas: { luz: MEDIDA }, dias: [], lado: null })).toBeNull();
    expect(frase(400, { min: 12, max: 16 }, { apagada: true })).toBeNull();
  });
});

// ------------------------------------------------------------ con base de datos

let db: DatabaseSync;
let id: number;
let estado: EstadoEstacion;

beforeEach(() => {
  vi.stubEnv("SETOPS_TZ", ZONA);
  db = abrirBaseDeDatos(":memory:");
  const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, sensorLuz: true, salidasExtra: [{ id: "luz", funcion: "luz", pin: 13, conmutador: "mosfet", activoBajo: false, pidePwm: true }] });
  sim.paso(1);
  id = guardarEstacion(sim.info(), "10.0.0.1:80", "manual", db).estacion.id;
  estado = structuredClone(sim.estado()) as EstadoEstacion;
});
afterEach(() => {
  db.close();
  vi.unstubAllEnvs();
});

/** Un día entero de lecturas por minuto, con esas horas de luz a 10 000 lx desde las 8. */
function sembrarDia(d: number, horas: number, { hasta = Infinity, sensor = true } = {}) {
  const inicio = sumarDias(HOY, d, ZONA);
  db.exec("BEGIN");
  for (let t = inicio; t < Math.min(sumarDias(inicio, 1, ZONA), hasta); t += 60) {
    const desde = inicio + (horas > 12 ? 2 : 8) * H;
    const luz = t >= desde && t < desde + horas * H ? 1 : 0;
    estado.sensores.bh1750 = { ok: sensor, luz_lux: sensor ? luz * 10_000 : null, edad_s: 1 } as EstadoEstacion["sensores"]["bh1750"];
    guardarLectura(id, estado, CONSIGNAS_DE_FABRICA, t, { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0, extras: { luz: { funcion: "luz", fraccion: luz, carga: luz } } }, db);
  }
  db.exec("COMMIT");
}
const cultivoCon = (dli: { min: number; max: number } | null, inicio = sumarDias(HOY, -30, ZONA), nombre = "Hoja de prueba") => {
  const fase = { nombre: "Vegetativo", dias: null, temperatura: null, humedad: null, perfil: null, ...(dli ? { dli } : {}) } as FaseEspecie;
  const especie = guardarEspecie({ nombre, cientifico: "", tipo: "planta", fases: [fase], notas: {} } as unknown as Parameters<typeof guardarEspecie>[0], null, db);
  return crearCultivo(id, { nombre: `${nombre} 1`, especie: especie.nombre, tipo: "planta", inicio } as unknown as Parameters<typeof crearCultivo>[1], db);
};

describe("los días de una caja", () => {
  it("se guardan y se quitan las lámparas; sin ninguna, ningún día y se explica qué falta", () => {
    sembrarDia(-1, 12);
    const ahora_s = HOY + 10 * H;
    expect(ultimosDiasDli(id, 3, ahora_s, ZONA, db).every((d) => d.dli === null)).toBe(true);
    const r = resumenDli(id, { estado, funciones: null, ahora_s, zona: ZONA }, db)!;
    expect(r.falta).toEqual({ que: "factor", luces: ["luz"] });
    const html = renderToStaticMarkup(createElement(BloqueDli, { resumen: r, zona: ZONA, enlace: "/x#lamparas" }));
    expect(html).toContain("data-falta-dli=\"factor\"");
    expect(html).toContain("/x#lamparas");
    expect(html).not.toContain("data-medida=\"dli-hoy\"");
    expect(html).not.toContain("<table");
    guardarLamparas(id, { luz: MEDIDA }, db);
    expect(leerLamparas(id, db)).toEqual({ luz: MEDIDA });
    guardarLamparas(id, { luz: lampara() }, db);
    expect(leerLamparas(id, db)).toEqual({});
    expect(guardarLamparas(999, { luz: MEDIDA }, db)).toBe(false);
  });

  it("ayer entero, hoy en curso y hace dos días, incompleto; cada uno dice de dónde sale", () => {
    guardarLamparas(id, { luz: { ...MEDIDA, ppfd_100: 200 } }, db);
    sembrarDia(-2, 12, { hasta: sumarDias(HOY, -2, ZONA) + 15 * H });
    sembrarDia(-1, 12, { sensor: false });
    const ahora_s = HOY + 10 * H;
    sembrarDia(0, 12, { hasta: ahora_s });
    const dias = ultimosDiasDli(id, 4, ahora_s, ZONA, db).map((d) => d.dli);
    expect(dias[0]).toBeNull();
    expect(dias[1]).toMatchObject({ incompleto: true, origen: "sensor" });
    expect(dias[2]).toMatchObject({ incompleto: false, origen: "horario" });
    expect(dias[2]!.mol).toBeCloseTo(8.64);
    expect(dias[3]).toMatchObject({ enCurso: true, incompleto: false });
    expect(dias[3]!.mol).toBeCloseTo(molDe(200, 2 * H));
    const html = renderToStaticMarkup(createElement(BloqueDli, { resumen: resumenDli(id, { estado, funciones: null, ahora_s, zona: ZONA }, db), zona: ZONA, enlace: "#" }));
    for (const x of ["estimado con el sensor de luz; lo que va de día", "estimado con el horario y el brillo, sin medir", "estimada hoy", ">incompleto<", ">en curso<", ">entero<", ">Horario<", ">Sensor<"]) expect(html).toContain(x);
  });

  it("con las lecturas por minuto ya borradas, salen de los resúmenes por hora", () => {
    guardarLamparas(id, { luz: MEDIDA }, db);
    sembrarDia(-1, 12);
    agregarHoras(id, sumarDias(HOY, -1, ZONA), HOY, HOY + 10 * H, db);
    db.exec("DELETE FROM lecturas; DELETE FROM actividad_salidas");
    const ayer = ultimosDiasDli(id, 2, HOY + 10 * H, ZONA, db)[0].dli!;
    expect(ayer).toMatchObject({ origen: "sensor", incompleto: false });
    expect(ayer.mol).toBeCloseTo(8.64, 1);
  });

  it("la serie de las gráficas lleva el total de cada día entero y deja en blanco los demás", () => {
    guardarLamparas(id, { luz: MEDIDA }, db);
    sembrarDia(-2, 12, { hasta: sumarDias(HOY, -2, ZONA) + 15 * H });
    sembrarDia(-1, 12);
    const puntos = [-2, -1, 0].map((d) => ({ t: sumarDias(HOY, d, ZONA) + 5 * H })) as Parameters<typeof anadirDli>[0];
    const serie = anadirDli(puntos, id, ZONA, HOY + 10 * H, db).map((p) => p.dli_mol);
    expect(serie[0]).toBeNull();
    expect(serie[1]).toBeCloseTo(8.64);
    expect(serie[2]).toBeNull();
  });

  it("qué falta según lo que lleva la caja", () => {
    const otra = lampara({ tipo: "sodio" });
    expect(faltaParaDli(["a"], {}, false)).toEqual({ que: "ppfd", luces: ["a"] });
    expect(faltaParaDli(["a"], { a: MEDIDA }, false)).toEqual({ que: "ppfd", luces: ["a"] });
    expect(faltaParaDli(["a", "b"], { a: MEDIDA }, true)).toEqual({ que: "factor", luces: ["b"] });
    expect(faltaParaDli(["a", "b"], { a: MEDIDA, b: otra }, true)).toEqual({ que: "mezcla", luces: ["a", "b"] });
    expect(faltaParaDli(["a", "b"], { a: MEDIDA, b: MEDIDA }, true)).toBeNull();
  });

  it("una caja con luz que ni la mide ni la pide nadie no enseña nada", () => {
    const sensores = { ...estado.sensores };
    delete sensores.bh1750;
    expect(resumenDli(id, { estado: { ...estado, sensores }, funciones: null, ahora_s: HOY, zona: ZONA }, db)).toBeNull();
  });
});

describe("el aviso", () => {
  const alertas = () => db.prepare("SELECT * FROM alertas WHERE regla = 'dli_fuera' ORDER BY id").all() as unknown as Alerta[];
  const vuelta = (m: MotorAlertas, ahora_s: number) =>
    m.evaluar([{ estacion: { id, nombre: "caja1" }, vivo: undefined, conexion: "desconectada" }], ahora_s * 1000);
  const motor = (config = {}) => new MotorAlertas({ db, env: {}, canales: [], config });

  it("salta al acabar el tercer día fuera y no antes; es un aviso y se resuelve con un día dentro", () => {
    guardarLamparas(id, { luz: MEDIDA }, db);
    cultivoCon({ min: 12, max: 16 });
    const m = motor();
    sembrarDia(-3, 12);
    vuelta(m, sumarDias(HOY, -2, ZONA) + 60);
    sembrarDia(-2, 12);
    vuelta(m, sumarDias(HOY, -1, ZONA) + 60);
    expect(alertas()).toHaveLength(0);
    sembrarDia(-1, 12);
    vuelta(m, HOY - 60); // Aún es el tercer día.
    expect(alertas()).toHaveLength(0);
    vuelta(m, HOY + 60);
    expect(alertas()).toHaveLength(1);
    expect(alertas()[0]).toMatchObject({ estado: "activa", gravedad: "aviso", desde: sumarDias(HOY, -3, ZONA) });
    expect(alertas()[0].titulo).toBe("luz diaria por debajo de la que pide «Hoja de prueba 1»");
    expect(alertas()[0].mensaje).toContain("8,6 · 8,6 · 8,6");
    expect(alertas()[0].mensaje).toContain("estimado con el sensor de luz");
    expect(alertas()[0].mensaje).toContain("«Vegetativo» pide 12-16");
    // Un día sin datos ni la resuelve ni la repite; uno dentro, la resuelve.
    vuelta(m, sumarDias(HOY, 1, ZONA) + 60);
    expect(alertas().map((a) => a.estado)).toEqual(["activa"]);
    sembrarDia(1, 18);
    vuelta(m, sumarDias(HOY, 2, ZONA) + 60);
    expect(alertas().map((a) => a.estado)).toEqual(["resuelta"]);
  });

  it("un día incompleto en medio corta la cuenta", () => {
    guardarLamparas(id, { luz: MEDIDA }, db);
    for (const d of [-3, -2, -1]) sembrarDia(d, 12, d === -2 ? { hasta: sumarDias(HOY, -2, ZONA) + 15 * H } : {});
    cultivoCon({ min: 12, max: 16 });
    vuelta(motor(), HOY + 60);
    expect(alertas()).toHaveLength(0);
  });

  it("los días de antes de llegar el cultivo no cuentan", () => {
    guardarLamparas(id, { luz: MEDIDA }, db);
    for (const d of [-3, -2, -1]) sembrarDia(d, 12);
    cultivoCon({ min: 12, max: 16 }, sumarDias(HOY, -3, ZONA) + 9 * H);
    cultivoCon(null, undefined, "Sin rango");
    vuelta(motor(), HOY + 60);
    expect(alertas()).toHaveLength(0);
    vuelta(motor({ dliDias: 2 }), HOY + 60);
    expect(alertas()).toHaveLength(1);
    // Apagarla resuelve la que hubiera.
    vuelta(motor({ dliDias: null }), HOY + 120);
    expect(alertas()[0].estado).toBe("resuelta");
  });

  it("se puede callar y configurar", () => {
    expect(esReglaCallable("dli_fuera")).toBe(true);
    expect(configuracionAlertas({}).config.dliDias).toBe(3);
    expect(configuracionAlertas({ SETOPS_ALERTA_DLI_DIAS: "5" }).config.dliDias).toBe(5);
    expect(configuracionAlertas({ SETOPS_ALERTA_DLI_DIAS: "no" }).config.dliDias).toBeNull();
    expect(configuracionAlertas({ SETOPS_ALERTA_DLI_DIAS: "0" })).toMatchObject({ config: { dliDias: 3 }, avisos: [expect.any(String)] });
  });
});

describe("lo que pide la fase", () => {
  const FASE = { nombre: "Vegetativo", dias: null, temperatura: null, humedad: null, perfil: null, dli: { min: 12, max: 17 }, horas_luz: { min: 14, max: 16 }, fuente: "Ficha de prueba" } as FaseEspecie;
  const especie = (fases: FaseEspecie[]) => guardarEspecie({ nombre: "Hoja de prueba", cientifico: "", tipo: "planta", fases, notas: {} } as unknown as Parameters<typeof guardarEspecie>[0], null, db);

  it("se guarda, se lee y sale en la ficha con su unidad", () => {
    const [f] = especie([FASE]).fases;
    expect(f).toMatchObject({ dli: FASE.dli, horas_luz: FASE.horas_luz });
    expect(filasDeLimites(f).map((x) => [x.nombre, x.ideal])).toEqual([
      ["Luz diaria (DLI)", "12-17 mol·m⁻²·día⁻¹"],
      ["Horas de luz", "14-16 h"],
    ]);
  });
  it("no admite 25 h de luz", () => {
    const r = () => validarEspecie({ nombre: "X", cientifico: "", tipo: "planta", fases: [{ ...FASE, horas_luz: { min: 14, max: 25 } }], notas: {} } as never);
    expect(r).toThrow(/Las horas de luz.*de 0 a 24/);
  });
  it("el archivo con luz diaria es de la versión 3 y se vuelve a leer; sin ella, de la de antes", () => {
    const guardada = especie([FASE]);
    const a = archivoDeEspecies([guardada], db);
    expect(a.version).toBe(3);
    expect(JSON.stringify(leerArchivoEspecies(JSON.stringify(a), db))).toContain('"horas_luz":{"min":14,"max":16}');
    const conFases = (fases: FaseEspecie[]) => archivoDeEspecies([{ ...guardada, fases }], db).version;
    expect(conFases([{ ...FASE, dli: null, horas_luz: null }])).toBe(2);
    expect(conFases([{ ...FASE, dli: null, horas_luz: null, fuente: undefined }])).toBe(1);
  });
});
