// Perfiles de cultivo: juegos de consignas (humedad, CO₂, temperatura y renovación) que
// rellenan el formulario de una estación. Los predefinidos están aquí; los propios se
// guardan en la tabla `perfiles` del SQLite. Un perfil no toca los tiempos máximos: son
// salvaguardas de cada caja, no del cultivo. Tampoco la ráfaga y el reposo de la niebla
// (`humedad.rafaga_s` y `humedad.reposo_s`): dependen de cómo reparte la niebla cada caja
// y de dónde está su sensor, y no todos los firmwares los tienen.

import type { DatabaseSync } from "node:sqlite";
import { CONSIGNAS_DE_FABRICA, RANGOS, combinarYValidar, sinRafagas } from "./api-estacion/consignas";
import type { DetalleError } from "./api-estacion/tipos";
import { GRUPOS_PERFIL, type ConsignasPerfil } from "./consignas-formulario";
import { db as dbCompartida } from "./db";

export interface Perfil {
  /** `predefinido:<clave>` o `propio:<id>`. */
  id: string;
  nombre: string;
  descripcion: string;
  propio: boolean;
  consignas: ConsignasPerfil;
}

/**
 * Valores de partida de la bibliografía de cultivo en sustrato (Stamets, *Growing Gourmet
 * and Medicinal Mushrooms*, y guías de productores). Son un punto de partida: cada cepa y
 * cada caja piden ajustes, y los propios sirven para guardar esos ajustes.
 */
export const PERFILES_PREDEFINIDOS: Perfil[] = [
  {
    id: "predefinido:incubacion",
    nombre: "Incubación (colonización)",
    descripcion:
      "Micelio colonizando el sustrato: calor suave, el CO₂ alto no molesta y se renueva poco. Sin calentador, la temperatura la marca la habitación.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 80, banda_pct: 5 },
      co2: { maximo_ppm: 5000 },
      temperatura: { objetivo_c: 24, banda_c: 1.5 },
      renovacion: { periodo_s: 3600, duracion_s: 30 },
    },
  },
  {
    id: "predefinido:girgola",
    nombre: "Fructificación de gírgola (Pleurotus)",
    descripcion:
      "Los valores de fábrica de la estación. Mucho aire fresco: con CO₂ alto salen pies largos y sombreros pequeños.",
    propio: false,
    consignas: {
      humedad: {
        objetivo_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct,
        banda_pct: CONSIGNAS_DE_FABRICA.humedad.banda_pct,
      },
      co2: structuredClone(CONSIGNAS_DE_FABRICA.co2),
      temperatura: structuredClone(CONSIGNAS_DE_FABRICA.temperatura),
      renovacion: structuredClone(CONSIGNAS_DE_FABRICA.renovacion),
    },
  },
  {
    id: "predefinido:shiitake",
    nombre: "Fructificación de shiitake (Lentinula)",
    descripcion: "Algo menos de humedad y más fresco que la gírgola; tolera más CO₂.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 87, banda_pct: 4 },
      co2: { maximo_ppm: 1000 },
      temperatura: { objetivo_c: 18, banda_c: 2 },
      renovacion: { periodo_s: 1200, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:melena",
    nombre: "Fructificación de melena de león (Hericium)",
    descripcion:
      "Muy húmedo y con poco CO₂: si el aire se carga, las espinas salen cortas o en forma de coral.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 92, banda_pct: 3 },
      co2: { maximo_ppm: 700 },
      temperatura: { objetivo_c: 19, banda_c: 1.5 },
      renovacion: { periodo_s: 600, duracion_s: 60 },
    },
  },
  // Los que siguen salen del catálogo de especies (src/lib/especies.ts), que explica de
  // dónde viene cada valor. Las cajas calientan pero no enfrían: la temperatura objetivo
  // solo se cumple si la habitación está por debajo.
  {
    id: "predefinido:girgola-verano",
    nombre: "Fructificación de gírgola de verano (P. pulmonarius)",
    descripcion: "Como la gírgola, pero más templado: fructifica bien entre 18 y 27 °C. Mucho aire fresco.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 900 },
      temperatura: { objetivo_c: 22, banda_c: 1.5 },
      renovacion: { periodo_s: 900, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:cardo",
    nombre: "Fructificación de seta de cardo (P. eryngii)",
    descripcion:
      "Fresco y algo menos húmedo que otras gírgolas; tolera más CO₂, que alarga el pie carnoso por el que se cultiva.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 88, banda_pct: 4 },
      co2: { maximo_ppm: 1500 },
      temperatura: { objetivo_c: 16, banda_c: 1.5 },
      renovacion: { periodo_s: 1200, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:girgola-rosa",
    nombre: "Fructificación de gírgola rosa (P. djamor)",
    descripcion: "Tropical: calor (de 20 a 30 °C), mucha humedad y aire fresco. El frío la daña.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 900 },
      temperatura: { objetivo_c: 25, banda_c: 2 },
      renovacion: { periodo_s: 900, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:girgola-amarilla",
    nombre: "Fructificación de gírgola amarilla (P. citrinopileatus)",
    descripcion: "Templada a cálida (de 21 a 29 °C), mucha humedad y aire fresco.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 900 },
      temperatura: { objetivo_c: 24, banda_c: 2 },
      renovacion: { periodo_s: 900, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:reishi",
    nombre: "Fructificación de reishi (Ganoderma)",
    descripcion:
      "Cálido y muy húmedo. Con CO₂ bajo forma el sombrero en abanico; con CO₂ alto, cuernos (antlers) sin sombrero.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 92, banda_pct: 3 },
      co2: { maximo_ppm: 1500 },
      temperatura: { objetivo_c: 25, banda_c: 2 },
      renovacion: { periodo_s: 1800, duracion_s: 60 },
    },
  },
  {
    id: "predefinido:chopo",
    nombre: "Fructificación de seta de chopo (Cyclocybe aegerita)",
    descripcion: "Fresco (de 13 a 18 °C) y húmedo; con CO₂ alto los pies se alargan.",
    propio: false,
    consignas: {
      humedad: { objetivo_pct: 90, banda_pct: 4 },
      co2: { maximo_ppm: 1000 },
      temperatura: { objetivo_c: 16, banda_c: 1.5 },
      renovacion: { periodo_s: 1200, duracion_s: 60 },
    },
  },
];

export const LONGITUD_MAXIMA_NOMBRE = 60;

/**
 * Valida un perfil con los rangos y las reglas entre campos de docs/api.md. La regla que
 * depende de la caja (duración de la renovación frente al máximo del ventilador) se
 * comprueba al aplicarlo a una estación, no aquí.
 */
export function validarPerfil(
  consignas: unknown,
): { ok: true; consignas: ConsignasPerfil } | { ok: false; detalles: DetalleError[] } {
  // Un perfil no guarda la ráfaga ni el reposo de la niebla: si vienen (el formulario de
  // una estación que los tiene), se dejan fuera sin más.
  if (typeof consignas === "object" && consignas !== null && "humedad" in consignas) {
    const humedad = (consignas as { humedad: unknown }).humedad;
    if (typeof humedad === "object" && humedad !== null && !Array.isArray(humedad)) {
      const resto: Record<string, unknown> = { ...humedad };
      delete resto.rafaga_s;
      delete resto.reposo_s;
      consignas = { ...consignas, humedad: resto };
    }
  }
  const base = sinRafagas(CONSIGNAS_DE_FABRICA);
  base.tiempos_maximos.ventilador_s = RANGOS.tiempos_maximos.ventilador_s.max;
  const detalles: DetalleError[] = [];
  if (typeof consignas === "object" && consignas !== null) {
    for (const grupo of Object.keys(consignas)) {
      if (!(GRUPOS_PERFIL as readonly string[]).includes(grupo)) {
        detalles.push({ campo: grupo, motivo: "un perfil no guarda este grupo" });
      }
    }
  }
  const r = combinarYValidar(base, consignas);
  if (!r.ok) detalles.push(...r.detalles);
  if (detalles.length > 0 || !r.ok) return { ok: false, detalles };
  const { humedad, co2, temperatura, renovacion } = r.consignas;
  return { ok: true, consignas: { humedad, co2, temperatura, renovacion } };
}

interface FilaPerfil {
  id: number;
  nombre: string;
  hr_objetivo_pct: number;
  hr_banda_pct: number;
  co2_maximo_ppm: number;
  t_objetivo_c: number;
  t_banda_c: number;
  renovacion_periodo_s: number;
  renovacion_duracion_s: number;
}

function deFila(f: FilaPerfil): Perfil {
  return {
    id: `propio:${f.id}`,
    nombre: f.nombre,
    descripcion: "Perfil propio",
    propio: true,
    consignas: {
      humedad: { objetivo_pct: f.hr_objetivo_pct, banda_pct: f.hr_banda_pct },
      co2: { maximo_ppm: f.co2_maximo_ppm },
      temperatura: { objetivo_c: f.t_objetivo_c, banda_c: f.t_banda_c },
      renovacion: { periodo_s: f.renovacion_periodo_s, duracion_s: f.renovacion_duracion_s },
    },
  };
}

export function listarPerfilesPropios(db: DatabaseSync = dbCompartida()): Perfil[] {
  const filas = db.prepare("SELECT * FROM perfiles ORDER BY nombre COLLATE NOCASE, id").all() as unknown as FilaPerfil[];
  return filas.map(deFila);
}

/** Predefinidos primero y luego los propios. */
export function listarPerfiles(db: DatabaseSync = dbCompartida()): Perfil[] {
  return [...PERFILES_PREDEFINIDOS, ...listarPerfilesPropios(db)];
}

export class PerfilInvalido extends Error {
  constructor(
    mensaje: string,
    public readonly detalles: DetalleError[] = [],
  ) {
    super(mensaje);
    this.name = "PerfilInvalido";
  }
}

/**
 * Guarda un perfil propio. Si ya hay uno con ese nombre (sin distinguir mayúsculas), lo
 * sustituye. No deja usar el nombre de un predefinido.
 */
export function guardarPerfil(
  nombreEntrada: string,
  consignas: unknown,
  db: DatabaseSync = dbCompartida(),
): { perfil: Perfil; nuevo: boolean } {
  const nombre = nombreEntrada.trim().replace(/\s+/g, " ");
  if (!nombre) throw new PerfilInvalido("Pon un nombre al perfil.");
  if (nombre.length > LONGITUD_MAXIMA_NOMBRE) {
    throw new PerfilInvalido(`El nombre del perfil no puede pasar de ${LONGITUD_MAXIMA_NOMBRE} caracteres.`);
  }
  if (PERFILES_PREDEFINIDOS.some((p) => p.nombre.toLowerCase() === nombre.toLowerCase())) {
    throw new PerfilInvalido(`«${nombre}» es un perfil predefinido; elige otro nombre.`);
  }
  const r = validarPerfil(consignas);
  if (!r.ok) throw new PerfilInvalido("El perfil tiene valores fuera de rango; no se ha guardado.", r.detalles);
  const c = r.consignas;
  const valores = [
    c.humedad.objetivo_pct,
    c.humedad.banda_pct,
    c.co2.maximo_ppm,
    c.temperatura.objetivo_c,
    c.temperatura.banda_c,
    c.renovacion.periodo_s,
    c.renovacion.duracion_s,
  ];
  const existente = db.prepare("SELECT id FROM perfiles WHERE nombre = ?").get(nombre) as { id: number } | undefined;
  if (existente) {
    db.prepare(
      `UPDATE perfiles
          SET nombre = ?, hr_objetivo_pct = ?, hr_banda_pct = ?, co2_maximo_ppm = ?, t_objetivo_c = ?,
              t_banda_c = ?, renovacion_periodo_s = ?, renovacion_duracion_s = ?,
              actualizado_en = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?`,
    ).run(nombre, ...valores, existente.id);
  } else {
    db.prepare(
      `INSERT INTO perfiles (nombre, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c,
                             renovacion_periodo_s, renovacion_duracion_s)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(nombre, ...valores);
  }
  const fila = db.prepare("SELECT * FROM perfiles WHERE nombre = ?").get(nombre) as unknown as FilaPerfil;
  return { perfil: deFila(fila), nuevo: !existente };
}

export function eliminarPerfil(id: number, db: DatabaseSync = dbCompartida()): boolean {
  return Number(db.prepare("DELETE FROM perfiles WHERE id = ?").run(id).changes) > 0;
}
