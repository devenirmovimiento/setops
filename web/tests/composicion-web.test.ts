// La composición de cada estación en la base de la web (migración 38, src/lib/composicion.ts):
// piezas, fotos, diferencias, historial de cambios con su evento, lo visto en la placa y la
// prueba que marca un cambio como probado; y la acción de la subsección «Composición» con
// pines y salidas añadidas contra el simulador, y la propia subsección.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modeloDeFabrica, type ModeloComposicion } from "@/lib/api-estacion/composicion";
import { PIEZAS_CARGA, PIEZAS_CATALOGO, PIEZAS_SENSOR, catalogoCompletoCoherente, cargasDeFuncion, textoConsumo } from "@/lib/componentes/catalogo";
import {
  composicionVista,
  describirDiferencia,
  diferencias,
  fotoDe,
  guardarPieza,
  leerPiezas,
  listarCambios,
  marcarProbado,
  registrarCambioWeb,
  salidasSinProbar,
  sincronizarConPlaca,
} from "@/lib/composicion";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES } from "@/lib/db/migraciones";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones/1/composicion",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const CLAVE = "clave-de-la-caja";

const conExtra = (m: ModeloComposicion, id: string, funcion: string, pin: number): ModeloComposicion => ({
  ...m,
  salidas: [...m.salidas, { id, funcion, conmutador: "rele", activoBajo: false, pin, pinPulso: null, instalada: true }],
});

describe("catálogo completo", () => {
  it("tiene conmutadores, cargas de cada función y los sensores de cada hueco, sin ids repetidos", () => {
    expect(catalogoCompletoCoherente()).toBe(true);
    for (const f of ["humedad", "extraccion", "calor", "luz", "recirculacion", "rellenado", "riego"]) {
      expect(cargasDeFuncion(f).length, f).toBeGreaterThan(0);
    }
    expect(PIEZAS_CARGA.map((p) => p.id)).toEqual(
      expect.arrayContaining(["atomizador", "atomizador-pulso", "ventilador-usb", "ventilador-pc-pwm", "almohadilla-calefactora", "tira-led-5v", "tira-led-12v", "ventilador-interior", "bomba-5v", "bomba-riego-5v"]),
    );
    expect([...new Set(PIEZAS_SENSOR.map((p) => p.elemento))].sort()).toEqual(["bandeja", "deposito", "scd40", "sht45", "suelo", "sustrato"]);
    // Lo que es un motor lleva diodo; lo resistivo, no.
    expect(PIEZAS_CARGA.find((p) => p.id === "ventilador-usb")?.diodo).toBe(true);
    expect(PIEZAS_CARGA.find((p) => p.id === "almohadilla-calefactora")?.diodo).toBe(false);
    expect(PIEZAS_CARGA.find((p) => p.id === "atomizador-pulso")?.pines).toBe("salida_y_pulso");
    for (const p of PIEZAS_CATALOGO) expect(p.notas.length, p.id).toBeGreaterThan(0);
    expect(textoConsumo({ corriente_ma: [300, 500], tension_v: 5 })).toBe("300–500 mA a 5 V");
    expect(textoConsumo({ corriente_ma: [500, 1000], tension_v: 5 })).toBe("0,5–1 A a 5 V");
    expect(textoConsumo({ corriente_ma: [0, 0], tension_v: 3.3 })).toBe("sin consumo (contacto a 3,3 V)");
  });
});

describe("composición en la base (migración 38)", () => {
  let db: DatabaseSync;
  let estacion: Estacion;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(
      { nombre: "caja1", mac: "AA:BB:CC:DD:EE:01", version: "0.21.0", api: 1, hardware: "esp32", auth: "ninguna", capacidades: [] },
      "127.0.0.1:1",
      "manual",
      db,
    ).estacion;
  });
  afterEach(() => {
    db.close();
    compartida.db = null;
  });

  it("las piezas y los cambios leídos son objetos normales: se pueden pasar a un componente cliente", () => {
    guardarPieza(estacion.id, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb" }, 100, db);
    registrarCambioWeb(estacion.id, {}, fotoDe(modeloDeFabrica()), 100, db);
    // node:sqlite da filas sin prototipo; Next las rechaza al pasarlas a un componente cliente
    // («Only plain objects… null prototypes are not supported»), y la página entera fallaba.
    const piezas = leerPiezas(estacion.id, db);
    expect(piezas.length).toBeGreaterThan(0);
    for (const p of piezas) expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
    for (const c of listarCambios(estacion.id, 10, db)) expect(Object.getPrototypeOf(c)).toBe(Object.prototype);
  });

  it("es la 38 y crea sus tablas, que se borran con la estación", () => {
    expect(MIGRACIONES.find((m) => m.id === 38)?.nombre).toMatch(/composición/);
    guardarPieza(estacion.id, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb" }, 100, db);
    registrarCambioWeb(estacion.id, {}, fotoDe(modeloDeFabrica()), 100, db);
    db.prepare("DELETE FROM estaciones WHERE id = ?").run(estacion.id);
    for (const t of ["composicion_piezas", "composicion_cambios", "composicion_vista"]) {
      expect((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n, t).toBe(0);
    }
  });

  it("guarda, cambia y borra piezas; rechaza lo que no es del catálogo", () => {
    expect(guardarPieza(estacion.id, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb", modelo: "  Noctua  " }, 100, db)).toBe(true);
    expect(guardarPieza(estacion.id, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb", modelo: "Noctua" }, 101, db)).toBe(false);
    expect(leerPiezas(estacion.id, db)).toEqual([
      { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb", modelo: "Noctua", notas: null, actualizada_en: 100 },
    ]);
    expect(() => guardarPieza(estacion.id, { elemento: "ventilador", rol: "carga", pieza: "turbina" }, 100, db)).toThrow(/catálogo/);
    expect(guardarPieza(estacion.id, { elemento: "ventilador", rol: "carga", pieza: null, modelo: "" }, 102, db)).toBe(true);
    expect(leerPiezas(estacion.id, db)).toEqual([]);
  });

  it("las diferencias: lo que cambia de cada elemento, lo añadido y lo quitado", () => {
    const antes = fotoDe(conExtra(modeloDeFabrica(), "ventilador_2", "extraccion", 14));
    const despues = fotoDe(conExtra(modeloDeFabrica({ ventilador: "rele" }), "atomizador_c", "humedad", 13), [
      { elemento: "atomizador_c", rol: "carga", pieza: "atomizador", modelo: null, notas: null, actualizada_en: 0 },
    ]);
    const difs = diferencias(antes, despues);
    expect(difs.map((d) => d.elemento)).toEqual(["ventilador", "atomizador_c", "ventilador_2"]);
    expect(difs.map(describirDiferencia)).toEqual([
      "Ventilador: conmutador sin declarar → relé",
      "Atomizador C: añadida (Atomizador ultrasónico de 20 mm, GPIO 13, relé)",
      "Ventilador 2: quitada",
    ]);
    expect(diferencias(antes, antes)).toEqual([]);
  });

  it("un cambio desde la web: una fila por elemento, un evento y la foto vista; después, probado", () => {
    const antes = fotoDe(modeloDeFabrica());
    const despues = fotoDe(conExtra(modeloDeFabrica(), "atomizador_c", "humedad", 13));
    const difs = registrarCambioWeb(estacion.id, antes, despues, 1000, db);
    expect(difs).toHaveLength(1);
    const [c] = listarCambios(estacion.id, 50, db);
    expect(c).toMatchObject({ ts: 1000, elemento: "atomizador_c", antes: null, origen: "web", probado_en: null });
    expect(c.despues).toMatchObject({ funcion: "humedad", pin: 13 });
    expect(salidasSinProbar(estacion.id, db)).toEqual(["atomizador_c"]);
    const [e] = listarEventos(estacion.id, {}, db).eventos.filter((x) => x.tipo === "composicion");
    expect(e).toMatchObject({ tipo: "composicion", gravedad: "info" });
    expect(e.mensaje).toBe("Composición cambiada desde la web: Atomizador C: añadida (Humedad (atomizador), GPIO 13, relé)");
    expect(marcarProbado(estacion.id, "atomizador_c", 1100, db)).toBe(1);
    expect(listarCambios(estacion.id, 50, db)[0].probado_en).toBe(1100);
    expect(salidasSinProbar(estacion.id, db)).toEqual([]);
    // Lo visto ya es lo nuevo: la siguiente lectura de la placa no ve nada distinto.
    expect(sincronizarConPlaca(estacion.id, conExtra(modeloDeFabrica(), "atomizador_c", "humedad", 13), 1200, db)).toEqual([]);
  });

  it("lo visto en la placa: la primera vez solo se apunta; un cambio por otro lado, con origen estacion y aviso", () => {
    expect(sincronizarConPlaca(estacion.id, modeloDeFabrica(), 100, db)).toEqual([]);
    expect(listarCambios(estacion.id, 50, db)).toEqual([]);
    const movido = modeloDeFabrica();
    movido.salidas[2].pin = 14;
    const difs = sincronizarConPlaca(estacion.id, movido, 200, db);
    expect(difs.map(describirDiferencia)).toEqual(["Ventilador: GPIO 27 → 14"]);
    expect(listarCambios(estacion.id, 50, db)[0]).toMatchObject({ origen: "estacion", elemento: "ventilador" });
    expect(listarEventos(estacion.id, {}, db).eventos.filter((x) => x.tipo === "composicion")[0]).toMatchObject({ gravedad: "aviso" });
    expect(sincronizarConPlaca(estacion.id, movido, 300, db)).toEqual([]);
    // Sin cambios, la foto sigue igual pero su fecha es la de la última lectura: la que se
    // enseña cuando la placa deja de responder.
    expect(composicionVista(estacion.id, db)).toEqual({ foto: fotoDe(movido), ts: 300 });
  });

  it("una estación que nunca se vio no tiene composición vista", () => {
    expect(composicionVista(estacion.id, db)).toBeNull();
  });
});

describe("acción y subsección «Composición» contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
  });

  const formulario = (campos: Record<string, string>) => {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return datos;
  };
  const accion = async (campos: Record<string, string>) => (await import("@/app/estaciones/[id]/acciones")).cambiarComposicion(null, formulario(campos));

  it("añade un atomizador con su carga, mueve el ventilador y lo apunta; la prueba lo marca probado", async () => {
    const r = await accion({
      pin_ventilador: "14",
      nueva_id: "atomizador_c",
      nueva_funcion: "humedad",
      nueva_pin: "13",
      nueva_carga: "atomizador",
      nueva_pieza: "ky-019",
      nueva_conmutador: "rele",
      confirmar: "on",
      clave: CLAVE,
    });
    expect(r).toMatchObject({ ok: true, reinicio: true });
    expect(r.cambiadas).toEqual(["ventilador", "atomizador_c"]);
    expect(Object.keys(r.composicion!.salidas).at(-1)).toBe("atomizador_c");
    expect(sim.estacion.estado().actuadores.ventilador.salida?.pin).toBe(14);
    expect(leerPiezas(estacion.id, db)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ elemento: "atomizador_c", rol: "carga", pieza: "atomizador" }),
        expect.objectContaining({ elemento: "atomizador_c", rol: "conmutador", pieza: "ky-019" }),
      ]),
    );
    expect(listarCambios(estacion.id, 50, db).map((c) => c.elemento).sort()).toEqual(["atomizador_c", "ventilador"]);

    // Probarla desde el panel marca su cambio como probado.
    const { probarSalida } = await import("@/app/estaciones/[id]/acciones");
    const { recolector } = await import("@/lib/recolector");
    await recolector().sondearDeNuevo(estacion).catch(() => {});
    const prueba = new FormData();
    prueba.set("estacion_id", String(estacion.id));
    prueba.set("prueba", "atomizador_c:encender");
    prueba.set("clave", CLAVE);
    const p = await probarSalida(null, prueba);
    expect(p).toMatchObject({ ok: true });
    expect(listarCambios(estacion.id, 50, db).find((c) => c.elemento === "atomizador_c")?.probado_en).not.toBeNull();

    // Y se quita: sus piezas se van.
    const quitada = await accion({ quitar_atomizador_c: "on", confirmar: "on", clave: CLAVE });
    expect(quitada).toMatchObject({ ok: true });
    expect(Object.keys(sim.estacion.estado().actuadores)).toHaveLength(4);
    expect(leerPiezas(estacion.id, db).filter((p) => p.elemento === "atomizador_c")).toEqual([]);
  });

  it("la validación espejo para lo que la estación rechazaría, sin pedir la contraseña", async () => {
    const r = await accion({ pin_ventilador: "25" });
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain("Ventilador, GPIO: el GPIO 25 ya lo usa salidas.atomizador_a.pin");
    expect(r.detalles).toEqual([{ campo: "salidas.ventilador.pin", motivo: "el GPIO 25 ya lo usa salidas.atomizador_a.pin" }]);
    const mal = await accion({ nueva_id: "bus", nueva_funcion: "humedad", nueva_pin: "13" });
    expect(mal.ok).toBe(false);
    expect(listarCambios(estacion.id, 50, db)).toEqual([]);
  });

  it("solo las piezas: no pide contraseña ni reinicia", async () => {
    const r = await accion({ carga_ventilador: "ventilador-usb", modelo_ventilador: "Sunon 50 mm" });
    expect(r).toMatchObject({ ok: true });
    expect(r.reinicio).toBeUndefined();
    expect(r.mensaje).toContain("Ventilador: carga — → Ventilador USB de 5 V (50 mm, sin escobillas); modelo de la carga — → Sunon 50 mm");
    expect(sim.estacion.uptime_s).toBeGreaterThanOrEqual(0);
  });

  it("la subsección pinta las salidas con su pieza, el formulario con pines y salida nueva, y los cambios", async () => {
    await accion({ carga_ventilador: "ventilador-usb" });
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const html = renderToStaticMarkup(
      await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina: "composicion" }),
    );
    expect(html).toContain('data-pagina="composicion"');
    expect(html).toMatch(/<tr data-salida="ventilador"[^>]*>[\s\S]*?<td data-titulo="Pieza" data-pieza-salida="ventilador"[^>]*>Ventilador USB de 5 V/);
    expect(html).toContain('name="pin_ventilador"');
    expect(html).toContain("data-salida-nueva");
    expect(html).toContain("data-pines-sensores");
    expect(html).toMatch(/<li data-cambio="ventilador" data-origen="web"/);
    expect(html).toContain(`href="/estaciones/${estacion.id}/composicion#salida-ventilador"`);
  });

  it("con un firmware sin salidas_extra: el formulario sin pines ni salida nueva", async () => {
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinSalidasExtra: true, claveOta: CLAVE });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const html = renderToStaticMarkup(
      await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina: "composicion" }),
    );
    expect(html).toContain("data-composicion");
    expect(html).not.toContain('name="pin_ventilador"');
    expect(html).not.toContain("data-salida-nueva");
    const r = await accion({ conmutador_ventilador: "rele", pieza_ventilador: "ky-019", confirmar: "on", clave: CLAVE });
    expect(r).toMatchObject({ ok: true, reinicio: true });
    expect(sim.estacion.conmutadores.ventilador).toBe("rele");
  });

  it("sin la capacidad composicion: solo lectura, con lo que dice la ficha", async () => {
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinComposicion: true, claveOta: CLAVE });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const html = renderToStaticMarkup(
      await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina: "composicion" }),
    );
    expect(html).toContain('data-sin-capacidad="composicion"');
    expect(html).not.toContain("data-composicion");
    expect(html).toMatch(/<tr data-salida="calentador"[^>]*>[\s\S]*?GPIO 33/);
  });
});
