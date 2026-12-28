// Si alguna caja lleva luces de colores (src/lib/tipos-luz.ts), según lo último que se sabe de ellas:
// el brillo de cada color en perfiles y recetas de serie solo le dice algo a quien las tiene.

import { listarEstaciones } from "./estaciones";
import { tiposDeLuces } from "./luces-perfil";
import { recolector } from "./recolector";

export function hayLucesDeColores(): boolean {
  return listarEstaciones().some((e) => tiposDeLuces(Object.keys(recolector().vivo(e.id)?.estado?.actuadores ?? {})).length > 0);
}
