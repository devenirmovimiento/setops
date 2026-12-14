"use client";

// Botón de acción del móvil: fijo abajo a la derecha, al alcance del pulgar, abre una hoja con
// las acciones rápidas (src/lib/acciones-rapidas.ts). Si la página es la de un cultivo o una
// caja (también al llegar desde el QR de su etiqueta), las acciones ya la llevan elegida. Sin
// JavaScript es un enlace a /rapido, que tiene las mismas acciones. Solo se ve en pantallas
// estrechas (componentes/acciones-rapidas.css).

import { usePathname } from "next/navigation";
import { useEffect, useRef, type MouseEvent } from "react";
import { accionesDisponibles, contextoDeRuta, enlaceRapido, sinBotonDeAccion } from "@/lib/acciones-rapidas";
import Link from "./enlace";
import { Boton } from "./boton";
import { conRutaBase } from "@/lib/ruta-base";

export function BotonAccionRapida({ hayDeposito }: { hayDeposito: boolean }) {
  const ruta = usePathname();
  const hoja = useRef<HTMLDialogElement>(null);
  const contexto = contextoDeRuta(ruta);
  // La hoja es del layout, que no se vuelve a pintar al cambiar de página: se cierra al llegar.
  useEffect(() => {
    hoja.current?.close();
  }, [ruta]);
  if (sinBotonDeAccion(ruta)) return null;

  function abrir(e: MouseEvent<HTMLAnchorElement>) {
    const d = hoja.current;
    if (!d || typeof d.showModal !== "function") return;
    e.preventDefault();
    d.showModal();
  }

  return (
    // En su propia región (fija y sin tamaño, acciones-rapidas.css): todo el contenido de la
    // página va en una, lo pide la auditoría de accesibilidad.
    <nav className="region-accion" aria-label="Acciones rápidas">
      <a href={conRutaBase(enlaceRapido(undefined, contexto))} className="boton-accion" onClick={abrir} aria-haspopup="dialog" data-boton-accion>
        <span aria-hidden="true" className="mas-accion">
          +
        </span>
        <span className="solo-lector">Acciones rápidas</span>
      </a>
      <dialog
        ref={hoja}
        className="hoja-acciones"
        aria-labelledby="titulo-hoja-acciones"
        // Pulsar en el fondo oscuro (fuera de la hoja) la cierra.
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="hoja-cuerpo">
          <div className="hoja-cabecera">
            <h2 id="titulo-hoja-acciones">Acciones rápidas</h2>
            <form method="dialog">
              <Boton type="submit" variante="secundario">
                Cerrar
              </Boton>
            </form>
          </div>
          <ul className="lista-limpia pila">
            {accionesDisponibles(hayDeposito).map((a) => (
              <li key={a.id}>
                <Link
                  href={enlaceRapido(a.id, contexto)}
                  className="opcion-grande"
                  data-accion={a.id}
                  onClick={() => hoja.current?.close()}
                >
                  <span className="titulo-opcion">{a.titulo}</span>
                  <span className="meta">{a.detalle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </nav>
  );
}
