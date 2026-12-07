// Actividad de los actuadores, agua y energía (src/lib/actividad.ts): lo que se lee de la
// base. Las filas por minuto de `lecturas` y, de lo que la retención ya borró, los resúmenes
// de `lecturas_hora`, con los mismos bordes que las estadísticas y los patrones: lo anterior
// a la hora de la primera fila por minuto que queda sale de las horas resumidas. El consumo
// de cada salida (`consumo_salidas`, migraciones 27 y 39) y el precio del kWh (`ajustes_web`) los
// pone la persona: la placa no los sabe. Las salidas añadidas salen de `actividad_salidas` (por
// minuto) y `actividad_salidas_hora` (lo resumido), con su función.

import type { DatabaseSync } from "node:sqlite";
import {
  calcularActividad,
  consumoVacio,
  duracionDelDeposito,
  esAtomizador,
  variableQuePide,
  piezasDeCultivo,
  repartirConsumo,
  type ConsumoCultivo,
  type ConsumoSalidas,
  type EstanciaCultivo,
  type FilaActividad,
  type PiezaCultivo,
  type ResumenActividad,
} from "./actividad";
import { idSalidaValido } from "./api-estacion/composicion";
import { IDS_ACTUADOR, esIdFijo, type FuncionSalida, type IdActuador } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import type { EstadoExplorador, Parametros, RangoExplorador, Ventana } from "./explorador";
import { resolverExplorador, type OpcionesExplorador } from "./explorador-datos";
import type { Cultivo } from "./cultivos";
import { inicioHora, leerAgregadosHora, primeraLecturaGuardada } from "./historico";
import { duracionDeposito } from "./mantenimiento";
import { zonaHoraria } from "./zona-horaria";

// --- Consumo de cada salida -----------------------------------------------------------------

/** Lo que gasta cada salida de una caja; lo que no está puesto, `null`. */
export function leerConsumo(estacionId: number, db: DatabaseSync = dbCompartida()): ConsumoSalidas {
  const consumo = consumoVacio();
  const filas = db
    .prepare("SELECT salida, potencia_w, caudal_ml_h FROM consumo_salidas WHERE estacion_id = ?")
    .all(estacionId) as { salida: string; potencia_w: number | null; caudal_ml_h: number | null }[];
  for (const f of filas) {
    if (!esIdFijo(f.salida) && !idSalidaValido(f.salida)) continue;
    consumo[f.salida] = { potencia_w: f.potencia_w, caudal_ml_h: f.caudal_ml_h };
  }
  return consumo;
}

/**
 * Guarda lo que gasta cada salida de una caja (todas las que vengan a la vez: las cuatro de
 * siempre y las añadidas que traiga `consumo`; las añadidas que no traiga no se tocan). El
 * caudal solo se guarda en los atomizadores (las añadidas, si su función es `humedad` según
 * `funciones`). Devuelve `false` si la estación ya no existe.
 */
export function guardarConsumo(
  estacionId: number,
  consumo: ConsumoSalidas,
  db: DatabaseSync = dbCompartida(),
  funciones: Partial<Record<string, FuncionSalida | null>> = {},
): boolean {
  if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) return false;
  const poner = db.prepare(
    `INSERT INTO consumo_salidas (estacion_id, salida, potencia_w, caudal_ml_h) VALUES (?, ?, ?, ?)
     ON CONFLICT (estacion_id, salida) DO UPDATE SET potencia_w = excluded.potencia_w, caudal_ml_h = excluded.caudal_ml_h`,
  );
  const quitar = db.prepare("DELETE FROM consumo_salidas WHERE estacion_id = ? AND salida = ?");
  db.exec("BEGIN");
  try {
    const ids = [...IDS_ACTUADOR, ...Object.keys(consumo).filter((id) => !esIdFijo(id) && idSalidaValido(id))];
    for (const id of ids) {
      const c = consumo[id];
      if (!c) continue;
      const { potencia_w } = c;
      const caudal_ml_h = esAtomizador(id, funciones[id]) ? c.caudal_ml_h : null;
      if (potencia_w === null && caudal_ml_h === null) quitar.run(estacionId, id);
      else poner.run(estacionId, id, potencia_w, caudal_ml_h);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  olvidarActividadEnCache(estacionId);
  return true;
}

/** Clave de `ajustes_web` con el precio del kWh (texto con el número). */
export const AJUSTE_PRECIO_KWH = "precio_kwh";

/** Precio del kWh puesto en /sistema, o `null`. */
export function leerPrecioKwh(db: DatabaseSync = dbCompartida()): number | null {
  // Directamente de `ajustes_web`: src/lib/informes.ts importa este módulo.
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_PRECIO_KWH) as { valor: string } | undefined;
  const valor = f === undefined ? NaN : Number(f.valor);
  return Number.isFinite(valor) && valor >= 0 ? valor : null;
}

/** Guarda el precio del kWh; `null` lo quita. */
export function guardarPrecioKwh(precio: number | null, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): void {
  if (precio === null) {
    db.prepare("DELETE FROM ajustes_web WHERE clave = ?").run(AJUSTE_PRECIO_KWH);
  } else {
    db.prepare(
      `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
    ).run(AJUSTE_PRECIO_KWH, String(precio), ahora_s);
  }
  olvidarActividadEnCache();
}

// --- Filas del histórico --------------------------------------------------------------------

const CERO = () => Object.fromEntries(IDS_ACTUADOR.map((id) => [id, 0])) as Record<IdActuador, number>;

/**
 * Las filas de una caja en `[desde_s, hasta_s)`: las de cada minuto que quedan y, antes de la
 * hora de la primera de ellas, las horas resumidas.
 */
export function filasActividad(estacionId: number, desde_s: number, hasta_s: number, db: DatabaseSync = dbCompartida()): FilaActividad[] {
  const desde = Math.floor(desde_s);
  const hasta = Math.max(desde, Math.floor(hasta_s));
  type Minuto = Record<IdActuador, number | null> & {
    t: number;
    ventilador_carga: number | null;
    pide_hr: number;
    pide_co2: number;
    pide_t: number;
  };
  const minutos = db
    .prepare(
      `SELECT ts AS t, atomizador_a, atomizador_b, ventilador, calentador, ventilador_carga,
              CASE WHEN humedad_pct < hr_objetivo_pct - hr_banda_pct THEN 1 ELSE 0 END AS pide_hr,
              CASE WHEN co2_ppm > co2_maximo_ppm THEN 1 ELSE 0 END AS pide_co2,
              CASE WHEN temperatura_c < t_objetivo_c - t_banda_c THEN 1 ELSE 0 END AS pide_t
         FROM (SELECT *, atomizador_a_on AS atomizador_a, atomizador_b_on AS atomizador_b,
                      ventilador_on AS ventilador, calentador_on AS calentador
                 FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ?)
        ORDER BY ts`,
    )
    .all(estacionId, desde, hasta) as unknown as Minuto[];
  // Las salidas añadidas de cada minuto, por su ts (el mismo que su fila de `lecturas`).
  type Extra = { ts: number; salida: string; funcion: FuncionSalida | null; fraccion: number; carga: number | null };
  const extrasPorMinuto = new Map<number, Extra[]>();
  for (const e of db
    .prepare("SELECT ts, salida, funcion, fraccion, carga FROM actividad_salidas WHERE estacion_id = ? AND ts >= ? AND ts < ? ORDER BY ts")
    .all(estacionId, desde, hasta) as unknown as Extra[]) {
    const lista = extrasPorMinuto.get(Number(e.ts)) ?? [];
    lista.push(e);
    extrasPorMinuto.set(Number(e.ts), lista);
  }
  const filas: FilaActividad[] = minutos.map((m) => {
    const on = Object.fromEntries(IDS_ACTUADOR.map((id) => [id, m[id]])) as FilaActividad["on"];
    const n = Object.fromEntries(IDS_ACTUADOR.map((id) => [id, on[id] === null ? 0 : 1])) as FilaActividad["n"];
    const pidePor = { hr: m.pide_hr, co2: m.pide_co2, t: m.pide_t };
    const pide: FilaActividad["pide"] = { atomizador_a: m.pide_hr, atomizador_b: m.pide_hr, ventilador: m.pide_co2, calentador: m.pide_t };
    let atomizadorAlguno = Math.max(on.atomizador_a ?? 0, on.atomizador_b ?? 0);
    const fila: FilaActividad = {
      t: Number(m.t),
      minuto: true,
      on,
      n,
      carga: m.ventilador_carga,
      cargaN: m.ventilador_carga === null ? 0 : 1,
      atomizadorAlguno,
      pide,
    };
    for (const e of extrasPorMinuto.get(Number(m.t)) ?? []) {
      on[e.salida] = e.fraccion;
      n[e.salida] = 1;
      (fila.funciones ??= {})[e.salida] = e.funcion;
      if (e.carga !== null) (fila.cargas ??= {})[e.salida] = { media: e.carga, n: 1 };
      const v = variableQuePide(e.funcion);
      pide[e.salida] = v === null ? 0 : pidePor[v];
      if (e.funcion === "humedad") atomizadorAlguno = Math.max(atomizadorAlguno, e.fraccion);
    }
    fila.atomizadorAlguno = atomizadorAlguno;
    return fila;
  });

  // Horas anteriores a la primera fila por minuto que queda: solo existen resumidas.
  const primera = primeraLecturaGuardada(estacionId, db);
  const topeHoras = inicioHora(primera === null ? hasta : Math.min(hasta, primera));
  const desdeHoras = inicioHora(desde);
  if (topeHoras > desdeHoras) {
    const num = (v: unknown) => (typeof v === "number" ? v : v === null || v === undefined ? null : Number(v));
    type ExtraHora = {
      hora: number;
      salida: string;
      funcion: FuncionSalida | null;
      fraccion_media: number | null;
      fraccion_n: number;
      carga_media: number | null;
      carga_n: number;
    };
    const extrasPorHora = new Map<number, ExtraHora[]>();
    for (const e of db
      .prepare("SELECT * FROM actividad_salidas_hora WHERE estacion_id = ? AND hora >= ? AND hora < ?")
      .all(estacionId, desdeHoras, topeHoras) as unknown as ExtraHora[]) {
      const lista = extrasPorHora.get(Number(e.hora)) ?? [];
      lista.push(e);
      extrasPorHora.set(Number(e.hora), lista);
    }
    for (const h of leerAgregadosHora(estacionId, desdeHoras, topeHoras, db)) {
      const on = Object.fromEntries(IDS_ACTUADOR.map((id) => [id, num(h[`${id}_on_media`])])) as FilaActividad["on"];
      const n = Object.fromEntries(IDS_ACTUADOR.map((id) => [id, Number(h[`${id}_on_n`] ?? 0)])) as FilaActividad["n"];
      const pide: FilaActividad["pide"] = CERO();
      const [hr, hrO, hrB] = [num(h.humedad_pct_media), num(h.hr_objetivo_pct_media), num(h.hr_banda_pct_media)];
      if (hr !== null && hrO !== null && hrB !== null && hr < hrO - hrB) {
        pide.atomizador_a = pide.atomizador_b = Number(h.humedad_pct_n ?? 0);
      }
      const [co2, co2M] = [num(h.co2_ppm_media), num(h.co2_maximo_ppm_media)];
      if (co2 !== null && co2M !== null && co2 > co2M) pide.ventilador = Number(h.co2_ppm_n ?? 0);
      const [t, tO, tB] = [num(h.temperatura_c_media), num(h.t_objetivo_c_media), num(h.t_banda_c_media)];
      if (t !== null && tO !== null && tB !== null && t < tO - tB) pide.calentador = Number(h.temperatura_c_n ?? 0);
      const pidePor = { hr: pide.atomizador_a, co2: pide.ventilador, t: pide.calentador };
      // Como el uso del mantenimiento (`horasDeActuador`): el mayor de los atomizadores en la hora.
      let atomizadorAlguno = Math.max((on.atomizador_a ?? 0) * n.atomizador_a, (on.atomizador_b ?? 0) * n.atomizador_b);
      const fila: FilaActividad = {
        t: Number(h.hora),
        minuto: false,
        on,
        n,
        carga: num(h.ventilador_carga_media),
        cargaN: Number(h.ventilador_carga_n ?? 0),
        atomizadorAlguno,
        pide,
      };
      for (const e of extrasPorHora.get(Number(h.hora)) ?? []) {
        const media = num(e.fraccion_media);
        const cuantos = Number(e.fraccion_n ?? 0);
        on[e.salida] = media;
        n[e.salida] = cuantos;
        (fila.funciones ??= {})[e.salida] = e.funcion;
        if (Number(e.carga_n ?? 0) > 0) (fila.cargas ??= {})[e.salida] = { media: num(e.carga_media), n: Number(e.carga_n) };
        const v = variableQuePide(e.funcion);
        pide[e.salida] = v === null ? 0 : pidePor[v];
        if (e.funcion === "humedad") atomizadorAlguno = Math.max(atomizadorAlguno, (media ?? 0) * cuantos);
      }
      fila.atomizadorAlguno = atomizadorAlguno;
      filas.push(fila);
    }
  }
  return filas;
}

// --- Una caja -------------------------------------------------------------------------------

export interface ActividadEstacion extends ResumenActividad {
  /** Lo que dura el depósito al ritmo del periodo, con el dato de Mantenimiento. */
  deposito: { horas: number; horasAlDia: number; dias: number } | null;
  /** Horas de atomizador que aguanta el depósito (Mantenimiento), aunque no haya ritmo con que dividirlas. */
  deposito_h: number | null;
}

export interface OpcionesDatosActividad {
  db?: DatabaseSync;
  zona?: string;
}

/** La actividad de una caja en `[desde_s, hasta_s)`, con su consumo y el precio del kWh. */
export function actividadEstacion(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  opciones: OpcionesDatosActividad = {},
): ActividadEstacion {
  return actividadDeTramos(estacionId, [{ desde_s, hasta_s }], { desde_s, hasta_s }, opciones);
}

/**
 * Lo mismo, contando solo unos ratos de la caja dentro de `periodo` (las estancias de un
 * cultivo, en el explorador): los días y los huecos son los del periodo entero.
 */
export function actividadDeTramos(
  estacionId: number,
  tramos: Ventana[],
  periodo: Ventana,
  opciones: OpcionesDatosActividad = {},
): ActividadEstacion {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const { desde_s, hasta_s } = periodo;
  const resumen = calcularActividad(
    tramos.flatMap((t) => filasActividad(estacionId, t.desde_s, t.hasta_s, db)),
    { desde_s, hasta_s, zona, consumo: leerConsumo(estacionId, db), precio_kwh: leerPrecioKwh(db) },
  );
  const deposito_h = duracionDeposito(estacionId, db);
  // Días con dato de los atomizadores: el mayor de todos (pueden faltar en una caja con uno solo).
  const conDato = Math.max(
    ...Object.entries(resumen.total.salidas)
      .filter(([id]) => esAtomizador(id, resumen.funciones[id]))
      .map(([, c]) => c?.con_dato_s ?? 0),
  );
  const ritmo = duracionDelDeposito(deposito_h, resumen.total.atomizador_alguno_s, conDato);
  return { ...resumen, deposito_h, deposito: ritmo && deposito_h !== null ? { horas: deposito_h, ...ritmo } : null };
}

/**
 * Caché de un minuto de `actividadEstacion` para el histórico de la estación, que se
 * refresca cada 5 s: el cálculo recorre todas las filas por minuto del periodo.
 */
const cache = new Map<string, { calculado_s: number; valor: ActividadEstacionConCultivos }>();
export const CACHE_ACTIVIDAD_S = 60;

/** La actividad de una caja con lo que le toca de ella a cada cultivo que pasó por ella en el periodo. */
export type ActividadEstacionConCultivos = ActividadEstacion & { cultivos: (ConsumoDeCultivo & { nombre: string })[] };

export function actividadEnCache(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  zona: string = zonaHoraria(),
): ActividadEstacionConCultivos {
  const clave = `${estacionId}:${hasta_s - desde_s}:${zona}`;
  const e = cache.get(clave);
  if (e && hasta_s >= e.calculado_s && hasta_s - e.calculado_s < CACHE_ACTIVIDAD_S) return e.valor;
  const valor = {
    ...actividadEstacion(estacionId, desde_s, hasta_s, { zona }),
    cultivos: consumoPorCultivo(estacionId, desde_s, hasta_s, { zona, ahora_s: hasta_s }),
  };
  cache.set(clave, { calculado_s: hasta_s, valor });
  for (const [k, v] of cache) if (hasta_s - v.calculado_s >= CACHE_ACTIVIDAD_S) cache.delete(k);
  return valor;
}

/** Olvida lo guardado de una estación (o de todas): al cambiar su consumo o el precio. */
export function olvidarActividadEnCache(estacionId?: number): void {
  if (estacionId === undefined) cache.clear();
  else for (const k of cache.keys()) if (k.startsWith(`${estacionId}:`)) cache.delete(k);
}

// --- Por cultivo ----------------------------------------------------------------------------

function estanciasDe(estacionIds: number[], db: DatabaseSync): EstanciaCultivo[] {
  if (estacionIds.length === 0) return [];
  return (
    db
      .prepare(
        `SELECT s.cultivo_id, s.estacion_id, s.desde, s.hasta FROM estancias s
          WHERE s.estacion_id IN (${estacionIds.map(() => "?").join(", ")})
          ORDER BY s.desde, s.id`,
      )
      .all(...estacionIds) as unknown as EstanciaCultivo[]
  ).map((e) => ({
    cultivo_id: Number(e.cultivo_id),
    estacion_id: Number(e.estacion_id),
    desde: Number(e.desde),
    hasta: e.hasta === null ? null : Number(e.hasta),
  }));
}

export interface ConsumoDeCultivo extends ConsumoCultivo {
  cultivo_id: number;
  piezas: PiezaCultivo[];
}

/**
 * Lo que le toca a un cultivo en `[desde_s, hasta_s)` (por defecto, toda su vida): en cada
 * rato, lo que gastó la caja en la que estaba, a partes iguales con los otros cultivos que
 * la compartían. Con `estacionId`, solo sus ratos en esa caja.
 */
export function consumoDeCultivo(
  cultivoId: number,
  opciones: OpcionesDatosActividad & { desde_s?: number; hasta_s?: number; ahora_s?: number; estacionId?: number } = {},
): ConsumoDeCultivo {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora_s = Math.floor(opciones.ahora_s ?? Date.now() / 1000);
  const propias = (
    db.prepare("SELECT DISTINCT estacion_id FROM estancias WHERE cultivo_id = ?").all(cultivoId) as { estacion_id: number }[]
  )
    .map((e) => Number(e.estacion_id))
    .filter((id) => opciones.estacionId === undefined || id === opciones.estacionId);
  const estancias = estanciasDe(propias, db);
  const piezas = piezasDeCultivo(cultivoId, estancias, opciones.desde_s ?? 0, opciones.hasta_s ?? ahora_s, ahora_s).filter(
    (p) => opciones.estacionId === undefined || p.estacion_id === opciones.estacionId,
  );
  const precio_kwh = leerPrecioKwh(db);
  const consumos = new Map<number, ConsumoSalidas>();
  const partes = piezas.map((pieza) => {
    if (!consumos.has(pieza.estacion_id)) consumos.set(pieza.estacion_id, leerConsumo(pieza.estacion_id, db));
    const total = calcularActividad(filasActividad(pieza.estacion_id, pieza.desde_s, pieza.hasta_s, db), {
      desde_s: pieza.desde_s,
      hasta_s: pieza.hasta_s,
      zona,
      consumo: consumos.get(pieza.estacion_id),
      precio_kwh,
    }).total;
    return { pieza, total };
  });
  return { cultivo_id: cultivoId, piezas, ...repartirConsumo(partes) };
}

/** Los cultivos que pasaron por una caja en `[desde_s, hasta_s)`, con lo que les toca de ella en ese periodo. */
export function consumoPorCultivo(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  opciones: OpcionesDatosActividad & { ahora_s?: number } = {},
): (ConsumoDeCultivo & { nombre: string })[] {
  const db = opciones.db ?? dbCompartida();
  const filas = db
    .prepare(
      `SELECT DISTINCT c.id, c.nombre FROM cultivos c JOIN estancias s ON s.cultivo_id = c.id
        WHERE s.estacion_id = ? AND s.desde < ? AND (s.hasta IS NULL OR s.hasta > ?)
        ORDER BY c.inicio, c.id`,
    )
    .all(estacionId, hasta_s, desde_s) as { id: number; nombre: string }[];
  return filas.map((c) => ({
    nombre: c.nombre,
    ...consumoDeCultivo(Number(c.id), { ...opciones, db, desde_s, hasta_s, estacionId }),
  }));
}

// --- Explorador de gráficas -----------------------------------------------------------------

export interface DatosActividadExplorador {
  estado: EstadoExplorador & { rango: RangoExplorador };
  estaciones: { id: number; nombre: string }[];
  cultivo: Cultivo | null;
  rango: Ventana;
  visible: Ventana;
  /** Una por caja: las elegidas, o las del cultivo (cada una durante su estancia). */
  cajas: { id: number; nombre: string; actividad: ActividadEstacion }[];
  /** Con un cultivo: lo que le toca de cada caja en lo visible, repartido. */
  consumoCultivo: ConsumoDeCultivo | null;
  avisos: string[];
}

/** Lo que el explorador (`/graficas?tipo=actividad`) necesita: la actividad de cada caja en lo visible. */
export function cargarActividadExplorador(
  parametros: Parametros | EstadoExplorador,
  opciones: OpcionesExplorador = {},
): DatosActividadExplorador {
  const r = resolverExplorador(parametros, opciones);
  const { db, zona, visible, cultivo } = r;
  const nombreDe = (id: number) => r.estaciones.find((e) => e.id === id)?.nombre ?? `Estación ${id}`;
  return {
    estado: r.estado,
    estaciones: r.estaciones,
    cultivo,
    rango: r.rango,
    visible,
    cajas: r.cajas.map((c) => ({ id: c.id, nombre: nombreDe(c.id), actividad: actividadDeTramos(c.id, c.tramos, visible, { db, zona }) })),
    consumoCultivo: cultivo
      ? consumoDeCultivo(cultivo.id, { db, zona, desde_s: visible.desde_s, hasta_s: visible.hasta_s, ahora_s: r.ahora_s })
      : null,
    avisos: r.avisos,
  };
}
