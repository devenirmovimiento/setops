// pH y conductividad del agua (docs/api.md, capacidad `ph_ec`, firmware 0.42.0). Solo informan: la
// validación copiada del firmware, el cliente y el simulador, el agua que deriva, el asistente de
// calibración y su recordatorio, la franja de cada perfil y sus dos alertas, y lo que la web guarda
// y enseña solo en las cajas que llevan las sondas.

import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionAgua } from "@/app/componentes/seccion-agua";
import { MedidaAgua } from "@/app/componentes/tarjeta-estado";
import { calibrarSondaAgua, type EstadoAccionAgua } from "@/app/estaciones/[id]/acciones";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { leerCalibracionAgua } from "@/lib/api-estacion/agua";
import { AJUSTES_DE_FABRICA } from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, comprobarEstado, comprobarPlaca } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { CAPACIDADES, aguaMedida, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { validarFormularioAjustes, valoresAjustesDesde } from "@/lib/ajustes-formulario";
import { cerrarCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarCalibracionAgua, listarEventos } from "@/lib/eventos";
import { leerCamposFranja, textoFranja, textoFranjaAgua, validarFranjaAgua } from "@/lib/franja-agua";
import { franjaDeCaja } from "@/lib/franja-caja";
import { HORA_S, agregarHoras, guardarLectura, leerAgregadosHora } from "@/lib/historico";
import { estadoMantenimiento } from "@/lib/mantenimiento";
import { PERFILES_PREDEFINIDOS, buscarPerfil, crearPerfil } from "@/lib/perfiles";
import { importarPerfiles, FORMATO_ARCHIVO_PERFILES } from "@/lib/perfiles-archivo";
import { PIEZAS_COMPLETAS, piezasDeLaCaja } from "@/lib/piezas-caja";
import { piezasDeEstacion } from "@/lib/piezas-estacion";
import { crearCultivoConReceta } from "@/lib/recetas";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 11, 7, 11, 0, 0);
const AHORA_S = AHORA / 1000;
const DIA_S = 86_400;
const CLAVE = "clave-de-pruebas";
const SIN_ACTIVIDAD = { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 };
const FRANJA = { ph: { minimo: 5.5, maximo: 6.5 }, ec: { minimo: 1000, maximo: 1600 } };

function pasos(e: EstacionSimulada, segundos: number) {
  for (let s = 0; s < segundos; s++) e.paso(1);
}
function caja(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, sondasAgua: true, ...opciones });
  pasos(e, 5);
  return e;
}
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));

describe("la calibración, con los motivos del firmware", () => {
  it("cada sonda tiene sus puntos, y el valor se puede omitir salvo en el patrón", () => {
    expect(leerCalibracionAgua({ sonda: "ph", punto: "medio" })).toEqual({ ok: true, peticion: { sonda: "ph", punto: "medio", valor: 7 } });
    expect(leerCalibracionAgua({ sonda: "ec", punto: "seco" })).toEqual({ ok: true, peticion: { sonda: "ec", punto: "seco" } });
    const motivo = (c: Record<string, unknown>) => {
      const r = leerCalibracionAgua(c);
      return r.ok ? null : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
    };
    expect(motivo({ sonda: "ec", punto: "patron" })).toEqual(["valor: falta"]);
    expect(motivo({ sonda: "ec", punto: "medio" })).toEqual(["punto: debe ser seco, patron o borrar"]);
    expect(motivo({ sonda: "ph", punto: "bajo", valor: 7 })).toEqual(["valor: debe estar entre 1 y 6"]);
    expect(motivo({ sonda: "ph", punto: "borrar", valor: 1 })).toEqual(["valor: ese punto no lleva valor"]);
    expect(motivo({ sonda: "orp", punto: "medio" })).toEqual(["sonda: debe ser ph o ec"]);
  });
});

describe("la franja", () => {
  it("hacen falta los dos extremos, separados y dentro de los límites; vacía no es franja", () => {
    expect(validarFranjaAgua(FRANJA)).toEqual({ ok: true, franja: FRANJA });
    expect(validarFranjaAgua(null)).toEqual({ ok: true, franja: null });
    expect(validarFranjaAgua({ ph: null, ec: null })).toEqual({ ok: true, franja: null });
    const campos = (v: unknown) => {
      const r = validarFranjaAgua(v);
      return r.ok ? [] : r.detalles.map((d) => d.campo);
    };
    expect(campos({ ph: { minimo: 6 } })).toEqual(["ph_maximo"]);
    expect(campos({ ph: { minimo: 6, maximo: 6.1 } })).toEqual(["ph_maximo"]);
    expect(validarFranjaAgua({ ph: { minimo: 6, maximo: 6.2 } }).ok).toBe(true);
    expect(campos({ ec: { minimo: -1, maximo: 20_000 } })).toEqual(["ec_minima_us_cm", "ec_maxima_us_cm"]);
  });

  it("del formulario, con coma o con punto de miles", () => {
    const valores: Record<string, string> = { ph_minimo: "5,5", ph_maximo: "6.5", ec_minima_us_cm: "1.000", ec_maxima_us_cm: "1600" };
    expect(leerCamposFranja((c) => valores[c] ?? "")).toEqual({ ok: true, franja: FRANJA });
    expect(textoFranja("ec", FRANJA.ec)).toBe("1000 a 1600 µS/cm");
    expect(textoFranjaAgua(FRANJA)).toBe("agua con pH 5,5 a 6,5 y EC 1000 a 1600 µS/cm");
  });

  it("todas las de serie valen, y solo las llevan perfiles de plantas", () => {
    const con = PERFILES_PREDEFINIDOS.filter((p) => p.agua);
    expect(con.length).toBeGreaterThan(0);
    for (const p of con) expect(validarFranjaAgua(p.agua), p.id).toEqual({ ok: true, franja: p.agua });
    expect(con.map((p) => p.id).filter((id) => /girgola|shiitake|reishi|melena/.test(id))).toEqual([]);
  });
});

describe("cliente contra el simulador: /api/calibracion/agua", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  const arrancar = async (opciones: Partial<OpcionesSimulador> = {}) => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, sondasAgua: true, aguaSinCalibrar: true, ...opciones });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    pasos(sim.estacion, 5);
  };
  afterEach(() => sim.parar());
  const terminada = async (sonda: "ph" | "ec") => {
    await vi.waitFor(async () => expect((await cliente.calibracionesAgua())[sonda]!.en_curso).toBe(false), { timeout: 5_000, interval: 200 });
    return (await cliente.calibracionesAgua())[sonda]!;
  };

  it("se calibra en segundo plano, empezando por el pH 7", async () => {
    await arrancar();
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.ph_ec);
    expect((await cliente.estado()).sensores.ph).toMatchObject({ ok: true, puntos_calibracion: 0 });
    await expect(cliente.calibrarAgua({ sonda: "ph", punto: "bajo", valor: 4 }, CLAVE)).rejects.toMatchObject({ codigo: "falta_punto_medio" });
    expect((await cliente.calibrarAgua({ sonda: "ph", punto: "medio", valor: 7 }, CLAVE)).ph).toEqual({ puntos: 0, en_curso: true, ultima: null });
    await expect(cliente.calibrarAgua({ sonda: "ph", punto: "medio", valor: 7 }, CLAVE)).rejects.toMatchObject({ codigo: "no_preparado" });
    expect(await terminada("ph")).toEqual({ puntos: 1, en_curso: false, ultima: { punto: "medio", resultado: "hecha" } });
  });

  it("pide siempre la contraseña, y no hay nada que calibrar sin sondas o con un firmware anterior", async () => {
    await arrancar({ sondasAgua: false });
    await expect(cliente.calibrarAgua({ sonda: "ph", punto: "medio" }, "otra-clave-mala")).rejects.toMatchObject({ codigo: "no_autorizado" });
    expect(await cliente.calibracionesAgua()).toEqual({ ph: null, ec: null });
    await expect(cliente.calibrarAgua({ sonda: "ec", punto: "seco" }, CLAVE)).rejects.toMatchObject({ codigo: "no_instalado" });
    await sim.parar();
    await arrancar({ sinPhEc: true });
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.ph_ec);
    expect((await cliente.estado()).sensores).not.toHaveProperty("ph");
    expect(await cliente.ajustes()).not.toHaveProperty("sonda_sustrato_en");
    await expect(cliente.calibracionesAgua()).rejects.toMatchObject({ codigo: "no_encontrado" });
  });

  it("sin contraseña en la estación no se puede", async () => {
    await arrancar({ claveOta: undefined });
    await expect(cliente.calibrarAgua({ sonda: "ph", punto: "medio" }, CLAVE)).rejects.toMatchObject({ codigo: "calibracion_protegida" });
  });
});

describe("el agua simulada", () => {
  it("el pH sube despacio y la conductividad según se evapora; cambiarla la deja como nueva", () => {
    const e = caja();
    const antes = estadoDe(e);
    e.agua.pasar(5 * DIA_S, 20, e.uptime_s);
    const { ph, ec } = estadoDe(e).sensores;
    expect(ph!.ph! - antes.sensores.ph!.ph!).toBeCloseTo(0.5, 1);
    expect(ec!.ec_us_cm! / antes.sensores.ec!.ec_us_cm!).toBeCloseTo(1.25, 1);
    e.agua.cambiar();
    expect(estadoDe(e).sensores.ph!.ph).toBe(antes.sensores.ph!.ph);
  });

  it("solo compensa con la sonda de temperatura si está en el depósito", () => {
    const e = caja({ sondaSustrato: true });
    expect(estadoDe(e).sensores.ec!.compensacion_c).toBeNull();
    // Agua a menos de 25 °C sin compensar: lee de menos.
    expect(estadoDe(e).sensores.ec!.ec_us_cm).toBeLessThan(e.agua.ec_us_cm - 20);
    e.aplicarAjustes({ ...e.ajustes, sonda_sustrato_en: "deposito" });
    expect(estadoDe(e).sensores.ec!.compensacion_c).not.toBeNull();
    expect(estadoDe(e).sensores.ec!.ec_us_cm).toBeCloseTo(e.agua.ec_us_cm, 0);
  });

  it("una sonda suelta sale en `fallos` y en la placa, y no toca el control; sin sondas no hay nada", () => {
    const e = caja();
    const testigo = caja();
    e.agua.averiar("ph", "sin_respuesta");
    pasos(e, 120);
    pasos(testigo, 120);
    const estado = estadoDe(e);
    expect(aguaMedida(estado, "ph")).toBeNull();
    expect(estado.fallos).toEqual([expect.objectContaining({ sensor: "ph", mensaje: "El sensor de pH no responde en 0x63" })]);
    expect(estado.actuadores).toEqual(estadoDe(testigo).actuadores);
    expect(comprobarPlaca(e.placa()).sensores.ph).toMatchObject({ modelo: "ezo", direccion: "0x63", detectado: false });
    const sin = caja({ sondasAgua: false });
    expect(sin.estado().sensores).not.toHaveProperty("ph");
    expect(estadoDe(sin).fallos).toEqual([]);
    expect(JSON.stringify(sin.placa())).not.toContain("0x63");
  });
});

describe("la migración 65", () => {
  it("deja como estaban los mantenimientos y las tareas que ya había, y admite los tipos nuevos", () => {
    const vieja = new DatabaseSync(":memory:");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 65));
    const { estacion } = guardarEstacion(caja().info(), "10.0.0.9", "manual", vieja);
    vieja.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha, nota) VALUES (?, 'filtro', 100, 'HEPA')").run(estacion.id);
    vieja.prepare("INSERT INTO tareas (titulo, tipo, estacion_id, mantenimiento, creada_en) VALUES ('Cambiar', 'mantenimiento', ?, 'filtro', 100)").run(estacion.id);
    const fotos = () => ["mantenimientos", "tareas"].map((t) => vieja.prepare(`SELECT * FROM ${t}`).all());
    const antes = fotos();
    expect(aplicarMigraciones(vieja)).toContain(65);
    expect(fotos()).toEqual(antes);
    vieja.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha, nota) VALUES (?, 'calibracion_ph', 100, '')").run(estacion.id);
    expect(() => vieja.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha, nota) VALUES (?, 'otro', 100, '')").run(estacion.id)).toThrow();
    expect(vieja.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    vieja.close();
  });
});

describe("en la web", () => {
  let db: DatabaseSync;
  let estacion: Estacion;
  beforeEach(() => {
    db = compartida.db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(caja().info(), "10.0.0.9", "manual", db).estacion;
    db.prepare("UPDATE estaciones SET creada_en = ? WHERE id = ?").run(new Date((AHORA_S - 100 * DIA_S) * 1000).toISOString(), estacion.id);
  });
  afterEach(() => {
    db.close();
    compartida.db = null;
  });

  it("se guarda por minutos y por horas, un hueco con la sonda en fallo, y sale en /api/v1", () => {
    const hora = Math.floor(AHORA_S / HORA_S) * HORA_S - HORA_S;
    const e = estadoDe(caja());
    [6, 6.2, null].forEach((ph, i) => {
      const x = structuredClone(e);
      x.sensores.ph = { ...x.sensores.ph!, ok: ph !== null, ph };
      delete x.sensores.ec;
      guardarLectura(estacion.id, x, CONSIGNAS_DE_FABRICA, hora + i * 60, SIN_ACTIVIDAD, db);
    });
    agregarHoras(estacion.id, hora, hora + HORA_S, hora + HORA_S, db);
    const [h] = leerAgregadosHora(estacion.id, 0, hora + HORA_S, db);
    expect(h).toMatchObject({ ph_n: 2, ec_us_cm_n: 0, ec_us_cm_media: null });
    expect((h as unknown as { ph_media: number }).ph_media).toBeCloseTo(6.1, 6);
    // Sin estado en memoria, la web sabe por lo guardado qué sondas lleva.
    expect(piezasDeEstacion(estacion.id, db)).toMatchObject({ ph: true, ec: false });
    const fuente = { vivo: () => ({ estado: e, consignas: null, ultimaRespuesta: AHORA, error: null }) as unknown as EstadoVivo };
    const d = detalleEstacion(estacion.id, fuente, AHORA, db, ZONA)!;
    expect(d.ph).toMatchObject({ ph: expect.closeTo(6, 1) });
    expect(d.ec).toMatchObject({ ec_us_cm: expect.any(Number) });
  });

  it("la tarjeta de «Ahora»: midiendo con su franja, sin calibrar y en fallo; sin sondas, nada", () => {
    const html = (e: EstacionSimulada, franja = FRANJA) => renderToStaticMarkup(createElement(MedidaAgua, { estado: estadoDe(e), franja }));
    expect(html(caja())).toContain("franja, 5,5 a 6,5");
    expect(html(caja({ aguaSinCalibrar: true }))).toContain("sin calibrar");
    const rota = caja();
    rota.agua.averiar("ec", "sin_respuesta");
    rota.paso(1);
    expect(html(rota)).toContain("sonda sin lectura");
    expect(html(caja({ sondasAgua: false }))).toBe("");
  });

  it("dónde está la sonda de temperatura se elige en los ajustes, y solo cuenta con la sonda marcada", () => {
    const base = { ...AJUSTES_DE_FABRICA, sonda_sustrato: true };
    const cambio = (v: object) => {
      const r = validarFormularioAjustes(base, { ...valoresAjustesDesde(base), ...v });
      return r.ok ? r.cambio : r.detalles;
    };
    expect(cambio({ sonda_sustrato_en: "deposito" })).toEqual({ sonda_sustrato_en: "deposito" });
    expect(cambio({ sonda_sustrato: false, sonda_sustrato_en: "deposito" })).toEqual({ sonda_sustrato: false });
    expect(cambio({ sonda_sustrato_en: "nevera" })).toEqual([expect.objectContaining({ campo: "sonda_sustrato_en" })]);
  });

  it("el recordatorio de calibrar sale solo con esa sonda y cuenta desde la última hecha en el panel", () => {
    const tipos = (piezas = PIEZAS_COMPLETAS) => estadoMantenimiento(estacion.id, { db, ahora: AHORA, piezas }).filter((m) => m.tipo.startsWith("calibracion_") && m.tipo !== "calibracion_co2");
    expect(tipos()).toEqual([]);
    const con = piezasDeLaCaja(estadoDe(caja()));
    expect(tipos(con).map((m) => [m.tipo, m.vencido])).toEqual([["calibracion_ph", true], ["calibracion_ec", true]]);
    anotarCalibracionAgua(estacion.id, { sonda: "ph", punto: "medio", valor: 7 }, AHORA_S - DIA_S, db);
    // En la conductividad cuenta el patrón: en seco es solo el primer paso.
    anotarCalibracionAgua(estacion.id, { sonda: "ec", punto: "seco" }, AHORA_S - DIA_S, db);
    expect(tipos(con).map((m) => [m.tipo, m.vencido, Math.round(m.uso)])).toEqual([["calibracion_ph", false, 1], ["calibracion_ec", true, 100]]);
  });

  it("la franja va en el perfil, en su archivo y en la fase del cultivo", () => {
    const p = crearPerfil({ nombre: "Balsa", descripcion: "", consignas: PERFILES_PREDEFINIDOS[0].consignas, noche: null, agua: FRANJA }, db);
    expect(buscarPerfil(p.id, db)?.agua).toEqual(FRANJA);
    const archivo = { formato: FORMATO_ARCHIVO_PERFILES, version: 4, perfiles: [{ ...p, nombre: "Otra balsa" }] };
    expect(buscarPerfil(importarPerfiles(JSON.stringify(archivo), {}, db)[0].perfil.id, db)?.agua).toEqual(FRANJA);
    expect(franjaDeCaja(estacion.id, AHORA_S, db)).toBeNull();
    crearCultivoConReceta(estacion.id, { nombre: "Lechugas", inicio: AHORA_S - 5 * DIA_S }, "predefinida:lechuga", ZONA, AHORA_S - 5 * DIA_S, db);
    expect(franjaDeCaja(estacion.id, AHORA_S, db)?.franja).toEqual(PERFILES_PREDEFINIDOS.find((x) => x.id.includes("lechuga") && x.agua)!.agua);
  });

  describe("alertas", () => {
    const MIN = 60_000;
    let reloj: number;
    beforeEach(() => {
      reloj = AHORA;
      vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());
    function durante(motor: MotorAlertas, min: number, sim: EstacionSimulada, cambios: Partial<EstadoEstacion> = {}) {
      for (let t = 0; t < min * MIN; t += 30_000) {
        reloj += 30_000;
        const estado = { ...(sim.estado() as EstadoEstacion), ...cambios };
        estado.control = { humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct, temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c, co2_ppm: 600 };
        const vivo = { estacionId: estacion.id, estado, consignas: structuredClone(CONSIGNAS_DE_FABRICA), ultimaRespuesta: reloj, consignasLeidas: reloj, ultimoIntento: reloj, error: null, avisoGrave: null } as EstadoVivo;
        motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      }
    }
    const motorCon = (env: Record<string, string> = {}) =>
      new MotorAlertas({ db, ahora: () => reloj, env: { SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS: "no", SETOPS_MANTENIMIENTO_CALIBRACION_DIAS: "no", SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no", SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS: "no", ...env } });
    const activas = () => alertasActivas(estacion.id, db);
    const reglas = () => activas().map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla)).sort();
    const lechuga = () => crearCultivoConReceta(estacion.id, { nombre: "Lechugas", inicio: AHORA_S - 5 * DIA_S }, "predefinida:lechuga", ZONA, AHORA_S - 5 * DIA_S, db).cultivo;

    it("fuera de la franja 30 min avisa, y se resuelve al volver con margen; sin cultivo no avisa", () => {
      const motor = motorCon();
      const e = caja();
      e.agua.ph = 8;
      durante(motor, 40, e);
      expect(reglas()).toEqual([]);
      const cultivo = lechuga();
      durante(motor, 29, e);
      expect(reglas()).toEqual([]);
      durante(motor, 3, e);
      expect(reglas()).toEqual(["agua_fuera:ph"]);
      expect(activas()[0]).toMatchObject({ gravedad: "aviso", titulo: "pH del agua fuera de su franja" });
      const { maximo } = franjaDeCaja(estacion.id, AHORA_S, db)!.franja.ph!;
      e.agua.ph = maximo - 0.05;
      durante(motor, 5, e);
      expect(reglas()).toEqual(["agua_fuera:ph"]);
      e.agua.ph = maximo - 0.3;
      durante(motor, 1, e);
      expect(reglas()).toEqual([]);
      e.agua.ph = 8;
      durante(motor, 32, e);
      expect(reglas()).toEqual(["agua_fuera:ph"]);
      cerrarCultivo(cultivo.id, Math.floor(reloj / 1000), db);
      durante(motor, 1, e);
      expect(reglas()).toEqual([]);
    });

    it("con la sonda en fallo no la da por buena; fuera de servicio o sin sondas se resuelve; se puede apagar y callar", () => {
      lechuga();
      const motor = motorCon();
      const e = caja();
      e.agua.ec_us_cm = 5000;
      durante(motor, 32, e);
      expect(reglas()).toEqual(["agua_fuera:ec"]);
      e.agua.averiar("ec", "sin_respuesta");
      pasos(e, 360);
      durante(motor, 1, e);
      expect(reglas()).toEqual(["agua_fuera:ec", "fallo_sensor:ec"]);
      expect(activas().find((a) => a.regla === "fallo_sensor")!.gravedad).toBe("aviso");
      durante(motor, 1, caja({ sondasAgua: false }));
      expect(reglas()).toEqual([]);
      const otra = caja();
      otra.agua.ph = 8;
      durante(motorCon({ SETOPS_ALERTA_AGUA_MIN: "no" }), 60, otra);
      expect(reglas()).toEqual([]);
      durante(motor, 32, otra);
      expect(reglas()).toEqual(["agua_fuera:ph"]);
      durante(motor, 1, otra, { fuera_de_servicio: true });
      expect(reglas()).toEqual([]);
      expect(esReglaCallable("agua_fuera") && esReglaCallable("agua_sin_calibrar")).toBe(true);
    });

    it("sin calibrar avisa a la hora, y de la franja no dice nada", () => {
      lechuga();
      const motor = motorCon();
      const e = caja({ aguaSinCalibrar: true });
      e.agua.ph = 9;
      durante(motor, 58, e);
      expect(reglas()).toEqual([]);
      durante(motor, 4, e);
      expect(reglas()).toEqual(["agua_sin_calibrar:ec", "agua_sin_calibrar:ph"]);
      expect(activas().map((a) => a.titulo).sort()).toEqual(["sonda de conductividad sin calibrar", "sonda de pH sin calibrar"]);
      // Si la placa no sabe cuántos puntos tiene, ni la da por calibrada ni avisa de más.
      const estado = structuredClone(e.estado()) as EstadoEstacion;
      estado.sensores.ph!.puntos_calibracion = null;
      durante(motor, 1, e, { sensores: estado.sensores });
      expect(reglas()).toContain("agua_sin_calibrar:ph");
    });
  });
});

describe("asistente de calibración", () => {
  let sim: SimuladorEnMarcha;
  let estacion: Estacion;
  beforeEach(async () => {
    compartida.db = abrirBaseDeDatos(":memory:");
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, sondasAgua: true, aguaSinCalibrar: true });
    pasos(sim.estacion, 5);
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", compartida.db).estacion;
  });
  afterEach(async () => {
    await sim.parar();
    compartida.db!.close();
    compartida.db = null;
  });
  function paso(sonda: string, punto: string, previo: EstadoAccionAgua | null, extra: Record<string, string> = {}) {
    const datos = new FormData();
    for (const [k, v] of Object.entries({ estacion_id: String(estacion.id), sonda, punto, hechos: String(previo?.hechos ?? 0), ...extra })) datos.set(k, v);
    return calibrarSondaAgua(previo, datos);
  }

  it("cada punto se pone en la sonda y queda anotado sin la contraseña", async () => {
    expect(await paso("ec", "seco", null)).toMatchObject({ ok: false, hechos: 0 });
    const mala = await paso("ec", "seco", null, { clave: "otra-clave-mala" });
    expect(mala).toMatchObject({ ok: false, hechos: 0 });
    expect(mala.mensaje).not.toContain("otra-clave-mala");
    const seco = await paso("ec", "seco", null, { clave: CLAVE });
    expect(seco).toMatchObject({ ok: true, hechos: 1 });
    expect(await paso("ec", "patron", seco, { clave: CLAVE, valor: "3" })).toMatchObject({ ok: false, hechos: 1 });
    expect(await paso("ec", "patron", seco, { clave: CLAVE, valor: "1413" })).toMatchObject({ ok: true, hechos: 2 });
    expect(sim.estacion.agua.calibraciones().ec).toMatchObject({ puntos: 1 });
    const eventos = listarEventos(estacion.id, {}, compartida.db!).eventos.filter((e) => e.tipo === "calibracion_agua");
    expect(eventos).toHaveLength(2);
    expect(eventos.map((e) => e.mensaje).join()).toMatch(/patrón de 1\.?413 µS\/cm/);
    expect(JSON.stringify(eventos)).not.toContain(CLAVE);
  });

  it("si la sonda rechaza el punto no avanza ni lo anota", async () => {
    sim.estacion.agua.rechaza = true;
    const r = await paso("ph", "medio", null, { clave: CLAVE });
    expect(r).toMatchObject({ ok: false, hechos: 0 });
    expect(r.mensaje).toContain("no ha admitido");
    expect(listarEventos(estacion.id, {}, compartida.db!).eventos.filter((e) => e.tipo === "calibracion_agua")).toEqual([]);
    expect(await paso("ph", "empezar", { ok: true, mensaje: "", hechos: 2, marca: 1 })).toMatchObject({ ok: true, hechos: 0 });
  });

  it("la sección enseña cada sonda y su asistente en el primer paso, y no ofrece dosificar", () => {
    const html = renderToStaticMarkup(createElement(SeccionAgua, { estacionId: estacion.id, estado: estadoDe(sim.estacion), franja: { franja: FRANJA, perfil: "Balsa" }, guardada: false }));
    expect(html).toMatch(/data-calibrar-agua="ph" data-paso="medio"/);
    expect(html).toMatch(/data-calibrar-agua="ec" data-paso="seco"/);
    expect(html).toContain("franja de «Balsa», 5,5 a 6,5");
    expect(html).toContain("la caja no corrige el agua");
  });
});
