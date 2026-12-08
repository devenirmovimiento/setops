"use client";

import { useEffect } from "react";
import type { IdDireccion } from "@/lib/direcciones";

/**
 * Pone `data-direccion` en <html> mientras se está en la página de direcciones, para que la
 * dirección elegida vista también la barra lateral y la cabecera, y lo quita al salir: el
 * resto de la web se ve siempre como siempre. Sin JavaScript la muestra sale igual (lleva el
 * atributo en su propio elemento); solo la barra se queda como está.
 */
export function AplicarDireccion({ direccion }: { direccion: IdDireccion | null }) {
  useEffect(() => {
    const raiz = document.documentElement;
    if (direccion) raiz.dataset.direccion = direccion;
    else delete raiz.dataset.direccion;
    return () => {
      delete raiz.dataset.direccion;
    };
  }, [direccion]);
  return null;
}
