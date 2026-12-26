// Actualización en vivo: la lógica compartida (src/lib/en-vivo.ts), el flujo del cliente
// con su vuelta atrás, y la ruta de eventos del servidor (src/lib/en-vivo-servidor.ts).

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  afecta,
  esperaParaRefrescar,
  minimoEntreRefrescos,
  esperaReintento,
  FlujoEnVivo,
  leerMensaje,
  REINTENTO_MAXIMO_MS,
  SILENCIO_MAXIMO_MS,
  textoMensaje,
  TIPOS_CAMBIO,
  type FuenteEventos,
  type MensajeCambio,
  type ModoActualizacion,
} from "@/lib/en-vivo";
import {
  avisarCambio,
  conexionesAbiertas,
  escucharCambios,
  hayOyentes,
  leerCookie,
  MAX_CONEXIONES_POR_SESION,
  responderEventos,
} from "@/lib/en-vivo-servidor";
import { guardarEstacion } from "@/lib/estaciones";
import { Recolector } from "@/lib/recolector";
import { estadoRefresco, segundosDeLecturas } from "@/lib/refresco";
import { COOKIE_SESION, crearValorSesion } from "@/lib/sesion";
import { crearTarea, eliminarTarea } from "@/lib/tareas";
import { crearCultivo, anotar } from "@/lib/cultivos";
import { arrancarSimulador } from "../simulador/estacion-simulada";

describe("avisos", () => {
  it("afectan a la vista según su estación o su cultivo", () => {
    const lectura1: MensajeCambio = { tipo: "lectura", estacion: 1 };
    expect(afecta(lectura1, undefined)).toBe(true);
    expect(afecta(lectura1, {})).toBe(true);
    expect(afecta(lectura1, { estaciones: [1] })).toBe(true);
    expect(afecta(lectura1, { estaciones: [2] })).toBe(false);
    expect(afecta({ tipo: "anotacion", estacion: 2, cultivo: 7 }, { estaciones: [1], cultivos: [7] })).toBe(true);
    expect(afecta({ tipo: "anotacion", cultivo: 8 }, { estaciones: [1], cultivos: [7] })).toBe(false);
    // Lo que no es de nadie en concreto afecta a todas.
    expect(afecta({ tipo: "tarea" }, { estaciones: [1] })).toBe(true);
  });

  it("se leen solo si son válidos, y van sin nada más que el tipo y los ids", () => {
    expect(leerMensaje('{"tipo":"lectura","estacion":3}')).toEqual({ tipo: "lectura", estacion: 3 });
    expect(leerMensaje('{"tipo":"tarea","estacion":-1,"cultivo":"x"}')).toEqual({ tipo: "tarea" });
    expect(leerMensaje('{"tipo":"otro"}')).toBeNull();
    expect(leerMensaje("no es json")).toBeNull();
    expect(leerMensaje("null")).toBeNull();
    expect(textoMensaje({ tipo: "fase", cultivo: 4, estacion: 2 })).toBe('{"tipo":"fase","estacion":2,"cultivo":4}');
  });

  it("espera creciente al reintentar, hasta un minuto", () => {
    expect([0, 1, 2, 3].map(esperaReintento)).toEqual([2000, 4000, 8000, 16000]);
    expect(esperaReintento(10)).toBe(REINTENTO_MAXIMO_MS);
    expect(esperaReintento(1000)).toBe(REINTENTO_MAXIMO_MS);
  });

  it("el indicador dice en qué modo está", () => {
    const base = { segundos: 5, pausado: false, sinRespuesta: false, datos_ms: Date.UTC(2026, 11, 6, 13, 5, 9), zona: "Europe/Madrid" };
    expect(estadoRefresco({ ...base, modo: "vivo" }).texto).toBe("En vivo · datos de las 14:05:09");
    expect(estadoRefresco({ ...base, modo: "periodico" }).texto).toBe("Se actualiza cada 5 s · datos de las 14:05:09");
    expect(estadoRefresco({ ...base, modo: "vivo", pausado: true }).estado).toBe("pausado");
  });

  it("deja un mínimo entre refrescos", () => {
    expect(esperaParaRefrescar({ ultimo_ms: 0, ahora_ms: 100_000, minimo_ms: 5000 })).toBe(0);
    expect(esperaParaRefrescar({ ultimo_ms: 10_000, ahora_ms: 12_000, minimo_ms: 5000 })).toBe(3000);
    expect(esperaParaRefrescar({ ultimo_ms: 10_000, ahora_ms: 15_000, minimo_ms: 5000 })).toBe(0);
  });
});

/** Una imitación de EventSource y un reloj a mano para probar el flujo del cliente. */
class FuenteFalsa implements FuenteEventos {
  cerrada = false;
  private oyentes = new Map<string, ((e: { data?: string }) => void)[]>();
  addEventListener(tipo: string, oyente: (e: { data?: string }) => void) {
    this.oyentes.set(tipo, [...(this.oyentes.get(tipo) ?? []), oyente]);
  }
  close() {
    this.cerrada = true;
  }
  emitir(tipo: string, data?: string) {
    for (const o of this.oyentes.get(tipo) ?? []) o({ data });
  }
}

function montarFlujo(opciones: { fallaAlAbrir?: () => boolean } = {}) {
  let ahora = 0;
  const tareas: { en: number; fn: () => void; viva: boolean }[] = [];
  const fuentes: FuenteFalsa[] = [];
  const cambios: MensajeCambio[] = [];
  const modos: ModoActualizacion[] = [];
  const flujo = new FlujoEnVivo({
    abrir: () => {
      if (opciones.fallaAlAbrir?.()) throw new Error("no se puede");
      const f = new FuenteFalsa();
      fuentes.push(f);
      return f;
    },
    programar: (fn, ms) => {
      const t = { en: ahora + ms, fn, viva: true };
      tareas.push(t);
      return () => {
        t.viva = false;
      };
    },
    alCambio: (m) => cambios.push(m),
    alModo: (m) => modos.push(m),
  });
  const avanzar = (ms: number) => {
    const fin = ahora + ms;
    for (;;) {
      const siguiente = tareas.filter((t) => t.viva && t.en <= fin).sort((a, b) => a.en - b.en)[0];
      if (!siguiente) break;
      ahora = siguiente.en;
      siguiente.viva = false;
      siguiente.fn();
    }
    ahora = fin;
  };
  return { flujo, fuentes, cambios, modos, avanzar, ultima: () => fuentes[fuentes.length - 1] };
}

describe("flujo del cliente", () => {
  it("pasa a en vivo con el saludo, no al abrir, y entrega los avisos", () => {
    const f = montarFlujo();
    f.flujo.abrir();
    expect(f.flujo.modoActual).toBe("periodico");
    f.ultima().emitir("hola", '{"latido_ms":15000}');
    expect(f.flujo.modoActual).toBe("vivo");
    f.ultima().emitir("message", '{"tipo":"lectura","estacion":1}');
    f.ultima().emitir("message", "basura");
    expect(f.cambios).toEqual([{ tipo: "lectura", estacion: 1 }]);
    expect(f.modos).toEqual(["vivo"]);
  });

  it("si se corta, vuelve al modo periódico y reintenta con espera creciente", () => {
    const f = montarFlujo();
    f.flujo.abrir();
    f.ultima().emitir("hola");
    f.ultima().emitir("error");
    expect(f.flujo.modoActual).toBe("periodico");
    expect(f.fuentes[0].cerrada).toBe(true);
    // Primer reintento a los 2 s; falla otra vez.
    f.avanzar(1999);
    expect(f.fuentes).toHaveLength(1);
    f.avanzar(1);
    expect(f.fuentes).toHaveLength(2);
    f.ultima().emitir("error");
    // El segundo, a los 4 s.
    f.avanzar(3999);
    expect(f.fuentes).toHaveLength(2);
    f.avanzar(1);
    expect(f.fuentes).toHaveLength(3);
    // Este recibe el saludo: vuelve a en vivo y la espera vuelve a empezar.
    f.ultima().emitir("hola");
    expect(f.flujo.modoActual).toBe("vivo");
    expect(f.flujo.reintentos).toBe(0);
    expect(f.modos).toEqual(["vivo", "periodico", "vivo"]);
  });

  it("si no llega nada (un proxy que almacena la respuesta), lo da por cortado", () => {
    const f = montarFlujo();
    f.flujo.abrir();
    // Sin saludo: sigue en periódico y, pasado el silencio máximo, cierra y reintenta.
    f.avanzar(SILENCIO_MAXIMO_MS);
    expect(f.fuentes[0].cerrada).toBe(true);
    f.avanzar(2000);
    expect(f.fuentes).toHaveLength(2);
    // Con saludo y latidos se mantiene abierto.
    f.ultima().emitir("hola");
    for (let i = 0; i < 10; i++) {
      f.avanzar(15_000);
      f.ultima().emitir("latido");
    }
    expect(f.fuentes).toHaveLength(2);
    expect(f.flujo.modoActual).toBe("vivo");
    // Sin latidos, se corta.
    f.avanzar(SILENCIO_MAXIMO_MS);
    expect(f.flujo.modoActual).toBe("periodico");
    expect(f.fuentes[1].cerrada).toBe(true);
  });

  it("si no se puede abrir, reintenta igual", () => {
    let fallar = true;
    const f = montarFlujo({ fallaAlAbrir: () => fallar });
    f.flujo.abrir();
    expect(f.fuentes).toHaveLength(0);
    fallar = false;
    f.avanzar(2000);
    expect(f.fuentes).toHaveLength(1);
  });

  it("al cerrarlo no vuelve a abrir ni hace caso a la fuente vieja", () => {
    const f = montarFlujo();
    f.flujo.abrir();
    f.ultima().emitir("error");
    f.flujo.cerrar();
    f.avanzar(120_000);
    expect(f.fuentes).toHaveLength(1);
    f.fuentes[0].emitir("message", '{"tipo":"lectura"}');
    expect(f.cambios).toEqual([]);
  });
});

/** Lee del flujo hasta que el texto recibido cumpla `hasta`, o falla al pasar `limite_ms`. */
async function leerHasta(r: Response, hasta: (texto: string) => boolean, limite_ms = 3000): Promise<string> {
  const lector = r.body!.getReader();
  const dec = new TextDecoder();
  let texto = "";
  const fin = Date.now() + limite_ms;
  try {
    while (!hasta(texto)) {
      const resto = fin - Date.now();
      if (resto <= 0) throw new Error(`No ha llegado lo esperado. Recibido: ${texto}`);
      const trozo = await Promise.race([
        lector.read(),
        new Promise<never>((_, ko) => setTimeout(() => ko(new Error(`Tiempo agotado. Recibido: ${texto}`)), resto)),
      ]);
      if (trozo.done) break;
      texto += dec.decode(trozo.value, { stream: true });
    }
  } finally {
    lector.releaseLock();
  }
  return texto;
}

function peticion(cookie?: string): { req: Request; abortar: () => void } {
  const control = new AbortController();
  const req = new Request("http://web/api/eventos", {
    headers: cookie ? { cookie } : {},
    signal: control.signal,
  });
  return { req, abortar: () => control.abort() };
}

describe("ruta de eventos", () => {
  const abiertas: (() => void)[] = [];
  afterEach(() => {
    for (const a of abiertas.splice(0)) a();
  });
  function abrir(cookie?: string, opciones: Parameters<typeof responderEventos>[1] = {}) {
    const { req, abortar } = peticion(cookie);
    abiertas.push(abortar);
    return { r: responderEventos(req, opciones), abortar };
  }

  it("sin sesión no responde con el flujo", async () => {
    const { r } = abrir(undefined, { entorno: { SETOPS_CLAVE: "secreta" } });
    expect(r.status).toBe(401);
    expect(r.headers.get("content-type")).toMatch(/json/);
    const { r: r2 } = abrir(`${COOKIE_SESION}=1.mala`, { entorno: { SETOPS_CLAVE: "secreta" } });
    expect(r2.status).toBe(401);
    expect(hayOyentes()).toBe(false);
  });

  it("con sesión saluda y emite cuando hay un cambio, con cabeceras para que no se almacene", async () => {
    const cookie = `otra=1; ${COOKIE_SESION}=${crearValorSesion("secreta")}`;
    const { r } = abrir(cookie, { entorno: { SETOPS_CLAVE: "secreta" } });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(r.headers.get("cache-control")).toContain("no-transform");
    expect(r.headers.get("x-accel-buffering")).toBe("no");
    const saludo = await leerHasta(r, (t) => t.includes("\n\n"));
    expect(saludo).toMatch(/^event: hola\ndata: \{"latido_ms":\d+\}\n\n$/);
    avisarCambio({ tipo: "lectura", estacion: 5 });
    const aviso = await leerHasta(r, (t) => t.includes("\n\n"));
    expect(aviso).toBe('data: {"tipo":"lectura","estacion":5}\n\n');
  });

  it("sin contraseña configurada, abre sin cookie", async () => {
    const { r } = abrir(undefined, { entorno: {} });
    expect(r.status).toBe(200);
  });

  it("manda latidos y cierra cuando la sesión caduca", async () => {
    let ahora = Math.floor(Date.now() / 1000);
    const cookie = `${COOKIE_SESION}=${crearValorSesion("secreta", ahora)}`;
    const { r } = abrir(cookie, { entorno: { SETOPS_CLAVE: "secreta" }, latido_ms: 30, ahora_s: () => ahora });
    const texto = await leerHasta(r, (t) => (t.match(/event: latido/g) ?? []).length >= 2);
    expect(texto).toMatch(/event: latido\ndata: \d+\n\n/);
    ahora += 31 * 24 * 3600;
    // Al siguiente latido ve la sesión caducada y cierra el flujo.
    await leerHasta(r, () => false, 1000).catch(() => {});
    expect(conexionesAbiertas()).toBe(0);
  });

  it("limita las conexiones por sesión y suelta la plaza al cerrar", async () => {
    const cookie = `${COOKIE_SESION}=${crearValorSesion("secreta")}`;
    const entorno = { SETOPS_CLAVE: "secreta" };
    const abiertasAqui = Array.from({ length: MAX_CONEXIONES_POR_SESION }, () => abrir(cookie, { entorno }));
    expect(abiertasAqui.every((a) => a.r.status === 200)).toBe(true);
    const sobra = abrir(cookie, { entorno });
    expect(sobra.r.status).toBe(429);
    expect(sobra.r.headers.get("retry-after")).toBe("30");
    // Otra sesión no cuenta con estas.
    const otra = abrir(`${COOKIE_SESION}=${crearValorSesion("secreta", Math.floor(Date.now() / 1000) - 5)}`, { entorno });
    expect(otra.r.status).toBe(200);
    abiertasAqui[0].abortar();
    expect(abrir(cookie, { entorno }).r.status).toBe(200);
  });

  it("al cerrar la pestaña deja de escuchar", async () => {
    const { r, abortar } = abrir(undefined, { entorno: {} });
    await leerHasta(r, (t) => t.includes("hola"));
    expect(hayOyentes()).toBe(true);
    abortar();
    expect(hayOyentes()).toBe(false);
    expect(conexionesAbiertas()).toBe(0);
  });

  it("lee la cookie de sesión de la cabecera", () => {
    expect(leerCookie("a=1; setops_sesion=x.y; b=2", "setops_sesion")).toBe("x.y");
    expect(leerCookie("a=1", "setops_sesion")).toBeUndefined();
    expect(leerCookie(null, "setops_sesion")).toBeUndefined();
  });
});

describe("quién avisa", () => {
  let db: DatabaseSync;
  let recibidos: MensajeCambio[];
  let dejar: () => void;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    recibidos = [];
    dejar = escucharCambios((m) => recibidos.push(m));
  });
  afterEach(() => {
    dejar();
    db.close();
  });

  it("el recolector, al tener una lectura nueva de una estación", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
    try {
      sim.estacion.conHistorial = false;
      const estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
      const recolector = new Recolector({ db, cliente: { timeoutMs: 1000 } });
      await recolector.vuelta();
      expect(recibidos).toContainEqual({ tipo: "lectura", estacion: estacion.id });
    } finally {
      await sim.parar();
    }
  });

  it("las tareas y el diario, con su cultivo y su estación", () => {
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
    const estacion = { id: 1 };
    const cultivo = crearCultivo(estacion.id, { nombre: "Bloque A", inicio: 1_700_000_000 }, db);
    const tarea = crearTarea({ tipo: "cultivo", titulo: "Regar", cultivo_id: cultivo.id }, "Europe/Madrid", 1_700_000_000, db);
    expect(recibidos).toContainEqual({ tipo: "tarea", estacion: estacion.id, cultivo: cultivo.id });
    recibidos.length = 0;
    eliminarTarea(tarea.id, db);
    expect(recibidos).toEqual([{ tipo: "tarea", estacion: estacion.id, cultivo: cultivo.id }]);
    recibidos.length = 0;
    anotar(cultivo.id, { tipo: "nota", texto: "Primeros primordios" }, db);
    expect(recibidos).toEqual([{ tipo: "anotacion", estacion: estacion.id, cultivo: cultivo.id }]);
  });
});

describe("las lecturas agrupadas con muchas cajas", () => {
  it("con ocho cajas o menos, como siempre; con más, cada 30 s", () => {
    expect(segundosDeLecturas(8, 5)).toBe(5);
    expect(segundosDeLecturas(9, 5)).toBe(30);
    expect(segundosDeLecturas(30, 60)).toBe(60);
  });

  it("solo se agrupan las lecturas: lo demás entra al ritmo de la página", () => {
    expect(minimoEntreRefrescos("lectura", 5, 30)).toBe(30_000);
    for (const tipo of TIPOS_CAMBIO.filter((t) => t !== "lectura")) expect(minimoEntreRefrescos(tipo, 5, 30), tipo).toBe(5_000);
    expect(minimoEntreRefrescos("lectura", 5)).toBe(5_000);
  });

  it("el indicador lo dice", () => {
    const base = { segundos: 5, segundosLecturas: 30, pausado: false, sinRespuesta: false, datos_ms: Date.UTC(2026, 11, 3, 13, 5, 9), zona: "Europe/Madrid" };
    expect(estadoRefresco({ ...base, modo: "vivo" }).texto).toBe("En vivo (lecturas cada 30 s) · datos de las 14:05:09");
    expect(estadoRefresco({ ...base, modo: "periodico" }).texto).toBe("Se actualiza cada 30 s · datos de las 14:05:09");
  });
});
