import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResumenActividadMicelio, SeccionMicelio } from "@/app/componentes/micelio";
import { crearCultivo, moverCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MAGNITUDES, enlaceAGraficas, leerEstado, serieDe } from "@/lib/explorador";
import { cargarExplorador } from "@/lib/explorador-datos";
import { aplicarRetencion, mantenerHistorico } from "@/lib/mantenimiento-historico";
import {
  PARAMETROS_MICELIO,
  agruparMicelio,
  ajusteLineal,
  horasMicelio,
  mediana,
  medianaPonderada,
  tendenciaMicelio,
  tramosMicelio,
  type LecturaMicelio,
  type PuntoMicelio,
} from "@/lib/micelio";
import {
  anadirMicelio,
  calcularMicelio,
  horasMicelioGuardadas,
  micelioAlCerrarHora,
  micelioDeCultivo,
  ponerAlDiaMicelio,
  rellenarMicelio,
  resumenMicelio,
  serieMicelio,
} from "@/lib/micelio-datos";

// La gráfica lleva su capa cliente (acercar arrastrando), que pide el router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos/7/rendimiento",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const UTC = "UTC";
// 2026-12-01 00:00 UTC.
const T0 = Date.UTC(2026, 11, 1) / 1000;
const MIN = 60;
const HORA = 3_600;
const DIA = 86_400;

/**
 * Una serie por minuto con ciclos de ventilación: `encendido` minutos con el ventilador y
 * `apagado` minutos sin él, durante `minutos`. Con el ventilador, el CO₂ baja a `base`
 * (600 ppm: una ventilación corta no llega al aire de fuera); sin él, sube `subida(t)`
 * ppm/min desde el primer minuto parado.
 */
function ciclos(opciones: {
  desde?: number;
  minutos: number;
  encendido?: number;
  apagado?: number;
  subida?: number | ((t: number) => number);
  base?: number;
}): LecturaMicelio[] {
  const { desde = T0, minutos, encendido = 1, apagado = 19, base = 600 } = opciones;
  const subida = typeof opciones.subida === "function" ? opciones.subida : () => (opciones.subida as number | undefined) ?? 2;
  const ciclo = encendido + apagado;
  const r: LecturaMicelio[] = [];
  let co2 = base;
  for (let m = 0; m < minutos; m++) {
    const ts = desde + m * MIN;
    const enCiclo = m % ciclo;
    const on = enCiclo < encendido;
    if (on) co2 = base;
    else co2 += subida(ts);
    r.push({ ts, co2_ppm: co2, ventilador_on: on ? 1 : 0 });
  }
  return r;
}

describe("ajuste lineal, medianas y agrupado", () => {
  it("la recta de una subida exacta y su R²", () => {
    const a = ajusteLineal([0, 1, 2, 3].map((i) => ({ t: T0 + i * 60, v: 500 + 3 * i })))!;
    expect(a.pendiente * 60).toBeCloseTo(3);
    expect(a.r2).toBeCloseTo(1);
    expect(ajusteLineal([{ t: 1, v: 1 }])).toBeNull();
    expect(ajusteLineal([{ t: 1, v: 1 }, { t: 1, v: 2 }])).toBeNull();
  });

  it("mediana y mediana ponderada", () => {
    expect(mediana([])).toBeNull();
    expect(mediana([3, 1, 2])).toBe(2);
    expect(mediana([4, 1, 3, 2])).toBe(2.5);
    expect(medianaPonderada([])).toBeNull();
    expect(medianaPonderada([{ v: 1, peso: 1 }, { v: 10, peso: 5 }])).toBe(10);
    expect(medianaPonderada([{ v: 1, peso: 2 }, { v: 3, peso: 2 }])).toBe(2);
    expect(medianaPonderada([{ v: 1, peso: 0 }])).toBeNull();
  });

  it("agrupa horas en cubos con la mediana ponderada por tramos; las horas sin tramos no pesan", () => {
    const horas = [
      { hora: T0, pendiente_ppm_min: 1, tramos: 1, descartados: 0 },
      { hora: T0 + HORA, pendiente_ppm_min: 5, tramos: 3, descartados: 1 },
      { hora: T0 + 2 * HORA, pendiente_ppm_min: null, tramos: 0, descartados: 2 },
      { hora: T0 + DIA, pendiente_ppm_min: null, tramos: 0, descartados: 0 },
    ];
    expect(agruparMicelio(horas, (h) => Math.floor(h / DIA) * DIA)).toEqual([
      { t: T0, v: 5, tramos: 4, descartados: 3 },
      { t: T0 + DIA, v: null, tramos: 0, descartados: 0 },
    ]);
  });
});

describe("tramos con el ventilador apagado", () => {
  it("una subida conocida: la pendiente de cada tramo es la del CO₂", () => {
    const r = tramosMicelio(ciclos({ minutos: 120, subida: 2.5 }));
    // Seis ciclos de 20 min, cada uno con su parada.
    expect(r.validos).toHaveLength(6);
    for (const t of r.validos) {
      expect(t.pendiente_ppm_min).toBeCloseTo(2.5, 5);
      expect(t.r2).toBeCloseTo(1);
      // La primera lectura tras ventilar no cuenta.
      expect(t.desde_s - t.parada_s).toBe(2 * MIN);
      expect(t.puntos).toBe(18);
    }
    expect(r.descartados).toEqual([]);
  });

  it("descarta lo primero tras ventilar: la mezcla no tuerce la pendiente", () => {
    // La primera lectura tras parar aún arrastra la ventilación (el sensor tarda en
    // responder) y luego sube 2 ppm/min.
    const l: LecturaMicelio[] = [{ ts: T0, co2_ppm: 700, ventilador_on: 1 }];
    for (let m = 1; m <= 8; m++) l.push({ ts: T0 + m * MIN, co2_ppm: m === 1 ? 560 : 600 + 2 * m, ventilador_on: 0 });
    l.push({ ts: T0 + 9 * MIN, co2_ppm: 500, ventilador_on: 1 });
    const [t] = tramosMicelio(l).validos;
    expect(t.pendiente_ppm_min).toBeCloseTo(2, 5);
    // Sin el descarte, la pendiente saldría mucho menor.
    const sin = tramosMicelio(l, { ...PARAMETROS_MICELIO, descarte_s: 0 }).validos[0];
    expect(sin.pendiente_ppm_min).toBeGreaterThan(4);
  });

  it("los minutos con ventilación parten los tramos y no entran en ninguno", () => {
    // Ventilador 3 min de cada 15, a ratos a media potencia (fracción 0,5).
    const l = ciclos({ minutos: 60, encendido: 3, apagado: 12, subida: 4 }).map((x, i) =>
      i % 15 === 1 ? { ...x, ventilador_on: 0.5 } : x,
    );
    const r = tramosMicelio(l);
    expect(r.validos).toHaveLength(4);
    for (const t of r.validos) {
      expect(t.pendiente_ppm_min).toBeCloseTo(4, 5);
      expect(l.filter((x) => x.ts >= t.desde_s && x.ts <= t.hasta_s).every((x) => x.ventilador_on === 0)).toBe(true);
    }
  });

  it("un hueco dentro del tramo lo descarta; uno después de lo ajustado, no", () => {
    const l = ciclos({ minutos: 40, subida: 2 });
    // Faltan los minutos 8 a 10 (dentro del primer tramo) y una lectura del segundo viene sin CO₂.
    const conHuecos = l
      .filter((x) => x.ts < T0 + 8 * MIN || x.ts > T0 + 10 * MIN)
      .map((x) => (x.ts === T0 + 30 * MIN ? { ...x, co2_ppm: null } : x));
    // Un minuto suelto que falta (dos lecturas a 2 min) no es un hueco.
    expect(tramosMicelio(l.filter((x) => x.ts !== T0 + 8 * MIN)).validos).toHaveLength(2);
    const r = tramosMicelio(conHuecos);
    expect(r.validos).toEqual([]);
    expect(r.descartados.map((d) => d.motivo)).toEqual(["hueco", "hueco"]);

    // Un tramo de más de una hora con un hueco al final: lo ajustado (la primera hora) está entero.
    const largo = ciclos({ minutos: 90, encendido: 1, apagado: 89, subida: 1 }).filter((x) => x.ts < T0 + 80 * MIN || x.ts > T0 + 82 * MIN);
    const r2 = tramosMicelio(largo);
    expect(r2.validos).toHaveLength(1);
    // Parado desde el minuto 0: lo ajustado acaba en la última lectura antes de 90 s + 1 h.
    expect(r2.validos[0].hasta_s).toBe(T0 + 61 * MIN);
    expect(T0 + 61 * MIN).toBeLessThanOrEqual(T0 + PARAMETROS_MICELIO.descarte_s + PARAMETROS_MICELIO.ventana_max_s);
  });

  it("sin saber cuándo se paró el ventilador (empieza la serie, un hueco o una fila sin su dato) no cuenta", () => {
    const l = ciclos({ minutos: 20, subida: 2 }).slice(1); // empieza ya apagado
    expect(tramosMicelio(l).descartados.map((d) => d.motivo)).toEqual(["sin_parada"]);
    const viejas = ciclos({ minutos: 20, subida: 2 }).map((x, i) => (i === 0 ? { ...x, ventilador_on: null } : x));
    expect(tramosMicelio(viejas).descartados.map((d) => d.motivo)).toEqual(["sin_parada"]);
  });

  it("descarta los tramos cortos", () => {
    // Tres minutos parado: tras descartar el primero quedan dos lecturas.
    const r = tramosMicelio(ciclos({ minutos: 40, encendido: 2, apagado: 3, subida: 30 }));
    expect(r.validos).toEqual([]);
    expect(new Set(r.descartados.map((d) => d.motivo))).toEqual(new Set(["corto"]));
  });

  it("descarta los que no se separan del aire de fuera", () => {
    const r = tramosMicelio(ciclos({ minutos: 40, subida: 2, base: 420 }));
    // 420 + 2 × 19 no llega a 470.
    expect(r.validos).toEqual([]);
    expect(r.descartados.map((d) => d.motivo)).toEqual(["exterior", "exterior"]);
  });

  it("con el CO₂ cerca del máximo del sensor, corta el ajuste antes o lo descarta", () => {
    // Sube 1000 ppm/min desde 35 000: al tercer minuto pasa de 38 000.
    const r = tramosMicelio(ciclos({ minutos: 20, subida: 1000, base: 35_000 }));
    expect(r.validos).toEqual([]);
    expect(r.descartados.map((d) => d.motivo)).toEqual(["techo"]);
    // Más despacio, llega al techo tras un buen trozo: cuenta lo de antes.
    const lento = tramosMicelio(ciclos({ minutos: 60, encendido: 1, apagado: 59, subida: 100, base: 32_500 }));
    expect(lento.validos).toHaveLength(1);
    expect(lento.validos[0].pendiente_ppm_min).toBeCloseTo(100, 5);
    expect(lento.validos[0].hasta_s).toBeLessThan(T0 + 59 * MIN);
  });

  it("cada tramo se apunta en la hora en que acaba lo ajustado; por hora, la mediana", () => {
    // Una hora a 2 ppm/min y la siguiente a 6.
    const l = ciclos({ minutos: 120, subida: (t) => (t < T0 + HORA ? 2 : 6) });
    const horas = horasMicelio(tramosMicelio(l));
    expect(horas.map((h) => [h.hora, h.tramos])).toEqual([
      [T0, 3],
      [T0 + HORA, 3],
    ]);
    expect(horas[0].pendiente_ppm_min).toBeCloseTo(2, 5);
    expect(horas[1].pendiente_ppm_min).toBeCloseTo(6, 5);
  });
});

describe("tendencia de los últimos días", () => {
  const dias = (valores: (number | null)[]): PuntoMicelio[] =>
    valores.map((v, i) => ({ t: T0 + i * DIA, v, tramos: v === null ? 0 : 50, descartados: 0 }));

  it("en aumento, estable o a la baja según los 3 últimos días frente a los 4 anteriores", () => {
    expect(tendenciaMicelio(dias([1, 1.1, 1, 1.2, 2, 2.2, 2.4])).tendencia).toBe("aumento");
    expect(tendenciaMicelio(dias([3, 3.1, 2.9, 3, 3.1, 3, 2.95])).tendencia).toBe("estable");
    const baja = tendenciaMicelio(dias([5, 5.2, 4.8, 5, 3, 2.5, 2]));
    expect(baja.tendencia).toBe("baja");
    expect(baja.reciente).toBe(2.5);
    expect(baja.anterior).toBe(5);
    expect(baja.cambio).toBeCloseTo(-0.5);
  });

  it("con pendientes pequeñas, un cambio relativo grande pero de décimas es estable", () => {
    expect(tendenciaMicelio(dias([0.2, 0.2, 0.2, 0.2, 0.35, 0.35, 0.35])).tendencia).toBe("estable");
  });

  it("sin dos días con dato a cada lado, no hay tendencia", () => {
    expect(tendenciaMicelio(dias([null, null, 1, 1, 2, 2, 2])).tendencia).toBe("aumento");
    expect(tendenciaMicelio(dias([null, null, null, 1, 2, 2, 2])).tendencia).toBe("sin-datos");
    expect(tendenciaMicelio(dias([1, 1, 1, 1, 2, null, null])).tendencia).toBe("sin-datos");
    expect(tendenciaMicelio([]).tendencia).toBe("sin-datos");
  });
});

describe("con la base de datos", () => {
  let db: DatabaseSync;
  let caja1: number;
  let caja2: number;
  const sinPausa = async () => {};

  function insertar(estacion: number, l: LecturaMicelio[]) {
    const ins = db.prepare("INSERT INTO lecturas (estacion_id, ts, co2_ppm, ventilador_on) VALUES (?, ?, ?, ?)");
    for (const x of l) ins.run(estacion, x.ts, x.co2_ppm, x.ventilador_on);
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    const alta = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')");
    caja1 = Number(alta.run("AA:BB:CC:DD:EE:01", "caja1").lastInsertRowid);
    caja2 = Number(alta.run("AA:BB:CC:DD:EE:02", "caja2").lastInsertRowid);
  });
  afterEach(() => db.close());

  it("calcula y guarda por hora; la hora en curso no; es idempotente", () => {
    insertar(caja1, ciclos({ minutos: 3 * 60, subida: 3 }));
    const ahora = T0 + 2 * HORA + 30 * MIN;
    expect(calcularMicelio(caja1, T0, T0 + 3 * HORA, ahora, db)).toBe(2);
    const horas = horasMicelioGuardadas(caja1, T0, T0 + DIA, db);
    expect(horas.map((h) => [h.hora, h.tramos])).toEqual([
      [T0, 3],
      [T0 + HORA, 3],
    ]);
    expect(horas[0].pendiente_ppm_min).toBeCloseTo(3, 5);
    expect(calcularMicelio(caja1, T0, T0 + 3 * HORA, ahora, db)).toBe(2);
    expect(horasMicelioGuardadas(caja1, T0, T0 + DIA, db)).toEqual(horas);
  });

  it("una hora con lecturas y sin tramos útiles se guarda sin pendiente; las de la otra caja no se mezclan", () => {
    // Ventilador siempre encendido en caja2.
    insertar(caja2, Array.from({ length: 120 }, (_, i) => ({ ts: T0 + i * MIN, co2_ppm: 430, ventilador_on: 1 })));
    insertar(caja1, ciclos({ minutos: 120, subida: 1.5 }));
    expect(ponerAlDiaMicelio(caja2, T0 + 3 * HORA, db)).toBe(2);
    expect(horasMicelioGuardadas(caja2, T0, T0 + DIA, db).map((h) => [h.pendiente_ppm_min, h.tramos])).toEqual([
      [null, 0],
      [null, 0],
    ]);
    expect(horasMicelioGuardadas(caja1, T0, T0 + DIA, db)).toEqual([]);
  });

  it("se pone al día desde la última hora guardada, que se rehace", () => {
    const l = ciclos({ minutos: 4 * 60, subida: 2 });
    insertar(caja1, l.filter((x) => x.ts < T0 + 2 * HORA + 5 * MIN));
    expect(ponerAlDiaMicelio(caja1, T0 + 2 * HORA + 5 * MIN, db)).toBe(2);
    insertar(caja1, l.filter((x) => x.ts >= T0 + 2 * HORA + 5 * MIN));
    // Rehace la 2.ª hora y añade la 3.ª y la 4.ª.
    expect(ponerAlDiaMicelio(caja1, T0 + 5 * HORA, db)).toBe(3);
    expect(horasMicelioGuardadas(caja1, T0, T0 + DIA, db)).toHaveLength(4);
  });

  it("al cerrar una hora: con pocas pendientes, en el momento; con muchas, por lotes en segundo plano", async () => {
    insertar(caja1, ciclos({ minutos: 5 * 24 * 60, subida: 2 }));
    // Nada guardado todavía y cinco días de lecturas: no bloquea, lo deja por lotes.
    expect(micelioAlCerrarHora(caja1, T0 + 5 * DIA, db)).toBe(0);
    await vi.waitFor(() => expect(horasMicelioGuardadas(caja1, T0, T0 + 6 * DIA, db)).toHaveLength(5 * 24), { timeout: 4_000 });
    // Ya al día, la hora siguiente se calcula en el momento (rehaciendo la última).
    insertar(caja1, ciclos({ desde: T0 + 5 * DIA, minutos: 60, subida: 2 }));
    expect(micelioAlCerrarHora(caja1, T0 + 5 * DIA + HORA, db)).toBe(2);
  });

  it("el mantenimiento la rellena hacia atrás y la calcula antes de que la retención borre las filas por minuto", async () => {
    insertar(caja1, ciclos({ minutos: 3 * 24 * 60, subida: 2 }));
    const ahora = T0 + 20 * DIA;
    const borradas = await aplicarRetencion(10, { db, ahora: () => ahora * 1000, pausa: sinPausa });
    expect(borradas).toBe(3 * 24 * 60);
    const horas = horasMicelioGuardadas(caja1, T0, ahora, db);
    expect(horas).toHaveLength(72);
    expect(horas.every((h) => h.tramos === 3)).toBe(true);
    // Sin filas por minuto, otra pasada no toca lo guardado.
    const r = await mantenerHistorico(10, { db, ahora: () => ahora * 1000, pausa: sinPausa });
    expect(r.micelio).toBe(0);
    expect(horasMicelioGuardadas(caja1, T0, ahora, db)).toEqual(horas);
    expect(await rellenarMicelio({ db, ahora: () => ahora * 1000, pausa: sinPausa })).toBe(0);
  });

  it("la serie por días sigue el reloj de la zona", () => {
    insertar(caja1, ciclos({ minutos: 2 * 24 * 60, subida: (t) => (t < T0 + DIA ? 2 : 4) }));
    ponerAlDiaMicelio(caja1, T0 + 3 * DIA, db);
    const s = serieMicelio(caja1, T0, T0 + 2 * DIA, DIA, UTC, db);
    expect(s.map((p) => p.t)).toEqual([T0, T0 + DIA]);
    expect(s[0].v).toBeCloseTo(2, 5);
    expect(s[1].v).toBeCloseTo(4, 5);
    expect(s[0].tramos).toBe(72);
  });

  it("el explorador la pide como magnitud y cada punto lleva la de su hora o la de su cubo", () => {
    insertar(caja1, ciclos({ minutos: 2 * 60, subida: (t) => (t < T0 + HORA ? 2 : 6) }));
    ponerAlDiaMicelio(caja1, T0 + 3 * HORA, db);
    const vacios = [T0 + 10 * MIN, T0 + HORA + 10 * MIN, T0 + 2 * HORA + 10 * MIN].map((t) => ({ t }) as never);
    const finos = anadirMicelio(vacios, caja1, 600, false, UTC, db);
    expect(finos.map((p) => p.micelio_ppm_min?.toFixed(1) ?? null)).toEqual(["2.0", "6.0", null]);
    const gruesos = anadirMicelio([{ t: T0 } as never], caja1, 3 * HORA, true, UTC, db);
    expect(gruesos[0].micelio_ppm_min).toBeCloseTo(4, 5);

    // En el explorador de verdad, con las filas por minuto (aquí solo llevan CO₂ y ventilador).
    const datos = cargarExplorador(leerEstado({ e: String(caja1), m: "micelio,co2", r: "libre", desde: "2026-12-01", hasta: "2026-12-01" }), {
      db,
      zona: UTC,
      ahora_s: T0 + 3 * HORA,
    });
    const serie = serieDe(datos.series[0].puntos, "micelio").filter((p) => p.v !== null);
    expect(serie.length).toBeGreaterThan(0);
    expect(MAGNITUDES.micelio.unidad).toBe("ppm/min");
    expect(enlaceAGraficas({ cultivo: 3, magnitudes: ["micelio", "co2"] })).toBe("/graficas?c=3&m=co2,micelio");
  });

  it("la de un cultivo: cada caja durante su estancia, y con quién compartió caja", () => {
    insertar(caja1, ciclos({ minutos: 3 * 24 * 60, subida: 2 }));
    insertar(caja2, ciclos({ minutos: 3 * 24 * 60, subida: 5 }));
    ponerAlDiaMicelio(caja1, T0 + 4 * DIA, db);
    ponerAlDiaMicelio(caja2, T0 + 4 * DIA, db);
    const c = crearCultivo(caja1, { nombre: "Gírgola", inicio: T0 }, db);
    const otro = crearCultivo(caja2, { nombre: "Shiitake", inicio: T0 }, db);
    moverCultivo(c.id, caja2, T0 + DIA, db, T0 + 2 * DIA);
    const m = micelioDeCultivo(c, T0 + 3 * DIA, UTC, db);
    // Tres días de vida: tramos de 3 h.
    expect(m.cubo_s).toBe(3 * HORA);
    expect(m.cajas.map((x) => [x.nombre, x.desde_s, x.hasta_s])).toEqual([
      ["caja1", T0, T0 + DIA],
      ["caja2", T0 + DIA, T0 + 3 * DIA],
    ]);
    expect(m.cajas[0].puntos.every((p) => Math.abs((p.v ?? 0) - 2) < 1e-6)).toBe(true);
    expect(m.cajas[1].puntos.every((p) => Math.abs((p.v ?? 0) - 5) < 1e-6)).toBe(true);
    expect(m.compartida.map((x) => x.id)).toEqual([otro.id]);
    expect(micelioDeCultivo(otro, T0 + 3 * DIA, UTC, db).compartida.map((x) => x.nombre)).toEqual(["Gírgola"]);
  });

  it("el resumen de los últimos días: tendencia y su línea", () => {
    // 7 días: los 4 primeros a 2 ppm/min y los 3 últimos a 4.
    insertar(caja1, ciclos({ minutos: 7 * 24 * 60, subida: (t) => (t < T0 + 4 * DIA ? 2 : 4) }));
    const ahora = T0 + 7 * DIA - 30 * MIN;
    ponerAlDiaMicelio(caja1, ahora, db);
    const r = resumenMicelio(caja1, ahora, UTC, -Infinity, db);
    expect(r.dias).toHaveLength(7);
    expect(r.tendencia).toBe("aumento");
    expect(r.reciente).toBeCloseTo(4, 5);
    expect(r.anterior).toBeCloseTo(2, 5);
    expect(r.linea.length).toBe(28);
    // Desde el inicio del cultivo: menos días, sin tendencia.
    expect(resumenMicelio(caja1, ahora, UTC, T0 + 5 * DIA, db).tendencia).toBe("sin-datos");
  });
});

describe("en pantalla", () => {
  const datos = {
    cubo_s: DIA,
    cajas: [
      {
        estacion_id: 1,
        nombre: "caja1",
        desde_s: T0,
        hasta_s: T0 + 10 * DIA,
        puntos: Array.from({ length: 10 }, (_, i) => ({ t: T0 + i * DIA, v: i === 4 ? null : 1 + i * 0.5, tramos: 40, descartados: 2 })),
      },
    ],
    tramos: 360,
    descartados: 20,
    compartida: [],
  };

  it("la sección del cultivo: explicación, gráfica con sus marcas y el enlace al explorador", () => {
    const html = renderToStaticMarkup(
      createElement(SeccionMicelio, {
        cultivoId: 7,
        datos,
        visible: { desde_s: T0, hasta_s: T0 + 10 * DIA },
        marcas: [{ t: T0 + 5 * DIA, tipo: "cosecha", texto: "Cosecha: 300 g", estacion_id: 1 }],
        zona: UTC,
      }),
    );
    expect(html).toContain("data-explicacion-micelio");
    expect(html).toContain("no como medida absoluta ni para comparar cajas distintas");
    expect(html).toContain("Actividad del micelio (subida del CO₂ con el ventilador parado)");
    expect(html).toContain("Cosecha: 300 g");
    expect(html).toContain("360 tramos útiles");
    expect(html).toContain("y 20 que no sirvieron");
    expect(html).toContain('href="/graficas?c=7&amp;m=co2,micelio"');
    expect(html).not.toContain("data-micelio-compartida");
  });

  it("con la caja compartida lo dice; sin datos, el estado vacío", () => {
    const html = renderToStaticMarkup(
      createElement(SeccionMicelio, {
        cultivoId: 7,
        datos: { ...datos, cajas: [{ ...datos.cajas[0], puntos: [] }], tramos: 0, descartados: 31, compartida: [{ id: 8, nombre: "Shiitake", estacion_nombre: "caja1" }] },
        visible: { desde_s: T0, hasta_s: T0 + 10 * DIA },
        marcas: [],
        zona: UTC,
      }),
    );
    expect(html).toContain("data-micelio-compartida");
    expect(html).toContain("«Shiitake»");
    expect(html).toContain("la de la caja entera");
    expect(html).toContain("data-micelio-vacio");
    expect(html).toContain("Hay 31 tramos que no han servido");
    expect(html).not.toContain("<figure");
  });

  it("el resumen de «Cómo va»: la frase de la tendencia y la minigráfica", () => {
    const dias = Array.from({ length: 7 }, (_, i) => ({ t: T0 + i * DIA, v: i < 4 ? 2 : 4, tramos: 50, descartados: 0 }));
    const resumen = { ...tendenciaMicelio(dias), dias, linea: dias, desde_s: T0, hasta_s: T0 + 7 * DIA };
    const html = renderToStaticMarkup(createElement(ResumenActividadMicelio, { resumen, companeros: [], href: "/cultivos/1/rendimiento#micelio" }));
    expect(html).toContain('data-micelio-tendencia="aumento"');
    expect(html).toContain("<strong>Actividad en aumento</strong> (4,0 ppm/min en los últimos días, frente a 2,0 ppm/min antes)");
    expect(html).toContain('data-minigrafica="co2"');
    expect(html).toContain("últimos días, en tramos de 6 h: de 2,0 a 4,0 ppm/min");
    expect(html).toContain("no es una medida absoluta");
  });
});
