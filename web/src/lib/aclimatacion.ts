// Aclimatación: pasar una caja de las consignas que tiene a las de un perfil poco a poco, en
// varios días, por escalones (src/lib/aclimatacion-pasos.ts). Un esqueje enraizado, una planta in
// vitro o una plántula necesitan bajar la humedad y subir la luz a lo largo de días, no de golpe.
//
// La pide una fase de receta («aclimatar en N días») o un cambio de fase programado a mano
// («Aplicar poco a poco»). También se puede pedir al cambiar las consignas de una estación, sin
// cultivo ni perfil («suelta»: src/lib/acciones-caja.ts, `aplicarPocoAPoco`). No es una rampa continua ni hay lógica en la placa: la web le escribe
// las consignas de cada paso, que son consignas como otras cualesquiera.
//
// Reglas, las del ciclo día y noche (src/lib/ciclo.ts), del que hace las veces mientras dura:
// - La abre el planificador (src/lib/programaciones.ts) al aplicar el cambio de fase: pone el
//   primer paso, con los horarios, el riego y todo lo que es sí o no del perfil nuevo, y apunta de
//   qué partía la caja (`origen`): el perfil que tenía puesto o, si no se sabe, sus consignas.
// - Por estado, no por evento: cada vuelta calcula qué paso toca ahora y, si no es el apuntado,
//   lo pone. Tras una parada de la web se pone directamente el paso de hoy, sin pasar por los que
//   se perdieron.
// - Con variante de noche, cada paso tiene sus consignas de día y de noche: con el horario en la
//   web se pone la del tramo que toca; con el horario en la placa (capacidad `ciclo`), las dos.
// - Cada paso se valida entero con las reglas de las consignas de esa caja antes de escribirlo. Si
//   no las cumple, no se escribe: se avisa y la caja sigue con el paso anterior hasta el siguiente.
// - Un cambio a mano no se pisa hasta el siguiente paso (o, con el horario en la web, el siguiente
//   tramo de día o de noche), y se avisa. Se puede volver antes (`volverALaAclimatacion`).
// - Caja en pausa de mantenimiento o fuera de servicio: no se escribe; al volver, lo que toque.
// - Si el cultivo deja de mandar en la caja, se cierra o se traslada, o el perfil se borra, la
//   aclimatación se para y la caja se queda con las consignas que tenía.
// - Una suelta va de las consignas que tenía la caja a las que se escribieron, guardadas en ella
//   (`destino`). No depende de ningún cultivo y no toca el ciclo día y noche: ni se abre con uno en
//   marcha ni sigue si empieza uno. Un cambio de fase la cierra, como a cualquiera.
// - Se puede saltar al final (`saltarAlFinal`) o parar (`pararAclimatacion`) desde la web.
// - Un evento en la estación por paso, no por vuelta.
// - Con la web parada la caja sigue regulando, segura, con el último paso que recibió: el
//   control vive en el ESP32. Lo que no hace es avanzar.

import type { DatabaseSync } from "node:sqlite";
import { cambioParaCaja, combinarYValidar, regula, sinVpd, tieneVpd } from "./api-estacion/consignas";
import { luzDeSalida, tieneLuzRegulable } from "./api-estacion/funciones";
import { CAPACIDADES, fueraDeServicio, type Consignas, type FuncionesEstacion } from "./api-estacion/tipos";
import {
  diaDelPaso,
  inicioDelPaso,
  pasoEn,
  pasosDe,
  perfilDelPaso,
  textoPaso,
  type OrigenAclimatacion,
  type PlanAclimatacion,
} from "./aclimatacion-pasos";
import {
  cicloDe,
  cicloEnPlaca,
  coinciden,
  conCiclo,
  consignasDelTramo,
  fijarCiclo,
  horaDe,
  motivoParada,
  prepararPerfilEnPlaca,
  tramoDelPerfil,
  deTramo,
  empiezaTramo,
  perfilParaCaja,
  type TramoEnVigor,
} from "./ciclo";
import { mensajeDeDetalle, textoHumedad, textosMaximo, type ConsignasPerfil } from "./consignas-formulario";
import { idDeExtra } from "./tramos";
import { buscarCultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEstacion, clienteDe, tieneCapacidad, type Estacion } from "./estaciones";
import { anotarEvento, cambiosDeConsignas } from "./eventos";
import { horarioDePlaca } from "./horario-luz";
import { prepararLuz } from "./luz-caja";
import { buscarPerfil, type Perfil } from "./perfiles";
import { TIPOS_LUZ, tipoDeLuz, type TipoLuz } from "./tipos-luz";
import { partesLocales, zonaHoraria } from "./zona-horaria";

export type EstadoFila = "activa" | "terminada" | "parada";

/** Fila de la tabla `aclimataciones`. */
export interface FilaAclimatacion {
  id: number;
  estacion_id: number;
  /** `null` en una suelta, la que se pide al cambiar las consignas de la estación. */
  cultivo_id: number | null;
  /** El perfil al que va; en una suelta, el que se cargó en el formulario, o vacío. */
  perfil: string;
  perfil_nombre: string;
  /** Solo en una suelta: `DestinoSuelto` en JSON. */
  destino: string | null;
  /** `OrigenAclimatacion` en JSON. */
  origen: string;
  /** De qué perfil partía, o vacío si partía de las consignas que tenía la caja. */
  origen_nombre: string;
  inicio: number;
  dias: number;
  cada_h: number;
  estado: EstadoFila;
  /** El último paso puesto. */
  paso: number;
  clave: string | null;
  clave_manual: string | null;
  clave_fallo: string | null;
  fallo: string | null;
  saltada_en: number | null;
  fin: number | null;
  fin_motivo: string;
  actualizada_en: number;
}

const planDe = (f: Pick<FilaAclimatacion, "dias" | "cada_h">): PlanAclimatacion => ({ dias: f.dias, cada_h: f.cada_h });

function origenDe(f: Pick<FilaAclimatacion, "origen">): OrigenAclimatacion {
  return JSON.parse(f.origen) as OrigenAclimatacion;
}

/** A dónde va una aclimatación suelta: las consignas del formulario y las luces del perfil cargado, si llevaba. */
type DestinoSuelto = Pick<Perfil, "consignas" | "luz" | "luz_brillo_pct" | "luces">;

/** Un perfil que solo existe para la aclimatación suelta: sus consignas, sin noche ni riego. */
export function perfilSuelto(d: DestinoSuelto, deCargado: { id: string; nombre: string } | null): Perfil {
  return { id: deCargado?.id ?? "", nombre: deCargado?.nombre ?? "", descripcion: "", propio: false, consignas: d.consignas, noche: null, luz: d.luz, luz_brillo_pct: d.luz_brillo_pct ?? null, luces: d.luces ?? null };
}

/** El perfil al que va, guardado en la web o en la propia fila; `null` si ya no existe. */
function destinoDe(f: Pick<FilaAclimatacion, "perfil" | "perfil_nombre" | "destino">, db: DatabaseSync): Perfil | null {
  if (f.destino === null) return buscarPerfil(f.perfil, db);
  return perfilSuelto(JSON.parse(f.destino) as DestinoSuelto, f.perfil ? { id: f.perfil, nombre: f.perfil_nombre } : null);
}

/** «al perfil «Endurecimiento»» · «a las consignas elegidas»: a dónde va, para los textos. */
export function haciaDonde(f: Pick<FilaAclimatacion, "perfil_nombre" | "destino">): string {
  return f.destino === null ? `al perfil «${f.perfil_nombre}»` : "a las consignas elegidas";
}

/** ¿Alterna la web las consignas de día y de noche de esta caja? (Con el horario en la placa lo dice `/api/estado`.) */
export function cicloEnLaWeb(estacionId: number, db: DatabaseSync = dbCompartida()): boolean {
  const ciclo = cicloDe(estacionId, db);
  return ciclo !== null && motivoParada(ciclo, db) === null && conCiclo(buscarPerfil(ciclo.perfil, db));
}

/** Por qué su cultivo ya no la lleva, o `null`; una suelta no depende de ninguno. */
function motivoFin(f: FilaAclimatacion, db: DatabaseSync): string | null {
  return f.cultivo_id === null ? null : motivoParada({ estacion_id: f.estacion_id, cultivo_id: f.cultivo_id }, db);
}

/** El paso que toca: el último si la persona pidió saltar al final. */
function pasoQueToca(f: FilaAclimatacion, ahora_s: number): number {
  return f.saltada_en !== null ? pasosDe(planDe(f)) : pasoEn(planDe(f), f.inicio, ahora_s);
}

/** La aclimatación en curso de una caja, o `null`. */
export function aclimatacionDe(estacionId: number, db: DatabaseSync = dbCompartida()): FilaAclimatacion | null {
  return (db.prepare("SELECT * FROM aclimataciones WHERE estacion_id = ? AND estado = 'activa'").get(estacionId) ?? null) as FilaAclimatacion | null;
}

/** Las aclimataciones (en curso y acabadas) que tocan `[desde_s, hasta_s)`, para el calendario. */
export function aclimatacionesEntre(desde_s: number, hasta_s: number, db: DatabaseSync = dbCompartida()): FilaAclimatacion[] {
  return db
    .prepare(
      `SELECT * FROM aclimataciones
        WHERE inicio < ? AND COALESCE(fin, inicio + dias * 86400) >= ?
        ORDER BY inicio, id`,
    )
    .all(hasta_s, desde_s) as unknown as FilaAclimatacion[];
}

/** Solo lo que lleva un perfil: sin las ráfagas ni el CO₂ mínimo, que son de la caja. */
export function soloDePerfil(c: Consignas): ConsignasPerfil {
  const { humedad, co2, temperatura, renovacion } = structuredClone(c);
  delete humedad.rafaga_s;
  delete humedad.reposo_s;
  delete co2.minimo_ppm;
  return { humedad, co2, temperatura, renovacion };
}

/** El brillo que tiene ahora cada tipo de luz de la caja (0, apagada), o `null` si no tiene luces con tipo. */
export function brillosDeCaja(f: FuncionesEstacion): Record<TipoLuz, number> | null {
  const brillos: Partial<Record<TipoLuz, number>> = {};
  for (const id of Object.keys(f.luces ?? {})) {
    const tipo = tipoDeLuz(id);
    if (!tipo || brillos[tipo] !== undefined) continue;
    const l = luzDeSalida(f, id);
    brillos[tipo] = l.apagada ? 0 : (l.brillo_pct ?? 100);
  }
  if (Object.keys(brillos).length === 0) return null;
  return Object.fromEntries(TIPOS_LUZ.map((t) => [t, brillos[t] ?? 0])) as Record<TipoLuz, number>;
}

/** El brillo que tiene ahora la luz común de la caja (0, apagada), o `null` si su firmware no la regula. */
export function brilloComunDeCaja(f: FuncionesEstacion): number | null {
  if (!tieneLuzRegulable(f)) return null;
  return horarioDePlaca(f.luz) === "apagada" ? 0 : f.luz.brillo_pct!;
}

const brillosDePerfil = (p: Perfil): Record<TipoLuz, number> | null =>
  p.luces ? (Object.fromEntries(TIPOS_LUZ.map((t) => [t, p.luces![t]])) as Record<TipoLuz, number>) : null;

function origenDePerfil(p: Perfil): OrigenAclimatacion {
  return {
    dia: structuredClone(p.consignas),
    noche: conCiclo(p) ? structuredClone(p.noche.consignas) : null,
    luces: brillosDePerfil(p),
    luz_brillo_pct: p.luz_brillo_pct ?? null,
    // Con ciclo, a qué horas cambiaba: de ahí parten los tramos de más del perfil nuevo.
    ...(conCiclo(p) ? { horas: { dia_desde_min: p.noche.dia_desde_min, noche_desde_min: p.noche.noche_desde_min }, tramos: structuredClone(p.noche.tramos ?? []) } : {}),
  };
}

/**
 * De qué parte una caja que va a empezar a aclimatarse, sin hablar con ella: del paso por el que
 * va la aclimatación que ya tuviera, o del perfil que le puso su último cambio de fase; si no se
 * sabe ninguno de los dos, de las consignas que tiene (`actuales`). De `funciones`, si se han
 * leído, salen los brillos de sus luces, por si el perfil de partida no los dice.
 */
export function origenDeCaja(
  estacionId: number,
  cultivoId: number,
  actuales: Consignas,
  funciones: FuncionesEstacion | null,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): { origen: OrigenAclimatacion; nombre: string } {
  const brillos = funciones && brillosDeCaja(funciones);
  const comun = funciones && brilloComunDeCaja(funciones);
  const conBrillos = (o: OrigenAclimatacion): OrigenAclimatacion => ({ ...o, luces: o.luces ?? brillos, luz_brillo_pct: o.luz_brillo_pct ?? comun });
  const enCurso = aclimatacionDe(estacionId, db);
  if (enCurso && enCurso.cultivo_id === cultivoId && enCurso.paso > 0) {
    const destino = buscarPerfil(enCurso.perfil, db);
    if (destino) {
      const p = perfilDelPaso(origenDe(enCurso), perfilParaCaja(buscarEstacion(estacionId, db), destino), enCurso.paso, pasosDe(planDe(enCurso)));
      return { origen: conBrillos(origenDePerfil(p)), nombre: `${enCurso.perfil_nombre} (a medio aclimatar)` };
    }
  }
  const ciclo = enCurso ? null : cicloDe(estacionId, db);
  const guardado = ciclo && ciclo.cultivo_id === cultivoId ? buscarPerfil(ciclo.perfil, db) : null;
  // Como lo seguía la caja: sin sus tramos de más si no tiene la capacidad `tramos`.
  const anterior = guardado && perfilParaCaja(buscarEstacion(estacionId, db), guardado);
  if (anterior) return { origen: conBrillos(origenDePerfil(anterior)), nombre: anterior.nombre };
  return { origen: { dia: soloDePerfil(actuales), noche: null, luces: brillos, luz_brillo_pct: comun }, nombre: "" };
}

/** ¿Hay que leer las luces de la caja para saber de qué brillo parte? Solo si el perfil nuevo dice alguno y la caja lo admite. */
export function necesitaBrillos(estacion: Pick<Estacion, "capacidades">, destino: Pick<Perfil, "luz_brillo_pct" | "luces">): boolean {
  return (
    (destino.luz_brillo_pct != null && tieneCapacidad(estacion, CAPACIDADES.luz_regulable)) ||
    (Boolean(destino.luces) && tieneCapacidad(estacion, CAPACIDADES.luz_por_canal))
  );
}

const n = (v: number) => String(v).replace(".", ",");

/** «HR 85 ± 5 %, 22 ± 1,5 °C, CO₂ máx. 900 ppm»: lo que un paso cambia, en una línea. */
export function textoValores(c: ConsignasPerfil): string {
  return [
    ...(regula(c, "humedad") ? [textoHumedad(c), ...textosMaximo(c, "humedad")] : []),
    ...(regula(c, "temperatura") ? [`${n(c.temperatura.objetivo_c)} ± ${n(c.temperatura.banda_c)} °C`, ...textosMaximo(c, "temperatura")] : []),
    ...(regula(c, "co2") ? [`CO₂ máx. ${n(c.co2.maximo_ppm)} ppm`] : []),
  ].join(", ");
}

/**
 * Apunta que la caja empieza a aclimatarse hacia `destino`, con el primer paso ya puesto (lo
 * acaba de escribir quien llama). Cierra la que tuviera en curso. `clave` es la de ese paso.
 * Sin cultivo (`cultivoId`, `null`) es una suelta: guarda en ella las consignas de `destino`.
 */
export function abrirAclimatacion(
  datos: {
    estacionId: number;
    cultivoId: number | null;
    destino: Perfil;
    plan: PlanAclimatacion;
    origen: OrigenAclimatacion;
    origenNombre: string;
    tramo: TramoEnVigor | null;
    enPlaca: boolean;
  },
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): FilaAclimatacion {
  db.prepare(
    `UPDATE aclimataciones SET estado = 'parada', fin = ?, fin_motivo = 'empieza otra', actualizada_en = ?
      WHERE estacion_id = ? AND estado = 'activa'`,
  ).run(ahora_s, ahora_s, datos.estacionId);
  const r = db
    .prepare(
      `INSERT INTO aclimataciones (estacion_id, cultivo_id, perfil, perfil_nombre, destino, origen, origen_nombre, inicio, dias, cada_h, paso, clave, actualizada_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .run(
      datos.estacionId,
      datos.cultivoId,
      datos.destino.id,
      datos.destino.nombre,
      datos.cultivoId === null ? JSON.stringify({ consignas: datos.destino.consignas, luz: datos.destino.luz, luz_brillo_pct: datos.destino.luz_brillo_pct ?? null, luces: datos.destino.luces ?? null } satisfies DestinoSuelto) : null,
      JSON.stringify(datos.origen),
      datos.origenNombre,
      ahora_s,
      datos.plan.dias,
      datos.plan.cada_h,
      claveDe(1, datos.tramo, datos.enPlaca),
      ahora_s,
    );
  return db.prepare("SELECT * FROM aclimataciones WHERE id = ?").get(Number(r.lastInsertRowid)) as unknown as FilaAclimatacion;
}

/**
 * Lo que identifica una escritura: el paso y, con el horario en la web, el tramo de día o de noche
 * en que se pone (con el horario en la placa se escriben los dos tramos a la vez).
 */
function claveDe(paso: number, tramo: TramoEnVigor | null, enPlaca: boolean): string {
  return enPlaca || !tramo ? String(paso) : `${paso}:${tramo.inicio}`;
}

function cerrar(f: FilaAclimatacion, estado: Exclude<EstadoFila, "activa">, motivo: string, ahora_s: number, db: DatabaseSync): void {
  db.prepare("UPDATE aclimataciones SET estado = ?, fin = ?, fin_motivo = ?, actualizada_en = ? WHERE id = ? AND estado = 'activa'").run(
    estado,
    ahora_s,
    motivo,
    ahora_s,
    f.id,
  );
}

/** Un cambio de fase sin aclimatación llega a la caja: la que tuviera en curso se acaba ahí. */
export function cerrarAclimatacionPorCambio(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): void {
  const f = aclimatacionDe(estacionId, db);
  if (f) cerrar(f, "parada", "llega otro cambio de fase", ahora_s, db);
}

/**
 * Para la aclimatación de una caja: se queda con las consignas que tiene. Se le quita también el
 * ciclo día y noche de la web, que si no la llevaría al perfil entero en el siguiente tramo; con el
 * horario en la placa, esta sigue alternando las de día y las de noche del paso en que se paró.
 * Devuelve la que se ha parado, o `null` si no había.
 */
export function pararAclimatacion(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): FilaAclimatacion | null {
  const f = aclimatacionDe(estacionId, db);
  if (!f) return null;
  cerrar(f, "parada", "parada desde la web", ahora_s, db);
  db.prepare("DELETE FROM ciclos WHERE estacion_id = ?").run(estacionId);
  anotarEvento(
    estacionId,
    {
      tipo: "aclimatacion_parada",
      gravedad: "info",
      mensaje: `Aclimatación ${haciaDonde(f)} parada desde la web en el ${textoPaso(planDe(f), Math.max(1, f.paso))}: la caja se queda con las consignas que tiene.`,
      datos: { cultivo: f.cultivo_id, perfil: f.perfil, paso: f.paso, pasos: pasosDe(planDe(f)), origen: "web" },
    },
    ahora_s,
    db,
  );
  return f;
}

/**
 * Pide ir ya al final: la vuelta siguiente (`revisarAclimataciones`) pone el perfil entero y la da
 * por terminada. Devuelve `false` si la caja no tiene ninguna en curso.
 */
export function saltarAlFinal(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare(
      `UPDATE aclimataciones SET saltada_en = ?, clave_manual = NULL, clave_fallo = NULL, fallo = NULL, actualizada_en = ?
        WHERE estacion_id = ? AND estado = 'activa'`,
    )
    .run(ahora_s, ahora_s, estacionId);
  return Number(r.changes) > 0;
}

/**
 * Deja que la aclimatación vuelva a poner ya las consignas del paso en vigor, sin esperar al
 * siguiente, tras un cambio a mano o un paso que la estación no admitió. `false` si no hay.
 */
export function volverALaAclimatacion(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): boolean {
  const r = db
    .prepare(
      `UPDATE aclimataciones SET clave = NULL, clave_manual = NULL, clave_fallo = NULL, fallo = NULL, actualizada_en = ?
        WHERE estacion_id = ? AND estado = 'activa'`,
    )
    .run(ahora_s, estacionId);
  return Number(r.changes) > 0;
}

/** Lo que enseñan el panel de la caja, «Cómo va» del cultivo y el calendario. */
export interface EstadoAclimatacion {
  id: number;
  estacion_id: number;
  /** `null` en una suelta: no es de ningún cultivo. */
  cultivo_id: number | null;
  cultivo_nombre: string;
  /** El perfil al que va; en una suelta, uno que solo lleva las consignas elegidas (`perfilSuelto`). */
  perfil: Perfil;
  /** De qué perfil partía; vacío si partía de las consignas que tenía la caja. */
  origen_nombre: string;
  plan: PlanAclimatacion;
  inicio: number;
  /** El paso que toca ahora, el día en que cae y cuántos pasos son. */
  paso: number;
  dia: number;
  pasos: number;
  /** El perfil como queda en este paso: sus consignas de día y de noche y el brillo de sus luces. */
  hoy: Perfil;
  /** Con variante de noche, el tramo en vigor; `null` sin ella. */
  tramo: TramoEnVigor | null;
  /** Cuándo empieza el paso siguiente; `null` en el último. */
  siguiente_s: number | null;
  /** Cuándo empieza el último paso: desde ahí la caja tiene el perfil entero. */
  final_s: number;
  /** Las consignas de este paso ya están puestas (o lo estaban antes de un cambio a mano). */
  aplicado: boolean;
  /** Alguien las ha cambiado a mano en este paso. */
  manual: boolean;
  /** La estación no admitió las de este paso. */
  fallo: string | null;
  /** La persona ha pedido saltar al final y aún no se ha podido poner. */
  saltando: boolean;
  en_placa: boolean;
}

/** Estado de la aclimatación de una caja, o `null` si no tiene ninguna en curso. */
export function estadoAclimatacion(
  estacionId: number,
  ahora_s: number = Math.floor(Date.now() / 1000),
  zona: string = zonaHoraria(),
  db: DatabaseSync = dbCompartida(),
): EstadoAclimatacion | null {
  const f = aclimatacionDe(estacionId, db);
  if (!f || motivoFin(f, db) !== null) return null;
  const perfil = destinoDe(f, db);
  const estacion = buscarEstacion(estacionId, db);
  if (!perfil || !estacion) return null;
  const plan = planDe(f);
  const pasos = pasosDe(plan);
  const paso = pasoQueToca(f, ahora_s);
  // En una caja sin la capacidad `tramos`, el perfil sin sus tramos de más: solo su día y su noche.
  const hoy = perfilDelPaso(origenDe(f), perfilParaCaja(estacion, perfil), paso, pasos);
  const tramo = tramoDelPerfil(hoy, ahora_s, zona);
  const enPlaca = f.cultivo_id !== null && cicloEnPlaca(estacion);
  const clave = claveDe(paso, tramo, enPlaca);
  return {
    id: f.id,
    estacion_id: estacionId,
    cultivo_id: f.cultivo_id,
    cultivo_nombre: f.cultivo_id === null ? "" : buscarCultivo(f.cultivo_id, db)!.nombre,
    perfil,
    origen_nombre: f.origen_nombre,
    plan,
    inicio: f.inicio,
    paso,
    dia: diaDelPaso(plan, paso),
    pasos,
    hoy,
    tramo,
    siguiente_s: paso < pasos ? inicioDelPaso(plan, f.inicio, paso + 1) : null,
    final_s: inicioDelPaso(plan, f.inicio, pasos),
    aplicado: f.clave === clave,
    manual: f.clave_manual === clave,
    fallo: f.clave_fallo === clave ? f.fallo : null,
    saltando: f.saltada_en !== null,
    en_placa: enPlaca,
  };
}

export interface OpcionesAclimataciones {
  db?: DatabaseSync;
  ahora: number;
  zona?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Se llama con las consignas que quedan en uso tras cada escritura. */
  alAplicar?: (estacionId: number, consignas: Consignas) => void;
  /** Lo mismo con las funciones, tras cambiar el brillo de las luces. */
  alPonerLuz?: (estacionId: number, funciones: FuncionesEstacion) => void;
  /** Revisar solo esta caja (los botones de saltar al final y de volver). */
  estacionId?: number;
}

export interface ResultadoAclimataciones {
  /** Cajas a las que se ha escrito un paso (o su tramo de día o de noche). */
  aplicados: number[];
  /** Cajas que ya tenían las consignas del paso: solo se apunta. */
  confirmados: number[];
  /** Cajas en las que se ha visto un cambio a mano. */
  manuales: number[];
  /** Cajas que han llegado al final. */
  terminados: number[];
  /** Cajas cuya aclimatación se ha parado sola (el cultivo ya no manda, el perfil ya no existe). */
  parados: number[];
  /** Cajas cuyo paso no admite la estación. */
  fallidos: number[];
  /** Cajas en pausa, fuera de servicio o que no responden: se mira en la vuelta siguiente. */
  esperando: number[];
}

/**
 * Una vuelta de la aclimatación: pone en cada caja que se aclimata las consignas del paso que
 * toca ahora, si no las tiene. La llama el planificador cada minuto, tras los cambios de fase y
 * antes del ciclo día y noche.
 */
export async function revisarAclimataciones(opciones: OpcionesAclimataciones): Promise<ResultadoAclimataciones> {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora = opciones.ahora;
  const resultado: ResultadoAclimataciones = { aplicados: [], confirmados: [], manuales: [], terminados: [], parados: [], fallidos: [], esperando: [] };
  const filas = (
    opciones.estacionId === undefined
      ? db.prepare("SELECT * FROM aclimataciones WHERE estado = 'activa' ORDER BY estacion_id").all()
      : db.prepare("SELECT * FROM aclimataciones WHERE estado = 'activa' AND estacion_id = ?").all(opciones.estacionId)
  ) as unknown as FilaAclimatacion[];

  /** La da por parada y lo apunta: la caja se queda con las consignas del último paso. */
  const parar = (fila: FilaAclimatacion, motivo: string) => {
    const plan = planDe(fila);
    cerrar(fila, "parada", motivo, ahora, db);
    anotarEvento(
      fila.estacion_id,
      {
        tipo: "aclimatacion_parada",
        gravedad: "info",
        mensaje: `Se para la aclimatación ${haciaDonde(fila)} en el ${textoPaso(plan, Math.max(1, fila.paso))}: ${motivo}. La caja se queda con las consignas que tiene.`,
        datos: { cultivo: fila.cultivo_id, perfil: fila.perfil, paso: fila.paso, pasos: pasosDe(plan) },
      },
      ahora,
      db,
    );
    resultado.parados.push(fila.estacion_id);
  };

  for (const fila of filas) {
    const plan = planDe(fila);
    const pasos = pasosDe(plan);
    const destino = destinoDe(fila, db);
    const hacia = haciaDonde(fila);
    const parada = motivoFin(fila, db) ?? (destino ? null : "el perfil ya no existe");
    const estacion = buscarEstacion(fila.estacion_id, db);
    if (parada !== null || !destino || !estacion) {
      parar(fila, parada ?? "la caja ya no existe");
      continue;
    }
    const paso = pasoQueToca(fila, ahora);
    // En una caja sin la capacidad `tramos`, sin los tramos de más del perfil: su día y su noche.
    const perfil = perfilDelPaso(origenDe(fila), perfilParaCaja(estacion, destino), paso, pasos);
    const tramo = tramoDelPerfil(perfil, ahora, zona);
    // Una suelta no lleva noche: se escribe como cualquier cambio de consignas, sin tocar el ciclo de la placa.
    const enPlaca = fila.cultivo_id !== null && cicloEnPlaca(estacion);
    const clave = claveDe(paso, tramo, enPlaca);
    // Cambiadas a mano o rechazadas en este paso: hasta el siguiente no se toca.
    if (fila.clave_manual === clave || fila.clave_fallo === clave) continue;
    const deseadas = consignasDelTramo(perfil, tramo?.tramo ?? "dia");
    const hastaCuando = paso < pasos ? `el paso siguiente (${momento(inicioDelPaso(plan, fila.inicio, paso + 1), ahora, zona)})` : "que acabe";
    try {
      const cliente = clienteDe(estacion, { timeoutMs: opciones.timeoutMs ?? 5_000, fetch: opciones.fetch }, db);
      const estado = await cliente.estado();
      if (estado.pausa?.activa || fueraDeServicio(estado)) {
        resultado.esperando.push(estacion.id);
        continue;
      }
      if (fila.cultivo_id === null && estado.ciclo?.activo) {
        parar(fila, "la caja alterna ahora consignas de día y de noche");
        continue;
      }
      const puesto = fila.clave === clave;
      const manual = () => {
        db.prepare("UPDATE aclimataciones SET clave_manual = ?, actualizada_en = ? WHERE id = ?").run(clave, ahora, fila.id);
        anotarEvento(
          estacion.id,
          {
            tipo: "aclimatacion_manual",
            gravedad: "info",
            mensaje: `Consignas cambiadas a mano: la aclimatación ${hacia} no las toca hasta ${enPlaca || !tramo || paso === pasos ? hastaCuando : `las ${horaDe(tramo.fin, zona)} o ${hastaCuando}`}.`,
            datos: { cultivo: fila.cultivo_id, perfil: destino.id, paso, pasos },
          },
          ahora,
          db,
        );
        resultado.manuales.push(estacion.id);
      };
      const fallo = (detalles: Parameters<typeof mensajeDeDetalle>[0][]) => {
        const motivo = `la estación no admite las consignas de este paso (${detalles.map(mensajeDeDetalle).join("; ")})`;
        db.prepare("UPDATE aclimataciones SET clave_fallo = ?, fallo = ?, actualizada_en = ? WHERE id = ?").run(clave, motivo, ahora, fila.id);
        anotarEvento(
          estacion.id,
          {
            tipo: "aclimatacion_fallida",
            gravedad: "aviso",
            mensaje: `No se ha puesto el ${textoPaso(plan, paso)} de la aclimatación ${hacia}: ${motivo}. La caja sigue con las que tenía hasta ${hastaCuando}.`,
            datos: { cultivo: fila.cultivo_id, perfil: destino.id, paso, pasos },
          },
          ahora,
          db,
        );
        resultado.fallidos.push(estacion.id);
      };

      let antes: Consignas;
      let nuevas: Consignas;
      let escrito: boolean;
      if (enPlaca) {
        const dia = await cliente.consignasDeDia();
        const ciclo = (await cliente.funciones()).ciclo;
        if (!ciclo) throw new Error("/api/funciones no trae el grupo ciclo");
        const delTramo = !tramo || !ciclo.activo || tramo.tramo === "dia"
          ? dia
          : tramo.tramo === "noche"
            ? ciclo.noche
            : (ciclo.tramos?.find((t) => idDeExtra(t.desde_min) === tramo.tramo)?.consignas ?? dia);
        if (puesto && !coinciden(delTramo, deseadas)) {
          manual();
          continue;
        }
        const plan_ = await prepararPerfilEnPlaca(cliente, perfil, { dia, ciclo });
        if (!plan_.ok) {
          fallo(plan_.detalles);
          continue;
        }
        if (plan_.pendiente) await plan_.aplicar();
        // El paso ya estaba puesto y lo que faltaba no era lo que está en vigor: arreglado sin más.
        if (puesto) continue;
        antes = delTramo;
        nuevas = plan_.delTramo(tramo?.tramo);
        escrito = plan_.pendiente;
      } else {
        antes = await cliente.consignas();
        const ok = coinciden(antes, deseadas);
        if (puesto) {
          if (!ok) manual();
          continue;
        }
        nuevas = antes;
        if (!ok) {
          const cambio = cambioParaCaja(antes, deseadas);
          const previa = combinarYValidar(antes, cambio);
          if (!previa.ok) {
            fallo(previa.detalles);
            continue;
          }
          nuevas = await cliente.cambiarConsignas(cambio);
        }
        escrito = !ok;
      }
      if (escrito) opciones.alAplicar?.(estacion.id, nuevas);
      (escrito ? resultado.aplicados : resultado.confirmados).push(estacion.id);

      // El brillo de las luces, una vez por paso: después, lo que se cambie a mano se respeta.
      const pasoNuevo = paso !== fila.paso;
      let avisoLuz = "";
      if (pasoNuevo && (perfil.luces || perfil.luz_brillo_pct != null)) {
        const planLuz = await prepararLuz(estacion, cliente, perfil);
        const luz = planLuz && (await planLuz.aplicar({ ahora_s: ahora, db }));
        if (luz?.estado === "puesta") opciones.alPonerLuz?.(estacion.id, luz.funciones);
        if (luz?.estado === "rechazada") avisoLuz = ` ${luz.texto}`;
      }

      db.prepare("UPDATE aclimataciones SET paso = ?, clave = ?, clave_manual = NULL, clave_fallo = NULL, fallo = NULL, actualizada_en = ? WHERE id = ?").run(
        paso,
        clave,
        ahora,
        fila.id,
      );
      const ultimo = paso === pasos;
      if (ultimo) {
        cerrar(fila, "terminada", fila.saltada_en !== null ? "saltada al final desde la web" : "", ahora, db);
        // Desde aquí manda el perfil entero, con su ciclo día y noche si lo tiene.
        if (fila.cultivo_id !== null) fijarCiclo(estacion.id, fila.cultivo_id, destino, tramo, ahora, db);
        resultado.terminados.push(estacion.id);
      }
      // Un evento por paso, no por vuelta; con el horario en la web, además, uno por tramo.
      if (pasoNuevo) {
        const saltados = paso - fila.paso - 1;
        // En una caja que no regula por VPD va la humedad del perfil: es lo que se ha puesto.
        const enCaja = tieneVpd(antes) ? deseadas : sinVpd(deseadas);
        const tarde = fila.saltada_en !== null ? " (se salta al final desde la web)" : saltados > 0 ? ` (${saltados === 1 ? "un paso anterior no se llegó a poner" : `${saltados} pasos anteriores no se llegaron a poner`})` : "";
        anotarEvento(
          estacion.id,
          {
            tipo: "aclimatacion_paso",
            gravedad: avisoLuz ? "aviso" : "info",
            mensaje: ultimo
              ? `Aclimatación terminada${tarde}: la caja ya tiene ${fila.cultivo_id === null ? "las consignas elegidas" : `el perfil «${destino.nombre}» entero`} (${textoValores(enCaja)}${tramo ? `, ${deTramo(tramo.tramo)}` : ""}).${avisoLuz}`
              : `Aclimatación ${hacia}, ${textoPaso(plan, paso)}${tarde}: ${textoValores(enCaja)}${tramo ? `, ${deTramo(tramo.tramo)}` : ""}${escrito ? "" : " (la caja ya tenía esas consignas)"}.${avisoLuz}`,
            datos: { cultivo: fila.cultivo_id, perfil: destino.id, paso, pasos, ...(tramo ? { tramo: tramo.tramo } : {}), ...(ultimo ? { fin: true } : {}), ...cambiosDeConsignas(antes, nuevas) },
          },
          ahora,
          db,
        );
      } else if (tramo && !enPlaca) {
        anotarEvento(
          estacion.id,
          {
            tipo: "ciclo_tramo",
            gravedad: "info",
            mensaje: `Ciclo día y noche: ${empiezaTramo(tramo.tramo)} con el perfil «${destino.nombre}» a medio aclimatar (${textoPaso(plan, paso)}), hasta las ${horaDe(tramo.fin, zona)}${escrito ? "" : " (la caja ya tenía esas consignas)"}.`,
            datos: { cultivo: fila.cultivo_id, perfil: destino.id, tramo: tramo.tramo, hasta: tramo.fin, paso, pasos, ...cambiosDeConsignas(antes, nuevas) },
          },
          ahora,
          db,
        );
      }
    } catch (e) {
      // La caja no responde: se reintenta en la vuelta siguiente, sin llenar el registro.
      console.warn(`[setops] Aclimatación de «${estacion.nombre}»: ${(e as Error).message}`);
      resultado.esperando.push(estacion.id);
    }
  }
  return resultado;
}

/** «hoy a las 9:30», «mañana a las 9:30» o «el 4/1 a las 9:30». */
export function momento(t_s: number, ahora_s: number, zona: string): string {
  const dia = (s: number) => {
    const p = partesLocales(s, zona);
    return `${p.anio}-${p.mes}-${p.dia}`;
  };
  const hora = `a las ${horaDe(t_s, zona)}`;
  if (dia(t_s) === dia(ahora_s)) return `hoy ${hora}`;
  if (dia(t_s) === dia(ahora_s + 86_400)) return `mañana ${hora}`;
  const p = partesLocales(t_s, zona);
  return `el ${p.dia}/${p.mes} ${hora}`;
}
