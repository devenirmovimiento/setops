// Comparar cultivos: los ids de la dirección, las medias diarias por día de cultivo, los
// días hasta la primera cosecha, las marcas del eje X, la comparación en «Todos»
// (/cultivos/todos?ids=…: tabla y tres gráficas de dos series), la redirección de la
// antigua /cultivos/comparar y las casillas de la lista de /cultivos.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ListaCultivos } from "@/app/componentes/lista-cultivos";
import CompararCultivos from "@/app/cultivos/comparar/page";
import TodosLosCultivos from "@/app/cultivos/todos/page";
import {
  compararCultivos,
  destinoComparar,
  enlaceComparar,
  diasHastaPrimeraCosecha,
  leerIdsComparar,
  marcasDias,
  mediasDiarias,
  oleadasComunes,
} from "@/lib/comparar";
import { anotar, cerrarCultivo, crearCultivo, listarCultivos } from "@/lib/cultivos";
import { db } from "@/lib/db";
import { informeCultivo } from "@/lib/informe-cultivo";
import { crearInsumo, registrarMovimiento } from "@/lib/inventario";
import { agregarHoras } from "@/lib/historico";
import { soloAncha } from "./variante-ancha";

// La cabecera de la sección lleva las flechas entre pestañas, que usan el router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos/todos",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
const HORA = 3600;
const DIA = 86_400;
// 2026-11-01 00:00 en Madrid (UTC+1).
const INICIO_A = Date.UTC(2026, 9, 31, 23, 0) / 1000;
// 2026-11-10 12:00 en Madrid.
const INICIO_B = Date.UTC(2026, 10, 10, 11, 0) / 1000;
const AHORA = INICIO_B + 5 * DIA;

let estacion1 = 0;
let estacion2 = 0;
let cultivoA = 0;
let cultivoB = 0;

/** Una lectura por minuto en `[desde, hasta)` con los valores que da `fila(t)`. */
function sembrar(estacion: number, desde: number, hasta: number, fila: (t: number) => [number, number, number]) {
  const d = db();
  const ins = d.prepare(
    "INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm) VALUES (?, ?, ?, ?, ?)",
  );
  d.exec("BEGIN");
  for (let t = desde; t < hasta; t += 60) ins.run(estacion, t, ...fila(t));
  d.exec("COMMIT");
  agregarHoras(estacion, desde, hasta, AHORA, d);
}

beforeAll(() => {
  const d = db();
  const alta = d.prepare(
    "INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual') RETURNING id",
  );
  estacion1 = Number((alta.get("AA:BB:CC:DD:EE:01", "caja1", "x") as { id: number }).id);
  estacion2 = Number((alta.get("AA:BB:CC:DD:EE:02", "caja2", "y") as { id: number }).id);

  // A: cerrado tras 3 días, con humedad 80 + día y una cosecha el día 2.
  cultivoA = crearCultivo(estacion1, { nombre: "Gírgola A", especie: "Pleurotus", sustrato: "paja", sustrato_g: 1000, inicio: INICIO_A }).id;
  sembrar(estacion1, INICIO_A, INICIO_A + 3 * DIA, (t) => [80 + Math.floor((t - INICIO_A) / DIA), 20, 600]);
  anotar(cultivoA, { tipo: "cosecha", peso_g: 250, ts: INICIO_A + 2 * DIA + 5 * HORA });
  anotar(cultivoA, { tipo: "cosecha", peso_g: 150, ts: INICIO_A + 2 * DIA + 8 * HORA });
  cerrarCultivo(cultivoA, INICIO_A + 3 * DIA);
  // A gastó 2 kg de paja a 1,00 el kilo: 2,00 entre 0,4 kg cosechados, 5,00 por kg.
  const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", precio: 1 }, { existenciasIniciales: 10, zona: ZONA }, d);
  registrarMovimiento(paja.id, { tipo: "salida", cantidad: 2, cultivo_id: cultivoA }, ZONA, INICIO_A, d);

  // B: en curso desde el mediodía, con un día (el 2) sin datos.
  cultivoB = crearCultivo(estacion2, { nombre: "Shiitake B", inicio: INICIO_B }).id;
  sembrar(estacion2, INICIO_B, INICIO_B + 1 * DIA + 12 * HORA, () => [90, 22, 900]);
  sembrar(estacion2, INICIO_B + 3 * DIA, INICIO_B + 4 * DIA, () => [86, 21, 700]);
});

describe("leerIdsComparar", () => {
  it("lee la lista separada por comas y el parámetro repetido, sin repetidos", () => {
    expect(leerIdsComparar("1,2,3")).toEqual({ tipo: "valida", ids: [1, 2, 3] });
    expect(leerIdsComparar(["4", "2"])).toEqual({ tipo: "valida", ids: [4, 2] });
    expect(leerIdsComparar(["1,2", "2", " 3 "])).toEqual({ tipo: "valida", ids: [1, 2, 3] });
  });

  it("sin ids no es un error: solo hay que elegir", () => {
    expect(leerIdsComparar(undefined)).toEqual({ tipo: "vacia" });
    expect(leerIdsComparar("")).toEqual({ tipo: "vacia" });
  });

  it("con un solo id, más de cuatro o algo que no es un número, da un mensaje claro", () => {
    const mensaje = (v: string | string[]) => {
      const r = leerIdsComparar(v);
      return r.tipo === "invalida" ? r.mensaje : null;
    };
    expect(mensaje("3")).toMatch(/al menos dos/);
    expect(mensaje("3,3")).toMatch(/al menos dos/);
    expect(mensaje("1,2,3,4,5")).toMatch(/como mucho 4.*has elegido 5/);
    expect(mensaje("1,abc")).toBe("«abc» no es un número de cultivo.");
    expect(mensaje(["1", "-2"])).toMatch(/no es un número/);
    expect(mensaje("0,1")).toMatch(/no es un número/);
  });
});

describe("medias por día de cultivo", () => {
  it("cada hora cuenta en su día de calendario desde el inicio", () => {
    const medias = mediasDiarias({ estacion_id: estacion1, inicio: INICIO_A }, INICIO_A + 3 * DIA, ZONA, db());
    expect(medias.map((m) => [m.dia, m.humedad, m.temperatura, m.co2])).toEqual([
      [0, 80, 20, 600],
      [1, 81, 20, 600],
      [2, 82, 20, 600],
    ]);
  });

  it("los días sin datos no salen, y el día del inicio es el 0 aunque empiece a mediodía", () => {
    const medias = mediasDiarias({ estacion_id: estacion2, inicio: INICIO_B }, AHORA, ZONA, db());
    expect(medias.map((m) => m.dia)).toEqual([0, 1, 3, 4]);
    expect(medias.find((m) => m.dia === 3)?.humedad).toBe(86);
  });

  it("días hasta la primera cosecha, o null sin cosechas", () => {
    expect(diasHastaPrimeraCosecha({ id: cultivoA, inicio: INICIO_A }, ZONA, db())).toBe(2);
    expect(diasHastaPrimeraCosecha({ id: cultivoB, inicio: INICIO_B }, ZONA, db())).toBeNull();
  });
});

describe("compararCultivos", () => {
  it("da las cifras de cada uno en el orden pedido", () => {
    const r = compararCultivos([cultivoB, cultivoA], AHORA, ZONA, db());
    if (r.tipo !== "valida") throw new Error(r.mensaje);
    const [b, a] = r.cultivos;
    expect(a.cultivo.nombre).toBe("Gírgola A");
    expect(a.duracion_dias).toBe(3);
    expect(a.primera_cosecha_dias).toBe(2);
    expect(a.cultivo.cosechado_g).toBe(400);
    expect(a.cultivo.cosechas).toBe(2);
    expect(a.cultivo.eficiencia_pct).toBe(40);
    expect(a.clima.humedad.media).toBeCloseTo(81, 6);
    expect(b.duracion_dias).toBe(5);
    expect(b.clima.co2.maximo).toBe(900);
  });

  it("da las oleadas (gramos y día de su primera cosecha) y el coste total y por kilo", () => {
    const r = compararCultivos([cultivoA, cultivoB], AHORA, ZONA, db());
    if (r.tipo !== "valida") throw new Error(r.mensaje);
    const [a, b] = r.cultivos;
    // Las dos cosechas de A, sin oleada pedida, van a la 1.
    expect(a.oleadas.map((o) => [o.oleada, o.gramos, o.dia])).toEqual([[1, 400, 2]]);
    expect(a.dias_entre_oleadas).toBeNull();
    expect(a.coste).toEqual({ insumos: 2, energia: null, total: 2, incompleto: false, por_kg: 5 });
    // B: sin cosechas ni gastos, sin dato (no un cero).
    expect(b.oleadas).toEqual([]);
    expect(b.coste.total).toBeNull();
    expect(b.coste.por_kg).toBeNull();
    expect(oleadasComunes(r.cultivos)).toEqual([1]);
  });

  it("el informe del cultivo da la misma cifra de coste por kilo", () => {
    const r = compararCultivos([cultivoA, cultivoB], AHORA, ZONA, db());
    if (r.tipo !== "valida") throw new Error(r.mensaje);
    expect(informeCultivo(cultivoA, AHORA, ZONA, db())!.coste).toEqual(r.cultivos[0].coste);
  });

  it("oleadasComunes: las numeradas en orden y «sin oleada» al final", () => {
    const o = (oleada: number | null) => ({ oleada }) as never;
    expect(oleadasComunes([{ oleadas: [o(2), o(null)] }, { oleadas: [o(1), o(3)] }])).toEqual([1, 2, 3, null]);
  });

  it("si un cultivo no existe, lo dice", () => {
    const r = compararCultivos([cultivoA, 9999], AHORA, ZONA, db());
    expect(r).toEqual({ tipo: "invalida", mensaje: "No existe el cultivo n.º 9999: puede que se haya borrado." });
  });
});

describe("marcasDias", () => {
  it("elige un paso que deja como mucho diez marcas", () => {
    expect(marcasDias(1)).toEqual([0, 1]);
    expect(marcasDias(5)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(marcasDias(12)).toEqual([0, 2, 4, 6, 8, 10, 12]);
    expect(marcasDias(40)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40]);
    expect(marcasDias(100).length).toBeLessThanOrEqual(10);
  });
});

async function pagina(ids?: string | string[], otros: Record<string, string> = {}): Promise<string> {
  const el = await TodosLosCultivos({ searchParams: Promise.resolve({ ...otros, ids }) });
  return renderToStaticMarkup(el);
}

/** La sección de la comparación, o "" si no está. */
const comparacion = (html: string) => /<section id="comparacion"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";

describe("comparar en «Todos» (/cultivos/todos?ids=…)", () => {
  it("con dos cultivos: tabla comparativa y tres gráficas con dos series, arriba de las listas", async () => {
    const html = await pagina(`${cultivoA},${cultivoB}`);
    const seccion = comparacion(html);
    expect(seccion).toContain("Lado a lado");
    expect(html.indexOf('id="comparacion"')).toBeLessThan(html.indexOf('id="en-curso"'));
    expect(seccion).toContain('data-cultivo="Gírgola A"');
    expect(seccion).toContain('data-cultivo="Shiitake B"');
    expect(seccion).toContain("Hasta la primera cosecha");
    expect(seccion).toContain("sin cosechas");
    expect(seccion).toContain("40 %");
    // Una fila por oleada, días entre oleadas y el coste, con «sin dato» donde no hay cifra.
    expect(seccion).toMatch(/<tr data-fila-oleada="1"><th scope="row">Oleada 1<\/th><td>400 g, día 2<\/td><td>—<\/td><\/tr>/);
    expect(seccion).toContain("Días entre oleadas");
    expect(seccion).toMatch(/<th scope="row">Coste<\/th><td><span data-coste="2">2,00<\/span><\/td><td><span data-coste="">sin dato<\/span>/);
    expect(seccion).toMatch(
      /<th scope="row">Coste por kilo<\/th><td><span data-coste-kilo="5">5,00 por kg<\/span><\/td><td><span data-coste-kilo="">sin dato<\/span>/,
    );
    // Debajo de la tabla, las barras por oleada: una por cultivo que la tiene, ancha y estrecha.
    const barras = /<figure[^>]*data-barras-oleadas-comparar[^>]*>([\s\S]*?)<\/figure>/.exec(seccion)?.[1] ?? "";
    expect(barras).toContain("Cosechado por oleada");
    expect(barras).toContain("Borde continua: Gírgola A");
    expect([...soloAncha(barras).matchAll(/data-cultivo="([^"]+)" data-trazo="(\d)"/g)].map((m) => [m[2], m[1]])).toEqual([["0", "Gírgola A"]]);
    expect(barras).toContain('data-variante="estrecha"');
    expect(barras).toContain("Ver los datos en una tabla (gramos de cada oleada)");
    expect(seccion.indexOf("Lado a lado")).toBeLessThan(seccion.indexOf("data-barras-oleadas-comparar"));
    const graficas = [...seccion.matchAll(/<figure[^>]*data-grafica-comparar[^>]*data-variable="([^"]+)">([\s\S]*?)<\/figure>/g)];
    expect(graficas.map((g) => g[1])).toEqual(["humedad", "temperatura", "co2"]);
    for (const [, , cuerpo] of graficas) {
      const series = [...soloAncha(cuerpo).matchAll(/<g data-serie="([^"]+)">/g)].map((m) => m[1]);
      expect(series).toEqual(["Gírgola A", "Shiitake B"]);
      // Trazos distintos y leyenda en texto.
      expect(cuerpo).toContain('data-trazo="0"');
      expect(cuerpo).toContain('data-trazo="1"');
      expect(cuerpo).toContain("Línea continua: Gírgola A");
      expect(cuerpo).toContain("Línea discontinua: Shiitake B");
      expect(cuerpo).toContain("Ver los datos en una tabla (media de cada día)");
    }
    // Las casillas de los comparados siguen marcadas, y la pestaña es «Todos» (ya no hay «Comparar»).
    expect(html).toMatch(new RegExp(`id="comparar-${cultivoA}"[^>]*checked=""`));
    expect(html).toMatch(/<a[^>]*aria-current="page"[^>]*>Todos<\/a>/);
    expect(html).not.toMatch(/data-pestana="comparar"/);
  });

  it("con un solo id, más de cuatro o un cultivo que no existe, explica el problema y deja elegir", async () => {
    for (const [ids, texto] of [
      [String(cultivoA), "al menos dos cultivos"],
      ["1,2,3,4,5", "como mucho 4 cultivos"],
      [`${cultivoA},9999`, "No existe el cultivo n.º 9999"],
    ] as const) {
      const html = await pagina(ids);
      expect(comparacion(html)).toContain('role="alert"');
      expect(comparacion(html)).toContain(texto);
      expect(html).not.toContain("Lado a lado");
      expect(html).toMatch(/<form id="comparar-cultivos"[^>]*action="\/cultivos\/todos#comparacion" method="get"/);
    }
  });

  it("sin ids no hay comparación ni errores; lo elegido queda marcado al volver", async () => {
    const html = await pagina();
    expect(html).not.toContain('id="comparacion"');
    expect(html).not.toContain('role="alert"');
    const otra = await pagina(String(cultivoB));
    expect(otra).toMatch(new RegExp(`id="comparar-${cultivoB}"[^>]*checked=""`));
    expect(otra).not.toMatch(new RegExp(`id="comparar-${cultivoA}"[^>]*checked=""`));
  });

  it("el formulario de comparar conserva el orden de las tablas (pero no los ids ni el panel)", async () => {
    const html = await pagina(`${cultivoA},${cultivoB}`, { orden: "eficiencia", panel: "x" });
    const formulario = /<form id="comparar-cultivos"[\s\S]*?<\/form>/.exec(html)![0];
    expect(formulario).toContain('<input type="hidden" name="orden" value="eficiencia"/>');
    expect(formulario).not.toContain('name="ids"');
    expect(formulario).not.toContain('name="panel"');
  });

  it("enlaceComparar lleva a la comparación en Todos", () => {
    expect(enlaceComparar([3, 1])).toBe("/cultivos/todos?ids=3,1#comparacion");
  });
});

describe("/cultivos/comparar redirige a Todos", () => {
  it("conserva los ids, como lista o repetidos, y lleva al ancla; sin ids, al formulario", () => {
    expect(destinoComparar("1,2")).toBe("/cultivos/todos?ids=1,2#comparacion");
    expect(destinoComparar(["1", "2"])).toBe("/cultivos/todos?ids=1&ids=2#comparacion");
    expect(destinoComparar(undefined)).toBe("/cultivos/todos#comparar");
    expect(destinoComparar("")).toBe("/cultivos/todos#comparar");
  });

  it("la página responde con una redirección permanente (308)", async () => {
    let error: unknown;
    try {
      await CompararCultivos({ searchParams: Promise.resolve({ ids: "4,5" }) });
    } catch (e) {
      error = e;
    }
    expect((error as { digest?: string }).digest).toMatch(/^NEXT_REDIRECT;[^;]*;\/cultivos\/todos\?ids=4,5#comparacion;308;/);
  });
});

describe("casillas de la lista de cultivos", () => {
  it("con comparar, cada cultivo lleva una casilla ids del formulario GET; sin él, ninguna", () => {
    const cultivos = listarCultivos({}, db());
    const con = renderToStaticMarkup(createElement(ListaCultivos, { cultivos, ahora_s: AHORA, zona: ZONA, comparar: true }));
    const casillas = [...con.matchAll(/<input type="checkbox"[^>]*form="comparar-cultivos" name="ids" value="(\d+)"/g)];
    expect(casillas.map((m) => Number(m[1])).sort()).toEqual([cultivoA, cultivoB].sort());
    const sin = renderToStaticMarkup(createElement(ListaCultivos, { cultivos, ahora_s: AHORA, zona: ZONA }));
    expect(sin).not.toContain('type="checkbox"');
  });
});
