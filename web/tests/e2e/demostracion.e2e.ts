// Pruebas de extremo a extremo con una base sembrada como `npm run sembrar`
// (scripts/sembrar.ts): cultivos y su diario, rangos largos del histórico, exportación,
// copia de seguridad, tema y API de lectura, y la caja ampliada (caja1, con salidas añadidas). Las estaciones de demostración apuntan a
// puertos cerrados de 127.0.0.1: salen desconectadas y nada sale a la red.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGINAS_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { SALIDAS_AMPLIADAS, sembrar, type ResultadoSembrado } from "../../scripts/sembrar";
import { CABECERA_CSV, COLUMNAS_CSV, cabeceraCsv } from "../../src/lib/exportar";
import { COOKIE_TEMA } from "../../src/lib/tema";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const DIAS = 20;

let e: EntornoE2E;
let siembra: ResultadoSembrado;

beforeAll(async () => {
  e = await arrancarEntorno([], (db) => {
    siembra = sembrar(db, { dias: DIAS, direcciones: { caja1: "127.0.0.1:1", caja2: "127.0.0.1:2", caja3: "127.0.0.1:3", caja4: "127.0.0.1:4" } });
  });
});

afterAll(async () => {
  await e?.parar();
});

async function html(ruta: string, opciones?: RequestInit): Promise<string> {
  const r = await e.pedir(ruta, opciones);
  expect(r.status, `GET ${ruta}`).toBe(200);
  return r.text();
}

/** Un cultivo entero: sus subpáginas, una detrás de otra (`consulta` con su `?`). */
async function cultivoEntero(id: number, consulta = ""): Promise<string> {
  let todo = "";
  for (const p of PAGINAS_CULTIVO) todo += await html(`${rutaPaginaCultivo(id, p.id)}${consulta}`);
  return todo;
}

function estacion(nombre: string) {
  return siembra.estaciones.find((s) => s.nombre === nombre)!;
}

describe("web con una base sembrada", () => {
  it("/api/salud cuenta las dos estaciones sembradas", async () => {
    const cuerpo = (await (await e.pedir("/api/salud")).json()) as { ok: boolean; estaciones: number };
    expect(cuerpo).toMatchObject({ ok: true, estaciones: 4 });
  });

  it("/cultivos lista el cultivo en curso y «Todos», también el cerrado, con su estación y lo cosechado", async () => {
    // La primera subsección, la del día a día: solo los en curso, con su fase.
    const enCursoSolo = await html("/cultivos");
    expect(enCursoSolo).toContain('data-cultivo="Shiitake de demostración"');
    expect(enCursoSolo).toContain('data-fase="true"');
    expect(enCursoSolo).not.toContain('data-cultivo="Gírgola de demostración"');
    // «Todos»: los en curso y los cerrados.
    const pagina = await html("/cultivos/todos");
    const tarjeta = (nombre: string) => new RegExp(`<tr[^>]*data-cultivo="${nombre}"[\\s\\S]*?</tr>`).exec(pagina)?.[0] ?? "";
    const enCurso = tarjeta("Shiitake de demostración");
    const cerrado = tarjeta("Gírgola de demostración");
    expect(enCurso, "en curso").toContain(`href="/cultivos/${siembra.cultivos.enCurso}"`);
    expect(enCurso).toContain(">en curso<");
    expect(enCurso).toContain(">caja2</a>");
    expect(cerrado, "cerrado").toContain(`href="/cultivos/${siembra.cultivos.cerrado}"`);
    expect(cerrado).toContain(">cerrado<");
    expect(cerrado).toContain(">caja1</a>");
    expect(cerrado).toContain("1,57 kg");
    // El que sigue en curso va primero.
    expect(pagina.indexOf("Shiitake de demostración")).toBeLessThan(pagina.indexOf("Gírgola de demostración"));
  });

  it("la página de un cultivo cerrado muestra sus datos y el diario completo", async () => {
    const pagina = await cultivoEntero(siembra.cultivos.cerrado);
    // Con alertas pendientes en la base sembrada, el título empieza por su «(N)».
    expect(pagina).toMatch(/<title>(\(\d+\) )?Gírgola de demostración · Cultivos · setops<\/title>/);
    expect(pagina).toMatch(/<span[^>]*data-estado-cultivo="cerrado"[^>]*>cerrado<\/span>/);
    // React separa los trozos de texto con comentarios <!-- -->: se quitan para comparar.
    const texto = pagina.replaceAll("<!-- -->", "");
    expect(texto).toMatch(/<dt[^>]*>Cosechado<\/dt><dd[^>]*>1,57 kg en 3 cosechas<\/dd>/);
    // 1570 g de 5000 g de sustrato.
    expect(texto).toMatch(/<dt[^>]*>Eficiencia biológica<span[^>]*data-ayuda-termino=[\s\S]*?<\/dt><dd[^>]*>31,4\s?%/);
    const diario = /<ol[^>]*data-diario[^>]*>([\s\S]*?)<\/ol>/.exec(pagina)?.[1] ?? "";
    const tipos = [...diario.matchAll(/data-tipo="([a-z]+)"/g)].map((m) => m[1]);
    expect(tipos).toHaveLength(11);
    expect(new Set(tipos)).toEqual(new Set(["nota", "fase", "cosecha", "incidencia", "medida"]));
    for (const frase of ["Primera oleada", "Segunda oleada", "Tercera oleada", "Bloques colocados en la caja."]) {
      expect(diario).toContain(frase);
    }
    expect(diario).toContain("<strong>820 g</strong>");
    // Cerrado: no ofrece cerrarlo otra vez.
    expect(pagina).not.toContain("<h2>Cerrar el cultivo</h2>");
  });

  it("la página del cultivo en curso dice el día en «Resumen» y ofrece cerrarlo en «Ajustes»", async () => {
    const resumen = await html(rutaPaginaCultivo(siembra.cultivos.enCurso, "resumen"));
    expect(resumen).toMatch(/<span[^>]*data-estado-cultivo="en-curso"[^>]*>en curso<\/span>/);
    expect(resumen.replaceAll("<!-- -->", "")).toMatch(/<dt[^>]*>Día<\/dt><dd[^>]*>\d+, desde el /);
    expect(resumen).toContain("Primeras setas");
    expect(resumen).not.toContain("<h2>Cerrar el cultivo</h2>");
    expect(await html(rutaPaginaCultivo(siembra.cultivos.enCurso, "ajustes"))).toContain("<h2>Cerrar el cultivo</h2>");
  });

  it("«Rendimiento y clima» del cultivo en curso enseña la gráfica de la actividad del micelio, no su estado vacío", async () => {
    const rendimiento = await html(rutaPaginaCultivo(siembra.cultivos.enCurso, "rendimiento"));
    const seccion = /<section id="micelio"[^>]*>([\s\S]*?)<\/section>/.exec(rendimiento)?.[1] ?? "";
    expect(seccion).toMatch(/<h2>Actividad del micelio/);
    expect(seccion).toContain("<figure");
    expect(seccion).toContain("data-micelio-resumen");
    expect(seccion).not.toContain("data-micelio-vacio");
  });

  for (const [rango, etiqueta] of [
    ["90d", "90 días"],
    ["1a", "1 año"],
  ] as const) {
    it(`el panel en ${etiqueta} dibuja las cuatro gráficas con datos de lecturas_hora`, async () => {
      const { id } = estacion("caja1");
      const pagina = await html(`/estaciones/${id}/historico?rango=${rango}`);
      const periodo = /<nav[^>]*aria-label="Periodo"[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1] ?? "";
      expect(periodo).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*>${etiqueta}</a>`));
      // Las cuatro de líneas; las barras por día son del bloque «Actividad».
      const graficas = pagina.match(/<figure[^>]*data-grafica-lineas=/g) ?? [];
      expect(graficas).toHaveLength(4);
      for (const titulo of ["Humedad relativa", "CO₂", "Temperatura", "Déficit de presión de vapor"]) {
        expect(pagina, titulo).toContain(`aria-label="${titulo}: histórico`);
        expect(pagina, titulo).not.toContain(`aria-label="${titulo}: sin datos en este periodo`);
      }
      expect(pagina).not.toContain("Sin datos en este periodo");
      // Una línea de valores por gráfica, como mínimo.
      expect((pagina.match(/<path[^>]*d="M[^"]*"[^>]*data-serie/g) ?? []).length).toBeGreaterThanOrEqual(4);
    });
  }

  it("el mapa de calor y la distribución: desde el histórico y el cultivo, con leyenda, texto en cada celda y tabla", async () => {
    const { id } = estacion("caja1");
    // El histórico de la estación enlaza a los dos, con su caja puesta.
    const historico = await html(`/estaciones/${id}/historico?rango=7d`);
    const enlace = (pagina: string, patron: string) => new RegExp(`<a [^>]*data-enlace-patron="${patron}"[^>]*>`).exec(pagina)?.[0] ?? "";
    expect(enlace(historico, "calor")).toContain(`href="/graficas?tipo=calor&amp;e=${id}&amp;`);
    expect(enlace(historico, "distribucion")).toContain(`href="/graficas?tipo=distribucion&amp;e=${id}&amp;`);

    const calor = (await html(`/graficas?tipo=calor&e=${id}&m=humedad,co2&r=7d`)).replaceAll("<!-- -->", "");
    expect([...calor.matchAll(/<figure[^>]*data-mapa-calor[^>]*data-magnitud="([^"]+)"/g)].map((m) => m[1])).toEqual(["humedad", "co2"]);
    expect(calor).toContain('data-color="valor"');
    expect(calor).toMatch(/<ul[^>]*aria-label="Leyenda"/);
    // Cada celda con dato dice su día, su hora y su valor; y hay una sola parada de tabulador por mapa.
    expect(calor).toMatch(/<td[^>]*data-celda="dato" title="[^"]+, \d\d:00: [\d,]+ %/);
    expect(calor.match(/data-celda="[^"]*"[^>]*tabindex="0"/g)).toHaveLength(2);
    expect(calor).toContain("Ver los datos en una tabla (media de cada hora)");
    // Por consigna: dentro o fuera, y la leyenda lo dice en texto.
    const consigna = (await html(`/graficas?tipo=calor&color=consigna&e=${id}&m=humedad&r=7d`)).replaceAll("<!-- -->", "");
    expect(consigna).toContain('data-color="consigna"');
    expect(consigna).toMatch(/<td[^>]*data-celda="dato" title="[^"]*(?:dentro de|por encima de|por debajo de) la consigna/);
    expect(consigna).toContain("dentro de la consigna");

    const distribucion = (await html(`/graficas?tipo=distribucion&e=${id}&m=humedad&r=7d`)).replaceAll("<!-- -->", "");
    expect(distribucion.match(/<figure[^>]*data-grafica-distribucion/g)).toHaveLength(1);
    expect(distribucion).toMatch(/Dentro de la consigna el [\d,]+ % del tiempo, por encima el [\d,]+ % y por debajo el [\d,]+ %\. Mediana [\d,]+ %/);
    expect(distribucion).toMatch(/<g[^>]*data-franja-consigna/);
    expect(distribucion).toContain("Ver los datos en una tabla (tiempo en cada intervalo)");

    // Un cultivo: sus enlaces, y un histograma por fase.
    const cultivo = await cultivoEntero(siembra.cultivos.cerrado);
    expect(enlace(cultivo, "calor")).toContain(`href="/graficas?tipo=calor&amp;c=${siembra.cultivos.cerrado}&amp;`);
    expect(enlace(cultivo, "distribucion")).toContain(`href="/graficas?tipo=distribucion&amp;c=${siembra.cultivos.cerrado}&amp;`);
    const fases = (await html(`/graficas?tipo=distribucion&c=${siembra.cultivos.cerrado}&m=humedad&r=cultivo`)).replaceAll("<!-- -->", "");
    expect((fases.match(/<figure[^>]*data-grafica-distribucion/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect(fases).not.toMatch(/SETOPS_[A-Z_]+/);
  });

  it("la actividad de las salidas: en el histórico, en el explorador y por cultivo, con lo estimado marcado", async () => {
    const caja1 = estacion("caja1");
    const caja2 = estacion("caja2");
    const historico = (await html(`/estaciones/${caja1.id}/historico?rango=7d`)).replaceAll("<!-- -->", "");
    expect(historico).toContain('id="actividad"');
    expect(historico).toMatch(/<tr (?=[^>]*role="row")[^>]*data-salida-actividad="ventilador"><th (?=[^>]*scope="row")[^>]*role="rowheader">Ventilador<\/th>/);
    // caja1 tiene el consumo sembrado: estima, con su dato de partida.
    expect(historico).toContain("data-estimacion");
    expect(historico).toMatch(/<small[^>]*data-dato-partida[^>]*>a 300 ml\/h<\/small>/);
    expect(historico).toContain("Energía estimada por día");
    expect(historico).toContain(`href="/graficas?tipo=actividad&amp;e=${caja1.id}&amp;`);
    // caja2 no: solo los tiempos y la invitación a ponerlo.
    const otra = (await html(`/estaciones/${caja2.id}/historico?rango=7d`)).replaceAll("<!-- -->", "");
    expect(otra).toContain("data-sin-consumo");
    expect(otra).toContain(`href="/estaciones/${caja2.id}/composicion#consumo"`);

    const explorador = (await html(`/graficas?tipo=actividad&e=${caja1.id},${caja2.id}&r=7d`)).replaceAll("<!-- -->", "");
    expect([...explorador.matchAll(/data-actividad-caja="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([caja1.id, caja2.id]);
    expect(explorador.match(/<figure[^>]*data-grafica-barras/g)?.length).toBeGreaterThanOrEqual(4);

    const cultivo = (await html(`/graficas?tipo=actividad&c=${siembra.cultivos.cerrado}&r=cultivo`)).replaceAll("<!-- -->", "");
    expect(cultivo).toContain('data-tipo="actividad"');

    // Las salidas añadidas de caja1, como serie del explorador: con caja2 (que no las tiene) en la
    // misma gráfica, y como columna del CSV.
    const series = (await html(`/graficas?e=${caja1.id},${caja2.id}&m=humedad,salida:atomizador_c,salida:nada&r=7d`)).replaceAll("<!-- -->", "");
    expect([...series.matchAll(/<figure[^>]*data-grafica-explorador[^>]*data-magnitud="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "humedad",
      "salida:atomizador_c",
    ]);
    expect(series).toContain("Actividad de la salida Atomizador C");
    expect(series).toMatch(/data-opcion="salida:luz"/);
    expect(series).toContain("caja2 (línea discontinua, cuadrados)");
    const soloCaja2 = await html(`/graficas?e=${caja2.id}&m=humedad,salida:atomizador_c&r=7d`);
    expect(soloCaja2).not.toContain('data-magnitud="salida:atomizador_c"');
    const csvSeries = await e.pedir(`/graficas/exportar.csv?e=${caja1.id},${caja2.id}&m=humedad,salida:atomizador_c&r=7d`);
    const lineasCsv = (await csvSeries.text()).trimEnd().split("\n");
    expect(lineasCsv[0]).toBe("fecha_hora,estacion,humedad_pct,salida_atomizador_c_pct");
    expect(lineasCsv.some((l) => /,caja1,[\d.]+,[\d.]+$/.test(l))).toBe(true);
    expect(lineasCsv.some((l) => /,caja2,[\d.]+,$/.test(l))).toBe(true);

    const ficha = await html(`/estaciones/${caja1.id}/composicion`);
    expect(ficha).toMatch(/<input (?=[^>]*id="consumo-caudal_atomizador_a")(?=[^>]*name="caudal_atomizador_a")(?=[^>]*value="300")/);
  });

  it("la exportación CSV trae la cabecera y una fila por minuto con todas sus columnas", async () => {
    // caja2, sin salidas añadidas: la cabecera de siempre.
    const otra = await e.pedir(`/estaciones/${estacion("caja2").id}/exportar.csv`);
    expect((await otra.text()).replace(/^﻿/, "").split(/\r?\n/)[0]).toBe(CABECERA_CSV);

    const { id, lecturas } = estacion("caja1");
    const r = await e.pedir(`/estaciones/${id}/exportar.csv`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(r.headers.get("content-disposition")).toMatch(/attachment; filename=".*caja1.*\.csv"/);
    const lineas = (await r.text()).replace(/^﻿/, "").trimEnd().split(/\r?\n/);
    // caja1, la ampliada: detrás, una columna por salida añadida.
    const extras = SALIDAS_AMPLIADAS.map((s) => s.id as string).sort();
    expect(lineas[0]).toBe(cabeceraCsv(extras));
    expect(lineas[0]).toContain(",atomizador_c_on,");
    const columnas = COLUMNAS_CSV.length + 1 + extras.length;
    expect(lineas[0].split(",")).toHaveLength(columnas);
    // Sin fechas, los últimos 30 días: todo lo sembrado.
    expect(lineas.length - 1).toBe(lecturas);
    for (const linea of [lineas[1], lineas[Math.floor(lineas.length / 2)], lineas.at(-1)!]) {
      expect(linea.split(","), linea).toHaveLength(columnas);
      expect(linea).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2},\d/);
    }
  });

  it("la caja ampliada: actividad, franjas, consumo y composición de sus salidas añadidas", async () => {
    const caja1 = estacion("caja1");
    const historico = (await html(`/estaciones/${caja1.id}/historico?rango=7d`)).replaceAll("<!-- -->", "");
    // Una fila por salida añadida en la actividad, por función como en «Ahora» (el atomizador C
    // junto a A y B), con su estimación.
    const filas = [...historico.matchAll(/<tr (?=[^>]*role="row")[^>]*data-salida-actividad="([a-z_]+)">/g)].map((m) => m[1]);
    expect(filas).toEqual(["atomizador_a", "atomizador_b", "atomizador_c", "ventilador", "ventilador_int", "calentador", "luz", "bomba"]);
    expect(historico).toMatch(/<tr (?=[^>]*role="row")[^>]*data-salida-actividad="atomizador_c"><th (?=[^>]*scope="row")[^>]*role="rowheader">Atomizador C<\/th>/);
    expect(historico).toMatch(/<tr (?=[^>]*role="row")[^>]*data-salida-actividad="atomizador_c">[\s\S]*?a 300 ml\/h[\s\S]*?<\/tr>/);
    expect(historico).toContain("Luz: tiempo encendida por día");
    // Franjas bajo las gráficas de lo que mueven: el tercer atomizador con la humedad, el
    // ventilador interior con el CO₂.
    expect(historico).toMatch(/<li>Atomizador C: ha nebulizado el [^<]+<\/li>/);
    expect(historico).toMatch(/<li>Ventilador interior: ha movido el aire el [^<]+<\/li>/);
    // El rango largo también, de actividad_salidas_hora.
    const anual = (await html(`/estaciones/${caja1.id}/historico?rango=1a`)).replaceAll("<!-- -->", "");
    expect(anual).toMatch(/<li>Atomizador C: ha nebulizado el [^<]+<\/li>/);

    // «Placa y composición» deja poner el consumo de las añadidas (la placa no responde: salen de la composición vista).
    const ficha = await html(`/estaciones/${caja1.id}/composicion`);
    expect(ficha).toMatch(/<input (?=[^>]*id="consumo-caudal_atomizador_c")(?=[^>]*name="caudal_atomizador_c")(?=[^>]*value="300")/);
    expect(ficha).toMatch(/<input (?=[^>]*id="consumo-potencia_luz")(?=[^>]*name="potencia_luz")(?=[^>]*value="6")/);
    expect(ficha).not.toContain('name="caudal_luz"');

    // Su composición: las cuatro añadidas al principio y el cambio de conmutador, ya probado.
    const composicion = await html(`/estaciones/${caja1.id}/composicion`);
    const cambios = [...composicion.matchAll(/<li data-cambio="([a-z_]+)" data-origen="web" data-probado="(si|no)"/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(cambios.filter((c) => c.startsWith("atomizador_c"))).toEqual(["atomizador_c:si", "atomizador_c:si"]);
    expect(new Set(cambios.map((c) => c.split(":")[0]))).toEqual(new Set(SALIDAS_AMPLIADAS.map((s) => s.id)));

    // Y caja2, sin salidas añadidas, sigue con las cuatro de siempre.
    const otra = (await html(`/estaciones/${estacion("caja2").id}/historico?rango=7d`)).replaceAll("<!-- -->", "");
    expect(otra).not.toContain('data-salida-actividad="atomizador_c"');
  });

  it("GET /api/copia devuelve una base SQLite entera", async () => {
    const r = await e.pedir("/api/copia");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/attachment; filename=".*\.db"/);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 16))).toBe("SQLite format 3\0");
    // Con 20 días de lecturas de dos estaciones, bastante más que una base vacía.
    expect(bytes.length).toBeGreaterThan(1_000_000);
  });

  it("la cookie de tema pone data-tema en el HTML, y sin ella (o en auto) no lo lleva", async () => {
    const etiquetaHtml = (pagina: string) => /<html[^>]*>/.exec(pagina)?.[0] ?? "";
    for (const tema of ["claro", "oscuro"]) {
      const pagina = await html("/", { headers: { cookie: `${COOKIE_TEMA}=${tema}` } });
      expect(etiquetaHtml(pagina)).toContain(`data-tema="${tema}"`);
      // El conmutador marca el elegido.
      expect(pagina).toMatch(new RegExp(`<button[^>]*aria-pressed="true"[^>]*value="${tema}"|<button[^>]*value="${tema}"[^>]*aria-pressed="true"`));
    }
    for (const cookie of [`${COOKIE_TEMA}=auto`, `${COOKIE_TEMA}=otro`, ""]) {
      const pagina = await html("/", cookie ? { headers: { cookie } } : {});
      expect(etiquetaHtml(pagina), cookie || "sin cookie").not.toContain("data-tema");
    }
  });

  it("/referencia/cableado responde con su página", async () => {
    const pagina = await html("/referencia/cableado");
    expect(pagina).toMatch(/<title>[^<]+ · setops<\/title>/);
    expect(pagina).toContain("GPIO");
  });

  it("GET /api/v1/estaciones lista las dos sembradas, desconectadas y con el cultivo en curso", async () => {
    const r = await e.pedir("/api/v1/estaciones");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const cuerpo = (await r.json()) as {
      estaciones: { id: number; nombre: string; resumen: { cultivo: { nombre: string } | null } }[];
    };
    expect(cuerpo.estaciones.map((s) => s.nombre).sort()).toEqual(["caja1", "caja2", "caja3", "caja4"]);
    const caja2 = cuerpo.estaciones.find((s) => s.nombre === "caja2")!;
    expect(caja2.id).toBe(estacion("caja2").id);
    expect(caja2.resumen.cultivo?.nombre).toBe("Shiitake de demostración");
    expect(cuerpo.estaciones.find((s) => s.nombre === "caja1")!.resumen.cultivo).toBeNull();
  });

  it("el registro de eventos muestra lo sembrado: el corte y el fallo del SCD40", async () => {
    const pagina = await html(`/estaciones/${estacion("caja2").id}/eventos`);
    expect(pagina).toContain("Vuelve a responder tras 3 h");
    expect(pagina).toContain("SCD40: El SCD40 no responde en 0x62");
  });
});
