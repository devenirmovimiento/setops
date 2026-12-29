// Resumen del día y cuentas atrás del panel de inicio (src/lib/resumen-dia.ts): la frase con
// tareas, cambios de fase, cajas fuera de consigna y alertas; el depósito en horas de
// atomizador y en días con su margen; la próxima oleada con su rango. Y, sobre todo, que con
// pocos datos no se da un número: se dice que no hay estimación y por qué.

import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  componerResumenDia,
  cuentaDeposito,
  cuentaOleada,
  datosDeposito,
  datosResumenDia,
  diaRelativo,
  fueraDeConsigna,
  gruposResumenDia,
  MAXIMO_LINEAS_RESUMEN,
  MINIMO_DIAS_RITMO,
  oleadasEnCurso,
  ritmoDeposito,
  textoCuentaOleada,
  textoHoras,
  ventanaNoche,
  type AsuntoResumen,
  type DatosResumenDia,
  type FueraDeConsigna,
  type TrozoResumen,
} from "@/lib/resumen-dia";
import type { EstimacionOleada } from "@/lib/tablero-rendimiento";

const ZONA = "Europe/Madrid";
const H = 3600;
const DIA = 86_400;
// Miércoles 9 de diciembre de 2026, 10:00 en Madrid (UTC+1).
const AHORA = Date.UTC(2026, 11, 9, 9, 0) / 1000;

const VACIO: DatosResumenDia = { tareas: { hoy: 0, vencidas: 0 }, fases: [], alertas: 0, fuera: [] };

describe("resumen del día", () => {
  it("sin nada que contar no hay trozos", () => {
    expect(componerResumenDia(VACIO, AHORA, ZONA)).toEqual([]);
  });

  it("tareas, cambio de fase, caja fría de noche y alertas, cada una con su enlace", () => {
    const partes = componerResumenDia(
      {
        tareas: { hoy: 2, vencidas: 1 },
        // El jueves 10 a las 18:00.
        fases: [{ cultivo_id: 7, cultivo: "Shiitake", fase: "Fructificación", cuando: AHORA + 32 * H }],
        alertas: 1,
        fuera: [
          { estacion_id: 2, nombre: "caja2", variable: "temperatura", sentido: "bajo", minutos: 180, minutos_noche: 170 },
          { estacion_id: 2, nombre: "caja2", variable: "humedad", sentido: "bajo", minutos: 90, minutos_noche: 10 },
          // Menos de una hora: no sale.
          { estacion_id: 3, nombre: "caja3", variable: "co2", sentido: "alto", minutos: 30, minutos_noche: 30 },
        ],
      },
      AHORA,
      ZONA,
    );
    expect(partes.map((p) => [p.texto, p.href])).toEqual([
      ["2 tareas y 1 vencida", "/tareas"],
      ["Shiitake pasa a Fructificación mañana", "/cultivos/7"],
      ["caja2 estuvo fría 3 h esta noche y seca 1 h 30 min en las últimas 24 h", "/estaciones/2/historico"],
      ["1 alerta activa", "#que-toca"],
    ]);
  });

  it("con muchas cajas y muchos cultivos, nombra lo primero y cuenta lo demás", () => {
    const fuera = Array.from({ length: 6 }, (_, i) => ({
      estacion_id: i + 1,
      nombre: `caja${i + 1}`,
      variable: "temperatura" as const,
      sentido: "bajo" as const,
      // La que más tiempo estuvo fuera es la última.
      minutos: 60 + i * 60,
      minutos_noche: 0,
    }));
    const fases = Array.from({ length: 5 }, (_, i) => ({ cultivo_id: i + 1, cultivo: `Lote ${i + 1}`, fase: "Fructificación", cuando: AHORA + (i + 1) * 2 * H }));
    const partes = componerResumenDia({ ...VACIO, fases, fuera }, AHORA, ZONA);
    expect(partes.map((p) => p.clave)).toEqual(["fase-1-" + fases[0].cuando, "fase-2-" + fases[1].cuando, "fases-mas", "fuera-6", "fuera-5", "fuera-mas"]);
    expect(partes[2]).toMatchObject({ texto: "otros 3 cambios de fase esta semana", href: "/calendario" });
    expect(partes[5]).toMatchObject({ texto: "otras 4 cajas estuvieron fuera de consigna", href: "/estaciones" });
    // Hasta tres de cada, una a una, como siempre.
    const pocas = componerResumenDia({ ...VACIO, fases: fases.slice(0, 3), fuera: fuera.slice(0, 3) }, AHORA, ZONA);
    expect(pocas.map((p) => p.clave)).not.toContain("fases-mas");
    expect(pocas.filter((p) => p.clave.startsWith("fuera-"))).toHaveLength(3);
  });

  it("solo vencidas, en plural", () => {
    expect(componerResumenDia({ ...VACIO, tareas: { hoy: 0, vencidas: 3 } }, AHORA, ZONA)[0].texto).toBe("3 tareas vencidas");
  });

  it("los días: hoy, mañana, el día de la semana y, más lejos, la fecha", () => {
    expect(diaRelativo(AHORA + 2 * H, AHORA, ZONA)).toBe("hoy");
    expect(diaRelativo(AHORA + DIA, AHORA, ZONA)).toBe("mañana");
    expect(diaRelativo(AHORA + 2 * DIA, AHORA, ZONA)).toBe("el viernes");
    expect(diaRelativo(AHORA + 8 * DIA, AHORA, ZONA)).toBe("el 17 dic");
  });

  it("las horas, a la media hora", () => {
    expect([textoHoras(60), textoHoras(95), textoHoras(181), textoHoras(10)]).toEqual(["1 h", "1 h 30 min", "3 h", "30 min"]);
  });

  it("esta noche: de las 22:00 de ayer a las 8:00 de hoy, o hasta ahora si aún es de noche", () => {
    expect(ventanaNoche(AHORA, ZONA)).toEqual({ desde_s: Date.UTC(2026, 11, 8, 21) / 1000, hasta_s: Date.UTC(2026, 11, 9, 7) / 1000 });
    const madrugada = Date.UTC(2026, 11, 9, 2) / 1000;
    expect(ventanaNoche(madrugada, ZONA)).toEqual({ desde_s: Date.UTC(2026, 11, 8, 21) / 1000, hasta_s: madrugada });
  });
});

describe("la lista del panel", () => {
  const texto = (l: TrozoResumen[]) => l.map((t) => (typeof t === "string" ? t : `*${t.cifra}*`)).join("");
  const linea = (a: AsuntoResumen) => `[${texto(a.enlace)}](${a.href})${texto(a.resto)}`;
  const fases = (n: number) => Array.from({ length: n }, (_, i) => ({ cultivo_id: i + 1, cultivo: `Lote ${i + 1}`, fase: "Reposo", cuando: AHORA + DIA }));
  const fuera = (n: number): FueraDeConsigna[] =>
    Array.from({ length: n }, (_, i) => ({ estacion_id: i + 1, nombre: `caja${i + 1}`, variable: "temperatura", sentido: "bajo", minutos: 60 * (i + 1), minutos_noche: 0 }));
  const lineas = (d: Partial<DatosResumenDia>) => gruposResumenDia({ ...VACIO, ...d }, AHORA, ZONA).map((g) => [g.grupo, g.asuntos.map(linea)]);

  it("sin nada, sin grupos; con un asunto, solo el suyo", () => {
    expect(lineas({})).toEqual([]);
    expect(lineas({ alertas: 3 })).toEqual([]);
    expect(lineas({ tareas: { hoy: 0, vencidas: 1 } })).toEqual([["hacer", ["[*1* tarea vencida](/tareas)"]]]);
    expect(lineas({ tareas: { hoy: 2, vencidas: 1 } })).toEqual([["hacer", ["[*2* tareas para hoy y *1* vencida](/tareas)"]]]);
    expect(lineas({ fuera: fuera(1) })).toEqual([["cajas", ["[caja1](/estaciones/1/historico) estuvo fría *1 h* en las últimas 24 h"]]]);
  });

  it("lo que un grupo no usa lo aprovecha el otro", () => {
    expect(lineas({ tareas: { hoy: 1, vencidas: 0 }, fuera: fuera(4) }).map(([, l]) => l.length)).toEqual([1, 4]);
    expect(lineas({ fases: fases(4), fuera: fuera(1) }).map(([, l]) => l.length)).toEqual([4, 1]);
    expect(lineas({ fuera: fuera(5) }).map(([, l]) => l.length)).toEqual([5]);
  });

  it("con mucho de todo, cinco líneas y cuántos asuntos quedan fuera", () => {
    expect(lineas({ tareas: { hoy: 3, vencidas: 0 }, fases: fases(6), fuera: fuera(29) })).toEqual([
      ["hacer", ["[*3* tareas para hoy](/tareas)", "[Lote 1](/cultivos/1) pasa a Reposo *mañana*", "[y *5* cambios de fase más](/calendario)"]],
      ["cajas", ["[caja29](/estaciones/29/historico) estuvo fría *29 h* en las últimas 24 h", "[y *28* cajas más fuera de consigna](/estaciones)"]],
    ]);
  });

  it("nunca pasa del máximo ni pierde un asunto", () => {
    for (let h = 0; h <= 8; h++) {
      for (let c = 0; c <= 8; c++) {
        const asuntos = gruposResumenDia({ ...VACIO, fases: fases(h), fuera: fuera(c) }, AHORA, ZONA).flatMap((g) => g.asuntos);
        expect(asuntos.length).toBeLessThanOrEqual(MAXIMO_LINEAS_RESUMEN);
        expect(asuntos.reduce((n, a) => n + (a.fuera ?? 1), 0)).toBe(h + c);
      }
    }
  });
});

describe("con la base", () => {
  let db: DatabaseSync;
  let caja: number;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    caja = Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('aa', 'caja1', 'x', 'manual')").run().lastInsertRowid);
  });

  /** Una lectura por minuto entre `desde` y `hasta` (segundos Unix). */
  function lecturas(desde: number, hasta: number, valores: { t?: number; hr?: number; atomizador?: number | null }) {
    const ins = db.prepare(
      `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm,
                             t_objetivo_c, t_banda_c, atomizador_a_on, atomizador_b_on)
       VALUES (?, ?, ?, ?, 800, 90, 3, 1000, 20, 1, ?, NULL)`,
    );
    for (let ts = desde; ts < hasta; ts += 60) ins.run(caja, ts, valores.t ?? 20, valores.hr ?? 90, valores.atomizador ?? null);
  }

  it("fuera de consigna: cuenta los minutos fríos de las últimas 24 h y los de esta noche", () => {
    const noche = ventanaNoche(AHORA, ZONA);
    // Tres horas frías de madrugada y una seca por la mañana; lo de hace dos días no cuenta.
    lecturas(noche.desde_s + 4 * H, noche.desde_s + 7 * H, { t: 17 });
    lecturas(AHORA - H, AHORA, { hr: 80 });
    lecturas(AHORA - 2 * DIA, AHORA - 2 * DIA + 5 * H, { t: 10 });
    const fuera = fueraDeConsigna([{ id: caja, nombre: "caja1" }], AHORA, ZONA, db);
    expect(fuera).toEqual([
      { estacion_id: caja, nombre: "caja1", variable: "temperatura", sentido: "bajo", minutos: 180, minutos_noche: 180 },
      { estacion_id: caja, nombre: "caja1", variable: "humedad", sentido: "bajo", minutos: 60, minutos_noche: 0 },
    ]);
    const datos = datosResumenDia([{ id: caja, nombre: "caja1" }], [], 0, AHORA, ZONA, db);
    expect(componerResumenDia(datos, AHORA, ZONA).map((p) => p.texto)).toEqual([
      "caja1 estuvo fría 3 h esta noche y seca 1 h en las últimas 24 h",
    ]);
  });

  it("las tareas de hoy y las vencidas, sin las hechas ni las borradas; los cambios de fase, solo de esta semana", () => {
    const hoy = Date.UTC(2026, 11, 8, 23) / 1000;
    const ins = db.prepare("INSERT INTO tareas (tipo, titulo, vence, creada_en, hecha_en, borrada_en) VALUES ('cultivo', ?, ?, 0, ?, ?)");
    ins.run("hoy", hoy, null, null);
    ins.run("ayer", hoy - DIA, null, null);
    ins.run("hecha", hoy, AHORA, null);
    ins.run("borrada", hoy, null, AHORA);
    ins.run("mañana", hoy + DIA, null, null);
    const fases = [
      { cultivo_id: 1, cultivo: "A", fase: "Fructificación", cuando: AHORA + 2 * DIA },
      { cultivo_id: 2, cultivo: "B", fase: "Reposo", cuando: AHORA + 10 * DIA },
    ];
    const d = datosResumenDia([], fases, 2, AHORA, ZONA, db);
    expect(d.tareas).toEqual({ hoy: 1, vencidas: 1 });
    expect(d.fases.map((f) => f.cultivo)).toEqual(["A"]);
    expect(d.alertas).toBe(2);
  });

  it("ritmo del depósito: días de 24 h con dato, escalados; con poco dato en un día, no cuenta", () => {
    // Anteayer, 24 h con el atomizador a un cuarto; ayer, 22 h a la mitad; hace diez días, nada.
    lecturas(AHORA - 2 * DIA + 60, AHORA - DIA + 60, { atomizador: 0.25 });
    lecturas(AHORA - DIA + 60, AHORA - 2 * H + 60, { atomizador: 0.5 });
    const r = ritmoDeposito(caja, AHORA, db)!;
    expect(r.dias).toBe(2);
    expect(r.minimo).toBeCloseTo(6);
    expect(r.maximo).toBeCloseTo(12);
    expect(r.tipico).toBeGreaterThan(6);
    expect(r.tipico).toBeLessThan(12);
    expect(ritmoDeposito(caja, AHORA - 10 * DIA, db)).toBeNull();
  });

  it("depósito: sin capacidad, sin relleno apuntado y con relleno", () => {
    expect(datosDeposito(caja, AHORA, db)).toEqual({ tipo: "sin-capacidad" });
    db.prepare("UPDATE estaciones SET deposito_horas = 40 WHERE id = ?").run(caja);
    expect(datosDeposito(caja, AHORA, db)).toEqual({ tipo: "sin-relleno", capacidad_h: 40 });
    db.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (?, 'deposito', ?)").run(caja, AHORA - 3 * DIA);
    lecturas(AHORA - 2 * DIA + 60, AHORA + 60, { atomizador: 0.25 });
    const c = datosDeposito(caja, AHORA, db);
    expect(c.tipo).toBe("estimacion");
    if (c.tipo !== "estimacion") return;
    // 48 h a un cuarto: 12 h gastadas, quedan 28 h; a 6 h al día, unos 4,7 días.
    expect(c.quedan_h).toBeCloseTo(28, 0);
    expect(c.dias!.tipico).toBeCloseTo(28 / 6, 1);
  });
});

describe("con datos insuficientes no hay estimación", () => {
  const ritmo = { dias: 5, tipico: 4, minimo: 2, maximo: 8 };

  it("depósito: sin capacidad o sin relleno no hay número", () => {
    expect(cuentaDeposito({ capacidad_h: null, ultimo_relleno: null, gastado_h: 3 }, ritmo)).toEqual({ tipo: "sin-capacidad" });
    expect(cuentaDeposito({ capacidad_h: 40, ultimo_relleno: null, gastado_h: 3 }, ritmo)).toEqual({ tipo: "sin-relleno", capacidad_h: 40 });
  });

  it(`depósito: con menos de ${MINIMO_DIAS_RITMO} días con dato, las horas sí pero los días no`, () => {
    for (const r of [null, { ...ritmo, dias: MINIMO_DIAS_RITMO - 1 }]) {
      expect(cuentaDeposito({ capacidad_h: 40, ultimo_relleno: 1, gastado_h: 10 }, r)).toEqual({
        tipo: "estimacion",
        capacidad_h: 40,
        quedan_h: 30,
        dias: null,
        sin_dias: "pocos-datos",
      });
    }
  });

  it("depósito: sin gasto, sin días; con gasto, el margen del día que más gastó al que menos", () => {
    expect(cuentaDeposito({ capacidad_h: 40, ultimo_relleno: 1, gastado_h: 0 }, { dias: 3, tipico: 0, minimo: 0, maximo: 0 })).toMatchObject({
      dias: null,
      sin_dias: "sin-gasto",
    });
    expect(cuentaDeposito({ capacidad_h: 40, ultimo_relleno: 1, gastado_h: 0 }, ritmo)).toMatchObject({ dias: { tipico: 10, desde: 5, hasta: 20 } });
    expect(cuentaDeposito({ capacidad_h: 40, ultimo_relleno: 1, gastado_h: 0 }, { ...ritmo, minimo: 0 })).toMatchObject({ dias: { hasta: null } });
    expect(cuentaDeposito({ capacidad_h: 40, ultimo_relleno: 1, gastado_h: 41 }, ritmo)).toEqual({ tipo: "agotado", capacidad_h: 40, gastado_h: 41 });
  });

  const estimacion = (base: Partial<NonNullable<EstimacionOleada["base"]>> | null, dias_desde_ultima = 3): EstimacionOleada => ({
    id: 1,
    nombre: "A",
    especie: "shiitake",
    tipo: "seta",
    ultima_oleada: 2,
    ultima_desde_s: 0,
    dias_desde_ultima,
    base:
      base === null
        ? null
        : { propios: [], ajenos: [], cultivos_ajenos: 0, minimo: 8, maximo: 12, tipico: 10, desde_s: 1, hasta_s: 2, estado: "por-venir", ...base },
  });

  it("oleada: sin cosechas, sin intervalos o con uno solo, no hay número", () => {
    expect(cuentaOleada(null)).toEqual({ tipo: "sin-cosechas" });
    expect(cuentaOleada(estimacion(null))).toEqual({ tipo: "pocos-datos", siguiente: 3, intervalos: 0 });
    expect(cuentaOleada(estimacion({ propios: [9], minimo: 9, maximo: 9, tipico: 9 }))).toEqual({ tipo: "pocos-datos", siguiente: 3, intervalos: 1 });
  });

  it("oleada: con dos intervalos o más, la cuenta atrás con su margen", () => {
    const c = cuentaOleada(estimacion({ propios: [8], ajenos: [12] }));
    expect(c).toMatchObject({ tipo: "estimacion", siguiente: 3, desde_dias: 5, hasta_dias: 9, tipico_dias: 7 });
    if (c.tipo !== "estimacion") return;
    expect(textoCuentaOleada(c)).toBe("en 5–9 días (lo típico, 7)");
    const enRango = cuentaOleada(estimacion({ propios: [8], ajenos: [12], estado: "en-rango" }, 10));
    if (enRango.tipo === "estimacion") expect(textoCuentaOleada(enRango)).toBe("puede llegar ya, como mucho en 2 días");
    const pasada = cuentaOleada(estimacion({ propios: [8], ajenos: [12], estado: "pasada" }, 13));
    if (pasada.tipo === "estimacion") expect(textoCuentaOleada(pasada)).toBe("se retrasa: su rango acabó hace 1 día");
  });

  it("oleadasEnCurso: con dos oleadas propias hay un intervalo, que no basta", () => {
    const db = abrirBaseDeDatos(":memory:");
    const caja = Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('aa', 'c', 'x', 'manual')").run().lastInsertRowid);
    const cultivo = Number(
      db.prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio) VALUES (?, 'A', 'shiitake', ?)").run(caja, AHORA - 40 * DIA).lastInsertRowid,
    );
    const cosecha = db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, peso_g, oleada) VALUES (?, ?, 'cosecha', 100, ?)");
    cosecha.run(cultivo, AHORA - 20 * DIA, 1);
    cosecha.run(cultivo, AHORA - 10 * DIA, 2);
    const e = oleadasEnCurso(ZONA, AHORA, db).get(cultivo)!;
    expect(e.ultima_oleada).toBe(2);
    expect(cuentaOleada(e)).toEqual({ tipo: "pocos-datos", siguiente: 3, intervalos: 1 });
  });
});
