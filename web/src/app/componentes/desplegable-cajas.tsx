// `DesplegableCajas`: elegir las cajas de una gráfica cuando son muchas para un botón por caja
// (/graficas). Un botón dice cuántas se ven y abre un `popover` con las casillas por zona y su
// buscador (`ListaCajasElegibles`) en un formulario GET a la misma página, con lo demás de la
// dirección en campos ocultos: se marcan varias y se piden de una vez. Se abre sin JavaScript
// (`popovertarget`) y con el teclado, y Escape o tocar fuera lo cierran. Estilos en
// estilos/componentes/elegir-cajas.css; se enseña en el catálogo (/referencia/componentes/selectores).

import type { ZonaNav } from "@/lib/navegacion";
import { conRutaBase } from "@/lib/ruta-base";
import { Boton } from "./boton";
import { ListaCajasElegibles, type CajaElegible } from "./lista-cajas-elegibles";

export function DesplegableCajas({
  ruta,
  ocultos,
  cajas,
  zonas,
  elegidas,
  maximo,
  juntas,
  id = "desplegable-cajas",
}: {
  ruta: string;
  /** Lo demás de la dirección, que se conserva al elegir. */
  ocultos: readonly (readonly [string, string])[];
  cajas: readonly CajaElegible[];
  zonas: readonly ZonaNav[];
  elegidas: readonly number[];
  maximo: number;
  juntas: number | null;
  /** El id del `popover`; otro solo si hay más de uno en la página (el catálogo). */
  id?: string;
}) {
  const unica = elegidas.length === 1 ? cajas.find((c) => c.id === elegidas[0]) : undefined;
  return (
    <div>
      <Boton type="button" variante="secundario" tamano="pequeno" popoverTarget={id} data-desplegable-cajas={elegidas.length}>
        {unica ? unica.nombre : `${elegidas.length} de ${cajas.length} cajas`} <span aria-hidden="true">▾</span>
      </Boton>
      <div id={id} popover="auto" className="ayuda-desplegada desplegable-cajas-panel" role="dialog" aria-label="Elegir las cajas que se ven">
        <form method="get" action={conRutaBase(ruta)}>
          {ocultos.map(([clave, valor]) => (
            <input key={clave} type="hidden" name={clave} value={valor} />
          ))}
          {/* Otra `key` con otras cajas: al navegar, las casillas son las de la página nueva. */}
          <ListaCajasElegibles key={elegidas.join(",")} cajas={cajas} zonas={zonas} elegidas={elegidas} maximo={maximo} juntas={juntas} id={id} />
          <Boton type="submit" tamano="pequeno" data-ver-cajas>
            Ver estas cajas
          </Boton>
        </form>
      </div>
    </div>
  );
}
