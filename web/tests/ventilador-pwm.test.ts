// Potencia del ventilador por PWM (docs/api.md: `ventilador_potencia_pct` en /api/ajustes,
// `actuadores.ventilador.potencia_pct` y la capacidad `ventilador_pwm`). Es un ajuste de la
// instalación: no cambia cuándo se enciende el ventilador, solo a qué potencia gira. El
// simulador lo reproduce (el aire que mueve escala con la potencia), el cliente lo valida
// y el panel lo ofrece solo si el firmware lo trae.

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
  RAFAGA_CAJA_DE_FABRICA,
  POTENCIAS_VENTILADOR,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conPotenciaVentilador,
  sinCorreccionSht45,
  sinCorreccionSustrato,
  sinCorreccionClima2,
  sinLugarSonda,
  sinPolaridad,
  sinPotenciaVentilador,
  sinAutoajuste,
} from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, ErrorEstacion, comprobarAjustes } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type Ajustes } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";
import { caudalVentilador, pasoRealista } from "../simulador/fisica";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");

describe("validación de ventilador_potencia_pct (copia de la del firmware)", () => {
  it("de fábrica va al 100 %: todo o nada, como antes de poder regularlo", () => {
    expect(AJUSTES_DE_FABRICA.ventilador_potencia_pct).toBe(100);
  });

  it("vale de 30 a 100 en pasos de 5", () => {
    expect(POTENCIAS_VENTILADOR).toEqual([30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]);
    for (const p of POTENCIAS_VENTILADOR) {
      expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { ventilador_potencia_pct: p })).toEqual({
        ok: true,
        ajustes: { ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: p },
      });
    }
  });

  it("rechaza lo que queda fuera del rango, un paso que no vale y lo que no es un entero", () => {
    const motivo = (valor: unknown) => {
      const r = combinarYValidarAjustes(AJUSTES_DE_FABRICA, { ventilador_potencia_pct: valor });
      return r.ok ? null : r.detalles;
    };
    for (const fuera of [25, 0, -30, 105, 1000]) {
      expect(motivo(fuera)).toEqual([{ campo: "ventilador_potencia_pct", motivo: "debe estar entre 30 y 100" }]);
    }
    for (const paso of [31, 62, 99]) {
      expect(motivo(paso)).toEqual([{ campo: "ventilador_potencia_pct", motivo: "debe ser múltiplo de 5" }]);
    }
    for (const raro of [47.5, "60", true, null, [60]]) {
      expect(motivo(raro)).toEqual([{ campo: "ventilador_potencia_pct", motivo: "debe ser un número entero" }]);
    }
  });

  it("con un firmware que no lo trae es un campo desconocido", () => {
    const viejo = sinPotenciaVentilador(AJUSTES_DE_FABRICA);
    expect(viejo).not.toHaveProperty("ventilador_potencia_pct");
    expect(conPotenciaVentilador(viejo)).toBe(false);
    expect(conPotenciaVentilador(AJUSTES_DE_FABRICA)).toBe(true);
    expect(combinarYValidarAjustes(viejo, { ventilador_potencia_pct: 60 })).toEqual({
      ok: false,
      detalles: [{ campo: "ventilador_potencia_pct", motivo: "campo desconocido" }],
    });
    expect(ajustesDeFabricaComo(viejo)).toEqual(viejo);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
  });

  it("comprobarAjustes acepta el ajuste y también su falta", () => {
    expect(comprobarAjustes({ ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: 45 }).ventilador_potencia_pct).toBe(45);
    expect(comprobarAjustes(sinPotenciaVentilador(AJUSTES_DE_FABRICA))).not.toHaveProperty("ventilador_potencia_pct");
    expect(() => comprobarAjustes({ ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: "45" })).toThrow(ErrorEstacion);
  });
});

describe("formulario de ajustes: potencia del ventilador", () => {
  it("manda solo la potencia cuando es lo único que cambia y la describe con su unidad", () => {
    const valores = { ...valoresAjustesDesde(AJUSTES_DE_FABRICA), ventilador_potencia_pct: "60" };
    const r = validarFormularioAjustes(AJUSTES_DE_FABRICA, valores);
    expect(r).toEqual({
      ok: true,
      cambio: { ventilador_potencia_pct: 60 },
      ajustes: { ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: 60 },
    });
    expect(describirCambiosAjustes(AJUSTES_DE_FABRICA, { ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: 60 })).toEqual([
      "Potencia del ventilador 100 → 60 %",
    ]);
  });

  it("sin tocarla no se envía, y un valor que no vale se rechaza antes de enviar", () => {
    expect(validarFormularioAjustes(AJUSTES_DE_FABRICA, valoresAjustesDesde(AJUSTES_DE_FABRICA))).toMatchObject({
      ok: true,
      cambio: {},
    });
    const malo = validarFormularioAjustes(AJUSTES_DE_FABRICA, {
      ...valoresAjustesDesde(AJUSTES_DE_FABRICA),
      ventilador_potencia_pct: "20",
    });
    expect(malo).toEqual({
      ok: false,
      detalles: [{ campo: "ventilador_potencia_pct", motivo: "debe estar entre 30 y 100" }],
    });
    expect(mensajeDeDetalleAjustes({ campo: "ventilador_potencia_pct", motivo: "debe estar entre 30 y 100" })).toBe(
      "Potencia del ventilador: debe estar entre 30 y 100 %",
    );
    const paso = validarFormularioAjustes(AJUSTES_DE_FABRICA, {
      ...valoresAjustesDesde(AJUSTES_DE_FABRICA),
      ventilador_potencia_pct: "62",
    });
    expect(paso).toMatchObject({ ok: false, detalles: [{ motivo: "debe ser múltiplo de 5" }] });
    const vacio = validarFormularioAjustes(AJUSTES_DE_FABRICA, {
      ...valoresAjustesDesde(AJUSTES_DE_FABRICA),
      ventilador_potencia_pct: "",
    });
    expect(vacio).toMatchObject({ ok: false, detalles: [{ campo: "ventilador_potencia_pct", motivo: "falta el valor" }] });
  });

  it("con un firmware anterior ni se lee ni se envía", () => {
    const viejo = sinPotenciaVentilador(AJUSTES_DE_FABRICA);
    expect(valoresAjustesDesde(viejo)).not.toHaveProperty("ventilador_potencia_pct");
    const r = validarFormularioAjustes(viejo, { ...valoresAjustesDesde(viejo), ventilador_potencia_pct: "60" });
    expect(r).toMatchObject({ ok: true, cambio: {} });
  });

  const render = (ajustes: Ajustes) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: {
          id: 1,
          capacidades: [CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2, CAPACIDADES.ventilador_pwm],
          version_api: 1,
        },
        ajustes,
        errorAjustes: null,
      }),
    );

  it("el desplegable sale si el firmware trae el ajuste, con sus 15 potencias y la advertencia", () => {
    const html = render({ ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: 45 });
    expect(html).toContain('<label for="ajuste-potencia-ventilador">Potencia del ventilador</label>');
    const lista = html.match(/<select id="ajuste-potencia-ventilador"[\s\S]*?<\/select>/)?.[0] ?? "";
    expect(lista).toContain('name="ventilador_potencia_pct"');
    expect(lista.match(/<option/g)).toHaveLength(15);
    expect(lista).toMatch(/<option value="45" selected="">45<\/option>/);
    expect(lista).toContain('<option value="30">30</option>');
    expect(lista).toContain('<option value="100">100</option>');
    expect(html).toMatch(/por debajo de cierta potencia el ventilador puede no girar/);
    expect(html).toMatch(/no cambia cuándo se enciende/);
  });

  it("con un firmware anterior no hay desplegable", () => {
    const html = render(sinPotenciaVentilador(AJUSTES_DE_FABRICA));
    expect(html).toContain("Esta caja lleva calentador");
    expect(html).not.toContain("ventilador_potencia_pct");
    expect(html).not.toContain("Potencia del ventilador");
  });
});

describe("simulador: potencia del ventilador", () => {
  // Con un MOSFET declarado en el ventilador: es lo único que se regula por PWM.
  const nueva = (opciones: ConstructorParameters<typeof EstacionSimulada>[0] = { nombre: "x" }) =>
    new EstacionSimulada({ aleatorio: () => 0.5, conmutadores: { ventilador: "mosfet" }, ...opciones });

  it("anuncia la capacidad y el estado dice la potencia real: la del ajuste encendido y 0 apagado", () => {
    const e = nueva();
    expect(e.info().capacidades).toContain(CAPACIDADES.ventilador_pwm);
    // Nada más arrancar hace una renovación: encendido, al 100 % de fábrica.
    e.paso(1);
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: 100 });
    e.aplicarAjustes({ ...e.ajustes, ventilador_potencia_pct: 45 });
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: 45 });
    // Terminada la renovación (60 s), apagado y 0.
    for (let i = 0; i < 90; i++) e.paso(1);
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: false, potencia_pct: 0 });
  });

  it("la potencia no cambia cuándo se enciende ni cuánto: solo lo que dice potencia_pct", () => {
    const al100 = nueva({ nombre: "a", semilla: 7 });
    const al30 = nueva({ nombre: "b", semilla: 7 });
    al30.aplicarAjustes({ ...al30.ajustes, ventilador_potencia_pct: 30 });
    // Una hora sin CO₂ que suba: el ventilador solo hace sus renovaciones.
    al100.co2_ppm = 450;
    al30.co2_ppm = 450;
    let encendidos = 0;
    for (let t = 0; t < 2000; t++) {
      al100.paso(1);
      al30.paso(1);
      const a = al100.estado().actuadores.ventilador;
      const b = al30.estado().actuadores.ventilador;
      if (a.motivo !== "renovacion" && a.motivo !== "en_consigna") continue;
      if (b.motivo !== "renovacion" && b.motivo !== "en_consigna") continue;
      expect(b.encendido).toBe(a.encendido);
      expect(a.potencia_pct).toBe(a.encendido ? 100 : 0);
      expect(b.potencia_pct).toBe(b.encendido ? 30 : 0);
      if (a.encendido) encendidos++;
    }
    expect(encendidos).toBeGreaterThan(60);
  });

  it("sinVentiladorPwm imita un firmware anterior: ni capacidad ni ajuste, y siempre 0 o 100", () => {
    const e = nueva({ nombre: "x", sinVentiladorPwm: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.ventilador_pwm);
    expect(e.info().capacidades).toContain(CAPACIDADES.sustrato);
    expect(e.ajustes).toEqual(sinLugarSonda(sinCorreccionSustrato(sinCorreccionSht45(sinPolaridad(sinAutoajuste(sinPotenciaVentilador(sinCorreccionClima2(AJUSTES_DE_FABRICA))))))));
    e.paso(1);
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: 100 });
  });

  it("con el ventilador en un relé activo a nivel bajo no se regula: gira al 100 %", () => {
    const e = nueva();
    e.activoBajo = { ventilador: true };
    e.aplicarAjustes({ ...e.ajustes, ventilador_potencia_pct: 40 });
    e.paso(1);
    expect(e.potenciaVentilador_pct()).toBe(100);
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: 100 });
  });

  it("la renovación de aire escala con la potencia (física realista)", () => {
    expect(caudalVentilador(false, 1)).toBe(0);
    expect(caudalVentilador(true)).toBe(1);
    expect(caudalVentilador(true, 0.3)).toBe(0.3);
    expect(caudalVentilador(true, 4)).toBe(1);
    const ambiente = { temperatura_c: 15, humedad_pct: 50, co2_ppm: 450 };
    const entradas = { atomizando: 0, calentador: false, puertaAbierta: false, produccionCo2_ppm_s: 0, ambiente };
    const dentro = { temperatura_c: 22, humedad_pct: 90, co2_ppm: 1500 };
    const cerrada = pasoRealista(dentro, { ...entradas, ventilador: false }, 30);
    const al30 = pasoRealista(dentro, { ...entradas, ventilador: true, potenciaVentilador: 0.3 }, 30);
    const al100 = pasoRealista(dentro, { ...entradas, ventilador: true, potenciaVentilador: 1 }, 30);
    const sinDecir = pasoRealista(dentro, { ...entradas, ventilador: true }, 30);
    // Al 30 % baja el CO₂, pero menos que al 100 %; sin decir potencia es el 100 %.
    expect(al30.co2_ppm).toBeLessThan(cerrada.co2_ppm - 100);
    expect(al100.co2_ppm).toBeLessThan(al30.co2_ppm - 100);
    expect(sinDecir).toEqual(al100);
    // Apagado, la potencia no cuenta.
    expect(pasoRealista(dentro, { ...entradas, ventilador: false, potenciaVentilador: 1 }, 30)).toEqual(cerrada);
  });

  it("y también en la física de juguete: a menos potencia, el CO₂ baja más despacio", () => {
    const co2Tras = (potencia: number) => {
      const e = nueva({ nombre: "x", semilla: 3 });
      e.aplicarAjustes({ ...e.ajustes, ventilador_potencia_pct: potencia });
      e.co2_ppm = 3000;
      // 40 s de ventilador por CO₂ alto.
      for (let i = 0; i < 40; i++) e.paso(1);
      expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: potencia });
      return e.co2_ppm;
    };
    const al100 = co2Tras(100);
    const al30 = co2Tras(30);
    expect(al100).toBeLessThan(3000);
    expect(al30).toBeLessThan(3000);
    expect(al30).toBeGreaterThan(al100 + 200);
  });
});

describe("cliente y acción contra el simulador: potencia del ventilador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
  });

  it("PUT /api/ajustes cambia la potencia y devuelve los ajustes completos", async () => {
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    const nuevos = await cliente.cambiarAjustes({ ventilador_potencia_pct: 55 });
    expect(nuevos).toEqual({ ...AJUSTES_DE_FABRICA, ...RAFAGA_CAJA_DE_FABRICA, ventilador_potencia_pct: 55 });
    expect(await cliente.ajustes()).toEqual(nuevos);
  });

  it("responde 422 fuera de 30–100 o con un paso que no vale, y no cambia nada", async () => {
    for (const malo of [25, 105, 62, 47.5, "60"]) {
      const r = await fetch(`http://127.0.0.1:${sim.puerto}/api/ajustes`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ventilador_potencia_pct: malo }),
      });
      expect(r.status).toBe(422);
      const cuerpo = (await r.json()) as { error: { codigo: string; detalles: { campo: string }[] } };
      expect(cuerpo.error.codigo).toBe("ajuste_invalido");
      expect(cuerpo.error.detalles[0].campo).toBe("ventilador_potencia_pct");
    }
    expect(sim.estacion.ajustes.ventilador_potencia_pct).toBe(100);
  });

  it("la acción del panel la cambia y lo anota en el diario", async () => {
    const { cambiarAjustes } = await acciones();
    const original = sim.estacion.ajustes;
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    datos.set("calentador_instalado", "on");
    datos.set("altitud_m", "0");
    datos.set("ventilador_potencia_pct", "40");
    datos.set("atomizadores_autoajuste", "on");
    const r = await cambiarAjustes(null, datos);
    expect(r.ok).toBe(true);
    expect(r.ajustes).toEqual({ ...AJUSTES_DE_FABRICA, ...RAFAGA_CAJA_DE_FABRICA, ventilador_potencia_pct: 40 });
    expect(sim.estacion.ajustes.ventilador_potencia_pct).toBe(40);
    expect(r.mensaje).toMatch(/Potencia del ventilador 100 → 40 %/);
    const [e] = listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "ajustes");
    expect(e).toMatchObject({
      datos: { anterior: { ventilador_potencia_pct: 100 }, nuevo: { ventilador_potencia_pct: 40 } },
    });
  });

  it("la acción rechaza una potencia que no vale sin llamar a la estación", async () => {
    const { cambiarAjustes } = await acciones();
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(sim.estacion.ajustes));
    datos.set("calentador_instalado", "on");
    datos.set("altitud_m", "0");
    datos.set("ventilador_potencia_pct", "20");
    datos.set("atomizadores_autoajuste", "on");
    const r = await cambiarAjustes(null, datos);
    expect(r.ok).toBe(false);
    expect(sim.estacion.ajustes.ventilador_potencia_pct).toBe(100);
  });
});
