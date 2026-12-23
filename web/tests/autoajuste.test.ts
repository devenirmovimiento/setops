// Autoajuste de la ráfaga de niebla (docs/api.md: capacidad `autoajuste_rafaga`, ajuste
// `atomizadores_autoajuste` y grupo `autoajuste` de `/api/estado`, firmware 0.23.0): la
// validación copia la del firmware, el cliente lo lee si viene y lo tolera si no, el simulador
// lo anuncia y lo aplica, la casilla solo sale con la capacidad y lo aprendido se cuenta en una frase.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import {
  describirCambiosAjustes,
  textoAutoajuste,
  validarFormularioAjustes,
  valoresAjustesDesde,
} from "@/lib/ajustes-formulario";
import {
  AJUSTES_DE_FABRICA,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conAutoajuste,
  sinAutoajuste,
} from "@/lib/api-estacion/ajustes";
import { ErrorEstacion, comprobarAjustes, comprobarEstado } from "@/lib/api-estacion/cliente";
import {
  CAPACIDADES,
  type Ajustes,
  type Consignas,
  type EstadoActuador,
  type EstadoAutoajuste,
} from "@/lib/api-estacion/tipos";
import { explicarActuador, type ContextoExplicacion } from "@/lib/explicacion";
import { AutoajusteRafaga } from "../simulador/autoajuste";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const APRENDIDO: EstadoAutoajuste = { activo: true, ganancia_pct_s: 0.55, aprendida: true, ciclos: 6, rafaga_s: 8 };
const RECIEN_ARRANCADA: EstadoAutoajuste = { activo: true, ganancia_pct_s: 1, aprendida: false, ciclos: 0, rafaga_s: 0 };

describe("validación de atomizadores_autoajuste (copia de la del firmware)", () => {
  it("de fábrica activado, y se cambia con un booleano", () => {
    expect(AJUSTES_DE_FABRICA.atomizadores_autoajuste).toBe(true);
    // Justo detrás de la potencia del ventilador, como en el JSON del firmware.
    const claves = Object.keys(AJUSTES_DE_FABRICA);
    expect(claves.indexOf("atomizadores_autoajuste")).toBe(claves.indexOf("ventilador_potencia_pct") + 1);
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { atomizadores_autoajuste: false })).toEqual({
      ok: true,
      ajustes: { ...AJUSTES_DE_FABRICA, atomizadores_autoajuste: false },
    });
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { atomizadores_autoajuste: "no" })).toEqual({
      ok: false,
      detalles: [{ campo: "atomizadores_autoajuste", motivo: "debe ser true o false" }],
    });
  });

  it("un firmware sin la capacidad no lo conoce", () => {
    const viejo = sinAutoajuste(AJUSTES_DE_FABRICA);
    expect(conAutoajuste(viejo)).toBe(false);
    expect(conAutoajuste(AJUSTES_DE_FABRICA)).toBe(true);
    expect(combinarYValidarAjustes(viejo, { atomizadores_autoajuste: true })).toEqual({
      ok: false,
      detalles: [{ campo: "atomizadores_autoajuste", motivo: "campo desconocido" }],
    });
    expect(ajustesDeFabricaComo(viejo)).toEqual(viejo);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
  });
});

describe("cliente: lectura del ajuste y del grupo", () => {
  it("lee el ajuste si viene y no lo inventa si no", () => {
    expect(comprobarAjustes({ ...AJUSTES_DE_FABRICA, atomizadores_autoajuste: false }).atomizadores_autoajuste).toBe(false);
    expect(comprobarAjustes(sinAutoajuste(AJUSTES_DE_FABRICA))).not.toHaveProperty("atomizadores_autoajuste");
    expect(() => comprobarAjustes({ ...AJUSTES_DE_FABRICA, atomizadores_autoajuste: 1 })).toThrow(ErrorEstacion);
  });

  it("lee el grupo autoajuste del estado, lo tolera ausente y rechaza uno mal formado", () => {
    const estado = { ...new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 }).estado(), autoajuste: APRENDIDO };
    expect(comprobarEstado(JSON.parse(JSON.stringify(estado))).autoajuste).toEqual(APRENDIDO);
    const { autoajuste: _fuera, ...sinGrupo } = estado;
    void _fuera;
    expect(comprobarEstado(JSON.parse(JSON.stringify(sinGrupo)))).not.toHaveProperty("autoajuste");
    expect(() => comprobarEstado({ ...estado, autoajuste: { ...APRENDIDO, ciclos: -1 } })).toThrow(ErrorEstacion);
    expect(() => comprobarEstado({ ...estado, autoajuste: { ...APRENDIDO, aprendida: "si" } })).toThrow(ErrorEstacion);
  });
});

/**
 * Una caja seca, con el autoajuste de fábrica y la niebla del firmware anterior (120/0).
 * Pasada la renovación del arranque (con el ventilador en marcha no se aprende), salvo que
 * se pida `recienArrancada`.
 */
function seca(recienArrancada = false): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, conRafagasCaja: false });
  if (!recienArrancada) {
    // Sin pedir niebla mientras tanto: ninguna ráfaga ni reposo a medias.
    for (let s = 0; s < 120; s++) {
      e.humedad_pct = 95;
      e.paso(1);
    }
    expect(e.actuadores.ventilador.encendido).toBe(false);
    expect(e.autoajuste()).toMatchObject({ ciclos: 0, rafaga_s: 0 });
  }
  e.humedad_pct = 60;
  return e;
}

/** Avanza hasta que los atomizadores tengan ese motivo y devuelve los segundos. */
function hasta(e: EstacionSimulada, motivo: string): number {
  for (let s = 1; s <= 900; s++) {
    e.paso(1);
    if (e.actuadores.atomizador_a.motivo === motivo) return s;
  }
  throw new Error(`no llega a ${motivo}`);
}

describe("simulador", () => {
  it("anuncia la capacidad, sirve el ajuste y el grupo detrás del modo manual", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    expect(e.info().capacidades).toContain(CAPACIDADES.autoajuste_rafaga);
    expect(e.ajustes.atomizadores_autoajuste).toBe(true);
    const estado = e.estado();
    expect(Object.keys(estado).at(-1)).toBe("autoajuste");
    // Recién arrancada no ha aprendido nada: la ganancia inicial del firmware.
    expect(estado.autoajuste).toEqual(RECIEN_ARRANCADA);
    e.aplicarAjustes({ ...e.ajustes, atomizadores_autoajuste: false });
    expect(e.estado().autoajuste?.activo).toBe(false);
  });

  it("sinAutoajuste (y los firmwares anteriores) no lo traen", () => {
    for (const opciones of [{ sinAutoajuste: true }, { sinManual: true }]) {
      const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, ...opciones });
      expect(e.info().capacidades).not.toContain(CAPACIDADES.autoajuste_rafaga);
      expect(e.ajustes).not.toHaveProperty("atomizadores_autoajuste");
      expect(e.estado()).not.toHaveProperty("autoajuste");
    }
  });
});

describe("simulador: aprende como el firmware (test_autoajuste.cpp)", () => {
  it("la primera ráfaga es corta, la primera medida sustituye a la inicial y las siguientes promedian", () => {
    const a = new AutoajusteRafaga();
    // (90 − 80) × 0,8 / 1 = 8 s.
    expect(a.empezar(80, 90, 30, 100)).toBe(8);
    a.observar(80, true, 108, 60);
    a.observar(84, false, 120, 60);
    expect(a.ciclos).toBe(0);
    a.observar(83, false, 168, 60);
    expect(a.ciclos).toBe(1);
    expect(a.ganancia_pct_s).toBeCloseTo(0.5); // subió 4 puntos en 8 s
    // (90 − 80) × 0,8 / 0,5 = 16 s. Una medida de 0 cuenta como la mitad (0,25), y se promedia.
    expect(a.empezar(80, 90, 30, 200)).toBe(16);
    a.observar(80, true, 216, 60);
    a.observar(80, false, 276, 60);
    expect(a.ganancia_pct_s).toBeCloseTo(0.375);
  });

  it("la ráfaga va de 2 s al máximo de la caja, y un ciclo cancelado no cuenta", () => {
    const a = new AutoajusteRafaga();
    expect(a.empezar(89.9, 90, 30, 0)).toBe(2);
    expect(a.empezar(20, 90, 30, 0)).toBe(30);
    a.observar(20, true, 30, 60);
    a.cancelar();
    a.observar(50, false, 200, 60);
    expect(a.ciclos).toBe(0);
  });

  it("con reposo 0 reposa 60 s, mide la ráfaga y un reinicio olvida lo aprendido", () => {
    const e = seca();
    expect(hasta(e, "reposo")).toBeLessThan(120);
    expect(hasta(e, "bajo_consigna")).toBe(60);
    expect(e.autoajuste()).toMatchObject({ aprendida: true, ciclos: 1 });
    e.reiniciar("reinicio_pedido");
    expect(e.autoajuste()).toEqual(RECIEN_ARRANCADA);
  });

  it("recién arrancada y seca, la renovación del arranque no falsea la primera medida", () => {
    // La primera ráfaga coincide con la renovación: el ventilador seca la caja mientras se
    // mide. Aprendiendo de ese ciclo la ganancia caía al mínimo, la ráfaga siguiente iba al
    // máximo (120 s) y la humedad pasaba del 95 %.
    const e = seca(true);
    let ventilo = false;
    let gananciaMinima = e.autoajuste().ganancia_pct_s;
    let maxima = 0;
    for (let s = 0; s < 900; s++) {
      e.paso(1);
      ventilo ||= e.actuadores.ventilador.encendido;
      // Mientras dura la renovación del arranque no se aprende nada.
      if (s < e.consignas.renovacion.duracion_s) expect(e.autoajuste().ciclos).toBe(0);
      gananciaMinima = Math.min(gananciaMinima, e.autoajuste().ganancia_pct_s);
      maxima = Math.max(maxima, e.humedad_pct);
    }
    expect(ventilo).toBe(true);
    expect(e.autoajuste().aprendida).toBe(true);
    expect(gananciaMinima).toBeGreaterThan(0.3);
    expect(maxima).toBeLessThan(e.consignas.humedad.objetivo_pct + e.consignas.humedad.banda_pct);
  });

  it("un ventilador de extracción en marcha durante el ciclo lo deja sin medir", () => {
    // Por el CO₂, en plena espera tras la ráfaga.
    const e = seca();
    hasta(e, "reposo");
    e.co2_ppm = e.consignas.co2.maximo_ppm + 500;
    for (let s = 0; s < 62; s++) e.paso(1);
    expect(e.autoajuste().ciclos).toBe(0);
  });

  it("una pausa o una salida a mano durante el ciclo lo dejan sin medir", () => {
    const pausada = seca();
    hasta(pausada, "reposo");
    pausada.pausar(60);
    for (let s = 0; s < 61; s++) pausada.paso(1);
    expect(pausada.autoajuste().ciclos).toBe(0);

    const aMano = seca();
    hasta(aMano, "reposo");
    aMano.cambiarManual({ atomizador_b: "encendido" });
    for (let s = 0; s < 62; s++) aMano.paso(1);
    expect(aMano.autoajuste().ciclos).toBe(0);
  });

  it("la niebla tarda en llegar: con la niebla seguida, al apagar la humedad aún sube varios puntos", () => {
    for (const fisica of ["juguete", "realista"] as const) {
      const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, fisica, conRafagasCaja: false });
      e.ajustes.atomizadores_autoajuste = false;
      e.consignas.humedad.objetivo_pct = 80;
      // Pasada la renovación del arranque, seca y sin ventilador.
      for (let s = 0; s < 120; s++) e.paso(1);
      e.humedad_pct = 60;
      e.paso(1);
      expect(e.actuadores.atomizador_a.encendido).toBe(true);
      while (e.actuadores.atomizador_a.encendido) e.paso(1);
      const alApagar = e.humedad_pct;
      let maxima = alApagar;
      for (let s = 0; s < 60; s++) {
        e.paso(1);
        maxima = Math.max(maxima, e.humedad_pct);
      }
      expect(maxima - alApagar, fisica).toBeGreaterThan(3);
      expect(maxima - alApagar, fisica).toBeLessThan(7.5);
    }
  });

  it("con las ráfagas de fábrica (30/90) la caja llega al 90 % una y otra vez, sin tiempo máximo ni sin efecto", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    const total = 24 * 3600;
    let dentro = 0;
    let llegadas = 0;
    let antes = e.humedad_pct;
    const motivos = new Set<string>();
    for (let s = 0; s < total; s++) {
      e.paso(1);
      if (e.humedad_pct >= 85) dentro++;
      if (e.humedad_pct >= 90 && antes < 90) llegadas++;
      antes = e.humedad_pct;
      motivos.add(e.actuadores.atomizador_a.motivo);
    }
    expect([...motivos].sort()).toEqual(["bajo_consigna", "en_consigna", "reposo"]);
    expect(dentro / total).toBeGreaterThan(0.85);
    expect(llegadas).toBeGreaterThan(24);
    expect(e.estado().fallos).toEqual([]);
    expect(e.autoajuste().ganancia_pct_s).toBeGreaterThan(0.3);
    expect(e.autoajuste().ganancia_pct_s).toBeLessThan(0.7);
  });
});

describe("formulario de ajustes con el autoajuste", () => {
  it("desmarcar la casilla manda solo atomizadores_autoajuste", () => {
    const r = validarFormularioAjustes(AJUSTES_DE_FABRICA, {
      ...valoresAjustesDesde(AJUSTES_DE_FABRICA),
      atomizadores_autoajuste: false,
    });
    expect(r).toEqual({
      ok: true,
      cambio: { atomizadores_autoajuste: false },
      ajustes: { ...AJUSTES_DE_FABRICA, atomizadores_autoajuste: false },
    });
    expect(describirCambiosAjustes(AJUSTES_DE_FABRICA, { ...AJUSTES_DE_FABRICA, atomizadores_autoajuste: false })).toEqual([
      "Autoajuste de la ráfaga de niebla activado → desactivado",
    ]);
  });

  it("con un firmware que no lo trae, ni se compara ni se envía", () => {
    const viejo = sinAutoajuste(AJUSTES_DE_FABRICA);
    expect(valoresAjustesDesde(viejo)).not.toHaveProperty("atomizadores_autoajuste");
    const r = validarFormularioAjustes(viejo, { ...valoresAjustesDesde(viejo), altitud_m: "300", atomizadores_autoajuste: false });
    expect(r).toEqual({ ok: true, cambio: { altitud_m: 300 }, ajustes: { ...viejo, altitud_m: 300 } });
  });

  const render = (ajustes: Ajustes, autoajuste?: EstadoAutoajuste) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades: [CAPACIDADES.ajustes, CAPACIDADES.autoajuste_rafaga], version_api: 1 },
        ajustes,
        errorAjustes: null,
        ...(autoajuste ? { autoajuste } : {}),
      }),
    );

  it("la casilla sale con la capacidad, marcada según el ajuste, con lo aprendido", () => {
    const html = render(AJUSTES_DE_FABRICA, APRENDIDO);
    expect(html).toContain("Ajustar la ráfaga de niebla sola");
    const casilla = html.match(/<input id="ajuste-autoajuste"[^>]*>/)?.[0] ?? "";
    expect(casilla).toContain('name="atomizadores_autoajuste"');
    expect(casilla).toContain('checked=""');
    expect(casilla).toContain("ajuste-autoajuste-aprendido");
    expect(html).toContain("Aprendido: sube 0,55 % de HR por segundo de niebla (6 ráfagas medidas); última ráfaga, 8 s.");
    const apagado = render({ ...AJUSTES_DE_FABRICA, atomizadores_autoajuste: false }, { ...APRENDIDO, activo: false });
    expect(apagado.match(/<input id="ajuste-autoajuste"[^>]*>/)?.[0]).not.toContain("checked");
    expect(apagado).not.toContain("data-autoajuste-aprendido");
  });

  it("sin la capacidad no hay casilla ni nada aprendido", () => {
    const html = render(sinAutoajuste(AJUSTES_DE_FABRICA));
    expect(html).toContain("Esta caja lleva calentador");
    expect(html).not.toContain("atomizadores_autoajuste");
    expect(html).not.toContain("Ajustar la ráfaga");
  });
});

describe("lo aprendido, en una frase", () => {
  it("con la ganancia en español, las ráfagas medidas y la última", () => {
    expect(textoAutoajuste(APRENDIDO)).toBe("Aprendido: sube 0,55 % de HR por segundo de niebla (6 ráfagas medidas); última ráfaga, 8 s.");
    expect(textoAutoajuste({ ...APRENDIDO, ganancia_pct_s: 1.2, ciclos: 1, rafaga_s: 0 })).toBe(
      "Aprendido: sube 1,20 % de HR por segundo de niebla (1 ráfaga medida).",
    );
  });

  it("antes de la primera medida, aún aprendiendo; apagado, nada", () => {
    expect(textoAutoajuste({ activo: true, ganancia_pct_s: 1, aprendida: false, ciclos: 0, rafaga_s: 0 })).toMatch(/^Aún aprendiendo/);
    expect(textoAutoajuste({ activo: true, ganancia_pct_s: 1, aprendida: false, ciclos: 0, rafaga_s: 3 })).toMatch(/última ráfaga, 3 s\.$/);
    expect(textoAutoajuste({ ...APRENDIDO, activo: false })).toBeNull();
  });
});

describe("explicación de los atomizadores con el autoajuste", () => {
  const consignas: Consignas = {
    humedad: { objetivo_pct: 90, banda_pct: 5, rafaga_s: 30, reposo_s: 0 },
    co2: { maximo_ppm: 1000 },
    temperatura: { objetivo_c: 22, banda_c: 2 },
    renovacion: { periodo_s: 900, duracion_s: 60 },
    tiempos_maximos: { atomizadores_s: 600, ventilador_s: 900, calentador_s: 1200, pausa_s: 300 },
  };
  const act = (p: Partial<EstadoActuador>): EstadoActuador => ({
    instalado: true,
    encendido: false,
    motivo: "bajo_consigna",
    encendido_s: 0,
    bloqueo_restante_s: 0,
    ...p,
  });
  const ctx = (autoajuste?: EstadoAutoajuste): ContextoExplicacion => ({
    control: { humedad_pct: 82, temperatura_c: 22, co2_ppm: 800 },
    consignas,
    ...(autoajuste ? { autoajuste } : {}),
  });

  it("cita la ráfaga calculada y para al llegar al objetivo, no a objetivo + banda", () => {
    expect(explicarActuador("atomizador_a", act({ encendido: true, encendido_s: 3 }), ctx(APRENDIDO)).frase).toBe(
      "Nebulizando una ráfaga de 8 s (lleva 3 s): la humedad (82 %) está por debajo de 85 %; para al llegar a 90 %",
    );
    // Sin autoajuste y con reposo 0, niebla seguida hasta objetivo + banda.
    expect(explicarActuador("atomizador_a", act({ encendido: true, encendido_s: 3 }), ctx()).frase).toBe(
      "Nebulizando desde hace 3 s: la humedad (82 %) está por debajo de 85 %; para al llegar a 95 %",
    );
  });

  it("con reposo 0, el reposo del autoajuste es de 1 min", () => {
    expect(explicarActuador("atomizador_a", act({ motivo: "reposo" }), ctx(APRENDIDO)).frase).toBe(
      "En reposo entre ráfagas: espera 1 min a que la niebla se reparta antes de volver a medir la humedad",
    );
  });
});
