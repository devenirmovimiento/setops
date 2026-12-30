// Compañeros de caja (src/lib/companeros.ts y src/lib/companeros-caja.ts): el cruce de los rangos,
// el veredicto con sus cifras, la propuesta de consignas y el aviso de un cambio de fase próximo
// que saca a un compañero de su límite crítico, en «Qué toca ahora» y en el calendario.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { eventosCalendario } from "@/lib/calendario";
import { convivencia, detalleConvivencia, proponerConsignas, textosDePropuesta, tituloConvivencia, type BasePropuesta, type Companero } from "@/lib/companeros";
import {
  DIAS_AVISO_COMPANERO,
  avisosDeCompaneros,
  baseDeCaja,
  companeroDeCultivo,
  companeroNuevo,
  companerosPorCaja,
  convivenciaCon,
  elementosCompaneros,
  rutaPropuesta,
} from "@/lib/companeros-caja";
import type { ConsignasPerfil } from "@/lib/consignas-formulario";
import { crearCultivo, sacarDeLaCaja } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import type { FaseEspecie } from "@/lib/especies";
import { guardarEspecie } from "@/lib/especies-propias";
import { guardarEstacion } from "@/lib/estaciones";
import { avisosDePerfilEnFase } from "@/lib/limites-especie";
import { guardarPerfil, validarPerfil } from "@/lib/perfiles";
import { cancelarProgramacion, programar } from "@/lib/programaciones";
import { colaQueToca } from "@/lib/que-toca";
import { vpd_kPa } from "@/lib/psicrometria";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const crit = (min: number | null, max: number | null) => ({ min, max, aguante_min: null });
const fase = (f: Partial<FaseEspecie>): FaseEspecie => ({ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, ...f });
const comp = (nombre: string, f: Partial<FaseEspecie>): Companero => ({ nombre, especie: nombre, fase: fase(f), falta: null });
const { humedad, co2, temperatura, renovacion } = CONSIGNAS_DE_FABRICA;
const BASE: BasePropuesta = { consignas: { humedad, co2, temperatura, renovacion }, noche: null };

const ORQUIDEA = comp("Orquídea", {
  temperatura: { min: 18, max: 26 },
  humedad: { min: 60, max: 75 },
  criticos: { temperatura: crit(13, 32), humedad: crit(40, 85) },
});
const HELECHO = comp("Helecho", {
  temperatura: { min: 16, max: 24 },
  humedad: { min: 70, max: 90 },
  criticos: { temperatura: crit(10, 30), humedad: crit(55, 98) },
});

/** La propuesta, comprobada: pasa la validación y no saca a nadie de su límite crítico. */
function propuesta(companeros: Companero[], base = BASE) {
  const p = proponerConsignas(convivencia(companeros), base);
  if (!p.ok) throw new Error(p.motivo);
  expect(validarPerfil(p.consignas).ok).toBe(true);
  for (const c of companeros) expect(avisosDePerfilEnFase(p, c.fase!, c.nombre)).toEqual([]);
  return p;
}

describe("el cruce", () => {
  it("dos especies cuyos ideales coinciden conviven, y la propuesta cae dentro", () => {
    const c = convivencia([ORQUIDEA, HELECHO]);
    expect(tituloConvivencia(c)).toBe("Conviven");
    expect(c.variables.map((v) => [v.magnitud, v.estado, v.cruce])).toEqual([
      ["temperatura", "ideal", { min: 18, max: 24 }],
      ["humedad", "ideal", { min: 70, max: 75 }],
    ]);
    expect(detalleConvivencia(c)).toBe("Temperatura: sus ideales coinciden entre 18 y 24 °C. Humedad: sus ideales coinciden entre 70 y 75 %.");
    const p = propuesta([ORQUIDEA, HELECHO]);
    expect(p.consignas.temperatura.objetivo_c).toBe(21);
    // Con su banda, tampoco se sale.
    const { objetivo_pct, banda_pct } = p.consignas.humedad;
    expect(objetivo_pct - banda_pct).toBeGreaterThanOrEqual(70);
    expect(objetivo_pct + banda_pct).toBeLessThanOrEqual(75);
    // Lo que el cruce no dice, de la base.
    expect(p.consignas.renovacion).toMatchObject({ periodo_s: 900, duracion_s: 60 });
    expect(p.noche).toBeNull();
  });

  it("si los ideales no coinciden pero todos aguantan, conviven forzando esa variable", () => {
    const seca = comp("Seca", { humedad: { min: 40, max: 50 }, criticos: { humedad: crit(30, 70) } });
    const c = convivencia([HELECHO, seca]);
    expect(tituloConvivencia(c)).toBe("Conviven forzando la humedad");
    expect(detalleConvivencia(c)).toBe("Humedad: «Helecho» prefiere 70-90 % y «Seca» prefiere 40-50 %; aguantan entre 55 y 70 %.");
    const { consignas } = propuesta([HELECHO, seca]);
    expect(consignas.humedad.objetivo_pct - consignas.humedad.banda_pct).toBeGreaterThanOrEqual(55);
    expect(consignas.humedad.objetivo_pct + consignas.humedad.banda_pct).toBeLessThanOrEqual(70);
  });

  it("dos incompatibles dicen qué variable lo impide y con qué cifras, y no hay propuesta", () => {
    const fria = comp("Fría", { temperatura: { min: 8, max: 14 }, criticos: { temperatura: crit(null, 18) } });
    const calida = comp("Cálida", { temperatura: { min: 24, max: 28 }, criticos: { temperatura: crit(20, null) } });
    const c = convivencia([fria, calida]);
    expect(c.veredicto).toBe("no");
    expect(detalleConvivencia(c)).toBe("Temperatura: «Cálida» no aguanta menos de 20 °C y «Fría» no aguanta más de 18 °C.");
    expect(proponerConsignas(c, BASE)).toEqual({ ok: false, motivo: expect.stringContaining("No conviven") });
  });

  it("un hueco más estrecho que la banda mínima de la caja no sirve", () => {
    const a = comp("A", { temperatura: { min: 10, max: 18 }, criticos: { temperatura: crit(5, 20.5) } });
    const b = comp("B", { temperatura: { min: 24, max: 28 }, criticos: { temperatura: crit(20, 35) } });
    const c = convivencia([a, b]);
    expect(c.veredicto).toBe("no");
    expect(detalleConvivencia(c)).toContain("menos de lo que la caja puede regular");
  });

  it("sin límite crítico no se da por hecho que aguanta: no se sabe", () => {
    const a = comp("A", { humedad: { min: 85, max: 95 } });
    const b = comp("B", { humedad: { min: 50, max: 60 } });
    const c = convivencia([a, b]);
    expect(tituloConvivencia(c)).toBe("No se sabe si conviven");
    expect(detalleConvivencia(c)).toContain("no se sabe hasta dónde aguantan «A» y «B»");
    expect(proponerConsignas(c, BASE).ok).toBe(false);
  });

  it("sin rangos en alguna especie lo dice, pero una incompatibilidad entre las demás manda", () => {
    const musgo: Companero = { nombre: "Musgo", especie: "", fase: null, falta: "su especie no está en el catálogo" };
    const c = convivencia([ORQUIDEA, musgo]);
    expect(c.veredicto).toBe("sin-datos");
    expect(detalleConvivencia(c)).toBe("«Musgo»: su especie no está en el catálogo.");
    const seca = comp("Seca", { humedad: { min: 20, max: 30 }, criticos: { humedad: crit(null, 45) } });
    expect(convivencia([HELECHO, seca, musgo]).veredicto).toBe("no");
  });

  it("dos fichas sin ninguna variable en común no dicen nada", () => {
    const c = convivencia([comp("A", { humedad: { min: 50, max: 60 } }), comp("B", { temperatura: { min: 20, max: 22 } })]);
    expect(c.veredicto).toBe("sin-datos");
    expect(c.faltan).toEqual(["Sus fichas no tienen ninguna variable en común"]);
  });

  it("con tres, el cruce es el de los tres", () => {
    const tercera = comp("Tercera", { temperatura: { min: 22, max: 28 }, criticos: { temperatura: crit(15, 35) } });
    const c = convivencia([ORQUIDEA, HELECHO, tercera]);
    expect(c.variables[0].cruce).toEqual({ min: 22, max: 24 });
    expect(c.variables[1].texto).toContain("(de «Tercera» no se sabe)");
    propuesta([ORQUIDEA, HELECHO, tercera]);
  });
});

describe("el VPD y la noche", () => {
  it("la propuesta busca la temperatura y la humedad que dejan el VPD en lo que aguantan", () => {
    const a = comp("A", { temperatura: { min: 18, max: 28 }, humedad: { min: 50, max: 90 }, criticos: { vpd: crit(null, 0.6) } });
    const b = comp("B", { temperatura: { min: 18, max: 28 }, humedad: { min: 50, max: 90 }, vpd: { min: 0.3, max: 0.5 } });
    const { consignas } = propuesta([a, b]);
    const v = vpd_kPa(consignas.temperatura.objetivo_c, consignas.humedad.objetivo_pct)!;
    expect(v).toBeGreaterThanOrEqual(0.3);
    expect(v).toBeLessThanOrEqual(0.5);
  });

  it("si ninguna pareja lo deja dentro, no conviven por el VPD", () => {
    const a = comp("A", { temperatura: { min: 26, max: 28 }, humedad: { min: 40, max: 50 }, criticos: { vpd: crit(null, 0.4) } });
    const b = comp("B", { temperatura: { min: 26, max: 28 }, humedad: { min: 40, max: 50 } });
    const c = convivencia([a, b]);
    expect(c.veredicto).toBe("no");
    expect(detalleConvivencia(c)).toMatch(/^VPD: con la temperatura y la humedad en las que coinciden sale entre 1,\d+ y 2,\d+ kPa, y «A» solo aguanta hasta 0,4 kPa\.$/);
  });

  it("una temperatura de noche distinta da una noche propia en la propuesta", () => {
    const a = comp("A", { temperatura: { min: 22, max: 26 }, temperatura_noche: { min: 14, max: 18 }, criticos: { temperatura: crit(10, 32) } });
    const b = comp("B", { temperatura: { min: 16, max: 25 }, criticos: { temperatura: crit(8, 32) } });
    const c = convivencia([a, b]);
    expect(c.variables.map((v) => [v.noche, v.cruce])).toEqual([
      [false, { min: 22, max: 25 }],
      [true, { min: 16, max: 18 }],
    ]);
    const p = propuesta([a, b]);
    expect(p.noche).toMatchObject({ activa: true, consignas: { temperatura: { objetivo_c: 17 } } });
    expect(p.consignas.temperatura.objetivo_c).toBeGreaterThanOrEqual(22);
  });
});

describe("la propuesta parte de la caja", () => {
  it("un lazo que no se regula sigue sin regularse, y el máximo se lleva a donde cabe o se quita", () => {
    const base: ConsignasPerfil = {
      humedad: { objetivo_pct: 50, banda_pct: 5, maxima_pct: 95 },
      co2: { maximo_ppm: 2000 },
      temperatura: { objetivo_c: 20, banda_c: 2, regular: false },
      renovacion: { periodo_s: 1800, duracion_s: 60 },
    };
    const { consignas } = propuesta([ORQUIDEA, HELECHO], { consignas: base, noche: null });
    expect(consignas.temperatura.regular).toBe(false);
    expect(consignas.humedad.maxima_pct).toBe(85);
    expect(consignas.co2.maximo_ppm).toBe(2000);
  });

  it("el CO₂ máximo es el del ideal más exigente", () => {
    const a = comp("A", { co2: { min: 400, max: 900 } });
    const b = comp("B", { co2: { min: 400, max: 1500 } });
    expect(propuesta([a, b]).consignas.co2.maximo_ppm).toBe(900);
  });

  it("si la caja no llega al hueco, lo dice", () => {
    const a = comp("A", { temperatura: { min: 34, max: 38 }, criticos: { temperatura: crit(33, 40) } });
    const p = proponerConsignas(convivencia([a, { ...a, nombre: "B" }]), BASE);
    expect(p).toEqual({ ok: false, motivo: "No hay propuesta: la caja no puede regular la temperatura donde coinciden (entre 34 y 38 °C)." });
  });

  it("todas las parejas de una rejilla de rangos dan una propuesta válida o un motivo", () => {
    let conPropuesta = 0;
    for (const t of [6, 12, 18, 24, 28]) {
      for (const h of [35, 55, 75, 92]) {
        for (const margen of [1, 4, 8]) {
          const a = comp("A", { temperatura: { min: t, max: t + 3 }, humedad: { min: h, max: h + 6 }, criticos: { temperatura: crit(t - margen, t + 3 + margen), humedad: crit(h - margen, Math.min(100, h + 6 + margen)) } });
          const p = proponerConsignas(convivencia([a, ORQUIDEA]), BASE);
          if (!p.ok) expect(p.motivo).not.toBe("");
          else {
            conPropuesta++;
            propuesta([a, ORQUIDEA]);
          }
        }
      }
    }
    expect(conPropuesta).toBeGreaterThan(10);
  });

  it("el nombre y la descripción caben en un perfil", () => {
    const largos = Array.from({ length: 8 }, (_, i) => comp(`${"x".repeat(70)}${i}`, {}));
    const t = textosDePropuesta(convivencia(largos), "c".repeat(80));
    expect(t.nombre.length).toBeLessThanOrEqual(60);
    expect(t.descripcion.length).toBeLessThanOrEqual(300);
  });
});

// ------------------------------------------------------------ con la base

const ZONA = "Europe/Madrid";
const DIA = 86_400;
const AHORA = Date.UTC(2026, 11, 1, 10, 0) / 1000;
let db: DatabaseSync;
let caja: number;
let otra: number;

const consignas = (t: number): ConsignasPerfil => ({
  humedad: { objetivo_pct: 72, banda_pct: 3 },
  co2: { maximo_ppm: 1000 },
  temperatura: { objetivo_c: t, banda_c: 1 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
});

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  const alta = (nombre: string, ip: string) => guardarEstacion(new EstacionSimulada({ nombre, aleatorio: () => 0.5 }).info(), ip, "manual", db).estacion.id;
  caja = alta("caja1", "10.0.0.8");
  otra = alta("caja2", "10.0.0.9");
  for (const c of [ORQUIDEA, HELECHO]) guardarEspecie({ nombre: c.nombre, cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: [c.fase!] }, null, db);
});
afterEach(() => db.close());

const cultivo = (nombre: string, especie: string, en = caja, dias = 10) =>
  crearCultivo(en, { nombre, especie, tipo: "planta", inicio: AHORA - dias * DIA }, db).id;

describe("en una caja", () => {
  it("cruza los que hay dentro, y con uno que llega o que aún no existe", () => {
    cultivo("Mi orquídea", "Orquídea");
    const fuera = cultivo("Mi helecho", "Helecho", otra);
    const dentro = companerosPorCaja(AHORA, ZONA, db);
    expect(convivenciaCon(dentro.get(caja))).toBeNull();
    expect(convivenciaCon(dentro.get(caja), companeroDeCultivo(fuera, AHORA, ZONA, db))?.veredicto).toBe("conviven");
    const nuevo = companeroNuevo({ nombre: "Nuevo", especie: "helecho", tipo: "planta" }, null, db);
    expect(convivenciaCon(dentro.get(caja), nuevo)?.veredicto).toBe("conviven");
    const libre = companeroNuevo({ nombre: "Nuevo", especie: "Algo raro", tipo: "planta" }, null, db);
    expect(convivenciaCon(dentro.get(caja), libre)?.faltan).toEqual(["«Nuevo»: su especie no está en el catálogo"]);
  });

  it("uno que pasa una fase fuera de la caja no cuenta", () => {
    cultivo("Mi orquídea", "Orquídea");
    const h = cultivo("Mi helecho", "Helecho", caja, 5);
    sacarDeLaCaja(h, AHORA, db);
    expect(convivenciaCon(companerosPorCaja(AHORA, ZONA, db).get(caja))).toBeNull();
  });

  it("la base es el perfil del que manda; si no, lo leído de la caja, y si no, lo de fábrica", () => {
    const o = cultivo("Mi orquídea", "Orquídea");
    expect(baseDeCaja(caja, AHORA, null, db).origen).toBe("los valores de fábrica");
    expect(baseDeCaja(caja, AHORA, CONSIGNAS_DE_FABRICA, db).consignas).not.toHaveProperty("tiempos_maximos");
    programar(o, { perfil: guardarPerfil("Templado", consignas(21), db).perfil.id, cuando: AHORA }, AHORA, db);
    expect(baseDeCaja(caja, AHORA + 1, null, db)).toMatchObject({ origen: expect.stringContaining("Templado"), consignas: { temperatura: { objetivo_c: 21 } } });
  });

  it("calcular la propuesta no escribe nada en la base", () => {
    cultivo("Mi orquídea", "Orquídea");
    cultivo("Mi helecho", "Helecho", caja, 5);
    const cambios = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
    const antes = cambios();
    const c = convivenciaCon(companerosPorCaja(AHORA, ZONA, db).get(caja))!;
    expect(proponerConsignas(c, baseDeCaja(caja, AHORA, null, db)).ok).toBe(true);
    elementosCompaneros(AHORA, ZONA, db);
    expect(cambios()).toBe(antes);
  });

  it("el enlace lleva lo que hace falta para volver a calcularla", () => {
    expect(rutaPropuesta(3)).toBe("/perfiles?panel=nuevo-perfil&convivencia=3");
    expect(rutaPropuesta(3, { cultivo: 7 })).toBe("/perfiles?panel=nuevo-perfil&convivencia=3&con=7");
    expect(rutaPropuesta(3, { nombre: "N", tipo: "planta", especie: "Helecho", fase: { nombre: "Brote", perfil: "propio:1" } })).toBe(
      "/perfiles?panel=nuevo-perfil&convivencia=3&con_nombre=N&con_tipo=planta&con_especie=Helecho&con_fase=Brote&con_perfil=propio%3A1",
    );
  });
});

describe("un cambio próximo del que manda", () => {
  let manda: number;
  let helecho: number;
  let frio: string;
  beforeEach(() => {
    manda = cultivo("Mi orquídea", "Orquídea");
    helecho = cultivo("Mi helecho", "Helecho", caja, 5);
    frio = guardarPerfil("Frío", consignas(9), db).perfil.id;
  });
  const enDias = (d: number, perfil = frio, id = manda) => programar(id, { perfil, cuando: AHORA + d * DIA }, AHORA, db);

  it("se avisa unos días antes en «Qué toca», con la variable y las cifras", () => {
    const p = enDias(8);
    expect(elementosCompaneros(AHORA, ZONA, db)).toEqual([]);
    const luego = AHORA + (8 - DIAS_AVISO_COMPANERO) * DIA + 60;
    const [e, ...mas] = elementosCompaneros(luego, ZONA, db);
    expect(mas).toEqual([]);
    expect(e).toMatchObject({ titulo: "«Mi helecho» quedará fuera de su límite crítico", gravedad: "aviso", caja: { id: caja, nombre: "caja1" } });
    expect(e.detalle).toContain("«Mi orquídea», que manda en la caja, pasa al perfil «Frío»");
    expect(e.detalle).toContain("puede bajar a 8 °C (consigna 9 ± 1 °C) y su límite crítico mínimo es 10 °C");
    expect(colaQueToca({ cajas: [], tareas: [], inicioHoy_s: 0, sistema: [e] })).toEqual([e]);
    cancelarProgramacion(p.id, undefined, db);
    expect(elementosCompaneros(luego, ZONA, db)).toEqual([]);
  });

  it("no avisa si el perfil nuevo lo aguanta, si el que cambia no manda o si el cambio ya ha pasado", () => {
    enDias(2, guardarPerfil("Templado", consignas(20), db).perfil.id);
    enDias(2, frio, helecho);
    expect(avisosDeCompaneros(AHORA, AHORA + 30 * DIA, ZONA, db)).toEqual([]);
    enDias(3);
    expect(avisosDeCompaneros(AHORA, AHORA + 30 * DIA, ZONA, db)).toHaveLength(1);
    expect(avisosDeCompaneros(AHORA + 4 * DIA, AHORA + 30 * DIA, ZONA, db)).toEqual([]);
  });

  it("no avisa por uno que está fuera de la caja", () => {
    enDias(3);
    sacarDeLaCaja(helecho, AHORA, db);
    expect(avisosDeCompaneros(AHORA, AHORA + 30 * DIA, ZONA, db)).toEqual([]);
  });

  it("sale en el calendario, de unos días antes al día del cambio, también si cae en el periodo siguiente", () => {
    const p = enDias(8);
    const ver = (desde: number, hasta: number) =>
      eventosCalendario(desde, hasta, { zona: ZONA, ahora_s: AHORA, db, mantenimiento: () => [], filtro: { tipos: ["fase"] } }).filter((e) => e.clase === "companero");
    const [e] = ver(AHORA, AHORA + 30 * DIA);
    expect(e).toMatchObject({ uid: `companero-${p.id}-${helecho}`, cultivo_id: helecho, estacion_id: caja, estado: "prevision" });
    expect(Math.round((e.hasta_dia_s - e.dia_s) / DIA)).toBe(DIAS_AVISO_COMPANERO);
    expect(ver(AHORA, AHORA + 5 * DIA)).toHaveLength(1);
    expect(ver(AHORA + 10 * DIA, AHORA + 20 * DIA)).toEqual([]);
  });
});
