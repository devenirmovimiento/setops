// Tareas que salen de las recetas: cada fase de una receta puede llevar tareas plantilla
// (`FaseReceta.tareas` en src/lib/recetas.ts) y, cuando un cultivo entra en esa fase, se
// crean sus tareas (src/lib/tareas.ts), ligadas al cultivo y marcadas con el nombre de la
// fase (`tareas.fase`) y el cambio de fase que las creó (`tareas.programacion_id`).
//
// Un cultivo entra en una fase de tres maneras, y las tres pasan por aquí:
// - al empezarlo con una receta (`crearCultivoConReceta`), en la fase que toca ahora;
// - al moverlo a mano a otro paso (`cambiarFase` en src/lib/flujo.ts), al momento;
// - cuando el planificador (src/lib/programaciones.ts) llega a la hora de un cambio de fase
//   programado, tanto si aplica el perfil como si solo lo anota o no lo puede aplicar: el
//   cultivo pasa de fase igual (el control de la caja no depende de la web).
//
// Reglas:
// - El día de cada tarea cuenta desde el inicio de la fase (el día 0 es el mismo día). Una
//   que no se repite y ya habría vencido antes de ayer no se crea (un cultivo dado de alta
//   con la fase ya empezada no se llena de tareas viejas); una que se repite empieza en su
//   primera fecha desde hoy.
// - No se duplican: un cambio de fase que ya creó sus tareas no las vuelve a crear (el
//   planificador aplica el que deja `cambiarFase` un minuto después), y si el cultivo vuelve
//   a la misma fase el mismo día, las que ya se crearon hoy para ella (hechas o no) se
//   quedan y no se repiten.
// - Al entrar en otra fase (o volver a empezar la misma otro día), las pendientes que salieron
//   de una receta y aún no tocan (con fecha posterior a hoy) o que se repiten van a la
//   papelera (src/lib/papelera.ts), de donde se recuperan 30 días: ya no son de la fase en la
//   que está el cultivo. Las vencidas o de hoy que no se repiten se quedan: siguen siendo
//   algo que hacer o descartar a mano.
// - Al entrar en una fase que se pasa fuera de la caja se crea, para ese día, la tarea de
//   sacarlo; y al salir de ella a una de dentro, la de volver a meterlo.
// - Las plantillas se leen de la receta al entrar en la fase: si se edita la receta, vale
//   para las fases que aún no han empezado. Si la receta ya no existe, no se crea ninguna.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import type { Programacion } from "./programaciones";
import { listarRecetas, nodoDe, type PlantillaTarea } from "./recetas";
import { crearTarea, inicioDelDia, sumarDias, type TareaConNombres } from "./tareas";

export interface TareasDeFase {
  /** Las tareas creadas ahora. */
  creadas: TareaConNombres[];
  /** Cuántas pendientes de otras fases han ido a la papelera. */
  retiradas: number;
}

const NADA: TareasDeFase = { creadas: [], retiradas: 0 };

/**
 * El cultivo `cultivoId` entra en la fase `fase`, que empezó en `inicio_s`: retira las
 * tareas de receta que ya no tocan y crea las de las plantillas de la fase (ver arriba). Todo
 * o nada. `programacionId` es el cambio de fase que lo provoca (o `null`).
 */
export function crearTareasDeFase(
  cultivoId: number,
  fase: { nombre: string; tareas?: PlantillaTarea[]; fuera?: boolean },
  inicio_s: number,
  programacionId: number | null,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): TareasDeFase {
  const cultivo = db.prepare("SELECT receta, fin FROM cultivos WHERE id = ?").get(cultivoId) as
    | { receta: string | null; fin: number | null }
    | undefined;
  if (!cultivo || cultivo.fin !== null) return NADA;
  // Este cambio de fase ya hizo lo suyo (aunque luego se borraran sus tareas).
  if (programacionId !== null && db.prepare("SELECT 1 FROM tareas WHERE cultivo_id = ? AND programacion_id = ?").get(cultivoId, programacionId)) {
    return NADA;
  }
  const hoy = inicioDelDia(ahora_s, zona);
  const ayer = sumarDias(ahora_s, -1, zona);
  db.exec("SAVEPOINT tareas_de_fase");
  try {
    const retiradas = Number(
      db
        .prepare(
          `UPDATE tareas SET borrada_en = ?
            WHERE cultivo_id = ? AND fase IS NOT NULL AND hecha_en IS NULL AND borrada_en IS NULL
              AND (vence > ? OR repetir_dias IS NOT NULL)
              AND NOT (fase = ? AND creada_en >= ?)`,
        )
        .run(ahora_s, cultivoId, hoy, fase.nombre, hoy).changes,
    );
    const yaEsta = db.prepare(
      `SELECT 1 FROM tareas
        WHERE cultivo_id = ? AND fase = ? AND titulo = ? AND vence = ? AND borrada_en IS NULL AND creada_en >= ?`,
    );
    const detalle = cultivo.receta ? `De la receta «${cultivo.receta}», fase «${fase.nombre}».` : `De la fase «${fase.nombre}».`;
    const creadas: TareaConNombres[] = [];
    // El aviso de sacarlo de la caja, o de volver a meterlo, el día en que cambia.
    const veniaDeFuera = programacionId !== null && faseAnteriorFuera(cultivoId, programacionId, db);
    const mudanza: PlantillaTarea[] =
      fase.fuera && !veniaDeFuera
        ? [{ titulo: `Sacar de la caja: empieza «${fase.nombre}»`, tipo: "cultivo", dia: 0, repetir_dias: null }]
        : !fase.fuera && veniaDeFuera
          ? [{ titulo: `Volver a meter en la caja: empieza «${fase.nombre}»`, tipo: "cultivo", dia: 0, repetir_dias: null }]
          : [];
    for (const t of [...mudanza, ...(fase.tareas ?? [])]) {
      let vence = sumarDias(inicio_s, t.dia, zona);
      if (vence < ayer) {
        if (t.repetir_dias === null) continue;
        while (vence < hoy) vence = sumarDias(vence, t.repetir_dias, zona);
      }
      if (yaEsta.get(cultivoId, fase.nombre, t.titulo, vence, hoy)) continue;
      creadas.push(
        crearTarea(
          {
            tipo: t.tipo,
            titulo: t.titulo,
            detalle,
            cultivo_id: cultivoId,
            vence,
            repetir_dias: t.repetir_dias,
            fase: fase.nombre,
            programacion_id: programacionId,
          },
          zona,
          ahora_s,
          db,
        ),
      );
    }
    db.exec("RELEASE tareas_de_fase");
    return { creadas, retiradas };
  } catch (e) {
    db.exec("ROLLBACK TO tareas_de_fase");
    db.exec("RELEASE tareas_de_fase");
    throw e;
  }
}

/**
 * Si la fase de receta en la que estaba el cultivo justo antes del cambio `programacionId` se
 * pasaba fuera de la caja: el cambio anterior a ese que no se canceló.
 */
function faseAnteriorFuera(cultivoId: number, programacionId: number, db: DatabaseSync): boolean {
  const anterior = db
    .prepare(
      `SELECT a.fuera FROM programaciones a JOIN programaciones p ON p.id = ?
        WHERE a.cultivo_id = ? AND a.fase IS NOT NULL AND a.estado <> 'cancelada' AND a.id <> p.id
          AND (a.cuando < p.cuando OR (a.cuando = p.cuando AND a.id < p.id))
        ORDER BY a.cuando DESC, a.id DESC LIMIT 1`,
    )
    .get(programacionId, cultivoId) as { fuera: number } | undefined;
  return Number(anterior?.fuera ?? 0) === 1;
}

/**
 * El planificador ha llegado a un cambio de fase programado (`p.fase`): crea las tareas de
 * esa fase con las plantillas de la receta del cultivo, contando desde la hora programada.
 * Nada si la programación no es de una receta.
 */
export function tareasAlEntrarEnFase(
  p: Pick<Programacion, "id" | "cultivo_id" | "fase" | "cuando"> & Partial<Pick<Programacion, "nodo" | "receta" | "fuera">>,
  zona: string,
  ahora_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): TareasDeFase {
  if (p.fase === null) return NADA;
  const cultivo = db.prepare("SELECT receta FROM cultivos WHERE id = ?").get(p.cultivo_id) as { receta: string | null } | undefined;
  if (!cultivo) return NADA;
  const receta = cultivo.receta === null ? undefined : listarRecetas(db).find((r) => r.nombre === cultivo.receta);
  // La fase por su nodo en el grafo de la receta (o, en los cambios anteriores, por su nombre).
  const nodo = receta ? nodoDe({ fase: p.fase, nodo: p.nodo ?? null, receta: p.receta ?? null }, receta) : null;
  // Sin la receta, lo que guardó el cambio: su nombre y si se pasa fuera de la caja.
  const fase = (nodo !== null ? receta?.fases[nodo] : undefined) ?? { nombre: p.fase, tareas: [], fuera: Number(p.fuera ?? 0) === 1 };
  return crearTareasDeFase(p.cultivo_id, fase, p.cuando, p.id, zona, ahora_s, db);
}
