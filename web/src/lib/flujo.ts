// Las fases de una receta como un flujo: sus fases son los pasos, en orden, y cada cultivo
// en curso está en uno de ellos. De aquí salen el tablero de `/flujo` (un carril por receta,
// con sus cultivos colocados en su fase), el flujo de la página de un cultivo y el cambio de
// fase a mano, que es mover el cultivo a otro paso.
//
// En qué fase está un cultivo lo dicen sus programaciones (`lineaDeTiempo`): la última fase
// de receta cuya hora ya llegó. Moverlo a otro paso es reprogramar: se cancelan sus cambios
// de fase pendientes y se programan los de la receta desde ese paso, el primero para ya (el
// planificador aplica su perfil en la siguiente vuelta, si el cultivo manda en su caja) y los
// siguientes para cuando toquen según lo que dura cada fase. Se puede mover hacia delante o
// hacia atrás, y a un paso de otra receta: entonces el cultivo pasa a seguir esa receta.
// Entrar en el paso crea al momento las tareas plantilla de esa fase (src/lib/tareas-receta.ts).

import type { DatabaseSync } from "node:sqlite";
import { buscarCultivo, diasTranscurridos, listarCultivos, type CultivoConTotales } from "./cultivos";
import { db as dbCompartida } from "./db";
import { listarPerfiles } from "./perfiles";
import { listarProgramaciones, programar, type Programacion } from "./programaciones";
import { RecetaInvalida, buscarReceta, calendarioDeReceta, lineaDeTiempo, listarRecetas, type Receta } from "./recetas";
import { crearTareasDeFase } from "./tareas-receta";

export interface CultivoEnFlujo {
  id: number;
  nombre: string;
  estacion_id: number;
  estacion_nombre: string;
  /** Día del cultivo, desde 0. */
  dia: number;
  manda: boolean;
  /** Día de la fase en la que está (desde 1) y cuántos dura; `null` si no está en ninguna de la receta. */
  fase: { dia: number; de: number | null; estado: Programacion["estado"] } | null;
}

export interface NodoFlujo {
  /** Posición de la fase en la receta, desde 0. */
  indice: number;
  nombre: string;
  /** Días que dura; `null` en la última: hasta que se cierre el cultivo. */
  dias: number | null;
  perfil: string;
  perfil_nombre: string;
  cultivos: CultivoEnFlujo[];
}

export interface CarrilFlujo {
  receta: Receta;
  nodos: NodoFlujo[];
  /** Cultivos de esta receta que aún no están en ninguna de sus fases (o en una que ya no existe). */
  sinFase: CultivoEnFlujo[];
  /** Cuántos cultivos en curso siguen la receta. */
  cultivos: number;
}

export interface Flujo {
  /** Un carril por receta: primero las que tienen cultivos. */
  carriles: CarrilFlujo[];
  /** Cultivos en curso sin receta (o con una que ya no existe). */
  sinReceta: CultivoEnFlujo[];
}

/** La receta de un cultivo, por el nombre que guardó al empezar; `null` si no tiene o ya no existe. */
export function recetaDelCultivo(cultivo: { receta: string | null }, recetas: Receta[]): Receta | null {
  return cultivo.receta === null ? null : (recetas.find((r) => r.nombre === cultivo.receta) ?? null);
}

/** El tablero: cada cultivo en curso, colocado en la fase de su receta en la que está. */
export function flujoDeCultivos(ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): Flujo {
  const recetas = listarRecetas(db);
  const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p.nombre]));
  const carriles = new Map<string, CarrilFlujo>(
    recetas.map((receta) => [
      receta.id,
      {
        receta,
        nodos: receta.fases.map((f, indice) => ({
          indice,
          nombre: f.nombre,
          dias: f.dias,
          perfil: f.perfil,
          perfil_nombre: perfiles.get(f.perfil) ?? "perfil que ya no existe",
          cultivos: [],
        })),
        sinFase: [],
        cultivos: 0,
      },
    ]),
  );
  const sinReceta: CultivoEnFlujo[] = [];
  for (const c of listarCultivos({}, db).filter((x) => x.fin === null)) {
    const linea = lineaDeTiempo(listarProgramaciones(c.id, db), ahora_s, zona);
    const enFlujo = (conFase: boolean): CultivoEnFlujo => ({
      id: c.id,
      nombre: c.nombre,
      estacion_id: c.estacion_id,
      estacion_nombre: c.estacion_nombre,
      dia: diasTranscurridos(c.inicio, ahora_s, zona),
      manda: c.manda === 1,
      fase: conFase && linea?.actual ? { dia: linea.actual.dia, de: linea.actual.de, estado: linea.actual.estado } : null,
    });
    const receta = recetaDelCultivo(c, recetas);
    const carril = receta ? carriles.get(receta.id) : undefined;
    if (!carril) {
      sinReceta.push(enFlujo(false));
      continue;
    }
    carril.cultivos += 1;
    const nodo = linea?.actual ? carril.nodos.find((n) => n.nombre === linea.actual!.nombre) : undefined;
    if (nodo) nodo.cultivos.push(enFlujo(true));
    else carril.sinFase.push(enFlujo(false));
  }
  return {
    // Estable: las que tienen cultivos delante, y dentro de cada grupo, el orden de las recetas.
    carriles: [...carriles.values()].sort((a, b) => Number(b.cultivos > 0) - Number(a.cultivos > 0)),
    sinReceta,
  };
}

/** En qué paso de su receta está un cultivo, para dibujar su flujo; `null` si no tiene receta. */
export function flujoDelCultivo(
  cultivo: Pick<CultivoConTotales, "id" | "receta">,
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): { receta: Receta; actual: number | null; perfiles: Map<string, string> } | null {
  const receta = recetaDelCultivo(cultivo, listarRecetas(db));
  if (!receta) return null;
  const linea = lineaDeTiempo(listarProgramaciones(cultivo.id, db), ahora_s, zona);
  const indice = linea?.actual ? receta.fases.findIndex((f) => f.nombre === linea.actual!.nombre) : -1;
  return { receta, actual: indice >= 0 ? indice : null, perfiles: new Map(listarPerfiles(db).map((p) => [p.id, p.nombre])) };
}

export interface CambioDeFase {
  cultivo_id: number;
  receta: Receta;
  /** La fase a la que pasa. */
  fase: string;
  /** Cambios de fase pendientes que se han cancelado. */
  canceladas: number;
  /** Los que quedan programados: el de la fase nueva (para ya) y los siguientes. */
  programadas: Programacion[];
  /** El cultivo seguía otra receta (o ninguna) y pasa a seguir esta. */
  cambiaDeReceta: boolean;
}

/**
 * Mueve un cultivo en curso al paso `indice` de la receta `recetaId` (ver arriba). O se
 * guarda todo o nada. No habla con la estación: el perfil lo aplica el planificador.
 */
export function cambiarFase(
  cultivoId: number,
  recetaId: string,
  indice: number,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): CambioDeFase {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) throw new RecetaInvalida("Ese cultivo no existe.");
  if (cultivo.fin !== null) throw new RecetaInvalida("Ese cultivo ya está cerrado: no cambia de fase.");
  const receta = buscarReceta(recetaId, db);
  if (!receta) throw new RecetaInvalida("Esa receta ya no existe.");
  if (!Number.isInteger(indice) || indice < 0 || indice >= receta.fases.length) {
    throw new RecetaInvalida("Esa fase no es de la receta.");
  }
  const perfiles = new Set(listarPerfiles(db).map((p) => p.id));
  const resto = receta.fases.slice(indice);
  const sinPerfil = resto.find((f) => !perfiles.has(f.perfil));
  if (sinPerfil) {
    throw new RecetaInvalida(
      `La receta «${receta.nombre}» usa en la fase «${sinPerfil.nombre}» un perfil que ya no existe. Corrígela en Recetas.`,
    );
  }
  db.exec("SAVEPOINT cambio_de_fase");
  try {
    const canceladas = Number(
      db
        .prepare(
          `UPDATE programaciones SET estado = 'cancelada', detalle = 'Cancelada al cambiar de fase a mano.', actualizada_en = ?
            WHERE cultivo_id = ? AND estado = 'pendiente'`,
        )
        .run(ahora_s, cultivoId).changes,
    );
    const cambiaDeReceta = cultivo.receta !== receta.nombre;
    if (cambiaDeReceta) db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(receta.nombre, cultivoId);
    // La fase nueva empieza ahora; las siguientes, a las 9:00 del día que toque contando desde hoy.
    const programadas = calendarioDeReceta(resto, ahora_s, zona).map((f, i) =>
      programar(cultivoId, { perfil: f.perfil, cuando: i === 0 ? ahora_s : f.empieza, fase: { nombre: f.nombre, dias: f.dias } }, ahora_s, db),
    );
    // Las tareas de la fase en la que entra, al momento (el planificador, al aplicar el
    // primer cambio, ve que ya están y no las repite).
    crearTareasDeFase(cultivoId, resto[0], ahora_s, programadas[0].id, zona, ahora_s, db);
    db.exec("RELEASE cambio_de_fase");
    return { cultivo_id: cultivoId, receta, fase: resto[0].nombre, canceladas, programadas, cambiaDeReceta };
  } catch (e) {
    db.exec("ROLLBACK TO cambio_de_fase");
    db.exec("RELEASE cambio_de_fase");
    throw e;
  }
}
