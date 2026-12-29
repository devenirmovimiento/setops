"use client";

// Botón de acción del móvil: el «+» de la navegación de abajo (componentes/navegacion-inferior.tsx),
// al alcance del pulgar, abre una hoja con las acciones rápidas (src/lib/acciones-rapidas.ts). Va
// en la barra y no flotando: así no tapa campos, textos ni botones de la página. Si la página es la de un cultivo o una
// caja (también al llegar desde el QR de su etiqueta), las acciones ya la llevan elegida. Sin
// JavaScript es un enlace a /rapido, que tiene las mismas acciones; en /rapido, también con
// JavaScript: la lista ya es la página.

import { usePathname } from "next/navigation";
import { useEffect, useRef, type MouseEvent } from "react";
import { accionesDisponibles, contextoDeRuta, enAccionesRapidas, enlaceRapido } from "@/lib/acciones-rapidas";
import Link from "./enlace";
import { Boton } from "./boton";
import { conRutaBase } from "@/lib/ruta-base";

export function BotonAccionRapida({ hayDeposito, hayLuces }: { hayDeposito: boolean; hayLuces: boolean }) {
  const ruta = usePathname();
  const hoja = useRef<HTMLDialogElement>(null);
  const contexto = contextoDeRuta(ruta);
  // La hoja es del layout, que no se vuelve a pintar al cambiar de página: se cierra al llegar.
  useEffect(() => {
    hoja.current?.close();
  }, [ruta]);
  const enRapido = enAccionesRapidas(ruta);

  function abrir(e: MouseEvent<HTMLAnchorElement>) {
    const d = hoja.current;
    if (!d || typeof d.showModal !== "function") return;
    e.preventDefault();
    d.showModal();
  }

  return (
    <>
      <a
        href={conRutaBase(enlaceRapido(undefined, contexto))}
        className="boton-accion"
        onClick={enRapido ? undefined : abrir}
        aria-haspopup={enRapido ? undefined : "dialog"}
        aria-current={enRapido ? "page" : undefined}
        data-boton-accion
      >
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
            {accionesDisponibles(hayDeposito, hayLuces).map((a) => (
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
    </>
  );
}
