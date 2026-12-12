// La sección «Placas»: la caché de la ficha, las filas de sensores y salidas, los avisos, y
// las dos páginas (/placas y /placas/<id>) contra el simulador: con la capacidad `placa` y
// sin ella, con un sensor que no responde y con la estación desconectada.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type EstadoEstacion, type FichaPlaca } from "@/lib/api-estacion/tipos";
import { modeloDeFabrica } from "@/lib/api-estacion/composicion";
import { fotoDe, guardarFotoVista } from "@/lib/composicion";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { CachePlaca, VIGENCIA_ERROR_PLACA_MS, VIGENCIA_PLACA_MS, placaDeLaEstacion } from "@/lib/placa-en-cache";
import {
  calidadSenal,
  componerPlaca,
  conComposicionVista,
  direccionesDesconocidas,
  filasSalidas,
  filasSensores,
  resumenSalidas,
  resumenSensores,
  textoBytes,
  textoRevision,
  textoSenal,
  textoSinFicha,
} from "@/lib/placas";
import { Recolector, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) =>
      compartida.cookies.has(nombre) ? { name: nombre, value: compartida.cookies.get(nombre)! } : undefined,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/placas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  notFound: () => {
    throw new Error("NO_ENCONTRADA");
  },
}));

/** Una estación simulada sin servidor, para sacar de ella una ficha y un estado de verdad. */
function simulada(): EstacionSimulada {
  return new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
}

/** Deja pasar el tiempo en la estación simulada, segundo a segundo. */
function avanzar(estacion: EstacionSimulada, segundos: number): void {
  for (let i = 0; i < segundos; i += 1) estacion.paso(1);
}

function vivoDe(estado: EstadoEstacion | null, ultimaRespuesta: number | null = 1_000_000): EstadoVivo {
  return {
    estacionId: 1,
    estado,
    consignas: null,
    ultimaRespuesta: estado ? ultimaRespuesta : null,
    consignasLeidas: null,
    ultimoIntento: ultimaRespuesta,
    error: null,
  };
}

const ESTACION: Estacion = {
  id: 1,
  mac: "24:6F:28:A1:B2:C3",
  nombre: "caja1",
  nombre_red: "caja1",
  nombre_propio: false,
  direccion: "192.168.1.50",
  origen: "manual",
  version_firmware: "0.19.0",
  version_api: 1,
  hardware: "esp32-devkit-38",
  capacidades: [CAPACIDADES.placa],
  auth: "ninguna",
  tiene_token: false,
  tiene_clave_ota: false,
  ota_auto: false,
  plazas: 1,
  creada_en: "2026-12-01 10:00:00",
  actualizada_en: "2026-12-01 10:00:00",
  vista_en: null,
};

describe("textos de la placa", () => {
  it("la señal WiFi se dice con palabras además del número", () => {
    expect(calidadSenal(-50)).toEqual({ texto: "muy buena", floja: false });
    expect(calidadSenal(-60)).toEqual({ texto: "muy buena", floja: false });
    expect(calidadSenal(-70)).toEqual({ texto: "buena", floja: false });
    expect(calidadSenal(-71)).toEqual({ texto: "floja", floja: true });
    expect(calidadSenal(-80)).toEqual({ texto: "floja", floja: true });
    expect(calidadSenal(-81)).toEqual({ texto: "muy floja", floja: true });
    expect(textoSenal(-58)).toBe("−58 dBm (muy buena)");
    expect(textoSenal(null)).toBeNull();
  });

  it("revisión del chip y tamaños", () => {
    expect(textoRevision(301)).toBe("v3.1");
    expect(textoRevision(100)).toBe("v1.0");
    expect(textoBytes(4 * 1024 * 1024)).toBe("4 MB");
    expect(textoBytes(186_368)).toBe("182 kB");
    expect(textoBytes(512)).toBe("512 B");
  });

  it("dice por qué no hay ficha", () => {
    expect(textoSinFicha(null, null, ESTACION)).toBeNull();
    expect(textoSinFicha("sin_capacidad", null, { version_firmware: "0.18.0" })).toContain("0.18.0");
    expect(textoSinFicha("sin_capacidad", null, { version_firmware: "0.18.0" })).toContain("0.19.0");
    expect(textoSinFicha("desconectada", null, ESTACION)).toContain("no responde");
    expect(textoSinFicha("error", "tiempo agotado", ESTACION)).toContain("(tiempo agotado)");
    expect(textoSinFicha("incompatible", null, ESTACION)).toContain("API");
  });
});

describe("filas de sensores", () => {
  it("con todo en orden: los dos del bus responden y los opcionales no están instalados", () => {
    const sim = simulada();
    const filas = filasSensores(sim.placa(), vivoDe(sim.estado()), true);
    expect(filas.map((f) => f.id)).toEqual(["sht45", "scd40", "deposito", "sustrato"]);
    expect(filas.map((f) => f.estado.texto)).toEqual(["responde", "responde", "no instalado", "no instalado"]);
    expect(filas.map((f) => f.conexion)).toEqual(["I²C 0x44", "I²C 0x62", "GPIO 32 (contacto)", "GPIO 4 (un hilo)"]);
    expect(filas[0].serie).toMatch(/^[0-9A-F]{8}$/);
    expect(filas[1].serie).toMatch(/^[0-9A-F]{12}$/);
    expect(filas[0].lectura).toMatch(/°C · .* %$/);
    expect(filas[1].lectura).toMatch(/ppm/);
    // La hora de la lectura: la de la respuesta menos la edad del dato.
    const edad = sim.estado().sensores.sht45.edad_s!;
    expect(filas[0].lecturaMs).toBe(1_000_000 - edad * 1000);
    expect(filas[2].lectura).toBeNull();
    expect(resumenSensores(filas)).toBe("2 de 2 sensores responden");
  });

  it("un sensor que no responde: sin respuesta, sin serie y con sus fallos", () => {
    const sim = simulada();
    sim.fallar("scd40", true);
    avanzar(sim, 60);
    const filas = filasSensores(sim.placa(), vivoDe(sim.estado()), true);
    const scd40 = filas.find((f) => f.id === "scd40")!;
    expect(scd40.estado).toEqual({ texto: "sin respuesta", tono: "peligro" });
    expect(scd40.responde).toBe(false);
    expect(scd40.detectado).toBe(false);
    expect(scd40.serie).toBeNull();
    expect(scd40.fallos).toBeGreaterThan(0);
    expect(filas.find((f) => f.id === "sht45")!.responde).toBe(true);
    expect(resumenSensores(filas)).toBe("1 de 2 sensores responden");
  });

  it("sin la ficha: lo que da el estado, sin dirección, serie ni fallos", () => {
    const sim = simulada();
    const filas = filasSensores(null, vivoDe(sim.estado()), true);
    expect(filas.map((f) => [f.id, f.instalado, f.conexion, f.serie, f.fallos])).toEqual([
      ["sht45", true, null, null, null],
      ["scd40", true, null, null, null],
      ["deposito", false, null, null, null],
      ["sustrato", false, null, null, null],
    ]);
    expect(filas[0].estado.texto).toBe("responde");
    expect(filas[0].lectura).not.toBeNull();
  });

  it("con la estación caída no se dice si responden: queda la última lectura, sin datos", () => {
    const sim = simulada();
    const ficha = sim.placa();
    const filas = filasSensores(ficha, vivoDe(sim.estado()), false, false);
    expect(filas[0].estado.texto).toBe("sin datos");
    expect(filas[0].responde).toBeNull();
    expect(filas[0].lectura).not.toBeNull();
    expect(resumenSensores(filas)).toBeNull();
    // Sin estado ninguno: de los opcionales no se sabe ni si están.
    const sinNada = filasSensores(null, vivoDe(null), false);
    expect(sinNada.map((f) => f.instalado)).toEqual([true, true, null, null]);
  });

  it("los opcionales instalados: el flotador dice si hay agua y no cuenta como «responde»", () => {
    const sim = simulada();
    const ficha: FichaPlaca = sim.placa();
    ficha.sensores.deposito = { ...ficha.sensores.deposito, instalado: true };
    ficha.sensores.sustrato = { ...ficha.sensores.sustrato, instalado: true, detectado: true, serie: "28FF641E0F2C3A91" };
    const estado = sim.estado();
    estado.sensores.deposito = { instalado: true, ok: false };
    estado.sensores.sustrato = { ok: true, temperatura_c: 22.5, edad_s: 4 };
    const filas = filasSensores(ficha, vivoDe(estado), true);
    expect(filas[2].estado).toEqual({ texto: "sin agua", tono: "aviso" });
    expect(filas[2].responde).toBeNull();
    expect(filas[2].lectura).toBe("sin agua");
    expect(filas[3].estado.texto).toBe("responde");
    expect(filas[3].lectura).toBe("22,5 °C");
    expect(resumenSensores(filas)).toBe("3 de 3 sensores responden");
  });

  it("las direcciones I²C que contestan y no son de ningún sensor", () => {
    const ficha = simulada().placa();
    expect(direccionesDesconocidas(ficha)).toEqual([]);
    ficha.i2c.escaneo.direcciones = ["0x3C", "0x44", "0x62", "0x76"];
    expect(direccionesDesconocidas(ficha)).toEqual(["0x3C", "0x76"]);
  });
});

describe("filas de salidas", () => {
  it("una por actuador, con el pin, la polaridad y el PWM de la ficha y lo que hace ahora", () => {
    const sim = simulada();
    const filas = filasSalidas(sim.placa(), vivoDe(sim.estado()));
    expect(filas.map((f) => [f.id, f.pin])).toEqual([
      ["atomizador_a", 25],
      ["atomizador_b", 26],
      ["ventilador", 27],
      ["calentador", 33],
    ]);
    for (const f of filas) {
      expect(f.activoBajo, f.id).toBe(false);
      expect(f.instalada, f.id).not.toBeNull();
      expect(f.encendida, f.id).not.toBeNull();
      expect(f.frase, f.id).toBeTruthy();
      expect(f.motivo, f.id).toBeTruthy();
    }
    expect(resumenSalidas(filas)).toMatch(/^\d de 4 salidas instaladas$/);
  });

  it("sin la ficha, el pin y la polaridad salen del estado y el PWM no se sabe", () => {
    const sim = simulada();
    const filas = filasSalidas(null, vivoDe(sim.estado()));
    expect(filas.map((f) => f.pin)).toEqual([25, 26, 27, 33]);
    expect(filas.every((f) => f.pwm === null && f.canal === null)).toBe(true);
    // Sin nada: los cuatro de siempre, sin datos.
    const vacias = filasSalidas(null, vivoDe(null));
    expect(vacias.map((f) => f.id)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(vacias.every((f) => f.pin === null && f.instalada === null && f.encendida === null)).toBe(true);
    expect(resumenSalidas(vacias)).toBeNull();
  });

  it("un actuador de más en el estado también tiene fila", () => {
    const estado = simulada().estado();
    estado.actuadores.ventilador_interior = { instalado: true, encendido: true, motivo: "renovacion", encendido_s: 3, bloqueo_restante_s: 0 };
    const filas = filasSalidas(null, vivoDe(estado));
    expect(filas.at(-1)).toMatchObject({ id: "ventilador_interior", nombre: "Ventilador interior", encendida: true, pin: null });
  });
});

describe("avisos de una placa", () => {
  const instantanea = (sim: EstacionSimulada, conexion: "conectada" | "desconectada" = "conectada") => ({
    vivo: vivoDe(sim.estado()),
    conexion,
    ahora: 1_000_000,
  });
  const leida = (ficha: FichaPlaca | null, motivo: "desconectada" | "sin_capacidad" | null = null) => ({
    ficha,
    leida: ficha ? 1_000_000 : null,
    motivo,
    error: null,
  });

  it("todo en orden: ninguno", () => {
    const sim = simulada();
    expect(componerPlaca(ESTACION, instantanea(sim), leida(sim.placa()), null).avisos).toEqual([]);
  });

  it("sensor sin respuesta, señal floja y firmware atrasado", () => {
    const sim = simulada();
    sim.fallar("sht45", true);
    sim.rssiBase_dbm = -78;
    avanzar(sim, 60);
    const datos = componerPlaca({ ...ESTACION, version_firmware: "0.18.0" }, instantanea(sim), leida(sim.placa()), {
      version: "0.19.0",
      archivo: "setops-firmware-0.19.0.bin",
      ruta: "/x/setops-firmware-0.19.0.bin",
      bytes: 1,
    });
    expect(datos.avisos.map((a) => a.clave)).toEqual(["sensor:sht45", "senal", "firmware"]);
    expect(datos.avisos[0]).toMatchObject({ grave: true });
    expect(datos.avisos[0].mensaje).toContain("SHT45");
    expect(datos.avisos[1].mensaje).toContain("−78 dBm");
    expect(datos.avisos[1].mensaje).toContain("floja");
    expect(datos.avisos[2].mensaje).toBe("Firmware atrasado: tiene el 0.18.0 y hay el 0.19.0");
  });

  it("el bus I²C averiado sale delante de los sensores", () => {
    const sim = simulada();
    sim.fallarBus("bus_sda_bajo");
    avanzar(sim, 60);
    const claves = componerPlaca(ESTACION, instantanea(sim), leida(sim.placa()), null).avisos.map((a) => a.clave);
    expect(claves).toEqual(["bus:bus_sda_bajo", "sensor:sht45", "sensor:scd40"]);
  });

  it("desconectada: solo ese aviso, sin señal ni sensores (serían de datos viejos)", () => {
    const sim = simulada();
    sim.fallar("sht45", true);
    sim.rssiBase_dbm = -90;
    avanzar(sim, 60);
    const datos = componerPlaca(ESTACION, instantanea(sim, "desconectada"), leida(sim.placa(), "desconectada"), null);
    expect(datos.avisos.map((a) => a.clave)).toEqual(["desconectada"]);
    expect(datos.enVivo).toBe(false);
    expect(datos.rssi_dbm).toBeNull();
  });
});

describe("la última composición vista", () => {
  it("completa las filas sin ficha ni estado y añade las salidas de más, sin estado", () => {
    const modelo = modeloDeFabrica({ calentador: "ssr" });
    modelo.salidas.push({ id: "luz", funcion: "luz", conmutador: "rele", activoBajo: true, pin: 14, pinPulso: null, instalada: false });
    const vacias = filasSalidas(null, vivoDe(null));
    const { salidas, sensores } = conComposicionVista(vacias, filasSensores(null, vivoDe(null), false), fotoDe(modelo));
    expect(salidas.map((s) => s.id)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador", "luz"]);
    expect(salidas.find((s) => s.id === "calentador")).toMatchObject({ pin: 33, conmutador: "ssr", instalada: true, encendida: null });
    expect(salidas.at(-1)).toMatchObject({ nombre: "Luz", funcion: "luz", pin: 14, activoBajo: true, instalada: false, motivo: null, pwm: null });
    expect(sensores.find((s) => s.id === "sustrato")?.conexion).toBe("GPIO 4 (un hilo)");
  });

  it("solo cuando la placa no contesta y no hay ni ficha ni estado", () => {
    const sim = simulada();
    const foto = fotoDe(modeloDeFabrica());
    const vista = { foto, ts: 900 };
    const sinNada = { ficha: null, leida: null, motivo: "desconectada" as const, error: null };
    const caida = componerPlaca(ESTACION, { vivo: vivoDe(null), conexion: "desconectada", ahora: 1_000_000 }, sinNada, null, vista);
    expect(caida.composicionVista).toBe(900_000);
    expect(caida.salidas.every((s) => s.pin !== null)).toBe(true);
    // Con estado o ficha, lo de siempre.
    const viva = componerPlaca(ESTACION, { vivo: vivoDe(sim.estado()), conexion: "conectada", ahora: 1_000_000 }, { ...sinNada, motivo: null }, null, vista);
    expect(viva.composicionVista).toBeNull();
    const conFicha = componerPlaca(ESTACION, { vivo: vivoDe(null), conexion: "desconectada", ahora: 1_000_000 }, { ...sinNada, ficha: sim.placa() }, null, vista);
    expect(conFicha.composicionVista).toBeNull();
    // Nunca vista: nada que enseñar.
    expect(componerPlaca(ESTACION, { vivo: vivoDe(null), conexion: "desconectada", ahora: 1_000_000 }, sinNada, null, null).composicionVista).toBeNull();
  });
});

describe("caché de la ficha", () => {
  it("una lectura por minuto; un error dura poco y conserva la última ficha buena", async () => {
    const ficha = simulada().placa();
    let reloj = 1_000;
    let lecturas = 0;
    let falla = false;
    const cache = new CachePlaca(
      async () => {
        lecturas += 1;
        if (falla) throw new ErrorEstacion("sin_respuesta", "no responde");
        return ficha;
      },
      () => reloj,
    );
    expect(await cache.obtener(ESTACION)).toEqual({ ficha, leida: 1_000, motivo: null, error: null });
    reloj += VIGENCIA_PLACA_MS - 1;
    await cache.obtener(ESTACION);
    expect(lecturas).toBe(1);
    reloj += 1;
    falla = true;
    const conError = await cache.obtener(ESTACION);
    expect(lecturas).toBe(2);
    expect(conError).toMatchObject({ ficha, leida: 1_000, motivo: "error", error: "no responde" });
    reloj += VIGENCIA_ERROR_PLACA_MS - 1;
    await cache.obtener(ESTACION);
    expect(lecturas).toBe(2);
    reloj += 1;
    falla = false;
    expect(await cache.obtener(ESTACION)).toMatchObject({ motivo: null, leida: reloj });
    expect(lecturas).toBe(3);
    // Otra dirección: se vuelve a leer. Y al olvidar, no queda ni la última buena.
    await cache.obtener({ ...ESTACION, direccion: "192.168.1.51" });
    expect(lecturas).toBe(4);
    cache.olvidar(ESTACION.id);
    expect(cache.ultima(ESTACION.id)).toEqual({ ficha: null, leida: null });
  });

  it("dos peticiones a la vez esperan a la misma lectura", async () => {
    let lecturas = 0;
    const ficha = simulada().placa();
    const cache = new CachePlaca(async () => {
      lecturas += 1;
      return ficha;
    });
    await Promise.all([cache.obtener(ESTACION), cache.obtener(ESTACION), cache.obtener(ESTACION)]);
    expect(lecturas).toBe(1);
  });

  it("no pregunta a una estación sin la capacidad, incompatible o desconectada", async () => {
    delete (globalThis as { __setopsCachePlaca?: unknown }).__setopsCachePlaca;
    // Ninguna de estas llega a abrir una conexión: la dirección no existe.
    expect(await placaDeLaEstacion({ ...ESTACION, capacidades: [] }, "conectada")).toEqual({
      ficha: null,
      leida: null,
      motivo: "sin_capacidad",
      error: null,
    });
    expect(await placaDeLaEstacion({ ...ESTACION, capacidades: null }, "conectada")).toMatchObject({ motivo: "sin_capacidad" });
    expect(await placaDeLaEstacion({ ...ESTACION, version_api: 99 }, "conectada")).toMatchObject({ motivo: "incompatible" });
    expect(await placaDeLaEstacion(ESTACION, "desconectada")).toEqual({ ficha: null, leida: null, motivo: "desconectada", error: null });
  });
});

describe("páginas contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];
  let reloj: number;
  let carpeta: string | null = null;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
    delete (globalThis as { __setopsCachePlaca?: unknown }).__setopsCachePlaca;
  };

  async function arrancar(opciones: Partial<OpcionesSimulador> = {}): Promise<void> {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, ...opciones });
    sim.estacion.conHistorial = false;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    peticiones = [];
    sim.servidor.on("request", (req) => peticiones.push(`${req.method} ${req.url}`));
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    compartida.cookies.clear();
    limpiarGlobales();
    reloj = Date.now();
    // Un recolector con reloj propio, para dar por desconectada a la estación sin esperar.
    (globalThis as { __setopsRecolector?: Recolector }).__setopsRecolector = new Recolector({ db, ahora: () => reloj });
  });
  afterEach(async () => {
    await sim?.parar().catch(() => {});
    db.close();
    compartida.db = null;
    limpiarGlobales();
    delete process.env.SETOPS_FIRMWARE_DIR;
    if (carpeta) rmSync(carpeta, { recursive: true, force: true });
    carpeta = null;
  });

  // La lista /placas ya no existe (redirige a /estaciones): las tarjetas de cada placa se
  // pintan directamente, como lo hacía ella.
  async function lista(): Promise<string> {
    const { TarjetaPlaca } = await import("@/app/placas/piezas");
    const { leerPlaca } = await import("@/lib/placas");
    const { listarEstaciones } = await import("@/lib/estaciones");
    const placas = await Promise.all(listarEstaciones().map((e) => leerPlaca(e)));
    return renderToStaticMarkup(
      createElement("ul", null, placas.map((p) => createElement(TarjetaPlaca, { key: p.estacion.id, datos: p, vista: "diario" }))),
    );
  }

  // La ficha de la placa es ahora la subsección «Placa y composición» de su estación, con el
  // chip y la red («Chip, red y diagnóstico») en «Diagnóstico» y la salud en «Registro»: con
  // `paginas`, las tres seguidas.
  async function ficha(
    parametros: Record<string, string> = {},
    id = String(estacion.id),
    paginas: readonly ("composicion" | "diagnostico" | "registro")[] = ["composicion", "diagnostico", "registro"],
  ): Promise<string> {
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    let html = "";
    for (const pagina of paginas) {
      const nodo = (await PanelEstacion({ params: Promise.resolve({ id }), searchParams: Promise.resolve(parametros), pagina })) as ReactNode;
      html += renderToStaticMarkup(createElement("div", null, nodo));
    }
    return html;
  }

  const dato = (html: string, nombre: string) => new RegExp(`data-dato="${nombre}"><dt>[^<]*</dt><dd>(.*?)</dd>`).exec(html)?.[1] ?? null;
  const fila = (html: string, atributo: "sensor" | "salida", id: string) =>
    new RegExp(`<tr data-${atributo}="${id}"[^>]*>(.*?)</tr>`).exec(html)?.[0] ?? "";
  // Sin el menú de la salida (`MenuSalida`): su `popover` va dentro de la celda del nombre.
  const celdas = (tr: string) =>
    [...tr.replace(/<div [^>]*popover="auto"[\s\S]*?<\/form><\/div>/g, "").matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((m) =>
      m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    );

  it("una tarjeta por estación con la placa, la señal con palabras, los sensores y las salidas", async () => {
    await arrancar();
    const otro = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    try {
      otro.estacion.conHistorial = false;
      guardarEstacion(otro.estacion.info(), `127.0.0.1:${otro.puerto}`, "manual", db);
      const html = await lista();
      expect([...html.matchAll(/<li [^>]*data-placa="([^"]+)"/g)].map((m) => m[1])).toEqual(["caja1", "caja2"]);
      expect(html).toContain(`href="/estaciones/${estacion.id}/composicion"`);
      expect(dato(html, "chip")).toBe("ESP32-D0WD-V3");
      expect(dato(html, "ip")).toBe("127.0.0.1");
      expect(dato(html, "firmware")).toBe(sim.estacion.info().version);
      expect(dato(html, "uptime")).toMatch(/^desde hace /);
      expect(dato(html, "senal")).toBe("−60 dBm (muy buena)");
      expect(dato(html, "sensores")).toBe("2 de 2 sensores responden");
      expect(dato(html, "salidas")).toMatch(/de 4 salidas instaladas$/);
      expect(html).toContain('data-conexion="conectada"');
      expect(html).not.toContain("data-avisos-placa");
      // La tarjeta es la del día a día: sin la MAC ni la red, que van en la ficha (la pestaña
      // «Placa» de cada estación).
      expect(dato(html, "mac")).toBeNull();
      expect(dato(html, "red")).toBeNull();
      expect(html).not.toContain("En profundidad hay además");
    } finally {
      await otro.parar();
    }
  });

  it("/placas (la lista) ya no existe: redirige a /estaciones", async () => {
    const { default: Placas } = await import("@/app/placas/page");
    let error: unknown;
    try {
      Placas();
    } catch (e) {
      error = e;
    }
    expect((error as { digest?: string }).digest).toMatch(/^NEXT_REDIRECT;[^;]*;\/estaciones;308;/);
  });

  it("la ficha se pide a la placa una vez aunque la página se refresque", async () => {
    await arrancar();
    await lista();
    await ficha();
    await ficha();
    await lista();
    expect(peticiones.filter((p) => p === "GET /api/placa")).toHaveLength(1);
  });

  it("«Placa y composición»: todo desplegado, con el esquema bajo la composición; el chip en Diagnóstico y la salud en Registro", async () => {
    await arrancar();
    const html = await ficha();
    const composicion = await ficha({}, String(estacion.id), ["composicion"]);
    expect([...composicion.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "salidas",
      "sensores",
      "piezas",
      "esquema",
      "cambios",
      "correccion",
      "consumo",
    ]);
    // Nada plegado.
    expect(composicion).not.toMatch(/<details [^>]*data-plegable=/);
    expect(await ficha({}, String(estacion.id), ["diagnostico"])).toContain('<section id="placa"');
    expect(await ficha({}, String(estacion.id), ["registro"])).toContain('<section id="salud"');
    // Es una subsección de su estación: sin migas, el título es el nombre de la estación y su
    // pestaña es la marcada.
    expect(html).not.toContain('aria-label="Migas de pan"');
    expect(html).toMatch(/<header [^>]*data-cabecera-seccion="true"[^>]*data-pagina="composicion"/);
    expect(html).toContain("<h1>caja1</h1>");
    expect(html).toMatch(new RegExp(`<a aria-current="page" href="/estaciones/${estacion.id}/composicion">Placa y composición</a>`));
    expect(html).not.toContain('data-pestana="placa"');
    expect(html).toContain(`href="/estaciones/${estacion.id}/configuracion"`);
    expect(html).toContain(`href="/estaciones/${estacion.id}/composicion/armado"`);
    // El bloque «Salud» (tests/salud.test.ts), en «Registro».
    expect(html).toContain('<section id="salud"');
    expect(html).toContain("data-salud-periodo");
    expect(html).not.toContain("data-sin-ficha");
    // Placa: lo de /api/placa y el diagnóstico de /api/estado.
    expect(dato(html, "chip")).toBe("ESP32-D0WD-V3 (revisión v3.1)");
    expect(dato(html, "mac")).toBe(estacion.mac);
    expect(dato(html, "ip")).toBe("127.0.0.1");
    expect(dato(html, "senal")).toBe("−60 dBm (muy buena)");
    expect(dato(html, "reinicio")).toBeTruthy();
    expect(dato(html, "memoria")).toMatch(/kB/);
    expect(dato(html, "lazo")).toBeTruthy();
    // Sensores: una fila por sensor.
    expect([...html.matchAll(/<tr data-sensor="([^"]+)"/g)].map((m) => m[1])).toEqual(["sht45", "scd40", "deposito", "sustrato"]);
    const sht45 = celdas(fila(html, "sensor", "sht45"));
    expect(sht45[0]).toContain("SHT45");
    expect(sht45.slice(1, 5)).toEqual(["responde", "sí", "sí", "I²C 0x44"]);
    expect(sht45[6]).toMatch(/°C · .* %/);
    expect(fila(html, "sensor", "sht45")).toContain("<time dateTime=");
    expect(celdas(fila(html, "sensor", "deposito")).slice(1, 5)).toEqual(["no instalado", "no", "—", "GPIO 32 (contacto)"]);
    // Salidas: una fila por actuador, con su pieza, su pin, su estado y su menú (modo manual y prueba).
    expect([...html.matchAll(/<tr data-salida="([^"]+)"/g)].map((m) => m[1])).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    const ventilador = celdas(fila(html, "salida", "ventilador"));
    // Sin pieza apuntada; con la columna «Conmutador» (capacidad `composicion`): sin declarar, de fábrica.
    expect([ventilador[0], ventilador[1], ventilador[2], ventilador[3], ventilador[6]]).toEqual(["Ventilador", "—", "GPIO 27", "sin declarar", "sí"]);
    // «Estado y motivo»: `EstadoActuador` en punto (forma y palabra) y, debajo, la frase de por qué.
    expect(ventilador[7]).toMatch(/^[●○‖◆] (encendido|apagado)\S*.{5,}/);
    expect(ventilador).toHaveLength(8);
    expect(fila(html, "salida", "ventilador")).toContain(`data-motivo="${sim.estacion.estado().actuadores.ventilador.motivo}"`);
    expect(fila(html, "salida", "ventilador")).toContain('data-menu-salida="ventilador"');
    expect(fila(html, "salida", "ventilador")).toContain('value="ventilador:encender"');
    // Va siempre con todo el detalle y sin el pie de lo que había en profundidad.
    expect(dato(html, "sdk")).toBeTruthy();
    expect(html).toContain("data-pines");
    expect(html).not.toContain("En profundidad hay además");
  });

  it("«Chip, red y diagnóstico» enseña las caídas de la WiFi, los fallos por tipo y el bus liberado", async () => {
    await arrancar({ escenario: "wifi-inestable" });
    // Arranca al empezar el primer rato sin red (15 s); después vuelve a contestar.
    for (let i = 0; i < 15; i += 1) sim.estacion.paso(1);
    const html = await ficha({}, String(estacion.id), ["diagnostico"]);
    expect(dato(html, "red-caidas")).toBe("1 desde el último arranque; duró 15 s · 16 s sin WiFi en total");
    expect(dato(html, "fallos-sensores")).toBe("ninguno desde el último arranque");
    expect(html).toContain("data-diagnostico-red-ayuda");
    // Sin fallos no hay pistas de qué revisar.
    expect(html).not.toContain("data-pista-fallo");
  });

  it("los fallos de un sensor traen la pista de qué revisar", async () => {
    await arrancar({ fallos: ["sht45"] });
    const html = await ficha({}, String(estacion.id), ["diagnostico"]);
    expect(dato(html, "fallos-sensores")).toMatch(/^SHT45: \d+ \(\d+ sin respuesta\)$/);
    expect(html).toMatch(/data-pista-fallo[^>]*>«Sin respuesta» suele ser un cable suelto/);
  });

  it("con un firmware anterior al 0.26.0, «Chip, red y diagnóstico» queda como estaba", async () => {
    await arrancar({ sinDiagnosticoRed: true });
    const html = await ficha({}, String(estacion.id), ["diagnostico"]);
    expect(dato(html, "chip")).toContain("ESP32-D0WD-V3");
    expect(html).not.toContain("Caídas de la WiFi");
    expect(html).not.toContain("data-diagnostico-red");
    expect(dato(html, "red-caidas")).toBeNull();
    expect(dato(html, "fallos-sensores")).toBeNull();
  });

  it("la ficha lleva el chip entero, los pines ocupados, la serie, los fallos, la polaridad y el PWM", async () => {
    await arrancar({ conmutadores: { ventilador: "mosfet" } });
    const html = await ficha();
    expect(dato(html, "chip")).toBe("ESP32-D0WD-V3 (revisión v3.1)");
    expect(dato(html, "procesador")).toBe("2 núcleos a 240 MHz");
    expect(dato(html, "flash")).toBe("4 MB");
    expect(dato(html, "sdk")).toBeTruthy();
    expect(dato(html, "mdns")).toBe("setops-caja1.local");
    expect(dato(html, "memoria")).toContain("mínima desde el arranque");
    const pines = /<table data-pines[^>]*>(.*?)<\/table>/.exec(html)?.[1] ?? "";
    const numeros = [...pines.matchAll(/<th scope="row">(\d+)<\/th>/g)].map((m) => Number(m[1]));
    expect(numeros).toEqual([...numeros].sort((a, b) => a - b));
    expect(numeros).toEqual(expect.arrayContaining([0, 2, 4, 21, 22, 25, 26, 27, 32, 33]));
    expect(pines).toContain("bus I²C (SDA)");
    expect(pines).toContain("botón BOOT");
    const scd40 = celdas(fila(html, "sensor", "scd40"));
    expect(scd40[5]).toMatch(/^[0-9A-F]{12}$/);
    expect(scd40[7]).toBe("0");
    const ventilador = celdas(fila(html, "salida", "ventilador"));
    expect(ventilador.slice(2, 6)).toEqual(["GPIO 27", "MOSFET", "alto", "sí (canal 0)"]);
    expect(celdas(fila(html, "salida", "calentador"))[5]).toBe("no");
    // Un firmware sin la capacidad `composicion` no tiene la columna.
    await sim.parar();
    await arrancar({ sinComposicion: true });
    const vieja = await ficha();
    expect(vieja).not.toContain("<th scope=\"col\">Conmutador</th>");
    expect(celdas(fila(vieja, "salida", "ventilador")).slice(2, 5)).toEqual(["GPIO 27", "alto", "sí (canal 0)"]);
    expect(html).toContain("data-i2c");
    expect(html).toContain("contestaron 0x44, 0x62");
    expect(html).not.toContain("En profundidad hay además");
  });

  it("un sensor que no responde: aviso en la lista y en la ficha, y su fila lo dice", async () => {
    await arrancar();
    sim.estacion.fallar("scd40", true);
    avanzar(sim.estacion, 120);
    const tarjeta = await lista();
    expect(tarjeta).toContain('data-aviso="sensor:scd40"');
    expect(dato(tarjeta, "sensores")).toBe("1 de 2 sensores responden");
    const html = await ficha();
    expect(html).toMatch(/<li [^>]*data-aviso="sensor:scd40" data-gravedad="grave"[^>]*>(?:<svg.*?<\/svg>)?<(?:div|span)[^>]*>SCD40 \(CO₂\): sin respuesta<\/div><\/li>/);
    const scd40 = celdas(fila(html, "sensor", "scd40"));
    expect(scd40.slice(1, 5)).toEqual(["sin respuesta", "sí", "no", "I²C 0x62"]);
    expect(scd40[5]).toBe("—");
    expect(Number(scd40[7])).toBeGreaterThan(0);
    expect(fila(html, "sensor", "scd40")).toContain('data-responde="false"');
    expect(fila(html, "sensor", "sht45")).toContain('data-responde="true"');
    expect(html).toContain("contestaron 0x44.");
  });

  it("una dirección I²C desconocida se lista bajo los sensores", async () => {
    await arrancar();
    const original = sim.estacion.placa.bind(sim.estacion);
    sim.estacion.placa = () => {
      const f = original();
      f.i2c.escaneo.direcciones = ["0x3C", ...f.i2c.escaneo.direcciones];
      return f;
    };
    const html = await ficha();
    expect(/data-i2c-desconocidas[^>]*>(.*?)<\/p>/.exec(html)?.[1]).toContain("<code>0x3C</code>");
    expect(/data-i2c-desconocidas[^>]*>(.*?)<\/p>/.exec(html)?.[1]).not.toContain("0x44");
  });

  it("señal floja y firmware atrasado salen como avisos", async () => {
    await arrancar();
    sim.estacion.rssiBase_dbm = -76;
    carpeta = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-placas-"));
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(path.join(carpeta, "setops-firmware-99.0.0.bin"), "x");
    process.env.SETOPS_FIRMWARE_DIR = carpeta;
    const html = await lista();
    expect(html).toContain('data-aviso="senal"');
    expect(dato(html, "senal")).toBe("−76 dBm (floja)");
    expect(html).toMatch(/data-aviso="firmware"[^>]*>(?:<svg.*?<\/svg>)?<(?:div|span)[^>]*>Firmware atrasado: tiene el [^<]* y hay el 99\.0\.0</);
    const detalle = await ficha();
    expect(detalle).toContain('data-aviso="firmware"');
    expect(detalle).toContain("Actualizar al 99.0.0");
  });

  it("firmware sin la capacidad `placa`: lo dice, no pide la ficha y enseña lo que da el estado", async () => {
    await arrancar({ sinPlaca: true });
    expect(estacion.capacidades).not.toContain(CAPACIDADES.placa);
    const html = await ficha();
    expect(peticiones).not.toContain("GET /api/placa");
    expect(html).toMatch(/data-sin-ficha="sin_capacidad"[^>]*>Su firmware \([^)]+\) no tiene la ficha de la placa/);
    expect(html).toContain("0.19.0");
    // Lo que la web ya sabe: identidad, diagnóstico, lecturas y, del estado, los pines.
    expect(dato(html, "chip")).toBe("—");
    expect(dato(html, "mac")).toBe(estacion.mac);
    expect(dato(html, "direccion")).toBe(estacion.direccion);
    expect(dato(html, "senal")).toBe("−60 dBm (muy buena)");
    expect(dato(html, "reinicio")).toBeTruthy();
    const sht45 = celdas(fila(html, "sensor", "sht45"));
    expect(sht45.slice(1, 5)).toEqual(["responde", "sí", "—", "—"]);
    expect(sht45[6]).toMatch(/°C/);
    expect(html).toContain("data-sin-bus");
    const ventilador = celdas(fila(html, "salida", "ventilador"));
    expect(ventilador.slice(2, 5)).toEqual(["GPIO 27", "alto", "—"]);
    expect(html).not.toContain("data-pines");
    // Y en la lista, la tarjeta lo dice en corto.
    const tarjeta = await lista();
    expect(tarjeta).toContain('data-sin-ficha="sin_capacidad"');
    expect(dato(tarjeta, "chip")).toBe(estacion.hardware);
    expect(dato(tarjeta, "sensores")).toBe("2 de 2 sensores responden");
    expect(peticiones).not.toContain("GET /api/placa");
  });

  it("desconectada: lo dice y enseña la última ficha y el último estado, con su hora", async () => {
    await arrancar();
    await ficha();
    await sim.parar();
    reloj += 60_000;
    const html = await ficha();
    expect(html).toContain('data-conexion="desconectada"');
    expect(html).toContain('data-aviso="desconectada"');
    expect(html).toMatch(/data-sin-ficha="desconectada"[^>]*>La estación no responde.*Se enseña la última ficha que leyó la web, del <time/);
    // La ficha guardada sigue ahí; lo vivo ya no se da por actual.
    expect(dato(html, "chip")).toBe("ESP32-D0WD-V3 (revisión v3.1)");
    expect(dato(html, "senal")).toBe("—");
    expect(dato(html, "uptime")).toMatch(/^llevaba /);
    expect(html).toContain("data-caducado");
    const sht45 = celdas(fila(html, "sensor", "sht45"));
    expect(sht45[1]).toBe("sin datos");
    expect(sht45[4]).toBe("I²C 0x44");
    expect(sht45[6]).toMatch(/°C/);
    expect(html).toContain("su última lectura guardada: la estación no está dando datos ahora");
    expect(html).toContain("Cada actuador y su último estado conocido");
    const tarjeta = await lista();
    expect(tarjeta).toContain('data-aviso="desconectada"');
    expect(dato(tarjeta, "sensores")).toBe("sin datos");
    expect(dato(tarjeta, "uptime")).toBe("—");
  });

  it("desconectada desde que arrancó la web: solo lo de su alta, y dice que no hay más", async () => {
    await arrancar();
    await sim.parar();
    const html = await ficha();
    reloj += 60_000;
    const despues = await ficha();
    for (const h of [html, despues]) {
      expect(dato(h, "mac")).toBe(estacion.mac);
      expect(dato(h, "firmware")).toContain(estacion.version_firmware!);
      expect(h).toContain("data-sin-estado");
      expect(celdas(fila(h, "sensor", "sht45")).slice(1, 3)).toEqual(["sin datos", "sí"]);
    }
    expect(despues).toMatch(/data-sin-ficha="desconectada"[^>]*>.*La web no guarda ninguna ficha anterior/);
    expect(despues).toContain("data-sin-pines");
    // Nunca vista: no hay composición que enseñar.
    expect(despues).not.toContain("data-composicion-vista");
  });

  it("desconectada tras reiniciar la web: la última composición vista, con las añadidas y su fecha", async () => {
    await arrancar();
    // Lo que la web vio antes de reiniciarse: las cuatro de siempre y un atomizador añadido.
    const modelo = modeloDeFabrica({ ventilador: "rele" });
    modelo.salidas.push({ id: "atomizador_c", funcion: "humedad", conmutador: "mosfet", activoBajo: false, pin: 13, pinPulso: null, instalada: true });
    const visto_s = Math.floor(reloj / 1000) - 3600;
    guardarFotoVista(estacion.id, fotoDe(modelo), visto_s, db);
    await sim.parar();
    await ficha();
    reloj += 60_000;
    const html = await ficha();
    expect(html).toContain('data-conexion="desconectada"');
    expect(html).toContain(`data-composicion-vista="${visto_s * 1000}"`);
    expect(html).toMatch(/La placa no responde: esto es lo último que la web vio, el <time/);
    expect(html).toContain("Cada actuador como lo vio la web por última vez, sin su estado.");
    expect([...html.matchAll(/<tr data-salida="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "atomizador_a",
      "atomizador_b",
      "ventilador",
      "calentador",
      "atomizador_c",
    ]);
    const nueva = celdas(fila(html, "salida", "atomizador_c"));
    expect(nueva[0]).toBe("Atomizador C");
    expect(nueva).toEqual(expect.arrayContaining(["Humedad (atomizador)", "GPIO 13", "MOSFET", "sí"]));
    expect(celdas(fila(html, "salida", "ventilador"))).toEqual(expect.arrayContaining(["GPIO 27", "relé"]));
    // Sin estado de ahora ni motivos.
    expect(fila(html, "salida", "atomizador_c")).not.toContain("data-motivo");
    expect(html).not.toContain("data-sin-pines");
    expect(celdas(fila(html, "sensor", "deposito"))).toContain("GPIO 32 (contacto)");
    expect(celdas(fila(html, "sensor", "sht45"))).toContain("I²C (GPIO 21 y 22)");
    // La tarjeta también cuenta las cinco.
    expect(dato(await lista(), "salidas")).toBe("5 de 5 salidas instaladas");

    // La placa vuelve: la tabla de siempre, con su estado en vivo.
    await arrancar();
    const { recolector } = await import("@/lib/recolector");
    await recolector().sondearDeNuevo(estacion);
    const vuelta = await ficha();
    expect(vuelta).toContain('data-conexion="conectada"');
    expect(vuelta).not.toContain("data-composicion-vista");
    expect(vuelta).toContain("Cada actuador y lo que hace ahora.");
    expect(fila(vuelta, "salida", "ventilador")).toContain("data-motivo");
  });

  it("/placas/<id> redirige a «Placa y composición» de su estación, y da 404 si no existe", async () => {
    await arrancar();
    const { default: Placa } = await import("@/app/placas/[id]/page");
    const digest = async (id: string) => {
      try {
        await Placa({ params: Promise.resolve({ id }) });
      } catch (e) {
        return (e as { digest?: string; message: string }).digest ?? (e as Error).message;
      }
      return null;
    };
    expect(await digest(String(estacion.id))).toMatch(new RegExp(`^NEXT_REDIRECT;[^;]*;/estaciones/${estacion.id}/composicion;307;`));
    expect(await digest("999")).toMatch(/NO_ENCONTRADA|NEXT_HTTP_ERROR_FALLBACK;404/);
    expect(await digest("abc")).toMatch(/NO_ENCONTRADA|NEXT_HTTP_ERROR_FALLBACK;404/);
    const { generateMetadata } = await import("@/app/estaciones/[id]/composicion/page");
    expect(
      await generateMetadata({ params: Promise.resolve({ id: String(estacion.id) }) }),
    ).toEqual({ title: "Placa y composición · caja1 · Estaciones" });
    expect(buscarEstacion(estacion.id, db)?.nombre).toBe("caja1");
  });

  it("la pestaña Mantenimiento de la estación enlaza a su «Placa y composición»", async () => {
    await arrancar();
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const pintar = async (pagina: "mantenimiento" | "ahora") =>
      renderToStaticMarkup(
        createElement(
          "div",
          null,
          (await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina })) as ReactNode,
        ),
      );
    expect(await pintar("mantenimiento")).toMatch(new RegExp(`data-enlace-placa[^>]*>[^<]*<a[^>]*href="/estaciones/${estacion.id}/composicion"`));
    expect(await pintar("ahora")).not.toContain("data-enlace-placa");
  });
});
