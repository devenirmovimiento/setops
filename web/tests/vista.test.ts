// Modo «Día a día» y modo «En profundidad» (src/lib/vista.ts): precedencia URL > cookie >
// diario, enlaces que conservan o fuerzan el modo, la acción que guarda la preferencia, el
// conmutador sin JavaScript, la franja, el pie y la portada en los dos modos.

import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const peticion = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  cabeceras: new Headers(),
  puestas: [] as { nombre: string; valor: string; opciones: Record<string, unknown> }[],
  revalidadas: [] as unknown[][],
  redirecciones: [] as string[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
      peticion.puestas.push({ nombre, valor, opciones });
      peticion.cookies.set(nombre, valor);
    },
    delete: (nombre: string) => peticion.cookies.delete(nombre),
  }),
  headers: async () => peticion.cabeceras,
}));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => peticion.revalidadas.push(args) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (destino: string) => {
    peticion.redirecciones.push(destino);
    throw new Error(`NEXT_REDIRECT ${destino}`);
  },
}));
// La portada no sondea nada: cada estación sale conectada con un estado del simulador.
vi.mock("@/lib/recolector", async () => {
  const { EstacionSimulada } = await import("../simulador/estacion-simulada");
  const { comprobarEstado } = await import("@/lib/api-estacion/cliente");
  const { CONSIGNAS_DE_FABRICA } = await import("@/lib/api-estacion/consignas");
  return {
    recolector: () => ({
      instantanea: async (estacion: { id: number; nombre: string }) => {
        const sim = new EstacionSimulada({ nombre: estacion.nombre, aleatorio: () => 0.5 });
        sim.paso(10);
        return {
          vivo: {
            estacionId: estacion.id,
            estado: comprobarEstado(structuredClone(sim.estado())),
            consignas: structuredClone(CONSIGNAS_DE_FABRICA),
            ultimaRespuesta: Date.now(),
            consignasLeidas: Date.now(),
            ultimoIntento: Date.now(),
            error: null,
          },
          conexion: "conectada",
          avisos: [],
          ahora: Date.now(),
        };
      },
    }),
  };
});

const vista = await import("@/lib/vista");
const { COOKIE_VISTA, enlaceVista, leerVista, resolverVista, rutaSinVista } = vista;
const { cambiarVista } = await import("@/app/acciones");
const { ConmutadorVista } = await import("@/app/componentes/conmutador-vista");
const { FranjaVista, PieProfundidad } = await import("@/app/componentes/vista");
const { default: Layout } = await import("@/app/layout");
const { default: Inicio } = await import("@/app/estaciones/page");
const { eliminarEstacion, guardarEstacion, listarEstaciones } = await import("@/lib/estaciones");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  peticion.cookies.clear();
  peticion.cabeceras = new Headers();
  peticion.puestas = [];
  peticion.revalidadas = [];
  peticion.redirecciones = [];
});

describe("leerVista", () => {
  it("sin URL ni cookie, día a día", () => {
    expect(leerVista(undefined, undefined)).toBe("diario");
  });

  it("la cookie manda si la URL no dice nada", () => {
    expect(leerVista(undefined, "profundo")).toBe("profundo");
    expect(leerVista(undefined, "diario")).toBe("diario");
  });

  it("la URL manda sobre la cookie, en los dos sentidos", () => {
    expect(leerVista("profundo", "diario")).toBe("profundo");
    expect(leerVista("diario", "profundo")).toBe("diario");
    expect(leerVista("profundo", undefined)).toBe("profundo");
  });

  it("los valores desconocidos no cuentan: se pasa al siguiente", () => {
    for (const raro of ["", "PROFUNDO", " profundo", "dia", "todo", 1, null, ["profundo"], ["profundo", "diario"]]) {
      expect(leerVista(raro, "profundo"), String(raro)).toBe("profundo");
      expect(leerVista(raro, undefined), String(raro)).toBe("diario");
      expect(leerVista(undefined, raro), String(raro)).toBe("diario");
    }
  });

  it("resolverVista dice si la URL contradice la preferencia", () => {
    expect(resolverVista("profundo", undefined)).toEqual({ vista: "profundo", preferida: "diario", forzada: true });
    expect(resolverVista("profundo", "profundo")).toEqual({ vista: "profundo", preferida: "profundo", forzada: false });
    expect(resolverVista("diario", "profundo")).toEqual({ vista: "diario", preferida: "profundo", forzada: true });
    expect(resolverVista("otro", "profundo")).toEqual({ vista: "profundo", preferida: "profundo", forzada: false });
  });
});

describe("enlaceVista", () => {
  it("fuerza el modo junto a otros parámetros y el ancla", () => {
    expect(enlaceVista("/estaciones/3", { rango: "7d" }, "profundo", "consignas")).toBe(
      "/estaciones/3?rango=7d&vista=profundo#consignas",
    );
    expect(enlaceVista("/", {}, "profundo")).toBe("/?vista=profundo");
  });

  it("con null quita el modo y conserva lo demás", () => {
    expect(enlaceVista("/estaciones/3", { rango: "7d", vista: "profundo" }, null)).toBe("/estaciones/3?rango=7d");
    expect(enlaceVista("/", { vista: "profundo" }, null)).toBe("/");
  });

  it("sin modo conserva el que traigan los parámetros", () => {
    expect(enlaceVista("/estaciones/3", { vista: "profundo", rango: "30d" })).toBe("/estaciones/3?vista=profundo&rango=30d");
  });

  it("omite vacíos y repite las listas", () => {
    expect(enlaceVista("/cultivos/comparar", { ids: ["1", "2"], estacion: "", otro: undefined, nada: null })).toBe(
      "/cultivos/comparar?ids=1&ids=2",
    );
  });
});

describe("rutaSinVista", () => {
  it("vuelve a la misma página sin ?vista= y con lo demás", () => {
    expect(rutaSinVista("http://setops.local:3000/estaciones/3?rango=7d&vista=profundo", "setops.local:3000")).toBe(
      "/estaciones/3?rango=7d",
    );
    expect(rutaSinVista("http://setops.local/?vista=profundo", "setops.local")).toBe("/");
  });

  it("nada si la página no llevaba ?vista=, si es de otro origen o si no hay referer", () => {
    expect(rutaSinVista("http://setops.local/estaciones/3?rango=7d", "setops.local")).toBeNull();
    expect(rutaSinVista("http://otro.ejemplo/?vista=profundo", "setops.local")).toBeNull();
    expect(rutaSinVista(null, "setops.local")).toBeNull();
    expect(rutaSinVista("no es una url", "setops.local")).toBeNull();
  });
});

describe("acción cambiarVista", () => {
  const datos = (v?: string) => {
    const f = new FormData();
    if (v !== undefined) f.set("vista", v);
    return f;
  };

  it("guarda el modo un año en todo el sitio, como la del tema, y revalida el layout", async () => {
    await cambiarVista(datos("profundo"));
    await cambiarVista(datos("diario"));
    const opciones = expect.objectContaining({ path: "/", sameSite: "lax", maxAge: 365 * 24 * 60 * 60, httpOnly: true });
    expect(peticion.puestas).toEqual([
      { nombre: COOKIE_VISTA, valor: "profundo", opciones },
      { nombre: COOKIE_VISTA, valor: "diario", opciones },
    ]);
    expect(peticion.revalidadas).toEqual([
      ["/", "layout"],
      ["/", "layout"],
    ]);
    expect(peticion.redirecciones).toEqual([]);
  });

  it("ignora los valores raros sin tocar la cookie", async () => {
    peticion.cookies.set(COOKIE_VISTA, "profundo");
    for (const v of [undefined, "", "Profundo", "todo", "diario "]) await cambiarVista(datos(v));
    expect(peticion.puestas).toEqual([]);
    expect(peticion.revalidadas).toEqual([]);
    expect(peticion.cookies.get(COOKIE_VISTA)).toBe("profundo");
  });

  it("no exige sesión aunque la web tenga contraseña", async () => {
    process.env.SETOPS_CLAVE = "una clave larga de prueba";
    await cambiarVista(datos("profundo"));
    expect(peticion.cookies.get(COOKIE_VISTA)).toBe("profundo");
  });

  it("desde una página con ?vista=, vuelve a ella sin el parámetro para que mande la preferencia", async () => {
    peticion.cabeceras = new Headers({ host: "setops.local", referer: "http://setops.local/estaciones/3?rango=7d&vista=profundo" });
    await expect(cambiarVista(datos("diario"))).rejects.toThrow("NEXT_REDIRECT");
    expect(peticion.cookies.get(COOKIE_VISTA)).toBe("diario");
    expect(peticion.redirecciones).toEqual(["/estaciones/3?rango=7d"]);
  });
});

describe("conmutador de vista", () => {
  it("dos botones de envío, el activo con aria-pressed, sin manejadores de cliente", () => {
    const salida = renderToStaticMarkup(createElement(ConmutadorVista, { vista: "profundo" }));
    expect(salida).toMatch(/^<form[^>]*class="conmutador-vista"[^>]*aria-label="Modo de vista"/);
    expect(salida).not.toMatch(/onclick|onchange|onsubmit/i);
    const botones = [...salida.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)];
    expect(botones.map((b) => b[2])).toEqual(["Día a día", "En profundidad"]);
    for (const [, atributos] of botones) {
      expect(atributos).toContain('type="submit"');
      expect(atributos).toContain('name="vista"');
    }
    expect(botones.map((b) => b[1].match(/value="([^"]*)"/)?.[1])).toEqual(["diario", "profundo"]);
    expect(botones.map((b) => /aria-pressed="true"/.test(b[1]))).toEqual([false, true]);
    expect(
      [...renderToStaticMarkup(createElement(ConmutadorVista, { vista: "diario" })).matchAll(/aria-pressed="(\w+)"/g)].map((m) => m[1]),
    ).toEqual(["true", "false"]);
  });

  it("el formulario y los botones no llevan manejadores de eventos; la acción es de servidor", () => {
    const form = ConmutadorVista({ vista: "diario" }) as ReactElement<{ action: unknown; children: ReactElement[] }>;
    expect(form.type).toBe("form");
    expect(Object.keys(form.props).filter((p) => /^on[A-Z]/.test(p))).toEqual([]);
    expect(form.props.action).toBe(cambiarVista);
    for (const boton of form.props.children) {
      expect(Object.keys(boton.props as object).filter((p) => /^on[A-Z]/.test(p))).toEqual([]);
    }
  });

  it("el layout pone data-vista en <html> según la cookie", async () => {
    const atributo = async () => {
      const raiz = await Layout({ children: null });
      if (!isValidElement(raiz)) throw new Error("el layout no devuelve un elemento");
      return (raiz.props as Record<string, unknown>)["data-vista"];
    };
    expect(await atributo()).toBe("diario");
    peticion.cookies.set(COOKIE_VISTA, "profundo");
    expect(await atributo()).toBe("profundo");
    peticion.cookies.set(COOKIE_VISTA, "otra");
    expect(await atributo()).toBe("diario");
  });
});

describe("franja y pie", () => {
  it("la franja solo sale si la URL contradice la preferencia, con el enlace sin ?vista=", () => {
    const franja = (url: unknown, cookie: unknown) =>
      renderToStaticMarkup(
        createElement(FranjaVista, { vista: resolverVista(url, cookie), ruta: "/estaciones/3", parametros: { rango: "7d" } }),
      );
    expect(franja("profundo", undefined)).toBe(
      '<p class="franja-vista" data-vista-forzada="profundo">Viendo esta página en profundidad · <a href="/estaciones/3?rango=7d">Volver a la vista día a día</a></p>',
    );
    expect(franja("diario", "profundo")).toContain("Volver a la vista en profundidad");
    expect(franja("profundo", "profundo")).toBe("");
    expect(franja(undefined, "profundo")).toBe("");
    expect(franja(undefined, undefined)).toBe("");
  });

  it("el pie enumera lo omitido con enlaces a profundidad, y nada en profundidad o sin omitidos", () => {
    const omitido = [{ texto: "las consignas", ancla: "consignas" }, { texto: "el histórico" }, { texto: "los eventos" }];
    const pie = renderToStaticMarkup(createElement(PieProfundidad, { vista: "diario", omitido, ruta: "/estaciones/3" }));
    expect(pie).toBe(
      '<p class="pie-profundidad" data-omitido="3">En profundidad hay además: ' +
        '<a href="/estaciones/3?vista=profundo#consignas">las consignas</a>, ' +
        "el histórico y los eventos. " +
        '<a href="/estaciones/3?vista=profundo">Ver esta página en profundidad</a></p>',
    );
    const conAnclas = renderToStaticMarkup(
      createElement(PieProfundidad, { vista: "diario", omitido: omitido.slice(0, 1), ruta: "/estaciones/3", parametros: { rango: "7d" } }),
    );
    expect(conAnclas).toBe(
      '<p class="pie-profundidad" data-omitido="1">En profundidad hay además: ' +
        '<a href="/estaciones/3?rango=7d&amp;vista=profundo#consignas">las consignas</a>.</p>',
    );
    expect(renderToStaticMarkup(createElement(PieProfundidad, { vista: "profundo", omitido, ruta: "/" }))).toBe("");
    expect(renderToStaticMarkup(createElement(PieProfundidad, { vista: "diario", omitido: [], ruta: "/" }))).toBe("");
  });
});

describe("portada en los dos modos", () => {
  const MAC = new EstacionSimulada({ nombre: "caja1" }).info().mac;

  beforeEach(() => {
    for (const e of listarEstaciones()) eliminarEstacion(e.id);
  });

  async function portada(parametros: Record<string, string> = {}): Promise<string> {
    const nodo = (await Inicio({ searchParams: Promise.resolve(parametros) })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  it("sin cookie (día a día): ni MAC, ni VPD, ni CSV; sí medidas, salidas, enlace al panel y el pie", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = await portada();
    expect(html).toContain('data-estacion="caja1"');
    expect(html).not.toContain(MAC);
    expect(html).not.toContain("VPD");
    expect(html).not.toContain("Punto de rocío");
    expect(html).not.toContain("En marcha desde hace");
    expect(html).not.toContain("exportar.csv");
    expect(html).not.toContain("franja-vista");
    // Lo del día a día sigue, en su orden: medidas, salidas y enlace al panel.
    const medidas = html.indexOf('<dl class="medidas">');
    const salidas = html.indexOf('<ul class="actuadores">');
    const panel = html.indexOf("Panel e histórico");
    expect(medidas).toBeGreaterThan(-1);
    expect(salidas).toBeGreaterThan(medidas);
    expect(panel).toBeGreaterThan(salidas);
    expect(html).toMatch(
      /<p class="pie-profundidad"[^>]*>En profundidad hay además: la dirección, la MAC y el firmware de cada estación, [^<]*\. <a href="\/estaciones\?vista=profundo">Ver esta página en profundidad<\/a><\/p>/,
    );
  });

  it("con ?vista=profundo y sin cookie: todo lo anterior, y la franja de aviso", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const html = await portada({ vista: "profundo" });
    expect(html).toContain(MAC);
    expect(html).toContain("10.0.0.9 · ");
    expect(html).toContain("<dt>VPD</dt>");
    expect(html).toContain("<dt>Punto de rocío</dt>");
    expect(html).toContain("En marcha desde hace");
    expect(html).toContain('/exportar.csv" class="enlace-panel" download="">CSV de 30 días</a>');
    // Quitar la estación ya no está en la portada en ningún modo: está en su panel.
    expect(html).not.toContain("/quitar");
    expect(html).not.toContain("Quitar de la lista");
    expect(html).toContain(
      '<p class="franja-vista" data-vista-forzada="profundo">Viendo esta página en profundidad · <a href="/estaciones">Volver a la vista día a día</a></p>',
    );
    expect(html).not.toContain("pie-profundidad");
  });

  it("con la cookie en profundidad no hay franja; el día a día de la URL manda sobre ella", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    peticion.cookies.set(COOKIE_VISTA, "profundo");
    const profundo = await portada();
    expect(profundo).toContain(MAC);
    expect(profundo).not.toContain("franja-vista");
    const diario = await portada({ vista: "diario" });
    expect(diario).not.toContain(MAC);
    expect(diario).toContain("Volver a la vista en profundidad");
  });

  it("el profundo añade sin quitar: todo el texto del día a día sigue, en el mismo orden", async () => {
    guardarEstacion(new EstacionSimulada({ nombre: "caja1" }).info(), "10.0.0.9", "manual");
    const textos = (html: string) =>
      [...html.replace(/<p class="(franja-vista|pie-profundidad)"[\s\S]*?<\/p>/g, "").matchAll(/>([^<>]+)</g)]
        .map((m) => m[1].trim())
        // La hora de los datos y las minigráficas pueden cambiar entre las dos peticiones.
        .filter((t) => t && !/\d{1,2}:\d{2}|hace/.test(t));
    const diario = textos(await portada());
    const profundo = textos(await portada({ vista: "profundo" }));
    let i = 0;
    for (const t of profundo) if (t === diario[i]) i++;
    expect(diario.slice(i)).toEqual([]);
  });

  it("sin estaciones, el alta sale en los dos modos y no hay pie", async () => {
    for (const parametros of [{}, { vista: "profundo" }] as Record<string, string>[]) {
      const html = await portada(parametros);
      expect(html).toContain("Añadir una estación");
      expect(html).not.toContain("pie-profundidad");
    }
  });
});
