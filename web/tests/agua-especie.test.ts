// El pH y la conductividad del agua por especie y fase (Delicadas 19): que una especie propia los
// guarda y los enseña, la validación, la migración 77 y el archivo (también los de antes), el aviso
// `agua_critica` (solo con la sonda montada, sin fallo y calibrada) y lo que «Cómo va» enseña de un
// cultivo, con sonda y sin ella.

import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import Ajv from "ajv";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { AguaDeLaFase } = await import("@/app/componentes/agua-de-la-fase");
const { CamposMedidaCultivo } = await import("@/app/componentes/campos-medida");
const { FichaEspecie } = await import("@/app/recetas/ficha-especie");
const acciones = await import("@/app/especies/acciones");
const { valoresDeEspecie } = await import("@/app/especies/valores");
const { MEDIDA_A_MANO, aguaDeLaFase, dondeQueda, medidaAManoPedida } = await import("@/lib/agua-especie");
const { AGUA_CRITICA_POR_DEFECTO_MS, MotorAlertas, alertasActivas, configuracionAlertas } = await import("@/lib/alertas");
const { callarRegla, esReglaCallable } = await import("@/lib/alertas-calladas");
const { CONSIGNAS_DE_FABRICA } = await import("@/lib/api-estacion/consignas");
const { anotar, crearCultivo } = await import("@/lib/cultivos");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { ESPECIES } = await import("@/lib/especies");
const { EspecieInvalida, guardarEspecie, listarEspeciesPropias } = await import("@/lib/especies-propias");
const { archivoDeEspecies, importarEspecies } = await import("@/lib/especies-archivo");
const { importarEspecieCompleta, paqueteDeEspecie, textoDePaquete } = await import("@/lib/especie-completa");
const { guardarEstacion } = await import("@/lib/estaciones");
const { guardarLectura } = await import("@/lib/historico");
const { criticosDeAguaDeCaja, criticosDeCaja, faseEnCursoDeCultivo } = await import("@/lib/limites-caja");
const { MAGNITUDES_AGUA, MAGNITUDES_LIMITE, filasDeLimites, pideAgua, topesDe } = await import("@/lib/limites-especie");
const { REGISTRO_MAGNITUDES } = await import("@/lib/magnitudes");
const { ultimasMedidas } = await import("@/lib/medidas-cultivo-datos");
const { conexionDe } = await import("@/lib/recolector");
const { EstacionSimulada } = await import("../simulador/estacion-simulada");

type FaseEspecie = import("@/lib/especies").FaseEspecie;
type EstadoEstacion = import("@/lib/api-estacion/tipos").EstadoEstacion;
type EstadoVivo = import("@/lib/recolector").EstadoVivo;
type Estacion = import("@/lib/estaciones").Estacion;

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;

let db: DatabaseSync;
beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

const fase = (nombre: string, mas: Partial<FaseEspecie> = {}): FaseEspecie => ({ nombre, dias: null, temperatura: null, humedad: null, perfil: null, ...mas });

/** Agua ácida y de pocas sales: lo que pide, lo que la daña y cuánto aguanta. */
const AGUA: Partial<FaseEspecie> = {
  ph: { min: 5, max: 6.5 },
  ec: { min: 0, max: 100 },
  criticos: { ph: { min: 4, max: 7.5, aguante_min: 120 }, ec: { min: null, max: 200, aguante_min: null } },
  fuente: "Mi cuaderno",
};
const CARNIVORA = { nombre: "Carnívora de turbera", cientifico: "", tipo: "planta" as const, notas: { dificultad: null }, fases: [fase("Crecimiento", AGUA), fase("Reposo")] };

describe("la especie", () => {
  it("las magnitudes del agua son del registro, con sus unidades y sus topes, y no son de clima", () => {
    expect(MAGNITUDES_AGUA).toEqual(["ph", "ec"]);
    expect(MAGNITUDES_LIMITE).toEqual(["temperatura", "humedad", "vpd", "co2"]);
    expect(topesDe("ph")).toEqual({ min: REGISTRO_MAGNITUDES.ph.plausible.minimo, max: REGISTRO_MAGNITUDES.ph.plausible.maximo });
    expect(topesDe("ec").max).toBe(REGISTRO_MAGNITUDES.ec.plausible.maximo);
    expect(MEDIDA_A_MANO.ec.unidad).toBe(REGISTRO_MAGNITUDES.ec.unidad);
  });

  it("una especie propia guarda el ideal y el crítico de pH y conductividad por fase, y los lee igual", () => {
    const e = guardarEspecie(CARNIVORA, null, db);
    expect(e.fases).toEqual(CARNIVORA.fases);
    expect(listarEspeciesPropias(db)[0].fases).toEqual(CARNIVORA.fases);
    expect(e.fases.map(pideAgua)).toEqual([true, false]);
    // La fase sin agua no gana claves.
    expect(Object.keys(e.fases[1]).sort()).toEqual(["dias", "humedad", "nombre", "perfil", "temperatura"]);
    expect(valoresDeEspecie(e).fases[0]).toMatchObject({ ph_min: "5", ph_max: "6.5", ec_max: "100", ph_crit_min: "4", ph_aguante_min: "120", ec_crit_max: "200", ec_crit_min: "" });
  });

  it("el formulario los guarda con sus campos, sin JavaScript, y un crítico dentro del ideal vuelve con el error en su campo", async () => {
    const campos = (mas: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ nombre: "Drosera", tipo: "planta", fase_0_nombre: "Crecimiento", ...mas })) f.set(k, v);
      return f;
    };
    const mal = await acciones.guardar(null, campos({ fase_0_ph_min: "5", fase_0_ph_max: "6,5", fase_0_ph_crit_min: "5,5" }));
    expect(mal).toMatchObject({ ok: false, campo: "fase_0_ph_crit_min" });
    expect(mal.error).toMatch(/límite crítico de pH del agua de la fase «Crecimiento».*queda dentro del rango ideal \(5-6,5\)/);
    const bien = await acciones.guardar(null, campos({ fase_0_ph_min: "5", fase_0_ph_max: "6,5", fase_0_ph_crit_min: "4", fase_0_ph_aguante_min: "2880", fase_0_ec_max: "100", fase_0_ec_crit_max: "250" }));
    expect(bien.ok).toBe(true);
    expect(listarEspeciesPropias(db)[0].fases[0]).toMatchObject({
      ph: { min: 5, max: 6.5 },
      ec: { min: 100, max: 100 },
      criticos: { ph: { min: 4, max: null, aguante_min: 2880 }, ec: { min: null, max: 250, aguante_min: null } },
    });
  });

  it("rechaza lo que no vale: fuera de lo que puede valer, o el mínimo por encima del máximo", () => {
    const error = (cambios: Partial<FaseEspecie>) => {
      try {
        guardarEspecie({ ...CARNIVORA, fases: [fase("Crecimiento", { ...AGUA, ...cambios })] }, null, db);
      } catch (e) {
        if (e instanceof EspecieInvalida) return e;
        throw e;
      }
      throw new Error("se ha guardado");
    };
    expect(error({ ph: { min: 5, max: 15 } }).donde).toEqual({ fase: 0, campo: "ph_max" });
    expect(error({ ec: { min: 300, max: 100 } }).donde).toEqual({ fase: 0, campo: "ec_max" });
    expect(error({ criticos: { ph: { min: -1, max: null, aguante_min: null } } }).message).toMatch(/de 0 a 14/);
    expect(error({ criticos: { ec: { min: null, max: 50, aguante_min: null } } }).donde).toEqual({ fase: 0, campo: "ec_crit_max" });
    expect(listarEspeciesPropias(db)).toEqual([]);
  });

  it("la ficha los enseña con su unidad, detrás del clima, y dice que solo es un aviso", () => {
    const e = guardarEspecie({ ...CARNIVORA, fases: [fase("Crecimiento", { ...AGUA, temperatura: { min: 18, max: 28 }, dli: { min: 10, max: 20 } })] }, null, db);
    expect(filasDeLimites(e.fases[0]).map((f) => [f.magnitud, f.nombre, f.ideal, f.critico, f.aguante])).toEqual([
      ["temperatura", "Temperatura", "18-28 °C", "", ""],
      ["dli", "Luz diaria (DLI)", "10-20 mol·m⁻²·día⁻¹", "", ""],
      ["ph", "pH del agua", "5-6,5", "menos de 4 o más de 7,5", "2 h"],
      ["ec", "Conductividad del agua", "0-100 µS/cm", "más de 200 µS/cm", ""],
    ]);
    const html = renderToStaticMarkup(createElement(FichaEspecie, { especie: e, perfiles: [] }));
    expect(html).toContain('data-limite="ph"');
    expect(html).toMatch(/data-agua-especie[^>]*>[^<]*La caja no la corrige[^<]*un aviso, no una alerta grave/);
    // Una sin agua no lo dice.
    const sin = guardarEspecie({ ...CARNIVORA, nombre: "Otra", fases: [fase("A", { vpd: { min: 0.5, max: 1 } })] }, null, db);
    expect(renderToStaticMarkup(createElement(FichaEspecie, { especie: sin, perfiles: [] }))).not.toContain("data-agua-especie");
  });

  it("ninguna de serie dice nada del agua: no hay cifra con fuente abierta que valga para el depósito", () => {
    expect(ESPECIES.flatMap((e) => e.fases).filter(pideAgua)).toEqual([]);
  });
});

describe("migración 77", () => {
  it("las especies de antes, con sus límites de clima, siguen valiendo y no piden nada del agua", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 77));
    vieja.exec(`
      INSERT INTO especies (nombre, cientifico, tipo, dificultad, luz) VALUES ('Drosera', 'Drosera capensis', 'planta', 'fácil', '14 h');
      INSERT INTO especie_fases (especie_id, orden, nombre, t_min, t_max, hr_min, hr_max, t_crit_min, t_aguante_min, vpd_max, dli_min, dli_max, fuente)
        VALUES (1, 0, 'Crecimiento', 18, 28, 60, 80, 5, 120, 1.2, 10, 20, 'ICPS');
    `);
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 77).map((m) => m.id));
    const antes = fase("Crecimiento", {
      temperatura: { min: 18, max: 28 },
      humedad: { min: 60, max: 80 },
      vpd: { min: 1.2, max: 1.2 },
      dli: { min: 10, max: 20 },
      criticos: { temperatura: { min: 5, max: null, aguante_min: 120 } },
      fuente: "ICPS",
    });
    const [e] = listarEspeciesPropias(vieja);
    expect(e.fases).toEqual([antes]);
    expect(pideAgua(e.fases[0])).toBe(false);
    // Y ya se le puede poner, sin perder lo que tenía.
    const con = guardarEspecie({ ...e, fases: [{ ...e.fases[0], ph: { min: 5, max: 6 }, criticos: { ...e.fases[0].criticos, ph: { min: 4, max: null, aguante_min: null } } }] }, 1, vieja);
    expect(con.fases[0]).toEqual({ ...antes, ph: { min: 5, max: 6 }, criticos: { temperatura: { min: 5, max: null, aguante_min: 120 }, ph: { min: 4, max: null, aguante_min: null } } });
    vieja.close();
  });
});

describe("archivo", () => {
  it("exporta e importa el agua como versión 4; sin agua, el archivo sigue siendo de la versión de antes", () => {
    const e = guardarEspecie(CARNIVORA, null, db);
    const archivo = archivoDeEspecies([e], db);
    expect(archivo.version).toBe(4);
    expect(archivo.especies[0].fases[0]).toMatchObject({ ph: { min: 5, max: 6.5 }, ec: { min: 0, max: 100 }, criticos: AGUA.criticos });
    const conLuz = guardarEspecie({ ...CARNIVORA, nombre: "Con luz", fases: [fase("A", { dli: { min: 5, max: 9 } })] }, null, db);
    const conClima = guardarEspecie({ ...CARNIVORA, nombre: "Con clima", fases: [fase("A", { vpd: { min: 0.5, max: 1 } })] }, null, db);
    const sinNada = guardarEspecie({ ...CARNIVORA, nombre: "Sin nada", fases: [fase("A")] }, null, db);
    expect([conLuz, conClima, sinNada].map((x) => archivoDeEspecies([x], db).version)).toEqual([3, 2, 1]);
    const otra = abrirBaseDeDatos(":memory:");
    try {
      expect(importarEspecies(JSON.stringify(archivo), otra).creadas[0].especie.fases).toEqual(CARNIVORA.fases);
      expect(importarEspecies(JSON.stringify(archivo), otra).omitidas).toEqual(["Carnívora de turbera"]);
      // Con otro crítico del agua ya no es la misma.
      archivo.especies[0].fases[0].criticos = { ph: { min: 3.5, max: 7.5, aguante_min: 120 } };
      expect(importarEspecies(JSON.stringify(archivo), otra).creadas[0].especie.nombre).toBe("Carnívora de turbera (copia)");
    } finally {
      otra.close();
    }
  });

  it("los archivos anteriores (versiones 1, 2 y 3) se importan igual que antes", () => {
    const comun = { nombre: "Vieja", cientifico: "", tipo: "planta", notas: { dificultad: null } };
    const de = (version: number, nombre: string, f: object) =>
      JSON.stringify({ formato: "setops-especies", version, especies: [{ ...comun, nombre, fases: [{ nombre: "A", dias: null, temperatura: { min: 18, max: 24 }, humedad: null, perfil: null, perfil_nombre: null, ...f }] }] });
    const v1 = importarEspecies(de(1, "De la 1", {}), db).creadas[0].especie.fases[0];
    const v2 = importarEspecies(de(2, "De la 2", { vpd: { min: 0.5, max: 1 }, criticos: { temperatura: { min: 5, max: 30, aguante_min: 60 } }, fuente: "x" }), db).creadas[0].especie.fases[0];
    const v3 = importarEspecies(de(3, "De la 3", { dli: { min: 5, max: 9 }, horas_luz: { min: 10, max: 12 } }), db).creadas[0].especie.fases[0];
    expect(v1).toEqual(fase("A", { temperatura: { min: 18, max: 24 } }));
    expect(v2).toEqual(fase("A", { temperatura: { min: 18, max: 24 }, vpd: { min: 0.5, max: 1 }, criticos: { temperatura: { min: 5, max: 30, aguante_min: 60 } }, fuente: "x" }));
    expect(v3).toEqual(fase("A", { temperatura: { min: 18, max: 24 }, dli: { min: 5, max: 9 }, horas_luz: { min: 10, max: 12 } }));
    expect([v1, v2, v3].some(pideAgua)).toBe(false);
  });

  it("la especie completa (un solo archivo) la lleva, cumple su esquema y se importa en otra instalación", () => {
    const e = guardarEspecie(CARNIVORA, null, db);
    const paquete = paqueteDeEspecie(e.clave, "Mi cuaderno", db)!;
    expect(paquete.especie.fases[0]).toMatchObject({ ph: AGUA.ph, ec: AGUA.ec, criticos: AGUA.criticos });
    const esquema = JSON.parse(readFileSync(path.resolve(__dirname, "../../especies/esquema.json"), "utf8"));
    const cumple = new Ajv({ allErrors: true }).compile(esquema);
    expect(cumple(JSON.parse(textoDePaquete(paquete))) ? [] : cumple.errors).toEqual([]);
    // Y el esquema no admite un pH imposible.
    const malo = structuredClone(paquete);
    malo.especie.fases[0].ph = { min: 5, max: 15 };
    expect(cumple(JSON.parse(textoDePaquete(malo)))).toBe(false);
    const otra = abrirBaseDeDatos(":memory:");
    try {
      importarEspecieCompleta(textoDePaquete(paquete), {}, otra);
      expect(listarEspeciesPropias(otra)[0].fases).toEqual(CARNIVORA.fases);
    } finally {
      otra.close();
    }
  });

  it("no se fía del agua del archivo: tipos, y la misma validación que a mano", () => {
    const archivo = archivoDeEspecies([{ ...CARNIVORA, clave: "x", propia: true, receta: null }], db);
    const con = (cambios: object) => JSON.stringify({ ...archivo, especies: [{ ...archivo.especies[0], fases: [{ ...archivo.especies[0].fases[0], ...cambios }] }] });
    expect(() => importarEspecies(con({ ph: { min: "5" } }), db)).toThrow(/«ph».*mínimo y un máximo/);
    expect(() => importarEspecies(con({ criticos: { ec: { max: "200" } } }), db)).toThrow(/«max» de el límite crítico de ec.*número/);
    expect(() => importarEspecies(con({ criticos: { ph: { min: 6 } } }), db)).toThrow(/queda dentro/);
    expect(() => importarEspecies(JSON.stringify({ ...archivo, version: 5 }), db)).toThrow(/otra versión/);
    expect(listarEspeciesPropias(db)).toEqual([]);
  });
});

describe("el aviso `agua_critica`", () => {
  let reloj: number;
  let estacion: Estacion;
  let sim: InstanceType<typeof EstacionSimulada>;
  let vivo: EstadoVivo;
  let mensajes: { titulo: string; tipo: string; gravedad: string; mensaje: string }[];

  type Sonda = { valor?: number | null; ok?: boolean; puntos?: number | null } | null;
  /** El estado de la caja con esas sondas: `null`, no la lleva; sin decir, pH 6 y 50 µS/cm, calibradas. */
  function estado({ ph = {}, ec = {}, ...resto }: { ph?: Sonda; ec?: Sonda; pausa?: boolean; fuera?: boolean } = {}): EstadoEstacion {
    const e = sim.estado() as EstadoEstacion;
    e.uptime_s = 86_400;
    e.fallos = [];
    e.control = { humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct, temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c, co2_ppm: 600 };
    const comun = (s: NonNullable<Sonda>) => ({ ok: s.ok ?? true, edad_s: 3, puntos_calibracion: s.puntos === undefined ? 2 : s.puntos, compensacion_c: null });
    const valor = (s: NonNullable<Sonda>, defecto: number) => ((s.ok ?? true) ? (s.valor ?? defecto) : null);
    if (ph) e.sensores.ph = { ...comun(ph), ph: valor(ph, 6) };
    else delete e.sensores.ph;
    if (ec) e.sensores.ec = { ...comun(ec), ec_us_cm: valor(ec, 50) };
    else delete e.sensores.ec;
    if (resto.pausa) e.pausa = { activa: true, restante_s: 600 } as EstadoEstacion["pausa"];
    if (resto.fuera) e.fuera_de_servicio = true;
    return e;
  }

  beforeEach(() => {
    sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, sondasAgua: true });
    estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
    reloj = INICIO;
    mensajes = [];
    vivo = { estacionId: estacion.id, estado: null, consignas: structuredClone(CONSIGNAS_DE_FABRICA), ultimaRespuesta: null, consignasLeidas: null, ultimoIntento: null, error: null, avisoGrave: null };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  const motorCon = (env: Record<string, string> = {}) =>
    new MotorAlertas({
      db,
      ahora: () => reloj,
      env: {
        SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS: "no",
        SETOPS_MANTENIMIENTO_CALIBRACION_DIAS: "no",
        SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no",
        SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho",
        SETOPS_ALERTA_AGRUPAR_S: "0",
        SETOPS_ALERTA_REPETIR_H: "no",
        ...env,
      },
      fetch: (async (_url: unknown, init?: RequestInit) => {
        mensajes.push(JSON.parse(String(init?.body)));
        return new Response("ok");
      }) as typeof fetch,
    });

  /** Vueltas cada 30 s durante `minutos`; `guardar` deja además cada lectura en la base. */
  async function durante(motor: InstanceType<typeof MotorAlertas>, minutos: number, cambios: Parameters<typeof estado>[0] = {}, guardar = false) {
    for (let t = 0; t < minutos * MIN; t += 30_000) {
      reloj += 30_000;
      Object.assign(vivo, { estado: estado(cambios), ultimaRespuesta: reloj, ultimoIntento: reloj, error: null });
      if (guardar) guardarLectura(estacion.id, vivo.estado!, vivo.consignas!, Math.floor(reloj / 1000), null, db);
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      await motor.despachar(reloj);
    }
  }

  const reglas = () => alertasActivas(estacion.id, db).map((a) => `${a.regla}:${a.clave.split(":")[0]}`).sort();
  const especie = (nombre: string, ...fases: FaseEspecie[]) => guardarEspecie({ nombre, cientifico: "", tipo: "planta", notas: { dificultad: null }, fases }, null, db);
  const cultivo = (nombre: string, deEspecie: string) => crearCultivo(estacion.id, { nombre, especie: deEspecie, tipo: "planta", inicio: Math.floor(INICIO / 1000) - 86_400 }, db);

  it("pasado el tiempo que aguanta la fase avisa con el cultivo, el valor y el límite, como aviso y no como grave; y se resuelve con margen", async () => {
    especie("Carnívora", fase("Crecimiento", AGUA));
    cultivo("Drosera 1", "Carnívora");
    const motor = motorCon();
    await durante(motor, 120, { ph: { valor: 8.2 } });
    expect(reglas()).toEqual([]);
    await durante(motor, 1, { ph: { valor: 8.2 } });
    const [a] = alertasActivas(estacion.id, db);
    expect(a).toMatchObject({ regla: "agua_critica", gravedad: "aviso", titulo: "agua: pH fuera del límite crítico de «Drosera 1»" });
    expect(a.clave).toMatch(/^ph:propia-\d+:0$/);
    expect(a.mensaje).toBe(
      "pH del agua: 8,2, por encima del límite crítico de «Drosera 1»: 7,5 en la fase «Crecimiento», que aguanta 2 h. Es el agua del depósito, no la de la maceta, y la caja no la corrige: cámbiala o ajústala a mano",
    );
    expect(mensajes).toMatchObject([{ tipo: "activada", gravedad: "aviso" }]);
    // Dentro, pero sin el margen de la magnitud (0,1): sigue. Con él, se resuelve.
    await durante(motor, 3, { ph: { valor: 7.45 } });
    expect(reglas()).toEqual(["agua_critica:ph"]);
    await durante(motor, 1, { ph: { valor: 7.2 } });
    expect(reglas()).toEqual([]);
    expect(mensajes.map((m) => m.tipo)).toEqual(["activada", "resuelta"]);
  });

  it("si la fase no dice cuánto aguanta, espera 60 min (SETOPS_ALERTA_AGUA_CRITICA_MIN); `no` la apaga, y se puede callar en una caja", async () => {
    expect(AGUA_CRITICA_POR_DEFECTO_MS).toBe(60 * MIN);
    expect(configuracionAlertas({ SETOPS_ALERTA_AGUA_CRITICA_MIN: "10" }).config.aguaCriticaMs).toBe(10 * MIN);
    expect(configuracionAlertas({ SETOPS_ALERTA_AGUA_CRITICA_MIN: "no" }).config.aguaCriticaMs).toBeNull();
    expect(configuracionAlertas({}).config.aguaCriticaMs).toBeUndefined();
    expect(esReglaCallable("agua_critica")).toBe(true);
    especie("Carnívora", fase("Crecimiento", AGUA));
    cultivo("Drosera 1", "Carnívora");
    const motor = motorCon();
    await durante(motor, 59, { ec: { valor: 480 } });
    expect(reglas()).toEqual([]);
    await durante(motor, 2, { ec: { valor: 480 } });
    expect(alertasActivas(estacion.id, db)[0]).toMatchObject({ regla: "agua_critica", titulo: "agua: conductividad fuera del límite crítico de «Drosera 1»" });
    expect(alertasActivas(estacion.id, db)[0].mensaje).toMatch(/^Conductividad del agua \(EC\): 480 µS\/cm, por encima del límite crítico de «Drosera 1»: 200 µS\/cm en la fase «Crecimiento»\./);
    callarRegla(estacion.id, "agua_critica", { ahora_s: Math.floor(reloj / 1000), db });
    await durante(motor, 1, { ec: { valor: 480 } });
    expect(reglas()).toEqual([]);
    const apagado = motorCon({ SETOPS_ALERTA_AGUA_CRITICA_MIN: "no" });
    await durante(apagado, 200, { ph: { valor: 9 } });
    expect(reglas()).toEqual([]);
  });

  it("con la sonda sin calibrar no avisa del límite: dice que hay que calibrarla; y al calibrarla empieza de cero", async () => {
    especie("Carnívora", fase("Crecimiento", AGUA));
    cultivo("Drosera 1", "Carnívora");
    const motor = motorCon();
    await durante(motor, 180, { ph: { valor: 9, puntos: 0 } });
    expect(reglas()).toEqual(["agua_sin_calibrar:ph"]);
    expect(alertasActivas(estacion.id, db)[0].mensaje).toMatch(/calíbrala/);
    await durante(motor, 119, { ph: { valor: 9 } });
    expect(reglas()).toEqual([]);
    await durante(motor, 2, { ph: { valor: 9 } });
    expect(reglas()).toEqual(["agua_critica:ph"]);
    // Si se queda sin calibrar con el aviso activo, se quita: esa medida ya no vale.
    await durante(motor, 1, { ph: { valor: 9, puntos: 0 } });
    expect(reglas()).toEqual([]);
  });

  it("con la sonda en fallo, o sin saber aún si está calibrada, no avisa; ese rato ni cuenta ni borra lo que llevaba", async () => {
    especie("Carnívora", fase("Crecimiento", AGUA));
    cultivo("Drosera 1", "Carnívora");
    const motor = motorCon({ SETOPS_ALERTA_SENSOR_MIN: "no" });
    await durante(motor, 300, { ph: { ok: false } });
    await durante(motor, 300, { ph: { valor: 9, puntos: null } });
    expect(reglas()).toEqual([]);
    // Una hora fuera, dos sin sonda y otra hora fuera: salta al completar las dos horas de medida.
    await durante(motor, 60, { ph: { valor: 9 } });
    await durante(motor, 120, { ph: { ok: false } });
    expect(reglas()).toEqual([]);
    await durante(motor, 59, { ph: { valor: 9 } });
    expect(reglas()).toEqual([]);
    await durante(motor, 2, { ph: { valor: 9 } });
    expect(reglas()).toEqual(["agua_critica:ph"]);
    // Ya activa, con la sonda caída sigue: no se sabe si ha vuelto.
    await durante(motor, 5, { ph: { ok: false } });
    expect(reglas()).toEqual(["agua_critica:ph"]);
  });

  it("sin esa sonda no avisa, y la otra sigue; en pausa se queda como estaba y fuera de servicio se resuelve", async () => {
    especie("Carnívora", fase("Crecimiento", AGUA));
    cultivo("Drosera 1", "Carnívora");
    const motor = motorCon();
    await durante(motor, 130, { ph: null, ec: { valor: 900 } });
    expect(reglas()).toEqual(["agua_critica:ec"]);
    await durante(motor, 10, { ph: null, ec: { valor: 900 }, pausa: true });
    expect(reglas()).toEqual(["agua_critica:ec"]);
    await durante(motor, 1, { ph: null, ec: { valor: 900 }, fuera: true });
    expect(reglas()).toEqual([]);
    await durante(motor, 200, { ph: null, ec: null });
    expect(reglas()).toEqual([]);
  });

  it("al reiniciar la web la espera se recupera de las lecturas guardadas", async () => {
    especie("Carnívora", fase("Crecimiento", AGUA));
    cultivo("Drosera 1", "Carnívora");
    await durante(motorCon(), 100, { ph: { valor: 3.2 } }, true);
    expect(reglas()).toEqual([]);
    const otro = motorCon();
    await durante(otro, 19, { ph: { valor: 3.2 } }, true);
    expect(reglas()).toEqual([]);
    await durante(otro, 2, { ph: { valor: 3.2 } }, true);
    expect(reglas()).toEqual(["agua_critica:ph"]);
    expect(alertasActivas(estacion.id, db)[0].mensaje).toMatch(/^pH del agua: 3,2, por debajo del límite crítico de «Drosera 1»: 4 /);
  });

  it("sin límites del agua, o sin cultivo de esa especie, todo avisa igual que antes; y los del agua no son de clima", async () => {
    especie("Carnívora", fase("Crecimiento", AGUA));
    especie("Helecho", fase("Crecimiento", { criticos: { temperatura: { min: 5, max: 40, aguante_min: 30 } } }));
    const motor = motorCon();
    await durante(motor, 200, { ph: { valor: 9 }, ec: { valor: 5000 } });
    expect(reglas()).toEqual([]);
    cultivo("Helecho 1", "Helecho");
    await durante(motor, 200, { ph: { valor: 9 }, ec: { valor: 5000 } });
    expect(reglas()).toEqual([]);
    const c = cultivo("Drosera 1", "Carnívora");
    const s = Math.floor(reloj / 1000);
    expect(criticosDeCaja(estacion.id, s, () => listarEspeciesPropias(db), db).map((l) => l.magnitud)).toEqual(["temperatura"]);
    expect(criticosDeAguaDeCaja(estacion.id, s, () => listarEspeciesPropias(db), db)).toMatchObject([
      { magnitud: "ph", fase: "Crecimiento", cultivos: [{ id: c.id, nombre: "Drosera 1" }] },
      { magnitud: "ec", fase: "Crecimiento", cultivos: [{ id: c.id, nombre: "Drosera 1" }] },
    ]);
  });

  describe("«Cómo va» del cultivo", () => {
    const pintar = (agua: ReturnType<typeof aguaDeLaFase>, anotar = true) =>
      renderToStaticMarkup(
        createElement(AguaDeLaFase, { agua, fase: "Crecimiento", zona: "Europe/Madrid", mantenimiento: "/estaciones/1/mantenimiento#mantenimiento", ...(anotar ? { anotar: (m: string) => `/cultivos/1?panel=anotar&anotar=medida&medida=${m}` } : {}) }),
      );

    it("la fase en curso del cultivo es la de su especie, y sin agua que pedir no se pinta nada", () => {
      especie("Carnívora", fase("Crecimiento", AGUA));
      especie("Helecho", fase("Crecimiento", { vpd: { min: 0.3, max: 0.8 } }));
      const catalogo = listarEspeciesPropias(db);
      const s = Math.floor(INICIO / 1000);
      expect(faseEnCursoDeCultivo(cultivo("Drosera 1", "Carnívora"), s, catalogo, db)).toMatchObject({ nombre: "Crecimiento", ph: AGUA.ph });
      expect(faseEnCursoDeCultivo({ id: 99, especie: "", tipo: "planta", inicio: s, receta: null }, s, catalogo, db)).toBeNull();
      const helecho = faseEnCursoDeCultivo(cultivo("Helecho 1", "Helecho"), s, catalogo, db)!;
      expect(aguaDeLaFase(helecho, estado(), [])).toEqual([]);
      expect(pintar([])).toBe("");
    });

    it("con la sonda calibrada dice lo que mide y dónde queda; sin calibrar, que hay que calibrarla, sin compararla", () => {
      const f = fase("Crecimiento", AGUA);
      const bien = aguaDeLaFase(f, estado({ ph: { valor: 5.8 }, ec: { valor: 260 } }), []);
      expect(bien.map((a) => [a.magnitud, a.sonda, a.valor, a.donde])).toEqual([["ph", "mide", 5.8, "ideal"], ["ec", "mide", 260, "critico"]]);
      const html = pintar(bien);
      expect(html).toMatch(/pH del agua.*ideal 5-6,5; la daña menos de 4 o más de 7,5 más de 2 h/);
      expect(html).toMatch(/La sonda de pH mide <strong>5,8<\/strong>: dentro del ideal\./);
      expect(html).toMatch(/La sonda de conductividad mide <strong>260 µS\/cm<\/strong>: fuera del límite crítico\./);
      expect(html).not.toContain("data-apuntar-agua");
      const mal = aguaDeLaFase(f, estado({ ph: { valor: 9.9, puntos: 0 }, ec: { ok: false } }), []);
      expect(mal.map((a) => [a.sonda, a.valor, a.donde])).toEqual([["sin_calibrar", null, null], ["fallo", null, null]]);
      expect(pintar(mal)).toMatch(/La sonda de pH está sin calibrar: lo que mide no vale y no se compara con estos límites\. <a href="\/estaciones\/1\/mantenimiento#mantenimiento"[^>]*>Calibrarla<\/a>/);
      expect(pintar(mal)).toContain("La sonda de conductividad no responde");
      expect(dondeQueda(f, "ph", 7)).toBe("fuera_del_ideal");
      expect(dondeQueda(fase("A", { criticos: { ph: { min: 4, max: null, aguante_min: null } } }), "ph", 7)).toBe("dentro");
    });

    it("sin sonda enseña lo que pide y ofrece apuntar la medida a mano en el diario, que ya sabe guardarla", () => {
      especie("Carnívora", fase("Crecimiento", AGUA));
      const c = cultivo("Drosera 1", "Carnívora");
      const f = fase("Crecimiento", AGUA);
      const sin = aguaDeLaFase(f, estado({ ph: null, ec: null }), ultimasMedidas(c.id, db));
      expect(sin.map((a) => [a.sonda, a.aMano])).toEqual([["sin_sonda", null], ["sin_sonda", null]]);
      expect(pintar(sin)).toMatch(/La caja no lleva sonda de pH: mídelo a mano\. <a data-apuntar-agua="ph" href="\/cultivos\/1\?panel=anotar&amp;anotar=medida&amp;medida=ph">Apuntar una medida a mano<\/a> \(va al diario como «pH del agua»\)/);
      // El enlace abre el formulario del diario con esa medida elegida, también sin JavaScript.
      expect(medidaAManoPedida("ec")).toEqual({ medida: "Conductividad del agua", unidad: "µS/cm" });
      expect(medidaAManoPedida("altura")).toBeNull();
      const campos = renderToStaticMarkup(createElement(CamposMedidaCultivo, { id: "x", ultimas: [], pedida: medidaAManoPedida("ec")! }));
      expect(campos).toMatch(/<option value="Conductividad del agua" selected="">/);
      expect(campos).toMatch(/name="unidad_medida"[^>]*value="µS\/cm"/);
      // Apuntada como cualquier otra medida del diario, la ficha la enseña con dónde queda.
      anotar(c.id, { tipo: "medida", texto: "", medida: "pH del agua", valor: 7.9, unidad_medida: "", ts: Math.floor(INICIO / 1000) - 3600 }, db);
      const con = aguaDeLaFase(f, estado({ ph: null, ec: null }), ultimasMedidas(c.id, db));
      expect(con[0].aMano).toMatchObject({ valor: 7.9, donde: "critico" });
      expect(pintar(con)).toMatch(/Última medida a mano: 7,9, el [^(]+\(fuera del límite crítico\)/);
      // Un cultivo cerrado no ofrece apuntar.
      expect(pintar(sin, false)).not.toContain("data-apuntar-agua");
    });
  });
});
