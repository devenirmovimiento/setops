// La luz regulada por PWM con amanecer gradual, su corte por temperatura y la potencia propia de
// cada ventilador (docs/api.md, capacidades `luz_regulable` y `potencia_propia`, firmware 0.34.0):
// la validación, el reparto de los 4 canales PWM, el simulador, los formularios, una caja de
// firmware anterior y cómo lo cuenta la web.

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SeccionFunciones } from "@/app/componentes/seccion-funciones";
import { potenciaMedia, vaRegulada } from "@/lib/actividad";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { MAX_PWM, combinarModelo, modeloDeEstacion, modeloDeFabrica, pruebaMaximaFuncion_s, salidasConPwm, type AlcanceComposicion } from "@/lib/api-estacion/composicion";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { FUNCIONES_DE_FABRICA, LUZ_REGULABLE_DE_FABRICA, brilloLuzPct, combinarFunciones } from "@/lib/api-estacion/funciones";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { CAPACIDADES, type EstadoActuador, type FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { erroresDeValores, leerFormularioCompleto, modeloDeValores, valoresCompletosDesde } from "@/lib/composicion-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { contextoDe, explicarActuador } from "@/lib/explicacion";
import { leerGrupoFunciones, valoresFuncionesDe } from "@/lib/funciones-formulario";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";

const REGULABLES: FuncionesEstacion = {
  ...FUNCIONES_DE_FABRICA,
  luz: { ...FUNCIONES_DE_FABRICA.luz, ...LUZ_REGULABLE_DE_FABRICA },
  potencias: { aire: 100, extractor: 100 },
};
const ALCANCE = { pines: true, extras: true, regulables: true, funciones: ["humedad", "extraccion", "calor", "luz", "recirculacion", "rellenado"] } as AlcanceComposicion;

const MOSFET = { conmutador: "mosfet", activoBajo: false } as const;
const LUZ = { id: "luz_1", funcion: "luz", pin: 13, ...MOSFET, pidePwm: true } as const;
const FOCO = { id: "foco", funcion: "luz", pin: 14, conmutador: "rele", calienta: true } as const;
const AIRE = { id: "aire", funcion: "recirculacion", pin: 16, ...MOSFET, pidePwm: true } as const;

/** Mediodía en Madrid, dentro del horario de fábrica (08:00 a 20:00). */
const MEDIODIA = Date.UTC(2026, 11, 7, 11, 0, 0);

function caja(opciones: Partial<OpcionesSimulador> = {}, hora = MEDIODIA): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, salidasExtra: [LUZ, FOCO, AIRE], ...opciones });
  e.reloj.poner(horaDeLaWeb(hora, "Europe/Madrid"), e.uptime_s);
  return e;
}
/** Avanza con esa temperatura clavada y devuelve los actuadores. */
function con(e: EstacionSimulada, temperatura_c: number, segundos = 10): Record<string, EstadoActuador> {
  for (let i = 0; i < segundos; i++) {
    e.temperatura_c = temperatura_c;
    e.paso(1);
  }
  return e.estado().actuadores;
}

describe("brillo y rampa", () => {
  const luz = { encender_min: 480, apagar_min: 1200, brillo_pct: 60, rampa_min: 30, corte_c: 35 };
  const a = (h: number, m: number, s = 0) => brilloLuzPct(luz, h * 3600 + m * 60 + s);

  it("sube al amanecer, se queda en el brillo de día y baja al atardecer", () => {
    expect([a(7, 59, 59), a(8, 0), a(8, 15), a(8, 30), a(14, 0), a(19, 45), a(20, 0)]).toEqual([0, 1, 30, 60, 60, 30, 0]);
  });

  it("una rampa que no cabe se queda en media luz por lado, y sin rampa va directa", () => {
    const corta = { ...luz, apagar_min: 490 };
    expect(brilloLuzPct(corta, 485 * 60)).toBe(60);
    expect(brilloLuzPct(corta, 480 * 60 + 150)).toBe(30);
    expect(brilloLuzPct({ ...luz, rampa_min: 0 }, 480 * 60)).toBe(60);
  });
});

describe("PUT /api/funciones", () => {
  const motivos = (cuerpo: unknown, f = REGULABLES) => {
    const r = combinarFunciones(f, cuerpo, 600);
    return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
  };

  it("acepta brillo, rampa, corte y potencias dentro de su rango", () => {
    const r = combinarFunciones(REGULABLES, { luz: { brillo_pct: 60, rampa_min: 45, corte_c: 30 }, potencias: { aire: 45 } }, 600);
    expect(r).toMatchObject({ ok: true, funciones: { luz: { brillo_pct: 60, rampa_min: 45, corte_c: 30 }, potencias: { aire: 45, extractor: 100 } } });
  });

  it("el corte no pasa de 35 °C, y rechaza lo que no vale", () => {
    expect(motivos({ luz: { corte_c: 36 } })).toEqual(["luz.corte_c: debe estar entre 20 y 35"]);
    expect(motivos({ luz: { brillo_pct: 0 } })).toEqual(["luz.brillo_pct: debe estar entre 5 y 100"]);
    expect(motivos({ luz: { rampa_min: 121 } })).toEqual(["luz.rampa_min: debe estar entre 0 y 120"]);
    expect(motivos({ potencias: { aire: 42 } })).toEqual(["potencias.aire: debe ser un entero entre 30 y 100, múltiplo de 5"]);
    expect(motivos({ potencias: { ventilador: 50 } })[0]).toMatch(/^potencias.ventilador: no es un ventilador añadido/);
  });

  it("para un firmware anterior son campos desconocidos", () => {
    expect(motivos({ luz: { brillo_pct: 60 }, potencias: { aire: 45 } }, FUNCIONES_DE_FABRICA)).toHaveLength(2);
  });
});

describe("reparto de los canales PWM", () => {
  const combinar = (salidas: Record<string, unknown>) => combinarModelo(modeloDeFabrica(), { salidas }, ALCANCE);
  const mosfet = (funcion: string, pin: number, mas = {}) => ({ funcion, pin, conmutador: "mosfet", pide_pwm: true, ...mas });

  it("un relé, un SSR o un activo a nivel bajo no reciben PWM aunque lo pidan", () => {
    const r = combinar({
      l1: { funcion: "luz", pin: 13, conmutador: "rele", pide_pwm: true },
      l2: { funcion: "luz", pin: 14, conmutador: "ssr", pide_pwm: true },
      l3: mosfet("luz", 16, { activo_bajo: true }),
      l4: mosfet("luz", 17),
    });
    expect(r.ok && salidasConPwm(r.modelo)).toEqual(["l4"]);
  });

  it("la quinta que lo pide se rechaza diciendo cuáles son, y vale si una lo suelta", () => {
    const cinco = {
      ventilador: { conmutador: "mosfet", activo_bajo: false },
      l1: mosfet("luz", 13),
      l2: mosfet("luz", 14),
      a1: mosfet("recirculacion", 16),
      a2: mosfet("extraccion", 17),
    };
    const r = combinar(cinco);
    expect(r).toMatchObject({ ok: false, detalles: [{ campo: "salidas" }] });
    expect(!r.ok && r.detalles[0].motivo).toMatch(/como mucho 4 .* lo piden 5 \(ventilador, l1, l2, a1, a2\): pon pide_pwm a false/);
    const bien = combinar({ ...cinco, a2: { ...cinco.a2, pide_pwm: false } });
    expect(bien.ok && salidasConPwm(bien.modelo)).toHaveLength(MAX_PWM);
  });

  it("solo se regulan ventiladores y luces, y solo una luz calienta", () => {
    expect(combinar({ atomizador_a: { pide_pwm: true } }).ok).toBe(false);
    expect(combinar({ aire: mosfet("recirculacion", 16, { calienta: true }) }).ok).toBe(false);
  });
});

describe("el simulador", () => {
  it("la luz con MOSFET va a su brillo; la del relé, todo o nada", () => {
    const e = caja();
    e.funciones.luz.brillo_pct = 60;
    const a = con(e, 21);
    expect(a.luz_1).toMatchObject({ encendido: true, motivo: "horario", potencia_pct: 60 });
    expect(a.foco).toMatchObject({ encendido: true, motivo: "horario" });
    expect(a.foco.potencia_pct ?? 100).toBe(100);
  });

  it("por encima del corte se apagan todas, lo cuenta y vuelven 2 °C por debajo", () => {
    const e = caja();
    e.funciones.luz.corte_c = 28;
    expect(con(e, 27.5).luz_1.encendido).toBe(true);
    const a = con(e, 29);
    for (const id of ["luz_1", "foco"]) expect(a[id]).toMatchObject({ encendido: false, motivo: "sobretemperatura" });
    expect(e.estado().fallos.filter((f) => f.codigo === "sobretemperatura").map((f) => f.sensor)).toEqual(["luz_1", "foco"]);
    expect(con(e, 26.8).luz_1.encendido).toBe(false);
    // También en la pausa de mantenimiento, que no apaga la luz.
    e.pausar(600);
    expect(con(e, 26.8).luz_1.encendido).toBe(false);
    e.reanudar();
    expect(con(e, 25, 60).luz_1).toMatchObject({ encendido: true, motivo: "horario" });
    expect(e.estado().fallos).toEqual([]);
  });

  it("con el SHT45 caído se apaga el foco que calienta y sigue la tira; el corte nunca enciende", () => {
    const e = caja();
    con(e, 21);
    e.fallar("sht45", true);
    let a = con(e, 21);
    expect(a.foco).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(a.luz_1.encendido).toBe(true);
    // Fuera de su horario no enciende, haga el frío que haga.
    a = con(caja({}, MEDIODIA - 6 * 3600_000), 10);
    expect(a.luz_1).toMatchObject({ encendido: false, motivo: "fuera_de_horario" });
  });

  it("la luz encendida calienta la caja, y más el foco", () => {
    const calor = (salidasExtra: OpcionesSimulador["salidasExtra"]) => {
      const e = caja({ salidasExtra, conCalentador: false });
      e.temperatura_c = 21;
      for (let i = 0; i < 300; i++) e.paso(1);
      return e.temperatura_c;
    };
    const [sin, tira, foco] = [calor([]), calor([LUZ]), calor([FOCO])];
    expect(tira).toBeGreaterThan(sin);
    expect(foco).toBeGreaterThan(tira);
  });

  it("al actualizar, la potencia única pasa a todos los ventiladores; cada uno se cambia por su cuenta", () => {
    const carpeta = mkdtempSync(join(tmpdir(), "setops-potencias-"));
    try {
      const archivos = { archivoAjustes: join(carpeta, "ajustes.json"), archivoFunciones: join(carpeta, "funciones.json") };
      const vieja = caja({ ...archivos, sinLuzRegulable: true });
      vieja.aplicarAjustes({ ...vieja.ajustes, ventilador_potencia_pct: 70 });
      expect(vieja.funciones).not.toHaveProperty("potencias");
      const e = caja(archivos);
      expect(e.funciones.potencias).toEqual({ aire: 70 });
      e.funciones.potencias = { aire: 40 };
      expect(e.ajustes.ventilador_potencia_pct).toBe(70);
      expect(con(e, 21, 5).aire).toMatchObject({ encendido: true, potencia_pct: 40 });
    } finally {
      rmSync(carpeta, { recursive: true });
    }
  });

  it("por HTTP anuncia y guarda; una caja anterior ni lo dice ni lo admite", async () => {
    const sim = await arrancarSimulador({ nombre: "a", host: "127.0.0.1", reloj: false, salidasExtra: [LUZ, AIRE] });
    const vieja = await arrancarSimulador({ nombre: "b", host: "127.0.0.1", reloj: false, salidasExtra: [LUZ, AIRE], sinLuzRegulable: true });
    try {
      const c = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      const f = await c.cambiarFunciones({ luz: { brillo_pct: 55, rampa_min: 20 }, potencias: { aire: 45 } });
      expect(f).toMatchObject({ luz: { brillo_pct: 55, rampa_min: 20, corte_c: 35 }, potencias: { aire: 45 } });
      expect((await c.composicion()).salidas.luz_1).toMatchObject({ pwm: true, pide_pwm: true, calienta: false });
      const v = new ClienteEstacion(`127.0.0.1:${vieja.puerto}`);
      const { capacidades } = await v.info();
      expect(capacidades).not.toContain(CAPACIDADES.luz_regulable);
      expect(capacidades).not.toContain(CAPACIDADES.potencia_propia);
      expect(await v.funciones()).not.toHaveProperty("potencias");
      expect((await v.funciones()).luz).not.toHaveProperty("brillo_pct");
      expect((await v.composicion()).salidas.luz_1).not.toHaveProperty("pide_pwm");
      await expect(v.cambiarFunciones({ luz: { brillo_pct: 55 } })).rejects.toMatchObject({ estadoHttp: 422 });
    } finally {
      await sim.parar();
      await vieja.parar();
    }
  });

  it("un firmware anterior no pierde la composición, y al volver siguen el PWM y el foco", () => {
    const carpeta = mkdtempSync(join(tmpdir(), "setops-luz-"));
    try {
      const archivoComposicion = join(carpeta, "composicion.json");
      const nueva = new EstacionSimulada({ nombre: "a", archivoComposicion });
      const r = combinarModelo(
        nueva.modelo,
        { salidas: { luz_1: { funcion: "luz", pin: 13, conmutador: "mosfet", pide_pwm: true }, foco: { funcion: "luz", pin: 14, calienta: true } } },
        ALCANCE,
      );
      if (!r.ok) throw new Error(JSON.stringify(r.detalles));
      nueva.aplicarModelo(r.modelo);
      const vieja = new EstacionSimulada({ nombre: "a", archivoComposicion, sinLuzRegulable: true });
      expect(vieja.modelo.salidas.map((s) => s.id)).toEqual(expect.arrayContaining(["luz_1", "foco"]));
      expect(salidasConPwm(vieja.modelo)).not.toContain("luz_1");
      const vuelta = new EstacionSimulada({ nombre: "a", archivoComposicion }).modelo.salidas;
      expect(vuelta.find((s) => s.id === "luz_1")?.pidePwm).toBe(true);
      expect(vuelta.find((s) => s.id === "foco")?.calienta).toBe(true);
    } finally {
      rmSync(carpeta, { recursive: true });
    }
  });
});

describe("pruebas de salidas", () => {
  it("una luz que calienta, 5 s como mucho, como todo lo que calienta", () => {
    expect([pruebaMaximaFuncion_s("luz"), pruebaMaximaFuncion_s("luz", true), pruebaMaximaFuncion_s("calor")]).toEqual([10, 5, 5]);
  });

  it("el corte manda también en la prueba", () => {
    const e = caja();
    expect(con(e, 36).luz_1.motivo).toBe("sobretemperatura");
    expect(e.probar("luz_1", 5)).toMatchObject({ activa: true });
    expect(con(e, 36, 2).luz_1).toMatchObject({ encendido: false, motivo: "sobretemperatura" });
  });
});

describe("los formularios", () => {
  it("la luz y las potencias mandan solo lo tocado y dicen lo que no vale", () => {
    const v = valoresFuncionesDe(REGULABLES);
    expect(v.luz).toMatchObject({ brillo: "100", rampa: "0", corte: "35" });
    expect(leerGrupoFunciones("luz", { ...v.luz, brillo: "60" }, REGULABLES)).toMatchObject({ ok: true, cambio: { luz: { brillo_pct: 60 } } });
    expect(leerGrupoFunciones("luz", { ...v.luz, corte: "40" }, REGULABLES)).toMatchObject({ ok: false, detalles: [{ campo: "luz.corte_c" }] });
    expect(leerGrupoFunciones("potencias", { ...v.potencias, aire: "45" }, REGULABLES)).toMatchObject({ ok: true, cambio: { potencias: { aire: 45 } } });
    expect(leerGrupoFunciones("potencias", { ...v.potencias, aire: "42" }, REGULABLES)).toMatchObject({ ok: false, detalles: [{ campo: "potencias.aire" }] });
  });

  it("la sección los ofrece solo si la caja los tiene", () => {
    const e = caja();
    e.paso(1);
    const { estacion } = guardarEstacion(e.info(), "10.0.0.9", "manual", db);
    const html = (funciones: FuncionesEstacion) =>
      renderToStaticMarkup(createElement(SeccionFunciones, { estacion, estado: e.estado(), funciones, consignas: CONSIGNAS_DE_FABRICA }));
    const nueva = html(e.funciones);
    for (const id of ["luz-brillo", "luz-rampa", "luz-corte", "potencia-aire"]) expect(nueva).toContain(`id="${id}"`);
    const vieja = html(FUNCIONES_DE_FABRICA);
    expect(vieja).toContain('id="luz-encender"');
    expect(vieja).not.toMatch(/luz-brillo|potencia-aire/);
  });

  it("la composición lee las casillas solo con su marca, y a una caja anterior no le manda nada", async () => {
    const sim = await arrancarSimulador({ nombre: "a", host: "127.0.0.1", reloj: false, salidasExtra: [LUZ] });
    try {
      const c = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).composicion();
      const actual = modeloDeEstacion(c);
      const leer = (campos: Record<string, string>) => {
        const datos = new FormData();
        for (const [k, v] of Object.entries(campos)) datos.set(k, v);
        return leerFormularioCompleto(datos, actual)!.modelo.salidas.find((s) => s.id === "luz_1")!;
      };
      expect(leer({}).pidePwm).toBe(true);
      expect(leer({ hay_pide_pwm_luz_1: "1", hay_calienta_luz_1: "1", calienta_luz_1: "on" })).toMatchObject({ pidePwm: false, calienta: true });

      // Un extractor nuevo sin tocar su casilla: ni error ni `pide_pwm`, con la capacidad y sin ella.
      const v = valoresCompletosDesde(c);
      v.nueva = { ...v.nueva, id: "extractor", funcion: "extraccion", pin: 16 };
      expect(modeloDeValores(v).salidas.at(-1)).not.toHaveProperty("pidePwm");
      const { regulables: _, ...anterior } = ALCANCE;
      void _;
      expect(erroresDeValores(actual, v, anterior)).toEqual([]);
      expect(erroresDeValores(actual, v, ALCANCE)).toEqual([]);
    } finally {
      await sim.parar();
    }
  });
});

let db: DatabaseSync;
beforeEach(() => void (db = abrirBaseDeDatos(":memory:")));
afterEach(() => db.close());

describe("lo que cuenta la web", () => {
  it("«Ahora» dice el brillo, la rampa, el corte y por qué se apaga el foco", () => {
    const e = caja({}, MEDIODIA - 4 * 3600_000 + 15 * 60_000);
    Object.assign(e.funciones.luz, { brillo_pct: 60, rampa_min: 30, corte_c: 28 });
    const frase = (id: string) => {
      const s = e.estado();
      return explicarActuador(id, s.actuadores[id], contextoDe(s, CONSIGNAS_DE_FABRICA, e.funciones));
    };
    con(e, 21);
    expect(frase("luz_1").frase).toMatch(/dentro de su horario .*, al 30 % \(amanece o atardece: de día va al 60 %\)/);
    con(e, 29);
    expect(frase("luz_1")).toMatchObject({ tono: "alerta", frase: expect.stringMatching(/ha pasado de 28 °C; vuelve sola al bajar a 26 °C/) });
    con(e, 21, 60);
    e.fallar("sht45", true);
    con(e, 21);
    expect(frase("foco")).toMatchObject({ tono: "alerta", frase: expect.stringMatching(/foco que calienta y falla el SHT45/) });
  });

  it("alerta del corte cuando dura, con su regla y no como sensor caído, y se resuelve", () => {
    const e = caja({ salidasExtra: [LUZ] });
    const { estacion } = guardarEstacion(e.info(), "10.0.0.9", "manual", db);
    con(e, 36);
    let reloj = Date.UTC(2026, 11, 7, 11);
    const vivo: EstadoVivo = {
      estacionId: estacion.id,
      estado: e.estado(),
      consignas: CONSIGNAS_DE_FABRICA,
      ultimaRespuesta: reloj,
      consignasLeidas: null,
      ultimoIntento: reloj,
      error: null,
      avisoGrave: null,
    };
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const pasan = (minutos: number, temperatura_c: number) => {
      for (let i = 0; i < minutos * 2; i++) {
        con(e, temperatura_c, 30);
        reloj += 30_000;
        vivo.estado = e.estado();
        vivo.ultimaRespuesta = vivo.ultimoIntento = reloj;
        motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      }
      return alertasActivas(estacion.id, db);
    };
    const de = (activas: ReturnType<typeof pasan>) => activas.filter((a) => a.regla === "luz_cortada" || a.regla === "fallo_sensor");
    expect(de(pasan(5, 36))).toEqual([]);
    const activas = de(pasan(10, 36));
    expect(activas).toHaveLength(1);
    expect(activas[0]).toMatchObject({ regla: "luz_cortada", clave: "luz_1", gravedad: "aviso" });
    expect(de(pasan(5, 25))).toEqual([]);
  });

  it("la actividad enseña la potencia media solo de lo que ha ido regulado", () => {
    expect(potenciaMedia({ encendido_s: 3600, carga_s: 2160 })).toBeCloseTo(0.6);
    expect(vaRegulada({ encendido_s: 3600, carga_s: 2160 })).toBe(true);
    expect(vaRegulada({ encendido_s: 3600, carga_s: 3600 })).toBe(false);
    expect(potenciaMedia({ encendido_s: 0, carga_s: 0 })).toBeNull();
  });
});
