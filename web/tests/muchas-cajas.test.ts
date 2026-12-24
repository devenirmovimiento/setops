// El escenario «muchas cajas» (simulador/muchas-cajas.ts y scripts/sembrar-muchas-cajas.ts): la
// definición de las 30 cajas y lo que deja su siembra en la base. Con tres horas de histórico,
// para que quepa en `npm test`; las 24 h de verdad las siembra tests/e2e/muchas-cajas.e2e.ts.

import { describe, expect, it } from "vitest";
import { BaseOcupada, HORAS_MAXIMAS, HORAS_POR_DEFECTO, leerHoras, sembrarMuchasCajas } from "../scripts/sembrar-muchas-cajas";
import { ESTACIONES_DEMOSTRACION } from "../scripts/sembrar";
import { EstacionSimulada, macDeNombre } from "../simulador/estacion-simulada";
import {
  CAJAS_MUCHAS_CAJAS,
  ZONAS_MUCHAS_CAJAS,
  consignasDeCaja,
  cultivoQueManda,
  direccionesMuchasCajas,
  opcionesSimuladorMuchasCajas,
  perfilDeCultivo,
  ponerEnEstado,
} from "../simulador/muchas-cajas";
import { validarNombre } from "../src/lib/api-estacion/nombre";
import { abrirBaseDeDatos } from "../src/lib/db";
import { listarEstaciones } from "../src/lib/estaciones";
import { estacionesPorZona, listarZonas } from "../src/lib/zonas";

const AHORA_S = Date.UTC(2026, 11, 10, 12, 0, 0) / 1000;
const ZONA = "Europe/Madrid";

describe("la definición del escenario", () => {
  it("son 30 cajas con nombre válido y distinto, una caída, una en pausa y varias con algo que atender", () => {
    expect(CAJAS_MUCHAS_CAJAS).toHaveLength(30);
    const nombres = CAJAS_MUCHAS_CAJAS.map((c) => c.nombre);
    expect(new Set(nombres).size).toBe(30);
    for (const n of nombres) expect(validarNombre(n), n).toEqual({ ok: true, nombre: n });
    const con = (estado: string) => CAJAS_MUCHAS_CAJAS.filter((c) => c.estado === estado).length;
    expect(con("caida")).toBe(1);
    expect(con("pausa")).toBe(1);
    expect(con("fuera-de-servicio")).toBe(1);
    expect(CAJAS_MUCHAS_CAJAS.filter((c) => !["normal", "pausa", "fuera-de-servicio"].includes(c.estado)).length).toBeGreaterThanOrEqual(5);
    // Varios cultivos por caja, y de las dos fases.
    expect(CAJAS_MUCHAS_CAJAS.filter((c) => c.cultivos.length >= 2).length).toBeGreaterThanOrEqual(20);
    const perfiles = new Set(CAJAS_MUCHAS_CAJAS.flatMap((c) => c.cultivos.map(perfilDeCultivo)));
    expect(perfiles.has("predefinido:incubacion")).toBe(true);
    expect(perfiles.size).toBeGreaterThanOrEqual(6);
  });

  it("no pisa las cajas ni los puertos de la demo", () => {
    const direcciones = Object.values(direccionesMuchasCajas());
    expect(new Set(direcciones).size).toBe(30);
    for (const d of ESTACIONES_DEMOSTRACION) {
      expect(direcciones).not.toContain(d.direccion);
      expect(CAJAS_MUCHAS_CAJAS.map((c) => c.nombre)).not.toContain(d.nombre);
    }
  });

  it("cada caja queda con las consignas de la fase del cultivo que manda, y en su estado", () => {
    const fruct = CAJAS_MUCHAS_CAJAS.find((c) => c.nombre === "fruct-b-01")!;
    expect(cultivoQueManda(fruct)).toEqual({ especie: "shiitake", dias: 85 });
    const sim = new EstacionSimulada(opcionesSimuladorMuchasCajas(fruct));
    const fabrica = structuredClone(sim.consignas);
    expect(consignasDeCaja(fruct, fabrica).tiempos_maximos).toEqual(fabrica.tiempos_maximos);
    expect(consignasDeCaja(fruct, fabrica).temperatura).not.toEqual(fabrica.temperatura);
    const vacia = CAJAS_MUCHAS_CAJAS.find((c) => c.nombre === "lab-04")!;
    expect(consignasDeCaja(vacia, fabrica)).toBe(fabrica);

    const pausa = CAJAS_MUCHAS_CAJAS.find((c) => c.estado === "pausa")!;
    const enPausa = new EstacionSimulada(opcionesSimuladorMuchasCajas(pausa));
    ponerEnEstado(enPausa, pausa);
    expect(enPausa.pausa().activa).toBe(true);
    const fuera = CAJAS_MUCHAS_CAJAS.find((c) => c.estado === "fuera-de-servicio")!;
    expect(new EstacionSimulada(opcionesSimuladorMuchasCajas(fuera)).fueraDeServicio).toBe(true);
    const sinCo2 = CAJAS_MUCHAS_CAJAS.find((c) => c.estado === "fallo-co2")!;
    expect(opcionesSimuladorMuchasCajas(sinCo2).fallos).toEqual(["scd40"]);
    expect(opcionesSimuladorMuchasCajas(sinCo2, false).fallos).toBeUndefined();
  });
});

describe("leerHoras", () => {
  it("valida las horas pedidas", () => {
    expect(leerHoras(undefined)).toBe(HORAS_POR_DEFECTO);
    expect(leerHoras("6")).toBe(6);
    for (const mal of ["0", "-1", "2.5", "x", String(HORAS_MAXIMAS + 1)]) expect(() => leerHoras(mal)).toThrow(/--horas/);
  });
});

describe("la siembra del escenario", () => {
  const db = abrirBaseDeDatos(":memory:");
  const r = sembrarMuchasCajas(db, { horas: 3, ahora_s: AHORA_S, zona: ZONA });

  it("da de alta las 30 cajas con la MAC y la dirección de su simulador, y su histórico", () => {
    const estaciones = listarEstaciones(db);
    expect(estaciones).toHaveLength(30);
    const direcciones = direccionesMuchasCajas();
    for (const e of estaciones) {
      expect(e.mac).toBe(macDeNombre(e.nombre));
      expect(e.direccion).toBe(direcciones[e.nombre]);
    }
    for (const e of r.estaciones) {
      // La caída lo está desde el principio de un histórico tan corto: solo su primer minuto.
      expect(e.lecturas, e.nombre).toBe(e.estado === "caida" ? 1 : 3 * 60);
      expect(e.horas, e.nombre).toBeGreaterThan(0);
    }
  });

  it("deja las cuatro zonas en el orden de las salas y cada caja en la suya, menos la recién montada", () => {
    expect(listarZonas(db).map((z) => z.nombre)).toEqual([...ZONAS_MUCHAS_CAJAS]);
    expect(ZONAS_MUCHAS_CAJAS).toHaveLength(4);
    const grupos = estacionesPorZona(db);
    expect(grupos.map((g) => [g.zona?.nombre ?? null, g.estaciones.length])).toEqual([
      ["Sala de incubación", 8],
      ["Fructificación A (gírgolas)", 10],
      ["Fructificación B (shiitake y melena)", 8],
      ["Laboratorio", 3],
      [null, 1],
    ]);
    expect(grupos.at(-1)!.estaciones.map((e) => e.nombre)).toEqual(["lab-04"]);
    for (const g of grupos) {
      for (const e of g.estaciones) expect(CAJAS_MUCHAS_CAJAS.find((c) => c.nombre === e.nombre)!.zona, e.nombre).toBe(g.zona?.nombre ?? null);
    }
  });

  it("deja los cultivos en curso, cada uno en su fase y con uno que manda por caja", () => {
    const esperados = CAJAS_MUCHAS_CAJAS.reduce((n, c) => n + c.cultivos.length, 0);
    expect(r.cultivos).toBe(esperados);
    const mandan = db.prepare("SELECT COUNT(*) AS n, COUNT(DISTINCT estacion_id) AS cajas FROM cultivos WHERE manda = 1").get() as { n: number; cajas: number };
    const conCultivos = CAJAS_MUCHAS_CAJAS.filter((c) => c.cultivos.length > 0).length;
    expect([Number(mandan.n), Number(mandan.cajas)]).toEqual([conCultivos, conCultivos]);
    const fases = db
      .prepare("SELECT fase, COUNT(*) AS n FROM programaciones WHERE estado = 'aplicada' GROUP BY fase")
      .all() as { fase: string; n: number }[];
    const porFase = Object.fromEntries(fases.map((f) => [f.fase, Number(f.n)]));
    expect(porFase["Fructificación"]).toBeGreaterThan(20);
    expect((porFase["Incubación"] ?? 0) + (porFase["Incubación y pardeado"] ?? 0)).toBeGreaterThan(20);
    // Ninguno se queda con una fase por aplicar que ya tocaba.
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM programaciones WHERE estado = 'pendiente' AND cuando <= ?").get(AHORA_S) as { n: number };
    expect(Number(n)).toBe(0);
    const { cosechas } = db.prepare("SELECT COUNT(*) AS cosechas FROM anotaciones WHERE tipo = 'cosecha'").get() as { cosechas: number };
    expect(Number(cosechas)).toBeGreaterThan(10);
  });

  it("deja tareas vencidas, para hoy y futuras, y las alertas de las cajas con algo que atender", () => {
    expect(r.tareas).toBeGreaterThan(50);
    const hoy = db.prepare("SELECT COUNT(*) AS n FROM tareas WHERE vence < ? AND hecha_en IS NULL").get(AHORA_S - 86_400) as { n: number };
    expect(Number(hoy.n)).toBeGreaterThanOrEqual(2);

    const activas = db
      .prepare("SELECT e.nombre, a.regla, a.clave FROM alertas a JOIN estaciones e ON e.id = a.estacion_id WHERE a.estado = 'activa' ORDER BY a.regla, a.clave")
      .all() as { nombre: string; regla: string; clave: string }[];
    expect(activas.length).toBe(r.alertas);
    const de = (nombre: string) => activas.filter((a) => a.nombre === nombre).map((a) => `${a.regla}:${a.clave}`);
    expect(de("fruct-a-06")).toEqual(["desconectada:"]);
    expect(de("incubacion-03")).toEqual(["fallo_sensor:scd40"]);
    expect(de("fruct-b-07")).toEqual(["fallo_sensor:sht45"]);
    expect(de("fruct-b-04")).toEqual(["fallo_sensor:deposito"]);
    expect(de("fruct-a-03")).toEqual(["fallo_sensor:atomizador_a", "fallo_sensor:atomizador_b"]);
    expect(de("fruct-a-08")).toContain("humedad:");
    // Ni la que está en pausa ni la que está fuera de servicio avisan.
    expect(de("incubacion-06")).toEqual([]);
    expect(de("lab-02")).toEqual([]);
    expect(r.cajasConAlerta).toBeGreaterThanOrEqual(6);
    // Y sus eventos: la caída y la pausa.
    const tipos = (db.prepare("SELECT DISTINCT tipo FROM eventos").all() as { tipo: string }[]).map((e) => e.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["alta", "desconexion", "fallo_sensor_inicio", "pausa"]));
  });

  it("se niega a sembrar en una base que ya tiene estaciones", () => {
    expect(() => sembrarMuchasCajas(db, { horas: 1, ahora_s: AHORA_S, zona: ZONA })).toThrow(BaseOcupada);
  });
});
