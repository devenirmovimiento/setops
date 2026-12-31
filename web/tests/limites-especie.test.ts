// Los límites de una especie por fase (src/lib/limites-especie.ts): rango ideal y límite crítico de
// temperatura, humedad, VPD y CO₂; que se guardan y se leen, la migración 71 (lo que había pasa a
// ser el ideal), el archivo JSON (también el de antes), el error en su campo cuando un crítico
// queda dentro del ideal, la ficha de /recetas y el aviso de un perfil que se sale del crítico.

import { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as { texto: string }[] }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async (a: { texto: string }) => void compartida.avisos.push(a) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/recetas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (ruta: string) => {
    throw new Error(`REDIRECT ${ruta}`);
  },
}));

const { ESPECIES, ESPECIES_DELICADAS } = await import("@/lib/especies");
const { EspecieInvalida, duplicarEspecie, guardarEspecie, listarEspeciesPropias } = await import("@/lib/especies-propias");
const { archivoDeEspecies, importarEspecies } = await import("@/lib/especies-archivo");
const { COLUMNAS_LIMITES, MAGNITUDES_CRITICAS, MAGNITUDES_LIMITE, avisosDePerfil, filasDeLimites, limitesAColumnas, limitesDeColumnas, textoAguante, textoCritico, tieneLimites } =
  await import("@/lib/limites-especie");
const { REGISTRO_MAGNITUDES } = await import("@/lib/magnitudes");
const { abrirBaseDeDatos } = await import("@/lib/db");
const { MIGRACIONES, aplicarMigraciones } = await import("@/lib/db/migraciones");
const { PERFILES_PREDEFINIDOS, crearPerfil, idPropioDe } = await import("@/lib/perfiles");
const { valoresDePerfil } = await import("@/app/perfiles/valores");
const { valoresDeEspecie } = await import("@/app/especies/valores");
const acciones = await import("@/app/especies/acciones");
const accionesPerfil = await import("@/app/perfiles/acciones");
const { default: Recetas } = await import("@/app/recetas/page");
const { default: Perfiles } = await import("@/app/perfiles/page");

let db: DatabaseSync;
beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.avisos = [];
});
afterEach(() => db.close());

type Fase = (typeof ESPECIES)[number]["fases"][number];
const fase = (nombre: string, mas: Partial<Fase> = {}): Fase => ({ nombre, dias: null, temperatura: null, humedad: null, perfil: null, ...mas });

/** Las cifras de docs/especies-delicadas.md para Phalaenopsis, como ejemplo de lo que tiene que caber. */
const INDUCCION = fase("Inducción", {
  dias: { min: 14, max: 35 },
  temperatura: { min: 20, max: 25 },
  temperatura_noche: { min: 17, max: 20 },
  humedad: { min: 50, max: 80 },
  vpd: { min: 0.5, max: 1.2 },
  co2: { min: 400, max: 800 },
  criticos: {
    temperatura: { min: 10, max: 32, aguante_min: 180 },
    humedad: { min: 40, max: null, aguante_min: null },
    vpd: { min: null, max: 1.5, aguante_min: 1440 },
    co2: { min: null, max: 1600, aguante_min: null },
  },
  fuente: "AOS, Phalaenopsis Culture Sheet",
});
const ORQUIDEA = { nombre: "Orquídea de casa", cientifico: "", tipo: "planta" as const, notas: { dificultad: "difícil" as const }, fases: [INDUCCION, fase("Floración")] };

const formulario = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

describe("guardar y leer", () => {
  it("las magnitudes son del registro y cada una tiene sus tres columnas de crítico", () => {
    for (const m of MAGNITUDES_LIMITE) expect(REGISTRO_MAGNITUDES[m].plausible).toBeTruthy();
    // Los ideales (noche, VPD, CO₂, luz diaria, horas de luz, pH y conductividad) y los críticos de clima y de agua.
    expect(COLUMNAS_LIMITES).toHaveLength(14 + 3 * MAGNITUDES_CRITICAS.length);
    expect(new Set(COLUMNAS_LIMITES).size).toBe(COLUMNAS_LIMITES.length);
  });

  it("una especie propia guarda el ideal y el crítico de las cuatro magnitudes por fase, y los lee igual", () => {
    const e = guardarEspecie(ORQUIDEA, null, db);
    expect(e.fases).toEqual(ORQUIDEA.fases);
    expect(listarEspeciesPropias(db)[0].fases).toEqual(ORQUIDEA.fases);
    // La fase sin límites no gana claves: se lee como siempre.
    expect(Object.keys(e.fases[1]).sort()).toEqual(["dias", "humedad", "nombre", "perfil", "temperatura"]);
    expect([tieneLimites(e.fases[0]), tieneLimites(e.fases[1])]).toEqual([true, false]);
    // Editarla y duplicarla los conserva.
    expect(guardarEspecie({ ...e, fases: [e.fases[0]] }, 1, db).fases).toEqual([INDUCCION]);
    expect(duplicarEspecie("propia-1", db).fases).toEqual([INDUCCION]);
  });

  it("de columnas a límites y vuelta, sin claves de lo que no hay", () => {
    expect(limitesDeColumnas(limitesAColumnas(INDUCCION), INDUCCION.fuente)).toEqual({
      temperatura_noche: INDUCCION.temperatura_noche,
      vpd: INDUCCION.vpd,
      co2: INDUCCION.co2,
      criticos: INDUCCION.criticos,
      fuente: INDUCCION.fuente,
    });
    expect(limitesDeColumnas(limitesAColumnas({}))).toEqual({});
    // Un ideal con un solo extremo vale por los dos.
    expect(limitesDeColumnas({ vpd_min: 0.8 })).toEqual({ vpd: { min: 0.8, max: 0.8 } });
  });

  it("de las de serie solo llevan límites las de clima delicado, y cada una cita su fuente", () => {
    const delicadas = new Set(ESPECIES_DELICADAS.map((e) => e.clave));
    expect(ESPECIES.filter((e) => !delicadas.has(e.clave)).flatMap((e) => e.fases).filter(tieneLimites)).toEqual([]);
    const conLimites = ESPECIES_DELICADAS.flatMap((e) => e.fases).filter(tieneLimites);
    expect(conLimites.length).toBeGreaterThan(0);
    for (const f of conLimites) expect(f.fuente, f.nombre).toBeTruthy();
  });
});

describe("validación", () => {
  const error = (cambios: Partial<Fase>): InstanceType<typeof EspecieInvalida> => {
    try {
      guardarEspecie({ ...ORQUIDEA, fases: [fase("Antes"), { ...INDUCCION, ...cambios }] }, null, db);
    } catch (e) {
      if (e instanceof EspecieInvalida) return e;
      throw e;
    }
    throw new Error("se ha guardado");
  };
  const critico = (m: (typeof MAGNITUDES_LIMITE)[number], c: object) => ({ criticos: { ...INDUCCION.criticos, [m]: { min: null, max: null, aguante_min: null, ...c } } });

  it("rechaza un crítico que queda dentro del ideal, y dice en qué campo", () => {
    const e = error(critico("temperatura", { min: 21 }));
    expect(e.message).toMatch(/límite crítico de temperatura de la fase «Inducción».*queda dentro del rango ideal de día \(20-25 °C\).*20 o menos/);
    expect(e.donde).toEqual({ fase: 1, campo: "t_crit_min" });
    // También cuenta el ideal de noche: 18 °C está dentro de 17-20.
    expect(error(critico("temperatura", { min: 18 })).message).toMatch(/ideal de noche \(17-20 °C\)/);
    expect(error(critico("temperatura", { max: 24 })).donde).toEqual({ fase: 1, campo: "t_crit_max" });
    expect(error(critico("humedad", { min: 60 })).donde).toEqual({ fase: 1, campo: "hr_crit_min" });
    expect(error(critico("vpd", { max: 1 })).donde).toEqual({ fase: 1, campo: "vpd_crit_max" });
    expect(error(critico("co2", { max: 700 })).donde).toEqual({ fase: 1, campo: "co2_crit_max" });
    expect(listarEspeciesPropias(db)).toEqual([]);
  });

  it("el crítico puede coincidir con el borde del ideal", () => {
    const e = guardarEspecie({ ...ORQUIDEA, fases: [{ ...INDUCCION, ...critico("temperatura", { min: 17, max: 25 }) }] }, null, db);
    expect(e.fases[0].criticos?.temperatura).toEqual({ min: 17, max: 25, aguante_min: null });
  });

  it("rechaza lo demás que no vale", () => {
    expect(error(critico("temperatura", { min: 12, max: 12 })).message).toMatch(/por debajo del máximo/);
    expect(error(critico("temperatura", { min: -30 })).message).toMatch(/de -20 a 60/);
    expect(error(critico("co2", { max: NaN })).donde).toEqual({ fase: 1, campo: "co2_crit_max" });
    expect(error(critico("humedad", { aguante_min: 60 })).message).toMatch(/pon el mínimo o el máximo/);
    expect(error(critico("humedad", { min: 40, aguante_min: 1.5 })).donde).toEqual({ fase: 1, campo: "hr_aguante_min" });
    expect(error(critico("humedad", { min: 40, aguante_min: 50_000 })).message).toMatch(/de 1 a 43200/);
    expect(error({ vpd: { min: 2, max: 1 } }).donde).toEqual({ fase: 1, campo: "vpd_max" });
    expect(error({ temperatura_noche: { min: 10, max: 60 } }).donde).toEqual({ fase: 1, campo: "t_noche_max" });
    expect(error({ fuente: "x".repeat(301) }).donde).toEqual({ fase: 1, campo: "fuente" });
  });
});

describe("migración 71", () => {
  it("las especies propias de antes siguen valiendo: su temperatura y su humedad son el ideal, y no tienen más límites", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 71));
    vieja.exec(`
      INSERT INTO especies (nombre, cientifico, tipo, dificultad, luz) VALUES ('Hierbabuena', 'Mentha spicata', 'planta', 'fácil', '14 h');
      INSERT INTO especie_fases (especie_id, orden, nombre, dias_min, dias_max, t_min, t_max, hr_min, hr_max, perfil)
        VALUES (1, 0, 'Germinación', 5, 10, 20.5, 25, 70, 80, 'predefinido:incubacion'), (1, 1, 'Cosecha', NULL, NULL, 18, 24, NULL, NULL, NULL);
    `);
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 71).map((m) => m.id));
    const [e] = listarEspeciesPropias(vieja);
    expect(e.fases).toEqual([
      fase("Germinación", { dias: { min: 5, max: 10 }, temperatura: { min: 20.5, max: 25 }, humedad: { min: 70, max: 80 }, perfil: "predefinido:incubacion" }),
      fase("Cosecha", { temperatura: { min: 18, max: 24 } }),
    ]);
    expect(filasDeLimites(e.fases[0])).toEqual([]);
    // Y ya se le pueden poner.
    const critico = { min: 5, max: 30, aguante_min: 120 };
    expect(guardarEspecie({ ...e, fases: [{ ...e.fases[0], criticos: { temperatura: critico } }] }, 1, vieja).fases[0].criticos).toEqual({ temperatura: critico });
    vieja.close();
  });
});

describe("archivo", () => {
  it("exporta e importa los límites, y un archivo sin ellos sigue siendo de la versión 1", () => {
    const e = guardarEspecie(ORQUIDEA, null, db);
    const archivo = archivoDeEspecies([e], db);
    expect(archivo.version).toBe(2);
    expect(archivo.especies[0].fases[0]).toMatchObject({ temperatura_noche: { min: 17, max: 20 }, criticos: INDUCCION.criticos, fuente: INDUCCION.fuente });
    expect(archivoDeEspecies([guardarEspecie({ nombre: "Sin límites", tipo: "seta", fases: [fase("A")] }, null, db)], db).version).toBe(1);
    const otra = abrirBaseDeDatos(":memory:");
    try {
      const { creadas } = importarEspecies(JSON.stringify(archivo), otra);
      expect(creadas[0].especie.fases).toEqual(ORQUIDEA.fases);
      // La misma otra vez se omite; con otro crítico, es otra.
      expect(importarEspecies(JSON.stringify(archivo), otra).omitidas).toEqual(["Orquídea de casa"]);
      archivo.especies[0].fases[0].criticos = { temperatura: { min: 8, max: 32, aguante_min: 180 } };
      expect(importarEspecies(JSON.stringify(archivo), otra).creadas[0].especie.nombre).toBe("Orquídea de casa (copia)");
    } finally {
      otra.close();
    }
  });

  it("acepta un archivo exportado antes de los límites, tal cual", () => {
    const antiguo = {
      formato: "setops-especies",
      version: 1,
      especies: [
        {
          nombre: "Hierbabuena",
          cientifico: "Mentha spicata",
          tipo: "planta",
          notas: { dificultad: "fácil", luz: "14-16 h al día." },
          fases: [
            { nombre: "Germinación", dias: { min: 5, max: 10 }, temperatura: { min: 20.5, max: 25 }, humedad: { min: 70, max: 80 }, perfil: "predefinido:incubacion", perfil_nombre: "Incubación" },
            { nombre: "Cosecha", dias: null, temperatura: { min: 18, max: 24 }, humedad: null, perfil: null, perfil_nombre: null },
          ],
        },
      ],
    };
    const { creadas } = importarEspecies(JSON.stringify(antiguo), db);
    expect(creadas[0].especie.fases).toEqual([
      fase("Germinación", { dias: { min: 5, max: 10 }, temperatura: { min: 20.5, max: 25 }, humedad: { min: 70, max: 80 }, perfil: "predefinido:incubacion" }),
      fase("Cosecha", { temperatura: { min: 18, max: 24 } }),
    ]);
  });

  it("no se fía de los límites del archivo: tipos, y la misma validación que a mano", () => {
    const archivo = archivoDeEspecies([{ ...ORQUIDEA, clave: "x", propia: true, receta: null }], db);
    const con = (cambios: object) => JSON.stringify({ ...archivo, especies: [{ ...archivo.especies[0], fases: [{ ...archivo.especies[0].fases[0], ...cambios }] }] });
    expect(() => importarEspecies(con({ criticos: { temperatura: { min: "10" } } }), db)).toThrow(/«min» de el límite crítico de temperatura.*número/);
    expect(() => importarEspecies(con({ criticos: [] }), db)).toThrow(/«criticos»/);
    expect(() => importarEspecies(con({ vpd: { min: 1 } }), db)).toThrow(/«vpd».*mínimo y un máximo/);
    expect(() => importarEspecies(con({ criticos: { temperatura: { min: 22 } } }), db)).toThrow(/queda dentro/);
    expect(() => importarEspecies(JSON.stringify({ ...archivo, version: 5 }), db)).toThrow(/otra versión/);
    expect(listarEspeciesPropias(db)).toEqual([]);
  });
});

describe("formulario de la especie", () => {
  const CAMPOS = {
    nombre: "Orquídea",
    tipo: "planta",
    fase_1_nombre: "Inducción",
    fase_1_t_min: "20",
    fase_1_t_max: "25",
    fase_1_t_noche_min: "17",
    fase_1_t_noche_max: "20",
    fase_1_vpd_min: "0,5",
    fase_1_vpd_max: "1,2",
    fase_1_t_crit_min: "-2",
    fase_1_t_crit_max: "32",
    fase_1_t_aguante_min: "180",
    fase_1_co2_crit_max: "1600",
    fase_1_fuente: "AOS",
  };

  it("guarda lo escrito en los campos plegados, también un crítico bajo cero", async () => {
    expect(await acciones.guardar(null, formulario(CAMPOS))).toMatchObject({ ok: true });
    const [f] = listarEspeciesPropias(db)[0].fases;
    expect(f).toEqual(
      fase("Inducción", {
        temperatura: { min: 20, max: 25 },
        temperatura_noche: { min: 17, max: 20 },
        vpd: { min: 0.5, max: 1.2 },
        criticos: { temperatura: { min: -2, max: 32, aguante_min: 180 }, co2: { min: null, max: 1600, aguante_min: null } },
        fuente: "AOS",
      }),
    );
    // Y vuelve al formulario tal cual.
    expect(valoresDeEspecie(listarEspeciesPropias(db)[0]).fases[0]).toMatchObject({ t_crit_min: "-2", t_aguante_min: "180", vpd_min: "0.5", co2_crit_min: "", fuente: "AOS" });
  });

  it("un crítico dentro del ideal no se guarda y el error va a su campo, en la fila en que se escribió", async () => {
    const r = await acciones.guardar(null, formulario({ ...CAMPOS, fase_1_t_crit_min: "21" }));
    expect(r).toMatchObject({ ok: false, campo: "fase_1_t_crit_min", valores: { fases: [{}, { t_crit_min: "21" }] } });
    expect(r.error).toMatch(/queda dentro del rango ideal/);
    expect((await acciones.guardar(null, formulario({ ...CAMPOS, fase_1_t_crit_max: "veinte" }))).campo).toBe("fase_1_t_crit_max");
    expect(listarEspeciesPropias(db)).toEqual([]);
  });
});

describe("la ficha de /recetas", () => {
  it("dice de forma legible el ideal, lo que la daña y lo que aguanta", async () => {
    expect(filasDeLimites(INDUCCION)).toEqual([
      { magnitud: "temperatura", nombre: "Temperatura", ideal: "20-25 °C de día, 17-20 °C de noche", critico: "menos de 10 °C o más de 32 °C", aguante: "3 h" },
      { magnitud: "humedad", nombre: "Humedad", ideal: "50-80 %", critico: "menos de 40 %", aguante: "" },
      { magnitud: "vpd", nombre: "VPD", ideal: "0,5-1,2 kPa", critico: "más de 1,5 kPa", aguante: "1 día" },
      { magnitud: "co2", nombre: "CO₂", ideal: "400-800 ppm", critico: "más de 1600 ppm", aguante: "" },
    ]);
    expect([45, 60, 90, 1440, 2160, 4320].map(textoAguante)).toEqual(["45 min", "1 h", "1 h 30 min", "1 día", "1 día 12 h", "3 días"]);
    expect(textoCritico("temperatura", { min: null, max: null })).toBe("");
    guardarEspecie(ORQUIDEA, null, db);
    const html = renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('data-limites-especie="propia-1"');
    expect(html).toContain("menos de 10 °C o más de 32 °C");
    expect(html).toContain("Fuente de inducción: AOS, Phalaenopsis Culture Sheet");
    // Las de serie, sin límites, no pintan la tabla.
    expect(html).not.toContain('data-limites-especie="girgola"');
  });
});

describe("el perfil frente al límite crítico de la especie", () => {
  const GIRGOLA = PERFILES_PREDEFINIDOS[1];
  const consignas = (t: number, bandaT: number, hr: number, bandaHr: number, co2 = 800) => ({
    ...GIRGOLA.consignas,
    temperatura: { objetivo_c: t, banda_c: bandaT },
    humedad: { objetivo_pct: hr, banda_pct: bandaHr },
    co2: { maximo_ppm: co2 },
  });
  const conPerfil = (id: string) => [{ nombre: "Orquídea", fases: [{ ...INDUCCION, perfil: id }] }];

  it("no dice nada si la consigna ± banda cabe, ni de las fases que sugieren otro perfil", () => {
    const p = { id: "propio:1", consignas: consignas(22, 1, 65, 5), noche: null };
    expect(avisosDePerfil(p, conPerfil("propio:1"))).toEqual([]);
    expect(avisosDePerfil({ ...p, consignas: consignas(40, 1, 10, 5) }, conPerfil("propio:2"))).toEqual([]);
  });

  it("avisa por cada magnitud que se sale: temperatura, humedad, el VPD que resulta y el máximo de CO₂", () => {
    const avisos = avisosDePerfil({ id: "propio:1", consignas: consignas(31, 2, 42, 5, 2000), noche: null }, conPerfil("propio:1"));
    expect(avisos.map((a) => a.magnitud)).toEqual(["temperatura", "humedad", "vpd", "co2"]);
    expect(avisos[0].texto).toBe("«Orquídea», fase «Inducción»: la temperatura puede subir a 33 °C (consigna 31 ± 2 °C) y su límite crítico máximo es 32 °C.");
    expect(avisos[1].texto).toMatch(/la humedad puede bajar a 37 % \(consigna 42 ± 5 %\) y su límite crítico mínimo es 40 %/);
    expect(avisos[2].texto).toMatch(/el VPD puede subir a 3,17 kPa .* máximo es 1,5 kPa/);
    expect(avisos[3].texto).toMatch(/el CO₂ puede subir a 2000 ppm \(es el máximo al que ventila\)/);
  });

  it("justo en el límite no avisa; un lazo que no regula, tampoco; la noche activa cuenta aparte", () => {
    const base = { id: "propio:1", noche: null };
    // 28-32 °C: llega a 32 sin pasarlo (el VPD de ese calor sí se sale, y es otro aviso).
    expect(avisosDePerfil({ ...base, consignas: consignas(30, 2, 65, 5) }, conPerfil("propio:1")).map((a) => a.magnitud)).toEqual(["vpd"]);
    const sinLazo = { ...consignas(40, 2, 65, 5), temperatura: { objetivo_c: 40, banda_c: 2, regular: false } };
    expect(avisosDePerfil({ ...base, consignas: sinLazo }, conPerfil("propio:1"))).toEqual([]);
    const noche = { activa: true, consignas: consignas(10, 1, 65, 5) };
    const avisos = avisosDePerfil({ ...base, consignas: consignas(22, 1, 65, 5), noche }, conPerfil("propio:1"));
    expect(avisos.map((a) => a.texto)).toEqual(["«Orquídea», fase «Inducción»: la temperatura de noche puede bajar a 9 °C (consigna 10 ± 1 °C) y su límite crítico mínimo es 10 °C."]);
    expect(avisosDePerfil({ ...base, consignas: consignas(22, 1, 65, 5), noche: { ...noche, activa: false } }, conPerfil("propio:1"))).toEqual([]);
  });

  it("el formulario del perfil lo dice al abrirlo y al guardar, sin impedirlo; la ficha de la especie, también", async () => {
    const p = crearPerfil({ nombre: "Orquídea, inducción", descripcion: "", consignas: consignas(22, 1, 65, 5), noche: null }, db);
    const id = idPropioDe(p.id)!;
    guardarEspecie({ ...ORQUIDEA, fases: [{ ...INDUCCION, perfil: p.id }] }, null, db);
    const editar = async () => renderToStaticMarkup(await Perfiles({ searchParams: Promise.resolve({ panel: "editar-perfil", perfil: String(id) }) }));
    expect(await editar()).not.toContain("data-aviso-limite-especie");

    const escrito = { ...valoresDePerfil(p, p.nombre), id: String(id), "temperatura.objetivo_c": "9,5" };
    await expect(accionesPerfil.guardarPerfilDePagina(null, formulario(escrito))).rejects.toThrow(/REDIRECT \/perfiles#/);
    // Se ha guardado, y lo dice.
    expect(compartida.avisos.at(-1)?.texto).toMatch(/guardado\..*Ojo: sale del límite crítico de «Orquídea de casa» \(Inducción\); el detalle, al editarlo\./);
    const html = await editar();
    expect(html).toContain("data-aviso-limite-especie");
    expect(html).toContain("su límite crítico mínimo es 10 °C");
    const recetas = renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve({}) }));
    expect(recetas).toContain("data-aviso-limite-perfil");
    expect(recetas).toContain("Este perfil se sale del límite crítico de la fase.");
  });
});
