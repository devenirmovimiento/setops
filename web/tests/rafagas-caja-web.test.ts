// La ráfaga y el reposo de la niebla como ajustes de la caja (capacidad `rafagas_caja`, firmware
// 0.29.0) en la web: con esa capacidad se editan solo en «Ajustes de la instalación» y se guardan
// con PUT /api/ajustes; con un firmware anterior (`--sin-rafagas-caja`) siguen en las consignas;
// el 422 por un reposo que no cabe en la pausa sale en su campo diciendo dónde se cambia lo otro;
// y ni el traslado de consignas ni los perfiles se llevan la ráfaga de una caja a otra.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormularioConsignas } from "@/app/componentes/formulario-consignas";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import { erroresVigentes } from "@/app/componentes/usar-errores-estacion";
import {
  describirCambiosAjustes,
  mensajeDeDetalleAjustes,
  mensajesDeDetallesAjustes,
  validarFormularioAjustes,
  valoresAjustesDesde,
} from "@/lib/ajustes-formulario";
import {
  AJUSTES_DE_FABRICA,
  RAFAGA_CAJA_DE_FABRICA,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conRafagaCaja,
  sinRafagaCaja,
} from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, comprobarAjustes } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, sinRafagas } from "@/lib/api-estacion/consignas";
import { CAPACIDADES, type Ajustes, type Consignas, type EstadoActuador } from "@/lib/api-estacion/tipos";
import { camposDe, mensajeDeDetalle, valoresDesde } from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, tieneCapacidad } from "@/lib/estaciones";
import { explicarActuador, rafagaDeAjustes, type ContextoExplicacion } from "@/lib/explicacion";
import { PERFILES_PREDEFINIDOS, validarPerfil } from "@/lib/perfiles";
import { consignasQueViajan, llevarConsignas } from "@/lib/traslado-consignas";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones del panel usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CON_RAFAGA: Ajustes = { ...AJUSTES_DE_FABRICA, ...RAFAGA_CAJA_DE_FABRICA };
const SIN_RAFAGAS = sinRafagas(CONSIGNAS_DE_FABRICA);

const simuladores: SimuladorEnMarcha[] = [];
const bases: DatabaseSync[] = [];
afterEach(async () => {
  for (const s of simuladores.splice(0)) await s.parar();
  for (const b of bases.splice(0)) b.close();
  compartida.db = null;
  vi.restoreAllMocks();
});

/** El firmware 0.29.0 (`rafagas_caja`) o, con `false`, uno anterior (`--sin-rafagas-caja`). */
async function simulador(conRafagasCaja: boolean, nombre = "caja1"): Promise<SimuladorEnMarcha> {
  const sim = await arrancarSimulador({ nombre, host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, conRafagasCaja });
  simuladores.push(sim);
  return sim;
}

function alta(sim: SimuladorEnMarcha, db = nuevaBase()) {
  return { db, estacion: guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion };
}

function nuevaBase(): DatabaseSync {
  const db = abrirBaseDeDatos(":memory:");
  bases.push(db);
  compartida.db = db;
  return db;
}

const cliente = (sim: SimuladorEnMarcha) => new ClienteEstacion(`127.0.0.1:${sim.puerto}`);

/** Los cuerpos de las escrituras que salen de la web, por ruta. */
function espiarEscrituras(): { ruta: string; cuerpo: unknown }[] {
  const escrituras: { ruta: string; cuerpo: unknown }[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, opciones) => {
    if (opciones?.method === "PUT") {
      escrituras.push({ ruta: new URL(String(entrada)).pathname, cuerpo: JSON.parse(String(opciones.body)) });
    }
    return real(entrada, opciones);
  });
  return escrituras;
}

/** El formulario de ajustes tal como lo manda el navegador: un campo por cada input que se pinta. */
function formularioAjustes(estacionId: number, original: Ajustes, cambios: Record<string, string> = {}): FormData {
  const valores = { ...valoresAjustesDesde(original), ...cambios } as Record<string, string | boolean | undefined>;
  const datos = new FormData();
  datos.set("estacion_id", String(estacionId));
  datos.set("original", JSON.stringify(original));
  for (const [campo, valor] of Object.entries(valores)) {
    if (valor === true) datos.set(campo, "on");
    else if (typeof valor === "string") datos.set(campo, valor);
  }
  return datos;
}

function formularioConsignas(estacionId: number, original: Consignas, cambios: Record<string, string> = {}): FormData {
  const datos = new FormData();
  datos.set("estacion_id", String(estacionId));
  datos.set("original", JSON.stringify(original));
  for (const [ruta, valor] of Object.entries({ ...valoresDesde(original), ...cambios })) datos.set(ruta, valor);
  return datos;
}

const htmlInstalacion = (ajustes: Ajustes, capacidades: string[]) =>
  renderToStaticMarkup(
    createElement(SeccionInstalacion, {
      estacion: { id: 1, capacidades: [CAPACIDADES.ajustes, ...capacidades], version_api: 1 },
      ajustes,
      errorAjustes: null,
    }),
  );

const htmlConsignas = (consignas: Consignas) =>
  renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas, perfiles: PERFILES_PREDEFINIDOS }));

describe("validación de la ráfaga y el reposo de la caja (copia de la del firmware)", () => {
  it("de fábrica 30 y 90, enteros de 5 a 600 y de 0 a 600", () => {
    expect(RAFAGA_CAJA_DE_FABRICA).toEqual({ atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90 });
    expect(combinarYValidarAjustes(CON_RAFAGA, { atomizadores_rafaga_s: 45, atomizadores_reposo_s: 0 })).toEqual({
      ok: true,
      ajustes: { ...CON_RAFAGA, atomizadores_rafaga_s: 45, atomizadores_reposo_s: 0 },
    });
    expect(combinarYValidarAjustes(CON_RAFAGA, { atomizadores_rafaga_s: 4, atomizadores_reposo_s: 601 })).toEqual({
      ok: false,
      detalles: [
        { campo: "atomizadores_rafaga_s", motivo: "debe estar entre 5 y 600" },
        { campo: "atomizadores_reposo_s", motivo: "debe estar entre 0 y 600" },
      ],
    });
    expect(combinarYValidarAjustes(CON_RAFAGA, { atomizadores_reposo_s: 2.5 })).toEqual({
      ok: false,
      detalles: [{ campo: "atomizadores_reposo_s", motivo: "debe ser un número entero" }],
    });
  });

  it("un firmware sin la capacidad no los conoce", () => {
    expect(conRafagaCaja(CON_RAFAGA)).toBe(true);
    expect(conRafagaCaja(AJUSTES_DE_FABRICA)).toBe(false);
    expect(sinRafagaCaja(CON_RAFAGA)).toEqual(AJUSTES_DE_FABRICA);
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { atomizadores_reposo_s: 30 })).toEqual({
      ok: false,
      detalles: [{ campo: "atomizadores_reposo_s", motivo: "campo desconocido" }],
    });
    // Lo que vio la persona decide qué campos tienen los de fábrica con los que se compara.
    expect(ajustesDeFabricaComo(CON_RAFAGA)).toEqual(CON_RAFAGA);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
  });

  it("el cliente los lee si vienen y no los inventa si no", () => {
    expect(comprobarAjustes({ ...CON_RAFAGA, atomizadores_reposo_s: 45 })).toMatchObject({
      atomizadores_rafaga_s: 30,
      atomizadores_reposo_s: 45,
    });
    const viejo = comprobarAjustes(AJUSTES_DE_FABRICA);
    expect("atomizadores_rafaga_s" in viejo).toBe(false);
    expect("atomizadores_reposo_s" in viejo).toBe(false);
  });
});

describe("formulario de ajustes con la ráfaga de la caja", () => {
  it("manda solo lo tocado, admite espacios y da un error por campo", () => {
    const valores = { ...valoresAjustesDesde(CON_RAFAGA), atomizadores_reposo_s: " 45 " };
    expect(valoresAjustesDesde(CON_RAFAGA)).toMatchObject({ atomizadores_rafaga_s: "30", atomizadores_reposo_s: "90" });
    expect(validarFormularioAjustes(CON_RAFAGA, valores)).toEqual({
      ok: true,
      cambio: { atomizadores_reposo_s: 45 },
      ajustes: { ...CON_RAFAGA, atomizadores_reposo_s: 45 },
    });
    const mal = validarFormularioAjustes(CON_RAFAGA, { ...valores, atomizadores_rafaga_s: "1,5" });
    expect(mal).toEqual({ ok: false, detalles: [{ campo: "atomizadores_rafaga_s", motivo: "debe ser un número entero" }] });
    const fuera = validarFormularioAjustes(CON_RAFAGA, { ...valores, atomizadores_rafaga_s: "700" });
    expect(!fuera.ok && fuera.detalles.map(mensajeDeDetalleAjustes)).toEqual(["Ráfaga de niebla: debe estar entre 5 y 600 s"]);
    expect(describirCambiosAjustes(CON_RAFAGA, { ...CON_RAFAGA, atomizadores_reposo_s: 45 })).toEqual([
      "Reposo tras la ráfaga 90 → 45 s",
    ]);
  });

  it("con un firmware que no los trae, ni se leen ni se envían", () => {
    const valores = valoresAjustesDesde(AJUSTES_DE_FABRICA);
    expect("atomizadores_rafaga_s" in valores).toBe(false);
    expect(validarFormularioAjustes(AJUSTES_DE_FABRICA, { ...valores, atomizadores_reposo_s: "45" })).toEqual({
      ok: true,
      cambio: {},
      ajustes: AJUSTES_DE_FABRICA,
    });
  });

  it("los campos salen en «Ajustes de la instalación» junto al autoajuste, una sola vez", () => {
    const html = htmlInstalacion(CON_RAFAGA, [CAPACIDADES.autoajuste_rafaga, CAPACIDADES.rafagas_caja]);
    const rafaga = html.match(/<input[^>]*id="ajuste-rafaga"[^>]*>/)?.[0] ?? "";
    const reposo = html.match(/<input[^>]*id="ajuste-reposo"[^>]*>/)?.[0] ?? "";
    expect(rafaga).toContain('name="atomizadores_rafaga_s"');
    expect(rafaga).toContain('value="30"');
    expect(reposo).toContain('name="atomizadores_reposo_s"');
    expect(reposo).toContain('value="90"');
    expect(html.match(/name="atomizadores_reposo_s"/g)).toHaveLength(1);
    // Detrás de la casilla del autoajuste, con su ayuda dicha para la caja.
    expect(html.indexOf('id="ajuste-autoajuste"')).toBeLessThan(html.indexOf('id="ajuste-rafaga"'));
    expect(html).toContain("Entero de 5 a 600 s. Lo que nebuliza cada vez");
    expect(html).toContain("Vale de día y de noche.");
    expect(html).toContain("Menor que la pausa de seguridad de las consignas de día y de las de noche.");
    expect(html).toContain("La ráfaga de aquí abajo pasa a ser el máximo");
  });

  it("sin la capacidad no hay campos, y la ayuda del autoajuste sigue mandando a las consignas", () => {
    const html = htmlInstalacion(AJUSTES_DE_FABRICA, [CAPACIDADES.autoajuste_rafaga]);
    expect(html).not.toContain("atomizadores_rafaga_s");
    expect(html).not.toContain("atomizadores_reposo_s");
    expect(html).not.toContain("data-rafaga-caja");
    expect(html).toContain("La ráfaga de las consignas pasa a ser el máximo");
  });
});

describe("formulario de consignas según el firmware", () => {
  it("con rafagas_caja no enseña la ráfaga ni el reposo; con el anterior, como siempre", async () => {
    const nueva = await simulador(true);
    const conCaja = await cliente(nueva).consignas();
    expect(camposDe(conCaja).map((c) => c.ruta)).not.toContain("humedad.reposo_s");
    const html = htmlConsignas(conCaja);
    expect(html).toContain('name="humedad.objetivo_pct"');
    expect(html).not.toContain("rafaga_s");
    expect(html).not.toContain("Reposo tras la ráfaga");

    const vieja = await simulador(false, "caja2");
    const conCampos = htmlConsignas(await cliente(vieja).consignas());
    expect(conCampos).toContain('name="humedad.rafaga_s"');
    expect(conCampos).toContain('name="humedad.reposo_s"');
    expect(conCampos).toContain("Reposo tras la ráfaga");
  });
});

describe("la acción de ajustes contra el simulador", () => {
  it("con rafagas_caja, la ráfaga y el reposo se guardan con PUT /api/ajustes", async () => {
    const sim = await simulador(true);
    const { estacion } = alta(sim);
    expect(tieneCapacidad(estacion, CAPACIDADES.rafagas_caja)).toBe(true);
    const original = await cliente(sim).ajustes();
    expect(original).toMatchObject(RAFAGA_CAJA_DE_FABRICA);
    const escrituras = espiarEscrituras();
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");

    const r = await cambiarAjustes(
      null,
      formularioAjustes(estacion.id, original, { atomizadores_rafaga_s: "20", atomizadores_reposo_s: "45" }),
    );
    expect(r).toMatchObject({ ok: true, errores: [] });
    expect(r.mensaje).toContain("Ráfaga de niebla 30 → 20 s, Reposo tras la ráfaga 90 → 45 s");
    expect(escrituras).toEqual([{ ruta: "/api/ajustes", cuerpo: { atomizadores_rafaga_s: 20, atomizadores_reposo_s: 45 } }]);
    expect(sim.estacion.rafagaCaja).toEqual({ atomizadores_rafaga_s: 20, atomizadores_reposo_s: 45 });
    expect(r.ajustes).toMatchObject({ atomizadores_rafaga_s: 20, atomizadores_reposo_s: 45 });
    // Las consignas no se tocan.
    expect(sim.estacion.consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
  });

  it("un reposo que no cabe en la pausa sale en su campo y dice dónde se cambia la pausa", async () => {
    const sim = await simulador(true);
    const { estacion } = alta(sim);
    const original = await cliente(sim).ajustes();
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");

    const r = await cambiarAjustes(null, formularioAjustes(estacion.id, original, { atomizadores_reposo_s: "300" }));
    expect(r.ok).toBe(false);
    // La de día y la de noche, en un solo mensaje.
    expect(r.errores).toEqual([
      {
        campo: "atomizadores_reposo_s",
        mensaje:
          "Reposo tras la ráfaga: debe ser menor que la pausa de seguridad (300 s de día y de noche). " +
          "Baja el reposo, o sube la pausa en «Cambiar consignas», «Salvaguardas: tiempos máximos»",
      },
    ]);
    expect(sim.estacion.rafagaCaja.atomizadores_reposo_s).toBe(90);
  });

  it("con un firmware anterior no manda la ráfaga a los ajustes, aunque llegue en el formulario", async () => {
    const sim = await simulador(false);
    const { estacion } = alta(sim);
    expect(tieneCapacidad(estacion, CAPACIDADES.rafagas)).toBe(true);
    expect(tieneCapacidad(estacion, CAPACIDADES.rafagas_caja)).toBe(false);
    const original = await cliente(sim).ajustes();
    expect(conRafagaCaja(original)).toBe(false);
    const escrituras = espiarEscrituras();
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    const datos = formularioAjustes(estacion.id, original, { altitud_m: "620" });
    datos.set("atomizadores_reposo_s", "45");
    const r = await cambiarAjustes(null, datos);
    expect(r.ok).toBe(true);
    expect(escrituras).toEqual([{ ruta: "/api/ajustes", cuerpo: { altitud_m: 620 } }]);
  });
});

describe("la acción de consignas con el reposo en los ajustes", () => {
  it("una pausa que no pasa del reposo de la caja sale en la pausa, diciendo dónde se cambia el reposo", async () => {
    const sim = await simulador(true);
    const { estacion } = alta(sim);
    const original = await cliente(sim).consignas();
    const escrituras = espiarEscrituras();
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");

    const r = await cambiarConsignas(null, formularioConsignas(estacion.id, original, { "tiempos_maximos.pausa_s": "60" }));
    expect(r.ok).toBe(false);
    expect(r.errores).toEqual([
      {
        campo: "tiempos_maximos.pausa_s",
        mensaje:
          "Pausa de seguridad: debe ser mayor que el reposo de la niebla de la caja (90 s). " +
          "Sube la pausa, o baja el reposo en «Ajustes de la instalación», «Reposo tras la ráfaga»",
      },
    ]);
    // Llegó a la estación (la web no sabe el reposo) y no cambió nada.
    expect(escrituras.map((e) => e.ruta)).toEqual(["/api/consignas"]);
    expect(sim.estacion.consignas.tiempos_maximos.pausa_s).toBe(300);

    // Con el reposo más bajo en los ajustes, la misma pausa vale y no se manda nada de la ráfaga.
    await cliente(sim).cambiarAjustes({ atomizadores_reposo_s: 30 });
    const bien = await cambiarConsignas(null, formularioConsignas(estacion.id, original, { "tiempos_maximos.pausa_s": "60" }));
    expect(bien.ok).toBe(true);
    expect(JSON.stringify(escrituras.filter((e) => e.ruta === "/api/consignas"))).not.toMatch(/rafaga_s|reposo_s/);
  });

  it("con un firmware anterior la ráfaga y el reposo siguen en las consignas", async () => {
    const sim = await simulador(false);
    const { estacion } = alta(sim);
    const original = await cliente(sim).consignas();
    const escrituras = espiarEscrituras();
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const r = await cambiarConsignas(null, formularioConsignas(estacion.id, original, { "humedad.reposo_s": "45" }));
    expect(r.ok).toBe(true);
    expect(escrituras).toEqual([{ ruta: "/api/consignas", cuerpo: { humedad: { reposo_s: 45 } } }]);
  });

  it("el mensaje de la pausa también se entiende si viene de las consignas de noche", () => {
    expect(
      mensajeDeDetalle({
        campo: "tiempos_maximos.pausa_s",
        motivo: "debe ser mayor que el reposo de la niebla de la caja (atomizadores_reposo_s en /api/ajustes: 120)",
      }),
    ).toBe(
      "Pausa de seguridad: debe ser mayor que el reposo de la niebla de la caja (120 s). " +
        "Sube la pausa, o baja el reposo en «Ajustes de la instalación», «Reposo tras la ráfaga»",
    );
    expect(
      mensajeDeDetalleAjustes({
        campo: "atomizadores_reposo_s",
        motivo: "debe ser menor que tiempos_maximos.pausa_s de las consignas de noche (60)",
      }),
    ).toMatch(/^Reposo tras la ráfaga: debe ser menor que la pausa de seguridad \(60 s de noche\)\. Baja el reposo/);
    const dos = (dia: number, noche: number) =>
      mensajesDeDetallesAjustes([
        { campo: "altitud_m", motivo: "debe estar entre 0 y 3000" },
        { campo: "atomizadores_reposo_s", motivo: `debe ser menor que tiempos_maximos.pausa_s de las consignas de día (${dia})` },
        { campo: "atomizadores_reposo_s", motivo: `debe ser menor que tiempos_maximos.pausa_s de las consignas de noche (${noche})` },
      ]).map((m) => m.mensaje);
    expect(dos(300, 60)).toEqual([
      "Altitud: debe estar entre 0 y 3000 m",
      "Reposo tras la ráfaga: debe ser menor que la pausa de seguridad (300 s de día y 60 s de noche). " +
        "Baja el reposo, o sube la pausa en «Cambiar consignas», «Salvaguardas: tiempos máximos»",
    ]);
  });
});

describe("los errores de la estación, en su campo", () => {
  const resultado = {
    ok: false,
    marca: 1,
    errores: [
      { campo: "atomizadores_reposo_s", mensaje: "Reposo tras la ráfaga: no cabe" },
      { campo: "", mensaje: "general" },
    ],
  };

  it("mientras el campo siga con lo que se envió", () => {
    const enviados = { atomizadores_reposo_s: "300", altitud_m: "0" };
    expect(erroresVigentes(resultado, enviados, enviados)).toEqual(
      new Map([["atomizadores_reposo_s", ["Reposo tras la ráfaga: no cabe"]]]),
    );
    // Tocar otro campo no lo quita; cambiar ese, sí.
    expect(erroresVigentes(resultado, enviados, { ...enviados, altitud_m: "620" }).size).toBe(1);
    expect(erroresVigentes(resultado, enviados, { ...enviados, atomizadores_reposo_s: "30" }).size).toBe(0);
    // Un resultado bueno, o sin foto de lo enviado, no deja nada.
    expect(erroresVigentes({ ...resultado, ok: true }, enviados, enviados).size).toBe(0);
    expect(erroresVigentes(resultado, null, enviados).size).toBe(0);
  });
});

describe("lo que no viaja de una caja a otra", () => {
  it("el traslado de consignas no se lleva la ráfaga ni el reposo", async () => {
    const db = nuevaBase();
    const origen = await simulador(false, "caja1");
    const destino = await simulador(false, "caja2");
    await cliente(origen).cambiarConsignas({ humedad: { objetivo_pct: 82, reposo_s: 45, rafaga_s: 20 } });
    const deOrigen = await cliente(origen).consignas();
    const deDestino = await cliente(destino).consignas();
    expect(consignasQueViajan(deOrigen, deDestino).humedad).toEqual({ objetivo_pct: 82, banda_pct: 5 });
    const r = await llevarConsignas(alta(origen, db).estacion, alta(destino, db).estacion, null, {}, db);
    expect(r.ok).toBe(true);
    expect(destino.estacion.consignas.humedad).toEqual({ objetivo_pct: 82, banda_pct: 5, rafaga_s: 120, reposo_s: 0 });

    // A una caja con la ráfaga en los ajustes tampoco: sus consignas no los traen.
    const nueva = await simulador(true, "caja3");
    expect(consignasQueViajan(deOrigen, await cliente(nueva).consignas()).humedad).toEqual({
      objetivo_pct: 82,
      banda_pct: 5,
      regular: true,
      maxima_pct: null,
      modo: "humedad",
    });
  });

  it("un perfil no guarda la ráfaga ni el reposo", () => {
    const { tiempos_maximos: _, ...delCultivo } = CONSIGNAS_DE_FABRICA;
    void _;
    const r = validarPerfil({ ...delCultivo, humedad: { ...CONSIGNAS_DE_FABRICA.humedad, reposo_s: 45 } });
    expect(r.ok && r.consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5 });
    expect(SIN_RAFAGAS.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
  });
});

describe("explicación de los atomizadores con la ráfaga en los ajustes", () => {
  const act = (cambios: Partial<EstadoActuador>): EstadoActuador => ({
    instalado: true,
    encendido: false,
    motivo: "en_consigna",
    encendido_s: 0,
    bloqueo_restante_s: 0,
    ...cambios,
  });
  const ctx = (extra: Partial<ContextoExplicacion> = {}): ContextoExplicacion => ({
    control: { humedad_pct: 82, temperatura_c: 22, co2_ppm: 800 },
    consignas: SIN_RAFAGAS,
    ...extra,
  });

  it("cita la ráfaga y el reposo de los ajustes", () => {
    const rafagaCaja = rafagaDeAjustes({ ...CON_RAFAGA, atomizadores_reposo_s: 45 });
    expect(rafagaCaja).toEqual({ rafaga_s: 30, reposo_s: 45 });
    expect(rafagaDeAjustes(AJUSTES_DE_FABRICA)).toBeNull();
    expect(explicarActuador("atomizador_a", act({ motivo: "reposo" }), ctx({ rafagaCaja })).frase).toBe(
      "En reposo entre ráfagas: espera 45 s a que la niebla se reparta antes de volver a medir la humedad",
    );
    expect(
      explicarActuador("atomizador_a", act({ motivo: "bajo_consigna", encendido: true, encendido_s: 3 }), ctx({ rafagaCaja })).frase,
    ).toMatch(/^Nebulizando una ráfaga de 30 s \(lleva 3 s\)/);
  });

  it("sin los ajustes leídos no se inventa el reposo, ni con el autoajuste", () => {
    const autoajuste = { activo: true, ganancia_pct_s: 0.5, aprendida: true, ciclos: 3, rafaga_s: 0 };
    expect(explicarActuador("atomizador_a", act({ motivo: "reposo" }), ctx({ autoajuste })).frase).toBe(
      "En reposo entre ráfagas: espera a que la niebla se reparta antes de volver a medir la humedad",
    );
    // Con el reposo de la caja a 0, el del autoajuste es de 1 min.
    expect(
      explicarActuador("atomizador_a", act({ motivo: "reposo" }), ctx({ autoajuste, rafagaCaja: { rafaga_s: 30, reposo_s: 0 } }))
        .frase,
    ).toBe("En reposo entre ráfagas: espera 1 min a que la niebla se reparta antes de volver a medir la humedad");
  });
});
