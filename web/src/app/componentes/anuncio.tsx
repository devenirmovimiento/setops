"use client";

import { useEffect, useRef, useState } from "react";
import { nuevosDesde, type Anunciable } from "@/lib/anuncios";

/**
 * Región `status` estable y oculta a la vista que anuncia a los lectores de pantalla
 * solo lo que aparece de nuevo entre un refresco y el siguiente. La lista visible
 * (avisos, alertas) no es región viva: si lo fuera, se volvería a leer entera en cada
 * refresco automático. Lo que ya estaba al cargar la página no se anuncia: se lee con ella.
 *
 * Tiene que estar siempre en la página, aunque no haya nada, para que la región exista
 * antes de que cambie su texto.
 */
export function AnuncioNuevos({ elementos }: { elementos: Anunciable[] }) {
  const vistos = useRef<Set<string> | null>(null);
  const [texto, setTexto] = useState("");
  // Dependencia estable: el array llega nuevo en cada refresco aunque no cambie nada.
  const firma = JSON.stringify(elementos);

  useEffect(() => {
    const actuales: Anunciable[] = JSON.parse(firma);
    const nuevos = vistos.current === null ? [] : nuevosDesde(vistos.current, actuales);
    vistos.current = new Set(actuales.map((e) => e.clave));
    if (nuevos.length) setTexto(nuevos.map((e) => e.texto).join(". "));
  }, [firma]);

  return (
    <p role="status" className="solo-lector">
      {texto}
    </p>
  );
}
