// Las fases de una receta como un flujo: sus fases son los pasos, en orden, y cada cultivo
// en curso está en uno de ellos. De aquí salen la vista «Por receta» de `/flujo` (un carril
// por receta, con sus cultivos colocados en su fase), su tablero por columnas
// (src/lib/tablero-fases.ts), el flujo de la página de un cultivo y el cambio de fase a mano,
// que es mover el cultivo a otro paso.
//
// En qué fase está un cultivo lo dicen sus programaciones (`lineaDeTiempo`): la última fase
// de receta cuya hora ya llegó. Moverlo a otro paso es reprogramar: se cancelan sus cambios
// de fase pendientes y se programan los de la receta desde ese paso, el primero para ya (el
// planificador aplica su perfil en la siguiente vuelta, si el cultivo manda en su caja) y los
// siguientes para cuando toquen según lo que dura cada fase. Se puede mover hacia delante o
// hacia atrás, y a un paso de otra receta: entonces el cultivo pasa a seguir esa receta.
// Entrar en el paso crea al momento las tareas plantilla de esa fase (src/lib/tareas-receta.ts).

import type { FranjaAgua } from "./franja-agua";
import type { DatabaseSync } from "node:sqlite";
import { buscarCultivo, diasTranscurridos, listarCultivos, type CultivoConTotales } from "./cultivos";
import { db as dbCompartida } from "./db";
import type { HorarioLuz } from "./horario-luz";
import type { LucesPerfil } from "./luces-perfil";
import { listarPerfiles, type Perfil } from "./perfiles";
import { listarProgramaciones, programacionesDeCultivos, type Programacion } from "./programaciones";
import {
  RecetaInvalida,
  buscarReceta,
  esLineal,
  hastaCuando,
  lineaDeTiempo,
  listarRecetas,
  salidasDe,
  textoCondicion,
  type Receta,
} from "./recetas";
import type { TipoCultivo } from "./tipo-cultivo";
import { entrarEnNodo, type CambioDeFase } from "./transiciones";

export type { CambioDeFase } from "./transiciones";

export interface CultivoEnFlujo {
  id: number;
  nombre: string;
  estacion_id: number;
  estacion_nombre: string;
  /** Lo escrito en su campo «especie», para su ilustración (el tablero de `/flujo`). */
  especie?: string;
  /** Tipo de cultivo: con él se titulan las columnas del tablero. Sin él, seta. */
  tipo?: TipoCultivo;
  /** Día del cultivo, desde 0. */
  dia: number;
  manda: boolean;
  /**
   * Día de la fase en la que está (desde 1), cuántos dura y la vuelta (1 = la primera vez
   * que está en ella); `null` si no está en ninguna de la receta.
   */
  fase: { dia: number; de: number | null; estado: Programacion["estado"]; vuelta: number; hasta: string | null } | null;
  /**
   * Salidas «a mano» de su fase que se pueden seguir ya (con el índice de la transición en
   * la receta): en /flujo, un botón por cada una, sin arrastrar.
   */
  salidas?: { transicion: number; fase: string; rama: string }[];
}

/** Una salida de un paso, para enseñarla en lista: «→ Reposo, al anotar una cosecha (Otra oleada)». */
export interface SalidaFlujo {
  a: number;
  fase: string;
  condicion: string;
  rama: string;
  max_vueltas: number | null;
}

/** Lo que el flujo enseña de cada perfil, por su id. */
export type PerfilesDeFlujo = Map<string, Pick<Perfil, "nombre" | "luz" | "luz_brillo_pct" | "luces" | "riego_umbral_pct" | "agua">>;

export interface NodoFlujo {
  /** Posición de la fase en la receta, desde 0. */
  indice: number;
  nombre: string;
  /** Días que dura; `null` si no tiene duración (ver `hasta`). */
  dias: number | null;
  /** Sin duración, hasta cuándo: «hasta el cierre», «hasta la cosecha», «hasta el 1 de marzo»… */
  hasta: string;
  /** La fase se pasa fuera de la caja: su perfil no se aplica. */
  fuera?: boolean;
  perfil: string;
  perfil_nombre: string;
  /** El horario de luz de su perfil, si lleva. */
  luz?: HorarioLuz | null;
  /** El brillo de la luz común, si lo dice. */
  luz_brillo_pct?: number | null;
  /** El brillo de cada tipo de luz, si lo dice. */
  luces?: LucesPerfil | null;
  /** Su umbral de riego, si lleva. */
  riego_umbral_pct?: number | null;
  /** Su franja de pH y EC del agua, si lleva. */
  agua?: FranjaAgua | null;
  cultivos: CultivoEnFlujo[];
  /** Sus salidas, solo en una receta con ramas (en una lineal, cada paso va al siguiente). */
  salidas: SalidaFlujo[];
}

/** Los pasos de una receta, sin cultivos. */
export function nodosDeReceta(receta: Receta, perfiles: PerfilesDeFlujo): NodoFlujo[] {
  const lineal = esLineal(receta);
  return receta.fases.map((f, indice) => ({
    indice,
    nombre: f.nombre,
    dias: f.dias,
    hasta: hastaCuando(receta, indice),
    ...(f.fuera ? { fuera: true } : {}),
    perfil: f.perfil,
    perfil_nombre: perfiles.get(f.perfil)?.nombre ?? "perfil que ya no existe",
    luz: perfiles.get(f.perfil)?.luz ?? null,
    luz_brillo_pct: perfiles.get(f.perfil)?.luz_brillo_pct ?? null,
    luces: perfiles.get(f.perfil)?.luces ?? null,
    riego_umbral_pct: perfiles.get(f.perfil)?.riego_umbral_pct ?? null,
    agua: perfiles.get(f.perfil)?.agua ?? null,
    cultivos: [],
    salidas: lineal
      ? []
      : salidasDe(receta, indice).map((t) => ({
          a: t.a,
          fase: receta.fases[t.a].nombre,
          condicion: textoCondicion(t, receta.fases),
          rama: t.nombre,
          max_vueltas: t.max_vueltas,
        })),
  }));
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

/** El flujo solo con los cultivos que pasan `pasa`; las recetas siguen todas, con su cuenta al día. */
export function filtrarFlujo(flujo: Flujo, pasa: (c: CultivoEnFlujo) => boolean): Flujo {
  return {
    carriles: flujo.carriles.map((carril) => {
      const nodos = carril.nodos.map((n) => ({ ...n, cultivos: n.cultivos.filter(pasa) }));
      const sinFase = carril.sinFase.filter(pasa);
      return { ...carril, nodos, sinFase, cultivos: nodos.reduce((t, n) => t + n.cultivos.length, sinFase.length) };
    }),
    sinReceta: flujo.sinReceta.filter(pasa),
  };
}

/** La receta de un cultivo, por el nombre que guardó al empezar; `null` si no tiene o ya no existe. */
export function recetaDelCultivo(cultivo: { receta: string | null }, recetas: Receta[]): Receta | null {
  return cultivo.receta === null ? null : (recetas.find((r) => r.nombre === cultivo.receta) ?? null);
}

/** El tablero: cada cultivo en curso, colocado en la fase de su receta en la que está. */
export function flujoDeCultivos(ahora_s: number, zona: string, db: DatabaseSync = dbCompartida()): Flujo {
  const recetas = listarRecetas(db);
  const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p]));
  const carriles = new Map<string, CarrilFlujo>(
    recetas.map((receta) => [
      receta.id,
      {
        receta,
        nodos: nodosDeReceta(receta, perfiles),
        sinFase: [],
        cultivos: 0,
      },
    ]),
  );
  const sinReceta: CultivoEnFlujo[] = [];
  const enCurso = listarCultivos({}, db).filter((x) => x.fin === null);
  const programaciones = programacionesDeCultivos(enCurso.map((c) => c.id), db);
  for (const c of enCurso) {
    const receta = recetaDelCultivo(c, recetas);
    const linea = lineaDeTiempo(programaciones.get(c.id)!, ahora_s, zona, receta);
    const enFlujo = (conFase: boolean): CultivoEnFlujo => ({
      id: c.id,
      nombre: c.nombre,
      estacion_id: c.estacion_id,
      estacion_nombre: c.estacion_nombre,
      especie: c.especie,
      tipo: c.tipo,
      dia: diasTranscurridos(c.inicio, ahora_s, zona),
      manda: c.manda === 1,
      fase:
        conFase && linea?.actual
          ? { dia: linea.actual.dia, de: linea.actual.de, estado: linea.actual.estado, vuelta: linea.actual.vuelta, hasta: linea.actual.hasta }
          : null,
      salidas:
        conFase && linea
          ? linea.enEspera.filter((x) => x.condicion === "manual").map((x) => ({ transicion: x.transicion, fase: x.fase, rama: x.rama }))
          : [],
    });
    const carril = receta ? carriles.get(receta.id) : undefined;
    if (!carril) {
      sinReceta.push(enFlujo(false));
      continue;
    }
    carril.cultivos += 1;
    const nodo = linea?.actual?.nodo != null ? carril.nodos[linea.actual.nodo] : undefined;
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
): { receta: Receta; actual: number | null; vuelta: number | null; perfiles: PerfilesDeFlujo; nodos: NodoFlujo[] } | null {
  const receta = recetaDelCultivo(cultivo, listarRecetas(db));
  if (!receta) return null;
  const linea = lineaDeTiempo(listarProgramaciones(cultivo.id, db), ahora_s, zona, receta);
  const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p]));
  return {
    receta,
    actual: linea?.actual?.nodo ?? null,
    vuelta: linea?.actual?.nodo != null ? linea.actual.vuelta : null,
    perfiles,
    nodos: nodosDeReceta(receta, perfiles),
  };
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
  return entrarEnNodo(cultivoId, receta, indice, zona, ahora_s, db);
}
