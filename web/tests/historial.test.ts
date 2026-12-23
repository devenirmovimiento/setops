// Historial de lecturas de la estación (docs/api.md, «/api/historial»): el simulador lo
// guarda y lo sirve como el firmware, y el cliente valida cada página campo a campo.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarHistorial } from "@/lib/api-estacion/cliente";
import {
  CAMPOS_HISTORIAL,
  CAPACIDAD_HISTORIAL,
  LIMITE_HISTORIAL,
  PERIODO_HISTORIAL_S,
  validarConsultaHistorial,
} from "@/lib/api-estacion/historial";
import { CAPACIDADES, type MuestraHistorial } from "@/lib/api-estacion/tipos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

/** Generador determinista (mulberry32): cada test ve siempre la misma caja. */
function aleatorioFijo(semilla = 7): () => number {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function estacion(): EstacionSimulada {
  return new EstacionSimulada({ nombre: "caja1", aleatorio: aleatorioFijo() });
}

function avanzar(e: EstacionSimulada, segundos: number): void {
  for (let s = 0; s < segundos; s++) e.paso(1);
}

/** Respuesta bien formada, como la del firmware, para estropearla campo a campo. */
function respuestaValida() {
  return {
    uptime_s: 200,
    periodo_s: 60,
    campos: [...CAMPOS_HISTORIAL],
    muestras: [
      [60, 21.5, 91.2, 812, 0.25, 0, 1, 0],
      [120, null, null, null, 0, 0, 0.5, 0.07],
    ] as unknown[],
    siguiente_s: 180 as unknown,
  };
}

describe("consulta de /api/historial", () => {
  const consulta = (texto: string) => validarConsultaHistorial(new URLSearchParams(texto));

  it("sin parámetros, desde el principio y 240 muestras", () => {
    expect(consulta("")).toEqual({ ok: true, desde_s: 0, limite: LIMITE_HISTORIAL });
    expect(LIMITE_HISTORIAL).toBe(240);
    expect(CAPACIDAD_HISTORIAL).toBe(1440);
  });

  it("un límite por encima de 240 se recorta y los parámetros desconocidos se ignoran", () => {
    expect(consulta("desde_s=3600&limite=10")).toEqual({ ok: true, desde_s: 3600, limite: 10 });
    expect(consulta("limite=241")).toEqual({ ok: true, desde_s: 0, limite: 240 });
    expect(consulta("limite=4294967295&otro=x")).toEqual({ ok: true, desde_s: 0, limite: 240 });
    expect(consulta("desde_s=4294967295")).toEqual({ ok: true, desde_s: 4294967295, limite: 240 });
  });

  it("rechaza lo que no es un entero escrito con cifras", () => {
    for (const valor of ["", "abc", "-1", "%2B5", "1.5", "1e3", "60s", "4294967296"]) {
      const r = consulta(`desde_s=${valor}`);
      expect(r.ok, valor).toBe(false);
      if (!r.ok) expect(r.detalles.map((d) => d.campo)).toEqual(["desde_s"]);
    }
    for (const valor of ["", "0", "-3", "diez", "2.5"]) {
      const r = consulta(`limite=${valor}`);
      expect(r.ok, valor).toBe(false);
      if (!r.ok) expect(r.detalles.map((d) => d.campo)).toEqual(["limite"]);
    }
    const dos = consulta("desde_s=x&limite=0");
    expect(!dos.ok && dos.detalles).toHaveLength(2);
  });
});

describe("historial del simulador", () => {
  it("guarda una muestra por minuto, con su uptime al final del minuto", () => {
    const e = estacion();
    avanzar(e, 59);
    expect(e.historial().muestras).toEqual([]);
    avanzar(e, 1);
    expect(e.historial().muestras.map((m) => m.uptime_s)).toEqual([60]);
    avanzar(e, 240);
    const pagina = e.historial();
    expect(pagina).toMatchObject({ uptime_s: 300, periodo_s: PERIODO_HISTORIAL_S, siguiente_s: null });
    expect(pagina.muestras.map((m) => m.uptime_s)).toEqual([60, 120, 180, 240, 300]);
    for (const m of pagina.muestras) {
      expect(m.temperatura_c).toBeGreaterThan(10);
      expect(m.humedad_pct).toBeGreaterThan(50);
      expect(m.co2_ppm).toBeGreaterThan(400);
      for (const fraccion of Object.values(m.actuadores)) {
        expect(fraccion).toBeGreaterThanOrEqual(0);
        expect(fraccion).toBeLessThanOrEqual(1);
      }
    }
  });

  it("cuenta la fracción del minuto que estuvo encendido cada actuador", () => {
    const e = estacion();
    // Caja seca y niebla seguida: los atomizadores trabajan. La primera renovación de aire dura 60 s.
    e.ajustes.atomizadores_autoajuste = false;
    e.rafagaCaja.atomizadores_reposo_s = 0;
    e.humedad_pct = 60;
    avanzar(e, 60);
    const [primera] = e.historial().muestras;
    expect(primera.actuadores.ventilador).toBeGreaterThan(0.9);
    expect(primera.actuadores.atomizador_a).toBeGreaterThan(0.9);
    expect(primera.actuadores.calentador).toBeGreaterThanOrEqual(0);
    // En pausa de mantenimiento no hay nada encendido en todo el minuto.
    e.pausar(600);
    avanzar(e, 120);
    const ultima = e.historial().muestras.at(-1)!;
    expect(ultima.actuadores).toEqual({ atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 });
  });

  it("lo que no se pudo medir en todo el minuto va como nulo", () => {
    const e = estacion();
    avanzar(e, 60);
    e.fallar("scd40", true);
    avanzar(e, 120);
    e.fallar("sht45", true);
    avanzar(e, 120);
    const muestras = e.historial().muestras;
    expect(muestras[0]).toMatchObject({ uptime_s: 60 });
    expect(muestras[0].co2_ppm).not.toBeNull();
    expect(muestras[2]).toMatchObject({ uptime_s: 180, co2_ppm: null });
    expect(muestras[2].temperatura_c).not.toBeNull();
    expect(muestras[4]).toMatchObject({ uptime_s: 300, co2_ppm: null, temperatura_c: null, humedad_pct: null });
  });

  it("tras 1 500 minutos quedan las últimas 1 440 muestras", () => {
    const e = estacion();
    for (let minuto = 0; minuto < 1500; minuto++) e.paso(60);
    const todas = e.historial();
    expect(todas.muestras).toHaveLength(CAPACIDAD_HISTORIAL);
    expect(todas.muestras[0].uptime_s).toBe(61 * 60);
    expect(todas.muestras.at(-1)!.uptime_s).toBe(1500 * 60);
  });

  it("un reinicio lo vacía", async () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: aleatorioFijo(), reinicioOtaMs: 1, arranqueOtaMs: 1 });
    avanzar(e, 180);
    expect(e.historial().muestras).toHaveLength(3);
    e.programarReinicioOta("9.9.9-sim");
    await new Promise((hecho) => setTimeout(hecho, 50));
    expect(e.version).toBe("9.9.9-sim");
    expect(e.historial()).toMatchObject({ uptime_s: 0, muestras: [], siguiente_s: null });
    avanzar(e, 60);
    expect(e.historial().muestras.map((m) => m.uptime_s)).toEqual([60]);
  });
});

describe("cliente contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: aleatorioFijo() });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(async () => {
    await sim.parar();
  });

  const crudo = async (ruta: string, metodo = "GET") => {
    const r = await fetch(`http://127.0.0.1:${sim.puerto}${ruta}`, { method: metodo });
    return { estado: r.status, allow: r.headers.get("allow"), cuerpo: (await r.json()) as Record<string, unknown> };
  };

  it("anuncia la capacidad y el cliente valida su respuesta", async () => {
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.historial);
    // El simulador arranca con dos minutos ya pasados.
    const pagina = await cliente.historial();
    expect(pagina).toMatchObject({ uptime_s: 120, periodo_s: 60, siguiente_s: null });
    expect(pagina.muestras.map((m) => m.uptime_s)).toEqual([60, 120]);
    expect(pagina.muestras).toEqual(sim.estacion.historial().muestras);
  });

  it("manda filas compactas con sus columnas en campos", async () => {
    const r = await crudo("/api/historial");
    expect(r.estado).toBe(200);
    expect(Object.keys(r.cuerpo)).toEqual(["uptime_s", "periodo_s", "campos", "muestras", "siguiente_s"]);
    expect(r.cuerpo.campos).toEqual([...CAMPOS_HISTORIAL]);
    const filas = r.cuerpo.muestras as unknown[][];
    expect(filas).toHaveLength(2);
    for (const fila of filas) expect(fila).toHaveLength(CAMPOS_HISTORIAL.length);
  });

  it("pagina con desde_s y limite sin repetir ni saltar ninguna muestra", async () => {
    for (let minuto = 0; minuto < 1500; minuto++) sim.estacion.paso(60);
    const vistas: MuestraHistorial[] = [];
    let desde_s: number | undefined;
    let paginas = 0;
    for (;;) {
      const pagina = await cliente.historial({ desde_s, limite: 100 });
      paginas++;
      vistas.push(...pagina.muestras);
      if (pagina.siguiente_s === null) break;
      expect(pagina.muestras).toHaveLength(100);
      desde_s = pagina.siguiente_s;
    }
    expect(paginas).toBe(15);
    expect(vistas).toHaveLength(CAPACIDAD_HISTORIAL);
    expect(vistas).toEqual(sim.estacion.historial().muestras);
    vistas.forEach((m, i) => {
      if (i > 0) expect(m.uptime_s - vistas[i - 1].uptime_s).toBe(60);
    });
  });

  it("un limite por encima de 240 se recorta", async () => {
    for (let minuto = 0; minuto < 300; minuto++) sim.estacion.paso(60);
    const primera = await cliente.historial({ limite: 5000 });
    expect(primera.muestras).toHaveLength(LIMITE_HISTORIAL);
    expect(primera.siguiente_s).toBe(primera.muestras.at(-1)!.uptime_s + 60);
    expect((await cliente.historial()).muestras).toHaveLength(LIMITE_HISTORIAL);
    // Más allá de la última no hay nada, y no es un error.
    const vacia = await cliente.historial({ desde_s: sim.estacion.uptime_s + 1 });
    expect(vacia).toMatchObject({ muestras: [], siguiente_s: null });
  });

  it("un desde_s o un limite que no valen dan 422", async () => {
    for (const ruta of ["/api/historial?desde_s=ayer", "/api/historial?desde_s=-5", "/api/historial?limite=0"]) {
      const r = await crudo(ruta);
      expect(r.estado, ruta).toBe(422);
      expect(r.cuerpo).toMatchObject({ error: { codigo: "historial_invalido" } });
    }
    await expect(cliente.historial({ desde_s: -5 })).rejects.toMatchObject({
      codigo: "historial_invalido",
      estadoHttp: 422,
      detalles: [{ campo: "desde_s" }],
    });
    await expect(cliente.historial({ limite: 1.5 })).rejects.toMatchObject({ codigo: "historial_invalido" });
  });

  it("solo admite GET, y sigue abierto aunque las escrituras pidan token", async () => {
    const r = await crudo("/api/historial", "POST");
    expect(r.estado).toBe(405);
    expect(r.allow).toBe("GET");
    sim.estacion.claveOta = "clave-secreta-123";
    sim.estacion.tokenEnEscrituras = true;
    expect((await cliente.historial()).muestras).toHaveLength(2);
  });

  it("un firmware sin la capacidad no tiene la ruta", async () => {
    sim.estacion.conHistorial = false;
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.historial);
    await expect(cliente.historial()).rejects.toMatchObject({ codigo: "no_encontrado", estadoHttp: 404 });
  });

  it("rechaza una respuesta mal formada de la estación", async () => {
    const mal = { ...respuestaValida(), muestras: [[60, "21.5", 91.2, 812, 0, 0, 1, 0]] };
    const falso = new ClienteEstacion("127.0.0.1:1", {
      fetch: (async () => new Response(JSON.stringify(mal), { status: 200 })) as typeof fetch,
    });
    await expect(falso.historial()).rejects.toMatchObject({ codigo: "respuesta_invalida" });
    await expect(falso.historial()).rejects.toBeInstanceOf(ErrorEstacion);
  });
});

describe("validación de la respuesta", () => {
  const invalida = (v: unknown, pista: string) => {
    let error: unknown;
    try {
      comprobarHistorial(v);
    } catch (e) {
      error = e;
    }
    expect(error, pista).toBeInstanceOf(ErrorEstacion);
    expect((error as ErrorEstacion).codigo).toBe("respuesta_invalida");
    expect((error as ErrorEstacion).message).toContain(pista);
  };

  it("acepta la del firmware y la devuelve con nombres", () => {
    expect(comprobarHistorial(respuestaValida())).toEqual({
      uptime_s: 200,
      periodo_s: 60,
      muestras: [
        {
          uptime_s: 60,
          temperatura_c: 21.5,
          humedad_pct: 91.2,
          co2_ppm: 812,
          actuadores: { atomizador_a: 0.25, atomizador_b: 0, ventilador: 1, calentador: 0 },
        },
        {
          uptime_s: 120,
          temperatura_c: null,
          humedad_pct: null,
          co2_ppm: null,
          actuadores: { atomizador_a: 0, atomizador_b: 0, ventilador: 0.5, calentador: 0.07 },
        },
      ],
      siguiente_s: 180,
    });
    expect(comprobarHistorial({ ...respuestaValida(), muestras: [], siguiente_s: null })).toEqual({
      uptime_s: 200,
      periodo_s: 60,
      muestras: [],
      siguiente_s: null,
    });
  });

  it("lee las columnas por su nombre e ignora las que no conoce", () => {
    const h = comprobarHistorial({
      uptime_s: 200,
      periodo_s: 60,
      campos: ["uptime_s", "sustrato_c", "co2_ppm", "humedad_pct", "temperatura_c", "calentador", "ventilador", "atomizador_b", "atomizador_a"],
      muestras: [[60, 18.2, 812, 91.2, 21.5, 0.1, 0.2, 0.3, 0.4]],
      siguiente_s: null,
      otro: "campo nuevo",
    });
    expect(h.muestras).toEqual([
      {
        uptime_s: 60,
        temperatura_c: 21.5,
        humedad_pct: 91.2,
        co2_ppm: 812,
        actuadores: { atomizador_a: 0.4, atomizador_b: 0.3, ventilador: 0.2, calentador: 0.1 },
      },
    ]);
  });

  it("rechaza lo que falta o no es del tipo esperado, campo a campo", () => {
    invalida(null, "no es un objeto");
    invalida([], "no es un objeto");
    for (const nombre of ["uptime_s", "periodo_s", "campos", "muestras", "siguiente_s"] as const) {
      const v: Record<string, unknown> = respuestaValida();
      delete v[nombre];
      invalida(v, `falta ${nombre}`);
    }
    invalida({ ...respuestaValida(), uptime_s: "200" }, "uptime_s");
    invalida({ ...respuestaValida(), uptime_s: -1 }, "uptime_s");
    invalida({ ...respuestaValida(), periodo_s: 0 }, "periodo_s");
    invalida({ ...respuestaValida(), periodo_s: 60.5 }, "periodo_s");
    invalida({ ...respuestaValida(), campos: "uptime_s" }, "campos no es una lista");
    invalida({ ...respuestaValida(), campos: CAMPOS_HISTORIAL.filter((c) => c !== "co2_ppm") }, "falta co2_ppm en campos");
    invalida({ ...respuestaValida(), muestras: {} }, "muestras no es una lista");
    invalida({ ...respuestaValida(), siguiente_s: "180" }, "siguiente_s");
    invalida({ ...respuestaValida(), siguiente_s: 180.5 }, "siguiente_s");
  });

  it("rechaza una fila que no vale", () => {
    const conFila = (fila: unknown) => ({ ...respuestaValida(), muestras: [fila], siguiente_s: null });
    invalida(conFila({ uptime_s: 60 }), "muestras[0] no es una lista");
    invalida(conFila([60, 21.5, 91.2, 812, 0, 0, 1]), "muestras[0] tiene 7 valores");
    invalida(conFila([60, 21.5, 91.2, 812, 0, 0, 1, 0, 5]), "muestras[0] tiene 9 valores");
    invalida(conFila([null, 21.5, 91.2, 812, 0, 0, 1, 0]), "muestras[0].uptime_s");
    invalida(conFila([60.5, 21.5, 91.2, 812, 0, 0, 1, 0]), "muestras[0].uptime_s");
    invalida(conFila([60, "21.5", 91.2, 812, 0, 0, 1, 0]), "muestras[0].temperatura_c");
    invalida(conFila([60, 21.5, true, 812, 0, 0, 1, 0]), "muestras[0].humedad_pct");
    invalida(conFila([60, 21.5, 91.2, "alto", 0, 0, 1, 0]), "muestras[0].co2_ppm");
    // La fracción de un actuador no puede faltar ni salirse de 0 a 1.
    invalida(conFila([60, 21.5, 91.2, 812, null, 0, 1, 0]), "muestras[0].atomizador_a");
    invalida(conFila([60, 21.5, 91.2, 812, 0, 1.2, 1, 0]), "muestras[0].atomizador_b");
    invalida(conFila([60, 21.5, 91.2, 812, 0, 0, -0.1, 0]), "muestras[0].ventilador");
    invalida(conFila([60, 21.5, 91.2, 812, 0, 0, 1, "0"]), "muestras[0].calentador");
  });

  it("rechaza filas desordenadas o repetidas y un siguiente_s que haría repetir", () => {
    const fila = (uptime_s: number) => [uptime_s, 21.5, 91.2, 812, 0, 0, 1, 0];
    invalida({ ...respuestaValida(), muestras: [fila(120), fila(60)], siguiente_s: null }, "muestras[1].uptime_s");
    invalida({ ...respuestaValida(), muestras: [fila(60), fila(60)], siguiente_s: null }, "muestras[1].uptime_s");
    invalida({ ...respuestaValida(), muestras: [fila(60), fila(120)], siguiente_s: 120 }, "siguiente_s");
  });
});
