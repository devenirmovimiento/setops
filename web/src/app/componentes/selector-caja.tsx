// `SelectorCaja`: el ▾ junto al nombre de la caja, en la cabecera de la estación, que abre la
// lista de las demás cajas. En el móvil la barra con las cajas va tras «Más»; con esto se pasa
// de una a otra en dos toques. Cada enlace lleva a la misma subsección de la otra caja (del
// «Histórico» de una al «Histórico» de la otra, `hrefEstacionEn` en src/lib/navegacion.ts) y
// dice cuántas alertas pendientes tiene, como la barra (`insigniaEstacion`).
//
// Con zonas, las cajas van agrupadas por zona; en cada grupo, las que tienen alertas primero. Con
// más de `UMBRAL_CAJAS_BARRA` cajas, arriba hay un buscador por nombre (la lista, con su campo,
// es `ListaSelectorCaja`, selector-caja-lista.tsx: el filtro necesita JavaScript; sin él queda
// la lista entera).
//
// Usa el atributo `popover` del navegador, como el «⋯» de la cabecera y el estado general: se
// abre sin JavaScript (`popovertarget`) y con el teclado, y Escape o tocar fuera lo cierran.
// Con una sola caja no pinta nada. Sale hasta 56rem, donde no hay barra lateral; con la barra a
// la vista no hace falta (y no estorba en la fila del título). Estilos en
// estilos/componentes/selector-caja.css.

import { type EntradaNav, type ZonaNav } from "@/lib/navegacion";
import { Boton } from "./boton";
import { ListaSelectorCaja } from "./selector-caja-lista";
import { UMBRAL_CAJAS_BARRA } from "@/lib/umbrales-cajas";

/** El id del `popover` (solo hay una cabecera de estación por página). */
const ID_SELECTOR = "selector-caja";

export interface CajaSelector {
  id: number;
  nombre: string;
  /** A dónde lleva: la misma subsección en la otra caja. */
  href: string;
  /** Sus alertas pendientes (`insigniaEstacion`); sin ninguna, `undefined`. */
  insignia?: EntradaNav["insignia"];
  /** El id de su zona; sin zona, `null` o nada. */
  zona?: number | null;
}

export function SelectorCaja({
  actual,
  otras,
  zonas = [],
  id = ID_SELECTOR,
  siempre = false,
}: {
  /** El nombre de la caja en la que se está. */
  actual: string;
  /** Las demás cajas, en el orden de la barra. */
  otras: readonly CajaSelector[];
  /** Las zonas, en su orden; sin ninguna, una sola lista. */
  zonas?: readonly ZonaNav[];
  /** El id del `popover`; otro solo si hay más de un selector en la página (el catálogo). */
  id?: string;
  /** Visible a cualquier ancho (el catálogo); si no, solo sin barra lateral. */
  siempre?: boolean;
}) {
  if (otras.length === 0) return null;
  const etiqueta = `Cambiar de caja (estás en ${actual})`;
  return (
    <>
      <Boton
        type="button"
        variante="secundario"
        tamano="pequeno"
        className="boton-selector-caja"
        popoverTarget={id}
        aria-label={etiqueta}
        title={etiqueta}
        data-selector-caja
        data-siempre={siempre ? "" : undefined}
      >
        <span aria-hidden="true">▾</span>
      </Boton>
      <div id={id} popover="auto" className="ayuda-desplegada selector-caja-lista" role="dialog" aria-label="Otras cajas" data-lista-selector-caja>
        <p className="selector-caja-titulo">
          <strong>Ir a otra caja</strong>
        </p>
        {/* Con la caja en la que se está, más cajas que el umbral de la barra: buscador. */}
        <ListaSelectorCaja otras={otras} zonas={zonas} id={id} buscador={otras.length + 1 > UMBRAL_CAJAS_BARRA} />
      </div>
    </>
  );
}
