"use client";

import Link from "./enlace";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { GRUPOS_NAV, entradaActiva, type EntradaNav } from "@/lib/navegacion";

/**
 * Navegación de la barra lateral: las entradas por grupos, con la de la página actual
 * marcada (`aria-current`). En pantallas estrechas se pliega tras el botón «Menú», que es
 * una casilla (funciona sin JavaScript); con JavaScript se vuelve a plegar al cambiar de página.
 */
export function Navegacion({ entradas }: { entradas: EntradaNav[] }) {
  const ruta = usePathname();
  const actual = entradaActiva(ruta);
  const casilla = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (casilla.current) casilla.current.checked = false;
  }, [ruta]);
  return (
    <>
      <input ref={casilla} type="checkbox" id="menu-abierto" className="menu-casilla solo-lector" />
      <label htmlFor="menu-abierto" className="menu-boton boton secundario pequeno">
        Menú
      </label>
      <nav className="navegacion" aria-label="Secciones">
        {GRUPOS_NAV.map((g) => {
          const suyas = entradas.filter((e) => e.grupo === g.id);
          if (suyas.length === 0) return null;
          return (
            <div className="grupo-nav" data-grupo-nav={g.id} key={g.id}>
              <p className="titulo-nav" id={`nav-${g.id}`}>
                {g.titulo}
              </p>
              <ul aria-labelledby={`nav-${g.id}`}>
                {suyas.map((e) => (
                  <li key={e.id}>
                    <Link href={e.href} aria-current={e.id === actual ? "page" : undefined} data-entrada={e.id}>
                      {e.texto}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
    </>
  );
}
