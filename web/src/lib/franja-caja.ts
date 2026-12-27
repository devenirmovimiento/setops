// La franja de pH y de conductividad que le toca ahora a una caja: la del perfil de la fase del
// cultivo que manda en ella (src/lib/franja-agua.ts). Sin cultivo, sin perfil o con uno sin franja,
// ninguna. La miran las alertas, «Ahora» y «Mantenimiento».

import type { DatabaseSync } from "node:sqlite";
import { perfilActual } from "./asistente-cultivo";
import { cultivosEnCurso } from "./cultivos";
import { db as dbCompartida } from "./db";
import type { FranjaAgua } from "./franja-agua";
import { buscarPerfil } from "./perfiles";

export interface FranjaDeCaja {
  franja: FranjaAgua;
  /** El nombre del perfil del que sale. */
  perfil: string;
}

export function franjaDeCaja(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): FranjaDeCaja | null {
  const lider = cultivosEnCurso(estacionId, db).find((c) => c.manda === 1);
  const id = lider ? perfilActual(lider.id, ahora_s, db) : null;
  const perfil = id ? buscarPerfil(id, db) : null;
  return perfil?.agua ? { franja: perfil.agua, perfil: perfil.nombre } : null;
}
