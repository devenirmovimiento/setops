// Centro de alertas (/actividad/alertas): todas las alertas en un sitio, cada una con su
// estado, y lo que la persona puede hacer con ellas. El motor (src/lib/alertas.ts) decide
// cuándo una alerta nace y cuándo se resuelve; aquí solo se apunta lo que la persona hace
// con una que sigue activa.
//
// Estados (`estadoAlerta`), de la columna `estado` y de las de la migración 45:
// - `activa`: la condición se cumple y nadie la ha mirado (o vuelve de estar pospuesta).
// - `vista`: alguien la marcó como vista. Sigue contando: verla no la arregla.
// - `pospuesta`: `pospuesta_hasta` está en el futuro. No cuenta en la insignia de la barra ni
//   en «Qué toca ahora» hasta entonces (`alertasPendientes`, en src/lib/alertas.ts). Al vencer
//   vuelve sola a `activa`: no hay nada que ejecutar, es solo la hora.
// - `resuelta`: la condición ha desaparecido. Lo decide el motor, también con la alerta
//   pospuesta; queda en el historial con lo que duró.
//
// Posponer y los canales de aviso: posponer en la web calla el recordatorio de cada 6 h de una
// alerta de gravedad «aviso» mientras dure el plazo. Una alerta grave se sigue recordando por
// el canal aunque se posponga aquí, salvo que se marque «Silenciar también los recordatorios»
// al posponerla. El aviso de que se ha resuelto sale siempre. La de demasiado CO₂ (`co2_peligroso`)
// no se pospone (`sePuedePosponer`): solo se va cuando baja el CO₂.
//
// Sin React ni Next: lo usan la página, sus acciones y los tests (tests/centro-alertas.test.ts).

import type { DatabaseSync } from "node:sqlite";
import { estaPospuesta, type Alerta, type GravedadAlerta } from "./alertas";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";
import { esTipoMantenimiento, type TipoMantenimiento } from "./mantenimiento";
import { instanteLocal, partesLocales } from "./zona-horaria";

export type EstadoAlerta = "activa" | "vista" | "pospuesta" | "resuelta";

/** Nombre de cada estado, para chips y encabezados. */
export const NOMBRE_ESTADO_ALERTA: Record<EstadoAlerta, string> = {
  activa: "Nueva",
  vista: "Vista",
  pospuesta: "Pospuesta",
  resuelta: "Resuelta",
};

/** El estado de una alerta en el instante `ahora_s` (segundos Unix). */
export function estadoAlerta(a: Pick<Alerta, "estado" | "vista_en" | "pospuesta_hasta">, ahora_s: number): EstadoAlerta {
  if (a.estado === "resuelta") return "resuelta";
  if (estaPospuesta(a, ahora_s)) return "pospuesta";
  return a.vista_en !== null ? "vista" : "activa";
}

/**
 * El tono de la tarjeta de una alerta en el centro de alertas: la que sigue en pie (nueva o vista),
 * con el de su gravedad (`peligro` la grave, `aviso` la de aviso); la pospuesta, sin tono, que ya
 * no pide atención hasta que vuelva. El chip de gravedad dice lo mismo con palabras.
 */
export function varianteTarjetaAlerta(estado: EstadoAlerta, gravedad: GravedadAlerta): "peligro" | "aviso" | "normal" {
  if (estado === "pospuesta" || estado === "resuelta") return "normal";
  return gravedad === "grave" ? "peligro" : "aviso";
}

/** Hora del día (reloj de la web) a la que vuelve una alerta pospuesta «hasta mañana» o hasta una fecha. */
export const HORA_VUELTA = 8;
/** No se pospone más allá de esto: una alerta que sigue activa tanto tiempo hay que arreglarla o apagar su regla. */
export const POSPONER_MAXIMO_DIAS = 90;

export type PlazoPosponer = "1h" | "manana" | "fecha";

export type ResultadoPlazo = { ok: true; hasta: number } | { ok: false; mensaje: string };

/**
 * Hasta cuándo se pospone (segundos Unix): `1h`, una hora desde ahora; `manana`, mañana a las
 * 8:00 del reloj de la web; `fecha`, ese día (`AAAA-MM-DD`) a las 8:00. La fecha tiene que
 * existir, quedar en el futuro y a no más de `POSPONER_MAXIMO_DIAS`.
 */
export function plazoPosponer(plazo: unknown, fecha: unknown, ahora_s: number, zona: string): ResultadoPlazo {
  if (plazo === "1h") return { ok: true, hasta: ahora_s + 3600 };
  if (plazo === "manana") {
    const hoy = partesLocales(ahora_s, zona);
    return { ok: true, hasta: instanteLocal(hoy.anio, hoy.mes, hoy.dia + 1, HORA_VUELTA, zona) };
  }
  if (plazo !== "fecha") return { ok: false, mensaje: "Elige hasta cuándo posponerla." };
  const m = typeof fecha === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim()) : null;
  if (!m) return { ok: false, mensaje: "Escribe la fecha hasta la que posponerla." };
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hasta = instanteLocal(anio, mes, dia, HORA_VUELTA, zona);
  // Un 31 de febrero no existe: `instanteLocal` lo pasaría a marzo sin avisar.
  const vuelta = partesLocales(hasta, zona);
  if (vuelta.anio !== anio || vuelta.mes !== mes || vuelta.dia !== dia) return { ok: false, mensaje: "Esa fecha no existe." };
  if (hasta <= ahora_s) return { ok: false, mensaje: "Esa fecha ya ha pasado: elige una posterior." };
  if (hasta - ahora_s > POSPONER_MAXIMO_DIAS * 86_400) {
    return { ok: false, mensaje: `No se pospone más de ${POSPONER_MAXIMO_DIAS} días.` };
  }
  return { ok: true, hasta };
}

function activa(id: number, db: DatabaseSync): Alerta | null {
  if (!Number.isInteger(id)) return null;
  return (db.prepare("SELECT * FROM alertas WHERE id = ? AND estado = 'activa'").get(id) as unknown as Alerta | undefined) ?? null;
}

/** Marca como vista una alerta activa. `false` si no existe o ya está resuelta. */
export function marcarAlertaVista(id: number, ahora_s: number, db: DatabaseSync = dbCompartida()): boolean {
  const a = activa(id, db);
  if (!a) return false;
  db.prepare("UPDATE alertas SET vista_en = COALESCE(vista_en, ?) WHERE id = ? AND estado = 'activa'").run(ahora_s, id);
  avisarCambio({ tipo: "alerta", estacion: a.estacion_id });
  return true;
}

/** Marca como vistas todas las activas que no lo estaban. Devuelve cuántas. */
export function marcarTodasVistas(ahora_s: number, db: DatabaseSync = dbCompartida()): number {
  const r = db.prepare("UPDATE alertas SET vista_en = ? WHERE estado = 'activa' AND vista_en IS NULL").run(ahora_s);
  if (Number(r.changes) > 0) avisarCambio({ tipo: "alerta" });
  return Number(r.changes);
}

/**
 * Marca como vistas esas alertas activas de una caja (las que enseñaba su grupo al pulsar: una
 * que haya saltado después, o que ocultaba el filtro, sigue sin ver). Devuelve cuántas.
 */
export function marcarVistasDeCaja(estacionId: number, ids: readonly number[], ahora_s: number, db: DatabaseSync = dbCompartida()): number {
  if (!Number.isInteger(estacionId)) return 0;
  const marcar = db.prepare("UPDATE alertas SET vista_en = ? WHERE id = ? AND estacion_id = ? AND estado = 'activa' AND vista_en IS NULL");
  const n = ids.filter(Number.isInteger).reduce((suma, id) => suma + Number(marcar.run(ahora_s, id, estacionId).changes), 0);
  if (n > 0) avisarCambio({ tipo: "alerta", estacion: estacionId });
  return n;
}

/** Todas menos la de demasiado CO₂, que no se puede callar de ninguna forma. */
export function sePuedePosponer(a: Pick<Alerta, "regla">): boolean {
  return a.regla !== "co2_peligroso";
}

/**
 * Pospone una alerta activa hasta `hasta_s`. Al vencer vuelve como nueva (se le quita el
 * «vista»). En los canales calla sus recordatorios si es de gravedad «aviso»; si es grave,
 * solo con `silenciar`. Devuelve la alerta ya pospuesta, o `null` si no existe, está resuelta
 * o el plazo no es futuro, o si no se puede posponer.
 */
export function posponerAlerta(
  id: number,
  hasta_s: number,
  opciones: { silenciar?: boolean; ahora_s: number; db?: DatabaseSync },
): Alerta | null {
  const db = opciones.db ?? dbCompartida();
  const a = activa(id, db);
  if (!a || !sePuedePosponer(a) || !Number.isFinite(hasta_s) || hasta_s <= opciones.ahora_s) return null;
  const silenciada = a.gravedad !== "grave" || opciones.silenciar === true ? 1 : 0;
  db.prepare(
    "UPDATE alertas SET pospuesta_hasta = ?, pospuesta_en = ?, silenciada = ?, vista_en = NULL WHERE id = ? AND estado = 'activa'",
  ).run(Math.floor(hasta_s), opciones.ahora_s, silenciada, id);
  avisarCambio({ tipo: "alerta", estacion: a.estacion_id });
  return activa(id, db);
}

/** Quita la posposición de una alerta: vuelve a contar ya. `false` si no estaba pospuesta. */
export function reanudarAlerta(id: number, db: DatabaseSync = dbCompartida()): boolean {
  const a = activa(id, db);
  if (!a || a.pospuesta_hasta === null) return false;
  db.prepare("UPDATE alertas SET pospuesta_hasta = NULL, pospuesta_en = NULL, silenciada = 0 WHERE id = ?").run(id);
  avisarCambio({ tipo: "alerta", estacion: a.estacion_id });
  return true;
}

/** Una alerta con el nombre de su caja, como la enseña el centro. */
export type AlertaDelCentro = Alerta & { estacion_nombre: string };

/** El tipo de mantenimiento de una alerta de regla `mantenimiento` (su clave); `null` en las demás. */
export function mantenimientoDeAlerta(a: Pick<Alerta, "regla" | "clave">): TipoMantenimiento | null {
  return a.regla === "mantenimiento" && esTipoMantenimiento(a.clave) ? a.clave : null;
}

export interface CentroAlertas {
  /** Las que cuentan (nuevas y vistas): las graves primero y, dentro, la más antigua primero. */
  pendientes: AlertaDelCentro[];
  /** Las pospuestas, la que antes vuelve primero. */
  pospuestas: AlertaDelCentro[];
  /** De las pendientes, las que nadie ha marcado como vistas. */
  nuevas: number;
}

/** Lo que hay en el centro de alertas en el instante `ahora_s`. */
export function centroAlertas(ahora_s: number, db: DatabaseSync = dbCompartida()): CentroAlertas {
  const filas = db
    .prepare(
      `SELECT a.*, e.nombre AS estacion_nombre FROM alertas a JOIN estaciones e ON e.id = a.estacion_id
        WHERE a.estado = 'activa' ORDER BY a.activada_en, a.id`,
    )
    .all() as unknown as AlertaDelCentro[];
  const pospuestas = filas.filter((a) => estaPospuesta(a, ahora_s)).sort((a, b) => a.pospuesta_hasta! - b.pospuesta_hasta! || a.id - b.id);
  const grave = (a: Alerta) => (a.gravedad === "grave" ? 0 : 1);
  const pendientes = filas.filter((a) => !estaPospuesta(a, ahora_s)).sort((a, b) => grave(a) - grave(b) || a.activada_en - b.activada_en || a.id - b.id);
  return { pendientes, pospuestas, nuevas: pendientes.filter((a) => a.vista_en === null).length };
}

/** Las alertas de una caja en el centro. */
export interface GrupoAlertas {
  estacion_id: number;
  estacion_nombre: string;
  alertas: AlertaDelCentro[];
  graves: number;
  /** Las que nadie ha marcado como vistas. */
  nuevas: AlertaDelCentro[];
}

/** Las alertas agrupadas por caja, en su orden: con las del centro, primero las cajas con algo grave. */
export function alertasPorCaja(alertas: readonly AlertaDelCentro[]): GrupoAlertas[] {
  const grupos = new Map<number, GrupoAlertas>();
  for (const a of alertas) {
    const g = grupos.get(a.estacion_id) ?? { estacion_id: a.estacion_id, estacion_nombre: a.estacion_nombre, alertas: [], graves: 0, nuevas: [] };
    g.alertas.push(a);
    if (a.gravedad === "grave") g.graves++;
    if (a.vista_en === null) g.nuevas.push(a);
    grupos.set(a.estacion_id, g);
  }
  return [...grupos.values()];
}

/** «2 graves y 1 aviso, 3 sin ver»: lo que hay en el grupo de una caja. */
export function textoGrupoAlertas(g: Pick<GrupoAlertas, "graves"> & { alertas: readonly unknown[]; nuevas: readonly unknown[] }): string {
  const avisos = g.alertas.length - g.graves;
  const partes = [
    g.graves > 0 ? (g.graves === 1 ? "1 grave" : `${g.graves} graves`) : "",
    avisos > 0 ? (avisos === 1 ? "1 aviso" : `${avisos} avisos`) : "",
  ].filter(Boolean);
  return `${partes.join(" y ")}${g.nuevas.length > 0 ? `, ${g.nuevas.length} sin ver` : ""}`;
}

/** Las últimas alertas resueltas de todas las cajas, de la más reciente a la más antigua. */
export function historialAlertas(limite = 200, db: DatabaseSync = dbCompartida()): AlertaDelCentro[] {
  return db
    .prepare(
      `SELECT a.*, e.nombre AS estacion_nombre FROM alertas a JOIN estaciones e ON e.id = a.estacion_id
        WHERE a.estado = 'resuelta' ORDER BY a.resuelta_en DESC, a.id DESC LIMIT ?`,
    )
    .all(limite) as unknown as AlertaDelCentro[];
}

/** Lo que duró una alerta resuelta, en segundos: desde que empezó la condición hasta que desapareció. */
export function duracionAlerta(a: Pick<Alerta, "desde" | "resuelta_en">): number | null {
  return a.resuelta_en === null ? null : Math.max(0, a.resuelta_en - a.desde);
}

/** «2 alertas, 1 sin ver · 1 pospuesta»: la línea bajo el título del centro. */
export function textoResumenCentro(c: Pick<CentroAlertas, "nuevas"> & { pendientes: readonly unknown[]; pospuestas: readonly unknown[] }): string {
  const n = c.pendientes.length;
  const partes: string[] = [];
  if (n === 0) partes.push("Ninguna alerta activa");
  else partes.push(`${n === 1 ? "1 alerta activa" : `${n} alertas activas`}${c.nuevas > 0 ? `, ${c.nuevas} sin ver` : ""}`);
  if (c.pospuestas.length > 0) partes.push(c.pospuestas.length === 1 ? "1 pospuesta" : `${c.pospuestas.length} pospuestas`);
  return partes.join(" · ");
}
