// Preparar una caja para entregarla (`/estaciones/<id>/entregar`, src/lib/entrega.ts): la
// lógica de cada comprobación, las dos pasadas del firmware publicado contra el simulador
// (la segunda se reconoce por la partición), las acciones que arreglan lo que falta y la página
// con su ficha de entrega.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { ComposicionEstacion, EstadoEstacion, InfoEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  claveRevisada,
  comprobarEntrega,
  faseFirmware,
  lineasAjustes,
  lineasComposicion,
  lineasConsignas,
  marcarClaveRevisada,
  salidasEnManual,
  ultimaPasadaFirmware,
  ultimaPublicada,
  type DatosEntrega,
} from "@/lib/entrega";
import { buscarEstacion, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { actualizarAlDisponible, firmwareDisponible, reinstalarDisponible } from "@/lib/firmware-disponible";
import { actualizarFirmware, type OpcionesActualizacion } from "@/lib/ota";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (compartida.cookies.has(k) ? { name: k, value: compartida.cookies.get(k)! } : undefined),
    set: (k: string, v: string) => void compartida.cookies.set(k, v),
    delete: (k: string) => void compartida.cookies.delete(k),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// `redirect` corta la acción, como en Next: aquí lanza con la dirección para mirarla.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const CLAVE = "clave-de-prueba-9f3a";
const RAPIDO: OpcionesActualizacion = { esperaCuerpoMs: 100, intervaloVueltaMs: 25, esperaVueltaMs: 5_000, recolector: null };

/** Imagen de ESP32 de juguete con su versión (como en tests/ota.test.ts). */
function imagen(version: string, tamano = 4096): Uint8Array {
  const b = new Uint8Array(tamano);
  b[0] = 0xe9;
  b[1] = 1;
  new DataView(b.buffer).setUint32(32, 0xabcd5432, true);
  b.set(new TextEncoder().encode(version), 48);
  for (let i = 128; i < tamano; i++) b[i] = (i * 31) & 0xff;
  return b;
}

function info(extra: Partial<InfoEstacion> = {}): InfoEstacion {
  return {
    nombre: "caja1",
    mac: "AA:BB:CC:DD:EE:01",
    version: "0.30.0",
    api: 1,
    hardware: "esp32",
    auth: "ninguna",
    capacidades: ["ota", "manual", "fuera_de_servicio"],
    ota: { habilitado: true, particion: "app1", confirmado: true },
    ...extra,
  };
}

function estado(extra: Partial<EstadoEstacion> = {}): EstadoEstacion {
  return {
    nombre: "caja1",
    version: "0.30.0",
    uptime_s: 100,
    wifi_rssi_dbm: -50,
    sensores: {} as EstadoEstacion["sensores"],
    control: { temperatura_c: 22, humedad_pct: 90, co2_ppm: 800 },
    actuadores: {} as EstadoEstacion["actuadores"],
    fallos: [],
    fuera_de_servicio: false,
    manual: { atomizador_a: "auto", atomizador_b: "auto", ventilador: "auto", calentador: "auto" },
    ...extra,
  };
}

const TODO_BIEN: DatosEntrega = {
  info: info(),
  estado: estado(),
  publicada: "0.30.0",
  enLaWeb: "0.30.0",
  ultimaPasada: { resultado: "reinstalada", version: "0.30.0", particion: "app1", ts: 1 },
  claveRevisada: true,
};

describe("la última versión publicada", () => {
  it("es la mayor entre la de GitHub y la de la carpeta de firmwares", () => {
    expect(ultimaPublicada(null, null)).toBeNull();
    expect(ultimaPublicada("0.30.0", null)).toBe("0.30.0");
    expect(ultimaPublicada(null, "0.29.0")).toBe("0.29.0");
    expect(ultimaPublicada("0.30.0", "0.29.0")).toBe("0.30.0");
    expect(ultimaPublicada("0.30.0", "0.31.0")).toBe("0.31.0");
  });
});

describe("el firmware en las dos particiones", () => {
  it("sin respuesta de la placa o sin versión publicada no se sabe", () => {
    expect(faseFirmware({ ...TODO_BIEN, info: null })).toEqual({ fase: "sin_respuesta" });
    expect(faseFirmware({ ...TODO_BIEN, publicada: null })).toEqual({ fase: "sin_publicada", instalada: "0.30.0" });
    expect(comprobarEntrega({ ...TODO_BIEN, publicada: null }).pasos[0].estado).toBe("no_se_sabe");
  });

  it("anterior a la publicada: primera pasada, con el botón solo si la web tiene ese binario y la placa admite OTA", () => {
    const vieja = { ...TODO_BIEN, info: info({ version: "0.28.0" }) };
    expect(faseFirmware(vieja)).toEqual({ fase: "actualizar", instalada: "0.28.0", publicada: "0.30.0", enLaWeb: true, sinOta: null });
    expect(faseFirmware({ ...vieja, enLaWeb: "0.29.0" })).toMatchObject({ fase: "actualizar", enLaWeb: false });
    expect(faseFirmware({ ...vieja, enLaWeb: null })).toMatchObject({ fase: "actualizar", enLaWeb: false });
    const sinClave = { ...vieja, info: info({ version: "0.28.0", ota: { habilitado: false, particion: "app0", confirmado: true } }) };
    expect(faseFirmware(sinClave)).toMatchObject({ fase: "actualizar", sinOta: expect.stringMatching(/no tiene contraseña/) });
    expect(comprobarEntrega(vieja).pasos[0]).toMatchObject({ estado: "falta", detalle: expect.stringMatching(/0\.28\.0.*0\.30\.0/) });
  });

  it("más nueva que la publicada (compilada a mano) o con una versión rara: falta grabar la publicada", () => {
    expect(faseFirmware({ ...TODO_BIEN, info: info({ version: "0.31.0" }) })).toMatchObject({ fase: "mas_nueva" });
    expect(faseFirmware({ ...TODO_BIEN, info: info({ version: "pruebas" }) })).toMatchObject({ fase: "mas_nueva" });
  });

  it("recién actualizada y aún a prueba: hay que esperar a que se confirme", () => {
    const aPrueba = { ...TODO_BIEN, ultimaPasada: null, info: info({ ota: { habilitado: true, particion: "app1", confirmado: false } }) };
    expect(faseFirmware(aPrueba)).toEqual({ fase: "probando", publicada: "0.30.0" });
    expect(comprobarEntrega(aPrueba).pasos[0].estado).toBe("esperando");
  });

  it("con la publicada confirmada, falta la segunda pasada hasta que la web la reinstala", () => {
    for (const ultimaPasada of [
      null,
      // Una actualización normal no basta: la otra partición tiene el firmware de antes.
      { resultado: "actualizada" as const, version: "0.30.0", particion: "app1", ts: 1 },
      // Una reinstalación de otra versión, tampoco.
      { resultado: "reinstalada" as const, version: "0.29.0", particion: "app1", ts: 1 },
      // Ni una que dejó la placa en la otra partición (después la grabaron por otro camino).
      { resultado: "reinstalada" as const, version: "0.30.0", particion: "app0", ts: 1 },
    ]) {
      expect(faseFirmware({ ...TODO_BIEN, ultimaPasada }), JSON.stringify(ultimaPasada)).toMatchObject({ fase: "segunda", enLaWeb: true });
    }
    expect(faseFirmware(TODO_BIEN)).toEqual({ fase: "hecho", publicada: "0.30.0" });
  });
});

describe("las comprobaciones de la entrega", () => {
  it("todo hecho: la caja está lista", () => {
    const c = comprobarEntrega(TODO_BIEN);
    expect(c.pasos.map((p) => [p.id, p.estado])).toEqual([
      ["firmware", "hecho"],
      ["servicio", "hecho"],
      ["automatico", "hecho"],
      ["sensores", "hecho"],
      ["clave", "hecho"],
    ]);
    expect(c.lista).toBe(true);
    expect(c.conClave).toBe(true);
  });

  it("fuera de servicio, salidas en manual, sensores con fallos y la contraseña sin marcar: falta cada una", () => {
    const c = comprobarEntrega({
      ...TODO_BIEN,
      estado: estado({
        fuera_de_servicio: true,
        manual: { atomizador_a: "auto", atomizador_b: "apagado", ventilador: "encendido", calentador: "auto" },
        fallos: [{ sensor: "sht45", codigo: "sin_respuesta", mensaje: "El SHT45 no responde", desde_s: 10 }],
      }),
      claveRevisada: false,
    });
    expect(c.pasos.filter((p) => p.estado === "falta").map((p) => p.id)).toEqual(["servicio", "automatico", "sensores", "clave"]);
    expect(c.enManual).toEqual(["atomizador_b", "ventilador"]);
    expect(c.pasos.find((p) => p.id === "automatico")?.detalle).toMatch(/atomizador b \(apagado\) y ventilador \(encendido\)/i);
    expect(c.pasos.find((p) => p.id === "sensores")?.detalle).toBe("SHT45: El SHT45 no responde.");
    expect(c.pasos.find((p) => p.id === "clave")?.detalle).toMatch(/tiene contraseña.*márcalo/);
    expect(c.lista).toBe(false);
  });

  it("los sensores que mira: SHT45 y SCD40, y el flotador y la sonda si la placa los tiene", () => {
    const conTodo = estado({
      sensores: {
        deposito: { instalado: true, ok: true },
        sustrato: { ok: true, temperatura_c: 20, edad_s: 1 },
      } as unknown as EstadoEstacion["sensores"],
    });
    expect(comprobarEntrega({ ...TODO_BIEN, estado: conTodo }).pasos[3].detalle).toBe(
      "SHT45, SCD40, flotador del depósito y sonda del sustrato, sin fallos.",
    );
    expect(comprobarEntrega(TODO_BIEN).pasos[3].detalle).toBe("SHT45 y SCD40, sin fallos.");
  });

  it("sin el estado de la placa no se sabe; sin la capacidad del modo manual, ninguna en manual", () => {
    const c = comprobarEntrega({ ...TODO_BIEN, estado: null });
    expect(c.pasos.slice(1, 4).map((p) => p.estado)).toEqual(["no_se_sabe", "no_se_sabe", "no_se_sabe"]);
    expect(salidasEnManual(estado({ manual: undefined }))).toEqual([]);
  });

  it("la contraseña de actualización dice si la caja la tiene, y no se da por hecha sin marcarla", () => {
    const sin = comprobarEntrega({ ...TODO_BIEN, claveRevisada: false, info: info({ ota: { habilitado: false, particion: "app1", confirmado: true } }) });
    expect(sin.conClave).toBe(false);
    expect(sin.pasos[4]).toMatchObject({ estado: "falta", detalle: expect.stringMatching(/^La caja no tiene contraseña/) });
  });
});

describe("la ficha de entrega", () => {
  it("la composición: función, conmutador, pin y polaridad de cada salida, y los pines de los sensores", () => {
    const salida = (pin: number, extra: object = {}) => ({ conmutador: "mosfet", activo_bajo: false, admite_pwm: true, pwm: false, pin, instalada: true, ...extra });
    const c = {
      salidas: {
        atomizador_a: salida(25, { pin_pulso: 26 }),
        atomizador_b: salida(27),
        ventilador: salida(33, { conmutador: "rele", activo_bajo: true }),
        calentador: salida(32, { instalada: false }),
        luz: salida(13, { funcion: "luz" }),
      },
      sensores: { deposito: { pin: 34 }, sustrato: { pin: 4 } },
      i2c: { sda: 21, scl: 22 },
    } as unknown as ComposicionEstacion;
    const lineas = lineasComposicion(c);
    expect(lineas.map((l) => l.termino)).toEqual([
      "Atomizador A",
      "Atomizador B",
      "Ventilador",
      "Calentador",
      expect.any(String),
      "Flotador del depósito",
      "Sonda del sustrato",
      "Bus I²C",
    ]);
    expect(lineas[0].valor).toBe("Humedad (atomizador) · MOSFET · GPIO 25 · pulso en GPIO 26");
    expect(lineas[2].valor).toBe("Renovación de aire (ventilador) · relé · GPIO 33 · activa a nivel bajo");
    expect(lineas[3].valor).toMatch(/no instalada$/);
    expect(lineas[4].valor).toBe("Luz · MOSFET · GPIO 13");
    expect(lineas[7].valor).toBe("SDA en GPIO 21 · SCL en GPIO 22");
    // Sin el flotador ni la sonda en los ajustes, sus pines no salen.
    const sinSensores = lineasComposicion(c, { deposito_sensor: false, sonda_sustrato: false }).map((l) => l.termino);
    expect(sinSensores).not.toContain("Flotador del depósito");
    expect(sinSensores).not.toContain("Sonda del sustrato");
    expect(sinSensores).toContain("Bus I²C");
  });

  it("los ajustes y las consignas, con su unidad", () => {
    const ajustes = lineasAjustes({ calentador_instalado: true, altitud_m: 620, co2_autocalibracion: false, correccion_humedad_pct: -1.5 });
    expect(ajustes).toEqual([
      { termino: "Calentador", valor: "instalado" },
      { termino: "Altitud", valor: "620 m" },
      { termino: "Autocalibración del CO₂", valor: "desactivada" },
      { termino: "Corrección de la humedad del SHT45", valor: expect.stringMatching(/1,5 %$/) },
    ]);
    const consignas = lineasConsignas(CONSIGNAS_DE_FABRICA);
    expect(consignas[0]).toEqual({ termino: "HR objetivo", valor: `${String(CONSIGNAS_DE_FABRICA.humedad.objetivo_pct).replace(".", ",")} %` });
    expect(consignas.map((l) => l.termino)).toContain("Pausa de seguridad");
  });
});

// --- Contra el simulador -------------------------------------------------------------------

let sim: SimuladorEnMarcha | null = null;
let db: DatabaseSync;
let estacion: Estacion;
let carpeta: string;

async function arrancar(opciones: { version?: string; publicada?: string; fallos?: ("sht45" | "scd40")[] } = {}) {
  const s = await arrancarSimulador({
    nombre: "caja1",
    host: "127.0.0.1",
    reloj: false,
    claveOta: CLAVE,
    reinicioOtaMs: 20,
    arranqueOtaMs: 60,
    fallos: opciones.fallos,
  });
  sim = s;
  s.estacion.version = opciones.version ?? "0.9.0";
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  estacion = guardarEstacion(s.estacion.info(), `127.0.0.1:${s.puerto}`, "manual", db).estacion;
  carpeta = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-entrega-"));
  const publicada = opciones.publicada ?? "0.10.0";
  writeFileSync(path.join(carpeta, `setops-firmware-${publicada}.bin`), imagen(publicada));
  process.env.SETOPS_FIRMWARE_DIR = carpeta;
}

afterEach(async () => {
  delete process.env.SETOPS_FIRMWARE_DIR;
  if (!sim) return;
  if (sim.estacion) await sim.parar().catch(() => {});
  sim = null;
  db.close();
  rmSync(carpeta, { recursive: true, force: true });
});

/** Lo que vería la página ahora: la placa en vivo y lo que sabe la web. */
async function comprobarAhora() {
  const cliente = new ClienteEstacion(`127.0.0.1:${sim!.puerto}`);
  const disponible = firmwareDisponible(carpeta);
  return comprobarEntrega({
    info: await cliente.info(),
    estado: await cliente.estado(),
    publicada: ultimaPublicada(null, disponible?.version),
    enLaWeb: disponible?.version ?? null,
    ultimaPasada: ultimaPasadaFirmware(estacion.id, db),
    claveRevisada: claveRevisada(estacion.id, db),
  });
}

const alDia = () => buscarEstacion(estacion.id, db)!;

describe("las dos pasadas del firmware publicado, contra el simulador", () => {
  beforeEach(() => arrancar());

  it("actualiza, espera a que se confirme, reinstala en la otra partición y da el firmware por hecho", async () => {
    expect((await comprobarAhora()).firmware).toMatchObject({ fase: "actualizar", instalada: "0.9.0", publicada: "0.10.0", enLaWeb: true });
    // La segunda pasada no se ofrece hasta tener la publicada.
    expect(await reinstalarDisponible(alDia(), CLAVE, { ...RAPIDO, db }, firmwareDisponible(carpeta))).toMatchObject({ ok: false, enviado: false });

    const primera = await actualizarAlDisponible(alDia(), CLAVE, { ...RAPIDO, db }, firmwareDisponible(carpeta));
    expect(primera).toMatchObject({ ok: true, versionNueva: "0.10.0" });
    expect(sim!.estacion.particion).toBe("app1");
    // A prueba el primer minuto: esperando, y la placa no admite otra subida.
    expect((await comprobarAhora()).firmware).toEqual({ fase: "probando", publicada: "0.10.0" });
    expect(await reinstalarDisponible(alDia(), CLAVE, { ...RAPIDO, db }, firmwareDisponible(carpeta))).toMatchObject({ ok: false });

    sim!.estacion.paso(60);
    expect((await comprobarAhora()).firmware).toMatchObject({ fase: "segunda", publicada: "0.10.0", enLaWeb: true });

    const segunda = await reinstalarDisponible(alDia(), CLAVE, { ...RAPIDO, db }, firmwareDisponible(carpeta));
    expect(segunda).toMatchObject({ ok: true, versionAnterior: "0.10.0", versionNueva: "0.10.0" });
    expect(segunda.mensaje).toMatch(/otra partición \(app0\)/);
    expect(sim!.estacion.particion).toBe("app0");
    const [evento] = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_web");
    expect(evento).toMatchObject({ gravedad: "info", datos: expect.objectContaining({ resultado: "reinstalada", particion: "app0" }) });
    expect(ultimaPasadaFirmware(estacion.id, db)).toMatchObject({ resultado: "reinstalada", version: "0.10.0", particion: "app0" });

    sim!.estacion.paso(60);
    expect((await comprobarAhora()).firmware).toEqual({ fase: "hecho", publicada: "0.10.0" });
  });

  it("mandar la misma versión sin pedir la reinstalación sigue siendo un aviso, y no cuenta como segunda pasada", async () => {
    await actualizarAlDisponible(alDia(), CLAVE, { ...RAPIDO, db }, firmwareDisponible(carpeta));
    sim!.estacion.paso(60);
    const r = await actualizarFirmware(alDia(), { nombre: "setops-firmware-0.10.0.bin", bytes: imagen("0.10.0") }, CLAVE, { ...RAPIDO, db });
    expect(r).toMatchObject({ ok: false, enviado: true });
    sim!.estacion.paso(60);
    expect((await comprobarAhora()).firmware).toMatchObject({ fase: "segunda" });
  });

  it("sin contraseña ni guardada ni escrita no manda nada", async () => {
    await actualizarAlDisponible(alDia(), CLAVE, { ...RAPIDO, db }, firmwareDisponible(carpeta));
    sim!.estacion.paso(60);
    expect(await reinstalarDisponible(alDia(), null, { ...RAPIDO, db }, firmwareDisponible(carpeta))).toMatchObject({
      ok: false,
      enviado: false,
      mensaje: expect.stringMatching(/Falta la contraseña/),
    });
  });
});

describe("servicio, modo manual, sensores y contraseña, contra el simulador", () => {
  it("lo ve en la placa en vivo", async () => {
    await arrancar({ fallos: ["sht45"] });
    sim!.estacion.cambiarServicio(true);
    sim!.estacion.cambiarManual({ ventilador: "apagado" });
    sim!.estacion.paso(10);
    const c = await comprobarAhora();
    expect(c.fuera).toBe(true);
    expect(c.enManual).toEqual(["ventilador"]);
    expect(c.fallos.map((f) => f.sensor)).toContain("sht45");
    expect(c.pasos.map((p) => p.estado)).toEqual(["falta", "falta", "falta", "falta", "falta"]);
    expect(c.conClave).toBe(true);
  });

  it("la marca de la contraseña queda como evento de la estación y se puede quitar", async () => {
    await arrancar();
    expect(claveRevisada(estacion.id, db)).toBe(false);
    marcarClaveRevisada(estacion.id, true, db);
    expect(claveRevisada(estacion.id, db)).toBe(true);
    marcarClaveRevisada(estacion.id, false, db);
    expect(claveRevisada(estacion.id, db)).toBe(false);
    expect(listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "entrega_clave")).toHaveLength(2);
  });
});

describe("las acciones de la página", () => {
  const acciones = () => import("@/app/estaciones/[id]/entregar/acciones");
  const formulario = (campos: Record<string, string>) => {
    const f = new FormData();
    f.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) f.set(k, v);
    return f;
  };
  /** Corre la acción y devuelve a dónde redirige. */
  async function correr(accion: (f: FormData) => Promise<void>, f: FormData): Promise<string> {
    const e = await accion(f).then(
      () => null,
      (error: Error) => error,
    );
    expect(e?.message).toMatch(/^redirect:/);
    return e!.message.slice("redirect:".length);
  }
  const aviso = () => JSON.parse(compartida.cookies.get("setops_aviso") ?? "{}") as { t?: string; e?: number };

  beforeEach(() => {
    delete process.env.SETOPS_CLAVE;
    return arrancar();
  });

  it("reactiva la caja, devuelve las salidas a auto con la contraseña y marca la contraseña, y vuelve a su paso", async () => {
    const { reactivarServicio, volverAAutomatico, marcarClave } = await acciones();
    sim!.estacion.cambiarServicio(true);
    expect(await correr(reactivarServicio, formulario({}))).toBe(`/estaciones/${estacion.id}/entregar#paso-servicio`);
    expect(sim!.estacion.fueraDeServicio).toBe(false);
    expect(aviso().t).toMatch(/vuelve a estar en servicio/);

    sim!.estacion.cambiarManual({ ventilador: "encendido", atomizador_a: "apagado" });
    // Sin contraseña (la web no la tiene guardada) no se cambia nada.
    expect(await correr(volverAAutomatico, formulario({}))).toBe(`/estaciones/${estacion.id}/entregar#paso-automatico`);
    expect(aviso()).toMatchObject({ e: 1 });
    expect(sim!.estacion.manual.ventilador).toBe("encendido");
    await correr(volverAAutomatico, formulario({ clave: CLAVE }));
    expect(sim!.estacion.manual).toEqual({ atomizador_a: "auto", atomizador_b: "auto", ventilador: "auto", calentador: "auto" });
    expect(aviso().t).toMatch(/automático/);

    expect(await correr(marcarClave, formulario({ revisada: "si" }))).toBe(`/estaciones/${estacion.id}/entregar#paso-clave`);
    expect(claveRevisada(estacion.id, db)).toBe(true);
  });

  it("la primera pasada del firmware desde la página", async () => {
    const { pasadaFirmware } = await acciones();
    expect(await correr(pasadaFirmware, formulario({ orden: "actualizar", clave: CLAVE }))).toBe(`/estaciones/${estacion.id}/entregar#paso-firmware`);
    expect(sim!.estacion.version).toBe("0.10.0");
    expect(aviso().t).toMatch(/0\.10\.0/);
    // Una orden que no es ninguna de las dos no manda nada.
    await correr(pasadaFirmware, formulario({ orden: "otra" }));
    expect(aviso()).toMatchObject({ e: 1 });
  }, 20_000);
});

describe("la página", () => {
  async function pagina() {
    const { default: EntregarEstacion } = await import("@/app/estaciones/[id]/entregar/page");
    const html = renderToStaticMarkup(await EntregarEstacion({ params: Promise.resolve({ id: String(estacion.id) }) }));
    return { html, texto: html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ") };
  }
  const pasoDe = (html: string, id: string) => new RegExp(`<li id="paso-${id}"[^>]*data-estado="([^"]+)"`).exec(html)?.[1];

  beforeEach(() => {
    delete process.env.SETOPS_CLAVE;
  });

  it("comprueba en vivo cada paso y ofrece lo que arregla lo que falta", async () => {
    await arrancar();
    sim!.estacion.cambiarServicio(true);
    sim!.estacion.cambiarManual({ ventilador: "encendido" });
    const { html, texto } = await pagina();
    expect(pasoDe(html, "firmware")).toBe("falta");
    expect(pasoDe(html, "servicio")).toBe("falta");
    expect(pasoDe(html, "automatico")).toBe("falta");
    expect(pasoDe(html, "sensores")).toBe("hecho");
    expect(pasoDe(html, "clave")).toBe("falta");
    // Los formularios que lo arreglan, sin JavaScript: acciones de servidor con sus campos.
    expect(html).toContain('data-accion-firmware="actualizar"');
    expect(html).toContain('data-accion="reactivar"');
    expect(html).toContain('data-accion="auto"');
    expect(html).toContain('data-accion="clave"');
    // Sin contraseña guardada, la pide (y no la enseña: la web no la conoce).
    expect(html).toMatch(/<input[^>]*type="password"[^>]*name="clave"/);
    expect(texto).toContain("dos particiones");
    expect(texto).toContain("setops-caja1");
    expect(texto).toContain("192.168.4.1");
  });

  it("lleva la ficha de entrega para imprimir y termina con el CSV y «Quitar», con el aviso del mDNS", async () => {
    await arrancar();
    const { html, texto } = await pagina();
    const ficha = /<article[^>]*data-ficha-entrega[^>]*>([\s\S]*?)<\/article>/.exec(html);
    const enFicha = (ficha?.[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(enFicha).toContain("setops-caja1.local");
    expect(enFicha).toContain(estacion.mac);
    expect(enFicha).toContain("0.9.0");
    expect(enFicha).toContain("Atomizador A");
    expect(enFicha).toContain("Altitud");
    expect(enFicha).toContain("HR objetivo");
    expect(ficha?.[1]).toContain("https://github.com/devenirmovimiento/setops/blob/main/docs/traspaso.md");
    expect(html).toContain(`href="/estaciones/${estacion.id}/exportar.csv"`);
    expect(html).toContain(`href="/estaciones/${estacion.id}/quitar"`);
    expect(texto).toMatch(/Home Assistant la vuelve a encontrar por mDNS/);
    // El CSV va antes que «Quitar».
    expect(html.indexOf("exportar.csv")).toBeLessThan(html.indexOf(`/estaciones/${estacion.id}/quitar`));
  });

  it("con todo hecho lo dice, y sin respuesta de la placa no da nada por hecho salvo lo marcado a mano", async () => {
    await arrancar({ version: "0.10.0" });
    marcarClaveRevisada(estacion.id, true, db);
    db.prepare("INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje, datos) VALUES (?, 1, 'firmware_web', 'info', 'x', ?)").run(
      estacion.id,
      JSON.stringify({ resultado: "reinstalada", nuevo: "0.10.0", particion: "app0" }),
    );
    let { html } = await pagina();
    expect(html).toContain("data-todo-hecho");
    expect(html).toContain('data-lista="si"');

    await sim!.parar();
    ({ html } = await pagina());
    expect(html).toContain("data-sin-respuesta");
    expect(pasoDe(html, "servicio")).toBe("no_se_sabe");
    expect(pasoDe(html, "clave")).toBe("hecho");
  }, 20_000);
});
