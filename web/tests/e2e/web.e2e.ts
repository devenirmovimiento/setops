// Pruebas de humo de extremo a extremo: la web compilada de verdad (`next start`) contra
// estaciones simuladas, comprobadas por HTTP. Se ejecutan con `npm run test:e2e`.

import { SECCIONES_CATALOGO } from "../../src/app/referencia/componentes/secciones";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGINAS_CULTIVO, SECCIONES_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { REDIRECCIONES_REFERENCIA, SUBSECCIONES_CULTIVOS, SUBSECCIONES_REFERENCIA, SUBSECCIONES_SISTEMA } from "@/lib/secciones-web";
import { EVENTOS_EN_PANEL, PAGINAS_ESTACION, rutaPagina } from "@/lib/secciones-estacion";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { ESPECIES } from "../../src/lib/especies";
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

/** Un cultivo entero: sus subpáginas, una detrás de otra. */
async function cultivoEntero(id: number): Promise<string> {
  let todo = "";
  for (const p of PAGINAS_CULTIVO) todo += await html(rutaPaginaCultivo(id, p.id));
  return todo;
}

/**
 * El panel de una estación entero: sus subsecciones bajo `/estaciones/<id>`, una detrás de
 * otra. Para lo que no importa en cuál de ellas esté.
 */
async function panelEntero(id: number): Promise<string> {
  let todo = "";
  for (const p of PAGINAS_ESTACION) todo += await html(rutaPagina(id, p.id));
  return todo;
}

/** El panel derecho que abre el enlace a `href` (su `data-abre-panel`), o `undefined` si no está. */
function abrePanel(pagina: string, href: string): string | undefined {
  const escapado = href.replaceAll("&", "&amp;").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const etiqueta = new RegExp(`<a[^>]*\\shref="${escapado}"[^>]*>`).exec(pagina)?.[0];
  return etiqueta ? /data-abre-panel="([^"]+)"/.exec(etiqueta)?.[1] : undefined;
}

/** La página sin la sección «Comparar cajas» de /estaciones, que repite las medidas y las salidas de cada caja. */
function sinComparacion(pagina: string): string {
  return pagina.replace(/<section[^>]*id="comparar"[\s\S]*?<\/section>/, "");
}

describe("web contra el simulador", () => {
  it("GET /api/salud responde 200 con las migraciones aplicadas y las dos estaciones", async () => {
    const r = await e.pedir("/api/salud");
    expect(r.status).toBe(200);
    const cuerpo = (await r.json()) as { ok: boolean; estaciones: number; copia: { configuradas: boolean } };
    expect(cuerpo.ok).toBe(true);
    expect(cuerpo.estaciones).toBe(2);
    // Sin SETOPS_COPIAS_DIR no hay copias programadas.
    expect(cuerpo.copia).toEqual({ configuradas: false, ultima: null, ok: null });
  });

  it("sin SETOPS_DEMO todo sigue igual: la portada es el panel, /inicio lleva a ella y no hay leyenda ni bloqueo", async () => {
    const portada = await e.pedir("/");
    expect(portada.status).toBe(200);
    const pagina = await portada.text();
    expect(pagina).toContain("Cultivos en marcha");
    expect(pagina).not.toContain("data-promocion");
    expect(pagina).not.toContain("data-leyenda-demo");
    expect(pagina).not.toContain("data-demo");
    expect(pagina).toMatch(/<meta name="robots" content="noindex, nofollow"/);
    const inicio = await e.pedir("/inicio?panel=consignas-1", { redirect: "manual" });
    expect([303, 307, 308]).toContain(inicio.status);
    const destino = new URL(inicio.headers.get("location")!, e.url);
    expect(destino.pathname + destino.search).toBe("/?panel=consignas-1");
    // Sin demo el proxy no corta los POST ni la copia (las acciones deciden; aquí no hay contraseña).
    expect((await e.pedir("/api/copia")).status).toBe(200);
  });

  it("la portada lista las estaciones con su nombre y conectadas", async () => {
    const pagina = await html("/estaciones");
    for (const nombre of ["caja1", "caja2"]) {
      // Desde su <li> hasta el de la siguiente caja (o el final): la tarjeta lleva listas dentro
      // (la de motivos de su estado general), así que no vale cortar en el primer </ul>.
      const desde = pagina.search(new RegExp(`<li[^>]*data-estacion="${nombre}"`));
      const siguiente = desde < 0 ? -1 : pagina.slice(desde + 1).search(/<li[^>]*data-estacion="/);
      const trozo = desde < 0 ? undefined : pagina.slice(desde, siguiente < 0 ? undefined : desde + 1 + siguiente);
      expect(trozo, `tarjeta de ${nombre}`).toBeDefined();
      expect(trozo).toContain(`>${nombre}</a>`);
      expect(trozo).toContain('data-conexion="conectada"');
      expect(trozo).toContain(">conectada<");
    }
    // Cada tarjeta lleva sus salidas, cada una con su frase; la comparación de debajo no las repite
    // (con pocas cajas, solo sus franjas en una fila y las gráficas).
    const salidas = /data-salida="ventilador"[^>]*>[\s\S]*?<span[^>]*data-detalle-salida[^>]*>[A-Z][^<]{15,}</g;
    expect(sinComparacion(pagina).match(salidas)).toHaveLength(2);
    expect(pagina.match(salidas)).toHaveLength(2);
    expect(pagina.match(/data-caja-comparada=/g)).toBeNull();
    expect(pagina.match(/<li[^>]*data-franjas-caja=/g)).toHaveLength(2);
    expect(pagina.indexOf('id="comparar"')).toBeGreaterThan(pagina.search(/<li[^>]*data-estacion="caja1"/));
    // Resumen de todas las estaciones encima de las tarjetas.
    expect(pagina).toMatch(/<p[^>]*data-resumen[^>]*>2 estaciones, 2 conectadas · \d+ alertas? activas? · \d+ cultivos? en curso<\/p>/);
  });

  it("/estaciones enseña lo del día a día; la MAC y el VPD están en «Diagnóstico» de cada caja y el CSV en «Histórico»", async () => {
    const macs = [e.estaciones.caja1.sim.estacion.info().mac, e.estaciones.caja2.sim.estacion.info().mac];
    const portada = await html("/estaciones");
    for (const mac of macs) expect(portada).not.toContain(mac);
    expect(portada).not.toContain("<dt>VPD<");
    expect(portada).not.toContain("/exportar.csv");
    // Sin rastro del modo «Día a día / En profundidad».
    expect(portada).not.toMatch(/<html[^>]*\sdata-vista=/);
    for (const resto of ["conmutador-vista", "franja-vista", "pie-profundidad", "data-vista-forzada"]) expect(portada).not.toContain(resto);
    // Quitar una estación no está en la portada: está en su «Configuración».
    expect(portada).not.toContain("Quitar de la lista");
    expect(portada).not.toContain("/quitar");
    // Y dice dónde está lo que no enseña.
    expect(portada).toContain("data-mas-en-estacion");

    for (const [i, nombre] of (["caja1", "caja2"] as const).entries()) {
      const { id } = e.estaciones[nombre];
      const diagnostico = await html(rutaPagina(id, "diagnostico"));
      expect(diagnostico, nombre).toContain(macs[i]);
      expect(diagnostico, nombre).toContain('<section id="diagnostico"');
      expect(await html(rutaPagina(id, "historico")), nombre).toContain(`/estaciones/${id}/exportar.csv`);
    }
    expect(await html(rutaPagina(e.estaciones.caja1.id, "diagnostico"))).toContain("<dt>VPD<");
  });

  it("«Ahora» de una caja: pausa, servicio y cultivo, sin gráficas ni configuración; cada subsección, en su pestaña", async () => {
    const { id } = e.estaciones.caja1;
    const ahora = await html(`/estaciones/${id}`);
    expect(ahora).toContain("<h1>caja1</h1>");
    expect(ahora).toContain("<title>caja1 · Estaciones · setops</title>");
    expect(ahora).toContain("data-medidas");
    expect(ahora).toContain('<section id="pausa">');
    expect(ahora).toContain(">Pausar 10 min</button>");
    expect(ahora).toContain('<section id="servicio">');
    expect(ahora).toContain('<section id="cultivo">');
    expect(ahora).toContain('data-cultivo="Gírgola de prueba"');
    // Anotar en su cultivo abre el panel derecho del cultivo.
    expect(ahora).toContain(`href="/cultivos/${cultivoId}?panel=anotar"`);
    expect(ahora).not.toMatch(/<figure[^>]*data-grafica/);
    expect(ahora).not.toContain("Déficit de presión de vapor");
    for (const seccion of ["historico", "diagnostico", "consignas", "instalacion", "plazas", "firmware", "nombre", "prueba", "eventos", "alertas", "quitar"]) {
      expect(ahora, seccion).not.toContain(`<section id="${seccion}"`);
    }
    expect(ahora).not.toContain("exportar.csv");

    // La cabecera de la sección: sticky, con su <h1> y las pestañas de sus subsecciones, y
    // la de la página, marcada (la placa ya no tiene pestaña: es «Placa y composición»).
    const pestanas = (h: string) =>
      [...(/<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(h)?.[1] ?? "").matchAll(/<li data-pestana="[^"]+"><a([^>]*)href="([^"]+)"/g)].map(
        (m) => ({ href: m[2], actual: m[1].includes('aria-current="page"') }),
      );
    const esperadas = PAGINAS_ESTACION.map((p) => rutaPagina(id, p.id));
    expect(esperadas).toContain(`/estaciones/${id}/diagnostico`);
    for (const [i, ruta] of esperadas.entries()) {
      const pagina = await html(ruta);
      expect(pagina, ruta).toMatch(/<header[^>]*data-cabecera-seccion/);
      expect(pestanas(pagina).map((p) => p.href), ruta).toEqual(esperadas);
      expect(pestanas(pagina).findIndex((p) => p.actual), ruta).toBe(i);
      // Una sola entrada por estación en la barra lateral, marcada en todas sus subsecciones.
      const barra = /<nav[^>]*aria-label="Secciones"[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1] ?? "";
      expect(barra, ruta).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*data-entrada="estacion-${id}"`));
      expect(barra, ruta).not.toContain(`data-entrada="mantenimiento-${id}"`);
      expect(barra, ruta).not.toContain(`href="/estaciones/${id}/mantenimiento"`);
    }

    // «Registro», con los últimos 20 eventos como mucho.
    const registro = await html(rutaPagina(id, "registro"));
    expect(registro).toContain('<section id="eventos"');
    expect((registro.match(/<tr[^>]*data-evento="/g) ?? []).length).toBeLessThanOrEqual(EVENTOS_EN_PANEL);
    // «Configuración» lleva las plazas, y enlaza a «Placa y composición», que lleva las salidas y los sensores
    // con su formulario (pines y salidas añadidas, con un firmware que los admite) y los cambios.
    const configuracion = await html(rutaPagina(id, "configuracion"));
    expect(configuracion).toContain('<section id="plazas"');
    expect(configuracion).toContain(`href="/estaciones/${id}/composicion"`);
    const composicion = await html(rutaPagina(id, "composicion"));
    expect(composicion).toContain('<section id="salidas"');
    expect(composicion).toContain('<section id="piezas"');
    expect(composicion).toContain('<section id="cambios"');
    // En escritorio solo va plegado lo de consulta rara; lo demás es el acordeón del móvil (`data-solo-estrecho`).
    const plegadas = [...composicion.matchAll(/<details[^>]*data-plegable="([^"]+)"[^>]*>/g)].filter((m) => !m[0].includes("data-solo-estrecho"));
    expect(plegadas.map((m) => m[1])).toEqual(["esquema", "cambios", "correccion", "consumo"]);
    expect(composicion).toContain('name="pin_ventilador"');
    expect(composicion).toContain("data-salida-nueva");
  });

  it("las subsecciones de una caja muestran humedad, CO₂ y temperatura con valores, las cuatro gráficas y todas sus secciones", async () => {
    const { id } = e.estaciones.caja1;
    const pagina = await panelEntero(id);
    expect(pagina).toContain("<h1>caja1</h1>");
    // Cada sección, en alguna de las subsecciones.
    for (const seccion of ["ahora", "pausa", "servicio", "cultivo", "historico", "diagnostico", "consignas", "nombre", "instalacion", "plazas", "firmware", "piezas", "esquema", "cambios", "placa", "salud", "eventos", "alertas", "quitar"]) {
      expect(pagina, seccion).toMatch(new RegExp(`<section id="${seccion}"`));
    }
    // Desde el control, los botones que abren una sección en el panel derecho.
    expect(pagina).toContain(`href="/estaciones/${id}?panel=consignas"`);
    const conPanel = await html(`/estaciones/${id}?panel=consignas`);
    expect(conPanel).toMatch(/<aside[^>]*data-panel="consignas"/);
    expect(pagina).toContain(`href="/estaciones/${id}/quitar"`);
    expect(pagina).toContain('data-conexion="conectada"');

    // Las medidas y las salidas, en «Ahora» (y repetidas, con lo derivado, en «Diagnóstico»).
    const ahora = await html(rutaPagina(id, "ahora"));
    const medidas = /<dl[^>]*data-medidas[^>]*>([\s\S]*?)<\/dl>/.exec(ahora)?.[1] ?? "";
    for (const medida of ["Humedad", "CO₂", "Temperatura"]) {
      const dd = new RegExp(`<dt>${medida}</dt><dd>([^<]*)<`).exec(medidas)?.[1];
      expect(dd, `valor de ${medida}`).toBeDefined();
      // Un número (con coma decimal en es-ES), no la raya de «sin dato».
      expect(dd).toMatch(/^\d[\d.]*(,\d+)?$/);
    }
    // Junto a cada medida, su estado frente a la consigna en texto y su objetivo.
    const bloques = [...medidas.matchAll(/<div[^>]* data-medida="([^"]+)"[^>]*>([\s\S]*?<\/dd>)<\/div>(?=<div[^>]* data-medida=|$)/g)];
    expect(bloques.map((b) => b[1])).toEqual(["humedad", "co2", "temperatura"]);
    for (const [, magnitud, bloque] of bloques) {
      expect(bloque, `estado de ${magnitud}`).toMatch(/data-frente-consigna[^>]*><span[^>]*aria-hidden="true">[●▼▲]<\/span> (en consigna|por debajo|por encima)</);
      // El indicador de franja, una imagen con su texto.
      expect(bloque, `franja de ${magnitud}`).toMatch(/<div[^>]* role="img" aria-label="[^"]+\((franja de|máximo)/);
      expect(bloque, `objetivo de ${magnitud}`).toMatch(/data-objetivo-medida[^>]*>(objetivo \d[\d,]* ± \d[\d,]* (%|°C)|máx\. \d+ ppm)</);
    }
    // Cada salida dice qué hace y por qué con una frase, no con el motivo de dos palabras.
    const salidas = [...ahora.matchAll(/data-salida="([^"]+)"[^>]*>[\s\S]*?<span[^>]*data-detalle-salida[^>]*>([^<]+)</g)];
    expect(salidas.map((s) => s[1])).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    for (const [, id, frase] of salidas) expect(frase, `frase de ${id}`).toMatch(/^[A-ZÁÉÍÓÚ].{15,}/);

    // Las cuatro del histórico (en «Placa y composición» está además la de la salud de la placa).
    const historico = await html(rutaPagina(id, "historico"));
    const graficas = historico.match(/<figure[^>]*data-grafica-lineas=/g) ?? [];
    expect(graficas).toHaveLength(4);
    for (const titulo of ["Humedad relativa", "CO₂", "Temperatura", "Déficit de presión de vapor"]) {
      expect(pagina).toMatch(new RegExp(`<figcaption><span[^>]*>${titulo}</span>`));
    }
    // La estación sana no tiene avisos. El de condensación sí puede salir: el simulador
    // pasa ratos por encima del 94 % de humedad, con el rocío a menos de 1 °C.
    const avisos = /<ul[^>]*aria-label="Avisos"[^>]*>([\s\S]*?)<\/ul>/.exec(pagina)?.[1] ?? "";
    const textos = [...avisos.matchAll(/<li[^>]*>([^<]*)<\/li>/g)].map((m) => m[1]);
    expect(textos.filter((t) => !t.startsWith("Riesgo de condensación"))).toEqual([]);
  });

  it("el panel ofrece los ajustes de la instalación leídos de la estación y la calibración del CO₂", async () => {
    const pagina = await panelEntero(e.estaciones.caja2.id);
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
    expect(seccion).toMatch(/<button (?=[^>]*type="submit")[^>]*>Aplicar a la estación<\/button>/);
    expect(seccion).toMatch(/<details[^>]*data-pasos-calibracion="true">/);
  });

  it("el formulario de consignas pliega las salvaguardas y separa los perfiles propios", async () => {
    const pagina = await panelEntero(e.estaciones.caja1.id);
    const seccion = /<section id="consignas">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    const salvaguardas = /<details[^>]*data-salvaguardas[^>]*>[\s\S]*?<\/details>/.exec(seccion)?.[0] ?? "";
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
    const conCapacidad = await panelEntero(e.estaciones.caja1.id);
    const seccion = /<section id="nombre">([\s\S]*?)<\/section>/.exec(conCapacidad)?.[1] ?? "";
    expect(seccion).toContain("Nombre de la estación");
    expect(/<input[^>]*id="nombre-estacion"[^>]*>/.exec(seccion)?.[0]).toContain('value="caja1"');
    expect(seccion).toContain("setops-caja1.local");

    const sinCapacidad = await panelEntero(e.estaciones.caja2.id);
    const otra = /<section id="nombre">([\s\S]*?)<\/section>/.exec(sinCapacidad)?.[1] ?? "";
    expect(otra).toContain('data-sin-capacidad="nombre"');
    expect(otra).toContain("BOOT");
    expect(otra).not.toContain('id="nombre-estacion"');
  });

  it("el panel pide el token solo en la estación que lo exige, y no lo enseña", async () => {
    const conToken = await panelEntero(e.estaciones.caja2.id);
    const seccion = /<section id="token">([\s\S]*?)<\/section>/.exec(conToken)?.[1] ?? "";
    expect(seccion).toContain("Token de la estación");
    expect(seccion).toContain('data-tiene-token="no"');
    expect(seccion).toContain("la web no tiene ninguno guardado");
    expect(/<input[^>]*id="token-estacion"[^>]*>/.exec(seccion)?.[0]).toContain('type="password"');
    expect(conToken).not.toContain("clave-de-la-caja2");
    // Verla no necesita token: el panel sigue mostrando sus consignas y sus ajustes.
    expect(conToken).toContain('<section id="consignas">');
    expect(conToken).toContain('id="ajuste-altitud"');

    const sinToken = await panelEntero(e.estaciones.caja1.id);
    expect(sinToken).not.toContain('<section id="token">');
    expect(conToken).toContain('<section id="token">');
  });

  it("con el SHT45 en fallo, el panel y la portada avisan", async () => {
    const { id } = e.estaciones.caja2;
    const panel = await html(`/estaciones/${id}`);
    const avisos = /<ul[^>]*aria-label="Avisos">([\s\S]*?)<\/ul>/.exec(panel)?.[1];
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
      expect(pagina).toMatch(/<span[^>]*data-detalle-salida[^>]*>Parado por la pausa de mantenimiento/);
      expect(pagina).not.toContain('data-estado-salida="encendido"');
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
    expect(antes).not.toContain("data-insignia-servicio");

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
      // (Entre el título y la insignia, el ▾ que cambia de caja y su lista.)
      expect(pagina).toMatch(/<h1>caja1<\/h1>(?:<button[^>]*data-selector-caja[\s\S]*?<\/ul>(?:<\/div>)+)?<span[^>]*data-servicio="fuera"[^>]*>Fuera de servicio<\/span>/);
      expect(pagina.match(/<span[^>]*data-detalle-salida[^>]*>Fuera de servicio: la caja no regula nada/g)).toHaveLength(4);
      expect(pagina).not.toContain('data-estado-salida="encendido"');
      expect(pagina).toMatch(/<dt>Humedad<\/dt><dd>\d/);
      // Ni pausa ni prueba mientras dure.
      expect(/<section id="pausa">([\s\S]*?)<\/section>/.exec(pagina)?.[1]).not.toContain("<form");
      // La prueba de salidas está en «Mantenimiento».
      expect(await panelEntero(id)).toContain("caja fuera de servicio");

      const portada = await html("/estaciones");
      const tarjeta = /<li[^>]*data-estacion="caja1"[\s\S]*?<\/li>\s*(?=<li[^>]*data-estacion|<\/ul>)/.exec(portada)?.[0] ?? "";
      expect(tarjeta).toMatch(/<span[^>]*data-servicio="fuera"[^>]*>Fuera de servicio<\/span>/);
      expect(portada).toContain(`href="/estaciones/${id}#servicio"`);
      expect(portada).toMatch(/<p[^>]*data-resumen[^>]*>2 estaciones, 2 conectadas, 1 fuera de servicio · /);
      // La otra caja no lleva la etiqueta, y la de caja1 sale una vez: en su tarjeta (la comparación,
      // con pocas cajas, solo lo dice en su fila de franjas).
      expect(portada.match(/<span[^>]*data-servicio="fuera"/g)).toHaveLength(1);
      expect(portada).toMatch(/<li[^>]*data-franjas-caja="caja1"[\s\S]*?data-sin-consignas[^>]*>Fuera de servicio: no persigue ninguna consigna\./);
    } finally {
      sim.estacion.cambiarServicio(false);
    }
  }, 60_000);

  it("cada salida, en «Ahora» y en «Placa y composición», despliega su menú: modo manual y prueba", async () => {
    const { id } = e.estaciones.caja1;
    for (const pagina of [await html(`/estaciones/${id}`), await html(`/estaciones/${id}/composicion`)]) {
      expect(pagina).not.toContain('<section id="prueba"');
      expect(pagina).not.toContain('<section id="manual"');
      for (const salida of ["atomizador_a", "atomizador_b", "ventilador", "calentador"]) {
        expect(pagina).toContain(`data-menu-salida="${salida}"`);
        expect(pagina).toContain(`value="${salida}:encender"`);
        expect(pagina).toContain(`value="${salida}:parpadear"`);
      }
      expect(pagina).toContain("Enciende de verdad y sin mirar los sensores");
    }
  });

  it("en «Histórico», los enlaces de rango se quedan en la subsección y el periodo elegido va marcado", async () => {
    const { id } = e.estaciones.caja1;
    const pagina = await html(`/estaciones/${id}/historico?rango=7d`);
    const historico = /<section id="historico">([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    const rangos = /<nav[^>]*aria-label="Periodo"[^>]*>([\s\S]*?)<\/nav>/.exec(historico)?.[1] ?? "";
    const enlaces = [...rangos.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    expect(enlaces).toEqual([
      `/estaciones/${id}/historico`,
      ...["7d", "30d", "90d", "1a"].map((r) => `/estaciones/${id}/historico?rango=${r}`),
    ]);
    expect(rangos).toMatch(/<a[^>]*aria-current="page"[^>]*>7 días</);
    expect(pagina).not.toContain("Volver a la vista día a día");
    // `?rango=` solo cuenta en «Histórico»: en «Ahora» no hay selector.
    expect(await html(`/estaciones/${id}?rango=7d`)).not.toContain('aria-label="Periodo"');
  });

  it("eventos y quitar llevan la cabecera de la estación (sin migas) y su nombre en el título", async () => {
    const { id } = e.estaciones.caja1;
    // Sin migas: la cabecera de la estación, con la pestaña de la que se viene marcada, lleva de vuelta.
    const marcada = (pagina: string) => /<li data-pestana="([a-z]+)"><a[^>]*aria-current="page"/.exec(pagina)?.[1];
    const eventos = await html(`/estaciones/${id}/eventos`);
    expect(eventos).not.toContain('aria-label="Migas de pan"');
    expect(marcada(eventos)).toBe("registro");
    expect(eventos).toContain("<title>Eventos · caja1 · Estaciones · setops</title>");
    const quitar = await html(`/estaciones/${id}/quitar`);
    expect(quitar).not.toContain('aria-label="Migas de pan"');
    expect(marcada(quitar)).toBe("configuracion");
    expect(quitar).toContain("<title>Quitar · caja1 · Estaciones · setops</title>");
    // «Cancelar» vuelve a «Configuración», a la zona de peligro de la que se viene.
    expect(quitar).toMatch(new RegExp(`<a[^>]*href="/estaciones/${id}/configuracion#quitar"[^>]*>Cancelar</a>`));
    expect(await html(`/estaciones/${id}`)).not.toContain('aria-label="Migas de pan"');
  });

  it("la página de recetas lista las predefinidas y el alta de cultivos las ofrece", async () => {
    const recetas = await html("/recetas");
    expect(recetas).toContain('data-receta="Gírgola"');
    expect(recetas).toContain('name="fase_nombre_0"');
    // Empezar un cultivo es el panel derecho de /cultivos, y allí lleva la receta.
    expect(recetas).toContain('href="/cultivos?panel=nuevo"');
    const alta = await html("/cultivos?panel=nuevo");
    expect(alta).toMatch(/<aside[^>]*data-panel="nuevo"/);
    expect(alta).toContain('href="/recetas"');
    expect(alta).toMatch(/<select[^>]*name="receta"[\s\S]*?predefinida:girgola/);
  });

  it("/cultivos: los en curso con su fase y los botones al asistente y al alta rápida; lo demás, en «Todos»", async () => {
    const enCurso = await html("/cultivos");
    expect(enCurso).toMatch(/<tr[^>]*data-cultivo="Gírgola de prueba"[\s\S]*?<span data-fase="true">Fase: <strong>Inicio<\/strong>\.<\/span>/);
    // El alta no está en la página: se abre en el panel derecho.
    expect(enCurso).not.toMatch(/<aside[^>]*data-panel=/);
    expect(enCurso).not.toContain('<section id="nuevo">');
    expect(enCurso).toMatch(/<a[^>]*data-empezar-cultivo="true"[^>]*href="\/cultivos\/nuevo">/);
    expect(abrePanel(enCurso, "/cultivos?panel=nuevo")).toBe("nuevo");
    expect(enCurso).not.toContain("cultivos.csv");
    for (const resto of ["pie-profundidad", "franja-vista"]) expect(enCurso).not.toContain(resto);
    // Las pestañas de Cultivos, con «En curso» marcada.
    const pestanas = (h: string) =>
      [...(/<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(h)?.[1] ?? "").matchAll(/<a([^>]*)href="([^"]+)"/g)].map((m) => [m[2], m[1].includes('aria-current="page"')]);
    expect(pestanas(enCurso)).toEqual(SUBSECCIONES_CULTIVOS.map((s, i) => [s.href, i === 0]));
    // «Todos»: los en curso (y los cerrados), comparar y el CSV.
    const todos = await html("/cultivos/todos");
    expect(pestanas(todos)).toEqual(SUBSECCIONES_CULTIVOS.map((s) => [s.href, s.id === "todos"]));
    expect(todos).toContain('<section id="en-curso"');
    expect(todos).toContain('data-cultivo="Gírgola de prueba"');
    expect(todos).toContain("cultivos.csv");
    // Comparar está dentro de «Todos»: la antigua /cultivos/comparar redirige (308) con sus ids y el ancla.
    // El formulario de comparar solo sale con dos cultivos o más (este entorno puede tener uno).
    if (todos.includes('id="comparar-cultivos"')) {
      expect(todos).toMatch(/<form id="comparar-cultivos"[^>]*action="\/cultivos\/todos#comparacion"/);
    }
    const antigua = await e.pedir("/cultivos/comparar?ids=1,2", { redirect: "manual" });
    expect(antigua.status).toBe(308);
    expect(antigua.headers.get("location")).toMatch(/\/cultivos\/todos\?ids=1,2#comparacion$/);
    // El panel de caja2, sin cultivo, lleva al alta rápida con la estación elegida.
    const panel = await html(`/estaciones/${e.estaciones.caja2.id}`);
    expect(panel).toContain(`href="/cultivos?panel=nuevo&amp;estacion=${e.estaciones.caja2.id}"`);
  });

  it("el asistente de /cultivos/nuevo va paso a paso con formularios GET, y el informe de un cultivo se abre", async () => {
    expect(await html("/cultivos/nuevo")).toContain('data-asistente="tipo"');
    const que = await html("/cultivos/nuevo?paso=que");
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

  it("un cultivo: cada subsección lleva lo suyo, y anotar es el panel derecho de cualquiera de ellas", async () => {
    const pagina = (p: Parameters<typeof rutaPaginaCultivo>[1]) => html(rutaPaginaCultivo(cultivoId, p));
    const secciones = (h: string) => [...h.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
    // Cada subsección, con sus secciones y ninguna de otra.
    for (const p of PAGINAS_CULTIVO) {
      const suyas = SECCIONES_CULTIVO.filter((s) => s.pagina === p.id).map((s) => s.id as string);
      const ajenas = SECCIONES_CULTIVO.filter((s) => s.pagina !== p.id).map((s) => s.id as string);
      const h = await pagina(p.id);
      const ids = secciones(h);
      expect(ids.filter((id) => suyas.includes(id)).length, `${p.id}: sus secciones`).toBeGreaterThan(0);
      expect(ids.filter((id) => ajenas.includes(id)), `${p.id}: secciones de otra subsección`).toEqual([]);
      // La cabecera, con las pestañas y la suya marcada; y el botón «Anotar».
      expect(h, p.id).toMatch(new RegExp(`<li data-pestana="${p.id}"><a[^>]*aria-current="page"`));
      expect(abrePanel(h, `${rutaPaginaCultivo(cultivoId, p.id)}?panel=anotar`), p.id).toBe("anotar");
      expect(h, p.id).not.toContain('<section id="anotar"');
      expect(h, p.id).not.toContain("data-vista-forzada");
    }
    const resumen = await pagina("resumen");
    for (const id of ["resumen", "estado", "tareas", "ficha", "caja"]) expect(resumen, id).toContain(`<section id="${id}"`);
    expect(resumen).not.toContain("Cerrar el cultivo");
    expect(resumen).not.toContain("Editar los datos del cultivo");
    const fases = await pagina("fases");
    // Sin `>` detrás: lo de primer nivel de la página lleva además el `vt-update` de la
    // transición de vista del layout.
    expect(fases).toContain('<section id="programadas"');
    expect(fases).toContain('data-estado="pendiente"');
    // La línea de vida, con su tabla cronológica y sus enlaces, y el clima, en «Rendimiento y clima».
    const rendimiento = await pagina("rendimiento");
    expect(rendimiento).toContain('<section id="vida"');
    expect(rendimiento).toContain(`data-linea-de-vida="${cultivoId}"`);
    expect(rendimiento).toMatch(/data-banda="fases"[\s\S]*data-banda="cajas"[\s\S]*data-banda="cosecha"[\s\S]*data-banda="clima-humedad"/);
    expect(rendimiento).toMatch(/<details[^>]*data-tabla-vida[\s\S]*?<tr data-dia="\d{4}-\d{2}-\d{2}"/);
    expect(rendimiento).toMatch(new RegExp(`href="/graficas\\?c=${cultivoId}&amp;m=[^"]*&amp;r=libre&amp;desde=`));
    expect(rendimiento).toContain('<section id="clima"');
    expect(rendimiento).toContain("Clima del cultivo");
    const ajustes = await pagina("ajustes");
    for (const id of ["traslado", "cerrar", "editar", "borrar"]) expect(ajustes, id).toContain(`<section id="${id}"`);
    expect(ajustes).toContain("Cerrar el cultivo");

    // El panel de anotar, desde cualquier subsección; el formulario va dentro.
    for (const ruta of [`/cultivos/${cultivoId}?panel=anotar`, `/cultivos/${cultivoId}/diario?panel=anotar`]) {
      const conPanel = await html(ruta);
      const aside = /<aside[^>]*data-panel="anotar"[\s\S]*<\/aside>/.exec(conPanel)?.[0] ?? "";
      expect(aside, ruta).toContain('name="tipo"');
      expect(aside, ruta).toContain("data-tipo-anotacion");
    }
    // Desde la etiqueta con QR: el panel abierto, y los botones de la llegada por QR.
    const qr = await html(`/cultivos/${cultivoId}?desde=qr&panel=anotar`);
    expect(qr).toMatch(/<aside[^>]*data-panel="anotar"/);
    expect(qr).toContain('data-accion-qr="anotar"');
  });

  describe("las secciones con subsecciones: la primera, la del día a día; las siguientes, lo demás", () => {
    /** Las subsecciones de cada sección, en el orden de sus pestañas. */
    const secciones = () => [
      { nombre: "caja1", rutas: PAGINAS_ESTACION.map((p) => rutaPagina(e.estaciones.caja1.id, p.id)) },
      { nombre: "caja2", rutas: PAGINAS_ESTACION.map((p) => rutaPagina(e.estaciones.caja2.id, p.id)) },
      { nombre: "un cultivo", rutas: PAGINAS_CULTIVO.map((p) => rutaPaginaCultivo(cultivoId, p.id)) },
      { nombre: "Cultivos", rutas: SUBSECCIONES_CULTIVOS.map((s) => s.href) },
      { nombre: "Sistema", rutas: SUBSECCIONES_SISTEMA.map((s) => s.href) },
      { nombre: "Referencia", rutas: SUBSECCIONES_REFERENCIA.map((s) => s.href) },
    ];
    const idsDeSecciones = (pagina: string) => [...pagina.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);

    it("en una caja y en un cultivo, cada sección está en una sola subsección y ninguna subsección está vacía", async () => {
      for (const { nombre, rutas } of secciones().slice(0, 3)) {
        const donde = new Map<string, string>();
        for (const ruta of rutas) {
          const ids = idsDeSecciones(await html(ruta));
          expect(ids.length, `${ruta}: no está vacía`).toBeGreaterThan(0);
          for (const id of ids) {
            expect(donde.get(id), `${nombre}: #${id} en ${donde.get(id)} y en ${ruta}`).toBeUndefined();
            donde.set(id, ruta);
          }
        }
      }
    });

    it("cada subsección lleva sus pestañas con la suya marcada, y ningún resto del modo «En profundidad»", async () => {
      for (const { nombre, rutas } of secciones()) {
        for (const [i, ruta] of rutas.entries()) {
          const pagina = await html(ruta);
          const enlaces = [...(/<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1] ?? "").matchAll(/<a([^>]*)href="([^"]+)"([^>]*)>/g)].map(
            (m) => [m[0], m[2]] as const,
          );
          const atajo = (href: string) => /aria-keyshortcuts="([^"]+)"/.exec(enlaces.find((m) => m[1] === href)?.[0] ?? "")?.[1];
          expect(enlaces.map((m) => m[1]), `${nombre}: pestañas en ${ruta}`).toEqual(expect.arrayContaining(rutas));
          expect(enlaces.findIndex((m) => m[0].includes('aria-current="page"')), `${nombre}: la marcada en ${ruta}`).toBe(
            enlaces.findIndex((m) => m[1] === rutas[i]),
          );
          // La anterior y la siguiente llevan su atajo de teclado (← y →).
          if (i > 0) expect(atajo(rutas[i - 1]), `${ruta}: la anterior`).toBe("ArrowLeft");
          if (i < rutas.length - 1) expect(atajo(rutas[i + 1]), `${ruta}: la siguiente`).toBe("ArrowRight");
          expect(pagina, ruta).not.toMatch(/<html[^>]*\sdata-vista=/);
          for (const resto of ["pie-profundidad", "data-vista-forzada"]) {
            expect(pagina, `${ruta}: ${resto}`).not.toContain(resto);
          }
        }
      }
    });

    it("en la primera subsección, ninguna ayuda larga; y en ninguna, nombres de variables de entorno", async () => {
      for (const { nombre, rutas } of [...secciones().slice(0, 4), { nombre: "estaciones", rutas: ["/estaciones"] }]) {
        const primera = await html(rutas[0]);
        const ayudas = [...primera.matchAll(/<p[^>]*data-ayuda-seccion[^>]*>([\s\S]*?)<\/p>/g)].map((m) =>
          m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
        );
        for (const a of ayudas) expect(a.length, `${nombre}: «${a.slice(0, 60)}…»`).toBeLessThanOrEqual(200);
        for (const ruta of rutas) {
          // Excepción conocida (ya en main): «Firmware», en «Mantenimiento», remite a SETOPS_FIRMWARE_DIR.
          const pagina = (await html(ruta)).replaceAll("SETOPS_FIRMWARE_DIR", "");
          expect(pagina, ruta).not.toMatch(/SETOPS_[A-Z_]+/);
        }
      }
      // Fuera de esas pantallas, tampoco; solo en /sistema.
      for (const ruta of ["/recetas", "/referencia/cableado", "/informes", `/estaciones/${e.estaciones.caja1.id}/eventos`]) {
        expect(await html(ruta), ruta).not.toMatch(/SETOPS_[A-Z_]+/);
      }
      expect(await html("/sistema")).toMatch(/SETOPS_RETENCION_DIAS/);
    });
  });

  it("/graficas explora las dos cajas, el histórico enlaza a ella y lo que se ve se exporta a CSV", async () => {
    const { id } = e.estaciones.caja1;
    // Desde el histórico de la estación, con su caja y su rango puestos.
    const historico = await html(`/estaciones/${id}/historico?rango=7d`);
    expect(historico).toContain(`href="/graficas?e=${id}&amp;m=humedad,temperatura,co2&amp;r=7d"`);
    // Sin los comentarios con los que React separa los trozos de texto.
    const pagina = (await html(`/graficas?e=${e.estaciones.caja1.id},${e.estaciones.caja2.id}&m=humedad,vpd&r=24h`)).replaceAll("<!-- -->", "");
    expect(pagina).toContain("<h1>Gráficas</h1>");
    expect(pagina).toMatch(/<a[^>]*aria-current="page"[^>]*title="Gráficas"/);
    expect([...pagina.matchAll(/<figure[^>]*data-grafica-explorador[^>]*data-magnitud="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "humedad",
      "vpd",
    ]);
    // Una línea por caja en cada gráfica, y los pasos para acercar con teclado.
    expect(pagina).toContain("caja1 (línea continua, círculos)");
    expect(pagina).toContain("caja2 (línea discontinua, cuadrados)");
    expect(pagina).toMatch(/<a [^>]*href="\/graficas\?[^"]*&amp;z=\d+-\d+">Acercar/);
    expect(pagina).not.toMatch(/SETOPS_[A-Z_]+/);
    // La cabecera dice lo que se ve; el formulario para cambiarlo, en el panel derecho, cerrado.
    expect(pagina).toMatch(/<p data-lo-que-se-ve="true">[^<]+</);
    expect(pagina).not.toMatch(/<aside[^>]*data-panel=/);
    expect(abrePanel(pagina, `/graficas?e=${e.estaciones.caja1.id}%2C${e.estaciones.caja2.id}&m=humedad%2Cvpd&r=24h&panel=configurar`)).toBe("configurar");
    const conPanel = await html(`/graficas?e=${e.estaciones.caja1.id},${e.estaciones.caja2.id}&m=humedad,vpd&r=24h&panel=configurar`);
    expect(conPanel).toMatch(/<aside[^>]*data-panel="configurar"/);
    // Con el panel abierto, la gráfica sigue debajo.
    expect(conPanel).toContain('data-magnitud="vpd"');
    const csv = await e.pedir(`/graficas/exportar.csv?e=${id}&m=humedad,vpd&r=24h`);
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect((await csv.text()).split("\n")[0]).toBe("fecha_hora,estacion,humedad_pct,vpd_kpa");
  });

  it("la cabecera marca la sección actual y la portada no lleva administración", async () => {
    const actual = (pagina: string) =>
      /<nav[^>]*aria-label="Secciones"[^>]*>([\s\S]*?)<\/nav>/
        .exec(pagina)?.[1]
        .match(/<a[^>]*aria-current="page"[^>]*title="([^"(]*?)(?: \([^"]*\))?"/)?.[1];
    const portada = await html("/estaciones");
    // Cada entrada lleva su icono, y el botón de plegar la barra está junto a la marca.
    expect(portada).toMatch(/<svg[^>]*data-icono="panel"/);
    expect(portada).toMatch(/<button[^>]*name="barra"/);
    // Con dos cajas, cada una tiene su entrada y «Todas» no sale en la barra (la página sigue).
    expect(actual(portada)).toBeUndefined();
    expect(portada).not.toContain('data-entrada="todas"');
    expect(actual(await html("/"))).toBe("Panel");
    expect(portada).not.toContain("Copia de seguridad");
    expect(portada).toContain("data-anadir-estacion");
    expect(portada).not.toContain('id="direccion"');
    expect(portada).not.toMatch(/SETOPS_[A-Z_]+/);
    // Lema y conmutador de tema, al pie de la barra lateral.
    expect(/<header[^>]*data-barra-lateral[^>]*>([\s\S]*?)<\/header>/.exec(portada)?.[1]).toMatch(/aria-label="Secciones"[\s\S]*aria-label="Tema"[\s\S]*>estaciones de cultivo</);
    // Flujo y «Especies y recetas» son subsecciones de Cultivos.
    expect(actual(await html("/recetas"))).toBe("Cultivos");
    expect(actual(await html("/flujo"))).toBe("Cultivos");
    expect(actual(await html("/referencia/cableado"))).toBe("Referencia");
    // El panel de inicio: los cultivos en marcha, con su caja.
    const panel = await html("/");
    expect(panel).toContain("<h1>Cultivos en marcha</h1>");
    expect(panel).toMatch(/<li[^>]*data-cultivo="Gírgola de prueba"/);
    expect(panel).not.toContain("Añadir una estación");
  });

  it("/pared va sin barra lateral, con una columna por caja, y el panel la enlaza con una carga completa", async () => {
    const pared = await html("/pared");
    expect(pared).not.toContain('aria-label="Secciones"');
    expect(pared).not.toContain("data-barra-lateral");
    expect(pared).toContain('data-tema-pared="oscuro"');
    expect(pared.match(/<section[^>]*data-caja=/g)?.length).toBe(2);
    expect(pared).toContain('data-pantalla-completa');
    // La barra sigue en el resto de páginas, y el enlace del panel es un <a> normal.
    const panel = await html("/");
    expect(panel).toContain('aria-label="Secciones"');
    expect(panel).toMatch(/<a href="\/pared"[^>]*data-enlace-pared="true">Vista de pared<\/a>/);
    expect(await html("/pared?tema=claro")).toContain('data-tema-pared="claro"');
  });

  it("/placas redirige a /estaciones y /placas/<id> a «Placa y composición», con la placa, sus sensores y sus salidas", async () => {
    const actual = (pagina: string) =>
      /<nav[^>]*aria-label="Secciones"[^>]*>([\s\S]*?)<\/nav>/
        .exec(pagina)?.[1]
        .match(/<a[^>]*aria-current="page"[^>]*title="([^"(]*?)(?: \([^"]*\))?"/)?.[1];
    // La lista de todas las placas ya no existe: la placa de cada estación es una subsección suya.
    const lista = await e.pedir("/placas", { redirect: "manual" });
    expect(lista.status).toBe(308);
    expect(lista.headers.get("location")).toMatch(/\/estaciones$/);
    expect(await html("/")).not.toContain('data-entrada="placas"');
    // La ficha de cada placa es ahora su subsección «Placa y composición»: /placas/<id> redirige.
    const vieja = await e.pedir(`/placas/${e.estaciones.caja2.id}`, { redirect: "manual" });
    expect(vieja.status).toBe(307);
    expect(vieja.headers.get("location")).toMatch(new RegExp(`/estaciones/${e.estaciones.caja2.id}/composicion$`));
    const ficha = await html(`/estaciones/${e.estaciones.caja2.id}/composicion`);
    // En la barra, marca la estación.
    expect(actual(ficha)).toBe("caja2");
    expect(ficha).toMatch(/<li data-pestana="composicion"><a[^>]*aria-current="page"/);
    expect(ficha).not.toContain('data-pestana="placa"');
    // Arriba las salidas y los sensores; la placa (chip y red) ya no está aquí, sino en «Diagnóstico».
    expect([...ficha.matchAll(/<section id="(placa|sensores|salidas)"/g)].map((m) => m[1])).toEqual(["salidas", "sensores"]);
    expect(ficha).toMatch(/<tr data-sensor="sht45" data-responde="false"/);
    expect(ficha).toMatch(/<tr data-sensor="scd40" data-responde="true"/);
    expect([...ficha.matchAll(/<tr data-salida="([^"]+)"/g)].map((m) => m[1])).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(ficha).toContain('data-menu-salida="ventilador"');
    // La corrección de calibración del SHT45: con el sensor caído no hay nada
    // medido, pero el formulario está, con la corrección en uso (0 de fábrica).
    expect(ficha).toContain('<section id="correccion">');
    expect(ficha).toMatch(/<form[^>]*data-correccion="true"/);
    expect(ficha).toMatch(/name="correccion_humedad_pct"[^>]*value="0"/);
    expect(ficha).toMatch(/<tr data-variable="humedad_pct">.*?<td data-medido="true">—<\/td>/);
    const sana = await html(`/estaciones/${e.estaciones.caja1.id}/composicion`);
    expect(sana).toMatch(/<tr data-variable="humedad_pct">.*?<td data-medido="true">[\d,]+ %<\/td>/);
    expect(sana).toMatch(/<tr data-variable="temperatura_c">.*?<td data-corregido="true">[\d,]+ °C<\/td>/);
    expect((await e.pedir("/placas/999999")).status).toBe(404);
  });

  it("«Placa y composición» dibuja el esquema de esa estación, con su estado, su tabla enlazada y el archivo SVG", async () => {
    const id = e.estaciones.caja2.id;
    const ficha = await html(`/estaciones/${id}/composicion`);
    const bloque = /<section id="esquema"[^>]*>([\s\S]*?)<\/section>/.exec(ficha)?.[1] ?? "";
    const svg = /<svg [^>]*role="img"[\s\S]*?<\/svg>/.exec(bloque)?.[0] ?? "";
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
    expect(await html("/referencia/cableado")).toContain(`href="/estaciones/${id}/composicion#esquema"`);
  });

  it("el configurador de /referencia/cableado funciona sin JavaScript: preajuste, añadir y quitar, partir de una estación y el «Armado»", async () => {
    // Sigue las redirecciones como un navegador, y devuelve la ruta final y su HTML.
    const ir = async (ruta: string): Promise<{ ruta: string; pagina: string }> => {
      const r = await e.pedir(ruta, { redirect: "manual" });
      const destino = r.headers.get("location");
      if (r.status >= 300 && r.status < 400 && destino) {
        const url = new URL(destino, e.url);
        return ir(url.pathname + url.search);
      }
      expect(r.status, `GET ${ruta}`).toBe(200);
      return { ruta, pagina: await r.text() };
    };
    /** Lo que mandaría el formulario del configurador tal como sale, con un botón pulsado. */
    const enviar = (pagina: string, boton: Record<string, string> = {}): string => {
      const form = /<form[^>]*data-configurador[^>]*>([\s\S]*?)<\/form>/.exec(pagina)![1];
      const q = new URLSearchParams();
      for (const m of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) q.set(m[1], m[2]);
      // Los atributos, en cualquier orden: React pone `checked` entre `name` y `value`.
      for (const [casilla] of form.matchAll(/<input[^>]*type="checkbox"[^>]*>/g)) {
        if (casilla.includes('checked=""')) q.set(/ name="([^"]+)"/.exec(casilla)![1], / value="([^"]*)"/.exec(casilla)![1]);
      }
      for (const m of form.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
        const elegida = /<option value="([^"]*)" selected=""/.exec(m[2]);
        if (elegida) q.set(m[1], elegida[1]);
      }
      for (const [k, v] of Object.entries(boton)) q.set(k, v);
      return `/referencia/cableado?${q.toString()}`;
    };

    // El preajuste de las cajas del proyecto: cuatro KY-019, con S, + y −.
    const ky = await html("/referencia/cableado?preajuste=con-reles-ky019");
    expect(ky).toMatch(/<a[^>]*aria-current="page"[^>]*>Con relés KY-019<\/a>/);
    expect(ky).toContain("Relé atomizador A · S");
    expect(ky).toContain('data-material="conmutador-ky-019"');
    for (const marca of ["data-materiales", "data-presupuesto", "data-conexiones", "data-pasos"]) expect(ky, marca).toContain(marca);

    // Añadir una luz: vuelve a una URL limpia con la salida nueva en el primer GPIO libre.
    const conLuz = await ir(enviar(ky, { accion: "anadir", nueva: "luz" }));
    expect(conLuz.ruta).not.toContain("accion=");
    expect(conLuz.pagina).toContain('data-salida="luz"');
    expect(conLuz.pagina).toContain("MOSFET luz");
    expect(conLuz.pagina).not.toMatch(/aria-current="page"[^>]*>Con relés KY-019/);
    // Un GPIO repetido no deja ver el resultado y lo dice en su campo.
    const malo = await html(enviar(conLuz.pagina, { p4: "25" }));
    expect(malo).toContain("data-errores-configurador");
    expect(malo).toMatch(/id="cfg-p4"[^>]*aria-invalid="true"/);
    expect(malo).not.toContain("data-pasos");
    // Quitarla.
    const sinLuz = await ir(enviar(conLuz.pagina, { accion: "quitar-4" }));
    expect(sinLuz.pagina).not.toContain('data-salida="luz"');

    // «Partir de mi estación»: su composición, a la URL del configurador.
    const { id } = e.estaciones.caja1;
    expect(ky).toContain("data-partir-de-estacion");
    const deEstacion = await ir(`/referencia/cableado?estacion=${id}`);
    expect(deEstacion.ruta).toMatch(/^\/referencia\/cableado\?n=\d+&/);
    expect(deEstacion.pagina).toContain('data-salida="ventilador"');
    expect((await html("/referencia/cableado?estacion=999")).includes("data-error-estacion")).toBe(true);

    // El «Armado» de la estación, enlazado desde su subsección «Placa y composición».
    const composicion = await html(rutaPagina(id, "composicion"));
    expect(composicion).toContain(`href="/estaciones/${id}/composicion/armado"`);
    const armado = await html(`/estaciones/${id}/composicion/armado`);
    expect(armado).toContain("data-armado-estacion");
    expect(armado).toContain("Esquema de conexión de caja1");
    for (const marca of ["data-materiales", "data-conexiones", "data-pasos"]) expect(armado, marca).toContain(marca);
    expect((await e.pedir("/estaciones/999/composicion/armado")).status).toBe(404);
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

  it("ayuda, glosario y novedades: /referencia/ayuda con cada término, /referencia/novedades con la versión, y el «?» enlaza a su término", async () => {
    const ayuda = await html("/referencia/ayuda");
    for (const termino of ["vpd", "punto-de-rocio", "banda", "rafagas", "manda", "eficiencia-biologica", "oleada", "autocalibracion-co2", "pausa", "fuera-de-servicio"]) {
      expect(ayuda).toContain(`<dt id="${termino}"`);
    }
    expect(ayuda).toContain("docs/problemas.md");
    const novedades = await html("/referencia/novedades");
    expect(novedades).toMatch(/data-version-web="true">\d+\.\d+\.\d+</);
    // «Diagnóstico» de una estación lleva el «?» del VPD, que lleva a su término.
    const diagnostico = await html(rutaPagina(e.estaciones.caja1.id, "diagnostico"));
    expect(diagnostico).toContain('data-ayuda-termino="vpd"');
    expect(diagnostico).toContain('href="/referencia/ayuda#vpd"');
  });

  it("/sistema son los ajustes con su índice, y lo que fue de Sistema redirige a Referencia", async () => {
    const pagina = await html("/sistema");
    const titulos = [...pagina.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(titulos).toEqual(["Estaciones", "Alertas e informe", "Agua y energía", "Etiquetas con QR", "Calendario en otras aplicaciones", "Copia de seguridad", "Atajos de teclado", "Como aplicación", "Acceso", "Restablecer", "Solo desde el despliegue"]);
    expect(pagina).toMatch(/<nav[^>]*aria-label="Grupos de ajustes"/);
    // Las pestañas: Ajustes, Vistas, Integraciones, Versión y Papelera.
    const pestanas = /<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1] ?? "";
    expect([...pestanas.matchAll(/<a[^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/sistema", "/sistema/vistas", "/sistema/integraciones", "/sistema/firmware", "/sistema/version", "/sistema/papelera", "/sistema/errores"]);
    // Sin SETOPS_API_TOKEN, el calendario en iCal no responde.
    expect(pagina).toContain('data-calendario-ics="sin-token"');
    expect((await e.pedir("/api/v1/calendario.ics")).status).toBe(401);
    expect(pagina).toContain("Hay 2 estaciones dadas de alta.");
    expect(pagina).toContain('href="/api/copia"');
    // La versión tiene su pestaña.
    expect(await html("/sistema/version")).toMatch(/<section id="version"/);
    // Las direcciones de antes llevan a Referencia, con su consulta.
    for (const { source, destination } of REDIRECCIONES_REFERENCIA) {
      const desde = source.replace(":resto*", "botones");
      const r = await e.pedir(`${desde}?x=1`, { redirect: "manual" });
      expect(r.status, desde).toBe(308);
      expect(r.headers.get("location"), desde).toBe(`${destination.replace(":resto*", "botones")}?x=1`);
    }
    const raiz = await e.pedir("/referencia", { redirect: "manual" });
    expect(new URL(raiz.headers.get("location")!, e.url).pathname).toBe("/referencia/ayuda");
    const cableado = await html("/referencia/cableado");
    expect(/<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(cableado)?.[1]).toContain('href="/referencia/componentes"');
  });

  it("/referencia/componentes enseña el catálogo, con una sección por componente y sus ejemplos", async () => {
    const pagina = await html("/referencia/componentes");
    expect(/<title>([^<]*)<\/title>/.exec(pagina)?.[1]).toBe("Componentes · Referencia · setops");
    const secciones = [...pagina.matchAll(/<section id="([^"]+)" data-catalogo="/g)].map((m) => m[1]);
    expect(secciones).toEqual(SECCIONES_CATALOGO.map((s) => s.id));
    expect(secciones).toEqual(expect.arrayContaining(["botones", "insignias", "tabla", "tabla-datos", "campos", "confirmacion", "paleta", "grafica", "mapa-calor", "distribucion", "micelio"]));
    // La tabla de datos se ordena, se filtra y se pagina desde la URL, sin JavaScript.
    const lotes = (h: string) => [...h.matchAll(/<tr[^>]*data-lote="(\d+)"/g)].map((m) => Number(m[1]));
    expect(lotes(pagina)).toEqual([1, 2, 3, 4, 5]);
    const ordenada = await html("/referencia/componentes?lotes-orden=cosechado&lotes-filtro-caja=caja2&lotes-pagina=2");
    expect(ordenada).toMatch(/aria-sort="descending" data-columna="cosechado"/);
    expect(lotes(ordenada)).toEqual([10]);
    expect(ordenada).toContain("Del 6 al 6 de 6");
    // Tres gráficas de una serie, la de varias cajas del explorador, la de la actividad del micelio,
    // dos mapas de calor y un histograma; aparte, las barras por día de la actividad (tres
    // salidas, la potencia o el brillo medio de la regulada, la energía y el agua).
    expect(pagina.match(/<figure[^>]*data-grafica-lineas=/g)).toHaveLength(3);
    expect(pagina.match(/<figure[^>]*data-grafica-explorador/g)).toHaveLength(2);
    expect(pagina.match(/<figure[^>]*data-grafica-barras/g)).toHaveLength(6);
    expect(pagina.match(/<figure[^>]*data-mapa-calor/g)).toHaveLength(2);
    expect(pagina.match(/<figure[^>]*data-grafica-distribucion/g)).toHaveLength(1);
    expect(pagina).toMatch(/<details[^>]*data-boton-confirmar/);
    // La cabecera de sección, de ejemplo: un <h3> con sus pestañas (enlaces) y la actual marcada.
    const pieza = /<section id="pestanas" data-catalogo="[^"]*"[^>]*>([\s\S]*?)<\/section>/.exec(pagina)?.[1] ?? "";
    expect(pieza).toMatch(/<header[^>]*data-cabecera-seccion[^>]*>(?:<div[^>]*>)*<h3>/);
    expect(pieza).toMatch(/<li data-pestana="resumen"><a[^>]*aria-current="page"/);
    // Las de ejemplo no llevan las flechas: son de la cabecera de la página.
    expect(pieza).not.toContain("aria-keyshortcuts");
    expect(pagina).not.toContain("data-pestana-actual");
    // El panel derecho va por la URL: funciona sin JavaScript.
    expect(pagina).not.toMatch(/<aside[^>]*data-panel=/);
    expect(await html("/referencia/componentes?panel=ejemplo")).toMatch(/<aside[^>]*data-panel="ejemplo"/);
    // Cada sección tiene también su propia dirección, con solo esa sección (para mirarla o capturarla).
    const sola = await html("/referencia/componentes/fundamentos");
    expect([...sola.matchAll(/<section id="([^"]+)" data-catalogo="/g)].map((m) => m[1])).toEqual(["fundamentos"]);
    expect(/<title>([^<]*)<\/title>/.exec(sola)?.[1]).toBe(`${SECCIONES_CATALOGO[0].titulo} · Componentes · Referencia · setops`);
    expect((await e.pedir("/referencia/componentes/no-existe")).status).toBe(404);
  });

  it("la búsqueda global encuentra por nombre sin mirar acentos, en /buscar (sin JavaScript) y en la ruta de la paleta", async () => {
    // «Buscar» está en la barra de todas las páginas, como enlace a /buscar.
    expect(await html("/")).toMatch(/<a[^>]*data-buscar="true"[^>]*href="\/buscar"/);
    const pagina = await html("/buscar?q=HISTORICO%20caja1");
    expect(/<title>([^<]*)<\/title>/.exec(pagina)?.[1]).toBe("Buscar · setops");
    expect(pagina).toMatch(/<section[^>]*data-grupo="pagina"[^>]*><h2>Páginas<\/h2>/);
    expect(pagina).toContain(`href="/estaciones/${e.estaciones.caja1.id}/historico"`);
    expect(pagina).toMatch(/<mark[^>]*>Histórico<\/mark>/);
    expect(await html("/buscar?q=zzzz")).toContain("Sin resultados para «zzzz».");
    // Sin consulta, los atajos.
    expect(await html("/buscar")).toContain('data-resultado="accion-cultivo"');

    const r = await e.pedir("/api/buscar?q=girgola");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const { consulta, grupos } = (await r.json()) as { consulta: string; grupos: { tipo: string; resultados: { titulo: string; href: string }[] }[] };
    expect(consulta).toBe("girgola");
    expect(grupos.find((g) => g.tipo === "especie")?.resultados[0]).toMatchObject({ titulo: "Gírgola", href: "/recetas#girgola" });
    expect(await html("/recetas")).toContain('id="girgola"');
    // El ancla a la que lleva una receta existe en /recetas.
    const receta = grupos.find((g) => g.tipo === "receta")!.resultados[0];
    expect(await html("/recetas")).toContain(`id="${receta.href.split("#")[1]}"`);
  });

  it("/cultivos, /recetas y /sistema llevan su cabecera de sección, con su entrada de la barra marcada, y cada página su título", async () => {
    const actual = (pagina: string) =>
      /<nav[^>]*aria-label="Secciones"[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1].match(/<a[^>]*aria-current="page"[^>]*title="([^"(]*?)(?: \([^"]*\))?"/)?.[1];
    const pestana = (pagina: string) =>
      /<nav[^>]*data-pestanas[^>]*>([\s\S]*?)<\/nav>/.exec(pagina)?.[1].match(/<a[^>]*aria-current="page"[^>]*>([^<]*)</)?.[1];
    const titulo = (pagina: string) => /<title>([^<]*)<\/title>/.exec(pagina)?.[1];
    const h1 = (pagina: string) => /<header[^>]*data-cabecera-seccion[^>]*>[\s\S]*?<h1>([\s\S]*?)<\/h1>/.exec(pagina)?.[1].replace(/<[\s\S]*$/, "");
    // El formulario de alta (con su lista de especies) está en el panel derecho.
    const cultivos = await html("/cultivos?panel=nuevo");
    const recetas = await html("/recetas");
    const sistema = await html("/sistema");
    // /especies se juntó con las recetas: redirige (el navegador conserva el ancla de la especie).
    const antigua = await e.pedir("/especies", { redirect: "manual" });
    expect(antigua.status).toBe(308);
    expect(new URL(antigua.headers.get("location")!, e.url).pathname).toBe("/recetas");
    // «Especies y recetas» es una subsección de Cultivos: marca su entrada y su pestaña.
    expect([actual(cultivos), actual(recetas), actual(sistema)]).toEqual(["Cultivos", "Cultivos", "Sistema"]);
    // El <h1> es el de la sección en todas sus pestañas; la pestaña marcada dice dónde se está.
    expect([h1(cultivos), h1(recetas), h1(sistema)]).toEqual(["Cultivos", "Cultivos", "Sistema"]);
    expect(pestana(cultivos)).toBe("En curso");
    expect(pestana(recetas)).toBe("Especies y recetas");
    // El alta de una receta es el panel derecho.
    expect(recetas).not.toMatch(/<aside[^>]*data-panel=/);
    expect(recetas).toContain('href="/recetas?panel=nueva-receta"');
    expect(await html("/recetas?panel=nueva-receta")).toMatch(/<aside[^>]*data-panel="nueva-receta"/);
    expect(pestana(sistema)).toBe("Ajustes");
    expect(recetas.match(/data-especie="/g)).toHaveLength(ESPECIES.length);
    expect(cultivos).toMatch(/<datalist id="[^"]*especies[^"]*">/);
    expect([titulo(cultivos), titulo(recetas), titulo(sistema)]).toEqual([
      "Cultivos · setops",
      "Especies y recetas · Cultivos · setops",
      "Sistema · setops",
    ]);
  });

  it("lo que no se puede deshacer pide confirmar (el envío va dentro de un <details> cerrado); lo que va a la papelera, no", async () => {
    // Cada formulario de esas acciones, dentro de su <details> de BotonConfirmar sin abrir.
    const dentroDeConfirmacion = (pagina: string, campo: string) => {
      const bloques = pagina.match(/<details[^>]*data-boton-confirmar[^>]*>[\s\S]*?<\/details>/g) ?? [];
      return bloques.filter((b) => b.includes(`name="${campo}"`) && b.includes('type="submit"'));
    };
    const cultivo = await cultivoEntero(cultivoId);
    const enCultivo = dentroDeConfirmacion(cultivo, "id");
    // Borrar una anotación y cancelar un cambio de fase van a la papelera: un botón, sin preguntar.
    expect(enCultivo.some((b) => b.includes("Borrar la anotación del"))).toBe(false);
    expect(enCultivo.some((b) => b.includes("Cancelar"))).toBe(false);
    expect(cultivo).toMatch(/<form[^>]*>(?:(?!<\/form>)[\s\S])*aria-label="Borrar la anotación del [^"]+"[^>]*>Borrar<\/button><\/form>/);
    expect(cultivo).toMatch(/<form[^>]*>(?:(?!<\/form>)[\s\S])*aria-label="Cancelar «[^"]+"[^>]*>Cancelar<\/button><\/form>/);
    // Borrar el cultivo entero sí pregunta.
    expect((await cultivoEntero(cultivoId)).match(/<details[^>]*data-boton-confirmar[^>]*>[\s\S]*?<\/details>/g)?.some((b) => b.includes("Sí, borrar el cultivo"))).toBe(true);
    expect(cultivo).toContain("120 g");

    const recetas = await html("/recetas");
    expect(dentroDeConfirmacion(recetas, "id").some((b) => b.includes("Borrar la receta «Receta propia»"))).toBe(true);

    const panel = await panelEntero(e.estaciones.caja1.id);
    expect(dentroDeConfirmacion(panel, "perfil_id").some((b) => b.includes("Borrar el perfil «Perfil propio»"))).toBe(true);

    for (const pagina of [cultivo, recetas, panel]) {
      expect(pagina).not.toMatch(/<details[^>]*data-boton-confirmar[^>]*\sopen/);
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
    const avisos = (pagina: string) => /<ul[^>]*aria-label="Avisos">([\s\S]*?)<\/ul>/.exec(pagina)?.[1] ?? "";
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
      expect(sinAgua.match(/<span[^>]*data-detalle-salida[^>]*>Apagado: el flotador no detecta agua en el depósito/g)).toHaveLength(2);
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
      (/<div[^>]*data-avisos-temporales[^>]*>([\s\S]*?)<\/div>(?=<script|<\/body|<!--|<div hidden)/.exec(pagina)?.[1] ?? "SIN REGIÓN")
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
    expect(/<title>([^<]*)<\/title>/.exec(papelera)?.[1]).toBe("Papelera · Sistema · setops");
    expect(papelera).toMatch(/data-papelera-grupo="anotacion"/);
    expect(papelera).toContain("120 g · Primera oleada");
    expect(papelera).toMatch(/<details[^>]*data-boton-confirmar[^>]*><summary aria-label="Borrar del todo la anotación del [^"]+">Borrar del todo…<\/summary>/);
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
