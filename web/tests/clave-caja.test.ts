// La contraseña de la caja desde la web (src/lib/clave-caja.ts, «Contraseña de la caja» en
// «Configuración»): cambiarla y quitarla contra el simulador sin que lo que guarda la web se
// quede atrás, los errores de la caja en su campo, lo que se dice sin la capacidad o sin
// contraseña, y que la contraseña no sale en el HTML, en los eventos ni en los registros.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGLAS_CLAVE, leerRespuestaClave, validarCambioClave } from "@/lib/api-estacion/clave";
import { CLAVE_OTA_VALIDA } from "@/lib/api-estacion/ota";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import {
  CacheClave,
  TIPO_EVENTO_CLAVE_CAJA,
  VIGENCIA_CLAVE_MS,
  VIGENCIA_ERROR_CLAVE_MS,
  cambiarClaveDeLaCaja,
  estadoClaveDelPanel,
  quitarClaveDeLaCaja,
  situacionClave,
} from "@/lib/clave-caja";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  buscarEstacion,
  claveOtaDe,
  clienteDe,
  guardarClaveOta,
  guardarEstacion,
  guardarToken,
  ponerOtaAuto,
  tokenDe,
  type Estacion,
} from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { resumenSeccion } from "@/lib/resumen-secciones";
import { INTENTOS_CLAVE_MAXIMOS, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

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
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const CLAVE = "clave-de-la-caja-7c1";
const NUEVA = "otra-clave-9876-x";
const MALA = "no-es-esta-clave";

let sim: SimuladorEnMarcha | null = null;
let db: DatabaseSync;
let estacion: Estacion;
let cache: CacheClave;

async function arrancar(opciones: Partial<Parameters<typeof arrancarSimulador>[0]> = {}) {
  const s = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, conRafagasCaja: true, claveOta: CLAVE, ...opciones });
  sim = s;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  cache = new CacheClave();
  delete (globalThis as { __setopsCacheClave?: unknown }).__setopsCacheClave;
  delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  delete process.env.SETOPS_CLAVE;
  estacion = guardarEstacion(s.estacion.info(), `127.0.0.1:${s.puerto}`, "manual", db).estacion;
}

afterEach(async () => {
  vi.restoreAllMocks();
  if (!sim) return;
  await sim.parar().catch(() => {});
  sim = null;
  db.close();
});

const alDia = () => buscarEstacion(estacion.id, db)!;
const cambiar = (v: Partial<{ actual: string; nueva: string; repetir: string; recordar: boolean }> = {}) =>
  cambiarClaveDeLaCaja(alDia(), { actual: "", nueva: NUEVA, repetir: v.nueva ?? NUEVA, ...v }, { db, cache });

describe("las reglas, antes de preguntar a la caja", () => {
  it("son las del firmware: de 8 a 64 caracteres ASCII sin espacios", () => {
    expect(validarCambioClave({ actual: "", nueva: NUEVA, repetir: NUEVA })).toEqual({});
    expect(validarCambioClave({ actual: "", nueva: "", repetir: "" }).nueva).toMatch(/Escribe/);
    for (const mala of ["corta", "con espacio dentro", "contraseña-con-ñ", "x".repeat(65)]) {
      expect(validarCambioClave({ actual: "", nueva: mala, repetir: mala }).nueva, mala).toContain(REGLAS_CLAVE);
      expect(CLAVE_OTA_VALIDA.test(mala), mala).toBe(false);
    }
    expect(validarCambioClave({ actual: "", nueva: NUEVA, repetir: `${NUEVA}x` })).toEqual({ repetir: "No coincide con la contraseña nueva." });
    // Una actual que no puede serlo no gasta un intento de los cinco.
    expect(validarCambioClave({ actual: "corta", nueva: NUEVA, repetir: NUEVA }).actual).toBeTruthy();
  });

  it("la respuesta de la caja se comprueba", () => {
    expect(leerRespuestaClave({ clave: true, auth: "token", ota: { habilitado: true } })).toEqual({ clave: true, auth: "token", ota: { habilitado: true } });
    for (const mala of [null, "x", {}, { clave: true, auth: "ninguna" }, { clave: "si", auth: "ninguna", ota: { habilitado: true } }]) {
      expect(leerRespuestaClave(mala)).toBeNull();
    }
  });
});

describe("cambiar la contraseña, contra el simulador", () => {
  it("con la guardada en la web: la caja pasa a la nueva y la web la guarda, con «Actualizar sola» como estaba", async () => {
    await arrancar();
    guardarClaveOta(estacion.id, CLAVE, db);
    ponerOtaAuto(estacion.id, true, db);
    const r = await cambiar();
    expect(r).toMatchObject({ ok: true, errores: {} });
    expect(r.mensaje).toMatch(/ha guardado la nueva/);
    expect(sim!.estacion.claveOta).toBe(NUEVA);
    expect(claveOtaDe(estacion.id, db)).toBe(NUEVA);
    expect(alDia()).toMatchObject({ tiene_clave_ota: true, ota_auto: true });
    // La prueba de salidas y el modo manual siguen funcionando con lo que guarda la web.
    const cliente = clienteDe(alDia(), {}, db);
    expect(await cliente.cambiarManual({ ventilador: "apagado" }, claveOtaDe(estacion.id, db)!)).toMatchObject({ ventilador: "apagado" });
    await expect(cliente.cambiarManual({ ventilador: "auto" }, CLAVE)).rejects.toMatchObject({ codigo: "no_autorizado" });
    await cliente.probarSalida({ actuador: "ventilador", duracion_s: 1, repeticiones: 1 }, claveOtaDe(estacion.id, db)!).catch((e: ErrorEstacion) => {
      // Con una salida en manual la prueba responde 409: lo que importa es que la contraseña ha valido.
      expect(e.codigo).not.toBe("no_autorizado");
    });
    // Queda apuntado, sin la contraseña.
    const eventos = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === TIPO_EVENTO_CLAVE_CAJA);
    expect(eventos).toHaveLength(1);
    expect(JSON.stringify(eventos)).not.toContain(NUEVA);
    expect(JSON.stringify(eventos)).not.toContain(CLAVE);
  });

  it("con el token activado: el token guardado pasa también a la nueva y los cambios siguen entrando", async () => {
    await arrancar({ tokenEnEscrituras: true });
    guardarClaveOta(estacion.id, CLAVE, db);
    guardarToken(estacion.id, CLAVE, db);
    expect((await cambiar()).ok).toBe(true);
    expect(tokenDe(estacion.id, db)).toBe(NUEVA);
    expect(alDia().auth).toBe("token");
    await expect(clienteDe(alDia(), {}, db).cambiarServicio(true)).resolves.toMatchObject({ fuera_de_servicio: true });
  });

  it("solo con el token guardado, la actual sale de él", async () => {
    await arrancar({ tokenEnEscrituras: true });
    guardarToken(estacion.id, CLAVE, db);
    expect((await cambiar()).ok).toBe(true);
    expect(tokenDe(estacion.id, db)).toBe(NUEVA);
    // No tenía contraseña de actualización guardada y no se pidió recordarla.
    expect(claveOtaDe(estacion.id, db)).toBeNull();
  });

  it("sin ninguna guardada: hay que escribir la actual, y la nueva solo se guarda con «recordar»", async () => {
    await arrancar();
    const sin = await cambiar();
    expect(sin).toMatchObject({ ok: false });
    expect(sin.errores.actual).toMatch(/Escribe la contraseña actual/);
    expect(sim!.estacion.claveOta).toBe(CLAVE);

    const r = await cambiar({ actual: CLAVE });
    expect(r.ok).toBe(true);
    expect(r.mensaje).toMatch(/no la guarda/);
    expect(claveOtaDe(estacion.id, db)).toBeNull();

    const otra = "una-tercera-clave-1";
    expect((await cambiar({ actual: NUEVA, nueva: otra, repetir: otra, recordar: true })).ok).toBe(true);
    expect(claveOtaDe(estacion.id, db)).toBe(otra);
  });

  it("los errores van a su campo: actual mala, guardada caducada, nueva repetida mal y demasiados intentos", async () => {
    await arrancar();
    const mala = await cambiar({ actual: MALA });
    expect(mala).toMatchObject({ ok: false, codigo: "no_autorizado" });
    expect(mala.errores).toEqual({ actual: "No es la contraseña actual de la caja." });

    guardarClaveOta(estacion.id, MALA, db);
    const caducada = await cambiar();
    expect(caducada.errores.actual).toMatch(/guardada ya no es la de la caja/);
    // No se ha tocado nada: ni la caja ni lo guardado.
    expect(sim!.estacion.claveOta).toBe(CLAVE);
    expect(claveOtaDe(estacion.id, db)).toBe(MALA);

    const distinta = await cambiar({ actual: CLAVE, repetir: "no-es-la-misma-1" });
    expect(distinta.errores).toEqual({ repetir: "No coincide con la contraseña nueva." });
    const igual = await cambiar({ actual: CLAVE, nueva: CLAVE, repetir: CLAVE });
    expect(igual.errores.nueva).toMatch(/misma/);

    // Van dos fallos; al quinto la caja frena, también a quien trae la buena.
    for (let i = 2; i < INTENTOS_CLAVE_MAXIMOS; i++) await cambiar({ actual: MALA });
    const frenada = await cambiar({ actual: CLAVE });
    expect(frenada).toMatchObject({ ok: false, codigo: "demasiados_intentos" });
    expect(frenada.errores.actual).toMatch(/un minuto/);
    expect(sim!.estacion.claveOta).toBe(CLAVE);
  });

  it("si la caja no admite la nueva o no puede guardarla, lo dice y no cambia lo guardado", async () => {
    await arrancar();
    guardarClaveOta(estacion.id, CLAVE, db);
    const cliente = await import("@/lib/api-estacion/cliente");
    const espia = vi
      .spyOn(cliente.ClienteEstacion.prototype, "cambiarClave")
      .mockRejectedValueOnce(new ErrorEstacion("clave_invalida", "La petición no vale", 422, [{ campo: "nueva", motivo: "de 8 a 64 caracteres" }]));
    const invalida = await cambiar();
    expect(invalida.errores.nueva).toContain(REGLAS_CLAVE);
    espia.mockRestore();

    sim!.estacion.falloAlGuardarClave = true;
    const sinGuardar = await cambiar();
    expect(sinGuardar).toMatchObject({ ok: false, errores: {} });
    expect(sinGuardar.mensaje).toMatch(/^No se ha cambiado nada: /);
    expect(claveOtaDe(estacion.id, db)).toBe(CLAVE);
  });

  it("ningún mensaje ni registro lleva una contraseña", async () => {
    await arrancar();
    const registro = vi.spyOn(console, "error").mockImplementation(() => {});
    const cliente = await import("@/lib/api-estacion/cliente");
    vi.spyOn(cliente.ClienteEstacion.prototype, "cambiarClave").mockRejectedValueOnce(new TypeError(`fallo con ${CLAVE} y ${NUEVA}`));
    const resultados = [await cambiar({ actual: CLAVE }), await cambiar({ actual: MALA }), await cambiar({ actual: CLAVE })];
    expect(resultados.map((r) => r.ok)).toEqual([false, false, true]);
    const dicho = JSON.stringify([resultados, registro.mock.calls, listarEventos(estacion.id, {}, db).eventos]);
    for (const secreto of [CLAVE, NUEVA, MALA]) expect(dicho).not.toContain(secreto);
  });
});

describe("quitar la contraseña, contra el simulador", () => {
  it("la caja se queda sin ella, la web olvida la guardada (también el token) y apaga «Actualizar sola»", async () => {
    await arrancar({ tokenEnEscrituras: true });
    guardarClaveOta(estacion.id, CLAVE, db);
    guardarToken(estacion.id, CLAVE, db);
    ponerOtaAuto(estacion.id, true, db);
    expect(alDia()).toMatchObject({ ota_auto: true, auth: "token" });

    const r = await quitarClaveDeLaCaja(alDia(), { actual: "" }, { db, cache });
    expect(r.ok).toBe(true);
    expect(sim!.estacion.claveOta).toBeNull();
    expect(alDia()).toMatchObject({ tiene_clave_ota: false, tiene_token: false, ota_auto: false, auth: "ninguna" });
    // La sección lo sabe sin volver a preguntar a la caja.
    expect(await cache.obtener(alDia())).toBe(false);
    const eventos = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === TIPO_EVENTO_CLAVE_CAJA);
    expect(eventos[0]).toMatchObject({ datos: { quitada: true } });

    // Ya no hay nada que quitar ni que cambiar desde la web.
    const otra = await quitarClaveDeLaCaja(alDia(), { actual: CLAVE }, { db, cache });
    expect(otra).toMatchObject({ ok: false, codigo: "clave_desactivada" });
    expect(otra.mensaje).toMatch(/portal de la placa/);
  });

  it("sin la guardada pide la actual; con una mala no quita nada ni olvida nada", async () => {
    await arrancar();
    expect(await quitarClaveDeLaCaja(alDia(), { actual: "" }, { db, cache })).toMatchObject({ ok: false, codigo: "formulario" });
    guardarClaveOta(estacion.id, MALA, db);
    ponerOtaAuto(estacion.id, true, db);
    expect(await quitarClaveDeLaCaja(alDia(), { actual: "" }, { db, cache })).toMatchObject({ ok: false, codigo: "no_autorizado" });
    expect(sim!.estacion.claveOta).toBe(CLAVE);
    expect(alDia()).toMatchObject({ tiene_clave_ota: true, ota_auto: true });
    expect((await quitarClaveDeLaCaja(alDia(), { actual: CLAVE }, { db, cache })).ok).toBe(true);
    expect(alDia()).toMatchObject({ tiene_clave_ota: false, ota_auto: false });
  });
});

describe("un firmware sin `cambiar_clave` (simulador con sinCambiarClave)", () => {
  it("no se le pide nada y se dice que hace falta un firmware más nuevo", async () => {
    await arrancar({ sinCambiarClave: true });
    guardarClaveOta(estacion.id, CLAVE, db);
    const cliente = await import("@/lib/api-estacion/cliente");
    const espia = vi.spyOn(cliente.ClienteEstacion.prototype, "cambiarClave");
    const r = await cambiar();
    expect(r).toMatchObject({ ok: false, codigo: "sin_capacidad" });
    expect(r.mensaje).toMatch(/0\.30\.0/);
    expect((await quitarClaveDeLaCaja(alDia(), { actual: "" }, { db, cache })).codigo).toBe("sin_capacidad");
    expect(espia).not.toHaveBeenCalled();
    expect(sim!.estacion.claveOta).toBe(CLAVE);
    expect(claveOtaDe(estacion.id, db)).toBe(CLAVE);
    // Y si aun así se le pidiera, la ruta no existe.
    espia.mockRestore();
    await expect(clienteDe(alDia(), {}, db).cambiarClave(NUEVA, CLAVE)).rejects.toMatchObject({ estadoHttp: 404 });
  });
});

describe("lo que sabe la sección", () => {
  it("la situación sale de las capacidades, la conexión y lo que dice la caja", () => {
    const con = { capacidades: ["cambiar_clave"], version_api: 1 };
    expect(situacionClave({ capacidades: null, version_api: 1 }, "conectada", true)).toBe("sin_leer");
    expect(situacionClave({ capacidades: ["ota"], version_api: 1 }, "conectada", true)).toBe("sin_capacidad");
    expect(situacionClave({ ...con, version_api: 99 }, "conectada", true)).toBe("incompatible");
    expect(situacionClave(con, "desconectada", null)).toBe("desconectada");
    expect(situacionClave(con, "conectada", true)).toBe("con_clave");
    expect(situacionClave(con, "conectada", false)).toBe("sin_clave");
    expect(situacionClave(con, "conectada", null)).toBe("no_se_sabe");
  });

  it("pregunta a la caja como mucho una vez por minuto, y un error dura menos que un refresco", async () => {
    let ahora = 1_000_000;
    let respuesta: boolean | Error = true;
    let lecturas = 0;
    const c = new CacheClave(
      async () => {
        lecturas++;
        if (respuesta instanceof Error) throw respuesta;
        return respuesta;
      },
      () => ahora,
    );
    const e = { id: 1, direccion: "a" } as Estacion;
    expect(await c.obtener(e)).toBe(true);
    ahora += VIGENCIA_CLAVE_MS - 1;
    expect(await c.obtener(e)).toBe(true);
    expect(lecturas).toBe(1);
    ahora += 1;
    respuesta = new Error("no responde");
    expect(await c.obtener(e)).toBeNull();
    ahora += VIGENCIA_ERROR_CLAVE_MS;
    respuesta = false;
    expect(await c.obtener(e)).toBe(false);
    expect(lecturas).toBe(3);
    // Otra dirección es otra caja; y lo que responde a un cambio se apunta sin preguntar.
    expect(await c.obtener({ ...e, direccion: "b" })).toBe(false);
    expect(lecturas).toBe(4);
    c.apuntar({ id: 1, direccion: "b" }, true);
    expect(await c.obtener({ ...e, direccion: "b" })).toBe(true);
    expect(lecturas).toBe(4);
  });

  it("lee de la caja si tiene contraseña y si protege los cambios", async () => {
    await arrancar({ tokenEnEscrituras: true });
    expect(await estadoClaveDelPanel(alDia(), "conectada")).toEqual({ situacion: "con_clave", conClave: true, protegeCambios: true, guardada: false });
    expect(await estadoClaveDelPanel(alDia(), "desconectada")).toMatchObject({ situacion: "desconectada", conClave: null });
    await sim!.parar();
    await arrancar({ claveOta: null });
    expect(await estadoClaveDelPanel(alDia(), "conectada")).toMatchObject({ situacion: "sin_clave", conClave: false, protegeCambios: false });
  });

  it("el resumen del acordeón dice lo que se puede hacer", () => {
    const datos = (capacidades: string[]) => ({
      estacion: { nombre: "caja1", nombre_red: "caja1", capacidades, plazas: 1, tiene_token: false },
      estado: null,
      consignas: null,
      funciones: null,
      calladas: 0,
      loPide: false,
    });
    expect(resumenSeccion("clave", datos(["cambiar_clave"]))).toBe("cambiarla o quitarla");
    expect(resumenSeccion("clave", datos([]))).toBe("se cambia en el portal de la placa");
  });
});

describe("la sección «Contraseña de la caja»", () => {
  async function pintar(extra: { errorQuitar?: string; conexion?: "conectada" | "desconectada" } = {}) {
    const { SeccionClave } = await import("@/app/componentes/seccion-clave");
    const clave = await estadoClaveDelPanel(alDia(), extra.conexion ?? "conectada");
    const html = renderToStaticMarkup(createElement(SeccionClave, { estacion: alDia(), clave, errorQuitar: extra.errorQuitar ?? null }));
    return { html, texto: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
  }

  it("con contraseña: dice que la tiene, ofrece cambiarla y quitarla tras confirmar, y no la pinta", async () => {
    await arrancar();
    guardarClaveOta(estacion.id, CLAVE, db);
    ponerOtaAuto(estacion.id, true, db);
    const { html, texto } = await pintar();
    expect(html).toMatch(/<section id="clave">/);
    expect(html).toContain('data-clave-caja="si"');
    expect(html).toContain('data-protege-cambios="no"');
    expect(texto).toContain("La web la tiene guardada.");
    // El formulario: tres campos de contraseña con su `autocomplete`, sin valor.
    const campos = [...html.matchAll(/<input[^>]*type="password"[^>]*>/g)].map((m) => m[0]);
    expect(campos.map((c) => /name="([^"]+)"/.exec(c)?.[1])).toEqual(["actual", "nueva", "repetir"]);
    expect(campos.map((c) => /autoComplete="([^"]+)"/i.exec(c)?.[1])).toEqual(["off", "new-password", "new-password"]);
    for (const c of campos) expect(c).not.toMatch(/\svalue="/);
    // Con la guardada, la actual no es obligatoria: la pone el servidor.
    expect(campos[0]).not.toContain("required");
    expect(html).not.toContain('name="recordar"');
    // Quitar: dentro de un <details> cerrado (sin JavaScript) y diciendo qué deja de funcionar.
    const quitar = /<details[^>]*data-boton-confirmar[^>]*>([\s\S]*?)<\/details>/.exec(html)?.[1] ?? "";
    expect(quitar).toContain("Quitar la contraseña…");
    const dicho = quitar.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    for (const frase of ["actualización por WiFi", "«Actualizar sola», que la web apaga", "prueba de salidas", "modo manual", "botón BOOT"]) {
      expect(dicho, frase).toContain(frase);
    }
    expect(quitar).toMatch(/<button[^>]*type="submit"[^>]*>Sí, quitarla<\/button>/);
    expect(quitar).not.toContain('type="password"');
    expect(html).not.toContain(CLAVE);
  });

  it("sin la guardada pide la actual también para quitarla, y ofrece recordar la nueva", async () => {
    await arrancar({ tokenEnEscrituras: true });
    const { html, texto } = await pintar();
    expect(html).toContain('data-protege-cambios="si"');
    expect(texto).toContain("La web no la tiene guardada.");
    expect(html).toContain('name="recordar"');
    const quitar = /<details[^>]*data-boton-confirmar[^>]*>([\s\S]*?)<\/details>/.exec(html)?.[1] ?? "";
    const actual = /<input[^>]*name="actual"[^>]*>/.exec(quitar)?.[0] ?? "";
    expect(actual).toContain('type="password"');
    expect(actual).toContain("required");
    expect(actual).not.toMatch(/\svalue="/);
  });

  it("el error de quitarla se dice junto al botón, y con la guardada rechazada se pide la actual", async () => {
    await arrancar();
    guardarClaveOta(estacion.id, MALA, db);
    const { html, texto } = await pintar({ errorQuitar: "no_autorizado" });
    expect(html).toContain('data-error-quitar="no_autorizado"');
    expect(texto).toContain("no ha aceptado la contraseña actual");
    expect(/<details[^>]*data-boton-confirmar[^>]*>([\s\S]*?)<\/details>/.exec(html)?.[1]).toContain('name="actual"');
    expect((await pintar({ errorQuitar: "demasiados_intentos" })).texto).toContain("durante un minuto");
    expect(html).not.toContain(MALA);
  });

  it("sin contraseña en la caja explica cómo ponerla en el portal, sin formularios", async () => {
    await arrancar({ claveOta: null });
    const { html, texto } = await pintar();
    expect(html).toContain('data-clave-caja="no"');
    expect(html).toContain("data-sin-clave");
    expect(texto).toContain("BOOT");
    expect(texto).toContain("setops-caja1");
    expect(texto).toContain("192.168.4.1");
    expect(html).not.toContain("<form");
  });

  it("sin la capacidad dice que hace falta un firmware más nuevo y enlaza a la actualización", async () => {
    await arrancar({ sinCambiarClave: true });
    const { html, texto } = await pintar();
    expect(html).toContain('data-sin-capacidad="cambiar_clave"');
    expect(texto).toContain("0.30.0");
    expect(html).toContain(`href="/estaciones/${estacion.id}/mantenimiento#firmware"`);
    expect(texto).toContain("BOOT");
    expect(html).not.toContain("<form");
    // Sigue diciendo si la tiene: eso lo sabe cualquier firmware con OTA.
    expect(html).toContain('data-clave-caja="si"');
  });

  it("si no responde, lo dice y no ofrece formularios", async () => {
    await arrancar();
    const { html, texto } = await pintar({ conexion: "desconectada" });
    expect(html).toContain('data-clave-caja="no-se-sabe"');
    expect(texto).toContain("no responde");
    expect(html).not.toContain("<form");
  });
});

describe("las acciones de la sección", () => {
  const acciones = () => import("@/app/estaciones/[id]/acciones");
  const formulario = (campos: Record<string, string>) => {
    const f = new FormData();
    f.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) f.set(k, v);
    return f;
  };
  const aviso = () => JSON.parse(compartida.cookies.get("setops_aviso") ?? "{}") as { t?: string; e?: number };
  async function correr(accion: (f: FormData) => Promise<void>, f: FormData): Promise<string> {
    const e = await accion(f).then(
      () => null,
      (error: Error) => error,
    );
    expect(e?.message).toMatch(/^redirect:/);
    return e!.message.slice("redirect:".length);
  }

  it("cambiar devuelve el error en su campo y, con la buena, guarda la nueva", async () => {
    await arrancar();
    const { cambiarClaveCaja } = await acciones();
    const mala = await cambiarClaveCaja(null, formulario({ actual: MALA, nueva: NUEVA, repetir: NUEVA, recordar: "si" }));
    expect(mala).toMatchObject({ ok: false, errores: { actual: "No es la contraseña actual de la caja." } });
    const buena = await cambiarClaveCaja(null, formulario({ actual: CLAVE, nueva: NUEVA, repetir: NUEVA, recordar: "si" }));
    expect(buena).toMatchObject({ ok: true, errores: {} });
    expect(claveOtaDe(estacion.id, db)).toBe(NUEVA);
    expect(JSON.stringify([mala, buena])).not.toContain(NUEVA);
    // Con la nueva guardada, la web sigue probando salidas y usando el modo manual sin escribirla.
    const { probarSalida, cambiarModoManual } = await acciones();
    expect(await probarSalida(null, formulario({ prueba: "ventilador:parpadear" }))).toMatchObject({ ok: true });
    expect(await cambiarModoManual(null, formulario({ modo: "atomizador_a:apagado" }))).toMatchObject({ ok: true });
    expect(sim!.estacion.manual.atomizador_a).toBe("apagado");
  });

  it("quitar vuelve a la sección con un aviso; si falla, con el código del error en la dirección", async () => {
    await arrancar();
    const { quitarClaveCaja } = await acciones();
    const base = `/estaciones/${estacion.id}/configuracion`;
    expect(await correr(quitarClaveCaja, formulario({ actual: MALA }))).toBe(`${base}?clave=no_autorizado#clave`);
    expect(aviso()).toMatchObject({ e: 1 });
    expect(sim!.estacion.claveOta).toBe(CLAVE);

    guardarClaveOta(estacion.id, CLAVE, db);
    ponerOtaAuto(estacion.id, true, db);
    sim!.estacion.cambiarManual({ ventilador: "encendido" });
    expect(await correr(quitarClaveCaja, formulario({}))).toBe(`${base}#clave`);
    expect(aviso().e).toBeUndefined();
    expect(aviso().t).toMatch(/ya no tiene contraseña/);
    expect(sim!.estacion.claveOta).toBeNull();
    // Lo que estaba a mano vuelve al lazo (lo hace la caja) y la web olvida lo suyo.
    expect(sim!.estacion.manual.ventilador).toBe("auto");
    expect(alDia()).toMatchObject({ tiene_clave_ota: false, ota_auto: false });
  });
});
