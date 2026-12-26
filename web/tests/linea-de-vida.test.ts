// Línea de vida de un cultivo (src/lib/linea-de-vida.ts y su dibujo): fases, cajas, hitos,
// clima por día y tareas sobre un mismo eje, con sus enlaces y su tabla cronológica.

import { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LineaDeVidaCultivo } from "@/app/componentes/linea-de-vida";
import { anotar, cerrarCultivo, crearCultivo, cultivoConTotales, editarCultivo, hacerMandar, moverCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { leerEstado } from "@/lib/explorador";
import { cambiarFase } from "@/lib/flujo";
import { lineaDeVida, nivelClima, nivelesZoom, pasoEje, posicion, textoClima, tramosEnRenglones } from "@/lib/linea-de-vida";
import { programar } from "@/lib/programaciones";
import { crearCultivoConReceta, guardarReceta } from "@/lib/recetas";
import { completarTarea, crearTarea } from "@/lib/tareas";
import { fotosDeCultivo, guardarFotos, validarFotos } from "@/lib/fotos";

// 2026-12-03 12:00 UTC, en punto.
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;
const DIA = 86_400;
const ZONA = "UTC";

let db: DatabaseSync;
const caja1 = 1;
const caja2 = 2;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
});
afterEach(() => db.close());

/** Una lectura por minuto en `[desde, hasta)` con esa humedad (la consigna es 90 ± 5). */
function sembrar(estacion: number, desde: number, hasta: number, humedad: number) {
  const insertar = db.prepare(
    "INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, hr_objetivo_pct, hr_banda_pct) VALUES (?, ?, ?, 20, 700, 90, 5)",
  );
  db.exec("BEGIN");
  for (let t = desde; t < hasta; t += 60) insertar.run(estacion, t, humedad);
  db.exec("COMMIT");
}

const vida = (id: number, ahora = AHORA) => lineaDeVida(cultivoConTotales(id, db)!, ahora, ZONA, db);
const pintar = (id: number, compacta = false, ahora = AHORA) =>
  renderToStaticMarkup(LineaDeVidaCultivo({ linea: vida(id, ahora), zona: ZONA, compacta }));
/** Como si el planificador hubiera aplicado ya las programaciones cuya hora ha llegado. */
const aplicarLasQueTocan = (ahora: number) =>
  db.prepare("UPDATE programaciones SET estado = 'aplicada' WHERE estado = 'pendiente' AND cuando <= ?").run(ahora);

describe("sin receta: las fases salen del diario", () => {
  let id: number;
  let cosecha: number;
  beforeEach(() => {
    id = crearCultivo(caja1, { nombre: "Gírgola", inicio: AHORA - 10 * DIA }, db).id;
    anotar(id, { tipo: "fase", texto: "Fructificación.", ts: AHORA - 4 * DIA }, db);
    anotar(id, { tipo: "nota", texto: "Primordios", ts: AHORA - 3 * DIA }, db);
    cosecha = anotar(id, { tipo: "cosecha", peso_g: 300, ts: AHORA - 2 * DIA }, db).id;
    anotar(id, { tipo: "cosecha", peso_g: 120, ts: AHORA - 2 * DIA + 3600 }, db);
    anotar(id, { tipo: "incidencia", texto: "Moho verde", ts: AHORA - DIA }, db);
  });

  it("el eje va por días enteros del inicio a hoy, y cada día sabe qué le toca", () => {
    const l = vida(id);
    expect(l.enCurso).toBe(true);
    expect(l.dias).toHaveLength(11);
    expect(l.dias[0]).toMatchObject({ fecha: "2026-11-23", dia: 1, futuro: false, hoy: false });
    expect(l.dias.at(-1)).toMatchObject({ fecha: "2026-12-03", dia: 11, hoy: true });
    expect(l.desde_s).toBe(Date.UTC(2026, 10, 23) / 1000);
    expect(l.hasta_s).toBe(Date.UTC(2026, 11, 4) / 1000);
    expect(l.hoy_s).toBe(AHORA);
    expect(posicion(l, l.desde_s)).toBe(0);
    expect(posicion(l, l.hasta_s)).toBe(100);
    // El día del cambio toca las dos fases.
    expect(l.dias[6].fases.map((f) => f.nombre)).toEqual(["Inicio", "Fructificación"]);
    expect(l.dias[8].hitos.map((h) => h.tipo)).toEqual(["cosecha", "cosecha"]);
  });

  it("un tramo «Inicio» y luego los cambios de fase anotados; la última es la actual", () => {
    expect(vida(id).fases).toMatchObject([
      { nombre: "Inicio", estado: "pasada", origen: "inicio", dias: 6, texto: "Inicio · 6 días" },
      { nombre: "Fructificación", estado: "actual", origen: "diario", dia: 5, previstos: null, texto: "Fructificación · día 5" },
    ]);
  });

  it("los hitos son las cosechas, incidencias y notas, cada uno con su enlace al diario", () => {
    const l = vida(id);
    expect(l.hitos.map((h) => h.tipo)).toEqual(["nota", "cosecha", "cosecha", "incidencia"]);
    const h = l.hitos.find((x) => x.id === cosecha)!;
    expect(h.etiqueta).toBe("Cosecha, oleada 1: 300 g");
    expect(h.href).toBe(`/cultivos/${id}/diario?anotacion=${cosecha}#anotacion-${cosecha}`);
    expect(l.hitos.at(-1)!.etiqueta).toBe("Incidencia: Moho verde");
    expect(l.hrefFases).toBe(`/cultivos/${id}/fases#programadas`);
  });

  it("cada día y cada caja llevan al explorador de gráficas con el cultivo y esas fechas", () => {
    const l = vida(id);
    const estado = leerEstado(Object.fromEntries(new URL(l.dias[2].href!, "http://x").searchParams));
    expect(estado).toMatchObject({ cultivo: id, rango: "libre", desde: "2026-11-25", hasta: "2026-11-25" });
    const caja = leerEstado(Object.fromEntries(new URL(l.cajas[0].href, "http://x").searchParams));
    expect(caja).toMatchObject({ cultivo: id, rango: "libre", desde: "2026-11-23", hasta: "2026-12-03" });
    expect(l.cajas).toMatchObject([{ nombre: "caja1", abierta: true, manda: true }]);
  });

  it("el dibujo tiene sus bandas, los enlaces y la tabla con un renglón por día", () => {
    const html = pintar(id);
    const bandas = [...html.matchAll(/data-banda="([^"]+)"/g)].map((m) => m[1]);
    expect(bandas).toEqual(["eje", "fases", "cajas", "cosecha", "incidencia", "nota", "clima-humedad", "clima-temperatura", "clima-co2"]);
    expect(html).toContain(`href="/cultivos/${id}/diario?anotacion=${cosecha}#anotacion-${cosecha}"`);
    expect(html).toContain(`href="/cultivos/${id}/fases#programadas"`);
    expect(html).toMatch(/href="\/graficas\?c=\d+&amp;m=[^"]*&amp;r=libre&amp;desde=2026-11-25&amp;hasta=2026-11-25"/);
    // Dos cosechas el mismo día: una sola marca, que las cuenta y las nombra.
    expect(html).toMatch(/data-tipo="cosecha"[^>]*aria-label="[^"]*300 g; Cosecha, oleada 1: 120 g\. Abre la primera de 2 en el diario"/);
    expect(html).toContain("11 días · 2 fases · 1 caja · 2 cosechas (420 g) · 1 incidencia");
    const tabla = /<details[^>]*data-tabla-vida[\s\S]*<\/details>/.exec(html)![0];
    expect([...tabla.matchAll(/<tr data-dia="/g)]).toHaveLength(11);
    expect(tabla).toContain("Inicio → Fructificación");
    expect(tabla).toContain("Incidencia: Moho verde");
    // Sin lecturas guardadas, el clima lo dice con palabras.
    expect(tabla).toContain("sin lecturas");
  });

  it("las celdas del clima no reciben el foco ni se anuncian: lo mismo está en la tabla", () => {
    const html = pintar(id);
    const pista = /data-banda="clima-humedad"[\s\S]*?<div [^>]*data-pista="true"([^>]*)>([\s\S]*?)<\/div><\/div>/.exec(html)!;
    expect(pista[1]).toContain('aria-hidden="true"');
    const celdas = [...pista[2].matchAll(/<a [^>]*data-nivel="[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(celdas).toHaveLength(11);
    for (const c of celdas) expect(c).toContain('tabindex="-1"');
    // Las marcas del diario sí: son pocas y cada una dice qué es.
    expect(html).toMatch(/<a [^>]*data-tipo="incidencia"[^>]*aria-label="[^"]*Incidencia: Moho verde"/);
  });

  it("la compacta no lleva enlaces, botones ni tabla", () => {
    const html = pintar(id, true);
    expect(html).toContain('data-compacta="true"');
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<table");
    expect(html).toContain('data-banda="fases"');
    expect(html).toMatch(/role="img" aria-label="Línea de vida de Gírgola/);
  });
});

describe("con traslado", () => {
  it("una caja por estancia, y el clima de cada día sale de la caja en la que estaba", () => {
    const inicio = Date.UTC(2026, 10, 29) / 1000;
    const traslado = Date.UTC(2026, 11, 1, 12) / 1000;
    const id = crearCultivo(caja1, { nombre: "Viajero", inicio }, db).id;
    sembrar(caja1, inicio, AHORA, 90); // en consigna
    sembrar(caja2, inicio, AHORA, 70); // fuera
    moverCultivo(id, caja2, traslado, db, AHORA);
    const l = vida(id);
    expect(l.cajas).toMatchObject([
      { nombre: "caja1", estancia: 0, desde_s: inicio, hasta_s: traslado, abierta: false, manda: true },
      { nombre: "caja2", estancia: 1, desde_s: traslado, hasta_s: AHORA, abierta: true, manda: true },
    ]);
    expect(l.cajas[0].href).toContain("desde=2026-11-29&hasta=2026-12-01");
    expect(l.cajas[1].href).toContain("desde=2026-12-01&hasta=2026-12-03");
    const humedad = l.dias.map((d) => (d.clima ? Math.round(d.clima.en_consigna.humedad!) : null));
    // 29 y 30 en caja1; el 1, medio día en cada una; 2 y 3 en caja2.
    expect(humedad).toEqual([100, 100, 50, 0, 0]);
    expect(l.dias[2].cajas.map((c) => c.nombre)).toEqual(["caja1", "caja2"]);
    expect(l.conClima).toBe(true);
    // La nota del traslado es una marca más.
    expect(l.hitos.map((h) => h.etiqueta)).toEqual(["Nota: Trasladado de «caja1» a «caja2»."]);

    const html = pintar(id);
    expect(html).toMatch(/<a [^>]*data-nivel="bien"[^>]*title="29 nov 2026\. Humedad: 100 % del día en consigna"/);
    expect(html).toMatch(/<a [^>]*data-nivel="mal"[^>]*title="1 dic 2026\. Humedad: 50 % del día en consigna"/);
    // Se sabe de las dos: en la anterior, en pasado.
    expect(html).not.toContain("no se sabe si mandaba");
    expect(html).not.toContain('data-manda="sin-dato"');
    expect(html).toMatch(/data-manda="si"[\s\S]*data-manda="si"/);
    const tabla = /<details[^>]*data-tabla-vida[\s\S]*<\/details>/.exec(html)![0];
    expect(tabla).toMatch(/<tr data-dia="2026-12-01">[\s\S]*?caja1<\/a> \(mandaba\)<\/span><span> → <a[^>]*>caja2<\/a> \(manda\)[\s\S]*?50 %/);
  });

  it("si pasa a mandar o deja de hacerlo a mitad de una estancia, la caja se parte en tramos", () => {
    const inicio = AHORA - 4 * DIA;
    const traslado = AHORA - 3 * DIA;
    const cierre = AHORA - 2 * DIA;
    const otro = AHORA - 1.5 * DIA;
    const cambio = AHORA - DIA;
    const id = crearCultivo(caja1, { nombre: "Viajero", inicio }, db).id;
    const local = crearCultivo(caja2, { nombre: "Local", inicio }, db).id;
    // Llega a caja2, donde ya manda «Local»; al cerrarse este, hereda el mando, y lo pierde
    // cuando se hace mandar a uno que llegó después.
    moverCultivo(id, caja2, traslado, db, AHORA);
    cerrarCultivo(local, cierre, db);
    const nuevo = crearCultivo(caja2, { nombre: "Nuevo", inicio: otro }, db).id;
    hacerMandar(nuevo, db, cambio);
    const l = vida(id);
    expect(l.cajas.map((c) => [c.nombre, c.estancia, c.desde_s, c.hasta_s, c.manda, c.abierta])).toEqual([
      ["caja1", 0, inicio, traslado, true, false],
      ["caja2", 1, traslado, cierre, false, false],
      ["caja2", 1, cierre, cambio, true, false],
      ["caja2", 1, cambio, AHORA, false, true],
    ]);
    // Cada tramo lleva a las gráficas de sus días.
    expect(l.cajas[2].href).toContain("desde=2026-12-01&hasta=2026-12-02");

    const html = pintar(id);
    expect([...html.matchAll(/data-manda="([^"]+)"/g)].map((m) => m[1])).toEqual(["si", "no", "si", "no"]);
    // Son dos cajas aunque la segunda vaya en tres tramos, y se sabe de todas.
    expect(html).toMatch(/· 2 cajas ·/);
    expect(html).not.toContain("no se sabe si mandaba");
    expect(html).toMatch(/aria-label="Caja caja2, no manda en sus consignas, [^"]*\(sigue en ella\)/);
    const tabla = /<details[^>]*data-tabla-vida[\s\S]*<\/details>/.exec(html)![0];
    expect(tabla).toMatch(/<tr data-dia="2026-12-01">[\s\S]*?caja2<\/a> \(no mandaba\)<\/span><span> → <a[^>]*>caja2<\/a> \(mandaba\)/);
    expect(tabla).toMatch(/<tr data-dia="2026-12-03">[\s\S]*?caja2<\/a> \(no manda\)/);
  });

  it("las estancias de antes de que se guardara el mando siguen sin saberse; la última, por lo de ahora", () => {
    const inicio = Date.UTC(2026, 10, 29) / 1000;
    const traslado = Date.UTC(2026, 11, 1, 12) / 1000;
    const id = crearCultivo(caja1, { nombre: "Antiguo", inicio }, db).id;
    moverCultivo(id, caja2, traslado, db, AHORA);
    // Como una base de antes de la migración 43: nada apuntado más que la última estancia.
    db.prepare("DELETE FROM mandos WHERE estancia_id IN (SELECT id FROM estancias WHERE cultivo_id = ? AND hasta IS NOT NULL)").run(id);
    const l = vida(id);
    expect(l.cajas.map((c) => c.manda)).toEqual([null, true]);
    const html = pintar(id);
    expect(html).toContain("De las estancias de antes de que se guardara no se sabe si mandaba");
    expect(html).toMatch(/data-manda="sin-dato"[\s\S]*data-manda="si"/);
  });

  it("al cambiar el inicio, lo apuntado desde su llegada a la primera caja se mueve con él", () => {
    const inicio = AHORA - 2 * DIA;
    const id = crearCultivo(caja1, { nombre: "Adelantado", inicio }, db).id;
    editarCultivo(id, { nombre: "Adelantado", inicio: inicio - DIA }, db);
    expect(vida(id).cajas).toMatchObject([{ desde_s: inicio - DIA, hasta_s: AHORA, manda: true }]);
    editarCultivo(id, { nombre: "Adelantado", inicio: inicio + DIA / 2 }, db);
    expect(vida(id).cajas).toMatchObject([{ desde_s: inicio + DIA / 2, hasta_s: AHORA, manda: true }]);
  });

  it("textoClima y nivelClima dicen lo mismo que la barra", () => {
    expect([nivelClima(95), nivelClima(90), nivelClima(75), nivelClima(10), nivelClima(null)]).toEqual(["bien", "bien", "regular", "mal", "sin-dato"]);
    const sin = { en_consigna: { humedad: null, temperatura: null, co2: 40.4 }, cobertura_pct: 80, recortado: true };
    expect(textoClima("co2", sin)).toBe("CO₂: 40 % del día en consigna");
    expect(textoClima("humedad", sin)).toBe("Humedad: sin detalle por minuto (solo quedan medias por hora)");
    expect(textoClima("humedad", { ...sin, recortado: false })).toBe("Humedad: sin lecturas");
  });
});

describe("con receta", () => {
  it("las fases salen de sus programaciones y las que no han llegado van como programadas", () => {
    const inicio = AHORA - 5 * DIA;
    const { cultivo } = crearCultivoConReceta(caja1, { nombre: "Lote", inicio }, "predefinida:girgola", ZONA, inicio, db);
    aplicarLasQueTocan(AHORA);
    const l = vida(cultivo.id);
    expect(l.fases).toMatchObject([
      { nombre: "Incubación", estado: "actual", origen: "receta", previstos: 14, aviso: null, texto: "Incubación · día 6 de 14" },
      { nombre: "Incubación", estado: "prevista", desde_s: AHORA },
      { nombre: "Fructificación", estado: "programada", previstos: null, texto: "Fructificación · programada" },
    ]);
    // El eje se alarga hasta la fase programada, y esos días son futuros y sin clima.
    expect(l.dias.at(-1)!.futuro).toBe(true);
    expect(l.dias.at(-1)!.clima).toBeNull();
    expect(l.dias.at(-1)!.href).toBeNull();
    expect(l.dias.at(-1)!.fases.map((f) => f.estado)).toEqual(["programada"]);
    expect(l.dias.length).toBeGreaterThan(15);
    const html = pintar(cultivo.id);
    expect(html).toMatch(/data-momento="programada"[^>]*title="Fructificación · programada, previsto del /);
    expect(html).toContain("1 fase y 1 programada");
    expect(html).toContain("Fructificación (programada)");
  });

  it("una fase adelantada a mano corta la anterior ahí; las canceladas no salen", () => {
    const inicio = AHORA - 5 * DIA;
    const receta = guardarReceta(
      {
        nombre: "Tres fases",
        fases: [
          { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14 },
          { nombre: "Primordios", perfil: "predefinido:girgola", dias: 4 },
          { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null },
        ],
      },
      null,
      db,
    );
    const { cultivo } = crearCultivoConReceta(caja1, { nombre: "Lote", inicio }, receta.id, ZONA, inicio, db);
    aplicarLasQueTocan(AHORA);
    // Se adelanta a «Primordios» el día 6, sin esperar a los 14 de la incubación.
    const cambio = cambiarFase(cultivo.id, receta.id, 1, ZONA, AHORA, db);
    expect(cambio.canceladas).toBe(2);
    const l = vida(cultivo.id);
    expect(l.fases.map((f) => [f.nombre, f.estado])).toEqual([
      ["Incubación", "pasada"],
      ["Primordios", "actual"],
      ["Primordios", "prevista"],
      ["Fructificación", "programada"],
    ]);
    expect(l.fases[0]).toMatchObject({ desde_s: inicio, hasta_s: AHORA, dias: 5, previstos: 14, texto: "Incubación · 5 días" });
    // El perfil de la fase nueva lo aplica el planificador en su siguiente vuelta.
    expect(l.fases[1]).toMatchObject({ dia: 1, previstos: 4, aviso: "sus consignas aún no se han aplicado", texto: "Primordios · día 1 de 4" });
    expect(l.fases[3].desde_s).toBeGreaterThan(AHORA + 3 * DIA);
    expect(l.fases[3].desde_s).toBeLessThan(AHORA + 5 * DIA);
    expect(pintar(cultivo.id)).toMatch(/data-momento="actual"[^>]*data-aviso="si"/);
  });

  it("un cambio de fase programado a mano, sin nombre de fase, sale con el nombre de su perfil", () => {
    const id = crearCultivo(caja1, { nombre: "Suelto", inicio: AHORA - 2 * DIA }, db).id;
    programar(id, { perfil: "predefinido:girgola", cuando: AHORA + 2 * DIA }, AHORA, db);
    const fases = vida(id).fases;
    expect(fases.map((f) => f.estado)).toEqual(["actual", "prevista", "programada"]);
    expect(fases[2].nombre).toMatch(/g[ií]rgola/i);
  });
});

describe("cerrado", () => {
  it("el eje acaba en el cierre: sin hoy, sin fase actual y sin programadas", () => {
    const inicio = AHORA - 20 * DIA;
    const id = crearCultivo(caja1, { nombre: "Viejo", inicio }, db).id;
    anotar(id, { tipo: "fase", texto: "Fructificación", ts: inicio + 10 * DIA }, db);
    anotar(id, { tipo: "cosecha", peso_g: 1200, ts: inicio + 13 * DIA }, db);
    programar(id, { perfil: "predefinido:girgola", cuando: AHORA + DIA }, AHORA - 16 * DIA, db);
    cerrarCultivo(id, inicio + 15 * DIA, db);
    const l = vida(id);
    expect(l.enCurso).toBe(false);
    expect(l.hoy_s).toBeNull();
    expect(l.fin_s).toBe(inicio + 15 * DIA);
    expect(l.dias).toHaveLength(16);
    expect(l.dias.some((d) => d.hoy || d.futuro)).toBe(false);
    expect(l.fases.map((f) => [f.nombre, f.estado, f.dias])).toEqual([
      ["Inicio", "pasada", 10],
      ["Fructificación", "pasada", 5],
    ]);
    expect(l.cajas).toMatchObject([{ abierta: false, manda: true, hasta_s: inicio + 15 * DIA }]);
    const html = pintar(id);
    expect(html).toContain("16 días · 2 fases · 1 caja · 1 cosecha (1,2 kg) · 0 incidencias");
    expect(html).toContain("mandaba");
    expect(html).not.toContain("data-marca-hoy");
  });

  it("lo anotado poco después del cierre alarga el eje; lo fechado muy lejos se queda fuera y se dice", () => {
    const inicio = AHORA - 20 * DIA;
    const id = crearCultivo(caja1, { nombre: "Viejo", inicio }, db).id;
    cerrarCultivo(id, inicio + 10 * DIA, db);
    anotar(id, { tipo: "nota", texto: "Bloque al compost", ts: inicio + 12 * DIA }, db);
    anotar(id, { tipo: "nota", texto: "Fecha mal puesta", ts: inicio - 90 * DIA }, db);
    const l = vida(id);
    expect(l.dias).toHaveLength(13);
    expect(l.hitos.map((h) => h.texto)).toEqual(["Bloque al compost"]);
    expect(l.hitos_fuera).toBe(1);
    // Los días de después del cierre no tienen clima ni enlace a las gráficas.
    expect(l.dias.at(-1)).toMatchObject({ clima: null, href: null, futuro: false });
    expect(pintar(id)).toContain("1 anotación fechada muy lejos del cultivo no cabe en el eje");
  });
});

describe("recién empezado", () => {
  it("un solo día, la fase «Inicio» en curso y nada que acercar", () => {
    const id = crearCultivo(caja1, { nombre: "Nuevo", inicio: AHORA }, db).id;
    const l = vida(id);
    expect(l.dias).toHaveLength(1);
    expect(l.dias[0]).toMatchObject({ dia: 1, hoy: true, hitos: [], tareas: [] });
    expect(l.fases).toMatchObject([{ nombre: "Inicio", estado: "actual", dia: 1, texto: "Inicio · día 1" }]);
    expect(l.hitos).toEqual([]);
    const html = pintar(id);
    expect(html).toContain("1 día · 1 fase · 1 caja · 0 cosechas · 0 incidencias");
    expect(html).not.toContain("<button");
    expect(html).not.toContain('data-banda="tareas"');
  });

  it("con receta desde el primer minuto: la primera fase, aunque el perfil aún no se haya aplicado", () => {
    const { cultivo } = crearCultivoConReceta(caja1, { nombre: "Nuevo", inicio: AHORA }, "predefinida:girgola", ZONA, AHORA, db);
    expect(vida(cultivo.id).fases[0]).toMatchObject({
      nombre: "Incubación",
      estado: "actual",
      aviso: "sus consignas aún no se han aplicado",
      texto: "Incubación · día 1 de 14",
    });
  });

  it("un inicio fechado en el futuro no rompe nada", () => {
    const id = crearCultivo(caja1, { nombre: "Mañana", inicio: AHORA + 2 * DIA }, db).id;
    const l = vida(id);
    expect(l.hoy_s).toBeNull();
    expect(l.dias).toHaveLength(1);
    expect(pintar(id)).toContain("data-linea-de-vida");
  });
});

describe("tareas", () => {
  it("las hechas, las pendientes con fecha y las vencidas van en su día; las sin fecha se cuentan", () => {
    const id = crearCultivo(caja1, { nombre: "Con tareas", inicio: AHORA - 6 * DIA }, db).id;
    const hoy0 = Date.UTC(2026, 11, 3) / 1000;
    const hecha = crearTarea({ tipo: "cultivo", titulo: "Regar", cultivo_id: id }, ZONA, AHORA - 5 * DIA, db);
    completarTarea(hecha.id, ZONA, AHORA - 4 * DIA, db);
    const vencida = crearTarea({ tipo: "cultivo", titulo: "Revisar el filtro", cultivo_id: id, vence: hoy0 - 2 * DIA }, ZONA, AHORA, db);
    crearTarea({ tipo: "cultivo", titulo: "Pesar", cultivo_id: id, vence: hoy0 + 3 * DIA }, ZONA, AHORA, db);
    crearTarea({ tipo: "cultivo", titulo: "Algún día", cultivo_id: id }, ZONA, AHORA, db);
    crearTarea({ tipo: "general", titulo: "De otra cosa" }, ZONA, AHORA, db);
    const l = vida(id);
    expect(l.tareas.map((t) => [t.titulo, t.estado])).toEqual([
      ["Regar", "hecha"],
      ["Revisar el filtro", "vencida"],
      ["Pesar", "pendiente"],
    ]);
    expect(l.tareas_fuera).toBe(1);
    expect(l.tareas[1].href).toBe(`/tareas?tarea=${vencida.id}#tarea-${vencida.id}`);
    expect(l.tareas[0].href).toBe("/tareas#hechas");
    // La pendiente alarga el eje tres días más allá de hoy.
    expect(l.dias.at(-1)).toMatchObject({ fecha: "2026-12-06", futuro: true });
    const html = pintar(id);
    expect(html).toMatch(/data-momento="vencida"[^>]*aria-label="1 dic 2026: Tarea vencida: Revisar el filtro"/);
    expect(html).toContain("1 tarea pendiente sin fecha");
  });
});

describe("eje y acercamiento", () => {
  it("el paso de las fechas deja unas doce marcas a la vista", () => {
    expect([1, 12, 13, 24, 30, 90, 200, 400, 5000].map(pasoEje)).toEqual([1, 1, 2, 2, 7, 14, 28, 56, 112]);
  });

  it("los niveles doblan hasta dejar unas dos semanas a la vista", () => {
    expect(nivelesZoom(10)).toEqual([1]);
    expect(nivelesZoom(20)).toEqual([1, 2]);
    expect(nivelesZoom(120)).toEqual([1, 2, 4, 8, 16]);
    expect(nivelesZoom(5000)).toHaveLength(7);
  });

  it("un cultivo largo lleva una marca por día, con los pasos del eje en los que sale", () => {
    const id = crearCultivo(caja1, { nombre: "Largo", inicio: AHORA - 100 * DIA }, db).id;
    const html = pintar(id);
    expect(html).toContain('data-paso="14"');
    expect([...html.matchAll(/data-pasos-eje="[^"]*"/g)]).toHaveLength(101);
    expect(html).toContain('data-pasos-eje="2 7 14 28 56 112"');
    expect(html).toContain('data-pasos-eje="2 7 14"');
  });
});

describe("tramos en renglones enteros (el móvil)", () => {
  // Cuatro días de 24 h desde las 0:00: cada renglón es el 25 % del eje.
  const T0 = Date.UTC(2026, 11, 1) / 1000;
  const dias = [0, 1, 2, 3].map((k) => ({ desde_s: T0 + k * DIA, hasta_s: T0 + (k + 1) * DIA }));
  const h = (horas: number) => T0 + horas * 3600;

  it("cada tramo empieza y acaba en el límite de día más cercano", () => {
    expect(tramosEnRenglones(dias, [{ desde_s: h(10), hasta_s: h(40) }, { desde_s: h(40), hasta_s: h(96) }])).toEqual([
      { i: 0, l: 50 },
      { i: 50, l: 50 },
    ]);
  });

  it("uno de unas horas mide un día y empuja al siguiente sin montarse", () => {
    const r = tramosEnRenglones(dias, [
      { desde_s: h(14), hasta_s: h(20) },
      { desde_s: h(20), hasta_s: h(30) },
      { desde_s: h(30), hasta_s: h(96) },
    ]);
    expect(r).toEqual([
      { i: 25, l: 25 },
      { i: 50, l: 25 },
      { i: 75, l: 25 },
    ]);
  });

  it("no se sale del eje y respeta el orden en que vienen", () => {
    const r = tramosEnRenglones(dias, [
      { desde_s: h(90), hasta_s: h(200) },
      { desde_s: h(-50), hasta_s: h(5) },
    ]);
    expect(r).toEqual([
      { i: 75, l: 25 },
      { i: 0, l: 25 },
    ]);
    expect(tramosEnRenglones([], [{ desde_s: 0, hasta_s: 1 }])).toEqual([{ i: 0, l: 0 }]);
  });

  it("el dibujo lleva el sitio de renglones de las fases y las cajas", () => {
    const id = crearCultivo(caja1, { nombre: "Corto", inicio: AHORA - 2 * DIA }, db).id;
    const html = pintar(id);
    const fases = /data-banda="fases">([\s\S]*?)<\/div><\/div>/.exec(html)?.[1] ?? "";
    const cajas = /data-banda="cajas">([\s\S]*?)<\/div><\/div>/.exec(html)?.[1] ?? "";
    expect(fases).toMatch(/<a [^>]*style="--i:[^"]*--ir:[^"]*--lr:/);
    expect(cajas).toMatch(/<a [^>]*style="--i:[^"]*--ir:[^"]*--lr:/);
  });
});

describe("fotos sobre el eje", () => {
  const PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC"),
    (ch) => ch.charCodeAt(0),
  );

  it("la primera foto de cada día sale en miniatura en su banda, enlazada a su anotación", () => {
    const id = crearCultivo(caja1, { nombre: "Con fotos", inicio: AHORA - 6 * DIA }, db).id;
    expect(pintar(id)).not.toContain('data-banda="fotos"');
    const a = anotar(id, { tipo: "nota", texto: "Primordios", ts: AHORA - 2 * DIA }, db);
    guardarFotos(a.id, validarFotos([{ nombre: "a.png", bytes: PNG }, { nombre: "b.png", bytes: PNG }]), db);
    const [primera] = fotosDeCultivo(id, db).get(a.id)!;
    const l = vida(id);
    expect(l.hitos.find((h) => h.id === a.id)?.foto).toEqual({ id: primera.id, mini: `/cultivos/fotos/${primera.id}?miniatura=1` });
    const html = pintar(id);
    const banda = /<div [^>]*data-banda="fotos">([\s\S]*?)<\/div><\/div>/.exec(html)?.[1] ?? "";
    expect(banda).toContain(`src="/cultivos/fotos/${primera.id}?miniatura=1"`);
    expect(banda).toContain(`#anotacion-${a.id}`);
    expect(banda).toContain("2 fotos");
    // Va justo debajo del eje, antes de las fases.
    expect(html.indexOf('data-banda="fotos"')).toBeLessThan(html.indexOf('data-banda="fases"'));
  });
});
