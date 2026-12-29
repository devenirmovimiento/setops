// «Lo último» del panel de inicio (src/app/panel-inicio.tsx) sin lo que ya se ha visto.
//
// Cada entrada de «Lo último» se puede marcar como vista, y la sección entera también; lo
// visto deja de salir en el panel y entra la siguiente (hasta cinco). En /actividad sigue
// saliendo todo: es el historial. Lo visto es de la web, no del dispositivo (la web no tiene
// cuentas), así que se guarda en la base, en `ajustes_web`, sin migración propia.
//
// Para que no crezca sin límite se guarda como un corte y una lista corta de excepciones:
// - `corte`: la entrada (fecha y clave) hasta la que todo está visto, ella incluida. Lo pone
//   «Marcar todo como visto» con la más reciente que se veía.
// - `vistas`: las entradas sueltas más nuevas que el corte marcadas una a una.
// Al marcar una suelta se compacta: si todo lo importante entre el corte y la excepción más
// antigua está visto, el corte avanza y esas excepciones sobran. Lo que el corte alcanza se
// quita de la lista, y la lista nunca pasa de `MAX_VISTAS` (si llegara, se olvidan las más
// antiguas: como mucho vuelve a salir alguna que ya se vio).
//
// El orden es el de la actividad: por fecha y, a igual fecha, por clave (de ancho fijo, así
// que se comparan como texto).

import type { DatabaseSync } from "node:sqlite";
import { listarActividad, type Cursor, type EntradaActividad } from "./centro-actividad";
import { db as dbCompartida } from "./db";
import { agruparRepetidas, type GrupoActividad } from "./grupos-actividad";
import { leerAjusteWeb } from "./informes";
import { sinAlertasActivas } from "./que-toca";

/** Clave de `ajustes_web` donde se guarda lo visto. */
export const AJUSTE_LO_ULTIMO_VISTO = "lo_ultimo_visto";
/** Cuántas entradas salen en «Lo último», contando como una las repetidas seguidas. */
export const LO_ULTIMO_LIMITE = 5;
/**
 * Cuántas se leen para juntarlas: de sobra para que lo que se repite se cuente entero, y por
 * debajo de `MAX_VISTAS`, para que un grupo marcado quepa en la lista de excepciones.
 */
export const LO_ULTIMO_LECTURA = 100;
/** Cuántas excepciones sueltas se guardan como mucho. */
export const MAX_VISTAS = 200;

export interface VistoLoUltimo {
  corte: Cursor | null;
  vistas: Cursor[];
}

const CLAVE_VALIDA = /^[a-z]{2}\d{12}$/;

/** Una marca (fecha y clave de una entrada) válida, o `null`. */
export function leerMarcaEntrada(ts: unknown, clave: unknown): Cursor | null {
  const n = typeof ts === "number" ? ts : typeof ts === "string" && /^\d{1,12}$/.test(ts) ? Number(ts) : NaN;
  if (!Number.isSafeInteger(n) || n < 0) return null;
  if (typeof clave !== "string" || !CLAVE_VALIDA.test(clave)) return null;
  return { ts: n, clave };
}

/** Negativo si `a` es anterior a `b`, positivo si es posterior, 0 si es la misma. */
export function compararMarca(a: Cursor, b: Cursor): number {
  return a.ts !== b.ts ? a.ts - b.ts : a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0;
}

export function leerVistoLoUltimo(db: DatabaseSync = dbCompartida()): VistoLoUltimo {
  const texto = leerAjusteWeb(AJUSTE_LO_ULTIMO_VISTO, db);
  if (!texto) return { corte: null, vistas: [] };
  try {
    const v = JSON.parse(texto) as { corte?: { ts?: unknown; clave?: unknown } | null; vistas?: unknown };
    const corte = v.corte ? leerMarcaEntrada(v.corte.ts, v.corte.clave) : null;
    const vistas = Array.isArray(v.vistas)
      ? v.vistas.map((m: { ts?: unknown; clave?: unknown }) => leerMarcaEntrada(m?.ts, m?.clave)).filter((m): m is Cursor => m !== null)
      : [];
    return { corte, vistas };
  } catch {
    return { corte: null, vistas: [] };
  }
}

function guardar(v: VistoLoUltimo, db: DatabaseSync, ahora_s: number): void {
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_LO_ULTIMO_VISTO, JSON.stringify(v), ahora_s);
}

/** ¿Está vista esta entrada? */
export function estaVista(e: Cursor, v: VistoLoUltimo): boolean {
  if (v.corte && compararMarca(e, v.corte) <= 0) return true;
  return v.vistas.some((m) => m.clave === e.clave && m.ts === e.ts);
}

/**
 * Las entradas de «Lo último»: las importantes más recientes que no estén vistas. Basta una
 * consulta: lo anterior al corte está todo visto, y entre lo posterior como mucho hay tantas
 * vistas como excepciones.
 */
export function loUltimo(limite = LO_ULTIMO_LIMITE, db: DatabaseSync = dbCompartida()): EntradaActividad[] {
  const v = leerVistoLoUltimo(db);
  const { entradas } = listarActividad(
    { importante: true, ...(v.corte ? { desde: v.corte.ts } : {}) },
    { limite: limite + v.vistas.length },
    db,
  );
  return entradas.filter((e) => !estaVista(e, v)).slice(0, limite);
}

/**
 * Lo que pinta «Lo último»: esas entradas sin las alertas que siguen activas (`idsActivas`:
 * salen en «Qué toca ahora»), con las repetidas seguidas en una. Si el último grupo llega al
 * final de lo leído, `sigue`.
 */
export function gruposLoUltimo(idsActivas: readonly number[] = [], limite = LO_ULTIMO_LIMITE, db: DatabaseSync = dbCompartida()): GrupoActividad[] {
  const entradas = sinAlertasActivas(loUltimo(LO_ULTIMO_LECTURA + idsActivas.length + 1, db), idsActivas);
  return agruparRepetidas(entradas.slice(0, LO_ULTIMO_LECTURA), { siguiente: entradas[LO_ULTIMO_LECTURA] }).slice(0, limite);
}

/** Ordena, quita repetidas y lo que alcanza el corte, y limita la lista. */
function normalizar(v: VistoLoUltimo): VistoLoUltimo {
  const vistas = [...v.vistas]
    .filter((m) => !v.corte || compararMarca(m, v.corte) > 0)
    .sort(compararMarca)
    .filter((m, i, a) => i === 0 || compararMarca(m, a[i - 1]) !== 0);
  return { corte: v.corte, vistas: vistas.slice(Math.max(0, vistas.length - MAX_VISTAS)) };
}

/**
 * Avanza el corte mientras lo importante que viene detrás de él esté visto. Lee lo que hay
 * entre el corte y la excepción más nueva; si hay más de lo que cabe en la lista (algo sin
 * ver seguro, pero no se sabe dónde), lo deja para otra vez.
 */
function compactar(v: VistoLoUltimo, db: DatabaseSync): VistoLoUltimo {
  const ultima = v.vistas[v.vistas.length - 1];
  if (!ultima) return v;
  const { entradas, siguiente } = listarActividad(
    { importante: true, ...(v.corte ? { desde: v.corte.ts } : {}), hasta: ultima.ts },
    { limite: v.vistas.length + 1 },
    db,
  );
  const tramo = entradas.filter((e) => compararMarca(e, ultima) <= 0 && (!v.corte || compararMarca(e, v.corte) > 0));
  // Si la consulta se quedó corta y no llegó al corte, no se sabe qué hay más abajo.
  if (siguiente && (!v.corte || compararMarca(siguiente, v.corte) > 0)) return v;
  let corte = v.corte;
  for (const e of tramo.reverse()) {
    if (!estaVista(e, v)) break;
    corte = { ts: e.ts, clave: e.clave };
  }
  return corte === v.corte ? v : normalizar({ corte, vistas: v.vistas });
}

/** Marca como vista una entrada de «Lo último», o todas las de un grupo. */
export function marcarVista(e: Cursor | readonly Cursor[], db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): void {
  const v = leerVistoLoUltimo(db);
  const nuevas = ("clave" in e ? [e] : e).filter((m) => !estaVista(m, v)).map((m) => ({ ts: m.ts, clave: m.clave }));
  if (nuevas.length === 0) return;
  guardar(compactar(normalizar({ corte: v.corte, vistas: [...v.vistas, ...nuevas] }), db), db, ahora_s);
}

/**
 * «Marcar todo como visto»: todo lo importante hasta `hasta` (la más reciente que se veía,
 * incluida). Lo que haya llegado después sigue saliendo.
 */
export function marcarTodoVisto(hasta: Cursor, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): void {
  const v = leerVistoLoUltimo(db);
  const corte = v.corte && compararMarca(v.corte, hasta) >= 0 ? v.corte : { ts: hasta.ts, clave: hasta.clave };
  guardar(compactar(normalizar({ corte, vistas: v.vistas }), db), db, ahora_s);
}
