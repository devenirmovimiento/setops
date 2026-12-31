// Cambios de fase programados: aplicar un perfil de cultivo (src/lib/perfiles.ts) a la
// estación de un cultivo en una fecha y hora, p. ej. pasar de incubación a fructificación
// a los 14 días. Los guarda la tabla `programaciones` y los aplica el planificador, que
// arranca con el servidor (instrumentation.ts) y da una vuelta por minuto.
//
// Reglas:
// - Una programación vencida se aplica una sola vez: el paso a `aplicada` se hace con
//   `WHERE estado = 'pendiente'` y las vueltas no se solapan.
// - Si la estación no responde, se reintenta en cada vuelta durante 24 h desde la hora
//   programada; después queda `fallida`. Tras reiniciar la web pasa lo mismo: lo vencido
//   hace menos de 24 h se aplica y lo más antiguo se marca fallido sin aplicarlo tarde.
// - Se manda solo humedad, CO₂, temperatura y renovación (`PUT /api/consignas`): los
//   tiempos máximos son salvaguardas de la caja y no se tocan.
// - Si el perfil lleva horario de luz (src/lib/luz-caja.ts), se pone justo antes que las consignas
//   y se reintenta con ellas. Una caja sin luz, o que no admite el horario, no falla: recibe las
//   consignas y se dice en el detalle de la programación y en el registro. Su umbral de riego
//   (src/lib/riego-caja.ts), igual.
// - Cada aplicación deja una anotación de tipo `fase` en el diario del cultivo y un
//   evento en la estación.
// - Al llegar a un cambio de fase de receta (aplicado, solo anotado o fallido) se crean las
//   tareas plantilla de esa fase (src/lib/tareas-receta.ts), sin repetir las que ya creó
//   el cambio de fase a mano.
// - Al llegar a un cambio de fase de receta, si el cultivo ya no tiene nada más programado,
//   se programa la siguiente transición por días de su receta (src/lib/transiciones.ts): en
//   una receta con ramas no se puede programar todo de antemano.
// - Un cambio a una fase que se pasa fuera de la caja (`fuera`, src/lib/recetas.ts) no habla
//   con la estación: saca el cultivo de la caja (`sacarDeLaCaja` en src/lib/cultivos.ts), lo
//   anota en su diario y deja un evento en la caja, que sigue con las consignas que tenía (si
//   se queda vacía, se dice: lo que haga con ella lo decide la persona). No hay nada que
//   aplicar tarde, así que vale también pasadas las 24 h. El siguiente cambio de fase lo
//   vuelve a meter antes de aplicar su perfil. Las tareas de sacarlo y de volver a meterlo las
//   crea src/lib/tareas-receta.ts.
// - En una caja con varios cultivos solo aplica el perfil el que manda
//   (src/lib/cultivos.ts). Las programaciones de los demás, al llegar su hora, solo anotan
//   la fase en su diario: quedan `aplicada` con el detalle de por qué no se tocó la caja.
// - Si la web está apagada a la hora programada, la caja sigue con las consignas que
//   tenía: el control vive en el ESP32.
// - Si el perfil tiene variante de noche activada (src/lib/ciclo.ts), se aplica la del tramo
//   en que cae el cambio (a media noche, la de noche) y queda apuntado el ciclo de la caja.
//   Después, cada vuelta pone el tramo que toque en las cajas con ciclo (`revisarCiclos`).
// - Si el cambio pide aclimatar (`aclimatar_dias`, de la fase de la receta o de «Aplicar poco a
//   poco»), no se pone el perfil entero sino su primer paso, y queda abierta la aclimatación de la
//   caja (src/lib/aclimatacion.ts): cada vuelta pone el paso que toque (`revisarAclimataciones`).
//   Un cambio de fase sin ella cierra la que hubiera y se aplica entero, como siempre.

import type { DatabaseSync } from "node:sqlite";
import { ErrorEstacion } from "./api-estacion/cliente";
import { avisoSinVpd, cambioParaCaja, combinarYValidar, sinVpd, tieneVpd } from "./api-estacion/consignas";
import type { Consignas, ConsignasParciales, FuncionesEstacion } from "./api-estacion/tipos";
import { mensajeDeDetalle, type ConsignasPerfil } from "./consignas-formulario";
import {
  cicloEnPlaca,
  fijarCiclo,
  prepararPerfilEnPlaca,
  revisarCiclos,
  tramoDelPerfil,
  consignasDelTramo,
  deTramo,
  perfilParaCaja,
  type ResultadoCiclos,
} from "./ciclo";
import {
  abrirAclimatacion,
  cerrarAclimatacionPorCambio,
  necesitaBrillos,
  origenDeCaja,
  revisarAclimataciones,
  textoValores,
  type ResultadoAclimataciones,
} from "./aclimatacion";
import { HORAS_DE_FABRICA, MENSAJE_PLAN_INVALIDO, leerPlan, pasosDe, perfilDelPaso, textoPaso, textoPlan, type PlanAclimatacion } from "./aclimatacion-pasos";
import { anotar, buscarCultivo, sacarDeLaCaja, volverALaCaja } from "./cultivos";
import { db as dbCompartida } from "./db";
import { avisarCultivo } from "./en-vivo-servidor";
import { buscarEstacion, clienteDe } from "./estaciones";
import { anotarEvento, cambiosDeConsignas } from "./eventos";
import { prepararLuz } from "./luz-caja";
import { prepararRiego } from "./riego-caja";
import { buscarPerfil as perfilPorId, type Perfil } from "./perfiles";
import { etiquetaFase } from "./recetas";
import { tareasAlEntrarEnFase } from "./tareas-receta";
import { continuarRecorrido } from "./transiciones";
import { zonaHoraria } from "./zona-horaria";

export type EstadoProgramacion = "pendiente" | "aplicada" | "fallida" | "cancelada";

export const ESTADOS_PROGRAMACION: Record<EstadoProgramacion, string> = {
  pendiente: "Pendiente",
  aplicada: "Aplicada",
  fallida: "Fallida",
  cancelada: "Cancelada",
};

/** Cuánto se sigue reintentando una programación vencida que no se ha podido aplicar. */
export const MARGEN_REINTENTO_S = 24 * 3600;
/** Cada cuánto revisa el planificador las programaciones vencidas. */
export const PERIODO_PLANIFICADOR_MS = 60_000;
/** Tiempo de espera de cada petición a la estación. */
export const TIMEOUT_PLANIFICADOR_MS = 5_000;
/** Holgura para programar «ahora mismo» con la hora de un formulario (sin segundos). */
const HOLGURA_PASADO_S = 120;

export interface Programacion {
  id: number;
  cultivo_id: number;
  /** Id del perfil (`predefinido:<clave>` o `propio:<id>`). */
  perfil: string;
  /** Nombre del perfil al programarlo. */
  perfil_nombre: string;
  /** Segundos Unix. */
  cuando: number;
  estado: EstadoProgramacion;
  detalle: string;
  creada_en: number;
  actualizada_en: number;
  /** Fase de la receta del cultivo a la que corresponde, o `null` si se programó a mano. */
  fase: string | null;
  /** Días que dura esa fase según la receta; `null` sin receta o en una fase sin fin. */
  fase_dias: number | null;
  /**
   * Nodo de la receta (posición de la fase, desde 0) al que entra el cultivo. `null` en las
   * programadas a mano y en las anteriores a las recetas con ramas: entonces se busca por `fase`.
   */
  nodo: number | null;
  /** Vuelta en esa fase: 1 la primera vez que el cultivo entra en ella, 2 la segunda… `null` sin fase. */
  vuelta: number | null;
  /** Nombre de la receta a la que pertenece la fase; `null` sin fase. */
  receta: string | null;
  /** 1 si la fase se pasa fuera de la caja: al llegar no se aplica el perfil, el cultivo sale de la caja. */
  fuera: number;
  /** Segundos Unix en que se canceló desde la web y pasó a la papelera (src/lib/papelera.ts); `null` si no. */
  borrada_en: number | null;
  /** Días en los que se pone el perfil poco a poco (src/lib/aclimatacion.ts); 0, de golpe. */
  aclimatar_dias: number;
  /** Con aclimatación, cada cuántas horas hay un paso. */
  aclimatar_cada_h: number;
}

/** El plan de aclimatación de un cambio de fase, o `null` si se aplica de golpe (o solo tendría un paso). */
export function planDeProgramacion(p: Pick<Programacion, "aclimatar_dias" | "aclimatar_cada_h">): PlanAclimatacion | null {
  const plan = leerPlan(p.aclimatar_dias, p.aclimatar_cada_h) ?? null;
  return plan && pasosDe(plan) > 1 ? plan : null;
}

export class ProgramacionInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ProgramacionInvalida";
  }
}

const ahoraReal = () => Math.floor(Date.now() / 1000);

function buscarPerfil(id: string, db: DatabaseSync): Perfil | null {
  return perfilPorId(id, db);
}

export function buscarProgramacion(id: number, db: DatabaseSync = dbCompartida()): Programacion | null {
  return (db.prepare("SELECT * FROM programaciones WHERE id = ?").get(id) ?? null) as Programacion | null;
}

/** Programa un perfil para la estación de un cultivo en curso. */
export function programar(
  cultivoId: number,
  datos: {
    perfil: string;
    cuando: number;
    fase?: { nombre: string; dias: number | null; nodo?: number | null; vuelta?: number; receta?: string | null; fuera?: boolean };
    /** Poner el perfil poco a poco (src/lib/aclimatacion.ts); sin él o `null`, de golpe. */
    aclimatar?: PlanAclimatacion | null;
  },
  ahora_s: number = ahoraReal(),
  db: DatabaseSync = dbCompartida(),
): Programacion {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) throw new ProgramacionInvalida("Ese cultivo no existe.");
  if (cultivo.fin !== null) throw new ProgramacionInvalida("El cultivo está cerrado: no se le pueden programar cambios.");
  const perfil = buscarPerfil(datos.perfil, db);
  if (!perfil) throw new ProgramacionInvalida("Elige un perfil que exista.");
  if (!Number.isFinite(datos.cuando)) throw new ProgramacionInvalida("Falta la fecha y hora o no es válida.");
  const cuando = Math.floor(datos.cuando);
  if (cuando < ahora_s - HOLGURA_PASADO_S) throw new ProgramacionInvalida("La fecha y hora ya ha pasado.");
  // Una fase que se pasa fuera de la caja no aplica ningún perfil: no hay nada que aclimatar.
  const aclimatar = datos.fase?.fuera ? null : (datos.aclimatar ?? null);
  if (aclimatar && leerPlan(aclimatar.dias, aclimatar.cada_h) == null) throw new ProgramacionInvalida(MENSAJE_PLAN_INVALIDO);
  const r = db
    .prepare(
      `INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, creada_en, actualizada_en, fase, fase_dias, nodo, vuelta, receta, fuera, aclimatar_dias, aclimatar_cada_h)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cultivoId,
      perfil.id,
      perfil.nombre,
      cuando,
      ahora_s,
      ahora_s,
      datos.fase?.nombre ?? null,
      datos.fase?.dias ?? null,
      datos.fase?.nodo ?? null,
      datos.fase ? (datos.fase.vuelta ?? 1) : null,
      datos.fase ? (datos.fase.receta ?? cultivo.receta ?? null) : null,
      datos.fase?.fuera ? 1 : 0,
      aclimatar?.dias ?? 0,
      aclimatar?.cada_h ?? HORAS_DE_FABRICA,
    );
  avisarCultivo("fase", cultivoId, db);
  return buscarProgramacion(Number(r.lastInsertRowid), db)!;
}

/**
 * Cancela una programación pendiente y la manda a la papelera (src/lib/papelera.ts): sale de
 * la lista del cultivo y se puede recuperar durante 30 días. Devuelve `null` si no existía;
 * si ya no estaba pendiente, la deja como está.
 */
export function cancelarProgramacion(
  id: number,
  ahora_s: number = ahoraReal(),
  db: DatabaseSync = dbCompartida(),
): Programacion | null {
  db.prepare(
    `UPDATE programaciones SET estado = 'cancelada', detalle = 'Cancelada desde la web.', actualizada_en = ?, borrada_en = ?
      WHERE id = ? AND estado = 'pendiente'`,
  ).run(ahora_s, ahora_s, id);
  const p = buscarProgramacion(id, db);
  if (p) avisarCultivo("fase", p.cultivo_id, db);
  return p;
}

/** Programaciones de un cultivo, por fecha (las próximas primero dentro de las pendientes). Sin las de la papelera. */
export function listarProgramaciones(cultivoId: number, db: DatabaseSync = dbCompartida()): Programacion[] {
  return db
    .prepare(
      `SELECT * FROM programaciones WHERE cultivo_id = ? AND borrada_en IS NULL
        ORDER BY (estado = 'pendiente') DESC, cuando, id`,
    )
    .all(cultivoId) as unknown as Programacion[];
}

/** `listarProgramaciones` de varios cultivos con una sola consulta: por id, en el mismo orden. Todos están en el mapa. */
export function programacionesDeCultivos(cultivoIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, Programacion[]> {
  const porCultivo = new Map<number, Programacion[]>(cultivoIds.map((id) => [id, []]));
  if (cultivoIds.length === 0) return porCultivo;
  const filas = db
    .prepare(
      `SELECT * FROM programaciones WHERE cultivo_id IN (SELECT value FROM json_each(?)) AND borrada_en IS NULL
        ORDER BY cultivo_id, (estado = 'pendiente') DESC, cuando, id`,
    )
    .all(JSON.stringify(cultivoIds)) as unknown as Programacion[];
  for (const f of filas) porCultivo.get(f.cultivo_id)!.push(f);
  return porCultivo;
}

function cambiarEstado(
  id: number,
  estado: EstadoProgramacion,
  detalle: string,
  ahora_s: number,
  db: DatabaseSync,
): boolean {
  const r = db
    .prepare(
      `UPDATE programaciones SET estado = ?, detalle = ?, actualizada_en = ?
        WHERE id = ? AND estado = 'pendiente'`,
    )
    .run(estado, detalle, ahora_s, id);
  if (Number(r.changes) === 0) return false;
  const p = buscarProgramacion(id, db);
  if (p) avisarCultivo("fase", p.cultivo_id, db);
  return true;
}

/** Fallo que no se arregla reintentando (perfil borrado, consignas rechazadas). */
class FalloDefinitivo extends Error {}

export interface OpcionesPlanificador {
  db?: DatabaseSync;
  /** Reloj en segundos Unix (los tests lo simulan). */
  ahora?: () => number;
  /** `fetch` para hablar con las estaciones (los tests pueden cambiarlo). */
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Se llama con las consignas que quedan en uso tras aplicar un perfil (el recolector las recuerda). */
  alAplicar?: (estacionId: number, consignas: Consignas) => void;
  /** Lo mismo con los parámetros de las funciones, tras poner el horario de luz o el umbral de riego de un perfil. */
  alPonerLuz?: (estacionId: number, funciones: FuncionesEstacion) => void;
  /** Se llama tras cada cambio de estado, para refrescar las páginas. */
  alCambiar?: (p: Programacion) => void;
  /** Zona horaria de los días de las tareas de receta; por defecto, la de la web. */
  zona?: string;
}

export interface ResultadoVuelta {
  aplicadas: number[];
  fallidas: number[];
  reintentos: number[];
  canceladas: number[];
}

export class Planificador {
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private enMarcha: Promise<ResultadoVuelta> | null = null;
  /** Lo que hizo el ciclo día y noche en la última vuelta (src/lib/ciclo.ts). */
  ultimosCiclos: ResultadoCiclos | null = null;
  /** Lo que hizo la aclimatación en la última vuelta (src/lib/aclimatacion.ts). */
  ultimasAclimataciones: ResultadoAclimataciones | null = null;

  constructor(private readonly opciones: OpcionesPlanificador = {}) {
    this.db = () => opciones.db ?? dbCompartida();
    this.ahora = opciones.ahora ?? ahoraReal;
  }

  /** Revisa las programaciones vencidas. Si ya hay una vuelta en marcha, espera a esa. */
  vuelta(): Promise<ResultadoVuelta> {
    this.enMarcha ??= this.hacerVuelta().finally(() => {
      this.enMarcha = null;
    });
    return this.enMarcha;
  }

  private async hacerVuelta(): Promise<ResultadoVuelta> {
    const db = this.db();
    const ahora = this.ahora();
    const resultado: ResultadoVuelta = { aplicadas: [], fallidas: [], reintentos: [], canceladas: [] };
    const vencidas = db
      .prepare("SELECT * FROM programaciones WHERE estado = 'pendiente' AND cuando <= ? ORDER BY cuando, id")
      .all(ahora) as unknown as Programacion[];
    for (const p of vencidas) {
      try {
        const r = await this.tratar(p, db);
        resultado[r].push(p.id);
        // El cultivo ha pasado de fase (aplicado, solo anotado o sin poder aplicarlo): sus
        // tareas de receta (src/lib/tareas-receta.ts). Un fallo aquí no toca la programación.
        if (p.fase !== null && (r === "aplicadas" || r === "fallidas")) {
          try {
            tareasAlEntrarEnFase(p, this.opciones.zona ?? zonaHoraria(), this.ahora(), db);
          } catch (e) {
            console.error(`[setops] No se pudieron crear las tareas de la fase «${p.fase}» (programación ${p.id}): ${(e as Error).message}`);
          }
          // Y, si ya no le queda nada programado, la siguiente transición por días de su
          // receta (src/lib/transiciones.ts). Las de hito o a mano esperan a que ocurran.
          try {
            continuarRecorrido(p, this.opciones.zona ?? zonaHoraria(), this.ahora(), db);
          } catch (e) {
            console.error(`[setops] No se pudo programar la fase siguiente a «${p.fase}» (programación ${p.id}): ${(e as Error).message}`);
          }
        }
      } catch (e) {
        console.error(`[setops] Fallo al tratar la programación ${p.id}: ${(e as Error).message}`);
      }
    }
    // Después de los cambios de fase, el paso que toque en cada caja que se aclimata…
    try {
      this.ultimasAclimataciones = await revisarAclimataciones({
        db,
        ahora: this.ahora(),
        zona: this.opciones.zona,
        fetch: this.opciones.fetch,
        timeoutMs: this.opciones.timeoutMs ?? TIMEOUT_PLANIFICADOR_MS,
        alAplicar: this.opciones.alAplicar,
        alPonerLuz: this.opciones.alPonerLuz,
      });
    } catch (e) {
      console.error(`[setops] Fallo en la aclimatación: ${(e as Error).message}`);
    }
    // … y el tramo de día o de noche de cada caja con ciclo.
    try {
      this.ultimosCiclos = await revisarCiclos({
        db,
        ahora: this.ahora(),
        zona: this.opciones.zona,
        fetch: this.opciones.fetch,
        timeoutMs: this.opciones.timeoutMs ?? TIMEOUT_PLANIFICADOR_MS,
        alAplicar: this.opciones.alAplicar,
      });
    } catch (e) {
      console.error(`[setops] Fallo en el ciclo día y noche: ${(e as Error).message}`);
    }
    return resultado;
  }

  private notificar(id: number, db: DatabaseSync) {
    const p = buscarProgramacion(id, db);
    if (p) this.opciones.alCambiar?.(p);
  }

  private fallar(p: Programacion, estacionId: number | null, detalle: string, db: DatabaseSync): boolean {
    const ahora = this.ahora();
    if (!cambiarEstado(p.id, "fallida", detalle, ahora, db)) return false;
    if (estacionId !== null) {
      anotarEvento(
        estacionId,
        {
          tipo: "fase_programada_fallida",
          gravedad: "aviso",
          mensaje: `No se ha aplicado el perfil programado «${p.perfil_nombre}»: ${detalle}`,
          datos: { programacion: p.id, cultivo: p.cultivo_id, perfil: p.perfil, cuando: p.cuando },
        },
        ahora,
        db,
      );
    }
    this.notificar(p.id, db);
    return true;
  }

  /**
   * Un cambio a una fase que se pasa fuera de la caja: el cultivo sale de ella y no se habla
   * con la estación. Se anota en su diario y en el registro de la caja.
   */
  private sacar(p: Programacion, db: DatabaseSync): keyof ResultadoVuelta {
    const ahora = this.ahora();
    const fase = etiquetaFase(p.fase ?? "", p.vuelta);
    if (!cambiarEstado(p.id, "aplicada", "Fase fuera de la caja: no se aplica ningún perfil.", ahora, db)) return "canceladas";
    // Sale cuando tocaba, aunque la web llegue tarde: el clima de la caja ya no era el suyo.
    const salida = sacarDeLaCaja(p.cultivo_id, Math.min(p.cuando, ahora), db);
    const cultivo = buscarCultivo(p.cultivo_id, db)!;
    anotar(cultivo.id, { tipo: "fase", texto: `${fase}: fuera de la caja (programado)`, ts: ahora }, db);
    if (salida && buscarEstacion(cultivo.estacion_id, db)) {
      const caja = salida.cajaVacia
        ? " La caja se queda vacía y sigue con las consignas que tenía: decide tú si la dejas así, la pones en pausa o le cambias las consignas."
        : salida.heredero
          ? ` En la caja pasa a mandar «${salida.heredero.nombre}»; las consignas no se han tocado.`
          : " Las consignas de la caja no se han tocado.";
      anotarEvento(
        cultivo.estacion_id,
        {
          tipo: "fase_programada",
          gravedad: salida.cajaVacia ? "aviso" : "info",
          mensaje: `El cultivo «${cultivo.nombre}» entra en «${fase}», que se pasa fuera de la caja: toca sacarlo.${caja}`,
          datos: { programacion: p.id, cultivo: cultivo.id, cuando: p.cuando, fuera: true, caja_vacia: salida.cajaVacia },
        },
        ahora,
        db,
      );
    }
    this.notificar(p.id, db);
    return "aplicadas";
  }

  private async tratar(p: Programacion, db: DatabaseSync): Promise<keyof ResultadoVuelta> {
    const ahora = this.ahora();
    let cultivo = buscarCultivo(p.cultivo_id, db);
    if (!cultivo) return "canceladas"; // Se ha borrado entretanto (ON DELETE CASCADE la borra también).
    if (cultivo.fin !== null) {
      cambiarEstado(p.id, "cancelada", "El cultivo se cerró antes de la hora programada.", ahora, db);
      this.notificar(p.id, db);
      return "canceladas";
    }
    if (p.fase !== null && Number(p.fuera) === 1) return this.sacar(p, db);
    if (p.fase !== null && cultivo.fuera_desde !== null) {
      // Sale de una fase de fuera: vuelve a su caja (antes de mirar si llega tarde: el cultivo
      // ya está en la fase nueva, se pueda aplicar su perfil o no).
      const vuelto = volverALaCaja(cultivo.id, Math.min(p.cuando, ahora), db);
      if (vuelto) {
        if (buscarEstacion(vuelto.estacion_id, db)) {
          anotarEvento(
            vuelto.estacion_id,
            {
              tipo: "fase_programada",
              gravedad: "info",
              mensaje: `El cultivo «${vuelto.nombre}» entra en «${etiquetaFase(p.fase, p.vuelta)}» y vuelve a la caja: toca meterlo.${vuelto.manda === 1 ? "" : " En la caja manda otro cultivo: sus consignas no se tocan."}`,
              datos: { programacion: p.id, cultivo: vuelto.id, cuando: p.cuando, fuera: false },
            },
            ahora,
            db,
          );
        }
        cultivo = vuelto;
      }
    }

    if (ahora - p.cuando > MARGEN_REINTENTO_S) {
      const motivo = p.detalle
        ? `pasadas 24 h sin poder aplicarlo (último error: ${p.detalle})`
        : "la web no estaba en marcha a la hora programada y han pasado más de 24 h; no se aplica tarde";
      this.fallar(p, cultivo.estacion_id, motivo, db);
      return "fallidas";
    }

    const perfil = buscarPerfil(p.perfil, db);
    if (!perfil) {
      this.fallar(p, cultivo.estacion_id, "el perfil ya no existe", db);
      return "fallidas";
    }
    const estacion = buscarEstacion(cultivo.estacion_id, db);
    if (!estacion) return "canceladas";

    if (cultivo.manda !== 1) {
      // Comparte caja y no manda: la fase se anota, las consignas no se tocan.
      const manda = db
        .prepare("SELECT nombre FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1")
        .get(estacion.id) as { nombre: string } | undefined;
      const motivo = manda
        ? `en la caja manda «${manda.nombre}»`
        : "este cultivo no manda en las consignas de la caja";
      if (!cambiarEstado(p.id, "aplicada", `Solo anotada: ${motivo}; las consignas no se han tocado.`, ahora, db)) {
        return "canceladas";
      }
      anotar(
        cultivo.id,
        { tipo: "fase", texto: `${p.fase ? `${etiquetaFase(p.fase, p.vuelta)}: ` : ""}${perfil.nombre} (programado, sin cambiar las consignas: ${motivo})`, ts: ahora },
        db,
      );
      anotarEvento(
        estacion.id,
        {
          tipo: "fase_programada",
          gravedad: "info",
          mensaje: `Fase programada «${perfil.nombre}» del cultivo «${cultivo.nombre}» anotada sin cambiar las consignas: ${motivo}`,
          datos: { programacion: p.id, cultivo: cultivo.id, perfil: perfil.id, cuando: p.cuando, solo_anotada: true },
        },
        ahora,
        db,
      );
      this.notificar(p.id, db);
      return "aplicadas";
    }

    // Solo los grupos del perfil: nunca tiempos_maximos. Con ciclo día y noche, los del
    // tramo en que cae el cambio.
    // En una caja sin la capacidad `tramos`, el del día y la noche del perfil: no sigue los de más.
    const tramo = tramoDelPerfil(perfilParaCaja(estacion, perfil), ahora, this.opciones.zona ?? zonaHoraria());
    const plan = planDeProgramacion(p);
    try {
      // Con la misma base que el resto de la vuelta (el token de la estación está en ella).
      const cliente = clienteDe(
        estacion,
        { timeoutMs: this.opciones.timeoutMs ?? TIMEOUT_PLANIFICADOR_MS, fetch: this.opciones.fetch },
        db,
      );
      const actuales = await cliente.consignas();
      // Con aclimatación no se pone el perfil entero sino su primer paso: `puesto`.
      let partida: ReturnType<typeof origenDeCaja> | null = null;
      let puesto = perfil;
      if (plan) {
        const funciones = necesitaBrillos(estacion, perfil) ? await cliente.funciones() : null;
        partida = origenDeCaja(estacion.id, cultivo.id, actuales, funciones, ahora, db);
        puesto = perfilDelPaso(partida.origen, perfil, 1, pasosDe(plan));
      }
      puesto = perfilParaCaja(estacion, puesto);
      const delPerfil: ConsignasParciales = consignasDelTramo(puesto, tramo?.tramo ?? "dia");
      const planLuz = await prepararLuz(estacion, cliente, puesto);
      const planRiego = await prepararRiego(estacion.id, cliente, perfil);
      const ponerExtras = async () => {
        const luz = planLuz && (await planLuz.aplicar({ ahora_s: this.ahora(), db }));
        if (luz?.estado === "puesta") this.opciones.alPonerLuz?.(estacion.id, luz.funciones);
        const riego = planRiego && (await planRiego.aplicar({ ahora_s: this.ahora(), db }));
        if (riego?.estado === "puesto") this.opciones.alPonerLuz?.(estacion.id, riego.funciones);
        return { luz, riego };
      };
      let extras: Awaited<ReturnType<typeof ponerExtras>>;
      let nuevas: Consignas;
      if (cicloEnPlaca(estacion)) {
        // El horario lo lleva la placa (capacidad `ciclo`): se le dejan las consignas de día
        // del perfil y su ciclo (o apagado, si el perfil no tiene variante de noche).
        const enPlaca = await prepararPerfilEnPlaca(cliente, puesto);
        if (!enPlaca.ok) throw new FalloDefinitivo(`la estación no admite ${plan ? "el primer paso del perfil" : "el perfil"} (${enPlaca.detalles.map(mensajeDeDetalle).join("; ")})`);
        // Se ha podido cancelar mientras se esperaba a la estación.
        if (buscarProgramacion(p.id, db)?.estado !== "pendiente") return "canceladas";
        extras = await ponerExtras();
        await enPlaca.aplicar();
        nuevas = enPlaca.delTramo(tramo?.tramo);
      } else {
        const cambio = cambioParaCaja(actuales, delPerfil);
        const previa = combinarYValidar(actuales, cambio);
        if (!previa.ok) throw new FalloDefinitivo(`la estación no admite ${plan ? "el primer paso del perfil" : "el perfil"} (${previa.detalles.map(mensajeDeDetalle).join("; ")})`);
        // Se ha podido cancelar mientras se esperaba a la estación.
        if (buscarProgramacion(p.id, db)?.estado !== "pendiente") return "canceladas";
        extras = await ponerExtras();
        nuevas = await cliente.cambiarConsignas(cambio);
      }
      const momento = this.ahora();
      const { luz, riego } = extras;
      // Lo que hay que saber de la luz, del riego y del VPD: que no se han tocado y por qué.
      const avisoExtras = [
        luz?.estado === "sin_luz" || luz?.estado === "rechazada" ? luz.texto : "",
        riego?.estado === "sin_riego" || riego?.estado === "rechazado" ? riego.texto : "",
        // Un perfil por VPD en una caja que no lo sabe hacer: va su humedad, y se dice.
        avisoSinVpd(actuales, delPerfil) ?? "",
      ]
        .filter(Boolean)
        .join(" ");
      if (!cambiarEstado(p.id, "aplicada", avisoExtras, momento, db)) return "canceladas";
      this.opciones.alAplicar?.(estacion.id, nuevas);
      if (plan && partida) {
        abrirAclimatacion(
          { estacionId: estacion.id, cultivoId: cultivo.id, destino: perfil, plan, origen: partida.origen, origenNombre: partida.nombre, tramo, enPlaca: cicloEnPlaca(estacion) },
          momento,
          db,
        );
      } else {
        cerrarAclimatacionPorCambio(estacion.id, momento, db);
      }
      fijarCiclo(estacion.id, cultivo.id, perfil, tramo, momento, db);
      const pocoAPoco = plan ? `, poco a poco: ${textoPlan(plan)} (${textoPaso(plan, 1)}: ${textoValores(tieneVpd(actuales) ? (delPerfil as ConsignasPerfil) : sinVpd(delPerfil as ConsignasPerfil))})` : "";
      const retraso = momento - p.cuando >= 120 ? ` (con ${Math.round((momento - p.cuando) / 60)} min de retraso)` : "";
      const conTramo = tramo ? `, con las consignas ${deTramo(tramo.tramo)}` : "";
      anotar(
        cultivo.id,
        { tipo: "fase", texto: `${p.fase ? `${etiquetaFase(p.fase, p.vuelta)}: ` : ""}${perfil.nombre} (programado${plan ? `, aclimatando ${textoPlan(plan)}` : ""})`, ts: momento },
        db,
      );
      anotarEvento(
        estacion.id,
        {
          tipo: "fase_programada",
          gravedad: luz?.estado === "rechazada" || riego?.estado === "rechazado" ? "aviso" : "info",
          mensaje: `Perfil programado «${perfil.nombre}» aplicado al cultivo «${cultivo.nombre}»${pocoAPoco}${conTramo}${retraso}${avisoExtras ? `. ${avisoExtras}` : ""}`,
          datos: {
            programacion: p.id,
            cultivo: cultivo.id,
            perfil: perfil.id,
            cuando: p.cuando,
            ...(tramo ? { tramo: tramo.tramo } : {}),
            ...(plan ? { aclimatar_dias: plan.dias, aclimatar_cada_h: plan.cada_h, paso: 1, pasos: pasosDe(plan) } : {}),
            ...(luz ? { luz: luz.estado } : {}),
            ...(riego ? { riego: riego.estado } : {}),
            ...cambiosDeConsignas(actuales, nuevas),
          },
        },
        momento,
        db,
      );
      this.notificar(p.id, db);
      return "aplicadas";
    } catch (e) {
      const definitivo =
        e instanceof FalloDefinitivo ||
        (e instanceof ErrorEstacion && (e.codigo === "consigna_invalida" || e.codigo === "json_invalido"));
      const mensaje =
        e instanceof ErrorEstacion && e.detalles.length > 0
          ? `${e.message} (${e.detalles.map(mensajeDeDetalle).join("; ")})`
          : (e as Error).message;
      if (definitivo) {
        this.fallar(p, estacion.id, mensaje, db);
        return "fallidas";
      }
      // Se reintenta en la próxima vuelta; el error queda a la vista en el detalle.
      db.prepare(
        "UPDATE programaciones SET detalle = ?, actualizada_en = ? WHERE id = ? AND estado = 'pendiente'",
      ).run(mensaje, this.ahora(), p.id);
      return "reintentos";
    }
  }

  iniciar(periodoMs = PERIODO_PLANIFICADOR_MS): void {
    if (this.temporizador) return;
    const tic = () =>
      void this.vuelta().catch((e: unknown) => console.warn(`[setops] Fallo en el planificador: ${(e as Error).message}`));
    tic();
    this.temporizador = setInterval(tic, periodoMs);
    this.temporizador.unref();
  }

  parar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }
}

const global_ = globalThis as unknown as { __setopsPlanificador?: Planificador };

/** Arranca el planificador del proceso (una vez, aunque `next dev` recargue). Se desactiva con SETOPS_PLANIFICADOR=no. */
export function iniciarPlanificador(opciones: OpcionesPlanificador = {}): void {
  if (process.env.SETOPS_PLANIFICADOR === "no") return;
  global_.__setopsPlanificador ??= new Planificador(opciones);
  global_.__setopsPlanificador.iniciar();
}
