// El agua de la niebla (decisión 5 de docs/especies-delicadas.md): el mantenimiento «Limpieza del
// depósito» (src/lib/mantenimiento.ts), que ofrece apuntar también el relleno; la casilla «Agua de
// pocas sales» de cada caja (src/lib/agua-pocas-sales.ts); la especie que la pide, su archivo y el
// aviso, sin bloquear, al empezar o trasladar un cultivo suyo a una caja que no la declara.

import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import Ajv from "ajv";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as { texto: string }[] }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async (a: { texto: string }) => void compartida.avisos.push(a) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos/nuevo",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (ruta: string) => {
    throw new Error(`REDIRECT ${ruta}`);
  },
}));

const { MotorAlertas, alertasActivas } = await import("@/lib/alertas");
const { declaraAguaPocasSales, estacionesConAguaPocasSales, faltaAguaPocasSales, guardarAguaPocasSales, textoFaltaAgua } = await import(
  "@/lib/agua-pocas-sales"
);
const { LARGO_AVISO } = await import("@/lib/aviso-temporal");
const { eventosCalendario } = await import("@/lib/calendario");
const { crearCultivo } = await import("@/lib/cultivos");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { importarEspecieCompleta, paqueteDeEspecie } = await import("@/lib/especie-completa");
const { ESPECIES } = await import("@/lib/especies");
const { VERSION_ARCHIVO_ESPECIES, archivoDeEspecies, importarEspecies } = await import("@/lib/especies-archivo");
const { guardarEspecie, listarEspeciesPropias } = await import("@/lib/especies-propias");
const {
  NOTA_RELLENO_CON_LIMPIEZA,
  TIPOS_MANTENIMIENTO,
  UMBRALES_POR_DEFECTO,
  estadoMantenimiento,
  guardarDuracionDeposito,
  listarMantenimientos,
  ofreceRelleno,
  registrarConRelleno,
  umbralesMantenimiento,
} = await import("@/lib/mantenimiento");
const { PIEZAS_COMPLETAS } = await import("@/lib/piezas-caja");
const { crearTareaDeMantenimiento, tareaDeMantenimiento } = await import("@/lib/tareas");
const { valoresDeEspecie } = await import("@/app/especies/valores");
const accionesEspecie = await import("@/app/especies/acciones");
const { crear, crearConAsistente, mover } = await import("@/app/cultivos/acciones");
const { apuntarMantenimiento } = await import("@/app/actividad/alertas/acciones");
const { guardarAgua, marcarMantenimiento } = await import("@/app/estaciones/[id]/acciones-mantenimiento");
const { AvisosMantenimiento, SeccionMantenimiento } = await import("@/app/componentes/seccion-mantenimiento");
const { default: NuevoCultivo } = await import("@/app/cultivos/nuevo/page");

const DIA = 86_400;
const ZONA = "Europe/Madrid";
/** Alta de las cajas: medianoche UTC del 1 de octubre de 2026. */
const ALTA = Date.UTC(2026, 9, 1) / 1000;

let db: DatabaseSync;
let caja: number;
let otra: number;

const altaCaja = (n: number, nombre: string) =>
  Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en, plazas) VALUES (?, ?, 'x', 'manual', ?, 4)")
      .run(`AA:BB:CC:DD:EE:0${n}`, nombre, new Date(ALTA * 1000).toISOString()).lastInsertRowid,
  );

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.avisos = [];
  caja = altaCaja(1, "caja1");
  otra = altaCaja(2, "caja2");
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const formulario = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};
const de = (estacion: number, ahora_s: number, mas: Parameters<typeof estadoMantenimiento>[1] = {}) =>
  estadoMantenimiento(estacion, { db, ahora: ahora_s * 1000, ...mas }).find((e) => e.tipo === "limpieza_deposito");

/** Una orquídea de niebla que pide agua de pocas sales. */
const DRACULA = {
  nombre: "Drácula",
  cientifico: "Dracula vampira",
  tipo: "planta" as const,
  notas: { dificultad: "difícil" as const, aguaPocasSales: true },
  fases: [{ nombre: "Crecimiento", dias: null, temperatura: { min: 14, max: 20 }, humedad: { min: 80, max: 95 }, perfil: null }],
};

describe("limpieza del depósito", () => {
  it("es un mantenimiento por días, distinto de rellenar y de limpiar la caja, con el plazo de la EPA de fábrica", () => {
    const tipos = TIPOS_MANTENIMIENTO.map((t) => t.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["deposito", "limpieza_deposito", "limpieza"]));
    expect(TIPOS_MANTENIMIENTO.find((t) => t.tipo === "limpieza_deposito")).toMatchObject({ unidad: "dias", accion: "vaciar y limpiar el depósito" });
    expect(UMBRALES_POR_DEFECTO.limpieza_deposito_dias).toBe(3);
  });

  it("avisa al pasar el plazo y «Hecho hoy» lo resuelve; una caja sin atomizadores no lo tiene", async () => {
    // A los dos días aún no; a los tres, sí, se haya nebulizado o no.
    expect(de(caja, ALTA + 2 * DIA)).toMatchObject({ uso: 2, umbral: 3, vencido: false });
    expect(de(caja, ALTA + 3 * DIA)).toMatchObject({ umbral: 3, vencido: true });
    expect(de(caja, ALTA + 3 * DIA, { piezas: { ...PIEZAS_COMPLETAS, atomizadores: false } })).toBeUndefined();

    const reloj = { t: (ALTA + 4 * DIA) * 1000 };
    const env = { SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no", SETOPS_MANTENIMIENTO_CALIBRACION_DIAS: "no", SETOPS_MANTENIMIENTO_CONTRASTE_HUMEDAD_DIAS: "no" };
    const motor = new MotorAlertas({ db, env, canales: [], ahora: () => reloj.t });
    const entradas = [{ estacion: { id: caja, nombre: "caja1" }, vivo: undefined, conexion: "comprobando" as const }];
    motor.evaluar(entradas);
    expect(alertasActivas(caja, db)).toMatchObject([
      { regla: "mantenimiento", clave: "limpieza_deposito", gravedad: "aviso", titulo: "toca vaciar y limpiar el depósito" },
    ]);
    // Con su tarea creada, «Hecho hoy» la da por hecha y resuelve la alerta.
    crearTareaDeMantenimiento(caja, "limpieza_deposito", "Vaciar y limpiar el depósito", "", ZONA, ALTA + 4 * DIA, db);
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(reloj.t);
    expect(await marcarMantenimiento(null, formulario({ estacion_id: String(caja), tipo: "limpieza_deposito", nota: "" }))).toMatchObject({
      ok: true,
      mensaje: "Apuntado: vaciar y limpiar el depósito, hoy. El uso vuelve a contar desde ahora.",
    });
    dateNow.mockRestore();
    expect(alertasActivas(caja, db)).toEqual([]);
    expect(tareaDeMantenimiento(caja, "limpieza_deposito", db)).toBeNull();
    reloj.t += 60_000;
    motor.evaluar(entradas);
    expect(alertasActivas(caja, db)).toEqual([]);
    expect(de(caja, ALTA + 4 * DIA + 60)).toMatchObject({ vencido: false, umbral: 3 });
  });

  it("el plazo se cambia y se apaga con su variable, como los demás", () => {
    expect(umbralesMantenimiento({ SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS: "1" }).umbrales.limpieza_deposito_dias).toBe(1);
    const apagado = umbralesMantenimiento({ SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS: "no" });
    expect(apagado.umbrales.limpieza_deposito_dias).toBeNull();
    expect(de(caja, ALTA + 30 * DIA, { umbrales: apagado.umbrales })).toMatchObject({ umbral: null, vencido: false });
    const mal = umbralesMantenimiento({ SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS: "pronto" });
    expect(mal.umbrales.limpieza_deposito_dias).toBe(3);
    expect(mal.avisos).toEqual(["SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS no es un valor válido: se usa el de por defecto (3)."]);
    // Apagado en el motor, no hay alerta.
    const motor = new MotorAlertas({
      db,
      canales: [],
      ahora: () => (ALTA + 10 * DIA) * 1000,
      env: { SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS: "no", SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no" },
    });
    motor.evaluar([{ estacion: { id: caja, nombre: "caja1" }, vivo: undefined, conexion: "comprobando" }]);
    expect(alertasActivas(caja, db)).toEqual([]);
  });

  it("sale en el calendario el día que toca", () => {
    const ahora_s = ALTA + DIA;
    const eventos = eventosCalendario(ALTA - DIA, ALTA + 10 * DIA, { zona: ZONA, ahora_s, db, filtro: { tipos: ["mantenimiento"] } });
    expect(eventos.filter((e) => e.uid === `mantenimiento-${caja}-limpieza_deposito`)).toMatchObject([{ tipo: "mantenimiento", href: `/estaciones/${caja}/mantenimiento` }]);
  });

  it("al apuntarla ofrece apuntar también el relleno, solo si la caja lleva la cuenta del depósito", async () => {
    expect(ofreceRelleno("limpieza_deposito", null)).toBe(false);
    expect(ofreceRelleno("limpieza_deposito", 36)).toBe(true);
    expect(ofreceRelleno("limpieza", 36)).toBe(false);
    // Sin recordatorio del relleno, aunque se pida no se apunta.
    expect(registrarConRelleno(caja, "limpieza_deposito", "", true, { db, ahora: (ALTA + DIA) * 1000 })).toMatchObject({ relleno: false });
    expect(listarMantenimientos(caja, 10, db).map((m) => m.tipo)).toEqual(["limpieza_deposito"]);

    guardarDuracionDeposito(caja, 36, db);
    const estado = estadoMantenimiento(caja, { db, ahora: (ALTA + 5 * DIA) * 1000 });
    const seccion = renderToStaticMarkup(SeccionMantenimiento({ estacionId: caja, estado, deposito_h: 36, zona: ZONA }));
    expect(seccion).toMatch(/<input type="checkbox"[^>]*name="con_relleno"[^>]*checked=""|<input type="checkbox"[^>]*checked=""[^>]*name="con_relleno"/);
    expect(seccion.match(/name="con_relleno"/g)).toHaveLength(1);
    expect(seccion).toContain("Apuntar también el relleno del depósito");
    // El aviso de «Ahora» lleva los dos botones en el mismo formulario (vale sin JavaScript).
    const aviso = renderToStaticMarkup(AvisosMantenimiento({ estado, enlace: "/x", estacionId: caja, deposito_h: 36 }));
    const form = /<form[^>]*data-hecho-hoy="limpieza_deposito"[^>]*>([\s\S]*?)<\/form>/.exec(aviso)?.[1] ?? "";
    expect(form).toMatch(/<button[^>]*name="con_relleno"[^>]*>Hecho hoy, y rellenado</);
    expect(form).toMatch(/<button[^>]*value="1"[^>]*>Hecho hoy, y rellenado</);
    expect(renderToStaticMarkup(AvisosMantenimiento({ estado, enlace: "/x", estacionId: caja }))).not.toContain("con_relleno");

    // Marcada la casilla, se apuntan los dos; sin marcar, solo la limpieza.
    const r = await marcarMantenimiento(null, formulario({ estacion_id: String(caja), tipo: "limpieza_deposito", nota: "con cepillo", con_relleno: "1" }));
    expect(r).toMatchObject({ ok: true, mensaje: "Apuntado: vaciar y limpiar el depósito y rellenarlo, hoy. El uso vuelve a contar desde ahora." });
    expect(listarMantenimientos(caja, 2, db).map((m) => [m.tipo, m.nota])).toEqual(
      expect.arrayContaining([
        ["limpieza_deposito", "con cepillo"],
        ["deposito", NOTA_RELLENO_CON_LIMPIEZA],
      ]),
    );
    db.exec("DELETE FROM mantenimientos");
    await marcarMantenimiento(null, formulario({ estacion_id: String(caja), tipo: "limpieza_deposito", nota: "" }));
    expect(listarMantenimientos(caja, 10, db).map((m) => m.tipo)).toEqual(["limpieza_deposito"]);
    // Y desde la alerta, con su segundo botón; el relleno no se apunta con otro mantenimiento.
    db.exec("DELETE FROM mantenimientos");
    await apuntarMantenimiento(formulario({ estacion_id: String(caja), tipo: "limpieza_deposito", con_relleno: "1" }));
    expect(listarMantenimientos(caja, 10, db).map((m) => m.tipo).sort()).toEqual(["deposito", "limpieza_deposito"]);
    expect(compartida.avisos.at(-1)?.texto).toBe("Apuntado en caja1: vaciar y limpiar el depósito y rellenarlo, hoy.");
    db.exec("DELETE FROM mantenimientos");
    await apuntarMantenimiento(formulario({ estacion_id: String(caja), tipo: "limpieza", con_relleno: "1" }));
    expect(listarMantenimientos(caja, 10, db).map((m) => m.tipo)).toEqual(["limpieza"]);
  });

  it("explica por qué y cómo sin prometer que limpiar quite el riesgo", () => {
    const estado = estadoMantenimiento(caja, { db, ahora: (ALTA + DIA) * 1000 });
    const html = renderToStaticMarkup(SeccionMantenimiento({ estacionId: caja, estado, deposito_h: null, zona: ZONA }));
    const ayuda = /<details[^>]*data-como-limpiar-deposito[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";
    expect(ayuda).toContain("agua oxigenada al 3 %");
    expect(ayuda).toContain("Limpiar reduce el riesgo, no lo quita");
    expect(ayuda).toContain("EPA");
    expect(ayuda).toContain("CDC");
    expect(ayuda).not.toMatch(/elimina|garantiza|sin riesgo/i);
  });
});

describe("agua de pocas sales", () => {
  it("la caja la declara con su casilla; de fábrica no se sabe", async () => {
    expect(declaraAguaPocasSales(caja, db)).toBe(false);
    const pintar = () =>
      renderToStaticMarkup(
        SeccionMantenimiento({ estacionId: caja, estado: [], deposito_h: null, aguaPocasSales: declaraAguaPocasSales(caja, db), zona: ZONA }),
      );
    expect(pintar()).toContain("Agua de pocas sales (destilada, de ósmosis o de lluvia)");
    expect(pintar()).toContain('data-agua-pocas-sales="no-se-sabe"');
    expect(await guardarAgua(null, formulario({ estacion_id: String(caja), agua_pocas_sales: "1" }))).toMatchObject({ ok: true });
    expect(declaraAguaPocasSales(caja, db)).toBe(true);
    expect([...estacionesConAguaPocasSales(db)]).toEqual([caja]);
    expect(pintar()).toMatch(/data-agua-pocas-sales="si"[\s\S]*name="agua_pocas_sales"[^>]*checked=""|data-agua-pocas-sales="si"[\s\S]*checked=""[^>]*name="agua_pocas_sales"/);
    // Sin marcar (un formulario no manda la casilla vacía), vuelve a «no se sabe».
    expect(await guardarAgua(null, formulario({ estacion_id: String(caja) }))).toMatchObject({ ok: true });
    expect(declaraAguaPocasSales(caja, db)).toBe(false);
    expect(await guardarAgua(null, formulario({ estacion_id: "999", agua_pocas_sales: "1" }))).toMatchObject({ ok: false });
    expect(guardarAguaPocasSales(999, true, db)).toBe(false);
  });

  it("la especie propia marca que la pide, y se guarda, se edita y se lee igual", async () => {
    const e = guardarEspecie(DRACULA, null, db);
    expect(e.notas).toEqual({ dificultad: "difícil", aguaPocasSales: true });
    expect(valoresDeEspecie(e).agua_pocas_sales).toBe(true);
    // Desde el formulario: sin la casilla deja de pedirla; con ella, vuelve.
    const campos = { id: "1", nombre: "Drácula", cientifico: "Dracula vampira", tipo: "planta", dificultad: "difícil", fase_0_nombre: "Crecimiento" };
    expect(await accionesEspecie.guardar(null, formulario(campos))).toMatchObject({ ok: true });
    expect(listarEspeciesPropias(db)[0].notas.aguaPocasSales).toBeUndefined();
    expect(await accionesEspecie.guardar(null, formulario({ ...campos, agua_pocas_sales: "1" }))).toMatchObject({ ok: true });
    expect(listarEspeciesPropias(db)[0].notas.aguaPocasSales).toBe(true);
    // Ninguna de serie la pide todavía.
    expect(ESPECIES.filter((x) => x.notas.aguaPocasSales)).toEqual([]);
  });

  it("exportar e importar la llevan (versión 4), y los archivos antiguos se importan igual", () => {
    const e = guardarEspecie(DRACULA, null, db);
    const archivo = archivoDeEspecies([e], db);
    expect(archivo.version).toBe(VERSION_ARCHIVO_ESPECIES);
    expect(VERSION_ARCHIVO_ESPECIES).toBe(4);
    expect(archivo.especies[0].notas.aguaPocasSales).toBe(true);
    // Una que no la pide sigue saliendo con la versión de antes: la lee también una web anterior.
    const sin = guardarEspecie({ ...DRACULA, nombre: "Especie sin la marca", notas: { dificultad: "media" as const } }, null, db);
    expect(archivoDeEspecies([sin], db).version).toBe(1);

    const destino = abrirBaseDeDatos(":memory:");
    try {
      const r = importarEspecies(JSON.stringify(archivo), destino);
      expect(r.creadas.map((c) => c.especie.notas.aguaPocasSales)).toEqual([true]);
      // Repetirlo no la duplica; la misma sin la marca es otra especie y entra como copia.
      expect(importarEspecies(JSON.stringify(archivo), destino).omitidas).toEqual(["Drácula"]);
      const sinMarca = { ...archivo, especies: [{ ...archivo.especies[0], notas: { dificultad: "difícil" } }] };
      expect(importarEspecies(JSON.stringify(sinMarca), destino).creadas.map((c) => c.especie.nombre)).toEqual(["Drácula (copia)"]);
      // Los de las versiones 1, 2 y 3, que no la traen, entran sin pedirla.
      for (const version of [1, 2, 3]) {
        const viejo = { formato: "setops-especies", version, especies: [{ nombre: `Vieja ${version}`, cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: [] }] };
        const [creada] = importarEspecies(JSON.stringify(viejo), destino).creadas;
        expect(creada.especie).toMatchObject({ nombre: `Vieja ${version}`, notas: { dificultad: null } });
        expect(creada.especie.notas.aguaPocasSales).toBeUndefined();
      }
      // No se fía del archivo: la marca es sí o no.
      const rara = { ...archivo, especies: [{ ...archivo.especies[0], nombre: "Rara", notas: { aguaPocasSales: "mucho" } }] };
      expect(() => importarEspecies(JSON.stringify(rara), destino)).toThrow(/«aguaPocasSales».*verdadero o falso/);
    } finally {
      destino.close();
    }
  });

  it("la especie completa, en un solo archivo, también la lleva y cumple su esquema", () => {
    const e = guardarEspecie(DRACULA, null, db);
    const paquete = paqueteDeEspecie(e.clave, "", db)!;
    expect(paquete.especie.notas.aguaPocasSales).toBe(true);
    const esquema = JSON.parse(readFileSync(path.resolve(__dirname, "../../especies/esquema.json"), "utf8"));
    const cumple = new Ajv({ allErrors: true }).compile(esquema);
    expect(cumple(JSON.parse(JSON.stringify(paquete))), JSON.stringify(cumple.errors)).toBe(true);
    const destino = abrirBaseDeDatos(":memory:");
    try {
      importarEspecieCompleta(JSON.stringify(paquete), {}, destino);
      expect(listarEspeciesPropias(destino).map((x) => [x.nombre, x.notas.aguaPocasSales])).toEqual([["Drácula", true]]);
    } finally {
      destino.close();
    }
  });

  it("empezar un cultivo que la pide en una caja que no la declara avisa y no bloquea", async () => {
    guardarEspecie(DRACULA, null, db);
    guardarAguaPocasSales(otra, true, db);
    expect(faltaAguaPocasSales({ especie: "Drácula", tipo: "planta" }, caja, db)?.nombre).toBe("Drácula");
    expect(faltaAguaPocasSales({ especie: "Drácula", tipo: "planta" }, otra, db)).toBeNull();
    expect(faltaAguaPocasSales({ especie: "Albahaca", tipo: "planta" }, caja, db)).toBeNull();
    expect(faltaAguaPocasSales({ especie: "Una que no está", tipo: "planta" }, caja, db)).toBeNull();
    expect(textoFaltaAgua({ nombre: "x".repeat(80) }, "y".repeat(40)).length).toBeLessThanOrEqual(LARGO_AVISO);

    // El asistente lo dice junto a la caja que no la declara, que se puede elegir igual, y en el resumen.
    const base = { tipo: "planta", especie: "Drácula", nombre: "Lote", inicio: "2026-12-01", receta: "" };
    const paso = async (p: Record<string, string>) => renderToStaticMarkup(await NuevoCultivo({ searchParams: Promise.resolve(p) }));
    const donde = await paso({ ...base, paso: "donde" });
    const opcion = (nombre: string) => new RegExp(`<label[^>]*data-caja="${nombre}"[\\s\\S]*?</label>`).exec(donde)?.[0] ?? "";
    expect(opcion("caja1")).toContain("data-falta-agua-pocas-sales");
    expect(opcion("caja1")).toContain("Drácula pide agua de pocas sales");
    expect(opcion("caja1")).not.toMatch(/<input[^>]*disabled/);
    expect(opcion("caja2")).not.toContain("data-falta-agua-pocas-sales");
    expect(await paso({ ...base, estacion: String(caja), marca_gastos: "1", paso: "resumen" })).toContain("data-falta-agua-pocas-sales");
    expect(await paso({ ...base, estacion: String(otra), marca_gastos: "1", paso: "resumen" })).not.toContain("data-falta-agua-pocas-sales");
    expect(await paso({ ...base, especie: "Albahaca", paso: "donde" })).not.toContain("data-falta-agua-pocas-sales");

    // Se crea igual, y el aviso lo recuerda; en la caja que la declara, no hay aviso.
    const alta = { ...base, marca_especie: "1" };
    await expect(crearConAsistente(formulario({ ...alta, estacion: String(caja) }))).rejects.toThrow("REDIRECT /cultivos/1");
    expect(compartida.avisos.map((a) => a.texto)).toEqual([
      "Drácula pide agua de pocas sales y «caja1» no la declara. Se marca en su «Mantenimiento».",
    ]);
    await expect(crearConAsistente(formulario({ ...alta, estacion: String(otra) }))).rejects.toThrow("REDIRECT /cultivos/2");
    expect(compartida.avisos).toHaveLength(1);
    // El alta rápida, igual (la caja está sola: el aviso de compartir no lo tapa).
    const tercera = altaCaja(3, "caja3");
    await expect(crear(null, formulario({ ...alta, estacion: String(tercera) }))).rejects.toThrow("REDIRECT /cultivos/3");
    expect(compartida.avisos.at(-1)?.texto).toContain("«caja3» no la declara");
  });

  it("trasladarlo a una caja que no la declara avisa y no bloquea", async () => {
    guardarEspecie(DRACULA, null, db);
    guardarAguaPocasSales(caja, true, db);
    const ahora_s = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(caja, { nombre: "Drácula 1", especie: "Drácula", tipo: "planta", inicio: ahora_s - 10 * DIA }, db);
    const ida = await mover(null, formulario({ id: String(cultivo.id), destino: String(otra) }));
    expect(ida).toMatchObject({ ok: true });
    expect(ida.mensaje).toContain("Trasladado a «caja2». Drácula pide agua de pocas sales y «caja2» no la declara");
    // De vuelta a la que sí la declara, sin aviso.
    const vuelta = await mover(null, formulario({ id: String(cultivo.id), destino: String(caja) }));
    expect(vuelta).toMatchObject({ ok: true });
    expect(vuelta.mensaje).not.toContain("agua de pocas sales");
  });
});

describe("migración 78", () => {
  it("conserva los mantenimientos y las tareas de antes, y admite el tipo nuevo", () => {
    const vieja = new DatabaseSync(":memory:");
    try {
      aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 78));
      vieja.exec("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')");
      vieja.exec("INSERT INTO mantenimientos (estacion_id, tipo, fecha, nota) VALUES (1, 'contraste_humedad', 100, 'sal')");
      vieja.exec("INSERT INTO tareas (tipo, titulo, estacion_id, mantenimiento, creada_en) VALUES ('mantenimiento', 'Limpiar', 1, 'limpieza', 100)");
      vieja.exec("INSERT INTO especies (nombre, tipo) VALUES ('Menta', 'planta')");
      expect(() => vieja.exec("INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (1, 'limpieza_deposito', 200)")).toThrow();
      expect(aplicarMigraciones(vieja)).toEqual([78, 79]);
      expect(vieja.prepare("SELECT tipo, fecha, nota FROM mantenimientos").all()).toEqual([{ tipo: "contraste_humedad", fecha: 100, nota: "sal" }]);
      expect(vieja.prepare("SELECT titulo, mantenimiento FROM tareas").all()).toEqual([{ titulo: "Limpiar", mantenimiento: "limpieza" }]);
      vieja.exec("INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (1, 'limpieza_deposito', 200)");
      vieja.exec("UPDATE tareas SET mantenimiento = 'limpieza_deposito'");
      expect(() => vieja.exec("UPDATE tareas SET mantenimiento = 'aceite'")).toThrow();
      // De fábrica, ni la caja declara el agua ni la especie la pide.
      expect(vieja.prepare("SELECT agua_pocas_sales FROM estaciones").get()).toEqual({ agua_pocas_sales: 0 });
      expect(vieja.prepare("SELECT agua_pocas_sales FROM especies").get()).toEqual({ agua_pocas_sales: 0 });
    } finally {
      vieja.close();
    }
  });
});
