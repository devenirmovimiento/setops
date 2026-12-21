// Panel de inicio como cuadro de mandos (src/app/panel-inicio.tsx): cada alerta activa sale una
// sola vez (en «Qué toca ahora», no en «Lo último» ni en la tesela de su caja), las tareas y las
// alertas comparten la cola con acciones que son formularios y enlaces (sin JavaScript), y
// cada bloque es una sección con su clave de vista.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  url: "/",
  cacheadas: [] as Map<unknown, unknown>[],
  // Las cajas que el recolector da por desconectadas, con su último estado.
  desconectadas: new Map<number, unknown>(),
}));
// `cache()` de React solo guarda en el servidor de Next: aquí, una vez por «petición» (se
// vacía en cada test), para que la vista que carga el panel llegue a sus secciones.
vi.mock("react", async (original) => {
  const r = await original<typeof import("react")>();
  return {
    ...r,
    cache: <A extends unknown[], R>(f: (...a: A) => R) => {
      const m = new Map<unknown, unknown>();
      compartida.cacheadas.push(m);
      return (...a: A): R => {
        if (!m.has("v")) m.set("v", f(...a));
        return m.get("v") as R;
      };
    },
  };
});
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ "x-setops-url": compartida.url }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// El panel no sondea nada en los tests: las cajas están «comprobando», salvo las que el test
// da por desconectadas (con su último estado).
vi.mock("@/lib/recolector", () => ({
  recolector: () => ({
    instantanea: async (estacion: { id: number }) => ({
      vivo: {
        estacionId: estacion.id,
        estado: compartida.desconectadas.get(estacion.id) ?? null,
        consignas: null,
        ultimaRespuesta: null,
        consignasLeidas: null,
        ultimoIntento: null,
        error: null,
      },
      conexion: compartida.desconectadas.has(estacion.id) ? "desconectada" : "comprobando",
      avisos: [],
      ahora: Date.now(),
    }),
  }),
}));

import { abrirBaseDeDatos } from "@/lib/db";
import { ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import type { DatosCaja } from "@/app/panel-inicio";
import { createElement } from "react";
import { inicioDelDia } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";

const H = 3600;
let db: DatabaseSync;
let caja1: number;
let caja2: number;
let lote: number;
const ahora = () => Math.floor(Date.now() / 1000);

function estacion(nombre: string, mac: string): number {
  const r = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')").run(mac, nombre, `${nombre}.local`);
  return Number(r.lastInsertRowid);
}

function alerta(estacionId: number, regla: string, titulo: string, gravedad: "aviso" | "grave" = "aviso", clave = ""): number {
  const t = ahora() - H;
  const r = db
    .prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
       VALUES (?, ?, ?, 'activa', ?, ?, 'mensaje de la alerta', ?, ?, NULL)`,
    )
    .run(estacionId, regla, clave, gravedad, titulo, t - 600, t);
  return Number(r.lastInsertRowid);
}

function tarea(titulo: string, vence: number | null, extra: { cultivo?: number; estacion?: number; mantenimiento?: string } = {}): number {
  const r = db
    .prepare("INSERT INTO tareas (tipo, titulo, cultivo_id, estacion_id, vence, creada_en, mantenimiento) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(extra.mantenimiento ? "mantenimiento" : "cultivo", titulo, extra.cultivo ?? null, extra.estacion ?? null, vence, ahora() - 86_400, extra.mantenimiento ?? null);
  return Number(r.lastInsertRowid);
}

async function pintar(): Promise<string> {
  const { default: Panel } = await import("@/app/page");
  return renderToStaticMarkup(await Panel({ searchParams: Promise.resolve({}) }));
}

/** El HTML sin el aviso de atención del móvil (`AtencionInicio`), que repite a propósito lo primero de la cola. */
const sinAtencion = (html: string) => html.replace(/<div[^>]*atencion-inicio[\s\S]*?<\/div><\/div>/, "");
const seccion = (html: string, id: string) => new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.url = "/";
  compartida.desconectadas.clear();
  for (const m of compartida.cacheadas) m.clear();
  caja1 = estacion("caja1", "aa:aa:aa:aa:aa:01");
  caja2 = estacion("caja2", "aa:aa:aa:aa:aa:02");
  const r = db.prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio) VALUES (?, 'Gírgola', '', ?)").run(caja1, ahora() - 5 * 86_400);
  lote = Number(r.lastInsertRowid);
  db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(lote, caja1, ahora() - 5 * 86_400);
});

describe("panel de inicio como cuadro de mandos", () => {
  it("una alerta activa sale una sola vez: en «Qué toca ahora», y la tesela solo dice cuántas", async () => {
    alerta(caja1, "humedad", "Humedad baja en la caja");
    alerta(caja2, "tiempo_maximo", "Atomizador al máximo una y otra vez", "grave");
    // Algo importante que no es una alerta sigue en «Lo último».
    db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (?, ?, 'incidencia', 'moho en un bloque')").run(lote, ahora() - 60);
    const html = await pintar();
    expect(sinAtencion(html).match(/Humedad baja en la caja/g)).toHaveLength(1);
    expect(sinAtencion(html).match(/Atomizador al máximo una y otra vez/g)).toHaveLength(1);
    const cola = seccion(html, "que-toca");
    expect(cola).toContain("Humedad baja en la caja");
    // Lo grave, primero.
    expect(cola.indexOf("Atomizador al máximo")).toBeLessThan(cola.indexOf("Humedad baja"));
    const ultimo = seccion(html, "lo-ultimo");
    expect(ultimo).toContain("moho en un bloque");
    expect(ultimo).not.toContain("Humedad baja");
    // Las teselas, solo el recuento, que lleva a la cola.
    expect(html).toMatch(new RegExp(`data-tesela="${caja1}"[\\s\\S]*?<a href="#que-toca"[^>]*data-alertas-caja="1"`));
    expect(html).toContain("2 alertas activas");
  });

  it("tareas y alertas comparten la cola, con acciones que son formularios y enlaces", async () => {
    alerta(caja2, "humedad", "Humedad baja en caja2");
    const vencida = tarea("Girar los bloques", ahora() - 3 * 86_400, { cultivo: lote });
    const hoy = inicioDelDia(ahora(), zonaHoraria());
    const deHoy = tarea("Revisar el depósito", hoy);
    tarea("Pedir sustrato", hoy + 2 * 86_400 + 2 * H);
    const html = await pintar();
    const cola = seccion(html, "que-toca");
    const elementos = [...cola.matchAll(/<li[^>]*data-que-toca="([^"]+)"[^>]*data-clave="([^"]+)"/g)].map((m) => m[2]);
    // Lo de las cajas (la alerta, un aviso), luego la vencida y luego la de hoy; la de pasado
    // mañana, en «Lo próximo».
    expect(elementos).toEqual([expect.stringMatching(new RegExp(`^${caja2}:alerta:`)), `tarea:${vencida}`, `tarea:${deHoy}`]);
    expect(seccion(html, "proximos")).toContain("Pedir sustrato");
    expect(cola).not.toContain("Pedir sustrato");
    // Hacer y posponer son formularios de verdad (funcionan sin JavaScript): un <form> con su id.
    const deLaTarea = new RegExp(`<li[^>]*data-clave="tarea:${vencida}"[\\s\\S]*?</li>`).exec(cola)?.[0] ?? "";
    expect(deLaTarea.match(/<form/g)?.length).toBe(2);
    expect(deLaTarea).toContain(`name="id" value="${vencida}"`);
    expect(deLaTarea).toMatch(/name="dias" value="1"/);
    expect(deLaTarea).toContain("data-posponer");
    expect(deLaTarea).toContain(`href="/cultivos/${lote}"`);
    // La alerta lleva a su caja con un enlace.
    expect(cola).toContain(`data-ir="true" href="/estaciones/${caja2}">Ir a la caja</a>`);
  });

  it("la cola va en grupos con su rótulo: urgente, las cajas, tareas vencidas y para hoy", async () => {
    alerta(caja2, "humedad", "Humedad baja en caja2");
    alerta(caja1, "tiempo_maximo", "Atomizador al máximo", "grave");
    const vencida = tarea("Girar los bloques", ahora() - 3 * 86_400, { cultivo: lote });
    const deHoy = tarea("Revisar el depósito", inicioDelDia(ahora(), zonaHoraria()));
    const cola = seccion(await pintar(), "que-toca");
    const grupos = [...cola.matchAll(/data-grupo-que-toca="([^"]+)"/g)].map((m) => m[1]);
    expect(grupos).toEqual(["urgente", "cajas", "vencidas", "hoy"]);
    const rotulos = [...cola.matchAll(/<h3 id="(que-toca-[a-z]+)"[^>]*>([^<]+)</g)].map((m) => m[2].trim());
    expect(rotulos).toEqual(["Urgente", "Las cajas", "Tareas vencidas", "Para hoy"]);
    // Cada lista se nombra por su rótulo, y cada elemento conserva sus atributos.
    for (const g of grupos) expect(cola).toContain(`aria-labelledby="que-toca-${g}"`);
    const urgente = /data-grupo-que-toca="urgente"[\s\S]*?<\/ol>/.exec(cola)?.[0] ?? "";
    expect(urgente).toMatch(/<li[^>]*data-que-toca="alerta" data-gravedad="grave" data-clave="[^"]+"/);
    expect(urgente).not.toContain("Humedad baja");
    const vencidas = /data-grupo-que-toca="vencidas"[\s\S]*?<\/ol>/.exec(cola)?.[0] ?? "";
    expect(vencidas).toContain(`data-clave="tarea:${vencida}" data-tarea="${vencida}"`);
    const hoy = /data-grupo-que-toca="hoy"[\s\S]*?<\/ol>/.exec(cola)?.[0] ?? "";
    expect(hoy).toContain(`data-clave="tarea:${deHoy}" data-tarea="${deHoy}"`);
  });

  it("con un solo grupo, la lista va sin rótulo", async () => {
    alerta(caja2, "humedad", "Humedad baja en caja2");
    alerta(caja1, "co2", "CO₂ alto en caja1");
    const cola = seccion(await pintar(), "que-toca");
    expect(cola.match(/<li[^>]*data-que-toca=/g)).toHaveLength(2);
    expect(cola).not.toContain("data-grupo-que-toca");
    expect(cola).not.toContain("<h3");
  });

  it("un mantenimiento vencido con su tarea sale una vez, como la tarea, con «Hecha y apuntar»", async () => {
    alerta(caja2, "mantenimiento", "toca cambiar el filtro", "aviso", "filtro");
    tarea("Cambiar el filtro", inicioDelDia(ahora(), zonaHoraria()), { estacion: caja2, mantenimiento: "filtro" });
    const cola = seccion(await pintar(), "que-toca");
    expect(cola.match(/<li[^>]*data-que-toca=/g)).toHaveLength(1);
    expect(cola).toContain("data-hecha-y-apuntada");
    expect(cola).not.toContain("toca cambiar el filtro");
  });

  it("arriba, el resumen del día con un enlace por cosa; sin nada, lo dice", async () => {
    expect(await pintar()).toMatch(/data-resumen-dia="0"[^>]*><strong>Hoy:<\/strong> nada pendiente/);
    tarea("Girar los bloques", inicioDelDia(ahora(), zonaHoraria()), { cultivo: lote });
    alerta(caja2, "humedad", "Humedad baja en caja2");
    const html = await pintar();
    const resumen = /<p[^>]*data-resumen-dia[\s\S]*?<\/p>/.exec(html)?.[0] ?? "";
    expect(resumen).toContain('href="/tareas"');
    expect(resumen).toContain(">1 tarea</a>");
    expect(resumen).toContain('<a href="#que-toca">1 alerta activa</a>');
    // La alerta, por su título, sigue saliendo una sola vez (en la cola).
    expect(sinAtencion(html).match(/Humedad baja en caja2/g)).toHaveLength(1);
  });

  it("cuentas atrás en la tesela: el depósito sin relleno apuntado y la oleada sin cosechas dicen que no hay estimación", async () => {
    db.prepare("UPDATE estaciones SET deposito_horas = 40 WHERE id = ?").run(caja1);
    db.prepare("UPDATE cultivos SET especie = 'gírgola' WHERE id = ?").run(lote);
    const cosecha = db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, peso_g, oleada) VALUES (?, ?, 'cosecha', 100, ?)");
    cosecha.run(lote, ahora() - 4 * 86_400, 1);
    const html = await pintar();
    const tesela = new RegExp(`<section[^>]*data-tesela="${caja1}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
    expect(tesela).toMatch(/data-cuenta-deposito="sin-relleno"[\s\S]*?sin estimación hasta que/);
    expect(tesela).toMatch(/data-cuenta-oleada="pocos-datos"[\s\S]*?Oleada 2[\s\S]*?sin estimación/);
    // La caja sin depósito ni datos en vivo no dice nada del depósito.
    const otra = new RegExp(`<section[^>]*data-tesela="${caja2}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
    expect(otra).not.toContain("data-cuenta-deposito");
  });

  it("cada cultivo de la tesela anota en un toque; sin JavaScript, el enlace al formulario entero", async () => {
    const html = await pintar();
    const tesela = new RegExp(`<section[^>]*data-tesela="${caja1}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
    const anotar = /<a [^>]*data-anotar-un-toque="(\d+)"[^>]*>/.exec(tesela);
    expect(anotar?.[1]).toBe(String(lote));
    expect(anotar?.[0]).toContain(`href="/cultivos/${lote}?panel=anotar"`);
    expect(anotar?.[0]).toContain('aria-haspopup="dialog"');
    // El modal no está en la página hasta que se abre.
    expect(html).not.toContain("data-dialogo-un-toque");
  });

  it("la tesela destaca la caja que pide atención: peligro con algo grave, aviso con avisos, hundida sin conexión", async () => {
    const tesela = (html: string, id: number) => new RegExp(`<section[^>]*data-tesela="${id}"[^>]*>`).exec(html)?.[0] ?? "";
    // Sin nada, las dos normales y el estado sin más peso.
    let html = await pintar();
    expect(tesela(html, caja1)).not.toMatch(/tarjeta-(?:peligro|aviso|caducada)/);
    expect(tesela(html, caja2)).not.toMatch(/tarjeta-(?:peligro|aviso|caducada)/);

    alerta(caja1, "tiempo_maximo", "Atomizador al máximo una y otra vez", "grave");
    alerta(caja2, "humedad", "Humedad baja en caja2");
    const caja3 = estacion("caja3", "aa:aa:aa:aa:aa:03");
    compartida.desconectadas.set(caja3, ESTADO);
    html = await pintar();
    expect(tesela(html, caja1)).toContain("tarjeta-peligro");
    expect(tesela(html, caja1)).toContain('data-nivel="grave"');
    expect(tesela(html, caja2)).toContain("tarjeta-aviso");
    expect(tesela(html, caja2)).toContain('data-nivel="aviso"');
    // La desconectada, con su último estado: hundida, aunque su estado general sea grave.
    expect(tesela(html, caja3)).toContain("tarjeta-caducada");
    expect(tesela(html, caja3)).not.toContain("tarjeta-peligro");
    // El color no va solo: la forma y el texto del estado siguen ahí.
    expect(html).toMatch(new RegExp(`data-tesela="${caja1}"[\\s\\S]*?✕[\\s\\S]*?1 grave`));
  });

  it("en el móvil, un aviso encima de las teselas dice lo que pide atención y lleva a la cola", async () => {
    // Sin nada grave ni avisos (una tarea de hoy no cuenta), no sale.
    tarea("Girar los bloques", inicioDelDia(ahora(), zonaHoraria()), { cultivo: lote });
    expect(await pintar()).not.toContain("atencion-inicio");

    alerta(caja1, "humedad", "Humedad baja en la caja");
    let html = await pintar();
    let aviso = /<div[^>]*atencion-inicio[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? "";
    expect(aviso).toContain("aviso-aviso");
    expect(aviso).toContain("1 cosa pide atención");
    // Primero lo que pasa, entero, y después la caja.
    expect(aviso).toContain("<strong>Humedad baja en la caja en caja1</strong>");

    compartida.desconectadas.set(caja2, ESTADO);
    html = await pintar();
    aviso = /<div[^>]*atencion-inicio[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? "";
    // El tono del más grave, y lo grave primero.
    expect(aviso).toContain("aviso-peligro");
    expect(aviso).toContain("2 cosas piden atención");
    expect(aviso.indexOf("No responde en caja2")).toBeLessThan(aviso.indexOf("Humedad baja en la caja en caja1"));
    expect(aviso).not.toContain("más");

    // Con más de dos, las dos más graves y «y N más».
    alerta(caja1, "co2", "CO₂ alto", "grave");
    alerta(caja2, "temperatura", "Temperatura baja");
    html = await pintar();
    aviso = /<div[^>]*atencion-inicio[\s\S]*?<\/div><\/div>/.exec(html)?.[0] ?? "";
    expect(aviso).toContain("4 cosas piden atención");
    expect(aviso.match(/data-atencion-dicha/g)).toHaveLength(2);
    expect(aviso).not.toContain("Humedad baja");
    expect(aviso).toContain(" y 2 más.");
    expect(aviso).toContain('href="#que-toca"');
    // Antes de la primera tesela.
    expect(html.indexOf("atencion-inicio")).toBeLessThan(html.indexOf("data-tesela="));
  });

  it("las salidas de la tesela: en estrecho, una línea con lo encendido por su nombre y lo demás contado", async () => {
    const { TeselaCaja } = await import("@/app/panel-inicio");
    const estado: EstadoEstacion = {
      ...ESTADO,
      actuadores: {
        ...ESTADO.actuadores,
        calentador: { ...ESTADO.actuadores.calentador, encendido: true, motivo: "bajo_consigna" },
        atomizador_a: { ...ESTADO.actuadores.atomizador_a, encendido: false, motivo: "sin_agua" },
      },
    };
    const caja: DatosCaja = {
      estacion: { id: 1, nombre: "caja1", plazas: 1 } as DatosCaja["estacion"],
      cultivos: [],
      conexion: "conectada",
      estado,
      consignas: null,
      alertas: 0,
      alertaGrave: false,
      general: { nivel: "aviso", texto: "1 aviso", motivos: [], detalles: [] },
      deposito: { tipo: "sin-capacidad" },
    };
    const html = renderToStaticMarkup(createElement(TeselaCaja, { caja, ahora_s: ahora(), zona: "Europe/Madrid", parametros: {}, arrastrable: false, oleadas: new Map() }));
    const linea = /<p[^>]*data-resumen-salidas[\s\S]*?<\/p>/.exec(html)?.[0] ?? "";
    // Lo parado por una salvaguarda, primero y con su motivo; después lo encendido, por su
    // nombre en minúscula, y el resto contado.
    expect(linea).toMatch(/data-salidas-destacadas="1"[\s\S]*atomizador[\s\S]*\(sin agua\)/);
    expect(linea).toMatch(/Encendido:<\/span> [\s\S]*data-nombre-salida="true">ventilador<[\s\S]*data-nombre-salida="true">calentador</);
    expect(linea).not.toContain("apagada");
    expect(linea.indexOf("sin agua")).toBeLessThan(linea.indexOf("Encendido:"));
    // En ancho, los puntos de siempre siguen ahí.
    expect(html).toMatch(/<ul[^>]*>(?:<li>[\s\S]*?<\/li>){3}<\/ul>/);
  });

  it("sin nada que hacer, la cola lo dice", async () => {
    expect(seccion(await pintar(), "que-toca")).toContain("data-nada-que-toca");
  });

  it("cada bloque es una sección con su clave de vista", async () => {
    tarea("Girar los bloques", inicioDelDia(ahora(), zonaHoraria()), { cultivo: lote });
    db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (?, ?, 'incidencia', 'algo')").run(lote, ahora() - 60);
    compartida.url = "/?editar-vista=1";
    const html = await pintar();
    const claves = [...html.matchAll(/<section[^>]*data-vista-clave="([^"]+)"/g)].map((m) => m[1]);
    expect(claves).toEqual(expect.arrayContaining(["seccion:inicio/cajas", "seccion:inicio/que-toca", "seccion:inicio/proximos", "seccion:inicio/lo-ultimo"]));
  });
});
