// La luz diaria (DLI, src/lib/dli.ts) que se lee de la base: lo que la persona dice de cada lámpara
// (`luz_lamparas`), el DLI de cada día de una caja y la serie de las gráficas.
//
// No se guarda ningún DLI: sale de los lux y de la actividad de las luces, así que poner o corregir
// el dato de una lámpara vale también hacia atrás. Los días recientes se suman por minutos; los de
// antes de `DIAS_POR_MINUTOS`, o los que la retención ya ha borrado, con el resumen de cada hora.

import type { DatabaseSync } from "node:sqlite";
import { luzDeSalida } from "./api-estacion/funciones";
import { salidasInstaladas } from "./api-estacion/salidas";
import type { EstadoEstacion, FuncionesEstacion } from "./api-estacion/tipos";
import { fotoVista } from "./composicion";
import { db as dbCompartida } from "./db";
import {
  DIAS_FUERA_AVISO,
  ayudaDelHorario,
  dliDelDia,
  esTipoLampara,
  factorDe,
  ladoDelDia,
  rachaFuera,
  type DiaDli,
  type Lampara,
  type Lamparas,
  type RatoDeLuz,
} from "./dli";
import type { Especie, Rango } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { ultimoEventoDeServicio } from "./eventos";
import type { PuntoHistorico } from "./historico";
import { enSuFaseDesde, luzPedidaEnCaja, type LuzPedida } from "./limites-caja";
import { LUX_CON_LUZ } from "./luz-medida";
import { inicioDelDia, sumarDias } from "./tareas";

// ------------------------------------------------------------ lo que se sabe de cada lámpara

interface FilaLampara {
  salida: string;
  medida_lux: number | null;
  medida_ppfd: number | null;
  tipo: string | null;
  ppfd_100: number | null;
}

export function leerLamparas(estacionId: number, db: DatabaseSync = dbCompartida()): Lamparas {
  const filas = db
    .prepare("SELECT salida, medida_lux, medida_ppfd, tipo, ppfd_100 FROM luz_lamparas WHERE estacion_id = ? ORDER BY salida")
    .all(estacionId) as unknown as FilaLampara[];
  return Object.fromEntries(
    filas.map((f): [string, Lampara] => [
      f.salida,
      {
        medida: f.medida_lux !== null && f.medida_ppfd !== null ? { lux: f.medida_lux, ppfd: f.medida_ppfd } : null,
        tipo: esTipoLampara(f.tipo) ? f.tipo : null,
        ppfd_100: f.ppfd_100,
      },
    ]),
  );
}

/** Guarda lo de esas lámparas (una sin nada se borra); las que no se nombran no se tocan. `false` si no existe la caja. */
export function guardarLamparas(estacionId: number, lamparas: Lamparas, db: DatabaseSync = dbCompartida()): boolean {
  if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(estacionId)) return false;
  const poner = db.prepare(
    `INSERT INTO luz_lamparas (estacion_id, salida, medida_lux, medida_ppfd, tipo, ppfd_100) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (estacion_id, salida) DO UPDATE SET medida_lux = excluded.medida_lux, medida_ppfd = excluded.medida_ppfd,
       tipo = excluded.tipo, ppfd_100 = excluded.ppfd_100`,
  );
  const quitar = db.prepare("DELETE FROM luz_lamparas WHERE estacion_id = ? AND salida = ?");
  db.exec("SAVEPOINT lamparas");
  try {
    for (const [salida, l] of Object.entries(lamparas)) {
      if (l.medida || l.tipo || l.ppfd_100 !== null) poner.run(estacionId, salida, l.medida?.lux ?? null, l.medida?.ppfd ?? null, l.tipo, l.ppfd_100);
      else quitar.run(estacionId, salida);
    }
    db.exec("RELEASE lamparas");
  } catch (e) {
    db.exec("ROLLBACK TO lamparas; RELEASE lamparas");
    throw e;
  }
  return true;
}

/** Qué falta para poder estimar el DLI de una caja con esas luces; `null` si no falta nada. */
export interface FaltaDli {
  /** `factor`: lleva sensor de luz; `ppfd`: no lo lleva y hace falta lo que da cada una al 100 %; `mezcla`: factores distintos y sin PPFD para repartir. */
  que: "factor" | "ppfd" | "mezcla";
  luces: string[];
}

export function faltaParaDli(luces: readonly string[], lamparas: Lamparas, conSensor: boolean): FaltaDli | null {
  const sinPpfd = luces.filter((id) => (lamparas[id]?.ppfd_100 ?? null) === null);
  if (sinPpfd.length === 0) return null;
  if (!conSensor) return { que: "ppfd", luces: sinPpfd };
  const sinFactor = luces.filter((id) => factorDe(lamparas[id]) === null);
  if (sinFactor.length > 0) return { que: "factor", luces: sinFactor };
  const factores = luces.map((id) => factorDe(lamparas[id])!);
  return factores.some((f) => Math.abs(f - factores[0]) >= 1e-9) ? { que: "mezcla", luces: sinPpfd } : null;
}

/** Los ids de las luces que lleva montadas una caja. */
export function lucesDeCaja(estado: Pick<EstadoEstacion, "actuadores"> | null | undefined): string[] {
  return estado ? salidasInstaladas(estado).filter((s) => s.funcion === "luz").map((s) => s.id) : [];
}

// ------------------------------------------------------------ el DLI de cada día

/** Días hacia atrás que se suman por minutos; más allá bastan los resúmenes por hora. */
const DIAS_POR_MINUTOS = 35;
const CADUCA_CERRADO_S = 600;
const CADUCA_HOY_S = 60;
const MAXIMO_EN_CACHE = 5000;

/** El umbral de «hay luz» de las alertas (`SETOPS_ALERTA_LUZ_LUX`). */
function umbralLux(): number {
  const v = Number(process.env.SETOPS_ALERTA_LUZ_LUX?.trim().replace(",", ".") || NaN);
  return v >= 1 ? v : LUX_CON_LUZ;
}

interface FilaRato {
  t: number;
  lux: number | null;
  minutosLux: number;
  salida: string | null;
  fraccion: number | null;
  carga: number | null;
  minutosLuces: number | null;
}

/** Una fila por rato y luz → un rato con todas sus luces. */
function* ratosDe(filas: Iterable<FilaRato>): Generator<RatoDeLuz> {
  let t: number | null = null;
  let rato: (RatoDeLuz & { luces: { id: string; carga: number; fraccion: number }[] }) | null = null;
  for (const f of filas) {
    if (f.t !== t || rato === null) {
      if (rato) yield rato;
      t = f.t;
      rato = { lux: f.lux, minutosLux: f.minutosLux, luces: [], minutosLuces: 0 };
    }
    if (f.salida === null || f.fraccion === null) continue;
    rato.luces.push({ id: f.salida, fraccion: f.fraccion, carga: f.carga ?? f.fraccion });
    rato.minutosLuces = Math.max(rato.minutosLuces, f.minutosLuces ?? 0);
  }
  if (rato) yield rato;
}

const SQL_MINUTOS = `
  SELECT l.ts AS t, l.luz_lux AS lux, 1 AS minutosLux, s.salida, s.fraccion, s.carga, 1 AS minutosLuces
    FROM lecturas l LEFT JOIN actividad_salidas s ON s.estacion_id = l.estacion_id AND s.ts = l.ts AND s.funcion = 'luz'
   WHERE l.estacion_id = ? AND l.ts >= ? AND l.ts < ? ORDER BY l.ts`;
const SQL_HORAS = `
  SELECT l.hora AS t, l.luz_lux_media AS lux, l.luz_lux_n AS minutosLux, s.salida, s.fraccion_media AS fraccion,
         s.carga_media AS carga, s.fraccion_n AS minutosLuces
    FROM lecturas_hora l LEFT JOIN actividad_salidas_hora s ON s.estacion_id = l.estacion_id AND s.hora = l.hora AND s.funcion = 'luz'
   WHERE l.estacion_id = ? AND l.hora >= ? AND l.hora < ? ORDER BY l.hora`;

const cache = new WeakMap<DatabaseSync, Map<string, { en_s: number; cerrado: boolean; valor: DiaDli | null }>>();

function calcularDia(estacionId: number, dia: number, fin: number, ahora_s: number, lamparas: Lamparas, umbral_lux: number, db: DatabaseSync): DiaDli | null {
  const enCurso = fin > ahora_s;
  const datos = { dia, esperados_min: Math.floor((Math.min(fin, ahora_s) - dia) / 60), enCurso, umbral_lux };
  const con = (sql: string) => dliDelDia(ratosDe(db.prepare(sql).iterate(estacionId, dia, Math.min(fin, ahora_s + 1)) as Iterable<unknown> as Iterable<FilaRato>), lamparas, datos);
  const [primero, segundo] = ahora_s - dia > DIAS_POR_MINUTOS * 86_400 ? [SQL_HORAS, SQL_MINUTOS] : [SQL_MINUTOS, SQL_HORAS];
  const uno = con(primero);
  // Sin huecos no hay nada que mirar en los otros; hoy no tiene todas sus horas resumidas.
  if (enCurso || (uno && !uno.incompleto)) return uno;
  const otro = con(segundo);
  return otro && (!uno || !otro.incompleto) ? otro : uno;
}

/**
 * El DLI de cada día de una caja, desde el de `desde_s` hasta el de `hasta_s` (como mucho, hoy), en
 * días de `zona`: uno por día, `null` donde no se puede estimar. Con caché: diez minutos los días
 * cerrados y uno el de hoy. Sin nada declarado de ninguna lámpara, no lee nada.
 */
export function diasDli(
  estacionId: number,
  { desde_s, hasta_s, ahora_s, zona }: { desde_s: number; hasta_s: number; ahora_s: number; zona: string },
  db: DatabaseSync = dbCompartida(),
): { dia: number; dli: DiaDli | null }[] {
  const lamparas = leerLamparas(estacionId, db);
  const sinDeclarar = Object.keys(lamparas).length === 0;
  const umbral = umbralLux();
  const config = JSON.stringify([umbral, lamparas]);
  let suya = cache.get(db);
  if (!suya || suya.size > MAXIMO_EN_CACHE) cache.set(db, (suya = new Map()));
  const dias: { dia: number; dli: DiaDli | null }[] = [];
  const ultimo = Math.min(hasta_s, ahora_s);
  for (let dia = inicioDelDia(desde_s, zona); dia <= ultimo; ) {
    const fin = sumarDias(dia, 1, zona);
    const clave = `${estacionId}|${dia}|${config}`;
    let guardado = suya.get(clave);
    const cerrado = fin <= ahora_s;
    const vale =
      guardado && guardado.cerrado === cerrado && ahora_s >= guardado.en_s && ahora_s - guardado.en_s < (cerrado ? CADUCA_CERRADO_S : CADUCA_HOY_S);
    if (!vale) {
      guardado = { en_s: ahora_s, cerrado, valor: sinDeclarar ? null : calcularDia(estacionId, dia, fin, ahora_s, lamparas, umbral, db) };
      suya.set(clave, guardado);
    }
    dias.push({ dia, dli: guardado!.valor });
    dia = fin;
  }
  return dias;
}

/** Los últimos `n` días, contando hoy, del más antiguo a hoy. */
export function ultimosDiasDli(estacionId: number, n: number, ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): { dia: number; dli: DiaDli | null }[] {
  return diasDli(estacionId, { desde_s: sumarDias(ahora_s, 1 - n, zona), hasta_s: ahora_s, ahora_s, zona }, db);
}

// ------------------------------------------------------------ la serie de las gráficas

/**
 * Pone en cada punto del histórico el DLI de su día (`dli_mol`). Es un valor por día, así que todos
 * los puntos de un día llevan el mismo. Un día incompleto, y hoy, van sin dato: su línea diría menos
 * luz de la que hubo.
 */
export function anadirDli(
  puntos: PuntoHistorico[],
  estacionId: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): PuntoHistorico[] {
  if (puntos.length === 0) return puntos;
  const dias = diasDli(estacionId, { desde_s: puntos[0].t, hasta_s: puntos[puntos.length - 1].t, ahora_s, zona }, db);
  let i = 0;
  return puntos.map((p) => {
    while (i + 1 < dias.length && dias[i + 1].dia <= p.t) i++;
    const d = dias[i]?.dli;
    return { ...p, dli_mol: d && !d.incompleto && !d.enCurso ? d.mol : null };
  });
}

/** ¿Hay algún día entero estimado en ese tramo? */
export function hayDli(estacionId: number, desde_s: number, hasta_s: number, zona: string, ahora_s: number, db: DatabaseSync = dbCompartida()): boolean {
  return diasDli(estacionId, { desde_s, hasta_s: hasta_s - 1, ahora_s, zona }, db).some((d) => d.dli !== null && !d.dli.incompleto && !d.dli.enCurso);
}

// ------------------------------------------------------------ lo que se enseña y lo que se avisa

/** El principio del primer día que cuenta: desde que esos cultivos están en su fase y la caja, en servicio. */
function cuentaDesde(estacionId: number, pedida: LuzPedida, ahora_s: number, db: DatabaseSync): number {
  return Math.max(enSuFaseDesde(pedida.cultivos, ahora_s, db), ultimoEventoDeServicio(estacionId, db)?.ts ?? 0);
}

export interface LuzPedidaConDias extends LuzPedida {
  dli: Rango;
  racha: ReturnType<typeof rachaFuera>;
  /** Los últimos `n` días cerrados; `null`, sin dato o de antes de esta fase. */
  dias: (DiaDli | null)[];
}

/**
 * Lo que piden los cultivos de una caja frente a sus últimos `n` días cerrados. Un día en el que
 * cambiaron de fase o de caja, o la caja estuvo fuera de servicio, no cuenta: no lo recibieron entero.
 */
export function luzPedidaConDias(
  estacionId: number,
  { ahora_s, zona, n = DIAS_FUERA_AVISO }: { ahora_s: number; zona: string; n?: number },
  catalogo: () => readonly Especie[],
  db: DatabaseSync = dbCompartida(),
): LuzPedidaConDias[] {
  if (Object.keys(leerLamparas(estacionId, db)).length === 0) return [];
  const pedidas = luzPedidaEnCaja(estacionId, ahora_s, catalogo, db).flatMap((p) => (p.dli ? [{ ...p, dli: p.dli }] : []));
  if (pedidas.length === 0) return [];
  const cerrados = ultimosDiasDli(estacionId, n + 1, ahora_s, zona, db).slice(0, -1);
  return pedidas.map((p) => {
    const desde = cuentaDesde(estacionId, p, ahora_s, db);
    const dias = cerrados.map((d) => (d.dia >= desde ? d.dli : null));
    return { ...p, dias, racha: rachaFuera(dias, p.dli, n) };
  });
}

/** Desde cuándo (segundos Unix) está un cultivo en la caja en la que está. */
export function enSuCajaDesde(cultivo: { id: number; inicio: number }, db: DatabaseSync = dbCompartida()): number {
  const { t } = db.prepare("SELECT MAX(desde) AS t FROM estancias WHERE cultivo_id = ?").get(cultivo.id) as { t: number | null };
  return t ?? cultivo.inicio;
}

/** Días que se enseñan en «Ahora» y en «Cómo va», contando hoy. */
export const DIAS_RESUMEN_DLI = 7;

export interface ResumenDli {
  dias: { dia: number; dli: DiaDli | null }[];
  falta: FaltaDli | null;
  pedidas: { clave: string; fase: string; cultivos: string[]; dli: Rango | null; horas_luz: Rango | null; ayuda: string | null }[];
}

/**
 * La luz diaria de una caja para su panel y el de sus cultivos. `null` si no viene al caso: no lleva
 * luces, o ni mide la luz, ni se ha dicho nada de sus lámparas, ni la pide ningún cultivo.
 * `desde_s`: solo los días enteros desde entonces, y hoy (los que un cultivo lleva en la caja).
 */
export function resumenDli(
  estacionId: number,
  {
    estado,
    funciones,
    ahora_s,
    zona,
    cultivoId,
    desde_s = 0,
  }: {
    estado: Pick<EstadoEstacion, "actuadores" | "sensores"> | null | undefined;
    funciones: FuncionesEstacion | null | undefined;
    ahora_s: number;
    zona: string;
    /** Solo lo que pide ese cultivo. */
    cultivoId?: number;
    desde_s?: number;
  },
  db: DatabaseSync = dbCompartida(),
): ResumenDli | null {
  const luces = lucesDeCaja(estado);
  if (luces.length === 0) return null;
  const conSensor = Boolean(estado?.sensores.bh1750);
  const lamparas = leerLamparas(estacionId, db);
  const pedidas = luzPedidaEnCaja(estacionId, ahora_s, () => catalogoEspecies(db), db).filter(
    (p) => cultivoId === undefined || p.cultivos.some((c) => c.id === cultivoId),
  );
  if (!conSensor && Object.keys(lamparas).length === 0 && !pedidas.some((p) => p.dli)) return null;
  const dias = ultimosDiasDli(estacionId, DIAS_RESUMEN_DLI, ahora_s, zona, db);
  const foto = fotoVista(estacionId, db);
  const programadas = funciones
    ? luces.map((id) => ({ id, programa: luzDeSalida(funciones, id), regulada: foto?.[id] ? foto[id].conmutador === "mosfet" : undefined }))
    : [];
  return {
    dias: dias.filter((d, i) => d.dia >= desde_s || i === dias.length - 1),
    falta: faltaParaDli(luces, lamparas, conSensor),
    pedidas: pedidas.map((p) => {
      const suyos = dias.map((d) => d.dli);
      const ultimo = suyos.findLast((d) => d !== null && !d.enCurso && !d.incompleto) ?? null;
      return {
        clave: p.clave,
        fase: p.fase,
        cultivos: p.cultivos.map((c) => c.nombre),
        dli: p.dli,
        horas_luz: p.horas_luz,
        ayuda: p.dli ? ayudaDelHorario({ rango: p.dli, horas_luz: p.horas_luz, luces: programadas, lamparas, dias: suyos, lado: ladoDelDia(ultimo, p.dli) }) : null,
      };
    }),
  };
}
