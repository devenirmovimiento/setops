// Dónde se usa cada perfil de cultivo (src/lib/perfiles.ts): en qué fases de qué recetas y en
// qué cultivos en curso, para la página «Perfiles» y para no dejar borrar uno que haría falta.
//
// Qué pasa si falta un perfil propio que se usa (por eso no se deja borrar):
// - una receta que lo lleva en una fase ya no sirve para empezar un cultivo
//   (`crearCultivoConReceta` se niega) y su fase sale como «perfil borrado» en /recetas;
// - un cambio de fase pendiente que lo aplica falla al llegar su hora («el perfil ya no
//   existe», src/lib/programaciones.ts), y lo mismo la transición de receta que lo programe;
// - el ciclo día y noche de la caja cuyo cultivo lo tiene en su fase actual deja de cambiar de
//   tramo (src/lib/ciclo.ts no encuentra su variante de noche).
//
// Las recetas y los cultivos guardan el id del perfil (`propio:<id>`), no su nombre: cambiarle
// el nombre o los valores no rompe nada. Lo que no hace la web es llevar los valores nuevos a la
// caja al guardar: la caja los recibe en el siguiente cambio de fase o, si el perfil tiene
// noche, en el siguiente cambio de tramo (con el horario en la placa, en la vuelta siguiente del
// planificador). Hasta entonces se queda con los que tiene.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { PerfilInvalido, eliminarPerfil } from "./perfiles";
import { listarRecetas } from "./recetas";

export interface UsoEnReceta {
  /** Id de la receta (`predefinida:<clave>` o `propia:<id>`). */
  id: string;
  nombre: string;
  propia: boolean;
  /** Las fases de la receta que lo usan. */
  fases: string[];
}

export interface UsoEnCultivo {
  id: number;
  nombre: string;
  estacion: string;
  /** Es el perfil de su fase actual: el último cambio de fase aplicado o el ciclo de su caja. */
  ahora: boolean;
  /** Tiene un cambio de fase pendiente que lo aplica. */
  programado: boolean;
}

export interface UsosPerfil {
  recetas: UsoEnReceta[];
  cultivos: UsoEnCultivo[];
}

const SIN_USOS: UsosPerfil = { recetas: [], cultivos: [] };

/** Los usos de todos los perfiles que se usan en algo, por id de perfil. */
export function usosDePerfiles(db: DatabaseSync = dbCompartida()): Map<string, UsosPerfil> {
  const usos = new Map<string, UsosPerfil>();
  const de = (perfil: string): UsosPerfil => {
    let u = usos.get(perfil);
    if (!u) usos.set(perfil, (u = { recetas: [], cultivos: [] }));
    return u;
  };

  for (const r of listarRecetas(db)) {
    const porPerfil = new Map<string, string[]>();
    for (const f of r.fases) porPerfil.set(f.perfil, [...(porPerfil.get(f.perfil) ?? []), f.nombre]);
    for (const [perfil, fases] of porPerfil) de(perfil).recetas.push({ id: r.id, nombre: r.nombre, propia: r.propia, fases });
  }

  const enCurso = db
    .prepare(
      `SELECT c.id, c.nombre, e.nombre AS estacion
         FROM cultivos c JOIN estaciones e ON e.id = c.estacion_id
        WHERE c.fin IS NULL
        ORDER BY c.nombre COLLATE NOCASE, c.id`,
    )
    .all() as { id: number; nombre: string; estacion: string }[];
  const ultimaAplicada = db.prepare(
    `SELECT perfil FROM programaciones
      WHERE cultivo_id = ? AND estado = 'aplicada' AND borrada_en IS NULL
      ORDER BY cuando DESC, id DESC LIMIT 1`,
  );
  const pendientes = db.prepare(
    "SELECT DISTINCT perfil FROM programaciones WHERE cultivo_id = ? AND estado = 'pendiente' AND borrada_en IS NULL",
  );
  const enCiclo = db.prepare("SELECT perfil FROM ciclos WHERE cultivo_id = ?");
  for (const c of enCurso) {
    const ahora = new Set<string>();
    const aplicada = ultimaAplicada.get(c.id) as { perfil: string } | undefined;
    if (aplicada) ahora.add(aplicada.perfil);
    for (const f of enCiclo.all(c.id) as { perfil: string }[]) ahora.add(f.perfil);
    const programados = new Set((pendientes.all(c.id) as { perfil: string }[]).map((f) => f.perfil));
    for (const perfil of new Set([...ahora, ...programados])) {
      de(perfil).cultivos.push({ ...c, ahora: ahora.has(perfil), programado: programados.has(perfil) });
    }
  }
  return usos;
}

/** Dónde se usa un perfil (vacío si en nada). */
export function usosDePerfil(id: string, db: DatabaseSync = dbCompartida()): UsosPerfil {
  return usosDePerfiles(db).get(id) ?? SIN_USOS;
}

export function enUso(u: UsosPerfil): boolean {
  return u.recetas.length > 0 || u.cultivos.length > 0;
}

/** «la receta «A», el cultivo «B» y el cultivo «C»». */
export function textoUsos(u: UsosPerfil): string {
  const partes = [...u.recetas.map((r) => `la receta «${r.nombre}»`), ...u.cultivos.map((c) => `el cultivo «${c.nombre}»`)];
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

export class PerfilEnUso extends PerfilInvalido {
  constructor(
    nombre: string,
    public readonly usos: UsosPerfil,
  ) {
    // Cabe en un aviso temporal (200 caracteres): con muchos usos, se cuentan.
    const largo = textoUsos(usos);
    const cuenta = [
      usos.recetas.length ? `${usos.recetas.length} ${usos.recetas.length === 1 ? "receta" : "recetas"}` : "",
      usos.cultivos.length ? `${usos.cultivos.length} ${usos.cultivos.length === 1 ? "cultivo en curso" : "cultivos en curso"}` : "",
    ]
      .filter(Boolean)
      .join(" y ");
    const donde = largo.length + nombre.length <= 110 ? `lo usa ${largo}` : `lo usan ${cuenta}`;
    super(`No se ha borrado «${nombre}»: ${donde}. Cámbiales antes el perfil; si no, sus cambios de fase fallarían.`);
    this.name = "PerfilEnUso";
  }
}

/**
 * Borra un perfil propio si no lo usa ninguna receta ni ningún cultivo en curso; si lo usan,
 * no borra nada y lanza `PerfilEnUso` con dónde. Devuelve el nombre del borrado.
 */
export function borrarPerfilSinUso(id: number, db: DatabaseSync = dbCompartida()): string {
  const fila = db.prepare("SELECT nombre FROM perfiles WHERE id = ?").get(id) as { nombre: string } | undefined;
  if (!fila) throw new PerfilInvalido("Ese perfil ya no existe.");
  const usos = usosDePerfil(`propio:${id}`, db);
  if (enUso(usos)) throw new PerfilEnUso(fila.nombre, usos);
  eliminarPerfil(id, db);
  return fila.nombre;
}
