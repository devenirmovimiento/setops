// Catálogo de componentes (/referencia/componentes): enseña cada componente compartido con sus
// variantes, con datos fijos, y es una pestaña de Referencia.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// El panel derecho usa el router de Next para cerrarse con Escape: aquí no hay router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const compartidos = await import("@/app/componentes/compartidos");
const { default: Catalogo, metadata } = await import("@/app/referencia/componentes/page");
const { SECCIONES_CATALOGO } = await import("@/app/referencia/componentes/secciones");
const { PIEZAS } = await import("@/app/referencia/componentes/piezas");
const { default: SeccionCatalogo, generateMetadata } = await import("@/app/referencia/componentes/[seccion]/page");
const { GRUPOS_COLOR, GRUPOS_SEMANTICOS, SOMBRAS, CAPAS, FUENTES, PESOS, INTERLINEAS, GROSORES, LETRAS, ESPACIOS, RADIOS, OTROS_TOKENS } =
  await import("@/app/referencia/componentes/piezas/fundamentos");
const { PALETA } = await import("@/lib/paleta");

const pintar = async (parametros: Record<string, string> = {}) =>
  renderToStaticMarkup(await Catalogo({ searchParams: Promise.resolve(parametros) }));

const pintarSeccion = async (seccion: string, parametros: Record<string, string> = {}) =>
  renderToStaticMarkup(await SeccionCatalogo({ params: Promise.resolve({ seccion }), searchParams: Promise.resolve(parametros) }));

const fuente = (ruta: string) => readFileSync(new URL(`../src/app/${ruta}`, import.meta.url), "utf8");

const SRC = new URL("../src/", import.meta.url).pathname;
/** Los .ts y .tsx de una carpeta de src/, con sus subcarpetas. */
function archivos(carpeta: string): string[] {
  const res: string[] = [];
  const recorrer = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) recorrer(p);
      else if (/\.tsx?$/.test(f)) res.push(p);
    }
  };
  recorrer(path.join(SRC, carpeta));
  return res;
}
const CATALOGO = path.join(SRC, "app/referencia/componentes");
/** Todo el código del catálogo: la página, sus secciones y sus ejemplos. */
const fuenteCatalogo = () => archivos("app/referencia/componentes").map((f) => readFileSync(f, "utf8")).join("\n");

/**
 * Compartidos que el catálogo no enseña, cada uno con su porqué. Uno nuevo aquí tiene que
 * tener una razón que no resuelva un ejemplo con datos fijos.
 */
const FUERA_DEL_CATALOGO: Record<string, string> = {
  PedirClave: "enfoca su campo al salir: en el catálogo se llevaría el foco y la página al abrirla. Lo enseñan `LucesAMano` y `MenuSalida` al pulsar",
  AutoRefresco:
    "pide la página cada pocos segundos y abre el flujo de eventos del servidor: en el catálogo la recargaría sin parar y su hora no sería fija",
  AbrirPlegada: "no pinta nada: abre la sección plegada a la que apunta el ancla de la dirección",
  RecordarDensidad: "no pinta nada: guarda en una cookie lo que se acaba de elegir",
  RedirigirAncla: "no pinta nada: lleva a otra página a quien llega con el ancla de una sección que se mudó",
  PanelEditarTarea:
    "lee de la base la tarea que pide el ?panel= de la página; lo que pinta es el FormularioTarea en modo edición, que sí está en el catálogo",
};

describe("catálogo de componentes", () => {
  it("tiene una sección por componente, en el orden del índice, cada una con su ancla", async () => {
    const html = await pintar();
    expect(metadata.title).toBe("Componentes · Referencia");
    const secciones = [...html.matchAll(/<section id="([^"]+)" data-catalogo="([^"]+)"><h2>([^<]*)<\/h2>/g)];
    expect(secciones.map((m) => m[1])).toEqual(SECCIONES_CATALOGO.map((s) => s.id));
    expect(secciones.map((m) => m[3])).toEqual(SECCIONES_CATALOGO.map((s) => s.titulo));
    for (const m of secciones) expect(m[2]).toBe(m[1]);
    const indice = /<nav aria-label="Componentes del catálogo">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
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
    const pagina = fuenteCatalogo();
    const componentes = Object.entries(compartidos)
      .filter(([nombre, valor]) => typeof valor === "function" && /^[A-Z]/.test(nombre))
      .map(([nombre]) => nombre);
    expect(componentes).toEqual(expect.arrayContaining(["MensajeResultado", "Ayuda", "EstadoVacio", "NoDisponible", "Seccion"]));
    for (const nombre of componentes) expect(pagina, nombre).toContain(`<${nombre}`);
  });

  it("enseña las variantes de cada pieza", async () => {
    const html = await pintar();
    // Botones: las cuatro variantes con sus estados, el pequeño, inactivo, ocupado y el enlace.
    const botones = /<section id="botones"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    for (const texto of ["Aplicar a la estación", "Guardar como perfil", "Descartar los cambios", "Sí, borrar", "hover", "foco", "Pequeño"]) {
      expect(botones, texto).toMatch(new RegExp(`<button [^>]*type="button"[^>]*>${texto}</button>`));
    }
    // Los atributos, en cualquier orden (Bardioc pone `disabled` antes que los demás).
    expect(botones).toMatch(/<button (?=[^>]*type="button")(?=[^>]*disabled="")[^>]*>/);
    expect(botones).toMatch(/<button (?=[^>]*type="button")(?=[^>]*disabled="")(?=[^>]*aria-busy="true")[^>]*>/);
    expect(botones).toMatch(/<a href="#botones"[^>]*>Enlace<\/a>/);
    expect(botones).toMatch(/<a (?=[^>]*aria-disabled="true")[^>]*>Enlace sin destino<\/a>/);
    // Chip y Aviso: el mismo vocabulario de tonos.
    for (const tono of ["info", "exito", "aviso", "peligro", "neutro"]) expect(html).toContain(`data-tono="${tono}"`);
    // MensajeResultado: bien, mal, con errores y esperando.
    expect(html.match(/data-resultado="bien"/g)).toHaveLength(1);
    expect(html.match(/data-resultado="mal"/g)).toHaveLength(2);
    expect(html.match(/data-resultado="esperando"/g)).toHaveLength(1);
    expect(html).toContain("<li>Humedad objetivo: entre 40 y 99 %.</li>");
    // Ayuda, EstadoVacio, NoDisponible, la advertencia y las listas de avisos y de alertas.
    for (const gancho of ["data-ayuda-seccion", "data-vacio=", "data-no-disponible", 'aria-label="Avisos"', 'aria-label="Alertas activas"']) {
      expect(html).toContain(gancho);
    }
    expect(html).toContain(">La semana «2026-W60» no existe: se enseña la última.<");
    // Seccion con acciones: el título y, a su lado, el enlace.
    expect(html).toMatch(/<h3>Eventos<\/h3><a href="#seccion"[^>]*>Ver todos →<\/a>/);
    // Tarjetas: una al día y otra con el último estado conocido de una caja que no responde.
    const tarjetas = /<section id="tarjetas"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    expect(tarjetas).toContain(">caja1</a>");
    expect(tarjetas).toMatch(/>caja2<\/a><\/h3><span[^>]*data-tono="peligro">sin conexión<\/span><\/div><p[^>]*>Último estado conocido/);
    expect(html).toContain("<caption>Cosechas del cultivo, por oleada</caption>");
    // Campos: con unidad, cambiado, no válido (aria-invalid y su error) y la casilla.
    expect(html).toMatch(/<input (?=[^>]*id="ej-objetivo")(?=[^>]*type="number")[^>]*\/><div (?=[^>]*data-slot="input-group-addon")[^>]*><span[^>]*>%<\/span>/);
    expect(html).toContain('<label for="ej-banda">Banda (cambiado)</label>');
    expect(html).toMatch(/<input (?=[^>]*id="ej-maximo")(?=[^>]*type="number")(?=[^>]*aria-describedby="ej-maximo-unidad ej-maximo-error")(?=[^>]*aria-invalid="true")/);
    expect(html).toMatch(/<small id="ej-maximo-error"[^>]*>Entre 400 y 5000 ppm\.<\/small>/);
    expect(html).toContain('<input id="ej-casilla" type="checkbox"');
    expect(html).toMatch(/<fieldset[^>]*role="radiogroup"/);
    // Lista de tareas: una de cada urgencia, completa y compacta.
    const urgencias = [...html.matchAll(/data-urgencia="([^"]+)"/g)].map((m) => m[1]);
    expect(urgencias).toEqual(["vencida", "hoy", "proxima", "sin_fecha", "hecha", "vencida", "hoy", "proxima"]);
    // Flujo: tres fases, la segunda resaltada y con sus dos cultivos; y uno con ramas (cuatro
    // fases, salidas en lista y un cultivo en su segunda vuelta), con los botones de salida.
    expect(html.match(/<li[^>]*data-nodo-grafo=/g)).toHaveLength(7);
    expect(html).toMatch(/data-fase="Inducción" data-fase-actual="si" aria-current="step"/);
    // Más las dos tarjetas del tablero de fases de ejemplo.
    expect(html.match(/<li[^>]*data-cultivo-fase-id=/g)).toHaveLength(5);
    expect(html.match(/<section[^>]*data-soltar-columna=/g)).toHaveLength(4);
    expect(html.match(/<ul[^>]*aria-label="Salidas de [^"]+"/g)).toHaveLength(3);
    expect(html).toContain("2.ª vuelta");
    expect(html).toContain('data-formulario="salidas"');
    // El dibujo: la lineal en una fila de tres niveles; la de oleadas, con la rama tras la
    // fructificación en dos filas del tercer nivel y la vuelta del reposo marcada.
    expect([...html.matchAll(/data-flujo="ejemplo"[\s\S]*?<\/ol>/g)][0]?.[0].match(/style="--col:\d+;--fil:\d+;--ord:\d+"/g)).toEqual([
      'style="--col:1;--fil:1;--ord:1"',
      'style="--col:2;--fil:1;--ord:2"',
      'style="--col:3;--fil:1;--ord:3"',
    ]);
    const oleadas = /<div[^>]* data-flujo="ejemplo-oleadas"([^>]*)>([\s\S]*?)<\/ol>/.exec(html);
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
    // Las flechas se trazan en el navegador: en el HTML va el SVG oculto, solo con la punta.
    expect(html.match(/<svg[^>]*aria-hidden="true" focusable="false" width="0" height="0"><defs><marker id="punta-/g)).toHaveLength(2);
    // Minigráficas: los tres tonos (y la de la actividad del micelio). Gráficas: banda, máximo y sin datos.
    // Las tres primeras, las de la tarjeta de estado; luego las de `Medida` compacta.
    expect([...html.matchAll(/data-minigrafica="([^"]+)"/g)].map((m) => m[1])).toEqual(["hr", "co2", "temp", "hr", "co2", "temp", "hr", "co2", "temp", "co2"]);
    expect(html.match(/<figure[^>]*data-grafica-lineas="(?:hr|co2|temp)"/g)).toHaveLength(3);
    // La de varias cajas (y la de la actividad del micelio, que es la misma): una línea por
    // caja, cada una con su trazo, y las marcas del periodo.
    expect(html.match(/<figure[^>]*data-grafica-explorador/g)).toHaveLength(2);
    expect(html).toContain("data-explicacion-micelio");
    expect(html).toContain('data-indice-serie="1"');
    expect(html).toContain('data-marca="alerta"');
    expect(html).toContain('data-consigna="banda"');
    expect(html).toContain('data-consigna="maximo"');
    expect(html).toContain("Sin datos en este periodo.");
    // Modal de confirmación: sin JavaScript, el desplegable de BotonConfirmar.
    expect(html).toMatch(/<details[^>]*data-boton-confirmar/);
    expect(html.match(/data-ejemplo-confirmar=/g)).toHaveLength(2);
  });

  it("cada sección vive en su archivo de piezas/ y el registro coincide con el índice", () => {
    expect(Object.keys(PIEZAS)).toEqual(SECCIONES_CATALOGO.map((s) => s.id));
    for (const { id } of SECCIONES_CATALOGO) {
      const archivo = readFileSync(path.join(CATALOGO, "piezas", `${id}.tsx`), "utf8");
      expect(archivo, id).toContain(`id="${id}"`);
    }
    // La página solo monta las secciones: ningún ejemplo vive en ella.
    expect(fuente("referencia/componentes/page.tsx").split("\n").length).toBeLessThan(120);
  });

  it("cada sección tiene también su propia dirección, /referencia/componentes/<id>, con solo esa sección", async () => {
    for (const { id, titulo } of SECCIONES_CATALOGO) {
      const html = await pintarSeccion(id);
      const secciones = [...html.matchAll(/<section id="([^"]+)" data-catalogo="([^"]+)">/g)].map((m) => m[1]);
      expect(secciones, id).toEqual([id]);
      expect(html).toContain(`href="/referencia/componentes#${id}"`);
      expect((await generateMetadata({ params: Promise.resolve({ seccion: id }) })).title).toBe(`${titulo} · Componentes · Referencia`);
    }
    // Lo que se envía a la propia página se queda en la dirección de la sección.
    expect(await pintarSeccion("campos")).toContain('action="/referencia/componentes/campos#campos"');
    const panel = await pintarSeccion("panel-derecho", { panel: "ejemplo" });
    expect(panel).toMatch(/<aside[^>]*data-panel="ejemplo"/);
    expect(/<a[^>]*data-cierra-panel[^>]*>/.exec(panel)?.[0]).toContain('href="/referencia/componentes/panel-derecho"');
    // Una sección que no existe es un 404.
    await expect(pintarSeccion("no-existe")).rejects.toThrow();
  });

  // Un <div> dentro de un <p>, un enlace dentro de otro o una fila sin <tbody>: el navegador los
  // recoloca al leer el HTML del servidor y React no puede hidratar la página (error #418, que
  // solo avisa con la web compilada). Si no recoloca nada, lo leído es idéntico a lo servido.
  it.each(SECCIONES_CATALOGO.map((s) => s.id))("«%s» es HTML bien anidado: el navegador no lo recoloca al leerlo", async (id) => {
    const etiquetas = (html: string) => html.match(/<\/?[a-zA-Z][\w-]*/g) ?? [];
    const html = await pintarSeccion(id);
    const leido = new JSDOM(`<!doctype html><body>${html}</body>`).window.document.body.innerHTML;
    expect(etiquetas(leido)).toEqual(etiquetas(html));
  });

  it("«Fundamentos» enseña todos los tokens de variables.css, los colores en los dos temas", async () => {
    const variables = readFileSync(path.join(SRC, "app/estilos/variables.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const raiz = /:root\s*\{([^}]*)\}/.exec(variables)?.[1] ?? "";
    const tokens = [...raiz.matchAll(/--([\w-]+):/g)].map((m) => m[1]);
    const paleta = GRUPOS_COLOR.flatMap((g) => g.tokens.map(([t]) => t));
    const semanticos = GRUPOS_SEMANTICOS.flatMap((g) => g.tokens.map(([t]) => t));
    const conNombre = (l: readonly (readonly [string, string])[]) => l.map(([t]) => t);
    const enseñados = [
      ...paleta,
      ...semanticos,
      ...conNombre(SOMBRAS),
      ...conNombre(CAPAS),
      ...conNombre(FUENTES),
      ...PESOS,
      ...INTERLINEAS,
      ...GROSORES,
      ...LETRAS,
      ...ESPACIOS,
      ...RADIOS,
      ...conNombre(OTROS_TOKENS),
    ];
    expect([...enseñados].sort()).toEqual([...tokens].sort());
    // La paleta es la de src/lib/paleta.ts; los colores semánticos, alias de ella.
    expect([...paleta].sort()).toEqual(Object.keys(PALETA).sort());
    for (const token of semanticos) expect(raiz, token).toMatch(new RegExp(`--${token}: (?:var\\(--|color-mix\\()`));

    const html = await pintarSeccion("fundamentos");
    for (const token of [...paleta, ...semanticos]) {
      for (const tema of ["claro", "oscuro"]) {
        expect(html, `${token} ${tema}`).toContain(`data-token="${token}" data-tema-token="${tema}"`);
      }
      expect(html).toContain(`style="--muestra:var(--${token})"`);
    }
    for (const token of [...conNombre(SOMBRAS), ...conNombre(FUENTES), ...PESOS, ...INTERLINEAS, ...GROSORES]) {
      expect(html, token).toContain(`style="--muestra:var(--${token})"`);
    }
    for (const token of [...LETRAS, ...ESPACIOS, ...RADIOS, ...conNombre(CAPAS)]) expect(html).toContain(`data-token="${token}"`);
  });

  it("enseña cada componente compartido que se usa en tres archivos o más", () => {
    const catalogo = fuenteCatalogo();
    const usos = new Map<string, Set<string>>();
    for (const archivo of archivos("")) {
      if (archivo.startsWith(CATALOGO)) continue;
      const texto = readFileSync(archivo, "utf8");
      for (const m of texto.matchAll(/import\s+(?:type\s+)?(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
        const modulo = path.resolve(path.dirname(archivo), m[2].replace(/^@\//, `${SRC}/`));
        if (!modulo.startsWith(path.join(SRC, "app/componentes/")) || modulo === archivo.replace(/\.tsx?$/, "")) continue;
        for (const nombre of m[1].split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0])) {
          if (!/^[A-Z]\w*$/.test(nombre) || /^[A-Z0-9_]+$/.test(nombre)) continue;
          const clave = `${path.basename(modulo)}:${nombre}`;
          if (!usos.has(clave)) usos.set(clave, new Set());
          usos.get(clave)!.add(archivo);
        }
      }
    }
    const componentes = [...usos]
      .filter(([, a]) => a.size >= 3)
      .map(([clave]) => clave.split(":")[1])
      .filter((n) => {
        // Solo componentes: los tipos y las constantes no se pintan.
        const fuenteModulo = archivos("app/componentes").map((f) => readFileSync(f, "utf8")).join("\n");
        return new RegExp(`export (?:async )?function ${n}\\b`).test(fuenteModulo);
      });
    // Los de la auditoría (docs/interfaz/auditoria-codigo.md, §3) tienen que salir en la cuenta.
    expect(componentes).toEqual(
      expect.arrayContaining(["TarjetaEstado", "EstadoConexion", "MedidaResumen", "EnConsignaResumen", "Avisos", "AlertasActivas", "SeccionConsignas", "IconoNav"]),
    );
    for (const nombre of componentes) {
      if (nombre in FUERA_DEL_CATALOGO) continue;
      expect(catalogo, nombre).toContain(`<${nombre}`);
    }
    for (const nombre of ["Aviso", "Chip", "Plegable", "Tarjeta", "ActuadorResumen", "Medida", "GrupoMedidas", "EstadoActuador", "InsigniaCultivo", "DialogoConfirmar", "BotonConmutador", "FormularioTarea", "InsigniaFueraDeServicio", "BotonImprimirInforme", "OpcionesImpresion"]) {
      expect(catalogo, nombre).toContain(`<${nombre}`);
    }
  });

  it("los nuevos compartidos salen con sus estados", async () => {
    const html = await pintar();
    // EstadoConexion: los tres; InsigniaCultivo: en curso y cerrado; fuera de servicio.
    for (const c of ["conectada", "desconectada", "comprobando"]) expect(html).toContain(`data-conexion="${c}"`);
    expect(html).toContain(">en curso</span>");
    expect(html).toContain(">cerrado</span>");
    expect(html).toMatch(/data-tono="aviso"[^>]*data-servicio="fuera">Fuera de servicio<\/span>/);
    // TarjetaEstado: diaria, a fondo (con VPD y el último reinicio), fuera de servicio y en pausa.
    const tarjetas = /<section id="estado-estacion"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    expect(tarjetas.match(/<dl[^>]*data-medidas/g)).toHaveLength(4);
    expect(tarjetas).toContain("Último reinicio:");
    expect(tarjetas).toContain('data-servicio="fuera"');
    expect(tarjetas).toContain("En pausa de mantenimiento");
    // MedidaResumen, EnConsignaResumen y ActuadorResumen: con datos, recortado y sin datos.
    const clima = /<table data-ejemplo-clima[\s\S]*?<\/table>/.exec(html)?.[0] ?? "";
    expect(clima).toContain("89,6 %");
    expect(clima).toMatch(/<span[^>]*>no disponible<\/span>/);
    expect(clima).toContain("41,5 h");
    expect(clima).toContain("—");
    // Avisos y AlertasActivas, con el «desde hace…» contado desde el ahora fijo.
    expect(html).toMatch(/<ul[^>]* aria-label="Avisos">/);
    expect(html).toMatch(/<ul[^>]* aria-label="Alertas activas">/);
    expect(html).toContain("desde hace 25 min");
    // SeccionConsignas: el formulario y los tres «no se puede».
    for (const id of ["ejemplo-consignas", "ejemplo-consignas-sin-leer", "ejemplo-consignas-sin-capacidad", "ejemplo-consignas-incompatible"]) {
      expect(html).toContain(`<section id="${id}"`);
    }
    // IconoNav: todos los iconos.
    expect(html.match(/<svg[^>]* data-icono="/g)?.length).toBeGreaterThanOrEqual(15);
    // BotonConmutador: el pulsado lleva aria-pressed, y lo pulsado queda en la dirección.
    expect(html).toMatch(/value="si" aria-pressed="true"[^>]*name="ejemplo-conmutador"/);
    expect(await pintar({ "ejemplo-conmutador": "no" })).toMatch(/value="no" aria-pressed="true"[^>]*name="ejemplo-conmutador"/);
  });

  it("la barra de progreso sale en sus tres estados (lejos, cerca y vencido) y en sus tres tonos, con su valor para el lector de pantalla", async () => {
    const html = await pintarSeccion("barra-progreso");
    for (const [tono, valor, texto] of [
      ["normal", "4", "4 %"],
      ["aviso", "84", "84 % · pronto"],
      ["aviso", "100", "toca ya"],
      ["peligro", "62", "62 %"],
    ]) {
      expect(html, tono).toMatch(new RegExp(`data-tono="${tono}" data-barra-progreso="${valor}"[^>]*><div[^>]*role="progressbar"[^>]*aria-valuenow="${valor}"`));
      expect(html, tono).toContain(`aria-hidden="true">${texto}</span>`);
    }
  });

  it("los datos son fijos: dos pintadas dan lo mismo", async () => {
    expect(await pintar()).toBe(await pintar());
  });

  it("lo que actuaría sobre datos reales no se puede pulsar", async () => {
    const html = await pintar();
    const inertes = html.split(/<div inert="">/).slice(1);
    // Las tareas, los dos flujos, el tablero de fases, los dos estados vacíos con su botón de
    // ejemplo, el formulario de consignas, los dos de apuntar una tarea y los dos de editarla.
    expect(inertes).toHaveLength(12);
    const empieza = (patron: RegExp) => inertes.filter((t) => patron.test(/^<[^>]*>/.exec(t)?.[0] ?? "")).length;
    expect(empieza(/^<form[^>]* data-formulario="tarea"/)).toBe(2);
    expect(empieza(/^<form[^>]* data-formulario="editar-tarea"/)).toBe(2);
    expect(inertes.filter((t) => t.startsWith('<section id="ejemplo-consignas"'))).toHaveLength(1);
    expect(empieza(/^<div[^>]* data-vacio=/)).toBe(2);
    expect(empieza(/^<ul[^>]* data-tareas=/)).toBe(2);
    expect(empieza(/^<div[^>]* data-flujo=/)).toBe(2);
    expect(empieza(/^<div[^>]* data-tablero-fases=/)).toBe(1);
    // Fuera de esos bloques no hay tareas ni cultivos de ejemplo.
    expect(html.split(/<div inert="">/)[0]).not.toMatch(/data-tarea=|data-cultivo-fase-id=/);
  });

  it("la cabecera de sección de ejemplo es un <h3>, con sus pestañas y la actual marcada", async () => {
    const html = await pintar();
    const pieza =
      [...html.matchAll(/<header[^>]*data-cabecera-seccion[^>]*>([\s\S]*?)<\/header>/g)].map((m) => m[1]).find((h) => h.includes("Cultivo de ejemplo")) ?? "";
    expect(pieza).toContain("<h3>Cultivo de ejemplo</h3>");
    const pestanas = /<nav[^>]* aria-label="Pestañas de ejemplo"[^>]*>([\s\S]*?)<\/nav>/.exec(pieza)?.[1] ?? "";
    expect([...pestanas.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1])).toEqual(["Resumen", "Fases", "Diario"]);
    expect(pestanas.match(/aria-current="page"[^>]*>([^<]*)</)?.[1]).toBe("Resumen");
    // Dentro de la página no le quita las flechas a la cabecera de arriba.
    expect(pestanas).not.toContain("aria-keyshortcuts");
    // `?pestana=` no cambia la pestaña marcada.
    const conPestana = await pintar({ pestana: "fases" });
    expect(/aria-label="Pestañas de ejemplo"[\s\S]*?aria-current="page"[^>]*>([^<]*)</.exec(conPestana)?.[1]).toBe("Resumen");
  });

  it("el panel derecho se abre con ?panel=ejemplo y se cierra con un enlace", async () => {
    const cerrado = await pintar();
    expect(cerrado).toContain('href="/referencia/componentes?panel=ejemplo"');
    expect(cerrado).not.toMatch(/<aside[^>]*data-panel=/);
    const abierto = await pintar({ panel: "ejemplo" });
    expect(abierto).toMatch(/<aside[^>]*data-panel="ejemplo"/);
    const cerrar = /<a[^>]*data-cierra-panel[^>]*>/.exec(abierto)?.[0] ?? "";
    expect(cerrar).toContain('href="/referencia/componentes"');
    expect(await pintar({ panel: "otro" })).not.toMatch(/<aside[^>]*data-panel=/);
  });

  it("no lleva estilos en línea ni colores escritos a mano", async () => {
    const html = await pintar({ panel: "ejemplo" });
    // Fuera de los SVG, lo único que va en línea son las variables con las que un dibujo en
    // HTML coloca sus piezas (`--i:12.5;--l:40` en la línea de vida): números, nunca colores
    // ni medidas. Y las muestras de «Fundamentos», que solo dicen a qué token apuntan.
    const enLinea = [...html.replace(/<svg[\s\S]*?<\/svg>/g, "").matchAll(/ style="([^"]*)"/g)].map((m) => m[1]);
    const esMuestra = (e: string) => /^--muestra:var\(--[a-z0-9-]+\)$/.test(e);
    expect(enLinea.filter((e) => !esMuestra(e) && !/^(?:--[a-z]+:\d+(?:\.\d+)?;?)+$/.test(e))).toEqual([]);
    expect(enLinea.filter(esMuestra).length).toBeGreaterThan(0);
  });

  it("es una pestaña de Referencia, y /sistema/componentes lleva a ella", async () => {
    const { SUBSECCIONES_REFERENCIA, REDIRECCIONES_REFERENCIA } = await import("@/lib/secciones-web");
    expect(SUBSECCIONES_REFERENCIA.map((s) => s.href)).toContain("/referencia/componentes");
    expect(REDIRECCIONES_REFERENCIA).toContainEqual({ source: "/sistema/componentes/:resto*", destination: "/referencia/componentes/:resto*" });
  });
});

describe("Bardioc en el catálogo", () => {
  it("cada sección dice qué componente de @bardioc/ui lleva debajo (o que ninguno)", async () => {
    const { bardiocDe } = await import("@/app/referencia/componentes/bardioc");
    for (const { id } of SECCIONES_CATALOGO) {
      if (id === "bardioc") continue;
      const html = await pintarSeccion(id);
      const linea = /<p[^>]*data-bardioc="([^"]*)"[^>]*>([\s\S]*?)<\/p>/.exec(html);
      expect(linea, id).not.toBeNull();
      const de = bardiocDe(id);
      if (de.length === 0) expect(linea![1], id).toBe("ninguno");
      for (const e of de) expect(linea![2], id).toContain(`<code>${e.bardioc}</code>`);
    }
    expect(await pintarSeccion("botones")).toMatch(/data-bardioc="[^"]*Button/);
  });

  it("«Bardioc en setops»: la tabla de equivalencias y lo que se queda nativo, y cada pieza usa de verdad lo que dice", async () => {
    const { EQUIVALENCIAS, NATIVOS } = await import("@/app/referencia/componentes/bardioc");
    const html = await pintarSeccion("bardioc");
    expect(html.match(/data-equivalencia="/g)).toHaveLength(EQUIVALENCIAS.length);
    expect(html.match(/data-nativo="/g)).toHaveLength(NATIVOS.length);
    // El archivo de cada pieza toma algo de bardioc.tsx, el único que importa @bardioc/ui (o de
    // boton.tsx, que lo toma de él).
    for (const e of EQUIVALENCIAS) expect(fuente(`componentes/${e.archivo}`), e.archivo).toMatch(/from "\.\/(bardioc|boton)"/);
    // Y cada componente de Bardioc de la tabla sale de bardioc.tsx.
    const bardioc = fuente("componentes/bardioc.tsx");
    for (const nombre of EQUIVALENCIAS.flatMap((e) => e.bardioc.split(/,? y |, | \(|\)/)).filter((n) => /^[A-Z]\w+$/.test(n))) {
      expect(bardioc, nombre).toMatch(new RegExp(`\\b${nombre}\\b`));
    }
  });
});
