"use client";

// La lista del `SelectorCaja` (selector-caja.tsx): las demás cajas, por zona si hay zonas y con
// las que tienen alertas primero (`gruposSelectorCaja`, src/lib/navegacion.ts), y, con muchas,
// un buscador por nombre encima. Es un componente del navegador solo por el buscador: el
// servidor pinta la lista entera y los enlaces funcionan sin JavaScript.

import { useState } from "react";
import { gruposSelectorCaja, type ZonaNav } from "@/lib/navegacion";
import Link from "./enlace";
import type { CajaSelector } from "./selector-caja";

export function ListaSelectorCaja({
  otras,
  zonas,
  id,
  buscador,
}: {
  otras: readonly CajaSelector[];
  zonas: readonly ZonaNav[];
  /** El id del `popover`: de él salen los de los títulos de los grupos. */
  id: string;
  buscador: boolean;
}) {
  const [filtro, setFiltro] = useState("");
  const grupos = gruposSelectorCaja(otras, zonas, buscador ? filtro : "");
  const n = grupos.reduce((suma, g) => suma + g.cajas.length, 0);
  return (
    <>
      {buscador ? (
        <input
          type="search"
          className="selector-caja-buscador"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          placeholder="Buscar una caja"
          aria-label="Buscar una caja por nombre"
          autoComplete="off"
          maxLength={60}
          data-buscador-selector-caja
        />
      ) : null}
      <div className="selector-caja-grupos">
        {grupos.map((g) => (
          <div key={g.clave} data-grupo-selector-caja={g.clave}>
            {g.titulo !== null ? (
              <p className="selector-caja-zona" id={`${id}-zona-${g.clave}`} data-zona-selector-caja>
                {g.titulo}
              </p>
            ) : null}
            <ul aria-labelledby={g.titulo !== null ? `${id}-zona-${g.clave}` : undefined}>
              {g.cajas.map((c) => (
                <li key={c.id}>
                  <Link href={c.href} className="selector-caja-enlace" data-caja-selector={c.id}>
                    <span className="selector-caja-nombre">{c.nombre}</span>
                    {c.insignia ? (
                      <span className="insignia-nav" data-insignia={c.insignia.urgente ? "urgente" : "aviso"}>
                        <span aria-hidden="true">{c.insignia.texto}</span>
                        <span className="solo-lector">{c.insignia.etiqueta}</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {buscador && filtro.trim() !== "" ? (
        <p className="selector-caja-resultado" role="status" data-resultado-selector-caja>
          {n === 0 ? "Ninguna caja con ese nombre." : n === 1 ? "1 caja" : `${n} cajas`}
        </p>
      ) : null}
    </>
  );
}
