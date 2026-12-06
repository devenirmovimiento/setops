"use client";

import Link from "./enlace";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GRUPOS_NAV, entradaActiva, siglas, type EntradaNav } from "@/lib/navegacion";
import { IconoNav } from "./icono-nav";
import { Paleta } from "./paleta";

/**
 * Navegación de la barra lateral: las entradas por grupos, con la de la página actual
 * marcada (`aria-current`) y, arriba, «Buscar» (la paleta de Ctrl+K). En pantallas estrechas se pliega tras «Más», el
 * último botón de la navegación de abajo, que es la etiqueta de una casilla (funciona sin JavaScript); con JavaScript
 * se vuelve a plegar al cambiar de página.
 */
export function Navegacion({ entradas }: { entradas: EntradaNav[] }) {
  const ruta = usePathname();
  const actual = entradaActiva(ruta, entradas);
  const casilla = useRef<HTMLInputElement>(null);
  // La barra es del layout, que no se vuelve a pintar al cambiar de página: el contador de
  // «Actividad» se oculta al abrirla, y sigue oculto hasta que el servidor mande otro (otra clave).
  const claveActividad = entradas.find((e) => e.id === "actividad")?.insignia?.clave ?? null;
  const [actividadVista, setActividadVista] = useState<string | null>(null);
  if (actual === "actividad" && claveActividad !== null && actividadVista !== claveActividad) setActividadVista(claveActividad);
  const oculta = (e: EntradaNav) => e.id === "actividad" && (actual === "actividad" || e.insignia?.clave === actividadVista);
  useEffect(() => {
    if (casilla.current) casilla.current.checked = false;
  }, [ruta]);
  return (
    <>
      {/* La casilla que despliega la barra en el móvil; su etiqueta es «Más», en la navegación
          de abajo (navegacion-inferior.tsx). */}
      <input ref={casilla} type="checkbox" id="menu-abierto" className="menu-casilla solo-lector" aria-label="Más secciones" />
      <nav className="navegacion" aria-label="Secciones">
        {/* El buscador global (paleta.tsx): un enlace a /buscar que, con JavaScript, abre la paleta (Ctrl+K). */}
        <Paleta />
        {GRUPOS_NAV.map((g) => {
          const suyas = entradas.filter((e) => e.grupo === g.id);
          if (suyas.length === 0) return null;
          return (
            <div className="grupo-nav" data-grupo-nav={g.id} key={g.id}>
              <p className="titulo-nav" id={`nav-${g.id}`}>
                {g.titulo}
              </p>
              <ul aria-labelledby={`nav-${g.id}`}>
                {suyas.map((x) => {
                  const e = x.insignia && oculta(x) ? { ...x, insignia: undefined } : x;
                  return (
                  <li key={e.id}>
                    {/* `title`: con la barra plegada solo se ve el icono (o las siglas de la estación). */}
                    <Link
                      href={e.href}
                      aria-current={e.id === actual ? "page" : undefined}
                      data-entrada={e.id}
                      title={e.insignia ? `${e.texto} (${e.insignia.etiqueta})` : e.texto}
                    >
                      {/^(estacion|mantenimiento|cultivo)-\d+$/.test(e.id) ? (
                        <span className="icono-nav siglas-nav" aria-hidden="true" data-siglas>
                          {siglas(e.texto)}
                        </span>
                      ) : (
                        <IconoNav entrada={e.id} />
                      )}
                      <span className="texto-nav">{e.texto}</span>
                      {e.insignia ? (
                        <span className="insignia-nav" data-insignia={e.insignia.urgente ? "urgente" : "hoy"}>
                          <span aria-hidden="true">{e.insignia.texto}</span>
                          <span className="solo-lector">{e.insignia.etiqueta}</span>
                        </span>
                      ) : null}
                    </Link>
                  </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    </>
  );
}
