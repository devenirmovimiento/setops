// Lazos que se apagan desde las consignas (docs/api.md, «Lazos que se pueden apagar», capacidad
// `lazos_apagables`, firmware 0.32.0): los rangos para plantas, `regular` en la validación, el
// formulario y los perfiles, lo que se hace con una caja de firmware anterior, el simulador, y que
// la web trata la medida de un lazo apagado como solo informativa y no alerta por ella.

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormularioConsignas } from "@/app/componentes/formulario-consignas";
import { textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import { FormularioPerfil } from "@/app/perfiles/formulario-perfil";
import { valoresDeFabrica } from "@/app/perfiles/valores";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { ClienteEstacion, ErrorEstacion, comprobarConsignas } from "@/lib/api-estacion/cliente";
import {
  CONSIGNAS_DE_FABRICA,
  LAZOS,
  RANGOS,
  cambioParaCaja,
  combinarYValidar,
  mismasConsignas,
  sinLazos,
  sinRafagas,
  tieneLazos,
} from "@/lib/api-estacion/consignas";
import { CAPACIDADES, type Consignas, type ConsignasParciales, type EstadoActuador } from "@/lib/api-estacion/tipos";
import { compararConsignas } from "@/lib/asistente-cultivo";
import { prepararPerfilEnPlaca } from "@/lib/ciclo";
import {
  CAMPOS,
  camposDe,
  cambiosPendientes,
  leerPerfilDeFormulario,
  mensajeDeDetalle,
  textoRango,
  validarFormulario,
  valoresConLazos,
  valoresDesde,
} from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarCambioConsignas, cambiosDeConsignas } from "@/lib/eventos";
import { explicarActuador, motivoBreve, type ContextoExplicacion } from "@/lib/explicacion";
import { guardarLectura } from "@/lib/historico";
import { bandaDe } from "@/lib/medida";
import { crearPerfil, guardarPerfil, listarPerfilesPropios, validarPerfil } from "@/lib/perfiles";
import { archivoDePerfiles, importarPerfiles, leerArchivoPerfiles } from "@/lib/perfiles-archivo";
import { frenteConsigna, objetivoMedida } from "@/lib/portada";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { llevarConsignas } from "@/lib/traslado-consignas";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/sesion", async (original) => ({
  ...(await original<typeof import("@/lib/sesion")>()),
  exigirSesion: async () => {},
}));

const ANTERIOR = sinLazos(CONSIGNAS_DE_FABRICA);
/** Todo apagado: la caja solo mide. */
const APAGADO: ConsignasParciales = {
  humedad: { regular: false },
  co2: { regular: false },
  temperatura: { regular: false },
  renovacion: { regular: false },
};
const conTodoApagado = (c: Consignas = CONSIGNAS_DE_FABRICA): Consignas => {
  const r = combinarYValidar(c, APAGADO);
  if (!r.ok) throw new Error("no vale");
  return r.consignas;
};
const motivos = (actuales: Consignas, cambio: unknown) => {
  const r = combinarYValidar(actuales, cambio);
  return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
};

let db: DatabaseSync;
let sims: SimuladorEnMarcha[] = [];
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
});
afterEach(async () => {
  await Promise.all(sims.map((s) => s.parar()));
  sims = [];
  db.close();
});
async function caja(nombre: string, opciones: Partial<OpcionesSimulador> = {}) {
  const sim = await arrancarSimulador({ nombre, host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, ...opciones });
  sims.push(sim);
  const direccion = `127.0.0.1:${sim.puerto}`;
  return { sim, cliente: new ClienteEstacion(direccion), estacion: guardarEstacion(sim.estacion.info(), direccion, "manual", db).estacion };
}

describe("rangos para plantas", () => {
  it("admite una humedad objetivo del 50 % (y hasta el 30 %), 5 °C y una renovación al día", () => {
    expect(motivos(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 50 } })).toEqual([]);
    expect(
      motivos(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 30, banda_pct: 10 }, temperatura: { objetivo_c: 5 }, renovacion: { periodo_s: 86_400 } }),
    ).toEqual([]);
    expect(motivos(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 29.5 } })).toEqual(["humedad.objetivo_pct: debe estar entre 30 y 98"]);
  });

  it("los techos de temperatura no han subido", () => {
    expect(RANGOS.temperatura.objetivo_c.max).toBe(30);
    expect(motivos(CONSIGNAS_DE_FABRICA, { temperatura: { objetivo_c: 30, banda_c: 3 } })).toEqual([
      "temperatura: objetivo_c + banda_c debe ser como mucho 32 (es 33)",
    ]);
    // Tampoco con el lazo apagado: los valores se conservan y se validan igual.
    expect(motivos(CONSIGNAS_DE_FABRICA, { temperatura: { objetivo_c: 31, regular: false } })).toEqual([
      "temperatura.objetivo_c: debe estar entre 5 y 30",
    ]);
  });

  it("con un firmware anterior, los rangos de antes y `regular` es un campo desconocido", () => {
    expect(tieneLazos(ANTERIOR)).toBe(false);
    expect(motivos(ANTERIOR, { humedad: { objetivo_pct: 50 }, temperatura: { objetivo_c: 8 }, renovacion: { periodo_s: 9000 } })).toEqual([
      "humedad.objetivo_pct: debe estar entre 60 y 98",
      "temperatura.objetivo_c: debe estar entre 10 y 30",
      "renovacion.periodo_s: debe estar entre 60 y 7200",
    ]);
    expect(motivos(ANTERIOR, { humedad: { regular: false } })).toEqual(["humedad.regular: campo desconocido"]);
    expect(textoRango("humedad.objetivo_pct", false)).toBe("60–98 %, de 0,5 en 0,5");
    expect(textoRango("humedad.objetivo_pct")).toBe("30–98 %, de 0,5 en 0,5");
  });
});

describe("`regular` en las consignas", () => {
  it.each(LAZOS)("apaga solo el lazo de %s", (lazo) => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, { [lazo]: { regular: false } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(LAZOS.filter((l) => r.consignas[l].regular === false)).toEqual([lazo]);
    expect(mismasConsignas(r.consignas, CONSIGNAS_DE_FABRICA)).toBe(false);
  });

  it("solo admite un booleano, y no en los tiempos máximos", () => {
    expect(motivos(CONSIGNAS_DE_FABRICA, { co2: { regular: "no" }, tiempos_maximos: { regular: false } })).toEqual([
      "co2.regular: debe ser true o false",
      "tiempos_maximos.regular: campo desconocido",
    ]);
  });

  it("el cliente lo lee si viene y no lo inventa si no", () => {
    expect(comprobarConsignas(conTodoApagado()).humedad.regular).toBe(false);
    expect(comprobarConsignas(ANTERIOR).humedad).not.toHaveProperty("regular");
    expect(() => comprobarConsignas({ ...CONSIGNAS_DE_FABRICA, co2: { maximo_ppm: 800, regular: 1 } })).toThrow(ErrorEstacion);
  });

  it("cambioParaCaja: explícito donde se puede apagar; donde no, solo queda lo que hay que rechazar", () => {
    const perfil: ConsignasParciales = { humedad: { objetivo_pct: 70 }, co2: { regular: false } };
    expect(cambioParaCaja(CONSIGNAS_DE_FABRICA, perfil)).toEqual({ humedad: { objetivo_pct: 70, regular: true, maxima_pct: null, modo: "humedad" }, co2: { regular: false } });
    expect(cambioParaCaja(ANTERIOR, perfil)).toEqual({ humedad: { objetivo_pct: 70 }, co2: { regular: false } });
    expect(perfil).toEqual({ humedad: { objetivo_pct: 70 }, co2: { regular: false } });
  });

  it("apagar un lazo queda dicho en el evento", () => {
    const nuevas = conTodoApagado();
    expect(cambiosDeConsignas(CONSIGNAS_DE_FABRICA, nuevas).nuevo).toEqual({
      "humedad.regular": false,
      "co2.regular": false,
      "temperatura.regular": false,
      "renovacion.regular": false,
    });
    const sim = new EstacionSimulada({ nombre: "caja1" });
    const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
    anotarCambioConsignas(estacion.id, CONSIGNAS_DE_FABRICA, nuevas, 1000, db);
    const { mensaje } = db.prepare("SELECT mensaje FROM eventos WHERE tipo = 'consignas'").get() as { mensaje: string };
    expect(mensaje).toBe(
      "Consignas cambiadas desde la web: Humedad relativa: sin regular, CO₂: sin límite, Temperatura: sin regular, Renovación de aire: sin renovación periódica",
    );
  });
});

describe("formulario de consignas", () => {
  const html = (consignas: Consignas) => renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas, perfiles: [] }));
  const casillas = (texto: string) => [...texto.matchAll(/<input[^>]*type="checkbox"[^>]*name="([^"]+)"[^>]*>/g)].map((m) => m[1]);

  it("ofrece una casilla por lazo, también de noche, solo si la caja los apaga", () => {
    const nuevas = casillas(html(CONSIGNAS_DE_FABRICA));
    for (const lazo of LAZOS) {
      expect(nuevas).toContain(`${lazo}.no_regular`);
      expect(nuevas).toContain(`noche.${lazo}.no_regular`);
    }
    expect(casillas(html(ANTERIOR))).toEqual(["noche_activa"]);
    expect(html(ANTERIOR)).toContain("60–98 %");
    expect(html(ANTERIOR)).not.toContain("30–98 %");
  });

  it("marcar la casilla es el único cambio y se dice en el resumen", () => {
    const base = valoresDesde(CONSIGNAS_DE_FABRICA);
    const valores = { ...base, "temperatura.no_regular": "si" };
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(r.ok && r.cambio).toEqual({ temperatura: { regular: false } });
    expect(cambiosPendientes(base, valores).map((p) => p.texto)).toEqual(["Temperatura: sin regular"]);
    expect(cambiosPendientes(valores, base).map((p) => p.texto)).toEqual(["Temperatura: regulada"]);
  });

  it("un perfil que apaga un lazo, en una caja que no los apaga: error que dice qué firmware hace falta", () => {
    const perfil = { ...ANTERIOR, humedad: { objetivo_pct: 70, banda_pct: 5, regular: false } };
    const r = validarFormulario(ANTERIOR, { ...valoresDesde(ANTERIOR), ...valoresConLazos(perfil) });
    expect(!r.ok && r.detalles.map(mensajeDeDetalle)).toEqual([
      "No regular la humedad: el firmware de esta caja no lo permite; hace falta el 0.32.0 o posterior",
    ]);
    // Uno que lo regula todo vale igual que siempre y no manda nada nuevo.
    const normal = validarFormulario(ANTERIOR, { ...valoresDesde(ANTERIOR), ...valoresConLazos({ ...ANTERIOR, co2: { maximo_ppm: 900 } }) });
    expect(normal.ok && normal.cambio).toEqual({ co2: { maximo_ppm: 900 } });
  });

  const datos = (estacion: Estacion, original: Consignas, cambios: Record<string, string>) => {
    const f = new FormData();
    f.set("estacion_id", String(estacion.id));
    f.set("original", JSON.stringify(original));
    const v: Record<string, string> = { ...valoresDesde(original), ...cambios };
    for (const c of camposDe(original)) f.set(c.ruta, v[c.ruta]);
    // Como el navegador: una casilla sin marcar no llega.
    for (const lazo of LAZOS) if (v[`${lazo}.no_regular`] === "si") f.set(`${lazo}.no_regular`, "si");
    return f;
  };

  it("la acción apaga el lazo y, al desmarcar, lo vuelve a encender", async () => {
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const { cliente, estacion } = await caja("caja1");
    const antes = await cliente.consignas();
    const r = await cambiarConsignas(null, datos(estacion, antes, { "co2.no_regular": "si", "humedad.objetivo_pct": "50" }));
    expect(r).toMatchObject({ ok: true, mensaje: "Consignas guardadas en «caja1»: HR objetivo 50 %, CO₂: sin límite." });
    const apagadas = await cliente.consignas();
    expect(apagadas.co2).toEqual({ maximo_ppm: 800, minimo_ppm: null, regular: false });
    expect(apagadas.humedad).toMatchObject({ objetivo_pct: 50, regular: true });
    expect(await cambiarConsignas(null, datos(estacion, apagadas, { "co2.no_regular": "" }))).toMatchObject({ ok: true });
    expect((await cliente.consignas()).co2.regular).toBe(true);
  });

  it("la acción en un firmware anterior: lo de siempre vale y un lazo apagado se rechaza", async () => {
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const { cliente, estacion } = await caja("caja1", { sinLazosApagables: true });
    const antes = await cliente.consignas();
    expect(await cambiarConsignas(null, datos(estacion, antes, { "co2.maximo_ppm": "900" }))).toMatchObject({ ok: true });
    const r = await cambiarConsignas(null, datos(estacion, await cliente.consignas(), { "co2.no_regular": "si" }));
    expect(r.ok).toBe(false);
    expect(r.errores[0].mensaje).toContain("0.32.0");
    expect((await cliente.consignas()).co2).toEqual({ maximo_ppm: 900 });
  });
});

describe("perfiles", () => {
  const { humedad, co2, temperatura, renovacion } = sinLazos(sinRafagas(CONSIGNAS_DE_FABRICA));
  const DIA = { humedad: { ...humedad, objetivo_pct: 50 }, co2: { ...co2, regular: false }, temperatura, renovacion };
  const NOCHE = { ...DIA, temperatura: { ...temperatura, regular: false } };
  const plantas = () =>
    crearPerfil({ nombre: "Plantas", descripcion: "", consignas: DIA, noche: { activa: true, dia_desde: "8:00", noche_desde: "20:00", consignas: NOCHE } }, db);

  it("guarda qué lazos apaga, de día y de noche, y solo dice los apagados", () => {
    const p = plantas();
    expect(p.consignas).toEqual(DIA);
    expect(p.noche?.consignas).toEqual(NOCHE);
    expect(listarPerfilesPropios(db)[0]).toEqual(p);
    const r = validarPerfil({ ...DIA, humedad: { ...DIA.humedad, regular: true } });
    expect(r.ok && r.consignas).toEqual(DIA);
    expect(textoConsignas(p.consignas)).toBe("HR 50 ± 5 % · CO₂ sin límite · 21 ± 1,5 °C · renovación 1 min cada 15 min");
  });

  it("viaja en el archivo de perfiles y se rechaza un `regular` que no es booleano", () => {
    plantas();
    const archivo = JSON.stringify(archivoDePerfiles(listarPerfilesPropios(db)));
    const otra = abrirBaseDeDatos(":memory:");
    importarPerfiles(archivo, {}, otra);
    expect(listarPerfilesPropios(otra)[0]).toMatchObject({ consignas: DIA, noche: { consignas: NOCHE } });
    otra.close();
    expect(() => leerArchivoPerfiles(archivo.replace('"regular":false', '"regular":0'))).toThrow(/verdadero o falso/);
  });

  it("el formulario de perfil lleva las casillas de día y de noche, y se lee lo marcado", () => {
    const texto = renderToStaticMarkup(createElement(FormularioPerfil, { inicial: { ...valoresDeFabrica(), "noche.co2.no_regular": "si" } }));
    for (const lazo of LAZOS) expect(texto).toContain(`name="${lazo}.no_regular"`);
    expect(texto).toMatch(/<input[^>]*name="noche\.co2\.no_regular"[^>]*checked=""/);
    const f = new FormData();
    for (const [ruta, v] of Object.entries(valoresDesde(CONSIGNAS_DE_FABRICA))) if (CAMPOS.some((c) => c.ruta === ruta)) f.set(ruta, v);
    f.set("humedad.no_regular", "si");
    expect(leerPerfilDeFormulario(f).consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: false, maxima_pct: null, vpd_objetivo_kpa: null });
    expect(leerPerfilDeFormulario(f).consignas.co2).toEqual({ maximo_ppm: 800 });
  });

  it("al ponerlo en la placa: apaga de día y de noche, y un firmware anterior no lo admite", async () => {
    const nueva = await caja("caja1");
    const plan = await prepararPerfilEnPlaca(nueva.cliente, plantas());
    expect(JSON.stringify(plan)).toContain('"regular":false');
    const vieja = await caja("caja2", { sinLazosApagables: true });
    const rechazo = await prepararPerfilEnPlaca(vieja.cliente, listarPerfilesPropios(db)[0]);
    expect(rechazo).toMatchObject({ ok: false, tramo: "dia" });
  });

  it("al volver a un perfil que regula, los lazos se encienden otra vez", async () => {
    const { cliente } = await caja("caja1");
    await cliente.cambiarConsignas(APAGADO);
    const { perfil } = guardarPerfil("Normal", { humedad, co2, temperatura, renovacion }, db);
    const nuevas = await cliente.cambiarConsignas(cambioParaCaja(await cliente.consignas(), perfil.consignas));
    expect(LAZOS.every((l) => nuevas[l].regular)).toBe(true);
  });

  it("al trasladar un cultivo, el lazo apagado va con él; a un firmware anterior no se lleva", async () => {
    const [a, b, c] = [await caja("caja1"), await caja("caja2"), await caja("caja3", { sinLazosApagables: true })];
    await a.cliente.cambiarConsignas({ renovacion: { regular: false } });
    await b.cliente.cambiarConsignas({ humedad: { regular: false } });
    expect(await llevarConsignas(a.estacion, b.estacion, null, {}, db)).toMatchObject({ ok: true });
    const enB = await b.cliente.consignas();
    expect(LAZOS.filter((l) => !enB[l].regular)).toEqual(["renovacion"]);
    expect((await llevarConsignas(a.estacion, c.estacion, null, {}, db)).ok).toBe(false);
  });

  it("dos recetas para la misma caja: una que regula y otra que no son incompatibles; si ninguna regula, da igual el valor", () => {
    expect(compararConsignas(DIA, { ...DIA, co2 }).map((d) => d.texto)).toEqual(["CO₂ sin límite frente a con límite"]);
    expect(compararConsignas(DIA, { ...DIA, co2: { maximo_ppm: 5000, regular: false } })).toEqual([]);
  });
});

describe("solo informativo: ni franja, ni alerta, ni tiempo en consigna", () => {
  it("sin estado frente a la consigna ni banda, y el objetivo dice que no se regula", () => {
    const c = conTodoApagado();
    for (const m of ["humedad", "temperatura", "co2"] as const) {
      expect(frenteConsigna(m, 9999, CONSIGNAS_DE_FABRICA)).not.toBeNull();
      expect(frenteConsigna(m, 9999, c)).toBeNull();
      expect(bandaDe(m, c)).toBeNull();
    }
    expect(objetivoMedida("humedad", c)).toBe("sin regular");
    expect(objetivoMedida("co2", c)).toBe("sin límite");
  });

  it("no alerta por fuera de consigna y, al apagar el lazo, la que había se resuelve", async () => {
    const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
    const estado = sim.estado();
    Object.assign(estado, { uptime_s: 86_400, fallos: [], control: { humedad_pct: 40, temperatura_c: 12, co2_ppm: 4000 } });
    let reloj = Date.UTC(2026, 11, 1, 10);
    const vivo: EstadoVivo = {
      estacionId: estacion.id,
      estado,
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
      ultimaRespuesta: reloj,
      consignasLeidas: null,
      ultimoIntento: reloj,
      error: null,
      avisoGrave: null,
    };
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const horas = (h: number) => {
      for (let t = 0; t < h * 3600; t += 30) {
        reloj += 30_000;
        vivo.ultimaRespuesta = vivo.ultimoIntento = reloj;
        motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      }
    };
    const activas = () => alertasActivas(estacion.id, db).filter((a) => /humedad|temperatura|co2/.test(a.regla));
    horas(3);
    expect(activas()).toHaveLength(3);
    vivo.consignas = conTodoApagado();
    horas(3);
    expect(activas()).toEqual([]);
  });

  it("el histórico no guarda la consigna de un lazo apagado: el minuto queda sin consigna", () => {
    const sim = new EstacionSimulada({ nombre: "caja1" });
    const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, { humedad: { regular: false } });
    guardarLectura(estacion.id, sim.estado(), r.ok ? r.consignas : null, 1_800_000_000, null, db);
    expect(db.prepare("SELECT * FROM lecturas").get()).toMatchObject({
      hr_objetivo_pct: null,
      hr_banda_pct: null,
      co2_maximo_ppm: 800,
      t_objetivo_c: 21,
    });
  });

  it("las salidas dicen por qué no encienden", () => {
    const act = (p: Partial<EstadoActuador> = {}): EstadoActuador => ({
      instalado: true,
      encendido: false,
      motivo: "sin_regular",
      encendido_s: 0,
      bloqueo_restante_s: 0,
      ...p,
    });
    const ctx = (cambio: ConsignasParciales): ContextoExplicacion => {
      const r = combinarYValidar(CONSIGNAS_DE_FABRICA, cambio);
      return { control: { humedad_pct: 40, temperatura_c: 12, co2_ppm: 4000 }, consignas: r.ok ? r.consignas : null };
    };
    for (const id of ["atomizador_a", "calentador", "ventilador"]) {
      const e = explicarActuador(id, act(), ctx(APAGADO));
      expect(e.tono).toBe("detenido");
      expect(e.frase).toContain("las consignas");
      expect(motivoBreve(id, act())).toMatch(/^sin /);
    }
    const sinLimite = ctx({ co2: { regular: false } });
    expect(explicarActuador("ventilador", act({ motivo: "en_consigna" }), sinLimite).frase).toBe(
      "Parado entre renovaciones: el CO₂ no tiene límite y renueva el aire 1 min cada 15 min",
    );
    expect(motivoBreve("ventilador", act({ motivo: "en_consigna" }), sinLimite)).toBe("entre renovaciones");
    const sinRenovar = ctx({ renovacion: { regular: false } });
    expect(explicarActuador("ventilador", act({ motivo: "en_consigna" }), sinRenovar).frase).toBe(
      "Parado: el CO₂ está por debajo de su máximo (800 ppm)",
    );
    expect(explicarActuador("ventilador", act({ motivo: "fallo_sensor" }), sinRenovar).frase).toContain("sin renovación periódica no enciende");
  });
});

describe("el simulador", () => {
  /** Una caja seca, fría y cargada de CO₂: con todo regulado, pediría las cuatro salidas. */
  const exigente = (cambio: ConsignasParciales, segundos = 1200) => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    const r = combinarYValidar(e.consignas, cambio);
    if (!r.ok) throw new Error("no vale");
    e.aplicarConsignas(r.consignas);
    const encendidas = new Set<string>();
    for (let i = 0; i < segundos; i++) {
      Object.assign(e, { humedad_pct: 40, temperatura_c: 12, co2_ppm: 4000 });
      e.paso(1);
      for (const [id, a] of Object.entries(e.estado().actuadores)) if (a.encendido) encendidas.add(id);
    }
    return { e, encendidas, actuadores: e.estado().actuadores };
  };

  it("con un lazo apagado, su salida no enciende y las demás sí", () => {
    expect([...exigente({}).encendidas].sort()).toEqual(["atomizador_a", "atomizador_b", "calentador", "ventilador"]);
    const sinHumedad = exigente({ humedad: { regular: false } });
    expect([...sinHumedad.encendidas].sort()).toEqual(["calentador", "ventilador"]);
    expect(sinHumedad.actuadores.atomizador_a.motivo).toBe("sin_regular");
    expect([...exigente({ temperatura: { regular: false } }).encendidas]).not.toContain("calentador");
  });

  it("el ventilador para del todo sin límite de CO₂ ni renovación, y con uno de los dos enciende", () => {
    const parado = exigente({ co2: { regular: false }, renovacion: { regular: false } });
    expect(parado.encendidas).not.toContain("ventilador");
    expect(parado.actuadores.ventilador.motivo).toBe("sin_regular");
    expect(exigente({ co2: { regular: false } }).encendidas).toContain("ventilador");
    expect(exigente({ renovacion: { regular: false } }).encendidas).toContain("ventilador");
  });

  it("anuncia la capacidad; con la opción, imita un firmware anterior también en la noche del ciclo", async () => {
    const nueva = await caja("caja1");
    expect((await nueva.cliente.info()).capacidades).toContain(CAPACIDADES.lazos_apagables);
    expect((await nueva.cliente.funciones()).ciclo?.noche.humedad.regular).toBe(true);
    const vieja = await caja("caja2", { sinLazosApagables: true });
    expect((await vieja.cliente.info()).capacidades).not.toContain(CAPACIDADES.lazos_apagables);
    expect((await vieja.cliente.info()).capacidades).toContain(CAPACIDADES.piezas_ausentes);
    expect(tieneLazos(await vieja.cliente.consignas())).toBe(false);
    expect((await vieja.cliente.funciones()).ciclo?.noche.humedad).not.toHaveProperty("regular");
  });

  it("al volver a un firmware anterior no se queda con las de fábrica: las lee en su rango", () => {
    const carpeta = mkdtempSync(join(tmpdir(), "setops-lazos-"));
    try {
      const archivoConsignas = join(carpeta, "consignas.json");
      const e = new EstacionSimulada({ nombre: "caja1", archivoConsignas });
      const r = combinarYValidar(e.consignas, { humedad: { objetivo_pct: 50 }, co2: { regular: false }, temperatura: { objetivo_c: 18 } });
      if (!r.ok) throw new Error("no vale");
      e.aplicarConsignas(r.consignas);
      const vieja = new EstacionSimulada({ nombre: "caja1", archivoConsignas, sinLazosApagables: true });
      expect(vieja.consignas).toMatchObject({ humedad: { objetivo_pct: 60, banda_pct: 5 }, co2: { maximo_ppm: 5000 }, temperatura: { objetivo_c: 18 } });
      expect(tieneLazos(vieja.consignas)).toBe(false);
      expect(new EstacionSimulada({ nombre: "caja1", archivoConsignas }).consignas).toEqual(r.consignas);
    } finally {
      rmSync(carpeta, { recursive: true });
    }
  });
});
