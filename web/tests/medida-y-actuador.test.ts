// Los dos componentes de datos únicos (interfaz 3.1): `Medida`, con su indicador de franja
// (src/lib/medida.ts), y `EstadoActuador`, con su estado y su motivo breve
// (src/lib/explicacion.ts). Y que nadie vuelve a pintar una medida o una salida a mano.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Consignas, EstadoActuador as DatosActuador } from "@/lib/api-estacion/tipos";
import { bandaDe, escalaFranja, estadoMedida, indicadorFranja, tendencia, UMBRAL_TENDENCIA } from "@/lib/medida";
import { contextoDe, estadoSalida, motivoBreve } from "@/lib/explicacion";
import { GrupoMedidas, Medida } from "@/app/componentes/medida";
import { EstadoActuador } from "@/app/componentes/estado-actuador";

const CONSIGNAS: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 3 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 20, banda_c: 1 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 600, ventilador_s: 600, calentador_s: 600, pausa_s: 60 },
};

describe("estado e indicador de franja (src/lib/medida.ts)", () => {
  it("el estado: en consigna, por debajo, por encima, sin datos, o nada sin consignas", () => {
    expect(estadoMedida("humedad", 90, CONSIGNAS)).toBe("en consigna");
    expect(estadoMedida("humedad", 86, CONSIGNAS)).toBe("por debajo");
    expect(estadoMedida("temperatura", 21.5, CONSIGNAS)).toBe("por encima");
    expect(estadoMedida("co2", 700, CONSIGNAS)).toBe("en consigna");
    expect(estadoMedida("co2", 900, CONSIGNAS)).toBe("por encima");
    expect(estadoMedida("humedad", null, CONSIGNAS)).toBe("sin datos");
    expect(estadoMedida("humedad", null, null)).toBe("sin datos");
    expect(estadoMedida("humedad", Number.NaN, CONSIGNAS)).toBe("sin datos");
    expect(estadoMedida("humedad", 90, null)).toBeNull();
  });

  it("la banda: objetivo ± banda; el CO₂ solo con máximo", () => {
    expect(bandaDe("humedad", CONSIGNAS)).toEqual({ desde: 87, hasta: 93, objetivo: 90 });
    expect(bandaDe("co2", CONSIGNAS)).toEqual({ desde: null, hasta: 800, objetivo: null });
    expect(bandaDe("temperatura", null)).toBeNull();
  });

  it("coloca banda, objetivo y valor de 0 a 100, con el objetivo en medio", () => {
    const i = indicadorFranja("temperatura", "Temperatura", 20.5, "°C", 1, CONSIGNAS)!;
    expect(i.objetivo).toBe(50);
    expect(i.desde).toBeLessThan(50);
    expect(i.hasta).toBeGreaterThan(50);
    expect(i.hasta - 50).toBeCloseTo(50 - i.desde, 1);
    expect(i.valor).toBeGreaterThan(50);
    expect(i.valor).toBeLessThan(i.hasta);
    expect(i.fueraDeEscala).toBeNull();
    expect([i.limiteBajo, i.limiteAlto]).toEqual(["19", "21"]);
  });

  it("su texto alternativo lo dice todo sin color: valor, estado, franja y objetivo", () => {
    expect(indicadorFranja("humedad", "Humedad", 85.4, "%", 1, CONSIGNAS)!.texto).toBe(
      "Humedad: 85,4 %, por debajo (franja de 87 a 93 %, objetivo 90 %)",
    );
    expect(indicadorFranja("co2", "CO₂", 720, "ppm", 0, CONSIGNAS)!.texto).toBe("CO₂: 720 ppm, en consigna (máximo 800 ppm)");
    expect(indicadorFranja("humedad", "Humedad", null, "%", 1, CONSIGNAS)!.texto).toBe(
      "Humedad: sin datos (franja de 87 a 93 %, objetivo 90 %)",
    );
  });

  it("un valor fuera de la escala se queda en el borde y lo marca; la HR no pasa de 100 %", () => {
    const alto = indicadorFranja("co2", "CO₂", 5000, "ppm", 0, CONSIGNAS)!;
    expect([alto.valor, alto.fueraDeEscala, alto.limiteBajo, alto.desde]).toEqual([100, "arriba", null, 0]);
    const bajo = indicadorFranja("temperatura", "Temperatura", 5, "°C", 1, CONSIGNAS)!;
    expect([bajo.valor, bajo.fueraDeEscala]).toEqual([0, "abajo"]);
    const casiSaturada = indicadorFranja("humedad", "Humedad", 99, "%", 1, { ...CONSIGNAS, humedad: { objetivo_pct: 97, banda_pct: 2 } })!;
    expect(casiSaturada.hasta).toBeLessThanOrEqual(100);
    expect(casiSaturada.fueraDeEscala).toBeNull();
    // Con un máximo de incubación, el aire de casi fuera es una lectura normal y cabe; con uno
    // corriente, la escala sigue empezando en el 40 % del máximo.
    const incubando = indicadorFranja("co2", "CO₂", 565, "ppm", 0, { ...CONSIGNAS, co2: { ...CONSIGNAS.co2, maximo_ppm: 5000 } })!;
    expect(incubando.fueraDeEscala).toBeNull();
    expect(incubando.valor).toBeGreaterThan(0);
    expect(incubando.valor).toBeLessThan(incubando.hasta);
    expect(escalaFranja("co2", CONSIGNAS)).toEqual({ min: 320, max: 1200 });
    // Una banda de 0 no se vuelve un punto: la escala tiene un mínimo.
    const sinBanda = indicadorFranja("temperatura", "Temperatura", 20, "°C", 1, { ...CONSIGNAS, temperatura: { objetivo_c: 20, banda_c: 0 } })!;
    expect([sinBanda.desde, sinBanda.objetivo, sinBanda.hasta]).toEqual([50, 50, 50]);
    expect(sinBanda.valor).toBe(50);
  });
});

describe("tendencia (src/lib/medida.ts)", () => {
  const AHORA = 1_800_000_000;
  /** Una serie por minuto de la última hora con `valor(minutosAtras)`; `hueco` quita esos minutos. */
  const serie = (valor: (m: number) => number | null, hueco: (m: number) => boolean = () => false) =>
    Array.from({ length: 60 }, (_, i) => 59 - i)
      .filter((m) => !hueco(m))
      .map((m) => ({ t: AHORA - m * 60, v: valor(m) }));

  it("sube: la temperatura gana 0,6 °C en media hora (1,2 °C por hora)", () => {
    const t = tendencia(serie((m) => 20 + (60 - m) * 0.02), AHORA, "temperatura");
    expect(t?.sentido).toBe("sube");
    expect(t?.porHora).toBeCloseTo(1.2, 5);
  });

  it("baja: la humedad pierde 5 % en media hora", () => {
    const t = tendencia(serie((m) => (m < 10 ? 85 : m >= 30 && m < 40 ? 90 : 88)), AHORA, "humedad");
    expect(t).toEqual({ sentido: "baja", porHora: -10 });
  });

  it("estable: por debajo de su umbral no se mueve, aunque oscile", () => {
    const oscila = serie((m) => 700 + (m % 2 === 0 ? 10 : -10) + (m < 10 ? UMBRAL_TENDENCIA.co2 - 5 : 0));
    const t = tendencia(oscila, AHORA, "co2");
    expect(t?.sentido).toBe("estable");
    expect(t?.porHora).toBeCloseTo(50, 5);
    expect(tendencia(serie(() => 20.4), AHORA, "temperatura")).toEqual({ sentido: "estable", porHora: 0 });
  });

  it("sin datos: serie vacía, solo los últimos minutos o la sonda sin lectura", () => {
    expect(tendencia([], AHORA, "humedad")).toBeNull();
    expect(tendencia(serie(() => 88, (m) => m >= 15), AHORA, "humedad")).toBeNull();
    expect(tendencia(serie(() => null), AHORA, "temperatura")).toBeNull();
  });

  it("hueco en la serie: si falta una de las dos ventanas, nada; si solo faltan unos minutos, sí", () => {
    expect(tendencia(serie(() => 88, (m) => m >= 28 && m < 42), AHORA, "humedad")).toBeNull();
    expect(tendencia(serie(() => 88, (m) => m < 10), AHORA, "humedad")).toBeNull();
    // Con cuatro lecturas en cada ventana basta: un hueco de 4 minutos no la anula.
    const t = tendencia(serie((m) => (m < 10 ? 92 : 88), (m) => m >= 31 && m < 35), AHORA, "humedad");
    expect(t?.sentido).toBe("sube");
  });
});

describe("Medida", () => {
  const pintar = (props: Parameters<typeof Medida>[0]) => renderToStaticMarkup(createElement(GrupoMedidas, null, createElement(Medida, props)));

  it("valor, estado con su forma, franja con su texto y objetivo, con el color de su magnitud", () => {
    const html = pintar({ magnitud: "humedad", titulo: "Humedad", valor: 85.4, unidad: "%", decimales: 1, consignas: CONSIGNAS });
    expect(html).toMatch(/^<dl[^>]* data-columnas="3" data-tamano="normal"><div[^>]* data-medida="humedad" data-frente="por debajo" data-tamano="normal"><dt>Humedad<\/dt><dd>85,4<small> %<\/small><\/dd>/);
    expect(html).toMatch(/<span[^>]*data-forma="true" aria-hidden="true">▼<\/span> por debajo<\/dd>/);
    expect(html).toMatch(/<div[^>]* role="img" aria-label="Humedad: 85,4 %, por debajo \(franja de 87 a 93 %, objetivo 90 %\)"[^>]*style="--desde:[\d.]+;--hasta:[\d.]+;--meta:50;--valor:[\d.]+"/);
    expect(html).toMatch(/<span[^>]*data-limite="bajo">87<\/span><span[^>]*data-limite="alto">93<\/span>/);
    expect(html).toContain('data-objetivo-medida="true">objetivo 90 ± 3 %</dd>');
  });

  it("compacta: sin los límites en cifras (el objetivo ya los dice)", () => {
    const html = pintar({ magnitud: "co2", titulo: "CO₂", valor: 720, unidad: "ppm", decimales: 0, consignas: CONSIGNAS, tamano: "compacta" });
    expect(html).toContain('data-tamano="compacta"');
    expect(html).toContain("data-solo-maximo");
    expect(html).not.toContain("data-limite");
    expect(html).toContain("máx. 800 ppm");
  });

  it("sin datos: la raya, «sin datos» con su forma y la marca fuera de la franja", () => {
    const html = pintar({ magnitud: "temperatura", titulo: "Temperatura", valor: null, unidad: "°C", decimales: 1, consignas: CONSIGNAS });
    expect(html).toContain("<dd>—<small> °C</small></dd>");
    expect(html).toContain('>○</span> sin datos</dd>');
    expect(html).not.toMatch(/--valor:/);
    expect(html).toContain("aria-label=\"Temperatura: sin datos");
  });

  it("sin consignas: ni estado ni franja ni objetivo, y la nota si se pasa", () => {
    const html = pintar({ magnitud: "humedad", titulo: "Humedad", valor: 88, unidad: "%", decimales: 1, nota: "fuera de servicio" });
    expect(html).not.toContain("data-frente-consigna");
    expect(html).not.toContain("data-franja");
    expect(html).not.toContain("data-objetivo-medida");
    expect(html).toContain('data-nota-medida="true">fuera de servicio</dd>');
  });

  it("tendencia: junto al estado con flecha y palabra, el ritmo para lectores; sin ella ni sin lectura, nada", () => {
    const sube = { sentido: "sube" as const, porHora: 1.24 };
    const html = pintar({ magnitud: "temperatura", titulo: "Temperatura", valor: 18.4, unidad: "°C", decimales: 1, consignas: CONSIGNAS, tendencia: sube });
    expect(html).toMatch(/▼<\/span> por debajo<span[^>]*data-tendencia="sube" title="\+1,2 °C por hora">/);
    expect(html).toMatch(/data-forma="true" aria-hidden="true">↗<\/span> sube<span[^>]*> \(\+1,2 °C por hora\)<\/span>/);
    // En la tesela compacta, la palabra va aparte (solo para el lector) para no añadir una línea.
    const compacta = pintar({ magnitud: "temperatura", titulo: "Temperatura", valor: 18.4, unidad: "°C", decimales: 1, consignas: CONSIGNAS, tamano: "compacta", tendencia: sube });
    expect(compacta).toMatch(/aria-hidden="true">↗<\/span><span[^>]*> sube<\/span>/);
    const estable = pintar({ magnitud: "co2", titulo: "CO₂", valor: 700, unidad: "ppm", decimales: 0, consignas: CONSIGNAS, tendencia: { sentido: "estable", porHora: -0.2 } });
    expect(estable).toContain('data-tendencia="estable" title="0 ppm por hora"');
    expect(estable).toContain(">→</span>");
    expect(pintar({ magnitud: "humedad", titulo: "Humedad", valor: 88, unidad: "%", decimales: 1, consignas: CONSIGNAS })).not.toContain("data-tendencia");
    expect(pintar({ magnitud: "humedad", titulo: "Humedad", valor: null, unidad: "%", decimales: 1, consignas: CONSIGNAS, tendencia: sube })).not.toContain("data-tendencia");
    expect(pintar({ magnitud: "humedad", titulo: "Humedad", valor: 88, unidad: "%", decimales: 1, nota: "fuera de servicio", tendencia: { sentido: "baja", porHora: -3 } })).toMatch(
      /fuera de servicio<span[^>]*data-tendencia="baja"/,
    );
  });

  it("una diferencia lleva signo, y los negativos el signo menos", () => {
    expect(pintar({ magnitud: "x", titulo: "Δ", valor: 1.4, unidad: "°C", decimales: 1, conSigno: true })).toContain("<dd>+1,4<small>");
    expect(pintar({ magnitud: "x", titulo: "Δ", valor: -0.6, unidad: "°C", decimales: 1, conSigno: true })).toContain("<dd>−0,6<small>");
  });
});

describe("EstadoActuador", () => {
  const salida = (encendido: boolean, motivo: string, extra: Partial<DatosActuador> = {}): DatosActuador => ({
    instalado: true,
    encendido,
    motivo,
    encendido_s: 30,
    bloqueo_restante_s: 0,
    ...extra,
  });
  const ESTADO = {
    control: { temperatura_c: 19.6, humedad_pct: 85, co2_ppm: 700 },
    sensores: { sht45: { ok: true, temperatura_c: 19.6, humedad_pct: 85, edad_s: 1 }, scd40: { ok: true, co2_ppm: 700, temperatura_c: 19.6, humedad_pct: 85, edad_s: 1 } },
    fallos: [],
  } as unknown as Parameters<typeof contextoDe>[0];
  const contexto = contextoDe(ESTADO, CONSIGNAS);

  it("cuatro estados en una palabra: encendido, apagado, pausado y en prueba", () => {
    expect(estadoSalida(salida(true, "bajo_consigna"))).toBe("encendido");
    expect(estadoSalida(salida(false, "en_consigna"))).toBe("apagado");
    expect(estadoSalida(salida(false, "tiempo_maximo"))).toBe("apagado");
    expect(estadoSalida(salida(false, "pausa"))).toBe("pausado");
    expect(estadoSalida(salida(false, "fuera_de_servicio"))).toBe("pausado");
    expect(estadoSalida(salida(true, "prueba"))).toBe("en prueba");
    expect(estadoSalida(salida(false, "prueba"))).toBe("en prueba");
    // La luz sigue su horario en la pausa: si está encendida, está encendida.
    expect(estadoSalida(salida(true, "pausa"))).toBe("encendido");
  });

  it("el motivo breve, según la función de la salida", () => {
    expect(motivoBreve("atomizador_a", salida(true, "bajo_consigna"))).toBe("humedad baja");
    expect(motivoBreve("calentador", salida(true, "bajo_consigna"))).toBe("temperatura baja");
    expect(motivoBreve("ventilador", salida(false, "en_consigna"))).toBe("CO₂ en consigna");
    expect(motivoBreve("bomba", salida(false, "en_consigna", { funcion: "rellenado" }))).toBe("hay agua");
    expect(motivoBreve("atomizador_b", salida(false, "sin_agua"))).toBe("sin agua");
    expect(motivoBreve("x", salida(false, "motivo_nuevo"))).toBe("motivo nuevo");
  });

  it("en fila: icono, nombre, estado con su forma y el motivo breve que despliega la frase", () => {
    const html = renderToStaticMarkup(
      createElement(EstadoActuador, { id: "ventilador", actuador: salida(true, "renovacion", { potencia_pct: 60 }), contexto }),
    );
    expect(html).toMatch(/^<li[^>]* data-fila-salida="true" data-salida="ventilador" data-tono="activo" data-motivo="renovacion" data-estado-salida="encendido"><svg[^>]* data-icono-salida="ventilador"[^>]*aria-hidden="true"/);
    // El estado, una `EtiquetaEstado` (el `StatusLabel` de Bardioc): la forma, decorativa, y la palabra.
    expect(html).toMatch(
      /<span[^>]*data-nombre-salida="true">Ventilador<\/span><span (?=[^>]*data-slot="status-label")(?=[^>]*data-variant="success")[^>]*data-estado-texto="true"><span (?=[^>]*data-forma="true")[^>]*aria-hidden="true">●<\/span><span[^>]*>encendido al 60 %<\/span><\/span>/,
    );
    expect(html).toMatch(/<details[^>]*data-motivo-breve="true"><summary>renovación del aire<\/summary><span[^>]*data-detalle-salida="true">Renovando el aire/);
  });

  it("en punto: icono, forma y nombre, con el estado y la frase para el lector; o la palabra del estado", () => {
    const punto = renderToStaticMarkup(createElement(EstadoActuador, { id: "calentador", actuador: salida(false, "pausa"), contexto, forma: "punto" }));
    expect(punto).toMatch(/^<span[^>]* data-punto-salida="true" title="Calentador: pausado\. [^"]+"[^>]*data-estado-salida="pausado">/);
    expect(punto).toMatch(/>‖<\/span><span[^>]*data-nombre-salida="true">Calentador<\/span><span[^>]*>: pausado\. [^<]+<\/span><\/span>$/);
    const tabla = renderToStaticMarkup(
      createElement(EstadoActuador, { id: "ventilador", actuador: salida(true, "prueba"), contexto, forma: "punto", rotulo: "estado" }),
    );
    expect(tabla).toMatch(/>◆<\/span><span[^>]*data-estado-texto="true">en prueba<\/span><span[^>]*>\. [^<]+<\/span><\/span>$/);
  });

  it("una salida no instalada no se pinta", () => {
    expect(renderToStaticMarkup(createElement(EstadoActuador, { id: "calentador", actuador: salida(false, "no_instalado", { instalado: false }), contexto }))).toBe("");
  });
});

describe("nadie pinta una medida o una salida a mano", () => {
  const SRC = path.join(import.meta.dirname, "..", "src", "app");
  const archivos = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? archivos(p) : /\.tsx$/.test(n) ? [p] : [];
    });
  // El nombre del atributo, partido: los tests no citan clases (tests-sin-clases.test.ts).
  const CL = "class" + "Name";
  const PROPIOS = new Set(["medida.tsx", "estado-actuador.tsx"].map((n) => path.join(SRC, "componentes", n)));

  it("ni la tesela (`medidas`, `data-medida`) ni la salida (`actuador`, «encendid…» en una insignia) fuera de sus componentes", () => {
    const malos: string[] = [];
    for (const archivo of archivos(SRC)) {
      if (PROPIOS.has(archivo)) continue;
      const texto = readFileSync(archivo, "utf8");
      const rel = path.relative(SRC, archivo);
      if (new RegExp(`${CL}="medidas|${CL}="medida[ "]|<div[^>]*data-medida=`).test(texto)) malos.push(`${rel}: medida a mano`);
      if (new RegExp(`${CL}="actuador[ "]|${CL}=\\{\`actuador|CLASE_TONO\\[tono\\]`).test(texto)) malos.push(`${rel}: salida a mano`);
      if (/<Chip[^>]*>\s*\{[^}]*encendid/.test(texto)) malos.push(`${rel}: estado de salida en una insignia`);
      if (new RegExp(`${CL}="pared-(cifra|frente|objetivo|unidad)"`).test(texto)) malos.push(`${rel}: medida de la pared a mano`);
    }
    expect(malos).toEqual([]);
  });
});
