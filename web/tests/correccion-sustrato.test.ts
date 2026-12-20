// Corrección de calibración de la sonda del sustrato (docs/api.md: `correccion_sustrato_c` en
// `/api/ajustes`, `sensores.sustrato.medido` y la capacidad `correccion_sustrato`): la
// validación copiada del firmware, el cliente, el simulador, el campo en Configuración ›
// Instalación (solo con la capacidad y la sonda marcada) y el evento al cambiarla.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import {
  describirCambiosAjustes,
  mensajeDeDetalleAjustes,
  validarFormularioAjustes,
  valoresAjustesDesde,
} from "@/lib/ajustes-formulario";
import {
  AJUSTES_DE_FABRICA,
  CORRECCION_SUSTRATO_MAXIMA_C,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conCorreccionSustrato,
  corregirSustrato,
  sinCorreccionSustrato,
} from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, comprobarAjustes, comprobarEstado } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type Ajustes, type LecturaSustrato } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CON_SONDA: Ajustes = { ...AJUSTES_DE_FABRICA, sonda_sustrato: true };

describe("validación de correccion_sustrato_c (copia de la del firmware)", () => {
  it("de fábrica 0, de −10 a 10 °C con un decimal como mucho", () => {
    expect(AJUSTES_DE_FABRICA.correccion_sustrato_c).toBe(0);
    expect(CORRECCION_SUSTRATO_MAXIMA_C).toBe(10);
    for (const v of [-10, -4.3, 0, 0.1, 9.7, 10]) {
      expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { correccion_sustrato_c: v })).toEqual({
        ok: true,
        ajustes: { ...AJUSTES_DE_FABRICA, correccion_sustrato_c: v },
      });
    }
    const error = (valor: unknown) => combinarYValidarAjustes(AJUSTES_DE_FABRICA, { correccion_sustrato_c: valor });
    expect(error(10.1)).toEqual({ ok: false, detalles: [{ campo: "correccion_sustrato_c", motivo: "debe estar entre -10 y 10" }] });
    expect(error(-12)).toEqual({ ok: false, detalles: [{ campo: "correccion_sustrato_c", motivo: "debe estar entre -10 y 10" }] });
    expect(error(4.35)).toEqual({ ok: false, detalles: [{ campo: "correccion_sustrato_c", motivo: "debe tener un decimal como mucho" }] });
    for (const malo of ["1", true, null, [1]]) {
      expect(error(malo)).toEqual({ ok: false, detalles: [{ campo: "correccion_sustrato_c", motivo: "debe ser un número" }] });
    }
    // Sin «-0».
    const r = combinarYValidarAjustes({ ...AJUSTES_DE_FABRICA, correccion_sustrato_c: 2 }, { correccion_sustrato_c: -0 });
    expect(r.ok && Object.is(r.ajustes.correccion_sustrato_c, 0)).toBe(true);
  });

  it("un firmware sin la capacidad no la conoce", () => {
    const viejo = sinCorreccionSustrato(AJUSTES_DE_FABRICA);
    expect(conCorreccionSustrato(viejo)).toBe(false);
    expect(conCorreccionSustrato(AJUSTES_DE_FABRICA)).toBe(true);
    expect(combinarYValidarAjustes(viejo, { correccion_sustrato_c: 1 })).toEqual({
      ok: false,
      detalles: [{ campo: "correccion_sustrato_c", motivo: "campo desconocido" }],
    });
    expect(ajustesDeFabricaComo(viejo)).toEqual(viejo);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
  });

  it("corregirSustrato suma como el firmware: a 0 la medida tal cual, sin ruido binario", () => {
    expect(corregirSustrato(24.5625, 0)).toBe(24.5625);
    expect(corregirSustrato(20.0625, 4.3)).toBe(24.3625);
    expect(corregirSustrato(20.0625, -4.3)).toBe(15.7625);
    expect(Object.is(corregirSustrato(-0.1, 0.1), 0)).toBe(true);
  });
});

describe("cliente: ajustes y estado", () => {
  it("comprobarAjustes lee el campo y acepta su falta", () => {
    expect(comprobarAjustes({ ...AJUSTES_DE_FABRICA, correccion_sustrato_c: -4.3 }).correccion_sustrato_c).toBe(-4.3);
    expect(comprobarAjustes(sinCorreccionSustrato(AJUSTES_DE_FABRICA))).not.toHaveProperty("correccion_sustrato_c");
  });

  it("comprobarEstado lee sensores.sustrato.medido y lo deja fuera si no viene", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sondaSustrato: true, sesgoSustrato_c: -4.3 });
    e.ajustes = { ...e.ajustes, correccion_sustrato_c: 4.3 };
    e.paso(1);
    const crudo = JSON.parse(JSON.stringify(e.estado()));
    const leido = comprobarEstado(crudo).sensores.sustrato!;
    expect(leido.medido?.temperatura_c).toBeTypeOf("number");
    const { medido: _m, ...sinMedido } = crudo.sensores.sustrato;
    void _m;
    expect(comprobarEstado({ ...crudo, sensores: { ...crudo.sensores, sustrato: sinMedido } }).sensores.sustrato).not.toHaveProperty("medido");
    expect(() =>
      comprobarEstado({ ...crudo, sensores: { ...crudo.sensores, sustrato: { ...sinMedido, medido: { temperatura_c: "20" } } } }),
    ).toThrow();
  });
});

describe("simulador", () => {
  it("anuncia la capacidad y publica lo medido más la corrección, con lo medido aparte", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sondaSustrato: true, sesgoSustrato_c: -4.3 });
    expect(e.info().capacidades).toContain(CAPACIDADES.correccion_sustrato);
    e.paso(1);
    const sin = e.estado().sensores.sustrato!;
    expect(sin.temperatura_c).toBe(sin.medido?.temperatura_c);
    const r = combinarYValidarAjustes(e.ajustes, { correccion_sustrato_c: 4.3 });
    if (!r.ok) throw new Error("debería valer");
    e.ajustes = r.ajustes;
    const con = e.estado().sensores.sustrato!;
    expect(con.medido?.temperatura_c).toBe(sin.medido?.temperatura_c);
    expect(con.temperatura_c).toBe(corregirSustrato(sin.medido!.temperatura_c!, 4.3));
    // La sonda solo informa: los actuadores y el control no cambian.
    const otra = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sondaSustrato: true, sesgoSustrato_c: -4.3 });
    otra.paso(1);
    expect(e.estado().actuadores).toEqual(otra.estado().actuadores);
    expect(e.estado().control).toEqual(otra.estado().control);
  });

  it("sinCorreccionSustrato imita un firmware anterior: ni capacidad, ni ajuste, ni medido", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sondaSustrato: true, sinCorreccionSustrato: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.correccion_sustrato);
    expect(e.info().capacidades).toContain(CAPACIDADES.ciclo);
    expect(e.ajustes).not.toHaveProperty("correccion_sustrato_c");
    e.paso(1);
    expect(e.estado().sensores.sustrato).not.toHaveProperty("medido");
  });
});

describe("campo en Configuración › Instalación", () => {
  const render = (ajustes: Ajustes, sustrato?: LecturaSustrato) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: {
          id: 1,
          capacidades: [CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2, CAPACIDADES.sustrato, CAPACIDADES.correccion_sustrato],
          version_api: 1,
        },
        ajustes,
        errorAjustes: null,
        ...(sustrato ? { sustrato } : {}),
      }),
    );

  it("sale con la capacidad y la sonda activada, con su valor, cómo calibrarla y lo medido sin corregir", () => {
    const html = render(
      { ...CON_SONDA, correccion_sustrato_c: 4.3 },
      { ok: true, temperatura_c: 24.3625, edad_s: 1, medido: { temperatura_c: 20.0625 } },
    );
    expect(html).toContain("Corrección de la sonda del sustrato");
    const campo = html.match(/<input[^>]*id="ajuste-correccion-sustrato"[^>]*>/)?.[0] ?? "";
    expect(campo).toContain('name="correccion_sustrato_c"');
    expect(campo).toContain('value="4,3"');
    expect(html).toContain("De −10 a 10 °C, con un decimal");
    expect(html).toMatch(/junto al SHT45 unos minutos/);
    expect(html).toMatch(/<strong data-sustrato-medido="true">20,06 °C<\/strong>/);
    expect(html).toMatch(/<strong data-sustrato-corregido="true">24,36 °C<\/strong>/);
  });

  it("no sale con la sonda desactivada ni con un firmware sin la capacidad", () => {
    expect(render(AJUSTES_DE_FABRICA)).not.toContain('name="correccion_sustrato_c"');
    expect(render(sinCorreccionSustrato(CON_SONDA))).not.toContain('name="correccion_sustrato_c"');
    // Sin lectura de la sonda, el campo sin la frase de lo medido.
    const sinLectura = render(CON_SONDA, { ok: false, temperatura_c: null, edad_s: 30, medido: { temperatura_c: null } });
    expect(sinLectura).toContain('name="correccion_sustrato_c"');
    expect(sinLectura).not.toContain("data-sustrato-medido");
  });

  it("el formulario lee la coma y el menos tipográfico y manda solo lo tocado", () => {
    const valores = valoresAjustesDesde(CON_SONDA);
    expect(valores.correccion_sustrato_c).toBe("0");
    expect(validarFormularioAjustes(CON_SONDA, { ...valores, correccion_sustrato_c: " 4,3 " })).toEqual({
      ok: true,
      cambio: { correccion_sustrato_c: 4.3 },
      ajustes: { ...CON_SONDA, correccion_sustrato_c: 4.3 },
    });
    expect(validarFormularioAjustes(CON_SONDA, { ...valores, correccion_sustrato_c: "−0,5" })).toMatchObject({
      ok: true,
      cambio: { correccion_sustrato_c: -0.5 },
    });
    const fuera = validarFormularioAjustes(CON_SONDA, { ...valores, correccion_sustrato_c: "12" });
    expect(fuera.ok).toBe(false);
    if (!fuera.ok) {
      expect(fuera.detalles.map(mensajeDeDetalleAjustes)).toEqual([
        "Corrección de la sonda del sustrato: debe estar entre −10 y 10 °C",
      ]);
    }
    expect(validarFormularioAjustes(CON_SONDA, { ...valores, correccion_sustrato_c: "" })).toEqual({
      ok: false,
      detalles: [{ campo: "correccion_sustrato_c", motivo: "falta el valor (0 es sin corrección)" }],
    });
    // Con la sonda desmarcada el campo no se ve: la corrección guardada se queda.
    const guardada = { ...CON_SONDA, correccion_sustrato_c: 2 };
    expect(
      validarFormularioAjustes(guardada, { ...valoresAjustesDesde(guardada), sonda_sustrato: false, correccion_sustrato_c: "5" }),
    ).toEqual({ ok: true, cambio: { sonda_sustrato: false }, ajustes: { ...guardada, sonda_sustrato: false } });
  });

  it("el cambio se describe con su signo", () => {
    expect(describirCambiosAjustes(CON_SONDA, { ...CON_SONDA, correccion_sustrato_c: 4.3 })).toEqual([
      "Corrección de la sonda del sustrato 0 → +4,3 °C",
    ]);
  });
});

describe("acción de ajustes contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, sondaSustrato: true });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
  });

  function formulario(original: Ajustes, correccion: string): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    if (original.calentador_instalado) datos.set("calentador_instalado", "on");
    datos.set("altitud_m", String(original.altitud_m));
    if (original.sonda_sustrato) datos.set("sonda_sustrato", "on");
    if (original.atomizadores_autoajuste) datos.set("atomizadores_autoajuste", "on");
    if (original.ventilador_potencia_pct !== undefined) {
      datos.set("ventilador_potencia_pct", String(original.ventilador_potencia_pct));
    }
    datos.set("correccion_sustrato_c", correccion);
    return datos;
  }

  it("cambia la corrección en la estación y la anota como evento de la estación", async () => {
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    const original = sim.estacion.ajustes;
    const r = await cambiarAjustes(null, formulario(original, "4,3"));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toContain("Corrección de la sonda del sustrato 0 → +4,3 °C");
    expect(sim.estacion.ajustes.correccion_sustrato_c).toBe(4.3);
    expect(await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).ajustes()).toMatchObject({ correccion_sustrato_c: 4.3 });
    const eventos = listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((e) => e.tipo === "ajustes");
    expect(eventos).toHaveLength(1);
    expect(eventos[0].mensaje).toBe(
      "Ajustes de la instalación cambiados desde la web: Corrección de la sonda del sustrato 0 → +4,3 °C",
    );
    expect(eventos[0].datos).toEqual({ anterior: { correccion_sustrato_c: 0 }, nuevo: { correccion_sustrato_c: 4.3 } });
  });

  it("fuera de rango no llega a la estación", async () => {
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    const r = await cambiarAjustes(null, formulario(sim.estacion.ajustes, "10,5"));
    expect(r.ok).toBe(false);
    expect(sim.estacion.ajustes.correccion_sustrato_c).toBe(0);
  });
});
