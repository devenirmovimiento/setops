// Sonda opcional de temperatura del sustrato (docs/api.md: `sonda_sustrato`,
// `sensores.sustrato` y el fallo `sustrato`). Solo informa: el simulador la reproduce por
// encima del aire, el cliente la valida y la web la guarda, la resume por horas, la saca
// en el CSV, en la tarjeta y en la gráfica de temperatura, y avisa si el sustrato se
// calienta. Con un firmware sin la capacidad `sustrato`, o con el ajuste apagado, nada cambia.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Grafica } from "@/app/componentes/grafica";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { describirCambiosAjustes, validarFormularioAjustes, valoresAjustesDesde } from "@/lib/ajustes-formulario";
import { MotorAlertas, alertasActivas, alertasResueltas, configuracionAlertas } from "@/lib/alertas";
import {
  AJUSTES_DE_FABRICA,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conSondaSustrato,
  sinSensorDeposito,
  sinCorreccionSht45,
  sinCorreccionSustrato,
  sinCorreccionClima2,
  sinPolaridad,
  sinPotenciaVentilador,
  sinSondaSustrato,
  sinAutoajuste,
} from "@/lib/api-estacion/ajustes";
import { ErrorEstacion, comprobarAjustes, comprobarEstado } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import {
  CAPACIDADES,
  nombreOrigenFallo,
  temperaturaSustrato,
  type Ajustes,
  type EstadoEstacion,
} from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { CABECERA_CSV, respuestaExportacion } from "@/lib/exportar";
import {
  HORA_S,
  agregarHoras,
  guardarLectura,
  leerAgregadosHora,
  leerHistorico,
  type PuntoHistorico,
} from "@/lib/historico";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { soloAncha } from "./variante-ancha";

const MENSAJE = "La sonda del sustrato no responde: revisa el cable y la resistencia de 4,7 kΩ";

/** Una estación con la sonda activada y la caja en calma (21 °C). */
function conSonda(opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}): EstacionSimulada {
  return new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sondaSustrato: true, ...opciones });
}

function pasos(e: EstacionSimulada, segundos: number) {
  for (let s = 0; s < segundos; s++) e.paso(1);
}

describe("simulador: sonda del sustrato", () => {
  it("anuncia la capacidad y, de fábrica, el ajuste va apagado y el estado es el de antes", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    expect(e.info().capacidades).toContain(CAPACIDADES.sustrato);
    expect(e.ajustes.sonda_sustrato).toBe(false);
    expect(e.estado().sensores).not.toHaveProperty("sustrato");
    // Soltar una sonda que no está instalada no cambia nada.
    e.fallarSustrato(true);
    expect(e.estado().sensores).not.toHaveProperty("sustrato");
    expect(e.estado().fallos).toEqual([]);
  });

  it("con --sonda-sustrato da una temperatura algo por encima de la del aire", () => {
    const e = conSonda();
    expect(e.ajustes.sonda_sustrato).toBe(true);
    pasos(e, 60);
    const estado = e.estado();
    const sonda = estado.sensores.sustrato!;
    expect(sonda.ok).toBe(true);
    expect(sonda.edad_s).toBeLessThan(5);
    const aire = estado.control.temperatura_c!;
    expect(sonda.temperatura_c! - aire).toBeGreaterThan(1.5);
    expect(sonda.temperatura_c! - aire).toBeLessThan(3.5);
    // En escalones de 1/16 °C, como una DS18B20.
    expect((sonda.temperatura_c! * 16) % 1).toBe(0);
    expect(estado.fallos).toEqual([]);
    expect(temperaturaSustrato(estado)).toBe(sonda.temperatura_c);
  });

  it("una sonda que falla sale en los fallos y no cambia ningún actuador", () => {
    const bien = conSonda();
    const mal = conSonda();
    // Caja fría y seca: atomizadores y calentador tienen trabajo.
    for (const e of [bien, mal]) {
      e.humedad_pct = 60;
      e.temperatura_c = 15;
    }
    pasos(bien, 30);
    pasos(mal, 30);
    mal.fallarSustrato(true);
    for (let s = 0; s < 600; s++) {
      bien.paso(1);
      mal.paso(1);
      expect(mal.estado().actuadores).toEqual(bien.estado().actuadores);
    }
    const estado = mal.estado();
    expect(estado.sensores.sustrato).toEqual({ ok: false, temperatura_c: null, edad_s: 600, medido: { temperatura_c: null } });
    expect(estado.fallos).toEqual([{ sensor: "sustrato", codigo: "sin_respuesta", mensaje: MENSAJE, desde_s: 30 }]);
    expect(estado.control).toEqual(bien.estado().control);
    expect(temperaturaSustrato(estado)).toBeNull();
    expect(nombreOrigenFallo("sustrato")).toBe("Sonda del sustrato");

    mal.fallarSustrato(false);
    expect(mal.estado().fallos).toEqual([]);
    expect(mal.estado().sensores.sustrato!.ok).toBe(true);
  });

  it("apagar el ajuste quita el grupo y el fallo", () => {
    const e = conSonda();
    e.fallarSustrato(true);
    expect(e.estado().fallos).toHaveLength(1);
    e.aplicarAjustes({ ...e.ajustes, sonda_sustrato: false });
    expect(e.estado().sensores).not.toHaveProperty("sustrato");
    expect(e.estado().fallos).toEqual([]);
  });

  it("sinSustrato imita un firmware anterior: ni capacidad, ni ajuste, ni grupo en el estado", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinSustrato: true, sondaSustrato: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.sustrato);
    expect(e.info().capacidades).toContain(CAPACIDADES.deposito);
    // Un firmware sin la sonda tampoco regula el ventilador, que llegó después.
    expect(e.ajustes).toEqual(sinCorreccionSustrato(sinCorreccionSht45(sinPolaridad(sinAutoajuste(sinPotenciaVentilador(sinSondaSustrato(sinCorreccionClima2(AJUSTES_DE_FABRICA))))))));
    expect(e.estado().sensores).not.toHaveProperty("sustrato");
    expect(combinarYValidarAjustes(e.ajustes, { sonda_sustrato: true })).toEqual({
      ok: false,
      detalles: [{ campo: "sonda_sustrato", motivo: "campo desconocido" }],
    });
  });
});

describe("validación de sonda_sustrato y de sensores.sustrato", () => {
  it("solo true o false, como en el firmware", () => {
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { sonda_sustrato: true })).toEqual({
      ok: true,
      ajustes: { ...AJUSTES_DE_FABRICA, sonda_sustrato: true },
    });
    for (const malo of [1, "si", null]) {
      expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { sonda_sustrato: malo })).toEqual({
        ok: false,
        detalles: [{ campo: "sonda_sustrato", motivo: "debe ser true o false" }],
      });
    }
  });

  it("los valores de fábrica se recortan a lo que trae cada firmware", () => {
    expect(conSondaSustrato(AJUSTES_DE_FABRICA)).toBe(true);
    expect(conSondaSustrato(sinSondaSustrato(AJUSTES_DE_FABRICA))).toBe(false);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
    expect(ajustesDeFabricaComo(sinSondaSustrato(AJUSTES_DE_FABRICA))).toEqual(sinSondaSustrato(AJUSTES_DE_FABRICA));
    const antiguo = { calentador_instalado: true, altitud_m: 0, co2_autocalibracion: false };
    expect(ajustesDeFabricaComo(antiguo)).toEqual(antiguo);
    expect(ajustesDeFabricaComo(null)).toEqual(antiguo);
    expect(sinCorreccionSustrato(sinCorreccionSht45(sinPolaridad(sinAutoajuste(sinPotenciaVentilador(sinSondaSustrato(sinSensorDeposito(sinCorreccionClima2(AJUSTES_DE_FABRICA))))))))).toEqual(antiguo);
  });

  it("comprobarAjustes acepta el ajuste y también su falta", () => {
    expect(comprobarAjustes({ ...AJUSTES_DE_FABRICA, sonda_sustrato: true }).sonda_sustrato).toBe(true);
    expect(comprobarAjustes(sinSondaSustrato(AJUSTES_DE_FABRICA))).not.toHaveProperty("sonda_sustrato");
    expect(() => comprobarAjustes({ ...AJUSTES_DE_FABRICA, sonda_sustrato: "si" })).toThrow(ErrorEstacion);
  });

  it("comprobarEstado lee el grupo, lo deja fuera si no viene y rechaza uno mal formado", () => {
    const estado = conSonda().estado();
    expect(comprobarEstado(JSON.parse(JSON.stringify(estado))).sensores.sustrato).toEqual(estado.sensores.sustrato);
    const caida = { ok: false, temperatura_c: null, edad_s: null };
    expect(comprobarEstado({ ...estado, sensores: { ...estado.sensores, sustrato: caida } }).sensores.sustrato).toEqual(caida);
    const { sustrato: _fuera, ...sensores } = estado.sensores;
    void _fuera;
    expect(comprobarEstado({ ...estado, sensores }).sensores).not.toHaveProperty("sustrato");
    expect(() =>
      comprobarEstado({ ...estado, sensores: { ...estado.sensores, sustrato: { ok: true, temperatura_c: "24", edad_s: 1 } } }),
    ).toThrow(ErrorEstacion);
  });
});

describe("formulario de ajustes con la sonda del sustrato", () => {
  it("marcar la casilla manda solo sonda_sustrato", () => {
    const r = validarFormularioAjustes(AJUSTES_DE_FABRICA, { ...valoresAjustesDesde(AJUSTES_DE_FABRICA), sonda_sustrato: true });
    expect(r).toEqual({ ok: true, cambio: { sonda_sustrato: true }, ajustes: { ...AJUSTES_DE_FABRICA, sonda_sustrato: true } });
    expect(describirCambiosAjustes(AJUSTES_DE_FABRICA, { ...AJUSTES_DE_FABRICA, sonda_sustrato: true })).toEqual([
      "Sonda de temperatura del sustrato no instalada → instalada",
    ]);
  });

  it("con un firmware que no la trae, ni se compara ni se envía", () => {
    const viejo = sinSondaSustrato(AJUSTES_DE_FABRICA);
    expect(valoresAjustesDesde(viejo)).not.toHaveProperty("sonda_sustrato");
    const r = validarFormularioAjustes(viejo, { ...valoresAjustesDesde(viejo), altitud_m: "300", sonda_sustrato: true });
    expect(r).toEqual({ ok: true, cambio: { altitud_m: 300 }, ajustes: { ...viejo, altitud_m: 300 } });
  });

  const render = (ajustes: Ajustes) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades: [CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2, CAPACIDADES.sustrato], version_api: 1 },
        ajustes,
        errorAjustes: null,
      }),
    );

  it("la casilla sale si el firmware trae el ajuste, marcada según su valor, y dice que solo informa", () => {
    const apagado = render(AJUSTES_DE_FABRICA);
    expect(apagado).toContain("Hay una sonda de temperatura en el sustrato (DS18B20)");
    const casilla = apagado.match(/<input id="ajuste-sustrato"[^>]*>/)?.[0] ?? "";
    expect(casilla).toContain('type="checkbox"');
    expect(casilla).toContain('name="sonda_sustrato"');
    expect(casilla).not.toContain("checked");
    expect(apagado).toMatch(/GPIO 4 /);
    expect(apagado).toMatch(/Solo\s+informa/);
    expect(render({ ...AJUSTES_DE_FABRICA, sonda_sustrato: true })).toMatch(/<input id="ajuste-sustrato"[^>]* checked=""/);
  });

  it("con un firmware anterior no hay casilla", () => {
    const html = render(sinSondaSustrato(AJUSTES_DE_FABRICA));
    expect(html).toContain("Esta caja lleva calentador");
    expect(html).not.toContain("sonda_sustrato");
  });
});

describe("tarjeta de estado", () => {
  const tarjeta = (estado: EstadoEstacion, vista: "diario" | "profundo" = "diario") =>
    renderToStaticMarkup(createElement(TarjetaEstado, { estado, consignas: CONSIGNAS_DE_FABRICA, vista }));

  it("con sonda, la temperatura del sustrato y cuánto se separa del aire, en los dos modos", () => {
    const e = conSonda();
    pasos(e, 10);
    const estado = e.estado();
    estado.control.temperatura_c = 21;
    estado.sensores.sustrato = { ok: true, temperatura_c: 24.5625, edad_s: 2 };
    for (const vista of ["diario", "profundo"] as const) {
      const html = tarjeta(estado, vista);
      expect(html).toContain('data-medida="sustrato"');
      expect(html).toMatch(/<dt>Sustrato<\/dt><dd>24,6<small> °C<\/small><\/dd>/);
      expect(html).toMatch(/<dt>Sustrato frente al aire<\/dt><dd>\+3,6<small> °C<\/small><\/dd>/);
    }
  });

  it("con la sonda caída no enseña su último valor", () => {
    const e = conSonda();
    e.fallarSustrato(true);
    const html = tarjeta(e.estado());
    expect(html).toMatch(/<dt>Sustrato<\/dt><dd>—<small> °C<\/small><\/dd><dd[^>]*data-frente-consigna[^>]*><span[^>]*aria-hidden="true">○<\/span> sonda sin lectura<\/dd>/);
    expect(html).toMatch(/<dt>Sustrato frente al aire<\/dt><dd>—/);
  });

  it("sin sonda la tarjeta es la de siempre", () => {
    const html = tarjeta(new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 }).estado());
    expect(html).not.toContain("Sustrato");
    expect(html).not.toContain('data-medida="sustrato"');
  });
});

// 2026-12-03 12:00 UTC: un instante en punto, para que las horas cuadren.
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;

describe("histórico", () => {
  let db: DatabaseSync;
  let estacion: Estacion;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(conSonda().info(), "10.0.0.9", "manual", db).estacion;
  });
  afterEach(() => db.close());

  /** Guarda una lectura por minuto de `[desde, hasta)` con el sustrato que diga `valor`. */
  function sembrar(desde: number, hasta: number, valor: (i: number) => number | null | undefined) {
    const e = conSonda();
    for (let t = desde, i = 0; t < hasta; t += 60, i++) {
      const estado = e.estado();
      const v = valor(i);
      if (v === undefined) delete estado.sensores.sustrato;
      else estado.sensores.sustrato = { ok: v !== null, temperatura_c: v, edad_s: v === null ? null : 1 };
      guardarLectura(estacion.id, estado, CONSIGNAS_DE_FABRICA, t, null, db);
    }
  }
  const columna = () =>
    (db.prepare("SELECT sustrato_c FROM lecturas ORDER BY ts").all() as { sustrato_c: number | null }[]).map((f) => f.sustrato_c);

  it("la lectura se guarda; sin sonda o con la sonda caída queda vacía", () => {
    sembrar(AHORA - 240, AHORA, (i) => [24.5, null, undefined, 25.25][i]);
    expect(columna()).toEqual([24.5, null, null, 25.25]);
  });

  it("una sonda que dice ok sin serlo no cuela su valor", () => {
    const estado = conSonda().estado();
    estado.sensores.sustrato = { ok: false, temperatura_c: 85, edad_s: 40 };
    guardarLectura(estacion.id, estado, null, AHORA, null, db);
    expect(columna()).toEqual([null]);
  });

  it("se agrega por horas con media, mínimo y máximo, contando solo los minutos con dato", () => {
    const hora = AHORA - 2 * HORA_S;
    // 60 minutos: los 10 primeros sin dato y el resto de 24 a 28,9 °C.
    sembrar(hora, hora + HORA_S, (i) => (i < 10 ? null : 24 + (i - 10) * 0.1));
    // La hora siguiente, sin sonda.
    sembrar(hora + HORA_S, hora + 2 * HORA_S, () => undefined);
    expect(agregarHoras(estacion.id, hora, AHORA, AHORA, db)).toBe(2);
    const [con, sin] = leerAgregadosHora(estacion.id, hora, AHORA, db);
    expect(con.sustrato_c_n).toBe(50);
    expect(con.sustrato_c_min).toBeCloseTo(24, 6);
    expect(con.sustrato_c_max).toBeCloseTo(28.9, 6);
    expect(con.sustrato_c_media).toBeCloseTo(26.45, 6);
    expect(con.minutos).toBe(60);
    expect(sin).toMatchObject({ sustrato_c_n: 0, sustrato_c_media: null, sustrato_c_min: null, sustrato_c_max: null });
  });

  it("las gráficas la leen por minuto y, en los rangos largos, de los agregados por hora", () => {
    const hora = AHORA - 3 * HORA_S;
    sembrar(hora, hora + HORA_S, () => 26);
    sembrar(hora + HORA_S, hora + 2 * HORA_S, () => 28);
    const dia = leerHistorico(estacion.id, "24h", AHORA, db, "UTC");
    expect(dia).toHaveLength(120);
    expect(dia[0].sustrato_c).toBe(26);
    expect(dia.at(-1)!.sustrato_c).toBe(28);
    agregarHoras(estacion.id, hora, AHORA, AHORA, db);
    const largo = leerHistorico(estacion.id, "1a", AHORA, db, "UTC");
    expect(largo).toHaveLength(1);
    expect(largo[0].sustrato_c).toBeCloseTo(27, 6);
    // Y lo mismo si las filas por minuto ya no están (retención).
    db.exec("DELETE FROM lecturas");
    expect(leerHistorico(estacion.id, "1a", AHORA, db, "UTC")[0].sustrato_c).toBeCloseTo(27, 6);
  });

  it("una base anterior a la sonda conserva sus horas resumidas, sin dato del sustrato", () => {
    sembrar(AHORA - 2 * HORA_S, AHORA - HORA_S, () => undefined);
    agregarHoras(estacion.id, AHORA - 2 * HORA_S, AHORA, AHORA, db);
    const punto = leerHistorico(estacion.id, "90d", AHORA, db, "UTC")[0];
    expect(punto.sustrato_c).toBeNull();
    expect(punto.temperatura_c).not.toBeNull();
  });

  it("sale en el CSV, en su columna", async () => {
    sembrar(AHORA - 120, AHORA, (i) => (i === 0 ? 24.5625 : null));
    const r = respuestaExportacion(String(estacion.id), new URLSearchParams({ desde: "2026-12-03", hasta: "2026-12-03" }), {
      db,
      zona: "UTC",
      ahora_s: AHORA,
    });
    const lineas = (await r.text()).trim().split("\n");
    const cabecera = lineas[0].split(",");
    expect(lineas[0]).toBe(CABECERA_CSV);
    const i = cabecera.indexOf("sustrato_c");
    expect(i).toBeGreaterThan(0);
    expect(lineas.slice(1).map((l) => l.split(",")[i])).toEqual(["24.5625", ""]);
  });
});

describe("gráfica de temperatura con el sustrato", () => {
  const punto = (t: number, sustrato_c: number | null): PuntoHistorico => ({
    t,
    temperatura_c: 21,
    humedad_pct: 90,
    co2_ppm: 700,
    sustrato_c,
    luz_lux: null, suelo_1_pct: null, suelo_2_pct: null, ph: null, ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
    hr_objetivo_pct: 90,
    hr_banda_pct: 5,
    co2_maximo_ppm: 800,
    t_objetivo_c: 21,
    t_banda_c: 1.5,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on: null,
    calentador_on: null,
  });
  const grafica = (puntos: PuntoHistorico[]) =>
    soloAncha(renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Temperatura",
        unidad: "°C",
        decimales: 1,
        minimoRango: 4,
        campo: "temperatura_c",
        consigna: { tipo: "banda", objetivo: "t_objetivo_c", banda: "t_banda_c" },
        segunda: { campo: "sustrato_c", nombre: "Sustrato", nombrePrincipal: "Aire" },
        tono: "temp",
        puntos,
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 60,
        zona: "UTC",
      }),
    ));

  it("con datos de la sonda dibuja una segunda serie con otro trazo, leyenda en texto y su resumen", () => {
    const html = grafica(Array.from({ length: 120 }, (_, i) => punto(i * 60, i < 60 ? 25 : 27)));
    // Un tramo de cada serie (la muestra de la leyenda no lleva «L»).
    expect(html.match(/<path [^>]*d="M[\d.,L]+" data-serie="segunda"/g)).toHaveLength(1);
    expect(html.match(/<path [^>]*d="M[\d.,L]+" data-serie="principal"/g)).toHaveLength(1);
    expect(html).toContain('data-leyenda-series="true"');
    expect(html).toContain("Aire (línea continua)");
    expect(html).toContain("Sustrato (raya y punto)");
    expect(html).toContain("con aire en línea continua y sustrato en línea de raya y punto");
    expect(html).toContain(
      ' id="resumen-temperatura_c">Aire. En el periodo: mínimo 21,0 °C, máximo 21,0 °C, media 21,0 °C, ' +
        "último 21,0 °C. Sustrato. En el periodo: mínimo 25,0 °C, máximo 27,0 °C, media 26,0 °C, último 27,0 °C.</p>",
    );
    // La tabla alternativa lleva las dos columnas.
    expect(html).toContain('<th scope="col">Aire (°C)</th><th scope="col">Sustrato (°C)</th>');
    expect(html).toContain("<td>21,0</td><td>25,0</td>");
    expect(html).toContain("<td>21,0</td><td>27,0</td>");
    // El eje abarca las dos series: 27 °C queda dentro.
    expect(html).toMatch(/>28<\/text>/);
  });

  it("un hueco de la sonda corta su línea y la tabla dice «sin dato»", () => {
    const html = grafica(Array.from({ length: 120 }, (_, i) => punto(i * 60, i >= 40 && i < 80 ? null : 25)));
    expect(html.match(/<path [^>]*d="M[\d.,L]+" data-serie="segunda"/g)).toHaveLength(2);
    const sinDato = grafica(Array.from({ length: 120 }, (_, i) => punto(i * 60, i < 60 ? 25 : null)));
    expect(sinDato).toContain("<td>21,0</td><td>sin dato</td>");
  });

  it("sin ningún dato de la sonda la gráfica es la de siempre: ni línea ni leyenda", () => {
    const html = grafica(Array.from({ length: 120 }, (_, i) => punto(i * 60, null)));
    expect(html).not.toContain('data-serie="segunda"');
    expect(html).not.toContain("data-leyenda-series");
    expect(html).not.toContain("Sustrato");
    expect(html).toContain(
      ' id="resumen-temperatura_c">En el periodo: mínimo 21,0 °C, máximo 21,0 °C, media 21,0 °C, último 21,0 °C.</p>',
    );
    expect(html).toContain('<th scope="col">Temperatura (°C)</th>');
  });
});

describe("alertas", () => {
  const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
  const MIN = 60_000;
  let db: DatabaseSync;
  let reloj: number;
  let estacion: Estacion;
  let sim: EstacionSimulada;
  let vivo: EstadoVivo;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    sim = conSonda({ nombre: "caja1" });
    estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
    reloj = INICIO;
    vivo = {
      estacionId: estacion.id,
      estado: null,
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
      ultimaRespuesta: null,
      consignasLeidas: null,
      ultimoIntento: null,
      error: null,
      avisoGrave: null,
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  /** Estado en consigna, con el sustrato a `sustrato_c` (`null` = sonda caída, `undefined` = sin sonda). */
  function estadoCon(sustrato_c: number | null | undefined, cambios: Partial<EstadoEstacion> = {}): EstadoEstacion {
    const e = sim.estado();
    e.uptime_s = 86_400;
    e.fallos = [];
    e.control = {
      humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct,
      temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c,
      co2_ppm: CONSIGNAS_DE_FABRICA.co2.maximo_ppm - 100,
    };
    if (sustrato_c === undefined) delete e.sensores.sustrato;
    else e.sensores.sustrato = { ok: sustrato_c !== null, temperatura_c: sustrato_c, edad_s: sustrato_c === null ? 60 : 1 };
    return { ...e, ...cambios };
  }
  const motorCon = (opciones: ConstructorParameters<typeof MotorAlertas>[0] = {}) =>
    new MotorAlertas({ db, ahora: () => reloj, env: {}, ...opciones });
  async function vuelta(motor: MotorAlertas, estado: EstadoEstacion) {
    reloj += 10_000;
    vivo.ultimoIntento = reloj;
    vivo.estado = estado;
    vivo.ultimaRespuesta = reloj;
    motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    await motor.despachar(reloj);
  }
  async function durante(motor: MotorAlertas, ms: number, estado: () => EstadoEstacion) {
    for (let t = 0; t < ms; t += 10_000) await vuelta(motor, estado());
  }
  const activas = () => alertasActivas(estacion.id, db);
  const reglas = () => activas().map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla));
  const resueltas = () => alertasResueltas(estacion.id, 50, db);

  it("sustrato caliente: salta tras 30 min por encima de 30 °C y se resuelve al bajar", async () => {
    const motor = motorCon();
    // A 30 °C justos no es «por encima».
    await durante(motor, 40 * MIN, () => estadoCon(30));
    expect(activas()).toEqual([]);
    await durante(motor, 30 * MIN, () => estadoCon(31.5));
    expect(activas()).toEqual([]);
    await vuelta(motor, estadoCon(31.5));
    expect(reglas()).toEqual(["sustrato_caliente"]);
    expect(activas()[0]).toMatchObject({ gravedad: "aviso", titulo: "sustrato demasiado caliente" });
    expect(activas()[0].mensaje).toMatch(/El sustrato está a 31,5 °C, por encima de 30 °C \(el aire de la caja, a 21 °C\)/);
    await vuelta(motor, estadoCon(29.5));
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "sustrato_caliente", estado: "resuelta" }]);
  });

  it("un pico que no llega a 30 min seguidos no avisa", async () => {
    const motor = motorCon();
    await durante(motor, 20 * MIN, () => estadoCon(33));
    await vuelta(motor, estadoCon(28));
    await durante(motor, 20 * MIN, () => estadoCon(33));
    expect(activas()).toEqual([]);
  });

  it("sin sonda o con la sonda caída no hay veredicto: ni salta ni se resuelve sola", async () => {
    const motor = motorCon();
    await durante(motor, 60 * MIN, () => estadoCon(undefined));
    expect(activas()).toEqual([]);
    await durante(motor, 31 * MIN, () => estadoCon(32));
    expect(reglas()).toEqual(["sustrato_caliente"]);
    // La sonda deja de contestar: la alerta sigue hasta que haya una lectura que la desmienta.
    await durante(motor, 10 * MIN, () => estadoCon(null));
    expect(reglas()).toEqual(["sustrato_caliente"]);
    await vuelta(motor, estadoCon(25));
    expect(activas()).toEqual([]);
  });

  it("fuera de servicio no hay cultivo que vigilar: no avisa y resuelve lo activo", async () => {
    const motor = motorCon();
    await durante(motor, 31 * MIN, () => estadoCon(32));
    expect(reglas()).toEqual(["sustrato_caliente"]);
    await vuelta(motor, estadoCon(32, { fuera_de_servicio: true }));
    expect(activas()).toEqual([]);
    await durante(motor, 40 * MIN, () => estadoCon(32, { fuera_de_servicio: true }));
    expect(activas()).toEqual([]);
  });

  it("el fallo de la sonda es un aviso, no una alerta grave", async () => {
    const motor = motorCon();
    const caida = () =>
      estadoCon(null, { fallos: [{ sensor: "sustrato", codigo: "sin_respuesta", mensaje: MENSAJE, desde_s: 86_000 }] });
    await durante(motor, 6 * MIN, caida);
    expect(reglas()).toEqual(["fallo_sensor:sustrato"]);
    expect(activas()[0]).toMatchObject({
      gravedad: "aviso",
      titulo: "fallo de la sonda del sustrato",
      mensaje: `Sonda del sustrato: ${MENSAJE} (sin_respuesta)`,
    });
    await vuelta(motor, estadoCon(24));
    expect(activas()).toEqual([]);
  });

  it("umbral y espera salen de SETOPS_ALERTA_SUSTRATO_C y SETOPS_ALERTA_SUSTRATO_MIN", async () => {
    expect(configuracionAlertas({}).config).toMatchObject({ sustratoC: 30, sustratoMs: 30 * MIN });
    const leida = configuracionAlertas({ SETOPS_ALERTA_SUSTRATO_C: "27,5", SETOPS_ALERTA_SUSTRATO_MIN: "10" });
    expect(leida.config).toMatchObject({ sustratoC: 27.5, sustratoMs: 10 * MIN });
    expect(leida.avisos).toEqual([]);
    const mala = configuracionAlertas({ SETOPS_ALERTA_SUSTRATO_C: "caliente", SETOPS_ALERTA_SUSTRATO_MIN: "no" });
    expect(mala.config).toMatchObject({ sustratoC: 30, sustratoMs: null });
    expect(mala.avisos.map((a) => a.split(" ")[0])).toEqual(["SETOPS_ALERTA_SUSTRATO_C"]);

    const motor = motorCon({ env: { SETOPS_ALERTA_SUSTRATO_C: "27,5", SETOPS_ALERTA_SUSTRATO_MIN: "10" } });
    await durante(motor, 11 * MIN, () => estadoCon(28));
    expect(reglas()).toEqual(["sustrato_caliente"]);
    // Apagada: lo que hubiera activo se resuelve y no vuelve a saltar.
    const apagada = motorCon({ env: { SETOPS_ALERTA_SUSTRATO_MIN: "no" } });
    await durante(apagada, 40 * MIN, () => estadoCon(40));
    expect(activas()).toEqual([]);
  });
});
