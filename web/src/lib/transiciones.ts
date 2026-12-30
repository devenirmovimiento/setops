// Por dónde va un cultivo en el grafo de su receta (src/lib/recetas.ts) y cómo pasa de una
// fase a otra. Una receta con ramas no se puede programar entera de antemano:
//
// - Al entrar en una fase se programa el camino que sale solo de ella, por días o por fecha
//   (`cadenaPorDias`):
//   en una receta lineal, todas las fases siguientes, como siempre; en una con ramas, hasta
//   la primera fase que espera a un hito, a una persona o al cierre, o hasta volver a una
//   fase que ya está en el camino.
// - Cuando el planificador (src/lib/programaciones.ts) llega a un cambio de fase y al cultivo
//   ya no le queda nada programado, programa el camino que sigue (`continuarRecorrido`).
// - Las transiciones por hito se resuelven al anotar en el diario (`pasarPorHito`), y las
//   de a mano, al pulsar (`seguirTransicion`). Las dos, como el cambio de fase a mano a
//   cualquier fase (`cambiarFase` en src/lib/flujo.ts), pasan por `entrarEnNodo`: se cancelan
//   los cambios pendientes, la fase nueva se programa para ya (el planificador aplica su
//   perfil en la siguiente vuelta, si el cultivo manda en su caja), se programa su camino por
//   días y se crean al momento sus tareas plantilla (src/lib/tareas-receta.ts).
//
// El cultivo guarda en qué fase está y cuántas vueltas lleva en sus cambios de fase
// (`programaciones.nodo` y `vuelta`): la fase actual es la del último que ya ha llegado, y
// las vueltas de una fase, cuántos cambios no cancelados entran en ella. Una transición con
// límite de vueltas solo se sigue si la fase destino lleva menos que ese límite; si no, se
// prueba la siguiente salida de la fase con la misma condición.

import type { DatabaseSync } from "node:sqlite";
import { planDeFase } from "./aclimatacion-pasos";
import { buscarCultivo, type Anotacion } from "./cultivos";
import { db as dbCompartida } from "./db";
import { listarPerfiles } from "./perfiles";
import { listarProgramaciones, programar, type Programacion } from "./programaciones";
import {
  RecetaInvalida,
  cadenaPorDias,
  etiquetaFase,
  nodoDe,
  recetaPorNombre,
  transicionDisponible,
  vueltasPorNodo,
  type Hito,
  type Receta,
  type TransicionReceta,
} from "./recetas";
import { crearTareasDeFase } from "./tareas-receta";

export interface CambioDeFase {
  cultivo_id: number;
  receta: Receta;
  /** La fase a la que pasa, con la vuelta si no es la primera («Fructificación, 2.ª vuelta»). */
  fase: string;
  /** Su posición en la receta y la vuelta en ella. */
  nodo: number;
  vuelta: number;
  /** Cambios de fase pendientes que se han cancelado. */
  canceladas: number;
  /** Los que quedan programados: el de la fase nueva (para ya) y los de su camino por días. */
  programadas: Programacion[];
  /** El cultivo seguía otra receta (o ninguna) y pasa a seguir esta. */
  cambiaDeReceta: boolean;
}

/** Cambios de fase de receta que ya han contado: ni cancelados ni pendientes (que se cancelarán). */
function vueltasHechas(programaciones: Programacion[], receta: Receta): Map<number, number> {
  return vueltasPorNodo(
    programaciones.filter((p) => p.estado !== "pendiente"),
    receta,
  );
}

/**
 * Lleva un cultivo en curso a la fase `nodo` de `receta` ahora (ver arriba). Si seguía otra
 * receta, pasa a seguir esta. O se guarda todo o nada. No habla con la estación.
 */
export function entrarEnNodo(
  cultivoId: number,
  receta: Receta,
  nodo: number,
  zona: string,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
  motivo = "Cancelada al cambiar de fase a mano.",
): CambioDeFase {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) throw new RecetaInvalida("Ese cultivo no existe.");
  if (cultivo.fin !== null) throw new RecetaInvalida("Ese cultivo ya está cerrado: no cambia de fase.");
  if (!Number.isInteger(nodo) || nodo < 0 || nodo >= receta.fases.length) throw new RecetaInvalida("Esa fase no es de la receta.");
  const vueltas = vueltasHechas(listarProgramaciones(cultivoId, db), receta);
  const cadena = cadenaPorDias(receta, nodo, ahora_s, zona, (n) => vueltas.get(n) ?? 0);
  const perfiles = new Set(listarPerfiles(db).map((p) => p.id));
  const sinPerfil = cadena.map((paso) => receta.fases[paso.nodo]).find((f) => !perfiles.has(f.perfil));
  if (sinPerfil) {
    throw new RecetaInvalida(
      `La receta «${receta.nombre}» usa en la fase «${sinPerfil.nombre}» un perfil que ya no existe. Corrígela en Recetas.`,
    );
  }
  db.exec("SAVEPOINT entrar_en_nodo");
  try {
    const canceladas = Number(
      db
        .prepare(
          `UPDATE programaciones SET estado = 'cancelada', detalle = ?, actualizada_en = ?
            WHERE cultivo_id = ? AND estado = 'pendiente'`,
        )
        .run(motivo, ahora_s, cultivoId).changes,
    );
    const cambiaDeReceta = cultivo.receta !== receta.nombre;
    if (cambiaDeReceta) db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(receta.nombre, cultivoId);
    const programadas = cadena.map((paso, i) => {
      const f = receta.fases[paso.nodo];
      return programar(
        cultivoId,
        {
          perfil: f.perfil,
          cuando: i === 0 ? ahora_s : paso.empieza,
          fase: { nombre: f.nombre, dias: f.dias, nodo: paso.nodo, vuelta: paso.vuelta, receta: receta.nombre, fuera: f.fuera === true },
          aclimatar: planDeFase(f),
        },
        ahora_s,
        db,
      );
    });
    // Las tareas de la fase en la que entra, al momento (el planificador, al aplicar el
    // primer cambio, ve que ya están y no las repite).
    crearTareasDeFase(cultivoId, receta.fases[nodo], ahora_s, programadas[0].id, zona, ahora_s, db);
    db.exec("RELEASE entrar_en_nodo");
    return {
      cultivo_id: cultivoId,
      receta,
      fase: etiquetaFase(receta.fases[nodo].nombre, cadena[0].vuelta),
      nodo,
      vuelta: cadena[0].vuelta,
      canceladas,
      programadas,
      cambiaDeReceta,
    };
  } catch (e) {
    db.exec("ROLLBACK TO entrar_en_nodo");
    db.exec("RELEASE entrar_en_nodo");
    throw e;
  }
}

/** La fase de su receta en la que está ahora un cultivo en curso, o `null`. */
export interface Posicion {
  cultivo_id: number;
  receta: Receta;
  /** El cambio de fase con el que entró. */
  programacion: Programacion;
  nodo: number;
  vuelta: number;
}

export function posicionActual(cultivoId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): Posicion | null {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo || cultivo.fin !== null) return null;
  const receta = recetaPorNombre(cultivo.receta, db);
  if (!receta) return null;
  const actual = listarProgramaciones(cultivoId, db)
    .filter((p) => p.fase !== null && p.estado !== "cancelada" && p.cuando <= ahora_s)
    .sort((a, b) => a.cuando - b.cuando || a.id - b.id)
    .at(-1);
  if (!actual) return null;
  const nodo = nodoDe(actual, receta);
  return nodo === null ? null : { cultivo_id: cultivoId, receta, programacion: actual, nodo, vuelta: actual.vuelta ?? 1 };
}

/** Quita mayúsculas, tildes y espacios repetidos, para comparar marcas. */
function normalizar(v: string): string {
  return v
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Si una anotación cumple un hito: del tipo pedido (si lo hay) y con la marca (si la hay) en
 * el texto o como una de sus etiquetas del diario (src/lib/diario-filtro.ts): la etiqueta
 * «primordios» cumple la marca «Primordios» aunque el texto no la diga.
 */
export function cumpleHito(h: Hito, a: Pick<Anotacion, "tipo" | "texto"> & { etiquetas?: string[] }): boolean {
  if (a.tipo === "fase") return false;
  if (h.tipo !== null && a.tipo !== h.tipo) return false;
  if (h.marca !== null) {
    const marca = normalizar(h.marca);
    const enEtiquetas = (a.etiquetas ?? []).some((e) => normalizar(e) === marca);
    if (!enEtiquetas && !normalizar(a.texto).includes(marca)) return false;
  }
  return h.tipo !== null || h.marca !== null;
}

/**
 * Se ha anotado algo en el diario de un cultivo: si cumple el hito de una salida de la fase
 * en la que está (la primera, por orden, que se pueda seguir), pasa a la fase a la que lleva.
 * Una anotación fechada antes de entrar en la fase no cuenta, ni los cambios de fase. Devuelve
 * el cambio, o `null` si no ha pasado de fase.
 */
export function pasarPorHito(
  cultivoId: number,
  anotacion: Pick<Anotacion, "tipo" | "texto" | "ts"> & { etiquetas?: string[] },
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): CambioDeFase | null {
  if (anotacion.tipo === "fase") return null;
  const pos = posicionActual(cultivoId, ahora_s, db);
  if (!pos || anotacion.ts < pos.programacion.cuando) return null;
  const vueltas = vueltasHechas(listarProgramaciones(cultivoId, db), pos.receta);
  const t = pos.receta.transiciones.find(
    (x) => x.desde === pos.nodo && x.condicion === "hito" && x.hito !== null && cumpleHito(x.hito, anotacion) && transicionDisponible(x, vueltas),
  );
  if (!t) return null;
  return entrarEnNodo(
    cultivoId,
    pos.receta,
    t.a,
    zona,
    ahora_s,
    db,
    `Cancelada al pasar a «${pos.receta.fases[t.a].nombre}» por una anotación del diario.`,
  );
}

/**
 * Sigue a mano la transición `indice` de la receta del cultivo (una salida «a mano» de la
 * fase en la que está, o una de hito sin esperar a anotarlo). Comprueba que sale de la fase
 * en la que está y que no ha llegado a su límite de vueltas.
 */
export function seguirTransicion(
  cultivoId: number,
  indice: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): CambioDeFase {
  const pos = posicionActual(cultivoId, ahora_s, db);
  if (!pos) throw new RecetaInvalida("Ese cultivo no está en ninguna fase de su receta.");
  const t: TransicionReceta | undefined = pos.receta.transiciones[indice];
  if (!t || t.desde !== pos.nodo) {
    throw new RecetaInvalida(`Esa salida no es de la fase en la que está («${pos.receta.fases[pos.nodo].nombre}»).`);
  }
  if (t.condicion === "dias") throw new RecetaInvalida("Esa salida va por días: se pasa sola cuando toca.");
  if (t.condicion === "fecha") throw new RecetaInvalida("Esa salida va por fecha: se pasa sola cuando llega. Para adelantarla, cambia el cultivo de fase a mano.");
  if (!transicionDisponible(t, vueltasHechas(listarProgramaciones(cultivoId, db), pos.receta))) {
    throw new RecetaInvalida(`«${pos.receta.fases[t.a].nombre}» ya ha llegado a su límite de ${t.max_vueltas} vueltas.`);
  }
  return entrarEnNodo(cultivoId, pos.receta, t.a, zona, ahora_s, db);
}

/**
 * El planificador ha llegado al cambio de fase `p`: si es de la receta del cultivo y ya no le
 * queda ningún cambio de fase pendiente, programa el camino por días que sale de esa fase
 * (contando desde la hora programada; lo que ya habría pasado, para ya). Devuelve los
 * programados. Lo que espera a un hito o a una persona no se programa.
 */
export function continuarRecorrido(
  p: Pick<Programacion, "id" | "cultivo_id" | "fase" | "nodo" | "receta" | "cuando">,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): Programacion[] {
  if (p.fase === null) return [];
  const cultivo = buscarCultivo(p.cultivo_id, db);
  if (!cultivo || cultivo.fin !== null) return [];
  const receta = recetaPorNombre(cultivo.receta, db);
  if (!receta) return [];
  const nodo = nodoDe(p, receta);
  if (nodo === null) return [];
  const programaciones = listarProgramaciones(p.cultivo_id, db);
  if (programaciones.some((x) => x.estado === "pendiente" && x.fase !== null)) return [];
  const vueltas = vueltasPorNodo(programaciones, receta);
  const perfiles = new Set(listarPerfiles(db).map((x) => x.id));
  const camino = cadenaPorDias(receta, nodo, p.cuando, zona, (n) => vueltas.get(n) ?? 0, true).slice(1);
  // Si la web estuvo parada y ya han pasado varias, solo la última que ya ha empezado (para ya).
  let desde = 0;
  camino.forEach((paso, i) => {
    if (paso.empieza <= ahora_s) desde = i;
  });
  const cadena = camino.slice(desde);
  db.exec("SAVEPOINT continuar_recorrido");
  try {
    const programadas: Programacion[] = [];
    for (const paso of cadena) {
      const f = receta.fases[paso.nodo];
      // Un perfil borrado corta el camino: se avisa en el registro y se puede pasar a mano.
      if (!perfiles.has(f.perfil)) {
        console.warn(`[setops] La fase «${f.nombre}» de la receta «${receta.nombre}» usa un perfil que ya no existe: no se programa.`);
        break;
      }
      programadas.push(
        programar(
          p.cultivo_id,
          {
            perfil: f.perfil,
            cuando: Math.max(paso.empieza, ahora_s),
            fase: { nombre: f.nombre, dias: f.dias, nodo: paso.nodo, vuelta: paso.vuelta, receta: receta.nombre, fuera: f.fuera === true },
            aclimatar: planDeFase(f),
          },
          ahora_s,
          db,
        ),
      );
    }
    db.exec("RELEASE continuar_recorrido");
    return programadas;
  } catch (e) {
    db.exec("ROLLBACK TO continuar_recorrido");
    db.exec("RELEASE continuar_recorrido");
    throw e;
  }
}
