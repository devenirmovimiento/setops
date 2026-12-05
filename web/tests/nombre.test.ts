// Cambiar el nombre de una estación (docs/api.md, «PUT /api/nombre»): la validación de la
// web con el mismo criterio que el firmware y su portal, el simulador como el firmware, el
// cliente, la acción del panel (token, base de datos, dirección .local, evento y aviso de
// nombre repetido) y la sección del panel con y sin la capacidad.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionNombre } from "@/app/componentes/seccion-nombre";
import { ClienteEstacion, comprobarCambioNombre } from "@/lib/api-estacion/cliente";
import {
  MOTIVO_NOMBRE_INVALIDO,
  avisoNombreRepetido,
  normalizarNombre,
  validarCuerpoNombre,
  validarNombre,
} from "@/lib/api-estacion/nombre";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  LONGITUD_NOMBRE_WEB,
  NombreWebInvalido,
  actualizarIdentidad,
  buscarEstacion,
  guardarEstacion,
  guardarToken,
  otrasConNombre,
  ponerNombreWeb,
  renombrarEstacion,
  type Estacion,
} from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");
const TOKEN = "clave-secreta-123";

// Los mismos casos que test_nombre_que_no_vale_da_422_con_el_criterio_del_portal del
// firmware (firmware/test/test_api/test_api.cpp): si cambian allí, cambian aquí.
const NOMBRES_QUE_NO_VALEN = [
  "",
  "   ",
  "-caja",
  "caja-",
  "caja_1",
  "caja 1",
  "caja.1",
  "caña",
  "abcdefghijklmnopqrstuvwxy", // 25
];

describe("validación con el criterio del firmware", () => {
  it("normaliza como el portal: espacios de los extremos fuera y solo A-Z a minúsculas", () => {
    expect(normalizarNombre("  Caja-Norte\t")).toBe("caja-norte");
    expect(normalizarNombre("\r\nCAJA1\n")).toBe("caja1");
    // Una Ñ no se convierte en ñ: sigue sin valer, como en el firmware.
    expect(normalizarNombre("CAÑA")).toBe("caÑa");
  });

  it("acepta de 1 a 24 caracteres [a-z0-9-] sin guion en los extremos", () => {
    for (const bueno of ["a", "caja1", "caja-norte", "1", "abcdefghijklmnopqrstuvwx", "  Caja2 "]) {
      expect(validarNombre(bueno).ok, bueno).toBe(true);
      expect(validarCuerpoNombre({ nombre: bueno }).ok, bueno).toBe(true);
    }
    expect(validarCuerpoNombre({ nombre: "  Caja2 " })).toEqual({ ok: true, nombre: "caja2" });
  });

  it("rechaza lo mismo que el firmware, con su motivo", () => {
    for (const malo of NOMBRES_QUE_NO_VALEN) {
      expect(validarNombre(malo).ok, malo).toBe(false);
      expect(validarCuerpoNombre({ nombre: malo }), malo).toEqual({
        ok: false,
        detalles: [{ campo: "nombre", motivo: MOTIVO_NOMBRE_INVALIDO }],
      });
    }
    for (const malo of [1, null, true, ["caja"]]) {
      expect(validarCuerpoNombre({ nombre: malo })).toEqual({
        ok: false,
        detalles: [{ campo: "nombre", motivo: "debe ser un texto" }],
      });
    }
    expect(validarCuerpoNombre({})).toEqual({ ok: false, detalles: [{ campo: "nombre", motivo: "falta" }] });
    expect(validarCuerpoNombre({ nombre: "caja2", otro: 1 })).toEqual({
      ok: false,
      detalles: [{ campo: "otro", motivo: "campo desconocido" }],
    });
    expect(validarCuerpoNombre(["caja2"]).ok).toBe(false);
  });

  it("el panel explica por qué no vale", () => {
    expect(validarNombre("")).toEqual({ ok: false, mensaje: "Escribe un nombre." });
    expect(validarNombre("x".repeat(25))).toMatchObject({ ok: false, mensaje: /Como mucho 24/ });
    expect(validarNombre("-caja")).toMatchObject({ ok: false, mensaje: /guion/ });
    expect(validarNombre("caja 1")).toMatchObject({ ok: false, mensaje: /espacios/ });
  });

  it("avisa de un nombre repetido solo si lo hay", () => {
    expect(avisoNombreRepetido("caja1", 0)).toBeUndefined();
    expect(avisoNombreRepetido("caja1", 1)).toMatch(/^Otra estación dada de alta también se llama «caja1»/);
    expect(avisoNombreRepetido("caja1", 2)).toMatch(/^Otras 2 estaciones/);
  });
});

describe("base de datos", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
  });
  afterEach(() => db.close());

  const info = (nombre: string, mac: string) => ({
    nombre,
    mac,
    version: "0.11.0",
    api: 1,
    hardware: "esp32-devkit-38",
    auth: "ninguna" as const,
    capacidades: [CAPACIDADES.nombre],
  });

  it("renombra y, si estaba dada de alta por su nombre .local, cambia también la dirección", () => {
    const porNombre = guardarEstacion(info("estacion1", "AA:BB:CC:00:00:01"), "setops-estacion1.local", "manual", db)
      .estacion;
    const conPuerto = guardarEstacion(info("estacion1", "AA:BB:CC:00:00:02"), "setops-estacion1.local:8081", "manual", db)
      .estacion;
    const porIp = guardarEstacion(info("estacion1", "AA:BB:CC:00:00:03"), "192.168.1.80", "manual", db).estacion;

    expect(renombrarEstacion(porNombre.id, "norte", db)).toMatchObject({ nombre: "norte", direccion: "setops-norte.local" });
    expect(renombrarEstacion(conPuerto.id, "sur", db)).toMatchObject({ nombre: "sur", direccion: "setops-sur.local:8081" });
    expect(renombrarEstacion(porIp.id, "este", db)).toMatchObject({ nombre: "este", direccion: "192.168.1.80" });
    expect(renombrarEstacion(9999, "oeste", db)).toBeNull();
  });

  it("lista las otras estaciones con el mismo nombre", () => {
    const a = guardarEstacion(info("estacion1", "AA:BB:CC:00:00:01"), "192.168.1.80", "manual", db).estacion;
    const b = guardarEstacion(info("estacion1", "AA:BB:CC:00:00:02"), "192.168.1.81", "manual", db).estacion;
    expect(otrasConNombre("estacion1", a.id, db).map((e) => e.id)).toEqual([b.id]);
    expect(otrasConNombre("otra", a.id, db)).toEqual([]);
  });
});

describe("simulador y cliente", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  let url: string;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: TOKEN });
    url = `http://127.0.0.1:${sim.puerto}/api/nombre`;
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(() => sim.parar());

  const put = (cuerpo: string, cabeceras: Record<string, string> = { "Content-Type": "application/json" }) =>
    fetch(url, { method: "PUT", headers: cabeceras, body: cuerpo });

  it("anuncia la capacidad, cambia el nombre, lo dice /api/info y avisa para el mDNS sin cambiar la MAC", async () => {
    const info = await cliente.info();
    expect(info.capacidades).toContain(CAPACIDADES.nombre);
    const renombres: string[] = [];
    sim.estacion.alRenombrar = (anterior, nuevo) => renombres.push(`${anterior}>${nuevo}`);

    expect(await cliente.cambiarNombre("  Norte ")).toEqual({ nombre: "norte", host: "setops-norte.local", reinicio: false });
    const despues = await cliente.info();
    expect(despues).toMatchObject({ nombre: "norte", mac: info.mac });
    expect((await cliente.estado()).nombre).toBe("norte");
    // El mismo nombre no es un error ni vuelve a anunciar nada.
    expect(await cliente.cambiarNombre("norte")).toEqual({ nombre: "norte", host: "setops-norte.local", reinicio: false });
    expect(renombres).toEqual(["caja1>norte"]);
  });

  it("rechaza con 422 nombre_invalido lo que el firmware rechaza, sin cambiar nada", async () => {
    for (const malo of NOMBRES_QUE_NO_VALEN) {
      const r = await put(JSON.stringify({ nombre: malo }));
      expect(r.status, malo).toBe(422);
      const cuerpo = (await r.json()) as { error: { codigo: string; detalles: unknown[] } };
      expect(cuerpo.error.codigo).toBe("nombre_invalido");
      expect(cuerpo.error.detalles).toEqual([{ campo: "nombre", motivo: MOTIVO_NOMBRE_INVALIDO }]);
    }
    expect((await put('{"nombre":1}')).status).toBe(422);
    expect((await put('{"nombre":"caja2","otro":1}')).status).toBe(422);
    expect((await put("{no es json")).status).toBe(400);
    expect((await put('{"nombre":"caja2"}', { "Content-Type": "text/plain" })).status).toBe(415);
    const get = await fetch(url);
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("PUT");
    expect(sim.estacion.nombre).toBe("caja1");
  });

  it("si no puede guardarlo responde 500 y sigue con el nombre que tenía", async () => {
    sim.estacion.falloAlGuardarNombre = true;
    await expect(cliente.cambiarNombre("caja2")).rejects.toMatchObject({ codigo: "error_interno", estadoHttp: 500 });
    expect(sim.estacion.nombre).toBe("caja1");
  });

  it("con token, renombrar da 401 sin él (antes de mirar el cuerpo) y funciona con él", async () => {
    sim.estacion.tokenEnEscrituras = true;
    for (const autorizacion of [undefined, "Bearer otra-clave-distinta"]) {
      const cabeceras = { "Content-Type": "application/json", ...(autorizacion ? { Authorization: autorizacion } : {}) };
      const r = await put('{"nombre":"caja2"}', cabeceras);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
      expect((await put('{"nombre":"-no-vale"}', cabeceras)).status).toBe(401);
    }
    await expect(cliente.cambiarNombre("caja2")).rejects.toMatchObject({ codigo: "no_autorizado", estadoHttp: 401 });
    expect(sim.estacion.nombre).toBe("caja1");
    const conToken = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { token: TOKEN });
    expect(await conToken.cambiarNombre("caja2")).toMatchObject({ nombre: "caja2" });
  });

  it("un firmware sin la capacidad no la anuncia y responde 404", async () => {
    sim.estacion.conNombre = false;
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.nombre);
    await expect(cliente.cambiarNombre("caja2")).rejects.toMatchObject({ codigo: "no_encontrado", estadoHttp: 404 });
  });

  it("no envía nada a una estación con una API que la web no entiende", async () => {
    const viejo = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(viejo.cambiarNombre("caja2")).rejects.toMatchObject({ codigo: "api_incompatible" });
    expect(sim.estacion.nombre).toBe("caja1");
  });

  it("una respuesta con otra forma no se acepta", () => {
    expect(() => comprobarCambioNombre({ nombre: "a", host: "setops-a.local" })).toThrow(/reinicio/);
    expect(() => comprobarCambioNombre({ nombre: 1, host: "h", reinicio: false })).toThrow(/nombre/);
  });
});

describe("acción del panel", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "estacion1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: TOKEN });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    peticiones = [];
    sim.servidor.on("request", (req) => {
      if (req.method !== "GET") peticiones.push(`${req.method} ${req.url}`);
    });
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
  });

  function formulario(nombre: string, id = estacion.id): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(id));
    datos.set("nombre", nombre);
    return datos;
  }

  const eventos = () => listarEventos(estacion.id, { porPagina: 100 }, db).eventos.filter((e) => e.tipo === "nombre");

  it("la renombra, apunta el nombre en la base al momento y anota el evento", async () => {
    const { cambiarNombre } = await acciones();
    const r = await cambiarNombre(null, formulario(" Norte "));
    expect(r).toMatchObject({ ok: true, nombre: "norte", aviso: undefined });
    expect(r.mensaje).toBe("La estación se llama ahora «norte» y se anuncia en la red como setops-norte.local.");
    expect(peticiones).toEqual(["PUT /api/nombre"]);
    expect(sim.estacion.nombre).toBe("norte");
    expect(buscarEstacion(estacion.id, db)?.nombre).toBe("norte");
    expect(eventos()).toMatchObject([{ gravedad: "info", datos: { anterior: "estacion1", nuevo: "norte" } }]);
    expect(eventos()[0].mensaje).toMatch(/«estacion1» pasa a llamarse «norte»/);
  });

  it("avisa si otra estación dada de alta ya se llama así, pero lo cambia", async () => {
    const { cambiarNombre } = await acciones();
    guardarEstacion({ ...sim.estacion.info(), nombre: "sur", mac: "AA:BB:CC:00:00:81" }, "192.168.1.81", "manual", db);
    const r = await cambiarNombre(null, formulario("sur"));
    expect(r).toMatchObject({ ok: true, nombre: "sur" });
    expect(r.aviso).toMatch(/Otra estación dada de alta también se llama «sur»/);
    expect(sim.estacion.nombre).toBe("sur");
  });

  it("no envía nada con un nombre que no vale, igual al que tiene, sin la capacidad o si ya no existe", async () => {
    const { cambiarNombre } = await acciones();
    for (const malo of NOMBRES_QUE_NO_VALEN) {
      const r = await cambiarNombre(null, formulario(malo));
      expect(r.ok, malo).toBe(false);
      expect(r.mensaje).toMatch(/^No se ha cambiado nada/);
    }
    expect(await cambiarNombre(null, formulario("ESTACION1"))).toMatchObject({ ok: true, nombre: "estacion1" });

    const sinCapacidad = guardarEstacion(
      { ...sim.estacion.info(), mac: "AA:BB:CC:00:00:01", capacidades: [CAPACIDADES.consignas] },
      "10.0.0.50",
      "manual",
      db,
    ).estacion;
    const r = await cambiarNombre(null, formulario("caja2", sinCapacidad.id));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/portal de la placa \(botón BOOT 3 s\)/);
    expect(await cambiarNombre(null, formulario("caja2", 9999))).toMatchObject({
      ok: false,
      mensaje: "Esa estación ya no está dada de alta.",
    });
    expect(peticiones).toEqual([]);
    expect(eventos()).toEqual([]);
  });

  it("con token: sin él guardado no cambia nada y con él funciona", async () => {
    const { cambiarNombre } = await acciones();
    sim.estacion.tokenEnEscrituras = true;
    const sin = await cambiarNombre(null, formulario("caja2"));
    expect(sin).toMatchObject({ ok: false });
    expect(sin.mensaje).toMatch(/token.*Sigue llamándose «estacion1»/);
    expect(sim.estacion.nombre).toBe("estacion1");
    expect(buscarEstacion(estacion.id, db)?.nombre).toBe("estacion1");
    guardarToken(estacion.id, TOKEN, db);
    expect(await cambiarNombre(null, formulario("caja2"))).toMatchObject({ ok: true, nombre: "caja2" });
    expect(sim.estacion.nombre).toBe("caja2");
  });

  it("si la estación rechaza el cambio o no responde, la base no cambia", async () => {
    const { cambiarNombre } = await acciones();
    sim.estacion.falloAlGuardarNombre = true;
    const fallo = await cambiarNombre(null, formulario("caja2"));
    expect(fallo).toMatchObject({ ok: false });
    expect(fallo.mensaje).toMatch(/No se pudo guardar el nombre/);
    await sim.parar();
    expect(await cambiarNombre(null, formulario("caja3"))).toMatchObject({ ok: false });
    expect(buscarEstacion(estacion.id, db)?.nombre).toBe("estacion1");
    expect(eventos()).toEqual([]);
  });
});

describe("sección del panel", () => {
  const base = { id: 1, nombre: "estacion1", nombre_red: "estacion1", nombre_propio: false, version_api: 1 };
  const html = (capacidades: string[] | null, conexion: "conectada" | "desconectada" = "conectada") =>
    renderToStaticMarkup(createElement(SeccionNombre, { estacion: { ...base, capacidades }, otrosNombres: [], conexion }));

  it("con la capacidad, el formulario con su id y el nombre actual", () => {
    const h = html([CAPACIDADES.nombre]);
    expect(h).toContain('id="nombre"');
    expect(h).toContain('id="nombre-estacion"');
    expect(h).toContain('value="estacion1"');
    expect(h).toContain("setops-estacion1.local");
  });

  it("sin la capacidad explica cómo cambiarlo en el portal de la placa", () => {
    const h = html([CAPACIDADES.consignas]);
    expect(h).toContain('data-sin-capacidad="nombre"');
    expect(h).toContain("BOOT");
    expect(h).toContain("setops-estacion1");
    expect(h).not.toContain('id="nombre-estacion"');
  });

  it("desconectada no ofrece el campo de la red, y sin capacidades leídas tampoco; el de la web, siempre", () => {
    expect(html([CAPACIDADES.nombre], "desconectada")).not.toContain('id="nombre-estacion"');
    const sinLeer = html(null);
    expect(sinLeer).not.toContain('id="nombre-estacion"');
    expect(sinLeer).not.toContain("data-sin-capacidad");
    for (const h of [sinLeer, html([CAPACIDADES.nombre], "desconectada"), html([])]) {
      expect(h).toContain('data-formulario="nombre-web"');
      expect(h).toContain("setops-estacion1.local");
    }
  });

  it("el nombre de la web es libre y no cambia el de la red; la placa no lo pisa al decir el suyo", () => {
    const db = abrirBaseDeDatos(":memory:");
    const info = {
      nombre: "caja7",
      mac: "AA:BB:CC:00:00:07",
      version: "0.11.0",
      api: 1,
      hardware: "esp32-devkit-38",
      auth: "ninguna" as const,
      capacidades: [CAPACIDADES.nombre],
    };
    const e = guardarEstacion(info, "10.0.0.7", "manual", db).estacion;
    expect(e).toMatchObject({ nombre: "caja7", nombre_red: "caja7", nombre_propio: false });

    const puesto = ponerNombreWeb(e.id, "  Caja 7 ·  Gírgola (Ñandú) ", db)!;
    expect(puesto).toMatchObject({ nombre: "Caja 7 · Gírgola (Ñandú)", nombre_red: "caja7", nombre_propio: true });
    // La placa vuelve a decir su nombre, o se renombra en la red: el de la web se queda.
    expect(guardarEstacion(info, "10.0.0.7", "mdns", db).estacion.nombre).toBe("Caja 7 · Gírgola (Ñandú)");
    expect(actualizarIdentidad(e.id, { ...info, nombre: "caja8" }, db)).toMatchObject({ nombre: "Caja 7 · Gírgola (Ñandú)", nombre_red: "caja8" });
    expect(renombrarEstacion(e.id, "caja9", db)).toMatchObject({ nombre: "Caja 7 · Gírgola (Ñandú)", nombre_red: "caja9" });
    // El aviso de nombre repetido mira el de la red.
    expect(otrasConNombre("caja9", 0, db).map((o) => o.id)).toContain(e.id);
    expect(otrasConNombre("Caja 7 · Gírgola (Ñandú)", 0, db)).toEqual([]);
    // En el panel, cada formulario con su nombre.
    const h = renderToStaticMarkup(
      createElement(SeccionNombre, { estacion: buscarEstacion(e.id, db)!, otrosNombres: [], conexion: "conectada" }),
    );
    expect(h).toContain('value="Caja 7 · Gírgola (Ñandú)"');
    expect(h).toContain("setops-caja9.local");

    // Vacío vuelve al de la placa, que desde entonces lo sigue otra vez.
    expect(ponerNombreWeb(e.id, "   ", db)).toMatchObject({ nombre: "caja9", nombre_propio: false });
    expect(renombrarEstacion(e.id, "caja10", db)).toMatchObject({ nombre: "caja10", nombre_red: "caja10" });
    // Ni demasiado largo ni con saltos de línea; y una estación que no existe, null.
    expect(() => ponerNombreWeb(e.id, "x".repeat(LONGITUD_NOMBRE_WEB + 1), db)).toThrow(NombreWebInvalido);
    expect(ponerNombreWeb(e.id, "Dos\nlíneas\ty tabulador", db)!.nombre).toBe("Dos líneas y tabulador");
    expect(ponerNombreWeb(e.id, "ñ".repeat(LONGITUD_NOMBRE_WEB), db)!.nombre).toHaveLength(LONGITUD_NOMBRE_WEB);
    expect(ponerNombreWeb(9999, "Nada", db)).toBeNull();
    db.close();
  });
});
