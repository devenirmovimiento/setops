// Cuántas estaciones se sondean a la vez (src/lib/turnos-sondeo.ts) y el recolector con muchas
// cajas (src/lib/recolector.ts): el tope, el reparto a lo largo del periodo y que las caídas no
// retrasan a las demás. Las cajas son un `fetch` de mentira que apunta cuándo se le pregunta.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, listarEstaciones } from "@/lib/estaciones";
import { Recolector } from "@/lib/recolector";
import { esperasDeReparto, SONDEOS_A_LA_VEZ, SONDEOS_LENTOS_A_LA_VEZ, TurnosSondeo } from "@/lib/turnos-sondeo";
import { EstacionSimulada } from "../simulador/estacion-simulada";

describe("los turnos", () => {
  it("dejan entrar a las que caben y a las demás según salen, con las esperadas delante", async () => {
    const turnos = new TurnosSondeo(2, 1);
    const orden: number[] = [];
    const pedir = (id: number, o = {}) => void turnos.pedir(id, o)?.then(() => orden.push(id));
    expect(turnos.pedir(1)).toBeNull();
    expect(turnos.pedir(2)).toBeNull();
    pedir(3);
    pedir(4);
    pedir(5, { delante: true });
    expect(turnos.adelantar(4)).toBe(true);
    expect(turnos.adelantar(1)).toBe(false);
    for (const id of [1, 2, 4, 5]) {
      turnos.soltar(id);
      await Promise.resolve();
    }
    expect(orden).toEqual([4, 5, 3]);
  });

  it("las lentas no pasan de su parte: hay sitio para las demás aunque lleguen después", async () => {
    const turnos = new TurnosSondeo(2, 1);
    expect(turnos.pedir(1, { lenta: true })).toBeNull();
    let entro = false;
    void turnos.pedir(2, { lenta: true })!.then(() => (entro = true));
    expect(turnos.pedir(3)).toBeNull();
    turnos.soltar(3);
    await Promise.resolve();
    expect(entro).toBe(false);
    turnos.soltar(1);
    await Promise.resolve();
    expect(entro).toBe(true);
  });

  it("el reparto es parejo, y con pocas no espera ninguna", () => {
    expect(esperasDeReparto(SONDEOS_A_LA_VEZ, 6000).every((e) => e === 0)).toBe(true);
    const treinta = esperasDeReparto(30, 6000);
    expect(treinta[0]).toBe(0);
    expect(treinta[1]).toBe(200);
    expect(treinta[29]).toBe(5800);
  });
});

describe("el recolector con 30 cajas", () => {
  /** Lo que tarda en contestar una caja sana, y la espera máxima de una petición. */
  const RESPUESTA_MS = 50;
  const LIMITE_MS = 3000;
  let db: DatabaseSync;
  let recolector: Recolector;
  let caidas: Set<string>;
  let abiertas: Set<string>;
  let maximo: number;
  let maximoCaidas: number;
  let preguntas: { caja: string; en: number }[];
  const nombre = (i: number) => `caja${String(i).padStart(2, "0")}`;

  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 1, 10, 0, 0) });
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    db = abrirBaseDeDatos(":memory:");
    const sims = new Map<string, EstacionSimulada>();
    for (let i = 1; i <= 30; i++) {
      const sim = new EstacionSimulada({ nombre: nombre(i) });
      sim.conHistorial = false;
      sims.set(nombre(i), sim);
      guardarEstacion(sim.info(), nombre(i), "manual", db);
    }
    caidas = new Set();
    abiertas = new Set();
    maximo = 0;
    maximoCaidas = 0;
    preguntas = [];
    const peticion = async (url: string | URL | Request, opciones?: RequestInit): Promise<Response> => {
      const { hostname, pathname } = new URL(String(url));
      if (pathname === "/api/estado") preguntas.push({ caja: hostname, en: Date.now() });
      // El registro de arranques y la hora van aparte, en segundo plano y una vez al arrancar: no son el sondeo.
      if (["/api/estado", "/api/info", "/api/consignas", "/api/funciones"].includes(pathname)) abiertas.add(hostname);
      maximo = Math.max(maximo, abiertas.size);
      maximoCaidas = Math.max(maximoCaidas, [...abiertas].filter((c) => caidas.has(c)).length);
      try {
        if (caidas.has(hostname)) {
          await new Promise((_, fallar) => {
            const t = setTimeout(() => fallar(new Error("sin respuesta")), LIMITE_MS);
            opciones?.signal?.addEventListener("abort", () => {
              clearTimeout(t);
              fallar(new Error("sin respuesta"));
            });
          });
        }
        await new Promise((listo) => setTimeout(listo, RESPUESTA_MS));
        const sim = sims.get(hostname)!;
        const cuerpo = pathname === "/api/estado" ? sim.estado() : pathname === "/api/info" ? sim.info() : pathname === "/api/consignas" ? sim.consignas : null;
        return cuerpo ? Response.json(cuerpo) : new Response("{}", { status: 404 });
      } finally {
        abiertas.delete(hostname);
      }
    };
    recolector = new Recolector({ db, cliente: { timeoutMs: LIMITE_MS, fetch: peticion as typeof fetch } });
  });
  afterEach(() => {
    recolector.parar();
    vi.useRealTimers();
    vi.restoreAllMocks();
    db.close();
  });

  const primera = (caja: string, desde: number) => preguntas.find((p) => p.caja === caja && p.en >= desde)!.en - desde;

  it("no pregunta a más de ocho a la vez, y en la primera vuelta llega a todas", async () => {
    recolector.iniciar();
    await vi.advanceTimersByTimeAsync(5000);
    expect(maximo).toBe(SONDEOS_A_LA_VEZ);
    expect(new Set(preguntas.map((p) => p.caja)).size).toBe(30);
    for (const e of listarEstaciones(db)) expect(recolector.vivo(e.id)?.estado, e.nombre).toBeTruthy();
  });

  it("las vueltas siguientes van repartidas por el periodo, cada caja siempre a la misma altura", async () => {
    recolector.iniciar();
    await vi.advanceTimersByTimeAsync(9_999);
    maximo = 0;
    preguntas = [];
    const inicio = Date.now() + 1;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(primera(nombre(1), inicio)).toBe(0);
    expect(primera(nombre(2), inicio)).toBe(200);
    expect(primera(nombre(30), inicio)).toBe(5800);
    expect(primera(nombre(30), inicio + 10_000)).toBe(5800);
    // Con cajas que contestan en 50 ms y una cada 200, casi no coinciden.
    expect(maximo).toBeLessThanOrEqual(2);
    expect(preguntas).toHaveLength(60);
  });

  it("con diez cajas caídas, las demás se sondean a su hora y las caídas se siguen intentando", async () => {
    for (let i = 1; i <= 10; i++) caidas.add(nombre(i));
    recolector.iniciar();
    await vi.advanceTimersByTimeAsync(9_999);
    maximo = 0;
    maximoCaidas = 0;
    preguntas = [];
    const inicio = Date.now() + 1;
    await vi.advanceTimersByTimeAsync(30_000);
    for (const vuelta of [0, 10_000, 20_000]) {
      for (let i = 11; i <= 30; i++) expect(primera(nombre(i), inicio + vuelta), nombre(i)).toBe((i - 1) * 200);
    }
    expect(maximoCaidas).toBeLessThanOrEqual(SONDEOS_LENTOS_A_LA_VEZ);
    expect(maximo).toBeLessThanOrEqual(SONDEOS_A_LA_VEZ);
    for (const c of caidas) expect(preguntas.some((p) => p.caja === c), c).toBe(true);
    // Una que vuelve se nota en la vuelta siguiente.
    caidas.delete(nombre(5));
    await vi.advanceTimersByTimeAsync(20_000);
    const quinta = listarEstaciones(db).find((e) => e.nombre === nombre(5))!;
    expect(recolector.vivo(quinta.id)?.error).toBeNull();
  });

  it("con todas caídas, la vuelta no se alarga: acaba en su periodo", async () => {
    for (let i = 1; i <= 30; i++) caidas.add(nombre(i));
    const vueltas: number[] = [];
    recolector.alTerminarVuelta(() => vueltas.push(Date.now()));
    const inicio = Date.now();
    recolector.iniciar();
    await vi.advanceTimersByTimeAsync(41_000);
    expect(vueltas.length).toBeGreaterThanOrEqual(4);
    expect(vueltas[0] - inicio).toBeLessThanOrEqual(10_000);
    expect(maximo).toBeLessThanOrEqual(SONDEOS_A_LA_VEZ);
  });

  it("una página no espera a la cola: a los cuatro segundos se pinta con lo que haya", async () => {
    for (let i = 1; i <= 30; i++) caidas.add(nombre(i));
    recolector.iniciar();
    const ultima = listarEstaciones(db).at(-1)!;
    let lista = false;
    const pagina = recolector.instantanea(ultima).then((i) => {
      lista = true;
      return i;
    });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(lista).toBe(true);
    expect((await pagina).conexion).toBe("comprobando");
  });

  it("al parar, lo que quedaba por sondear de la vuelta no sale", async () => {
    recolector.iniciar();
    await vi.advanceTimersByTimeAsync(10_500);
    recolector.parar();
    preguntas = [];
    await vi.advanceTimersByTimeAsync(20_000);
    expect(preguntas).toHaveLength(0);
  });
});
