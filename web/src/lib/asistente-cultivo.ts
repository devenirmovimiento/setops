// Asistente para empezar un cultivo (/cultivos/nuevo): el alta repartida en pasos (tipo, qué,
// cómo, dónde, con qué y resumen). Todo el estado va en la dirección: cada paso es un formulario GET
// que manda lo suyo y, en campos ocultos, lo de los demás pasos, así que se puede ir atrás sin
// perder nada y funciona sin JavaScript (un paso por envío). El último paso manda los mismos
// campos que el alta rápida a la acción `crearConAsistente` (src/app/cultivos/acciones.ts).
//
// Aquí está lo que no es React: leer y escribir el estado, validar cada paso, decidir qué paso
// se enseña, proponer el nombre y la receta, ver qué cajas tienen sitio y si las consignas de
// la receta casan con las del cultivo que ya manda en la caja, y el resumen de lo que se va a
// crear.

import type { FranjaAgua } from "./franja-agua";
import type { DatabaseSync } from "node:sqlite";
import { LONGITUD_MAXIMA, cultivosEnCurso, esRelacionOrigen, leerFecha, leerGramos, type CultivoConTotales } from "./cultivos";
import { regula } from "./api-estacion/consignas";
import { db as dbCompartida } from "./db";
import { ESPECIES, buscarEspecie, recetaDePartida, type Especie } from "./especies";
import { listarEstaciones } from "./estaciones";
import { etiquetaFase, faseQueToca, previsualizar, sigueElAnio, type VistaPrevia } from "./grafo-receta";
import { leerCantidad, textoCantidad, type UnidadInsumo } from "./inventario-formato";
import type { ValoresOrigen } from "./origen-formulario";
import type { HorarioLuz } from "./horario-luz";
import type { LucesPerfil } from "./luces-perfil";
import { faltasDeCaja, type EquipoCaja, type FaltaEnCaja } from "./necesidades-receta";
import { listarPerfiles, type Perfil } from "./perfiles";
import { listarProgramaciones, type Programacion } from "./programaciones";
import { faseDelCultivo, resumenReceta, type PlantillaTarea, type Receta } from "./recetas";
import { CONMUTADORES, type ConsignasPerfil } from "./consignas-formulario";
import { sumarDias } from "./tareas";
import { TIPO_POR_DEFECTO, aplicaModulo, conArticulo, deTermino, leerTipoCultivo, mayuscula, relacionDeTipo, vocabulario, type TipoCultivo } from "./tipo-cultivo";

export type PasoAsistente = "tipo" | "que" | "como" | "donde" | "con-que" | "resumen";

/** Los pasos, en orden. */
export const PASOS_ASISTENTE: readonly { id: PasoAsistente; titulo: string; detalle: string }[] = [
  { id: "tipo", titulo: "Tipo", detalle: "Setas, plantas, brotes…" },
  { id: "que", titulo: "Qué", detalle: "Especie, nombre e inicio" },
  { id: "como", titulo: "Cómo", detalle: "Receta" },
  { id: "donde", titulo: "Dónde", detalle: "Caja y plaza" },
  { id: "con-que", titulo: "Con qué", detalle: "En qué crece, origen e insumos" },
  { id: "resumen", titulo: "Resumen", detalle: "Lo que se va a crear" },
];

/** El paso con el que se abre la página sin decir cuál: el tipo, o «Qué» si el enlace ya trae el tipo, la especie o la receta. */
export function pasoInicial(p: Parametros): PasoAsistente {
  return ["tipo", "especie", "receta"].some((c) => uno(p, c) !== "") ? "que" : "tipo";
}

export function esPasoAsistente(v: unknown): v is PasoAsistente {
  return typeof v === "string" && PASOS_ASISTENTE.some((p) => p.id === v);
}

export function indicePaso(paso: PasoAsistente): number {
  return PASOS_ASISTENTE.findIndex((p) => p.id === paso);
}

/** Lo elegido hasta ahora. Los textos van tal cual se escribieron; se validan al pasar de paso. */
export interface EstadoAsistente {
  /** Tipo de cultivo (src/lib/tipo-cultivo.ts): se elige lo primero, antes de la especie. */
  tipo: TipoCultivo;
  especie: string;
  /** La especie escrita en «Otra» se guarda como propia al crear el cultivo, si no está ya en el catálogo. */
  guardar_especie: boolean;
  nombre: string;
  /** `AAAA-MM-DD`. */
  inicio: string;
  /** Id de la receta; `""` = sin receta; `null` = aún no se ha elegido (se propone una). */
  receta: string | null;
  /**
   * La fase de la receta en la que empieza (su posición, desde 0), tal como se eligió en el
   * resumen; vacía, la que toca por la fecha (`faseQueToca`). Elegir otra receta la olvida.
   */
  fase: string;
  estacion: number | null;
  sustrato: string;
  /** Tal como se escribió (vacío: sin peso). */
  sustrato_g: string;
  /** Cuántas plantas o bandejas son, tal como se escribió (vacío: sin anotar, o un tipo que no las cuenta). */
  ejemplares: string;
  /** Gramos de semilla por bandeja, tal como se escribió (vacío en los tipos que no la preguntan). */
  semilla_g: string;
  notas: string;
  origen: ValoresOrigen;
  /** Lo que gasta de cada insumo, por su id, tal como se escribió. `null` si aún no se ha visto el paso. */
  gastos: Record<number, string> | null;
  forzar_gasto: boolean;
  recordar_consumo: boolean;
}

type Parametros = Record<string, string | string[] | undefined>;

function uno(p: Parametros, clave: string): string {
  const v = p[clave];
  return typeof v === "string" ? v : Array.isArray(v) ? (v[0] ?? "") : "";
}

/**
 * Si la especie escrita en «Otra» se guarda como propia: sí, salvo que se haya desmarcado.
 * `marca_especie` dice que la casilla se ha visto: hasta entonces sale marcada.
 */
export function guardaLaEspecie(campo: (clave: string) => string): boolean {
  return campo("guardar_especie") === "1" || campo("marca_especie") !== "1";
}

/** El estado del asistente que viene en la dirección (o en el formulario, que manda lo mismo). */
export function leerAsistente(p: Parametros, inicioPorDefecto: string): EstadoAsistente {
  const estacion = uno(p, "estacion");
  const tipo = uno(p, "origen_tipo");
  const cultivo = uno(p, "origen_cultivo");
  const gastos: Record<number, string> = {};
  let hayGastos = false;
  for (const clave of Object.keys(p)) {
    const m = /^gasto-(\d{1,9})$/.exec(clave);
    if (!m) continue;
    hayGastos = true;
    const v = uno(p, clave).trim();
    if (v) gastos[Number(m[1])] = v;
  }
  const tipoCultivo = leerTipoCultivo(uno(p, "tipo"));
  const relacion = uno(p, "origen_relacion");
  const voc = vocabulario(tipoCultivo);
  return {
    tipo: tipoCultivo,
    // En «Qué», las especies del catálogo son opciones (`especie`) y la de «Otra» va vacía:
    // entonces cuenta lo escrito en `especie_otra`.
    especie: uno(p, "especie") || uno(p, "especie_otra"),
    guardar_especie: guardaLaEspecie((c) => uno(p, c)),
    nombre: uno(p, "nombre"),
    inicio: uno(p, "inicio") || inicioPorDefecto,
    receta: p.receta === undefined ? null : uno(p, "receta"),
    fase: /^\d{1,2}$/.test(uno(p, "fase")) ? uno(p, "fase") : "",
    estacion: /^\d{1,9}$/.test(estacion) ? Number(estacion) : null,
    sustrato: uno(p, "sustrato"),
    // El peso solo se pregunta donde sirve para algo: la eficiencia biológica de las setas.
    sustrato_g: aplicaModulo(tipoCultivo, "eficiencia") ? uno(p, "sustrato_g") : "",
    ejemplares: voc.ejemplar ? uno(p, "ejemplares").trim() : "",
    semilla_g: voc.pideSemilla ? uno(p, "semilla_g").trim() : "",
    notas: uno(p, "notas"),
    origen: {
      tipo: tipo === "cultivo" || tipo === "lote" ? tipo : "",
      cultivo: /^\d{1,9}$/.test(cultivo) ? Number(cultivo) : null,
      relacion: relacionDeTipo(tipoCultivo, esRelacionOrigen(relacion) ? relacion : "inoculo"),
      proveedor: uno(p, "lote_proveedor"),
      referencia: uno(p, "lote_referencia"),
      fecha: uno(p, "lote_fecha"),
    },
    // `marca_gastos` dice que el paso «Con qué» ya se envió, aunque fuera con todo vacío.
    gastos: hayGastos || uno(p, "marca_gastos") === "1" ? gastos : null,
    forzar_gasto: uno(p, "forzar_gasto") === "1",
    recordar_consumo: uno(p, "recordar_consumo") === "1",
  };
}

/** Los campos de cada paso: los que su formulario enseña y los demás llevan ocultos. */
const CAMPOS_PASO: Record<PasoAsistente, (clave: string) => boolean> = {
  tipo: (c) => c === "tipo",
  que: (c) => c === "especie" || c === "marca_especie" || c === "guardar_especie" || c === "nombre" || c === "inicio",
  // Al elegir receta, la fase de inicio vuelve a ser la que toca por la fecha.
  como: (c) => c === "receta" || c === "fase",
  donde: (c) => c === "estacion",
  "con-que": (c) =>
    ["sustrato", "sustrato_g", "ejemplares", "semilla_g", "notas", "forzar_gasto", "recordar_consumo", "marca_gastos"].includes(c) ||
    c.startsWith("origen_") ||
    c.startsWith("lote_") ||
    c.startsWith("gasto-"),
  // La fase en la que empieza se cambia en el resumen, donde se ve el calendario que sale.
  resumen: (c) => c === "fase",
};

/**
 * El estado como pares campo-valor, con los mismos nombres que el alta rápida (los entiende la
 * acción de alta). Sin `excepto`, todos; con él, sin los campos de ese paso (los que su
 * formulario ya enseña). Lo vacío no se escribe.
 */
export function camposAsistente(e: EstadoAsistente, excepto?: PasoAsistente): [string, string][] {
  const pares: [string, string][] = [
    ["especie", e.especie],
    ["nombre", e.nombre],
    ["inicio", e.inicio],
    ["estacion", e.estacion === null ? "" : String(e.estacion)],
    ["sustrato", e.sustrato],
    ["sustrato_g", e.sustrato_g],
    ["ejemplares", e.ejemplares],
    ["semilla_g", e.semilla_g],
    ["notas", e.notas],
    ["origen_tipo", e.origen.tipo],
  ];
  // El tipo solo se escribe si no es el de por defecto: sin él, se lee como seta.
  if (e.tipo !== TIPO_POR_DEFECTO) pares.unshift(["tipo", e.tipo]);
  // La casilla de «Otra», solo si se ha desmarcado (sin nada, está marcada).
  if (!e.guardar_especie) pares.push(["marca_especie", "1"]);
  // La receta se escribe también vacía: «sin receta» es una elección.
  if (e.receta !== null) pares.push(["receta", e.receta]);
  if (e.receta) pares.push(["fase", e.fase]);
  if (e.origen.tipo === "cultivo") {
    pares.push(["origen_cultivo", e.origen.cultivo === null ? "" : String(e.origen.cultivo)], ["origen_relacion", e.origen.relacion]);
  } else if (e.origen.tipo === "lote") {
    pares.push(["lote_proveedor", e.origen.proveedor], ["lote_referencia", e.origen.referencia], ["lote_fecha", e.origen.fecha]);
    // Qué es lo que viene de fuera; en setas no se pregunta.
    if (e.tipo !== "seta") pares.push(["origen_relacion", e.origen.relacion]);
  }
  if (e.gastos !== null) {
    pares.push(["marca_gastos", "1"]);
    for (const [id, v] of Object.entries(e.gastos)) pares.push([`gasto-${id}`, v]);
  }
  if (e.forzar_gasto) pares.push(["forzar_gasto", "1"]);
  if (e.recordar_consumo) pares.push(["recordar_consumo", "1"]);
  const fuera = excepto ? CAMPOS_PASO[excepto] : () => false;
  return pares.filter(([c, v]) => (v !== "" || c === "receta") && !fuera(c));
}

/** La dirección de un paso del asistente con el estado. */
export function rutaAsistente(e: EstadoAsistente, paso: PasoAsistente): string {
  const q = new URLSearchParams(camposAsistente(e));
  q.set("paso", paso);
  return `/cultivos/nuevo?${q}`;
}

// --- Propuestas ------------------------------------------------------------------------------

/** Minúsculas y sin tildes, para comparar nombres. */
function normal(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * Nombre propuesto para el cultivo: la especie (su nombre común si es del catálogo) y el
 * siguiente número de lote de los cultivos que ya empiezan así: «Gírgola, lote 3». Sin
 * especie, «Cultivo, lote N».
 */
export function nombrePropuesto(especie: string, existentes: readonly string[], catalogo: readonly Especie[] = ESPECIES): string {
  const delCatalogo = buscarEspecie(especie, catalogo);
  const base = (delCatalogo?.nombre ?? especie.trim().replace(/\s+/g, " ")).slice(0, LONGITUD_MAXIMA.nombre - 10) || "Cultivo";
  const ocupados = new Set(existentes.map(normal));
  const previos = existentes.filter((n) => normal(n).startsWith(normal(base))).length;
  let n = previos + 1;
  while (ocupados.has(normal(`${base}, lote ${n}`))) n++;
  return `${base}, lote ${n}`;
}

/** Las recetas con las de la especie (la que guarda cada una) delante, y la de partida la primera. */
export function ordenarRecetas(especie: Pick<Especie, "clave" | "receta"> | null, recetas: readonly Receta[]): { receta: Receta; recomendada: boolean }[] {
  const partida = recetaDePartida(especie, recetas);
  const recomendada = (r: Receta) => especie !== null && r.especie === especie.clave;
  const peso = (r: Receta) => (r === partida ? 0 : recomendada(r) ? 1 : 2);
  return recetas
    .map((r, i) => ({ r, i }))
    .sort((a, b) => peso(a.r) - peso(b.r) || a.i - b.i)
    .map(({ r }) => ({ receta: r, recomendada: recomendada(r) }));
}

/** La receta que se propone si aún no se ha elegido: la de partida de la especie, si existe. */
export function recetaPropuesta(especie: string, recetas: readonly Pick<Receta, "id" | "especie">[], catalogo: readonly Especie[] = ESPECIES): string {
  return recetaDePartida(buscarEspecie(especie, catalogo), recetas)?.id ?? "";
}

// --- Cajas y consignas -----------------------------------------------------------------------

/** Diferencia de consignas que se considera «la misma»: una caja no puede llevar dos climas. */
export const TOLERANCIA_CONSIGNAS = { humedad_pct: 5, temperatura_c: 2, co2_ppm: 300 } as const;

export interface DiferenciaConsigna {
  variable: "humedad" | "temperatura" | "co2";
  /** «Humedad 87 % frente a 92 %». */
  texto: string;
}

type ConsignasComparables = {
  humedad: Pick<ConsignasPerfil["humedad"], "objetivo_pct" | "regular">;
  temperatura: Pick<ConsignasPerfil["temperatura"], "objetivo_c" | "regular">;
  co2: Pick<ConsignasPerfil["co2"], "maximo_ppm" | "regular">;
};

/**
 * En qué se diferencian dos juegos de consignas (`nuevas`, las de la receta; `actuales`, las
 * del cultivo que manda en la caja) más allá de `TOLERANCIA_CONSIGNAS`. Vacío: compatibles.
 */
export function compararConsignas(nuevas: ConsignasComparables, actuales: ConsignasComparables): DiferenciaConsigna[] {
  const fmt = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
  const d: DiferenciaConsigna[] = [];
  const NOMBRES = { humedad: "humedad", temperatura: "temperatura", co2: "CO₂" } as const;
  /** Si hay que comparar los valores: las dos regulan. Una sí y otra no ya es una diferencia. */
  const comparables = (variable: DiferenciaConsigna["variable"]): boolean => {
    const [una, otra] = [regula(nuevas, variable), regula(actuales, variable)];
    if (una !== otra) {
      const { encendido, apagado } = CONMUTADORES[variable];
      const [nueva, actual] = una ? [encendido, apagado] : [apagado, encendido];
      d.push({ variable, texto: `${NOMBRES[variable]} ${nueva} frente a ${actual}` });
    }
    return una && otra;
  };
  const hr = [nuevas.humedad.objetivo_pct, actuales.humedad.objetivo_pct];
  if (comparables("humedad") && Math.abs(hr[0] - hr[1]) > TOLERANCIA_CONSIGNAS.humedad_pct) {
    d.push({ variable: "humedad", texto: `humedad ${fmt(hr[0])} % frente a ${fmt(hr[1])} %` });
  }
  const t = [nuevas.temperatura.objetivo_c, actuales.temperatura.objetivo_c];
  if (comparables("temperatura") && Math.abs(t[0] - t[1]) > TOLERANCIA_CONSIGNAS.temperatura_c) {
    d.push({ variable: "temperatura", texto: `temperatura ${fmt(t[0])} °C frente a ${fmt(t[1])} °C` });
  }
  const co2 = [nuevas.co2.maximo_ppm, actuales.co2.maximo_ppm];
  if (comparables("co2") && Math.abs(co2[0] - co2[1]) > TOLERANCIA_CONSIGNAS.co2_ppm) {
    d.push({ variable: "co2", texto: `CO₂ máximo ${fmt(co2[0])} ppm frente a ${fmt(co2[1])} ppm` });
  }
  return d;
}

export interface CultivoEnCaja {
  id: number;
  nombre: string;
  manda: boolean;
  /** «Fructificación, día 3 de 7». */
  fase: string;
}

/** Cómo casa la receta elegida con la caja. */
export type Compatibilidad =
  /** Caja vacía: el cultivo nuevo manda y sus fases cambian las consignas. */
  | { tipo: "manda" }
  /** Comparte con uno que manda y las consignas casan. */
  | { tipo: "compatible"; con: string; origen: "perfil" | "caja" }
  /** Comparte con uno que manda y las consignas no casan: el nuevo vivirá con las del otro. */
  | { tipo: "distinta"; con: string; origen: "perfil" | "caja"; diferencias: DiferenciaConsigna[] }
  /** Comparte, pero no se sabe con qué consignas (sin receta, sin perfil o sin leer la caja). */
  | { tipo: "sin-datos"; con: string };

export interface CajaAsistente {
  id: number;
  nombre: string;
  plazas: number;
  ocupadas: number;
  libre: boolean;
  cultivos: CultivoEnCaja[];
  /** Con la receta elegida (o sin receta). */
  compatibilidad: Compatibilidad;
  /** Lo que la receta pide y esta caja no puede dar (src/lib/necesidades-receta.ts): se avisa, no se impide. */
  faltas: FaltaEnCaja[];
}

/** Consignas de un perfil por su id, o `null` si ya no existe. */
function consignasDePerfil(id: string, perfiles: readonly Perfil[]): ConsignasPerfil | null {
  return perfiles.find((p) => p.id === id)?.consignas ?? null;
}

/**
 * El perfil que lleva ahora un cultivo: el del último cambio de fase que ya tocaba (aplicado o
 * pendiente de aplicar), o `null` si no tiene ninguno.
 */
export function perfilActual(cultivoId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): string | null {
  return perfilEn(listarProgramaciones(cultivoId, db), ahora_s);
}

/** `perfilActual` con los cambios de fase ya leídos, y en el momento que se diga (también uno que aún no ha llegado). */
export function perfilEn(programaciones: readonly Pick<Programacion, "id" | "cuando" | "estado" | "perfil">[], cuando_s: number): string | null {
  const ya = programaciones.filter((p) => p.estado !== "cancelada" && p.cuando <= cuando_s);
  return ya.length === 0 ? null : ya.reduce((a, b) => (b.cuando > a.cuando || (b.cuando === a.cuando && b.id > a.id) ? b : a)).perfil;
}

/**
 * Las cajas para el paso «Dónde»: plazas, qué cultivos tienen y, con la receta elegida, si sus
 * consignas casan con las del que manda. Las consignas del que manda son las del perfil de su
 * fase; si no tiene, las que la web leyó de la caja (`consignasDeCaja`). Con `equipoDeCaja`,
 * también lo que la receta pide y la caja no lleva.
 */
export function cajasAsistente(
  receta: Receta | null,
  ahora_s: number,
  zona: string,
  consignasDeCaja: (estacionId: number) => ConsignasComparables | null = () => null,
  db: DatabaseSync = dbCompartida(),
  equipoDeCaja: (estacionId: number) => EquipoCaja | null = () => null,
): CajaAsistente[] {
  const perfiles = listarPerfiles(db);
  // La fase en la que empezaría hoy: la primera o, si la receta sigue el año, la que toca por la
  // fecha. Una que se pasa fuera de la caja no trae consignas que comparar.
  const inicial = receta && receta.fases.length > 0 ? receta.fases[faseQueToca(receta, ahora_s, zona)] : null;
  const primera = inicial && !inicial.fuera ? consignasDePerfil(inicial.perfil, perfiles) : null;
  return listarEstaciones(db).map((e) => {
    const enCurso: CultivoConTotales[] = cultivosEnCurso(e.id, db);
    const cultivos = enCurso.map((c) => {
      const f = faseDelCultivo(c, ahora_s, zona, db);
      return {
        id: c.id,
        nombre: c.nombre,
        manda: c.manda === 1,
        fase: `${f.nombre}${f.dia !== null ? `, día ${f.dia}${f.de !== null ? ` de ${f.de}` : ""}` : ""}`,
      };
    });
    const lider = enCurso.find((c) => c.manda === 1) ?? enCurso[0];
    let compatibilidad: Compatibilidad = { tipo: "manda" };
    if (lider) {
      const perfil = perfilActual(lider.id, ahora_s, db);
      const delPerfil = perfil ? consignasDePerfil(perfil, perfiles) : null;
      const actuales = delPerfil ?? consignasDeCaja(e.id);
      const origen = delPerfil ? "perfil" : "caja";
      if (!primera || !actuales) compatibilidad = { tipo: "sin-datos", con: lider.nombre };
      else {
        const diferencias = compararConsignas(primera, actuales);
        compatibilidad =
          diferencias.length === 0
            ? { tipo: "compatible", con: lider.nombre, origen }
            : { tipo: "distinta", con: lider.nombre, origen, diferencias };
      }
    }
    const equipo = receta ? equipoDeCaja(e.id) : null;
    return {
      id: e.id,
      nombre: e.nombre,
      plazas: e.plazas,
      ocupadas: enCurso.length,
      libre: enCurso.length < e.plazas,
      cultivos,
      compatibilidad,
      faltas: receta && equipo ? faltasDeCaja(receta, perfiles, equipo) : [],
    };
  });
}

// --- Validación de cada paso -----------------------------------------------------------------

/** Lo que hace falta para validar los pasos. */
export interface ContextoAsistente {
  zona: string;
  recetas: readonly Pick<Receta, "id" | "nombre">[];
  cajas: readonly Pick<CajaAsistente, "id" | "nombre" | "libre" | "plazas">[];
  /** Ids de los cultivos de los que puede venir. */
  origenes: readonly number[];
  /** Los insumos que se pueden gastar, con lo que hay. */
  insumos: readonly { id: number; nombre: string; unidad: UnidadInsumo; existencias: number }[];
}

/** Los gastos escritos que son un número mayor que 0. */
export function gastosEscritos(e: EstadoAsistente): { insumo_id: number; cantidad: number }[] {
  return Object.entries(e.gastos ?? {}).flatMap(([id, v]) => {
    const c = leerCantidad(v);
    return c !== null && !Number.isNaN(c) && c > 0 ? [{ insumo_id: Number(id), cantidad: c }] : [];
  });
}

/** Los insumos de los que no hay bastante para lo escrito. */
export function insumosQueFaltan(e: EstadoAsistente, insumos: ContextoAsistente["insumos"]): ContextoAsistente["insumos"][number][] {
  const pedidos = new Map(gastosEscritos(e).map((g) => [g.insumo_id, g.cantidad]));
  return insumos.filter((i) => pedidos.has(i.id) && i.existencias - pedidos.get(i.id)! < -1e-9);
}

/** Lo que falla en un paso, en frases para la persona. Vacío: se puede seguir. */
export function erroresPaso(paso: PasoAsistente, e: EstadoAsistente, ctx: ContextoAsistente): string[] {
  const errores: string[] = [];
  if (paso === "que") {
    if (e.nombre.trim().length > LONGITUD_MAXIMA.nombre) errores.push(`El nombre no puede pasar de ${LONGITUD_MAXIMA.nombre} caracteres.`);
    if (e.especie.trim().length > LONGITUD_MAXIMA.especie) errores.push(`La especie no puede pasar de ${LONGITUD_MAXIMA.especie} caracteres.`);
    if (Number.isNaN(leerFecha(e.inicio, ctx.zona))) errores.push("Pon la fecha de inicio.");
  } else if (paso === "como") {
    if (e.receta === null) errores.push("Elige una receta, o «Sin receta».");
    else if (e.receta !== "" && !ctx.recetas.some((r) => r.id === e.receta)) {
      errores.push("Esa receta ya no existe: elige otra o empieza sin receta.");
    }
  } else if (paso === "donde") {
    const caja = ctx.cajas.find((c) => c.id === e.estacion);
    if (ctx.cajas.length === 0) errores.push("No hay ninguna caja dada de alta: primero da de alta una en Sistema.");
    else if (!caja) errores.push("Elige la caja.");
    else if (!caja.libre) {
      errores.push(
        `«${caja.nombre}» no tiene plazas libres (${caja.plazas === 1 ? "tiene una" : `tiene ${caja.plazas}`}): elige otra caja, o cierra o traslada uno de sus cultivos.`,
      );
    }
  } else if (paso === "con-que") {
    const { sustrato, ejemplar } = vocabulario(e.tipo);
    if (e.sustrato.trim().length > LONGITUD_MAXIMA.sustrato) {
      errores.push(`${mayuscula(conArticulo(sustrato))} no puede pasar de ${LONGITUD_MAXIMA.sustrato} caracteres.`);
    }
    const g = leerGramos(e.sustrato_g);
    if (Number.isNaN(g) || (g !== null && g <= 0)) errores.push(`El peso ${deTermino(sustrato)} tiene que ser un número de gramos mayor que 0.`);
    if (e.ejemplares && !/^[1-9]\d{0,5}$/.test(e.ejemplares)) {
      errores.push(`El número de ${ejemplar?.plural ?? "plantas"} tiene que ser un número entero desde 1.`);
    }
    const semilla = leerGramos(e.semilla_g);
    if (Number.isNaN(semilla) || (semilla !== null && semilla <= 0)) errores.push("La semilla por bandeja tiene que ser un número de gramos mayor que 0.");
    if (e.notas.length > LONGITUD_MAXIMA.notas) errores.push(`Las notas no pueden pasar de ${LONGITUD_MAXIMA.notas} caracteres.`);
    if (e.origen.tipo === "cultivo" && (e.origen.cultivo === null || !ctx.origenes.includes(e.origen.cultivo))) {
      errores.push("Elige el cultivo de origen.");
    }
    if (e.origen.tipo === "lote") {
      if (!e.origen.proveedor.trim() && !e.origen.referencia.trim()) errores.push("Del lote externo, pon al menos el proveedor o la referencia.");
      if (e.origen.fecha && Number.isNaN(leerFecha(e.origen.fecha, ctx.zona))) errores.push("La fecha del lote no es válida.");
    }
    for (const [id, v] of Object.entries(e.gastos ?? {})) {
      const c = leerCantidad(v);
      if (c !== null && Number.isNaN(c)) {
        const insumo = ctx.insumos.find((i) => i.id === Number(id));
        errores.push(`Lo que gasta de ${insumo ? `«${insumo.nombre}»` : "un insumo"} tiene que ser un número de 0 en adelante.`);
      }
    }
    const faltan = insumosQueFaltan(e, ctx.insumos);
    if (faltan.length > 0 && !e.forzar_gasto) {
      errores.push(
        `No hay bastante de ${faltan.map((f) => `«${f.nombre}» (quedan ${textoCantidad(f.existencias, f.unidad)})`).join(", ")}: baja la cantidad o marca que se descuente igualmente.`,
      );
    }
  }
  return errores;
}

/**
 * Qué paso se enseña cuando se pide `pedido`: ese, si todos los anteriores están bien; si no,
 * el primero que falla, con sus errores. Así, «Siguiente» no deja pasar un paso a medias, y
 * «Atrás» (o un enlace a un paso anterior) siempre llega.
 */
export function resolverPaso(
  pedido: PasoAsistente,
  e: EstadoAsistente,
  ctx: ContextoAsistente,
): { paso: PasoAsistente; errores: string[] } {
  for (const p of PASOS_ASISTENTE.slice(0, indicePaso(pedido))) {
    const errores = erroresPaso(p.id, e, ctx);
    if (errores.length > 0) return { paso: p.id, errores };
  }
  return { paso: pedido, errores: [] };
}

/**
 * Completa lo que se propone y no se ha escrito, una vez pasado el paso en que se pide: el
 * nombre (al salir de «Qué»), la receta (al llegar a «Cómo», la de la especie) y la caja
 * (si solo hay una con sitio).
 */
export function completarAsistente(
  e: EstadoAsistente,
  paso: PasoAsistente,
  propuestas: { nombre: string; receta: string; cajaUnica: number | null },
): EstadoAsistente {
  const i = indicePaso(paso);
  return {
    ...e,
    nombre: i > indicePaso("que") && !e.nombre.trim() ? propuestas.nombre : e.nombre,
    receta: i >= indicePaso("como") && e.receta === null ? propuestas.receta : e.receta,
    estacion: i >= indicePaso("donde") && e.estacion === null ? propuestas.cajaUnica : e.estacion,
  };
}

// --- Resumen ---------------------------------------------------------------------------------

export interface FaseResumen {
  nombre: string;
  /** Segundos Unix en que empieza (estimado si la anterior espera a un hito o a alguien). */
  empieza: number;
  estimada: boolean;
  dias: number | null;
  perfil: string;
  /** El horario de luz de su perfil, si lleva. */
  luz: HorarioLuz | null;
  /** El brillo de la luz común, si lo dice. */
  luz_brillo_pct: number | null;
  /** El brillo de cada tipo de luz, si lo dice. */
  luces: LucesPerfil | null;
  /** Su umbral de riego, si lleva. */
  riego_umbral_pct: number | null;
  /** Su franja de pH y EC del agua, si lleva. */
  agua: FranjaAgua | null;
  /** Lo que espera para salir, si no sale sola por días. */
  espera: string | null;
  /** La fase se pasa fuera de la caja: su perfil no se aplica. */
  fuera: boolean;
}

export interface TareaResumen {
  titulo: string;
  /** Segundos Unix del día en que vence la primera vez. */
  vence: number;
  repetir_dias: number | null;
}

export interface ResumenAsistente {
  /** Las fases, por el camino por días de la receta; vacío sin receta. */
  fases: FaseResumen[];
  /** El bucle de la receta no tiene límite: el calendario se ha cortado. */
  cortada: boolean;
  /** Las tareas de la fase en la que entra al empezar (las demás, al entrar en cada fase). */
  tareas: TareaResumen[];
  /** Si el cultivo nuevo mandará en las consignas de su caja. */
  manda: boolean;
  /** Las fases que se aplican a la caja (solo si manda): perfil y cuándo. */
  consignas: { perfil: string; luz: HorarioLuz | null; riego_umbral_pct: number | null; cuando: number; ahora: boolean }[];
  /** Fases de la receta que ya habrían terminado (inicio en el pasado): no se programan. */
  saltadas: number;
  /**
   * En una receta que sigue el año: la fase en la que empieza (`primera`, su posición), la que
   * toca por la fecha del inicio (`propuesta`) y las que se pueden elegir. `null` en las demás.
   */
  arranque: { primera: number; propuesta: number; fases: string[] } | null;
}

/**
 * Lo que va a crear el alta: los cambios de fase de la receta (como la vista previa de
 * /recetas), las tareas de la fase con la que empieza y qué consignas se aplican a la caja y
 * cuándo. Sin receta, nada de eso: solo el cultivo.
 */
export function resumenAsistente(
  receta: Receta | null,
  inicio_s: number,
  manda: boolean,
  ahora_s: number,
  zona: string,
  perfiles: readonly (Pick<Perfil, "id" | "nombre"> & Partial<Pick<Perfil, "luz" | "luz_brillo_pct" | "luces" | "riego_umbral_pct" | "agua">>)[],
  faseInicial: number | null = null,
): ResumenAsistente {
  if (!receta || receta.fases.length === 0) {
    return { fases: [], cortada: false, tareas: [], manda, consignas: [], saltadas: 0, arranque: null };
  }
  const propuesta = faseQueToca(receta, inicio_s, zona);
  const primera = faseInicial !== null && faseInicial >= 0 && faseInicial < receta.fases.length ? faseInicial : propuesta;
  const previa: VistaPrevia = previsualizar(receta, inicio_s, zona, 12, primera);
  const nombrePerfil = (id: string) => perfiles.find((p) => p.id === id)?.nombre ?? "perfil que ya no existe";
  const fases = previa.pasos.map((p) => ({
    nombre: etiquetaFase(p.fase, p.vuelta),
    empieza: p.empieza,
    estimada: p.estimada,
    dias: p.dias,
    perfil: nombrePerfil(receta.fases[p.nodo].perfil),
    luz: perfiles.find((x) => x.id === receta.fases[p.nodo].perfil)?.luz ?? null,
    luz_brillo_pct: perfiles.find((x) => x.id === receta.fases[p.nodo].perfil)?.luz_brillo_pct ?? null,
    luces: perfiles.find((x) => x.id === receta.fases[p.nodo].perfil)?.luces ?? null,
    riego_umbral_pct: perfiles.find((x) => x.id === receta.fases[p.nodo].perfil)?.riego_umbral_pct ?? null,
    agua: perfiles.find((x) => x.id === receta.fases[p.nodo].perfil)?.agua ?? null,
    espera: p.espera && p.espera.tipo !== "cierre" ? p.espera.texto : null,
    fuera: p.fuera,
  }));
  // Como crearCultivoConReceta: la fase en curso es la última que ya ha empezado.
  let actual = 0;
  previa.pasos.forEach((p, i) => {
    if (p.empieza <= ahora_s) actual = i;
  });
  const paso = previa.pasos[actual];
  const plantillas: PlantillaTarea[] = receta.fases[paso.nodo].tareas ?? [];
  const tareas = plantillas.map((t) => ({ titulo: t.titulo, vence: sumarDias(paso.empieza, t.dia, zona), repetir_dias: t.repetir_dias }));
  const consignas = manda
    ? fases
        .slice(actual)
        .map((f, i) => ({ perfil: f.perfil, luz: f.luz, riego_umbral_pct: f.riego_umbral_pct, cuando: i === 0 ? ahora_s : f.empieza, ahora: i === 0, fuera: f.fuera }))
        // Una fase que se pasa fuera de la caja no le aplica nada.
        .filter((c) => !c.fuera)
        .map((c) => ({ perfil: c.perfil, luz: c.luz, riego_umbral_pct: c.riego_umbral_pct, cuando: c.cuando, ahora: c.ahora }))
    : [];
  return {
    fases,
    cortada: previa.cortada,
    tareas,
    manda,
    consignas,
    saltadas: actual,
    arranque: sigueElAnio(receta) ? { primera, propuesta, fases: receta.fases.map((f) => f.nombre) } : null,
  };
}

/** «Incubación 14 días → Fructificación», para la lista de recetas del paso «Cómo». */
export { resumenReceta };
