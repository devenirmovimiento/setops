// `ChipTipo`: el tipo de un cultivo (seta, planta, brotes, propagación) junto a su nombre, en
// listas, tarjetas y cabeceras. Los nombres salen de src/lib/tipo-cultivo.ts. Mientras todos
// los cultivos de la web sean de setas no se pinta (`hayVariosTipos`): con solo setas la
// interfaz se ve como antes de que hubiera tipos; en cuanto hay uno que no lo es, lo llevan
// todos, también las setas. `siempre` lo pinta en cualquier caso (el catálogo, un resumen).
// Solo para componentes del servidor: lee la base.

import { cache } from "react";
import { hayVariosTipos } from "@/lib/cultivos";
import { nombreTipo, type TipoCultivo } from "@/lib/tipo-cultivo";
import { Chip } from "./chip";

/** Una consulta por petición, no una por chip (fuera de una petición, `cache` no guarda nada). */
const variosTipos = typeof cache === "function" ? cache(() => hayVariosTipos()) : () => hayVariosTipos();

/** Si la web enseña el tipo junto a cada cultivo: solo cuando alguno no es de setas. */
export function seEnsenaElTipo(): boolean {
  return variosTipos();
}

export function ChipTipo({ tipo, siempre = false, className }: { tipo: TipoCultivo; siempre?: boolean; className?: string }) {
  if (!siempre && !seEnsenaElTipo()) return null;
  return (
    <Chip tono="neutro" className={className} data-tipo-cultivo={tipo}>
      {nombreTipo(tipo).toLowerCase()}
    </Chip>
  );
}
