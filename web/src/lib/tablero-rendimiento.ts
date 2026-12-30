// Tablero de rendimiento y cosechas (/rendimiento): la vista de conjunto de todos los
// cultivos, para ver qué funciona mejor. Reúne lo que ya calcula cada cultivo
// (`rendimiento` de src/lib/cultivos.ts: oleadas, eficiencia, días hasta la primera
// cosecha) y el clima de su fructificación (src/lib/estadisticas.ts), y lo agrupa por
// especie, receta, caja, linaje o lote de origen (src/lib/genealogia.ts): lo último sirve
// para ver si una cepa o un proveedor rinden mejor o se contaminan más (los cerrados por
// contaminación, `cierre_motivo`), y si sale más caro el kilo (el coste de sus insumos por
// kilo cosechado, con la cuenta de src/lib/coste-cultivo.ts).
//
// Reglas para no engañar con pocos datos:
// - Las medias de un grupo (eficiencia, gramos por oleada, oleadas) son de sus cultivos
//   cerrados: los en curso aún no han dado todo. Los días hasta la primera cosecha cuentan
//   también los en curso que ya la tienen: esa cifra ya no cambia.
// - Con menos de `MINIMO_GRUPO` cultivos en la muestra, no hay media: se dice cuántos hay.
// - El coste por kilo del tablero es solo el de los insumos, leídos de golpe para todos los
//   cultivos: la energía estimada exige recorrer la actividad de cada caja cultivo a cultivo
//   (`consumoDeCultivo`), y eso es una consulta por cultivo. El resumen y el informe de un
//   cultivo la suman si hay precio del kWh; sin él, las dos cifras coinciden.
// - Las medias por oleada, las curvas y las cosechas en el tiempo son de lo pesado: lo que se
//   cuenta en unidades, manojos o bandejas se suma aparte, cada unidad por su lado.
// - La nube de clima y rendimiento es descriptiva: no hay ajuste ni significación.
// - La próxima oleada se estima solo con intervalos entre oleadas reales (de ese cultivo y
//   de los cerrados de su especie), como un rango del más corto al más largo.
//
// La caja de un cultivo, a efectos del tablero, es aquella en la que estaba en su primera
// cosecha (la que lo hizo fructificar); sin cosechas, aquella en la que está o se cerró.

import type { DatabaseSync } from "node:sqlite";
import { diasTranscurridos, leerFecha, listarCultivos, rendimientos, type CultivoConTotales, type Rendimiento } from "./cultivos";
import { buscarEspecie, type Especie } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { sumarUnidades, type TotalUnidad, type UnidadCosecha } from "./cosecha";
import { db as dbCompartida } from "./db";
import { estadisticasCultivo, fasesCultivo, FASE_INICIAL, VARIABLES_CLIMA, type VariableClima } from "./estadisticas";
import { costeCultivo, type CosteCultivo } from "./coste-cultivo";
import { linajes, type Linaje } from "./genealogia";
import { costesDeCultivos } from "./inventario";
import { normalizar, type ParametrosPagina } from "./tabla";
import { instanteLocal, partesLocales } from "./zona-horaria";
import type { ClaseFase } from "./clase-fase";
import { programacionesDeCultivos } from "./programaciones";
import { clasesPorNombre, listarRecetas } from "./recetas";
import { seCosecha, type TipoCultivo } from "./tipo-cultivo";

/** Por debajo de estos cultivos en la muestra, un grupo no da media. */
export const MINIMO_GRUPO = 3;
/** Curvas de cosecha acumulada que se dibujan como mucho (las de los cultivos más recientes). */
export const MAXIMO_CURVAS = 12;
/** Especies con su propio color en las cosechas apiladas; las demás van juntas. */
export const ESPECIES_APILADAS = 4;
/** Semanas que caben en la gráfica de cosechas en el tiempo; con más, va por meses. */
export const MAXIMO_SEMANAS = 78;
/** Con un rango de cosechas de hasta estos días, por defecto se agrupa por semanas. */
const DIAS_PARA_SEMANAS = 120;

export type Agrupacion = "especie" | "receta" | "caja" | "linaje" | "lote";
export const AGRUPACIONES: Record<Agrupacion, string> = {
  especie: "Por especie",
  receta: "Por receta",
  caja: "Por caja",
  linaje: "Por linaje",
  lote: "Por lote de origen",
};

export type Periodo = "semana" | "mes";

/** Valor del filtro de especie para los cultivos sin especie anotada. */
export const SIN_ESPECIE = "_sin";
export const NOMBRE_SIN_ESPECIE = "Sin especie";
export const NOMBRE_SIN_RECETA = "Sin receta";
export const NOMBRE_OTRAS_ESPECIES = "Otras especies";
export const NOMBRE_SIN_LOTE = "Sin lote externo";

export interface FiltrosRendimiento {
  /** `AAAA-MM-DD`, o `null` sin filtro. */
  desde: string | null;
  hasta: string | null;
  /** El nombre de la especie (común o como esté escrita), `SIN_ESPECIE`, o `null` sin filtro. */
  especie: string | null;
  /** Id de la caja, o `null`. */
  caja: number | null;
}

export interface PeticionRendimiento {
  filtros: FiltrosRendimiento;
  agrupar: Agrupacion;
  /** `null`: lo elige el tablero según el rango de las cosechas. */
  periodo: Periodo | null;
  /** Lo que se pidió y no se ha entendido (se ignora y se dice). */
  avisos: string[];
}

const texto = (v: string | string[] | undefined): string => (typeof v === "string" ? v.trim() : "");

/** Lee los filtros y las opciones del tablero de la URL. Lo que no vale se ignora con un aviso. */
export function leerPeticionRendimiento(parametros: ParametrosPagina, zona: string): PeticionRendimiento {
  const avisos: string[] = [];
  const fecha = (clave: "desde" | "hasta"): string | null => {
    const v = texto(parametros[clave]);
    if (!v) return null;
    if (Number.isNaN(leerFecha(v, zona))) {
      avisos.push(`«${v.slice(0, 20)}» no es una fecha: se ha quitado el filtro «${clave}».`);
      return null;
    }
    return v;
  };
  let desde = fecha("desde");
  let hasta = fecha("hasta");
  if (desde && hasta && desde > hasta) {
    [desde, hasta] = [hasta, desde];
    avisos.push("La fecha «desde» era posterior a «hasta»: se han cambiado de sitio.");
  }
  const especie = texto(parametros.especie) || null;
  const cajaPedida = texto(parametros.caja);
  let caja: number | null = null;
  if (cajaPedida) {
    if (/^\d{1,9}$/.test(cajaPedida)) caja = Number(cajaPedida);
    else avisos.push(`«${cajaPedida.slice(0, 20)}» no es una caja: se ha quitado ese filtro.`);
  }
  const agruparPedido = texto(parametros.agrupar);
  const agrupar: Agrupacion = Object.hasOwn(AGRUPACIONES, agruparPedido) ? (agruparPedido as Agrupacion) : "especie";
  const periodoPedido = texto(parametros.periodo);
  const periodo: Periodo | null = periodoPedido === "semana" || periodoPedido === "mes" ? periodoPedido : null;
  return { filtros: { desde, hasta, especie, caja }, agrupar, periodo, avisos };
}

/** Hay algún filtro puesto. */
export function hayFiltrosRendimiento(f: FiltrosRendimiento): boolean {
  return f.desde !== null || f.hasta !== null || f.especie !== null || f.caja !== null;
}

/** Los parámetros de la URL de una petición (lo que vale lo de por defecto no se escribe). */
export function parametrosRendimiento(p: Pick<PeticionRendimiento, "filtros" | "agrupar" | "periodo">): Record<string, string | undefined> {
  return {
    desde: p.filtros.desde ?? undefined,
    hasta: p.filtros.hasta ?? undefined,
    especie: p.filtros.especie ?? undefined,
    caja: p.filtros.caja === null ? undefined : String(p.filtros.caja),
    agrupar: p.agrupar === "especie" ? undefined : p.agrupar,
    periodo: p.periodo ?? undefined,
  };
}

/** Una cosecha anotada. */
export interface CosechaTablero {
  ts: number;
  peso_g: number | null;
  cantidad: number | null;
  unidad: UnidadCosecha | null;
  oleada: number | null;
}

/** Lo que el tablero sabe de cada cultivo. */
export interface FichaRendimiento {
  cultivo: CultivoConTotales;
  /** Su especie, con el nombre común si es del catálogo (`especieDe`). */
  especie: { clave: string; nombre: string };
  en_curso: boolean;
  /** La caja en la que estaba en su primera cosecha; sin cosechas, la suya. */
  caja: { id: number; nombre: string };
  rendimiento: Rendimiento;
  /** Oleadas con alguna cosecha (las «sin oleada» cuentan como una). */
  oleadas: number;
  /** Gramos por oleada, o `null` sin cosechas pesadas. */
  gramos_por_oleada: number | null;
  /** Anotaciones de incidencia. */
  incidencias: number;
  /** Lo que costaron sus insumos y por kilo cosechado (sin la energía: ver arriba). */
  coste: CosteCultivo;
  /** Sus cosechas, por fecha. */
  cosechas: CosechaTablero[];
  /** El primero de su cadena de origen (él mismo si no viene de otro) y el lote externo de éste. */
  linaje: Linaje;
}

/**
 * Clave y nombre de la especie de un cultivo, para filtrar y agrupar: el nombre común si es
 * del catálogo (el campo suele guardar el científico) y, si no, lo escrito.
 */
export function especieDe(
  c: Pick<CultivoConTotales, "especie">,
  catalogo: readonly Especie[],
): { clave: string; nombre: string } {
  const escrita = c.especie.trim();
  const e = buscarEspecie(escrita, catalogo)?.nombre ?? escrita;
  return e ? { clave: e, nombre: e } : { clave: SIN_ESPECIE, nombre: NOMBRE_SIN_ESPECIE };
}

interface FilaEstancia {
  cultivo_id: number;
  estacion_id: number;
  desde: number;
  hasta: number | null;
  nombre: string;
}

/**
 * Fichas de todos los cultivos que se cosechan, en curso y cerrados, del más reciente al más
 * antiguo. Las plantas de colección no entran: no tienen rendimiento (src/lib/tipo-cultivo.ts).
 * Pocas consultas para todos: las cosechas, las incidencias, los costes de los insumos y las
 * estancias de golpe.
 */
export function fichasRendimiento(
  zona: string,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): FichaRendimiento[] {
  const cultivos = listarCultivos({}, db)
    .filter((c) => seCosecha(c.tipo))
    .sort((a, b) => b.inicio - a.inicio || b.id - a.id);
  const cosechas = new Map<number, CosechaTablero[]>();
  for (const f of db
    .prepare(
      `SELECT cultivo_id, ts, peso_g, cantidad, unidad, oleada FROM anotaciones
        WHERE tipo = 'cosecha' AND borrada_en IS NULL ORDER BY ts, id`,
    )
    .all() as unknown as (CosechaTablero & { cultivo_id: number })[]) {
    const lista = cosechas.get(Number(f.cultivo_id)) ?? [];
    lista.push({ ts: Number(f.ts), peso_g: f.peso_g === null ? null : Number(f.peso_g), cantidad: f.cantidad, unidad: f.unidad, oleada: f.oleada === null ? null : Number(f.oleada) });
    cosechas.set(Number(f.cultivo_id), lista);
  }
  const incidencias = new Map(
    (
      db
        .prepare(
          `SELECT cultivo_id, COUNT(*) AS n FROM anotaciones
            WHERE tipo = 'incidencia' AND borrada_en IS NULL GROUP BY cultivo_id`,
        )
        .all() as { cultivo_id: number; n: number }[]
    ).map((f) => [Number(f.cultivo_id), Number(f.n)]),
  );
  const linajeDe = linajes(db);
  const catalogo = catalogoEspecies(db);
  const costes = costesDeCultivos(db);
  const estancias = new Map<number, FilaEstancia[]>();
  for (const f of db
    .prepare(
      `SELECT s.cultivo_id, s.estacion_id, s.desde, s.hasta, e.nombre
         FROM estancias s JOIN estaciones e ON e.id = s.estacion_id ORDER BY s.desde, s.id`,
    )
    .all() as unknown as FilaEstancia[]) {
    const lista = estancias.get(Number(f.cultivo_id)) ?? [];
    lista.push(f);
    estancias.set(Number(f.cultivo_id), lista);
  }

  const porCultivo = rendimientos(cultivos, zona, db, ahora_s);
  return cultivos.map((c) => {
    const r = porCultivo.get(c.id)!;
    const propias = cosechas.get(c.id) ?? [];
    const primera = propias[0]?.ts ?? null;
    let caja = { id: c.estacion_id, nombre: c.estacion_nombre };
    if (primera !== null) {
      const e = (estancias.get(c.id) ?? []).find(
        (s) => primera >= s.desde && (s.hasta === null || primera < s.hasta || (primera === s.hasta && c.fin === s.hasta)),
      );
      if (e) caja = { id: Number(e.estacion_id), nombre: e.nombre };
    }
    const oleadas = r.oleadas.length;
    return {
      cultivo: c,
      especie: especieDe(c, catalogo),
      en_curso: c.fin === null,
      caja,
      rendimiento: r,
      oleadas,
      gramos_por_oleada: oleadas > 0 && r.total_g > 0 ? r.total_g / oleadas : null,
      incidencias: incidencias.get(c.id) ?? 0,
      coste: costeCultivo({ insumos: costes.get(c.id) ?? { coste: null, incompleto: false }, energia: null, gramos: c.cosechado_g }),
      cosechas: propias,
      linaje: linajeDe.get(c.id) ?? { raiz: { id: c.id, nombre: c.nombre }, lote: null },
    };
  });
}

/** Intervalo `[desde_s, hasta_s)` de los filtros de fecha (días enteros en `zona`). */
export function intervaloFiltros(f: FiltrosRendimiento, zona: string): { desde_s: number; hasta_s: number } {
  const desde_s = f.desde ? leerFecha(f.desde, zona) : -Infinity;
  let hasta_s = Infinity;
  if (f.hasta) {
    const p = partesLocales(leerFecha(f.hasta, zona), zona);
    hasta_s = instanteLocal(p.anio, p.mes, p.dia + 1, 0, zona);
  }
  return { desde_s, hasta_s };
}

/**
 * La clave de la especie pedida. Un enlace guardado puede llevarla como está escrita en el
 * cultivo (el científico): pasa a su nombre común, el que sale en el desplegable.
 */
function especiePedida(fichas: readonly FichaRendimiento[], pedida: string | null): string | null {
  return fichas.find((f) => f.cultivo.especie.trim() === pedida)?.especie.clave ?? pedida;
}

/**
 * Los cultivos que pasan los filtros: los que estuvieron en marcha algún día del rango de
 * fechas (empezaron antes de que acabe y no se cerraron antes de que empiece), de la
 * especie y de la caja pedidas.
 */
export function filtrarFichas(
  fichas: readonly FichaRendimiento[],
  filtros: FiltrosRendimiento,
  zona: string,
  ahora_s: number,
): FichaRendimiento[] {
  const { desde_s, hasta_s } = intervaloFiltros(filtros, zona);
  const especie = especiePedida(fichas, filtros.especie);
  return fichas.filter(
    (f) =>
      f.cultivo.inicio < hasta_s &&
      (f.cultivo.fin ?? ahora_s) >= desde_s &&
      (especie === null || f.especie.clave === especie) &&
      (filtros.caja === null || f.caja.id === filtros.caja),
  );
}

/** Opciones de los desplegables de filtro: las especies y las cajas que hay en los cultivos. */
export function opcionesFiltros(fichas: readonly FichaRendimiento[]): {
  especies: { valor: string; texto: string }[];
  cajas: { valor: string; texto: string }[];
} {
  const especies = new Map<string, string>();
  const cajas = new Map<string, string>();
  for (const f of fichas) {
    const e = f.especie;
    especies.set(e.clave, e.nombre);
    cajas.set(String(f.caja.id), f.caja.nombre);
  }
  const orden = (a: { texto: string }, b: { texto: string }) => a.texto.localeCompare(b.texto, "es");
  return {
    especies: [...especies].map(([valor, texto]) => ({ valor, texto })).sort(orden),
    cajas: [...cajas].map(([valor, texto]) => ({ valor, texto })).sort(orden),
  };
}

/** Media de una muestra, o `null` si es demasiado pequeña. */
export interface Media {
  /** Cultivos en la muestra. */
  n: number;
  media: number | null;
}

export function media(valores: readonly number[], minimo = MINIMO_GRUPO): Media {
  const n = valores.length;
  return { n, media: n > 0 && n >= minimo ? valores.reduce((s, v) => s + v, 0) / n : null };
}

/** «2 cultivos: poco para comparar», o «sin datos». */
export function pocoParaComparar(n: number): string {
  if (n === 0) return "sin datos";
  return `${n} ${n === 1 ? "cultivo" : "cultivos"}: poco para comparar`;
}

export interface GrupoRendimiento {
  clave: string;
  nombre: string;
  cultivos: number;
  cerrados: number;
  /** De los cerrados con peso de sustrato. */
  eficiencia: Media;
  /** De los cerrados con alguna cosecha pesada. */
  gramos_por_oleada: Media;
  /** De los cerrados. */
  oleadas: Media;
  /** De todos los que ya tienen su primera cosecha. */
  dias_primera: Media;
  /** Cultivos con alguna incidencia anotada, sobre todos; `pct` a `null` con pocos. */
  incidencias: { con: number; n: number; pct: number | null };
  /** Coste de los insumos por kilo, de los cerrados con coste y alguna cosecha pesada. */
  coste_por_kg: Media;
  /** Cerrados por contaminación, sobre los cerrados; `pct` a `null` con pocos. */
  contaminados: { con: number; n: number; pct: number | null };
}

/** Porcentaje de `con` sobre `n`, o `null` con menos de `MINIMO_GRUPO`. */
function proporcion(con: number, n: number): { con: number; n: number; pct: number | null } {
  return { con, n, pct: n >= MINIMO_GRUPO ? (con / n) * 100 : null };
}

function claveGrupo(f: FichaRendimiento, por: Agrupacion): { clave: string; nombre: string } {
  if (por === "especie") return f.especie;
  if (por === "receta") {
    const r = f.cultivo.receta?.trim();
    return r ? { clave: r, nombre: r } : { clave: "_sin", nombre: NOMBRE_SIN_RECETA };
  }
  if (por === "linaje") return { clave: String(f.linaje.raiz.id), nombre: f.linaje.raiz.nombre };
  if (por === "lote") return f.linaje.lote ?? { clave: "_sin", nombre: NOMBRE_SIN_LOTE };
  return { clave: String(f.caja.id), nombre: f.caja.nombre };
}

/**
 * Los cultivos agrupados por especie, receta, caja, linaje (el primero de su cadena de
 * origen) o lote externo de origen, del grupo con más cultivos al que menos.
 */
export function agruparFichas(fichas: readonly FichaRendimiento[], por: Agrupacion): GrupoRendimiento[] {
  const grupos = new Map<string, { nombre: string; fichas: FichaRendimiento[] }>();
  for (const f of fichas) {
    const { clave, nombre } = claveGrupo(f, por);
    const g = grupos.get(clave) ?? { nombre, fichas: [] };
    g.fichas.push(f);
    grupos.set(clave, g);
  }
  return [...grupos]
    .map(([clave, { nombre, fichas: lista }]): GrupoRendimiento => {
      const cerrados = lista.filter((f) => !f.en_curso);
      const con = lista.filter((f) => f.incidencias > 0).length;
      const contaminados = cerrados.filter((f) => f.cultivo.cierre_motivo === "contaminado").length;
      return {
        clave,
        nombre,
        cultivos: lista.length,
        cerrados: cerrados.length,
        eficiencia: media(cerrados.flatMap((f) => (f.cultivo.eficiencia_pct === null ? [] : [f.cultivo.eficiencia_pct]))),
        gramos_por_oleada: media(cerrados.flatMap((f) => (f.gramos_por_oleada === null ? [] : [f.gramos_por_oleada]))),
        oleadas: media(cerrados.map((f) => f.oleadas)),
        dias_primera: media(lista.flatMap((f) => (f.rendimiento.dias_hasta_primera === null ? [] : [f.rendimiento.dias_hasta_primera]))),
        incidencias: proporcion(con, lista.length),
        coste_por_kg: media(cerrados.flatMap((f) => (f.coste.por_kg === null ? [] : [f.coste.por_kg]))),
        contaminados: proporcion(contaminados, cerrados.length),
      };
    })
    .sort((a, b) => b.cultivos - a.cultivos || a.nombre.localeCompare(b.nombre, "es"));
}

export interface Indicadores {
  /** Gramos cosechados en el mes y el año en curso (de los cultivos filtrados). */
  mes_g: number;
  anio_g: number;
  /** Lo contado en el mes y en el año, por unidad (src/lib/cosecha.ts). */
  mes_por_unidad: TotalUnidad[];
  anio_por_unidad: TotalUnidad[];
  /** «diciembre de 2026». */
  mes: string;
  anio: number;
  /** Eficiencia media de los cerrados con peso de sustrato (con uno ya hay media). */
  eficiencia: Media;
  cerrados: number;
  en_curso: number;
  /** Días medios hasta la primera cosecha de los que ya la tienen. */
  dias_primera: Media;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

export function indicadores(fichas: readonly FichaRendimiento[], zona: string, ahora_s: number): Indicadores {
  const hoy = partesLocales(ahora_s, zona);
  let mes_g = 0;
  let anio_g = 0;
  const delMes: CosechaTablero[] = [];
  const delAnio: CosechaTablero[] = [];
  for (const f of fichas) {
    for (const c of f.cosechas) {
      const p = partesLocales(c.ts, zona);
      if (p.anio !== hoy.anio) continue;
      delAnio.push(c);
      anio_g += c.peso_g ?? 0;
      if (p.mes !== hoy.mes) continue;
      delMes.push(c);
      mes_g += c.peso_g ?? 0;
    }
  }
  const cerrados = fichas.filter((f) => !f.en_curso);
  return {
    mes_g: Math.round(mes_g * 10) / 10,
    anio_g: Math.round(anio_g * 10) / 10,
    mes_por_unidad: sumarUnidades(delMes),
    anio_por_unidad: sumarUnidades(delAnio),
    mes: `${MESES[hoy.mes - 1]} de ${hoy.anio}`,
    anio: hoy.anio,
    eficiencia: media(cerrados.flatMap((f) => (f.cultivo.eficiencia_pct === null ? [] : [f.cultivo.eficiencia_pct])), 1),
    cerrados: cerrados.length,
    en_curso: fichas.length - cerrados.length,
    dias_primera: media(fichas.flatMap((f) => (f.rendimiento.dias_hasta_primera === null ? [] : [f.rendimiento.dias_hasta_primera])), 1),
  };
}

/** Gramos acumulados de un cultivo frente a días desde su inicio. */
export interface CurvaCosecha {
  id: number;
  nombre: string;
  especie: string;
  en_curso: boolean;
  /** Empieza en el día 0 con 0 g; luego un punto por día con cosecha pesada. */
  puntos: { dia: number; g: number }[];
  /** Días de cultivo hasta el cierre o hasta hoy: hasta dónde llega la línea. */
  dias: number;
}

/**
 * Curvas de cosecha acumulada de los cultivos con alguna cosecha pesada, como mucho
 * `MAXIMO_CURVAS` (los más recientes); `omitidas`, las que no caben.
 */
export function curvasCosecha(
  fichas: readonly FichaRendimiento[],
  zona: string,
  ahora_s: number,
): { curvas: CurvaCosecha[]; omitidas: number } {
  const con = fichas.filter((f) => f.cosechas.some((c) => c.peso_g !== null));
  const curvas = con.slice(0, MAXIMO_CURVAS).map((f): CurvaCosecha => {
    const puntos: { dia: number; g: number }[] = [{ dia: 0, g: 0 }];
    let acumulado = 0;
    for (const c of f.cosechas) {
      if (c.peso_g === null) continue;
      acumulado = Math.round((acumulado + c.peso_g) * 10) / 10;
      const dia = Math.max(0, diasTranscurridos(f.cultivo.inicio, c.ts, zona));
      const ultimo = puntos[puntos.length - 1];
      if (ultimo.dia === dia) ultimo.g = acumulado;
      else puntos.push({ dia, g: acumulado });
    }
    const dias = Math.max(puntos[puntos.length - 1].dia, diasTranscurridos(f.cultivo.inicio, f.cultivo.fin ?? ahora_s, zona));
    return { id: f.cultivo.id, nombre: f.cultivo.nombre, especie: f.cultivo.especie, en_curso: f.en_curso, puntos, dias };
  });
  return { curvas, omitidas: con.length - curvas.length };
}

export interface CuboCosechas {
  /** `AAAA-MM-DD` del lunes de la semana, o `AAAA-MM` del mes. */
  clave: string;
  /** Segundos Unix del inicio del periodo en `zona`. */
  desde_s: number;
  /** «7 dic» (semana del lunes 7) o «dic 2026». */
  etiqueta: string;
  /** Gramos de cada especie de `especies`, en el mismo orden. */
  por_especie: number[];
  total: number;
}

export interface CosechasEnElTiempo {
  periodo: Periodo;
  /** El periodo lo eligió el tablero (no venía en la URL o no cabía). */
  automatico: boolean;
  /** Se pidieron semanas y eran demasiadas: va por meses. */
  forzado: boolean;
  /** Nombres de las series apiladas, de abajo arriba; «Otras especies» al final si hace falta. */
  especies: string[];
  /** Todos los periodos del primero al último con cosecha, también los vacíos. */
  cubos: CuboCosechas[];
}

/** Primer día del periodo que contiene `t_s`, como fecha local. */
function inicioPeriodo(t_s: number, periodo: Periodo, zona: string): { anio: number; mes: number; dia: number } {
  const p = partesLocales(t_s, zona);
  if (periodo === "mes") return { anio: p.anio, mes: p.mes, dia: 1 };
  // Semanas de lunes a domingo.
  const dow = new Date(Date.UTC(p.anio, p.mes - 1, p.dia)).getUTCDay();
  const lunes = new Date(Date.UTC(p.anio, p.mes - 1, p.dia - ((dow + 6) % 7)));
  return { anio: lunes.getUTCFullYear(), mes: lunes.getUTCMonth() + 1, dia: lunes.getUTCDate() };
}

function siguientePeriodo(d: { anio: number; mes: number; dia: number }, periodo: Periodo) {
  const f = periodo === "mes" ? new Date(Date.UTC(d.anio, d.mes, 1)) : new Date(Date.UTC(d.anio, d.mes - 1, d.dia + 7));
  return { anio: f.getUTCFullYear(), mes: f.getUTCMonth() + 1, dia: f.getUTCDate() };
}

const dos = (n: number) => String(n).padStart(2, "0");

/**
 * Gramos cosechados por semana o por mes, apilados por especie, de las cosechas pesadas
 * de los cultivos filtrados que caen en el rango de fechas. `null` si no hay ninguna.
 */
export function cosechasEnElTiempo(
  fichas: readonly FichaRendimiento[],
  filtros: FiltrosRendimiento,
  pedido: Periodo | null,
  zona: string,
): CosechasEnElTiempo | null {
  const { desde_s, hasta_s } = intervaloFiltros(filtros, zona);
  const cosechas = fichas.flatMap((f) =>
    f.cosechas
      .filter((c) => c.peso_g !== null && c.ts >= desde_s && c.ts < hasta_s)
      .map((c) => ({ ts: c.ts, g: c.peso_g as number, especie: f.especie.nombre })),
  );
  if (cosechas.length === 0) return null;
  const primera = Math.min(...cosechas.map((c) => c.ts));
  const ultima = Math.max(...cosechas.map((c) => c.ts));

  let periodo: Periodo = pedido ?? (diasTranscurridos(primera, ultima, zona) <= DIAS_PARA_SEMANAS ? "semana" : "mes");
  let forzado = false;
  if (periodo === "semana" && diasTranscurridos(primera, ultima, zona) / 7 + 1 > MAXIMO_SEMANAS) {
    periodo = "mes";
    forzado = true;
  }

  // Las especies que más han dado tienen su propio color; las demás, juntas.
  const totales = new Map<string, number>();
  for (const c of cosechas) totales.set(c.especie, (totales.get(c.especie) ?? 0) + c.g);
  const ordenadas = [...totales].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([e]) => e);
  const propias = ordenadas.length > ESPECIES_APILADAS ? ordenadas.slice(0, ESPECIES_APILADAS - 1) : ordenadas;
  const especies = ordenadas.length > propias.length ? [...propias, NOMBRE_OTRAS_ESPECIES] : propias;
  const serie = (e: string) => (propias.includes(e) ? propias.indexOf(e) : especies.length - 1);

  const clave = (d: { anio: number; mes: number; dia: number }) =>
    periodo === "mes" ? `${d.anio}-${dos(d.mes)}` : `${d.anio}-${dos(d.mes)}-${dos(d.dia)}`;
  const cubos: CuboCosechas[] = [];
  const indice = new Map<string, CuboCosechas>();
  const fin = clave(inicioPeriodo(ultima, periodo, zona));
  for (let d = inicioPeriodo(primera, periodo, zona); ; d = siguientePeriodo(d, periodo)) {
    const cubo: CuboCosechas = {
      clave: clave(d),
      desde_s: instanteLocal(d.anio, d.mes, d.dia, 0, zona),
      etiqueta: periodo === "mes" ? `${MESES_CORTOS[d.mes - 1]} ${d.anio}` : `${d.dia} ${MESES_CORTOS[d.mes - 1]}`,
      por_especie: especies.map(() => 0),
      total: 0,
    };
    cubos.push(cubo);
    indice.set(cubo.clave, cubo);
    if (cubo.clave === fin) break;
  }
  for (const c of cosechas) {
    const cubo = indice.get(clave(inicioPeriodo(c.ts, periodo, zona)))!;
    cubo.por_especie[serie(c.especie)] += c.g;
    cubo.total += c.g;
  }
  for (const c of cubos) {
    c.por_especie = c.por_especie.map((g) => Math.round(g * 10) / 10);
    c.total = Math.round(c.total * 10) / 10;
  }
  return { periodo, automatico: pedido === null || forzado, forzado, especies, cubos };
}

/** De dónde sale el tramo de fructificación de un cultivo. */
export type OrigenFructificacion =
  /** Las fases de clase «producción» de su receta. */
  | { tipo: "fase"; fase: string }
  /** Sin esa fase: la fase en la que llegó la primera cosecha, hasta el cierre. */
  | { tipo: "primera-cosecha"; fase: string }
  /** Sin cambios de fase: todo el cultivo. */
  | { tipo: "todo" };

export interface PuntoClima {
  id: number;
  nombre: string;
  especie: string;
  eficiencia_pct: number;
  desde_s: number;
  hasta_s: number;
  origen: OrigenFructificacion;
  /** Porcentaje del tiempo en consigna de cada magnitud (CO₂: bajo el máximo), o `null`. */
  en_consigna: Record<VariableClima, number | null>;
  /** La retención borró las lecturas por minuto de parte del tramo: sin tiempo en consigna. */
  recortado: boolean;
}

/**
 * El tramo de fructificación de un cultivo cerrado: las fases de clase «producción» de su
 * receta (`claseDe`, por el nombre con que quedaron en el diario; de la primera a la última); si no hay, la fase en la que llegó su primera
 * cosecha hasta el cierre; sin cambios de fase, todo el cultivo. `null` si no hay ni esa
 * fase ni cosechas.
 */
export function tramoFructificacion(
  cultivo: Pick<CultivoConTotales, "inicio" | "fin">,
  anotaciones: { id: number; ts: number; tipo: "fase"; texto: string }[],
  primeraCosecha: number | null,
  ahora_s: number,
  claseDe: (nombre: string) => ClaseFase | null = () => null,
): { desde_s: number; hasta_s: number; origen: OrigenFructificacion } | null {
  const fases = fasesCultivo(cultivo, anotaciones, ahora_s);
  if (fases.length === 0) return null;
  const fructificacion = fases.filter((f) => claseDe(f.nombre) === "produccion");
  if (fructificacion.length > 0) {
    return {
      desde_s: fructificacion[0].desde_s,
      hasta_s: fructificacion[fructificacion.length - 1].hasta_s,
      origen: { tipo: "fase", fase: fructificacion[0].nombre },
    };
  }
  if (primeraCosecha === null) return null;
  const fin = fases[fases.length - 1].hasta_s;
  if (fases.length === 1) return { desde_s: fases[0].desde_s, hasta_s: fin, origen: { tipo: "todo" } };
  const fase = fases.filter((f) => f.desde_s <= primeraCosecha).at(-1) ?? fases[0];
  return {
    desde_s: fase.desde_s,
    hasta_s: fin,
    origen: fase.nombre === FASE_INICIAL ? { tipo: "todo" } : { tipo: "primera-cosecha", fase: fase.nombre },
  };
}

/**
 * Eficiencia frente al tiempo en consigna durante la fructificación, para los cultivos
 * cerrados con peso de sustrato. Descriptivo: un punto por cultivo, nada más.
 */
export function climaYRendimiento(
  fichas: readonly FichaRendimiento[],
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): PuntoClima[] {
  const cerrados = fichas.filter((f) => !f.en_curso && f.cultivo.eficiencia_pct !== null);
  if (cerrados.length === 0) return [];
  const fasesDe = db.prepare(
    "SELECT id, ts, tipo, texto FROM anotaciones WHERE cultivo_id = ? AND tipo = 'fase' AND borrada_en IS NULL ORDER BY ts, id",
  );
  const recetas = listarRecetas(db);
  const programaciones = programacionesDeCultivos(
    cerrados.map((f) => f.cultivo.id),
    db,
  );
  return cerrados.flatMap((f): PuntoClima[] => {
    const anotaciones = fasesDe.all(f.cultivo.id) as unknown as { id: number; ts: number; tipo: "fase"; texto: string }[];
    const claseDe = clasesPorNombre(f.cultivo, programaciones.get(f.cultivo.id) ?? [], recetas);
    const tramo = tramoFructificacion(f.cultivo, anotaciones, f.cosechas[0]?.ts ?? null, ahora_s, claseDe);
    if (!tramo) return [];
    const e = estadisticasCultivo(f.cultivo, tramo.desde_s, tramo.hasta_s, db);
    return [
      {
        id: f.cultivo.id,
        nombre: f.cultivo.nombre,
        especie: f.cultivo.especie,
        eficiencia_pct: f.cultivo.eficiencia_pct as number,
        ...tramo,
        en_consigna: Object.fromEntries(VARIABLES_CLIMA.map((v) => [v, e[v].en_consigna_pct])) as Record<VariableClima, number | null>,
        recortado: e.recortado,
      },
    ];
  });
}

export interface EstimacionOleada {
  id: number;
  nombre: string;
  especie: string;
  /** Tipo del cultivo: con él se nombra la tanda que se espera («oleada», «corte»). */
  tipo: TipoCultivo;
  /** La última oleada numerada y el día de su primera cosecha. */
  ultima_oleada: number;
  ultima_desde_s: number;
  /** Días desde esa primera cosecha hasta hoy. */
  dias_desde_ultima: number;
  /** `null`: no hay intervalos en los que basarse. */
  base: {
    /** Días entre oleadas de este cultivo. */
    propios: number[];
    /** Días entre oleadas de los cultivos cerrados de su especie. */
    ajenos: number[];
    /** Cuántos cultivos cerrados aportan a `ajenos`. */
    cultivos_ajenos: number;
    minimo: number;
    maximo: number;
    /** Mediana de todos los intervalos. */
    tipico: number;
    /** Segundos Unix de los días del rango: primero y último en que se espera. */
    desde_s: number;
    hasta_s: number;
    /** Hoy, frente al rango. */
    estado: "por-venir" | "en-rango" | "pasada";
  } | null;
}

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const intervalos = (r: Rendimiento) => r.oleadas.flatMap((o) => (o.dias_desde_anterior === null ? [] : [o.dias_desde_anterior]));

/**
 * Para los cultivos en curso (de `enCurso`) con alguna oleada numerada: cuándo vendría la
 * siguiente, del intervalo más corto al más largo entre oleadas de ese cultivo y de los
 * cultivos cerrados de su misma especie (de `todas`, sin filtrar). Sin intervalos, sin
 * estimación.
 */
export function proximasOleadas(
  enCurso: readonly FichaRendimiento[],
  todas: readonly FichaRendimiento[],
  zona: string,
  ahora_s: number,
): EstimacionOleada[] {
  return enCurso.flatMap((f): EstimacionOleada[] => {
    if (!f.en_curso || f.rendimiento.ultima_oleada === null) return [];
    const ultima = f.rendimiento.oleadas.find((o) => o.oleada === f.rendimiento.ultima_oleada)!;
    const especie = f.especie.clave === SIN_ESPECIE ? "" : normalizar(f.especie.nombre);
    const hermanos = especie
      ? todas.filter((o) => !o.en_curso && o.cultivo.id !== f.cultivo.id && normalizar(o.especie.nombre) === especie)
      : [];
    const propios = intervalos(f.rendimiento);
    const porHermano = hermanos.map((h) => intervalos(h.rendimiento)).filter((l) => l.length > 0);
    const ajenos = porHermano.flat();
    const todos = [...propios, ...ajenos];
    const dias_desde_ultima = diasTranscurridos(ultima.primera, ahora_s, zona);
    const base = (() => {
      if (todos.length === 0) return null;
      const minimo = Math.min(...todos);
      const maximo = Math.max(...todos);
      const p = partesLocales(ultima.primera, zona);
      return {
        propios,
        ajenos,
        cultivos_ajenos: porHermano.length,
        minimo,
        maximo,
        tipico: mediana(todos),
        desde_s: instanteLocal(p.anio, p.mes, p.dia + minimo, 0, zona),
        hasta_s: instanteLocal(p.anio, p.mes, p.dia + maximo, 0, zona),
        estado: dias_desde_ultima < minimo ? ("por-venir" as const) : dias_desde_ultima <= maximo ? ("en-rango" as const) : ("pasada" as const),
      };
    })();
    return [
      {
        id: f.cultivo.id,
        nombre: f.cultivo.nombre,
        especie: f.especie.clave === SIN_ESPECIE ? "" : f.especie.nombre,
        tipo: f.cultivo.tipo,
        ultima_oleada: ultima.oleada as number,
        ultima_desde_s: ultima.primera,
        dias_desde_ultima,
        base,
      },
    ];
  });
}

/** Todo lo del tablero para una petición. */
export interface Tablero {
  peticion: PeticionRendimiento;
  /** Cultivos que hay en total, sin filtrar. */
  total: number;
  fichas: FichaRendimiento[];
  opciones: ReturnType<typeof opcionesFiltros>;
  indicadores: Indicadores;
  grupos: GrupoRendimiento[];
  curvas: ReturnType<typeof curvasCosecha>;
  tiempo: CosechasEnElTiempo | null;
  clima: PuntoClima[];
  proximas: EstimacionOleada[];
}

export function tableroRendimiento(
  peticion: PeticionRendimiento,
  zona: string,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): Tablero {
  const todas = fichasRendimiento(zona, ahora_s, db);
  const filtros = { ...peticion.filtros, especie: especiePedida(todas, peticion.filtros.especie) };
  const fichas = filtrarFichas(todas, filtros, zona, ahora_s);
  return {
    peticion: { ...peticion, filtros },
    total: todas.length,
    fichas,
    opciones: opcionesFiltros(todas),
    indicadores: indicadores(fichas, zona, ahora_s),
    grupos: agruparFichas(fichas, peticion.agrupar),
    curvas: curvasCosecha(fichas, zona, ahora_s),
    tiempo: cosechasEnElTiempo(fichas, filtros, peticion.periodo, zona),
    clima: climaYRendimiento(fichas, ahora_s, db),
    proximas: proximasOleadas(fichas, todas, zona, ahora_s),
  };
}
