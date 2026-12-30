// Horas fuera de rango de un cultivo (src/lib/estres-cultivo.ts): sus cajas, sus fases, lo que falta,
// los episodios con lo que pasaba en la caja y su enlace, y lo que queda cuando la retención ha borrado
// los minutos. Con lecturas escritas a mano.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HorasFueraDeRango, TextoFueraDeRango } from "@/app/componentes/estres-cultivo";
import { compararCultivos } from "@/lib/comparar";
import { anotar, buscarCultivo, cerrarCultivo, crearCultivo, listarAnotaciones, moverCultivo, sacarDeLaCaja } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import type { FaseEspecie } from "@/lib/especies";
import { guardarEspecie } from "@/lib/especies-propias";
import { guardarEstacion } from "@/lib/estaciones";
import { MAXIMO_EPISODIOS, estresCultivo, tieneConQueComparar, type EstresCultivo } from "@/lib/estres-cultivo";
import { anotarEvento } from "@/lib/eventos";
import { leerEstado } from "@/lib/explorador";
import { agregarHoras } from "@/lib/historico";
import { informeCultivo } from "@/lib/informe-cultivo";
import { anotarSucesoWeb } from "@/lib/sucesos-web";
import { olvidarTiempoEnRango } from "@/lib/tiempo-en-rango-datos";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const H = 3_600;
/** Las 10:00 UTC, en punto. */
const T0 = Date.UTC(2026, 10, 3, 10, 0, 0) / 1000;

let db: DatabaseSync;
let caja1 = 0;
let caja2 = 0;

const crit = (min: number | null, max: number | null) => ({ min, max, aguante_min: null });
const fase = (f: Partial<FaseEspecie>): FaseEspecie => ({ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, ...f });
const especie = (nombre: string, fases: Partial<FaseEspecie>[]) =>
  guardarEspecie({ nombre, cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: fases.map(fase) }, null, db);
const TEMPLADA = { temperatura: { min: 18, max: 26 }, criticos: { temperatura: crit(10, 30) } };

/** Una lectura por minuto desde `desde_s`, durante `horas`. */
function lecturas(caja: number, desde_s: number, horas: number, temperatura: number, humedad = 70): void {
  const st = db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, fallos) VALUES (?, ?, ?, ?, 600, 0)");
  db.exec("BEGIN");
  for (let i = 0; i < horas * 60; i++) st.run(caja, desde_s + i * 60, temperatura, humedad);
  db.exec("COMMIT");
}

function medir(id: number, ahora_s: number): EstresCultivo {
  return estresCultivo(buscarCultivo(id, db)!, listarAnotaciones(id, db), ahora_s, ZONA, db);
}
const temperatura = (e: EstresCultivo) => e.total.find((v) => v.magnitud === "temperatura")!;
const alta = (nombre: string, caja = caja1, deEspecie = "Orquídea") => crearCultivo(caja, { nombre, especie: deEspecie, tipo: "planta", inicio: T0 }, db).id;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  const caja = (nombre: string, direccion: string) => guardarEstacion(new EstacionSimulada({ nombre }).info(), direccion, "manual", db).estacion.id;
  caja1 = caja("caja1", "10.0.0.1");
  caja2 = caja("caja2", "10.0.0.2");
});
afterEach(() => db.close());

describe("horas fuera de rango de un cultivo", () => {
  it("dos horas a 3 °C por encima del crítico dan 2 h y 6 °C·h, y el ideal va aparte", () => {
    especie("Orquídea", [TEMPLADA]);
    const id = alta("A");
    lecturas(caja1, T0, 1, 22);
    lecturas(caja1, T0 + H, 2, 33);
    lecturas(caja1, T0 + 3 * H, 1, 22);
    const e = medir(id, T0 + 4 * H);
    const t = temperatura(e);
    expect(t.critico).toMatchObject({ encima: { s: 2 * H, acumulado: expect.closeTo(6, 6) }, debajo: { s: 0 }, sin_datos_s: 0, dentro_s: 2 * H });
    expect(t.ideal).toMatchObject({ encima: { s: 2 * H, acumulado: expect.closeTo(14, 6) } });
    expect(e.aproximado).toBe(false);
    // El crítico y el ideal del mismo lado no salen dos veces en la lista.
    expect(e.episodios).toHaveLength(1);
    expect(e.episodios[0]).toMatchObject({ nivel: "critico", lado: "encima", desde_s: T0 + H, hasta_s: T0 + 3 * H, peor: 33, limite: 30, estacion_nombre: "caja1", fase: "Inicio" });
  });

  it("los huecos son «sin datos» y no suman como tiempo bueno", () => {
    especie("Orquídea", [TEMPLADA]);
    const id = alta("A");
    lecturas(caja1, T0, 1, 22);
    lecturas(caja1, T0 + 5 * H, 1, 22);
    const t = temperatura(medir(id, T0 + 8 * H));
    expect(t.critico).toMatchObject({ dentro_s: 2 * H, sin_datos_s: 6 * H, total_s: 8 * H });
    expect(t.ideal).toMatchObject({ dentro_s: 2 * H, sin_datos_s: 6 * H });
  });

  it("un cultivo trasladado suma lo de todas sus cajas, y solo mientras estuvo en cada una", () => {
    especie("Orquídea", [TEMPLADA]);
    const id = alta("A");
    lecturas(caja1, T0, 2, 32);
    // Después de irse, la caja 1 se dispara: no es suyo. Ni lo que medía la 2 antes de llegar.
    lecturas(caja1, T0 + 2 * H, 2, 45);
    lecturas(caja2, T0, 2, 45);
    lecturas(caja2, T0 + 2 * H, 2, 5);
    moverCultivo(id, caja2, T0 + 2 * H, db, T0 + 4 * H);
    const e = medir(id, T0 + 4 * H);
    expect(temperatura(e).critico).toMatchObject({
      encima: { s: 2 * H, acumulado: expect.closeTo(4, 6) },
      debajo: { s: 2 * H, acumulado: expect.closeTo(10, 6) },
      sin_datos_s: 0,
      total_s: 4 * H,
    });
    expect(e.episodios.map((x) => x.estacion_nombre).sort()).toEqual(["caja1", "caja2"]);
  });

  it("cada fase, con sus límites; la que pasa fuera de la caja no se mide y la que no casa se dice", () => {
    especie("Orquídea", [{ nombre: "Crecimiento", ...TEMPLADA }, { nombre: "Reposo", temperatura: { min: 5, max: 12 }, criticos: { temperatura: crit(0, 15) } }]);
    const id = alta("A");
    lecturas(caja1, T0, 10, 20);
    anotar(id, { tipo: "fase", texto: "Crecimiento", ts: T0 }, db);
    anotar(id, { tipo: "fase", texto: "Reposo", ts: T0 + 2 * H }, db);
    anotar(id, { tipo: "fase", texto: "Otra cosa", ts: T0 + 4 * H }, db);
    sacarDeLaCaja(id, T0 + 5 * H, db);
    const e = medir(id, T0 + 8 * H);
    const de = (nombre: string) => e.fases.find((f) => f.fase.nombre === nombre)!;
    expect(de("Crecimiento").variables[0].critico).toMatchObject({ encima: { s: 0 }, dentro_s: 2 * H });
    expect(de("Reposo").variables[0].critico).toMatchObject({ encima: { s: 2 * H, acumulado: expect.closeTo(10, 6) } });
    expect(de("Otra cosa").variables).toEqual([]);
    expect(e.sin_limites_s).toBe(H);
    expect(e.fuera_de_caja_s).toBe(3 * H);
    expect(temperatura(e).critico!.total_s).toBe(4 * H);
  });

  it("si la especie solo dice el ideal, los episodios son contra él; un crítico de un solo lado lo dice", () => {
    especie("Orquídea", [{ temperatura: { min: 18, max: 26 }, criticos: { temperatura: crit(null, 30) } }]);
    const id = alta("A");
    lecturas(caja1, T0, 1, 15);
    lecturas(caja1, T0 + H, 1, 31);
    const e = medir(id, T0 + 2 * H);
    expect(e.episodios.map((x) => [x.nivel, x.lado])).toEqual([["critico", "encima"], ["ideal", "debajo"]]);
    expect(temperatura(e).lados_criticos).toEqual({ debajo: false, encima: true });
    const html = renderToStaticMarkup(createElement(HorasFueraDeRango, { estres: e, nombre: "A", zona: ZONA, episodios: 5 }));
    expect(html).toMatch(/data-nivel="critico"><th[^>]*>.*?<\/th><td data-lado="debajo">sin límite<\/td>/);
  });

  it("sin especie con límites no hay nada con que comparar", () => {
    especie("Muda", [{}]);
    const muda = buscarCultivo(alta("M", caja1, "Muda"), db)!;
    const otra = buscarCultivo(alta("X", caja2, "No existe"), db)!;
    const catalogo = undefined;
    expect(estresCultivo(muda, [], T0 + H, ZONA, db, catalogo).motivo).toBe("sin-limites");
    expect(estresCultivo(otra, [], T0 + H, ZONA, db, catalogo).motivo).toBe("sin-especie");
    expect(tieneConQueComparar(otra, [])).toBe(false);
  });
});

describe("qué pasaba en la caja", () => {
  const episodio = (id: number, horas: number) => medir(id, T0 + horas * H).episodios[0];

  beforeEach(() => especie("Orquídea", [TEMPLADA]));

  it("sensor caído, sin agua, actuador sin efecto y pausa: lo de ese rato y lo de una hora antes, no lo demás", () => {
    const id = alta("A");
    lecturas(caja1, T0, 6, 22);
    lecturas(caja1, T0 + 6 * H, 2, 35);
    lecturas(caja1, T0 + 8 * H, 4, 22);
    const fallo = (inicio: boolean, sensor: string, codigo: string, ts: number) =>
      anotarEvento(caja1, { tipo: inicio ? "fallo_sensor_inicio" : "fallo_sensor_fin", gravedad: "aviso", mensaje: `${sensor} ${codigo}`, datos: { sensor, codigo } }, ts, db);
    fallo(true, "scd4x", "no_responde", T0 + H);
    fallo(false, "scd4x", "no_responde", T0 + 2 * H);
    fallo(true, "sht45", "no_responde", T0 + 5.5 * H);
    fallo(false, "sht45", "no_responde", T0 + 6.5 * H);
    fallo(true, "deposito", "sin_agua", T0 + 7 * H);
    fallo(true, "ventilador", "sin_efecto", T0 + 7.2 * H);
    anotarEvento(caja1, { tipo: "pausa", gravedad: "info", mensaje: "Pausa" }, T0 + 6.1 * H, db);
    anotarEvento(caja1, { tipo: "pausa_fin", gravedad: "info", mensaje: "Fin" }, T0 + 6.3 * H, db);
    anotarEvento(caja1, { tipo: "reinicio", gravedad: "aviso", mensaje: "Tarde" }, T0 + 9 * H, db);
    expect(episodio(id, 12).causas.map((c) => c.clase)).toEqual(["sensor", "pausa", "agua", "actuador"]);
  });

  it("un corte: la desconexión, la web parada y el hueco de datos pegado al episodio", () => {
    const id = alta("A");
    lecturas(caja1, T0, 1, 22);
    lecturas(caja1, T0 + 3 * H, 1, 35);
    lecturas(caja1, T0 + 4 * H, 1, 22);
    anotarEvento(caja1, { tipo: "desconexion", gravedad: "aviso", mensaje: "Ha dejado de responder" }, T0 + H, db);
    anotarEvento(caja1, { tipo: "reconexion", gravedad: "info", mensaje: "Vuelve" }, T0 + 3 * H, db);
    anotarSucesoWeb({ tipo: "parada", gravedad: "aviso", mensaje: "setops ha estado parado", datos: { desde: T0 + 1.5 * H, hasta: T0 + 2.5 * H } }, T0 + 2.5 * H, db);
    const e = episodio(id, 5);
    expect(e.causas.map((c) => c.clase)).toEqual(["corte", "hueco", "web"]);
    expect(e.causas.find((c) => c.clase === "hueco")!.texto).toContain("sin lecturas justo antes");
  });

  it("enlaza a la gráfica de esa medida en ese rato, y sin nada anotado lo dice", () => {
    const id = alta("A");
    lecturas(caja1, T0, 6, 22);
    lecturas(caja1, T0 + 6 * H, 2, 35);
    lecturas(caja1, T0 + 8 * H, 4, 22);
    const e = medir(id, T0 + 12 * H);
    const pedido = leerEstado(Object.fromEntries(new URL(e.episodios[0].href, "http://x").searchParams));
    expect(pedido).toMatchObject({ cultivo: id, magnitudes: ["temperatura"], desde: "2026-11-03", zoom: { desde_s: T0 + 5 * H, hasta_s: T0 + 9 * H } });
    const html = renderToStaticMarkup(createElement(HorasFueraDeRango, { estres: e, nombre: "A", zona: ZONA, episodios: 3 }));
    expect(html).toContain("data-sin-causas");
    expect(html).toContain("data-grafica-episodio");
    expect(html).toContain("10 °C·h");
  });

  it("los peores primero y con tope; los breves se cuentan sin listarlos", () => {
    const id = alta("A");
    for (let i = 0; i < MAXIMO_EPISODIOS + 5; i++) {
      lecturas(caja1, T0 + i * H, 0.5, i === 20 ? 40 : 31);
      lecturas(caja1, T0 + (i + 0.5) * H, 0.5, 22);
    }
    lecturas(caja1, T0 + 50 * H, 0.05, 31);
    lecturas(caja1, T0 + 50.05 * H, 0.95, 22);
    const e = medir(id, T0 + 51 * H);
    expect(e.total_episodios).toBe(MAXIMO_EPISODIOS + 5);
    expect(e.episodios).toHaveLength(MAXIMO_EPISODIOS);
    expect(e.episodios[0].peor).toBe(40);
    expect(e.breves).toBe(1);
  });
});

describe("con los minutos ya borrados", () => {
  it("usa los resúmenes por hora, lo dice, y no cuenta dos veces", () => {
    especie("Orquídea", [TEMPLADA]);
    const id = alta("A");
    lecturas(caja1, T0, 1, 22);
    lecturas(caja1, T0 + H, 2, 33);
    lecturas(caja1, T0 + 3 * H, 1, 22);
    lecturas(caja1, T0 + 5 * H, 1, 22);
    const ahora = T0 + 6 * H;
    agregarHoras(caja1, T0, ahora, ahora, db);
    const antes = medir(id, ahora);
    db.prepare("DELETE FROM lecturas WHERE ts < ?").run(T0 + 5 * H);
    olvidarTiempoEnRango(db);
    const e = medir(id, ahora);
    expect(antes.aproximado).toBe(false);
    expect(e.aproximado).toBe(true);
    expect(temperatura(e).critico).toMatchObject({ encima: { s: 2 * H, acumulado: expect.closeTo(6, 6) }, dentro_s: 3 * H, sin_datos_s: H, total_s: 6 * H });
    expect(e.episodios[0]).toMatchObject({ desde_s: T0 + H, hasta_s: T0 + 3 * H, aproximado: true });
    const html = renderToStaticMarkup(createElement(HorasFueraDeRango, { estres: e, nombre: "A", zona: ZONA, episodios: 3 }));
    expect(html).toContain("es aproximada");
  });
});

describe("en el informe y en la comparación", () => {
  it("el informe lo lleva si la especie dice límites, y la comparación, el de cada cultivo", () => {
    especie("Orquídea", [TEMPLADA]);
    const [a, b] = [alta("A"), alta("B", caja2, "Sin ficha")];
    lecturas(caja1, T0, 2, 33);
    cerrarCultivo(a, T0 + 2 * H, db);
    expect(temperatura(informeCultivo(a, T0 + 3 * H, ZONA, db)!.estres!).critico!.encima.s).toBe(2 * H);
    expect(informeCultivo(b, T0 + 3 * H, ZONA, db)!.estres).toBeNull();
    const c = compararCultivos([a, b], T0 + 3 * H, ZONA, db);
    if (c.tipo !== "valida") throw new Error(c.mensaje);
    const celda = (i: number) => renderToStaticMarkup(createElement(TextoFueraDeRango, { estres: c.cultivos[i].estres, magnitud: "temperatura", nivel: "critico" }));
    expect(celda(0)).toContain("2 h por encima (6 °C·h)");
    expect(celda(1)).toBe("sin límites");
  });
});
