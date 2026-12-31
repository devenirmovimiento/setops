// «Aplicar poco a poco» desde el formulario de consignas de una estación, sin cultivo ni perfil
// (src/lib/acciones-caja.ts, `aplicarPocoAPoco`): la acción de verdad contra el simulador, los pasos
// que pone después el planificador, saltar y parar, el cambio de fase que la cierra, lo que no se
// admite, el calendario y la migración que lo hace posible.

import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as string[] }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/sesion-servidor", async (original) => ({ ...(await original<typeof import("@/lib/sesion-servidor")>()), exigirSesion: async () => {} }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async (a: { texto: string }) => void compartida.avisos.push(a.texto) }));

const { cambiarConsignas, pararAclimatacionAhora, saltarAclimatacion } = await import("@/app/estaciones/[id]/acciones");
const { Aclimatacion } = await import("@/app/componentes/aclimatacion");
const { FormularioConsignas } = await import("@/app/componentes/formulario-consignas");
const { aclimatacionDe, estadoAclimatacion, revisarAclimataciones } = await import("@/lib/aclimatacion");
const { MENSAJE_POCO_A_POCO_CON_CICLO } = await import("@/lib/acciones-caja");
const { eventosCalendario } = await import("@/lib/calendario");
const { valoresDesde } = await import("@/lib/consignas-formulario");
const { crearCultivo } = await import("@/lib/cultivos");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { clienteDe, guardarEstacion } = await import("@/lib/estaciones");
const { listarEventos } = await import("@/lib/eventos");
const { guardarPerfil } = await import("@/lib/perfiles");
const { Planificador, programar } = await import("@/lib/programaciones");
const { arrancarSimulador } = await import("../simulador/estacion-simulada");

const DIA = 86_400;
const ZONA = "Europe/Madrid";

let sim: Awaited<ReturnType<typeof arrancarSimulador>>;
let db: DatabaseSync;
let estacion: ReturnType<typeof guardarEstacion>["estacion"];

beforeEach(async () => {
  compartida.avisos = [];
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0 });
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
});

afterEach(async () => {
  await sim.parar();
  db.close();
});

const consignas = () => clienteDe(estacion, {}, db).consignas();
const humedad = async () => (await consignas()).humedad.objetivo_pct;
const revisar = (ahora: number) => revisarAclimataciones({ db, ahora, zona: ZONA });
const mensajes = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo).map((e) => e.mensaje);
const conId = () => {
  const d = new FormData();
  d.set("estacion_id", String(estacion.id));
  return d;
};

/** Envía el formulario de consignas con lo que tiene la caja, lo que se cambia y los días. */
async function enviar(cambios: Record<string, string>, extra: Record<string, string> = { aclimatar_dias: "6" }) {
  const actuales = await consignas();
  const d = conId();
  d.set("original", JSON.stringify(actuales));
  for (const [k, v] of Object.entries({ ...valoresDesde(actuales), ...cambios, ...extra })) d.set(k, v);
  return cambiarConsignas(null, d);
}

describe("aplicar poco a poco unas consignas sueltas", () => {
  it("de 90 a 60 % en 6 días: el primer paso ya y los demás, el planificador; lo de la caja, al empezar", async () => {
    const antes = await consignas();
    expect(antes.humedad.objetivo_pct).toBe(90);
    const r = await enviar({ "humedad.objetivo_pct": "60", "renovacion.duracion_s": "45" });
    expect(r).toMatchObject({ ok: true, errores: [] });
    expect(r.mensaje).toContain("Poco a poco, en 6 días, un paso al día: puesto el primero.");
    expect(r.consignas!.humedad.objetivo_pct).toBe(85);
    const c = await consignas();
    expect(c.humedad.objetivo_pct).toBe(85);
    expect(c.renovacion.duracion_s).toBe(45);
    expect(c.temperatura).toEqual(antes.temperatura);
    expect(c.tiempos_maximos).toEqual(antes.tiempos_maximos);

    const f = aclimatacionDe(estacion.id, db)!;
    expect(f).toMatchObject({ cultivo_id: null, perfil: "", perfil_nombre: "", paso: 1, dias: 6, cada_h: 24 });
    expect(mensajes("aclimatacion_paso")[0]).toMatch(/^Empieza la aclimatación a las consignas elegidas, en 6 días, un paso al día \(día 1 de 6\): de HR 90/);

    // Mientras no toque el siguiente, nada; después, uno por día y sin perder los de una web parada.
    expect(await revisar(f.inicio + 3600)).toMatchObject({ aplicados: [], manuales: [], parados: [] });
    expect((await revisar(f.inicio + DIA)).aplicados).toEqual([estacion.id]);
    expect(await humedad()).toBe(80);
    await revisar(f.inicio + 3 * DIA);
    expect(await humedad()).toBe(70);
    expect((await revisar(f.inicio + 5 * DIA)).terminados).toEqual([estacion.id]);
    expect(await humedad()).toBe(60);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(mensajes("aclimatacion_paso")[0]).toContain("la caja ya tiene las consignas elegidas (HR 60");
    // No deja ningún ciclo ni perfil apuntado en la caja.
    expect(db.prepare("SELECT COUNT(*) AS n FROM ciclos").get()).toEqual({ n: 0 });
  });

  it("un cambio a mano se respeta hasta el paso siguiente", async () => {
    await enviar({ "humedad.objetivo_pct": "60" });
    const { inicio } = aclimatacionDe(estacion.id, db)!;
    await enviar({ "humedad.objetivo_pct": "95", "humedad.banda_pct": "3" }, {});
    expect((await revisar(inicio + 3600)).manuales).toEqual([estacion.id]);
    expect(await humedad()).toBe(95);
    expect(estadoAclimatacion(estacion.id, inicio + 3600, ZONA, db)).toMatchObject({ manual: true });
    await revisar(inicio + DIA);
    expect(await humedad()).toBe(80);
  });

  it("saltar al final y parar", async () => {
    await enviar({ "humedad.objetivo_pct": "60" });
    await saltarAclimatacion(conId());
    expect(await humedad()).toBe(60);
    expect(compartida.avisos.at(-1)).toBe("Aclimatación saltada al final: la caja ya tiene las consignas elegidas.");
    await enviar({ "humedad.objetivo_pct": "90" });
    expect(await humedad()).toBe(65);
    await pararAclimatacionAhora(conId());
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    expect(compartida.avisos.at(-1)).toContain("vuelve a pedirla en «Cambiar consignas»");
    expect(await humedad()).toBe(65);
  });

  it("otra a mitad de una parte de lo que tiene la caja y cierra la anterior", async () => {
    await enviar({ "humedad.objetivo_pct": "60" });
    await enviar({ "humedad.objetivo_pct": "65" }, { aclimatar_dias: "2", aclimatar_cada_h: "12" });
    expect(await humedad()).toBe(80);
    expect(db.prepare("SELECT estado, dias, cada_h FROM aclimataciones ORDER BY id").all()).toEqual([
      { estado: "parada", dias: 6, cada_h: 24 },
      { estado: "activa", dias: 2, cada_h: 12 },
    ]);
  });

  it("un cambio de fase la cierra, y otro que aclimata parte de las consignas de la caja", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estacion.id, { nombre: "Esquejes", inicio: ahora }, db).id;
    const c = await consignas();
    const con = (hr: number) => ({ humedad: { objetivo_pct: hr, banda_pct: 5 }, co2: { maximo_ppm: c.co2.maximo_ppm }, temperatura: { objetivo_c: 22, banda_c: 1.5 }, renovacion: { periodo_s: 900, duracion_s: 60 } });
    const alta = guardarPerfil("Alta", con(90), db).perfil;
    const baja = guardarPerfil("Baja", con(50), db).perfil;
    const planificador = new Planificador({ db, ahora: () => ahora, zona: ZONA });
    programar(cultivo, { perfil: alta.id, cuando: ahora }, ahora, db);
    await planificador.vuelta();
    await enviar({ "humedad.objetivo_pct": "60" });
    await saltarAclimatacion(conId());
    await enviar({ "humedad.objetivo_pct": "70" }, { aclimatar_dias: "2" });
    expect(await humedad()).toBe(65);
    programar(cultivo, { perfil: baja.id, cuando: ahora, aclimatar: { dias: 3, cada_h: 24 } }, ahora, db);
    await planificador.vuelta();
    // De 65 (lo que tenía) y no de 90 (el perfil del último cambio de fase): 65 → 60.
    expect(await humedad()).toBe(60);
    expect(aclimatacionDe(estacion.id, db)).toMatchObject({ cultivo_id: cultivo, destino: null, origen_nombre: "" });
  });

  it("un solo paso o 0 días es aplicar de golpe; un plan que no vale no cambia nada", async () => {
    expect(await enviar({ "humedad.objetivo_pct": "80" }, { aclimatar_dias: "0" })).toMatchObject({ ok: true });
    expect(await enviar({ "humedad.objetivo_pct": "70" }, { aclimatar_dias: "1" })).toMatchObject({ ok: true });
    expect(await humedad()).toBe(70);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
    for (const mal of ["22", "-1", "2,5", "dos"]) expect((await enviar({ "humedad.objetivo_pct": "60" }, { aclimatar_dias: mal })).ok, mal).toBe(false);
    expect(await humedad()).toBe(70);
  });

  it("el brillo de la luz común del perfil cargado va por los mismos pasos", async () => {
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, salidasExtra: [{ id: "luz_1", funcion: "luz" as const, pin: 13 }] });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    await clienteDe(estacion, {}, db).cambiarFunciones({ luz: { brillo_pct: 20 } });
    const { humedad: h, co2, temperatura, renovacion } = await consignas();
    const de = { humedad: { objetivo_pct: h.objetivo_pct, banda_pct: h.banda_pct }, co2: { maximo_ppm: co2.maximo_ppm }, temperatura: { objetivo_c: temperatura.objetivo_c, banda_c: temperatura.banda_c }, renovacion };
    const { id } = guardarPerfil("Más luz", de, db, undefined, undefined, undefined, undefined, undefined, 100).perfil;
    expect(await enviar({}, { aclimatar_dias: "4", perfil_luz: id })).toMatchObject({ ok: true });
    const brillo = () => sim.estacion.funciones.luz.brillo_pct;
    expect(brillo()).toBe(40);
    const { inicio } = aclimatacionDe(estacion.id, db)!;
    await revisar(inicio + DIA);
    expect(brillo()).toBe(60);
    await revisar(inicio + 3 * DIA);
    expect(brillo()).toBe(100);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
  });

  it("si nada va por pasos, o el final no vale, lo dice y no cambia nada", async () => {
    const antes = await consignas();
    const r = await enviar({ "renovacion.duracion_s": "45" });
    expect(r.ok).toBe(false);
    expect(r.mensaje).toContain("Nada de lo que has cambiado va por pasos");
    const fuera = await enviar({ "humedad.objetivo_pct": "99", "humedad.banda_pct": "10" });
    expect(fuera.ok).toBe(false);
    expect(fuera.errores.length).toBeGreaterThan(0);
    expect(await consignas()).toEqual(antes);
    expect(aclimatacionDe(estacion.id, db)).toBeNull();
  });

  it("con el ciclo día y noche en marcha no se admite, y si empieza después, se para", async () => {
    await enviar({ "humedad.objetivo_pct": "60" });
    const { inicio } = aclimatacionDe(estacion.id, db)!;
    await clienteDe(estacion, {}, db).cambiarFunciones({ ciclo: { activo: true } });
    expect((await revisar(inicio + DIA)).parados).toEqual([estacion.id]);
    expect(mensajes("aclimatacion_parada")[0]).toContain("a las consignas elegidas en el día 1 de 6: la caja alterna ahora consignas de día y de noche");
    const antes = await consignas();
    const r = await enviar({ "humedad.objetivo_pct": "55" });
    expect(r).toMatchObject({ ok: false, mensaje: MENSAJE_POCO_A_POCO_CON_CICLO });
    expect(await consignas()).toEqual(antes);
  });

  it("el bloque de la estación y el calendario la enseñan sin cultivo", async () => {
    await enviar({ "humedad.objetivo_pct": "60" });
    const { inicio } = aclimatacionDe(estacion.id, db)!;
    const estado = estadoAclimatacion(estacion.id, inicio + 60, ZONA, db)!;
    const html = renderToStaticMarkup(createElement(Aclimatacion, { aclimatacion: estado, zona: ZONA, ahora_s: inicio + 60 }));
    expect(html).toContain("Hacia las consignas elegidas en «Cambiar consignas», en 6 días, un paso al día.");
    expect(html).toContain("HR 60");
    expect(html).not.toContain("perfil «");
    const evento = eventosCalendario(inicio, inicio + 7 * DIA, { db, zona: ZONA, ahora_s: inicio + 60 }).find((e) => e.clase === "aclimatacion");
    expect(evento).toMatchObject({ titulo: "Aclimatación a las consignas elegidas: caja1", href: `/estaciones/${estacion.id}`, cultivo_id: null, estacion_id: estacion.id });
  });

  it("el formulario ofrece los días, salvo en una caja con ciclo día y noche", async () => {
    const c = await consignas();
    const html = (conCiclo: boolean) => renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas: c, perfiles: [], conCiclo }));
    expect(html(false)).toContain('name="aclimatar_dias"');
    expect(html(true)).not.toContain("aclimatar_");
  });
});

describe("migración 80", () => {
  it("conserva las aclimataciones de antes y admite una sin cultivo, solo con su destino", () => {
    const vieja = new DatabaseSync(":memory:");
    try {
      vieja.exec("PRAGMA foreign_keys = ON;");
      aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 80));
      vieja.exec("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')");
      const cultivo = crearCultivo(1, { nombre: "Esquejes", inicio: 100 }, vieja).id;
      vieja
        .prepare("INSERT INTO aclimataciones (estacion_id, cultivo_id, perfil, perfil_nombre, origen, inicio, dias, cada_h, paso, clave, actualizada_en) VALUES (1, ?, 'propio:1', 'Baja', '{}', 100, 6, 24, 2, '2', 100)")
        .run(cultivo);
      const antes = vieja.prepare("SELECT * FROM aclimataciones").get() as object;
      aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id <= 80));
      expect(vieja.prepare("SELECT * FROM aclimataciones").get()).toEqual({ ...antes, destino: null });
      const poner = (destino: string | null) =>
        vieja.prepare("INSERT INTO aclimataciones (estacion_id, perfil, perfil_nombre, destino, origen, inicio, dias, cada_h, estado, actualizada_en) VALUES (1, '', '', ?, '{}', 100, 6, 24, 'parada', 100)").run(destino);
      expect(() => poner(null)).toThrow();
      poner("{}");
      // Una sola en curso por caja, como antes.
      expect(() => vieja.exec("UPDATE aclimataciones SET estado = 'activa'")).toThrow();
    } finally {
      vieja.close();
    }
  });
});
