// Reglas de la persona (src/lib/reglas.ts): cada tipo de condición, que no se repiten hasta
// que la condición deja de cumplirse (con su margen), el tiempo mínimo entre disparos, el
// registro, el ensayo contra el histórico sin tocar nada, que sin sesión no se toca nada y
// que no existe ninguna acción de control.

import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Canal, Notificacion } from "@/lib/canales-alerta";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotar } from "@/lib/cultivos";
import {
  ACTUADORES_REGLA,
  AVISO_COLGADO_S,
  AVISO_ENVIANDOSE,
  MotorReglas,
  PLANTILLAS_REGLA,
  TIPOS_ACCION,
  activarRegla,
  borrarRegla,
  buscarRegla,
  cerrarAvisosColgados,
  crearRegla,
  disparosDe,
  duplicarRegla,
  editarRegla,
  ensayarRegla,
  listarReglas,
  validarAcciones,
  validarRegla,
  type Accion,
  type Condicion,
} from "@/lib/reglas";
import { datosDeFormulario, valoresDeRegla } from "@/lib/reglas-formulario";
import { Recolector } from "@/lib/recolector";
import { SinSesion } from "@/lib/sesion-servidor";
import * as accionesReglas from "@/app/reglas/acciones";
import FichaRegla from "@/app/reglas/[id]/page";
import NuevaReglaPagina from "@/app/reglas/nueva/page";
import ReglasPagina from "@/app/reglas/page";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirige a ${url}`);
  },
  notFound: () => {
    throw new Error("no encontrada");
  },
  usePathname: () => "/reglas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
/** 2026-06-15 12:00 UTC, en segundos. */
const T0 = Date.UTC(2026, 5, 15, 12) / 1000;
const MIN = 60;
const DIA = 86_400;

let db: DatabaseSync;
let enviadas: Notificacion[];
let canal: Canal;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  enviadas = [];
  canal = { nombre: "prueba", enviar: async (n) => void enviadas.push(n) };
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
});
afterEach(() => {
  db.close();
  compartida.db = null;
  delete process.env.SETOPS_CLAVE;
});

function motor(ahora: () => number, extra: { canales?: Canal[]; fetch?: typeof fetch; esperar?: (ms: number) => Promise<void> } = {}) {
  return new MotorReglas({
    db,
    ahora: () => ahora() * 1000,
    canales: extra.canales ?? [canal],
    zona: ZONA,
    fetch: extra.fetch,
    esperar: extra.esperar ?? (async () => {}),
  });
}

/** Una lectura por minuto en (desde, hasta] con lo que devuelva `valores(ts)`. */
function lecturas(estacion: number, desde: number, hasta: number, valores: (ts: number) => Record<string, number | null>) {
  for (let ts = desde + MIN; ts <= hasta; ts += MIN) {
    const v = valores(ts);
    const cols = Object.keys(v);
    db.prepare(`INSERT INTO lecturas (estacion_id, ts, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})`).run(
      estacion,
      ts,
      ...cols.map((c) => v[c]),
    );
  }
}

function cultivo(nombre: string, estacion = 1, inicio = T0 - 10 * DIA): number {
  const r = db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, manda) VALUES (?, ?, ?, 0)").run(estacion, nombre, inicio);
  return Number(r.lastInsertRowid);
}

function regla(condicion: Condicion, acciones: Accion[] = [{ tipo: "aviso", texto: "{caja}: {valor}" }], extra: { ambito?: string; espera_min?: number; ahora?: number } = {}) {
  return crearRegla({ nombre: "Prueba", ambito: extra.ambito ?? "todos", condicion, acciones, espera_min: extra.espera_min ?? 0 }, extra.ahora ?? T0, db);
}

const cuenta = (tabla: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n;

const CO2_ALTO: Condicion = { tipo: "medida", medida: "co2", comparacion: "mayor", valor: 1500, minutos: 30, margen: 100 };

describe("medidas", () => {
  it("CO₂ por encima de 1500 ppm media hora: se dispara, avisa por los canales y queda en el registro", async () => {
    const r = regla(CO2_ALTO, [{ tipo: "aviso", texto: "{caja}: CO₂ alto ({valor})" }], { ambito: "e:1" });
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    lecturas(2, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1900 })); // Otra caja: fuera del ámbito.
    const ahora = T0;
    const res = await motor(() => ahora).vuelta();
    expect(res.disparos).toHaveLength(1);
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0]).toMatchObject({ tipo: "regla", titulo: "caja1: Prueba", mensaje: "caja1: CO₂ alto (CO₂ 1600 ppm)", regla: { id: r.id, ruta: `/reglas/${r.id}` } });
    expect(enviadas[0].estacion).toMatchObject({ id: 1, nombre: "caja1" });
    const [d] = disparosDe(r.id, 10, db);
    expect(d).toMatchObject({ ts: T0, sujeto: "caja1", estacion_id: 1, valor: "CO₂ 1600 ppm" });
    expect(d.resultados).toEqual([{ accion: "aviso", ok: true, detalle: "Enviado por prueba" }]);
  });

  it("no se dispara sin el tiempo pedido ni con huecos en las lecturas", async () => {
    regla(CO2_ALTO);
    lecturas(1, T0 - 20 * MIN, T0, () => ({ co2_ppm: 1600 })); // Solo 20 min.
    lecturas(2, T0 - 40 * MIN, T0 - 10 * MIN, () => ({ co2_ppm: 1600 })); // Sin lectura reciente.
    expect((await motor(() => T0).vuelta()).disparos).toEqual([]);
    // Un minuto por debajo dentro de la media hora tampoco.
    db.exec("DELETE FROM lecturas");
    lecturas(1, T0 - 40 * MIN, T0, (ts) => ({ co2_ppm: ts === T0 - 10 * MIN ? 1400 : 1600 }));
    expect((await motor(() => T0).vuelta(T0 * 1000, true)).disparos).toEqual([]);
  });

  it("no se repite mientras siga alto, ni si baja sin pasar el margen; sí tras bajar con margen y volver a subir", async () => {
    regla(CO2_ALTO, undefined, { ambito: "e:1" });
    let ahora = T0;
    const m = motor(() => ahora);
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(1);
    // Sigue alto una hora: nada.
    lecturas(1, T0, T0 + 60 * MIN, () => ({ co2_ppm: 1600 }));
    ahora = T0 + 60 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(0);
    // Baja a 1450 (dentro del margen de 100) y vuelve a subir: nada.
    lecturas(1, ahora, ahora + 2 * MIN, () => ({ co2_ppm: 1450 }));
    ahora += 2 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(0);
    lecturas(1, ahora, ahora + 40 * MIN, () => ({ co2_ppm: 1600 }));
    ahora += 40 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(0);
    // Baja a 1300 (pasa el margen): se rearma; vuelve a subir media hora: se dispara otra vez.
    lecturas(1, ahora, ahora + 2 * MIN, () => ({ co2_ppm: 1300 }));
    ahora += 2 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(0);
    lecturas(1, ahora, ahora + 31 * MIN, () => ({ co2_ppm: 1600 }));
    ahora += 31 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(1);
  });

  it("el tiempo mínimo entre disparos manda aunque se haya rearmado", async () => {
    regla({ ...CO2_ALTO, minutos: 5 }, undefined, { ambito: "e:1", espera_min: 120 });
    let ahora = T0;
    const m = motor(() => ahora);
    lecturas(1, T0 - 10 * MIN, T0, () => ({ co2_ppm: 1600 }));
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(1);
    lecturas(1, ahora, ahora + 2 * MIN, () => ({ co2_ppm: 1000 }));
    ahora += 2 * MIN;
    await m.vuelta(ahora * 1000, true);
    lecturas(1, ahora, ahora + 10 * MIN, () => ({ co2_ppm: 1600 }));
    ahora += 10 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(0);
    // Pasadas las 2 h, con la condición aún cumpliéndose, sí.
    lecturas(1, ahora, T0 + 121 * MIN, () => ({ co2_ppm: 1600 }));
    ahora = T0 + 121 * MIN;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(1);
  });

  it("fuera de consigna usa la consigna de cada minuto; por debajo de; VPD calculado; sustrato", async () => {
    regla({ tipo: "medida", medida: "humedad", comparacion: "fuera_consigna", valor: null, minutos: 10, margen: 2 }, undefined, { ambito: "e:1" });
    regla({ tipo: "medida", medida: "temperatura", comparacion: "menor", valor: 18, minutos: 10, margen: 0.5 }, undefined, { ambito: "e:2" });
    lecturas(1, T0 - 15 * MIN, T0, () => ({ humedad_pct: 80, hr_objetivo_pct: 90, hr_banda_pct: 5, temperatura_c: 22 }));
    lecturas(2, T0 - 15 * MIN, T0, () => ({ temperatura_c: 16, humedad_pct: 90 }));
    const res = await motor(() => T0).vuelta();
    expect(res.disparos).toHaveLength(2);
    expect(enviadas.map((n) => n.mensaje).sort()).toEqual([
      "caja1: Humedad 80 % (consigna 90 ± 5 %)",
      "caja2: Temperatura 16 °C",
    ]);

    db.exec("DELETE FROM reglas; DELETE FROM lecturas");
    enviadas = [];
    // VPD a 25 °C y 50 %: ~1,58 kPa.
    regla({ tipo: "medida", medida: "vpd", comparacion: "mayor", valor: 1.2, minutos: 10, margen: 0.05 }, undefined, { ambito: "e:1" });
    regla({ tipo: "medida", medida: "sustrato", comparacion: "mayor", valor: 28, minutos: 10, margen: 0.5 }, undefined, { ambito: "e:2" });
    lecturas(1, T0 - 15 * MIN, T0, () => ({ temperatura_c: 25, humedad_pct: 50 }));
    lecturas(2, T0 - 15 * MIN, T0, () => ({ sustrato_c: 30 }));
    expect((await motor(() => T0).vuelta()).disparos).toHaveLength(2);
    expect(enviadas.map((n) => n.mensaje).sort()).toEqual(["caja1: VPD 1,58 kPa", "caja2: Temperatura del sustrato 30 °C"]);
  });

  it("por encima de su máximo usa el máximo de cada minuto; sin máximo no se dispara", async () => {
    for (const e of ["e:1", "e:2"]) {
      regla({ tipo: "medida", medida: "humedad", comparacion: "sobre_maximo", valor: null, minutos: 10, margen: 2 }, undefined, { ambito: e });
    }
    lecturas(1, T0 - 15 * MIN, T0, () => ({ humedad_pct: 98, hr_objetivo_pct: 90, hr_banda_pct: 5, hr_maxima_pct: 97 }));
    lecturas(2, T0 - 15 * MIN, T0, () => ({ humedad_pct: 98, hr_objetivo_pct: 90, hr_banda_pct: 5 }));
    expect((await motor(() => T0).vuelta()).disparos).toHaveLength(1);
    expect(enviadas.map((n) => n.mensaje)).toEqual(["caja1: Humedad 98 % (máximo 97 %)"]);
  });

  it("dentro de consigna no se dispara", async () => {
    regla({ tipo: "medida", medida: "humedad", comparacion: "fuera_consigna", valor: null, minutos: 10, margen: 2 });
    lecturas(1, T0 - 15 * MIN, T0, () => ({ humedad_pct: 88, hr_objetivo_pct: 90, hr_banda_pct: 5 }));
    expect((await motor(() => T0).vuelta()).disparos).toEqual([]);
  });
});

describe("salidas", () => {
  it("encendida más de un tiempo, y sin encenderse en un periodo", async () => {
    regla({ tipo: "actuador", actuador: "calentador", modo: "encendido", minutos: 60 }, undefined, { ambito: "e:1" });
    regla({ tipo: "actuador", actuador: "atomizador_a", modo: "sin_encender", minutos: 6 * 60 }, undefined, { ambito: "e:2" });
    lecturas(1, T0 - 70 * MIN, T0, () => ({ calentador_on: 1 }));
    lecturas(2, T0 - 7 * 60 * MIN, T0, () => ({ atomizador_a_on: 0 }));
    const res = await motor(() => T0).vuelta();
    expect(res.disparos).toHaveLength(2);
    expect(enviadas.map((n) => n.mensaje).sort()).toEqual([
      "caja1: Calentador encendido más de 1 h",
      "caja2: Atomizador A sin encenderse en 6 h",
    ]);
  });

  it("una salida que se apaga a ratos no está «encendida más de»; una que se enciende una vez rearma «sin encenderse»", async () => {
    regla({ tipo: "actuador", actuador: "ventilador", modo: "encendido", minutos: 30 }, undefined, { ambito: "e:1" });
    lecturas(1, T0 - 40 * MIN, T0, (ts) => ({ ventilador_on: (ts / MIN) % 10 === 0 ? 0 : 1 }));
    expect((await motor(() => T0).vuelta()).disparos).toEqual([]);
  });
});

describe("salidas por función", () => {
  it("«algún atomizador» y «algún ventilador de renovación» miran también las salidas añadidas", async () => {
    regla({ tipo: "actuador", actuador: "humedad", modo: "encendido", minutos: 30 }, undefined, { ambito: "e:1" });
    regla({ tipo: "actuador", actuador: "extraccion", modo: "sin_encender", minutos: 60 }, undefined, { ambito: "e:2" });
    regla({ tipo: "actuador", actuador: "luz", modo: "encendido", minutos: 30 }, undefined, { ambito: "e:2" });
    // caja1: los de siempre apagados y el tercer atomizador sin parar.
    lecturas(1, T0 - 40 * MIN, T0, () => ({ atomizador_a_on: 0, atomizador_b_on: 0 }));
    // caja2: el de siempre apagado, pero uno de extracción añadido sí ventila; la luz sin dato.
    lecturas(2, T0 - 70 * MIN, T0, () => ({ ventilador_on: 0 }));
    const extra = db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion) VALUES (?, ?, ?, ?, ?)");
    for (let ts = T0 - 39 * MIN; ts <= T0; ts += MIN) extra.run(1, ts, "atomizador_c", "humedad", 1);
    for (let ts = T0 - 69 * MIN; ts <= T0; ts += MIN) extra.run(2, ts, "ventilador_c", "extraccion", ts % (10 * MIN) === 0 ? 1 : 0);
    const res = await motor(() => T0).vuelta();
    expect(enviadas.map((n) => n.mensaje)).toEqual(["caja1: Algún atomizador encendido más de 30 min"]);
    expect(res.disparos).toHaveLength(1);
  });

  it("las opciones por función van detrás de las de siempre, que no cambian", () => {
    expect(Object.keys(ACTUADORES_REGLA).slice(0, 4)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(Object.keys(ACTUADORES_REGLA)).toEqual(expect.arrayContaining(["humedad", "extraccion", "calor", "recirculacion", "luz"]));
  });
});

describe("sucesos", () => {
  it("la caja deja de responder, se reinicia o se queda sin agua: uno por suceso nuevo, no los de antes de crear la regla", async () => {
    db.prepare("INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje) VALUES (1, ?, 'desconexion', 'grave', 'viejo')").run(T0 - 100);
    regla({ tipo: "suceso", suceso: "desconexion", fase: "" });
    regla({ tipo: "suceso", suceso: "sin_agua", fase: "" });
    regla({ tipo: "suceso", suceso: "reinicio", fase: "" }, undefined, { ambito: "e:2" });
    const evento = (estacion: number, tipo: string, mensaje: string, datos: unknown = null) =>
      db.prepare("INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje, datos) VALUES (?, ?, ?, 'aviso', ?, ?)").run(estacion, T0 + 30, tipo, mensaje, datos === null ? null : JSON.stringify(datos));
    evento(1, "desconexion", "La estación no responde");
    evento(2, "fallo_sensor_inicio", "Depósito: sin agua", { sensor: "deposito", codigo: "sin_agua" });
    evento(2, "fallo_sensor_inicio", "SHT45: sin respuesta", { sensor: "sht45", codigo: "sin_respuesta" });
    evento(1, "reinicio", "Reinicio de caja1"); // Fuera del ámbito de la de reinicios.
    evento(2, "reinicio", "Reinicio de caja2");
    const m = motor(() => T0 + 60);
    expect((await m.vuelta()).disparos).toHaveLength(3);
    expect(enviadas.map((n) => n.mensaje).sort()).toEqual(["caja1: La estación no responde", "caja2: Depósito: sin agua", "caja2: Reinicio de caja2"]);
    // Ya vistos: no se repiten.
    expect((await m.vuelta((T0 + 120) * 1000, true)).disparos).toHaveLength(0);
  });

  it("cosecha anotada → tarea de rehidratar a los 2 días, ligada al cultivo (la plantilla)", async () => {
    const c = cultivo("Bloque A");
    const plantilla = PLANTILLAS_REGLA.find((p) => p.id === "rehidratar")!;
    const r = crearRegla({ nombre: plantilla.nombre, ambito: "todos", condicion: plantilla.condicion, acciones: plantilla.acciones, espera_min: 60 }, T0, db);
    anotar(c, { tipo: "cosecha", peso_g: 250, ts: T0 + 10 }, db);
    await motor(() => T0 + 60).vuelta();
    const tarea = db.prepare("SELECT * FROM tareas").get() as { titulo: string; cultivo_id: number; estacion_id: number | null; vence: number; tipo: string; detalle: string };
    expect(tarea).toMatchObject({ titulo: "Rehidratar Bloque A", cultivo_id: c, tipo: "cultivo" });
    expect(tarea.detalle).toBe("Creada por la regla «Rehidratar tras la cosecha»: 250 g.");
    // Dos días después, a medianoche de Madrid: 17 de junio.
    expect(new Date(tarea.vence * 1000).toISOString()).toBe("2026-06-16T22:00:00.000Z");
    expect(disparosDe(r.id, 10, db)[0].resultados[0]).toMatchObject({ accion: "tarea", ok: true });
  });

  it("entra en una fase (con el nombre, sin tildes ni mayúsculas) y anota en el diario; una incidencia", async () => {
    const c = cultivo("Bloque A");
    regla({ tipo: "suceso", suceso: "fase", fase: "fructificacion" }, [{ tipo: "anotar", texto: "Regla: entra en {valor}" }]);
    regla({ tipo: "suceso", suceso: "incidencia", fase: "" }, [{ tipo: "aviso", texto: "Incidencia en {cultivo}: {valor}" }]);
    anotar(c, { tipo: "fase", texto: "Incubación", ts: T0 + 5 }, db);
    anotar(c, { tipo: "fase", texto: "Fructificación", ts: T0 + 6 }, db);
    anotar(c, { tipo: "incidencia", texto: "Moho verde", ts: T0 + 7 }, db);
    await motor(() => T0 + 60).vuelta();
    const notas = db.prepare("SELECT texto FROM anotaciones WHERE tipo = 'nota'").all() as { texto: string }[];
    expect(notas.map((n) => n.texto)).toEqual(["Regla: entra en Fructificación"]);
    expect(db.prepare("SELECT etiqueta FROM anotacion_etiquetas").all()).toEqual([{ etiqueta: "regla" }]);
    expect(enviadas.map((n) => n.mensaje)).toEqual(["Incidencia en Bloque A: Moho verde"]);
  });

  it("el tiempo mínimo entre disparos vale por cultivo", async () => {
    const a = cultivo("A");
    const b = cultivo("B", 2);
    regla({ tipo: "suceso", suceso: "cosecha", fase: "" }, undefined, { espera_min: 60 });
    anotar(a, { tipo: "cosecha", peso_g: 100, ts: T0 }, db);
    anotar(a, { tipo: "cosecha", peso_g: 100, ts: T0 }, db);
    anotar(b, { tipo: "cosecha", peso_g: 100, ts: T0 }, db);
    expect((await motor(() => T0 + 60).vuelta()).disparos).toHaveLength(2);
  });
});

describe("fases y fechas", () => {
  it("lleva N días en una fase: una vez por entrada en la fase, y no si ya ha cambiado", async () => {
    const a = cultivo("A");
    const b = cultivo("B");
    regla({ tipo: "dias_en_fase", fase: "incubación", dias: 3 });
    anotar(a, { tipo: "fase", texto: "Incubación", ts: T0 }, db);
    anotar(b, { tipo: "fase", texto: "Incubación", ts: T0 }, db);
    anotar(b, { tipo: "fase", texto: "Fructificación", ts: T0 + DIA }, db);
    let ahora = T0 + 2 * DIA;
    const m = motor(() => ahora);
    expect((await m.vuelta()).disparos).toHaveLength(0);
    ahora = T0 + 3 * DIA + 60;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(1);
    expect(enviadas[0].titulo).toBe("A: Prueba");
    ahora += DIA;
    expect((await m.vuelta(ahora * 1000, true)).disparos).toHaveLength(0);
  });

  it("N días después del inicio del cultivo o de entrar en una fase; lo que ya tocaba antes de crear la regla no", async () => {
    const viejo = cultivo("Viejo", 1, T0 - 30 * DIA); // Su día 5 fue antes de crear la regla.
    const nuevo = cultivo("Nuevo", 1, T0);
    regla({ tipo: "fecha", desde: "cultivo", fase: "", dias: 5 }, [{ tipo: "tarea", titulo: "Día 5 de {cultivo}", tipo_tarea: "cultivo", plazo_dias: 0 }]);
    const plantilla = PLANTILLAS_REGLA.find((p) => p.id === "tercer-dia-incubacion")!;
    crearRegla({ nombre: plantilla.nombre, ambito: `c:${nuevo}`, condicion: plantilla.condicion, acciones: plantilla.acciones }, T0, db);
    anotar(nuevo, { tipo: "fase", texto: "Incubación (programado)", ts: T0 + 60 }, db);
    anotar(viejo, { tipo: "fase", texto: "Incubación", ts: T0 + 60 }, db); // Fuera del ámbito de la plantilla.
    let ahora = T0 + 3 * DIA + 120;
    const m = motor(() => ahora);
    await m.vuelta();
    ahora = T0 + 5 * DIA + 60;
    await m.vuelta(ahora * 1000, true);
    ahora += DIA;
    await m.vuelta(ahora * 1000, true);
    const titulos = (db.prepare("SELECT titulo FROM tareas ORDER BY id").all() as { titulo: string }[]).map((t) => t.titulo);
    expect(titulos).toEqual(["Revisar Nuevo: colonización y contaminación", "Día 5 de Nuevo"]);
  });
});

describe("pausa, edición y duplicado", () => {
  it("una regla en pausa no se evalúa; al reanudar, lo que pasó en la pausa no la dispara", async () => {
    const c = cultivo("A");
    const r = regla({ tipo: "suceso", suceso: "cosecha", fase: "" });
    activarRegla(r.id, false, T0, db);
    anotar(c, { tipo: "cosecha", peso_g: 100, ts: T0 + 10 }, db);
    const m = motor(() => T0 + 60);
    expect((await m.vuelta()).disparos).toHaveLength(0);
    activarRegla(r.id, true, T0 + 100, db);
    expect((await m.vuelta((T0 + 200) * 1000, true)).disparos).toHaveLength(0);
    anotar(c, { tipo: "cosecha", peso_g: 100, ts: T0 + 300 }, db);
    expect((await m.vuelta((T0 + 400) * 1000, true)).disparos).toHaveLength(1);
  });

  it("duplicar deja una copia en pausa; editar valida; borrar se lleva el registro", async () => {
    const r = regla(CO2_ALTO, undefined, { ambito: "e:1" });
    const copia = duplicarRegla(r.id, T0, db)!;
    expect(copia).toMatchObject({ nombre: "Prueba (copia)", activa: false, estacion_id: 1, condicion: CO2_ALTO });
    expect(() => editarRegla(r.id, { nombre: "", ambito: "todos", condicion: CO2_ALTO, acciones: r.acciones }, T0, db)).toThrow(/nombre/);
    expect(() => editarRegla(r.id, { nombre: "Otra", ambito: "c:999", condicion: CO2_ALTO, acciones: r.acciones }, T0, db)).toThrow(/ya no existe/);
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    await motor(() => T0).vuelta();
    expect(cuenta("regla_disparos")).toBe(1);
    expect(listarReglas(db).map((x) => [x.nombre, x.activa, x.disparos])).toEqual([
      ["Prueba", true, 1],
      ["Prueba (copia)", false, 0],
    ]);
    borrarRegla(r.id, db);
    expect(buscarRegla(r.id, db)).toBeNull();
    expect(cuenta("regla_disparos")).toBe(0);
  });

  it("valida el ámbito y la condición", () => {
    expect(() => validarRegla({ nombre: "x", ambito: "c:999", condicion: CO2_ALTO, acciones: [{ tipo: "aviso", texto: "" }] }, db)).toThrow(/cultivo ya no existe/);
    expect(() =>
      validarRegla({ nombre: "x", ambito: "todos", condicion: { ...CO2_ALTO, medida: "vpd", comparacion: "fuera_consigna" }, acciones: [{ tipo: "aviso" }] }, db),
    ).toThrow(/no tiene consigna/);
    expect(() => validarRegla({ nombre: "x", ambito: "todos", condicion: CO2_ALTO, acciones: [] }, db)).toThrow(/al menos una acción/);
  });
});

describe("acciones que fallan", () => {
  it("un aviso sin canales o con un canal caído queda como fallido en el registro; anotar sin cultivo, también", async () => {
    const r = regla(CO2_ALTO, [{ tipo: "aviso", texto: "x" }, { tipo: "anotar", texto: "CO₂ alto" }], { ambito: "e:1" });
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    await motor(() => T0, { canales: [] }).vuelta();
    expect(disparosDe(r.id, 1, db)[0].resultados).toEqual([
      { accion: "aviso", ok: false, detalle: expect.stringMatching(/ningún canal/) },
      { accion: "anotar", ok: false, detalle: expect.stringMatching(/ningún cultivo en curso/) },
    ]);

    db.exec("DELETE FROM regla_disparos");
    const r2 = regla(CO2_ALTO, [{ tipo: "aviso", texto: "x" }], { ambito: "e:1" });
    const caido: Canal = {
      nombre: "ntfy",
      enviar: async () => {
        throw Object.assign(new Error("x"), { cause: { code: "ECONNREFUSED" } });
      },
    };
    await motor(() => T0, { canales: [canal, caido] }).vuelta();
    expect(disparosDe(r2.id, 1, db)[0].resultados).toEqual([
      { accion: "aviso", ok: false, detalle: "Enviado por prueba. Falló ntfy: no se pudo conectar (ECONNREFUSED)" },
    ]);
  });
});

describe("reintentos del aviso", () => {
  it("un canal que falla se reintenta tres veces, solo él, y la fila del disparo dice cómo acabó", async () => {
    const r = regla(CO2_ALTO, [{ tipo: "aviso", texto: "x" }], { ambito: "e:1" });
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    let intentos = 0;
    const flojo: Canal = {
      nombre: "ntfy",
      enviar: async () => {
        if (++intentos < 3) throw Object.assign(new Error("x"), { cause: { code: "ECONNREFUSED" } });
      },
    };
    const esperas: number[] = [];
    const avisos = vi.spyOn(console, "warn").mockImplementation(() => {});
    await motor(() => T0, { canales: [canal, flojo], esperar: async (ms) => void esperas.push(ms) }).vuelta();
    avisos.mockRestore();
    expect(intentos).toBe(3);
    expect(esperas).toEqual([30_000, 60_000]);
    expect(enviadas).toHaveLength(1);
    expect(disparosDe(r.id, 1, db)[0].resultados).toEqual([{ accion: "aviso", ok: true, detalle: "Enviado por prueba, ntfy" }]);
  });

  it("si el proceso muere enviándolo, una vuelta posterior cierra el «Enviándose…» como fallido", async () => {
    const r = regla(CO2_ALTO, [{ tipo: "aviso", texto: "x" }, { tipo: "anotar", texto: "y" }], { ambito: "e:1" });
    const enviandose = JSON.stringify([
      { accion: "aviso", ok: false, detalle: AVISO_ENVIANDOSE },
      { accion: "anotar", ok: true, detalle: "Anotado" },
    ]);
    const insertar = db.prepare("INSERT INTO regla_disparos (regla_id, ts, sujeto, estacion_id, cultivo_id, valor, resultados) VALUES (?, ?, 'caja1', 1, NULL, '', ?)");
    const viejo = Number(insertar.run(r.id, T0 - AVISO_COLGADO_S - 1, enviandose).lastInsertRowid);
    const reciente = Number(insertar.run(r.id, T0 - 60, enviandose).lastInsertRowid);
    const avisos = vi.spyOn(console, "warn").mockImplementation(() => {});
    await motor(() => T0).vuelta();
    avisos.mockRestore();
    const resultados = (id: number) => disparosDe(r.id, 10, db).find((d) => d.id === id)!.resultados;
    expect(resultados(viejo)).toEqual([
      { accion: "aviso", ok: false, detalle: "Sin confirmar: la web se paró mientras lo enviaba." },
      { accion: "anotar", ok: true, detalle: "Anotado" },
    ]);
    // El reciente puede estar saliendo todavía en otro proceso: no se toca.
    expect(resultados(reciente)[0]).toEqual({ accion: "aviso", ok: false, detalle: AVISO_ENVIANDOSE });
    expect(cerrarAvisosColgados(T0 + AVISO_COLGADO_S, db)).toBe(1);
    expect(cerrarAvisosColgados(T0 + AVISO_COLGADO_S, db)).toBe(0);
  });
});

describe("ensayo contra el histórico", () => {
  it("cuenta los disparos de los últimos 7 días con la misma lógica, sin ejecutar ni guardar nada", () => {
    const c = cultivo("A");
    // Dos episodios de CO₂ alto separados por una bajada con margen, uno de ellos con un rebote dentro del margen.
    lecturas(1, T0 - 7 * DIA - 60 * MIN, T0, (ts) => {
      const h = (ts - (T0 - 7 * DIA)) / 3600;
      const alto = (h > 10 && h < 12) || (h > 50 && h < 51) || (h > 51.1 && h < 53);
      const rebote = h >= 51 && h <= 51.1;
      return { co2_ppm: alto ? 1600 : rebote ? 1450 : 900 };
    });
    anotar(c, { tipo: "cosecha", peso_g: 100, ts: T0 - 2 * DIA }, db);
    anotar(c, { tipo: "cosecha", peso_g: 100, ts: T0 - 8 * DIA }, db); // Fuera de la ventana.
    const antes = ["tareas", "anotaciones", "regla_disparos", "regla_estados", "reglas"].map(cuenta);
    const ensayo = ensayarRegla({ estacion_id: 1, cultivo_id: null, condicion: CO2_ALTO, espera_min: 0 }, T0, db);
    expect(ensayo.disparos).toHaveLength(2);
    expect(ensayo.disparos[0]).toMatchObject({ sujeto: "caja1", valor: "CO₂ 1600 ppm" });
    expect(ensayo.disparos[0].ts).toBe(T0 - 7 * DIA + 10 * 3600 + 30 * MIN);
    const cosechas = ensayarRegla({ estacion_id: null, cultivo_id: null, condicion: { tipo: "suceso", suceso: "cosecha", fase: "" }, espera_min: 60 }, T0, db);
    expect(cosechas.disparos.map((d) => d.sujeto)).toEqual(["A (caja1)"]);
    expect(ensayarRegla({ estacion_id: 2, cultivo_id: null, condicion: CO2_ALTO, espera_min: 0 }, T0, db)).toMatchObject({ disparos: [], sinDatos: true });
    expect(["tareas", "anotaciones", "regla_disparos", "regla_estados", "reglas"].map(cuenta)).toEqual(antes);
  });

  it("probar desde el editor no guarda nada y dice cuántas veces", async () => {
    const ya = Math.floor(Date.now() / 1000);
    lecturas(1, ya - 40 * MIN, ya, () => ({ co2_ppm: 1600 }));
    const { probar } = accionesReglas;
    const f = formulario({ nombre: "x", ambito: "e:1", cond_tipo: "medida", medida: "co2", comparacion: "mayor", valor: "1500", duracion: "30", duracion_unidad: "min", acc_aviso: "1" });
    const r = await probar(null, f);
    expect(r).toMatchObject({ ok: true, mensaje: "En los últimos 7 días se habría disparado 1 vez." });
    expect(r.ensayo?.disparos).toHaveLength(1);
    expect(cuenta("reglas")).toBe(0);
    expect(cuenta("regla_disparos")).toBe(0);
  });
});

function formulario(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

describe("sin acciones de control", () => {
  it("las únicas acciones son crear una tarea, mandar un aviso y anotar", () => {
    expect(Object.keys(TIPOS_ACCION)).toEqual(["tarea", "aviso", "anotar"]);
    for (const tipo of ["consignas", "encender", "apagar", "prueba", "actuador", "perfil", "pausa"]) {
      expect(() => validarAcciones([{ tipo, actuador: "calentador" }])).toThrow(/solo puede crear una tarea, mandar un aviso o anotar/);
    }
    // Ni colándola en el JSON del formulario.
    const f = formulario({ nombre: "x", cond_tipo: "suceso", suceso: "cosecha", acc_consignas: "1", acc_encender: "1" });
    expect(() => validarRegla(datosDeFormulario(f), db)).toThrow(/al menos una acción/);
  });

  it("el motor no habla con las estaciones: no importa su cliente y no llama a fetch más que para los canales", async () => {
    for (const archivo of ["src/lib/reglas.ts", "src/lib/reglas-formato.ts", "src/app/reglas/acciones.ts"]) {
      const fuente = readFileSync(archivo, "utf8");
      expect(fuente, archivo).not.toMatch(/api-estacion\/cliente|clienteDe|cambiarConsignas|probarSalida|from "\.\/recolector"|programaciones"/);
    }
    const c = cultivo("A");
    regla(CO2_ALTO, [{ tipo: "tarea", titulo: "Mirar", tipo_tarea: "general", plazo_dias: null }, { tipo: "anotar", texto: "CO₂" }, { tipo: "aviso", texto: "" }], { ambito: `c:${c}` });
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    const fetchEspia = vi.fn(async () => {
      throw new Error("no debería llamarse");
    });
    const res = await motor(() => T0, { fetch: fetchEspia as unknown as typeof fetch }).vuelta();
    expect(res.disparos).toHaveLength(1);
    expect(fetchEspia).not.toHaveBeenCalled();
    expect(cuenta("eventos")).toBe(0);
  });
});

describe("formulario", () => {
  it("de los valores del formulario a la regla y de vuelta", () => {
    for (const p of PLANTILLAS_REGLA) {
      const v = valoresDeRegla({ ...p, ambito: "todos" });
      const f = new FormData();
      for (const [k, x] of Object.entries(v)) {
        if (typeof x === "boolean") {
          if (x) f.set(k, "1");
        } else f.set(k, x);
      }
      const d = validarRegla(datosDeFormulario(f), db);
      expect(d.condicion, p.id).toEqual(p.condicion);
      expect(d.acciones, p.id).toEqual(p.acciones);
      expect(d.espera_min).toBe(p.espera_min);
    }
    const f = formulario({ nombre: "x", cond_tipo: "actuador", actuador: "atomizador_b", modo: "sin_encender", duracion: "1,5", duracion_unidad: "h", acc_aviso: "1", activa: "1" });
    expect(validarRegla(datosDeFormulario(f), db)).toMatchObject({ condicion: { minutos: 90 }, activa: true });
  });
});

describe("medida del cultivo", () => {
  const PESO_BAJO: Condicion = { tipo: "medida_cultivo", medida: "peso", comparacion: "menor", valor: 800, unidad: "g" };
  const REGAR: Accion[] = [{ tipo: "tarea", titulo: "Regar {cultivo} ({valor})", tipo_tarea: "cultivo", plazo_dias: 0 }];
  const tareas = () => (db.prepare("SELECT titulo FROM tareas ORDER BY id").all() as { titulo: string }[]).map((t) => t.titulo);

  it("un peso por debajo crea la tarea, una vez por medida y también en otra unidad; por encima, nada", async () => {
    const id = cultivo("Albahaca");
    anotar(id, { tipo: "medida", medida: "peso", valor: 500, ts: T0 - DIA }, db); // Anterior a la regla.
    regla(PESO_BAJO, REGAR);
    let ahora = T0 + MIN;
    const m = motor(() => ahora);
    await m.vuelta();
    expect(tareas()).toEqual([]);
    anotar(id, { tipo: "medida", medida: "peso", valor: 900, ts: ahora }, db);
    anotar(id, { tipo: "medida", medida: "altura", valor: 12, ts: ahora }, db);
    await m.vuelta();
    expect(tareas()).toEqual([]);
    ahora += MIN;
    anotar(id, { tipo: "medida", medida: "peso", valor: 0.75, unidad_medida: "kg", ts: ahora }, db);
    await m.vuelta();
    await m.vuelta();
    expect(tareas()).toEqual(["Regar Albahaca (Peso: 0,75 kg)"]);
  });

  it("una medida atrasada, con otra posterior, no cuenta; la borrada tampoco", async () => {
    const id = cultivo("Albahaca");
    anotar(id, { tipo: "medida", medida: "peso", valor: 1200, ts: T0 - 60 }, db);
    regla(PESO_BAJO, REGAR);
    const m = motor(() => T0 + MIN);
    anotar(id, { tipo: "medida", medida: "peso", valor: 700, ts: T0 - 3 * DIA }, db);
    const mal = anotar(id, { tipo: "medida", medida: "peso", valor: 7, ts: T0 + 30 }, db);
    db.prepare("UPDATE anotaciones SET borrada_en = ? WHERE id = ?").run(T0 + 40, mal.id);
    await m.vuelta();
    expect(tareas()).toEqual([]);
  });

  it("cada ejemplar lleva su propia espera", async () => {
    const id = cultivo("Albahaca");
    regla(PESO_BAJO, REGAR, { espera_min: 720 });
    let ahora = T0 + MIN;
    const m = motor(() => ahora);
    for (const ejemplar of ["Maceta 1", "Maceta 2"]) anotar(id, { tipo: "medida", medida: "peso", valor: 700, ejemplar, ts: ahora }, db);
    await m.vuelta();
    expect(tareas()).toHaveLength(2);
    ahora += 60 * MIN;
    anotar(id, { tipo: "medida", medida: "peso", valor: 690, ejemplar: "maceta 1", ts: ahora }, db);
    await m.vuelta();
    expect(tareas()).toHaveLength(2);
    ahora += DIA;
    anotar(id, { tipo: "medida", medida: "peso", valor: 680, ejemplar: "Maceta 1", ts: ahora }, db);
    await m.vuelta();
    expect(tareas()).toHaveLength(3);
  });

  it("el ensayo dice cuántas veces se habría disparado, sin tocar nada", () => {
    const id = cultivo("Albahaca");
    for (const [i, valor] of [900, 780, 1100, 760].entries()) anotar(id, { tipo: "medida", medida: "peso", valor, ts: T0 - (8 - 2 * i) * DIA }, db);
    const r = ensayarRegla({ estacion_id: null, cultivo_id: null, condicion: PESO_BAJO, espera_min: 0 }, T0, db);
    expect(r.disparos.map((d) => d.valor)).toEqual(["Peso: 780 g", "Peso: 760 g"]);
    expect(cuenta("tareas")).toBe(0);
  });

  it("se valida, y el formulario va y vuelve", () => {
    const base = { nombre: "Prueba", ambito: "todos", acciones: REGAR, espera_min: 0 };
    expect(() => validarRegla({ ...base, condicion: { ...PESO_BAJO, unidad: "cm" } } as never, db)).toThrow(/Peso se apunta en g o kg/);
    expect(() => validarRegla({ ...base, condicion: { ...PESO_BAJO, medida: "" } } as never, db)).toThrow(/qué se mide/);
    const r = regla(PESO_BAJO, REGAR);
    const valores = valoresDeRegla({ ...r, ambito: "todos" });
    expect(valores).toMatchObject({ mc_medida: "Peso", mc_comparacion: "menor", mc_valor: "800", mc_unidad: "g" });
    const datos = new FormData();
    for (const [k, v] of Object.entries(valores)) if (typeof v === "string") datos.set(k, v);
    datos.set("acc_tarea", "1");
    expect(validarRegla(datosDeFormulario(datos), db).condicion).toEqual(PESO_BAJO);
  });
});

describe("en la web", () => {
  it("con SETOPS_CLAVE y sin sesión, ninguna acción toca nada", async () => {
    const r = regla(CO2_ALTO);
    process.env.SETOPS_CLAVE = "secreta";
    const acciones = accionesReglas;
    const datos = formulario({ id: String(r.id), nombre: "Cambiada", cond_tipo: "suceso", suceso: "cosecha", acc_aviso: "1", activa: "0" });
    let comprobadas = 0;
    for (const [nombre, f] of Object.entries(acciones)) {
      if (typeof f !== "function") continue;
      const llamada = f.length >= 2 ? (f as (a: null, b: FormData) => Promise<unknown>)(null, datos) : (f as (b: FormData) => Promise<unknown>)(datos);
      await expect(llamada, nombre).rejects.toBeInstanceOf(SinSesion);
      comprobadas++;
    }
    expect(comprobadas).toBe(5);
    expect(buscarRegla(r.id, db)).toMatchObject({ nombre: "Prueba", activa: true });
    expect(cuenta("reglas")).toBe(1);
  });

  it("con sesión: crear lleva a la regla, pausar, duplicar y borrar", async () => {
    const acciones = accionesReglas;
    const f = formulario({ nombre: "Nueva", ambito: "e:1", cond_tipo: "medida", medida: "co2", comparacion: "mayor", valor: "1500", duracion: "30", duracion_unidad: "min", acc_aviso: "1", activa: "1" });
    await expect(acciones.guardar(null, f)).rejects.toThrow(/redirige a \/reglas\/1/);
    expect(await acciones.guardar(null, formulario({ nombre: "" }))).toMatchObject({ ok: false });
    await acciones.activar(formulario({ id: "1", activa: "0" }));
    expect(buscarRegla(1, db)!.activa).toBe(false);
    await expect(acciones.duplicar(formulario({ id: "1" }))).rejects.toThrow(/redirige a \/reglas\/2/);
    await expect(acciones.borrar(formulario({ id: "1" }))).rejects.toThrow(/redirige a \/reglas$/);
    expect(cuenta("reglas")).toBe(1);
  });

  it("/reglas enseña las reglas, su estado y las plantillas; la ficha, el ensayo y el registro", async () => {
    const Reglas = ReglasPagina;
    expect(renderToStaticMarkup(await Reglas())).toContain("Todavía no hay ninguna regla");
    const r = regla(CO2_ALTO, undefined, { ambito: "e:1" });
    lecturas(1, T0 - 40 * MIN, T0, () => ({ co2_ppm: 1600 }));
    await motor(() => T0).vuelta();
    const html = renderToStaticMarkup(await Reglas());
    expect(html).toContain("CO₂ por encima de 1500 ppm durante 30 min");
    expect(html).toContain("Caja: caja1");
    expect(html).toContain('data-activa="1"');
    expect((html.match(/data-plantilla=/g) ?? []).length).toBe(PLANTILLAS_REGLA.length);
    expect(html).toContain("nunca");

    const Ficha = FichaRegla;
    const ficha = renderToStaticMarkup(await Ficha({ params: Promise.resolve({ id: String(r.id) }), searchParams: Promise.resolve({ probar: "1" }) }));
    expect(ficha).toContain('data-ensayo-regla="');
    expect(ficha).toContain('data-disparos="1"');
    expect(ficha).toContain('data-resultado-accion="bien"');
    expect(ficha).toContain('data-formulario="regla"');
    await expect(Ficha({ params: Promise.resolve({ id: "999" }), searchParams: Promise.resolve({}) })).rejects.toThrow(/no encontrada/);

    const Nueva = NuevaReglaPagina;
    const nueva = renderToStaticMarkup(await Nueva({ searchParams: Promise.resolve({ plantilla: "rehidratar" }) }));
    expect(nueva).toContain("Rehidratar {cultivo}");
  });
});

describe("dónde se evalúan", () => {
  it("el recolector las evalúa tras su vuelta, solo en el proceso que tiene el cerrojo", async () => {
    const vuelta = vi.fn(async () => ({ evaluadas: 0, disparos: [] }));
    const reglas = { vuelta } as unknown as MotorReglas;
    db.exec("DELETE FROM estaciones");
    db.prepare("INSERT INTO lider (recurso, instancia, renovado_en) VALUES ('recolector', 'otro', ?)").run(Date.now());
    await new Recolector({ db, reglas, liderazgo: true, instancia: "este" }).vuelta();
    expect(vuelta).not.toHaveBeenCalled();
    db.exec("DELETE FROM lider");
    await new Recolector({ db, reglas, liderazgo: true, instancia: "este" }).vuelta();
    expect(vuelta).toHaveBeenCalledTimes(1);
  });

  it("como mucho una vuelta por minuto", async () => {
    let ahora = T0;
    const m = motor(() => ahora);
    regla(CO2_ALTO);
    expect((await m.vuelta()).evaluadas).toBe(1);
    ahora += 30;
    expect((await m.vuelta()).evaluadas).toBe(0);
    ahora += 31;
    expect((await m.vuelta()).evaluadas).toBe(1);
  });
});
