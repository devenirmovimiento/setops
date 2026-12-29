// Tablero de rendimiento y cosechas (/rendimiento): filtros de la URL, fichas de cada cultivo
// (sin peso de sustrato, sin cosechas, con traslado), grupos con poca muestra, indicadores,
// curvas acumuladas, cosechas por semana y por mes, tramo de fructificación y clima,
// estimación de la próxima oleada, coste por kilo y cerrados por contaminación, CSV y la
// página (sin una consulta de costes por cultivo).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { anotar, cerrarCultivo, crearCultivo, moverCultivo } from "@/lib/cultivos";
import { db } from "@/lib/db";
import { informeCultivo } from "@/lib/informe-cultivo";
import { crearInsumo, registrarMovimiento } from "@/lib/inventario";
import { guardarReceta } from "@/lib/recetas";
import { csvRendimiento, CABECERA_RENDIMIENTO_CSV, respuestaExportacionRendimiento } from "@/lib/exportar-cultivos";
import {
  agruparFichas,
  climaYRendimiento,
  cosechasEnElTiempo,
  curvasCosecha,
  fichasRendimiento,
  filtrarFichas,
  indicadores,
  leerPeticionRendimiento,
  media,
  MINIMO_GRUPO,
  pocoParaComparar,
  proximasOleadas,
  SIN_ESPECIE,
  tramoFructificacion,
  type FichaRendimiento,
  type FiltrosRendimiento,
} from "@/lib/tablero-rendimiento";
import { soloAncha } from "./variante-ancha";

const ZONA = "Europe/Madrid";
const HORA = 3600;
const DIA = 86_400;
// 2026-09-01 00:00 en Madrid (UTC+2). Cada cosa pasa a mediodía del día `d`.
const D0 = Date.UTC(2026, 7, 31, 22, 0) / 1000;
const t = (d: number) => D0 + d * DIA + 12 * HORA;
// 2026-12-30 a mediodía.
const AHORA = t(120);

const SIN_FILTROS: FiltrosRendimiento = { desde: null, hasta: null, especie: null, caja: null };

let caja1 = 0;
let caja2 = 0;
const id: Record<string, number> = {};
let fichas: FichaRendimiento[] = [];
const ficha = (nombre: string) => fichas.find((f) => f.cultivo.nombre === nombre)!;

beforeAll(() => {
  const d = db();
  const alta = d.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual') RETURNING id");
  caja1 = Number((alta.get("AA:BB:CC:DD:EE:11", "caja1", "x") as { id: number }).id);
  caja2 = Number((alta.get("AA:BB:CC:DD:EE:12", "caja2", "y") as { id: number }).id);

  // A: Gírgola en caja1, con fase de fructificación, dos oleadas (10 días entre ellas) y una incidencia.
  id.A = crearCultivo(caja1, { nombre: "A", especie: "Gírgola", sustrato_g: 1000, inicio: t(0) }).id;
  guardarReceta(
    {
      nombre: "Receta rápida",
      fases: [
        { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14 },
        { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null },
      ],
    },
    null,
    d,
  );
  d.prepare("UPDATE cultivos SET receta = 'Receta rápida' WHERE id = ?").run(id.A);
  anotar(id.A, { tipo: "fase", texto: "Fructificación", ts: t(14) });
  anotar(id.A, { tipo: "cosecha", peso_g: 300, oleada: 1, ts: t(20) });
  anotar(id.A, { tipo: "incidencia", texto: "Moho verde", ts: t(25) });
  anotar(id.A, { tipo: "cosecha", peso_g: 200, oleada: 2, ts: t(30) });
  cerrarCultivo(id.A, t(40));
  // Dos días de lecturas en la fructificación: humedad en consigna, temperatura fuera, CO₂ bajo el máximo.
  const ins = d.prepare(
    `INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm,
       hr_objetivo_pct, hr_banda_pct, t_objetivo_c, t_banda_c, co2_maximo_ppm)
     VALUES (?, ?, 90, 25, 600, 90, 5, 20, 2, 1000)`,
  );
  d.exec("BEGIN");
  for (let s = t(14); s < t(16); s += 60) ins.run(caja1, s);
  d.exec("COMMIT");

  // C: Gírgola en caja2 sin peso de sustrato.
  id.C = crearCultivo(caja2, { nombre: "C", especie: "Gírgola", inicio: t(5) }).id;
  anotar(id.C, { tipo: "cosecha", peso_g: 250, oleada: 1, ts: t(27) });
  cerrarCultivo(id.C, t(35));

  // B: Gírgola en caja1, dos oleadas (8 días), sin cambios de fase.
  id.B = crearCultivo(caja1, { nombre: "B", especie: "Gírgola", sustrato_g: 1000, inicio: t(41) }).id;
  anotar(id.B, { tipo: "cosecha", peso_g: 400, oleada: 1, ts: t(59) });
  anotar(id.B, { tipo: "cosecha", peso_g: 100, oleada: 2, ts: t(67) });
  cerrarCultivo(id.B, t(76));

  // F: Gírgola cerrada por contaminación sin ninguna cosecha.
  id.F = crearCultivo(caja2, { nombre: "F", especie: "Gírgola", sustrato_g: 500, inicio: t(45) }).id;
  cerrarCultivo(id.F, t(70), d, { motivo: "contaminado" });

  // D: Shiitake en curso: cosecha en caja1 y luego se traslada a caja2.
  id.D = crearCultivo(caja1, { nombre: "D", especie: "Shiitake", sustrato_g: 2000, inicio: t(80) }).id;
  anotar(id.D, { tipo: "cosecha", peso_g: 100, oleada: 1, ts: t(85) });
  moverCultivo(id.D, caja2, t(90), db(), t(90));

  // E: Gírgola en curso con una oleada hace 5 días.
  id.E = crearCultivo(caja2, { nombre: "E", especie: "Gírgola", sustrato_g: 1000, inicio: t(100) }).id;
  anotar(id.E, { tipo: "cosecha", peso_g: 150, oleada: 1, ts: t(115) });

  // Insumos a 2 € el kg: A gasta 3 kg (6 € por 500 g: 12 €/kg), B 2 kg (4 € por 500 g: 8 €/kg),
  // C 1 kg (2 € por 250 g: 8 €/kg), F 1 kg (sin cosechas: sin coste por kilo).
  const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", precio: 2 }, { existenciasIniciales: 20, zona: ZONA }, d);
  for (const [c, kg] of [
    [id.A, 3],
    [id.B, 2],
    [id.C, 1],
    [id.F, 1],
  ] as const) {
    registrarMovimiento(paja.id, { tipo: "salida", cantidad: kg, cultivo_id: c }, ZONA, t(0), d);
  }

  fichas = fichasRendimiento(ZONA, AHORA, db());
});

describe("leerPeticionRendimiento", () => {
  it("lee los filtros, la agrupación y el periodo", () => {
    expect(
      leerPeticionRendimiento({ desde: "2026-09-01", hasta: "2026-10-01", especie: "Gírgola", caja: "3", agrupar: "caja", periodo: "mes" }, ZONA),
    ).toEqual({
      filtros: { desde: "2026-09-01", hasta: "2026-10-01", especie: "Gírgola", caja: 3 },
      agrupar: "caja",
      periodo: "mes",
      avisos: [],
    });
  });

  it("sin nada: sin filtros, por especie y el periodo lo elige el tablero", () => {
    expect(leerPeticionRendimiento({}, ZONA)).toEqual({ filtros: SIN_FILTROS, agrupar: "especie", periodo: null, avisos: [] });
  });

  it("lo que no vale se ignora y se dice; las fechas al revés se cambian de sitio", () => {
    const p = leerPeticionRendimiento({ desde: "ayer", caja: "x", agrupar: "color", periodo: "año" }, ZONA);
    expect(p.filtros).toEqual(SIN_FILTROS);
    expect(p.agrupar).toBe("especie");
    expect(p.periodo).toBeNull();
    expect(p.avisos).toHaveLength(2);
    const r = leerPeticionRendimiento({ desde: "2026-10-01", hasta: "2026-09-01" }, ZONA);
    expect(r.filtros).toMatchObject({ desde: "2026-09-01", hasta: "2026-10-01" });
    expect(r.avisos[0]).toMatch(/cambiado de sitio/);
  });
});

describe("fichas de cada cultivo", () => {
  it("del más reciente al más antiguo, con oleadas, gramos por oleada e incidencias", () => {
    expect(fichas.map((f) => f.cultivo.nombre)).toEqual(["E", "D", "F", "B", "C", "A"]);
    const a = ficha("A");
    expect(a.oleadas).toBe(2);
    expect(a.gramos_por_oleada).toBe(250);
    expect(a.incidencias).toBe(1);
    expect(a.rendimiento.dias_hasta_primera).toBe(20);
    expect(a.cultivo.eficiencia_pct).toBe(50);
  });

  it("sin peso de sustrato: sin eficiencia, pero con gramos por oleada", () => {
    const c = ficha("C");
    expect(c.cultivo.eficiencia_pct).toBeNull();
    expect(c.gramos_por_oleada).toBe(250);
  });

  it("sin cosechas: cero oleadas, sin gramos por oleada ni días hasta la primera", () => {
    const f = ficha("F");
    expect(f.oleadas).toBe(0);
    expect(f.gramos_por_oleada).toBeNull();
    expect(f.rendimiento.dias_hasta_primera).toBeNull();
    expect(f.cultivo.eficiencia_pct).toBe(0);
  });

  it("con traslado: cuenta en la caja en la que estaba en su primera cosecha", () => {
    const d = ficha("D");
    expect(d.cultivo.estacion_id).toBe(caja2);
    expect(d.caja).toEqual({ id: caja1, nombre: "caja1" });
    // Sin cosechas, la caja en la que está o se cerró.
    expect(ficha("F").caja.id).toBe(caja2);
  });
});

describe("coste por kilo de cada cultivo", () => {
  it("el de sus insumos por kilo cosechado; sin cosechas, sin dato", () => {
    expect(ficha("A").coste).toMatchObject({ insumos: 6, energia: null, total: 6, por_kg: 12, incompleto: false });
    expect(ficha("B").coste.por_kg).toBe(8);
    expect(ficha("C").coste.por_kg).toBe(8);
    expect(ficha("F").coste).toMatchObject({ total: 2, por_kg: null });
    // Sin gastos, sin coste: nunca un cero.
    expect(ficha("E").coste).toMatchObject({ total: null, por_kg: null });
  });

  it("coincide con la del informe del cultivo (sin precio del kWh)", () => {
    for (const n of ["A", "B", "C", "F"]) {
      expect(ficha(n).coste).toEqual(informeCultivo(id[n], AHORA, ZONA, db())!.coste);
    }
  });
});

describe("filtros", () => {
  const nombres = (f: FiltrosRendimiento) => filtrarFichas(fichas, f, ZONA, AHORA).map((x) => x.cultivo.nombre);

  it("por fechas: los que estuvieron en marcha algún día del rango", () => {
    expect(nombres({ ...SIN_FILTROS, desde: "2026-12-01" })).toEqual(["E", "D"]);
    expect(nombres({ ...SIN_FILTROS, hasta: "2026-09-06" })).toEqual(["C", "A"]);
    // El día de «hasta» cuenta entero: C empieza el 6 a mediodía.
    expect(nombres({ ...SIN_FILTROS, desde: "2026-09-06", hasta: "2026-09-06" })).toEqual(["C", "A"]);
  });

  it("por especie y por caja", () => {
    expect(nombres({ ...SIN_FILTROS, especie: "Shiitake" })).toEqual(["D"]);
    expect(nombres({ ...SIN_FILTROS, especie: SIN_ESPECIE })).toEqual([]);
    expect(nombres({ ...SIN_FILTROS, caja: caja1 })).toEqual(["D", "B", "A"]);
  });
});

describe("grupos", () => {
  it("medias de los cerrados y, con pocos cultivos, sin media", () => {
    const [girgola, shiitake] = agruparFichas(fichas, "especie");
    expect(girgola.nombre).toBe("Gírgola");
    expect(girgola.cultivos).toBe(5);
    expect(girgola.cerrados).toBe(4);
    // A 50 %, B 50 %, F 0 % (C no tiene peso de sustrato).
    expect(girgola.eficiencia.n).toBe(3);
    expect(girgola.eficiencia.media).toBeCloseTo(100 / 3, 6);
    expect(girgola.gramos_por_oleada).toEqual({ n: 3, media: 250 });
    expect(girgola.oleadas).toEqual({ n: 4, media: 1.25 });
    // Los días hasta la primera cosecha cuentan también E, en curso.
    expect(girgola.dias_primera).toEqual({ n: 4, media: (20 + 22 + 18 + 15) / 4 });
    expect(girgola.incidencias).toEqual({ con: 1, n: 5, pct: 20 });
    // A 12, B 8 y C 8 €/kg; F no tiene cosechas.
    expect(girgola.coste_por_kg.n).toBe(3);
    expect(girgola.coste_por_kg.media).toBeCloseTo(28 / 3, 6);
    // F, de los cuatro cerrados.
    expect(girgola.contaminados).toEqual({ con: 1, n: 4, pct: 25 });
    expect(shiitake.nombre).toBe("Shiitake");
    expect(shiitake.eficiencia).toEqual({ n: 0, media: null });
    expect(shiitake.dias_primera).toEqual({ n: 1, media: null });
    expect(shiitake.incidencias.pct).toBeNull();
    expect(shiitake.coste_por_kg).toEqual({ n: 0, media: null });
    expect(shiitake.contaminados).toEqual({ con: 0, n: 0, pct: null });
  });

  it("por receta: con un solo cultivo, ni coste por kilo ni contaminados; su cifra, la de su informe", () => {
    const rapida = agruparFichas(fichas, "receta").find((g) => g.nombre === "Receta rápida")!;
    expect(rapida.coste_por_kg).toEqual({ n: 1, media: null });
    expect(rapida.contaminados).toEqual({ con: 0, n: 1, pct: null });
    // La muestra del grupo es la cifra del cultivo, la misma del informe.
    const [a] = filtrarFichas(fichas, SIN_FILTROS, ZONA, AHORA).filter((f) => f.cultivo.receta === "Receta rápida");
    expect(media([a.coste.por_kg!], 1).media).toBe(informeCultivo(id.A, AHORA, ZONA, db())!.coste.por_kg);
    expect(MINIMO_GRUPO).toBe(3);
  });

  it("por lote de origen: todos en «Sin lote externo», con las dos cifras", () => {
    const [sin] = agruparFichas(fichas, "lote");
    expect(sin.cultivos).toBe(6);
    expect(sin.contaminados).toEqual({ con: 1, n: 4, pct: 25 });
    expect(sin.coste_por_kg.media).toBeCloseTo(28 / 3, 6);
  });

  it("los costes de los insumos se leen de una vez, no cultivo a cultivo", () => {
    const d = db();
    const preparar = d.prepare.bind(d);
    const consultas: string[] = [];
    d.prepare = ((sql: string) => {
      consultas.push(sql);
      return preparar(sql);
    }) as typeof d.prepare;
    try {
      fichasRendimiento(ZONA, AHORA, d);
    } finally {
      d.prepare = preparar;
    }
    expect(consultas.filter((s) => /movimientos_insumo/.test(s))).toHaveLength(1);
    // Ni la energía, que exigiría recorrer la actividad de cada cultivo.
    expect(consultas.filter((s) => /\bFROM\s+(lecturas|lecturas_hora|consumo_salidas)\b/.test(s))).toEqual([]);
  });

  it("por receta y por caja", () => {
    expect(agruparFichas(fichas, "receta").map((g) => [g.nombre, g.cultivos])).toEqual([
      ["Sin receta", 5],
      ["Receta rápida", 1],
    ]);
    expect(agruparFichas(fichas, "caja").map((g) => [g.nombre, g.cultivos])).toEqual([
      ["caja1", 3],
      ["caja2", 3],
    ]);
  });

  it("media() y el texto de poca muestra", () => {
    expect(media([1, 2])).toEqual({ n: 2, media: null });
    expect(media([1, 2, 6])).toEqual({ n: 3, media: 3 });
    expect(media([4], 1)).toEqual({ n: 1, media: 4 });
    expect(pocoParaComparar(2)).toBe("2 cultivos: poco para comparar");
    expect(pocoParaComparar(1)).toBe("1 cultivo: poco para comparar");
    expect(pocoParaComparar(0)).toBe("sin datos");
  });
});

describe("indicadores", () => {
  it("kilos del mes y del año, eficiencia media, cerrados y días hasta la primera cosecha", () => {
    const i = indicadores(fichas, ZONA, AHORA);
    expect(i.mes).toBe("diciembre de 2026");
    expect(i.mes_g).toBe(150);
    expect(i.anio_g).toBe(1500);
    expect(i.cerrados).toBe(4);
    expect(i.en_curso).toBe(2);
    expect(i.eficiencia.media).toBeCloseTo(100 / 3, 6);
    expect(i.dias_primera).toEqual({ n: 5, media: (15 + 5 + 18 + 22 + 20) / 5 });
  });
});

describe("curvas de cosecha acumulada", () => {
  it("una por cultivo con cosechas pesadas, desde el día 0 y hasta el cierre o hoy", () => {
    const { curvas, omitidas } = curvasCosecha(fichas, ZONA, AHORA);
    expect(omitidas).toBe(0);
    expect(curvas.map((c) => c.nombre)).toEqual(["E", "D", "B", "C", "A"]);
    const a = curvas.find((c) => c.nombre === "A")!;
    expect(a.puntos).toEqual([
      { dia: 0, g: 0 },
      { dia: 20, g: 300 },
      { dia: 30, g: 500 },
    ]);
    expect(a.dias).toBe(40);
    expect(curvas.find((c) => c.nombre === "E")!.dias).toBe(20);
  });
});

describe("cosechas en el tiempo", () => {
  it("por meses, apiladas por especie, con los totales", () => {
    const r = cosechasEnElTiempo(fichas, SIN_FILTROS, "mes", ZONA)!;
    expect(r.periodo).toBe("mes");
    expect(r.automatico).toBe(false);
    expect(r.especies).toEqual(["Gírgola", "Shiitake"]);
    expect(r.cubos.map((c) => [c.clave, c.etiqueta, c.por_especie, c.total])).toEqual([
      ["2026-09", "sept 2026", [550, 0], 550],
      ["2026-10", "oct 2026", [600, 0], 600],
      ["2026-11", "nov 2026", [100, 100], 200],
      ["2026-12", "dic 2026", [150, 0], 150],
    ]);
  });

  it("sin pedir periodo y con menos de 120 días entre cosechas, por semanas de lunes a domingo, también las vacías", () => {
    const r = cosechasEnElTiempo(fichas, SIN_FILTROS, null, ZONA)!;
    expect(r.periodo).toBe("semana");
    expect(r.automatico).toBe(true);
    // La primera cosecha es el lunes 21 de septiembre; la última, el viernes 25 de diciembre.
    expect(r.cubos[0].clave).toBe("2026-09-21");
    expect(r.cubos[0].etiqueta).toBe("21 sept");
    expect(r.cubos.at(-1)!.clave).toBe("2026-12-21");
    expect(r.cubos).toHaveLength(14);
    expect(r.cubos.reduce((s, c) => s + c.total, 0)).toBe(1500);
    expect(r.cubos.some((c) => c.total === 0)).toBe(true);
  });

  it("solo las cosechas del rango de fechas; sin ninguna, null", () => {
    const r = cosechasEnElTiempo(fichas, { ...SIN_FILTROS, desde: "2026-12-01" }, "mes", ZONA)!;
    expect(r.cubos.map((c) => c.total)).toEqual([150]);
    expect(cosechasEnElTiempo(fichas, { ...SIN_FILTROS, hasta: "2026-09-10" }, null, ZONA)).toBeNull();
  });
});

describe("clima y rendimiento", () => {
  it("el tramo de fructificación: su fase, la de la primera cosecha o todo el cultivo", () => {
    const cultivo = { inicio: 0, fin: 100 * DIA };
    const fase = (n: number, ts: number, texto: string) => ({ id: n, ts, tipo: "fase" as const, texto });
    const claseDe = (nombre: string) => (nombre === "Oleadas" ? ("produccion" as const) : null);
    // La fase la da su clase, no su nombre.
    expect(tramoFructificacion(cultivo, [fase(1, 10 * DIA, "Colonización"), fase(2, 30 * DIA, "Oleadas")], 40 * DIA, 0, claseDe)).toEqual({
      desde_s: 30 * DIA,
      hasta_s: 100 * DIA,
      origen: { tipo: "fase", fase: "Oleadas" },
    });
    expect(tramoFructificacion(cultivo, [fase(1, 10 * DIA, "Colonización"), fase(2, 30 * DIA, "Inducción")], 40 * DIA, 0)).toEqual({
      desde_s: 30 * DIA,
      hasta_s: 100 * DIA,
      origen: { tipo: "primera-cosecha", fase: "Inducción" },
    });
    expect(tramoFructificacion(cultivo, [], 40 * DIA, 0)).toEqual({ desde_s: 0, hasta_s: 100 * DIA, origen: { tipo: "todo" } });
    expect(tramoFructificacion(cultivo, [fase(1, 10 * DIA, "Colonización")], null, 0)).toBeNull();
  });

  it("un punto por cultivo cerrado con peso de sustrato y fructificación, con su tiempo en consigna", () => {
    const puntos = climaYRendimiento(fichas, AHORA, db());
    // F no tiene cosechas ni fase de fructificación; C no tiene peso de sustrato.
    expect(puntos.map((p) => p.nombre)).toEqual(["B", "A"]);
    const a = puntos[1];
    expect(a.origen).toEqual({ tipo: "fase", fase: "Fructificación" });
    expect(a.desde_s).toBe(t(14));
    expect(a.hasta_s).toBe(t(40));
    expect(a.en_consigna).toEqual({ humedad: 100, temperatura: 0, co2: 100 });
    expect(puntos[0].origen).toEqual({ tipo: "todo" });
    expect(puntos[0].en_consigna).toEqual({ humedad: null, temperatura: null, co2: null });
  });
});

describe("próxima oleada", () => {
  const proximas = () => proximasOleadas(fichas.filter((f) => f.en_curso), fichas, ZONA, AHORA);

  it("con intervalos de los cerrados de su especie: rango del más corto al más largo", () => {
    const e = proximas().find((p) => p.nombre === "E")!;
    expect(e.ultima_oleada).toBe(1);
    expect(e.dias_desde_ultima).toBe(5);
    expect(e.base).toMatchObject({ propios: [], ajenos: [8, 10], cultivos_ajenos: 2, minimo: 8, maximo: 10, tipico: 9, estado: "por-venir" });
    // Del 25 de diciembre: entre el 2 y el 4 de enero.
    expect(e.base!.desde_s).toBe(Date.UTC(2027, 0, 1, 23) / 1000);
    expect(e.base!.hasta_s).toBe(Date.UTC(2027, 0, 3, 23) / 1000);
  });

  it("sin intervalos (ni propios ni de su especie) no se estima", () => {
    const d = proximas().find((p) => p.nombre === "D")!;
    expect(d.base).toBeNull();
  });

  it("si ya ha pasado el rango, lo dice", () => {
    const tarde = proximasOleadas(fichas.filter((f) => f.en_curso), fichas, ZONA, t(130)).find((p) => p.nombre === "E")!;
    expect(tarde.base!.estado).toBe("pasada");
  });

  it("los cultivos cerrados no se estiman", () => {
    expect(proximasOleadas(fichas.filter((f) => !f.en_curso), fichas, ZONA, AHORA)).toEqual([]);
  });
});

describe("CSV del tablero", () => {
  it("una línea por cultivo con sus cifras", () => {
    const csv = csvRendimiento(fichas, ZONA).trim().split("\n");
    expect(csv[0]).toBe(CABECERA_RENDIMIENTO_CSV);
    expect(csv).toHaveLength(7);
    const a = csv.find((l) => l.startsWith(`${id.A},`))!;
    expect(a).toBe(
      `${id.A},A,Gírgola,Receta rápida,caja1,cerrado,2026-09-01T12:00:00+02:00,2026-10-11T12:00:00+02:00,1000,500,50,2,250,20,10,1,12,,seta,,0,0,0`,
    );
    expect(csv.find((l) => l.startsWith(`${id.F},`))).toContain(",cerrado,");
    // Las columnas nuevas, al final: coste de los insumos por kilo, motivo del cierre, tipo de cultivo, ejemplares y lo contado por unidad.
    expect(CABECERA_RENDIMIENTO_CSV.endsWith(",incidencias,coste_insumos_por_kg,cierre_motivo,tipo,ejemplares,cosechado_unidades,cosechado_manojos,cosechado_bandejas")).toBe(true);
    expect(csv.find((l) => l.startsWith(`${id.F},`))).toMatch(/,,contaminado,seta,,0,0,0$/);
    expect(csv.find((l) => l.startsWith(`${id.B},`))).toMatch(/,8,,seta,,0,0,0$/);
  });

  it("con los filtros de la página", async () => {
    const r = respuestaExportacionRendimiento(new URLSearchParams({ especie: "Shiitake" }), { db: db(), zona: ZONA, ahora_s: AHORA });
    expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="setops-rendimiento.csv"');
    const lineas = (await r.text()).trim().split("\n");
    expect(lineas).toHaveLength(2);
    expect(lineas[1]).toContain(",D,Shiitake,,caja1,en_curso,");
  });
});

describe("página /rendimiento", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AHORA * 1000);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  const pagina = async (parametros: Record<string, string> = {}) => {
    const { default: Rendimiento } = await import("@/app/rendimiento/page");
    return renderToStaticMarkup(createElement("div", null, await Rendimiento({ searchParams: Promise.resolve(parametros) })));
  };

  it("indicadores, grupos con su aviso de poca muestra, curvas, cosechas, clima y próxima oleada", async () => {
    const html = await pagina();
    expect(html).toContain("<h1>Rendimiento</h1>");
    expect(html).toContain("data-indicadores");
    expect(html).toContain("1,5 kg");
    expect(html).toContain('data-tabla-grupos="especie"');
    expect(html).toContain("1 cultivo: poco para comparar");
    expect(html).toContain("33,3 %");
    // Solo Gírgola da medias: con un grupo no hay barras, y se dice cuándo saldrán.
    expect(html).not.toContain("data-metrica=");
    expect(html).toContain("Con dos especies o más con al menos 3 cultivos cerrados cada una, aquí se comparan.");
    expect(html).toContain("Cerrados por contaminación");
    expect(html).toContain("25 %");
    expect(html).toContain("9,33 por kg");
    // Cada cultivo, con su coste de insumos por kilo (el del informe) y su motivo de cierre.
    expect(html).toContain("12,00 por kg");
    expect(html).toContain(">contaminado<");
    // Cultivo a cultivo, cerrados y en curso.
    expect(html).toContain("data-tabla-cultivos");
    for (const n of ["A", "B", "C", "D", "E", "F"]) expect(html).toContain(`data-cultivo="${n}"`);
    // Curvas con su alternativa en tabla.
    expect([...soloAncha(html).matchAll(/data-curva="([^"]+)"/g)].map((m) => m[1])).toEqual(["E", "D", "B", "C", "A"]);
    expect(html).toContain("Ver los datos en una tabla (gramos acumulados)");
    expect(html).toContain('data-periodo="semana"');
    expect([...html.matchAll(/data-nube-clima="true" data-variable="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "humedad",
      "temperatura",
      "co2",
    ]);
    expect(html).toContain("no se puede decir que el clima sea la causa");
    expect(html).toMatch(/data-proxima="E" data-estado="por-venir"/);
    expect(html).toContain("2 intervalos de 2 cultivos cerrados de «Gírgola» (8, 10 días)");
    expect(html).toMatch(/data-proxima="D" data-estado="sin-base"/);
    expect(html).toContain('href="/rendimiento/rendimiento.csv"');
  });

  it("agrupando por receta, el grupo de un cultivo dice «poco para comparar» en las dos cifras nuevas", async () => {
    const html = await pagina({ agrupar: "receta" });
    const fila = html.match(/<tr[^>]*>(?:(?!<\/tr>).)*Receta rápida(?:(?!<\/tr>).)*<\/tr>/s)![0];
    expect(fila.match(/1 cultivo: poco para comparar/g)!.length).toBeGreaterThanOrEqual(7);
  });

  it("agrupa por caja y conserva los filtros en los enlaces y en el CSV", async () => {
    const html = await pagina({ agrupar: "caja", especie: "Gírgola" });
    expect(html).toContain('data-tabla-grupos="caja"');
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Por caja<\/a>/);
    expect(html).toContain('href="/rendimiento/rendimiento.csv?especie=G%C3%ADrgola"');
    expect(html).toContain('href="/rendimiento?agrupar=receta&amp;especie=G%C3%ADrgola#grupos"');
    expect(html).not.toContain('data-cultivo="D"');
    expect(html).toContain("Quitar los filtros");
  });

  it("si nada pasa el filtro, lo dice; un filtro que no vale, avisa", async () => {
    expect(await pagina({ especie: "Melena de león" })).toContain('data-rendimiento-vacio="filtro"');
    // Un solo cultivo: ningún grupo da media, y no se dibujan barras vacías.
    const solo = await pagina({ especie: "Shiitake" });
    expect(solo).toContain("data-sin-barras");
    expect(solo).not.toContain("data-metrica=");
    const html = await pagina({ desde: "mañana" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("no es una fecha");
  });

  it("la especie escrita con su científico sale y se filtra por su nombre común", async () => {
    const d = db();
    d.exec("SAVEPOINT especies");
    try {
      d.prepare("UPDATE cultivos SET especie = 'Pleurotus ostreatus' WHERE nombre IN ('A', 'E')").run();
      const html = await pagina({ especie: "Pleurotus ostreatus" });
      // Los enlaces conservan la URL tal cual llegó; lo que se lee va con el nombre común.
      expect(html.replace(/<[^>]*>/g, " ")).not.toContain("Pleurotus");
      expect(html).toMatch(/<option value="Gírgola" selected="">Gírgola<\/option>/);
      for (const n of ["A", "B", "C", "E", "F"]) expect(html).toContain(`data-cultivo="${n}"`);
    } finally {
      d.exec("ROLLBACK TO especies; RELEASE especies");
    }
  });

  it("con dos grupos con media, cada gráfica compara solo los que la tienen", async () => {
    const d = db();
    d.exec("SAVEPOINT dos_grupos");
    try {
      // Tres Shiitake cerrados sin cosechas y un Maitake: dos especies con media de oleadas, una sin nada.
      const caja = Number((d.prepare("SELECT id FROM estaciones WHERE nombre = 'caja1'").get() as { id: number }).id);
      for (const [i, especie] of ["Shiitake", "Shiitake", "Shiitake", "Maitake"].entries()) {
        const c = crearCultivo(caja, { nombre: `S${i}`, especie, inicio: AHORA - 3600 }, d);
        d.prepare("UPDATE cultivos SET fin = ? WHERE id = ?").run(AHORA - 60, c.id);
      }
      const html = await pagina();
      const oleadas = html.match(/id="resumen-barras-oleadas"[^>]*>([^<]*)</)![1];
      expect(oleadas).toContain("Gírgola: ");
      expect(oleadas).toContain("Shiitake: ");
      expect(oleadas).not.toContain("Maitake");
      // Los gramos por oleada solo los tiene Gírgola: esa gráfica no sale.
      expect(html).not.toContain('data-metrica="gramos_por_oleada"');
      // La tabla conserva todos los grupos.
      expect(html).toMatch(/<th[^>]*>Maitake<\/th>/);
    } finally {
      d.exec("ROLLBACK TO dos_grupos; RELEASE dos_grupos");
    }
  });
});
