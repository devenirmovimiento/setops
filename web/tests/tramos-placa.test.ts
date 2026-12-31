// Más de dos tramos al día en el ciclo de las consignas (firmware 0.51.0, capacidad `tramos`):
// `ciclo.tramos` de /api/funciones y `ciclo.extra` de /api/estado en la copia de las reglas del
// firmware (src/lib/api-estacion/funciones.ts), en el simulador, en el cliente y en el recolector.
// Los casos de las reglas son los de firmware/test/test_funciones.

import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, sinRafagas } from "@/lib/api-estacion/consignas";
import { CICLO_DE_FABRICA, combinarFunciones, extraDeLaPlaca, tramoDeLaPlaca, validarCiclo } from "@/lib/api-estacion/funciones";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { CAPACIDADES, type CicloPlaca, type Consignas, type FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { Recolector } from "@/lib/recolector";
import { zonaHoraria } from "@/lib/zona-horaria";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const DIA: Consignas = sinRafagas(CONSIGNAS_DE_FABRICA);
const BASE: FuncionesEstacion = {
  luz: { encender_min: 480, apagar_min: 1200 },
  recirculacion: { periodo_s: 1800, duracion_s: 120, con_niebla: true },
  rellenado: { max_s: 30, pausa_s: 1800, rellenados_dia_max: 4 },
  ciclo: { ...structuredClone(CICLO_DE_FABRICA), noche: structuredClone(DIA), tramos: [] },
};
const combinar = (ciclo: unknown, actual: FuncionesEstacion = BASE) => combinarFunciones(actual, { ciclo }, 900, DIA);
const campos = (r: ReturnType<typeof combinar>) => (r.ok ? [] : r.detalles.map((d) => d.campo));
/** Día 08:00, noche 20:00 y dos tramos de más: 23:30 (HR 80 %) y 12:00 (HR 60 %), desordenados. */
const DOS_TRAMOS = {
  activo: true,
  tramos: [
    { desde_min: 1410, consignas: { humedad: { objetivo_pct: 80 } } },
    { desde_min: 720, consignas: { humedad: { objetivo_pct: 60 } } },
  ],
};

describe("ciclo.tramos como en el firmware", () => {
  it("la lista se sustituye entera, queda ordenada y rige el que empezó el último", () => {
    const r = combinar(DOS_TRAMOS);
    if (!r.ok) throw new Error(JSON.stringify(r.detalles));
    const ciclo = r.funciones.ciclo!;
    expect(ciclo.tramos!.map((t) => t.desde_min)).toEqual([720, 1410]);
    expect(ciclo.tramos![0].consignas.humedad.objetivo_pct).toBe(60);
    // Lo que no se dijo, de las consignas de día.
    expect(ciclo.tramos![1].consignas).toEqual({ ...DIA, humedad: { ...DIA.humedad, objetivo_pct: 80 } });
    const extra = (min: number | null) => extraDeLaPlaca(ciclo, min);
    expect([480, 719, 720, 1199, 1200, 1409, 1410, 0, 479].map(extra)).toEqual([null, null, 0, 0, null, null, 1, 1, 1]);
    // El día y la noche de siempre dicen lo mismo que sin tramos.
    expect(tramoDeLaPlaca(ciclo, 720)).toBe("dia");
    expect(tramoDeLaPlaca(ciclo, 0)).toBe("noche");
    // Sin hora, con un minuto absurdo, con el ciclo apagado o sin ciclo: ninguno.
    expect([null, -1, 1440, 12.5].map(extra)).toEqual([null, null, null, null]);
    expect(extraDeLaPlaca({ ...ciclo, activo: false }, 800)).toBeNull();
    expect(extraDeLaPlaca(undefined, 800)).toBeNull();
    expect(extraDeLaPlaca({ ...ciclo, tramos: undefined }, 800)).toBeNull();
    // Una lista vacía los quita y deja el día y la noche como estaban.
    const sin = combinar({ tramos: [] }, r.funciones);
    expect(sin.ok && sin.funciones.ciclo).toEqual({ ...BASE.ciclo, activo: true });
  });

  it("cada tramo dura al menos 30 min y no hay más de cuatro", () => {
    expect(campos(combinar({ tramos: [{ desde_min: 509 }] }))).toEqual(["ciclo.tramos.0.desde_min"]);
    expect(campos(combinar({ tramos: [{ desde_min: 1171 }] }))).toEqual(["ciclo.tramos.0.desde_min"]);
    // Cruzando la medianoche, con el índice de la lista recibida.
    expect(campos(combinar({ tramos: [{ desde_min: 1430 }, { desde_min: 19 }] }))).toEqual(["ciclo.tramos.1.desde_min"]);
    const justo = combinar({ tramos: [{ desde_min: 510 }, { desde_min: 1170 }, { desde_min: 1430 }, { desde_min: 20 }] });
    expect(justo.ok && justo.funciones.ciclo!.tramos!.map((t) => t.desde_min)).toEqual([20, 510, 1170, 1430]);
    const cinco = combinar({ tramos: [60, 120, 180, 240, 300].map((desde_min) => ({ desde_min })) });
    expect(cinco).toMatchObject({ ok: false, detalles: [{ campo: "ciclo.tramos", motivo: "como mucho 4 tramos además del día y la noche" }] });
    // Con tramos de más, el día y la noche tampoco duran menos de 30 min; sin ellos, como siempre.
    expect(combinar({ noche_desde_min: 490 }).ok).toBe(true);
    expect(campos(combinar({ noche_desde_min: 490, tramos: [{ desde_min: 900 }] }))).toEqual(["ciclo.noche_desde_min"]);
    // Y mover el día encima de un tramo que ya está tampoco vale.
    const con = combinar({ tramos: [{ desde_min: 900 }] });
    if (!con.ok) throw new Error("no vale");
    expect(combinar({ dia_desde_min: 910 }, con.funciones)).toMatchObject({
      ok: false,
      detalles: [{ campo: "ciclo.tramos.0.desde_min", motivo: "cada tramo debe durar al menos 30 min: su inicio debe estar a esa distancia del de los demás" }],
    });
  });

  it("cada tramo se valida entero con las reglas de las consignas", () => {
    const con = (consignas: unknown) => campos(combinar({ tramos: [{ desde_min: 720, consignas }] }));
    expect(campos(combinar({ tramos: [{ desde_min: 720 }, { desde_min: 600, consignas: { temperatura: { objetivo_c: 35 } } }] }))).toEqual([
      "ciclo.tramos.1.consignas.temperatura.objetivo_c",
    ]);
    // Ningún límite cambia en un tramo.
    expect(con({ tiempos_maximos: { atomizadores_s: 601 } })).toEqual(["ciclo.tramos.0.consignas.tiempos_maximos.atomizadores_s"]);
    expect(con({ tiempos_maximos: { calentador_s: 1801 } })).toEqual(["ciclo.tramos.0.consignas.tiempos_maximos.calentador_s"]);
    expect(con({ humedad: { objetivo_pct: 90, banda_pct: 5, maxima_pct: 95 } })).toEqual(["ciclo.tramos.0.consignas.humedad.maxima_pct"]);
    expect(con({ humedad: { rafaga_s: 20 } })).toEqual(["ciclo.tramos.0.consignas.humedad.rafaga_s"]);
    expect(con(3)).toEqual(["ciclo.tramos.0.consignas"]);
    // Un campo de más, sin hora de inicio, con una que no existe o sin ser una lista.
    expect(campos(combinar({ tramos: [{ desde_min: 720, nombre: "siesta" }] }))).toEqual(["ciclo.tramos.0.nombre"]);
    expect(campos(combinar({ tramos: [{ consignas: {} }] }))).toEqual(["ciclo.tramos.0.desde_min"]);
    expect(campos(combinar({ tramos: [{ desde_min: 1440 }] }))).toEqual(["ciclo.tramos.0.desde_min"]);
    expect(campos(combinar({ tramos: [{ desde_min: 720.5 }] }))).toEqual(["ciclo.tramos.0.desde_min"]);
    expect(campos(combinar({ tramos: [7] }))).toEqual(["ciclo.tramos.0"]);
    expect(campos(combinar({ tramos: { desde_min: 720 } }))).toEqual(["ciclo.tramos"]);
    // validarCiclo sobre un grupo ya montado dice lo mismo.
    const ciclo: CicloPlaca = { ...BASE.ciclo!, tramos: [{ desde_min: 470, consignas: { ...DIA, humedad: { ...DIA.humedad, objetivo_pct: 90, banda_pct: 5, maxima_pct: 95 } } }] };
    expect(validarCiclo(ciclo).map((d) => d.campo)).toEqual(["ciclo.tramos.0.desde_min", "ciclo.tramos.0.consignas.humedad.maxima_pct"]);
  });

  it("sin la capacidad el grupo no lleva tramos y un PUT con ellos se rechaza", () => {
    const sinCapacidad: FuncionesEstacion = { ...BASE, ciclo: structuredClone(CICLO_DE_FABRICA) };
    expect(sinCapacidad.ciclo!.tramos).toBeUndefined();
    expect(combinar({ tramos: [] }, sinCapacidad)).toMatchObject({ ok: false, detalles: [{ campo: "ciclo.tramos", motivo: "campo desconocido" }] });
    const r = combinar({ activo: true }, sinCapacidad);
    expect(r.ok && "tramos" in r.funciones.ciclo!).toBe(false);
  });
});

describe("tramos de más en el simulador y en el cliente", () => {
  let sim: SimuladorEnMarcha;
  afterEach(async () => {
    await sim.parar();
  });
  const arrancar = async (opciones: { sinTramos?: boolean } = {}) => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto: 0, ...opciones });
    return new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 1, ciclo: true });
  };
  /** Las 00:00 de Madrid del 1 de diciembre de 2026 más esos minutos. */
  const aLas = (min: number) => sim.estacion.reloj.poner(horaDeLaWeb(Date.UTC(2026, 10, 30, 23, min), "Europe/Madrid"), sim.estacion.uptime_s);

  it("anuncia la capacidad, guarda los tramos y regula con el que rige, también cruzando la medianoche", async () => {
    const cliente = await arrancar();
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.tramos);
    expect((await cliente.funciones()).ciclo!.tramos).toEqual([]);
    const f = await cliente.cambiarFunciones({ ciclo: DOS_TRAMOS });
    expect(f.ciclo!.tramos!.map((t) => [t.desde_min, t.consignas.humedad.objetivo_pct])).toEqual([
      [720, 60],
      [1410, 80],
    ]);
    // Sin hora de pared rigen las de día, y lo dice.
    expect((await cliente.estado()).ciclo).toEqual({ activo: true, tramo: "dia", sin_hora: true, extra: null });
    expect((await cliente.consignas()).humedad.objetivo_pct).toBe(90);
    const visto: [string, number | null | undefined, number][] = [];
    for (const min of [600, 720, 1199, 1200, 1410, 0, 479, 480]) {
      aLas(min);
      const ciclo = (await cliente.estado()).ciclo!;
      expect(sim.estacion.consignasEnVigor()).toEqual(await cliente.consignas());
      visto.push([ciclo.tramo, ciclo.extra, (await cliente.consignas()).humedad.objetivo_pct]);
    }
    expect(visto).toEqual([
      ["dia", null, 90],
      ["dia", 0, 60],
      ["dia", 0, 60],
      ["noche", null, 90],
      ["noche", 1, 80],
      ["noche", 1, 80],
      ["noche", 1, 80],
      ["dia", null, 90],
    ]);
    // Con el ciclo apagado, las de día a cualquier hora.
    await cliente.cambiarFunciones({ ciclo: { activo: false } });
    aLas(800);
    expect((await cliente.estado()).ciclo).toEqual({ activo: false, tramo: "dia", sin_hora: false, extra: null });
    expect((await cliente.consignas()).humedad.objetivo_pct).toBe(90);
  });

  it("lo que no vale da 422 sin cambiar nada, y el reposo de la caja no llega a la pausa de ningún tramo", async () => {
    const cliente = await arrancar();
    await cliente.cambiarFunciones({ ciclo: DOS_TRAMOS });
    for (const [tramos, campo] of [
      [[{ desde_min: 490 }], "ciclo.tramos.0.desde_min"],
      [[{ desde_min: 600, consignas: { temperatura: { objetivo_c: 35 } } }], "ciclo.tramos.0.consignas.temperatura.objetivo_c"],
      // La pausa de un tramo no baja hasta el reposo de la niebla de la caja (90 s de fábrica).
      [[{ desde_min: 600, consignas: { tiempos_maximos: { pausa_s: 90 } } }], "ciclo.tramos.0.consignas.tiempos_maximos.pausa_s"],
    ] as const) {
      await expect(cliente.cambiarFunciones({ ciclo: { tramos: tramos as never } })).rejects.toMatchObject({
        codigo: "funcion_invalida",
        detalles: [expect.objectContaining({ campo })],
      });
    }
    expect((await cliente.funciones()).ciclo!.tramos!.map((t) => t.desde_min)).toEqual([720, 1410]);
    await cliente.cambiarFunciones({ ciclo: { tramos: [{ desde_min: 600, consignas: { tiempos_maximos: { pausa_s: 120 } } }] } });
    await expect(cliente.cambiarAjustes({ atomizadores_reposo_s: 120 })).rejects.toMatchObject({
      codigo: "ajuste_invalido",
      detalles: [{ campo: "atomizadores_reposo_s", motivo: "debe ser menor que tiempos_maximos.pausa_s de las consignas de cada tramo del ciclo (120)" }],
    });
    expect((await cliente.cambiarAjustes({ atomizadores_reposo_s: 119 })).atomizadores_reposo_s).toBe(119);
  });

  it("el grupo ciclo con sus seis consignas cabe en el cuerpo de 4 KiB", async () => {
    const cliente = await arrancar();
    const tramos = [600, 700, 1300, 1400].map((desde_min) => ({ desde_min, consignas: structuredClone(DIA) }));
    const cuerpo = { ciclo: { activo: true, dia_desde_min: 480, noche_desde_min: 1200, noche: structuredClone(DIA), tramos } };
    expect(JSON.stringify(cuerpo).length).toBeGreaterThan(2048);
    expect((await cliente.cambiarFunciones(cuerpo)).ciclo!.tramos).toHaveLength(4);
  });

  it("un cambio a mano va al tramo de más en vigor y lo que es de la caja, a todos", async () => {
    const cliente = await arrancar();
    await cliente.cambiarFunciones({ ciclo: DOS_TRAMOS });
    aLas(800);
    const nuevas = await cliente.cambiarConsignas({ temperatura: { objetivo_c: 24 }, tiempos_maximos: { calentador_s: 300 } });
    expect(nuevas).toMatchObject({ humedad: { objetivo_pct: 60 }, temperatura: { objetivo_c: 24 }, tiempos_maximos: { calentador_s: 300 } });
    expect(await cliente.consignas()).toEqual(nuevas);
    const ciclo = (await cliente.funciones()).ciclo!;
    const dia = await cliente.consignasDeDia();
    // La temperatura, solo en el tramo en vigor; el tiempo máximo, en los cuatro.
    expect([dia, ciclo.noche, ciclo.tramos![0].consignas, ciclo.tramos![1].consignas].map((c) => [c.temperatura.objetivo_c, c.tiempos_maximos.calentador_s])).toEqual([
      [21, 300],
      [21, 300],
      [24, 300],
      [21, 300],
    ]);
    expect(ciclo.tramos!.map((t) => [t.desde_min, t.consignas.humedad.objetivo_pct])).toEqual([
      [720, 60],
      [1410, 80],
    ]);
    // Sin nada de la caja, solo cambia ese tramo.
    await cliente.cambiarConsignas({ co2: { maximo_ppm: 1500 } });
    const despues = (await cliente.funciones()).ciclo!;
    expect([(await cliente.consignasDeDia()).co2.maximo_ppm, despues.noche.co2.maximo_ppm, ...despues.tramos!.map((t) => t.consignas.co2.maximo_ppm)]).toEqual([800, 800, 1500, 800]);
    // De día, un tiempo máximo cambiado a mano llega también a los tramos de más.
    aLas(600);
    await cliente.cambiarConsignas({ humedad: { objetivo_pct: 88 }, tiempos_maximos: { calentador_s: 400 } });
    const alFinal = (await cliente.funciones()).ciclo!;
    expect([alFinal.noche, ...alFinal.tramos!.map((t) => t.consignas)].map((c) => [c.humedad.objetivo_pct, c.tiempos_maximos.calentador_s])).toEqual([
      [90, 400],
      [60, 400],
      [80, 400],
    ]);
    expect((await cliente.consignasDeDia()).humedad.objetivo_pct).toBe(88);
  });

  it("un cambio a mano que no vale en el tramo en vigor, o que otro tramo no admite, no cambia nada", async () => {
    const cliente = await arrancar();
    await cliente.cambiarFunciones({ ciclo: { ...DOS_TRAMOS, noche: { renovacion: { duracion_s: 300 } } } });
    aLas(800);
    const antes = [await cliente.consignasDeDia(), (await cliente.funciones()).ciclo];
    // En el tramo en vigor: sale como un error de consignas, sin el prefijo del tramo.
    await expect(cliente.cambiarConsignas({ temperatura: { objetivo_c: 35 } })).rejects.toMatchObject({
      codigo: "consigna_invalida",
      detalles: [expect.objectContaining({ campo: "temperatura.objetivo_c" })],
    });
    // De la caja: la noche renueva 300 s y no admite un máximo del ventilador de 120.
    await expect(cliente.cambiarConsignas({ tiempos_maximos: { ventilador_s: 120 } })).rejects.toMatchObject({
      codigo: "consigna_invalida",
      message: expect.stringContaining("de noche"),
    });
    expect([await cliente.consignasDeDia(), (await cliente.funciones()).ciclo]).toEqual(antes);
  });

  it("imitando un firmware anterior al 0.51.0 no hay capacidad, ni tramos, ni extra, y el cuerpo no pasa de 2 KiB", async () => {
    const cliente = await arrancar({ sinTramos: true });
    const info = await cliente.info();
    expect(info.capacidades).toContain(CAPACIDADES.ciclo);
    expect(info.capacidades).not.toContain(CAPACIDADES.tramos);
    expect((await cliente.funciones()).ciclo).toEqual({ ...CICLO_DE_FABRICA, noche: DIA });
    expect((await cliente.estado()).ciclo).toEqual({ activo: false, tramo: "dia", sin_hora: false });
    await expect(cliente.cambiarFunciones({ ciclo: { tramos: [] } })).rejects.toMatchObject({
      codigo: "funcion_invalida",
      detalles: [{ campo: "ciclo.tramos", motivo: "campo desconocido" }],
    });
    const r = await fetch(`http://127.0.0.1:${sim.puerto}/api/consignas`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: `{${" ".repeat(2100)}}` });
    expect(r.status).toBe(413);
    // El día y la noche siguen como siempre, también los cambios a mano.
    await cliente.cambiarFunciones({ ciclo: { activo: true } });
    aLas(1300);
    expect((await cliente.cambiarConsignas({ temperatura: { objetivo_c: 17 } })).temperatura.objetivo_c).toBe(17);
    expect((await cliente.funciones()).ciclo!.noche.temperatura.objetivo_c).toBe(17);
  });

  it("el recolector vuelve a leer las consignas en cuanto la placa entra en un tramo de más", async () => {
    await arrancar();
    const db = abrirBaseDeDatos(":memory:");
    try {
      const estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
      const tramo = { desde_min: 0, consignas: { ...structuredClone(DIA), temperatura: { ...DIA.temperatura, objetivo_c: 25 } } };
      let reloj = Date.UTC(2026, 11, 1, 10);
      sim.estacion.reloj.poner(horaDeLaWeb(reloj, zonaHoraria()), sim.estacion.uptime_s);
      const minuto = sim.estacion.reloj.minutoDelDia(sim.estacion.uptime_s)!;
      // Día y noche lejos de ahora; el tramo de más empieza dentro de una hora: aún rige el día.
      const lejos = (minuto + 720) % 1440;
      sim.estacion.funciones.ciclo = { ...structuredClone(CICLO_DE_FABRICA), noche: structuredClone(DIA), activo: true, dia_desde_min: lejos, noche_desde_min: (lejos + 60) % 1440, tramos: [{ ...tramo, desde_min: (minuto + 60) % 1440 }] };
      const recolector = new Recolector({ db, ahora: () => reloj });
      await recolector.vuelta();
      expect(recolector.vivo(estacion.id)!.consignas!.temperatura.objetivo_c).toBe(21);
      // Unos segundos después (las consignas se releen por tiempo cada minuto) el tramo ya ha
      // empezado: el estado dice el mismo `tramo` de siempre y otro `extra`.
      reloj += 5_000;
      sim.estacion.funciones.ciclo.tramos = [{ ...tramo, desde_min: (minuto + 1440 - 60) % 1440 }];
      expect(sim.estacion.estado().ciclo).toMatchObject({ extra: 0 });
      await recolector.vuelta();
      expect(recolector.vivo(estacion.id)!.consignas!.temperatura.objetivo_c).toBe(25);
    } finally {
      db.close();
    }
  });
});
