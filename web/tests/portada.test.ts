// Portada como panel general: resumen de todas las estaciones, minigráfica de 24 h y
// estado frente a la consigna en cada medida, y cultivo en curso en la tarjeta.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { textoMinigrafica } from "@/app/componentes/minigrafica";
import { TarjetaPortada } from "@/app/componentes/tarjeta-portada";
import { comprobarEstado } from "@/lib/api-estacion/cliente";
import type { Consignas, EstadoEstacion } from "@/lib/api-estacion/tipos";
import type { CultivoConTotales } from "@/lib/cultivos";
import type { Estacion } from "@/lib/estaciones";
import type { PuntoHistorico } from "@/lib/historico";
import { frenteConsigna, reducirSerie, resumenPortada } from "@/lib/portada";
import type { EstadoVivo } from "@/lib/recolector";
import { avisoBreve } from "@/lib/titulo-alerta";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const AHORA_S = 1_780_000_000;

const CONSIGNAS: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 3 },
  co2: { maximo_ppm: 1000 },
  temperatura: { objetivo_c: 22, banda_c: 1 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 600, ventilador_s: 600, calentador_s: 600, pausa_s: 60 },
};

const ESTACION: Estacion = {
  id: 7,
  mac: "AA:BB:CC:DD:EE:07",
  nombre: "caja1",
  nombre_red: "caja1",
  nombre_propio: false,
  direccion: "192.168.1.50",
  origen: "manual",
  version_firmware: "0.4.0",
  version_api: 1,
  hardware: null,
  capacidades: [],
  auth: "ninguna",
  tiene_token: false,
  tiene_clave_ota: false,
  ota_auto: false,
  plazas: 2,
  zona_id: null,
  creada_en: "2026-01-01 00:00:00",
  actualizada_en: "2026-01-01 00:00:00",
  vista_en: null,
};

/** Estado del simulador con la humedad, el CO₂ y la temperatura que se pidan. */
function estado(humedad: number, co2: number, temperatura: number): EstadoEstacion {
  const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
  sim.paso(10);
  const e = comprobarEstado(structuredClone(sim.estado()));
  return { ...e, control: { ...e.control, humedad_pct: humedad, co2_ppm: co2, temperatura_c: temperatura } };
}

function vivo(e: EstadoEstacion | null, consignas: Consignas | null = CONSIGNAS): EstadoVivo {
  return {
    estacionId: ESTACION.id,
    estado: e,
    consignas,
    ultimaRespuesta: AHORA_S * 1000,
    consignasLeidas: AHORA_S * 1000,
    ultimoIntento: AHORA_S * 1000,
    error: null,
  };
}

/** 24 h de lecturas por minuto: la humedad sube de 86 a 93 %. */
function historico24h(): PuntoHistorico[] {
  const puntos: PuntoHistorico[] = [];
  for (let i = 0; i < 1440; i++) {
    puntos.push({
      t: AHORA_S - 86_400 + i * 60,
      humedad_pct: 86 + (7 * i) / 1439,
      co2_ppm: 800 + (i % 60),
      sustrato_c: null,
      luz_lux: null, suelo_1_pct: null, suelo_2_pct: null, ph: null, ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
      temperatura_c: 21.5,
      hr_objetivo_pct: 90,
      hr_banda_pct: 3,
      co2_maximo_ppm: 1000,
      t_objetivo_c: 22,
      t_banda_c: 1,
      atomizador_a_on: null,
      atomizador_b_on: null,
      ventilador_on: null,
      calentador_on: null,
    });
  }
  return puntos;
}

function tarjeta(p: Partial<Parameters<typeof TarjetaPortada>[0]>): string {
  return renderToStaticMarkup(
    createElement(TarjetaPortada, {
      estacion: ESTACION,
      conexion: "conectada",
      vivo: vivo(estado(85, 1200, 22)),
      avisos: [],
      alertas: [],
      ahora: AHORA_S * 1000,
      historico: historico24h(),
      cultivo: null,
      zona: "Europe/Madrid",
      ...p,
    }),
  );
}

describe("frenteConsigna", () => {
  it("HR y temperatura frente a objetivo ± banda, bordes incluidos en consigna", () => {
    expect(frenteConsigna("humedad", 86.9, CONSIGNAS)).toBe("por debajo");
    expect(frenteConsigna("humedad", 87, CONSIGNAS)).toBe("en consigna");
    expect(frenteConsigna("humedad", 93, CONSIGNAS)).toBe("en consigna");
    expect(frenteConsigna("humedad", 93.1, CONSIGNAS)).toBe("por encima");
    expect(frenteConsigna("temperatura", 20.9, CONSIGNAS)).toBe("por debajo");
    expect(frenteConsigna("temperatura", 23.5, CONSIGNAS)).toBe("por encima");
  });

  it("el CO₂ solo tiene máximo", () => {
    expect(frenteConsigna("co2", 400, CONSIGNAS)).toBe("en consigna");
    expect(frenteConsigna("co2", 1000, CONSIGNAS)).toBe("en consigna");
    expect(frenteConsigna("co2", 1001, CONSIGNAS)).toBe("por encima");
  });

  it("sin valor o sin consignas no dice nada", () => {
    expect(frenteConsigna("humedad", null, CONSIGNAS)).toBeNull();
    expect(frenteConsigna("humedad", 90, null)).toBeNull();
  });
});

describe("resumenPortada", () => {
  it("cuenta en plural y en singular", () => {
    expect(resumenPortada({ estaciones: 2, conectadas: 1, alertas: 0, cultivos: 2 })).toBe(
      "2 estaciones, 1 conectada · 0 alertas activas · 2 cultivos en curso",
    );
    expect(resumenPortada({ estaciones: 1, conectadas: 0, alertas: 1, cultivos: 1 })).toBe(
      "1 estación, 0 conectadas · 1 alerta activa · 1 cultivo en curso",
    );
  });
});

describe("reducirSerie y textoMinigrafica", () => {
  it("promedia por cubos, salta los nulos y deja fuera los cubos vacíos", () => {
    const serie = [
      { t: 0, v: 1 },
      { t: 60, v: 3 },
      { t: 900, v: null },
      { t: 1800, v: 10 },
    ];
    expect(reducirSerie(serie, 900)).toEqual([
      { t: 0, v: 2 },
      { t: 1800, v: 10 },
    ]);
  });

  it("24 h por minuto quedan en 96 puntos", () => {
    const serie = historico24h().map((p) => ({ t: p.t, v: p.humedad_pct }));
    expect(reducirSerie(serie, 900).length).toBeLessThanOrEqual(97);
  });

  it("el texto alternativo da el rango de la serie, o nada si no hay valores", () => {
    const serie = historico24h().map((p) => ({ t: p.t, v: p.humedad_pct }));
    expect(textoMinigrafica(serie, "%", 0)).toBe("últimas 24 h: de 86 a 93 %");
    expect(textoMinigrafica([{ t: 0, v: 21.5 }], "°C", 1)).toBe("últimas 24 h: 21,5 °C");
    expect(textoMinigrafica([{ t: 0, v: null }], "%", 0)).toBeNull();
  });
});

describe("tarjeta de la portada", () => {
  it("con histórico: una minigráfica por medida, oculta al lector, con su texto y el estado frente a la consigna", () => {
    const html = tarjeta({});
    expect(html).toContain('data-estacion="caja1"');
    const minis = html.match(/data-minigrafica="(hr|co2|temp)"/g) ?? [];
    expect(minis).toEqual(['data-minigrafica="hr"', 'data-minigrafica="co2"', 'data-minigrafica="temp"']);
    expect(html.match(/<svg[^>]*aria-hidden="true"/g)?.filter((s) => !s.includes("icono-salida"))).toHaveLength(3);
    expect(html).toMatch(/<path d="M[^"]+"/);
    expect(html).toContain('>últimas 24 h: de 86 a 93 %</span>');
    expect(html).toContain('>últimas 24 h: de 800 a 859 ppm</span>');
    expect(html).toContain('>últimas 24 h: 21,5 °C</span>');
    // HR 85 % con 90 ± 3: por debajo; CO₂ 1200 con máximo 1000: por encima; 22 °C: en consigna.
    // En palabra y con su forma, oculta al lector (▼ ▲ ●).
    expect(html).toMatch(/<dd[^>]*data-frente-consigna[^>]*><span[^>]*aria-hidden="true">▼<\/span> por debajo<span[^>]*data-tendencia="estable"/);
    expect(html).toMatch(/<dd[^>]*data-frente-consigna[^>]*><span[^>]*aria-hidden="true">▲<\/span> por encima<span[^>]*data-tendencia="estable"/);
    expect(html).toMatch(/<dd[^>]*data-frente-consigna[^>]*><span[^>]*aria-hidden="true">●<\/span> en consigna<span[^>]*data-tendencia="estable"/);
    // Junto al estado, la tendencia frente a media hora antes: en la tesela compacta, la
    // flecha a la vista y la palabra y el ritmo para el lector.
    expect(html).toMatch(/title="\+0,3 % por hora"><span[^>]*>, <\/span><span[^>]*aria-hidden="true">→<\/span><span[^>]*> estable<\/span>/);
    // Y el indicador de franja, una imagen con su texto.
    expect(html).toContain('role="img" aria-label="Humedad: 85,0 %, por debajo (franja de 87 a 93 %, objetivo 90 %)"');
    // Y junto a cada una, su objetivo.
    expect(html).toMatch(/<dd[^>]*data-objetivo-medida[^>]*>objetivo 90 ± 3 %<\/dd>/);
    expect(html).toMatch(/<dd[^>]*data-objetivo-medida[^>]*>máx\. 1000 ppm<\/dd>/);
    expect(html).toMatch(/<dd[^>]*data-objetivo-medida[^>]*>objetivo 22 ± 1 °C<\/dd>/);
    // El valor sigue solo en su <dd>, como lo leen las pruebas de extremo a extremo.
    expect(html).toMatch(/<dt>Humedad<\/dt><dd>85,0<small>/);
  });

  it("cada salida dice qué hace y por qué, con los umbrales de sus consignas", () => {
    const html = tarjeta({});
    const salidas = [...html.matchAll(/<li[^>]*data-salida="([^"]+)"[^>]*>.*?<span[^>]*data-detalle-salida[^>]*>([^<]+)</g)];
    expect(salidas.map((s) => s[1])).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    for (const [, , frase] of salidas) expect(frase.length).toBeGreaterThan(15);
    // Ninguna se queda en el motivo de dos palabras de antes.
    expect(html).not.toMatch(/<span[^>]*data-detalle-salida[^>]*>(bajo consigna|en consigna|renovación)/);
  });

  it("sin histórico (vacío o sin valores) no dibuja minigráfica ni falla", () => {
    const vacio = tarjeta({ historico: [] });
    expect(vacio).not.toContain("data-minigrafica");
    expect(/<dl[^>]*data-medidas[\s\S]*?<\/dl>/.exec(vacio)?.[0]).not.toContain("<svg");
    expect(vacio).toContain("data-frente-consigna");

    const nulos = historico24h().map((p) => ({ ...p, humedad_pct: null, co2_ppm: null, temperatura_c: null }));
    expect(tarjeta({ historico: nulos })).not.toContain("data-minigrafica");
    expect(tarjeta({ historico: null })).not.toContain("data-minigrafica");
  });

  it("desconectada: sin estado, sin minigráfica ni estado frente a la consigna", () => {
    const html = tarjeta({ conexion: "desconectada", historico: null });
    expect(html).toContain('data-estacion="caja1"');
    expect(html).toContain('data-conexion="desconectada"');
    expect(html).not.toContain("data-minigrafica");
    expect(html).not.toContain("data-frente-consigna");
    // Aunque llegara histórico, sin conexión no se dibuja.
    expect(tarjeta({ conexion: "desconectada" })).not.toContain("data-minigrafica");
    // Tampoco falla sin ningún estado leído.
    expect(tarjeta({ conexion: "comprobando", vivo: vivo(null, null), historico: null })).toContain('data-estacion="caja1"');
  });

  it("sin consignas leídas no dice nada frente a la consigna ni cita umbrales", () => {
    const html = tarjeta({ vivo: vivo(estado(85, 1200, 22), null) });
    expect(html).not.toContain("data-frente-consigna");
    expect(html).not.toContain("data-objetivo-medida");
    expect(html).toMatch(/<span[^>]*data-detalle-salida[^>]*>[^<]+/);
  });

  it("muestra el cultivo en curso con su día, lo cosechado y el enlace", () => {
    const cultivo: CultivoConTotales = {
      id: 3,
      estacion_id: ESTACION.id,
      nombre: "Ostra gris de otoño",
      tipo: "seta",
      especie: "Pleurotus ostreatus",
      sustrato: "paja",
      sustrato_g: 5000,
      ejemplares: null,
      semilla_g: null,
      inicio: AHORA_S - 4 * 86_400,
      fin: null,
      notas: "",
      receta: null,
      manda: 1,
      fuera_desde: null,
      origen_cultivo_id: null,
      origen_relacion: null,
      lote_proveedor: "",
      lote_referencia: "",
      lote_fecha: null,
      cierre_motivo: null,
      cierre_valoracion: "",
      foto_portada: null,
      estacion_nombre: "caja1",
      cosechado_g: 1200,
      cosechado_por_unidad: [],
      cosechas: 2,
      eficiencia_pct: 24,
    };
    const html = tarjeta({ cultivo });
    expect(html).toContain('data-cultivo="Ostra gris de otoño"');
    expect(html).toContain('<a href="/cultivos/3">Ostra gris de otoño</a>');
    expect(html).toMatch(/· día [45] · 2 cosechas, 1,2 kg/);
    expect(html).toContain("2 cosechas");
    expect(tarjeta({ cultivo: null })).not.toContain("data-cultivo");
  });

  it("las salidas van en un plegable con su resumen, y la lista entera dentro", () => {
    const html = tarjeta({});
    const plegable = /<details[^>]*data-salidas-plegadas[\s\S]*?<\/summary>/.exec(html)?.[0] ?? "";
    expect(plegable).not.toContain(" open");
    expect(plegable).toContain("data-salidas-encendidas");
    expect(html.match(/data-fila-salida/g)).toHaveLength(4);
  });

  it("cada aviso lleva su mensaje entero y su forma breve", () => {
    const html = tarjeta({ avisos: [{ tipo: "fallo_sensor", mensaje: "SHT45: no responde (desde hace 3 min)" }] });
    expect(html).toContain(">SHT45: no responde (desde hace 3 min)</span>");
    expect(html).toMatch(/data-aviso-breve[^>]*><span[^>]*>SHT45: no responde<\/span><span[^>]*>hace 3 min<\/span>/);
  });
});

describe("avisoBreve", () => {
  it("separa qué pasa de desde cuándo y deja el detalle", () => {
    expect(avisoBreve("SHT45: no responde (bus I2C) (desde hace 3 min)")).toEqual({ titulo: "SHT45: no responde (bus I2C)", desde: "hace 3 min" });
    expect(avisoBreve("No responde desde hace 2 h 5 min (fetch failed)")).toEqual({ titulo: "No responde", desde: "hace 2 h 5 min" });
    expect(avisoBreve("No responde desde hace 40 s")).toEqual({ titulo: "No responde", desde: "hace 40 s" });
    expect(avisoBreve("No responde: fetch failed")).toEqual({ titulo: "No responde", desde: null });
    expect(avisoBreve("Riesgo de condensación: el aire está casi saturado")).toEqual({ titulo: "Riesgo de condensación", desde: null });
    expect(avisoBreve("SCD40: sin lectura válida")).toEqual({ titulo: "SCD40: sin lectura válida", desde: null });
  });
});
