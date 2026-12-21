// `PUT /api/clave` en el simulador (docs/api.md, «PUT /api/clave»): cambiar y quitar la
// contraseña de actualización con la actual, el freno de los intentos fallidos, lo que se apaga
// al quitarla y el firmware anterior, que no tiene la ruta.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import {
  INTENTOS_CLAVE_ESPERA_S,
  INTENTOS_CLAVE_MAXIMOS,
  arrancarSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

const CLAVE = "clave-de-la-caja";
const NUEVA = "otra-clave-9876";

let sim: SimuladorEnMarcha;

async function arrancar(opciones: Partial<Parameters<typeof arrancarSimulador>[0]> = {}): Promise<void> {
  sim = await arrancarSimulador({
    nombre: "caja1",
    host: "127.0.0.1",
    reloj: false,
    conRafagasCaja: true,
    claveOta: CLAVE,
    ...opciones,
  });
}

function pedir(metodo: string, ruta: string, cuerpo?: unknown, clave?: string | null, tipo = "application/json") {
  return fetch(`http://127.0.0.1:${sim.puerto}${ruta}`, {
    method: metodo,
    headers: {
      ...(cuerpo !== undefined ? { "Content-Type": tipo } : {}),
      ...(clave ? { Authorization: `Bearer ${clave}` } : {}),
    },
    body: cuerpo === undefined ? undefined : typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo),
  });
}

const putClave = (cuerpo: unknown, clave: string | null = CLAVE) => pedir("PUT", "/api/clave", cuerpo, clave);
const codigoDe = async (r: Response) => ((await r.json()) as { error: { codigo: string } }).error.codigo;
const info = async () => (await (await pedir("GET", "/api/info")).json()) as { auth: string; capacidades: string[]; ota: { habilitado: boolean } };

describe("PUT /api/clave en el simulador", () => {
  beforeEach(() => arrancar());
  afterEach(() => sim.parar());

  it("anuncia la capacidad", async () => {
    expect((await info()).capacidades).toContain(CAPACIDADES.cambiar_clave);
  });

  it("con la actual la cambia, y la vieja deja de valer", async () => {
    const r = await putClave({ nueva: NUEVA });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ clave: true, auth: "ninguna", ota: { habilitado: true } });
    expect(sim.estacion.claveOta).toBe(NUEVA);

    const conLaVieja = await putClave({ nueva: "una-tercera-123" });
    expect(conLaVieja.status).toBe(401);
    expect(conLaVieja.headers.get("www-authenticate")).toBe("Bearer");
    expect((await pedir("PUT", "/api/manual", { ventilador: "apagado" }, CLAVE)).status).toBe(401);
    expect((await pedir("PUT", "/api/manual", { ventilador: "apagado" }, NUEVA)).status).toBe(200);
    // La subida de firmware también pide ya la nueva (pasa de la contraseña y se queda en el tipo).
    expect((await pedir("POST", "/api/ota", "x", CLAVE, "text/plain")).status).toBe(401);
    expect((await pedir("POST", "/api/ota", "x", NUEVA, "text/plain")).status).toBe(415);
  });

  it("con el token activado, el token pasa a ser la nueva", async () => {
    await sim.parar();
    await arrancar({ tokenEnEscrituras: true });
    const r = await putClave({ nueva: NUEVA });
    expect(await r.json()).toEqual({ clave: true, auth: "token", ota: { habilitado: true } });
    expect((await pedir("PUT", "/api/servicio", { fuera_de_servicio: true }, CLAVE)).status).toBe(401);
    expect((await pedir("PUT", "/api/servicio", { fuera_de_servicio: true }, NUEVA)).status).toBe(200);
    expect((await info()).auth).toBe("token");
  });

  it("con null la quita: sin OTA, sin token y con lo encendido a mano de vuelta al lazo", async () => {
    await sim.parar();
    await arrancar({ tokenEnEscrituras: true });
    expect((await pedir("PUT", "/api/manual", { ventilador: "encendido" }, CLAVE)).status).toBe(200);
    const r = await putClave({ nueva: null });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ clave: false, auth: "ninguna", ota: { habilitado: false } });
    expect(sim.estacion.claveOta).toBeNull();
    expect(sim.estacion.manual.ventilador).toBe("auto");
    expect(await info()).toMatchObject({ auth: "ninguna", ota: { habilitado: false } });
    // Las escrituras quedan abiertas; la prueba, el modo manual y esta ruta, cerrados.
    expect((await pedir("PUT", "/api/servicio", { fuera_de_servicio: true })).status).toBe(200);
    expect(await codigoDe(await pedir("PUT", "/api/manual", { ventilador: "encendido" }, CLAVE))).toBe("manual_desactivado");
    expect(await codigoDe(await pedir("POST", "/api/prueba", { actuador: "ventilador", duracion_s: 2 }, CLAVE))).toBe("prueba_desactivada");
    const otraVez = await putClave({ nueva: NUEVA });
    expect(otraVez.status).toBe(403);
    expect(await codigoDe(otraVez)).toBe("clave_desactivada");
  });

  it("sin la actual o con una mala responde 401, antes de mirar el cuerpo, y no cambia nada", async () => {
    for (const mala of [null, "otra-clave-1234"]) {
      const r = await putClave({ nueva: "la-del-intruso" }, mala);
      expect(r.status).toBe(401);
      expect(await codigoDe(r)).toBe("no_autorizado");
    }
    expect((await pedir("PUT", "/api/clave", "{no es json", "otra-clave-1234")).status).toBe(401);
    expect(sim.estacion.claveOta).toBe(CLAVE);
  });

  it("frena los intentos fallidos: 429 con Retry-After, también con la buena", async () => {
    for (let i = 0; i < INTENTOS_CLAVE_MAXIMOS; i++) {
      expect((await putClave({ nueva: null }, `probando-000${i}`)).status).toBe(401);
    }
    const frenada = await putClave({ nueva: null });
    expect(frenada.status).toBe(429);
    expect(frenada.headers.get("retry-after")).toBe(String(INTENTOS_CLAVE_ESPERA_S));
    expect(await codigoDe(frenada)).toBe("demasiados_intentos");
    expect(sim.estacion.claveOta).toBe(CLAVE);
    // Lo demás no se frena.
    expect((await pedir("PUT", "/api/manual", { ventilador: "apagado" }, CLAVE)).status).toBe(200);

    sim.estacion.paso(INTENTOS_CLAVE_ESPERA_S - 1);
    expect((await putClave({ nueva: null })).headers.get("retry-after")).toBe("1");
    sim.estacion.paso(1);
    // Pasada la espera, otra tanda entera; acertar pone la cuenta a cero.
    for (let i = 0; i < INTENTOS_CLAVE_MAXIMOS - 1; i++) {
      expect((await putClave({ nueva: null }, "probando-0009")).status).toBe(401);
    }
    expect((await putClave({ nueva: NUEVA })).status).toBe(200);
    expect((await putClave({ nueva: null }, "probando-0009")).status).toBe(401);
    expect((await putClave({ nueva: null }, NUEVA)).status).toBe(200);
  });

  it("una contraseña nueva que no vale responde 422 en `nueva`", async () => {
    for (const cuerpo of [{ nueva: "corta" }, { nueva: "con espacios dentro" }, { nueva: "contraseña-eñe" }, { nueva: "" }, { nueva: 12345678 }, { nueva: "a".repeat(65) }, {}]) {
      const r = await putClave(cuerpo);
      expect(r.status).toBe(422);
      const error = ((await r.json()) as { error: { codigo: string; detalles: { campo: string }[] } }).error;
      expect(error.codigo).toBe("clave_invalida");
      expect(error.detalles[0].campo).toBe("nueva");
    }
    const conOtroCampo = await putClave({ nueva: NUEVA, actual: CLAVE });
    expect(conOtroCampo.status).toBe(422);
    expect(sim.estacion.claveOta).toBe(CLAVE);
    expect((await putClave({ nueva: "a".repeat(64) })).status).toBe(200);
  });

  it("si no se puede guardar responde 500 y sigue la que había", async () => {
    sim.estacion.falloAlGuardarClave = true;
    for (const nueva of [NUEVA, null]) {
      const r = await putClave({ nueva });
      expect(r.status).toBe(500);
      expect(await codigoDe(r)).toBe("error_interno");
    }
    expect(sim.estacion.claveOta).toBe(CLAVE);
    // Repetir la que ya tiene no escribe nada: no falla.
    expect((await putClave({ nueva: CLAVE })).status).toBe(200);
  });

  it("la contraseña no sale en ninguna respuesta", async () => {
    const respuestas = [
      await putClave({ nueva: "la-del-intruso" }, "la-que-no-es-1"),
      await putClave({ nueva: "corta" }),
      await putClave({ nueva: NUEVA }),
      await pedir("GET", "/api/info"),
      await pedir("GET", "/api/estado"),
      await putClave({ nueva: null }, NUEVA),
    ];
    for (const r of respuestas) {
      const texto = await r.text();
      for (const secreto of [CLAVE, NUEVA, "la-del-intruso", "la-que-no-es-1", '"corta"']) expect(texto).not.toContain(secreto);
    }
  });

  it("solo admite PUT", async () => {
    const r = await pedir("GET", "/api/clave");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("PUT");
  });
});

describe("un firmware anterior al 0.30.0", () => {
  afterEach(() => sim.parar());

  it("no anuncia la capacidad ni tiene la ruta", async () => {
    const anteriores = [{ sinCambiarClave: true }, { conRafagasCaja: false }];
    for (const [i, opciones] of anteriores.entries()) {
      if (i > 0) await sim.parar();
      await arrancar(opciones);
      expect((await info()).capacidades).not.toContain(CAPACIDADES.cambiar_clave);
      const r = await putClave({ nueva: NUEVA });
      expect(r.status).toBe(404);
      expect(sim.estacion.claveOta).toBe(CLAVE);
    }
  });
});
