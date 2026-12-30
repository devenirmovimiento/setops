// Nebulización por ráfagas con reposo (`humedad.rafaga_s` y `humedad.reposo_s`, capacidad
// `rafagas`): rangos y regla, el simulador (alterna, suma para el tiempo máximo, «sin
// efecto») y, sobre todo, que con un firmware que no tiene los campos la web ni los
// muestra ni los envía.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormularioConsignas } from "@/app/componentes/formulario-consignas";
import { ClienteEstacion, ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, combinarYValidar, sinLazos, sinRafagas, tieneRafagas } from "@/lib/api-estacion/consignas";
import { CAPACIDADES, MOTIVO_REPOSO, type Consignas } from "@/lib/api-estacion/tipos";
import {
  camposDe,
  leerValores,
  mensajeDeDetalle,
  textoRango,
  validarFormulario,
  valoresDesde,
} from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { anotarCambioConsignas, listarEventos } from "@/lib/eventos";
import { PERFILES_PREDEFINIDOS, guardarPerfil, validarPerfil } from "@/lib/perfiles";
import {
  BLOQUEO_SIN_EFECTO_S,
  EstacionSimulada,
  arrancarSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

// Las acciones del panel usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const SIN_RAFAGAS = sinRafagas(CONSIGNAS_DE_FABRICA);

const simuladores: SimuladorEnMarcha[] = [];
const bases: DatabaseSync[] = [];
afterEach(async () => {
  for (const s of simuladores.splice(0)) await s.parar();
  for (const b of bases.splice(0)) b.close();
  compartida.db = null;
  vi.restoreAllMocks();
});

async function simulador(sinRafagasEnFirmware: boolean): Promise<SimuladorEnMarcha> {
  const sim = await arrancarSimulador({
    nombre: "caja1",
    host: "127.0.0.1",
    reloj: false,
    sinRafagas: sinRafagasEnFirmware,
    // La ráfaga en las consignas: el firmware anterior al 0.29.0 (el nuevo, en rafagas-caja*.test.ts).
    conRafagasCaja: false,
  });
  simuladores.push(sim);
  return sim;
}

/** Estación dada de alta en una base nueva, que pasa a ser la compartida. */
function alta(sim: SimuladorEnMarcha) {
  const db = abrirBaseDeDatos(":memory:");
  bases.push(db);
  compartida.db = db;
  return { db, estacion: guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion };
}

/** El formulario tal como lo manda el navegador: un campo por cada input que se pinta. */
function formulario(estacionId: number, original: Consignas, cambios: Record<string, string> = {}): FormData {
  const datos = new FormData();
  datos.set("estacion_id", String(estacionId));
  datos.set("original", JSON.stringify(original));
  for (const [ruta, valor] of Object.entries(valoresDesde(original))) datos.set(ruta, valor);
  for (const [ruta, valor] of Object.entries(cambios)) datos.set(ruta, valor);
  return datos;
}

/** Los cuerpos de los `PUT /api/consignas` que salen de la web. */
function espiarEscrituras(): unknown[] {
  const cuerpos: unknown[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, opciones) => {
    if (opciones?.method === "PUT" && String(entrada).endsWith("/api/consignas")) {
      cuerpos.push(JSON.parse(String(opciones.body)));
    }
    return real(entrada, opciones);
  });
  return cuerpos;
}

const html = (consignas: Consignas) =>
  renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas, perfiles: PERFILES_PREDEFINIDOS }));

describe("rangos y reglas de las ráfagas", () => {
  it("de fábrica no cambian nada: ráfaga igual al tiempo máximo y reposo 0", () => {
    expect(CONSIGNAS_DE_FABRICA.humedad.rafaga_s).toBe(CONSIGNAS_DE_FABRICA.tiempos_maximos.atomizadores_s);
    expect(CONSIGNAS_DE_FABRICA.humedad.reposo_s).toBe(0);
    expect(tieneRafagas(CONSIGNAS_DE_FABRICA)).toBe(true);
    expect(tieneRafagas(SIN_RAFAGAS)).toBe(false);
    expect(SIN_RAFAGAS.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
  });

  it("valida los rangos de la tabla de docs/api.md", () => {
    const detalles = (cambio: unknown) => {
      const r = combinarYValidar(CONSIGNAS_DE_FABRICA, cambio);
      return r.ok ? [] : r.detalles;
    };
    expect(detalles({ humedad: { rafaga_s: 4 } })).toEqual([{ campo: "humedad.rafaga_s", motivo: "debe estar entre 5 y 600" }]);
    expect(detalles({ humedad: { rafaga_s: 601 } })).toEqual([{ campo: "humedad.rafaga_s", motivo: "debe estar entre 5 y 600" }]);
    expect(detalles({ humedad: { rafaga_s: 10.5 } })).toEqual([{ campo: "humedad.rafaga_s", motivo: "debe ser un entero" }]);
    expect(detalles({ humedad: { reposo_s: -1 } })).toEqual([{ campo: "humedad.reposo_s", motivo: "debe estar entre 0 y 600" }]);
    expect(detalles({ humedad: { reposo_s: 601 } })).toEqual([{ campo: "humedad.reposo_s", motivo: "debe estar entre 0 y 600" }]);
    expect(detalles({ humedad: { rafaga_s: 5, reposo_s: 0 } })).toEqual([]);
    expect(detalles({ humedad: { rafaga_s: 600, reposo_s: 299 } })).toEqual([]);
    expect(detalles({ humedad: { reposo_s: 600 }, tiempos_maximos: { pausa_s: 601 } })).toEqual([]);
  });

  it("el reposo tiene que ser menor que la pausa de seguridad, cambie uno u otra", () => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, { humedad: { reposo_s: 300 } });
    expect(r).toEqual({
      ok: false,
      detalles: [{ campo: "humedad.reposo_s", motivo: "debe ser menor que tiempos_maximos.pausa_s (300)" }],
    });
    const conReposo = combinarYValidar(CONSIGNAS_DE_FABRICA, { humedad: { reposo_s: 100 } });
    expect(conReposo.ok).toBe(true);
    if (!conReposo.ok) return;
    const baja = combinarYValidar(conReposo.consignas, { tiempos_maximos: { pausa_s: 60 } });
    expect(baja).toEqual({
      ok: false,
      detalles: [{ campo: "humedad.reposo_s", motivo: "debe ser menor que tiempos_maximos.pausa_s (60)" }],
    });
    expect(mensajeDeDetalle({ campo: "humedad.reposo_s", motivo: "debe ser menor que tiempos_maximos.pausa_s (60)" })).toBe(
      "Reposo tras la ráfaga: debe ser menor que la pausa de seguridad (60)",
    );
    // Sin reposo, la pausa más corta sigue valiendo.
    expect(combinarYValidar(CONSIGNAS_DE_FABRICA, { tiempos_maximos: { pausa_s: 30 } }).ok).toBe(true);
  });

  it("para un firmware que no los tiene son campos desconocidos y no hay regla que mirar", () => {
    expect(combinarYValidar(SIN_RAFAGAS, { humedad: { rafaga_s: 10, reposo_s: 30 } })).toEqual({
      ok: false,
      detalles: [
        { campo: "humedad.rafaga_s", motivo: "campo desconocido" },
        { campo: "humedad.reposo_s", motivo: "campo desconocido" },
      ],
    });
    const r = combinarYValidar(SIN_RAFAGAS, { tiempos_maximos: { pausa_s: 30 }, humedad: { objetivo_pct: 88 } });
    expect(r.ok && r.consignas.humedad).toEqual({ objetivo_pct: 88, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
  });

  it("el formulario dice el rango de cada campo", () => {
    expect(textoRango("humedad.rafaga_s")).toBe("5–600 s");
    expect(textoRango("humedad.reposo_s")).toBe("0–600 s");
  });
});

describe("la web con un firmware sin los campos nuevos", () => {
  it("el simulador sin ráfagas no anuncia la capacidad, no trae los campos y los rechaza", async () => {
    const sim = await simulador(true);
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.rafagas);
    const consignas = await cliente.consignas();
    expect(consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5 });
    expect(consignas).toEqual(sinLazos(SIN_RAFAGAS));
    const error = await cliente.cambiarConsignas({ humedad: { reposo_s: 30 } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect((error as ErrorEstacion).detalles).toEqual([{ campo: "humedad.reposo_s", motivo: "campo desconocido" }]);
    // Y sigue regulando como siempre: nunca pasa por «reposo».
    sim.estacion.humedad_pct = 70;
    for (let s = 0; s < 600; s++) {
      sim.estacion.paso(1);
      expect(sim.estacion.actuadores.atomizador_a.motivo).not.toBe(MOTIVO_REPOSO);
    }
  });

  it("el simulador con ráfagas anuncia la capacidad y trae los dos campos de fábrica", async () => {
    const sim = await simulador(false);
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.rafagas);
    expect((await cliente.consignas()).humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, rafaga_s: 120, reposo_s: 0 });
    const nuevas = await cliente.cambiarConsignas({ humedad: { rafaga_s: 15, reposo_s: 45 } });
    expect(nuevas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, rafaga_s: 15, reposo_s: 45 });
  });

  it("el formulario no muestra los campos si la estación no los trae, y sí si los trae", async () => {
    const vieja = await simulador(true);
    const sinCampos = html(await new ClienteEstacion(`127.0.0.1:${vieja.puerto}`).consignas());
    expect(sinCampos).toContain('name="humedad.objetivo_pct"');
    expect(sinCampos).toContain('name="humedad.banda_pct"');
    expect(sinCampos).not.toContain("rafaga_s");
    expect(sinCampos).not.toContain("reposo_s");
    expect(sinCampos).not.toContain("Ráfaga de niebla");
    expect(sinCampos).not.toContain("Reposo tras la ráfaga");
    expect(sinCampos).not.toContain("por ráfagas");

    const nueva = await simulador(false);
    const conCampos = html(await new ClienteEstacion(`127.0.0.1:${nueva.puerto}`).consignas());
    expect(conCampos).toContain('name="humedad.rafaga_s"');
    expect(conCampos).toContain('name="humedad.reposo_s"');
    expect(conCampos).toContain("Ráfaga de niebla");
    expect(conCampos).toContain("Reposo tras la ráfaga");
    expect(conCampos).toContain("0–600 s");
    expect(conCampos).toContain("por ráfagas");
  });

  it("los campos del formulario salen de las consignas de la estación", () => {
    const rutas = (c: Consignas) => camposDe(c).map((x) => x.ruta);
    expect(rutas(CONSIGNAS_DE_FABRICA)).toContain("humedad.rafaga_s");
    expect(rutas(CONSIGNAS_DE_FABRICA)).toContain("humedad.reposo_s");
    expect(rutas(SIN_RAFAGAS)).not.toContain("humedad.rafaga_s");
    expect(rutas(SIN_RAFAGAS)).not.toContain("humedad.reposo_s");
    expect(rutas(SIN_RAFAGAS)).toHaveLength(rutas(CONSIGNAS_DE_FABRICA).length - 2);
    // Sin esos campos el formulario vale y no hay nada que mandar.
    expect(validarFormulario(SIN_RAFAGAS, valoresDesde(SIN_RAFAGAS))).toEqual({
      ok: true,
      cambio: {},
      consignas: SIN_RAFAGAS,
    });
    expect(leerValores(valoresDesde(SIN_RAFAGAS))).toEqual({ cambio: SIN_RAFAGAS, errores: [] });
  });

  it("la acción del panel cambia consignas en una estación sin ráfagas sin mandar esos campos", async () => {
    const sim = await simulador(true);
    const { estacion } = alta(sim);
    const original = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).consignas();
    const escrituras = espiarEscrituras();
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");

    const r = await cambiarConsignas(
      null,
      formulario(estacion.id, original, { "humedad.objetivo_pct": "88", "tiempos_maximos.pausa_s": "60" }),
    );
    expect(r).toMatchObject({ ok: true, errores: [] });
    expect(escrituras).toEqual([{ humedad: { objetivo_pct: 88 }, tiempos_maximos: { pausa_s: 60 } }]);
    expect(JSON.stringify(escrituras)).not.toMatch(/rafaga_s|reposo_s/);
    expect(r.consignas?.humedad).toEqual({ objetivo_pct: 88, banda_pct: 5 });
    expect(sim.estacion.consignas.humedad).toEqual({ objetivo_pct: 88, banda_pct: 5 });

    // Sin tocar nada tampoco se manda nada.
    const nada = await cambiarConsignas(null, formulario(estacion.id, r.consignas!));
    expect(nada).toMatchObject({ ok: true, mensaje: "No has cambiado ningún valor." });
    expect(escrituras).toHaveLength(1);
  });

  it("aplicar un perfil a una estación sin ráfagas tampoco los manda", async () => {
    const sim = await simulador(true);
    const { estacion } = alta(sim);
    const original = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).consignas();
    const escrituras = espiarEscrituras();
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const shiitake = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!;
    // Lo que hace «cargar perfil» en el navegador: pisa los valores del perfil.
    const r = await cambiarConsignas(null, formulario(estacion.id, original, valoresDesde(shiitake.consignas)));
    expect(r.ok).toBe(true);
    expect(JSON.stringify(escrituras)).not.toMatch(/rafaga_s|reposo_s/);
    expect(sim.estacion.consignas.humedad).toEqual(shiitake.consignas.humedad);
  });
});

describe("la web con un firmware con ráfagas", () => {
  it("la acción del panel manda solo el campo tocado y deja el evento con su nombre", async () => {
    const sim = await simulador(false);
    const { db, estacion } = alta(sim);
    const original = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).consignas();
    const escrituras = espiarEscrituras();
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");

    const r = await cambiarConsignas(null, formulario(estacion.id, original, { "humedad.reposo_s": "45" }));
    expect(r).toMatchObject({ ok: true });
    expect(escrituras).toEqual([{ humedad: { reposo_s: 45 } }]);
    expect(sim.estacion.consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, rafaga_s: 120, reposo_s: 45 });
    const evento = listarEventos(estacion.id, {}, db).eventos.find((e) => e.tipo === "consignas")!;
    expect(evento.mensaje).toBe("Consignas cambiadas desde la web: Reposo tras la ráfaga 0 → 45 s");
  });

  it("un reposo que no cabe en la pausa de seguridad se rechaza antes de llegar a la estación", async () => {
    const sim = await simulador(false);
    const { estacion } = alta(sim);
    const escrituras = espiarEscrituras();
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const r = await cambiarConsignas(
      null,
      formulario(estacion.id, structuredClone(sim.estacion.consignas), { "humedad.reposo_s": "300" }),
    );
    expect(r.ok).toBe(false);
    expect(r.errores).toEqual([
      { campo: "humedad.reposo_s", mensaje: "Reposo tras la ráfaga: debe ser menor que la pausa de seguridad (300)" },
    ]);
    expect(escrituras).toEqual([]);
    expect(sim.estacion.consignas.humedad.reposo_s).toBe(0);
  });

  it("un campo de la caja vacío en el formulario es un error, no un campo que se salta", () => {
    const valores = { ...valoresDesde(CONSIGNAS_DE_FABRICA), "humedad.reposo_s": "" };
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detalles).toContainEqual({ campo: "humedad.reposo_s", motivo: "falta el valor" });
  });

  it("los perfiles no guardan ni cambian la ráfaga y el reposo", async () => {
    const sim = await simulador(false);
    const { db, estacion } = alta(sim);
    for (const p of PERFILES_PREDEFINIDOS) {
      expect(p.consignas.humedad, p.id).not.toHaveProperty("rafaga_s");
      expect(p.consignas.humedad, p.id).not.toHaveProperty("reposo_s");
    }

    // Guardar como perfil el formulario de una estación con ráfagas: se quedan fuera.
    const valores = { ...valoresDesde(CONSIGNAS_DE_FABRICA), "humedad.rafaga_s": "15", "humedad.reposo_s": "45" };
    const leido = leerValores(valores, ["humedad", "co2", "temperatura", "renovacion"], { soloPerfil: true });
    expect(leido.cambio.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
    const { perfil } = guardarPerfil("Con niebla", leido.cambio, db);
    expect(perfil.consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5 });
    const tolerante = validarPerfil({ ...perfil.consignas, humedad: { objetivo_pct: 88, banda_pct: 4, rafaga_s: 15, reposo_s: 45 } });
    expect(tolerante.ok && tolerante.consignas.humedad).toEqual({ objetivo_pct: 88, banda_pct: 4 });

    // Y la acción de guardar perfil con el formulario entero.
    const { guardarPerfilPropio, cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const datos = formulario(estacion.id, structuredClone(sim.estacion.consignas), { "humedad.reposo_s": "45" });
    datos.set("nombre_perfil", "Desde el panel");
    expect(await guardarPerfilPropio(null, datos)).toMatchObject({ ok: true, mensaje: "Perfil «Desde el panel» guardado." });

    // Cargar un perfil en una estación con su reposo puesto no lo toca.
    await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).cambiarConsignas({ humedad: { rafaga_s: 15, reposo_s: 45 } });
    const original = structuredClone(sim.estacion.consignas);
    const escrituras = espiarEscrituras();
    const shiitake = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!;
    const r = await cambiarConsignas(null, formulario(estacion.id, original, valoresDesde(shiitake.consignas)));
    expect(r.ok).toBe(true);
    expect(JSON.stringify(escrituras)).not.toMatch(/rafaga_s|reposo_s/);
    expect(sim.estacion.consignas.humedad).toEqual({ ...shiitake.consignas.humedad, rafaga_s: 15, reposo_s: 45 });
  });

  it("el evento de un cambio de consignas nombra la ráfaga y el reposo", () => {
    const db = abrirBaseDeDatos(":memory:");
    bases.push(db);
    const e = new EstacionSimulada({ nombre: "caja1" });
    const { estacion } = guardarEstacion(e.info(), "127.0.0.1:1", "manual", db);
    const nuevas = structuredClone(CONSIGNAS_DE_FABRICA);
    nuevas.humedad.rafaga_s = 15;
    nuevas.humedad.reposo_s = 45;
    anotarCambioConsignas(estacion.id, CONSIGNAS_DE_FABRICA, nuevas, Date.now(), db);
    const evento = listarEventos(estacion.id, {}, db).eventos.find((x) => x.tipo === "consignas")!;
    expect(evento.mensaje).toBe(
      "Consignas cambiadas desde la web: Ráfaga de niebla 120 → 15 s, Reposo tras la ráfaga 0 → 45 s",
    );
  });
});

describe("simulador: el tiempo máximo suma los tramos encendidos, como GuardaTiempo en el firmware", () => {
  type Salida = ["atomizador_a" | "calentador", "atomizadores_s" | "calentador_s", (e: EstacionSimulada, pide: boolean) => void];
  const SALIDAS: Salida[] = [
    ["atomizador_a", "atomizadores_s", (e, pide) => void (e.humedad_pct = pide ? 60 : 99)],
    ["calentador", "calentador_s", (e, pide) => void (e.temperatura_c = pide ? 15 : 28)],
  ];

  /** Segundos encendida tras un primer tramo de medio máximo y `apagada_s` en consigna, hasta que se corta. */
  function segundoTramo([id, clave, poner]: Salida, apagada_s: number) {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, conRafagasCaja: false });
    e.ajustes.atomizadores_autoajuste = false;
    const a = e.actuadores[id];
    const paso = (pide: boolean) => {
      poner(e, pide);
      e.paso(1);
    };
    const maximo = e.consignas.tiempos_maximos[clave];
    paso(false);
    // Pasada una pausa entera apagada, la cuenta parte de cero.
    for (let s = 0; s < e.consignas.tiempos_maximos.pausa_s; s++) paso(false);
    for (let s = 0; s < maximo / 2; s++) paso(true);
    expect(a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    for (let s = 0; s < apagada_s; s++) paso(false);
    expect(a).toMatchObject({ encendido: false, motivo: "en_consigna" });
    let encendida_s = 0;
    for (paso(true); a.encendido; paso(true)) encendida_s++;
    expect(a.motivo).toBe("tiempo_maximo");
    return { encendida_s, maximo };
  }

  it.each(SALIDAS)("%s: un apagado más corto que pausa_s conserva lo acumulado", (...salida) => {
    for (const apagada_s of [1, 299]) {
      const { encendida_s, maximo } = segundoTramo(salida, apagada_s);
      expect(encendida_s, `${apagada_s} s`).toBe(maximo / 2);
    }
  });

  it.each(SALIDAS)("%s: uno de pausa_s o más lo borra", (...salida) => {
    for (const apagada_s of [300, 400]) {
      const { encendida_s, maximo } = segundoTramo(salida, apagada_s);
      expect(encendida_s, `${apagada_s} s`).toBe(maximo);
    }
  });
});

describe("simulador: nebulización por ráfagas", () => {
  /** Estación seca, sin agua y con ráfagas fijas (sin autoajuste): pide niebla todo el rato y la humedad no sube. */
  function seca(rafaga_s: number, reposo_s: number): EstacionSimulada {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinAgua: true, conRafagasCaja: false });
    e.ajustes.atomizadores_autoajuste = false;
    e.consignas.humedad.rafaga_s = rafaga_s;
    e.consignas.humedad.reposo_s = reposo_s;
    e.humedad_pct = 60;
    return e;
  }

  it("alterna ráfaga y reposo, y las ráfagas suman para el tiempo máximo", () => {
    const e = seca(10, 30);
    const a = e.actuadores.atomizador_a;
    const maximo = e.consignas.tiempos_maximos.atomizadores_s;
    let niebla = 0;
    let rafagas = 0;
    let reposos = 0;
    let antes = false;
    let motivoAntes = "";
    for (let s = 0; s < 2000 && a.motivo !== "tiempo_maximo"; s++) {
      e.paso(1);
      expect(e.actuadores.atomizador_b.encendido).toBe(a.encendido);
      if (a.encendido) {
        niebla++;
        if (!antes) rafagas++;
        expect(a.motivo).toBe("bajo_consigna");
      } else if (a.motivo === MOTIVO_REPOSO) {
        if (motivoAntes !== MOTIVO_REPOSO) reposos++;
        expect(a.bloqueo_restante_s).toBe(0);
      }
      // Ni un segundo más de niebla que el tiempo máximo, sumando todas las ráfagas.
      expect(niebla).toBeLessThanOrEqual(maximo);
      antes = a.encendido;
      motivoAntes = a.motivo;
    }
    expect(a.motivo).toBe("tiempo_maximo");
    expect(niebla).toBe(maximo);
    expect(rafagas).toBe(maximo / 10);
    expect(reposos).toBe(maximo / 10);
    expect(a.bloqueo_restante_s).toBe(e.consignas.tiempos_maximos.pausa_s);
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "tiempo_maximo" });
  });

  it("cada ráfaga dura rafaga_s y cada reposo reposo_s", () => {
    const e = seca(10, 30);
    const a = e.actuadores.atomizador_a;
    const tramos: { encendido: boolean; s: number }[] = [];
    for (let s = 0; s < 120; s++) {
      e.paso(1);
      const ultimo = tramos.at(-1);
      if (ultimo && ultimo.encendido === a.encendido) ultimo.s++;
      else tramos.push({ encendido: a.encendido, s: 1 });
    }
    expect(tramos.slice(0, 5)).toEqual([
      { encendido: true, s: 10 },
      { encendido: false, s: 30 },
      { encendido: true, s: 10 },
      { encendido: false, s: 30 },
      { encendido: true, s: 10 },
    ]);
    expect(e.estado().actuadores.atomizador_a.motivo).toBe(MOTIVO_REPOSO);
  });

  it("sin agua acaba en sin_efecto igual que con la niebla seguida", () => {
    const e = seca(10, 30);
    const a = e.actuadores.atomizador_a;
    let topes = 0;
    let antes = "";
    for (let s = 0; s < 4 * 3600 && a.motivo !== "sin_efecto"; s++) {
      e.paso(1);
      if (a.motivo === "tiempo_maximo" && antes !== "tiempo_maximo") topes++;
      antes = a.motivo;
    }
    expect(a.motivo).toBe("sin_efecto");
    expect(topes).toBe(2); // el tercero ya es el bloqueo largo
    expect(a.bloqueo_restante_s).toBe(BLOQUEO_SIN_EFECTO_S);
    expect(e.estado().fallos.map((f) => f.codigo)).toEqual(["sin_efecto", "sin_efecto"]);
  });

  it("con agua, la humedad llega a consigna a base de ráfagas y deja de nebulizar", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, conRafagasCaja: false });
    e.ajustes.atomizadores_autoajuste = false;
    e.consignas.humedad.rafaga_s = 30;
    e.consignas.humedad.reposo_s = 10;
    e.humedad_pct = 80;
    const a = e.actuadores.atomizador_a;
    let reposos = 0;
    let enConsigna = false;
    for (let s = 0; s < 3 * 3600 && !enConsigna; s++) {
      e.paso(1);
      if (a.motivo === MOTIVO_REPOSO) reposos++;
      enConsigna = reposos > 0 && a.motivo === "en_consigna";
    }
    expect(reposos).toBeGreaterThan(0);
    expect(enConsigna).toBe(true);
    expect(e.estado().fallos).toEqual([]);
  });

  it("con reposo 0 la ráfaga no hace nada: mismo comportamiento que de fábrica", () => {
    const corta = seca(5, 0);
    const fabrica = seca(120, 0);
    for (let s = 0; s < 1500; s++) {
      corta.paso(1);
      fabrica.paso(1);
      expect(corta.actuadores.atomizador_a).toEqual(fabrica.actuadores.atomizador_a);
      expect(corta.actuadores.atomizador_a.motivo).not.toBe(MOTIVO_REPOSO);
    }
  });

  it("sin SHT45 o en pausa de mantenimiento el reposo se olvida", () => {
    const e = seca(10, 30);
    const a = e.actuadores.atomizador_a;
    for (let s = 0; s < 15; s++) e.paso(1);
    expect(a.motivo).toBe(MOTIVO_REPOSO);
    e.fallar("sht45", true);
    e.paso(1);
    expect(a.motivo).toBe("fallo_sensor");
    e.fallar("sht45", false);
    e.paso(1);
    expect(a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
  });
});
