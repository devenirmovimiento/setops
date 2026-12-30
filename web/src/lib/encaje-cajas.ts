// Lo que cada caja ha conseguido, leído de la base, para saber si puede con una especie
// (src/lib/encaje.ts): sus horas resumidas (`lecturas_hora`) de los últimos 30 días y del mismo mes de
// otros años. Se lee para todas las cajas a la vez, con las mismas consultas sean dos o treinta, y se
// recuerda hasta la hora siguiente, que es cuando puede haber una hora nueva.
//
// No cuentan las horas en pausa o fuera de servicio (la caja no lo intentaba) ni, de cada variable, lo
// anterior al último cambio de las piezas que la mueven: con otro equipo era otra caja.

import type { DatabaseSync } from "node:sqlite";
import { fueraDeServicio } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { DIAS_ENCAJE, compararEncajes, encajar, type EncajeCaja, type EquipoClima, type HoraMedida, type HorasCaja } from "./encaje";
import type { Especie, FaseEspecie } from "./especies";
import { HORA_S, inicioHora } from "./historico";
import { faseDeEspecie } from "./limites-caja";
import type { MagnitudLimite } from "./limites-especie";
import { DIA_DESDE_POR_DEFECTO_MIN, NOCHE_DESDE_POR_DEFECTO_MIN } from "./perfiles";
import { equiposDeClima } from "./piezas-estacion";
import { vpd_kPa } from "./psicrometria";
import type { Receta } from "./recetas";
import { recolector } from "./recolector";
import { desfase, instanteLocal, partesLocales } from "./zona-horaria";

const DIA_S = 86_400;
/** Cuántos años atrás se mira el mismo mes. */
const ANIOS_ATRAS = 3;

interface Fila {
  estacion_id: number;
  hora: number;
  t: number | null;
  t_min: number;
  t_max: number;
  t_n: number;
  hr: number | null;
  hr_min: number;
  hr_max: number;
  hr_n: number;
  co2: number | null;
  co2_min: number;
  co2_max: number;
  co2_n: number;
  t_obj: number | null;
  t_banda: number | null;
  t_maxima: number | null;
  hr_obj: number | null;
  hr_banda: number | null;
  hr_maxima: number | null;
  co2_maximo: number | null;
}

/** De dónde a dónde se mira, en segundos Unix: los últimos 30 días y, de otros años, el mes de hoy. */
function periodos(ahora_s: number, zona: string): { desde: number; hasta: number }[] {
  const { anio, mes } = partesLocales(ahora_s, zona);
  const otros = Array.from({ length: ANIOS_ATRAS }, (_, i) => ({
    desde: instanteLocal(anio - i - 1, mes, 1, 0, zona),
    hasta: instanteLocal(anio - i - 1, mes + 1, 1, 0, zona),
  }));
  return [{ desde: inicioHora(ahora_s) - DIAS_ENCAJE * DIA_S, hasta: inicioHora(ahora_s) + HORA_S }, ...otros];
}

const FUNCIONES_DE: Record<MagnitudLimite, readonly string[]> = {
  temperatura: ["calor", "frio"],
  humedad: ["humedad", "secado", "extraccion"],
  vpd: ["calor", "frio", "humedad", "secado", "extraccion"],
  co2: ["extraccion", "co2"],
};

/** De cada caja y función, cuándo se montó o se quitó por última vez una salida suya. */
function cambiosDeEquipo(ids: string, desde: number, db: DatabaseSync): Map<string, number> {
  const filas = db
    .prepare("SELECT estacion_id, ts, elemento, antes, despues FROM composicion_cambios WHERE estacion_id IN (SELECT value FROM json_each(?)) AND ts >= ? ORDER BY ts")
    .all(ids, desde) as { estacion_id: number; ts: number; elemento: string; antes: string | null; despues: string | null }[];
  const DE_SIEMPRE: Record<string, string> = { atomizador_a: "humedad", atomizador_b: "humedad", ventilador: "extraccion", calentador: "calor" };
  const cambios = new Map<string, number>();
  for (const f of filas) {
    const [antes, despues] = [f.antes, f.despues].map((texto) => {
      const v = (texto ? JSON.parse(texto) : null) as { instalada?: unknown; funcion?: unknown } | null;
      return v && v.instalada === true ? String(v.funcion ?? DE_SIEMPRE[f.elemento] ?? "") : "";
    });
    if (antes === despues) continue;
    for (const funcion of [antes, despues]) if (funcion) cambios.set(`${f.estacion_id}|${funcion}`, f.ts);
  }
  return cambios;
}

/** De cada caja, los ratos en pausa o fuera de servicio dentro de los periodos. */
function ratosParada(ids: readonly number[], rangos: readonly { desde: number; hasta: number }[], db: DatabaseSync): Map<number, [number, number][]> {
  const filas = db
    .prepare(
      `SELECT e.estacion_id, e.ts, e.tipo, r.key AS rango
         FROM json_each(:rangos) r CROSS JOIN json_each(:ids) i CROSS JOIN eventos e
        WHERE e.estacion_id = i.value AND e.ts >= json_extract(r.value, '$.desde') AND e.ts < json_extract(r.value, '$.hasta')
          AND e.tipo IN ('pausa', 'pausa_fin', 'fuera_de_servicio', 'en_servicio')
        ORDER BY r.key, e.estacion_id, e.ts, e.id`,
    )
    .all({ rangos: JSON.stringify(rangos), ids: JSON.stringify(ids) }) as { estacion_id: number; ts: number; tipo: string; rango: number }[];
  const ratos = new Map<number, [number, number][]>();
  const poner = (id: number, desde: number, hasta: number) => ratos.set(id, [...(ratos.get(id) ?? []), [desde, hasta]]);
  const abiertos = new Map<string, { id: number; desde: number; hasta: number }>();
  const vistos = new Set<string>();
  for (const f of filas) {
    const { desde, hasta } = rangos[f.rango];
    const clave = `${f.rango}|${f.estacion_id}|${f.tipo.startsWith("pausa") ? "pausa" : "servicio"}`;
    if (f.tipo === "pausa" || f.tipo === "fuera_de_servicio") {
      if (!abiertos.has(clave)) abiertos.set(clave, { id: f.estacion_id, desde: f.ts, hasta });
    } else {
      const abierto = abiertos.get(clave);
      if (abierto) poner(f.estacion_id, abierto.desde, f.ts);
      // Acaba sin haber empezado aquí: venía de antes.
      else if (!vistos.has(clave)) poner(f.estacion_id, desde, f.ts);
      abiertos.delete(clave);
    }
    vistos.add(clave);
  }
  for (const a of abiertos.values()) poner(a.id, a.desde, a.hasta);
  // Fuera de servicio desde antes del periodo, sin ningún evento dentro.
  for (const id of ids) {
    if (fueraDeServicio(recolector().vivo(id)?.estado) && !vistos.has(`0|${id}|servicio`)) poner(id, rangos[0].desde, rangos[0].hasta);
  }
  return ratos;
}

function leerHoras(ids: readonly number[], ahora_s: number, zona: string, db: DatabaseSync): Map<number, HorasCaja> {
  const rangos = periodos(ahora_s, zona);
  const lista = JSON.stringify(ids);
  const filas = db
    .prepare(
      `SELECT h.estacion_id, h.hora,
              h.temperatura_c_media AS t, h.temperatura_c_min AS t_min, h.temperatura_c_max AS t_max, h.temperatura_c_n AS t_n,
              h.humedad_pct_media AS hr, h.humedad_pct_min AS hr_min, h.humedad_pct_max AS hr_max, h.humedad_pct_n AS hr_n,
              h.co2_ppm_media AS co2, h.co2_ppm_min AS co2_min, h.co2_ppm_max AS co2_max, h.co2_ppm_n AS co2_n,
              h.t_objetivo_c_media AS t_obj, h.t_banda_c_media AS t_banda, h.t_maxima_c_media AS t_maxima,
              h.hr_objetivo_pct_media AS hr_obj, h.hr_banda_pct_media AS hr_banda, h.hr_maxima_pct_media AS hr_maxima,
              h.co2_maximo_ppm_media AS co2_maximo
         FROM json_each(:rangos) r CROSS JOIN json_each(:ids) i CROSS JOIN lecturas_hora h
        WHERE h.estacion_id = i.value AND h.hora >= json_extract(r.value, '$.desde') AND h.hora < json_extract(r.value, '$.hasta')
        ORDER BY h.estacion_id, h.hora`,
    )
    .all({ rangos: JSON.stringify(rangos), ids: lista }) as unknown as Fila[];
  const cambios = cambiosDeEquipo(lista, Math.min(...rangos.map((r) => r.desde)), db);
  const paradas = ratosParada(ids, rangos, db);

  // El reloj local de cada hora, una vez: es lo mismo para todas las cajas.
  const reloj = new Map<number, { dia: number; noche: boolean }>();
  const localDe = (hora: number) => {
    let l = reloj.get(hora);
    if (!l) {
      const local = hora + desfase(hora, zona);
      const minuto = (((local % DIA_S) + DIA_S) % DIA_S) / 60;
      reloj.set(hora, (l = { dia: Math.floor(local / DIA_S), noche: minuto >= NOCHE_DESDE_POR_DEFECTO_MIN || minuto < DIA_DESDE_POR_DEFECTO_MIN }));
    }
    return l;
  };

  const cajas = new Map(ids.map((id) => [id, { temperatura: [], humedad: [], vpd: [], co2: [] } as Record<MagnitudLimite, HoraMedida[]>]));
  const desdeDe = new Map(
    ids.map((id) => [
      id,
      Object.fromEntries(
        Object.entries(FUNCIONES_DE).map(([m, funciones]) => [m, Math.max(0, ...funciones.map((f) => cambios.get(`${id}|${f}`) ?? 0))]),
      ) as Record<MagnitudLimite, number>,
    ]),
  );
  for (const f of filas) {
    if (paradas.get(f.estacion_id)?.some(([a, b]) => f.hora < b && f.hora + HORA_S > a)) continue;
    const caja = cajas.get(f.estacion_id)!;
    const desde = desdeDe.get(f.estacion_id)!;
    const l = localDe(f.hora);
    const poner = (m: MagnitudLimite, v: Omit<HoraMedida, "hora" | "dia" | "noche" | "dura_s">, n: number) => {
      if (n > 0 && f.hora >= desde[m]) caja[m].push({ hora: f.hora, ...l, ...v, dura_s: Math.min(HORA_S, n * 60) });
    };
    if (f.t !== null) poner("temperatura", { valor: f.t, min: f.t_min, max: f.t_max, objetivo: f.t_obj, banda: f.t_banda, maxima: f.t_maxima }, f.t_n);
    if (f.hr !== null) poner("humedad", { valor: f.hr, min: f.hr_min, max: f.hr_max, objetivo: f.hr_obj, banda: f.hr_banda, maxima: f.hr_maxima }, f.hr_n);
    if (f.co2 !== null) poner("co2", { valor: f.co2, min: f.co2_min, max: f.co2_max, objetivo: f.co2_maximo, banda: null, maxima: f.co2_maximo }, f.co2_n);
    // Del VPD por hora solo hay el de las medias de temperatura y humedad (src/lib/tiempo-en-rango-datos.ts).
    const vpd = vpd_kPa(f.t, f.hr);
    if (vpd !== null) {
      const pedido = (hr: number | null) => (f.t_obj === null || hr === null ? null : vpd_kPa(f.t_obj, hr));
      poner("vpd", { valor: vpd, min: vpd, max: vpd, objetivo: pedido(f.hr_obj), banda: null, maxima: pedido(f.hr_maxima) }, Math.min(f.t_n, f.hr_n));
    }
  }
  return cajas;
}

interface Recordado {
  clave: string;
  horas: Map<number, HorasCaja>;
  /** Los veredictos ya sacados de esas horas. */
  encajes: Map<string, EncajeCaja | null>;
}
const recordado = new WeakMap<DatabaseSync, Recordado>();

/** Olvida lo recordado: al restablecer el histórico (src/lib/restablecer.ts). */
export function olvidarEncaje(db: DatabaseSync = dbCompartida()): void {
  recordado.delete(db);
}

/** Cómo encaja cada caja con unas fases de una especie. Sin límites en esas fases, ninguna. */
export function encajeDeCajas(
  fases: readonly FaseEspecie[],
  estacionIds: readonly number[],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
  equipos: ReadonlyMap<number, EquipoClima> = equiposDeClima(estacionIds, db),
): Map<number, EncajeCaja> {
  const clave = JSON.stringify([inicioHora(ahora_s), zona, estacionIds]);
  let r = recordado.get(db);
  if (r?.clave !== clave) recordado.set(db, (r = { clave, horas: leerHoras(estacionIds, ahora_s, zona, db), encajes: new Map() }));
  // Solo lo que cuenta para el veredicto: el nombre va en la frase.
  const pide = JSON.stringify(fases.map((f) => [f.nombre, f.temperatura, f.temperatura_noche, f.humedad, f.vpd, f.co2, f.criticos]));
  const salida = new Map<number, EncajeCaja>();
  for (const id of estacionIds) {
    const equipo = equipos.get(id)!;
    const suya = `${id}|${JSON.stringify(equipo)}|${pide}`;
    let e = r.encajes.get(suya);
    if (e === undefined) r.encajes.set(suya, (e = encajar(fases, r.horas.get(id)!, equipo)));
    if (e) salida.set(id, e);
  }
  return salida;
}

/** Las fases de la especie que se pasan en la caja: todas, menos las que la receta pasa solo fuera de ella. */
export function fasesEnLaCaja(especie: Pick<Especie, "fases">, receta: Pick<Receta, "fases"> | null): FaseEspecie[] {
  const suyas = (fuera: boolean) =>
    new Set((receta?.fases ?? []).filter((f) => Boolean(f.fuera) === fuera).map((f) => faseDeEspecie(especie.fases, f.nombre, f.perfil)));
  const [dentro, soloFuera] = [suyas(false), suyas(true)];
  return especie.fases.filter((_, i) => !soloFuera.has(i) || dentro.has(i));
}

/** Las cajas por lo bien que encajan, con sitio las primeras; sin diferencias, en su orden de siempre. */
export function ordenarPorEncaje<C extends { id: number; libre?: boolean; faltas?: readonly unknown[] }>(cajas: readonly C[], encajes: ReadonlyMap<number, EncajeCaja>): C[] {
  if (encajes.size === 0) return [...cajas];
  return [...cajas].sort(
    (a, b) =>
      Number(b.libre ?? true) - Number(a.libre ?? true) ||
      compararEncajes(encajes.get(a.id), encajes.get(b.id)) ||
      (a.faltas?.length ?? 0) - (b.faltas?.length ?? 0),
  );
}
