// Las repetidas de la actividad, juntas (src/lib/grupos-actividad.ts), y lo que el mensaje de
// una alerta añade a su título (src/lib/titulo-alerta.ts).

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiasActividad, ListaActividad } from "@/app/componentes/lista-actividad";
import { agruparPorDia, listarActividad, type EntradaActividad } from "@/lib/centro-actividad";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotarEvento } from "@/lib/eventos";
import { agruparRepetidas, textoCorte, tituloGrupo } from "@/lib/grupos-actividad";
import { gruposLoUltimo, loUltimo, marcarVista } from "@/lib/lo-ultimo-visto";
import { detalleAlerta } from "@/lib/titulo-alerta";

const ZONA = "Europe/Madrid";
/** 2026-12-06 12:00 en Madrid. */
const AHORA = Date.UTC(2026, 11, 6, 11, 0, 0) / 1000;
const TITULO = "calentador en tiempo máximo una y otra vez";
const MENSAJE = "Calentador ha llegado a su tiempo máximo encendido 3 veces en 1 h: no consigue llegar a la consigna";

let db: DatabaseSync;
let caja1: number;
let caja2: number;

const estacion = (nombre: string, mac: string) =>
  Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')").run(mac, nombre, `${nombre}.local`).lastInsertRowid);

/** Sin `resuelta` no sale su resolución; se guarda como resuelta porque activa solo puede haber una por causa. */
function alerta(caja: number, minutos: number, resuelta: number | null = null, regla = "tiempo_maximo", clave = "calentador", titulo = TITULO, mensaje = MENSAJE): number {
  const ts = AHORA - minutos * 60;
  return Number(
    db
      .prepare(
        `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
         VALUES (?, ?, ?, 'resuelta', 'aviso', ?, ?, ?, ?, ?)`,
      )
      .run(caja, regla, clave, titulo, mensaje, ts, ts, resuelta === null ? null : AHORA - resuelta * 60)
      .lastInsertRowid,
  );
}

const maximo = (caja: number, minutos: number, actuador = "calentador") =>
  anotarEvento(caja, { tipo: "tiempo_maximo", gravedad: "aviso", mensaje: `${actuador}: llega a su tiempo máximo`, datos: { actuador } }, AHORA - minutos * 60, db);

const entradas = (filtro = {}) => listarActividad(filtro, { limite: 1000 }, db).entradas;
const tamanos = (es: EntradaActividad[]) => agruparRepetidas(es).map((g) => g.entradas.length);

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  caja1 = estacion("caja1", "AA:AA:AA:AA:AA:01");
  caja2 = estacion("caja2", "AA:AA:AA:AA:AA:02");
});

afterEach(() => db.close());

describe("agruparRepetidas", () => {
  it("tres alertas seguidas de la misma causa y caja: una fila, con su cuenta y la hora de la última", () => {
    for (const m of [23, 90, 150]) alerta(caja1, m, m - 5);
    const [g, ...resto] = agruparRepetidas(entradas({ importante: true }));
    expect(resto).toEqual([]);
    expect(g).toMatchObject({ veces: 3, ultima: AHORA - 23 * 60, resuelto: false, sigue: false, viene: false });
    expect(tituloGrupo(g)).toBe("Calentador en tiempo máximo");
    // Una suelta conserva su título entero.
    expect(tituloGrupo(agruparRepetidas(g.entradas.slice(0, 1))[0])).toBe("Calentador en tiempo máximo una y otra vez");
  });

  it("la alerta, los eventos que la provocan y su resolución, en el mismo grupo y sin sumarse", () => {
    for (const m of [60, 50, 40]) maximo(caja1, m);
    alerta(caja1, 39, 10);
    const todas = entradas();
    expect(todas).toHaveLength(5);
    const [g, ...resto] = agruparRepetidas(todas);
    expect(resto).toEqual([]);
    // Tres veces al máximo; la hora, la de la alerta y no la de cuando se resolvió.
    expect(g).toMatchObject({ veces: 3, ultima: AHORA - 39 * 60, resuelto: true, gravedad: "aviso", importante: true });
    expect(g.principal.tipo).toBe("alerta");
  });

  it("una alerta con su resolución es una vez", () => {
    alerta(caja1, 30, 10);
    expect(agruparRepetidas(entradas())).toMatchObject([{ veces: 1, resuelto: true, entradas: [{ tipo: "alerta_resuelta" }, { tipo: "alerta" }] }]);
  });

  it("otra causa corta el grupo, también la misma regla con otro actuador", () => {
    alerta(caja1, 50);
    alerta(caja1, 40, null, "tiempo_maximo", "atomizador_a", "atomizador A en tiempo máximo una y otra vez");
    alerta(caja1, 30);
    alerta(caja1, 20, null, "humedad", "", "humedad fuera de consigna", "Humedad 72,0 %, por debajo de 85,0 %");
    expect(tamanos(entradas())).toEqual([1, 1, 1, 1]);
  });

  it("otra caja corta el grupo", () => {
    alerta(caja1, 50);
    alerta(caja1, 40);
    alerta(caja2, 30);
    alerta(caja1, 20);
    expect(tamanos(entradas())).toEqual([1, 1, 2]);
  });

  it("lo que no tiene causa no se junta aunque se repita", () => {
    for (const m of [3, 2, 1]) anotarEvento(caja1, { tipo: "ajustes", gravedad: "info", mensaje: "Ajustes cambiados", datos: null }, AHORA - m * 60, db);
    expect(tamanos(entradas())).toEqual([1, 1, 1]);
  });

  it("cada fallo con la alerta que lo vigila: sensor, corte de red, reinicios y bomba bloqueada", () => {
    const evento = (tipo: "fallo_sensor_inicio" | "fallo_sensor_fin" | "desconexion" | "reconexion" | "reinicio", min: number, datos: Record<string, unknown> | null = null) =>
      anotarEvento(caja1, { tipo, gravedad: "aviso", mensaje: tipo, datos }, AHORA - min * 60, db);
    evento("fallo_sensor_inicio", 100, { sensor: "scd40", codigo: "sin_respuesta" });
    alerta(caja1, 95, 89, "fallo_sensor", "scd40", "fallo del sensor SCD40", "SCD40: no responde");
    evento("fallo_sensor_fin", 90, { sensor: "scd40", codigo: "sin_respuesta" });
    evento("desconexion", 80);
    alerta(caja1, 75, 69, "desconectada", "", "sin conexión", "La estación no responde");
    evento("reconexion", 70);
    evento("reinicio", 60);
    alerta(caja1, 59, null, "reinicios_repetidos", "", "se reinicia una y otra vez", "La estación ha arrancado 6 veces en 24 h: revisa la fuente");
    evento("fallo_sensor_inicio", 50, { sensor: "rellenado", codigo: "sin_efecto" });
    alerta(caja1, 49, null, "bomba_bloqueada", "", "bomba de rellenado bloqueada", "x");
    expect(agruparRepetidas(entradas()).map((g) => [g.entradas.length, g.veces, g.resuelto])).toEqual([
      [2, 1, false],
      [2, 1, false],
      [4, 1, true],
      [4, 1, true],
    ]);
  });

  it("partido entre páginas: cada parte cuenta lo suyo y lo dice", () => {
    for (let i = 0; i < 5; i++) alerta(caja1, 10 + i);
    alerta(caja2, 30);
    const p1 = listarActividad({}, { limite: 2 }, db);
    const p2 = listarActividad({}, { limite: 2, cursor: p1.siguiente }, db);
    const p3 = listarActividad({}, { limite: 2, cursor: p2.siguiente }, db);
    const grupos = [p1, p2, p3].map((p) => agruparRepetidas(p.entradas, p.fuera));
    expect(grupos.map((gs) => gs.map((g) => [g.veces, g.viene, g.sigue]))).toEqual([
      [[2, false, true]],
      [[2, true, true]],
      [[1, true, false], [1, false, false]],
    ]);
    expect(textoCorte(grupos[0][0])).toBe("Sigue en la página siguiente");
    expect(textoCorte(grupos[1][0])).toBe("Viene de la página anterior y sigue en la siguiente");
    expect(textoCorte(grupos[2][0])).toBe("Viene de la página anterior");
    // El corte de página entre dos cosas distintas no es un grupo partido.
    const justa = listarActividad({}, { limite: 5 }, db);
    expect(textoCorte(agruparRepetidas(justa.entradas, justa.fuera)[0])).toBeNull();
    const html = renderToStaticMarkup(createElement(DiasActividad, { dias: agruparPorDia(p1.entradas, AHORA, ZONA), zona: ZONA, fuera: p1.fuera }));
    expect(html).toContain("2 veces aquí");
    expect(html).toContain("Sigue en la página siguiente");
  });
});

describe("la fila de un grupo", () => {
  it("se despliega sin JavaScript (<details>) y enseña cada entrada con su hora; el título, una sola vez", () => {
    for (const m of [23, 90, 150]) alerta(caja1, m);
    const es = entradas();
    const dias = renderToStaticMarkup(createElement(DiasActividad, { dias: agruparPorDia(es, AHORA, ZONA), zona: ZONA }));
    expect(dias.match(/data-actividad="/g)).toHaveLength(1);
    const detalle = /<details[\s\S]*<\/details>/.exec(dias)?.[0] ?? "";
    expect(detalle).toContain("Ver las 3 entradas");
    for (const hora of ["11:37", "10:30", "09:30"]) expect(detalle).toContain(`>${hora}</time>`);
    expect(dias.match(/>Calentador en tiempo máximo</g)).toHaveLength(1);
    expect(dias).not.toContain("ha llegado a su tiempo máximo");

    const ultimo = renderToStaticMarkup(createElement(ListaActividad, { grupos: agruparRepetidas(es), zona: ZONA, ahora: AHORA }));
    expect(ultimo.replace(/<[^>]+>/g, "")).toContain("caja1 · 3 veces, la última hace 23 min");
  });
});

describe("«Lo último» agrupado", () => {
  it("cinco filas, contando un grupo como una; las alertas activas no salen", () => {
    for (let i = 0; i < 8; i++) alerta(caja1, 10 + i, 1);
    for (let i = 0; i < 6; i++) alerta(i % 2 ? caja1 : caja2, 100 + i, 90);
    const activa = alerta(caja2, 5);
    const grupos = gruposLoUltimo([activa], 5, db);
    expect(grupos.map((g) => g.entradas.length)).toEqual([8, 1, 1, 1, 1]);
  });

  it("marcar un grupo marca todas sus entradas, y solo esas", () => {
    for (const m of [10, 20, 30]) alerta(caja1, m, 1);
    alerta(caja2, 40, 1);
    marcarVista(gruposLoUltimo([], 5, db)[0].entradas, db);
    expect(loUltimo(5, db).map((e) => e.estacion?.nombre)).toEqual(["caja2"]);
    // Lo que llega después sigue saliendo.
    alerta(caja1, 0);
    expect(gruposLoUltimo([], 5, db).map((g) => g.entradas.length)).toEqual([1, 1]);
  });

  it("un grupo más largo de lo que se lee dice que hay más", () => {
    for (let i = 0; i < 130; i++) alerta(caja1, 10 + i, 1);
    const [g] = gruposLoUltimo([], 5, db);
    expect(g).toMatchObject({ veces: 100, sigue: true });
    expect(renderToStaticMarkup(createElement(ListaActividad, { grupos: [g], zona: ZONA, ahora: AHORA }))).toContain("Hay más, anteriores, en la actividad");
  });
});

describe("detalleAlerta", () => {
  // Con los textos que escribe el motor (src/lib/alertas.ts).
  it.each([
    [TITULO, MENSAJE, "3 veces en 1 h: no consigue llegar a la consigna"],
    ["sin conexión", "La estación no responde: sin respuesta", "Sin respuesta"],
    ["sin conexión", "La estación no responde", null],
    ["humedad fuera de consigna", "Humedad 72,0 %, por debajo de 85,0 % (consigna 90,0 ± 5,0 %)", "72,0 %, por debajo de 85,0 % (consigna 90,0 ± 5,0 %)"],
    ["humedad por encima del máximo", "Humedad 95,0 %, por encima del máximo de 92,0 %", "95,0 %, con el máximo en 92,0 %"],
    ["CO₂ por encima del máximo", "CO₂ 1500 ppm, por encima del máximo de 1000 ppm", "1500 ppm, con el máximo en 1000 ppm"],
    ["reinicio por perro guardián", "La estación se ha reiniciado por perro guardián (el firmware se colgó)", "El firmware se colgó"],
    ["se reinicia una y otra vez", "La estación ha arrancado 6 veces en 24 h: revisa la fuente", "6 veces en 24 h: revisa la fuente"],
    ["señal WiFi débil", "La señal WiFi es de -82 dBm, por debajo de -80 dBm: la estación puede perder la conexión", "-82 dBm, por debajo de -80 dBm: la estación puede perder la conexión"],
    ["riego bloqueado", "El riego está bloqueado y no volverá a regar hasta que quites el bloqueo", "No volverá a regar hasta que quites el bloqueo"],
    ["riego en su tope diario", "La bomba de riego ha llegado a su tope de hoy (20 min de 20 min) y no riega hasta mañana. Mira si…", "Hoy, 20 min de 20 min: no riega hasta mañana. Mira si…"],
    ["la estación no tiene hora: luz apagada", "La placa no tiene hora de pared: luz apagada. La web se la pone tras cada sondeo", "La web se la pone tras cada sondeo"],
    ["pH del agua fuera de su franja", "pH del agua: 7,2, por encima de la franja de «Lechuga» (5,5 a 6,5)", "7,2, por encima de la franja de «Lechuga» (5,5 a 6,5)"],
    ["fallo del sensor SCD40", "SCD40: El SCD40 no responde en 0x62 (sin_respuesta)", "El SCD40 no responde en 0x62 (sin_respuesta)"],
    ["depósito vacío", "Depósito vacío: rellénalo", "Rellénalo"],
    ["depósito vacío", "Depósito vacío", null],
    ["luz", "Luzbel", "Luzbel"],
    ["lo que sea", "", null],
  ])("%s · %s", (titulo, mensaje, esperado) => {
    expect(detalleAlerta(titulo, mensaje)).toBe(esperado);
  });
});
