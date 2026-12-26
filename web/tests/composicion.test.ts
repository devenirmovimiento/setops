// Qué conmuta cada salida (docs/api.md, «/api/composicion», capacidad `composicion`): la
// validación espejo de la del firmware, el cliente, el simulador por HTTP, la acción del panel
// y el formulario «Qué conmuta cada salida» que sustituye al de polaridad.

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionComposicion } from "@/app/componentes/seccion-composicion";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import { AJUSTES_DE_FABRICA } from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, comprobarComposicion } from "@/lib/api-estacion/cliente";
import {
  MOTIVO_CONMUTADOR,
  admitePwm,
  cambioDeComposicion,
  combinarComposicion,
  composicionDeArranque,
  conmutadoresSinDeclarar,
  leerComposicionGuardada,
  mismaComposicion,
  type Composicion,
} from "@/lib/api-estacion/composicion";
import { CAPACIDADES, CONMUTADORES, type Ajustes, type ComposicionEstacion, type IdActuador } from "@/lib/api-estacion/tipos";
import {
  describirCambiosComposicion,
  elegirOpcion,
  leerFormularioComposicion,
  mensajeErrorComposicion,
  opcionDe,
  opcionesDe,
  salidasSinDeclarar,
  valoresComposicionDesde,
} from "@/lib/composicion-formulario";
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

/** El ejemplo de docs/api.md, tal cual: cuatro KY-019. */
const EJEMPLO: ComposicionEstacion = {
  salidas: {
    atomizador_a: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 25, instalada: true },
    atomizador_b: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 26, instalada: true },
    ventilador: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 27, instalada: true },
    calentador: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 33, instalada: true },
  },
};

const comp = (conmutadores: Partial<Composicion["conmutadores"]> = {}, activasBajo: IdActuador[] = []): Composicion => ({
  conmutadores: { ...conmutadoresSinDeclarar(), ...conmutadores },
  activasBajo,
});

describe("validación de la composición (copia de la del firmware)", () => {
  it("solo un MOSFET activo a nivel alto admite PWM", () => {
    for (const c of CONMUTADORES) {
      expect(admitePwm(c, false)).toBe(c === "mosfet");
      expect(admitePwm(c, true)).toBe(false);
    }
  });

  it("primer arranque: lo activo a nivel bajo es un relé; el ventilador con potencia < 100, un MOSFET; lo demás, sin declarar", () => {
    expect(composicionDeArranque([], 100)).toEqual(conmutadoresSinDeclarar());
    expect(composicionDeArranque([])).toEqual(conmutadoresSinDeclarar());
    expect(composicionDeArranque([], 60)).toEqual({ ...conmutadoresSinDeclarar(), ventilador: "mosfet" });
    expect(composicionDeArranque(["ventilador", "calentador"], 60)).toEqual({
      atomizador_a: "sin_declarar",
      atomizador_b: "sin_declarar",
      ventilador: "rele",
      calentador: "rele",
    });
    // Ningún nivel de pin cambia: lo que admite PWM tras la migración es lo que ya lo recibía.
    for (const bajo of [[], ["ventilador"]] as IdActuador[][]) {
      for (const potencia of [30, 95, 100]) {
        const c = composicionDeArranque(bajo, potencia);
        const antes = !bajo.includes("ventilador") && potencia < 100;
        expect(admitePwm(c.ventilador, bajo.includes("ventilador")), `${bajo} ${potencia}`).toBe(antes);
      }
    }
  });

  it("lee la guardada con tolerancia: lo que no conoce se ignora, lo que falta queda sin declarar", () => {
    expect(leerComposicionGuardada({ v: 1, conmutadores: { ventilador: "rele" } })).toEqual({
      ...conmutadoresSinDeclarar(),
      ventilador: "rele",
    });
    expect(leerComposicionGuardada({ v: 2, otra: 1, conmutadores: { luz: "ssr", calentador: "ssr" } })).toEqual({
      ...conmutadoresSinDeclarar(),
      calentador: "ssr",
    });
    for (const mala of [null, "x", [], {}, { conmutadores: [] }, { conmutadores: { ventilador: "triac" } }, { conmutadores: { ventilador: 1 } }]) {
      expect(leerComposicionGuardada(mala)).toBeNull();
    }
  });

  it("un PUT es parcial: lo que no se nombra se queda como está", () => {
    const actual = comp({ ventilador: "mosfet" }, ["calentador"]);
    expect(combinarComposicion(actual, { salidas: { ventilador: { conmutador: "rele" }, calentador: { activo_bajo: false } } })).toEqual({
      ok: true,
      ...comp({ ventilador: "rele" }, []),
    });
    expect(combinarComposicion(actual, { salidas: {} })).toEqual({ ok: true, ...actual });
    // La polaridad queda en el orden de la API.
    expect(combinarComposicion(actual, { salidas: { atomizador_a: { activo_bajo: true } } })).toMatchObject({
      activasBajo: ["atomizador_a", "calentador"],
    });
  });

  it("todo o nada, con los motivos del firmware", () => {
    const actual = comp();
    const r = combinarComposicion(actual, {
      salidas: {
        ventilador: { conmutador: "triac", activo_bajo: "si", potencia: 3 },
        luz: { conmutador: "rele" },
        calentador: "rele",
        atomizador_a: { conmutador: "rele" },
      },
      otra: 1,
    });
    expect(r).toEqual({
      ok: false,
      detalles: [
        { campo: "otra", motivo: "campo desconocido" },
        { campo: "salidas.ventilador.conmutador", motivo: MOTIVO_CONMUTADOR },
        { campo: "salidas.ventilador.activo_bajo", motivo: "debe ser true o false" },
        { campo: "salidas.ventilador.potencia", motivo: "campo desconocido" },
        { campo: "salidas.luz", motivo: "salida desconocida" },
        { campo: "salidas.calentador", motivo: "debe ser un objeto" },
      ],
    });
    expect(MOTIVO_CONMUTADOR).toBe("debe ser sin_declarar, mosfet, rele o ssr");
    expect(combinarComposicion(actual, {})).toEqual({
      ok: false,
      detalles: [{ campo: "salidas", motivo: "falta: un objeto con las salidas que cambian" }],
    });
    expect(combinarComposicion(actual, { salidas: [] })).toEqual({ ok: false, detalles: [{ campo: "salidas", motivo: "debe ser un objeto" }] });
  });

  it("el cambio mínimo lleva solo las salidas y los campos que cambian", () => {
    const actual = comp({ ventilador: "mosfet" });
    expect(cambioDeComposicion(actual, actual)).toBeNull();
    expect(mismaComposicion(actual, comp({ ventilador: "mosfet" }))).toBe(true);
    expect(cambioDeComposicion(actual, comp({ ventilador: "rele", calentador: "rele" }, ["calentador"]))).toEqual({
      salidas: { ventilador: { conmutador: "rele" }, calentador: { conmutador: "rele", activo_bajo: true } },
    });
  });
});

describe("cliente: GET /api/composicion", () => {
  it("acepta el ejemplo de docs/api.md y el reinicio de la respuesta del PUT", () => {
    expect(comprobarComposicion(EJEMPLO)).toEqual(EJEMPLO);
    expect(comprobarComposicion({ ...EJEMPLO, reinicio: true, otro: 1 })).toEqual({ ...EJEMPLO, reinicio: true });
  });

  it("rechaza lo que no tiene la forma del contrato", () => {
    const con = (cambio: (c: ComposicionEstacion) => void) => {
      const c = structuredClone(EJEMPLO);
      cambio(c);
      return c;
    };
    const rechaza = (v: unknown, texto: string) =>
      expect(() => comprobarComposicion(v)).toThrow(expect.objectContaining({ codigo: "respuesta_invalida", message: expect.stringContaining(texto) }));
    rechaza(null, "no es un objeto");
    rechaza({}, "falta salidas");
    rechaza(con((c) => delete (c.salidas as Partial<ComposicionEstacion["salidas"]>).calentador), "falta salidas.calentador");
    rechaza(con((c) => Object.assign(c.salidas.ventilador, { conmutador: "triac" })), "salidas.ventilador.conmutador");
    rechaza(con((c) => Object.assign(c.salidas.ventilador, { activo_bajo: 1 })), "salidas.ventilador.activo_bajo");
    rechaza(con((c) => Object.assign(c.salidas.ventilador, { pin: 40 })), "salidas.ventilador.pin");
    rechaza(con((c) => Object.assign(c, { reinicio: "si" })), "reinicio");
  });
});

describe("simulador: composición", () => {
  it("anuncia la capacidad y, sin nada guardado, la deduce de la polaridad y la potencia", () => {
    const e = new EstacionSimulada({ nombre: "caja1", salidasActivasBajo: ["calentador"] });
    expect(e.info().capacidades).toContain(CAPACIDADES.composicion);
    expect(e.composicion().salidas.calentador).toMatchObject({ conmutador: "rele", activo_bajo: true, admite_pwm: false });
    expect(e.composicion().salidas.ventilador).toMatchObject({ conmutador: "sin_declarar", pwm: false });
  });

  it("guarda la deducida y después manda lo guardado", () => {
    const dir = mkdtempSync(join(tmpdir(), "setops-composicion-"));
    try {
      const archivoAjustes = join(dir, "ajustes.json");
      const archivoComposicion = join(dir, "composicion.json");
      writeFileSync(archivoAjustes, JSON.stringify({ ventilador_potencia_pct: 50 }));
      const primera = new EstacionSimulada({ nombre: "caja1", archivoAjustes, archivoComposicion });
      expect(primera.composicion().salidas.ventilador).toMatchObject({ conmutador: "mosfet", admite_pwm: true, pwm: true });
      expect(JSON.parse(readFileSync(archivoComposicion, "utf8"))).toMatchObject({
        v: 2,
        conmutadores: { ...conmutadoresSinDeclarar(), ventilador: "mosfet" },
        extras: [],
      });
      // Otra declarada en el archivo: manda sobre la deducción.
      writeFileSync(archivoComposicion, JSON.stringify({ v: 1, conmutadores: { ventilador: "rele" } }));
      const segunda = new EstacionSimulada({ nombre: "caja1", archivoAjustes, archivoComposicion });
      expect(segunda.composicion().salidas.ventilador).toMatchObject({ conmutador: "rele", pwm: false });
      expect(segunda.potenciaVentilador_pct()).toBe(100);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sinComposicion imita un firmware anterior: ni capacidad ni conmutador en la ficha, y la regla de antes", () => {
    const e = new EstacionSimulada({ nombre: "caja1", sinComposicion: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.composicion);
    expect(e.info().capacidades).toContain(CAPACIDADES.correccion_sht45);
    expect("conmutador" in e.placa().salidas.ventilador).toBe(false);
    e.aplicarAjustes({ ...e.ajustes, ventilador_potencia_pct: 40 });
    expect(e.potenciaVentilador_pct()).toBe(40);
    // Los que imitan firmwares aún anteriores tampoco la tienen.
    expect(new EstacionSimulada({ nombre: "x", sinCorreccionSht45: true }).info().capacidades).not.toContain(CAPACIDADES.composicion);
  });
});

describe("simulador y cliente por HTTP: PUT /api/composicion", () => {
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
    fetch(`http://127.0.0.1:${sim.puerto}/api/composicion`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...(autorizacion ? { authorization: autorizacion } : {}) },
      body: JSON.stringify(cuerpo),
    });
  const cliente = () => new ClienteEstacion(`127.0.0.1:${sim.puerto}`);

  it("GET da las cuatro salidas, que el cliente valida", async () => {
    const c = await cliente().composicion();
    expect(Object.keys(c.salidas)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(c.salidas.ventilador).toEqual({
      conmutador: "sin_declarar",
      activo_bajo: false,
      admite_pwm: false,
      pwm: false,
      pin: 27,
      instalada: true,
      funcion: "extraccion",
      fija: true,
      pide_pwm: true,
    });
    expect(c.reinicio).toBeUndefined();
  });

  it("valida el cuerpo antes de pedir la contraseña: 422 composicion_invalida", async () => {
    const r = await put({ salidas: { ventilador: { conmutador: "triac" } } });
    expect(r.status).toBe(422);
    const cuerpo = (await r.json()) as { error: { codigo: string; detalles: { campo: string; motivo: string }[] } };
    expect(cuerpo.error.codigo).toBe("composicion_invalida");
    expect(cuerpo.error.detalles).toEqual([{ campo: "salidas.ventilador.conmutador", motivo: MOTIVO_CONMUTADOR }]);
  });

  it("repetir lo que ya hay da 200 sin contraseña y sin reiniciar", async () => {
    const antes = sim.estacion.estado().diagnostico!.arranques!;
    const r = await put({ salidas: { ventilador: { conmutador: "sin_declarar", activo_bajo: false } } });
    expect(r.status).toBe(200);
    expect(((await r.json()) as ComposicionEstacion).reinicio).toBeUndefined();
    expect(sim.estacion.estado().diagnostico!.arranques).toBe(antes);
  });

  it("cambiar algo pide la contraseña de actualización (401), también con el token de escrituras", async () => {
    sim.estacion.tokenEnEscrituras = true;
    for (const mala of [undefined, "Bearer otra-clave-mas"]) {
      const r = await put({ salidas: { ventilador: { conmutador: "rele" } } }, mala);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
      expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("no_autorizado");
    }
    expect(sim.estacion.conmutadores.ventilador).toBe("sin_declarar");
    await expect(cliente().cambiarComposicion({ salidas: { ventilador: { conmutador: "rele" } } }, "no-es-la-clave")).rejects.toMatchObject({
      codigo: "no_autorizado",
      message: "la contraseña de actualización no es correcta",
    });
  });

  it("sin contraseña de actualización en la estación responde 403 composicion_protegida", async () => {
    sim.estacion.claveOta = null;
    const r = await put({ salidas: { ventilador: { conmutador: "rele" } } }, `Bearer ${CLAVE}`);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("composicion_protegida");
    expect(sim.estacion.conmutadores.ventilador).toBe("sin_declarar");
  });

  it("con la contraseña la guarda con su polaridad, responde con reinicio y arranca con ella", async () => {
    sim.estacion.paso(120);
    const antes = (await cliente().estado()).diagnostico!.arranques!;
    const nueva = await cliente().cambiarComposicion(
      { salidas: { ventilador: { conmutador: "mosfet" }, calentador: { conmutador: "rele", activo_bajo: true } } },
      CLAVE,
    );
    expect(nueva.reinicio).toBe(true);
    expect(nueva.salidas.ventilador).toMatchObject({ conmutador: "mosfet", admite_pwm: true });
    expect(nueva.salidas.calentador).toMatchObject({ conmutador: "rele", activo_bajo: true, admite_pwm: false });
    const estado = await cliente().estado();
    expect(estado.diagnostico!.arranques).toBe(antes + 1);
    expect(estado.diagnostico!.motivo_reinicio).toBe("reinicio_pedido");
    expect(estado.actuadores.calentador).toMatchObject({ encendido: false, salida: { activo_bajo: true, nivel: "alto" } });
    // La polaridad es la misma que la de los ajustes: una sola fuente.
    expect((await cliente().ajustes()).salidas_activas_bajo).toEqual(["calentador"]);
    expect((await cliente().placa()).salidas.ventilador).toMatchObject({ conmutador: "mosfet", pwm: true, canal: 0 });
    expect((await cliente().composicion()).salidas.ventilador.pwm).toBe(true);
  });

  it("el PWM sigue al conmutador: un KY-019 en el ventilador gira al 100 % aunque la potencia sea menor", async () => {
    await cliente().cambiarAjustes({ ventilador_potencia_pct: 50 });
    await cliente().cambiarComposicion({ salidas: { ventilador: { conmutador: "mosfet" } } }, CLAVE);
    sim.estacion.paso(1);
    expect((await cliente().estado()).actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: 50 });
    await cliente().cambiarComposicion({ salidas: { ventilador: { conmutador: "rele" } } }, CLAVE);
    sim.estacion.paso(1);
    expect((await cliente().estado()).actuadores.ventilador).toMatchObject({ encendido: true, potencia_pct: 100 });
    expect((await cliente().placa()).salidas.ventilador).toMatchObject({ pwm: false, canal: null, conmutador: "rele" });
    // La potencia se guarda igual.
    expect((await cliente().ajustes()).ventilador_potencia_pct).toBe(50);
  });

  const formulario = (campos: Record<string, string>, conmutadores: Partial<Record<IdActuador, string>> = {}) => {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const id of ["atomizador_a", "atomizador_b", "ventilador", "calentador"] as const) {
      datos.set(`conmutador_${id}`, conmutadores[id] ?? "sin_declarar");
    }
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return datos;
  };

  it("la acción del panel la cambia con confirmación y contraseña, y lo anota sin la contraseña", async () => {
    const { cambiarComposicion } = await acciones();
    const todo = { atomizador_a: "rele", atomizador_b: "rele", ventilador: "rele", calentador: "rele" };
    const r = await cambiarComposicion(null, formulario({ confirmar: "on", clave: CLAVE }, todo));
    expect(r.ok).toBe(true);
    expect(r.reinicio).toBe(true);
    expect(r.composicion?.salidas.ventilador.conmutador).toBe("rele");
    expect(r.mensaje).toContain("Ventilador: conmutador sin declarar → relé");
    expect(r.mensaje).toContain("se reinicia");
    expect(r.cambiadas).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(sim.estacion.conmutadores).toEqual(todo);
    // Un evento que lo resume y un cambio por salida en el historial de la composición.
    const [e] = listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "composicion");
    expect(e.mensaje).toMatch(/^Composición cambiada desde la web: Atomizador A: /);
    expect(e.datos).toMatchObject({ origen: "web", elementos: ["atomizador_a", "atomizador_b", "ventilador", "calentador"] });
    const cambios = db.prepare("SELECT elemento, antes, despues, origen FROM composicion_cambios ORDER BY id").all() as {
      elemento: string;
      antes: string;
      despues: string;
      origen: string;
    }[];
    expect(cambios.map((c) => c.elemento)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(JSON.parse(cambios[2].antes)).toMatchObject({ conmutador: "sin_declarar", pin: 27 });
    expect(JSON.parse(cambios[2].despues)).toMatchObject({ conmutador: "rele", pin: 27 });
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const volcado = JSON.stringify(tablas.map((t) => db.prepare(`SELECT * FROM "${t.name}"`).all()));
    expect(volcado).not.toContain(CLAVE);
  });

  it("la acción no envía nada sin la casilla, sin la contraseña o con una mala", async () => {
    const { cambiarComposicion } = await acciones();
    const ventilador = { ventilador: "rele" };
    const sinConfirmar = await cambiarComposicion(null, formulario({ clave: CLAVE }, ventilador));
    expect(sinConfirmar).toMatchObject({ ok: false });
    expect(sinConfirmar.mensaje).toMatch(/marca la casilla/);
    const sinClave = await cambiarComposicion(null, formulario({ confirmar: "on" }, ventilador));
    expect(sinClave.mensaje).toMatch(/contraseña de actualización/);
    const mala = await cambiarComposicion(null, formulario({ confirmar: "on", clave: "otra-clave-mas" }, ventilador));
    expect(mala).toMatchObject({ ok: false, mensaje: "No se ha cambiado nada: la contraseña de actualización no es correcta." });
    sim.estacion.claveOta = null;
    const protegida = await cambiarComposicion(null, formulario({ confirmar: "on", clave: CLAVE }, ventilador));
    expect(protegida.mensaje).toMatch(/no tiene contraseña de actualización/);
    expect(sim.estacion.conmutadores.ventilador).toBe("sin_declarar");
    expect(listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "composicion")).toHaveLength(0);
  });

  it("la acción no hace nada si ya es eso, ni pide la contraseña; y rechaza un conmutador que no existe", async () => {
    const { cambiarComposicion } = await acciones();
    const r = await cambiarComposicion(null, formulario({}));
    expect(r).toMatchObject({ ok: true });
    expect(r.mensaje).toMatch(/ya tenía eso declarado/);
    expect(r.reinicio).toBeUndefined();
    const mala = await cambiarComposicion(null, formulario({ confirmar: "on", clave: CLAVE }, { ventilador: "triac" }));
    expect(mala).toMatchObject({ ok: false });
  });

  it("la acción no lo intenta con un firmware sin la capacidad", async () => {
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinComposicion: true, claveOta: CLAVE });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    const { cambiarComposicion } = await acciones();
    const r = await cambiarComposicion(null, formulario({ confirmar: "on", clave: CLAVE }, { ventilador: "rele" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/no sabe qué conmuta cada salida/);
    expect((await fetch(`http://127.0.0.1:${sim.puerto}/api/composicion`)).status).toBe(404);
  });
});

describe("el formulario, sin React", () => {
  const sinDeclarar = (): ComposicionEstacion =>
    structuredClone({
      salidas: Object.fromEntries(
        Object.entries(EJEMPLO.salidas).map(([id, s]) => [id, { ...s, conmutador: "sin_declarar" }]),
      ) as ComposicionEstacion["salidas"],
    });

  it("cada salida se enseña con la pieza del catálogo que le corresponde", () => {
    expect(opcionDe("rele", false)).toBe("ky-019");
    expect(opcionDe("rele", true)).toBe("rele-activo-bajo");
    expect(opcionDe("mosfet", false)).toBe("mosfet-modulo");
    expect(opcionDe("ssr", false)).toBe("ssr-continua");
    expect(opcionDe("sin_declarar", true)).toBe("sin_declarar");
    // Sin pieza para esa combinación: la opción «lo guardado», que no se pierde.
    expect(opcionDe("mosfet", true)).toBe("tipo:mosfet");
    const valores = valoresComposicionDesde(EJEMPLO);
    expect(valores.ventilador).toEqual({ opcion: "ky-019", conmutador: "rele", activoBajo: false });
    expect(opcionesDe({ opcion: "tipo:mosfet", conmutador: "mosfet", activoBajo: true }).at(-1)).toEqual({
      valor: "tipo:mosfet",
      texto: "Lo guardado: MOSFET, activo a nivel bajo",
    });
    expect(opcionesDe(valores.ventilador).map((o) => o.valor)).toEqual(["sin_declarar", "mosfet-modulo", "ky-019", "rele-activo-bajo", "ssr-continua"]);
  });

  it("elegir una pieza fija el conmutador y propone su polaridad; sin declarar conserva la que había", () => {
    const actual = { opcion: "sin_declarar", conmutador: "sin_declarar" as const, activoBajo: true };
    expect(elegirOpcion(actual, "ky-019")).toEqual({ opcion: "ky-019", conmutador: "rele", activoBajo: false });
    expect(elegirOpcion(actual, "rele-activo-bajo")).toEqual({ opcion: "rele-activo-bajo", conmutador: "rele", activoBajo: true });
    expect(elegirOpcion({ ...actual, conmutador: "ssr", opcion: "ssr-continua" }, "sin_declarar")).toEqual({
      opcion: "sin_declarar",
      conmutador: "sin_declarar",
      activoBajo: true,
    });
    expect(elegirOpcion(actual, "nada")).toBe(actual);
  });

  it("lee lo enviado y describe el cambio con el nombre de las salidas y de las piezas", () => {
    const datos = new FormData();
    for (const id of ["atomizador_a", "atomizador_b", "ventilador", "calentador"]) datos.set(`conmutador_${id}`, "rele");
    datos.set("bajo_calentador", "on");
    const leida = leerFormularioComposicion(datos)!;
    expect(leida).toEqual({ conmutadores: { atomizador_a: "rele", atomizador_b: "rele", ventilador: "rele", calentador: "rele" }, activasBajo: ["calentador"] });
    datos.set("conmutador_ventilador", "triac");
    expect(leerFormularioComposicion(datos)).toBeNull();
    expect(describirCambiosComposicion(comp(), comp({ calentador: "rele" }, ["calentador"]))).toEqual([
      "Calentador: sin declarar (activo a nivel alto) → Relé de un canal activo a nivel bajo (activo a nivel bajo)",
    ]);
  });

  it("dice qué salidas instaladas siguen sin declarar", () => {
    const c = sinDeclarar();
    c.salidas.calentador.instalada = false;
    c.salidas.atomizador_a.conmutador = "mosfet";
    expect(salidasSinDeclarar(c)).toEqual(["Atomizador B", "Ventilador"]);
  });

  it("cada error de la estación tiene su texto, y ninguno dice que se haya cambiado algo", () => {
    for (const codigo of ["composicion_protegida", "composicion_invalida", "no_autorizado", "sin_conexion", "ocupado", "otro"]) {
      expect(mensajeErrorComposicion(codigo, "algo")).toMatch(/[Nn]o se ha cambiado nada|sigue con la que tenía/);
    }
    expect(mensajeErrorComposicion("tiempo_agotado", "x")).toMatch(/no se sabe si ha guardado/);
  });
});

describe("subsección «Composición»: qué conmuta cada salida (y la potencia en «Instalación»)", () => {
  const CON = [CAPACIDADES.ajustes, CAPACIDADES.polaridad, CAPACIDADES.ventilador_pwm, CAPACIDADES.composicion];
  const render = (opciones: { ajustes?: Ajustes; composicion?: ComposicionEstacion; capacidades?: string[] } = {}) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades: opciones.capacidades ?? CON, version_api: 1 },
        ajustes: opciones.ajustes ?? AJUSTES_DE_FABRICA,
        errorAjustes: null,
        ...(opciones.composicion ? { composicion: opciones.composicion } : {}),
      }),
    );
  const renderComposicion = (opciones: { ajustes?: Ajustes; composicion?: ComposicionEstacion; capacidades?: string[] } = {}) =>
    renderToStaticMarkup(
      createElement(SeccionComposicion, {
        estacion: { id: 1, capacidades: opciones.capacidades ?? CON, version_api: 1 },
        ...(opciones.composicion ? { composicion: opciones.composicion } : {}),
        piezas: [],
        ...(opciones.ajustes?.ventilador_potencia_pct !== undefined ? { potenciaVentilador: opciones.ajustes.ventilador_potencia_pct } : {}),
      }),
    );
  const formulario = (html: string) => /<form[^>]*data-composicion[\s\S]*?<\/form>/.exec(html)?.[0] ?? "";
  const declarada = (cambios: Partial<Record<IdActuador, Partial<ComposicionEstacion["salidas"]["ventilador"]>>> = {}): ComposicionEstacion => {
    const c = structuredClone(EJEMPLO);
    for (const [id, s] of Object.entries(cambios)) Object.assign(c.salidas[id as IdActuador], s);
    return c;
  };

  it("«Instalación» ya no lleva el formulario: enlaza a la subsección «Composición»", () => {
    const html = render({ composicion: declarada() });
    expect(html).not.toContain("data-composicion");
    expect(html).not.toContain("data-polaridad");
    expect(html).toMatch(/data-enlace-composicion[^>]*>[\s\S]*href="\/estaciones\/1\/composicion"/);
  });

  it("una pieza por salida, con su polaridad y el aviso del borne NO", () => {
    const html = renderComposicion({ composicion: declarada({ calentador: { activo_bajo: true } }) });
    const form = formulario(html);
    expect(form).toContain("<legend>Qué conmuta cada salida</legend>");
    expect(form).toMatch(/<select id="composicion-ventilador" name="pieza_ventilador"/);
    expect(form).toMatch(/<option value="ky-019" selected="">Relé KY-019<\/option>/);
    expect(form).toMatch(/<option value="rele-activo-bajo" selected="">/);
    expect(form).toContain('<input type="hidden" name="conmutador_ventilador" value="rele"/>');
    expect(form).toMatch(/<input id="composicion-bajo-calentador"[^>]*name="bajo_calentador"[^>]* checked=""/);
    expect(form).not.toMatch(/<input id="composicion-bajo-ventilador"[^>]* checked=""/);
    // Cada salida, plegada en su <details> con su resumen (todas declaradas: ninguna abierta).
    expect(form).toMatch(/<summary id="composicion-titulo-calentador">[\s\S]*?Calentador<\/span><span> · GPIO 33<\/span><span> · relé<\/span>/);
    expect(form).not.toMatch(/<details[^>]*data-salida-composicion[^>]*\sopen=""/);
    expect(form).toContain("borne <strong>NO</strong>");
    expect(form).toContain("S (señal), + y −");
    // Sin las capacidades de pines y salidas añadidas, ni pines ni salida nueva.
    expect(form).not.toContain('name="pin_ventilador"');
    expect(form).not.toContain("data-salida-nueva");
    // Sin cambios no pide la contraseña y no hay avisos de lo sin declarar. El botón va en la
    // barra de aplicar: antes de hidratar (sin JavaScript) no se desactiva, para que el
    // formulario se pueda enviar igual (la acción vuelve a pedir la confirmación si cambia la
    // placa); con JavaScript, sin cambios, sí (barra-aplicar.tsx).
    expect(form).not.toContain("composicion-clave");
    expect(form).toContain("data-barra-aplicar");
    expect(form).toMatch(/<button (?=[^>]*type="submit")(?![^>]*\sdisabled="")[^>]*>Guardar y reiniciar la estación<\/button>/);
    expect(form).not.toContain("data-sin-declarar");
    expect(form).not.toContain("data-ventilador-pwm");
  });

  it("avisa mientras haya salidas sin declarar", () => {
    const html = formulario(renderComposicion({ composicion: declarada({ ventilador: { conmutador: "sin_declarar" }, calentador: { conmutador: "sin_declarar", instalada: false } }) }));
    expect(html).toMatch(/data-sin-declarar[^>]*>(?:<svg.*?<\/svg>)?<(?:div|span)[^>]*>La salida <strong>Ventilador<\/strong> no tiene declarado/);
    expect(html).toContain('<option value="sin_declarar" selected="">Sin declarar</option>');
  });

  it("aviso grave si el ventilador es un MOSFET con la potencia por debajo del 100 %", () => {
    const ventilador = { conmutador: "mosfet" as const, admite_pwm: true, pwm: true };
    const conPwm = formulario(renderComposicion({ ajustes: { ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: 60 }, composicion: declarada({ ventilador }) }));
    expect(conPwm).toMatch(/<p[^>]*role="note"[^>]*data-ventilador-pwm[^>]*>(?:<svg.*?<\/svg>)?<(?:div|span)[^>]*>El ventilador está declarado como <strong>MOSFET<\/strong> y recibe PWM de 25 kHz al 60 %/);
    expect(formulario(renderComposicion({ composicion: declarada({ ventilador }) }))).not.toContain("data-ventilador-pwm");
  });

  it("la potencia del ventilador se desactiva, con la explicación, si no admite PWM", () => {
    const html = render({ ajustes: { ...AJUSTES_DE_FABRICA, ventilador_potencia_pct: 60 }, composicion: declarada() });
    expect(html).toMatch(/<select id="ajuste-potencia-ventilador" name="ventilador_potencia_pct" disabled=""/);
    expect(html).toMatch(/data-potencia-sin-pwm[^>]*>(?:<svg.*?<\/svg>)?<(?:div|span)[^>]*>La potencia no se puede cambiar: el ventilador está declarado como <strong>relé<\/strong>/);
    const mosfet = render({ composicion: declarada({ ventilador: { conmutador: "mosfet", admite_pwm: true } }) });
    expect(mosfet).not.toMatch(/<select id="ajuste-potencia-ventilador"[^>]*disabled/);
    expect(mosfet).not.toContain("data-potencia-sin-pwm");
  });

  it("sin la capacidad, «Instalación» sigue como antes y «Composición» es de solo lectura", () => {
    const capacidades = [CAPACIDADES.ajustes, CAPACIDADES.polaridad, CAPACIDADES.ventilador_pwm];
    const html = render({ capacidades, composicion: declarada() });
    expect(html).toContain("data-polaridad");
    expect(html).not.toContain("data-composicion");
    expect(html).not.toMatch(/<select id="ajuste-potencia-ventilador"[^>]*disabled/);
    const sola = renderComposicion({ capacidades });
    expect(sola).toContain('data-sin-capacidad="composicion"');
    // Lo que lleva la caja lo enseñan las tablas «Salidas» y «Sensores» de la subsección; aquí, solo el formulario.
    expect(sola).not.toContain("data-tabla-composicion");
    expect(sola).not.toContain("data-composicion");
  });

  it("con la capacidad pero sin haberla podido leer, lo dice", () => {
    const html = renderComposicion();
    expect(html).toContain("data-sin-composicion");
    expect(html).not.toContain("data-composicion=");
  });
});
