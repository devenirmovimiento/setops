// Polaridad de las salidas como ajuste de la instalación (docs/api.md:
// `salidas_activas_bajo` en /api/ajustes y la capacidad `polaridad`). Se guarda en la placa
// y no depende del binario; cambiarla pide siempre la contraseña de actualización y
// reinicia la estación. El simulador lo reproduce, el cliente lo valida y el panel lo
// ofrece, con el aviso del borne NO, solo si el firmware lo trae.

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import {
  cambiosDeAjustes,
  describirCambiosAjustes,
  mensajeErrorPolaridad,
  validarFormularioAjustes,
  valoresAjustesDesde,
} from "@/lib/ajustes-formulario";
import {
  AJUSTES_DE_FABRICA,
  RAFAGA_CAJA_DE_FABRICA,
  MOTIVO_POLARIDAD_INVALIDA,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conPolaridad,
  leerSalidasActivasBajo,
  mismasSalidas,
  sinCorreccionSht45,
  sinCorreccionSustrato,
  sinCorreccionClima2,
  sinLugarSonda,
  sinPolaridad,
  sinAutoajuste,
} from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, ErrorEstacion, comprobarAjustes } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type Ajustes } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");

const CLAVE = "clave-de-la-caja";

describe("validación de salidas_activas_bajo (copia de la del firmware)", () => {
  it("de fábrica ninguna salida es activa a nivel bajo", () => {
    expect(AJUSTES_DE_FABRICA.salidas_activas_bajo).toEqual([]);
  });

  it("es una lista de salidas sin repetir, que queda en el orden de la API", () => {
    expect(leerSalidasActivasBajo(["calentador", "ventilador"])).toEqual(["ventilador", "calentador"]);
    expect(leerSalidasActivasBajo([])).toEqual([]);
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { salidas_activas_bajo: ["calentador", "atomizador_a"] })).toEqual({
      ok: true,
      ajustes: { ...AJUSTES_DE_FABRICA, salidas_activas_bajo: ["atomizador_a", "calentador"] },
    });
    for (const mala of [true, "calentador", null, 3, { calentador: true }, ["horno"], ["calentador", "calentador"], [1], ["Calentador"]]) {
      expect(leerSalidasActivasBajo(mala)).toBeNull();
      expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { salidas_activas_bajo: mala })).toEqual({
        ok: false,
        detalles: [{ campo: "salidas_activas_bajo", motivo: MOTIVO_POLARIDAD_INVALIDA }],
      });
    }
  });

  it("dos listas son la misma polaridad en el orden que sea", () => {
    expect(mismasSalidas(["ventilador", "calentador"], ["calentador", "ventilador"])).toBe(true);
    expect(mismasSalidas([], [])).toBe(true);
    expect(mismasSalidas(["ventilador"], ["calentador"])).toBe(false);
    expect(mismasSalidas(["ventilador"], [])).toBe(false);
  });

  it("con un firmware que la fija al compilar es un campo desconocido y no sale en los de fábrica", () => {
    const viejo = sinPolaridad(AJUSTES_DE_FABRICA);
    expect(conPolaridad(AJUSTES_DE_FABRICA)).toBe(true);
    expect(conPolaridad(viejo)).toBe(false);
    expect(combinarYValidarAjustes(viejo, { salidas_activas_bajo: [] })).toEqual({
      ok: false,
      detalles: [{ campo: "salidas_activas_bajo", motivo: "campo desconocido" }],
    });
    expect(ajustesDeFabricaComo(viejo)).toEqual(viejo);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
  });

  it("el cliente la valida en la respuesta de la estación y la deja fuera si no viene", () => {
    expect(comprobarAjustes({ ...AJUSTES_DE_FABRICA, salidas_activas_bajo: ["calentador"] }).salidas_activas_bajo).toEqual([
      "calentador",
    ]);
    expect(comprobarAjustes(sinPolaridad(AJUSTES_DE_FABRICA))).not.toHaveProperty("salidas_activas_bajo");
    expect(() => comprobarAjustes({ ...AJUSTES_DE_FABRICA, salidas_activas_bajo: ["horno"] })).toThrow(ErrorEstacion);
    expect(() => comprobarAjustes({ ...AJUSTES_DE_FABRICA, salidas_activas_bajo: "calentador" })).toThrow(ErrorEstacion);
  });
});

describe("la polaridad y el formulario general de ajustes", () => {
  const conReles: Ajustes = { ...AJUSTES_DE_FABRICA, salidas_activas_bajo: ["ventilador", "calentador"] };

  it("el formulario general no la manda nunca: cambiar otro ajuste no la toca", () => {
    const r = validarFormularioAjustes(conReles, { ...valoresAjustesDesde(conReles), altitud_m: "620" });
    expect(r).toEqual({ ok: true, cambio: { altitud_m: 620 }, ajustes: { ...conReles, altitud_m: 620 } });
    expect(valoresAjustesDesde(conReles)).not.toHaveProperty("salidas_activas_bajo");
  });

  it("un cambio de polaridad se describe con el nombre de las salidas", () => {
    expect(describirCambiosAjustes(AJUSTES_DE_FABRICA, conReles)).toEqual([
      "Salidas activas a nivel bajo ninguna → ventilador y calentador",
    ]);
    expect(describirCambiosAjustes(conReles, AJUSTES_DE_FABRICA)).toEqual([
      "Salidas activas a nivel bajo ventilador y calentador → ninguna",
    ]);
    // La misma lista en otro orden no es un cambio.
    expect(cambiosDeAjustes(conReles, { ...conReles, salidas_activas_bajo: ["calentador", "ventilador"] }).nuevo).toEqual({});
  });

  it("cada error de la estación tiene su texto, y ninguno dice que se haya cambiado algo", () => {
    expect(mensajeErrorPolaridad("polaridad_protegida", "x")).toMatch(/no tiene contraseña de actualización/);
    expect(mensajeErrorPolaridad("no_autorizado", "la contraseña de actualización no es correcta")).toBe(
      "No se ha cambiado nada: la contraseña de actualización no es correcta.",
    );
    expect(mensajeErrorPolaridad("tiempo_agotado", "x")).toMatch(/no se sabe si ha guardado el cambio/);
    expect(mensajeErrorPolaridad("error_interno", "No se pudieron guardar")).toMatch(/sigue con la que tenía/);
  });
});

describe("sección «Ajustes de la instalación»: polaridad de las salidas", () => {
  const render = (ajustes: Ajustes, capacidades: string[] = [CAPACIDADES.ajustes, CAPACIDADES.polaridad]) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades, version_api: 1 },
        ajustes,
        errorAjustes: null,
      }),
    );
  const formulario = (html: string) => /<form[^>]*data-polaridad[\s\S]*?<\/form>/.exec(html)?.[0] ?? "";

  it("sale con una casilla por salida, lo guardado marcado y el aviso del borne NO", () => {
    const html = formulario(render({ ...AJUSTES_DE_FABRICA, salidas_activas_bajo: ["ventilador", "calentador"] }));
    expect(html).toContain("<legend>Polaridad de las salidas</legend>");
    expect(html).toMatch(/<input id="polaridad-ventilador"[^>]*name="bajo_ventilador"[^>]* checked=""/);
    expect(html).toMatch(/<input id="polaridad-calentador"[^>]*name="bajo_calentador"[^>]* checked=""/);
    expect(html).not.toMatch(/<input id="polaridad-atomizador_a"[^>]* checked=""/);
    expect(html).not.toMatch(/<input id="polaridad-atomizador_b"[^>]* checked=""/);
    expect(html).toContain("Calentador (GPIO 33) se activa a nivel bajo");
    expect(html).toContain("la carga va al borne <strong>NO</strong>");
    expect(html).toContain("nunca al NC");
    expect(html).toMatch(/encendida cuando el control la quiere\s+apagada/);
    // Con el ventilador en relé, la potencia no se regula.
    expect(html).toContain("gira siempre al 100 %");
  });

  it("sin cambios no pide la contraseña ni deja guardar", () => {
    const html = formulario(render(AJUSTES_DE_FABRICA));
    expect(html).not.toContain("polaridad-clave");
    expect(html).not.toContain("polaridad-confirmar");
    expect(html).toMatch(/<button (?=[^>]*type="submit")(?=[^>]*\sdisabled="")[^>]*>Guardar y reiniciar la estación<\/button>/);
    expect(html).not.toMatch(/<input id="polaridad-[a-z_]+"[^>]* checked=""/);
  });

  it("con un firmware que la fija al compilar no hay formulario: dice qué hace falta", () => {
    const html = render(sinPolaridad(AJUSTES_DE_FABRICA), [CAPACIDADES.ajustes]);
    expect(formulario(html)).toBe("");
    expect(html).toContain('data-sin-capacidad="polaridad"');
    expect(html).toContain("esp32dev-reles");
  });
});

describe("simulador: polaridad de las salidas", () => {
  it("arranca con la de fábrica que se le diga y la usa en los pines", () => {
    const e = new EstacionSimulada({ nombre: "caja1", salidasActivasBajo: ["calentador", "ventilador"] });
    expect(e.info().capacidades).toContain(CAPACIDADES.polaridad);
    expect(e.ajustes.salidas_activas_bajo).toEqual(["ventilador", "calentador"]);
    const { actuadores } = e.estado();
    // Apagado con un relé activo a nivel bajo es el pin a nivel alto.
    expect(actuadores.calentador.salida).toEqual({ pin: 33, activo_bajo: true, nivel: "alto" });
    expect(actuadores.atomizador_a.salida).toEqual({ pin: 25, activo_bajo: false, nivel: "bajo" });
  });

  it("lo guardado manda sobre lo de fábrica, como la NVS sobre las macros del binario", () => {
    const dir = mkdtempSync(join(tmpdir(), "setops-polaridad-"));
    try {
      const archivo = join(dir, "ajustes.json");
      // Como una placa flasheada con el entorno de relés…
      const reles = new EstacionSimulada({ nombre: "caja1", archivoAjustes: archivo, salidasActivasBajo: ["ventilador", "calentador"] });
      reles.aplicarAjustes(reles.ajustes);
      expect(JSON.parse(readFileSync(archivo, "utf8")).salidas_activas_bajo).toEqual(["ventilador", "calentador"]);
      // …que se actualiza con el binario normal: conserva su polaridad.
      const normal = new EstacionSimulada({ nombre: "caja1", archivoAjustes: archivo });
      expect(normal.ajustes.salidas_activas_bajo).toEqual(["ventilador", "calentador"]);
      expect(normal.estado().actuadores.calentador.salida).toMatchObject({ activo_bajo: true, nivel: "alto" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sinPolaridad imita un firmware que la fija al compilar: ni capacidad ni ajuste", () => {
    const e = new EstacionSimulada({ nombre: "caja1", sinPolaridad: true, salidasActivasBajo: ["calentador"] });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.polaridad);
    expect(e.info().capacidades).toContain(CAPACIDADES.ventilador_pwm);
    expect(e.ajustes).toEqual(sinLugarSonda(sinCorreccionSustrato(sinCorreccionSht45(sinPolaridad(sinAutoajuste(sinCorreccionClima2(AJUSTES_DE_FABRICA)))))));
    // Los pines siguen con la polaridad «del binario».
    expect(e.estado().actuadores.calentador.salida).toMatchObject({ activo_bajo: true });
  });
});

describe("cliente y acción contra el simulador: polaridad de las salidas", () => {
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

  const put = (cuerpo: unknown, autorizacion?: string) =>
    fetch(`http://127.0.0.1:${sim.puerto}/api/ajustes`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...(autorizacion ? { authorization: autorizacion } : {}) },
      body: JSON.stringify(cuerpo),
    });

  it("cambiarla pide la contraseña de actualización aunque las escrituras no pidan token", async () => {
    for (const mala of [undefined, "Bearer otra-clave-mas", CLAVE]) {
      const r = await put({ salidas_activas_bajo: ["calentador"] }, mala);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
    }
    expect(sim.estacion.ajustes.salidas_activas_bajo).toEqual([]);
    // El resto de ajustes sigue sin pedir nada, y repetir la polaridad que hay, tampoco.
    expect((await put({ altitud_m: 300, salidas_activas_bajo: [] })).status).toBe(200);
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    await expect(cliente.cambiarPolaridad(["calentador"], "no-es-la-clave")).rejects.toMatchObject({
      codigo: "no_autorizado",
      message: "la contraseña de actualización no es correcta",
    });
  });

  it("con la contraseña la guarda, se reinicia y arranca con ella en los pines", async () => {
    sim.estacion.paso(120);
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    const antes = (await cliente.estado()).diagnostico!.arranques!;
    const nuevos = await cliente.cambiarPolaridad(["calentador", "ventilador"], CLAVE);
    expect(nuevos).toEqual({ ...AJUSTES_DE_FABRICA, ...RAFAGA_CAJA_DE_FABRICA, salidas_activas_bajo: ["ventilador", "calentador"] });
    expect(await cliente.ajustes()).toEqual(nuevos);
    const estado = await cliente.estado();
    expect(estado.diagnostico!.arranques).toBe(antes + 1);
    expect(estado.diagnostico!.motivo_reinicio).toBe("reinicio_pedido");
    expect(estado.uptime_s).toBeLessThan(5);
    // Recién arrancada y con todo apagado: los dos relés, a nivel alto; los MOSFET, a nivel bajo.
    expect(estado.actuadores.calentador).toMatchObject({ encendido: false, salida: { activo_bajo: true, nivel: "alto" } });
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, salida: { activo_bajo: false, nivel: "bajo" } });
    expect(estado.actuadores.ventilador.salida).toMatchObject({ activo_bajo: true });
  });

  it("sin contraseña de actualización en la estación responde 403 y no cambia nada", async () => {
    sim.estacion.claveOta = null;
    const r = await put({ salidas_activas_bajo: ["calentador"] }, `Bearer ${CLAVE}`);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("polaridad_protegida");
    expect(sim.estacion.ajustes.salidas_activas_bajo).toEqual([]);
  });

  it("una lista que no vale da 422 antes de pedir la contraseña", async () => {
    const r = await put({ salidas_activas_bajo: ["horno"] });
    expect(r.status).toBe(422);
    const cuerpo = (await r.json()) as { error: { codigo: string; detalles: { campo: string }[] } };
    expect(cuerpo.error.codigo).toBe("ajuste_invalido");
    expect(cuerpo.error.detalles[0].campo).toBe("salidas_activas_bajo");
  });

  const formulario = (campos: Record<string, string>) => {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return datos;
  };

  it("la acción del panel la cambia con confirmación y contraseña, y lo anota sin la contraseña", async () => {
    const { cambiarPolaridad } = await acciones();
    const r = await cambiarPolaridad(
      null,
      formulario({ bajo_ventilador: "on", bajo_calentador: "on", confirmar: "on", clave: CLAVE }),
    );
    expect(r.ok).toBe(true);
    expect(r.ajustes?.salidas_activas_bajo).toEqual(["ventilador", "calentador"]);
    expect(r.mensaje).toContain("Salidas activas a nivel bajo ninguna → ventilador y calentador");
    expect(r.mensaje).toContain("se reinicia");
    expect(sim.estacion.ajustes.salidas_activas_bajo).toEqual(["ventilador", "calentador"]);
    const [e] = listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "ajustes");
    expect(e).toMatchObject({
      datos: { anterior: { salidas_activas_bajo: [] }, nuevo: { salidas_activas_bajo: ["ventilador", "calentador"] } },
    });
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const volcado = JSON.stringify(tablas.map((t) => db.prepare(`SELECT * FROM "${t.name}"`).all()));
    expect(volcado).not.toContain(CLAVE);
  });

  it("la acción no envía nada sin la casilla de confirmación o sin la contraseña", async () => {
    const { cambiarPolaridad } = await acciones();
    const sinConfirmar = await cambiarPolaridad(null, formulario({ bajo_calentador: "on", clave: CLAVE }));
    expect(sinConfirmar).toMatchObject({ ok: false });
    expect(sinConfirmar.mensaje).toMatch(/marca la casilla/);
    const sinClave = await cambiarPolaridad(null, formulario({ bajo_calentador: "on", confirmar: "on" }));
    expect(sinClave).toMatchObject({ ok: false });
    expect(sinClave.mensaje).toMatch(/contraseña de actualización/);
    const mala = await cambiarPolaridad(null, formulario({ bajo_calentador: "on", confirmar: "on", clave: "otra-clave-mas" }));
    expect(mala).toMatchObject({ ok: false });
    expect(mala.mensaje).toBe("No se ha cambiado nada: la contraseña de actualización no es correcta.");
    expect(sim.estacion.ajustes.salidas_activas_bajo).toEqual([]);
    expect(listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "ajustes")).toHaveLength(0);
  });

  it("la acción no hace nada si la polaridad ya es esa, ni pide la contraseña", async () => {
    const { cambiarPolaridad } = await acciones();
    const r = await cambiarPolaridad(null, formulario({}));
    expect(r).toMatchObject({ ok: true });
    expect(r.mensaje).toMatch(/ya tenía esa polaridad/);
  });

  it("la acción no lo intenta con un firmware que la fija al compilar", async () => {
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinPolaridad: true, claveOta: CLAVE });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    const { cambiarPolaridad } = await acciones();
    const r = await cambiarPolaridad(null, formulario({ bajo_calentador: "on", confirmar: "on", clave: CLAVE }));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/fija la polaridad de las salidas al compilar/);
  });
});
