"use client";

// Elegir cajas en la tabla de «Estaciones» y hacer algo con ellas (src/lib/lista-estaciones.ts):
//
// - `SeleccionCajas` guarda las elegidas. Vive en el navegador, así que se conservan al ordenar,
//   filtrar o cambiar de página de la tabla y con el refresco automático.
// - `CasillaCaja` es la casilla de cada fila.
// - `BarraSeleccion` dice cuántas hay y lleva las acciones; con alguna elegida se queda pegada
//   al borde de abajo. Las que solo enlazan salen de `ACCIONES_SELECCION`; una que haga algo más
//   (un formulario, un panel) va como `children`.
//
// Sin JavaScript las casillas son de un formulario GET que lleva a la comparación: las de la
// página a la vista. Estilos en estilos/componentes/tabla-estaciones.css.

import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { ANCLA_COMPARAR_CAJAS, PARAMETRO_CAJAS } from "@/lib/comparar-cajas";
import { ACCIONES_SELECCION, motivoAccion, textoSeleccion, type DondeSeElige } from "@/lib/lista-estaciones";
import { conRutaBase } from "@/lib/ruta-base";
import { Boton, BotonEnlace } from "./boton";

const FORMULARIO = "seleccion-cajas";

interface Seleccion {
  /** Las elegidas, en el orden de la lista de estaciones. */
  ids: readonly number[];
  cambiar: (id: number) => void;
  quitar: () => void;
}

const Contexto = createContext<Seleccion | null>(null);

function useSeleccion(): Seleccion {
  const s = useContext(Contexto);
  if (!s) throw new Error("Falta <SeleccionCajas> alrededor de la tabla.");
  return s;
}

export function SeleccionCajas({
  todas,
  iniciales = [],
  children,
}: {
  /** Los ids de todas las cajas dadas de alta, en su orden: una que se quita deja de contar. */
  todas: readonly number[];
  /** Las que vienen elegidas en la dirección. */
  iniciales?: readonly number[];
  children: ReactNode;
}) {
  const [elegidas, ponerElegidas] = useState<ReadonlySet<number>>(() => new Set(iniciales));
  const valor = useMemo<Seleccion>(
    () => ({
      ids: todas.filter((id) => elegidas.has(id)),
      cambiar: (id) =>
        ponerElegidas((antes) => {
          const s = new Set(antes);
          if (!s.delete(id)) s.add(id);
          return s;
        }),
      quitar: () => ponerElegidas(new Set()),
    }),
    [todas, elegidas],
  );
  return <Contexto value={valor}>{children}</Contexto>;
}

export function CasillaCaja({ id, nombre }: { id: number; nombre: string }) {
  const { ids, cambiar } = useSeleccion();
  return (
    <label className="casilla-caja">
      <input type="checkbox" name={PARAMETRO_CAJAS} value={id} form={FORMULARIO} checked={ids.includes(id)} onChange={() => cambiar(id)} data-elegir-caja={id} />
      <span className="solo-lector">Elegir {nombre}</span>
    </label>
  );
}

const sinSuscripcion = () => () => {};

export function BarraSeleccion({
  donde,
  enPagina,
  children,
}: {
  donde: DondeSeElige;
  /** Los ids de las filas que se ven en esta página de la tabla. */
  enPagina: readonly number[];
  children?: ReactNode;
}) {
  const { ids, quitar } = useSeleccion();
  const hidratado = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  const n = ids.length;
  const acciones = ACCIONES_SELECCION.map((a) => ({ ...a, motivo: motivoAccion(a, n) }));
  const motivos = n > 0 ? acciones.flatMap((a) => a.motivo ?? []) : [];
  return (
    <form
      id={FORMULARIO}
      method="get"
      action={conRutaBase(`/estaciones#${ANCLA_COMPARAR_CAJAS}`)}
      className="barra-aplicar barra-seleccion"
      data-pendiente={n > 0 ? "" : undefined}
      aria-label="Cajas elegidas"
      data-barra-seleccion={n}
    >
      <p className="barra-seleccion-cuenta" role="status">
        {n > 0 ? <strong>{textoSeleccion(n, ids.filter((id) => !enPagina.includes(id)).length)}</strong> : "Marca cajas en la tabla para compararlas o verlas en las gráficas."}
        {motivos.length > 0 ? <span className="meta"> {motivos.join(" ")}</span> : null}
      </p>
      {hidratado ? (
        n > 0 ? (
          <div className="fila hueco-3">
            {acciones.map((a) => (
              <BotonEnlace key={a.id} href={a.href(ids, donde)} deshabilitado={a.motivo !== null} variante={a.id === "comparar" ? "primario" : "secundario"} tamano="pequeno" data-accion-seleccion={a.id}>
                {a.texto}
              </BotonEnlace>
            ))}
            {children}
            <Boton type="button" variante="discreto" tamano="pequeno" onClick={quitar} data-quitar-seleccion>
              Desmarcar
            </Boton>
          </div>
        ) : null
      ) : (
        <Boton type="submit" variante="secundario" tamano="pequeno">
          Comparar las marcadas
        </Boton>
      )}
    </form>
  );
}
