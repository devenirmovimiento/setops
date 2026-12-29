"use client";

// Navegación de abajo en el móvil: los cuatro destinos de cada día (Panel, Tareas, Cultivos y
// Estaciones), el «+» de las acciones rápidas en medio (componentes/boton-accion-rapida.tsx) y
// «Más», que abre la barra entera con lo demás. «Más» es la etiqueta de la misma
// casilla que pliega la barra (componentes/navegacion.tsx): sin JavaScript también se abre, y
// es la única forma de abrirla en el móvil (la barra de arriba ya no lleva «Menú»). Solo se ve
// en pantallas estrechas (componentes/acciones-rapidas.css).

import { usePathname } from "next/navigation";
import { DESTINOS_INFERIORES, destinoInferior } from "@/lib/acciones-rapidas";
import type { EntradaNav } from "@/lib/navegacion";
import { BotonAccionRapida } from "./boton-accion-rapida";
import Link from "./enlace";
import { IconoNav } from "./icono-nav";

/** Tres puntos: lo demás. */
function IconoMas() {
  return (
    <svg className="icono-nav" viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="4.5" cy="10" r="1.6" />
      <circle cx="10" cy="10" r="1.6" />
      <circle cx="15.5" cy="10" r="1.6" />
    </svg>
  );
}

export function NavegacionInferior({ insigniaTareas, hayDeposito, hayLuces }: { insigniaTareas?: EntradaNav["insignia"]; hayDeposito: boolean; hayLuces: boolean }) {
  const actual = destinoInferior(usePathname());
  const destino = (d: (typeof DESTINOS_INFERIORES)[number]) => (
    <li key={d.id}>
      <Link href={d.href} aria-current={d.id === actual ? "page" : undefined} data-destino={d.id}>
        <IconoNav entrada={d.icono} />
        <span>{d.texto}</span>
        {d.id === "tareas" && insigniaTareas ? (
          <span className="insignia-nav" data-insignia={insigniaTareas.urgente ? "urgente" : "aviso"}>
            <span aria-hidden="true">{insigniaTareas.texto}</span>
            <span className="solo-lector">{insigniaTareas.etiqueta}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
  return (
    <nav className="nav-inferior" aria-label="Principal">
      <ul>
        {DESTINOS_INFERIORES.slice(0, 2).map(destino)}
        <li>
          <BotonAccionRapida hayDeposito={hayDeposito} hayLuces={hayLuces} />
        </li>
        {DESTINOS_INFERIORES.slice(2).map(destino)}
        <li>
          <label htmlFor="menu-abierto" className="mas-nav" data-destino="mas">
            <IconoMas />
            <span>Más</span>
          </label>
        </li>
      </ul>
    </nav>
  );
}
