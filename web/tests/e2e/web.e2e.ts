// Pruebas de humo de extremo a extremo: la web compilada de verdad (`next start`) contra
// estaciones simuladas, comprobadas por HTTP. Se ejecutan con `npm run test:e2e`.

import { SECCIONES_CATALOGO } from "../../src/app/sistema/componentes/secciones";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGINAS_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { PAGINAS_ESTACION, rutaPagina, rutaSeccion } from "@/lib/secciones-estacion";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { PERFILES_PREDEFINIDOS, guardarPerfil } from "../../src/lib/perfiles";
import { programar } from "../../src/lib/programaciones";
import { guardarReceta } from "../../src/lib/recetas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

/** Cultivo sembrado en caja1, con una cosecha anotada y un cambio de fase pendiente. */
let cultivoId = 0;

let e: EntornoE2E;

beforeAll(async () => {
  e = await arrancarEntorno([
    { nombre: "caja1" },
    // La segunda caja, sin calentador, con el SHT45 caído desde el arranque, con las
    // escrituras protegidas por token y con un firmware que no sabe cambiar el nombre.
    {
      nombre: "caja2",
      conCalentador: false,
      sinNombre: true,
      fallos: ["sht45"],
      claveOta: "clave-de-la-caja2",
      tokenEnEscrituras: true,
    },
  ], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estaciones.caja1.id, { nombre: "Gírgola de prueba", inicio: ahora - 86_400 }, db);
    cultivoId = cultivo.id;
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 3600 }, db);
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora + 86_400 }, ahora, db);
    guardarReceta(
      { nombre: "Receta propia", fases: [{ nombre: "Fructificación", perfil: "predefinido:girgola", dias: null }] },
      null,
      db,
    );
    guardarPerfil("Perfil propio", PERFILES_PREDEFINIDOS[1].consignas, db);
  });
});

afterAll(async () => {
  await e?.parar();
});

async function html(ruta: string, cookie?: string): Promise<string> {
  const r = await e.pedir(ruta, { cookie });
  expect(r.status, `GET ${ruta}${cookie ? ` (${cookie})` : ""}`).toBe(200);
  return r.text();
}

/** Un cultivo entero: sus subpáginas, una detrás de otra (`consulta` con su `?`). */
async function cultivoEntero(id: number, consulta = ""): Promise<string> {
  let todo = "";
  for (const p of PAGINAS_CULTIVO) todo += await html(`${rutaPaginaCultivo(id, p.id)}${consulta}`);
  return todo;
}

/**
 * El panel de una estación entero: sus cinco subpáginas, una detrás de otra (`consulta`
 * con su `?`). Para lo que no importa en cuál de ellas esté.
 */
async function panelEntero(id: number, consulta = "", cookie?: string): Promise<string> {
  let todo = "";
  for (const p of PAGINAS_ESTACION) todo += await html(`${rutaPagina(id, p.id)}${consulta}`, cookie);
  return todo;
}

describe("web contra el simulador", () => {
  it("GET /api/salud responde 200 con las migraciones aplicadas y las dos estaciones", async () => {
    const r = await e.pedir("/api/salud");
    expect(r.status).toBe(200);
    const cuerpo = (await r.json()) as { ok: boolean; estaciones: number; copia: { configuradas: boolean } };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.estaciones).toBe(2);
    // Sin SETOPS_COPIAS_DIR no hay copias programadas.
    expect(cuerpo.copia).toEqual({ configuradas: false, ultima: null, ok: null, error: null });
  });

  it("la portada lista las estaciones con su nombre y conectadas", async () => {
    const pagina = await html("/estaciones");
    for (const nombre of ["caja1", "caja2"]) {
      const tarjeta = new RegExp(`<li[^>]*data-estacion="${nombre}"[\\s\\S]*?</li>\\s*(?=<li[^>]*data-estacion|</ul>)`);
      const trozo = tarjeta.exec(pagina)?.[0];
      expect(trozo, `tarjeta de ${nombre}`).toBeDefined();
      expect(trozo).toContain(`>${nombre}</a>`);
      expect(trozo).toContain('data-conexion="conectada"');
      expect(trozo).toContain(">conectada<");
    }
    // Cada tarjeta lleva sus salidas, cada una con su frase.
    expect(pagina.match(/data-salida="ventilador"[^>]*>[\s\S]*?<span class="detalle">[A-Z][^<]{15,}</g)).toHaveLength(2);
    // Resumen de todas las estaciones encima de las tarjetas.
    expect(pagina).toMatch(/<p class="resumen-portada"[^>]*>2 estaciones, 2 conectadas · \d+ alertas? activas? · \d+ cultivos? en curso<\/p>/);
  });

  it("la portada sin cookie va en día a día y con ?vista=profundo añade el resto, con la franja", async () => {
    const macs = [e.estaciones.caja1.sim.estacion.info().mac, e.estaciones.caja2.sim.estacion.info().mac];
    const diario = await html("/estaciones");
    expect(diario).toContain('data-vista="diario"');
    for (const mac of macs) expect(diario).not.toContain(mac);
    expect(diario).not.toContain("VPD");
    expect(diario).not.toContain("/exportar.csv");
    expect(diario).not.toContain("franja-vista");
    expect(diario).toContain('class="pie-profundidad"');
    // El conmutador de la cabecera, sin JavaScript: dos botones de envío.
    const conmutador = /<form[^>]*class="conmutador-vista"[\s\S]*?<\/form>/.exec(diario)?.[0] ?? "";
    expect([...conmutador.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)</g)].map((m) => [m[2], m[1]])).toEqual([
      ["Día a día", "true"],
      ["En profundidad", "false"],
    ]);

    const profundo = await html("/estaciones?vista=profundo");
    for (const mac of macs) expect(profundo).toContain(mac);
    expect(profundo).toContain("<dt>VPD<");
    expect(profundo).toContain("/exportar.csv");
    // Quitar una estación ya no está en la portada: está en su panel, en profundidad.
    expect(profundo).not.toContain("Quitar de la lista");
    expect(profundo).not.toContain("/quitar");
    // React separa los trozos de texto con <!-- --> en el HTML.
    const franja = /<p class="franja-vista"[^>]*>([\s\S]*?)<\/p>/.exec(profundo)?.[1].replace(/<!-- -->/g, "");
    expect(franja).toBe('Viendo esta página en profundidad · <a href="/estaciones">Volver a la vista día a día</a>');
    expect(profundo).not.toContain('class="pie-profundidad"');
    // La URL no cambia la cookie: la siguiente petición sin parámetro vuelve a día a día.
    expect(await html("/estaciones")).not.toContain(macs[0]);
  });

  it("el panel sin cookie va en día a día: pausa, cultivo, tres gráficas y pocos eventos, sin configuración", async () => {
    const { id } = e.estaciones.caja1;
    const pagina = await panelEntero(id);
    expect(pagina).toContain("<h1>caja1</h1>");
    expect(pagina).toContain("<title>caja1 · Estaciones · setops</title>");
    expect(pagina).toContain("<title>Histórico · caja1 · Estaciones · setops</title>");
    expect(pagina).toContain('<dl class="medidas">');
    expect(pagina).toContain('<section id="pausa">');
    expect(pagina).toContain(">Pausar 10 min</button>");
    expect(pagina).toContain('<section id="servicio">');
    expect(pagina).toContain('<section id="cultivo">');
    expect(pagina).toContain('data-cultivo="Gírgola de prueba"');
    expect(pagina).toContain(`href="/cultivos/${cultivoId}#anotar"`);

    expect(pagina.match(/<figure class="grafica [^"]*"/g) ?? []).toHaveLength(3);
    expect(pagina).not.toContain("Déficit de presión de vapor");
    expect((pagina.match(/<tr[^>]*data-evento="/g) ?? []).length).toBeLessThanOrEqual(5);
    for (const id of ["consignas", "instalacion", "firmware", "nombre", "prueba", "alertas", "quitar"]) {
      expect(pagina, id).not.toContain(`id="${id}"`);
    }
    expect(pagina).not.toContain('class="rangos"');
    expect(pagina).not.toContain("exportar.csv");
    // Las pestañas de cada mitad de la estación: control, y mantenimiento y configuración.
    const pestanas = (h: string) =>
      [...(/<nav class="nav-lateral"[^>]*>([\s\S]*?)<\/nav>/.exec(h)?.[1] ?? "").matchAll(/<li data-pagina="[^"]+"><a[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(pestanas(await html(`/estaciones/${id}`))).toEqual([`/estaciones/${id}`, `/estaciones/${id}/historico`]);
    expect(pestanas(await html(`/estaciones/${id}/registro`))).toEqual([
      `/estaciones/${id}/mantenimiento`,
      `/estaciones/${id}/configuracion?vista=profundo`,
      `/estaciones/${id}/registro`,
    ]);
    // Y la barra lateral de la web las separa en dos grupos.
    const barra = /<nav class="navegacion"[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1] ?? "";
    expect(barra).toMatch(new RegExp(`data-grupo-nav="estaciones"[\\s\\S]*href="/estaciones/${id}"[\\s\\S]*data-grupo-nav="mantenimiento"[\\s\\S]*href="/estaciones/${id}/mantenimiento"`));
    // `?rango=` no cuenta en día a día: siguen las 24 h, sin selector.
    const conRango = await html(`/estaciones/${id}/historico?rango=7d`);
    expect(conRango).not.toContain('class="rangos"');
    expect(conRango.match(/<figure class="grafica [^"]*"/g) ?? []).toHaveLength(3);
    // El pie de cada subpágina lleva a lo suyo de profundidad con `?vista=profundo#<id>`.
    const pies = [...pagina.matchAll(/<p class="pie-profundidad"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1]).join("");
    for (const ancla of ["consignas", "instalacion", "firmware", "historico", "quitar"] as const) {
      expect(pies).toContain(`href="${rutaSeccion(id, ancla)}?vista=profundo#${ancla}"`);
    }
  });

  it("el panel en profundidad muestra humedad, CO₂ y temperatura con valores, las cuatro gráficas y el índice", async () => {
    const { id } = e.estaciones.caja1;
    const pagina = await panelEntero(id, "?vista=profundo");
    expect(pagina).toContain("<h1>caja1</h1>");
    // Todo lo del día a día sigue, y además el resto, agrupado y con su índice de anclas.
    for (const seccion of ["ahora", "pausa", "servicio", "cultivo", "historico", "consignas", "nombre", "instalacion", "prueba", "firmware", "eventos", "alertas", "quitar"]) {
      expect(pagina, seccion).toMatch(new RegExp(`<section id="${seccion}"`));
    }
    // Desde el control, los botones que abren una sección en el panel derecho.
    expect(pagina).toContain(`href="/estaciones/${id}?vista=profundo&amp;panel=consignas"`);
    const conPanel = await html(`/estaciones/${id}?panel=consignas`);
    expect(conPanel).toMatch(/<aside class="panel-derecho"[^>]*data-panel="consignas"/);
    expect(pagina).toContain(`href="/estaciones/${id}/quitar"`);
    expect(pagina).toContain('data-vista-forzada="profundo"');
    expect(pagina).toContain('data-conexion="conectada"');

    const medidas = /<dl class="medidas">([\s\S]*?)<\/dl>/.exec(pagina)?.[1] ?? "";
    for (const medida of ["Humedad", "CO₂", "Temperatura"]) {
      const dd = new RegExp(`<dt>${medida}</dt><dd>([^<]*)<`).exec(medidas)?.[1];
      expect(dd, `valor de ${medida}`).toBeDefined();
      // Un número (con coma decimal en es-ES), no la raya de «sin dato».
      expect(dd).toMatch(/^\d[\d.]*(,\d+)?$/);
    }
    // Junto a cada medida, su estado frente a la consigna en texto y su objetivo.
    const bloques = [...medidas.matchAll(/<div data-medida="([^"]+)">([\s\S]*?)<\/div>/g)];
    expect(bloques.map((b) => b[1])).toEqual(["humedad", "co2", "temperatura"]);
    for (const [, magnitud, bloque] of bloques) {
      expect(bloque, `estado de ${magnitud}`).toMatch(/class="frente-consigna[^"]*">(en consigna|por debajo|por encima)</);
      expect(bloque, `objetivo de ${magnitud}`).toMatch(/class="objetivo-medida">(objetivo \d[\d,]* ± \d[\d,]* (%|°C)|máx\. \d+ ppm)</);
    }
    // Cada salida dice qué hace y por qué con una frase, no con el motivo de dos palabras.
    const salidas = [...pagina.matchAll(/data-salida="([^"]+)"[^>]*>[\s\S]*?<span class="detalle">([^<]+)</g)];
    expect(salidas.map((s) => s[1])).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    for (const [, id, frase] of salidas) expect(frase, `frase de ${id}`).toMatch(/^[A-ZÁÉÍÓÚ].{15,}/);

    const graficas = pagina.match(/<figure class="grafica [^"]*"/g) ?? [];
    expect(graficas).toHaveLength(4);
    for (const titulo of ["Humedad relativa", "CO₂", "Temperatura", "Déficit de presión de vapor"]) {
      expect(pagina).toContain(`<span class="titulo-grafica">${titulo}</span>`);
    }
    // La estación sana no tiene avisos. El de condensación sí puede salir: el simulador
    // pasa ratos por encima del 94 % de humedad, con el rocío a menos de 1 °C.
    const avisos = /<ul class="avisos"[^>]*>([\s\S]*?)<\/ul>/.exec(pagina)?.[1] ?? "";
    const textos = [...avisos.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((m) => m[1]);
    expect(textos.filter((t) => !t.startsWith("Riesgo de condensación"))).toEqual([]);
  });

  it("el panel ofrece los ajustes de la instalación leídos de la estación y la calibración del CO₂", async () => {
    const pagina = await panelEntero(e.estaciones.caja2.id, "?vista=profundo");
    const seccion = /<section id="instalacion">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    expect(seccion).toContain("Ajustes de la instalación");
    // caja2 no lleva calentador: la casilla sale sin marcar.
    const casilla = /<input[^>]*id="ajuste-calentador"[^>]*>/.exec(seccion)?.[0] ?? "";
    expect(casilla).toContain('type="checkbox"');
    expect(casilla).not.toContain("checked");
    expect(/<input[^>]*id="ajuste-altitud"[^>]*>/.exec(seccion)?.[0]).toContain('value="0"');
    expect(seccion).toContain("Calibrar el sensor de CO₂");
    expect(seccion).not.toContain("data-sin-capacidad");
    // Los ajustes se mandan a la placa; los pasos de la calibración van plegados.
    expect(seccion).toMatch(/<button type="submit"[^>]*>Aplicar a la estación<\/button>/);
    expect(seccion).toMatch(/<details class="pasos-calibracion-plegados" data-pasos-calibracion="true">/);
  });

  it("el formulario de consignas pliega las salvaguardas y separa los perfiles propios", async () => {
    const pagina = await panelEntero(e.estaciones.caja1.id, "?vista=profundo");
    const seccion = /<section id="consignas">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    const salvaguardas = /<details class="salvaguardas"[^>]*>[\s\S]*?<\/details>/.exec(seccion)?.[0] ?? "";
    expect(salvaguardas).toContain('name="tiempos_maximos.pausa_s"');
    expect(salvaguardas).not.toMatch(/^<details[^>]* open/);
    const aplicar = /<form[^>]*data-formulario="aplicar"[\s\S]*?<\/form>/.exec(seccion)?.[0] ?? "";
    const perfil = /<form[^>]*data-formulario="perfil"[\s\S]*?<\/form>/.exec(seccion)?.[0] ?? "";
    expect(aplicar).toContain("Aplicar a la estación");
    expect(aplicar).toContain("El formulario muestra las consignas en uso.");
    expect(aplicar).not.toContain('name="nombre_perfil"');
    expect(perfil).toContain('name="nombre_perfil"');
    expect(perfil).not.toContain('name="tiempos_maximos.');
  });

  it("el panel ofrece cambiar el nombre y, con un firmware sin la capacidad, explica el portal", async () => {
    const conCapacidad = await panelEntero(e.estaciones.caja1.id, "?vista=profundo");
    const seccion = /<section id="nombre">([\s\S]*?)<\/section>/.exec(conCapacidad)?.[1] ?? "";
    expect(seccion).toContain("Nombre de la estación");
    expect(/<input[^>]*id="nombre-estacion"[^>]*>/.exec(seccion)?.[0]).toContain('value="caja1"');
    expect(seccion).toContain("setops-caja1.local");

    const sinCapacidad = await panelEntero(e.estaciones.caja2.id, "?vista=profundo");
    const otra = /<section id="nombre">([\s\S]*?)<\/section>/.exec(sinCapacidad)?.[1] ?? "";
    expect(otra).toContain('data-sin-capacidad="nombre"');
    expect(otra).toContain("BOOT");
    expect(otra).not.toContain('id="nombre-estacion"');
  });

  it("el panel pide el token solo en la estación que lo exige, y no lo enseña", async () => {
    const conToken = await panelEntero(e.estaciones.caja2.id, "?vista=profundo");
    const seccion = /<section id="token">([\s\S]*?)<\/section>/.exec(conToken)?.[1] ?? "";
    expect(seccion).toContain("Token de la estación");
    expect(seccion).toContain('data-tiene-token="no"');
    expect(seccion).toContain("la web no tiene ninguno guardado");
    expect(/<input[^>]*id="token-estacion"[^>]*>/.exec(seccion)?.[0]).toContain('type="password"');
    expect(conToken).not.toContain("clave-de-la-caja2");
    // Verla no necesita token: el panel sigue mostrando sus consignas y sus ajustes.
    expect(conToken).toContain('<section id="consignas">');
    expect(conToken).toContain('id="ajuste-altitud"');

    const sinToken = await panelEntero(e.estaciones.caja1.id, "?vista=profundo");
    expect(sinToken).not.toContain('<section id="token">');
    expect(conToken).toContain('<section id="token">');
  });

  it("con el SHT45 en fallo, el panel y la portada avisan", async () => {
    const { id } = e.estaciones.caja2;
    const panel = await html(`/estaciones/${id}`);
    const avisos = /<ul class="avisos" aria-label="Avisos">([\s\S]*?)<\/ul>/.exec(panel)?.[1];
    expect(avisos, "lista de avisos del panel").toBeDefined();
    expect(avisos).toContain("SHT45: El SHT45 no responde en 0x44");
    // Sin SHT45 no hay humedad ni temperatura que mostrar.
    expect(panel).toMatch(/<dt>Humedad<\/dt><dd>—</);

    const portada = await html("/estaciones");
    expect(portada).toContain("SHT45: El SHT45 no responde en 0x44");
  });

  it("el panel ofrece pausar la caja y, en pausa, lo dice y ofrece reanudar", async () => {
    const { id, sim } = e.estaciones.caja1;
    const seccion = (pagina: string) => /<section id="pausa">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    const antes = seccion(await html(`/estaciones/${id}`));
    expect(antes).toContain("Pausar la caja");
    expect(antes).toContain('data-pausa="no"');
    for (const minutos of [10, 20, 30]) expect(antes).toContain(`>Pausar ${minutos} min</button>`);
    expect(antes).not.toContain("Reanudar");

    sim.estacion.pausar(600);
    try {
      // El panel lo enseña en cuanto el recolector vuelve a sondear (cada 10 s).
      let pagina = "";
      for (let i = 0; i < 30 && !seccion(pagina).includes('data-pausa="activa"'); i++) {
        await new Promise((ok) => setTimeout(ok, 1000));
        pagina = await html(`/estaciones/${id}`);
      }
      expect(seccion(pagina)).toContain('data-pausa="activa"');
      expect(seccion(pagina)).toContain("La caja está en pausa:");
      expect(seccion(pagina)).toMatch(/<button[^>]*name="reanudar"[^>]*>Reanudar<\/button>/);
      expect(pagina).toContain("En pausa de mantenimiento: todo apagado");
      expect(pagina).toContain('<span class="detalle">Parado por la pausa de mantenimiento');
      expect(pagina).not.toContain('<span class="estado">encendido</span>');
    } finally {
      sim.estacion.reanudar();
    }
  }, 60_000);

  it("una caja fuera de servicio se ve en el panel y en la portada, sigue midiendo y se puede reactivar", async () => {
    const { id, sim } = e.estaciones.caja1;
    const seccion = (pagina: string) => /<section id="servicio">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    const antes = await html(`/estaciones/${id}`);
    expect(seccion(antes)).toContain('data-servicio="en-servicio"');
    expect(seccion(antes)).toMatch(/Estado: <strong>En servicio<\/strong>/);
    expect(seccion(antes)).toContain(">Poner fuera de servicio…</button>");
    expect(antes).not.toContain("insignia-servicio");

    sim.estacion.cambiarServicio(true);
    try {
      // El panel lo enseña en cuanto el recolector vuelve a sondear (cada 10 s).
      let pagina = "";
      for (let i = 0; i < 30 && !seccion(pagina).includes('data-servicio="fuera"'); i++) {
        await new Promise((ok) => setTimeout(ok, 1000));
        pagina = await html(`/estaciones/${id}`);
      }
      expect(seccion(pagina)).toContain('data-servicio="fuera"');
      expect(seccion(pagina)).toMatch(/Estado: <strong>Fuera de servicio<\/strong>/);
      expect(seccion(pagina)).toContain(">Poner en servicio…</button>");
      // En la cabecera, con texto; todo apagado con su motivo; y las medidas siguen.
      expect(pagina).toMatch(/<h1>caja1<\/h1><span class="insignia insignia-aviso insignia-servicio"[^>]*>Fuera de servicio<\/span>/);
      expect(pagina.match(/<span class="detalle">Fuera de servicio: la caja no regula nada/g)).toHaveLength(4);
      expect(pagina).not.toContain('<span class="estado">encendido</span>');
      expect(pagina).toMatch(/<dt>Humedad<\/dt><dd>\d/);
      // Ni pausa ni prueba mientras dure.
      expect(/<section id="pausa">([\s\S]*?)<\/section>/.exec(pagina)?.[1]).not.toContain("<form");
      // La prueba de salidas está en profundidad.
      expect(await panelEntero(id, "?vista=profundo")).toContain("caja fuera de servicio");

      const portada = await html("/estaciones");
      const tarjeta = /<li[^>]*data-estacion="caja1"[\s\S]*?<\/li>\s*(?=<li[^>]*data-estacion|<\/ul>)/.exec(portada)?.[0] ?? "";
      expect(tarjeta).toContain('<span class="insignia insignia-aviso insignia-servicio" data-servicio="fuera">Fuera de servicio</span>');
      expect(portada).toContain(`href="/estaciones/${id}#servicio"`);
      expect(portada).toMatch(/<p class="resumen-portada"[^>]*>2 estaciones, 2 conectadas, 1 fuera de servicio · /);
      // La otra caja no lleva la etiqueta.
      expect(portada.match(/<span class="insignia insignia-aviso insignia-servicio"/g)).toHaveLength(1);
    } finally {
      sim.estacion.cambiarServicio(false);
    }
  }, 60_000);

  it("el panel ofrece probar las salidas, con su advertencia, la contraseña y el nivel de cada pin", async () => {
    const { id } = e.estaciones.caja1;
    const seccion = /<section id="prueba"[^>]*>([\s\S]*?)<\/section>/.exec(await panelEntero(id, "?vista=profundo"))?.[1] ?? "";
    expect(seccion).toContain("Probar las salidas");
    expect(seccion).toContain("Enciende la salida de verdad y sin mirar los sensores.");
    expect(seccion).toMatch(/<input id="prueba-clave"[^>]*type="password"/);
    for (const salida of ["atomizador_a", "atomizador_b", "ventilador", "calentador"]) {
      expect(seccion).toContain(`data-salida="${salida}"`);
      expect(seccion).toContain(`value="${salida}:encender"`);
      expect(seccion).toContain(`value="${salida}:parpadear"`);
    }
    expect(seccion).toContain("GPIO 27");
    expect(seccion).toMatch(/data-nivel="(alto|bajo)"/);
    expect(seccion).toContain("revisa COM y NO");
  });

  it("en el panel, los enlaces de rango conservan ?vista= y el histórico lleva su ancla", async () => {
    const { id } = e.estaciones.caja1;
    const pagina = await html(`/estaciones/${id}/historico?rango=7d&vista=profundo`);
    const historico = /<section id="historico">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    const rangos = /<nav class="rangos"[^>]*>([\s\S]*?)<\/nav>/.exec(historico)?.[1] ?? "";
    const enlaces = [...rangos.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    expect(enlaces).toEqual(
      ["24h", "7d", "30d", "90d", "1a"].map((r) => `/estaciones/${id}/historico?rango=${r}&vista=profundo`),
    );
    expect(rangos).toMatch(/<a[^>]*aria-current="page"[^>]*>7 días</);
    // La franja para volver al día a día conserva el periodo.
    expect(pagina).toContain(`<a href="/estaciones/${id}/historico?rango=7d">Volver a la vista día a día</a>`);
  });

  it("eventos y quitar llevan las migas hasta el panel y el nombre de la estación en el título", async () => {
    const { id } = e.estaciones.caja1;
    const migas = (pagina: string) =>
      (/<nav class="migas"[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1] ?? "").replace(/<[^>]+>/g, "|").split("|").filter(Boolean);
    const eventos = await html(`/estaciones/${id}/eventos`);
    expect(migas(eventos)).toEqual(["Estaciones", "caja1", "Eventos"]);
    expect(eventos).toContain("<title>Eventos · caja1 · Estaciones · setops</title>");
    const quitar = await html(`/estaciones/${id}/quitar`);
    expect(migas(quitar)).toEqual(["Estaciones", "caja1", "Quitar"]);
    expect(quitar).toContain("<title>Quitar · caja1 · Estaciones · setops</title>");
    // «Cancelar» vuelve al panel, a la zona de peligro de la que se viene.
    expect(quitar).toMatch(new RegExp(`<a[^>]*href="/estaciones/${id}/configuracion\\?vista=profundo#quitar"[^>]*>Cancelar</a>`));
    expect(migas(await html(`/estaciones/${id}`))).toEqual(["Estaciones", "caja1"]);
  });

  it("la página de recetas lista las predefinidas y el alta de cultivos las ofrece", async () => {
    const recetas = await html("/recetas");
    expect(recetas).toContain('data-receta="Gírgola"');
    expect(recetas).toContain('name="fase_nombre_0"');
    // Con un cultivo en curso, el alta está en profundidad, y es allí adonde lleva la receta.
    expect(recetas).toContain('href="/cultivos?vista=profundo#nuevo"');
    const cultivos = await html("/cultivos?vista=profundo");
    expect(cultivos).toContain('href="/recetas"');
    expect(cultivos).toMatch(/<select[^>]*name="receta"[\s\S]*?predefinida:girgola/);
  });

  it("/cultivos en día a día: los en curso con su fase, un botón al asistente y el alta rápida en profundidad", async () => {
    const diario = await html("/cultivos");
    expect(diario).toMatch(/<tr[^>]*data-cultivo="Gírgola de prueba"[\s\S]*?<span data-fase="true">Fase: <strong>Inicio<\/strong>\.<\/span>/);
    expect(diario).not.toContain('<section id="nuevo">');
    expect(diario).toMatch(/<a class="boton" data-empezar-cultivo="true" href="\/cultivos\/nuevo">Empezar un cultivo<\/a>/);
    expect(diario).toMatch(/<a data-alta-rapida="true" href="\/cultivos\?vista=profundo#nuevo">Alta rápida<\/a>/);
    expect(diario).toContain('class="pie-profundidad"');
    const profundo = await html("/cultivos?vista=profundo");
    expect(profundo).toContain('<section id="nuevo">');
    expect(profundo).toContain("data-fase");
    expect(profundo).toContain("cultivos.csv");
    // El panel de caja2, sin cultivo, lleva al alta en profundidad con la estación elegida.
    const panel = await html(`/estaciones/${e.estaciones.caja2.id}`);
    expect(panel).toContain(`href="/cultivos?estacion=${e.estaciones.caja2.id}&amp;vista=profundo#nuevo"`);
  });

  it("el asistente de /cultivos/nuevo va paso a paso con formularios GET, y el informe de un cultivo se abre", async () => {
    const que = await html("/cultivos/nuevo");
    expect(que).toContain('data-asistente="que"');
    expect(que).toMatch(/<form [^>]*data-formulario="asistente-que" action="\/cultivos\/nuevo" method="get"/);
    // «Siguiente» desde «Qué» con el nombre vacío: llega a «Cómo» con el nombre propuesto y la receta de la especie.
    const como = await html("/cultivos/nuevo?especie=Pleurotus+ostreatus&nombre=&inicio=2026-12-01&paso=como");
    expect(como).toContain('data-asistente="como"');
    expect(como).toMatch(/<input type="hidden" name="nombre" value="Gírgola, lote \d+"\/>/);
    expect(como).toContain('data-vista-previa-asistente="predefinida:girgola"');
    // caja1 tiene ya un cultivo que manda: se dice antes de empezar.
    const donde = await html("/cultivos/nuevo?nombre=E2E&inicio=2026-12-01&receta=predefinida%3Agirgola&paso=donde");
    expect(donde).toContain('data-asistente="donde"');
    expect(donde).toMatch(/data-caja="caja1"[\s\S]*?Comparte caja con «Gírgola de prueba», que manda/);
    const resumen = await html(`/cultivos/nuevo?nombre=E2E&inicio=2026-12-01&receta=&estacion=${e.estaciones.caja2.id}&marca_gastos=1&paso=resumen`);
    expect(resumen).toContain('data-asistente="resumen"');
    expect(resumen).toContain('data-formulario="asistente-alta"');
    const informe = await html(`/cultivos/${cultivoId}/informe`);
    expect(informe).toContain(`data-informe="${cultivoId}"`);
    expect(informe).toContain("data-provisional");
  });

  it("un cultivo sin cookie va en día a día y con ?vista=profundo tiene todo", async () => {
    const diario = await cultivoEntero(cultivoId);
    expect(diario).toContain('<section id="anotar">');
    expect(diario).toContain('name="tipo"');
    expect(diario).toContain('<section id="programadas">');
    expect(diario).toContain('data-estado="pendiente"');
    // La línea de vida sale en los dos modos, con su tabla cronológica y sus enlaces.
    expect(diario).toContain('<section id="vida"');
    expect(diario).toContain(`data-linea-de-vida="${cultivoId}"`);
    expect(diario).toMatch(/data-banda="fases"[\s\S]*data-banda="cajas"[\s\S]*data-banda="cosecha"[\s\S]*data-banda="clima-humedad"/);
    expect(diario).toMatch(/<details[^>]*data-tabla-vida[\s\S]*?<tr data-dia="\d{4}-\d{2}-\d{2}"/);
    expect(diario).toMatch(new RegExp(`href="/graficas\\?c=${cultivoId}&amp;m=[^"]*&amp;r=libre&amp;desde=`));
    expect(diario).not.toContain('id="clima"');
    expect(diario).not.toContain("Cerrar el cultivo");
    expect(diario).not.toContain("Editar los datos del cultivo");
    expect(diario).toContain(`href="/cultivos/${cultivoId}/rendimiento?vista=profundo#clima"`);
    // La pestaña de Ajustes, que en día a día no tiene nada, se abre en profundidad.
    expect(diario).toContain(`href="/cultivos/${cultivoId}/ajustes?vista=profundo"`);
    const profundo = await cultivoEntero(cultivoId, "?vista=profundo");
    for (const id of ["resumen", "anotar", "tareas", "caja", "programadas", "clima", "diario", "cerrar", "editar", "borrar"]) {
      expect(profundo, id).toContain(`<section id="${id}"`);
    }
    expect(profundo).toContain("Cerrar el cultivo");
    expect(profundo).toContain("Clima del cultivo");
    expect(profundo).toContain('data-vista-forzada="profundo"');
  });

  describe("las pantallas con modo, en día a día y en profundidad, por cookie y por ?vista=", () => {
    /** Las cuatro pantallas de consulta (el panel, de las dos estaciones). */
    const pantallas = () => [
      { nombre: "estaciones", ruta: "/estaciones" },
      // Del panel, la subpágina que más cambia entre modos: el registro.
      { nombre: "registro de caja1", ruta: `/estaciones/${e.estaciones.caja1.id}/registro` },
      { nombre: "registro de caja2", ruta: `/estaciones/${e.estaciones.caja2.id}/registro` },
      { nombre: "cultivos", ruta: "/cultivos" },
      // De un cultivo, la subpágina que más cambia entre modos: rendimiento y clima.
      { nombre: "el rendimiento de un cultivo", ruta: `/cultivos/${cultivoId}/rendimiento` },
    ];
    const cookie = (vista: "diario" | "profundo") => `setops_vista=${vista}`;
    const conVista = (ruta: string, vista: "diario" | "profundo") => `${ruta}${ruta.includes("?") ? "&" : "?"}vista=${vista}`;

    /**
     * Lo que se compara entre modos: los `id` de las secciones, los cultivos que se listan
     * («cultivo:Gírgola de prueba») y, en la portada, los atributos `data-*` de cada tarjeta
     * («caja1:data-identidad»): ni la portada ni /cultivos tienen secciones con `id` en día a día.
     */
    function marcas(pagina: string): string[] {
      const secciones = [...pagina.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => `#${m[1]}`);
      const tarjetas = [...pagina.matchAll(/<li[^>]*data-estacion="([^"]+)"[^>]*>([\s\S]*?)<\/li>\s*(?=<li[^>]*data-estacion|<\/ul>)/g)].flatMap(
        (m) => [...new Set([...m[2].matchAll(/\s(data-[a-z-]+)=/g)].map((d) => `${m[1]}:${d[1]}`))],
      );
      const cultivos = [...pagina.matchAll(/<tr[^>]*\sdata-cultivo="([^"]+)"/g)].map((m) => `cultivo:${m[1]}`);
      return [...new Set([...secciones, ...cultivos, ...tarjetas])].sort();
    }
    const vistaDelHtml = (pagina: string) => /<html[^>]*\sdata-vista="([^"]+)"/.exec(pagina)?.[1];

    it("la cookie y el parámetro dan el mismo modo, y la franja sale solo si la URL contradice la cookie", async () => {
      for (const { nombre, ruta } of pantallas()) {
        const diarioCookie = await html(ruta, cookie("diario"));
        const profundoCookie = await html(ruta, cookie("profundo"));
        const diarioUrl = await html(conVista(ruta, "diario"));
        const profundoUrl = await html(conVista(ruta, "profundo"));
        // `?vista=` manda sobre la cookie, solo en esa petición.
        const cruzada = await html(conVista(ruta, "diario"), cookie("profundo"));

        expect(marcas(diarioCookie), `${nombre}: diario por cookie y por URL`).toEqual(marcas(diarioUrl));
        expect(marcas(profundoCookie), `${nombre}: profundo por cookie y por URL`).toEqual(marcas(profundoUrl));
        expect(marcas(cruzada), `${nombre}: la URL manda sobre la cookie`).toEqual(marcas(diarioUrl));

        // `data-vista` de <html> es la preferencia guardada, no el modo de la URL.
        expect(vistaDelHtml(diarioCookie), nombre).toBe("diario");
        expect(vistaDelHtml(profundoCookie), nombre).toBe("profundo");
        expect(vistaDelHtml(profundoUrl), nombre).toBe("diario");
        expect(vistaDelHtml(cruzada), nombre).toBe("profundo");

        for (const sinFranja of [diarioCookie, profundoCookie, diarioUrl]) expect(sinFranja, nombre).not.toContain("franja-vista");
        expect(profundoUrl, nombre).toContain('data-vista-forzada="profundo"');
        expect(cruzada, nombre).toContain('data-vista-forzada="diario"');
      }
    });

    it("el modo en profundidad contiene todo lo del día a día, más lo añadido", async () => {
      for (const { nombre, ruta } of pantallas()) {
        const diario = marcas(await html(ruta, cookie("diario")));
        const profundo = marcas(await html(ruta, cookie("profundo")));
        expect(diario.length, `${nombre}: el día a día no está vacío`).toBeGreaterThan(0);
        expect(profundo, `${nombre}: lo del día a día sigue en profundidad`).toEqual(expect.arrayContaining(diario));
        expect(profundo.length, `${nombre}: profundidad añade algo`).toBeGreaterThan(diario.length);
      }
    });

    it("en día a día, ninguna ayuda larga; y en ningún modo, nombres de variables de entorno", async () => {
      for (const { nombre, ruta } of pantallas()) {
        const diario = await html(ruta, cookie("diario"));
        const ayudas = [...diario.matchAll(/<p class="ayuda-seccion"[^>]*>([\s\S]*?)<\/p>/g)].map((m) =>
          m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
        );
        for (const a of ayudas) expect(a.length, `${nombre}: «${a.slice(0, 60)}…»`).toBeLessThanOrEqual(200);
        for (const vista of ["diario", "profundo"] as const) {
          expect(await html(ruta, cookie(vista)), `${nombre} en ${vista}`).not.toMatch(/SETOPS_[A-Z_]+/);
        }
      }
      // Fuera de las pantallas con modo, tampoco; solo en /sistema.
      for (const ruta of ["/recetas", "/especies", "/cableado", "/informes", `/estaciones/${e.estaciones.caja1.id}/eventos`]) {
        expect(await html(ruta), ruta).not.toMatch(/SETOPS_[A-Z_]+/);
      }
      expect(await html("/sistema")).toMatch(/SETOPS_RETENCION_DIAS/);
    });
  });

  it("/graficas explora las dos cajas, el histórico enlaza a ella y lo que se ve se exporta a CSV", async () => {
    const { id } = e.estaciones.caja1;
    // Desde el histórico de la estación, con su caja y su rango puestos.
    const historico = await html(`/estaciones/${id}/historico?rango=7d&vista=profundo`);
    expect(historico).toContain(`href="/graficas?e=${id}&amp;m=humedad,temperatura,co2&amp;r=7d"`);
    // Sin los comentarios con los que React separa los trozos de texto.
    const pagina = (await html(`/graficas?e=${e.estaciones.caja1.id},${e.estaciones.caja2.id}&m=humedad,vpd&r=24h`)).replaceAll("<!-- -->", "");
    expect(pagina).toContain("<h1>Gráficas</h1>");
    expect(pagina).toMatch(/<a[^>]*aria-current="page"[^>]*>[\s\S]*?<span class="texto-nav">Gráficas</);
    expect([...pagina.matchAll(/<figure class="grafica grafica-explorador" data-magnitud="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "humedad",
      "vpd",
    ]);
    // Una línea por caja en cada gráfica, y los pasos para acercar con teclado.
    expect(pagina).toContain("caja1 (línea continua, círculos)");
    expect(pagina).toContain("caja2 (línea discontinua, cuadrados)");
    expect(pagina).toMatch(/<a href="\/graficas\?[^"]*&amp;z=\d+-\d+">Acercar/);
    expect(pagina).not.toMatch(/SETOPS_[A-Z_]+/);
    const csv = await e.pedir(`/graficas/exportar.csv?e=${id}&m=humedad,vpd&r=24h`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect((await csv.text()).split("\n")[0]).toBe("fecha_hora,estacion,humedad_pct,vpd_kpa");
  });

  it("la cabecera marca la sección actual y la portada no lleva administración", async () => {
    const actual = (pagina: string) =>
      /<nav class="navegacion"[^>]*>([\s\S]*?)<\/nav>/
        .exec(pagina)?.[1]
        .match(/<a[^>]*aria-current="page"[^>]*>[\s\S]*?<span class="texto-nav">([^<]*)</)?.[1];
    const portada = await html("/estaciones");
    // Cada entrada lleva su icono, y el botón de plegar la barra está junto a la marca.
    expect(portada).toMatch(/<svg class="icono-nav" data-icono="panel"/);
    expect(portada).toMatch(/<form[^>]*class="plegar-barra"/);
    expect(actual(portada)).toBe("Todas");
    expect(actual(await html("/"))).toBe("Panel");
    expect(portada).not.toContain("Copia de seguridad");
    expect(portada).not.toContain("Añadir una estación");
    expect(portada).not.toMatch(/SETOPS_[A-Z_]+/);
    // Lema y conmutador de tema, al pie de la barra lateral.
    expect(portada).toMatch(/<div class="cabecera-pie">[\s\S]*class="conmutador-tema"[\s\S]*class="lema"/);
    expect(actual(await html("/recetas"))).toBe("Recetas");
    expect(actual(await html("/especies"))).toBe("Especies");
    expect(actual(await html("/cableado"))).toBe("Sistema");
    // El panel de inicio: los cultivos en marcha, con su caja.
    const panel = await html("/");
    expect(panel).toContain("<h1>Cultivos en marcha</h1>");
    expect(panel).toMatch(/<li class="cultivo-en-marcha" data-cultivo="Gírgola de prueba"/);
    expect(panel).not.toContain("Añadir una estación");
  });

  it("/pared va sin barra lateral, con una columna por caja, y el panel la enlaza con una carga completa", async () => {
    const pared = await html("/pared");
    expect(pared).toContain('class="sin-barra"');
    expect(pared).not.toContain('<nav class="navegacion"');
    expect(pared).not.toContain('class="cabecera"');
    expect(pared).toContain('data-tema-pared="oscuro"');
    expect(pared.match(/<section class="pared-caja"/g)?.length).toBe(2);
    expect(pared).toContain('data-pantalla-completa');
    // La barra sigue en el resto de páginas, y el enlace del panel es un <a> normal.
    const panel = await html("/");
    expect(panel).toContain('<nav class="navegacion"');
    expect(panel).toMatch(/<a href="\/pared" class="enlace-panel" data-enlace-pared="true">Vista de pared<\/a>/);
    expect(await html("/pared?tema=claro")).toContain('data-tema-pared="claro"');
  });

  it("/placas lista las dos placas y /placas/<id> enseña la placa, sus sensores y sus salidas", async () => {
    const actual = (pagina: string) =>
      /<nav class="navegacion"[^>]*>([\s\S]*?)<\/nav>/
        .exec(pagina)?.[1]
        .match(/<a[^>]*aria-current="page"[^>]*>[\s\S]*?<span class="texto-nav">([^<]*)</)?.[1];
    const lista = await html("/placas");
    expect(/<title>([^<]*)<\/title>/.exec(lista)?.[1]).toBe("Placas · setops");
    expect(actual(lista)).toBe("Placas");
    expect(lista).toMatch(/<svg class="icono-nav" data-icono="placas"/);
    expect([...lista.matchAll(/<li class="tarjeta tarjeta-placa" data-placa="([^"]+)"/g)].map((m) => m[1])).toEqual(["caja1", "caja2"]);
    expect(lista).toContain("ESP32-D0WD-V3");
    // caja2 tiene el SHT45 caído: sale como aviso en su tarjeta.
    expect(lista).toContain('data-aviso="sensor:sht45"');
    const ficha = await html(`/placas/${e.estaciones.caja2.id}?vista=profundo`);
    expect(actual(ficha)).toBe("Placas");
    expect([...ficha.matchAll(/<section id="(placa|sensores|salidas)"/g)].map((m) => m[1])).toEqual(["placa", "sensores", "salidas"]);
    expect(ficha).toMatch(/<tr data-sensor="sht45" data-responde="false"/);
    expect(ficha).toMatch(/<tr data-sensor="scd40" data-responde="true"/);
    expect([...ficha.matchAll(/<tr data-salida="([^"]+)"/g)].map((m) => m[1])).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(ficha).toContain(`href="/estaciones/${e.estaciones.caja2.id}/mantenimiento?vista=profundo#prueba"`);
    // La corrección de calibración del SHT45, al final de «Sensores»: con el sensor caído no
    // hay nada medido, pero el formulario está, con la corrección en uso (0 de fábrica).
    expect(ficha).toContain('<h3 id="correccion">');
    expect(ficha).toMatch(/<form[^>]*data-correccion="true"/);
    expect(ficha).toMatch(/name="correccion_humedad_pct"[^>]*value="0"/);
    expect(ficha).toMatch(/<tr data-variable="humedad_pct">.*?<td data-medido="true">—<\/td>/);
    const sana = await html(`/placas/${e.estaciones.caja1.id}`);
    expect(sana).toMatch(/<tr data-variable="humedad_pct">.*?<td data-medido="true">[\d,]+ %<\/td>/);
    expect(sana).toMatch(/<tr data-variable="temperatura_c">.*?<td data-corregido="true">[\d,]+ °C<\/td>/);
    expect((await e.pedir("/placas/999999")).status).toBe(404);
  });

  it("/placas/<id> dibuja el esquema de esa estación, con su estado, su tabla enlazada y el archivo SVG", async () => {
    const id = e.estaciones.caja2.id;
    const ficha = await html(`/placas/${id}`);
    const bloque = /<section id="esquema"[^>]*>([\s\S]*?)<\/section>/.exec(ficha)?.[1] ?? "";
    const svg = /<svg [\s\S]*?<\/svg>/.exec(bloque)?.[0] ?? "";
    expect(svg).toContain('role="img"');
    expect(svg).toContain("Esquema de conexión de caja2, tal como está montada");
    // caja2 no lleva calentador y tiene el SHT45 caído.
    const componentes = [...svg.matchAll(/<g data-componente="([^"]+)"/g)].map((m) => m[1]);
    expect(componentes).toEqual(expect.arrayContaining(["esp32", "sht45", "scd40", "ventilador", "placa_a"]));
    expect(componentes).not.toContain("calentador");
    expect(svg).toContain(">0x44 ✕ no responde</text>");
    expect(svg).toContain(">0x62 ✓ responde</text>");
    expect(bloque).toContain('data-discrepancia="sensor:sht45"');
    expect(bloque).toContain("data-esquema-teclado");
    // Cada fila de la tabla lleva a un cable que está en el dibujo.
    const filas = [...bloque.matchAll(/<tr data-cable="([^"]+)"[^>]*>[\s\S]*?<a href="#([^"]+)"/g)];
    expect(filas.length).toBeGreaterThan(20);
    for (const [, cable, destino] of filas) expect(svg, cable).toContain(`id="${destino}" data-cable="${cable}"`);
    const archivo = await e.pedir(`/placas/${id}/esquema.svg?descargar=1`);
    expect(archivo.status).toBe(200);
    expect(archivo.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(archivo.headers.get("content-disposition")).toBe('attachment; filename="esquema-caja2.svg"');
    expect(await archivo.text()).toContain("Esquema de conexión de caja2");
    expect(await html("/cableado")).toContain(`href="/placas/${id}#esquema"`);
  });

  it("/calendario junta la cosecha y el inicio del cultivo, en mes, semana y agenda", async () => {
    for (const ver of ["", "?ver=semana", "?ver=agenda"]) {
      const pagina = await html(`/calendario${ver}`);
      expect(pagina).toContain("<h1>Calendario</h1>");
      expect(pagina).toContain(`href="/cultivos/${cultivoId}"`);
    }
    const mes = await html("/calendario");
    expect(mes).toMatch(/data-clase="cosecha"/);
    expect(mes).toMatch(/data-clase="inicio"/);
    expect(await html("/calendario?panel=nueva-tarea&dia=2026-12-10")).toContain('data-panel="nueva-tarea"');
  });

  it("/sistema/integraciones genera el paquete de Home Assistant con el equipo de cada caja", async () => {
    // Que el recolector haya leído las dos cajas, para saber qué salidas llevan.
    for (let i = 0; i < 40; i++) {
      const r = await (await e.pedir("/api/v1/resumen")).json();
      if (r.estaciones.total === 2 && r.estaciones.conectadas + r.estaciones.desconectadas === 2) break;
      await new Promise((ok) => setTimeout(ok, 500));
    }
    const pagina = await html("/sistema/integraciones");
    expect(pagina).toContain('data-token-api="sin-definir"');
    expect(pagina).toContain(`/api/v1/estaciones/${e.estaciones.caja1.id}`);
    expect(pagina).toContain(`/api/v1/estaciones/${e.estaciones.caja2.id}`);
    expect(pagina).not.toContain("Authorization");
    // caja2 va sin calentador.
    const mac2 = e.estaciones.caja2.sim.estacion.info().mac.replace(/:/g, "").toLowerCase();
    expect(pagina).toContain(`setops_${mac2}_ventilador`);
    expect(pagina).not.toContain(`setops_${mac2}_calentador`);
    // Las rutas nuevas de /api/v1 responden con la web real.
    const cultivos = await (await e.pedir("/api/v1/cultivos")).json();
    expect(cultivos.cultivos).toEqual([
      expect.objectContaining({ id: cultivoId, manda: true, cosechado_g: 120, estacion: { id: e.estaciones.caja1.id, nombre: "caja1" } }),
    ]);
    expect(cultivos.cultivos[0].siguiente_fase).toMatchObject({ aplica: true });
    expect((await e.pedir("/api/v1/alertas")).status).toBe(200);
  });

  it("ayuda, glosario y novedades: /sistema/ayuda con cada término, /sistema/novedades con la versión, y el «?» enlaza a su término", async () => {
    const ayuda = await html("/sistema/ayuda");
    for (const termino of ["vpd", "punto-de-rocio", "banda", "rafagas", "manda", "eficiencia-biologica", "oleada", "autocalibracion-co2", "pausa", "fuera-de-servicio"]) {
      expect(ayuda).toContain(`<dt id="${termino}"`);
    }
    expect(ayuda).toContain("docs/problemas.md");
    const novedades = await html("/sistema/novedades");
    expect(novedades).toMatch(/data-version-web="true">\d+\.\d+\.\d+</);
    // La ficha de una estación en profundidad lleva el «?» del VPD, que lleva a su término.
    const estaciones = await html("/estaciones?vista=profundo");
    expect(estaciones).toContain('data-ayuda-termino="vpd"');
    expect(estaciones).toContain('href="/sistema/ayuda#vpd"');
  });

  it("/sistema tiene sus catorce secciones", async () => {
    const pagina = await html("/sistema");
    const titulos = [...pagina.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(titulos).toEqual(["Estaciones", "Alertas", "Informe semanal", "Agua y energía", "Copia de seguridad", "Contraseña de acceso", "Calendario en otras aplicaciones", "Integraciones", "Etiquetas con QR", "Papelera", "Ayuda y novedades", "Atajos de teclado", "Montaje", "Para tocar el código"]);
    expect(pagina).toContain('href="/sistema/integraciones"');
    // Sin SETOPS_API_TOKEN, el calendario en iCal no responde.
    expect(pagina).toContain('data-calendario-ics="sin-token"');
    expect((await e.pedir("/api/v1/calendario.ics")).status).toBe(401);
    expect(pagina).toContain('href="/sistema/componentes"');
    expect(pagina).toContain("Hay 2 estaciones dadas de alta.");
    expect(pagina).toContain('href="/api/copia"');
    expect(pagina).toContain('href="/cableado"');
  });

  it("/sistema/componentes enseña el catálogo, con una sección por componente y sus ejemplos", async () => {
    const pagina = await html("/sistema/componentes");
    expect(/<title>([^<]*)<\/title>/.exec(pagina)?.[1]).toBe("Catálogo de componentes · setops");
    const secciones = [...pagina.matchAll(/<section id="([^"]+)" data-catalogo="/g)].map((m) => m[1]);
    expect(secciones).toEqual(SECCIONES_CATALOGO.map((s) => s.id));
    expect(secciones).toEqual(expect.arrayContaining(["botones", "insignias", "tabla", "tabla-datos", "campos", "confirmacion", "paleta", "grafica", "mapa-calor", "distribucion", "micelio"]));
    // La tabla de datos se ordena, se filtra y se pagina desde la URL, sin JavaScript.
    const lotes = (h: string) => [...h.matchAll(/<tr[^>]*data-lote="(\d+)"/g)].map((m) => Number(m[1]));
    expect(lotes(pagina)).toEqual([1, 2, 3, 4, 5]);
    const ordenada = await html("/sistema/componentes?lotes-orden=cosechado&lotes-filtro-caja=caja2&lotes-pagina=2");
    expect(ordenada).toMatch(/aria-sort="descending" data-columna="cosechado"/);
    expect(lotes(ordenada)).toEqual([10]);
    expect(ordenada).toContain("Del 6 al 6 de 6");
    // Tres gráficas de una serie, la de varias cajas del explorador, la de la actividad del micelio,
    // dos mapas de calor y un histograma; aparte, las barras por día de la actividad (tres
    // salidas, la energía y el agua).
    expect(pagina.match(/<figure class="grafica (?!grafica-barras)[^"]*"/g)).toHaveLength(8);
    expect(pagina.match(/<figure class="grafica grafica-barras[^"]*"/g)).toHaveLength(5);
    expect(pagina.match(/<figure class="grafica mapa-de-calor"/g)).toHaveLength(2);
    expect(pagina.match(/<figure class="grafica grafica-distribucion[^"]*"/g)).toHaveLength(1);
    expect(pagina).toContain('<details class="boton-confirmar">');
    // Las pestañas y el panel derecho van por la URL: funcionan sin JavaScript.
    expect(await html("/sistema/componentes?pestana=fases")).toContain('data-pestana-actual="fases"');
    expect(pagina).not.toContain('class="panel-derecho"');
    expect(await html("/sistema/componentes?panel=ejemplo")).toMatch(/<aside class="panel-derecho"[^>]*data-panel="ejemplo"/);
  });

  it("la búsqueda global encuentra por nombre sin mirar acentos, en /buscar (sin JavaScript) y en la ruta de la paleta", async () => {
    // «Buscar» está en la barra de todas las páginas, como enlace a /buscar.
    expect(await html("/")).toMatch(/<a[^>]*data-buscar="true"[^>]*href="\/buscar"/);
    const pagina = await html("/buscar?q=HISTORICO%20caja1");
    expect(/<title>([^<]*)<\/title>/.exec(pagina)?.[1]).toBe("Buscar · setops");
    expect(pagina).toMatch(/<section class="buscar-grupo" data-grupo="pagina"><h2>Páginas<\/h2>/);
    expect(pagina).toContain(`href="/estaciones/${e.estaciones.caja1.id}/historico"`);
    expect(pagina).toContain('<mark class="resaltado">Histórico</mark>');
    expect(await html("/buscar?q=zzzz")).toContain("Sin resultados para «zzzz».");
    // Sin consulta, los atajos.
    expect(await html("/buscar")).toContain('data-resultado="accion-cultivo"');

    const r = await e.pedir("/api/buscar?q=girgola");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const { consulta, grupos } = (await r.json()) as { consulta: string; grupos: { tipo: string; resultados: { titulo: string; href: string }[] }[] };
    expect(consulta).toBe("girgola");
    expect(grupos.find((g) => g.tipo === "especie")?.resultados[0]).toMatchObject({ titulo: "Gírgola", href: "/especies#girgola" });
    // El ancla a la que lleva una receta existe en /recetas.
    const receta = grupos.find((g) => g.tipo === "receta")!.resultados[0];
    expect(await html("/recetas")).toContain(`id="${receta.href.split("#")[1]}"`);
  });

  it("/cultivos, /recetas y /especies llevan la subnavegación con la actual marcada, y cada página su título", async () => {
    const subnav = (pagina: string) =>
      /<nav class="subnavegacion"[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1].match(/<a[^>]*aria-current="page"[^>]*>([^<]*)</)?.[1];
    const titulo = (pagina: string) => /<title>([^<]*)<\/title>/.exec(pagina)?.[1];
    // El formulario de alta (con su lista de especies) está en profundidad: hay un cultivo en curso.
    const cultivos = await html("/cultivos?vista=profundo");
    const recetas = await html("/recetas");
    const especies = await html("/especies");
    const sistema = await html("/sistema");
    expect(subnav(cultivos)).toBe("Cultivos");
    expect(subnav(recetas)).toBe("Recetas");
    expect(subnav(especies)).toBe("Especies");
    expect(especies.match(/data-especie="/g)).toHaveLength(9);
    expect(cultivos).toContain('<datalist id="especies-alta">');
    expect([titulo(cultivos), titulo(recetas), titulo(especies), titulo(sistema)]).toEqual([
      "Cultivos · setops",
      "Recetas de cultivo · setops",
      "Especies · setops",
      "Sistema · setops",
    ]);
  });

  it("lo que no se puede deshacer pide confirmar (el envío va dentro de un <details> cerrado); lo que va a la papelera, no", async () => {
    // Cada formulario de esas acciones, dentro de su <details class="boton-confirmar"> sin abrir.
    const dentroDeConfirmacion = (pagina: string, campo: string) => {
      const bloques = pagina.match(/<details class="boton-confirmar">[\s\S]*?<\/details>/g) ?? [];
      return bloques.filter((b) => b.includes(`name="${campo}"`) && b.includes('type="submit"'));
    };
    const cultivo = await cultivoEntero(cultivoId);
    const enCultivo = dentroDeConfirmacion(cultivo, "id");
    // Borrar una anotación y cancelar un cambio de fase van a la papelera: un botón, sin preguntar.
    expect(enCultivo.some((b) => b.includes("Borrar la anotación del"))).toBe(false);
    expect(enCultivo.some((b) => b.includes("Cancelar"))).toBe(false);
    expect(cultivo).toMatch(/<form[^>]*class="accion-fila"[^>]*>(?:(?!<\/form>)[\s\S])*aria-label="Borrar la anotación del [^"]+"[^>]*>Borrar<\/button><\/form>/);
    expect(cultivo).toMatch(/<form[^>]*class="accion-fila"[^>]*>(?:(?!<\/form>)[\s\S])*aria-label="Cancelar «[^"]+"[^>]*>Cancelar<\/button><\/form>/);
    // Borrar el cultivo entero sí pregunta.
    expect((await cultivoEntero(cultivoId, "?vista=profundo")).match(/<details class="boton-confirmar">[\s\S]*?<\/details>/g)?.some((b) => b.includes("Sí, borrar el cultivo"))).toBe(true);
    expect(cultivo).toContain("120 g");

    const recetas = await html("/recetas");
    expect(dentroDeConfirmacion(recetas, "id").some((b) => b.includes("Borrar la receta «Receta propia»"))).toBe(true);

    const panel = await panelEntero(e.estaciones.caja1.id, "?vista=profundo");
    expect(dentroDeConfirmacion(panel, "perfil_id").some((b) => b.includes("Borrar el perfil «Perfil propio»"))).toBe(true);

    for (const pagina of [cultivo, recetas, panel]) {
      expect(pagina).not.toMatch(/<details class="boton-confirmar" open/);
    }
  });

  it("una estación inexistente da 404", async () => {
    expect((await e.pedir("/estaciones/999999")).status).toBe(404);
    expect((await e.pedir("/estaciones/no-es-un-id")).status).toBe(404);
  });

  it("una ruta inexistente da 404 con la página propia en español y un enlace a la portada", async () => {
    const r = await e.pedir("/no-existe");
    expect(r.status).toBe(404);
    const pagina = await r.text();
    expect(pagina).toContain('data-pagina-error="404"');
    expect(pagina).toContain("<h1>Página no encontrada</h1>");
    expect(pagina).toContain('href="/"');
    expect(pagina).toContain("<title>Página no encontrada · setops</title>");
    // Con notFound() en una página dinámica, Next manda la misma página en la carga de los
    // componentes de servidor y la dibuja el navegador.
    const estacion = await e.pedir("/estaciones/999999");
    expect(estacion.status).toBe(404);
    expect(await estacion.text()).toContain("Página no encontrada");
  });

  it("con sensor de nivel, el aviso de depósito sin agua aparece en día a día y desaparece al rellenar", async () => {
    const { id, sim } = e.estaciones.caja1;
    const AVISO = "Depósito: El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo";
    const avisos = (pagina: string) => /<ul class="avisos" aria-label="Avisos">([\s\S]*?)<\/ul>/.exec(pagina)?.[1] ?? "";
    /** Recarga el panel (sin cookie: día a día) hasta que se cumpla `listo`, 30 s como mucho. */
    const panelHasta = async (listo: (pagina: string) => boolean) => {
      let pagina = await html(`/estaciones/${id}`);
      for (let i = 0; i < 30 && !listo(pagina); i++) {
        await new Promise((ok) => setTimeout(ok, 1000));
        pagina = await html(`/estaciones/${id}`);
      }
      return pagina;
    };
    expect(avisos(await html(`/estaciones/${id}`))).not.toContain("Depósito");

    const ajustes = sim.estacion.ajustes;
    sim.estacion.aplicarAjustes({ ...ajustes, deposito_sensor: true });
    sim.estacion.sinAgua = true;
    try {
      const sinAgua = await panelHasta((p) => avisos(p).includes(AVISO));
      expect(avisos(sinAgua)).toContain(AVISO);
      expect(sinAgua.match(/<span class="detalle">Apagado: el flotador no detecta agua en el depósito/g)).toHaveLength(2);
      expect(await html("/estaciones")).toContain(AVISO);

      // Al rellenar, la estación espera 30 s seguidos con agua: se adelantan aquí.
      sim.estacion.rellenar();
      for (let s = 0; s < 35; s++) sim.estacion.paso(1);
      const conAgua = await panelHasta((p) => !avisos(p).includes("Depósito"));
      expect(avisos(conAgua)).not.toContain("Depósito");
      expect(conAgua).not.toContain("el flotador no detecta agua");
    } finally {
      sim.estacion.rellenar();
      sim.estacion.aplicarAjustes(ajustes);
    }
  });

  it("borrar una anotación sin JavaScript: sale el aviso con «Deshacer», va a la papelera y se recupera", async () => {
    // Un navegador sin JavaScript: se envía cada formulario tal como sale en el HTML, con sus cookies.
    const cookies = new Map<string, string>();
    const pedir = async (ruta: string, cuerpo?: FormData): Promise<string> => {
      const r = await e.pedir(ruta, {
        method: cuerpo ? "POST" : "GET",
        body: cuerpo,
        redirect: "manual",
        cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") || undefined,
      });
      for (const c of r.headers.getSetCookie()) {
        const [par, ...resto] = c.split(";");
        const [nombre, valor] = [par.slice(0, par.indexOf("=")), par.slice(par.indexOf("=") + 1)];
        if (valor === "" || /max-age=0|expires=Thu, 01 Jan 1970/i.test(resto.join(";"))) cookies.delete(nombre);
        else cookies.set(nombre, valor);
      }
      const destino = r.headers.get("location");
      if (r.status >= 300 && r.status < 400 && destino) return pedir(new URL(destino, e.url).pathname);
      expect(r.status, `${cuerpo ? "POST" : "GET"} ${ruta}`).toBe(200);
      return r.text();
    };
    const formulario = (pagina: string, marca: string): FormData => {
      const form = [...pagina.matchAll(/<form[^>]*>[\s\S]*?<\/form>/g)].find((m) => m[0].includes(marca))?.[0];
      expect(form, `formulario con ${marca}`).toBeDefined();
      const datos = new FormData();
      for (const campo of form!.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) {
        const limpio = (t: string) => t.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
        datos.append(limpio(campo[1]), limpio(campo[2] ?? ""));
      }
      return datos;
    };
    const aviso = (pagina: string) =>
      (/<div class="avisos-temporales" role="status"[^>]*>([\s\S]*?)<\/div>(?=<script|<\/body|<!--|<div hidden)/.exec(pagina)?.[1] ?? "SIN REGIÓN")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const diario = `/cultivos/${cultivoId}/diario`;
    const csv = async () => (await e.pedir("/cultivos/anotaciones.csv")).text();

    const antes = await pedir(diario);
    // La región de avisos está siempre, vacía.
    expect(aviso(antes)).toBe("");
    expect(antes).toContain("120 g");
    expect(await csv()).toContain("Primera oleada");

    const borrada = await pedir(diario, formulario(antes, 'aria-label="Borrar la anotación del'));
    expect(aviso(borrada)).toBe("Anotación borrada. Deshacer ×");
    expect(cookies.has("setops_aviso")).toBe(true);
    expect(borrada).not.toContain("120 g");
    expect(await csv()).not.toContain("Primera oleada");
    // Está en la papelera, con «Recuperar» y «Borrar del todo» (este, con su confirmación).
    const papelera = await pedir("/sistema/papelera");
    expect(/<title>([^<]*)<\/title>/.exec(papelera)?.[1]).toBe("Papelera · setops");
    expect(papelera).toMatch(/data-papelera-grupo="anotacion"/);
    expect(papelera).toContain("120 g · Primera oleada");
    expect(papelera).toMatch(/<details class="boton-confirmar"><summary aria-label="Borrar del todo la anotación del [^"]+">Borrar del todo…<\/summary>/);
    expect(await pedir("/sistema")).toContain('href="/sistema/papelera"');

    // «Deshacer» es un formulario más: la anotación vuelve a su sitio.
    const deshecha = await pedir(diario, formulario(borrada, "data-deshacer"));
    expect(aviso(deshecha)).toBe("Anotación recuperada. ×");
    expect(deshecha).toContain("120 g");
    expect(await csv()).toContain("Primera oleada");
    expect(await pedir("/sistema/papelera")).toContain("La papelera está vacía.");
    // «Cerrar» quita el aviso.
    const cerrada = await pedir(diario, formulario(deshecha, 'aria-label="Cerrar el aviso"'));
    expect(aviso(cerrada)).toBe("");
    expect(cookies.has("setops_aviso")).toBe(false);
  });

  it("el flujo de eventos avisa de cada lectura nueva del recolector, sin que se almacene", async () => {
    const control = new AbortController();
    try {
      const r = await e.pedir("/api/eventos", { signal: control.signal });
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
      expect(r.headers.get("cache-control")).toContain("no-transform");
      expect(r.headers.get("x-accel-buffering")).toBe("no");
      expect(r.headers.get("content-encoding")).toBeNull();
      const lector = r.body!.getReader();
      const dec = new TextDecoder();
      let texto = "";
      const fin = Date.now() + 25_000;
      // El recolector sondea cada 10 s: en ese tiempo llega una lectura de cada caja.
      while (!(texto.includes(`"estacion":${e.estaciones.caja1.id}`) && texto.includes(`"estacion":${e.estaciones.caja2.id}`))) {
        if (Date.now() > fin) throw new Error(`Sin lecturas en el flujo. Recibido: ${texto}`);
        const { value, done } = await lector.read();
        if (done) throw new Error(`El flujo se ha cerrado. Recibido: ${texto}`);
        texto += dec.decode(value, { stream: true });
      }
      expect(texto.startsWith("event: hola\n")).toBe(true);
      expect(texto).toContain(`data: {"tipo":"lectura","estacion":${e.estaciones.caja1.id}}`);
    } finally {
      control.abort();
    }
    // Las páginas en vivo dicen el modo de partida (sin JavaScript, el de siempre).
    expect(await html("/")).toContain('data-modo="periodico"');
    expect(await html(rutaPaginaCultivo(cultivoId, "resumen"))).toMatch(/<section id="estado"[^>]*>.*?data-refresco="activo"/s);
  }, 40_000);

  it("las respuestas llevan las cabeceras de seguridad, sin HSTS, y la web no se indexa", async () => {
    for (const ruta of ["/", `/estaciones/${e.estaciones.caja1.id}`, "/api/salud", "/no-existe"]) {
      const r = await e.pedir(ruta);
      expect(r.headers.get("x-content-type-options"), ruta).toBe("nosniff");
      expect(r.headers.get("referrer-policy"), ruta).toBe("same-origin");
      expect(r.headers.get("x-frame-options"), ruta).toBe("DENY");
      expect(r.headers.get("permissions-policy"), ruta).toBe("camera=(), microphone=(), geolocation=()");
      const politica = r.headers.get("content-security-policy") ?? "";
      expect(politica, ruta).toContain("default-src 'self'");
      expect(politica, ruta).toContain("frame-ancestors 'none'");
      // `next start` es producción: la política estricta, sin 'unsafe-eval'.
      expect(politica, ruta).not.toContain("unsafe-eval");
      expect(r.headers.has("strict-transport-security"), ruta).toBe(false);
    }
    expect(await html("/estaciones")).toContain('<meta name="robots" content="noindex, nofollow"/>');
  });
});
