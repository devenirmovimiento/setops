// `MenuLote`: el «⋯» de la cabecera de una zona con las acciones sobre todas sus cajas
// (src/lib/acciones-lote.ts). Son enlaces a la confirmación: aquí no se escribe nada.

import { ACCIONES_LOTE, hrefLote } from "@/lib/acciones-lote";
import { BotonEnlace } from "./boton";
import { MenuAcciones } from "./menu-acciones";

export function MenuLote({ nombre, ids }: { /** El de la zona. */ nombre: string; ids: readonly number[] }) {
  if (ids.length === 0) return null;
  return (
    <MenuAcciones nombre={`todas las cajas de «${nombre}»`} className="menu-lote" data-menu-lote={ids.length}>
      {ACCIONES_LOTE.map((a) => (
        <BotonEnlace key={a.id} href={hrefLote(a.id, ids)} variante="discreto" tamano="pequeno" data-accion-lote={a.id}>
          {a.texto}
        </BotonEnlace>
      ))}
    </MenuAcciones>
  );
}
