"use client";

// Capa de lectura del mapa de calor (mapa-calor.tsx): al señalar, tocar o enfocar una celda
// escribe debajo lo que dice (día, hora, valor y consigna), y con las flechas se recorre la
// tabla celda a celda con una sola parada de tabulador. Sin JavaScript la tabla es la misma:
// cada celda lleva su texto para el lector de pantalla y en `title`.

import { useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

const SELECTOR = "td[data-celda]";

function celdaDe(objetivo: EventTarget | null): HTMLElement | null {
  return objetivo instanceof Element ? objetivo.closest<HTMLElement>(SELECTOR) : null;
}

export function LecturaMapa({ ayuda, children }: { ayuda: string; children: ReactNode }) {
  const [texto, setTexto] = useState<string | null>(null);

  const leer = (e: MouseEvent | FocusEvent) => {
    const celda = celdaDe(e.target);
    if (celda) setTexto(celda.title);
  };

  const mover = (e: KeyboardEvent) => {
    const celda = celdaDe(e.target);
    const fila = celda?.parentElement;
    const cuerpo = fila?.parentElement;
    if (!celda || !fila || !cuerpo) return;
    const filas = [...cuerpo.children];
    const enFila = (f: Element) => [...f.querySelectorAll<HTMLElement>(SELECTOR)];
    const celdas = enFila(fila);
    const [i, j] = [filas.indexOf(fila), celdas.indexOf(celda)];
    let destino: HTMLElement | undefined;
    if (e.key === "ArrowLeft") destino = celdas[j - 1];
    else if (e.key === "ArrowRight") destino = celdas[j + 1];
    else if (e.key === "ArrowUp") destino = filas[i - 1] && enFila(filas[i - 1])[j];
    else if (e.key === "ArrowDown") destino = filas[i + 1] && enFila(filas[i + 1])[j];
    else if (e.key === "Home") destino = celdas[0];
    else if (e.key === "End") destino = celdas[celdas.length - 1];
    else return;
    e.preventDefault();
    if (!destino) return;
    // Una sola parada de tabulador: la celda en la que se está.
    celda.tabIndex = -1;
    destino.tabIndex = 0;
    destino.focus();
  };

  return (
    <div className="lectura-mapa" onMouseOver={leer} onClick={leer} onFocus={leer} onKeyDown={mover}>
      {children}
      {/* El lector de pantalla ya lee la celda enfocada: esto es para quien la mira. */}
      <p className="meta lectura-celda" aria-hidden="true">
        {texto ?? ayuda}
      </p>
    </div>
  );
}
