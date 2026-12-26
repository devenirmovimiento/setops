// Lo que el simulador añade a su física de siempre: clima de fuera con ciclo diario,
// física realista (humedad absoluta, micelio, depósito), ruido con semilla, velocidad y
// los escenarios de fallo, cada uno produciendo el fallo que anuncia. Sin opciones
// nuevas, todo sigue como estaba.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import {
  NOMBRES_ESCENARIO,
  PUERTA_ABIERTA,
  REINICIO_ARRANQUE_S,
  REINICIO_CADA_S,
  WIFI_RSSI_DEBIL_DBM,
  WIFI_SIN_RESPUESTA,
} from "../simulador/escenarios";
import {
  EstacionSimulada,
  arrancarSimulador,
  type OpcionesSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";
import {
  AMBIENTE_CONSTANTE,
  CICLO_DIARIO,
  CONSUMO_ATOMIZADOR_ML_S,
  aleatorioConSemilla,
  ambienteEn,
  pasoRealista,
} from "../simulador/fisica";

function estacion(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  return new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, ...opciones });
}

/** Avanza segundo a segundo, llamando a `cada` tras cada paso. */
function avanzar(e: EstacionSimulada, segundos: number, cada?: (s: number) => void): void {
  for (let s = 1; s <= segundos; s++) {
    e.paso(1);
    cada?.(s);
  }
}

/** Las medidas que daría la web al preguntar cada 5 s. */
function serie(e: EstacionSimulada, segundos: number): string[] {
  const medidas: string[] = [];
  avanzar(e, segundos, (s) => {
    if (s % 5 === 0) {
      const { control, wifi_rssi_dbm } = e.estado();
      medidas.push(JSON.stringify([control, wifi_rssi_dbm]));
    }
  });
  return medidas;
}

describe("sin opciones nuevas", () => {
  it("las opciones por defecto, dichas o calladas, dan la misma simulación", () => {
    const callada = estacion();
    const dicha = estacion({ ambiente: "constante", fisica: "juguete", micelio: "medio", escenario: null });
    expect(serie(dicha, 3600)).toEqual(serie(callada, 3600));
    expect(callada.deposito_ml).toBeNull();
    expect(callada.sinAgua).toBe(false);
  });
});

describe("composición: qué conmuta cada salida", () => {
  /** Cuánto gira el ventilador encendido a lo largo de una hora con CO₂ alto. */
  function potencias(e: EstacionSimulada): Set<number> {
    const vistas = new Set<number>();
    e.co2_ppm = 2500;
    avanzar(e, 3600, () => {
      const v = e.estado().actuadores.ventilador;
      if (v.encendido) vistas.add(v.potencia_pct!);
    });
    return vistas;
  }

  it("cajas con KY-019 y potencia por debajo del 100 %: el ventilador nunca va por PWM", () => {
    const e = estacion({ conmutadores: { atomizador_a: "rele", atomizador_b: "rele", ventilador: "rele", calentador: "rele" } });
    e.aplicarAjustes({ ...e.ajustes, ventilador_potencia_pct: 40 });
    expect(potencias(e)).toEqual(new Set([100]));
    expect(e.placa().salidas.ventilador).toMatchObject({ pwm: false, canal: null, conmutador: "rele" });
  });

  it("con un MOSFET declarado sí, a la potencia del ajuste", () => {
    const e = estacion({ conmutadores: { ventilador: "mosfet" } });
    e.aplicarAjustes({ ...e.ajustes, ventilador_potencia_pct: 40 });
    expect(potencias(e)).toEqual(new Set([40]));
  });

  it("primer arranque de unas cajas como las del proyecto (nada a nivel bajo, potencia 100): todo sin declarar y nada cambia", () => {
    const nueva = estacion({ semilla: 3 });
    const vieja = estacion({ semilla: 3, sinComposicion: true });
    // Un firmware sin composición tampoco trae el autoajuste ni el reposo de la caja: se compara sin ellos.
    nueva.ajustes.atomizadores_autoajuste = false;
    nueva.rafagaCaja.atomizadores_reposo_s = 0;
    expect(Object.values(nueva.conmutadores)).toEqual(["sin_declarar", "sin_declarar", "sin_declarar", "sin_declarar"]);
    // Los mismos niveles en los pines y la misma regulación, segundo a segundo.
    const pines = (e: EstacionSimulada) =>
      Object.values(e.estado().actuadores).map((a) => `${a.salida?.nivel}/${a.potencia_pct ?? ""}`).join(" ");
    for (let s = 0; s < 1800; s++) {
      nueva.paso(1);
      vieja.paso(1);
      expect(pines(nueva), `segundo ${s}`).toBe(pines(vieja));
    }
  });

  it("primer arranque con el ventilador ya regulado (potencia < 100): sigue como MOSFET y a su potencia", () => {
    const dir = mkdtempSync(join(tmpdir(), "setops-escenario-composicion-"));
    try {
      const archivoAjustes = join(dir, "ajustes.json");
      writeFileSync(archivoAjustes, JSON.stringify({ ventilador_potencia_pct: 60 }));
      const e = estacion({ archivoAjustes });
      expect(e.conmutadores).toMatchObject({ ventilador: "mosfet", atomizador_a: "sin_declarar" });
      expect(potencias(e)).toEqual(new Set([60]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sin la capacidad, la ruta no existe y la ficha no dice el conmutador", async () => {
    const sim = await arrancarSimulador({ nombre: "x", reloj: false, sinComposicion: true, host: "127.0.0.1" });
    try {
      const r = await fetch(`http://127.0.0.1:${sim.puerto}/api/composicion`);
      expect(r.status).toBe(404);
      const ficha = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).placa();
      expect(ficha.salidas.ventilador.conmutador).toBeUndefined();
    } finally {
      await sim.parar();
    }
  });
});

describe("ambiente", () => {
  it("constante: el de siempre a cualquier hora", () => {
    expect(ambienteEn("constante", 0)).toEqual({ temperatura_c: 17, humedad_pct: 55, co2_ppm: 450 });
    expect(ambienteEn("constante", 15 * 3600)).toBe(AMBIENTE_CONSTANTE);
  });

  it("ciclo: de 15 °C y 65 % a las 3:00 a 22 °C y 45 % a las 15:00, y vuelta cada día", () => {
    const a3 = ambienteEn("ciclo", 3 * 3600);
    const a15 = ambienteEn("ciclo", 15 * 3600);
    expect(a3.temperatura_c).toBeCloseTo(CICLO_DIARIO.temperatura_min_c, 6);
    expect(a3.humedad_pct).toBeCloseTo(CICLO_DIARIO.humedad_max_pct, 6);
    expect(a15.temperatura_c).toBeCloseTo(CICLO_DIARIO.temperatura_max_c, 6);
    expect(a15.humedad_pct).toBeCloseTo(CICLO_DIARIO.humedad_min_pct, 6);
    for (let h = 0; h < 48; h++) {
      const a = ambienteEn("ciclo", h * 3600);
      expect(a.temperatura_c).toBeGreaterThanOrEqual(15 - 1e-9);
      expect(a.temperatura_c).toBeLessThanOrEqual(22 + 1e-9);
      expect(a.humedad_pct).toBeGreaterThanOrEqual(45 - 1e-9);
      expect(a.humedad_pct).toBeLessThanOrEqual(65 + 1e-9);
      expect(a.co2_ppm).toBe(450);
      expect(ambienteEn("ciclo", (h + 24) * 3600).temperatura_c).toBeCloseTo(a.temperatura_c, 6);
    }
  });

  it("la estación lo sigue con el reloj de la simulación, que no vuelve a cero al reiniciarse", () => {
    const e = estacion({ ambiente: "ciclo" });
    avanzar(e, 3 * 3600);
    expect(e.ambienteAhora().temperatura_c).toBeCloseTo(15, 6);
    e.reiniciar("reinicio_pedido");
    expect(e.uptime_s).toBe(0);
    expect(e.reloj_s).toBe(3 * 3600);
    avanzar(e, 12 * 3600);
    expect(e.ambienteAhora().temperatura_c).toBeCloseTo(22, 6);
    expect(e.ambienteAhora().humedad_pct).toBeCloseTo(45, 6);
  });

  it("una caja sin calentador acaba más templada de día que de noche", () => {
    const e = estacion({ ambiente: "ciclo", conCalentador: false });
    avanzar(e, 4 * 3600);
    const madrugada = e.temperatura_c;
    avanzar(e, 12 * 3600);
    expect(e.temperatura_c).toBeGreaterThan(madrugada + 4);
  });
});

describe("física realista", () => {
  it("encender el calentador baja la humedad relativa", () => {
    // Dos cajas iguales, sin agua para que nada reponga la humedad; solo una calienta.
    const opciones = { fisica: "realista" as const, sinAgua: true };
    const conCalor = estacion({ ...opciones, conCalentador: true });
    const sinCalor = estacion({ ...opciones, conCalentador: false });
    for (const e of [conCalor, sinCalor]) {
      e.temperatura_c = 18;
      e.humedad_pct = 90;
    }
    avanzar(conCalor, 120);
    avanzar(sinCalor, 120);
    expect(conCalor.actuadores.calentador.encendido).toBe(true);
    expect(conCalor.temperatura_c).toBeGreaterThan(sinCalor.temperatura_c + 1.5);
    expect(conCalor.humedad_pct).toBeLessThan(sinCalor.humedad_pct - 5);
  });

  it("calentar no quita agua del aire: solo cambia la humedad relativa", () => {
    const quieto = { atomizando: 0, ventilador: false, puertaAbierta: false, produccionCo2_ppm_s: 0 };
    // El aire de fuera igual que el de dentro: lo único que cambia es el calor.
    const ambiente = { temperatura_c: 20, humedad_pct: 80, co2_ppm: 450 };
    const antes = { temperatura_c: 20, humedad_pct: 80, co2_ppm: 450 };
    const despues = pasoRealista(antes, { ...quieto, calentador: true, ambiente }, 100);
    expect(despues.temperatura_c).toBeGreaterThan(21.5);
    expect(despues.humedad_pct).toBeLessThan(74);
    // Y al enfriarse de vuelta, la humedad relativa vuelve a subir.
    const frio = pasoRealista(despues, { ...quieto, calentador: false, ambiente }, 3600);
    expect(frio.humedad_pct).toBeGreaterThan(despues.humedad_pct + 5);
  });

  it("ventilar acerca temperatura, humedad y CO₂ a los de fuera", () => {
    const ambiente = { temperatura_c: 15, humedad_pct: 50, co2_ppm: 450 };
    const entradas = { atomizando: 0, calentador: false, puertaAbierta: false, produccionCo2_ppm_s: 0, ambiente };
    const dentro = { temperatura_c: 22, humedad_pct: 90, co2_ppm: 1500 };
    const cerrada = pasoRealista(dentro, { ...entradas, ventilador: false }, 60);
    const ventilada = pasoRealista(dentro, { ...entradas, ventilador: true }, 60);
    expect(ventilada.co2_ppm).toBeLessThan(700);
    expect(cerrada.co2_ppm).toBeGreaterThan(1400);
    expect(ventilada.temperatura_c).toBeLessThan(cerrada.temperatura_c - 1);
    expect(ventilada.humedad_pct).toBeLessThan(cerrada.humedad_pct - 20);
    // Mucho rato ventilando: el aire de dentro es el de fuera.
    const igualada = pasoRealista(dentro, { ...entradas, ventilador: true }, 6 * 3600);
    expect(igualada.temperatura_c).toBeCloseTo(15, 1);
    expect(igualada.humedad_pct).toBeCloseTo(50, 0);
    expect(igualada.co2_ppm).toBeCloseTo(450, 0);
  });

  it("el vapor que no cabe condensa: la humedad no pasa del 99,5 %", () => {
    const ambiente = { temperatura_c: 20, humedad_pct: 60, co2_ppm: 450 };
    const aire = pasoRealista(
      { temperatura_c: 20, humedad_pct: 95, co2_ppm: 450 },
      { atomizando: 2, ventilador: false, calentador: false, puertaAbierta: false, produccionCo2_ppm_s: 0, ambiente },
      300,
    );
    expect(aire.humedad_pct).toBe(99.5);
  });

  // Cada renovación cambia casi todo el aire: con las ráfagas de fábrica (30/90) tarda más en volver a la banda.
  // Y del ciclo que pilla una renovación no se aprende. La niebla suma entre renovaciones hasta el
  // tiempo máximo y descansa la pausa de seguridad, como una caja real: 0,55 y 0,35 del tiempo.
  it.each([
    ["con la niebla seguida de un firmware anterior", false, 0.5],
    ["con las ráfagas de fábrica", true, 0.3],
  ] as const)("el lazo de control mantiene la caja en consigna: %s", (_nombre, conRafagasCaja, minimo) => {
    const e = estacion({ fisica: "realista", ambiente: "ciclo", conRafagasCaja });
    avanzar(e, 3600);
    let enBanda = 0;
    avanzar(e, 6 * 3600, () => {
      if (e.humedad_pct >= 85) enBanda++;
      expect(e.co2_ppm).toBeLessThan(e.consignas.co2.maximo_ppm + 60);
    });
    expect(enBanda / (6 * 3600)).toBeGreaterThan(minimo);
    expect(e.estado().fallos).toEqual([]);
  });

  it("cuanto más micelio, más deprisa sube el CO₂ con la caja cerrada", () => {
    const subida = (micelio: "bajo" | "medio" | "alto") => {
      const e = estacion({ fisica: "realista", micelio });
      // Sin SCD40 el ventilador solo renueva: entre renovaciones, la caja está cerrada.
      e.fallar("scd40", true);
      avanzar(e, 100);
      const antes = e.co2_ppm;
      avanzar(e, 300);
      expect(e.actuadores.ventilador.encendido).toBe(false);
      return e.co2_ppm - antes;
    };
    const [bajo, medio, alto] = [subida("bajo"), subida("medio"), subida("alto")];
    expect(bajo).toBeGreaterThan(0);
    expect(medio).toBeGreaterThan(bajo * 2);
    expect(alto).toBeGreaterThan(medio * 2);
  });

  it("el depósito se gasta solo mientras los atomizadores nebulizan y al vaciarse dejan de hacer efecto", () => {
    const e = estacion({ fisica: "realista", depositoMl: 5 });
    expect(e.deposito_ml).toBe(5);
    let encendidos_s = 0;
    let sinEfecto = false;
    avanzar(e, 4 * 3600, () => {
      sinEfecto ||= e.actuadores.atomizador_a.motivo === "sin_efecto";
      if (!e.sinAgua) {
        encendidos_s += Number(e.actuadores.atomizador_a.encendido) + Number(e.actuadores.atomizador_b.encendido);
      }
    });
    expect(e.deposito_ml).toBe(0);
    expect(e.sinAgua).toBe(true);
    // Lo gastado sale del tiempo encendidos (un paso de margen por atomizador).
    expect(encendidos_s * CONSUMO_ATOMIZADOR_ML_S).toBeGreaterThanOrEqual(5 - 2 * CONSUMO_ATOMIZADOR_ML_S);
    expect(encendidos_s * CONSUMO_ATOMIZADOR_ML_S).toBeLessThan(5 + 4 * CONSUMO_ATOMIZADOR_ML_S);
    expect(sinEfecto).toBe(true);

    e.rellenar();
    expect(e.deposito_ml).toBe(5);
    expect(e.sinAgua).toBe(false);
  });

  it("con la física realista hay depósito aunque no se diga (2000 ml)", () => {
    expect(estacion({ fisica: "realista" }).deposito_ml).toBe(2000);
  });
});

describe("semilla", () => {
  it("la misma semilla da la misma serie, y otra semilla, otra", () => {
    const opciones = { nombre: "x", fisica: "realista" as const, ambiente: "ciclo" as const };
    const a = serie(new EstacionSimulada({ ...opciones, semilla: 42 }), 1800);
    const b = serie(new EstacionSimulada({ ...opciones, semilla: 42 }), 1800);
    const c = serie(new EstacionSimulada({ ...opciones, semilla: 43 }), 1800);
    expect(a).toHaveLength(360);
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
  });

  it("también con la simulación de siempre y con un escenario", () => {
    for (const escenario of [null, ...NOMBRES_ESCENARIO]) {
      const a = serie(new EstacionSimulada({ nombre: "x", semilla: 7, escenario }), 1500);
      const b = serie(new EstacionSimulada({ nombre: "x", semilla: 7, escenario }), 1500);
      expect(b, String(escenario)).toEqual(a);
    }
  });

  it("el generador reparte entre 0 y 1", () => {
    const azar = aleatorioConSemilla(1);
    const numeros = Array.from({ length: 2000 }, azar);
    expect(Math.min(...numeros)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...numeros)).toBeLessThan(1);
    const media = numeros.reduce((s, n) => s + n, 0) / numeros.length;
    expect(media).toBeGreaterThan(0.45);
    expect(media).toBeLessThan(0.55);
    expect(new Set(numeros).size).toBeGreaterThan(1990);
  });
});

describe("escenarios", () => {
  it.each(["juguete", "realista"] as const)(
    "deposito-que-se-vacia (física %s): se queda sin agua y los atomizadores acaban en sin_efecto",
    (fisica) => {
      const mensajes: string[] = [];
      const e = estacion({ escenario: "deposito-que-se-vacia", fisica, registro: (m) => mensajes.push(m) });
      expect(e.deposito_ml).toBe(20);
      let vacio_s = null as number | null;
      let sinEfecto_s = null as number | null;
      // Hasta el bloqueo largo: con ráfagas, lo que tarda en sumar tres veces el tiempo máximo.
      for (let s = 0; s < 2 * 3600 && sinEfecto_s === null; s++) {
        e.paso(1);
        if (vacio_s === null && e.sinAgua) vacio_s = s;
        if (e.actuadores.atomizador_a.motivo === "sin_efecto") sinEfecto_s = s;
      }
      expect(vacio_s).not.toBeNull();
      expect(sinEfecto_s).not.toBeNull();
      expect(sinEfecto_s!).toBeGreaterThan(vacio_s!);
      expect(e.deposito_ml).toBe(0);
      expect(mensajes).toEqual(["depósito vacío"]);
      expect(e.estado().fallos).toEqual([
        expect.objectContaining({ sensor: "atomizador_a", codigo: "sin_efecto" }),
        expect.objectContaining({ sensor: "atomizador_b", codigo: "sin_efecto" }),
      ]);
      expect(e.humedad_pct).toBeLessThan(e.consignas.humedad.objetivo_pct - e.consignas.humedad.banda_pct);
    },
  );

  it("deposito-que-se-vacia: --deposito-ml manda sobre los 20 ml", () => {
    expect(estacion({ escenario: "deposito-que-se-vacia", depositoMl: 500 }).deposito_ml).toBe(500);
  });

  it("wifi-inestable: no responde en los ratos del guion, con señal floja, y el control sigue", () => {
    const e = estacion({ escenario: "wifi-inestable" });
    let callada_s = 0;
    const cambios: number[] = [];
    let antes = false;
    let encendidos = 0;
    avanzar(e, 2 * WIFI_SIN_RESPUESTA.periodo_s, (s) => {
      if (e.sinRed) {
        callada_s++;
        encendidos += Number(e.actuadores.atomizador_a.encendido) + Number(e.actuadores.ventilador.encendido);
      }
      if (e.sinRed !== antes) cambios.push(s);
      antes = e.sinRed;
    });
    // Dos vueltas del guion: 15 + 45 + 90 s sin responder en cada una.
    expect(callada_s).toBe(2 * 150);
    expect(cambios).toEqual([120, 135, 300, 345, 480, 570, 720, 735, 900, 945, 1080, 1170]);
    // Sin red la caja sigue regulando.
    expect(encendidos).toBeGreaterThan(0);
    expect(e.uptime_s).toBe(1200);
    expect(e.estado().wifi_rssi_dbm).toBe(WIFI_RSSI_DEBIL_DBM);
    expect(e.estado().fallos).toEqual([]);
  });

  it("reinicios: vuelve a arrancar cada 10 minutos por el perro guardián", () => {
    const e = estacion({ escenario: "reinicios" });
    expect(e.estado().diagnostico?.motivo_reinicio).toBe("encendido");
    e.pausar(1800);
    avanzar(e, REINICIO_CADA_S - 1);
    expect(e.uptime_s).toBe(REINICIO_CADA_S - 1);
    expect(e.sinRed).toBe(false);
    expect(e.pausa().activa).toBe(true);

    e.paso(1);
    expect(e.uptime_s).toBe(0);
    expect(e.reloj_s).toBe(REINICIO_CADA_S);
    expect(e.motivoReinicio).toBe("perro_guardian");
    // Mientras arranca no responde; lo que vivía en RAM (la pausa) se ha perdido.
    expect(e.sinRed).toBe(true);
    expect(e.pausa().activa).toBe(false);
    avanzar(e, REINICIO_ARRANQUE_S);
    expect(e.sinRed).toBe(false);
    expect(e.estado()).toMatchObject({
      uptime_s: REINICIO_ARRANQUE_S,
      diagnostico: { motivo_reinicio: "perro_guardian" },
    });

    // El uptime nunca pasa de 10 minutos: se reinicia una y otra vez.
    let reinicios = 0;
    let maximo = 0;
    avanzar(e, 3600, () => {
      if (e.uptime_s === 0) reinicios++;
      maximo = Math.max(maximo, e.uptime_s);
    });
    expect(reinicios).toBe(6);
    expect(maximo).toBe(REINICIO_CADA_S - 1);
  });

  it("reinicios: también con pasos de varios segundos", () => {
    const e = estacion({ escenario: "reinicios" });
    let reinicios = 0;
    for (let i = 0; i < 100; i++) {
      const antes = e.uptime_s;
      e.paso(7);
      if (e.uptime_s < antes) reinicios++;
    }
    expect(reinicios).toBe(1);
  });

  it("sensor-intermitente: lecturas que fallan sueltas, sin llegar a un sensor caído", () => {
    const e = estacion({ escenario: "sensor-intermitente" });
    const normal = estacion();
    const edad = { sht45: 0, scd40: 0, sht45Normal: 0, scd40Normal: 0 };
    let viejas = 0;
    avanzar(e, 1800, () => {
      normal.paso(1);
      const { sensores, fallos, control } = e.estado();
      // Nunca un fallo, nunca un sensor caído, siempre una medida.
      expect(fallos).toEqual([]);
      expect(sensores.sht45.ok).toBe(true);
      expect(sensores.scd40.ok).toBe(true);
      expect(control.humedad_pct).not.toBeNull();
      expect(control.co2_ppm).not.toBeNull();
      edad.sht45 = Math.max(edad.sht45, sensores.sht45.edad_s ?? 0);
      edad.scd40 = Math.max(edad.scd40, sensores.scd40.edad_s ?? 0);
      if ((sensores.sht45.edad_s ?? 0) > 0) viejas++;
      const n = normal.estado().sensores;
      edad.sht45Normal = Math.max(edad.sht45Normal, n.sht45.edad_s ?? 0);
      edad.scd40Normal = Math.max(edad.scd40Normal, n.scd40.edad_s ?? 0);
      for (const a of Object.values(e.actuadores)) expect(a.motivo).not.toBe("fallo_sensor");
    });
    // Sin escenario la lectura del SHT45 es siempre la de ahora y la del SCD40, de hace menos de 5 s.
    expect(edad.sht45Normal).toBe(0);
    expect(edad.scd40Normal).toBe(4);
    // Con él fallan dos lecturas seguidas, nunca tres: la última válida envejece y ya está.
    expect(edad.sht45).toBe(2);
    expect(edad.scd40).toBe(14);
    expect(viejas).toBe(2 * 30);
  });

  it.each(["juguete", "realista"] as const)(
    "puerta-abierta (física %s): el clima se va al de fuera unos minutos y luego se recupera",
    (fisica) => {
      const mensajes: string[] = [];
      const e = estacion({ escenario: "puerta-abierta", fisica, registro: (m) => mensajes.push(m) });
      const [[abre_s, cierra_s]] = PUERTA_ABIERTA.tramos;
      const c = e.consignas;
      avanzar(e, abre_s - 1);
      expect(e.puertaAbierta).toBe(false);
      const antes = { humedad: e.humedad_pct, co2: e.co2_ppm, temperatura: e.temperatura_c };
      expect(antes.humedad).toBeGreaterThanOrEqual(c.humedad.objetivo_pct - c.humedad.banda_pct - 1);

      let abierta_s = 0;
      avanzar(e, cierra_s - abre_s, () => (abierta_s += Number(e.puertaAbierta)));
      expect(abierta_s).toBe(180);
      // Con la puerta abierta ni los atomizadores sostienen la humedad, y el CO₂ es el de la calle.
      expect(e.humedad_pct).toBeLessThan(c.humedad.objetivo_pct - c.humedad.banda_pct - 10);
      expect(e.co2_ppm).toBeLessThan(antes.co2 - 100);
      expect(e.co2_ppm).toBeLessThan(500);
      expect(e.temperatura_c).toBeLessThan(antes.temperatura);

      e.paso(1);
      expect(e.puertaAbierta).toBe(false);
      expect(mensajes).toEqual(["puerta abierta", "puerta cerrada"]);
      // Cerrada, vuelve a consigna antes de la siguiente apertura.
      avanzar(e, PUERTA_ABIERTA.periodo_s - cierra_s + abre_s - 1);
      expect(e.puertaAbierta).toBe(false);
      // Con la física realista y ráfagas ronda algo por debajo de la banda.
      const margen = fisica === "realista" ? 3 : 1;
      expect(e.humedad_pct).toBeGreaterThanOrEqual(c.humedad.objetivo_pct - c.humedad.banda_pct - margen);
      e.paso(1);
      expect(e.puertaAbierta).toBe(true);
    },
  );
});

describe("por HTTP", () => {
  let sim: SimuladorEnMarcha | null = null;
  afterEach(async () => {
    await sim?.parar();
    sim = null;
  });

  it("wifi-inestable: mientras no hay red la estación no contesta, y la API es la de siempre", async () => {
    sim = await arrancarSimulador({ nombre: "x", escenario: "wifi-inestable", reloj: false, semilla: 1 });
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { timeoutMs: 1000 });
    // Arranca con 120 s de historia: justo al empezar el primer rato sin red.
    expect(sim.estacion.sinRed).toBe(true);
    await expect(cliente.estado()).rejects.toThrow();
    for (let s = 0; s < 15; s++) sim.estacion.paso(1);
    expect(sim.estacion.sinRed).toBe(false);
    const estado = await cliente.estado();
    expect(estado.wifi_rssi_dbm).toBeLessThanOrEqual(-80);
    // Ni campos ni rutas nuevas: lo que sirve es el contrato de docs/api.md.
    const normal = new EstacionSimulada({ nombre: "x", semilla: 1 });
    normal.paso(1);
    const claves = (o: object) => Object.keys(o).sort();
    expect(claves(estado)).toEqual(claves(normal.estado()));
    expect(claves(estado.diagnostico!)).toEqual(claves(normal.estado().diagnostico!));
    expect(claves(sim.estacion.info())).toEqual(claves(normal.info()));
  });

  it("velocidad: N segundos simulados por cada segundo real", async () => {
    sim = await arrancarSimulador({ nombre: "x", velocidad: 600, semilla: 1 });
    const antes = sim.estacion.uptime_s;
    await new Promise((ok) => setTimeout(ok, 500));
    const avanzado = sim.estacion.uptime_s - antes;
    // Medio segundo real a 600: unos 300 s simulados (con margen para una máquina cargada).
    expect(avanzado).toBeGreaterThanOrEqual(120);
    expect(avanzado).toBeLessThanOrEqual(420);
    expect(Number.isInteger(sim.estacion.uptime_s)).toBe(true);
  });

  it("velocidad: no admite menos de 1 ni fracciones", async () => {
    await expect(arrancarSimulador({ nombre: "x", velocidad: 0 })).rejects.toThrow(/velocidad/);
    await expect(arrancarSimulador({ nombre: "x", velocidad: 2.5 })).rejects.toThrow(/velocidad/);
  });
});
