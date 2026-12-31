// «Crear receta de este cultivo»: una receta propia con lo que de verdad pasó en un cultivo,
// para repetir el que salió bien sin copiar números a mano.
//
// Por cada fase del cultivo (los tramos entre cambios de fase del diario, `fasesCultivo` de
// src/lib/estadisticas.ts) se propone:
// - su duración real, en días enteros (la media, si pasó varias veces por ella);
// - las consignas que estuvieron en vigor más tiempo: las de humedad, temperatura y CO₂ que
//   guardó cada lectura (`lecturas.hr_objetivo_pct`…), la combinación que más minutos duró;
// - al lado, el clima medido (la media de esos mismos minutos).
// Si lo medido se apartó de la consigna (la media quedó fuera de la banda, o el CO₂ medio por
// encima de su máximo) la persona elige cuál de los dos guarda; de fábrica, la consigna.
//
// Lo que las lecturas no guardan (renovación, luz, riego, agua y la variante de noche) se
// copia del perfil que se aplicó en esa fase. Con variante de noche activa, la consigna y lo
// medido son los de las horas de día, y la noche se copia tal cual.
//
// Si el cultivo siguió una receta que sigue existiendo y todas sus fases son de ella, la
// receta nueva conserva su forma (fases a las que aún no ha llegado, ramas, vueltas y tareas);
// si no, es una lista con las fases que tuvo. Se guarda siempre como receta y perfiles
// propios nuevos: ni la receta ni los perfiles de origen se tocan (`crearRecetaDeCultivo`).
//
// No decide nada sobre por qué salió bien: solo copia lo que hubo.

import type { DatabaseSync } from "node:sqlite";
import { HOLGURA_MAXIMO_HUMEDAD_PCT, HOLGURA_MAXIMO_TEMPERATURA_C, RANGOS, regula } from "./api-estacion/consignas";
import { mensajeDeDetalle, type ConsignasPerfil } from "./consignas-formulario";
import { proponerClase, type ClaseFase } from "./clase-fase";
import { listarAnotaciones, type Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEspecie } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { climaCultivo, combinarEstadisticas, tramosCultivo, type EstadisticasIntervalo, type FaseCultivo } from "./estadisticas";
import { textoHorarioLuz } from "./horario-luz";
import {
  LONGITUD_MAXIMA_NOMBRE,
  PerfilInvalido,
  buscarPerfil,
  crearPerfil,
  enTransaccion,
  entradaDeTramos,
  listarPerfiles,
  textoHora,
  validarPerfil,
  type DatosPerfil,
  type Perfil,
} from "./perfiles";
import { LONGITUD_MAXIMA_DESCRIPCION } from "./perfiles-limites";
import { listarProgramaciones, type Programacion } from "./programaciones";
import {
  DIAS_FASE,
  LONGITUD_MAXIMA_RECETA,
  MAXIMO_FASES,
  RecetaInvalida,
  esLineal,
  guardarReceta,
  listarRecetas,
  recetaPorNombre,
  validarReceta,
  type DatosReceta,
  type PlantillaTarea,
  type Receta,
} from "./recetas";
import { desfase, zonaHoraria } from "./zona-horaria";

const DIA_S = 86_400;

export const VARIABLES_RECETA = ["humedad", "temperatura", "co2"] as const;
export type VariableReceta = (typeof VARIABLES_RECETA)[number];
export type Eleccion = "consigna" | "medido";

/** Una fase que dura menos que esto al principio, sin perfil ni receta, es el rato hasta el primer cambio de fase: no cuenta. */
export const ARRANQUE_SIN_FASE_S = 3600;
/** Margen para casar un cambio de fase del diario con su programación. */
const MARGEN_PROGRAMACION_S = 900;
/** Con menos lecturas que esto en una fase, se avisa de que son pocos datos. */
export const MINUTOS_POCOS_DATOS = 12 * 60;
/** Y con menos cobertura que esta. */
export const COBERTURA_POCOS_DATOS_PCT = 50;

/** Una variable de una fase: la consigna que más duró, lo medido y lo que se guardaría con cada elección. */
export interface VariableDeFase {
  variable: VariableReceta;
  /** El objetivo (humedad y temperatura) o el máximo (CO₂) en vigor más tiempo; sin consignas guardadas, el del perfil. */
  consigna: number;
  /** La banda de esa consigna; `null` en el CO₂. */
  banda: number | null;
  /** El máximo que ventila de esa consigna, si lo había; `null` en el CO₂ o sin él. */
  maxima: number | null;
  /** De dónde sale: de las lecturas de la fase o, si no guardaron consignas, del perfil de base. */
  origen: "lecturas" | "perfil";
  /** Porcentaje de los minutos con consigna guardada en que estuvo esa; `null` si sale del perfil. */
  vigente_pct: number | null;
  /** La media medida en esos minutos; `null` sin datos. */
  medido: number | null;
  /** Minutos con dato de esta variable. */
  minutos: number;
  /** El lazo regula en el perfil de base (si no, la consigna estaba puesta pero no se seguía). */
  regula: boolean;
  /** Lo medido quedó fuera de la banda (o el CO₂ medio por encima del máximo). */
  seAparta: boolean;
  /** El valor que se guardaría al elegir lo medido: redondeado al paso del campo y dentro de su rango. */
  valorMedido: number | null;
}

export interface FasePropuesta {
  /** Posición en la receta que se propone, desde 0. */
  indice: number;
  nombre: string;
  clase: ClaseFase;
  /** Veces que el cultivo pasó por ella; 0 si aún no ha llegado (fase copiada de la receta de origen). */
  visitas: number;
  /** El cultivo sigue en ella: su duración aún no es la definitiva. */
  enCurso: boolean;
  /** Segundos que pasó en ella, sumando las visitas. */
  segundos: number;
  /** Duración real en días enteros (la media de las visitas terminadas); `null` si no ha terminado ninguna. */
  dias_reales: number | null;
  /** La duración real pasa de lo que admite una fase de receta y se ha recortado. */
  dias_recortados: boolean;
  /** Los días que se proponen. */
  dias: number | null;
  /** El perfil que se aplicó en la fase (o el de la receta de origen); `null` si no se sabe. */
  perfilBase: Perfil | null;
  /** Vacío en una fase a la que no ha llegado. */
  variables: VariableDeFase[];
  /** El perfil de base tiene noche activa: consignas y medidas son las de las horas de día. */
  soloDia: boolean;
  /** El clima de la fase, de `climaCultivo`; `null` si no ha llegado. */
  estadisticas: EstadisticasIntervalo | null;
  /** Por qué hay que fiarse poco de esta fase, dicho para la persona; `null` si hay datos de sobra. */
  pocosDatos: string | null;
  tareas: PlantillaTarea[];
}

export interface PropuestaReceta {
  cultivo: Cultivo;
  /** La receta que siguió el cultivo, si sigue existiendo. */
  origen: Receta | null;
  /** La receta nueva conserva las fases, ramas y tareas de la de origen. */
  conservaForma: boolean;
  fases: FasePropuesta[];
  /** Nombre libre que se propone para la receta. */
  nombre: string;
  /** Por qué no se puede crear, dicho para la persona; `null` si se puede. */
  impedimento: string | null;
}

/** Lo que elige la persona antes de guardar. Lo que falte, lo propuesto. */
export interface EleccionesReceta {
  nombre?: string;
  /** Días de cada fase por su posición; `null`, sin duración. */
  dias?: Record<number, number | null>;
  /** `«<fase>.<variable>»` → qué se guarda; sin decir, la consigna. */
  variables?: Record<string, Eleccion>;
}

export const claveEleccion = (fase: number, variable: VariableReceta) => `${fase}.${variable}`;

/** Lee las elecciones de los parámetros de la página o del formulario: `nombre`, `dias_<i>` y `v_<i>_<variable>`. */
export function leerElecciones(leer: (clave: string) => string | null | undefined, fases = MAXIMO_FASES): EleccionesReceta {
  const elecciones: EleccionesReceta = { dias: {}, variables: {} };
  const nombre = leer("nombre");
  if (typeof nombre === "string" && nombre.trim() !== "") elecciones.nombre = nombre;
  for (let i = 0; i < fases; i++) {
    const dias = leer(`dias_${i}`);
    if (typeof dias === "string") elecciones.dias![i] = dias.trim() === "" ? null : Number(dias.trim().replace(",", "."));
    for (const v of VARIABLES_RECETA) {
      const e = leer(`v_${i}_${v}`);
      if (e === "medido" || e === "consigna") elecciones.variables![claveEleccion(i, v)] = e;
    }
  }
  return elecciones;
}

/** Las elecciones como parámetros, para llevarlas de un paso al siguiente. */
export function parametrosDeElecciones(e: EleccionesReceta): Record<string, string> {
  const p: Record<string, string> = {};
  if (e.nombre) p.nombre = e.nombre;
  for (const [i, d] of Object.entries(e.dias ?? {})) p[`dias_${i}`] = d === null ? "" : String(d);
  for (const [clave, v] of Object.entries(e.variables ?? {})) p[`v_${clave.replace(".", "_")}`] = v;
  return p;
}

const redondear = (v: number, paso: number) => Math.round(Math.round(v / paso) * paso * 1000) / 1000;
const acotar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** El valor que se guarda al elegir lo medido: al paso del campo, dentro de su rango y de lo que deja su banda. */
export function valorDeMedida(variable: VariableReceta, medido: number, banda: number | null): number {
  if (variable === "co2") {
    // Un máximo, no un objetivo: el múltiplo de 50 ppm por encima de la media.
    const r = RANGOS.co2.maximo_ppm;
    return acotar(Math.ceil(medido / 50) * 50, r.min, r.max);
  }
  if (variable === "humedad") {
    const r = RANGOS.humedad.objetivo_pct;
    const b = banda ?? 0;
    // objetivo + banda ≤ 99 y objetivo − banda ≥ 20 (docs/api.md).
    return redondear(acotar(acotar(medido, r.min, r.max), 20 + b, 99 - b), r.paso);
  }
  const r = RANGOS.temperatura.objetivo_c;
  return redondear(acotar(acotar(medido, r.min, r.max), r.min, 32 - (banda ?? 0)), r.paso);
}

interface Visita {
  fase: FaseCultivo;
  estadisticas: EstadisticasIntervalo;
  programacion: Programacion | null;
  /** Es el tramo en el que está un cultivo en curso. */
  abierta: boolean;
}

/** «Fructificación, 2.ª vuelta» → «fructificación». */
function nombreBase(nombre: string): string {
  return nombre
    .replace(/, \d+\.ª vuelta$/u, "")
    .trim()
    .toLocaleLowerCase("es");
}

/** Minutos de día de un perfil con noche activa, como condición SQL sobre `ts`; vacía si no la tiene. */
function condicionDeDia(perfil: Perfil | null, medio_s: number, zona: string): { sql: string; soloDia: boolean } {
  const noche = perfil?.noche;
  if (!noche?.activa) return { sql: "", soloDia: false };
  // Un solo desfase para toda la fase: un cambio de hora dentro de ella mueve el corte una hora
  // durante unos días, que para una media de semanas no se nota.
  const local = `(((ts + ${Math.round(desfase(medio_s, zona))}) % ${DIA_S} + ${DIA_S}) % ${DIA_S}) / 60`;
  const { dia_desde_min: d, noche_desde_min: n } = noche;
  const sql = d < n ? ` AND ${local} >= ${d} AND ${local} < ${n}` : ` AND (${local} >= ${d} OR ${local} < ${n})`;
  return { sql, soloDia: true };
}

interface Recuento {
  /** Combinación de consignas (JSON) → minutos. */
  modos: Record<VariableReceta, Map<string, number>>;
  suma: Record<VariableReceta, number>;
  n: Record<VariableReceta, number>;
}

const GRUPO: Record<VariableReceta, { columnas: string; medida: string }> = {
  humedad: { columnas: "hr_objetivo_pct, hr_banda_pct, hr_maxima_pct", medida: "humedad_pct" },
  temperatura: { columnas: "t_objetivo_c, t_banda_c, t_maxima_c", medida: "temperatura_c" },
  co2: { columnas: "co2_maximo_ppm, NULL, NULL", medida: "co2_ppm" },
};

/** Suma a `r` las consignas y las medidas de un trozo de una caja. */
function contar(r: Recuento, estacionId: number, desde: number, hasta: number, dia: string, db: DatabaseSync): void {
  for (const v of VARIABLES_RECETA) {
    const [a, b, c] = GRUPO[v].columnas.split(", ");
    const filas = db
      .prepare(
        `SELECT ${a} AS a, ${b} AS b, ${c} AS c, COUNT(*) AS n FROM lecturas
          WHERE estacion_id = ? AND ts >= ? AND ts < ? AND ${a} IS NOT NULL${v === "co2" ? "" : ` AND ${b} IS NOT NULL`}${dia}
          GROUP BY 1, 2, 3`,
      )
      .all(estacionId, desde, hasta) as { a: number; b: number | null; c: number | null; n: number }[];
    for (const f of filas) {
      const clave = JSON.stringify([Number(f.a), f.b === null ? null : Number(f.b), f.c === null ? null : Number(f.c)]);
      r.modos[v].set(clave, (r.modos[v].get(clave) ?? 0) + Number(f.n));
    }
    const m = db
      .prepare(
        `SELECT SUM(${GRUPO[v].medida}) AS suma, COUNT(${GRUPO[v].medida}) AS n FROM lecturas
          WHERE estacion_id = ? AND ts >= ? AND ts < ?${dia}`,
      )
      .get(estacionId, desde, hasta) as { suma: number | null; n: number };
    r.suma[v] += Number(m.suma ?? 0);
    r.n[v] += Number(m.n ?? 0);
  }
}

/** La consigna del perfil de base (o la de fábrica) de una variable. */
function delPerfil(c: ConsignasPerfil, v: VariableReceta): { consigna: number; banda: number | null; maxima: number | null } {
  if (v === "humedad") return { consigna: c.humedad.objetivo_pct, banda: c.humedad.banda_pct, maxima: c.humedad.maxima_pct ?? null };
  if (v === "temperatura") return { consigna: c.temperatura.objetivo_c, banda: c.temperatura.banda_c, maxima: c.temperatura.maxima_c ?? null };
  return { consigna: c.co2.maximo_ppm, banda: null, maxima: null };
}

/** Las consignas de un perfil sin nada dicho: las de fábrica. */
function consignasDeFabrica(): ConsignasPerfil {
  const r = validarPerfil({});
  if (!r.ok) throw new Error("Las consignas de fábrica no pasan la validación de un perfil");
  return r.consignas;
}

function variablesDe(visitas: Visita[], cultivo: Cultivo, base: Perfil | null, zona: string, db: DatabaseSync): { variables: VariableDeFase[]; soloDia: boolean } {
  const recuento: Recuento = {
    modos: { humedad: new Map(), temperatura: new Map(), co2: new Map() },
    suma: { humedad: 0, temperatura: 0, co2: 0 },
    n: { humedad: 0, temperatura: 0, co2: 0 },
  };
  const medio = (visitas[0].fase.desde_s + visitas[visitas.length - 1].fase.hasta_s) / 2;
  const dia = condicionDeDia(base, medio, zona);
  for (const v of visitas) {
    for (const t of tramosCultivo(cultivo, Math.floor(v.fase.desde_s), Math.floor(v.fase.hasta_s), db)) {
      contar(recuento, t.estacion_id, t.desde_s, t.hasta_s, dia.sql, db);
    }
  }
  const consignasBase = base?.consignas ?? consignasDeFabrica();
  const estadisticas = combinarEstadisticas(visitas.map((v) => v.estadisticas));
  const variables = VARIABLES_RECETA.map((v): VariableDeFase => {
    const modos = [...recuento.modos[v]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const total = modos.reduce((s, [, n]) => s + n, 0);
    const deLecturas = modos.length > 0;
    const [consigna, banda, maxima] = deLecturas ? (JSON.parse(modos[0][0]) as [number, number | null, number | null]) : [0, null, null];
    const vigente = deLecturas ? { consigna, banda, maxima } : delPerfil(consignasBase, v);
    // Sin filas por minuto (la retención ya las resumió), la media de los resúmenes por hora.
    const minutos = recuento.n[v] > 0 ? recuento.n[v] : dia.soloDia ? 0 : estadisticas[v].minutos;
    const medido = recuento.n[v] > 0 ? recuento.suma[v] / recuento.n[v] : dia.soloDia ? null : estadisticas[v].media;
    const seAparta =
      medido !== null && (v === "co2" ? medido > vigente.consigna : Math.abs(medido - vigente.consigna) > (vigente.banda ?? 0));
    return {
      variable: v,
      ...vigente,
      origen: deLecturas ? "lecturas" : "perfil",
      vigente_pct: deLecturas ? (modos[0][1] / total) * 100 : null,
      medido,
      minutos,
      regula: regula(consignasBase, v),
      seAparta,
      valorMedido: medido === null ? null : valorDeMedida(v, medido, vigente.banda),
    };
  });
  return { variables, soloDia: dia.soloDia };
}

function pocosDatosDe(e: EstadisticasIntervalo, variables: VariableDeFase[]): string | null {
  const horas = Math.round(e.minutos_con_dato / 60);
  if (e.minutos_con_dato === 0) return "No hay lecturas guardadas de esta fase: se propone lo que dice su perfil, sin nada medido con que contrastarlo.";
  const motivos: string[] = [];
  if (e.minutos_con_dato < MINUTOS_POCOS_DATOS) motivos.push(`solo hay ${horas < 1 ? "menos de una hora" : `${horas} h`} de lecturas`);
  else if (e.cobertura_pct !== null && e.cobertura_pct < COBERTURA_POCOS_DATOS_PCT) {
    motivos.push(`solo hay lecturas del ${Math.round(e.cobertura_pct)} % del tiempo`);
  }
  if (variables.some((v) => v.origen === "perfil")) {
    motivos.push(
      e.recortado
        ? "sus lecturas por minuto ya se han resumido y no guardan qué consignas había: se proponen las de su perfil"
        : "sus lecturas no guardan qué consignas había: se proponen las de su perfil",
    );
  }
  return motivos.length > 0 ? `Pocos datos: ${motivos.join(", y ")}.` : null;
}

/** Días enteros de una duración, dentro de lo que admite una fase de receta. */
function diasDe(segundos: number): { dias: number; recortado: boolean } {
  const dias = Math.max(DIAS_FASE.min, Math.round(segundos / DIA_S));
  return { dias: Math.min(dias, DIAS_FASE.max), recortado: dias > DIAS_FASE.max };
}

/** Un nombre que no esté en `ocupados` (sin distinguir mayúsculas): el pedido, o con « 2», « 3»… detrás. */
export function nombreLibre(nombre: string, ocupados: readonly string[], largo: number): string {
  const cogidos = new Set(ocupados.map((x) => x.toLocaleLowerCase("es")));
  for (let n = 1; ; n++) {
    const sufijo = n === 1 ? "" : ` ${n}`;
    const candidato = `${nombre.slice(0, largo - sufijo.length).trimEnd()}${sufijo}`;
    if (!cogidos.has(candidato.toLocaleLowerCase("es"))) return candidato;
  }
}

/**
 * Lo que se propone como receta de un cultivo, cerrado o en curso. No guarda nada.
 */
export function propuestaDeCultivo(
  cultivo: Cultivo,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
): PropuestaReceta {
  const anotaciones = listarAnotaciones(cultivo.id, db);
  const clima = climaCultivo(cultivo, anotaciones, ahora_s, db);
  const origen = recetaPorNombre(cultivo.receta, db);
  const programaciones = listarProgramaciones(cultivo.id, db).filter((p) => p.estado === "aplicada" && p.borrada_en === null);
  const nombre = nombreLibre(
    `Como «${cultivo.nombre}»`.slice(0, LONGITUD_MAXIMA_RECETA.nombre),
    listarRecetas(db).map((r) => r.nombre),
    LONGITUD_MAXIMA_RECETA.nombre,
  );
  const vacia = (impedimento: string): PropuestaReceta => ({ cultivo, origen, conservaForma: false, fases: [], nombre, impedimento });
  if (clima.fases.length === 0) return vacia("El cultivo todavía no ha empezado: no hay nada que copiar.");

  // Cada programación aplicada, con el cambio de fase del diario que le cae más cerca: el
  // planificador anota la fase al aplicarla (`actualizada_en`), y `cuando` vale para las sembradas
  // o importadas. A igualdad, la fase que empieza más tarde: la anterior es el rato de espera.
  const deFase = new Map<number, { p: Programacion; d: number }>();
  for (const p of programaciones) {
    let mejor = -1;
    let distancia = MARGEN_PROGRAMACION_S;
    clima.fases.forEach(({ fase }, i) => {
      const d = Math.min(Math.abs(p.actualizada_en - fase.desde_s), Math.abs(p.cuando - fase.desde_s) + 0.5);
      if (d <= distancia) [mejor, distancia] = [i, d];
    });
    if (mejor >= 0 && distancia < (deFase.get(mejor)?.d ?? Infinity)) deFase.set(mejor, { p, d: distancia });
  }
  let visitas: Visita[] = clima.fases.map(({ fase, estadisticas }, i) => ({
    fase,
    estadisticas,
    programacion: deFase.get(i)?.p ?? null,
    abierta: cultivo.fin === null && i === clima.fases.length - 1,
  }));
  // El rato entre empezar el cultivo y su primer cambio de fase no es una fase.
  const primera = visitas[0];
  if (visitas.length > 1 && !primera.programacion && primera.fase.hasta_s - primera.fase.desde_s < ARRANQUE_SIN_FASE_S) {
    visitas = visitas.slice(1);
  }

  // A qué fase de la receta de origen corresponde cada tramo: por su programación o por su nombre.
  const nodoDe = (v: Visita): number | null => {
    if (!origen) return null;
    const p = v.programacion;
    if (p && p.receta === origen.nombre && p.nodo !== null && p.nodo < origen.fases.length) return p.nodo;
    const buscado = nombreBase(p?.fase ?? v.fase.nombre);
    const i = origen.fases.findIndex((f) => nombreBase(f.nombre) === buscado);
    return i >= 0 ? i : null;
  };
  const nodos = visitas.map(nodoDe);
  const conservaForma = origen !== null && nodos.every((n) => n !== null);

  // Las fases de la receta nueva y los tramos del cultivo que caen en cada una.
  const grupos: { nombre: string; origen: number | null; visitas: Visita[] }[] = [];
  if (conservaForma) {
    origen.fases.forEach((f, i) => grupos.push({ nombre: f.nombre, origen: i, visitas: visitas.filter((_, k) => nodos[k] === i) }));
  } else {
    for (const v of visitas) {
      const clave = nombreBase(v.fase.nombre);
      const grupo = grupos.find((g) => nombreBase(g.nombre) === clave);
      if (grupo) grupo.visitas.push(v);
      else grupos.push({ nombre: v.fase.nombre.replace(/, \d+\.ª vuelta$/u, "").slice(0, LONGITUD_MAXIMA_RECETA.fase), origen: null, visitas: [v] });
    }
  }
  if (grupos.length > MAXIMO_FASES) {
    return vacia(`El cultivo pasó por ${grupos.length} fases distintas y una receta tiene ${MAXIMO_FASES} como mucho.`);
  }

  const fases = grupos.map((g, indice): FasePropuesta => {
    const deOrigen = g.origen === null ? (origen?.fases.find((f) => nombreBase(f.nombre) === nombreBase(g.nombre)) ?? null) : origen!.fases[g.origen];
    const clase = deOrigen?.clase ?? proponerClase(cultivo.tipo, indice, grupos.length);
    const tareas = deOrigen?.tareas ?? [];
    if (g.visitas.length === 0) {
      return {
        indice,
        nombre: g.nombre,
        clase,
        visitas: 0,
        enCurso: false,
        segundos: 0,
        dias_reales: null,
        dias_recortados: false,
        dias: deOrigen?.dias ?? null,
        perfilBase: deOrigen ? buscarPerfil(deOrigen.perfil, db) : null,
        variables: [],
        soloDia: false,
        estadisticas: null,
        pocosDatos: null,
        tareas,
      };
    }
    // El perfil de la última vez que entró en la fase; si no se programó, el de la receta de origen.
    const programada = [...g.visitas].reverse().find((v) => v.programacion)?.programacion ?? null;
    const perfilBase = (programada ? buscarPerfil(programada.perfil, db) : null) ?? (deOrigen ? buscarPerfil(deOrigen.perfil, db) : null);
    const terminadas = g.visitas.filter((v) => !v.abierta);
    const enCurso = terminadas.length < g.visitas.length;
    const media = terminadas.length > 0 ? terminadas.reduce((s, v) => s + (v.fase.hasta_s - v.fase.desde_s), 0) / terminadas.length : null;
    const reales = media === null ? null : diasDe(media);
    const estadisticas = combinarEstadisticas(g.visitas.map((v) => v.estadisticas));
    const { variables, soloDia } = variablesDe(g.visitas, cultivo, perfilBase, zona, db);
    return {
      indice,
      nombre: g.nombre,
      clase,
      visitas: g.visitas.length,
      enCurso,
      segundos: g.visitas.reduce((s, v) => s + (v.fase.hasta_s - v.fase.desde_s), 0),
      dias_reales: reales?.dias ?? null,
      dias_recortados: reales?.recortado ?? false,
      // Sin ninguna visita terminada no hay duración real: la de la receta de origen, o ninguna.
      dias: reales?.dias ?? deOrigen?.dias ?? null,
      perfilBase,
      variables,
      soloDia,
      estadisticas,
      pocosDatos: pocosDatosDe(estadisticas, variables),
      tareas,
    };
  });
  return { cultivo, origen, conservaForma, fases, nombre, impedimento: null };
}

/** Si a ese cultivo se le ofrece «Crear receta de este cultivo»: cerrado, o en curso con más de una fase. */
export function ofreceCrearReceta(cultivo: Pick<Cultivo, "fin">, fases: number): boolean {
  return cultivo.fin !== null ? fases >= 1 : fases >= 2;
}

export function rutaRecetaDeCultivo(id: number): string {
  return `/cultivos/${id}/receta`;
}

/** Las consignas que se guardarían en el perfil de una fase con esas elecciones. */
export function consignasDeFase(fase: FasePropuesta, elecciones: EleccionesReceta): ConsignasPerfil {
  const base = structuredClone(fase.perfilBase?.consignas ?? consignasDeFabrica());
  const elegido = (v: VariableReceta) => {
    const x = fase.variables.find((y) => y.variable === v)!;
    const medido = elecciones.variables?.[claveEleccion(fase.indice, v)] === "medido" && x.seAparta && x.valorMedido !== null;
    return { ...x, valor: medido ? x.valorMedido! : x.consigna };
  };
  // El máximo que ventila guarda su holgura sobre objetivo + banda: si el objetivo sube, sube con él; si no cabe, se quita.
  const maximo = (maxima: number | null, minimo: number, tope: number, paso: number): number | undefined =>
    maxima === null ? undefined : maxima >= minimo ? maxima : minimo <= tope ? redondear(Math.ceil(minimo / paso - 1e-9) * paso, paso) : undefined;

  const h = elegido("humedad");
  const hMaxima = maximo(h.maxima, h.valor + (h.banda ?? 0) + HOLGURA_MAXIMO_HUMEDAD_PCT, RANGOS.humedad.maxima_pct.max, RANGOS.humedad.maxima_pct.paso);
  base.humedad = { ...base.humedad, objetivo_pct: h.valor, banda_pct: h.banda ?? base.humedad.banda_pct };
  delete base.humedad.maxima_pct;
  if (hMaxima !== undefined) base.humedad.maxima_pct = hMaxima;

  const t = elegido("temperatura");
  const tMaxima = maximo(t.maxima, t.valor + (t.banda ?? 0) + HOLGURA_MAXIMO_TEMPERATURA_C, RANGOS.temperatura.maxima_c.max, RANGOS.temperatura.maxima_c.paso);
  base.temperatura = { ...base.temperatura, objetivo_c: t.valor, banda_c: t.banda ?? base.temperatura.banda_c };
  delete base.temperatura.maxima_c;
  if (tMaxima !== undefined) base.temperatura.maxima_c = tMaxima;

  base.co2 = { ...base.co2, maximo_ppm: Math.round(elegido("co2").valor) };
  return base;
}

export interface FasePlaneada {
  fase: FasePropuesta;
  dias: number | null;
  /** El perfil propio que se creará; `null` en una fase a la que el cultivo no ha llegado, que sigue con el de la receta de origen. */
  perfil: DatosPerfil | null;
  /** Las consignas de ese perfil ya validadas; `null` si no se crea o no valen. */
  consignas: ConsignasPerfil | null;
  /** Qué se ha elegido en cada variable. */
  elegido: Record<VariableReceta, Eleccion>;
  /** Las tareas plantilla que se copian de la receta de origen: las que caben en la duración nueva. */
  tareas: PlantillaTarea[];
}

export interface PlanReceta {
  nombre: string;
  fases: FasePlaneada[];
  /** La receta tal como se guardaría, con el perfil de base de cada fase en el sitio del que se creará. */
  datos: DatosReceta | null;
  /** Lo que impide guardarla, dicho para la persona. Vacío si se puede. */
  errores: string[];
}

/** Lo que el perfil nuevo copia del de base además de las consignas. */
function extrasDeBase(base: Perfil | null): Pick<DatosPerfil, "noche" | "luz" | "luz_brillo_pct" | "riego_umbral_pct" | "agua" | "luces"> {
  if (!base) return { noche: null };
  return {
    noche: base.noche
      ? { activa: base.noche.activa, dia_desde: base.noche.dia_desde_min, noche_desde: base.noche.noche_desde_min, consignas: base.noche.consignas, tramos: entradaDeTramos(base.noche) }
      : null,
    luz: base.luz,
    luz_brillo_pct: base.luz_brillo_pct ?? null,
    riego_umbral_pct: base.riego_umbral_pct ?? null,
    agua: base.agua ?? null,
    luces: base.luces ?? null,
  };
}

/**
 * Lo que se guardaría con esas elecciones: la receta y un perfil propio por cada fase vivida,
 * validados con las mismas reglas que al guardarlos. No guarda nada.
 */
export function planDeReceta(propuesta: PropuestaReceta, elecciones: EleccionesReceta = {}, db: DatabaseSync = dbCompartida()): PlanReceta {
  const errores: string[] = [];
  const nombre = (elecciones.nombre ?? propuesta.nombre).trim().replace(/\s+/g, " ");
  if (propuesta.impedimento) return { nombre, fases: [], datos: null, errores: [propuesta.impedimento] };

  const ocupados = listarPerfiles(db).map((p) => p.nombre);
  const cualquiera = listarPerfiles(db)[0].id;
  const fases = propuesta.fases.map((fase): FasePlaneada => {
    const dias = elecciones.dias && Object.hasOwn(elecciones.dias, fase.indice) ? elecciones.dias[fase.indice] : fase.dias;
    const elegido = Object.fromEntries(
      VARIABLES_RECETA.map((v) => {
        const x = fase.variables.find((y) => y.variable === v);
        const medido = elecciones.variables?.[claveEleccion(fase.indice, v)] === "medido" && !!x?.seAparta && x.valorMedido !== null;
        return [v, medido ? "medido" : "consigna"];
      }),
    ) as Record<VariableReceta, Eleccion>;
    // Una tarea plantilla no puede caer después de que acabe su fase.
    const tareas = fase.tareas.filter((t) => dias === null || t.dia < dias);
    if (fase.visitas === 0) return { fase, dias, perfil: null, consignas: null, elegido, tareas };
    const r = validarPerfil(consignasDeFase(fase, elecciones));
    if (!r.ok) errores.push(`Las consignas de «${fase.nombre}» no valen para un perfil: ${r.detalles.map(mensajeDeDetalle).join("; ")}.`);
    const nombrePerfil = nombreLibre(`${nombre || propuesta.nombre} · ${fase.nombre}`, ocupados, LONGITUD_MAXIMA_NOMBRE);
    ocupados.push(nombrePerfil);
    const descripcion = `Del cultivo «${propuesta.cultivo.nombre}»: lo que tuvo en «${fase.nombre}»${
      fase.perfilBase ? `, a partir del perfil «${fase.perfilBase.nombre}»` : ""
    }.`.slice(0, LONGITUD_MAXIMA_DESCRIPCION);
    return {
      fase,
      dias,
      perfil: { nombre: nombrePerfil, descripcion, consignas: r.ok ? r.consignas : {}, ...extrasDeBase(fase.perfilBase) },
      consignas: r.ok ? r.consignas : null,
      elegido,
      tareas,
    };
  });

  const especie = buscarEspecie(propuesta.cultivo.especie, catalogoEspecies(db).filter((e) => e.tipo === propuesta.cultivo.tipo));
  const origen = propuesta.origen;
  const datos: DatosReceta = {
    nombre,
    descripcion: `Lo que tuvo de verdad el cultivo «${propuesta.cultivo.nombre}»: sus duraciones y las consignas que más tiempo estuvieron puestas.`.slice(
      0,
      LONGITUD_MAXIMA_RECETA.descripcion,
    ),
    tipo: propuesta.cultivo.tipo,
    especie: especie?.clave ?? null,
    fases: fases.map(({ fase, dias, tareas }) => ({
      nombre: fase.nombre,
      clase: fase.clase,
      // Hasta que se cree el suyo, un perfil que exista: aquí solo se valida la forma de la receta.
      perfil: fase.perfilBase?.id ?? cualquiera,
      dias,
      tareas,
    })),
    transiciones: propuesta.conservaForma && origen && !esLineal(origen) ? origen.transiciones : undefined,
  };
  try {
    validarReceta(datos, db, propuesta.cultivo.tipo);
    if (listarRecetas(db).some((r) => r.nombre.toLocaleLowerCase("es") === nombre.toLocaleLowerCase("es"))) {
      errores.push(`Ya hay una receta que se llama «${nombre}»: ponle otro nombre.`);
    }
  } catch (e) {
    if (!(e instanceof RecetaInvalida)) throw e;
    errores.push(e.message);
  }
  return { nombre, fases, datos, errores };
}

/** Un cambio entre la receta de origen y la que se va a guardar. */
export interface Diferencia {
  /** «Duración», «Humedad»… */
  que: string;
  antes: string;
  despues: string;
  /** Cuánto cambia, con su signo y su unidad («+3 días», «−2 %»); `null` si no es un número. */
  cuanto: string | null;
}

export interface DiferenciasDeFase {
  nombre: string;
  /** `igual`: está en las dos; `nueva`: no estaba en la de origen; `quitada`: estaba y ya no. */
  situacion: "igual" | "nueva" | "quitada";
  cambios: Diferencia[];
}

const cifra = (v: number, decimales = 1) => v.toLocaleString("es-ES", { maximumFractionDigits: decimales });
const conSigno = (v: number, unidad: string, decimales = 1) => `${v > 0 ? "+" : "−"}${cifra(Math.abs(v), decimales)} ${unidad}`;

function cambioNumero(que: string, antes: number | null | undefined, despues: number | null | undefined, unidad: string, sinValor: string): Diferencia | null {
  const a = antes ?? null;
  const d = despues ?? null;
  if (a === d) return null;
  const texto = (v: number | null) => (v === null ? sinValor : `${cifra(v)} ${unidad}`);
  return { que, antes: texto(a), despues: texto(d), cuanto: a !== null && d !== null ? conSigno(d - a, unidad) : null };
}

/** En qué cambian dos juegos de consignas, campo a campo. */
export function diferenciasDeConsignas(antes: ConsignasPerfil, despues: ConsignasPerfil): Diferencia[] {
  const lazo = (que: string, a: boolean, d: boolean): Diferencia | null =>
    a === d ? null : { que, antes: a ? "se regula" : "sin regular", despues: d ? "se regula" : "sin regular", cuanto: null };
  return [
    cambioNumero("Humedad", antes.humedad.objetivo_pct, despues.humedad.objetivo_pct, "%", "—"),
    cambioNumero("Banda de humedad", antes.humedad.banda_pct, despues.humedad.banda_pct, "%", "—"),
    cambioNumero("Humedad máxima", antes.humedad.maxima_pct, despues.humedad.maxima_pct, "%", "sin máximo"),
    lazo("Lazo de humedad", regula(antes, "humedad"), regula(despues, "humedad")),
    cambioNumero("Temperatura", antes.temperatura.objetivo_c, despues.temperatura.objetivo_c, "°C", "—"),
    cambioNumero("Banda de temperatura", antes.temperatura.banda_c, despues.temperatura.banda_c, "°C", "—"),
    cambioNumero("Temperatura máxima", antes.temperatura.maxima_c, despues.temperatura.maxima_c, "°C", "sin máximo"),
    lazo("Lazo de temperatura", regula(antes, "temperatura"), regula(despues, "temperatura")),
    cambioNumero("CO₂ máximo", antes.co2.maximo_ppm, despues.co2.maximo_ppm, "ppm", "—"),
    lazo("Lazo de CO₂", regula(antes, "co2"), regula(despues, "co2")),
    cambioNumero("Renovación, cada", antes.renovacion.periodo_s, despues.renovacion.periodo_s, "s", "—"),
    cambioNumero("Renovación, durante", antes.renovacion.duracion_s, despues.renovacion.duracion_s, "s", "—"),
    lazo("Renovación periódica", regula(antes, "renovacion"), regula(despues, "renovacion")),
  ].filter((d): d is Diferencia => d !== null);
}

const textoDias = (d: number | null) => (d === null ? "sin duración" : `${d} ${d === 1 ? "día" : "días"}`);

/** Lo del perfil que no son consignas de día, dicho en una línea para compararlo. */
function textoExtras(p: Pick<Perfil, "noche" | "luz" | "riego_umbral_pct"> | Pick<DatosPerfil, "noche" | "luz" | "riego_umbral_pct"> | null): Record<string, string> {
  const noche = p?.noche ?? null;
  const hora = (v: string | number) => (typeof v === "number" ? textoHora(v) : v);
  return {
    Luz: p?.luz ? textoHorarioLuz(p.luz) : "no toca la luz",
    Noche: !noche
      ? "sin variante de noche"
      : `${noche.activa ? "activa" : "guardada, sin activar"}, desde las ${hora("noche_desde_min" in noche ? noche.noche_desde_min : noche.noche_desde)}`,
    Riego: p?.riego_umbral_pct == null ? "no toca el riego" : `riega por debajo del ${cifra(p.riego_umbral_pct)} %`,
  };
}

/**
 * Qué cambia, y cuánto, entre la receta de origen y la que se guardaría. Las fases se casan
 * por su posición si la receta nueva conserva la forma de la de origen, y por su nombre si no.
 * Sin receta de origen, todas las fases son nuevas.
 */
export function diferenciasConOrigen(propuesta: PropuestaReceta, plan: PlanReceta, db: DatabaseSync = dbCompartida()): DiferenciasDeFase[] {
  const origen = propuesta.origen;
  const usadas = new Set<number>();
  const resultado: DiferenciasDeFase[] = plan.fases.map(({ fase, dias, perfil, consignas, tareas }) => {
    const k = !origen
      ? -1
      : propuesta.conservaForma
        ? fase.indice
        : origen.fases.findIndex((f, i) => !usadas.has(i) && nombreBase(f.nombre) === nombreBase(fase.nombre));
    if (!origen || k < 0) return { nombre: fase.nombre, situacion: "nueva", cambios: [] };
    usadas.add(k);
    const antes = origen.fases[k];
    const cambios: Diferencia[] = [];
    if (antes.dias !== dias) {
      cambios.push({
        que: "Duración",
        antes: textoDias(antes.dias),
        despues: textoDias(dias),
        cuanto: antes.dias !== null && dias !== null ? conSigno(dias - antes.dias, Math.abs(dias - antes.dias) === 1 ? "día" : "días", 0) : null,
      });
    }
    const perfilAntes = buscarPerfil(antes.perfil, db);
    if (perfil && consignas) {
      const suyos: Diferencia[] = [];
      if (perfilAntes) {
        suyos.push(...diferenciasDeConsignas(perfilAntes.consignas, consignas));
        const [a, d] = [textoExtras(perfilAntes), textoExtras(perfil)];
        for (const que of Object.keys(a)) if (a[que] !== d[que]) suyos.push({ que, antes: a[que], despues: d[que], cuanto: null });
      }
      cambios.push({
        que: "Perfil",
        antes: perfilAntes?.nombre ?? "perfil borrado",
        despues: `${perfil.nombre} (propio, nuevo${perfilAntes && suyos.length === 0 ? ", con lo mismo que el de origen" : ""})`,
        cuanto: null,
      });
      cambios.push(...suyos);
    }
    const deMenos = (antes.tareas ?? []).length - tareas.length;
    if (deMenos > 0) {
      cambios.push({
        que: "Tareas",
        antes: `${(antes.tareas ?? []).length}`,
        despues: `${tareas.length}: ${deMenos === 1 ? "una caía" : `${deMenos} caían`} después de que acabe la fase`,
        cuanto: null,
      });
    }
    return { nombre: fase.nombre, situacion: "igual", cambios };
  });
  origen?.fases.forEach((f, i) => {
    if (!usadas.has(i)) resultado.push({ nombre: f.nombre, situacion: "quitada", cambios: [] });
  });
  return resultado;
}

export interface RecetaCreada {
  receta: Receta;
  perfiles: Perfil[];
}

/**
 * Guarda la receta de un cultivo con esas elecciones: un perfil propio nuevo por cada fase
 * vivida y una receta propia nueva que los usa. O todo o nada. Nunca escribe sobre una receta
 * ni un perfil que ya existan: los nombres son nuevos y, si alguno está cogido, falla.
 * Lanza `RecetaInvalida` con un mensaje para la persona.
 */
export function crearRecetaDeCultivo(
  cultivo: Cultivo,
  elecciones: EleccionesReceta,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
): RecetaCreada {
  const propuesta = propuestaDeCultivo(cultivo, ahora_s, db, zona);
  const plan = planDeReceta(propuesta, elecciones, db);
  if (plan.errores.length > 0 || !plan.datos) throw new RecetaInvalida(plan.errores.join(" ") || "No se puede crear la receta.");
  const datos = plan.datos;
  try {
    return enTransaccion(db, () => {
      const perfiles: Perfil[] = [];
      const fases = datos.fases.map((f, i) => {
        const nuevo = plan.fases[i].perfil;
        if (!nuevo) return f;
        const perfil = crearPerfil(nuevo, db);
        perfiles.push(perfil);
        return { ...f, perfil: perfil.id };
      });
      return { receta: guardarReceta({ ...datos, fases }, null, db), perfiles };
    });
  } catch (e) {
    if (e instanceof PerfilInvalido) throw new RecetaInvalida(`No se ha guardado nada. ${e.message}`);
    throw e;
  }
}
