// Catálogo de componentes (/sistema/componentes): enseña cada componente compartido con sus
// variantes, con datos fijos, y está enlazado desde /sistema.

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { leerEstilos } from "./hojas";

// El panel derecho usa el router de Next para cerrarse con Escape: aquí no hay router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const compartidos = await import("@/app/componentes/compartidos");
const { default: Catalogo, metadata } = await import("@/app/sistema/componentes/page");
const { SECCIONES_CATALOGO } = await import("@/app/sistema/componentes/secciones");

const pintar = async (parametros: Record<string, string> = {}) =>
  renderToStaticMarkup(await Catalogo({ searchParams: Promise.resolve(parametros) }));

const fuente = (ruta: string) => readFileSync(new URL(`../src/app/${ruta}`, import.meta.url), "utf8");

describe("catálogo de componentes", () => {
  it("tiene una sección por componente, en el orden del índice, cada una con su ancla", async () => {
    const html = await pintar();
    expect(metadata.title).toBe("Catálogo de componentes");
    const secciones = [...html.matchAll(/<section id="([^"]+)" data-catalogo="([^"]+)"><h2>([^<]*)<\/h2>/g)];
    expect(secciones.map((m) => m[1])).toEqual(SECCIONES_CATALOGO.map((s) => s.id));
    expect(secciones.map((m) => m[3])).toEqual(SECCIONES_CATALOGO.map((s) => s.titulo));
    for (const m of secciones) expect(m[2]).toBe(m[1]);
    const indice = /<ul class="indice-catalogo">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
    expect([...indice.matchAll(/<a href="#([^"]+)">/g)].map((m) => m[1])).toEqual(SECCIONES_CATALOGO.map((s) => s.id));
    expect(new Set(SECCIONES_CATALOGO.map((s) => s.id)).size).toBe(SECCIONES_CATALOGO.length);
  });

  it("cubre lo que pide la hoja de ruta", () => {
    expect(SECCIONES_CATALOGO.map((s) => s.id)).toEqual(
      expect.arrayContaining([
        "botones",
        "insignias",
        "resultado",
        "ayuda-y-estados",
        "seccion",
        "tarjetas",
        "tabla",
        "campos",
        "pestanas",
        "panel-derecho",
        "confirmacion",
        "tareas",
        "flujo",
        "minigrafica",
        "grafica",
      ]),
    );
  });

  it("enseña todos los componentes de compartidos.tsx: uno nuevo tiene que añadirse al catálogo", () => {
    const pagina = fuente("sistema/componentes/page.tsx");
    const componentes = Object.entries(compartidos)
      .filter(([nombre, valor]) => typeof valor === "function" && /^[A-Z]/.test(nombre))
      .map(([nombre]) => nombre);
    expect(componentes).toEqual(expect.arrayContaining(["MensajeResultado", "Ayuda", "Vacio", "NoDisponible", "Seccion", "Insignia"]));
    for (const nombre of componentes) expect(pagina, nombre).toContain(`<${nombre}`);
  });

  it("enseña las variantes de cada pieza", async () => {
    const html = await pintar();
    // Botones: el principal, las tres variantes, el pequeño, inactivo, ocupado y el enlace.
    for (const clase of ["secundario", "discreto", "peligro", "pequeno", "secundario pequeno"]) {
      expect(html).toContain(`<button type="button" class="${clase}">`);
    }
    expect(html).toContain('<button type="button">Aplicar a la estación</button>');
    expect(html).toMatch(/<button type="button" disabled="">/);
    expect(html).toMatch(/<button type="button" disabled="" aria-busy="true">/);
    expect(html).toContain('class="boton secundario"');
    // Insignias: los cuatro tonos.
    for (const tono of ["bien", "aviso", "grave", "neutro"]) expect(html).toContain(`class="insignia insignia-${tono}"`);
    // MensajeResultado: bien, mal, con errores y esperando.
    expect(html.match(/data-resultado="bien"/g)).toHaveLength(1);
    expect(html.match(/data-resultado="mal"/g)).toHaveLength(2);
    expect(html.match(/data-resultado="esperando"/g)).toHaveLength(1);
    expect(html).toContain("<li>Humedad objetivo: entre 40 y 99 %.</li>");
    // Ayuda, Vacio, NoDisponible.
    for (const clase of ["ayuda-seccion", "vacio", "no-disponible", "advertencia", "avisos", "alertas"]) {
      expect(html).toContain(`class="${clase}"`);
    }
    // Seccion con acciones.
    expect(html).toContain('<div class="titulo-seccion"><h3>Eventos</h3>');
    // Tarjetas, tabla y campos.
    expect(html).toContain('<li class="tarjeta">');
    expect(html).toContain('<li class="tarjeta caducada">');
    expect(html).toContain("<caption>Cosechas del cultivo, por oleada</caption>");
    for (const clase of ["campo", "campo cambiado", "campo invalido", "con-unidad", "casilla"]) {
      expect(html).toContain(`class="${clase}"`);
    }
    // Lista de tareas: una de cada urgencia, completa y compacta.
    const urgencias = [...html.matchAll(/data-urgencia="([^"]+)"/g)].map((m) => m[1]);
    expect(urgencias).toEqual(["vencida", "hoy", "proxima", "sin_fecha", "hecha", "vencida", "hoy", "proxima"]);
    // Flujo: tres fases, la segunda resaltada y con sus dos cultivos; y uno con ramas (cuatro
    // fases, salidas en lista y un cultivo en su segunda vuelta), con los botones de salida.
    expect(html.match(/class="nodo-flujo"/g)).toHaveLength(7);
    expect(html).toMatch(/data-fase="Inducción" data-fase-actual="si" aria-current="step"/);
    expect(html.match(/class="cultivo-flujo"/g)).toHaveLength(3);
    expect(html.match(/<ul class="salidas-flujo"/g)).toHaveLength(3);
    expect(html).toContain("2.ª vuelta");
    expect(html).toContain('data-formulario="salidas"');
    // El dibujo: la lineal en una fila de tres niveles; la de oleadas, con la rama tras la
    // fructificación en dos filas del tercer nivel y la vuelta del reposo marcada.
    expect([...html.matchAll(/data-flujo="ejemplo"[\s\S]*?<\/ol>/g)][0]?.[0].match(/style="--col:\d+;--fil:\d+;--ord:\d+"/g)).toEqual([
      'style="--col:1;--fil:1;--ord:1"',
      'style="--col:2;--fil:1;--ord:2"',
      'style="--col:3;--fil:1;--ord:3"',
    ]);
    const oleadas = /<div class="flujo-grafo" data-flujo="ejemplo-oleadas"([^>]*)>([\s\S]*?)<\/ol>/.exec(html);
    expect(oleadas?.[1]).toContain('data-vueltas="si"');
    expect(oleadas?.[1]).not.toContain("data-lineal");
    expect([...(oleadas?.[2] ?? "").matchAll(/data-fase="([^"]+)"[\s\S]*?style="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["Incubación", "--col:1;--fil:1;--ord:1"],
      ["Fructificación", "--col:2;--fil:1;--ord:2"],
      ["Reposo", "--col:3;--fil:1;--ord:3"],
      ["Bloque agotado", "--col:3;--fil:2;--ord:4"],
    ]);
    // La vista previa del calendario de la de oleadas: incubación y la fructificación que espera.
    expect([...html.matchAll(/data-paso-previa="([^"]+)"(?: data-espera="([^"]+)")?/g)].map((m) => [m[1], m[2] ?? null])).toEqual([
      ["Incubación", null],
      ["Fructificación", "hito-o-decision"],
    ]);
    // Las flechas se trazan en el navegador: en el HTML va el SVG vacío y oculto.
    expect(html.match(/<svg class="flechas-flujo" aria-hidden="true"/g)).toHaveLength(2);
    // Minigráficas: los tres tonos (y la de la actividad del micelio). Gráficas: banda, máximo y sin datos.
    expect([...html.matchAll(/data-minigrafica="([^"]+)"/g)].map((m) => m[1])).toEqual(["hr", "co2", "temp", "co2"]);
    expect(html.match(/<figure class="grafica (?:hr|co2|temp)"/g)).toHaveLength(3);
    // La de varias cajas (y la de la actividad del micelio, que es la misma): una línea por
    // caja, cada una con su trazo, y las marcas del periodo.
    expect(html.match(/<figure class="grafica grafica-explorador"/g)).toHaveLength(2);
    expect(html).toContain("data-explicacion-micelio");
    expect(html).toContain('class="serie-explorador serie-e1"');
    expect(html).toContain('class="marca-explorador marca-alerta"');
    expect(html).toContain('class="banda"');
    expect(html).toContain('class="maximo"');
    expect(html).toContain("Sin datos en este periodo.");
    // Modal de confirmación: sin JavaScript, el desplegable de BotonConfirmar.
    expect(html).toContain('<details class="boton-confirmar">');
    expect(html.match(/data-ejemplo-confirmar=/g)).toHaveLength(2);
  });

  it("los datos son fijos: dos pintadas dan lo mismo", async () => {
    expect(await pintar()).toBe(await pintar());
  });

  it("lo que actuaría sobre datos reales no se puede pulsar", async () => {
    const html = await pintar();
    const inertes = html.split(/<div inert="">/).slice(1);
    // Las tareas, los dos flujos y el estado vacío con su botón de ejemplo.
    expect(inertes).toHaveLength(5);
    expect(inertes.filter((t) => t.startsWith('<div class="vacio vacio-completo"'))).toHaveLength(1);
    expect(inertes.filter((t) => t.startsWith('<ul class="lista-tareas"'))).toHaveLength(2);
    expect(inertes.filter((t) => t.startsWith('<div class="flujo-grafo"'))).toHaveLength(2);
    // Fuera de esos bloques no hay tareas ni cultivos de ejemplo.
    expect(html.split(/<div inert="">/)[0]).not.toMatch(/data-tarea=|data-cultivo-fase-id=/);
  });

  it("la cabecera de sección de ejemplo es un <h3> que no se pega, con sus pestañas y la actual marcada", async () => {
    const html = await pintar();
    const pieza = /<header class="cabecera-seccion no-pegada"[^>]*>([\s\S]*?)<\/header>/.exec(html)?.[1] ?? "";
    expect(pieza).toContain("<h3>Cultivo de ejemplo</h3>");
    const pestanas = /<nav class="pestanas" aria-label="Pestañas de ejemplo"[^>]*>([\s\S]*?)<\/nav>/.exec(pieza)?.[1] ?? "";
    expect([...pestanas.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(["Resumen", "Fases", "Diario"]);
    expect(pestanas.match(/aria-current="page"[^>]*>([^<]*)</)?.[1]).toBe("Resumen");
    // Dentro de la página no le quita las flechas a la cabecera de arriba.
    expect(pestanas).not.toContain("aria-keyshortcuts");
    // Ni `?pestana=` ni la navegación lateral de antes.
    const conPestana = await pintar({ pestana: "fases" });
    expect(/aria-label="Pestañas de ejemplo"[\s\S]*?aria-current="page"[^>]*>([^<]*)</.exec(conPestana)?.[1]).toBe("Resumen");
    expect(html).not.toContain("nav-lateral");
  });

  it("el panel derecho se abre con ?panel=ejemplo y se cierra con un enlace", async () => {
    const cerrado = await pintar();
    expect(cerrado).toContain('href="/sistema/componentes?panel=ejemplo"');
    expect(cerrado).not.toContain('class="panel-derecho"');
    const abierto = await pintar({ panel: "ejemplo" });
    expect(abierto).toMatch(/<aside class="panel-derecho"[^>]*data-panel="ejemplo"/);
    const cerrar = /<a[^>]*data-cierra-panel[^>]*>/.exec(abierto)?.[0] ?? "";
    expect(cerrar).toContain('href="/sistema/componentes"');
    expect(await pintar({ panel: "otro" })).not.toContain('class="panel-derecho"');
  });

  it("no lleva estilos en línea ni colores escritos a mano, y sus clases propias están en su hoja", async () => {
    const html = await pintar({ panel: "ejemplo" });
    // Fuera de los SVG, lo único que va en línea son las variables con las que un dibujo en
    // HTML coloca sus piezas (`--i:12.5;--l:40` en la línea de vida): números, nunca colores
    // ni medidas.
    const enLinea = [...html.replace(/<svg[\s\S]*?<\/svg>/g, "").matchAll(/ style="([^"]*)"/g)].map((m) => m[1]);
    expect(enLinea.filter((e) => !/^(?:--[a-z]+:\d+(?:\.\d+)?;?)+$/.test(e))).toEqual([]);
    const css = leerEstilos();
    for (const clase of ["indice-catalogo", "ejemplos", "ejemplo", "ejemplo-nombre"]) {
      expect(html).toContain(clase);
      expect(css, clase).toMatch(new RegExp(`\\n\\.${clase} \\{`));
    }
  });

  it("está enlazado desde /sistema", () => {
    expect(fuente("sistema/page.tsx")).toContain('<Link href="/sistema/componentes">catálogo de componentes</Link>');
  });
});
