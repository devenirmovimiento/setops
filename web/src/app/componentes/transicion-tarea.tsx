"use client";

// La tarjeta de una tarea que se va de la lista al marcarla con su casilla: se pliega y las de
// debajo suben a ocupar su sitio (transición de vista, componentes/tareas.css). Solo cuando la
// persona acaba de pulsar la casilla (`BotonHecha` llama a `prepararPlegado`): el refresco en
// vivo, abrir un panel o irse a otra página no mueven las tareas. No es un tipo de transición
// (`addTransitionType`) porque la acción del formulario es de servidor (así funciona sin
// JavaScript) y su repintado final no lo hereda.

import { ViewTransition, useSyncExternalStore, type ReactNode } from "react";

/** Lo más que espera la lista a que se vaya la tarea (una acción que tarda o que falla). */
const ESPERA_MAXIMA_MS = 10_000;

let preparado = false;
let caduca: ReturnType<typeof setTimeout> | undefined;
const oyentes = new Set<() => void>();

function poner(valor: boolean) {
  if (preparado === valor) return;
  preparado = valor;
  for (const avisar of oyentes) avisar();
}

function suscribir(avisar: () => void): () => void {
  oyentes.add(avisar);
  return () => void oyentes.delete(avisar);
}

/** La siguiente tarea que se vaya de una lista se plegará: lo llama la casilla al pulsarla. */
export function prepararPlegado() {
  poner(true);
  clearTimeout(caduca);
  caduca = setTimeout(() => poner(false), ESPERA_MAXIMA_MS);
}

/** Envuelve el `<li>` de una tarea (ListaTareas, tareas.tsx). */
export function TransicionTarea({ children }: { children: ReactNode }) {
  const plegar = useSyncExternalStore(suscribir, () => preparado, () => false);
  return (
    <ViewTransition
      default="none"
      update={plegar ? "tarea" : "none"}
      exit={plegar ? "tarea-sale" : "none"}
      // Ya se está plegando: lo siguiente vuelve a ser de golpe.
      onExit={() => {
        clearTimeout(caduca);
        poner(false);
      }}
    >
      {children}
    </ViewTransition>
  );
}
