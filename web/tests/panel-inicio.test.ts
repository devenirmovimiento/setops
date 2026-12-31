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
  // Las que responden, con su estado y sus consignas.
  conectadas: new Map<number, { estado: unknown; consignas: unknown }>(),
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
    vivo: () => undefined,
    instantanea: async (estacion: { id: number }) => ({
      vivo: {
        estacionId: estacion.id,
        estado: compartida.conectadas.get(estacion.id)?.estado ?? compartida.desconectadas.get(estacion.id) ?? null,
        consignas: compartida.conectadas.get(estacion.id)?.consignas ?? null,
        ultimaRespuesta: null,
        consignasLeidas: null,
        ultimoIntento: null,
        error: null,
      },
      conexion: compartida.conectadas.has(estacion.id) ? "conectada" : compartida.desconectadas.has(estacion.id) ? "desconectada" : "comprobando",
      avisos: [],
      ahora: Date.now(),
    }),
  }),
}));

import { abrirBaseDeDatos } from "@/lib/db";
import { CONSIGNAS, ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import type { DatosCaja } from "@/app/panel-inicio";
import { createElement } from "react";
import { crearCultivoConReceta, guardarReceta } from "@/lib/recetas";
import { inicioDelDia, sumarDias } from "@/lib/tareas";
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

const seccion = (html: string, id: string) => new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.url = "/";
  compartida.desconectadas.clear();
  compartida.conectadas.clear();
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
    expect(html.match(/Humedad baja en la caja/g)).toHaveLength(1);
    expect(html.match(/Atomizador al máximo una y otra vez/g)).toHaveLength(1);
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
    const vencida = tarea("Girar los bloques", sumarDias(ahora(), -3, zonaHoraria()), { cultivo: lote });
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
    // El rótulo ya dice que están vencidas: la fila, solo desde cuándo, en el tono de aviso.
    expect(vencidas).not.toContain("Tarea vencida");
    expect(vencidas).toContain('data-vence="vencida">hace 3 días</span>');
    const hoy = /data-grupo-que-toca="hoy"[\s\S]*?<\/ol>/.exec(cola)?.[0] ?? "";
    expect(hoy).toContain(`data-clave="tarea:${deHoy}" data-tarea="${deHoy}"`);
    expect(hoy).not.toContain("Tarea de hoy");
  });

  it("con solo tareas vencidas, sin rótulo, cada fila dice que lo está, de la más vencida a la menos", async () => {
    const ayer = tarea("Regar", sumarDias(ahora(), -1, zonaHoraria()));
    const vieja = tarea("Girar los bloques", sumarDias(ahora(), -22, zonaHoraria()));
    const cola = seccion(await pintar(), "que-toca");
    expect(cola).not.toContain("<h3");
    expect(cola.match(/Tarea vencida/g)).toHaveLength(2);
    expect([...cola.matchAll(/data-clave="tarea:(\d+)"/g)].map((m) => Number(m[1]))).toEqual([vieja, ayer]);
    expect(cola).toContain("vencida hace 22 días");
    expect(cola).toContain("vencida ayer");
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
    expect(cola).not.toContain("con_relleno");
  });

  it("la tarea de limpiar el depósito ofrece apuntar también el relleno si la caja lleva su cuenta", async () => {
    tarea("Vaciar y limpiar el depósito", inicioDelDia(ahora(), zonaHoraria()), { estacion: caja2, mantenimiento: "limpieza_deposito" });
    expect(seccion(await pintar(), "que-toca")).not.toContain("con_relleno");
    db.prepare("UPDATE estaciones SET deposito_horas = 40 WHERE id = ?").run(caja2);
    expect(seccion(await pintar(), "que-toca")).toMatch(/<button (?=[^>]*name="con_relleno")[^>]*>Hecha, y rellenado</);
  });

  it("arriba, el resumen del día en una lista, con un enlace por línea; sin nada, una frase", async () => {
    const vacio = await pintar();
    expect(vacio).toMatch(/<p[^>]*data-resumen-dia="0"[^>]*><strong>Hoy:<\/strong> [^<]*sin tareas ni cambios de fase/);
    expect(vacio).not.toContain("data-grupo-resumen");
    // Con una alerta y nada más, no dice que todo está en orden.
    alerta(caja2, "humedad", "Humedad baja en caja2");
    expect(/<p[^>]*data-resumen-dia="0"[\s\S]*?<\/p>/.exec(await pintar())?.[0]).toMatch(/Hoy:<\/strong> sin tareas/);
    tarea("Girar los bloques", inicioDelDia(ahora(), zonaHoraria()), { cultivo: lote });
    const html = await pintar();
    const lineas: string[] = html.match(/<li[^>]*data-asunto=[\s\S]*?<\/li>/g) ?? [];
    expect(lineas).toHaveLength(1);
    expect(lineas[0].match(/<a /g)).toHaveLength(1);
    expect(lineas[0]).toMatch(/href="\/tareas"[^>]*><strong>1<\/strong> tarea para hoy<\/a>/);
    expect(html).toContain('data-grupo-resumen="hacer"');
    expect(html).not.toContain('data-grupo-resumen="cajas"');
    // La alerta, por su título, sigue saliendo una sola vez (en la cola).
    expect(html.match(/Humedad baja en caja2/g)).toHaveLength(1);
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

  it("sin cosechas aún, la próxima oleada se anuncia en una fase de producción de la receta, se llame como se llame", async () => {
    guardarReceta(
      {
        nombre: "Con otros nombres",
        fases: [
          { nombre: "Fructificación falsa", clase: "arranque", perfil: "predefinido:incubacion", dias: 10 },
          { nombre: "Segunda etapa", clase: "produccion", perfil: "predefinido:girgola", dias: null },
        ],
      },
      null,
      db,
    );
    db.prepare("UPDATE estaciones SET plazas = 8 WHERE id = ?").run(caja1);
    const [antes, ahi] = [2, 20].map(
      (dias) =>
        crearCultivoConReceta(caja1, { nombre: `Hace ${dias}`, inicio: ahora() - dias * 86_400 }, "propia:1", "Europe/Madrid", ahora(), db).cultivo.nombre,
    );
    const html = await pintar();
    const cultivo = (nombre: string) => new RegExp(`<li[^>]*data-cultivo="${nombre}"[\\s\\S]*?</li>`).exec(html)?.[0] ?? "";
    expect(cultivo(antes)).toContain("Fructificación falsa");
    expect(cultivo(antes)).not.toContain("data-cuenta-oleada");
    expect(cultivo(ahi)).toMatch(/data-cuenta-oleada="sin-cosechas"[\s\S]*?Próxima oleada/);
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

  it("lo urgente va arriba: «Qué toca ahora» antes que las cajas, con seis cosas como mucho y el resto tras «ver todo»", async () => {
    alerta(caja1, "humedad", "Humedad baja en la caja");
    let html = await pintar();
    expect(html.indexOf('id="que-toca"')).toBeGreaterThan(0);
    expect(html.indexOf('id="que-toca"')).toBeLessThan(html.indexOf('id="cajas"'));
    expect(html).toContain('data-que-toca-total="1"');
    expect(html).not.toContain("data-que-toca-resto");

    // Con nueve cosas, las seis más urgentes; las otras tres se cuentan y se enlazan.
    const hoy = inicioDelDia(ahora(), zonaHoraria());
    for (let i = 0; i < 7; i++) tarea(`Tarea ${i}`, hoy, { cultivo: lote });
    alerta(caja2, "tiempo_maximo", "Atomizador al máximo", "grave");
    html = await pintar();
    const cola = seccion(html, "que-toca");
    expect(cola).toContain('data-que-toca-total="9"');
    expect(cola).toContain('data-que-toca-visibles="6"');
    expect(cola.match(/data-que-toca="/g)).toHaveLength(6);
    // Lo grave y los avisos entran; lo que se queda fuera son tareas de hoy.
    expect(cola).toContain("Atomizador al máximo");
    expect(cola).toContain("Humedad baja en la caja");
    expect(cola).toContain('data-que-toca-resto="3"');
    expect(cola).toContain("Y 3 más: 3 tareas.");
    expect(cola).toMatch(/href="\/tareas"[^>]*>Ver todas las tareas/);
    expect(cola).not.toContain("Ver todas las alertas");
  });

  it("la tira del móvil: una línea por caja que lleva a su «Ahora», con lo que está fuera de consigna en forma y palabra", async () => {
    const linea = (html: string, id: number) => new RegExp(`<a[^>]*data-tira-caja="${id}"[\\s\\S]*?</a>`).exec(html)?.[0] ?? "";
    const caja3 = estacion("caja3", "aa:aa:aa:aa:aa:03");
    const con = (humedad_pct: number) => ({ estado: { ...ESTADO, control: { ...ESTADO.control, humedad_pct } }, consignas: CONSIGNAS });
    compartida.conectadas.set(caja1, con(CONSIGNAS.humedad.objetivo_pct));
    compartida.conectadas.set(caja2, con(41.5));
    compartida.desconectadas.set(caja3, { ...ESTADO, control: { humedad_pct: 88.8, co2_ppm: 777, temperatura_c: 19.9 } });
    const html = await pintar();
    expect(html).toContain('data-tira-cajas="3"');
    expect(html.indexOf("data-tira-cajas")).toBeLessThan(html.indexOf('id="que-toca"'));

    expect(linea(html, caja1)).toContain(`href="/estaciones/${caja1}"`);
    expect(linea(html, caja1)).toContain("En orden");
    expect(linea(html, caja2)).toContain("data-fuera-de-consigna");
    expect(linea(html, caja2)).toMatch(/▼[\s\S]*41,5[\s\S]*por debajo/);
    // La que no responde: lo dice, y ninguna cifra de su último estado.
    expect(linea(html, caja3)).toContain("No responde");
    expect(linea(html, caja3)).not.toMatch(/88,8|777|19,9/);
    expect(linea(html, caja3).match(/—/g)).toHaveLength(3);
    // Dentro de la línea no hay otro enlace ni un botón.
    expect(linea(html, caja2).match(/<a |<button/g)).toHaveLength(1);
  });

  it("«Ver los N» enseña la cola entera, sin JavaScript, y se vuelve a lo urgente", async () => {
    const { default: Panel } = await import("@/app/page");
    const con = async (parametros: Record<string, string>) => renderToStaticMarkup(await Panel({ searchParams: Promise.resolve(parametros) }));
    const hoy = inicioDelDia(ahora(), zonaHoraria());
    for (let i = 0; i < 3; i++) tarea(`Tarea ${i}`, hoy, { cultivo: lote });
    expect(await con({})).not.toContain("data-ver-cola");
    for (let i = 3; i < 9; i++) tarea(`Tarea ${i}`, hoy, { cultivo: lote });
    const corta = seccion(await con({}), "que-toca");
    expect(corta).toMatch(/href="\/\?cola=entera#que-toca"[^>]*>Ver los 9</);
    const entera = seccion(await con({ cola: "entera" }), "que-toca");
    expect(entera.match(/data-que-toca="/g)).toHaveLength(9);
    expect(entera).not.toContain("data-que-toca-resto");
    expect(entera).toMatch(/href="\/#que-toca"[^>]*>Ver solo lo más urgente</);
  });

  it("con pocas cajas, las tarjetas de siempre: sin franja de resumen ni conmutador, y la que pide atención primero", async () => {
    alerta(caja2, "tiempo_maximo", "Atomizador al máximo", "grave");
    const html = await pintar();
    expect(html).not.toContain("data-resumen-estados");
    expect(html).not.toContain("data-conmutador-densidad");
    expect(html).not.toContain("data-cajas-compactas");
    expect(html).toContain('data-densidad="tarjetas"');
    expect(html.match(/data-tesela="/g)).toHaveLength(2);
    // Por gravedad: caja2 (grave) antes que caja1.
    expect(html.indexOf(`data-tesela="${caja2}"`)).toBeLessThan(html.indexOf(`data-tesela="${caja1}"`));
  });

  it("con muchas cajas: la franja de estados, la vista compacta de partida, por zona y por gravedad", async () => {
    const zona = (nombre: string, orden: number) => Number(db.prepare("INSERT INTO zonas (nombre, orden) VALUES (?, ?)").run(nombre, orden).lastInsertRowid);
    const sala = zona("Sala", 1);
    const lab = zona("Laboratorio", 2);
    const ids = [caja1, caja2];
    for (let i = 3; i <= 10; i++) ids.push(estacion(`caja${String(i).padStart(2, "0")}`, `aa:aa:aa:aa:aa:${String(i).padStart(2, "0")}`));
    ids.forEach((id, i) => db.prepare("UPDATE estaciones SET zona_id = ? WHERE id = ?").run(i < 6 ? sala : i < 9 ? lab : null, id));
    // Todas responden con su estado, menos una caída; una con algo grave y otra con un aviso.
    compartida.desconectadas.set(ids[1], ESTADO);
    alerta(ids[4], "tiempo_maximo", "Atomizador al máximo", "grave");
    alerta(ids[7], "humedad", "Humedad baja en la caja");

    let html = await pintar();
    // La franja, antes de la cola, con una cifra por estado que tenga cajas.
    expect(html).toContain('data-resumen-estados="10"');
    expect(html.indexOf("data-resumen-estados")).toBeLessThan(html.indexOf('id="que-toca"'));
    expect(html).toMatch(/data-opcion="incidencia"[^>]*data-cuenta-estado="1"/);
    expect(html).toMatch(/data-opcion="aviso"[^>]*data-cuenta-estado="1"/);
    // Las demás aún no han dado su primer estado (aquí el recolector no sondea) o no responden.
    expect(html).toMatch(/data-opcion="sin-conexion"[^>]*data-cuenta-estado="8"/);
    expect(html).toMatch(/href="\/\?estado=aviso#cajas"/);
    // Más de ocho cajas y nadie ha elegido: compacta, una fila por caja y ninguna tesela.
    expect(html).toContain('data-densidad="compacta"');
    expect(html.match(/data-fila-caja="/g)).toHaveLength(10);
    expect(html).not.toContain("data-tesela=");
    // Por zona, en su orden, con las sin zona al final; cada grupo con su cuenta.
    const grupos = [...html.matchAll(/data-grupo-zona="(\d+)"/g)].map((m) => Number(m[1]));
    expect(grupos).toEqual([sala, lab, 0]);
    expect(html).toMatch(/Sala <span[^>]*>\(6\)<\/span>/);
    expect(html).toContain("Sin zona");
    // Dentro de la sala, la del problema grave primero.
    const filas = [...html.matchAll(/data-fila-caja="(\d+)"/g)].map((m) => Number(m[1]));
    expect(filas[0]).toBe(ids[4]);

    // Filtrada por un estado: solo sus cajas, y cómo quitar el filtro.
    compartida.url = "/?estado=aviso";
    const { default: Panel } = await import("@/app/page");
    html = renderToStaticMarkup(await Panel({ searchParams: Promise.resolve({ estado: "aviso" }) }));
    expect(html.match(/data-fila-caja="/g)).toHaveLength(1);
    expect(html).toContain(`data-fila-caja="${ids[7]}"`);
    expect(html).toContain("data-quitar-filtro-estado");
    expect(html).toMatch(/data-opcion="aviso"[^>]*aria-current="page"|aria-current="page"[^>]*data-opcion="aviso"/);

    // Elegidas las tarjetas: lo que no va bien, en tarjeta (aquí ninguna va «bien»: ninguna ha dado su estado).
    html = renderToStaticMarkup(await Panel({ searchParams: Promise.resolve({ densidad: "tarjetas" }) }));
    expect(html).toContain('data-densidad="tarjetas"');
    expect(html.match(/data-tesela="/g)).toHaveLength(10);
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
    const html = renderToStaticMarkup(createElement(TeselaCaja, { caja, ahora_s: ahora(), zona: "Europe/Madrid", parametros: {}, arrastrable: false, oleadas: new Map(), lineas: new Map(), portadas: new Map() }));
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
