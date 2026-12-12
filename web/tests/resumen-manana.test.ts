// Resumen de la mañana por los canales (src/lib/resumen-tareas.ts): las secciones que solo
// salen si tienen algo (tareas, cambios de fase, cajas fuera de consigna, depósitos, oleadas),
// las alertas que solo se cuentan, el título que lo resume y el objeto `resumen` del webhook.
// Las funciones de texto, sin base; el planificador, con una base en memoria.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Canal, Notificacion } from "@/lib/canales-alerta";
import { abrirBaseDeDatos } from "@/lib/db";
import { ventanaNoche, type CuentaDeposito, type CuentaOleada } from "@/lib/resumen-dia";
import {
  PlanificadorResumenTareas,
  guardarHoraResumen,
  notificacionResumen,
  textoResumenManana,
  type DatosResumenManana,
} from "@/lib/resumen-tareas";
import { inicioDelDia, sumarDias, type TareaConNombres } from "@/lib/tareas";

const ZONA = "Europe/Madrid";
const H = 3600;
const DIA = 86_400;
// Miércoles 9 de diciembre de 2026, 08:30 en Madrid (UTC+1).
const AHORA = Date.UTC(2026, 11, 9, 7, 30) / 1000;
const HOY = inicioDelDia(AHORA, ZONA);

const VACIO: DatosResumenManana = { tareas: [], fases: [], fuera: [], depositos: [], oleadas: [], alertas: 0 };

let id = 0;
function tarea(titulo: string, vence: number, de: Partial<TareaConNombres> = {}): TareaConNombres {
  return {
    id: ++id,
    tipo: "general",
    titulo,
    detalle: "",
    cultivo_id: null,
    estacion_id: null,
    vence,
    repetir_dias: null,
    hecha_en: null,
    creada_en: AHORA - DIA,
    borrada_en: null,
    fase: null,
    programacion_id: null,
    mantenimiento: null,
    insumo_id: null,
    cultivo_nombre: null,
    estacion_nombre: null,
    ...de,
  };
}

const deposito = (nombre: string, cuenta: CuentaDeposito, estacion_id = 1) => ({ estacion_id, nombre, cuenta });
const estimacionDeposito = (tipico: number, quedan_h: number): CuentaDeposito => ({
  tipo: "estimacion",
  capacidad_h: 40,
  quedan_h,
  dias: { tipico, desde: tipico / 2, hasta: tipico * 2 },
  sin_dias: null,
});
const oleada = (estado: "por-venir" | "en-rango" | "pasada", desde_dias: number, hasta_dias: number): CuentaOleada => ({
  tipo: "estimacion",
  siguiente: 3,
  desde_dias,
  hasta_dias,
  tipico_dias: Math.round((desde_dias + hasta_dias) / 2),
  estado,
  intervalos: 3,
  desde_s: AHORA + desde_dias * DIA,
  hasta_s: AHORA + hasta_dias * DIA,
});
const frio = { estacion_id: 2, nombre: "caja2", variable: "temperatura" as const, sentido: "bajo" as const, minutos: 180, minutos_noche: 175 };

describe("texto del resumen de la mañana", () => {
  it("un día tranquilo no tiene nada que contar, ni con alertas activas (ya salen solas)", () => {
    expect(textoResumenManana(VACIO, AHORA, ZONA)).toBeNull();
    expect(textoResumenManana({ ...VACIO, alertas: 2 }, AHORA, ZONA)).toBeNull();
    // Lo que no avisa: depósito con margen, sin estimación, oleada por venir, poco tiempo fuera.
    expect(
      textoResumenManana(
        {
          ...VACIO,
          fuera: [{ ...frio, minutos: 40, minutos_noche: 40 }],
          depositos: [
            deposito("caja1", estimacionDeposito(4.5, 27)),
            deposito("caja3", { tipo: "sin-relleno", capacidad_h: 40 }),
            deposito("caja4", { tipo: "estimacion", capacidad_h: 40, quedan_h: 3, dias: null, sin_dias: "pocos-datos" }),
          ],
          oleadas: [
            { cultivo_id: 1, cultivo: "Gírgola", cuenta: oleada("por-venir", 2, 5) },
            { cultivo_id: 2, cultivo: "Shiitake", cuenta: { tipo: "pocos-datos", siguiente: 2, intervalos: 1 } },
          ],
        },
        AHORA,
        ZONA,
      ),
    ).toBeNull();
  });

  it("solo tareas: el título y la lista de siempre, y las cuentas a cero", () => {
    const t = textoResumenManana({ ...VACIO, tareas: [tarea("Vencida", sumarDias(HOY, -2, ZONA)), tarea("Comprar paja", HOY)] }, AHORA, ZONA)!;
    expect(t).toEqual({
      titulo: "Tareas: 1 vencida y 1 para hoy",
      mensaje: "- Vencida (vencida hace 2 días)\n- Comprar paja (hoy)",
      vencidas: 1,
      hoy: 1,
      resumen: { fases: 0, cajas_fuera: 0, depositos: 0, oleadas: 0, alertas: 0 },
    });
  });

  it("solo clima: una caja fría esta noche, sin ninguna tarea", () => {
    const t = textoResumenManana({ ...VACIO, fuera: [frio] }, AHORA, ZONA)!;
    expect(t.titulo).toBe("caja2 fría 3 h");
    expect(t.mensaje).toBe("Fuera de consigna\n- caja2 estuvo fría 3 h esta noche");
    expect(t.resumen).toEqual({ fases: 0, cajas_fuera: 1, depositos: 0, oleadas: 0, alertas: 0 });
    expect([t.vencidas, t.hoy]).toEqual([0, 0]);
  });

  it("un depósito para un día o agotado y una oleada en rango o retrasada salen con el nombre de la caja o del cultivo", () => {
    const t = textoResumenManana(
      {
        ...VACIO,
        depositos: [deposito("caja1", estimacionDeposito(1.2, 14)), deposito("caja3", { tipo: "agotado", capacidad_h: 40, gastado_h: 41 }, 3)],
        oleadas: [
          { cultivo_id: 7, cultivo: "Gírgola de otoño", cuenta: oleada("en-rango", -1, 2) },
          { cultivo_id: 8, cultivo: "Shiitake", cuenta: oleada("pasada", -6, -3) },
        ],
      },
      AHORA,
      ZONA,
    )!;
    expect(t.titulo).toBe(
      "depósito de caja1 para 1 día, depósito de caja3 agotado, oleada 3 de Gírgola de otoño ya puede llegar, oleada 3 de Shiitake se retrasa",
    );
    expect(t.mensaje.split("\n")).toEqual([
      "Depósitos",
      "- caja1: para 1 día al ritmo de estos días (quedan 14 h de atomizador)",
      "- caja3: agotado, ya ha gastado las 40 h de atomizador que aguanta; apunta el relleno",
      "",
      "Oleadas",
      "- Gírgola de otoño, oleada 3: puede llegar ya, como mucho en 2 días",
      "- Shiitake, oleada 3: se retrasa: su rango acabó hace 3 días",
    ]);
    expect(t.resumen).toMatchObject({ depositos: 2, oleadas: 2 });
    // Menos de un día: en horas.
    expect(textoResumenManana({ ...VACIO, depositos: [deposito("caja1", estimacionDeposito(0.5, 3))] }, AHORA, ZONA)!.titulo).toBe(
      "depósito de caja1 para unas 12 h",
    );
  });

  it("todo a la vez: cada sección en su orden, las alertas solo contadas y el título recortado", () => {
    const t = textoResumenManana(
      {
        tareas: [tarea("Vencida", sumarDias(HOY, -1, ZONA)), tarea("Rehidratar", HOY, { cultivo_nombre: "Bloque A" })],
        fases: [{ cultivo_id: 7, cultivo: "Shiitake", fase: "Fructificación", cuando: AHORA + 30 * H }],
        fuera: [frio],
        depositos: [deposito("caja1", estimacionDeposito(1, 12))],
        oleadas: [{ cultivo_id: 8, cultivo: "Gírgola", cuenta: oleada("en-rango", 0, 1) }],
        alertas: 2,
      },
      AHORA,
      ZONA,
    )!;
    expect(t.titulo).toBe("2 tareas (1 vencida), Shiitake pasa a Fructificación mañana, caja2 fría 3 h, depósito de caja1 para 1 día, y 2 más");
    expect(t.mensaje).toBe(
      [
        "Tareas: 1 vencida y 1 para hoy",
        "- Vencida (vencida ayer)",
        "- Rehidratar (hoy) · Bloque A",
        "",
        "Cambios de fase",
        "- Shiitake pasa a Fructificación mañana",
        "",
        "Fuera de consigna",
        "- caja2 estuvo fría 3 h esta noche",
        "",
        "Depósitos",
        "- caja1: para 1 día al ritmo de estos días (quedan 12 h de atomizador)",
        "",
        "Oleadas",
        "- Gírgola, oleada 3: puede llegar ya, como mucho en 1 día",
        "",
        "Además, 2 alertas activas.",
      ].join("\n"),
    );
    expect(t).toMatchObject({ vencidas: 1, hoy: 1, resumen: { fases: 1, cajas_fuera: 1, depositos: 1, oleadas: 1, alertas: 2 } });
  });

  it("más de 15 tareas: nombra 15 y dice cuántas más, también con otras secciones", () => {
    const tareas = Array.from({ length: 18 }, (_, i) => tarea(`T${i}`, HOY));
    const t = textoResumenManana({ ...VACIO, tareas, fuera: [frio] }, AHORA, ZONA)!;
    expect(t.titulo).toBe("18 tareas, caja2 fría 3 h");
    const lineas = t.mensaje.split("\n");
    expect(lineas[0]).toBe("Tareas: 18 para hoy");
    expect(lineas.filter((l) => /^- T\d+ /.test(l))).toHaveLength(15);
    expect(lineas[16]).toBe("- y 3 más");
    expect(lineas.slice(17)).toEqual(["", "Fuera de consigna", "- caja2 estuvo fría 3 h esta noche"]);
  });

  it("la notificación sigue siendo de tipo «tareas», con su objeto tareas, y lleva resumen", () => {
    const n = notificacionResumen({ ...VACIO, fuera: [frio], alertas: 1 }, AHORA * 1000, ZONA)!;
    expect(n).toMatchObject({
      tipo: "tareas",
      gravedad: "aviso",
      titulo: "caja2 fría 3 h, 1 alerta activa",
      alerta: null,
      estacion: null,
      tareas: { dia: "2026-12-09", vencidas: 0, hoy: 0, ruta: "/tareas" },
      resumen: { fases: 0, cajas_fuera: 1, depositos: 0, oleadas: 0, alertas: 1 },
    });
    expect(notificacionResumen({ ...VACIO, alertas: 3 }, AHORA * 1000, ZONA)).toBeNull();
  });
});

describe("planificador del resumen de la mañana, con la base", () => {
  let db: DatabaseSync;
  let caja: number;
  let enviadas: Notificacion[];
  const canal: Canal = { nombre: "prueba", enviar: async (n) => void enviadas.push(n) };
  const planificador = (ahora_s: number) =>
    new PlanificadorResumenTareas({ db, ahora: () => ahora_s * 1000, canales: [canal], zona: ZONA, esperar: async () => {} });

  beforeEach(() => {
    enviadas = [];
    db = abrirBaseDeDatos(":memory:");
    caja = Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('aa', 'caja2', 'x', 'manual')").run().lastInsertRowid);
    guardarHoraResumen(8, ZONA, AHORA - 2 * H, db);
  });
  afterEach(() => db.close());

  /** Una lectura por minuto entre `desde` y `hasta` (segundos Unix), consigna 20 ± 1 °C. */
  function lecturas(desde: number, hasta: number, valores: { t?: number; atomizador?: number | null }) {
    const ins = db.prepare(
      `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm,
                             t_objetivo_c, t_banda_c, atomizador_a_on, atomizador_b_on)
       VALUES (?, ?, ?, 90, 800, 90, 3, 1000, 20, 1, ?, NULL)`,
    );
    for (let ts = desde; ts < hasta; ts += 60) ins.run(caja, ts, valores.t ?? 20, valores.atomizador ?? null);
  }

  it("un día sin nada que contar no manda nada", async () => {
    lecturas(AHORA - 6 * H, AHORA, {});
    expect(await planificador(AHORA).vuelta()).toEqual({ estado: "nada_que_decir", dia: "2026-12-09" });
    expect(enviadas).toEqual([]);
  });

  it("con la caja fría esta noche y ninguna tarea, a la hora elegida llega el resumen con esa frase", async () => {
    const noche = ventanaNoche(AHORA, ZONA);
    lecturas(noche.desde_s + 4 * H, noche.desde_s + 7 * H, { t: 17 });
    expect(await planificador(AHORA - H).vuelta()).toEqual({ estado: "fuera_de_hora" });
    expect(await planificador(AHORA).vuelta()).toMatchObject({ estado: "enviado", dia: "2026-12-09", tareas: 0 });
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0]).toMatchObject({
      tipo: "tareas",
      titulo: "caja2 fría 3 h",
      mensaje: "Fuera de consigna\n- caja2 estuvo fría 3 h esta noche",
      tareas: { dia: "2026-12-09", vencidas: 0, hoy: 0 },
      resumen: { cajas_fuera: 1 },
    });
  });

  it("con el depósito para un día, lo dice con el nombre de la caja", async () => {
    db.prepare("UPDATE estaciones SET deposito_horas = 40 WHERE id = ?").run(caja);
    db.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (?, 'deposito', ?)").run(caja, AHORA - 3 * DIA);
    // 48 h a la mitad: 24 h gastadas, quedan 16 h; a 12 h al día, 1,3 días.
    lecturas(AHORA - 2 * DIA + 60, AHORA + 60, { atomizador: 0.5 });
    await planificador(AHORA).vuelta();
    expect(enviadas).toHaveLength(1);
    expect(enviadas[0].titulo).toBe("depósito de caja2 para 1 día");
    expect(enviadas[0].mensaje).toBe("Depósitos\n- caja2: para 1 día al ritmo de estos días (quedan 16 h de atomizador)");
    expect(enviadas[0].resumen).toEqual({ fases: 0, cajas_fuera: 0, depositos: 1, oleadas: 0, alertas: 0 });
  });
});
