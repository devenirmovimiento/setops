"use client";

// `ListaCajasElegibles`: las casillas (`name="e"`) con las que se eligen las cajas de una gráfica,
// dentro de un formulario GET (/graficas: el desplegable «Cajas» y el panel «Configurar»). Con
// zonas van agrupadas, en su orden, cada una con «Elegir toda la zona»; con muchas, un buscador
// por nombre encima. Lo buscado solo esconde filas: una caja marcada que no casa sigue marcada y
// se envía igual. Con el máximo puesto, las demás se apagan.
//
// Sin JavaScript quedan la lista entera y sus casillas, que es lo que envía el formulario. Estilos
// en estilos/componentes/elegir-cajas.css; se enseña en el catálogo (/referencia/componentes/selectores).

import { useState, useSyncExternalStore } from "react";
import { gruposSelectorCaja, type ZonaNav } from "@/lib/navegacion";
import { Boton } from "./boton";
import { UMBRAL_CAJAS_BARRA } from "@/lib/umbrales-cajas";

export interface CajaElegible {
  id: number;
  nombre: string;
  /** El id de su zona; sin zona, `null`. */
  zona: number | null;
}

const sinSuscripcion = () => () => {};

export function ListaCajasElegibles({
  cajas,
  zonas,
  elegidas,
  maximo,
  juntas,
  id,
}: {
  cajas: readonly CajaElegible[];
  /** Las zonas, en su orden; sin ninguna, una sola lista. */
  zonas: readonly ZonaNav[];
  /** Los ids que vienen marcados. */
  elegidas: readonly number[];
  /** Cuántas se pueden marcar. */
  maximo: number;
  /** Con más de estas se abren en «Comparar cajas» (se dice al pasarlas); `null` si no es el caso. */
  juntas: number | null;
  /** Prefijo de los `id`, único en la página. */
  id: string;
}) {
  const [marcadas, setMarcadas] = useState<ReadonlySet<number>>(() => new Set(elegidas));
  const [filtro, setFiltro] = useState("");
  const hidratado = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  const muchas = cajas.length > UMBRAL_CAJAS_BARRA;
  const grupos = gruposSelectorCaja(cajas, zonas);
  const aLaVista = new Set(gruposSelectorCaja(cajas, zonas, filtro).flatMap((g) => g.cajas.map((c) => c.id)));
  const lleno = marcadas.size >= maximo;

  const cambiar = (idCaja: number) =>
    setMarcadas((antes) => {
      const s = new Set(antes);
      if (!s.delete(idCaja) && s.size < maximo) s.add(idCaja);
      return s;
    });
  /** Pone todas las de la zona (hasta el máximo) o, si ya lo están, las quita. */
  const cambiarZona = (ids: readonly number[], quitar: boolean) =>
    setMarcadas((antes) => {
      const s = new Set(antes);
      for (const i of ids) {
        if (quitar) s.delete(i);
        else if (s.size < maximo) s.add(i);
      }
      return s;
    });

  return (
    <div className="cajas-elegibles">
      {muchas && hidratado ? (
        <input
          type="search"
          className="cajas-elegibles-buscador"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          // Enter enviaría el formulario con lo marcado a medias: aquí solo se filtra.
          onKeyDown={(e) => {
            if (e.key === "Enter") e.preventDefault();
          }}
          placeholder="Buscar una caja"
          aria-label="Buscar una caja por nombre"
          autoComplete="off"
          maxLength={60}
          data-buscador-cajas
        />
      ) : null}
      <div className="cajas-elegibles-grupos" data-muchas={muchas ? "" : undefined}>
        {grupos.map((g) => {
          const ids = g.cajas.map((c) => c.id);
          const todas = ids.every((i) => marcadas.has(i));
          const idTitulo = `${id}-zona-${g.clave}`;
          return (
            <div key={g.clave} role="group" aria-labelledby={g.titulo !== null ? idTitulo : undefined} hidden={!ids.some((i) => aLaVista.has(i))} data-grupo-cajas-elegibles={g.clave}>
              {g.titulo !== null ? (
                <div className="cajas-elegibles-zona">
                  <span id={idTitulo}>{g.titulo}</span>
                  {hidratado ? (
                    <Boton
                      type="button"
                      variante="discreto"
                      tamano="pequeno"
                      onClick={() => cambiarZona(ids, todas)}
                      disabled={!todas && lleno}
                      aria-label={`${todas ? "Quitar" : "Elegir"} toda la zona ${g.titulo}`}
                      data-elegir-zona={g.clave}
                    >
                      {todas ? "Quitar toda la zona" : "Elegir toda la zona"}
                    </Boton>
                  ) : null}
                </div>
              ) : null}
              <div className="opciones-explorador">
                {g.cajas.map((c) => (
                  <label key={c.id} hidden={!aLaVista.has(c.id)} data-caja-elegible={c.id}>
                    <input type="checkbox" name="e" value={c.id} checked={marcadas.has(c.id)} disabled={lleno && !marcadas.has(c.id)} onChange={() => cambiar(c.id)} />{" "}
                    {c.nombre}
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {cajas.length > Math.min(maximo, juntas ?? maximo) ? (
        <p className="meta" role="status" data-cuenta-elegidas={marcadas.size}>
          {aLaVista.size === 0 ? "Ninguna caja con ese nombre. " : ""}
          {marcadas.size === 0 ? "Sin marcar ninguna, las de partida." : marcadas.size === 1 ? "1 caja elegida." : `${marcadas.size} cajas elegidas.`}
          {juntas !== null
            ? marcadas.size > juntas
              ? " Se abren en «Comparar cajas»: una minigráfica por caja."
              : ` Con más de ${juntas} se abren en «Comparar cajas».`
            : ""}
          {lleno ? ` No caben más de ${maximo}.` : ""}
        </p>
      ) : null}
    </div>
  );
}
