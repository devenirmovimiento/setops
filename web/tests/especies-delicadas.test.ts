// Las especies de clima delicado que vienen de serie (src/lib/especies.ts, `ESPECIES_DELICADAS`):
// cada cifra de la ficha dice su fuente y la sigla está en la tabla del README; sus perfiles, de
// día y de noche, pasan la validación de consignas y valen, con su recorte, en una caja cuyo
// firmware no regula por VPD; sus recetas son válidas, y cada una se puede empezar con el
// asistente y llevar en una caja (simulada) hasta su última fase: el reposo de la carnívora, fuera
// de la caja, y la planta que sale del frasco, bajando la humedad un paso al día.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSIGNAS_DE_FABRICA, RANGOS, avisoSinVpd, cambioParaCaja, combinarYValidar, porVpd, sinVpd, tieneVpd } from "@/lib/api-estacion/consignas";
import { camposAsistente, cajasAsistente, leerAsistente, recetaPropuesta, resolverPaso } from "@/lib/asistente-cultivo";
import { buscarCultivo, estanciasDe, listarCultivos } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { ESPECIES, ESPECIES_DELICADAS, textoDeEspecie, type Especie } from "@/lib/especies";
import { guardarEstacion } from "@/lib/estaciones";
import { avisosDePerfilEnFase } from "@/lib/limites-especie";
import { faltasDeCaja } from "@/lib/necesidades-receta";
import { PERFILES_DELICADAS, PERFILES_PREDEFINIDOS, listarPerfiles, validarPerfil, validarVarianteNoche, type Perfil } from "@/lib/perfiles";
import { PIEZAS_COMPLETAS } from "@/lib/piezas-caja";
import { Planificador, listarProgramaciones } from "@/lib/programaciones";
import { RECETAS_PREDEFINIDAS, crearCultivoConReceta, listarRecetas, validarReceta, type Receta } from "@/lib/recetas";
import { instanteLocal } from "@/lib/zona-horaria";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirige a ${url}`);
  },
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
const el = (anio: number, mes: number, dia: number, hora = 9) => instanteLocal(anio, mes, dia, hora, ZONA);

const perfil = (id: string | null): Perfil => PERFILES_PREDEFINIDOS.find((p) => p.id === id)!;
const receta = (e: Especie): Receta => RECETAS_PREDEFINIDAS.find((r) => r.id === e.receta)!;
const especie = (clave: string): Especie => ESPECIES_DELICADAS.find((e) => e.clave === clave)!;
/** Las consignas de un perfil: las de día y, si tiene noche, las de noche. */
const consignasDe = (p: Perfil) => [p.consignas, ...(p.noche ? [p.noche.consignas] : [])];
/** Una caja con firmware anterior al 0.47.0: no regula por VPD. */
const ANTERIOR = sinVpd(CONSIGNAS_DE_FABRICA);

describe("el catálogo", () => {
  it("son al menos seis, con una orquídea, una carnívora con reposo, una in vitro y una seta exigente que no es el enoki", () => {
    expect(ESPECIES_DELICADAS.length).toBeGreaterThanOrEqual(6);
    expect(ESPECIES_DELICADAS.map((e) => e.clave)).toEqual(["cordyceps", "phalaenopsis", "masdevallia", "nepenthes-altura", "culantrillo", "dionaea", "cactus-semilla", "in-vitro"]);
    for (const e of ESPECIES_DELICADAS) expect(ESPECIES, e.clave).toContain(e);
    expect(especie("cordyceps").tipo).toBe("seta");
    expect(receta(especie("dionaea")).fases.some((f) => f.clase === "reposo" && f.fuera)).toBe(true);
    expect(receta(especie("in-vitro")).fases.some((f) => f.aclimatar_dias)).toBe(true);
    // Lo que la evaluación dice que la caja no mantiene no viene de serie.
    const nombres = ESPECIES.map((e) => `${e.nombre} ${e.cientifico}`.toLowerCase()).join(" | ");
    for (const fuera of ["enoki", "flammulina", "hymenophyllum", "pepino"]) expect(nombres).not.toContain(fuera);
  });

  it("cada fase con cifras dice su fuente, y cada sigla está en la tabla del README", () => {
    const readme = readFileSync(join(__dirname, "..", "README.md"), "utf8");
    const tabla = readme.slice(readme.indexOf("**Fuentes de los valores de especies delicadas.**"));
    expect(tabla.length).toBeGreaterThan(100);
    const siglas = new Set<string>();
    for (const e of ESPECIES_DELICADAS) {
      for (const f of e.fases) {
        const conCifras = [f.dias, f.temperatura, f.temperatura_noche, f.humedad, f.vpd, f.co2, f.dli, f.horas_luz].some((r) => r != null) || f.criticos !== undefined;
        if (conCifras) expect(f.fuente, `${e.nombre}, ${f.nombre}`).toMatch(/[A-Z]{2,5}-[A-Z]\b/);
        for (const s of f.fuente?.match(/\b[A-Z]{2,5}-[A-Z]\b/g) ?? []) siglas.add(s);
      }
      expect(e.notas.luz, e.clave).toBeTruthy();
      expect(e.notas.dificultad, e.clave).toBeTruthy();
      expect(e.notas.otras, e.clave).toBeTruthy();
    }
    expect(siglas.size).toBeGreaterThan(15);
    for (const s of siglas) expect(tabla, s).toContain(`| ${s} |`);
  });

  it("el ideal y el crítico de cada fase son coherentes, y el perfil sugerido cae dentro del ideal", () => {
    for (const e of ESPECIES_DELICADAS) {
      for (const f of e.fases) {
        const donde = `${e.nombre}, ${f.nombre}`;
        for (const r of [f.dias, f.temperatura, f.temperatura_noche, f.humedad, f.vpd, f.dli, f.horas_luz]) if (r) expect(r.min, donde).toBeLessThanOrEqual(r.max);
        const t = f.criticos?.temperatura;
        if (t && f.temperatura) {
          const ideal = [f.temperatura, ...(f.temperatura_noche ? [f.temperatura_noche] : [])];
          if (t.min !== null) expect(t.min, donde).toBeLessThanOrEqual(Math.min(...ideal.map((r) => r.min)));
          if (t.max !== null) expect(t.max, donde).toBeGreaterThanOrEqual(Math.max(...ideal.map((r) => r.max)));
        }
        if (f.perfil === null) continue;
        const p = perfil(f.perfil);
        expect(p, donde).toBeDefined();
        // Ningún perfil deja pasar la caja del límite crítico de su fase, ni de día ni de noche.
        expect(avisosDePerfilEnFase(p, f, e.nombre), donde).toEqual([]);
        const dia = p.consignas;
        if (f.temperatura && dia.temperatura.regular !== false) {
          expect(dia.temperatura.objetivo_c, donde).toBeGreaterThanOrEqual(f.temperatura.min);
          expect(dia.temperatura.objetivo_c, donde).toBeLessThanOrEqual(f.temperatura.max);
        }
        if (f.humedad && dia.humedad.regular !== false) {
          expect(dia.humedad.objetivo_pct, donde).toBeGreaterThanOrEqual(f.humedad.min);
          expect(dia.humedad.objetivo_pct, donde).toBeLessThanOrEqual(f.humedad.max);
        }
        if (f.temperatura_noche && p.noche) {
          expect(p.noche.consignas.temperatura.objetivo_c, donde).toBeGreaterThanOrEqual(f.temperatura_noche.min);
          expect(p.noche.consignas.temperatura.objetivo_c, donde).toBeLessThanOrEqual(f.temperatura_noche.max);
        }
      }
    }
  });
});

describe("los perfiles", () => {
  it("todos se usan en una receta y en una ficha", () => {
    const enRecetas = new Set(RECETAS_PREDEFINIDAS.flatMap((r) => r.fases.map((f) => f.perfil)));
    const enFichas = new Set(ESPECIES_DELICADAS.flatMap((e) => e.fases.map((f) => f.perfil)));
    for (const p of PERFILES_DELICADAS) expect([enRecetas.has(p.id), enFichas.has(p.id)], p.id).toEqual([true, true]);
  });

  it("de día y de noche pasan la validación de consignas, sin salirse de ningún rango ni pedir menos de 8 °C", () => {
    for (const p of PERFILES_DELICADAS) {
      for (const c of consignasDe(p)) {
        expect(validarPerfil(c), p.id).toEqual({ ok: true, consignas: c });
        expect(combinarYValidar(CONSIGNAS_DE_FABRICA, cambioParaCaja(CONSIGNAS_DE_FABRICA, c)).ok, p.id).toBe(true);
        expect(c.temperatura.objetivo_c, p.id).toBeGreaterThanOrEqual(Math.max(8, RANGOS.temperatura.objetivo_c.min));
        expect(c.temperatura.objetivo_c, p.id).toBeLessThanOrEqual(RANGOS.temperatura.objetivo_c.max);
        // Ninguno enriquece con CO₂ ni regula el suyo: no hay cifra con fuente.
        expect(c.co2.regular, p.id).toBe(false);
        expect(c.co2.minimo_ppm ?? null, p.id).toBeNull();
      }
      if (p.noche) {
        // La noche es la de la fuente: activa, más fresca que el día y desde que se apaga la luz.
        expect(p.noche.activa, p.id).toBe(true);
        expect(p.noche.consignas.temperatura.objetivo_c, p.id).toBeLessThan(p.consignas.temperatura.objetivo_c);
        expect(validarVarianteNoche({ ...p.noche, dia_desde: p.noche.dia_desde_min, noche_desde: p.noche.noche_desde_min }).ok, p.id).toBe(true);
        expect(p.luz, p.id).toMatchObject({ encender_min: p.noche.dia_desde_min, apagar_min: p.noche.noche_desde_min });
      }
    }
  });

  it("en una caja que no regula por VPD se recortan a su humedad relativa, y siguen valiendo", () => {
    expect(tieneVpd(ANTERIOR)).toBe(false);
    const porVpdDeSerie: string[] = [];
    for (const p of PERFILES_DELICADAS) {
      for (const c of consignasDe(p)) {
        const recortado = cambioParaCaja(ANTERIOR, c);
        expect(recortado.humedad, p.id).not.toHaveProperty("modo");
        expect(recortado.humedad, p.id).not.toHaveProperty("vpd_objetivo_kpa");
        expect(recortado.humedad?.objetivo_pct, p.id).toBe(c.humedad.objetivo_pct);
        const r = combinarYValidar(ANTERIOR, recortado);
        expect(r.ok, p.id).toBe(true);
      }
      if (porVpd(p.consignas)) {
        porVpdDeSerie.push(p.id);
        expect(avisoSinVpd(ANTERIOR, p.consignas), p.id).toContain("regula por humedad relativa");
      } else expect(avisoSinVpd(ANTERIOR, p.consignas), p.id).toBeNull();
    }
    // Solo la planta endurecida va por VPD; su humedad de respaldo es la misma cifra de la fuente.
    expect(porVpdDeSerie).toEqual(["predefinido:in-vitro-endurecida"]);
    expect(perfil("predefinido:in-vitro-endurecida").consignas.humedad).toMatchObject({ objetivo_pct: 69, vpd_objetivo_kpa: 1 });
  });

  it("los que no tienen cifra con fuente no regulan: la Dionaea, ni temperatura ni humedad; los cactus, la humedad", () => {
    const dionaea = perfil("predefinido:dionaea-crecimiento").consignas;
    expect([dionaea.temperatura.regular, dionaea.humedad.regular, dionaea.temperatura.maxima_c ?? null]).toEqual([false, false, null]);
    for (const id of ["predefinido:cactus-germinacion", "predefinido:cactus-plantula"]) expect(perfil(id).consignas.humedad.regular, id).toBe(false);
  });
});

describe("las recetas", () => {
  it("son válidas, del tipo y la especie de su ficha, con sus perfiles y tareas en cada fase", () => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      for (const e of ESPECIES_DELICADAS) {
        const r = receta(e);
        expect(r, e.clave).toBeDefined();
        expect(() => validarReceta(r, db), e.nombre).not.toThrow();
        expect([r.especie, r.tipo], e.nombre).toEqual([e.clave, e.tipo]);
        for (const f of r.fases) {
          expect(PERFILES_DELICADAS.map((p) => p.id), `${e.nombre}, ${f.nombre}`).toContain(f.perfil);
          expect(f.tareas!.length, `${e.nombre}, ${f.nombre}`).toBeGreaterThan(0);
          for (const t of f.tareas!) if (f.dias !== null) expect(t.dia, `${f.nombre}: ${t.titulo}`).toBeLessThan(f.dias);
        }
        // Los días de cada fase de la receta, dentro de los de la ficha.
        const fichas = e.tipo === "seta" ? [e.fases[0], e.fases.at(-1)!] : e.fases;
        expect(r.fases.map((f) => f.perfil).filter((_, i) => !r.fases[i].fuera), e.nombre).toEqual(fichas.filter((f) => f.perfil !== null).map((f) => f.perfil));
        for (const [i, f] of r.fases.entries()) {
          const dias = fichas[i].dias;
          if (f.dias !== null && dias) {
            expect(f.dias, `${e.nombre}, ${f.nombre}`).toBeGreaterThanOrEqual(dias.min);
            expect(f.dias, `${e.nombre}, ${f.nombre}`).toBeLessThanOrEqual(dias.max);
          }
        }
      }
    } finally {
      db.close();
    }
  });

  it("el reposo de la carnívora va por fecha y fuera de la caja; la planta in vitro baja la humedad en diez días", () => {
    const dionaea = receta(especie("dionaea"));
    expect(dionaea.fases.map((f) => [f.nombre, f.clase, f.fuera ?? false])).toEqual([
      ["Crecimiento", "crecimiento", false],
      ["Reposo invernal, fuera de la caja", "reposo", true],
    ]);
    expect(dionaea.transiciones!.map((t) => [t.desde, t.a, t.condicion, t.fecha])).toEqual([
      [0, 1, "fecha", { dia: 1, mes: 11 }],
      [1, 0, "fecha", { dia: 1, mes: 3 }],
    ]);
    const vitro = receta(especie("in-vitro"));
    expect(vitro.fases.map((f) => [f.dias, f.aclimatar_dias ?? null])).toEqual([
      [10, null],
      [10, 10],
      [null, null],
    ]);
    // La orquídea también va por fecha: la vara se induce en otoño y vuelve a crecer en primavera.
    expect(receta(especie("phalaenopsis")).transiciones!.map((t) => t.condicion)).toEqual(["fecha", "dias", "fecha"]);
  });

  it("dicen lo que piden de la caja: atomizadores las que regulan la humedad, y luz todas menos la incubación a oscuras", () => {
    const db = abrirBaseDeDatos(":memory:");
    try {
      const perfiles = listarPerfiles(db);
      for (const e of ESPECIES_DELICADAS) {
        expect(faltasDeCaja(receta(e), perfiles, { piezas: PIEZAS_COMPLETAS, luz: true }), e.nombre).toEqual([]);
        expect(faltasDeCaja(receta(e), perfiles, { piezas: PIEZAS_COMPLETAS, luz: false }).map((f) => f.pieza), e.nombre).toEqual(["luz"]);
      }
    } finally {
      db.close();
    }
  });
});

describe("el asistente", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
  });
  afterEach(() => {
    db.close();
    compartida.db = null;
  });

  it("empieza cada una de principio a fin: propone su receta, no le falta nada en ningún paso y crea el cultivo con sus fases", async () => {
    const { crearConAsistente } = await import("@/app/cultivos/acciones");
    const hoy = new Date().toISOString().slice(0, 10);
    for (const [i, e] of ESPECIES_DELICADAS.entries()) {
      const caja = Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(`AA:AA:AA:AA:AA:${10 + i}`, `caja${i}`).lastInsertRowid);
      const recetas = listarRecetas(db);
      expect(recetaPropuesta(textoDeEspecie(e), recetas), e.nombre).toBe(e.receta);
      const estado = leerAsistente(
        { tipo: e.tipo, especie: textoDeEspecie(e), nombre: `${e.nombre}, lote 1`, receta: e.receta!, estacion: String(caja), marca_gastos: "1" },
        hoy,
      );
      const ctx = { zona: ZONA, recetas, cajas: cajasAsistente(null, Math.floor(Date.now() / 1000), ZONA, () => null, db), origenes: [], insumos: [] };
      expect(resolverPaso("resumen", estado, ctx), e.nombre).toEqual({ paso: "resumen", errores: [] });
      const f = new FormData();
      for (const [c, v] of camposAsistente(estado)) f.append(c, v);
      await expect(crearConAsistente(f), e.nombre).rejects.toThrow(/redirige a \/cultivos\/\d+$/);
      const c = listarCultivos({}, db).find((x) => x.nombre === `${e.nombre}, lote 1`)!;
      expect(c, e.nombre).toMatchObject({ tipo: e.tipo, especie: textoDeEspecie(e), receta: receta(e).nombre });
      const fases = listarProgramaciones(c.id, db).map((p) => p.fase ?? "");
      expect(fases.length, e.nombre).toBeGreaterThan(0);
      for (const nombre of fases) expect(receta(e).fases.map((x) => x.nombre), e.nombre).toContain(nombre);
    }
  });
});

describe("en una caja", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacionId: number;
  let ahora: number;
  let planificador: Planificador;

  async function caja(opciones: { sinHumedadVpd?: boolean } = {}) {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, ...opciones });
    db = abrirBaseDeDatos(":memory:");
    estacionId = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion.id;
    planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA });
  }
  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  async function hasta(t: number) {
    ahora = t;
    await planificador.vuelta();
  }
  const estados = (id: number) =>
    listarProgramaciones(id, db)
      .filter((p) => p.estado !== "cancelada" && p.cuando <= ahora)
      .sort((a, b) => a.cuando - b.cuando || a.id - b.id)
      .map((p) => [(p.vuelta ?? 1) > 1 ? `${p.fase}, ${p.vuelta}.ª vuelta` : (p.fase ?? ""), p.estado]);

  it("cada receta se aplica entera, fase a fase, sin que la caja rechace ninguna; también con un firmware que no regula por VPD", async () => {
    for (const sinHumedadVpd of [false, true]) {
      for (const e of ESPECIES_DELICADAS) {
        await caja({ sinHumedadVpd });
        const donde = `${e.nombre}${sinHumedadVpd ? ", firmware anterior" : ""}`;
        // Un 10 de mayo: la carnívora y la orquídea empiezan en crecimiento.
        ahora = el(2027, 5, 10);
        const r = receta(e);
        const { cultivo } = crearCultivoConReceta(estacionId, { nombre: e.nombre, tipo: e.tipo, especie: textoDeEspecie(e), inicio: ahora }, r.id, ZONA, ahora, db);
        // Dos años, día a día: pasan todas las fases, las de fecha más de una vez.
        for (let dia = 0; dia <= 730; dia++) await hasta(el(2027, 5, 10) + dia * DIA + 120);
        const vistos = estados(cultivo.id);
        expect(vistos.every(([, estado]) => estado === "aplicada"), `${donde}: ${JSON.stringify(vistos)}`).toBe(true);
        expect(new Set(vistos.map(([fase]) => String(fase).replace(/, \d+\.ª vuelta$/, ""))), donde).toEqual(new Set(r.fases.map((f) => f.nombre)));
        expect(tieneVpd(sim.estacion.consignas), donde).toBe(!sinHumedadVpd);
        await sim.parar();
        db.close();
      }
    }
    // Para el `afterEach`.
    await caja();
  }, 240_000);

  it("la Dionaea sale de la caja el 1 de noviembre y vuelve el 1 de marzo, sin que la caja reciba una consigna de frío", async () => {
    await caja();
    ahora = el(2027, 5, 10);
    const { cultivo } = crearCultivoConReceta(estacionId, { nombre: "Venus", tipo: "coleccion", inicio: ahora }, "predefinida:dionaea", ZONA, ahora, db);
    await hasta(ahora + 120);
    expect(sim.estacion.consignas.temperatura.regular).toBe(false);
    expect(estanciasDe(cultivo.id, db).at(-1)).toMatchObject({ estacion_id: estacionId, hasta: null });
    const antes = structuredClone(sim.estacion.consignas);
    await hasta(el(2027, 11, 1) + 120);
    expect(buscarCultivo(cultivo.id, db)!.fuera_desde).not.toBeNull();
    expect(estanciasDe(cultivo.id, db).at(-1)).toMatchObject({ hasta: el(2027, 11, 1) });
    expect(estados(cultivo.id).at(-1)).toEqual(["Reposo invernal, fuera de la caja", "aplicada"]);
    // Fuera de la caja no se aplica ningún perfil: la caja se queda como estaba.
    expect(sim.estacion.consignas).toEqual(antes);
    await hasta(el(2028, 3, 1) + 120);
    expect(buscarCultivo(cultivo.id, db)).toMatchObject({ estacion_id: estacionId, fuera_desde: null, fin: null });
    expect(estados(cultivo.id).at(-1)).toEqual(["Crecimiento, 2.ª vuelta", "aplicada"]);
  });

  it("la planta in vitro pasa diez días tapada, baja la humedad un paso al día y acaba por VPD (o al 69 % en una caja que no sabe)", async () => {
    for (const sinHumedadVpd of [false, true]) {
      await caja({ sinHumedadVpd });
      const inicio = el(2027, 5, 10);
      ahora = inicio;
      crearCultivoConReceta(estacionId, { nombre: "Frasco", tipo: "propagacion", inicio }, "predefinida:in-vitro", ZONA, ahora, db);
      const humedades: number[] = [];
      for (let dia = 0; dia <= 21; dia++) {
        await hasta(inicio + dia * DIA + 120);
        humedades.push(sim.estacion.consignas.humedad.objetivo_pct);
      }
      expect(humedades.slice(0, 10).every((h) => h === 94), String(humedades)).toBe(true);
      // Del día 10 al 19, cada día un poco menos, sin saltos de más de 3 puntos.
      const destete = humedades.slice(9, 20);
      for (let i = 1; i < destete.length; i++) {
        expect(destete[i], String(humedades)).toBeLessThan(destete[i - 1]);
        expect(destete[i - 1] - destete[i], String(humedades)).toBeLessThanOrEqual(3);
      }
      expect(humedades.slice(19)).toEqual([69, 69, 69]);
      expect(porVpd(sim.estacion.consignas)).toBe(!sinHumedadVpd);
      if (!sinHumedadVpd) expect(sim.estacion.consignas.humedad.vpd_objetivo_kpa).toBe(1);
      await sim.parar();
      db.close();
    }
    await caja();
  }, 60_000);
});
